import { asCodedError, CodedError } from "../_shared/coded-error.ts";
import { corsHeaders } from "../_shared/cors.ts";
import {
  EDGE_ERROR_ALREADY_CANCELLED,
  EDGE_ERROR_FRIEND_REQUIRED,
  EDGE_ERROR_LINE_USER_UNCONFIRMED,
  EDGE_ERROR_RESERVATION_NOT_FOUND,
  EDGE_WARNING_CHANGE_CLOSED,
  EDGE_WARNING_CHANGE_UNCHANGED,
  EDGE_WARNING_DAILY_LIMIT,
  EDGE_WARNING_DEADLINE_PASSED,
  EDGE_WARNING_HOURLY_LIMIT
} from "../_shared/error-codes.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createServiceSupabase } from "../_shared/admin/supabase-client.ts";
import { assertReservationNotSuspended, issueCustomerToken, verifyCustomerToken } from "../_shared/customer-auth.ts";
import { syncLineUserProfile } from "../_shared/line-user-profile-sync.ts";
import { updateLineUserBookingName } from "../_shared/line-user-booking-name.ts";
import { resolveTreatmentSlotDurationMinutes } from "../_shared/treatment-slot-duration.ts";
import {
  effectiveHeadcountForEntry,
  validateGuestCountSelection
} from "../_shared/headcount-reservation.ts";
import { parseQuantityUnit } from "../_shared/treatment-slot-duration.ts";
import {
  MAX_PARENT_TREATMENTS,
  buildTreatmentItemInputs,
  collectTreatmentIdsFromSelection,
  formatQuantityLabel,
  formatSelectionDisplayName,
  formatSelectionQuantitySnapshot,
  parseTreatmentSelection,
  resolveSelectionDurationMinutes,
  resolveSelectionSlotConsumption,
  resolveSelectionTotalPrice,
  type TreatmentRow,
  type TreatmentSelectionEntry
} from "../_shared/treatment-selection.ts";

type IssueTokenBody = { line_user_id?: string };
type CreateBody = { token?: string; reservation?: Record<string, unknown> };
type ListBody = {
  token?: string;
  start_at?: string;
  end_at?: string;
  /** true のとき、トークン検証後に全日程の予約ブロック（start_at/end_at のみ）を返す */
  for_availability?: boolean;
  /** 空き判定で枠の消費から外す、本人の変更対象予約 */
  exclude_reservation_id?: string;
};
type ReservableCalendarBody = {
  token?: string;
  treatment_id?: string;
  duration_minutes?: number;
  slot_consumption?: number;
  start_date?: string;
  end_date?: string;
  exclude_reservation_id?: string;
};
type ChangeBody = {
  token?: string;
  reservation_id?: string;
  cancel_token?: string;
  reservation?: Record<string, unknown>;
};
type GetBody = { token?: string; reservation_id?: string };
type CancelBody = { token?: string; reservation_id?: string };
type SyncLineProfileBody = {
  token?: string;
  line_display_name?: string | null;
  picture_url?: string | null;
};

const RESERVATION_USER_NAME_MAX_LENGTH = 50;
const RESERVATION_LINE_DISPLAY_NAME_MAX_LENGTH = 100;
const ISO_DATETIME_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type ReservationCreateInput = {
  user_name: string;
  line_user_id: string;
  line_display_name: string | null;
  treatment_id: string;
  start_at: string;
  via: "web" | "phone" | "admin";
  treatment_selection?: TreatmentSelectionEntry[];
};

function isIsoDateTime(value: string): boolean {
  if (!ISO_DATETIME_REGEX.test(value)) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed);
}

function isUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

function validateReservationCreateInput(reservation: Record<string, unknown>): ReservationCreateInput {
  const allowedKeys = new Set([
    "user_name",
    "line_user_id",
    "line_display_name",
    "treatment_id",
    "start_at",
    "via",
    "treatment_selection"
  ]);
  for (const key of Object.keys(reservation)) {
    if (!allowedKeys.has(key)) {
      throw new Error(`unexpected reservation field: ${key}`);
    }
  }

  const userName = String(reservation.user_name ?? "").trim();
  if (!userName) {
    throw new Error("user_name is required");
  }
  if (userName.length > RESERVATION_USER_NAME_MAX_LENGTH) {
    throw new Error(`user_name must be <= ${RESERVATION_USER_NAME_MAX_LENGTH} characters`);
  }

  const lineUserId = String(reservation.line_user_id ?? "").trim();
  if (!lineUserId) {
    throw new Error("line_user_id is required");
  }

  let lineDisplayName: string | null = null;
  if (reservation.line_display_name != null) {
    const value = String(reservation.line_display_name).trim();
    if (value.length > RESERVATION_LINE_DISPLAY_NAME_MAX_LENGTH) {
      throw new Error(`line_display_name must be <= ${RESERVATION_LINE_DISPLAY_NAME_MAX_LENGTH} characters`);
    }
    lineDisplayName = value || null;
  }

  const treatmentId = String(reservation.treatment_id ?? "").trim();
  if (!isUuid(treatmentId)) {
    throw new Error("treatment_id must be a UUID");
  }

  const startAt = String(reservation.start_at ?? "").trim();
  if (!isIsoDateTime(startAt)) {
    throw new Error("start_at must be an ISO datetime");
  }

  const via = String(reservation.via ?? "web").trim();
  if (via !== "web" && via !== "phone" && via !== "admin") {
    throw new Error("via must be one of web, phone, admin");
  }

  const treatmentSelection = reservation.treatment_selection == null
    ? undefined
    : parseTreatmentSelection(reservation.treatment_selection);
  if (reservation.treatment_selection != null && !treatmentSelection) {
    throw new Error("treatment_selection is invalid");
  }

  return {
    user_name: userName,
    line_user_id: lineUserId,
    line_display_name: lineDisplayName,
    treatment_id: treatmentId,
    start_at: startAt,
    via,
    treatment_selection: treatmentSelection
  };
}

