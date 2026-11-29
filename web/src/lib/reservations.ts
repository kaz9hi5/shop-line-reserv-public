import {
  CUSTOMER_ERROR_LIMIT_CHECK_FAILED,
  CUSTOMER_WARNING_DAILY_LIMIT,
  CUSTOMER_WARNING_HOURLY_LIMIT,
  CustomerFlowError,
  customerErrorMessage,
  presentCustomerError,
  resolveCustomerApiError,
  type CustomerErrorParams
} from "./customer-errors";
import { EDGE_ERROR_RESERVATION_NOT_FOUND, EDGE_WARNING_CHANGE_UNCHANGED } from "./edge-errors";
import type { Database } from "./database.types";
import type { AdminReservation } from "@/components/admin/reservationTypes";
import { selectFromTable, insertIntoTable, updateTable, deleteFromTable, callRpc } from "./admin-db-proxy";
import { getAppSettings, getReservationLimitOverride } from "./settings";
import { effectiveReservationLimits } from "./reservation-limit-summary";
import { parseHeadcountHourlyLimitMode, resolveSlotConsumption } from "./headcount-reservation";
import { getTreatments } from "./treatments";
import {
  buildReservationTreatmentItemRows,
  buildTreatmentsById,
  formatSelectionDisplayName,
  formatSelectionQuantitySnapshot,
  resolveSelectionDurationMinutes,
  resolveSelectionSlotConsumption,
  resolveSelectionTotalPrice,
  selectionFingerprint,
  selectionFromReservationItems,
  type TreatmentCatalogItem,
  type TreatmentSelectionEntry
} from "./treatment-selection";
import { updateLineUserBookingName } from "./line-users";

type LineUser = Database["public"]["Tables"]["line_users"]["Row"];

export type Reservation = Database["public"]["Tables"]["reservations"]["Row"];
type ReservationInsert = Database["public"]["Tables"]["reservations"]["Insert"];
type ReservationCreatePayload = ReservationInsert & {
  treatment_name_snapshot?: string;
  treatment_duration_minutes_snapshot?: number;
  treatment_price_yen_snapshot?: number;
  treatment_quantity_snapshot?: string;
};
type ReservationUpdate = Database["public"]["Tables"]["reservations"]["Update"];

export type CustomerReservationCreateInput = ReservationInsert & {
  treatment_selection?: TreatmentSelectionEntry[];
};

type CustomerTokenResponse = {
  token: string;
  expires_at: string;
};

function getCustomerFunctionUrl(): string {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL is not set");
  }
  return `${supabaseUrl}/functions/v1/customer-reservation`;
}

async function callCustomerFunction<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const url = `${getCustomerFunctionUrl()}/${path}`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify(body)
    });

    const json = (await res.json().catch(() => ({}))) as {
      error?: unknown;
      error_code?: unknown;
      error_params?: unknown;
    };
    if (!res.ok || json.error) {
      const resolved = resolveCustomerApiError(json);
      throw new CustomerFlowError(resolved.code, resolved.params);
    }
    return json as T;
  } catch (err) {
    if (err instanceof CustomerFlowError) throw err;
    throw err instanceof Error ? err : new Error("CUSTOMER_REQUEST_FAILED");
  }
}

export async function issueCustomerToken(lineUserId: string): Promise<CustomerTokenResponse> {
  return callCustomerFunction<CustomerTokenResponse>("issue-token", { line_user_id: lineUserId });
}

export type SyncLineUserProfileResult = {
  line_user: {
    line_user_id: string;
    line_display_name: string | null;
    picture_url: string | null;
    name: string | null;
    channel_id: string | null;
  };
};

/** LIFF getProfile の値で line_users を同期する。表示名と画像 URL は取得のたびに上書きする */
export async function syncLineUserProfile(
  token: string,
  liffProfile?: { line_display_name?: string; picture_url?: string }
): Promise<SyncLineUserProfileResult> {
  const body: Record<string, string> = { token };
  if (liffProfile?.line_display_name) {
    body.line_display_name = liffProfile.line_display_name;
  }
  if (liffProfile?.picture_url) {
    body.picture_url = liffProfile.picture_url;
  }
  return callCustomerFunction<SyncLineUserProfileResult>("sync-line-profile", body);
}

