"use client";

import liff from "@line/liff";
import { CustomerFlowError } from "@/lib/customer-errors";
import { EDGE_ERROR_FRIEND_REQUIRED, EDGE_ERROR_RESERVATION_SUSPENDED } from "@/lib/edge-errors";

export function isFriendRequiredError(error: unknown): boolean {
  if (error instanceof CustomerFlowError) return error.code === EDGE_ERROR_FRIEND_REQUIRED;
  if (!(error instanceof Error)) return false;
  const msg = error.message;
  return msg === EDGE_ERROR_FRIEND_REQUIRED || msg === "FRIEND_REQUIRED" || msg.includes("お友達登録が必要");
}

export function isReservationSuspendedError(error: unknown): boolean {
  if (error instanceof CustomerFlowError) return error.code === EDGE_ERROR_RESERVATION_SUSPENDED;
  if (!(error instanceof Error)) return false;
  return error.message === EDGE_ERROR_RESERVATION_SUSPENDED;
}

/** LIFF 内ブラウザで公式の友だち追加サブウィンドウを表示できるか */
export function canUseLiffFriendship(): boolean {
  return typeof window !== "undefined" && liff.isInClient();
}

/**
 * LIFF 公式 API で友だち追加を促す。
 * 操作結果は getFriendship で確認する（requestFriendship の戻り値では判別不可）。
 */
export async function requestLineFriendship(): Promise<boolean> {
  if (!canUseLiffFriendship()) return false;
  try {
    await liff.requestFriendship();
    const { friendFlag } = await liff.getFriendship();
    return friendFlag;
  } catch (err) {
    console.error("[requestLineFriendship] failed:", err);
    return false;
  }
}

/** Webhook 反映待ちを想定し、友だち追加後の再試行を行う */
export async function retryAfterFriendship(
  retry: () => Promise<void>,
  options?: { maxAttempts?: number; delayMs?: number }
): Promise<boolean> {
  const maxAttempts = options?.maxAttempts ?? 5;
  const delayMs = options?.delayMs ?? 1500;

  for (let i = 0; i < maxAttempts; i++) {
    if (i > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    try {
      await retry();
      return true;
    } catch (err) {
      if (!isFriendRequiredError(err)) throw err;
    }
  }
  return false;
}