function getAction(pathname: string): string {
  // ローカル環境では /functions/v1/ プレフィックスが付かない
  // 本番環境では /functions/v1/customer-reservation/issue-token の形式
  // ローカル環境では /customer-reservation/issue-token の形式
  const baseProduction = "/functions/v1/customer-reservation";
  const baseLocal = "/customer-reservation";
  
  console.log(`[getAction] pathname: ${pathname}`);
  
  let action = "";
  if (pathname.startsWith(baseProduction)) {
    action = pathname.slice(baseProduction.length);
  } else if (pathname.startsWith(baseLocal)) {
    action = pathname.slice(baseLocal.length);
  } else {
    console.log(`[getAction] pathname does not match expected patterns`);
    return "";
  }
  
  console.log(`[getAction] action before trim: "${action}"`);
  if (action.startsWith("/")) action = action.slice(1);
  console.log(`[getAction] action after trim: "${action}"`);
  return action;
}

function getTokenFromBody(body: { token?: string }): string | null {
  return body.token?.trim() || null;
}

type AppLimitSettings = {
  defaultSlotMinutes: number;
  reservationLimitMode: string | null;
  reservationDailyLimit: number | null;
  reservationHourlyLimit: number | null;
  headcountHourlyLimitMode: string;
  reservationDeadlineHours: number;
};

async function validateTreatmentSelectionAgainstDb(
  supabase: ReturnType<typeof createClient>,
  selection: TreatmentSelectionEntry[],
  primaryTreatmentId: string
): Promise<{
  treatmentsById: Map<string, TreatmentRow>;
  limitSettings: AppLimitSettings;
}> {
  if (selection.length < 1 || selection.length > MAX_PARENT_TREATMENTS) {
    throw new Error(`treatment_selection must contain 1 to ${MAX_PARENT_TREATMENTS} parents`);
  }

  const parentIds = selection.map((entry) => entry.parentId);
  if (new Set(parentIds).size !== parentIds.length) {
    throw new Error("duplicate parent in treatment_selection");
  }
  if (parentIds[0] !== primaryTreatmentId) {
    throw new Error("treatment_id must match the first parent in treatment_selection");
  }

  const allIds = collectTreatmentIdsFromSelection(selection);
  const { data: treatments, error } = await supabase
    .from("treatments")
    .select(
      "id, name, price_yen, quantity_unit, quantity_value, slot_duration_minutes, duration_minutes, parent_id, allows_guest_count_input"
    )
    .in("id", allIds);

  if (error || !treatments) {
    throw new Error(error?.message ?? "failed to load treatments");
  }
  if (treatments.length !== allIds.length) {
    throw new Error("treatment_selection contains unknown treatment_id");
  }

  const treatmentsById = new Map<string, TreatmentRow>();
  for (const row of treatments as TreatmentRow[]) {
    treatmentsById.set(row.id, row);
  }

  for (const entry of selection) {
    const parent = treatmentsById.get(entry.parentId);
    if (!parent || parent.parent_id != null) {
      throw new Error("parent treatment must be a root menu");
    }
    for (const childId of entry.childIds) {
      const child = treatmentsById.get(childId);
      if (!child || child.parent_id !== entry.parentId) {
        throw new Error("child treatment must belong to its parent");
      }
    }
  }

  const { data: settings, error: settingsError } = await supabase
    .from("app_settings")
    .select(
      "default_slot_duration_minutes, reservation_limit_mode, reservation_daily_limit, reservation_hourly_limit, headcount_hourly_limit_mode, reservation_deadline_hours"
    )
    .eq("shop_id", "default")
    .maybeSingle();
  if (settingsError) {
    throw new Error(settingsError.message);
  }

  const limitSettings = {
    defaultSlotMinutes: settings?.default_slot_duration_minutes ?? 60,
    reservationLimitMode: settings?.reservation_limit_mode ?? null,
    reservationDailyLimit: settings?.reservation_daily_limit ?? null,
    reservationHourlyLimit: settings?.reservation_hourly_limit ?? null,
    headcountHourlyLimitMode: settings?.headcount_hourly_limit_mode ?? "per_reservation",
    reservationDeadlineHours: settings?.reservation_deadline_hours ?? 24
  };

  const guestValidation = validateGuestCountSelection(selection, treatmentsById, {
    reservation_limit_mode: limitSettings.reservationLimitMode,
    reservation_hourly_limit: limitSettings.reservationHourlyLimit,
    headcount_hourly_limit_mode: limitSettings.headcountHourlyLimitMode
  });
  if (guestValidation) {
    throw new CodedError(guestValidation.code, { params: guestValidation.params, status: 400 });
  }

  return {
    treatmentsById,
    limitSettings
  };
}

