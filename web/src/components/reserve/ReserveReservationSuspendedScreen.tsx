"use client";

import { customerErrorMessage } from "@/lib/customer-errors";
import { EDGE_ERROR_RESERVATION_SUSPENDED } from "@/lib/edge-errors";

/**
 * 予約停止中のお客様が予約画面を開いたときに表示する案内。
 */
export function ReserveReservationSuspendedScreen() {
  const message = customerErrorMessage(EDGE_ERROR_RESERVATION_SUSPENDED);

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-xl shadow-sm p-6 text-center">
        <div className="text-4xl mb-4">🙇</div>
        <h1 className="text-xl font-bold text-slate-900 mb-2">予約を受け付けていません</h1>
        {message ? <p className="text-slate-600 mb-6">{message}</p> : null}
        <a
          href="https://line.me/"
          className="inline-flex items-center justify-center rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
        >
          LINEに戻る
        </a>
      </div>
    </div>
  );
}