export async function createCustomerReservation(
  token: string,
  reservation: CustomerReservationCreateInput
): Promise<Reservation> {
  const data = await callCustomerFunction<{ reservation: Reservation }>("create", {
    token,
    reservation
  });
  return data.reservation;
}

export type CustomerReservationChangeResult =
  | { unchanged: true }
  | { unchanged: false; reservation: Reservation };

/** 予約変更。メニューと開始日時が同じときは、お名前とLINE表示名だけが違っていても更新しない */
export async function changeCustomerReservation(
  token: string,
  input: {
    reservationId: string;
    cancelToken: string;
    reservation: CustomerReservationCreateInput;
  }
): Promise<CustomerReservationChangeResult> {
  const data = await callCustomerFunction<{ unchanged?: boolean; reservation?: Reservation }>("change", {
    token,
    reservation_id: input.reservationId,
    cancel_token: input.cancelToken,
    reservation: input.reservation
  });
  if (data.unchanged) return { unchanged: true };
  if (!data.reservation) {
    throw new CustomerFlowError("CUSTOMER_ERROR_CHANGE_FAILED");
  }
  return { unchanged: false, reservation: data.reservation };
}

export function customerReservePath(lineUserId: string, changingReservationId?: string): string {
  const params = new URLSearchParams({ line_user_id: lineUserId });
  if (changingReservationId) params.set("change", changingReservationId);
  return `/reserve?${params.toString()}`;
}

export type ReservationTimeBlock = Pick<Reservation, "start_at" | "end_at">;

export async function getCustomerReservationsByDateRange(
  token: string,
  startDate: Date,
  endDate: Date
): Promise<Reservation[]> {
  const data = await callCustomerFunction<{ reservations: Reservation[] }>("list", {
    token,
    start_at: startDate.toISOString(),
    end_at: endDate.toISOString()
  });
  return data.reservations || [];
}

/** 空き枠計算用: 期間と重なる全予約の start_at/end_at（トークン検証後、個人情報なし） */
export async function getReservationBlocksForDateRange(
  token: string,
  startDate: Date,
  endDate: Date,
  excludeReservationId?: string
): Promise<ReservationTimeBlock[]> {
  const data = await callCustomerFunction<{ reservations: ReservationTimeBlock[] }>("list", {
    token,
    start_at: startDate.toISOString(),
    end_at: endDate.toISOString(),
    for_availability: true,
    ...(excludeReservationId ? { exclude_reservation_id: excludeReservationId } : {})
  });
  return data.reservations || [];
}

/** カレンダー用: 指定期間で「1枠以上予約可能」な暦日（YYYY-MM-DD）をサーバー RPC で取得 */
export async function getReservableCalendarDays(
  token: string,
  treatmentId: string,
  startDateYmd: string,
  endDateYmd: string,
  durationMinutes?: number,
  slotConsumption?: number,
  excludeReservationId?: string
): Promise<string[]> {
  const data = await callCustomerFunction<{ days: string[] }>("reservable-calendar", {
    token,
    treatment_id: treatmentId,
    start_date: startDateYmd,
    end_date: endDateYmd,
    ...(durationMinutes != null ? { duration_minutes: durationMinutes } : {}),
    ...(slotConsumption != null ? { slot_consumption: slotConsumption } : {}),
    ...(excludeReservationId ? { exclude_reservation_id: excludeReservationId } : {})
  });
  return data.days ?? [];
}

export async function getCustomerReservationById(
  token: string,
  reservationId: string
): Promise<Reservation | null> {
  try {
    const data = await callCustomerFunction<{ reservation: Reservation }>("get", {
      token,
      reservation_id: reservationId
    });
    return data.reservation;
  } catch (error) {
    if (error instanceof CustomerFlowError && error.code === EDGE_ERROR_RESERVATION_NOT_FOUND) return null;
    throw error;
  }
}

export async function cancelCustomerReservation(token: string, reservationId: string): Promise<void> {
  await callCustomerFunction("cancel", { token, reservation_id: reservationId });
}

/**
 * Convert Supabase Reservation to AdminReservation
 */