function effectiveLimitsForDate(
  settings: AppLimitSettings,
  override: { daily_limit: number | null; hourly_limit: number | null } | null
): { dailyLimit: number | null; hourlyLimit: number | null } {
  const mode = settings.reservationLimitMode;
  let dailyLimit = settings.reservationDailyLimit;
  let hourlyLimit = settings.reservationHourlyLimit;
  if (override) {
    if (mode === "daily" || mode === "both") dailyLimit = override.daily_limit;
    if (mode === "hourly" || mode === "both") hourlyLimit = override.hourly_limit;
  }
  return { dailyLimit, hourlyLimit };
}

function clampReservationDeadlineHours(deadlineHours: number): number {
  const n = Math.round(Number(deadlineHours));
  if (!Number.isFinite(n)) return 24;
  return Math.min(48, Math.max(1, n));
}

/** 新規予約・予約変更で選べるのは、来店開始の reservation_deadline_hours 前まで */
function assertWithinReservableDeadline(startAtIso: string, deadlineHours: number): void {
  const startAt = new Date(startAtIso);
  if (Number.isNaN(startAt.getTime())) {
    throw new Error("start_at must be an ISO datetime");
  }
  const hours = clampReservationDeadlineHours(deadlineHours);
  if (startAt.getTime() < Date.now() + hours * 60 * 60 * 1000) {
    throw new CodedError(EDGE_WARNING_DEADLINE_PASSED, { status: 400 });
  }
}

async function assertReservationWithinLimits(
  supabase: ReturnType<typeof createClient>,
  startAtIso: string,
  slotConsumption: number,
  settings: AppLimitSettings,
  excludeReservationId?: string | null
): Promise<void> {
  const mode = settings.reservationLimitMode;
  if (!mode) return;

  const startAt = new Date(startAtIso);
  const dateYmd = startAt.toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
  const dayStart = new Date(`${dateYmd}T00:00:00+09:00`);
  const dayEnd = new Date(dayStart);
  dayEnd.setDate(dayEnd.getDate() + 1);

  const hourStart = new Date(startAt);
  hourStart.setMinutes(0, 0, 0);
  const hourEnd = new Date(hourStart);
  hourEnd.setHours(hourEnd.getHours() + 1);

  const { data: override } = await supabase
    .from("reservation_limit_overrides")
    .select("daily_limit, hourly_limit")
    .eq("shop_id", "default")
    .eq("day", dateYmd)
    .maybeSingle();

  const { dailyLimit, hourlyLimit } = effectiveLimitsForDate(settings, override);
  const prospective = Math.max(slotConsumption, 1);

  if (mode === "daily" || mode === "both") {
    if (dailyLimit != null) {
      let dailyQuery = supabase
        .from("reservations")
        .select("id", { count: "exact", head: true })
        .is("deleted_at", null)
        .eq("shop_id", "default")
        .gte("start_at", dayStart.toISOString())
        .lt("start_at", dayEnd.toISOString());
      if (excludeReservationId) dailyQuery = dailyQuery.neq("id", excludeReservationId);
      const { count, error } = await dailyQuery;
      if (error) throw new Error(error.message);
      if ((count ?? 0) >= dailyLimit) {
        throw new CodedError(EDGE_WARNING_DAILY_LIMIT, { params: { limit: dailyLimit }, status: 409 });
      }
    }
  }

  if (mode === "hourly" || mode === "both") {
    if (hourlyLimit != null) {
      const { data: hourRows, error } = await supabase
        .from("reservations")
        .select("id, slot_consumption")
        .is("deleted_at", null)
        .eq("shop_id", "default")
        .gte("start_at", hourStart.toISOString())
        .lt("start_at", hourEnd.toISOString());
      if (error) throw new Error(error.message);
      const hourlyUsed = (hourRows ?? [])
        .filter((row) => row.id !== excludeReservationId)
        .reduce(
        (sum, row) => sum + (typeof row.slot_consumption === "number" ? row.slot_consumption : 1),
        0
      );
      if (hourlyUsed + prospective > hourlyLimit) {
        throw new CodedError(EDGE_WARNING_HOURLY_LIMIT, { params: { limit: hourlyLimit }, status: 409 });
      }
    }
  }
}

function codedResponse(error: CodedError): Response {
  return new Response(
    JSON.stringify({
      error: error.code,
      error_code: error.code,
      ...(error.params ? { error_params: error.params } : {})
    }),
    {
      status: error.status,
      headers: { ...corsHeaders, "content-type": "application/json" }
    }
  );
}

function selectionFingerprint(selection: TreatmentSelectionEntry[]): string {
  return selection
    .map((entry) => {
      const children = [...entry.childIds].sort().join(",");
      return `${entry.parentId}|${children}|${entry.additionalGuestCount ?? 0}`;
    })
    .sort()
    .join(";");
}

function selectionFromStoredItems(
  items: Array<{
    treatment_id: string;
    parent_treatment_id: string | null;
    guest_count: number | null;
    sort_order: number;
  }>
): TreatmentSelectionEntry[] {
  const parents = items
    .filter((item) => item.parent_treatment_id == null)
    .sort((a, b) => a.sort_order - b.sort_order);
  return parents.map((parent) => {
    const children = items
      .filter((item) => item.parent_treatment_id === parent.treatment_id)
      .sort((a, b) => a.sort_order - b.sort_order);
    const guestItem = children.find((item) => item.guest_count != null);
    const additionalGuestCount = guestItem?.guest_count ?? 0;
    return {
      parentId: parent.treatment_id,
      childIds: children.map((item) => item.treatment_id),
      ...(additionalGuestCount ? { additionalGuestCount } : {})
    };
  });
}

