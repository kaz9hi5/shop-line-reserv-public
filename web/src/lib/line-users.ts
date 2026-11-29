import type { Database } from "./database.types";
import { selectFromTable, updateTable } from "./admin-db-proxy";
import { INPUT_MAX_LENGTH } from "./input-validation";

type LineUser = Database["public"]["Tables"]["line_users"]["Row"];

/**
 * Get LINE user by LINE user ID
 */
export async function getLineUserById(lineUserId: string): Promise<LineUser | null> {
  try {
    const data = await selectFromTable<LineUser>("line_users", {
      where: { line_user_id: lineUserId, is_friend: true },
      limit: 1
    });
    return data && data.length > 0 ? data[0] : null;
  } catch (error) {
    console.error("Failed to fetch LINE user:", error);
    return null;
  }
}

/**
 * Check if LINE user exists and is a friend
 */
export async function isLineUserFriend(lineUserId: string): Promise<boolean> {
  const user = await getLineUserById(lineUserId);
  return user !== null && user.is_friend === true;
}

/** 予約作成時: line_users.name を予約用お名前で反映（既存と同じならスキップ） */
export async function updateLineUserBookingName(
  lineUserId: string,
  bookingName: string
): Promise<void> {
  const trimmed = bookingName.trim();
  if (!trimmed) return;
  if (trimmed.length > INPUT_MAX_LENGTH.reservation.userName) {
    throw new Error(
      `name must be <= ${INPUT_MAX_LENGTH.reservation.userName} characters`
    );
  }
  const existing = await getLineUserById(lineUserId);
  if (existing?.name?.trim() === trimmed) return;
  await updateTable("line_users", { name: trimmed }, { line_user_id: lineUserId });
}
