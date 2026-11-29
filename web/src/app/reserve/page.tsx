"use client";

import { useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useReservation } from "@/contexts/ReservationContext";
import { getTreatments } from "@/lib/treatments";
import { formatTreatmentDescription } from "@/lib/treatments";
import {
  getReservableCalendarDays,
  getReservationBlocksForDateRange,
  checkReservationLimit
} from "@/lib/reservations";
import { getBusinessHoursForDate } from "@/lib/availability";
import { runWithConcurrency } from "@/lib/concurrency";
import { getAppSettings } from "@/lib/settings";
import {
  effectiveHeadcountForEntry,
  entryUsesGuestCountInput,
  headcountMaxFromSettings,
  validateGuestCountSelection,
  type HeadcountLimitSettings
} from "@/lib/headcount-reservation";
import {
  CUSTOMER_ERROR_RESERVABLE_DAYS_FAILED,
  CUSTOMER_ERROR_SETTINGS_LOAD_FAILED,
  CUSTOMER_ERROR_TIME_SLOT_LOAD_FAILED,
  CUSTOMER_ERROR_TREATMENTS_LOAD_FAILED,
  CUSTOMER_WARNING_MENU_REQUIRED,
  CUSTOMER_WARNING_NO_RESERVABLE_DAYS,
  customerErrorMessage,
  CustomerFlowError,
  describeCustomerError,
  logAppCode,
  presentCustomerError,
  type CustomerErrorRef
} from "@/lib/customer-errors";
import { EDGE_ERROR_TOKEN_EXPIRED, EDGE_ERROR_TOKEN_INVALID } from "@/lib/edge-errors";
import { CustomerFontSizePicker } from "@/components/reserve/CustomerFontSize";
import {
  ReserveWizardStepIndicator,
  type ReserveWizardStep
} from "@/components/reserve/ReserveWizardStepIndicator";
import {
  parseCustomerSlotIntervalMinutes,
  type CustomerSlotIntervalMinutes
} from "@/lib/business-hours-time";
import {
  buildCustomerTimeSlotGrid,
  collectTimesForLimitCheck,
  hasSelectableTimeSlot,
  slotGridColsClass,
  type CustomerTimeSlotRow
} from "@/lib/time-slot-grid";
import {
  formatTreatmentCustomerPriceLine,
  resolveTreatmentSlotDurationMinutes
} from "@/lib/treatment-slot-duration";
import {
  MAX_PARENT_TREATMENTS,
  buildTreatmentsById,
  formatSelectionDisplayName,
  getRootTreatments,
  isTreatmentSelectionComplete,
  resolveSelectionDurationMinutes,
  resolveSelectionSlotConsumption,
  resolveSelectionTotalPrice,
  setAdditionalGuestCount,
  toggleChildSelection,
  toggleParentSelectionWithAutoGuest,
  listOptionChipChildren,
  type TreatmentCatalogItem
} from "@/lib/treatment-selection";
import type { Treatment } from "@/lib/treatments";

function startOfWeekMonday(d: Date) {
  const date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = date.getDay(); // 0 Sun .. 6 Sat
  const diff = (day + 6) % 7; // Monday=0
  date.setDate(date.getDate() - diff);
  return date;
}

function formatYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getJstDate(date: Date): Date {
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
  return new Date(
    parseInt(get("year")),
    parseInt(get("month")) - 1,
    parseInt(get("day")),
    parseInt(get("hour")),
    parseInt(get("minute"))
  );
}

function isPastDate(date: Date): boolean {
  const now = getJstDate(new Date());
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const targetDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return targetDate < today;
}

const WEEKDAYS = ["月", "火", "水", "木", "金", "土", "日"] as const;

/** checkReservationLimit などの同時呼び出し上限 */
const CUSTOMER_FETCH_CONCURRENCY = 3;

