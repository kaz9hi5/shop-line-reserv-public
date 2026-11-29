import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

/** reservations.user_name と同じ上限 */
export const LINE_USER_BOOKING_NAME_MAX_LENGTH = 50;

/** 予約用お名前を line_users.name に反映（既存と同じなら更新しない） */
export async function updateLineUserBookingName(
  supabase: SupabaseClient,
  lineUserId: string,
  bookingName: string
): Promise<void> {
  const trimmed = bookingName.trim();
  if (!trimmed) {
    return;
  }
  if (trimmed.length > LINE_USER_BOOKING_NAME_MAX_LENGTH) {
    throw new Error(`name must be <= ${LINE_USER_BOOKING_NAME_MAX_LENGTH} characters`);
  }

  const { data: existing, error: loadError } = await supabase
    .from("line_users")
    .select("name")
    .eq("line_user_id", lineUserId)
    .eq("is_friend", true)
    .maybeSingle();
  if (loadError) {
    throw new Error(`Failed to load line_users: ${loadError.message}`);
  }
  if (existing?.name?.trim() === trimmed) {
    return;
  }

  const { error } = await supabase
    .from("line_users")
    .update({ name: trimmed })
    .eq("line_user_id", lineUserId)
    .eq("is_friend", true);

  if (error) {
    throw new Error(`Failed to update line_users.name: ${error.message}`);
  }
}
