"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { useReservation } from "@/contexts/ReservationContext";
import { ReserveFriendRequiredScreen } from "@/components/reserve/ReserveFriendRequiredScreen";
import { getTreatments } from "@/lib/treatments";
import {
  changeCustomerReservation,
  checkReservationLimit,
  createCustomerReservation,
  customerReservePath,
  syncLineUserProfile
} from "@/lib/reservations";
import { buildLiffProfilePayloadForSync } from "@/lib/liff-profile-payload";
import { getAppSettings } from "@/lib/settings";
import { validateGuestCountSelection } from "@/lib/headcount-reservation";
import {
  CUSTOMER_ERROR_AUTH_MISSING,
  CUSTOMER_ERROR_LIMIT_CHECK_FAILED,
  CUSTOMER_ERROR_LIMIT_CHECK_FAILED_SHORT,
  CUSTOMER_ERROR_LINE_PROFILE_FAILED,
  CUSTOMER_ERROR_CHANGE_FAILED,
  CUSTOMER_ERROR_RESERVATION_CREATE_FAILED,
  CUSTOMER_ERROR_TOKEN_MISSING,
  customerErrorMessage,
  CustomerFlowError,
  describeCustomerError,
  logAppCode,
  presentCustomerError
} from "@/lib/customer-errors";
import {
  EDGE_ERROR_FRIEND_REQUIRED,
  EDGE_WARNING_CHANGE_UNCHANGED,
  EDGE_WARNING_DEADLINE_PASSED
} from "@/lib/edge-errors";
import { isFriendRequiredError } from "@/lib/line-friend-gate";
import {
  buildTreatmentsById,
  formatSelectionDisplayName,
  formatSelectionQuantitySnapshot,
  isTreatmentSelectionComplete,
  resolveSelectionSlotConsumption,
  resolveSelectionTotalPrice,
  type TreatmentCatalogItem
} from "@/lib/treatment-selection";
import { ReserveWizardPageShell } from "@/components/reserve/ReserveWizardPageShell";
import { isOutsideReservableDeadline, jstSlotStartMs } from "@/lib/time-slot-grid";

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