export default function ReservePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { state, updateState, isComplete } = useReservation();
  const changeQueryId = searchParams.get("change");
  const excludeReservationId =
    changeQueryId && changeQueryId === state.changingReservationId
      ? state.changingReservationId
      : undefined;
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [loadingTreatments, setLoadingTreatments] = useState(true);
  const [timeSlotRows, setTimeSlotRows] = useState<CustomerTimeSlotRow[]>([]);
  const [loadingTimes, setLoadingTimes] = useState(false);
  const [defaultOpenTime, setDefaultOpenTime] = useState("09:00");
  const [defaultCloseTime, setDefaultCloseTime] = useState("18:00");
  const [reservableDates, setReservableDates] = useState<Set<string>>(new Set());
  const [loadingReservableDates, setLoadingReservableDates] = useState(false);
  const [calendarFailure, setCalendarFailure] = useState<{
    code: string;
    message: string | null;
  } | null>(null);
  const [sameDayLeadMinutes, setSameDayLeadMinutes] = useState<number>(90);
  const [reservationDeadlineHours, setReservationDeadlineHours] = useState(24);
  const [defaultSlotDurationMinutes, setDefaultSlotDurationMinutes] = useState<number>(60);
  const [slotIntervalMinutes, setSlotIntervalMinutes] = useState<CustomerSlotIntervalMinutes>(15);
  const [currentWeekStart, setCurrentWeekStart] = useState(() => startOfWeekMonday(new Date()));
  const [calendarReloadNonce, setCalendarReloadNonce] = useState(0);
  const [wizardStep, setWizardStep] = useState<ReserveWizardStep>(1);
  const [wizardBootstrapped, setWizardBootstrapped] = useState(false);
  const [menuStepTouched, setMenuStepTouched] = useState(false);
  const [limitSettings, setLimitSettings] = useState<HeadcountLimitSettings | null>(null);

  useEffect(() => {
    if (!changeQueryId && state.changingReservationId) {
      updateState({ changingReservationId: undefined, changeCancelToken: undefined });
    }
  }, [changeQueryId, state.changingReservationId, updateState]);

  // 商品一覧を取得
  useEffect(() => {
    async function loadTreatments() {
      try {
        const data = await getTreatments();
        setTreatments(data);
      } catch {
        presentCustomerError(CUSTOMER_ERROR_TREATMENTS_LOAD_FAILED);
      } finally {
        setLoadingTreatments(false);
      }
    }
    loadTreatments();
  }, []);

  const selection = state.treatmentSelection ?? [];
  const [hourlyLimit, setHourlyLimit] = useState<number | null>(null);
  const maxAdditionalGuests = Math.max((hourlyLimit ?? 1) - 1, 0);
  const treatmentsById = buildTreatmentsById(treatments as TreatmentCatalogItem[]);
  const hasSelection = isTreatmentSelectionComplete(selection, treatmentsById);
  const primaryParentId = selection[0]?.parentId;
  const rootTreatments = getRootTreatments(treatments as TreatmentCatalogItem[]);
  const selectionDuration = hasSelection
    ? resolveSelectionDurationMinutes(selection, treatmentsById, defaultSlotDurationMinutes)
    : defaultSlotDurationMinutes;
  const [headcountHourlyLimitMode, setHeadcountHourlyLimitMode] = useState<string>("per_reservation");
  const selectionSlotConsumption = hasSelection
    ? resolveSelectionSlotConsumption(selection, treatmentsById, headcountHourlyLimitMode)
    : 1;

  const menuIssue: CustomerErrorRef | null = !hasSelection
    ? { code: CUSTOMER_WARNING_MENU_REQUIRED }
    : !limitSettings
      ? null
      : validateGuestCountSelection(selection, treatmentsById, limitSettings);
  const menuValidationMessage = menuIssue
    ? customerErrorMessage(menuIssue.code, menuIssue.params)
    : null;
  const menuStepReady = hasSelection && limitSettings !== null && menuIssue === null;

  const maxReachableStep: ReserveWizardStep = !menuStepReady ? 1 : state.date ? 3 : 2;

  useEffect(() => {
    if (wizardBootstrapped || loadingTreatments) return;
    if (!hasSelection) {
      setWizardStep(1);
    } else if (!state.date) {
      setWizardStep(2);
    } else {
      setWizardStep(3);
    }
    setWizardBootstrapped(true);
  }, [
    wizardBootstrapped,
    loadingTreatments,
    hasSelection,
    state.date,
    state.time
  ]);

  useEffect(() => {
    if (!menuStepReady && wizardStep > 1) {
      setWizardStep(1);
    }
  }, [menuStepReady, wizardStep]);

  const goToWizardStep = (step: ReserveWizardStep) => {
    if (step === 1) {
      setWizardStep(1);
      return;
    }
    if (step === 2 && menuStepReady) {
      updateState({ time: undefined });
      setWizardStep(2);
      return;
    }
    if (step === 3 && menuStepReady && state.date) {
      setWizardStep(3);
    }
  };

  const handleMenuStepNext = () => {
    setMenuStepTouched(true);
    if (!menuStepReady) {
      if (menuIssue) console.error(menuIssue.code);
      return;
    }
    setMenuStepTouched(false);
    setWizardStep(2);
  };

  // 日付カレンダー表示用に、2週間内で「1枠以上予約可能な時間がある日付」を算出（RPC が営業日判定も含む）
  useEffect(() => {
    let cancelled = false;

    async function loadReservableDates() {
      if (!hasSelection || !primaryParentId || !state.customerToken) {
        setReservableDates(new Set());
        setCalendarFailure(null);
        setLoadingReservableDates(false);
        return;
      }

      setLoadingReservableDates(true);
      setCalendarFailure(null);
      try {
        const rangeStart = new Date(currentWeekStart);
        rangeStart.setHours(0, 0, 0, 0);
        const rangeEndDate = new Date(rangeStart);
        rangeEndDate.setDate(rangeEndDate.getDate() + 13);
        const startYmd = formatYmd(rangeStart);
        const endYmd = formatYmd(rangeEndDate);

        const rpcDays = await getReservableCalendarDays(
          state.customerToken!,
          primaryParentId,
          startYmd,
          endYmd,
          selectionDuration,
          selectionSlotConsumption,
          excludeReservationId
        );
        const rpcSet = new Set(rpcDays);

        const dates = Array.from({ length: 14 }, (_, i) => {
          const date = new Date(currentWeekStart);
          date.setDate(date.getDate() + i);
          return date;
        });

        const ymds = dates
          .map((date) => {
            const ymd = formatYmd(date);
            if (isPastDate(date)) return null;
            if (!rpcSet.has(ymd)) return null;
            return ymd;
          })
          .filter((v): v is string => v !== null);

        if (!cancelled) {
          setReservableDates(new Set(ymds));
        }
      } catch (error) {
        if (!cancelled) {
          setCalendarFailure(describeCustomerError(error, CUSTOMER_ERROR_RESERVABLE_DAYS_FAILED));
        }
      } finally {
        if (!cancelled) {
          setLoadingReservableDates(false);
        }
      }
    }

    loadReservableDates();
    return () => {
      cancelled = true;
    };
  }, [
    hasSelection,
    primaryParentId,
    state.customerToken,
    currentWeekStart,
    selectionDuration,
    selectionSlotConsumption,
    calendarReloadNonce,
    excludeReservationId
  ]);

  // 設定を取得（デフォルト営業時間・当日リード）
  useEffect(() => {
    async function loadSettings() {
      try {
        const settings = await getAppSettings();
        setDefaultOpenTime(settings.default_open_time);
        setDefaultCloseTime(settings.default_close_time);
        setSameDayLeadMinutes(settings.customer_same_day_lead_minutes ?? 90);
        setReservationDeadlineHours(settings.reservation_deadline_hours ?? 24);
        setDefaultSlotDurationMinutes(settings.default_slot_duration_minutes ?? 60);
        setSlotIntervalMinutes(parseCustomerSlotIntervalMinutes(settings.customer_slot_interval_minutes));
        setHeadcountHourlyLimitMode(settings.headcount_hourly_limit_mode ?? "per_reservation");
        setHourlyLimit(headcountMaxFromSettings(settings));
        setLimitSettings({
          reservation_limit_mode: settings.reservation_limit_mode,
          reservation_hourly_limit: settings.reservation_hourly_limit,
          headcount_hourly_limit_mode: settings.headcount_hourly_limit_mode
        });
      } catch {
        presentCustomerError(CUSTOMER_ERROR_SETTINGS_LOAD_FAILED);
      }
    }
    loadSettings();
  }, []);

  // 日付選択時に時刻グリッドを構築
  useEffect(() => {
    if (hasSelection && state.date && state.customerToken) {
      async function loadTimeSlotGrid() {
        setLoadingTimes(true);
        try {
          const date = new Date(state.date! + "T00:00:00");
          const endDate = new Date(date);
          endDate.setDate(endDate.getDate() + 1);
          const [dayBusinessHours, reservations] = await Promise.all([
            getBusinessHoursForDate(date),
            getReservationBlocksForDateRange(
              state.customerToken!,
              date,
              endDate,
              excludeReservationId
            )
          ]);
          const displayedAt = new Date();
          const duration = selectionDuration;

          const timesForLimitCheck = collectTimesForLimitCheck({
            defaultOpenTime,
            defaultCloseTime,
            dayBusinessHours,
            dateYmd: state.date!,
            treatmentDurationMinutes: duration,
            reservations,
            sameDayLeadMinutes,
            reservationDeadlineHours,
            displayedAt,
            slotIntervalMinutes
          });

          const limitResults = await runWithConcurrency(
            timesForLimitCheck,
            CUSTOMER_FETCH_CONCURRENCY,
            async (time) => {
              const check = await checkReservationLimit(
                state.date!,
                time,
                selectionSlotConsumption,
                excludeReservationId
              );
              return { time, ok: !check.isLimitReached };
            }
          );
          const checks = new Map(limitResults.map((r) => [r.time, r.ok]));

          const rows = buildCustomerTimeSlotGrid({
            defaultOpenTime,
            defaultCloseTime,
            dayBusinessHours,
            dateYmd: state.date!,
            treatmentDurationMinutes: duration,
            reservations,
            sameDayLeadMinutes,
            reservationDeadlineHours,
            displayedAt,
            limitChecks: checks,
            slotIntervalMinutes
          });
          setTimeSlotRows(rows);
        } catch (error) {
          if (error instanceof CustomerFlowError) logAppCode(error.code);
          else logAppCode(CUSTOMER_ERROR_TIME_SLOT_LOAD_FAILED);
          setTimeSlotRows([]);
        } finally {
          setLoadingTimes(false);
        }
      }
      loadTimeSlotGrid();
    } else {
      setTimeSlotRows([]);
      setLoadingTimes(false);
    }
  }, [
    hasSelection,
    state.date,
    state.customerToken,
    sameDayLeadMinutes,
    reservationDeadlineHours,
    defaultOpenTime,
    defaultCloseTime,
    slotIntervalMinutes,
    selectionDuration,
    selectionSlotConsumption,
    excludeReservationId
  ]);

  // 週の日付を生成
  const weekDates: Date[] = [];
  for (let i = 0; i < 14; i++) {
    const date = new Date(currentWeekStart);
    date.setDate(date.getDate() + i);
    weekDates.push(date);
  }

  // 表示範囲（2週間）内に「1枠以上予約可能」な日が1日でもあるか
  const hasBusinessDaysInRange = weekDates.some((date) => {
    const ymd = formatYmd(date);
    return reservableDates.has(ymd);
  });

  const handleNext = () => {
    if (isComplete) {
      router.push("/reserve/name");
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4">
      <div className="max-w-md mx-auto space-y-6">
        <h1 className="text-2xl font-bold text-slate-900">{excludeReservationId ? "予約変更" : "予約"}</h1>
        {excludeReservationId ? (
          <p className="text-sm text-slate-600">
            メニューと日時を選び直してください。お名前は、登録済みの名前があるときはその名前から始まります。
          </p>
        ) : null}

        <ReserveWizardStepIndicator
          current={wizardStep}
          maxReachable={maxReachableStep}
          onGoToStep={goToWizardStep}
        />

        {wizardStep === 1 ? <CustomerFontSizePicker /> : null}

        {/* Step 1: メニュー（人数含む） */}
        {wizardStep === 1 ? (
          <div className="bg-white rounded-xl shadow-sm p-6">
            <h2 className="text-lg font-semibold text-slate-900 mb-1">メニューを選ぶ</h2>
            {hasSelection ? (
              <p className="mb-4 text-sm text-slate-600">
                {formatSelectionDisplayName(selection, treatmentsById)} ・ 合計 ¥
                {resolveSelectionTotalPrice(selection, treatmentsById).toLocaleString("ja-JP")}
              </p>
            ) : (
              <p className="mb-4 text-sm text-slate-600">親メニューを選び、必要なら人数・オプションを指定してください。</p>
            )}
            <div>
                <p className="mb-4 text-sm text-slate-600">
                  親メニューを最大{MAX_PARENT_TREATMENTS}つまで選べます。
                </p>
                {loadingTreatments ? (
                  <div className="text-center py-8 text-slate-500">読み込み中...</div>
                ) : rootTreatments.length === 0 ? (
                  <div className="text-center py-8 text-red-600">商品が登録されていません</div>
                ) : (
                  <div className="space-y-4">
                    {rootTreatments.map((parent) => {
                      const isSelected = selection.some((entry) => entry.parentId === parent.id);
                      const entry = selection.find((e) => e.parentId === parent.id);
                      const chipChildren = listOptionChipChildren(
                        treatments as TreatmentCatalogItem[],
                        parent.id
                      );
                      const showHeadcount =
                        entry != null && entryUsesGuestCountInput(entry, treatmentsById);
                      return (
                        <div
                          key={parent.id}
                          className={[
                            "rounded-lg border-2 p-4 transition-colors",
                            isSelected ? "border-slate-900 bg-slate-50" : "border-slate-200"
                          ].join(" ")}
                        >
                          <label className="flex cursor-pointer items-start gap-3">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => {
                                const next = toggleParentSelectionWithAutoGuest(
                                  selection,
                                  parent.id,
                                  treatments as TreatmentCatalogItem[]
                                );
                                updateState({
                                  treatmentSelection: next,
                                  date: undefined,
                                  time: undefined
                                });
                              }}
                              className="mt-1 h-4 w-4 rounded border-slate-300 text-slate-900"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-slate-900">{parent.name}</div>
                              <div className="mt-1 text-sm text-slate-600 whitespace-pre-line">
                                {formatTreatmentDescription(parent.description)}
                              </div>
                              <div className="mt-1 text-sm text-slate-700">
                                {formatTreatmentCustomerPriceLine(parent)}
                              </div>
                            </div>
                          </label>
                          {isSelected && showHeadcount ? (
                            <div className="mt-3 pl-7">
                              <p className="mb-2 text-xs font-semibold text-slate-600">合計人数</p>
                              <div className="flex flex-wrap gap-2">
                                {Array.from({ length: maxAdditionalGuests + 1 }, (_, extra) => {
                                  const selected = (entry?.additionalGuestCount ?? 0) === extra;
                                  return (
                                    <button
                                      key={extra}
                                      type="button"
                                      onClick={() => {
                                        const next = setAdditionalGuestCount(
                                          selection,
                                          parent.id,
                                          extra
                                        );
                                        updateState({
                                          treatmentSelection: next,
                                          date: undefined,
                                          time: undefined
                                        });
                                      }}
                                      className={[
                                        "min-w-[3.5rem] rounded-xl px-3 py-2 text-sm font-medium transition",
                                        selected
                                          ? "bg-slate-900 text-white"
                                          : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
                                      ].join(" ")}
                                    >
                                      {extra + 1}人
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ) : null}
                          {isSelected && chipChildren.length > 0 ? (
                            <div className="mt-3 pl-7">
                              <p className="mb-2 text-xs font-semibold text-slate-600">
                                オプション（複数可）
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {chipChildren.map((child) => {
                                  const active = entry?.childIds.includes(child.id) ?? false;
                                  return (
                                    <button
                                      key={child.id}
                                      type="button"
                                      onClick={() => {
                                        const next = toggleChildSelection(
                                          selection,
                                          parent.id,
                                          child.id,
                                          treatmentsById
                                        );
                                        updateState({
                                          treatmentSelection: next,
                                          date: undefined,
                                          time: undefined
                                        });
                                      }}
                                      className={[
                                        "rounded-full px-3 py-1.5 text-xs font-medium ring-1 transition",
                                        active
                                          ? "bg-slate-900 text-white ring-slate-900"
                                          : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50"
                                      ].join(" ")}
                                    >
                                      {child.name}
                                      <span className="ml-1 opacity-80">
                                        {formatTreatmentCustomerPriceLine(child)}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
                {hasSelection ? (
                  <button
                    type="button"
                    onClick={() =>
                      updateState({
                        treatmentSelection: undefined,
                        treatmentId: undefined,
                        date: undefined,
                        time: undefined
                      })
                    }
                    className="mt-4 text-xs text-slate-500 hover:text-slate-700 underline"
                  >
                    選択をクリア
                  </button>
                ) : null}
            </div>
            {menuStepTouched && menuValidationMessage ? (
              <p className="mt-4 text-sm text-red-600" role="alert">
                {menuValidationMessage}
              </p>
            ) : null}
            <button
              type="button"
              onClick={handleMenuStepNext}
              disabled={loadingTreatments || (hasSelection && !limitSettings)}
              className={[
                "mt-6 w-full rounded-xl py-4 font-semibold transition-colors",
                menuStepReady
                  ? "bg-slate-900 text-white hover:bg-slate-800"
                  : "bg-slate-900/80 text-white hover:bg-slate-800"
              ].join(" ")}
            >
              次へ（日付を選ぶ）
            </button>
          </div>
        ) : null}

        {/* Step 2: 日付 */}
        {wizardStep === 2 && menuStepReady ? (
          <div className="bg-white rounded-xl shadow-sm p-6">
            <div className="mb-4 flex items-start justify-between gap-2">
              <h2 className="text-lg font-semibold text-slate-900">日付を選択</h2>
              <button
                type="button"
                onClick={() => setWizardStep(1)}
                className="shrink-0 text-xs text-slate-500 underline hover:text-slate-700"
              >
                ← メニュー
              </button>
            </div>
            <p className="mb-4 text-xs text-slate-600">
              {formatSelectionDisplayName(selection, treatmentsById)}
            </p>
            {loadingReservableDates && reservableDates.size === 0 ? (
              <div className="text-center py-8 text-slate-500">読み込み中...</div>
            ) : (
              <div>
                {calendarFailure?.message ? (
                  <div className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-center text-sm text-red-800">
                    {calendarFailure.message}
                    {calendarFailure.code !== EDGE_ERROR_TOKEN_EXPIRED &&
                    calendarFailure.code !== EDGE_ERROR_TOKEN_INVALID ? (
                      <button
                        type="button"
                        onClick={() => {
                          setCalendarFailure(null);
                          setCalendarReloadNonce((n) => n + 1);
                        }}
                        className="ml-2 font-semibold underline"
                      >
                        再読み込み
                      </button>
                    ) : null}
                  </div>
                ) : calendarFailure &&
                  calendarFailure.code !== EDGE_ERROR_TOKEN_EXPIRED &&
                  calendarFailure.code !== EDGE_ERROR_TOKEN_INVALID ? (
                  <div className="mb-4 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setCalendarFailure(null);
                        setCalendarReloadNonce((n) => n + 1);
                      }}
                      className="text-sm font-semibold text-slate-700 underline"
                    >
                      再読み込み
                    </button>
                  </div>
                ) : null}
                {hasBusinessDaysInRange ? (
                  <>
                    <div className="grid grid-cols-7 gap-2 mb-2">
                      {WEEKDAYS.map((day) => (
                        <div key={day} className="text-center text-sm font-semibold text-slate-600">
                          {day}
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-7 gap-2">
                      {weekDates.map((date) => {
                        const ymd = formatYmd(date);
                        const isOpen = reservableDates.has(ymd);
                        const isPast = isPastDate(date);
                        const isSelected = state.date === ymd;

                        if (!isOpen) return <div key={ymd} className="aspect-square" />;

                        return (
                          <button
                            key={ymd}
                            onClick={() => {
                              if (isPast) return;
                              updateState({ date: ymd, time: undefined });
                              setWizardStep(3);
                            }}
                            disabled={isPast}
                            className={`aspect-square rounded-lg text-sm font-medium transition-colors ${
                              isPast
                                ? "bg-slate-100 text-slate-400 cursor-not-allowed"
                                : isSelected
                                ? "bg-slate-900 text-white"
                                : "bg-slate-200 text-slate-700 hover:bg-slate-300"
                            }`}
                          >
                            {date.getDate()}
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : calendarFailure ? null : (
                  <div className="text-center py-8 text-slate-600">
                    {customerErrorMessage(CUSTOMER_WARNING_NO_RESERVABLE_DAYS)}
                  </div>
                )}
                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const prev = new Date(currentWeekStart);
                      prev.setDate(prev.getDate() - 7);
                      setCurrentWeekStart(startOfWeekMonday(prev));
                    }}
                    className="px-4 py-2 text-sm text-slate-600 hover:text-slate-900"
                  >
                    ← 前の週
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = new Date(currentWeekStart);
                      next.setDate(next.getDate() + 7);
                      setCurrentWeekStart(startOfWeekMonday(next));
                    }}
                    className="ml-auto px-4 py-2 text-sm text-slate-600 hover:text-slate-900"
                  >
                    次の週 →
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : null}

        {/* Step 3: 時間 */}
        {wizardStep === 3 && menuStepReady && state.date ? (
          <div className="bg-white rounded-xl shadow-sm p-6">
            <div className="mb-4 flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">時間を選択</h2>
                {(() => {
                  const [year, month, day] = state.date.split("-").map(Number);
                  const date = new Date(year, month - 1, day);
                  const parts = new Intl.DateTimeFormat("ja-JP", {
                    timeZone: "Asia/Tokyo",
                    year: "numeric",
                    month: "numeric",
                    day: "numeric",
                    weekday: "short"
                  }).formatToParts(date);
                  const get = (type: Intl.DateTimeFormatPartTypes) =>
                    parts.find((part) => part.type === type)?.value ?? "";
                  const dateLine = `${get("year")}年${get("month")}月${get("day")}日（${get("weekday")}）`;
                  return (
                    <p className="mt-1 text-sm text-slate-600">
                      {state.time ? `${dateLine} ${state.time}` : dateLine}
                    </p>
                  );
                })()}
              </div>
              <button
                type="button"
                onClick={() => {
                  updateState({ time: undefined });
                  setWizardStep(2);
                }}
                className="shrink-0 text-xs text-slate-500 underline hover:text-slate-700"
              >
                ← 日付
              </button>
            </div>
            <p className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
              <span>
                <span className="text-slate-400">-</span> 予約枠なし
              </span>
              <span>○ 予約可能</span>
              <span>（薄い ○ は上限のため選択不可）</span>
            </p>
            {!state.time && loadingTimes ? (
              <div className="text-center py-8 text-slate-500">読み込み中...</div>
            ) : !state.time && !hasSelectableTimeSlot(timeSlotRows) ? (
              <div className="text-center py-8 text-red-600">予約可能な時間がありません</div>
            ) : !state.time ? (
              <div className="space-y-2">
                {timeSlotRows.map((row) => (
                  <div key={row.label} className="flex gap-3 items-center">
                    <div className="customer-time-label w-14 shrink-0 text-sm font-medium text-slate-600">{row.label}</div>
                    <div className="customer-time-slots min-w-0 flex-1">
                      <div className={`grid gap-2 ${slotGridColsClass(slotIntervalMinutes)}`}>
                        {row.slots.map((slot) => {
                          if (slot.status === "none") {
                            return (
                              <span key={slot.time} className="customer-time-slot px-2 py-3 text-sm text-slate-400">
                                -
                              </span>
                            );
                          }
                          const isDisabled = slot.status === "limit";
                          return (
                            <button
                              key={slot.time}
                              type="button"
                              onClick={() => !isDisabled && updateState({ time: slot.time })}
                              disabled={isDisabled}
                              className={`customer-time-slot px-4 py-3 rounded-lg text-sm font-medium transition-colors ${
                                isDisabled
                                  ? "bg-slate-100 text-slate-400 cursor-not-allowed"
                                  : "bg-slate-200 text-slate-700 hover:bg-slate-300"
                              }`}
                            >
                              {slot.time}:○
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-600">
                選択中: <span className="font-semibold text-slate-900">{state.time}</span>
                {" · "}
                <button
                  type="button"
                  onClick={() => updateState({ time: undefined })}
                  className="text-xs text-slate-500 underline hover:text-slate-700"
                >
                  時間を変更
                </button>
              </p>
            )}
            {isComplete ? (
              <button
                type="button"
                onClick={handleNext}
                className="mt-6 w-full rounded-xl bg-slate-900 py-4 font-semibold text-white transition-colors hover:bg-slate-800"
              >
                次へ（お名前の確認）
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
