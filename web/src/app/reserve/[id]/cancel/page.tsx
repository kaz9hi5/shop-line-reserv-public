"use client";

import { useEffect, useState } from "react";
import { useParams, useSearchParams, useRouter } from "next/navigation";
import { getCustomerReservationById, cancelCustomerReservation } from "@/lib/reservations";
import { formatReservationTreatmentPriceLine } from "@/lib/treatment-slot-duration";
import { getAppSettings } from "@/lib/settings";
import type { Reservation } from "@/lib/reservations";
import type { AppSettings } from "@/lib/settings";
import {
  CUSTOMER_ERROR_ALREADY_CANCELLED,
  CUSTOMER_ERROR_CANCEL_FAILED,
  CUSTOMER_ERROR_CANCEL_NOT_FOUND,
  CUSTOMER_ERROR_CANCEL_PARAMS_MISSING,
  CUSTOMER_ERROR_RESERVATION_LOAD_FAILED,
  CUSTOMER_ERROR_TOKEN_MISSING,
  describeCustomerError,
  presentCustomerError
} from "@/lib/customer-errors";
import { useReservation } from "@/contexts/ReservationContext";
import { closeReserveLiffWindow } from "@/lib/liff-profile-payload";

export default function CancelReservationPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const reservationId = params.id as string;
  const cancelToken = searchParams.get("token");
  const { state } = useReservation();

  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelled, setCancelled] = useState(false);

  useEffect(() => {
    async function loadData() {
      if (!reservationId || !cancelToken) {
        setBlocked(true);
        setError(presentCustomerError(CUSTOMER_ERROR_CANCEL_PARAMS_MISSING));
        setLoading(false);
        return;
      }
      if (!state.customerToken) {
        setBlocked(true);
        setError(presentCustomerError(CUSTOMER_ERROR_TOKEN_MISSING));
        setLoading(false);
        return;
      }

      try {
        // Load reservation and settings in parallel
        const [reservationData, settingsData] = await Promise.all([
          getCustomerReservationById(state.customerToken, reservationId),
          getAppSettings()
        ]);

        if (!reservationData || reservationData.cancel_token !== cancelToken) {
          setBlocked(true);
          setError(presentCustomerError(CUSTOMER_ERROR_CANCEL_NOT_FOUND));
          setLoading(false);
          return;
        }

        if (reservationData.deleted_at) {
          setBlocked(true);
          setError(presentCustomerError(CUSTOMER_ERROR_ALREADY_CANCELLED));
          setLoading(false);
          return;
        }

        setReservation(reservationData);
        setSettings(settingsData);
      } catch (err) {
        const described = describeCustomerError(err, CUSTOMER_ERROR_RESERVATION_LOAD_FAILED);
        setBlocked(true);
        setError(described.message);
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [reservationId, cancelToken, state.customerToken]);

  useEffect(() => {
    if (!cancelled) return;
    void closeReserveLiffWindow();
  }, [cancelled]);

  const handleCancel = async () => {
    if (!reservation || !state.customerToken) return;

    setCancelling(true);
    try {
      await cancelCustomerReservation(state.customerToken, reservation.id);
      setCancelled(true);
    } catch (err) {
      const described = describeCustomerError(err, CUSTOMER_ERROR_CANCEL_FAILED);
      if (described.message) {
        setBlocked(true);
        setError(described.message);
      }
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-slate-900 mx-auto mb-4"></div>
          <p className="text-slate-600">読み込み中...</p>
        </div>
      </div>
    );
  }

  if (blocked) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-xl shadow-sm p-6 text-center">
          <div className="text-4xl mb-4">⚠️</div>
          <h1 className="text-xl font-bold text-slate-900 mb-2">エラー</h1>
          {error ? <p className="text-slate-600 mb-6">{error}</p> : null}
          <button
            onClick={() => router.push("https://line.me/")}
            className="inline-flex items-center justify-center rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
          >
            LINEに戻る
          </button>
        </div>
      </div>
    );
  }

  if (cancelled) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-xl shadow-sm p-6 text-center">
          <div className="text-4xl mb-4">✅</div>
          <h1 className="text-xl font-bold text-slate-900 mb-2">キャンセル完了</h1>
          <p className="text-slate-600 mb-6">予約をキャンセルしました。LINEメッセージで確認できます。</p>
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

  if (!reservation || !settings) {
    return null;
  }

  const startAtMs = Date.parse(reservation.start_at);
  const deadlineMs = startAtMs - settings.reservation_deadline_hours * 60 * 60 * 1000;
  const startDate = new Date(startAtMs);
  const deadlinePassed = Date.now() > deadlineMs;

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

  const formatDate = (date: Date): string => {
    const { month, day, hour, minute } = getJstParts(date);
    return `${month}月${day}日 ${hour}:${minute}`;
  };

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4">
      <div className="max-w-md mx-auto bg-white rounded-xl shadow-sm p-6">
        <h1 className="text-2xl font-bold text-slate-900 mb-6">予約キャンセル</h1>

        {/* Reservation Details */}
        <div className="mb-6 space-y-3">
          <div>
            <p className="text-sm text-slate-500 mb-1">お名前</p>
            <p className="text-base font-semibold text-slate-900">{reservation.user_name}様</p>
          </div>
          <div>
            <p className="text-sm text-slate-500 mb-1">予約日時</p>
            <p className="text-base font-semibold text-slate-900">{formatDate(startDate)}</p>
          </div>
          <div>
            <p className="text-sm text-slate-500 mb-1">商品</p>
            <p className="text-base font-semibold text-slate-900">{reservation.treatment_name_snapshot}</p>
            <p className="text-sm text-slate-600 mt-1">
              {formatReservationTreatmentPriceLine({
                treatment_quantity_snapshot: reservation.treatment_quantity_snapshot ?? "",
                treatment_price_yen_snapshot: reservation.treatment_price_yen_snapshot
              })}
            </p>
          </div>
        </div>

        {/* Cancel Confirmation */}
        <div className="mb-6">
          <p className="text-sm text-slate-600">予約をキャンセルしてもよろしいですか？</p>
        </div>

        {/* Actions */}
        <div className="space-y-3">
          <button
            onClick={handleCancel}
            disabled={cancelling}
            className={`w-full inline-flex items-center justify-center rounded-xl px-6 py-3 text-sm font-semibold text-white shadow-sm ${deadlinePassed
                ? "bg-orange-600 hover:bg-orange-700"
                : "bg-red-600 hover:bg-red-700"
              } disabled:opacity-50 disabled:cursor-not-allowed`}
          >
            {cancelling ? (
              <>
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                キャンセル中...
              </>
            ) : deadlinePassed ? (
              "店に行けない"
            ) : (
              "キャンセルする"
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
