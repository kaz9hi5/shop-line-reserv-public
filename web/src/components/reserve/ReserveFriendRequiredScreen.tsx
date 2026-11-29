"use client";

import { useState } from "react";
import {
  CUSTOMER_WARNING_FRIEND_ADD_DONE,
  CUSTOMER_WARNING_FRIEND_ADD_INCOMPLETE,
  CUSTOMER_WARNING_FRIEND_ADD_PENDING,
  customerErrorMessage,
  presentCustomerError
} from "@/lib/customer-errors";
import { EDGE_ERROR_FRIEND_REQUIRED } from "@/lib/edge-errors";
import { canUseLiffFriendship, requestLineFriendship, retryAfterFriendship } from "@/lib/line-friend-gate";

type ReserveFriendRequiredScreenProps = {
  /** 友だち追加後にトークン発行やユーザー取得を再試行する */
  onRetry?: () => Promise<void>;
};

/**
 * 予約フロー入口で友だち未登録のときに表示するブロック画面。
 */
export function ReserveFriendRequiredScreen({
  onRetry
}: ReserveFriendRequiredScreenProps) {
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const showFriendAddButton = canUseLiffFriendship();

  async function handleAddFriend() {
    if (!showFriendAddButton) return;

    setBusy(true);
    setStatusMessage(null);
    try {
      const isFriend = await requestLineFriendship();
      if (!isFriend) {
        setStatusMessage(presentCustomerError(CUSTOMER_WARNING_FRIEND_ADD_INCOMPLETE));
        return;
      }

      if (onRetry) {
        const ok = await retryAfterFriendship(onRetry);
        if (ok) return;
        setStatusMessage(presentCustomerError(CUSTOMER_WARNING_FRIEND_ADD_PENDING));
        return;
      }

      setStatusMessage(presentCustomerError(CUSTOMER_WARNING_FRIEND_ADD_DONE));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-xl shadow-sm p-6 text-center">
        <div className="text-4xl mb-4">👋</div>
        <h1 className="text-xl font-bold text-slate-900 mb-2">友だち追加が必要です</h1>
        <p className="text-slate-600 mb-2">{customerErrorMessage(EDGE_ERROR_FRIEND_REQUIRED)}</p>
        <p className="text-sm text-slate-500 mb-6">
          公式アカウントを友だち追加したあと、LINE のメニューから予約画面をもう一度開いてください。
        </p>
        {statusMessage ? (
          <p className="text-sm text-amber-700 bg-amber-50 rounded-lg px-3 py-2 mb-4">{statusMessage}</p>
        ) : null}
        <div className="flex flex-col gap-3">
          {showFriendAddButton ? (
            <button
              type="button"
              onClick={handleAddFriend}
              disabled={busy}
              className="inline-flex items-center justify-center rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {busy ? "処理中..." : "友だち追加する"}
            </button>
          ) : null}
          <a
            href="https://line.me/"
            className={[
              "inline-flex items-center justify-center rounded-xl px-6 py-3 text-sm font-semibold shadow-sm",
              showFriendAddButton
                ? "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                : "bg-slate-900 text-white hover:bg-slate-800"
            ].join(" ")}
          >
            LINEに戻る
          </a>
        </div>
      </div>
    </div>
  );
}