export function toAdminReservation(reservation: Reservation): AdminReservation {
  const startDate = new Date(reservation.start_at);
  const year = startDate.getFullYear();
  const month = String(startDate.getMonth() + 1).padStart(2, "0");
  const day = String(startDate.getDate()).padStart(2, "0");
  const dateYmd = `${year}-${month}-${day}`;

  const hours = String(startDate.getHours()).padStart(2, "0");
  const minutes = String(startDate.getMinutes()).padStart(2, "0");
  const time = `${hours}:${minutes}`;

  return {
    id: reservation.id,
    dateYmd,
    time,
    name: reservation.user_name,
    lineUserId: reservation.line_user_id,
    lineDisplayName: reservation.line_display_name || undefined,
    menu: reservation.treatment_name_snapshot || "—",
    durationMinutes: reservation.treatment_duration_minutes_snapshot,
    priceYen: reservation.treatment_price_yen_snapshot,
    via: reservation.via === "phone" ? "phone" : reservation.via === "admin" ? "admin" : "web",
    arrivedAt: reservation.arrived_at || undefined
  };
}

/**
 * Get reservations for a specific date range (via Edge Function)
 */
export async function getReservationsByDateRange(
  startDate: Date,
  endDate: Date
): Promise<Reservation[]> {
  const start = startDate.toISOString();
  const end = endDate.toISOString();

  try {
    const data = await selectFromTable<Reservation>("reservations", {
      where: {
        deleted_at: null
      },
      order: { column: "start_at", ascending: true }
    });

    // Filter by date range (Edge Function doesn't support complex where conditions yet)
    return (data || []).filter((r) => {
      const startAt = new Date(r.start_at);
      return startAt >= startDate && startAt < endDate;
    });
  } catch (error) {
    throw new Error(`Failed to fetch reservations: ${error instanceof Error ? error.message : "Unknown error"}`);
  }
}

/**
 * Get reservations for a specific date (YYYY-MM-DD)
 */
export async function getReservationsByDate(date: Date): Promise<Reservation[]> {
  const startOfDay = new Date(date);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(date);
  endOfDay.setHours(23, 59, 59, 999);

  return getReservationsByDateRange(startOfDay, endOfDay);
}

/**
 * Get AdminReservations for a specific date
 */
export async function getAdminReservationsByDate(date: Date): Promise<AdminReservation[]> {
  const reservations = await getReservationsByDate(date);
  return reservations.map(toAdminReservation);
}

/**
 * Get a single reservation by ID (via Edge Function)
 */
export async function getReservationById(id: string): Promise<Reservation | null> {
  try {
    const data = await selectFromTable<Reservation>("reservations", {
      where: { id, deleted_at: null },
      limit: 1
    });
    return data && data.length > 0 ? data[0] : null;
  } catch (error) {
    // If error occurs, assume not found
    return null;
  }
}

/**
 * Get a single reservation by ID and cancel token (for cancel page)
 */
export async function getReservationByIdAndToken(
  id: string,
  token: string
): Promise<Reservation | null> {
  try {
    const data = await selectFromTable<Reservation>("reservations", {
      where: { id, cancel_token: token, deleted_at: null },
      limit: 1
    });
    return data && data.length > 0 ? data[0] : null;
  } catch (error) {
    // If error occurs, assume not found
    return null;
  }
}

/**
 * Create a new reservation (via Edge Function)
 * Checks reservation limit before creating
 */
export async function createReservation(
  reservation: ReservationCreatePayload,
  options?: { excludeReservationId?: string }
): Promise<Reservation> {
  // Check reservation limit before creating
  const startAt = new Date(reservation.start_at);
  const dateYmd = `${startAt.getFullYear()}-${String(startAt.getMonth() + 1).padStart(2, "0")}-${String(startAt.getDate()).padStart(2, "0")}`;
  const time = `${String(startAt.getHours()).padStart(2, "0")}:${String(startAt.getMinutes()).padStart(2, "0")}`;
  
  const slotConsumption =
    reservation.slot_consumption ??
    (await computeSlotConsumptionForTreatmentId(reservation.treatment_id));

  const limitCheck = await checkReservationLimit(
    dateYmd,
    time,
    slotConsumption,
    options?.excludeReservationId
  );
  if (limitCheck.isLimitReached) {
    throw new Error(limitCheck.reason || "予約上限に達しています");
  }

  try {
    const data = await insertIntoTable<Reservation>("reservations", {
      ...reservation,
      slot_consumption: slotConsumption
    });
    return data;
  } catch (error) {
    console.error("[createReservation] Error:", error);
    throw new Error(`Failed to create reservation: ${error instanceof Error ? error.message : "Unknown error"}`);
  }
}