function assertOriginalChangeStillOpen(startAtIso: string, deadlineHours: number): void {
  const startAt = new Date(startAtIso);
  if (Number.isNaN(startAt.getTime())) {
    throw new CodedError(EDGE_ERROR_RESERVATION_NOT_FOUND, { status: 404 });
  }
  const hours = clampReservationDeadlineHours(deadlineHours);
  if (Date.now() > startAt.getTime() - hours * 60 * 60 * 1000) {
    throw new CodedError(EDGE_WARNING_CHANGE_CLOSED, { status: 400 });
  }
}

async function ownedActiveReservation(
  supabase: ReturnType<typeof createClient>,
  lineUserId: string,
  reservationId: string
) {
  const { data, error } = await supabase
    .from("reservations")
    .select("id, line_user_id, deleted_at, cancel_token, start_at, user_name")
    .eq("id", reservationId)
    .eq("line_user_id", lineUserId)
    .maybeSingle();
  if (error || !data) {
    throw new CodedError(EDGE_ERROR_RESERVATION_NOT_FOUND, { status: 404 });
  }
  if (data.deleted_at) {
    throw new CodedError(EDGE_ERROR_ALREADY_CANCELLED, { status: 409 });
  }
  return data;
}

async function incrementChangeCount(
  supabase: ReturnType<typeof createClient>,
  lineUserId: string
): Promise<void> {
  const { data: counter, error: counterError } = await supabase
    .from("customer_action_counters")
    .select("line_user_id, change_count")
    .eq("line_user_id", lineUserId)
    .maybeSingle();
  if (counterError) throw new Error(counterError.message);
  if (counter) {
    const { error: updateError } = await supabase
      .from("customer_action_counters")
      .update({ change_count: counter.change_count + 1 })
      .eq("line_user_id", lineUserId);
    if (updateError) throw new Error(updateError.message);
    return;
  }
  const { error: insertError } = await supabase.from("customer_action_counters").insert({
    line_user_id: lineUserId,
    cancel_count: 0,
    change_count: 1
  });
  if (insertError) throw new Error(insertError.message);
}