export default function NamePage() {
  const router = useRouter();
  const { state, updateState, clearState } = useReservation();
  const [userName, setUserName] = useState<string>(state.userName ?? "");
  const [lineDisplayName, setLineDisplayName] = useState<string>(state.lineDisplayName ?? "");
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [friendRequired, setFriendRequired] = useState(false);
  const [deadlineHours, setDeadlineHours] = useState<number>(24);
  const [headcountHourlyLimitMode, setHeadcountHourlyLimitMode] = useState<string>("per_reservation");
  const [treatmentsById, setTreatmentsById] = useState<Map<string, TreatmentCatalogItem>>(new Map());
  const leavingForCompleteRef = useRef(false);

  const selection = useMemo(() => state.treatmentSelection ?? [], [state.treatmentSelection]);
  const selectionReady = isTreatmentSelectionComplete(selection, treatmentsById);
  const primaryParentId = selection[0]?.parentId;
  const hasSlot = Boolean(state.date && state.time && selection.length > 0);

  const displayName = useMemo(
    () => (selectionReady ? formatSelectionDisplayName(selection, treatmentsById) : ""),
    [selection, selectionReady, treatmentsById]
  );
  const totalPrice = useMemo(
    () => (selectionReady ? resolveSelectionTotalPrice(selection, treatmentsById) : 0),
    [selection, selectionReady, treatmentsById]
  );
  const quantityLabel = useMemo(
    () => (selectionReady ? formatSelectionQuantitySnapshot(selection, treatmentsById) : ""),
    [selection, selectionReady, treatmentsById]
  );
  const slotConsumption = useMemo(
    () =>
      selectionReady
        ? resolveSelectionSlotConsumption(selection, treatmentsById, headcountHourlyLimitMode)
        : 1,
    [selection, selectionReady, treatmentsById, headcountHourlyLimitMode]
  );

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (leavingForCompleteRef.current) return;
      if (!state.date || !state.time || selection.length === 0) {
        router.push(customerReservePath(state.lineUserId, state.changingReservationId));
        return;
      }

      const token = state.customerToken;
      if (!token) {
        setLoadFailed(true);
        setError(presentCustomerError(CUSTOMER_ERROR_AUTH_MISSING));
        setLoading(false);
        return;
      }

      try {
        const liffPayload = await buildLiffProfilePayloadForSync();
        const [treatmentRows, settings, profileSync] = await Promise.all([
          getTreatments(),
          getAppSettings(),
          syncLineUserProfile(token, liffPayload)
        ]);
        if (cancelled) return;

        setTreatmentsById(buildTreatmentsById(treatmentRows as TreatmentCatalogItem[]));
        setDeadlineHours(settings.reservation_deadline_hours);
        setHeadcountHourlyLimitMode(settings.headcount_hourly_limit_mode ?? "per_reservation");

        const syncedDisplayName = profileSync.line_user.line_display_name?.trim() || "";
        setLineDisplayName(syncedDisplayName);
        setUserName((current) => {
          const kept = current.trim();
          if (kept) return kept;
          return profileSync.line_user.name?.trim() || "";
        });
        if (syncedDisplayName) {
          updateState({ lineDisplayName: syncedDisplayName });
        }
        setReady(true);
      } catch (err) {
        if (cancelled) return;
        if (isFriendRequiredError(err)) {
          logAppCode(EDGE_ERROR_FRIEND_REQUIRED);
          setFriendRequired(true);
          return;
        }
        setLoadFailed(true);
        setError(describeCustomerError(err, CUSTOMER_ERROR_LINE_PROFILE_FAILED).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [
    selection,
    state.customerToken,
    state.date,
    state.time,
    state.lineUserId,
    state.changingReservationId,
    router,
    updateState
  ]);

  async function retryAfterFriendAdded() {
    const token = state.customerToken;
    if (!token) {
      throw new CustomerFlowError(EDGE_ERROR_FRIEND_REQUIRED);
    }
    const liffPayload = await buildLiffProfilePayloadForSync();
    const [treatmentRows, settings, profileSync] = await Promise.all([
      getTreatments(),
      getAppSettings(),
      syncLineUserProfile(token, liffPayload)
    ]);
    setTreatmentsById(buildTreatmentsById(treatmentRows as TreatmentCatalogItem[]));
    setDeadlineHours(settings.reservation_deadline_hours);
    setHeadcountHourlyLimitMode(settings.headcount_hourly_limit_mode ?? "per_reservation");
    const syncedDisplayName = profileSync.line_user.line_display_name?.trim() || "";
    setLineDisplayName(syncedDisplayName);
    setUserName((current) => current.trim() || profileSync.line_user.name?.trim() || "");
    if (syncedDisplayName) {
      updateState({ lineDisplayName: syncedDisplayName });
    }
    setFriendRequired(false);
    setReady(true);
  }

  function leaveForComplete(path: string) {
    leavingForCompleteRef.current = true;
    clearState();
    router.push(path);
  }

  const handleSubmit = async () => {
    const trimmedName = userName.trim();
    if (!selectionReady || !state.date || !state.time || !trimmedName || !primaryParentId) {
      return;
    }
    if (!state.customerToken) {
      setError(presentCustomerError(CUSTOMER_ERROR_TOKEN_MISSING));
      return;
    }

    try {
      const settings = await getAppSettings();
      if (
        isOutsideReservableDeadline(
          state.date,
          state.time,
          new Date(),
          settings.reservation_deadline_hours
        )
      ) {
        setError(presentCustomerError(EDGE_WARNING_DEADLINE_PASSED));
        return;
      }
      const guestError = validateGuestCountSelection(selection, treatmentsById, settings);
      if (guestError) {
        setError(presentCustomerError(guestError.code, guestError.params));
        return;
      }

      const limitCheck = await checkReservationLimit(
        state.date,
        state.time,
        slotConsumption,
        state.changingReservationId
      );
      if (limitCheck.isLimitReached) {
        const code = limitCheck.code ?? "LIMIT_REACHED";
        setError(
          code === CUSTOMER_ERROR_LIMIT_CHECK_FAILED
            ? (limitCheck.reason ?? customerErrorMessage(CUSTOMER_ERROR_LIMIT_CHECK_FAILED))
            : presentCustomerError(code, limitCheck.params)
        );
        return;
      }
    } catch (err) {
      setError(describeCustomerError(err, CUSTOMER_ERROR_LIMIT_CHECK_FAILED_SHORT).message);
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const startAt = new Date(jstSlotStartMs(state.date, state.time));
      const lineDisplayNameForDb = lineDisplayName.trim();

      const payload = {
        user_name: trimmedName,
        line_user_id: state.lineUserId,
        treatment_id: primaryParentId,
        start_at: startAt.toISOString(),
        via: "web" as const,
        treatment_selection: selection,
        ...(lineDisplayNameForDb ? { line_display_name: lineDisplayNameForDb } : {})
      };
      const changingId = state.changingReservationId;
      const changeToken = state.changeCancelToken;
      const lineUserId = state.lineUserId;

      if (changingId) {
        if (!changeToken) {
          setError(presentCustomerError(CUSTOMER_ERROR_CHANGE_FAILED));
          return;
        }
        const changed = await changeCustomerReservation(state.customerToken, {
          reservationId: changingId,
          cancelToken: changeToken,
          reservation: payload
        });
        if (changed.unchanged) {
          setError(presentCustomerError(EDGE_WARNING_CHANGE_UNCHANGED));
          return;
        }
        leaveForComplete(
          `/reserve/complete?id=${changed.reservation.id}&line_user_id=${lineUserId}&changed=1`
        );
        return;
      }

      const reservation = await createCustomerReservation(state.customerToken, payload);

      leaveForComplete(`/reserve/complete?id=${reservation.id}&line_user_id=${lineUserId}`);
    } catch (err) {
      if (isFriendRequiredError(err)) {
        logAppCode(EDGE_ERROR_FRIEND_REQUIRED);
        setFriendRequired(true);
        return;
      }
      setError(
        describeCustomerError(
          err,
          state.changingReservationId
            ? CUSTOMER_ERROR_CHANGE_FAILED
            : CUSTOMER_ERROR_RESERVATION_CREATE_FAILED
        ).message
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (leavingForCompleteRef.current || loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-slate-900 mx-auto mb-4"></div>
          <p className="text-slate-600">読み込み中...</p>
        </div>
      </div>
    );
  }

  if (friendRequired) {
    return <ReserveFriendRequiredScreen onRetry={retryAfterFriendAdded} />;
  }

  if (loadFailed && !ready) {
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

  if (!hasSlot || !state.date || !state.time) {
    return null;
  }

  const slotMs = jstSlotStartMs(state.date, state.time);
  const dateParts = getJstParts(new Date(slotMs));
  const deadlineDate = new Date(slotMs - deadlineHours * 60 * 60 * 1000);
  const deadlinePassed = isOutsideReservableDeadline(state.date, state.time, new Date(), deadlineHours);
  const deadlineParts = getJstParts(deadlineDate);
  const deadlineText = deadlinePassed
    ? customerErrorMessage(EDGE_WARNING_DEADLINE_PASSED)
    : `予約・変更できる期限：${deadlineParts.month}/${deadlineParts.day} ${deadlineParts.hour}:${deadlineParts.minute} まで`;

  return (
    <ReserveWizardPageShell step={4}>
      <div className="bg-white rounded-xl shadow-sm p-6">
        <h1 className="text-2xl font-bold text-slate-900 mb-4">お名前の確認</h1>

        <ul className="mb-6 space-y-2 text-sm text-slate-600">
          <li className="flex gap-2">
            <span className="shrink-0 text-slate-400" aria-hidden>
              •
            </span>
            <span>
              <span className="font-medium text-slate-800">お名前</span>
              ：苗字や来店時に使う呼び名です。
            </span>
          </li>
          <li className="flex gap-2">
            <span className="shrink-0 text-slate-400" aria-hidden>
              •
            </span>
            <span>
              <span className="font-medium text-slate-800">LINE表示名</span>
              ：店舗からLINE予約で使う呼び名です（友だち追加時のLINE名を取得。変更は自由）。
            </span>
          </li>
        </ul>

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-semibold text-slate-700 mb-2">
              お名前 <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              placeholder="お名前を入力してください"
              maxLength={50}
              className="w-full h-12 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
            />
            <p className="mt-1 text-xs text-slate-500">最大50文字</p>
          </div>

          {lineDisplayName ? (
            <div>
              <p className="text-sm font-semibold text-slate-700 mb-1">LINE表示名</p>
              <p className="text-base text-slate-800">{lineDisplayName}</p>
              <p className="mt-1 text-xs text-slate-500">
                店舗での照合用に予約情報へ保存します（予約用のお名前とは別です）
              </p>
            </div>
          ) : null}
        </div>

        <div className="mt-6 space-y-4 border-t border-slate-100 pt-6">
          <h2 className="text-lg font-bold text-slate-900">予約内容</h2>
          {selectionReady ? (
            <div>
              <p className="text-sm text-slate-500 mb-1">商品</p>
              <p className="text-base font-semibold text-slate-900 mb-1">{displayName}</p>
              {quantityLabel ? <p className="text-sm text-slate-600">{quantityLabel}</p> : null}
              <p className="text-sm text-slate-600 mt-1">合計 ¥{totalPrice.toLocaleString("ja-JP")}</p>
            </div>
          ) : null}
          <div>
            <p className="text-sm text-slate-500 mb-1">予約日時</p>
            <p className="text-base font-semibold text-slate-900">
              {dateParts.year}年{dateParts.month}月{dateParts.day}日 {dateParts.hour}:{dateParts.minute}
            </p>
          </div>
          <div className={deadlinePassed ? "p-4 bg-slate-100 rounded-lg" : "p-4 bg-blue-50 rounded-lg"}>
            <p className={deadlinePassed ? "text-sm text-slate-800" : "text-sm text-blue-900"}>{deadlineText}</p>
          </div>
        </div>

        {error ? (
          <div className="mt-4 p-4 bg-red-50 rounded-lg">
            <p className="text-sm text-red-900">{error}</p>
          </div>
        ) : null}

        <div className="mt-6 flex gap-3">
          <button
            type="button"
            onClick={() => {
              updateState({ userName: userName.trim(), lineDisplayName: lineDisplayName.trim() || undefined });
              router.back();
            }}
            disabled={submitting}
            className="flex-1 inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            戻る
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting || !userName.trim() || !selectionReady || deadlinePassed}
            className="flex-1 inline-flex items-center justify-center rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? (
              <>
                <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                確定中...
              </>
            ) : (
              state.changingReservationId ? "変更を確定する" : "予約を確定する"
            )}
          </button>
        </div>
      </div>
    </ReserveWizardPageShell>
  );
}