/**
 * Create reservation from AdminReservation data
 */
export async function createReservationFromAdmin(
  adminReservation: AdminReservation,
  selection: TreatmentSelectionEntry[],
  lineUserId: string,
  options?: { replacesReservationId?: string; excludeReservationId?: string }
): Promise<Reservation> {
  if (selection.length === 0) {
    throw new Error("商品（メニュー）を選択してください。");
  }

  const [treatments, settings] = await Promise.all([getTreatments(), getAppSettings()]);
  const treatmentsById = buildTreatmentsById(treatments as TreatmentCatalogItem[]);
  const firstParentId = selection[0]?.parentId;
  if (!firstParentId || !treatmentsById.has(firstParentId)) {
    throw new Error("商品（メニュー）を選択してください。");
  }

  const defaultSlotMinutes = settings.default_slot_duration_minutes ?? 60;
  const durationMinutes = resolveSelectionDurationMinutes(selection, treatmentsById, defaultSlotMinutes);
  const slotConsumption = resolveSelectionSlotConsumption(
    selection,
    treatmentsById,
    settings.headcount_hourly_limit_mode
  );
  const totalPrice = resolveSelectionTotalPrice(selection, treatmentsById);
  const nameSnapshot = formatSelectionDisplayName(selection, treatmentsById);
  const quantitySnapshot = formatSelectionQuantitySnapshot(selection, treatmentsById);

  const [year, month, day] = adminReservation.dateYmd.split("-").map(Number);
  const [hours, minutes] = adminReservation.time.split(":").map(Number);
  const startAt = new Date(year, month - 1, day, hours, minutes);

  const reservationData: ReservationCreatePayload = {
    user_name: adminReservation.name,
    line_user_id: lineUserId,
    treatment_id: firstParentId,
    start_at: startAt.toISOString(),
    via: adminReservation.via || "admin",
    slot_consumption: slotConsumption,
    treatment_name_snapshot: nameSnapshot,
    treatment_duration_minutes_snapshot: durationMinutes,
    treatment_price_yen_snapshot: totalPrice,
    treatment_quantity_snapshot: quantitySnapshot,
    ...(options?.replacesReservationId
      ? { replaces_reservation_id: options.replacesReservationId }
      : {})
  };
  const lineDisplayName = adminReservation.lineDisplayName?.trim();
  if (lineDisplayName) {
    reservationData.line_display_name = lineDisplayName;
  }

  let created: Reservation;
  try {
    created = await createReservation(reservationData, {
      excludeReservationId: options?.excludeReservationId
    });
  } catch (err) {
    console.error("[createReservationFromAdmin] createReservation error:", err);
    throw err;
  }

  try {
    const rows = buildReservationTreatmentItemRows(created.id, selection, treatmentsById);
    for (const row of rows) {
      await insertIntoTable("reservation_treatment_items", row);
    }
  } catch (err) {
    await updateTable("reservations", { deleted_at: new Date().toISOString() }, { id: created.id }).catch(
      (rollbackError) => {
        console.error("[createReservationFromAdmin] rollback failed:", rollbackError);
      }
    );
    throw err instanceof Error ? err : new Error("予約明細の保存に失敗しました");
  }

  await updateLineUserBookingName(lineUserId, adminReservation.name);
  return created;
}

/**
 * Update reservation (change): logical delete old + create new
 */
