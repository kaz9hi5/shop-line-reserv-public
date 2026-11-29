import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { CodedError } from "./coded-error.ts";
import {
  EDGE_ERROR_FRIEND_REQUIRED,
  EDGE_ERROR_RESERVATION_SUSPENDED,
  EDGE_ERROR_LINE_USER_UNCONFIRMED,
  EDGE_ERROR_TOKEN_EXPIRED,
  EDGE_ERROR_TOKEN_INVALID,
  EDGE_ERROR_TOKEN_ISSUE_FAILED,
  EDGE_ERROR_TOKEN_VERIFY_FAILED
} from "./error-codes.ts";

export type CustomerTokenInfo = {
  line_user_id: string;
  expires_at: string;
};

export async function ensureLineUserIsFriend(
  supabase: SupabaseClient,
  lineUserId: string
): Promise<void> {
  const { data, error } = await supabase
    .from("line_users")
    .select("line_user_id, is_friend")
    .eq("line_user_id", lineUserId)
    .maybeSingle();

  if (error) {
    console.error(`[ensureLineUserIsFriend] Database error for line_user_id: ${lineUserId}`, error);
    throw new CodedError(EDGE_ERROR_LINE_USER_UNCONFIRMED);
  }

  // Webhook follow で登録された is_friend=true のみ許可（LIFF からの自動登録は行わない）
  if (!data || !data.is_friend) {
    console.error(
      `[ensureLineUserIsFriend] Not a friend: line_user_id: ${lineUserId}, found: ${Boolean(data)}, is_friend: ${data?.is_friend}`
    );
    throw new CodedError(EDGE_ERROR_FRIEND_REQUIRED, { status: 403 });
  }
}

export async function assertReservationNotSuspended(
  supabase: SupabaseClient,
  lineUserId: string
): Promise<void> {
  const { data, error } = await supabase
    .from("line_users")
    .select("reservation_suspended")
    .eq("line_user_id", lineUserId)
    .maybeSingle();

  if (error) {
    console.error(`[assertReservationNotSuspended] Database error for line_user_id: ${lineUserId}`, error);
    throw new CodedError(EDGE_ERROR_LINE_USER_UNCONFIRMED);
  }

  if (data?.reservation_suspended) {
    throw new CodedError(EDGE_ERROR_RESERVATION_SUSPENDED, { status: 403 });
  }
}

export async function issueCustomerToken(
  supabase: SupabaseClient,
  lineUserId: string,
  ttlMinutes: number
): Promise<CustomerTokenInfo & { token: string }> {
  await ensureLineUserIsFriend(supabase, lineUserId);
  await assertReservationNotSuspended(supabase, lineUserId);

  const token = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();

  const { error } = await supabase.from("customer_sessions").insert({
    token,
    line_user_id: lineUserId,
    expires_at: expiresAt
  });

  if (error) {
    throw new CodedError(EDGE_ERROR_TOKEN_ISSUE_FAILED, { status: 500 });
  }

  return { token, line_user_id: lineUserId, expires_at: expiresAt };
}

export async function verifyCustomerToken(
  supabase: SupabaseClient,
  token: string
): Promise<CustomerTokenInfo> {
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from("customer_sessions")
    .select("line_user_id, expires_at")
    .eq("token", token)
    .maybeSingle();

  if (error) {
    throw new CodedError(EDGE_ERROR_TOKEN_VERIFY_FAILED, { status: 401 });
  }

  if (!data) {
    throw new CodedError(EDGE_ERROR_TOKEN_INVALID, { status: 401 });
  }

  if (data.expires_at <= nowIso) {
    throw new CodedError(EDGE_ERROR_TOKEN_EXPIRED, { status: 401 });
  }

  return data;
}