Deno.serve(async (req) => {
  console.log(`[customer-reservation] ${req.method} ${req.url}`);
  
  if (req.method === "OPTIONS") {
    console.log(`[customer-reservation] OPTIONS request, returning CORS headers`);
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const ttlMinutes = parseInt(Deno.env.get("CUSTOMER_TOKEN_TTL_MINUTES") ?? "3", 10);
    const supabase = createServiceSupabase();

    console.log(`[customer-reservation] Environment check: ttlMinutes=${ttlMinutes}`);
    const { pathname } = new URL(req.url);
    const action = getAction(pathname);
    
    console.log(`[customer-reservation] Pathname: ${pathname}, Action: ${action}`);

    if (!action) {
      console.error(`[customer-reservation] No action found for pathname: ${pathname}`);
      return new Response(JSON.stringify({ error: "not found" }), {
        status: 404,
        headers: { ...corsHeaders, "content-type": "application/json" }
      });
    }

    if (action === "issue-token") {
      if (req.method !== "POST") {
        return new Response(JSON.stringify({ error: "method not allowed" }), {
          status: 405,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      }
      const body = (await req.json()) as IssueTokenBody;
      const lineUserId = body.line_user_id?.trim();
      if (!lineUserId) {
        console.error("[issue-token] line_user_id is missing");
        return new Response(JSON.stringify({ error: "line_user_id is required" }), {
          status: 400,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      }

      console.log(`[issue-token] Processing request for line_user_id: ${lineUserId}`);
      
      try {
        const tokenInfo = await issueCustomerToken(supabase, lineUserId, ttlMinutes);
        console.log(`[issue-token] Token issued successfully for line_user_id: ${lineUserId}`);
        return new Response(JSON.stringify({ ok: true, token: tokenInfo.token, expires_at: tokenInfo.expires_at }), {
          status: 200,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      } catch (err) {
        const coded = asCodedError(err);
        if (coded) return codedResponse(coded);
        const errorMessage = err instanceof Error ? err.message : "unknown error";
        console.error(`[issue-token] Error issuing token for line_user_id: ${lineUserId}`, errorMessage);
        return new Response(JSON.stringify({ error: errorMessage, error_code: errorMessage }), {
          status: 403,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      }
    }

    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "method not allowed" }), {
        status: 405,
        headers: { ...corsHeaders, "content-type": "application/json" }
      });
    }

    if (action === "create") {
      const body = (await req.json()) as CreateBody;
      const token = getTokenFromBody(body);
      if (!token || !body.reservation) {
        return new Response(JSON.stringify({ error: "token and reservation are required" }), {
          status: 400,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      }

      const tokenInfo = await verifyCustomerToken(supabase, token);
      await assertReservationNotSuspended(supabase, tokenInfo.line_user_id);
      let reservation: ReservationCreateInput;
      try {
        reservation = validateReservationCreateInput(body.reservation as Record<string, unknown>);
      } catch (validationError) {
        const message = validationError instanceof Error ? validationError.message : "invalid reservation input";
        return new Response(JSON.stringify({ error: message }), {
          status: 400,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      }
      if (reservation.line_user_id !== tokenInfo.line_user_id) {
        return new Response(JSON.stringify({ error: "line_user_id mismatch" }), {
          status: 403,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      }

      const selection = reservation.treatment_selection ?? [
        { parentId: reservation.treatment_id, childIds: [] as string[] }
      ];

      const { treatmentsById, limitSettings } = await validateTreatmentSelectionAgainstDb(
        supabase,
        selection,
        reservation.treatment_id
      );

      const allTreatmentIds = collectTreatmentIdsFromSelection(selection);
      const durationMinutes = resolveSelectionDurationMinutes(
        allTreatmentIds,
        treatmentsById,
        limitSettings.defaultSlotMinutes
      );
      const slotConsumption = resolveSelectionSlotConsumption(
        selection,
        treatmentsById,
        limitSettings.headcountHourlyLimitMode
      );
      const totalPrice = resolveSelectionTotalPrice(allTreatmentIds, treatmentsById);
      const nameSnapshot = formatSelectionDisplayName(selection, treatmentsById);
      const quantitySnapshot = formatSelectionQuantitySnapshot(selection, treatmentsById);

      assertWithinReservableDeadline(reservation.start_at, limitSettings.reservationDeadlineHours);

      await assertReservationWithinLimits(
        supabase,
        reservation.start_at,
        slotConsumption,
        limitSettings
      );

      const insertPayload = {
        user_name: reservation.user_name,
        line_user_id: reservation.line_user_id,
        line_display_name: reservation.line_display_name,
        treatment_id: reservation.treatment_id,
        start_at: reservation.start_at,
        via: reservation.via,
        treatment_name_snapshot: nameSnapshot,
        treatment_duration_minutes_snapshot: durationMinutes,
        treatment_price_yen_snapshot: totalPrice,
        treatment_quantity_snapshot: quantitySnapshot,
        slot_consumption: slotConsumption
      };

      const { data, error } = await supabase
        .from("reservations")
        .insert(insertPayload)
        .select("*")
        .single();

      if (error || !data) {
        throw new Error(error?.message ?? "Failed to create reservation");
      }

      const itemInputs = buildTreatmentItemInputs(selection);
      const itemRows = itemInputs.map((item, index) => {
        const treatment = treatmentsById.get(item.treatment_id);
        if (!treatment) {
          throw new Error("treatment not found while building items");
        }
        const parentEntry = selection.find((e) => e.parentId === item.parent_treatment_id);
        const entryForParent = selection.find((e) => e.parentId === item.treatment_id);
        let quantitySnapshot = formatQuantityLabel(treatment);
        let guestCount: number | null = null;

        if (item.parent_treatment_id == null && entryForParent) {
          const parent = treatmentsById.get(entryForParent.parentId);
          if (parent && parseQuantityUnit(parent.quantity_unit) === "headcount") {
            quantitySnapshot = `${effectiveHeadcountForEntry(entryForParent, treatmentsById)}人`;
          }
        } else if (treatment.allows_guest_count_input && parentEntry) {
          guestCount = parentEntry.additionalGuestCount ?? 0;
          quantitySnapshot = guestCount > 0 ? `追加${guestCount}人` : "";
        }

        return {
          reservation_id: data.id,
          treatment_id: item.treatment_id,
          parent_treatment_id: item.parent_treatment_id,
          treatment_name_snapshot: treatment.name,
          treatment_price_yen_snapshot: treatment.price_yen,
          treatment_quantity_snapshot: quantitySnapshot,
          guest_count: guestCount,
          sort_order: index
        };
      });

      const { error: itemsError } = await supabase.from("reservation_treatment_items").insert(itemRows);
      if (itemsError) {
        await supabase.from("reservations").delete().eq("id", data.id);
        throw new Error(itemsError.message);
      }

      await updateLineUserBookingName(supabase, reservation.line_user_id, reservation.user_name);

      return new Response(JSON.stringify({ ok: true, reservation: data }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" }
      });
    }

    if (action === "change") {
      const body = (await req.json()) as ChangeBody;
      const token = getTokenFromBody(body);
      const reservationId = body.reservation_id?.trim();
      const cancelToken = body.cancel_token?.trim();
      if (!token || !reservationId || !cancelToken || !body.reservation) {
        return new Response(JSON.stringify({ error: "token, reservation_id, cancel_token and reservation are required" }), {
          status: 400,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      }

      const tokenInfo = await verifyCustomerToken(supabase, token);
      await assertReservationNotSuspended(supabase, tokenInfo.line_user_id);
      let reservation: ReservationCreateInput;
      try {
        reservation = validateReservationCreateInput(body.reservation as Record<string, unknown>);
      } catch (validationError) {
        const message = validationError instanceof Error ? validationError.message : "invalid reservation input";
        return new Response(JSON.stringify({ error: message }), {
          status: 400,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      }
      if (reservation.line_user_id !== tokenInfo.line_user_id) {
        return new Response(JSON.stringify({ error: "line_user_id mismatch" }), {
          status: 403,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      }

      const current = await ownedActiveReservation(supabase, tokenInfo.line_user_id, reservationId);
      if (!current.cancel_token || current.cancel_token !== cancelToken) {
        throw new CodedError(EDGE_ERROR_RESERVATION_NOT_FOUND, { status: 404 });
      }

      const selection = reservation.treatment_selection ?? [
        { parentId: reservation.treatment_id, childIds: [] as string[] }
      ];
      const { treatmentsById, limitSettings } = await validateTreatmentSelectionAgainstDb(
        supabase,
        selection,
        reservation.treatment_id
      );
      assertOriginalChangeStillOpen(current.start_at, limitSettings.reservationDeadlineHours);

      const { data: storedItems, error: itemsLoadError } = await supabase
        .from("reservation_treatment_items")
        .select("treatment_id, parent_treatment_id, guest_count, sort_order")
        .eq("reservation_id", current.id);
      if (itemsLoadError) throw new Error(itemsLoadError.message);

      const sameSelection =
        selectionFingerprint(selectionFromStoredItems(storedItems ?? [])) === selectionFingerprint(selection);
      const sameStart = new Date(current.start_at).getTime() === new Date(reservation.start_at).getTime();
      if (sameSelection && sameStart) {
        throw new CodedError(EDGE_WARNING_CHANGE_UNCHANGED, { status: 409 });
      }

      const allTreatmentIds = collectTreatmentIdsFromSelection(selection);
      const durationMinutes = resolveSelectionDurationMinutes(
        allTreatmentIds,
        treatmentsById,
        limitSettings.defaultSlotMinutes
      );
      const slotConsumption = resolveSelectionSlotConsumption(
        selection,
        treatmentsById,
        limitSettings.headcountHourlyLimitMode
      );
      const totalPrice = resolveSelectionTotalPrice(allTreatmentIds, treatmentsById);
      const nameSnapshot = formatSelectionDisplayName(selection, treatmentsById);
      const quantitySnapshot = formatSelectionQuantitySnapshot(selection, treatmentsById);

      assertWithinReservableDeadline(reservation.start_at, limitSettings.reservationDeadlineHours);
      await assertReservationWithinLimits(
        supabase,
        reservation.start_at,
        slotConsumption,
        limitSettings,
        current.id
      );

      const { data, error } = await supabase
        .from("reservations")
        .insert({
          user_name: reservation.user_name,
          line_user_id: reservation.line_user_id,
          line_display_name: reservation.line_display_name,
          treatment_id: reservation.treatment_id,
          start_at: reservation.start_at,
          via: reservation.via,
          treatment_name_snapshot: nameSnapshot,
          treatment_duration_minutes_snapshot: durationMinutes,
          treatment_price_yen_snapshot: totalPrice,
          treatment_quantity_snapshot: quantitySnapshot,
          slot_consumption: slotConsumption,
          replaces_reservation_id: current.id
        })
        .select("*")
        .single();
      if (error || !data) {
        throw new Error(error?.message ?? "Failed to create reservation");
      }

      const itemInputs = buildTreatmentItemInputs(selection);
      const itemRows = itemInputs.map((item, index) => {
        const treatment = treatmentsById.get(item.treatment_id);
        if (!treatment) {
          throw new Error("treatment not found while building items");
        }
        const parentEntry = selection.find((entry) => entry.parentId === item.parent_treatment_id);
        const entryForParent = selection.find((entry) => entry.parentId === item.treatment_id);
        let itemQuantity = formatQuantityLabel(treatment);
        let guestCount: number | null = null;
        if (item.parent_treatment_id == null && entryForParent) {
          const parent = treatmentsById.get(entryForParent.parentId);
          if (parent && parseQuantityUnit(parent.quantity_unit) === "headcount") {
            itemQuantity = `${effectiveHeadcountForEntry(entryForParent, treatmentsById)}人`;
          }
        } else if (treatment.allows_guest_count_input && parentEntry) {
          guestCount = parentEntry.additionalGuestCount ?? 0;
          itemQuantity = guestCount > 0 ? `追加${guestCount}人` : "";
        }
        return {
          reservation_id: data.id,
          treatment_id: item.treatment_id,
          parent_treatment_id: item.parent_treatment_id,
          treatment_name_snapshot: treatment.name,
          treatment_price_yen_snapshot: treatment.price_yen,
          treatment_quantity_snapshot: itemQuantity,
          guest_count: guestCount,
          sort_order: index
        };
      });

      const { error: itemsError } = await supabase.from("reservation_treatment_items").insert(itemRows);
      if (itemsError) {
        await supabase.from("reservations").delete().eq("id", data.id);
        throw new Error(itemsError.message);
      }

      const { data: replacedRows, error: replaceError } = await supabase
        .from("reservations")
        .update({
          deleted_at: new Date().toISOString(),
          replaced_by_reservation_id: data.id
        })
        .eq("id", current.id)
        .is("deleted_at", null)
        .select("id");
      if (replaceError || !replacedRows || replacedRows.length === 0) {
        await supabase.from("reservations").delete().eq("id", data.id);
        if (replaceError) throw new Error(replaceError.message);
        throw new CodedError(EDGE_ERROR_ALREADY_CANCELLED, { status: 409 });
      }

      await incrementChangeCount(supabase, reservation.line_user_id);
      await updateLineUserBookingName(supabase, reservation.line_user_id, reservation.user_name);

      return new Response(JSON.stringify({ ok: true, unchanged: false, reservation: data }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" }
      });
    }

    if (action === "list") {
      const body = (await req.json()) as ListBody;
      const token = getTokenFromBody(body);
      if (!token || !body.start_at || !body.end_at) {
        return new Response(JSON.stringify({ error: "token, start_at and end_at are required" }), {
          status: 400,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      }

      if (body.for_availability) {
        const tokenInfo = await verifyCustomerToken(supabase, token);
        let availabilityQuery = supabase
          .from("reservations")
          .select("start_at")
          .is("deleted_at", null)
          .gte("start_at", body.start_at)
          .lt("start_at", body.end_at)
          .order("start_at", { ascending: true });
        const excludeId = body.exclude_reservation_id?.trim();
        if (excludeId) {
          await ownedActiveReservation(supabase, tokenInfo.line_user_id, excludeId);
          availabilityQuery = availabilityQuery.neq("id", excludeId);
        }
        const { data, error } = await availabilityQuery;

        if (error) {
          throw new Error(error.message);
        }

        return new Response(JSON.stringify({ ok: true, reservations: data ?? [] }), {
          status: 200,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      }

      const tokenInfo = await verifyCustomerToken(supabase, token);
      const { data, error } = await supabase
        .from("reservations")
        .select("*")
        .eq("line_user_id", tokenInfo.line_user_id)
        .is("deleted_at", null)
        .gte("start_at", body.start_at)
        .lt("start_at", body.end_at)
        .order("start_at", { ascending: true });

      if (error) {
        throw new Error(error.message);
      }

      return new Response(JSON.stringify({ ok: true, reservations: data ?? [] }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" }
      });
    }

    if (action === "reservable-calendar") {
      const body = (await req.json()) as ReservableCalendarBody;
      const token = getTokenFromBody(body);
      const treatmentId = body.treatment_id?.trim();
      const startDate = body.start_date?.trim();
      const endDate = body.end_date?.trim();
      if (!token || !treatmentId || !startDate || !endDate) {
        return new Response(
          JSON.stringify({ error: "token, treatment_id, start_date and end_date are required" }),
          {
            status: 400,
            headers: { ...corsHeaders, "content-type": "application/json" }
          }
        );
      }

      const tokenInfo = await verifyCustomerToken(supabase, token);
      const excludeId = body.exclude_reservation_id?.trim();
      if (excludeId) {
        await ownedActiveReservation(supabase, tokenInfo.line_user_id, excludeId);
      }

      const explicitDuration = body.duration_minutes;
      let slotDurationMinutes: number;

      if (
        typeof explicitDuration === "number" &&
        Number.isFinite(explicitDuration) &&
        explicitDuration > 0 &&
        explicitDuration <= 1440
      ) {
        slotDurationMinutes = Math.floor(explicitDuration);
      } else {
        const { data: treatment, error: treatmentError } = await supabase
          .from("treatments")
          .select("quantity_unit, quantity_value, slot_duration_minutes, duration_minutes")
          .eq("id", treatmentId)
          .maybeSingle();

        if (treatmentError || !treatment) {
          return new Response(JSON.stringify({ error: "treatment not found" }), {
            status: 404,
            headers: { ...corsHeaders, "content-type": "application/json" }
          });
        }

        const { data: settings, error: settingsError } = await supabase
          .from("app_settings")
          .select("default_slot_duration_minutes")
          .eq("shop_id", "default")
          .maybeSingle();

        if (settingsError) {
          throw new Error(settingsError.message);
        }

        slotDurationMinutes = resolveTreatmentSlotDurationMinutes(
          treatment,
          settings?.default_slot_duration_minutes ?? 60
        );
      }

      const explicitSlotConsumption = body.slot_consumption;
      const slotConsumption =
        typeof explicitSlotConsumption === "number" &&
        Number.isFinite(explicitSlotConsumption) &&
        explicitSlotConsumption > 0
          ? Math.floor(explicitSlotConsumption)
          : 1;

      const { data: rpcData, error: rpcError } = await supabase.rpc("customer_reservable_days_in_range", {
        p_start_date: startDate,
        p_end_date: endDate,
        p_duration_minutes: slotDurationMinutes,
        p_slot_consumption: slotConsumption,
        ...(excludeId ? { p_exclude_reservation_id: excludeId } : {})
      });

      if (rpcError) {
        console.error("[customer-reservation] reservable-calendar RPC error:", rpcError);
        throw new Error(rpcError.message);
      }

      const days: string[] = [];
      if (Array.isArray(rpcData)) {
        for (const row of rpcData) {
          if (typeof row === "string") {
            days.push(row.slice(0, 10));
          } else if (row && typeof row === "object") {
            const v =
              "customer_reservable_days_in_range" in row &&
              typeof (row as { customer_reservable_days_in_range: unknown }).customer_reservable_days_in_range ===
                "string"
                ? (row as { customer_reservable_days_in_range: string }).customer_reservable_days_in_range
                : Object.values(row)[0];
            if (typeof v === "string") {
              days.push(v.slice(0, 10));
            }
          }
        }
      }

      return new Response(JSON.stringify({ ok: true, days }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" }
      });
    }

    if (action === "sync-line-profile") {
      const body = (await req.json()) as SyncLineProfileBody;
      const token = getTokenFromBody(body);
      if (!token) {
        return new Response(JSON.stringify({ error: "token is required" }), {
          status: 400,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      }

      const tokenInfo = await verifyCustomerToken(supabase, token);
      try {
        const lineUser = await syncLineUserProfile(supabase, tokenInfo.line_user_id, {
          line_display_name: body.line_display_name,
          picture_url: body.picture_url
        });
        console.log(`[sync-line-profile] Updated profile for line_user_id: ${tokenInfo.line_user_id}`);
        return new Response(JSON.stringify({ ok: true, line_user: lineUser }), {
          status: 200,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      } catch (err) {
        const coded = asCodedError(err);
        if (coded) return codedResponse(coded);
        const errorMessage = err instanceof Error ? err.message : "unknown error";
        console.error(`[sync-line-profile] Failed for line_user_id: ${tokenInfo.line_user_id}`, errorMessage);
        return new Response(JSON.stringify({ error: errorMessage, error_code: errorMessage }), {
          status: 400,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      }
    }

    if (action === "get") {
      const body = (await req.json()) as GetBody;
      const token = getTokenFromBody(body);
      if (!token || !body.reservation_id) {
        return new Response(JSON.stringify({ error: "token and reservation_id are required" }), {
          status: 400,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      }

      const tokenInfo = await verifyCustomerToken(supabase, token);
      const { data, error } = await supabase
        .from("reservations")
        .select("*")
        .eq("id", body.reservation_id)
        .eq("line_user_id", tokenInfo.line_user_id)
        .maybeSingle();

      if (error || !data) {
        return new Response(
          JSON.stringify({
            error: EDGE_ERROR_RESERVATION_NOT_FOUND,
            error_code: EDGE_ERROR_RESERVATION_NOT_FOUND
          }),
          {
            status: 404,
            headers: { ...corsHeaders, "content-type": "application/json" }
          }
        );
      }

      return new Response(JSON.stringify({ ok: true, reservation: data }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" }
      });
    }

    if (action === "cancel") {
      const body = (await req.json()) as CancelBody;
      const token = getTokenFromBody(body);
      if (!token || !body.reservation_id) {
        return new Response(JSON.stringify({ error: "token and reservation_id are required" }), {
          status: 400,
          headers: { ...corsHeaders, "content-type": "application/json" }
        });
      }

      const tokenInfo = await verifyCustomerToken(supabase, token);
      await assertReservationNotSuspended(supabase, tokenInfo.line_user_id);
      const { data: reservation, error: reservationError } = await supabase
        .from("reservations")
        .select("id, deleted_at, line_user_id")
        .eq("id", body.reservation_id)
        .eq("line_user_id", tokenInfo.line_user_id)
        .maybeSingle();

      if (reservationError || !reservation) {
        return new Response(
          JSON.stringify({
            error: EDGE_ERROR_RESERVATION_NOT_FOUND,
            error_code: EDGE_ERROR_RESERVATION_NOT_FOUND
          }),
          {
            status: 404,
            headers: { ...corsHeaders, "content-type": "application/json" }
          }
        );
      }

      if (reservation.deleted_at) {
        return new Response(
          JSON.stringify({
            error: EDGE_ERROR_ALREADY_CANCELLED,
            error_code: EDGE_ERROR_ALREADY_CANCELLED
          }),
          {
            status: 409,
            headers: { ...corsHeaders, "content-type": "application/json" }
          }
        );
      }

      const nowIso = new Date().toISOString();
      const { error: updateError } = await supabase
        .from("reservations")
        .update({ deleted_at: nowIso })
        .eq("id", reservation.id);

      if (updateError) {
        throw new Error(updateError.message);
      }

      const { data: counter, error: counterError } = await supabase
        .from("customer_action_counters")
        .select("line_user_id, cancel_count, change_count")
        .eq("line_user_id", reservation.line_user_id)
        .maybeSingle();

      if (counterError) {
        throw new Error(counterError.message);
      }

      if (counter) {
        const { error: counterUpdateError } = await supabase
          .from("customer_action_counters")
          .update({ cancel_count: counter.cancel_count + 1 })
          .eq("line_user_id", reservation.line_user_id);
        if (counterUpdateError) {
          throw new Error(counterUpdateError.message);
        }
      } else {
        const { error: counterInsertError } = await supabase.from("customer_action_counters").insert({
          line_user_id: reservation.line_user_id,
          cancel_count: 1,
          change_count: 0
        });
        if (counterInsertError) {
          throw new Error(counterInsertError.message);
        }
      }

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" }
      });
    }

    return new Response(JSON.stringify({ error: "not found" }), {
      status: 404,
      headers: { ...corsHeaders, "content-type": "application/json" }
    });
  } catch (e) {
    const coded = asCodedError(e);
    if (coded) {
      console.error("[customer-reservation] Error:", coded.code);
      return codedResponse(coded);
    }
    const message = e instanceof Error ? e.message : "unknown error";
    const stack = e instanceof Error ? e.stack : undefined;
    console.error("[customer-reservation] Error:", message, stack);
    console.error("[customer-reservation] Error details:", {
      message,
      stack: stack?.substring(0, 500),
      url: req.url,
      method: req.method
    });

    let statusCode = 500;
    if (message === EDGE_ERROR_FRIEND_REQUIRED || message.includes("お友達登録が必要")) {
      statusCode = 403;
    } else if (message === EDGE_ERROR_LINE_USER_UNCONFIRMED || message.includes("LINEユーザーが確認できませんでした")) {
      statusCode = 400;
    } else if (message.includes("required")) {
      statusCode = 500;
    }

    return new Response(JSON.stringify({ error: message, error_code: message }), {
      status: statusCode,
      headers: { ...corsHeaders, "content-type": "application/json" }
    });
  }
});