export async function changeReservation(
  oldReservationId: string,
  newReservation: AdminReservation,
  selection: TreatmentSelectionEntry[],
  lineUserId: string
): Promise<Reservation> {
  // Get old reservation to get LINE user ID
  const oldReservation = await getReservationById(oldReservationId);
  if (!oldReservation) {
    throw new Error("Old reservation not found");
  }

  const storedItems = await selectFromTable<{
    treatment_id: string;
    parent_treatment_id: string | null;
    guest_count: number | null;
    sort_order: number;
  }>("reservation_treatment_items", {
    where: { reservation_id: oldReservationId },
    order: { column: "sort_order", ascending: true }
  });
  const sameSelection =
    selectionFingerprint(selectionFromReservationItems(storedItems ?? [])) ===
    selectionFingerprint(selection);
  const [year, month, day] = newReservation.dateYmd.split("-").map(Number);
  const [hours, minutes] = newReservation.time.split(":").map(Number);
  const nextStart = new Date(year, month - 1, day, hours, minutes);
  const prevStart = new Date(oldReservation.start_at);
  const sameStart =
    prevStart.getFullYear() === nextStart.getFullYear() &&
    prevStart.getMonth() === nextStart.getMonth() &&
    prevStart.getDate() === nextStart.getDate() &&
    prevStart.getHours() === nextStart.getHours() &&
    prevStart.getMinutes() === nextStart.getMinutes();
  if (sameSelection && sameStart) {
    const message = customerErrorMessage(EDGE_WARNING_CHANGE_UNCHANGED);
    throw new Error(message || "メニューまたは日時を変更してください。お名前とLINE表示名だけの変更はできません。");
  }

  // 新しい予約を先に作り、元の予約は変更による置き換えとして論理削除する
  const newRes = await createReservationFromAdmin(newReservation, selection, lineUserId, {
    replacesReservationId: oldReservationId,
    excludeReservationId: oldReservationId
  });

  try {
    await updateTable("reservations", {
      deleted_at: new Date().toISOString(),
      replaced_by_reservation_id: newRes.id
    }, { id: oldReservationId });
  } catch (error) {
    await deleteFromTable("reservation_treatment_items", { reservation_id: newRes.id }).catch(
      (rollbackError) => {
        console.error("[changeReservation] item rollback failed:", rollbackError);
      }
    );
    await deleteFromTable("reservations", { id: newRes.id }).catch((rollbackError) => {
      console.error("[changeReservation] rollback failed:", rollbackError);
    });
    throw new Error(`Failed to delete old reservation: ${error instanceof Error ? error.message : "Unknown error"}`);
  }

  // Increment change count (not cancel count)
  const { incrementChangeCount } = await import("./counters");
  await incrementChangeCount(oldReservation.line_user_id);

  return newRes;
}

/**
 * Update a reservation (logical delete + create new for changes)
 */
export async function updateReservation(
  id: string,
  updates: ReservationUpdate
): Promise<Reservation> {
  const rows = await updateTable<Reservation>(
    "reservations",
    updates as Record<string, any>,
    { id }
  );
  const data = rows[0];
  if (!data) {
    throw new Error("Failed to update reservation");
  }

  return data;
}

/**
 * Calculate cancellation deadline for a reservation
 * Returns the deadline date/time (reservation start_at - deadline_hours)
 */
export function calculateCancelDeadline(
  reservationStartAt: Date,
  deadlineHours: number
): Date {
  const deadline = new Date(reservationStartAt);
  deadline.setHours(deadline.getHours() - deadlineHours);
  return deadline;
}

/**
 * Check if cancellation deadline has passed
 */
export function isCancelDeadlinePassed(
  reservationStartAt: Date,
  deadlineHours: number
): boolean {
  const deadline = calculateCancelDeadline(reservationStartAt, deadlineHours);
  const now = new Date();
  return now > deadline;
}

/**
 * Cancel a reservation (logical delete via Edge Function)
 */
export async function cancelReservation(id: string): Promise<void> {
  // Get reservation to get LINE user ID for counter
  const reservation = await getReservationById(id);
  if (!reservation) {
    throw new Error("Reservation not found");
  }

  try {
    await updateTable("reservations", {
      deleted_at: new Date().toISOString()
    }, { id });

    // Increment cancel count (import dynamically to avoid circular dependency)
    const { incrementCancelCount } = await import("./counters");
    await incrementCancelCount(reservation.line_user_id);
  } catch (error) {
    throw new Error(`Failed to cancel reservation: ${error instanceof Error ? error.message : "Unknown error"}`);
  }
}

