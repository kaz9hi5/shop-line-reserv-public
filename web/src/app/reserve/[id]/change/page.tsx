"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useReservation } from "@/contexts/ReservationContext";
import {
  CUSTOMER_ERROR_ALREADY_CANCELLED,
  CUSTOMER_ERROR_CANCEL_NOT_FOUND,
  CUSTOMER_ERROR_CHANGE_PARAMS_MISSING,
  CUSTOMER_ERROR_RESERVATION_LOAD_FAILED,
  CUSTOMER_ERROR_TOKEN_MISSING,
  describeCustomerError,
  presentCustomerError
} from "@/lib/customer-errors";
import { EDGE_WARNING_CHANGE_CLOSED } from "@/lib/edge-errors";
import { customerReservePath, getCustomerReservationById } from "@/lib/reservations";
import { getAppSettings } from "@/lib/settings";

export default function ChangeReservationPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { state, updateState } = useReservation();
  const reservationId = params.id as string;
  const cancelToken = searchParams.get("token");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function startChange() {
      if (!reservationId || !cancelToken) {
        setError(presentCustomerError(CUSTOMER_ERROR_CHANGE_PARAMS_MISSING));
        return;
      }
      if (!state.customerToken) {
        setError(presentCustomerError(CUSTOMER_ERROR_TOKEN_MISSING));
        return;
      }

      try {
        const [reservation, settings] = await Promise.all([
          getCustomerReservationById(state.customerToken, reservationId),
          getAppSettings()
        ]);
        if (cancelled) return;

        if (
          !reservation ||
          reservation.cancel_token !== cancelToken ||
          reservation.line_user_id !== state.lineUserId
        ) {
          setError(presentCustomerError(CUSTOMER_ERROR_CANCEL_NOT_FOUND));
          return;
        }
        if (reservation.deleted_at) {
          setError(presentCustomerError(CUSTOMER_ERROR_ALREADY_CANCELLED));
          return;
        }

        const startMs = Date.parse(reservation.start_at);
        const deadlineMs = startMs - settings.reservation_deadline_hours * 60 * 60 * 1000;
        if (!Number.isFinite(startMs) || Date.now() > deadlineMs) {
          setError(presentCustomerError(EDGE_WARNING_CHANGE_CLOSED));
          return;
        }

        updateState({
          treatmentId: undefined,
          treatmentSelection: undefined,
          date: undefined,
          time: undefined,
          userName: undefined,
          changingReservationId: reservation.id,
          changeCancelToken: cancelToken
        });
        router.replace(customerReservePath(state.lineUserId, reservation.id));
      } catch (err) {
        if (cancelled) return;
        setError(describeCustomerError(err, CUSTOMER_ERROR_RESERVATION_LOAD_FAILED).message);
      }
    }

    startChange();
    return () => {
      cancelled = true;
    };
  }, [cancelToken, reservationId, router, state.customerToken, state.lineUserId, updateState]);

  if (!error) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-slate-900 mx-auto mb-4"></div>
          <p className="text-slate-600">予約の変更を準備しています...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-xl shadow-sm p-6 text-center">
        <div className="text-4xl mb-4">⚠️</div>
        <h1 className="text-xl font-bold text-slate-900 mb-2">予約を変更できません</h1>
        <p className="text-slate-600 mb-6">{error}</p>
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
