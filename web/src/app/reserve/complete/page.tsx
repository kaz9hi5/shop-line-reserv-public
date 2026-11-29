"use client";

import { Suspense, useState, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { getCustomerReservationById } from "@/lib/reservations";
import { getTreatmentById } from "@/lib/treatments";
import { formatTreatmentDescription } from "@/lib/treatments";
import { formatReservationTreatmentPriceLine } from "@/lib/treatment-slot-duration";
import type { Reservation } from "@/lib/reservations";
import type { Treatment } from "@/lib/treatments";
import {
  CUSTOMER_ERROR_RESERVATION_ID_MISSING,
  CUSTOMER_ERROR_RESERVATION_LOAD_FAILED,
  CUSTOMER_ERROR_RESERVATION_NOT_FOUND,
  CUSTOMER_ERROR_TOKEN_MISSING,
  describeCustomerError,
  presentCustomerError
} from "@/lib/customer-errors";
import { useReservation } from "@/contexts/ReservationContext";
import { ReserveWizardPageShell } from "@/components/reserve/ReserveWizardPageShell";
import { closeReserveLiffWindow } from "@/lib/liff-profile-payload";

function getJstParts(date: Date) {
  const parts = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute")
  };
}

function CompletePageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const reservationId = searchParams.get("id");
  const changed = searchParams.get("changed") === "1";
  const { state } = useReservation();
  const [reservation, setReservation] = useState<Reservation | null>(null);
  const [treatment, setTreatment] = useState<Treatment | null>(null);
  const [loading, setLoading] = useState(true);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void closeReserveLiffWindow();
  }, []);

  useEffect(() => {
    async function loadReservation() {
      if (!reservationId) {
        setBlocked(true);
        setError(presentCustomerError(CUSTOMER_ERROR_RESERVATION_ID_MISSING));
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
        const reservationData = await getCustomerReservationById(state.customerToken, reservationId);
        if (!reservationData) {
          setBlocked(true);
          setError(presentCustomerError(CUSTOMER_ERROR_RESERVATION_NOT_FOUND));
          setLoading(false);
          return;
        }

        setReservation(reservationData);

        // 商品情報を取得（スナップショットから取得できない場合）
        if (reservationData.treatment_id) {
          const treatmentData = await getTreatmentById(reservationData.treatment_id);
          if (treatmentData) {
            setTreatment(treatmentData);
          }
        }
      } catch (err) {
        setBlocked(true);
        setError(describeCustomerError(err, CUSTOMER_ERROR_RESERVATION_LOAD_FAILED).message);
      } finally {
        setLoading(false);
      }
    }
    loadReservation();
  }, [reservationId, state.customerToken]);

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

  if (blocked || !reservation) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-xl shadow-sm p-6 text-center">
          <div className="text-4xl mb-4">⚠️</div>
          <h1 className="text-xl font-bold text-slate-900 mb-2">エラー</h1>
          {error ? <p className="text-slate-600 mb-6">{error}</p> : null}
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

  const startDate = new Date(reservation.start_at);
  const dateParts = getJstParts(startDate);
  const treatmentName = reservation.treatment_name_snapshot || treatment?.name || "—";
  const treatmentDescription = treatment?.description || "";
  const priceYen = reservation.treatment_price_yen_snapshot || treatment?.price_yen || 0;
  const treatmentPriceLine = formatReservationTreatmentPriceLine({
    treatment_quantity_snapshot: reservation.treatment_quantity_snapshot ?? "",
    treatment_price_yen_snapshot: priceYen
  });

  return (
    <ReserveWizardPageShell step={5}>
      <div className="bg-white rounded-xl shadow-sm p-6 text-center">
        <div className="text-6xl mb-4">✅</div>
        <h1 className="text-2xl font-bold text-slate-900 mb-2">{changed ? "予約を変更しました" : "予約完了"}</h1>
        <p className="text-slate-600 mb-6">
          {changed
            ? "予約内容を変更しました。LINEメッセージで確認できます。"
            : "予約が完了しました。LINEメッセージで確認できます。"}
        </p>

        <div className="bg-slate-50 rounded-lg p-4 mb-6 text-left space-y-3">
          <div>
            <p className="text-sm text-slate-500 mb-1">予約日時</p>
            <p className="text-base font-semibold text-slate-900">
              {dateParts.year}年{dateParts.month}月{dateParts.day}日 {dateParts.hour}:{dateParts.minute}
            </p>
          </div>
          <div>
            <p className="text-sm text-slate-500 mb-1">商品</p>
            <p className="text-base font-semibold text-slate-900 mb-1">{treatmentName}</p>
            {treatmentDescription && (
              <p className="text-sm text-slate-600 whitespace-pre-line">
                {formatTreatmentDescription(treatmentDescription)}
              </p>
            )}
            <p className="text-sm text-slate-600 mt-1">
              {treatmentPriceLine}
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <a
            href="https://line.me/"
            className="block w-full inline-flex items-center justify-center rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
          >
            LINEに戻る
          </a>
          <button
            onClick={() => router.push("/")}
            className="w-full inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            トップページに戻る
          </button>
        </div>
      </div>
    </ReserveWizardPageShell>
  );
}

export default function CompletePage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-slate-900 mx-auto mb-4"></div>
          <p className="text-slate-600">読み込み中...</p>
        </div>
      </div>
    }>
      <CompletePageContent />
    </Suspense>
  );
}