/**
 * Mark reservation as arrived and reset counters (via Edge Function)
 */
export async function markReservationArrived(reservationId: string): Promise<void> {
  try {
    await callRpc("mark_arrived_and_reset_counts", {
      p_reservation_id: reservationId
    });
  } catch (error) {
    throw new Error(`Failed to mark reservation as arrived: ${error instanceof Error ? error.message : "Unknown error"}`);
  }
}

/**
 * Get reservations with reserved dates for calendar display
 */
export async function getReservedDates(
  year: number,
  month: number
): Promise<Set<string>> {
  const startDate = new Date(year, month, 1);
  const endDate = new Date(year, month + 1, 0, 23, 59, 59, 999);

  const reservations = await getReservationsByDateRange(startDate, endDate);

  const dates = new Set<string>();
  for (const reservation of reservations) {
    const date = new Date(reservation.start_at);
    const ymd = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    dates.add(ymd);
  }

  return dates;
}

/**
 * Count reservations for a specific date (YYYY-MM-DD)
 */
export async function countReservationsByDate(
  dateYmd: string,
  excludeReservationId?: string
): Promise<number> {
  const date = new Date(dateYmd + "T00:00:00");
  const reservations = await getReservationsByDate(date);
  return reservations.filter((reservation) => reservation.id !== excludeReservationId).length;
}

/**
 * Sum slot_consumption for a specific date and time (YYYY-MM-DD HH:mm)
 * 暦時間（例: 10:00〜10:59）に start_at がある予約の slot_consumption 合計
 */
export async function sumSlotConsumptionByDateTime(
  dateYmd: string,
  time: string,
  excludeReservationId?: string
): Promise<number> {
  const [hours] = time.split(":").map(Number);
  const startOfHour = new Date(dateYmd + `T${String(hours).padStart(2, "0")}:00:00`);
  const endOfHour = new Date(startOfHour);
  endOfHour.setHours(endOfHour.getHours() + 1);

  const dayDate = new Date(dateYmd + "T00:00:00");
  const reservations = await getReservationsByDate(dayDate);

  return reservations
    .filter((r) => r.id !== excludeReservationId)
    .filter((r) => {
      const startAt = new Date(r.start_at);
      return startAt >= startOfHour && startAt < endOfHour;
    })
    .reduce((sum, r) => sum + (r.slot_consumption ?? 1), 0);
}

export async function computeSlotConsumptionForTreatmentId(treatmentId: string): Promise<number> {
  const [settings, treatments] = await Promise.all([getAppSettings(), getTreatments()]);
  const treatmentsById = buildTreatmentsById(treatments as TreatmentCatalogItem[]);
  const mode = parseHeadcountHourlyLimitMode(settings.headcount_hourly_limit_mode);
  return resolveSlotConsumption(mode, [treatmentId], treatmentsById);
}

/**
 * Check if reservation limit is reached for a specific date and time
 * Returns { isLimitReached: boolean, reason?: string, code?: string, params?: CustomerErrorParams }
 */
export async function checkReservationLimit(
  dateYmd: string,
  time: string,
  slotConsumption = 1,
  excludeReservationId?: string
): Promise<{
  isLimitReached: boolean;
  reason?: string;
  code?: string;
  params?: CustomerErrorParams;
}> {
  try {
    const settings = await getAppSettings();
    
    // If no limit mode is set, no limit
    if (!settings.reservation_limit_mode) {
      return { isLimitReached: false };
    }

    const mode = settings.reservation_limit_mode;
    const overrideRow = await getReservationLimitOverride(dateYmd);
    const { dailyLimit, hourlyLimit } = effectiveReservationLimits(
      {
        dailyLimit: settings.reservation_daily_limit,
        hourlyLimit: settings.reservation_hourly_limit,
        limitMode: mode
      },
      overrideRow
        ? { enabled: true, dailyLimit: overrideRow.daily_limit, hourlyLimit: overrideRow.hourly_limit }
        : { enabled: false }
    );

    const prospective = Math.max(slotConsumption, 1);
    const dailyCount = await countReservationsByDate(dateYmd, excludeReservationId);
    const hourlyUsed = await sumSlotConsumptionByDateTime(dateYmd, time, excludeReservationId);

    // Check limits based on mode
    if (mode === "daily") {
      if (dailyLimit !== null && dailyCount >= dailyLimit) {
        return limitReached(CUSTOMER_WARNING_DAILY_LIMIT, { limit: dailyLimit, current: dailyCount });
      }
    } else if (mode === "hourly") {
      if (hourlyLimit !== null && hourlyUsed + prospective > hourlyLimit) {
        return limitReached(CUSTOMER_WARNING_HOURLY_LIMIT, { limit: hourlyLimit, current: hourlyUsed });
      }
    } else if (mode === "both") {
      // Check both limits - if either is reached, limit is reached
      // If there's a conflict, daily takes precedence (as per requirements)
      if (dailyLimit !== null && dailyCount >= dailyLimit) {
        return limitReached(CUSTOMER_WARNING_DAILY_LIMIT, { limit: dailyLimit, current: dailyCount });
      }
      if (hourlyLimit !== null && hourlyUsed + prospective > hourlyLimit) {
        return limitReached(CUSTOMER_WARNING_HOURLY_LIMIT, { limit: hourlyLimit, current: hourlyUsed });
      }
    }

    return { isLimitReached: false };
  } catch {
    return {
      isLimitReached: true,
      code: CUSTOMER_ERROR_LIMIT_CHECK_FAILED,
      reason: presentCustomerError(CUSTOMER_ERROR_LIMIT_CHECK_FAILED) ?? undefined
    };
  }
}

function limitReached(
  code: string,
  params: CustomerErrorParams
): {
  isLimitReached: true;
  code: string;
  params: CustomerErrorParams;
  reason?: string;
} {
  return {
    isLimitReached: true,
    code,
    params,
    reason: customerErrorMessage(code, params) ?? undefined
  };
}

/**
 * Check if reservation limit is reached for a specific date (for daily limit check)
 * Returns { isLimitReached: boolean, reason?: string, code?: string, params?: CustomerErrorParams }
 */
export async function checkReservationLimitForDate(
  dateYmd: string
): Promise<{
  isLimitReached: boolean;
  reason?: string;
  code?: string;
  params?: CustomerErrorParams;
}> {
  try {
    const settings = await getAppSettings();
    
    // If no limit mode is set or mode is hourly only, no daily limit
    if (!settings.reservation_limit_mode || settings.reservation_limit_mode === "hourly") {
      return { isLimitReached: false };
    }

    const overrideRow = await getReservationLimitOverride(dateYmd);
    const { dailyLimit } = effectiveReservationLimits(
      {
        dailyLimit: settings.reservation_daily_limit,
        hourlyLimit: settings.reservation_hourly_limit,
        limitMode: settings.reservation_limit_mode
      },
      overrideRow
        ? { enabled: true, dailyLimit: overrideRow.daily_limit, hourlyLimit: overrideRow.hourly_limit }
        : { enabled: false }
    );
    if (dailyLimit === null) {
      return { isLimitReached: false };
    }

    const dailyCount = await countReservationsByDate(dateYmd);
    if (dailyCount >= dailyLimit) {
      return limitReached("DAILY_LIMIT", { limit: dailyLimit, current: dailyCount });
    }

    return { isLimitReached: false };
  } catch {
    return {
      isLimitReached: true,
      code: CUSTOMER_ERROR_LIMIT_CHECK_FAILED,
      reason: presentCustomerError(CUSTOMER_ERROR_LIMIT_CHECK_FAILED) ?? undefined
    };
  }
}

/**
 * Search LINE user IDs and related information from line_users table
 * Used for autocomplete/search in admin reservation creation
 */
export async function searchLineUsers(query: string): Promise<Array<{
  lineUserId: string;
  name: string;
  lineDisplayName?: string;
  pictureUrl?: string;
  lastReservationDate?: string;
  lastReservationDateTime?: string;
  isSelectable: boolean;
}>> {
  if (!query || query.trim().length < 2) {
    return [];
  }

  try {
    // Get all LINE users from line_users table (is_friend=true only)
    const lineUsers = await selectFromTable<LineUser>("line_users", {
      where: {
        is_friend: true
      },
      order: { column: "created_at", ascending: false },
      limit: 1000
    });

    const queryLower = query.toLowerCase().trim();
    // Get current time in Asia/Tokyo timezone
    const now = new Date();
    const getJstParts = (date: Date) => {
      const parts = new Intl.DateTimeFormat("ja-JP", {
        timeZone: "Asia/Tokyo",
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      }).formatToParts(date);
      const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
      return {
        year: get("year"),
        month: get("month"),
        day: get("day"),
        hour: get("hour"),
        minute: get("minute")
      };
    };
    const nowJstParts = getJstParts(now);
    const nowJst = new Date(
      parseInt(nowJstParts.year),
      parseInt(nowJstParts.month) - 1,
      parseInt(nowJstParts.day),
      parseInt(nowJstParts.hour),
      parseInt(nowJstParts.minute)
    );
    
    const matches: Array<{
      lineUserId: string;
      name: string;
      lineDisplayName?: string;
      pictureUrl?: string;
      lastReservationDate?: string;
      lastReservationDateTime?: string;
      isSelectable: boolean;
    }> = [];

    // Search by name or line display name
    for (const lineUser of lineUsers) {
      const matchesQuery =
        lineUser.name?.toLowerCase().includes(queryLower) ||
        lineUser.line_display_name?.toLowerCase().includes(queryLower);

      if (matchesQuery) {
        // Get future reservations (not deleted, start_at > now)
        const futureReservations = await selectFromTable<Reservation>("reservations", {
          where: {
            line_user_id: lineUser.line_user_id,
            deleted_at: null
          },
          order: { column: "start_at", ascending: false },
          limit: 1
        });

        // Check if there's a future reservation (using Asia/Tokyo timezone)
        let hasFutureReservation = false;
        let lastReservationDateTime: string | undefined;
        if (futureReservations.length > 0) {
          const reservationStartAt = new Date(futureReservations[0].start_at);
          // Convert reservation start_at to JST for comparison
          const reservationJstParts = getJstParts(reservationStartAt);
          const reservationJst = new Date(
            parseInt(reservationJstParts.year),
            parseInt(reservationJstParts.month) - 1,
            parseInt(reservationJstParts.day),
            parseInt(reservationJstParts.hour),
            parseInt(reservationJstParts.minute)
          );
          
          // Compare in JST
          if (reservationJst > nowJst) {
            hasFutureReservation = true;
            // Format: YYYY-MM-DD HH:mm (JST)
            lastReservationDateTime = `${reservationJstParts.year}-${reservationJstParts.month.padStart(2, "0")}-${reservationJstParts.day.padStart(2, "0")} ${reservationJstParts.hour.padStart(2, "0")}:${reservationJstParts.minute.padStart(2, "0")}`;
          }
        }

        // Format lastReservationDate in JST
        let lastReservationDate: string | undefined;
        if (futureReservations.length > 0) {
          const reservationStartAt = new Date(futureReservations[0].start_at);
          const reservationJstParts = getJstParts(reservationStartAt);
          lastReservationDate = `${reservationJstParts.year}-${reservationJstParts.month.padStart(2, "0")}-${reservationJstParts.day.padStart(2, "0")}`;
        }

        matches.push({
          lineUserId: lineUser.line_user_id,
          name: lineUser.name || "",
          lineDisplayName: lineUser.line_display_name || undefined,
          pictureUrl: lineUser.picture_url || undefined,
          lastReservationDate,
          lastReservationDateTime,
          isSelectable: !hasFutureReservation // 未来の予約がある場合は選択不可
        });
      }
    }

    // Return up to 10 matches, sorted by last reservation date (most recent first)
    return matches
      .sort((a, b) => {
        if (!a.lastReservationDate) return 1;
        if (!b.lastReservationDate) return -1;
        return b.lastReservationDate.localeCompare(a.lastReservationDate);
      })
      .slice(0, 10);
  } catch (error) {
    console.error("Failed to search LINE users:", error);
    return [];
  }
}

