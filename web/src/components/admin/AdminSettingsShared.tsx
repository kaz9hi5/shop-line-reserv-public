"use client";

import type { Dispatch, ReactNode, SetStateAction } from "react";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminNav } from "@/components/admin/AdminNav";
import { MaintenanceBanner } from "@/components/admin/MaintenanceBanner";
import { Card } from "@/components/ui/Card";
import { BusyOverlay } from "@/components/ui/BusyOverlay";
import { Tabs } from "@/components/ui/Tabs";
import { MessageTemplatesSection } from "@/components/admin/MessageTemplatesSection";
import { AdminIpAccessSection } from "@/components/admin/AdminIpAccessSection";
import { useAdminAccess } from "@/components/admin/AdminAccessContext";
import {
  getAppSettings,
  updateAppSettings,
  getBusinessDays,
  upsertBusinessDay,
  deleteBusinessDay,
  getBusinessHoursOverrides,
  upsertBusinessHoursOverride,
  deleteBusinessHoursOverride,
  getReservationLimitOverrides,
  upsertReservationLimitOverride,
  deleteReservationLimitOverride
} from "@/lib/settings";
import { ReservationLimitBadges } from "@/components/admin/ReservationLimitSummaryBar";
import {
  buildReservationLimitSummaryBadges,
  effectiveReservationLimits,
  reservationLimitOverrideFromRow,
  type DayReservationLimitOverride,
  type ReservationLimitSummaryBadges
} from "@/lib/reservation-limit-summary";
import { getCurrentRole } from "@/lib/admin-db-proxy";
import { getActiveStaff, getCurrentStaffId, getCurrentStaffInfo } from "@/lib/staff";
import type { BusinessDay } from "@/lib/settings";
import type { Database } from "@/lib/database.types";
import { TreatmentModal, treatmentFormToDbPayload } from "@/components/admin/TreatmentModal";
import { formatTreatmentAdminTimeColumn } from "@/lib/treatment-slot-duration";
import {
  canUseHeadcountUnit,
  headcountMaxFromSettings,
  validateGuestCountInputTreatment,
  validateGuestCountSiblingUnit,
  validateHeadcountQuantityValue,
  validateHeadcountTreatmentsAgainstSettings,
  type HeadcountHourlyLimitMode
} from "@/lib/headcount-reservation";
import { getTreatments, createTreatment, updateTreatment, deleteTreatment } from "@/lib/treatments";
import {
  parseAdminNonNegativeInteger,
  sanitizeAdminIntegerInput
} from "@/lib/admin-integer-input";
import {
  alignTimeToSlotInterval,
  buildDurationMinuteOptions,
  buildTimeOptionsForInterval,
  combineTimeHm,
  CUSTOMER_SLOT_INTERVAL_OPTIONS,
  ensureStartBeforeEnd,
  getMinuteOptionsForInterval,
  isDefaultBusinessHoursConfiguredInJst,
  parseCustomerSlotIntervalMinutes,
  snapDurationToSlotInterval,
  splitTimeHm,
  type CustomerSlotIntervalMinutes
} from "@/lib/business-hours-time";
import {
  applyBulkBusinessDays,
  countUnsetDaysInRange,
  getBulkFillDateRange,
  parseDefaultClosedWeekdays,
  planBulkBusinessDays,
  shouldShowNextMonthUnsetBanner,
  todayYmdInJst,
  WEEKDAY_TOGGLE_OPTIONS
} from "@/lib/business-days-bulk";
type BusinessHoursOverride = Database["public"]["Tables"]["business_hours_overrides"]["Row"];
type Treatment = Database["public"]["Tables"]["treatments"]["Row"];

type SaveScope = "hours" | "days" | "slotInterval" | "limits" | "all";

function alignOpenClosePair(
  open: string,
  close: string,
  interval: CustomerSlotIntervalMinutes
): { start: string; end: string } {
  const options = buildTimeOptionsForInterval(interval);
  let o = alignTimeToSlotInterval(formatTime(open), interval);
  let c = alignTimeToSlotInterval(formatTime(close), interval);
  return ensureStartBeforeEnd(o, c, options);
}

type DayStatus = "open" | "holiday" | "closed" | "unset";
function readInitialSettingsTab(): string {
  if (typeof window === "undefined") return "business-hours";
  const tab = new URLSearchParams(window.location.search).get("tab");
  if (tab === "reservation-limits") return "business-hours";
  if (tab === "ip-management") return "ip-management";
  if (tab && ["business-hours", "treatments", "message-templates"].includes(tab)) {
    return tab;
  }
  return "business-hours";
}

type DayHoursOverride =
  | { enabled: false }
  | {
      enabled: true;
      openTime: string;
      closeTime: string;
      lunchOverrideEnabled: boolean; // false: デフォルト昼休憩を継承
      lunchStart?: string;
      lunchEnd?: string;
    };

function dayLimitOverrideChanged(
  current?: DayReservationLimitOverride,
  initial?: DayReservationLimitOverride
): boolean {
  const c = current ?? { enabled: false };
  const i = initial ?? { enabled: false };
  if (c.enabled !== i.enabled) return true;
  if (!c.enabled) return false;
  if (!i.enabled) return true;
  return c.dailyLimit !== i.dailyLimit || c.hourlyLimit !== i.hourlyLimit;
}

function startOfWeekMonday(d: Date) {
  const date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = date.getDay(); // 0 Sun .. 6 Sat
  const diff = (day + 6) % 7; // Monday=0
  date.setDate(date.getDate() - diff);
  return date;
}

function addDays(d: Date, n: number) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

function endOfWeekSunday(d: Date) {
  const start = startOfWeekMonday(d);
  return addDays(start, 6);
}

function addMonths(d: Date, n: number) {
  return new Date(d.getFullYear(), d.getMonth() + n, 1);
}

function startOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function endOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}

function formatYmd(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** `reservation_deadline_hours`（1〜48）を UI 用の「日」「時間」に分解する */
function splitReservationDeadlineHours(total: number): { total: number; days: 0 | 1 | 2; hours: number } {
  const t = Math.min(48, Math.max(1, Math.round(total)));
  const days = Math.floor(t / 24) as 0 | 1 | 2;
  const hours = t % 24;
  return { total: t, days, hours };
}

/** 日プルダウン変更時に、有効な合計時間（1〜48）へ寄せる */
function adjustDeadlineAfterDaysChange(prevTotal: number, newDays: 0 | 1 | 2): number {
  const t = Math.min(48, Math.max(1, Math.round(prevTotal)));
  const prevD = Math.floor(t / 24);
  const prevH = t % 24;
  if (newDays === 2) return 48;
  if (newDays === 0) {
    let h = prevD === 0 ? prevH : Math.min(prevH, 23);
    if (h < 1) h = 1;
    return Math.min(23, Math.max(1, h));
  }
  let h: number;
  if (prevD === 2) h = 24;
  else if (prevD === 1) h = prevH;
  else h = Math.min(prevH, 24);
  return 24 + Math.max(0, Math.min(24, h));
}

function formatLabel(date: Date) {
  const weekday = ["日", "月", "火", "水", "木", "金", "土"][date.getDay()];
  const m = date.getMonth() + 1;
  const d = date.getDate();
  return `${m}/${d}（${weekday}）`;
}

function formatTime(time: string): string {
  // HH:mm:ss または HH:mm 形式を HH:mm に変換
  return time.substring(0, 5);
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <div className="mb-1 text-xs font-semibold text-slate-600">{label}</div>
      {children}
    </label>
  );
}

function TimeHmSelect({
  label,
  value,
  onChange,
  interval,
  disabled
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  interval: CustomerSlotIntervalMinutes;
  disabled?: boolean;
}) {
  const { hour, minute } = splitTimeHm(value);
  const minuteOptions = getMinuteOptionsForInterval(interval);
  const minuteLocked = interval === 60;

  const apply = (h: number, m: number) => {
    onChange(combineTimeHm(h, minuteLocked ? 0 : m));
  };

  return (
    <Field label={label}>
      <div className="flex items-center gap-2">
        <select
          value={hour}
          onChange={(e) => apply(Number(e.target.value), minute)}
          disabled={disabled}
          className={[
            "h-10 w-[88px] rounded-xl border border-slate-200 px-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50",
            disabled ? "bg-slate-50 text-slate-600 cursor-not-allowed" : "bg-white text-slate-800"
          ].join(" ")}
        >
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h} value={h}>
              {h}時
            </option>
          ))}
        </select>
        <select
          value={minuteLocked ? 0 : minute}
          onChange={(e) => apply(hour, Number(e.target.value))}
          disabled={disabled || minuteLocked}
          className={[
            "h-10 w-[88px] rounded-xl border border-slate-200 px-2 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50",
            disabled || minuteLocked ? "bg-slate-50 text-slate-600 cursor-not-allowed" : "bg-white text-slate-800"
          ].join(" ")}
        >
          {minuteOptions.map((m) => (
            <option key={m} value={m}>
              {String(m).padStart(2, "0")}分
            </option>
          ))}
        </select>
      </div>
    </Field>
  );
}

function buildStaffCountByDay(params: {
  businessDays: BusinessDay[];
  activeStaffIds: Set<string>;
  currentStaffId: string | null;
  dayStatus: Record<string, DayStatus>;
}): Record<string, number> {
  const { businessDays, activeStaffIds, currentStaffId, dayStatus } = params;
  const dbOpenByDay = new Map<string, Set<string>>();

  for (const bd of businessDays) {
    if (!bd.staff_id || !activeStaffIds.has(bd.staff_id)) continue;
    if (bd.staff_id === currentStaffId) continue;
    if (bd.status !== "open") continue;
    const set = dbOpenByDay.get(bd.day) ?? new Set();
    set.add(bd.staff_id);
    dbOpenByDay.set(bd.day, set);
  }

  const allDays = new Set<string>([...businessDays.map((bd) => bd.day), ...Object.keys(dayStatus)]);
  const counts: Record<string, number> = {};

  for (const day of allDays) {
    let count = dbOpenByDay.get(day)?.size ?? 0;
    if (currentStaffId && activeStaffIds.has(currentStaffId) && (dayStatus[day] ?? "unset") === "open") {
      count += 1;
    }
    if (count > 0) counts[day] = count;
  }

  return counts;
}

function formatStaffCountLabel(count: number): string {
  return count === 1 ? "👤" : `👤${count}`;
}

type PersonalHoursInnerProps = {
  /** true のとき入力・保存はできず参照のみ（個人の営業日時ページ用） */
  readOnly?: boolean;
  showSlotIntervalStep?: boolean;
  showHoursSection?: boolean;
  showBusinessCalendarSection?: boolean;
  saveScope?: SaveScope;
  slotIntervalMinutes: CustomerSlotIntervalMinutes;
  onSlotIntervalChange: (next: CustomerSlotIntervalMinutes) => void;
  businessHoursUnlocked: boolean;
  loading: boolean;
  saving: boolean;
  staffInfo: { role: "manager" | "staff" } | null;
  openTime: string;
  setOpenTime: (v: string) => void;
  closeTime: string;
  setCloseTime: (v: string) => void;
  lunchEnabled: boolean;
  setLunchEnabled: (v: boolean) => void;
  lunchStart: string;
  setLunchStart: (v: string) => void;
  lunchEnd: string;
  setLunchEnd: (v: string) => void;
  currentDate: Date;
  setCurrentDate: Dispatch<SetStateAction<Date>>;
  calendarDays: Date[];
  dayStatus: Record<string, DayStatus>;
  setDayStatus: Dispatch<SetStateAction<Record<string, DayStatus>>>;
  dayHours: Record<string, DayHoursOverride>;
  setDayHours: Dispatch<SetStateAction<Record<string, DayHoursOverride>>>;
  selectedYmd: string;
  setSelectedYmd: Dispatch<SetStateAction<string>>;
  staffCountByDay: Record<string, number>;
  unsetCount: number;
  handleSave: (scope?: SaveScope) => Promise<void>;
  limitMode: "daily" | "hourly" | "both" | null;
  defaultDailyLimit: number | null;
  defaultHourlyLimit: number | null;
  dayLimitOverrides: Record<string, DayReservationLimitOverride>;
  setDayLimitOverrides: Dispatch<SetStateAction<Record<string, DayReservationLimitOverride>>>;
  reservationLimitSummary: ReservationLimitSummaryBadges;
  isManager: boolean;
  shopHoursConfigured: boolean;
  closedWeekdays: number[];
  setClosedWeekdays: Dispatch<SetStateAction<number[]>>;
  onBulkFillBusinessDays: () => void;
  bulkFillDisabled: boolean;
  showNextMonthUnsetBanner: boolean;
  onNavigateToNextMonth: () => void;
  nextMonthBannerLabel: string;
};

function PersonalHoursInnerContent(props: PersonalHoursInnerProps) {
  const {
    readOnly = false,
    showSlotIntervalStep = false,
    showHoursSection = true,
    showBusinessCalendarSection = true,
    saveScope = "all",
    slotIntervalMinutes,
    onSlotIntervalChange,
    businessHoursUnlocked,
    loading,
    saving,
    staffInfo,
    openTime,
    setOpenTime,
    closeTime,
    setCloseTime,
    lunchEnabled,
    setLunchEnabled,
    lunchStart,
    setLunchStart,
    lunchEnd,
    setLunchEnd,
    currentDate,
    setCurrentDate,
    calendarDays,
    dayStatus,
    setDayStatus,
    dayHours,
    setDayHours,
    selectedYmd,
    setSelectedYmd,
    staffCountByDay,
    unsetCount,
    handleSave,
    limitMode,
    defaultDailyLimit,
    defaultHourlyLimit,
    dayLimitOverrides,
    setDayLimitOverrides,
    reservationLimitSummary,
    isManager,
    shopHoursConfigured,
    closedWeekdays,
    setClosedWeekdays,
    onBulkFillBusinessDays,
    bulkFillDisabled,
    showNextMonthUnsetBanner,
    onNavigateToNextMonth,
    nextMonthBannerLabel
  } = props;

  const fieldDisabled = readOnly || staffInfo?.role === "staff";
  const limitFieldDisabled = readOnly || !isManager;
  const selectedDayLimit = dayLimitOverrides[selectedYmd] ?? { enabled: false };
  const defaultLimitSummary = useMemo(
    () =>
      buildReservationLimitSummaryBadges({
        dailyLimit: defaultDailyLimit,
        hourlyLimit: defaultHourlyLimit,
        limitMode
      }),
    [defaultDailyLimit, defaultHourlyLimit, limitMode]
  );
  const timeOptions = useMemo(
    () => buildTimeOptionsForInterval(slotIntervalMinutes),
    [slotIntervalMinutes]
  );
  const showBottomSave =
    !readOnly &&
    (saveScope === "days" || saveScope === "all" || saveScope === "hours") &&
    !(saveScope === "days" && !shopHoursConfigured);

  const effectiveSaveScope: SaveScope =
    saveScope === "hours" && showSlotIntervalStep && !businessHoursUnlocked ? "slotInterval" : saveScope;

  return (
    <div className="space-y-4">
      {showSlotIntervalStep ? (
        <Card title="予約枠の刻み">
          <p className="text-sm leading-6 text-slate-600">
            サービスに掛るおおよその時間間隔です。選択後、下の「保存」で確定し、デフォルト営業時間を設定してください。
          </p>
          <div className="mt-4">
            <Field label="枠の間隔">
              <select
                value={slotIntervalMinutes}
                onChange={(e) => onSlotIntervalChange(Number(e.target.value) as CustomerSlotIntervalMinutes)}
                disabled={fieldDisabled}
                className={[
                  "h-10 w-full max-w-xs rounded-xl border border-slate-200 px-3 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50",
                  fieldDisabled ? "bg-slate-50 text-slate-600 cursor-not-allowed" : "bg-white text-slate-800"
                ].join(" ")}
              >
                {CUSTOMER_SLOT_INTERVAL_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m}分
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </Card>
      ) : null}

      {showHoursSection && !businessHoursUnlocked ? (
        <Card title="デフォルト営業時間">
          <p className="text-sm leading-6 text-amber-800">
            先に上の「予約枠の刻み」を選択し、下の「保存」を押してください。保存後にデフォルト営業時間を設定できます。
          </p>
        </Card>
      ) : null}

      {showHoursSection && businessHoursUnlocked ? (
      <Card title="デフォルト営業時間">
        <p className="text-sm leading-6 text-slate-600">
          店舗の基本営業時間です。昼休憩時間中は予約不可として扱います。
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TimeHmSelect
            label="開始"
            value={formatTime(openTime)}
            interval={slotIntervalMinutes}
            disabled={fieldDisabled}
            onChange={(v) => {
              const { start, end } = ensureStartBeforeEnd(v, formatTime(closeTime), timeOptions);
              setOpenTime(start);
              setCloseTime(end);
            }}
          />
          <TimeHmSelect
            label="終了"
            value={formatTime(closeTime)}
            interval={slotIntervalMinutes}
            disabled={fieldDisabled}
            onChange={(v) => {
              const { start, end } = ensureStartBeforeEnd(formatTime(openTime), v, timeOptions);
              setOpenTime(start);
              setCloseTime(end);
            }}
          />
        </div>

        <div className="mt-4 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/70">
          <div className="flex items-center justify-between gap-3 px-3 py-3">
            <div>
              <div className="text-sm font-semibold text-slate-800">昼休憩（デフォルト）</div>
              <div className="text-xs text-slate-500">任意（ON の場合は昼休憩時間を予約不可にします）</div>
            </div>
            <label
              className={[
                "flex items-center gap-2 text-sm font-medium",
                fieldDisabled ? "text-slate-600" : "text-slate-700"
              ].join(" ")}
            >
              <input
                type="checkbox"
                checked={lunchEnabled}
                onChange={(e) => setLunchEnabled(e.target.checked)}
                disabled={fieldDisabled}
                readOnly={fieldDisabled}
                className={[
                  "h-5 w-5 rounded border-slate-300 text-slate-900",
                  fieldDisabled ? "cursor-not-allowed" : ""
                ].join(" ")}
              />
              {lunchEnabled ? "ON" : "OFF"}
            </label>
          </div>
          <div className="border-t border-slate-200/70 px-3 py-3">
            {lunchEnabled ? (
              <div className="flex flex-wrap items-end gap-3">
                <TimeHmSelect
                  label="開始"
                  value={formatTime(lunchStart)}
                  interval={slotIntervalMinutes}
                  disabled={fieldDisabled}
                  onChange={(v) => {
                    const { start, end } = ensureStartBeforeEnd(v, formatTime(lunchEnd), timeOptions);
                    setLunchStart(start);
                    setLunchEnd(end);
                  }}
                />
                <TimeHmSelect
                  label="終了"
                  value={formatTime(lunchEnd)}
                  interval={slotIntervalMinutes}
                  disabled={fieldDisabled}
                  onChange={(v) => {
                    const { start, end } = ensureStartBeforeEnd(formatTime(lunchStart), v, timeOptions);
                    setLunchStart(start);
                    setLunchEnd(end);
                  }}
                />
              </div>
            ) : (
              <div className="text-xs text-slate-500">昼休憩なし（デフォルト）</div>
            )}
          </div>
        </div>
      </Card>
      ) : null}

      {showHoursSection && businessHoursUnlocked ? (
        <Card title="定休曜日">
          <p className="text-sm leading-6 text-slate-600">
            店舗共通の定休曜日です。「営業日を設定」実行時に、ここで選んだ曜日は定休日、それ以外は営業日として生成されます。
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {WEEKDAY_TOGGLE_OPTIONS.map(({ label, value }) => {
              const active = closedWeekdays.includes(value);
              return (
                <button
                  key={value}
                  type="button"
                  disabled={fieldDisabled}
                  onClick={() => {
                    setClosedWeekdays((prev) =>
                      prev.includes(value) ? prev.filter((d) => d !== value) : [...prev, value].sort((a, b) => a - b)
                    );
                  }}
                  className={[
                    "inline-flex h-10 min-w-[3rem] items-center justify-center rounded-xl px-3 text-sm font-semibold ring-1 transition",
                    active
                      ? "bg-slate-900 text-white ring-slate-900"
                      : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50",
                    fieldDisabled ? "cursor-not-allowed opacity-60" : ""
                  ].join(" ")}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {closedWeekdays.length === 0 ? (
            <p className="mt-2 text-xs text-slate-500">定休曜日なし（一括設定時はすべて営業日になります）</p>
          ) : null}
        </Card>
      ) : null}

      {showBusinessCalendarSection ? (
      <Card
        title="営業日カレンダー"
        right={
          shopHoursConfigured ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCurrentDate((d) => addMonths(d, -1))}
              className="inline-flex h-8 items-center justify-center rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
            >
              ←
            </button>
            <span className="text-xs text-slate-600">
              {currentDate.getFullYear()}/{String(currentDate.getMonth() + 1).padStart(2, "0")}
            </span>
            <button
              type="button"
              onClick={() => setCurrentDate((d) => addMonths(d, 1))}
              className="inline-flex h-8 items-center justify-center rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
            >
              →
            </button>
          </div>
          ) : null
        }
      >
        {!shopHoursConfigured ? (
          <div className="rounded-2xl bg-amber-50 px-4 py-6 ring-1 ring-amber-200/70">
            <p className="text-sm font-semibold text-amber-900">店の営業情報が未設定です</p>
            <p className="mt-2 text-sm leading-6 text-amber-800">
              営業日カレンダーを操作するには、店長が設定画面の「店の営業情報」タブで
              予約枠の刻み・デフォルト営業時間・定休曜日を保存してください。
            </p>
            {isManager ? (
              <a
                href="/admin/settings?tab=business-hours"
                className="mt-4 inline-flex h-9 items-center justify-center rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white shadow-sm hover:bg-slate-800"
              >
                店の営業情報を設定する
              </a>
            ) : (
              <p className="mt-3 text-xs text-amber-800">店長に設定を依頼してください。</p>
            )}
          </div>
        ) : (
        <>
        <p className="text-sm leading-6 text-slate-600">
          営業日設定は日付単位で行います。定休日は設定タブの定休曜日テンプレートと「営業日を設定」で反映されます。
          {unsetCount > 0 ? (
            <span className="text-xs leading-5 text-amber-900">
              この月に未設定の日付が {unsetCount} 件あります（予約画面には表示されません）。
            </span>
          ) : null}
        </p>

        <div className="mt-4 flex flex-col gap-3">
          {showNextMonthUnsetBanner ? (
            <div className="flex flex-col gap-2 rounded-2xl bg-amber-50 px-3 py-2 ring-1 ring-amber-200/70 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-xs text-amber-900">
                翌月（{nextMonthBannerLabel}）の営業日が未設定です
              </div>
              <button
                type="button"
                onClick={onNavigateToNextMonth}
                className="inline-flex h-8 items-center justify-center rounded-xl border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900 shadow-sm hover:bg-amber-100/50"
              >
                翌月を表示
              </button>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onBulkFillBusinessDays}
              disabled={bulkFillDisabled || readOnly}
              className="inline-flex h-9 items-center justify-center rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              営業日を設定
            </button>
            <span className="text-xs text-slate-500">
              表示中の月で、今日以降を定休曜日テンプレートに従って設定します
            </span>
          </div>
          <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/70">
            <div className="grid grid-cols-7 bg-slate-100/70 px-3 py-2 text-center text-xs font-semibold">
              {(
                [
                  ["月", "text-slate-600"],
                  ["火", "text-slate-600"],
                  ["水", "text-slate-600"],
                  ["木", "text-slate-600"],
                  ["金", "text-slate-600"],
                  ["土", "text-blue-600"],
                  ["日", "text-red-600"]
                ] as const
              ).map(([w, cls]) => (
                <div key={w} className={cls}>
                  {w}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-px bg-slate-200/70">
              {calendarDays.map((d) => {
                const ymd = formatYmd(d);
                const inMonth = d.getMonth() === currentDate.getMonth();
                const status = dayStatus[ymd] ?? "unset";
                const active = ymd === selectedYmd;
                const dow = d.getDay();
                const isSat = dow === 6;
                const isSun = dow === 0;
                const todayYmd = formatYmd(new Date());
                const isPastDate = ymd < todayYmd;
                const staffCount = staffCountByDay[ymd];
                const color =
                  status === "open"
                    ? "bg-emerald-50"
                    : status === "holiday" || status === "closed"
                      ? "bg-slate-50"
                      : "bg-white";
                const dateNumClass = [
                  "font-semibold",
                  !inMonth && !isSat && !isSun && "text-slate-400",
                  !inMonth && isSat && "text-blue-300",
                  !inMonth && isSun && "text-red-300",
                  inMonth && !isSat && !isSun && "text-slate-800",
                  inMonth && isSat && "text-blue-600",
                  inMonth && isSun && "text-red-600"
                ]
                  .filter(Boolean)
                  .join(" ");
                return (
                  <button
                    key={ymd}
                    type="button"
                    onClick={() => setSelectedYmd(ymd)}
                    disabled={isPastDate}
                    className={[
                      "min-h-12 px-2 py-2 text-left text-xs",
                      color,
                      active ? "ring-2 ring-slate-900/30" : "ring-0",
                      isPastDate ? "opacity-50 cursor-not-allowed" : "hover:bg-slate-50 focus:outline-none"
                    ].join(" ")}
                  >
                    <div className="flex items-center justify-between">
                      <div className={dateNumClass}>{d.getDate()}</div>
                      {status !== "unset" ? (
                        <div
                          className={[
                            "h-2 w-2 rounded-full",
                            status === "open"
                              ? "bg-emerald-500"
                              : status === "holiday"
                                ? "bg-slate-400"
                                : "bg-slate-500"
                          ].join(" ")}
                        />
                      ) : null}
                    </div>
                    {staffCount !== undefined ? (
                      <div className="mt-0.5 text-[10px] font-medium leading-none text-emerald-700">
                        {formatStaffCountLabel(staffCount)}
                      </div>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200/70">
            <div className="text-xs font-semibold text-slate-700">選択日の営業情報</div>
            {limitMode ? (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <ReservationLimitBadges summary={reservationLimitSummary} />
              </div>
            ) : null}
            {(() => {
              const selected = dayHours[selectedYmd];
              const hasOverride = selected?.enabled === true;
              const open = hasOverride ? formatTime(selected.openTime) : formatTime(openTime);
              const close = hasOverride ? formatTime(selected.closeTime) : formatTime(closeTime);
              const lunchOn = hasOverride ? selected.lunchOverrideEnabled : lunchEnabled;
              const lunchStartView = hasOverride
                ? formatTime(selected.lunchStart ?? lunchStart)
                : formatTime(lunchStart);
              const lunchEndView = hasOverride
                ? formatTime(selected.lunchEnd ?? lunchEnd)
                : formatTime(lunchEnd);
              return (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span className="rounded-lg bg-white px-2 py-1 ring-1 ring-slate-200">
                    営業時間: {open} - {close}
                  </span>
                  <span className="rounded-lg bg-white px-2 py-1 ring-1 ring-slate-200">
                    昼休憩: {lunchOn ? `${lunchStartView} - ${lunchEndView}` : "なし"}
                  </span>
                  <span className="text-slate-500">{hasOverride ? "（個別設定）" : "（デフォルト設定）"}</span>
                </div>
              );
            })()}
          </div>

          <div className="rounded-2xl bg-white p-3 ring-1 ring-slate-200/70">
            <div className="text-sm font-semibold text-slate-800">選択日：{selectedYmd}</div>
            {(() => {
              const todayYmd = formatYmd(new Date());
              const isPastDate = selectedYmd < todayYmd;
              return isPastDate ? (
                <div className="mt-2 rounded-xl bg-amber-50 px-2 py-1.5 ring-1 ring-amber-200/70">
                  <div className="text-xs text-amber-800">過去日は変更できません</div>
                </div>
              ) : null;
            })()}
            <div className="mt-3">
              <div className="mb-1 text-xs font-semibold text-slate-600">状態</div>
              {(dayStatus[selectedYmd] ?? "unset") === "closed" ? (
                <p className="mb-2 text-xs text-slate-600">
                  定休日（設定タブの定休曜日テンプレートから設定）。変更する場合は下から選んでください。
                </p>
              ) : null}
              <select
                value={(dayStatus[selectedYmd] ?? "unset") === "closed" ? "closed" : (dayStatus[selectedYmd] ?? "unset")}
                onChange={(e) => {
                  const next = e.target.value as DayStatus;
                  if (next === "closed") return;
                  setDayStatus((prev) => ({ ...prev, [selectedYmd]: next }));
                }}
                disabled={(() => {
                  const todayYmd = formatYmd(new Date());
                  return fieldDisabled || selectedYmd < todayYmd;
                })()}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50 disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed"
              >
                {(dayStatus[selectedYmd] ?? "unset") === "closed" ? (
                  <option value="closed" disabled>
                    定休日（テンプレート設定）
                  </option>
                ) : null}
                <option value="unset">未設定（非表示）</option>
                <option value="open">営業日（予約可）</option>
                <option value="holiday">休日（表示/予約不可）</option>
              </select>
            </div>

            {(dayStatus[selectedYmd] ?? "unset") === "open" ? (
              <div className="mt-3">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
                  <input
                    type="checkbox"
                    checked={(dayHours[selectedYmd] as { enabled?: boolean })?.enabled === true}
                    onChange={(e) => {
                      const enabled = e.target.checked;
                      setDayHours((prev: Record<string, DayHoursOverride>) => {
                        if (!enabled) {
                          return { ...prev, [selectedYmd]: { enabled: false } };
                        }
                        const { start: o, end: c } = alignOpenClosePair(openTime, closeTime, slotIntervalMinutes);
                        return {
                          ...prev,
                          [selectedYmd]: {
                            enabled: true,
                            openTime: o,
                            closeTime: c,
                            lunchOverrideEnabled: false
                          }
                        };
                      });
                    }}
                    disabled={fieldDisabled}
                    className="h-4 w-4 rounded border-slate-300 text-slate-900"
                  />
                  個別営業時間を設定
                </label>

                {(dayHours[selectedYmd] as { enabled?: boolean })?.enabled ? (
                  <div className="mt-2 flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                      <select
                        disabled={fieldDisabled}
                        value={formatTime((dayHours[selectedYmd] as { openTime: string }).openTime)}
                        onChange={(e) => {
                          const v = e.target.value;
                          setDayHours((prev: Record<string, DayHoursOverride>) => {
                            const cur = prev[selectedYmd] as Extract<DayHoursOverride, { enabled: true }>;
                            let closeT = formatTime(cur.closeTime);
                            const { start, end } = ensureStartBeforeEnd(v, closeT, timeOptions);
                            return {
                              ...prev,
                              [selectedYmd]: { ...cur, enabled: true, openTime: start, closeTime: end }
                            };
                          });
                        }}
                        className="h-9 w-[120px] rounded-xl border border-slate-200 bg-white px-2 text-xs text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
                      >
                        {timeOptions.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                      <span className="text-xs text-slate-500">–</span>
                      <select
                        disabled={fieldDisabled}
                        value={formatTime((dayHours[selectedYmd] as { closeTime: string }).closeTime)}
                        onChange={(e) => {
                          const v = e.target.value;
                          setDayHours((prev: Record<string, DayHoursOverride>) => {
                            const cur = prev[selectedYmd] as Extract<DayHoursOverride, { enabled: true }>;
                            let openT = formatTime(cur.openTime);
                            const { start, end } = ensureStartBeforeEnd(openT, v, timeOptions);
                            return {
                              ...prev,
                              [selectedYmd]: { ...cur, enabled: true, openTime: start, closeTime: end }
                            };
                          });
                        }}
                        className="h-9 w-[120px] rounded-xl border border-slate-200 bg-white px-2 text-xs text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
                      >
                        {timeOptions.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="rounded-xl bg-slate-50 px-2 py-2 ring-1 ring-slate-200/70">
                      <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
                        <input
                          type="checkbox"
                          checked={(dayHours[selectedYmd] as { lunchOverrideEnabled?: boolean }).lunchOverrideEnabled}
                          disabled={fieldDisabled}
                          onChange={(e) => {
                            const enabled = e.target.checked;
                            const cur = (dayHours[selectedYmd] as Record<string, unknown>) ?? {};
                            setDayHours((prev: Record<string, DayHoursOverride>) => {
                              if (!enabled) {
                                return {
                                  ...prev,
                                  [selectedYmd]: {
                                    ...cur,
                                    enabled: true,
                                    lunchOverrideEnabled: false,
                                    lunchStart: undefined,
                                    lunchEnd: undefined
                                  } as DayHoursOverride
                                };
                              }
                              const { start: ls, end: le } = alignOpenClosePair(lunchStart, lunchEnd, slotIntervalMinutes);
                              return {
                                ...prev,
                                [selectedYmd]: {
                                  ...cur,
                                  enabled: true,
                                  lunchOverrideEnabled: true,
                                  lunchStart: ls,
                                  lunchEnd: le
                                } as DayHoursOverride
                              };
                            });
                          }}
                          className="h-4 w-4 rounded border-slate-300 text-slate-900"
                        />
                        昼休憩（個別）
                      </label>

                      {(dayHours[selectedYmd] as { lunchOverrideEnabled?: boolean }).lunchOverrideEnabled ? (
                        <div className="mt-2 flex items-center gap-2">
                          <select
                            disabled={fieldDisabled}
                            value={formatTime(
                              (dayHours[selectedYmd] as { lunchStart?: string }).lunchStart ?? lunchStart
                            )}
                            onChange={(e) => {
                              const v = e.target.value;
                              setDayHours((prev: Record<string, DayHoursOverride>) => {
                                const cur = prev[selectedYmd] as Extract<DayHoursOverride, { enabled: true }>;
                                const endRaw = cur.lunchEnd ?? lunchEnd;
                                const { start, end } = ensureStartBeforeEnd(v, formatTime(endRaw), timeOptions);
                                return {
                                  ...prev,
                                  [selectedYmd]: {
                                    ...cur,
                                    enabled: true,
                                    lunchOverrideEnabled: true,
                                    lunchStart: start,
                                    lunchEnd: end
                                  }
                                };
                              });
                            }}
                            className="h-8 w-[110px] rounded-xl border border-slate-200 bg-white px-2 text-xs text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
                          >
                            {timeOptions.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                          <span className="text-xs text-slate-500">–</span>
                          <select
                            disabled={fieldDisabled}
                            value={formatTime(
                              (dayHours[selectedYmd] as { lunchEnd?: string }).lunchEnd ?? lunchEnd
                            )}
                            onChange={(e) => {
                              const v = e.target.value;
                              setDayHours((prev: Record<string, DayHoursOverride>) => {
                                const cur = prev[selectedYmd] as Extract<DayHoursOverride, { enabled: true }>;
                                const startRaw = cur.lunchStart ?? lunchStart;
                                const { start, end } = ensureStartBeforeEnd(formatTime(startRaw), v, timeOptions);
                                return {
                                  ...prev,
                                  [selectedYmd]: {
                                    ...cur,
                                    enabled: true,
                                    lunchOverrideEnabled: true,
                                    lunchStart: start,
                                    lunchEnd: end
                                  }
                                };
                              });
                            }}
                            className="h-8 w-[110px] rounded-xl border border-slate-200 bg-white px-2 text-xs text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
                          >
                            {timeOptions.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </div>
                      ) : (
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                          <span className="rounded-lg bg-white px-2 py-1 ring-1 ring-slate-200">
                            昼休憩:{" "}
                            {lunchEnabled
                              ? `${formatTime(lunchStart)} - ${formatTime(lunchEnd)}`
                              : "なし"}
                          </span>
                          <span className="text-slate-500">（デフォルト）</span>
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <span className="rounded-lg bg-white px-2 py-1 ring-1 ring-slate-200">
                      営業時間: {formatTime(openTime)} - {formatTime(closeTime)}
                    </span>
                    <span className="text-slate-500">（デフォルト）</span>
                  </div>
                )}

                {limitMode ? (
                  <div className="mt-3 rounded-xl bg-slate-50 px-2 py-2 ring-1 ring-slate-200/70">
                    <div className="text-xs font-semibold text-slate-600">予約上限</div>
                    <label className="mt-2 flex items-center gap-2 text-xs font-medium text-slate-600">
                      <input
                        type="checkbox"
                        checked={selectedDayLimit.enabled === true}
                        onChange={(e) => {
                          const enabled = e.target.checked;
                          setDayLimitOverrides((prev) => {
                            if (!enabled) {
                              return { ...prev, [selectedYmd]: { enabled: false } };
                            }
                            return {
                              ...prev,
                              [selectedYmd]: {
                                enabled: true,
                                dailyLimit: defaultDailyLimit,
                                hourlyLimit: defaultHourlyLimit
                              }
                            };
                          });
                        }}
                        disabled={limitFieldDisabled || selectedYmd < formatYmd(new Date())}
                        className="h-4 w-4 rounded border-slate-300 text-slate-900"
                      />
                      個別予約上限を設定
                    </label>

                    {selectedDayLimit.enabled ? (
                      <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {(limitMode === "daily" || limitMode === "both") ? (
                          <label className="block">
                            <div className="mb-1 text-xs font-semibold text-slate-600">日毎の上限数</div>
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={1}
                                value={selectedDayLimit.dailyLimit ?? ""}
                                onChange={(e) => {
                                  const value = e.target.value;
                                  setDayLimitOverrides((prev) => {
                                    const cur = prev[selectedYmd];
                                    if (!cur?.enabled) return prev;
                                    return {
                                      ...prev,
                                      [selectedYmd]: {
                                        ...cur,
                                        dailyLimit: value === "" ? null : Number(value)
                                      }
                                    };
                                  });
                                }}
                                placeholder="上限なし"
                                disabled={limitFieldDisabled || selectedYmd < formatYmd(new Date())}
                                readOnly={limitFieldDisabled}
                                className={[
                                  "h-9 w-full rounded-xl border border-slate-200 px-3 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50",
                                  limitFieldDisabled
                                    ? "bg-slate-50 text-slate-400 cursor-not-allowed"
                                    : "bg-white text-slate-800"
                                ].join(" ")}
                              />
                              <span className="text-sm text-slate-600">件</span>
                            </div>
                          </label>
                        ) : null}
                        {(limitMode === "hourly" || limitMode === "both") ? (
                          <label className="block">
                            <div className="mb-1 text-xs font-semibold text-slate-600">時間毎の上限数</div>
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={1}
                                value={selectedDayLimit.hourlyLimit ?? ""}
                                onChange={(e) => {
                                  const value = e.target.value;
                                  setDayLimitOverrides((prev) => {
                                    const cur = prev[selectedYmd];
                                    if (!cur?.enabled) return prev;
                                    return {
                                      ...prev,
                                      [selectedYmd]: {
                                        ...cur,
                                        hourlyLimit: value === "" ? null : Number(value)
                                      }
                                    };
                                  });
                                }}
                                placeholder="上限なし"
                                disabled={limitFieldDisabled || selectedYmd < formatYmd(new Date())}
                                readOnly={limitFieldDisabled}
                                className={[
                                  "h-9 w-full rounded-xl border border-slate-200 px-3 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50",
                                  limitFieldDisabled
                                    ? "bg-slate-50 text-slate-400 cursor-not-allowed"
                                    : "bg-white text-slate-800"
                                ].join(" ")}
                              />
                              <span className="text-sm text-slate-600">件</span>
                            </div>
                          </label>
                        ) : null}
                      </div>
                    ) : (
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                        <ReservationLimitBadges summary={defaultLimitSummary} />
                        <span className="text-slate-500">（デフォルト）</span>
                      </div>
                    )}
                    {!isManager ? (
                      <p className="mt-2 text-xs text-slate-500">個別の予約上限は店長のみ変更できます</p>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-500">
                    予約上限は未設定です。店長設定の「店の営業情報」にある「予約の数上限」で設定できます。
                  </p>
                )}
              </div>
            ) : (
              <div className="mt-3 text-xs text-slate-400">
                未設定/営業日以外では営業時間の個別設定は表示しません
              </div>
            )}
          </div>
        </div>
        </>
        )}
      </Card>
      ) : null}

      {showBottomSave ? (
        <div className="mt-4 flex items-center justify-end gap-2">
          {loading ? (
            <div className="text-sm text-slate-500">読み込み中...</div>
          ) : (
            <button
              type="button"
              onClick={() => void handleSave(effectiveSaveScope)}
              disabled={saving}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              💾 保存
            </button>
          )}
        </div>
      ) : loading && !readOnly ? (
        <div className="mt-4 text-sm text-slate-500">読み込み中...</div>
      ) : null}
    </div>
  );
}

export type AdminSettingsVariant = "full" | "personal-hours";

export function AdminSettingsShared({ variant }: { variant: AdminSettingsVariant }) {
  const router = useRouter();
  const { currentIp, isLoading: ipContextLoading } = useAdminAccess();
  const ipReady = !ipContextLoading && !!currentIp;
  const [settingsEntrance, setSettingsEntrance] = useState<"checking" | "in" | "out">(
    variant === "personal-hours" ? "in" : "checking"
  );

  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  const [openTime, setOpenTime] = useState("10:00");
  const [closeTime, setCloseTime] = useState("19:00");
  const [deadlineHours, setDeadlineHours] = useState<number>(24);
  const [sameDayLeadMinutes, setSameDayLeadMinutes] = useState<number>(90);
  const [sameDayLeadMinutesInput, setSameDayLeadMinutesInput] = useState("90");
  const [defaultSlotDurationMinutes, setDefaultSlotDurationMinutes] = useState<number>(60);
  const [lunchEnabled, setLunchEnabled] = useState<boolean>(false);
  const [lunchStart, setLunchStart] = useState<string>("12:00");
  const [lunchEnd, setLunchEnd] = useState<string>("13:00");
  const [slotIntervalMinutes, setSlotIntervalMinutes] = useState<CustomerSlotIntervalMinutes>(15);
  const [businessHoursUnlocked, setBusinessHoursUnlocked] = useState(false);
  const [shopHoursConfigured, setShopHoursConfigured] = useState(false);
  const [closedWeekdays, setClosedWeekdays] = useState<number[]>([]);
  const [nextMonthUnsetCount, setNextMonthUnsetCount] = useState(0);

  const handleSlotIntervalChange = (next: CustomerSlotIntervalMinutes) => {
    setSlotIntervalMinutes(next);
    const { start: o, end: c } = alignOpenClosePair(openTime, closeTime, next);
    setOpenTime(o);
    setCloseTime(c);
    if (lunchEnabled) {
      const { start: ls, end: le } = alignOpenClosePair(lunchStart, lunchEnd, next);
      setLunchStart(ls);
      setLunchEnd(le);
    }
  };

  // Reservation limit settings
  const [dailyLimit, setDailyLimit] = useState<number | null>(null);
  const [hourlyLimit, setHourlyLimit] = useState<number | null>(null);
  const [limitMode, setLimitMode] = useState<"daily" | "hourly" | "both" | null>(null);
  const [headcountHourlyLimitMode, setHeadcountHourlyLimitMode] =
    useState<HeadcountHourlyLimitMode>("per_reservation");

  const headcountLimitSettings = useMemo(
    () => ({
      reservation_limit_mode: limitMode,
      reservation_hourly_limit: hourlyLimit,
      headcount_hourly_limit_mode: headcountHourlyLimitMode
    }),
    [limitMode, hourlyLimit, headcountHourlyLimitMode]
  );
  const headcountEnabled = canUseHeadcountUnit(headcountLimitSettings);
  const headcountMax = headcountMaxFromSettings(headcountLimitSettings);

  const monthStart = useMemo(() => startOfMonth(currentDate), [currentDate]);
  const monthEnd = useMemo(() => endOfMonth(currentDate), [currentDate]);
  const monthDays = useMemo(() => Array.from({ length: monthEnd.getDate() }, (_, i) => addDays(monthStart, i)), [monthStart, monthEnd]);

  const calendarStart = useMemo(() => startOfWeekMonday(monthStart), [monthStart]);
  const calendarEnd = useMemo(() => endOfWeekSunday(monthEnd), [monthEnd]);
  const calendarDays = useMemo(() => {
    const days: Date[] = [];
    for (let d = new Date(calendarStart); d <= calendarEnd; d = addDays(d, 1)) {
      days.push(d);
    }
    return days;
  }, [calendarStart, calendarEnd]);

  const [dayStatus, setDayStatus] = useState<Record<string, DayStatus>>({});
  const [dayHours, setDayHours] = useState<Record<string, DayHoursOverride>>({});
  // Initial state for comparison (to detect changes)
  const [initialDayStatus, setInitialDayStatus] = useState<Record<string, DayStatus>>({});
  const [initialDayHours, setInitialDayHours] = useState<Record<string, DayHoursOverride>>({});
  const [dayLimitOverrides, setDayLimitOverrides] = useState<Record<string, DayReservationLimitOverride>>({});
  const [initialDayLimitOverrides, setInitialDayLimitOverrides] = useState<
    Record<string, DayReservationLimitOverride>
  >({});
  const [selectedYmd, setSelectedYmd] = useState<string>(() => formatYmd(new Date()));
  const [monthBusinessDays, setMonthBusinessDays] = useState<BusinessDay[]>([]);
  const [activeStaffIds, setActiveStaffIds] = useState<Set<string>>(() => new Set());
  const [currentStaffId, setCurrentStaffId] = useState<string | null>(null);
  const [staffInfo, setStaffInfo] = useState<{ role: "manager" | "staff" } | null>(null);
  
  // Tab state（1 アクセス許可 → 2 店の営業情報 → 3 メニュー編集 → 4 送信メッセージ）
  const [activeTab, setActiveTab] = useState<string>(readInitialSettingsTab);
  
  // Treatments management
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [loadingTreatments, setLoadingTreatments] = useState(false);
  const [editingTreatment, setEditingTreatment] = useState<Treatment | null>(null);
  const [creatingTreatment, setCreatingTreatment] = useState(false);
  const [creatingChildForParent, setCreatingChildForParent] = useState<Treatment | null>(null);
  const [savingTreatment, setSavingTreatment] = useState(false);

  const isManager = staffInfo?.role === "manager";

  const staffCountByDay = useMemo(
    () =>
      buildStaffCountByDay({
        businessDays: monthBusinessDays,
        activeStaffIds,
        currentStaffId,
        dayStatus
      }),
    [monthBusinessDays, activeStaffIds, currentStaffId, dayStatus]
  );

  const reservationLimitSummary = useMemo(() => {
    const override = dayLimitOverrides[selectedYmd];
    const effective = effectiveReservationLimits(
      { dailyLimit, hourlyLimit, limitMode },
      override
    );
    return buildReservationLimitSummaryBadges({ ...effective, limitMode });
  }, [selectedYmd, dayLimitOverrides, dailyLimit, hourlyLimit, limitMode]);

  const deadlineSplit = useMemo(() => splitReservationDeadlineHours(deadlineHours), [deadlineHours]);

  useEffect(() => {
    if (variant !== "full") return;
    if (!ipReady) return;
    let cancelled = false;
    void getCurrentRole().then((role) => {
      if (cancelled) return;
      if (role === "manager") setSettingsEntrance("in");
      else {
        setSettingsEntrance("out");
        router.replace(role === "staff" ? "/admin/business-hours" : "/admin?view=calendar");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [variant, router, ipReady]);

  useEffect(() => {
    if (variant !== "full") return;
    const tab = new URLSearchParams(window.location.search).get("tab");
    if (!tab) return;
    if (tab === "ip-management") {
      setActiveTab("ip-management");
      return;
    }
    if (tab === "reservation-limits") {
      setActiveTab("business-hours");
      router.replace("/admin/settings?tab=business-hours");
      return;
    }
    if (["business-hours", "treatments", "message-templates"].includes(tab)) {
      setActiveTab(tab);
    }
  }, [variant, router]);

  // Load treatments
  useEffect(() => {
    if (activeTab === "treatments") {
      async function loadTreatments() {
        try {
          setLoadingTreatments(true);
          const data = await getTreatments();
          setTreatments(data);
        } catch (err) {
          console.error("Failed to load treatments:", err);
        } finally {
          setLoadingTreatments(false);
        }
      }
      loadTreatments();
    }
  }, [activeTab]);


  // Load settings
  useEffect(() => {
    if (!ipReady) return;
    let cancelled = false;

    async function loadSettings() {
      try {
        setLoading(true);

        // Get current user's staff ID
        const staffId = await getCurrentStaffId();
        if (!cancelled) {
          setCurrentStaffId(staffId);
        }

        // IP に紐づく staff 行がなくても、プロキシのロールで店長判定できるようにする
        const info = await getCurrentStaffInfo();
        let navRole: "manager" | "staff" | null = info?.role ?? null;
        if (!navRole) {
          const proxyRole = await getCurrentRole();
          if (proxyRole === "manager" || proxyRole === "staff") navRole = proxyRole;
        }
        if (!cancelled) {
          if (navRole) setStaffInfo({ role: navRole });
          else setStaffInfo(null);
        }

        // Load app settings（個別昼休憩の欠損補完にもデフォルト値を使う）
        let defaultLunchStart = "12:00";
        let defaultLunchEnd = "13:00";
        let loadedInterval: CustomerSlotIntervalMinutes = 15;
        try {
          const settings = await getAppSettings();
          if (!cancelled) {
            defaultLunchStart = settings.default_lunch_start || "12:00";
            defaultLunchEnd = settings.default_lunch_end || "13:00";
            const interval = parseCustomerSlotIntervalMinutes(settings.customer_slot_interval_minutes);
            loadedInterval = interval;
            setSlotIntervalMinutes(interval);
            setBusinessHoursUnlocked(
              isDefaultBusinessHoursConfiguredInJst(settings.created_at, settings.updated_at)
            );
            const { start: openT, end: closeT } = alignOpenClosePair(
              settings.default_open_time,
              settings.default_close_time,
              interval
            );
            setOpenTime(openT);
            setCloseTime(closeT);
            setDeadlineHours(
              Math.min(48, Math.max(1, Math.round(Number(settings.reservation_deadline_hours) || 24)))
            );
            {
              const lead = settings.customer_same_day_lead_minutes ?? 90;
              setSameDayLeadMinutes(lead);
              setSameDayLeadMinutesInput(String(lead));
            }
            setDefaultSlotDurationMinutes(settings.default_slot_duration_minutes ?? 60);
            setLunchEnabled(settings.default_lunch_enabled);
            const { start: ls, end: le } = alignOpenClosePair(defaultLunchStart, defaultLunchEnd, interval);
            setLunchStart(ls);
            setLunchEnd(le);
            setDailyLimit(settings.reservation_daily_limit ?? null);
            setHourlyLimit(settings.reservation_hourly_limit ?? null);
            setLimitMode(settings.reservation_limit_mode ?? null);
            setHeadcountHourlyLimitMode(
              settings.headcount_hourly_limit_mode === "per_person" ? "per_person" : "per_reservation"
            );
            setClosedWeekdays(parseDefaultClosedWeekdays(settings.default_closed_weekdays));
            setShopHoursConfigured(settings.shop_hours_configured ?? false);
          }
        } catch (settingsError) {
          // If settings load fails, skip it
          console.warn("Failed to load app settings:", settingsError);
        }

        // Load business days for month (filter by current user's staff_id)
        const businessDays = await getBusinessDays(monthStart, monthEnd);
        if (!cancelled) {
          setMonthBusinessDays(businessDays);
          const statusMap: Record<string, DayStatus> = {};
          for (const d of monthDays) {
            const ymd = formatYmd(d);
            const dayData = businessDays.find((bd) => bd.day === ymd && bd.staff_id === staffId);
            statusMap[ymd] = dayData ? (dayData.status as DayStatus) : "unset";
          }
          setDayStatus(statusMap);
          setInitialDayStatus({ ...statusMap }); // Save initial state
        }

        // Load business hours overrides for month (filter by current user's staff_id)
        const overrides = await getBusinessHoursOverrides(monthStart, monthEnd);
        if (!cancelled) {
          const hoursMap: Record<string, DayHoursOverride> = {};
          for (const d of monthDays) {
            const ymd = formatYmd(d);
            const override = overrides.find((o) => o.day === ymd && o.staff_id === staffId);
            if (override) {
              const { start: openT, end: closeT } = alignOpenClosePair(
                override.open_time,
                override.close_time,
                loadedInterval
              );
              let lunchStartN: string | undefined;
              let lunchEndN: string | undefined;
              if (override.lunch_enabled) {
                const rawS = override.lunch_start || defaultLunchStart;
                const rawE = override.lunch_end || defaultLunchEnd;
                const { start: ls, end: le } = alignOpenClosePair(rawS, rawE, loadedInterval);
                lunchStartN = ls;
                lunchEndN = le;
              }
              hoursMap[ymd] = {
                enabled: true,
                openTime: openT,
                closeTime: closeT,
                lunchOverrideEnabled: override.lunch_enabled,
                lunchStart: lunchStartN,
                lunchEnd: lunchEndN
              };
            } else {
              hoursMap[ymd] = { enabled: false };
            }
          }
          setDayHours(hoursMap);
          setInitialDayHours({ ...hoursMap }); // Save initial state
        }

        const limitOverrides = await getReservationLimitOverrides(monthStart, monthEnd);
        if (!cancelled) {
          const limitMap: Record<string, DayReservationLimitOverride> = {};
          for (const d of monthDays) {
            const ymd = formatYmd(d);
            const row = limitOverrides.find((o) => o.day === ymd);
            limitMap[ymd] = reservationLimitOverrideFromRow(row);
          }
          setDayLimitOverrides(limitMap);
          setInitialDayLimitOverrides({ ...limitMap });
        }

        // Load active staff IDs for attendance count
        const staff = await getActiveStaff();
        if (!cancelled) {
          setActiveStaffIds(new Set(staff.map((s) => s.id)));
        }

        if (variant === "personal-hours" && staffId) {
          const nextMonthStart = addMonths(monthStart, 1);
          const nextMonthEnd = endOfMonth(nextMonthStart);
          const nextMonthDayList = Array.from(
            { length: nextMonthEnd.getDate() },
            (_, i) => addDays(nextMonthStart, i)
          );
          const nextMonthBusinessDays = await getBusinessDays(nextMonthStart, nextMonthEnd);
          if (!cancelled) {
            setNextMonthUnsetCount(
              countUnsetDaysInRange(nextMonthDayList, nextMonthBusinessDays, staffId, todayYmdInJst())
            );
          }
        } else if (!cancelled) {
          setNextMonthUnsetCount(0);
        }
      } catch (err) {
        if (!cancelled) {
          setFlash(`エラー: ${err instanceof Error ? err.message : "設定の読み込みに失敗しました"}`);
          console.error("Failed to load settings:", err);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadSettings();

    return () => {
      cancelled = true;
    };
  }, [monthStart, monthEnd, monthDays, variant, ipReady]);

  const bulkFillRange = useMemo(
    () =>
      getBulkFillDateRange({
        todayYmd: todayYmdInJst(),
        displayedMonthStart: monthStart,
        displayedMonthEnd: monthEnd
      }),
    [monthStart, monthEnd]
  );

  const bulkFillDisabled = loading || saving || !bulkFillRange;

  const showNextMonthUnsetBanner = useMemo(
    () =>
      variant === "personal-hours" &&
      shouldShowNextMonthUnsetBanner({
        todayYmd: todayYmdInJst(),
        nextMonthUnsetCount
      }),
    [variant, nextMonthUnsetCount]
  );

  const nextMonthBannerLabel = useMemo(() => {
    const nextMonth = addMonths(startOfMonth(new Date()), 1);
    return `${nextMonth.getFullYear()}/${String(nextMonth.getMonth() + 1).padStart(2, "0")}`;
  }, []);

  const handleNavigateToNextMonth = () => {
    setCurrentDate((d) => addMonths(startOfMonth(d), 1));
  };

  const handleBulkFillBusinessDays = async () => {
    const range = bulkFillRange;
    if (!range) return;

    const { toApply, skippedCount } = planBulkBusinessDays({
      startYmd: range.startYmd,
      endYmd: range.endYmd,
      closedWeekdays,
      currentDayStatus: dayStatus
    });

    if (toApply.length === 0) {
      setFlash("設定対象の日付がありません（手動設定済みの日のみの可能性があります）");
      return;
    }

    const ok = confirm(
      `${range.startYmd} から ${range.endYmd} まで ${toApply.length} 日分の営業日を設定します。\n手動設定済みの営業日・休日は変更しません（${skippedCount} 日スキップ）。\nよろしいですか？`
    );
    if (!ok) return;

    try {
      setSaving(true);
      setFlash(null);
      const staffId = await getCurrentStaffId();
      await applyBulkBusinessDays(toApply, staffId);

      const nextStatus = { ...dayStatus };
      for (const { ymd, status } of toApply) {
        nextStatus[ymd] = status;
      }
      setDayStatus(nextStatus);
      setInitialDayStatus({ ...nextStatus });

      setMonthBusinessDays((prev) => {
        let next = [...prev];
        for (const { ymd, status } of toApply) {
          next = next.filter((bd) => !(bd.day === ymd && bd.staff_id === staffId));
          const existing = prev.find((bd) => bd.day === ymd && bd.staff_id === staffId);
          next.push({
            day: ymd,
            staff_id: staffId,
            status,
            created_at: existing?.created_at ?? new Date().toISOString(),
            updated_at: new Date().toISOString()
          });
        }
        return next;
      });

      if (variant === "personal-hours") {
        const nextMonthStart = addMonths(monthStart, 1);
        const nextMonthEnd = endOfMonth(nextMonthStart);
        const nextMonthDayList = Array.from(
          { length: nextMonthEnd.getDate() },
          (_, i) => addDays(nextMonthStart, i)
        );
        const nextMonthBusinessDays = await getBusinessDays(nextMonthStart, nextMonthEnd);
        setNextMonthUnsetCount(
          countUnsetDaysInRange(nextMonthDayList, nextMonthBusinessDays, staffId, todayYmdInJst())
        );
      }

      setFlash("営業日を設定しました");
    } catch (err) {
      setFlash(`エラー: ${err instanceof Error ? err.message : "営業日の一括設定に失敗しました"}`);
      console.error("Failed to bulk fill business days:", err);
    } finally {
      setSaving(false);
    }
  };

  const unsetCount = useMemo(() => {
    const todayYmd = formatYmd(new Date());
    return monthDays.filter((d) => {
      const ymd = formatYmd(d);
      // 過去日はカウントから除外
      if (ymd < todayYmd) {
        return false;
      }
      return (dayStatus[ymd] ?? "unset") === "unset";
    }).length;
  }, [monthDays, dayStatus]);

  const handleSave = async (scope: SaveScope = "all") => {
    try {
      setSaving(true);
      setFlash(null);

      // Get current user's staff ID
      const staffId = await getCurrentStaffId();

      // Save app settings（店長のみ）
      if (isManager && scope !== "days") {
        if (scope === "slotInterval") {
          const updated = await updateAppSettings({
            customer_slot_interval_minutes: slotIntervalMinutes
          });
          setBusinessHoursUnlocked(
            isDefaultBusinessHoursConfiguredInJst(updated.created_at, updated.updated_at)
          );
        } else if (scope === "hours") {
          const updated = await updateAppSettings({
            customer_slot_interval_minutes: slotIntervalMinutes,
            default_open_time: openTime,
            default_close_time: closeTime,
            default_lunch_enabled: lunchEnabled,
            default_lunch_start: lunchEnabled ? lunchStart : null,
            default_lunch_end: lunchEnabled ? lunchEnd : null,
            default_closed_weekdays: closedWeekdays,
            shop_hours_configured: true
          });
          setBusinessHoursUnlocked(
            isDefaultBusinessHoursConfiguredInJst(updated.created_at, updated.updated_at)
          );
          setShopHoursConfigured(updated.shop_hours_configured ?? true);
        } else if (scope === "limits" || scope === "all") {
          const headcountValidation = validateHeadcountTreatmentsAgainstSettings(
            treatments.map((t) => ({
              name: t.name,
              quantity_unit: t.quantity_unit,
              quantity_value: t.quantity_value
            })),
            {
              reservation_limit_mode: limitMode,
              reservation_hourly_limit: hourlyLimit,
              headcount_hourly_limit_mode: headcountHourlyLimitMode
            }
          );
          if (headcountValidation) {
            throw new Error(headcountValidation);
          }

          const leadMinutes = (() => {
            const parsed = parseAdminNonNegativeInteger(sameDayLeadMinutesInput);
            const n = parsed ?? sameDayLeadMinutes;
            return Math.max(0, Math.min(1440, n));
          })();
          setSameDayLeadMinutes(leadMinutes);
          setSameDayLeadMinutesInput(String(leadMinutes));

          await updateAppSettings({
            reservation_deadline_hours: deadlineHours,
            customer_same_day_lead_minutes: leadMinutes,
            default_slot_duration_minutes: defaultSlotDurationMinutes,
            reservation_daily_limit: dailyLimit,
            reservation_hourly_limit: hourlyLimit,
            reservation_limit_mode: limitMode,
            headcount_hourly_limit_mode: headcountHourlyLimitMode
          });
        }
      }

      if (scope === "days" || scope === "all") {
        // Collect changes for business days (only changed days)
        const businessDayPromises: Promise<void | BusinessDay>[] = [];
        for (const d of monthDays) {
          const ymd = formatYmd(d);
          const currentStatus = dayStatus[ymd] || "unset";
          const initialStatus = initialDayStatus[ymd] || "unset";
          
          // Only save if status changed
          if (currentStatus !== initialStatus) {
            if (currentStatus === "unset") {
              businessDayPromises.push(deleteBusinessDay(ymd, staffId));
            } else {
              businessDayPromises.push(upsertBusinessDay(ymd, currentStatus, staffId));
            }
          }
        }

        // Collect changes for business hours overrides (only changed days)
        const businessHoursPromises: Promise<void | BusinessHoursOverride>[] = [];
        for (const d of monthDays) {
          const ymd = formatYmd(d);
          const currentHours = dayHours[ymd];
          const initialHours = initialDayHours[ymd];
          
          // Check if hours changed
          const currentEnabled = currentHours?.enabled === true;
          const initialEnabled = initialHours?.enabled === true;
          const hoursChanged = 
            currentEnabled !== initialEnabled ||
            (currentEnabled && initialEnabled && (
              currentHours.openTime !== initialHours.openTime ||
              currentHours.closeTime !== initialHours.closeTime ||
              currentHours.lunchOverrideEnabled !== initialHours.lunchOverrideEnabled ||
              currentHours.lunchStart !== initialHours.lunchStart ||
              currentHours.lunchEnd !== initialHours.lunchEnd
            ));
          
          // Only save if hours changed
          if (hoursChanged) {
            if (!currentHours || !currentHours.enabled) {
              businessHoursPromises.push(deleteBusinessHoursOverride(ymd, staffId));
            } else {
              businessHoursPromises.push(upsertBusinessHoursOverride({
                day: ymd,
                open_time: currentHours.openTime,
                close_time: currentHours.closeTime,
                lunch_enabled: currentHours.lunchOverrideEnabled,
                lunch_start: currentHours.lunchOverrideEnabled ? currentHours.lunchStart || null : null,
                lunch_end: currentHours.lunchOverrideEnabled ? currentHours.lunchEnd || null : null,
                staff_id: staffId
              }));
            }
          }
        }

        const limitPromises: Promise<void>[] = [];
        if (isManager) {
          for (const d of monthDays) {
            const ymd = formatYmd(d);
            const current = dayLimitOverrides[ymd] ?? { enabled: false };
            const initial = initialDayLimitOverrides[ymd] ?? { enabled: false };
            if (!dayLimitOverrideChanged(current, initial)) continue;

            if (!current.enabled) {
              limitPromises.push(deleteReservationLimitOverride(ymd));
            } else {
              limitPromises.push(
                upsertReservationLimitOverride({
                  day: ymd,
                  staff_id: staffId,
                  daily_limit: limitMode === "hourly" ? null : current.dailyLimit,
                  hourly_limit: limitMode === "daily" ? null : current.hourlyLimit
                }).then(() => undefined)
              );
            }
          }
        }

        // Execute all saves in parallel
        await Promise.all([...businessDayPromises, ...businessHoursPromises, ...limitPromises]);

        // Update initial state to current state after successful save
        setInitialDayStatus({ ...dayStatus });
        setInitialDayHours({ ...dayHours });
        setInitialDayLimitOverrides({ ...dayLimitOverrides });

        setMonthBusinessDays((prev) => {
          let next = [...prev];
          for (const d of monthDays) {
            const ymd = formatYmd(d);
            const currentStatus = dayStatus[ymd] || "unset";
            const initialStatus = initialDayStatus[ymd] || "unset";
            if (currentStatus === initialStatus) continue;

            next = next.filter((bd) => !(bd.day === ymd && bd.staff_id === staffId));
            if (currentStatus !== "unset") {
              const existing = prev.find((bd) => bd.day === ymd && bd.staff_id === staffId);
              next.push({
                day: ymd,
                staff_id: staffId,
                status: currentStatus as "open" | "holiday" | "closed",
                created_at: existing?.created_at ?? new Date().toISOString(),
                updated_at: new Date().toISOString()
              });
            }
          }
          return next;
        });
      }

      setFlash("設定を保存しました");
    } catch (err) {
      setFlash(`エラー: ${err instanceof Error ? err.message : "設定の保存に失敗しました"}`);
      console.error("Failed to save settings:", err);
    } finally {
      setSaving(false);
    }
  };

  // Auto-dismiss flash after 5000ms
  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(null), 5000);
    return () => window.clearTimeout(t);
  }, [flash]);

  const dismissFlash = () => {
    setFlash(null);
  };

  if (variant === "full") {
    if (settingsEntrance === "checking" || settingsEntrance === "out") {
      return (
        <Card title="読み込み中">
          <p className="text-sm leading-6 text-slate-700">
            {settingsEntrance === "out" ? "移動しています…" : "権限を確認しています…"}
          </p>
        </Card>
      );
    }
  }

  if (variant === "personal-hours") {
    return (
      <div className="space-y-4">
        <BusyOverlay active={saving || savingTreatment} label={saving ? "保存中..." : savingTreatment ? "保存中..." : ""} />
        {flash ? (
          <div className="sticky top-3 z-40">
            <div className="mx-auto max-w-5xl px-4">
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-lg ring-1 ring-black/10">
                <div className="min-w-0 truncate">{flash}</div>
                <button
                  type="button"
                  onClick={dismissFlash}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-white/80 hover:bg-white/10"
                  aria-label="閉じる"
                >
                  ×
                </button>
              </div>
            </div>
          </div>
        ) : null}
        <MaintenanceBanner />
        <Card>
          <AdminNav />
        </Card>
        <Card title="営業日と時間設定">
          <p className="mb-4 text-sm leading-6 text-slate-600">
            ここではお客様がLINEから予約可能な営業日と日毎の営業時間を設定できます。デフォルト営業時間は店長が編集しています。
          </p>
          <PersonalHoursInnerContent
          showHoursSection={false}
          showBusinessCalendarSection
          saveScope="days"
          slotIntervalMinutes={slotIntervalMinutes}
          onSlotIntervalChange={handleSlotIntervalChange}
          businessHoursUnlocked={businessHoursUnlocked}
          shopHoursConfigured={shopHoursConfigured}
          loading={loading}
          saving={saving}
          staffInfo={staffInfo}
          openTime={openTime}
          setOpenTime={setOpenTime}
          closeTime={closeTime}
          setCloseTime={setCloseTime}
          lunchEnabled={lunchEnabled}
          setLunchEnabled={setLunchEnabled}
          lunchStart={lunchStart}
          setLunchStart={setLunchStart}
          lunchEnd={lunchEnd}
          setLunchEnd={setLunchEnd}
          currentDate={currentDate}
          setCurrentDate={setCurrentDate}
          calendarDays={calendarDays}
          dayStatus={dayStatus}
          setDayStatus={setDayStatus}
          dayHours={dayHours}
          setDayHours={setDayHours}
          selectedYmd={selectedYmd}
          setSelectedYmd={setSelectedYmd}
          staffCountByDay={staffCountByDay}
          unsetCount={unsetCount}
          handleSave={handleSave}
          limitMode={limitMode}
          defaultDailyLimit={dailyLimit}
          defaultHourlyLimit={hourlyLimit}
          dayLimitOverrides={dayLimitOverrides}
          setDayLimitOverrides={setDayLimitOverrides}
          reservationLimitSummary={reservationLimitSummary}
          isManager={isManager}
          closedWeekdays={closedWeekdays}
          setClosedWeekdays={setClosedWeekdays}
          onBulkFillBusinessDays={handleBulkFillBusinessDays}
          bulkFillDisabled={bulkFillDisabled}
          showNextMonthUnsetBanner={showNextMonthUnsetBanner}
          onNavigateToNextMonth={handleNavigateToNextMonth}
          nextMonthBannerLabel={nextMonthBannerLabel}
        />
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <BusyOverlay active={saving || savingTreatment} label={saving ? "保存中..." : savingTreatment ? "保存中..." : ""} />
      {flash ? (
        <div className="sticky top-3 z-40">
          <div className="mx-auto max-w-5xl px-4">
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-lg ring-1 ring-black/10">
              <div className="min-w-0 truncate">{flash}</div>
              <button
                type="button"
                onClick={dismissFlash}
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-white/80 hover:bg-white/10"
                aria-label="閉じる"
              >
                ×
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <MaintenanceBanner />

      <Card>
        <AdminNav />
      </Card>

      <Card>
        <Tabs
          activeTab={activeTab}
          onTabChange={setActiveTab}
          tabs={[
            {
              id: "ip-management",
              label: "🔒📱アクセス許可",
              content: (
                <div className="space-y-4">
                  <AdminIpAccessSection />
                </div>
              )
            },
            {
              id: "business-hours",
              label: "🏪店の営業情報",
              content: (
                <div className="space-y-4">
                <PersonalHoursInnerContent
                  showSlotIntervalStep
                  showHoursSection
                  showBusinessCalendarSection={false}
                  saveScope="hours"
                  slotIntervalMinutes={slotIntervalMinutes}
                  onSlotIntervalChange={handleSlotIntervalChange}
                  businessHoursUnlocked={businessHoursUnlocked}
                  shopHoursConfigured={shopHoursConfigured}
                  loading={loading}
                  saving={saving}
                  staffInfo={staffInfo}
                  openTime={openTime}
                  setOpenTime={setOpenTime}
                  closeTime={closeTime}
                  setCloseTime={setCloseTime}
                  lunchEnabled={lunchEnabled}
                  setLunchEnabled={setLunchEnabled}
                  lunchStart={lunchStart}
                  setLunchStart={setLunchStart}
                  lunchEnd={lunchEnd}
                  setLunchEnd={setLunchEnd}
                  currentDate={currentDate}
                  setCurrentDate={setCurrentDate}
                  calendarDays={calendarDays}
                  dayStatus={dayStatus}
                  setDayStatus={setDayStatus}
                  dayHours={dayHours}
                  setDayHours={setDayHours}
                  selectedYmd={selectedYmd}
                  setSelectedYmd={setSelectedYmd}
                  staffCountByDay={staffCountByDay}
                  unsetCount={unsetCount}
                  handleSave={handleSave}
                  limitMode={limitMode}
                  defaultDailyLimit={dailyLimit}
                  defaultHourlyLimit={hourlyLimit}
                  dayLimitOverrides={dayLimitOverrides}
                  setDayLimitOverrides={setDayLimitOverrides}
                  reservationLimitSummary={reservationLimitSummary}
                  isManager={isManager}
                  closedWeekdays={closedWeekdays}
                  setClosedWeekdays={setClosedWeekdays}
                  onBulkFillBusinessDays={handleBulkFillBusinessDays}
                  bulkFillDisabled={bulkFillDisabled}
                  showNextMonthUnsetBanner={showNextMonthUnsetBanner}
                  onNavigateToNextMonth={handleNavigateToNextMonth}
                  nextMonthBannerLabel={nextMonthBannerLabel}
                />
                <div className="space-y-4">
                  <Card
                    title="予約できる時刻の上限"
                    right={
                      <span className="inline-flex shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                        予約時刻基準
                      </span>
                    }
                  >
                    <p className="text-sm leading-6 text-slate-600">
                      来店開始時刻の <span className="font-semibold">何日前・何時間前まで</span>{" "}
                      新規予約と予約変更でその枠を選べるかを設定します（合計 1〜48 時間前）。この時刻を過ぎた枠は、予約画面の日付と時間に出ません。
                    </p>
                    <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:gap-4">
                      <label className="block shrink-0 sm:w-40">
                        <div className="mb-1 text-xs font-semibold text-slate-600">日</div>
                        <select
                          value={deadlineSplit.days}
                          onChange={(e) => {
                            const newDays = Number(e.target.value) as 0 | 1 | 2;
                            setDeadlineHours(adjustDeadlineAfterDaysChange(deadlineHours, newDays));
                          }}
                          disabled={staffInfo?.role === "staff"}
                          className={[
                            "h-10 w-full rounded-xl border border-slate-200 px-3 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50",
                            staffInfo?.role === "staff"
                              ? "bg-slate-50 text-slate-600 cursor-not-allowed"
                              : "bg-white text-slate-800"
                          ].join(" ")}
                        >
                          <option value={0}>0日</option>
                          <option value={1}>1日</option>
                          <option value={2}>2日（48時間前）</option>
                        </select>
                      </label>
                      <div className="min-w-0 flex-1">
                        <div className="mb-1 text-xs font-semibold text-slate-600">時間（スライダー）</div>
                        {deadlineSplit.days === 2 ? (
                          <p className="text-sm text-slate-600">
                            2日0時間まで（合計 48 時間前）。日を変えると時間を調整できます。
                          </p>
                        ) : (
                          <div className="flex items-center gap-3">
                            <input
                              type="range"
                              min={deadlineSplit.days === 0 ? 1 : 0}
                              max={deadlineSplit.days === 0 ? 23 : 24}
                              value={deadlineSplit.hours}
                              onChange={(e) => {
                                const h = Number(e.target.value);
                                setDeadlineHours(
                                  deadlineSplit.days === 0 ? h : 24 + Math.max(0, Math.min(24, h))
                                );
                              }}
                              disabled={staffInfo?.role === "staff"}
                              readOnly={staffInfo?.role === "staff"}
                              className={[
                                "w-full",
                                staffInfo?.role === "staff" ? "cursor-not-allowed" : ""
                              ].join(" ")}
                            />
                            <div
                              className={[
                                "w-28 shrink-0 text-right text-sm font-semibold tabular-nums",
                                staffInfo?.role === "staff" ? "text-slate-600" : "text-slate-800"
                              ].join(" ")}
                            >
                              {deadlineSplit.hours}時間
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                    <p className="mt-3 text-sm font-medium text-slate-700">
                      {deadlineSplit.days}日{deadlineSplit.hours}時間
                      <span className="ml-2 font-normal text-slate-500">
                        （合計 {deadlineSplit.total} 時間前まで予約・変更できます）
                      </span>
                    </p>
                    <p className="mt-2 text-xs text-slate-500">
                      新規予約でも予約変更でも、同じ上限です。キャンセル期限の表示もこの時刻です。
                    </p>
                  </Card>

                  <Card
                    title="当日予約の締切（現在時刻から）"
                    right={
                      <span className="inline-flex shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-200/80">
                        現在時刻基準
                      </span>
                    }
                  >
                    <p className="text-sm leading-6 text-slate-600">
                      当日（JST）の予約枠一覧では、<span className="font-semibold">ブラウザの現在時刻</span>
                      からこの分数未満で開始する枠を表示しません（営業開始時刻への加算ではありません）。
                    </p>
                    <label className="mt-4 block">
                      <div className="mb-2 text-xs font-semibold text-slate-600">最短リードタイム（分）</div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          autoComplete="off"
                          value={sameDayLeadMinutesInput}
                          onChange={(e) =>
                            setSameDayLeadMinutesInput(sanitizeAdminIntegerInput(e.target.value))
                          }
                          onBlur={() => {
                            const parsed = parseAdminNonNegativeInteger(sameDayLeadMinutesInput);
                            const n = parsed ?? sameDayLeadMinutes;
                            const clamped = Math.max(0, Math.min(1440, n));
                            setSameDayLeadMinutes(clamped);
                            setSameDayLeadMinutesInput(String(clamped));
                          }}
                          disabled={staffInfo?.role === "staff"}
                          readOnly={staffInfo?.role === "staff"}
                          className={[
                            "h-10 w-32 rounded-xl border border-slate-200 px-3 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50",
                            staffInfo?.role === "staff"
                              ? "bg-slate-50 text-slate-600 cursor-not-allowed"
                              : "bg-white text-slate-800"
                          ].join(" ")}
                        />
                        <span className="text-sm text-slate-600">分</span>
                      </div>
                    </label>
                    <p className="mt-2 text-xs text-slate-500">
                      例）30 のとき、一覧を開いた時点から 30 分未満で始まる枠は出しません。0 で無効です。
                    </p>
                  </Card>

                  <Card title="店舗デフォルト所要時間">
                    <p className="text-sm leading-6 text-slate-600">
                      単位が「無」のメニューで、開始枠の選択可否（canStartTreatmentAt）に使う所要時間（分）です。
                      店の営業情報の予約枠の刻み（{slotIntervalMinutes}分）に合わせた選択肢から選びます。
                    </p>
                    <div className="mt-4 max-w-xs">
                      <label className="block mb-2 text-xs font-semibold text-slate-600">
                        所要時間（分）
                      </label>
                      <select
                        value={snapDurationToSlotInterval(defaultSlotDurationMinutes, slotIntervalMinutes)}
                        onChange={(e) => setDefaultSlotDurationMinutes(Number(e.target.value))}
                        disabled={staffInfo?.role === "staff"}
                        className={[
                          "h-10 w-full rounded-xl border border-slate-200 px-3 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50",
                          staffInfo?.role === "staff"
                            ? "bg-slate-50 text-slate-400 cursor-not-allowed"
                            : "bg-white text-slate-800"
                        ].join(" ")}
                      >
                        {buildDurationMinuteOptions(slotIntervalMinutes).map((m) => (
                          <option key={m} value={m}>
                            {m}分
                          </option>
                        ))}
                      </select>
                    </div>
                  </Card>

                  <Card title="予約上限数設定">
            <p className="text-sm leading-6 text-slate-600">
              予約が可能な上限数を設定します。日毎・時間毎の上限数を設定し、適用方法を選択できます。
            </p>

            <div className="mt-4">
              <label className="block mb-2 text-xs font-semibold text-slate-600">
                上限数の適用方法
              </label>
              <select
                value={limitMode ?? ""}
                onChange={(e) => {
                  if (staffInfo?.role === "staff") return; // Prevent changes for staff
                  const value = e.target.value;
                  const newMode = value === "" ? null : (value as "daily" | "hourly" | "both");
                  setLimitMode(newMode);
                  
                  // Clear and disable inputs based on mode
                  if (newMode === null) {
                    // 未設定（上限なし）: 両方の入力をクリアして無効化
                    setDailyLimit(null);
                    setHourlyLimit(null);
                  } else if (newMode === "daily") {
                    // 日毎のみ: 時間毎の入力をクリアして無効化
                    setHourlyLimit(null);
                  } else if (newMode === "hourly") {
                    // 時間毎のみ: 日毎の入力をクリアして無効化
                    setDailyLimit(null);
                  }
                }}
                disabled={staffInfo?.role === "staff"}
                className={[
                  "h-10 w-full rounded-xl border border-slate-200 px-3 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50",
                  staffInfo?.role === "staff"
                    ? "bg-slate-50 text-slate-600 cursor-not-allowed"
                    : "bg-white text-slate-800"
                ].join(" ")}
              >
                <option value="">未設定（上限なし）</option>
                <option value="daily">日毎のみ</option>
                <option value="hourly">時間毎のみ</option>
                <option value="both">両方を合わせた上限</option>
              </select>
              <p className="mt-1 text-xs text-slate-500">
                「両方を合わせた上限」の場合、日毎と時間毎のいずれかの上限に達した場合に予約不可となります。数が矛盾していた場合は日毎が優先されます。
              </p>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block mb-2 text-xs font-semibold text-slate-600">
                  日毎の上限数
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    value={dailyLimit ?? ""}
                    onChange={(e) => {
                      const value = e.target.value;
                      setDailyLimit(value === "" ? null : Number(value));
                    }}
                    placeholder="上限なし"
                    disabled={staffInfo?.role === "staff" || limitMode === "hourly" || limitMode === null}
                    readOnly={staffInfo?.role === "staff" || limitMode === "hourly" || limitMode === null}
                    className={[
                      "h-10 w-full rounded-xl border border-slate-200 px-3 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50",
                      staffInfo?.role === "staff" || limitMode === "hourly" || limitMode === null
                        ? "bg-slate-50 text-slate-400 cursor-not-allowed"
                        : "bg-white text-slate-800"
                    ].join(" ")}
                  />
                  <span className={[
                    "text-sm whitespace-nowrap",
                    staffInfo?.role === "staff" ? "text-slate-600" : "text-slate-600"
                  ].join(" ")}>件</span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  1日の予約上限数（未設定の場合は上限なし）
                </p>
              </div>

              <div>
                <label className="block mb-2 text-xs font-semibold text-slate-600">
                  時間毎の上限数
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    value={hourlyLimit ?? ""}
                    onChange={(e) => {
                      const value = e.target.value;
                      setHourlyLimit(value === "" ? null : Number(value));
                    }}
                    placeholder="上限なし"
                    disabled={staffInfo?.role === "staff" || limitMode === "daily" || limitMode === null}
                    readOnly={staffInfo?.role === "staff" || limitMode === "daily" || limitMode === null}
                    className={[
                      "h-10 w-full rounded-xl border border-slate-200 px-3 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50",
                      staffInfo?.role === "staff" || limitMode === "daily" || limitMode === null
                        ? "bg-slate-50 text-slate-400 cursor-not-allowed"
                        : "bg-white text-slate-800"
                    ].join(" ")}
                  />
                  <span className={[
                    "text-sm whitespace-nowrap",
                    staffInfo?.role === "staff" ? "text-slate-600" : "text-slate-600"
                  ].join(" ")}>件</span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  1時間の予約上限数（未設定の場合は上限なし）。人数メニューの選択肢上限にも連動します。
                </p>
              </div>
            </div>

            {(limitMode === "hourly" || limitMode === "both") && hourlyLimit != null && hourlyLimit > 0 ? (
              <div className="mt-4">
                <label className="block mb-2 text-xs font-semibold text-slate-600">
                  時間毎上限の数え方
                </label>
                <select
                  value={headcountHourlyLimitMode}
                  onChange={(e) =>
                    setHeadcountHourlyLimitMode(
                      e.target.value === "per_person" ? "per_person" : "per_reservation"
                    )
                  }
                  disabled={staffInfo?.role === "staff"}
                  className={[
                    "h-10 w-full rounded-xl border border-slate-200 px-3 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50",
                    staffInfo?.role === "staff"
                      ? "bg-slate-50 text-slate-600 cursor-not-allowed"
                      : "bg-white text-slate-800"
                  ].join(" ")}
                >
                  <option value="per_reservation">1予約 = 枠1消費（件数カウント）</option>
                  <option value="per_person">人数メニューの最大人数分を消費</option>
                </select>
                <p className="mt-1 text-xs text-slate-500">
                  日次上限は従来どおり件数です。分・無単位の予約は常に枠1消費です。
                </p>
              </div>
            ) : null}
          </Card>

                  <div className="mt-4 flex items-center justify-end gap-2">
                    {loading ? (
                      <div className="text-sm text-slate-500">読み込み中...</div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleSave("limits")}
                        disabled={saving}
                        className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        💾 保存
                      </button>
                    )}
                  </div>
                </div>
                </div>
              )
            },
            {
              id: "treatments",
              label: "📦メニュー編集",
              content: (
                <div className="space-y-4">
                  <Card title="商品管理">
                    <p className="text-sm leading-6 text-slate-600">
                      親メニューと子オプション（1段）を登録します。各項目に
                      <span className="font-semibold">概要</span>・
                      <span className="font-semibold">単位（分/人数/無）</span>・
                      <span className="font-semibold">価格（円）</span> を設定します。
                    </p>

                    {loadingTreatments ? (
                      <div className="mt-4 py-8 text-center text-sm text-slate-500">読み込み中...</div>
                    ) : (
                      <>
                        <div className="mt-4 overflow-hidden rounded-2xl ring-1 ring-slate-200/70">
                          <div className="grid grid-cols-[1fr_70px_100px_140px] bg-slate-100/70 px-3 py-2 text-xs font-semibold text-slate-600">
                            <div>メニュー</div>
                            <div className="text-left">時間</div>
                            <div className="text-left">価格</div>
                            <div>操作</div>
                          </div>
                          <ul className="divide-y divide-slate-200/70 bg-white">
                            {treatments.length === 0 ? (
                              <li className="px-3 py-8 text-center text-sm text-slate-500">
                                メニューが登録されていません
                              </li>
                            ) : (
                              treatments.filter((t) => !t.parent_id).map((parent) => {
                                const children = treatments.filter((t) => t.parent_id === parent.id);
                                const parentDeleteBlockedReason =
                                  "子オプションが登録されているため削除できません。先に子オプションを削除してください。";

                                const renderRow = (
                                  t: Treatment,
                                  isChild = false,
                                  options?: { blockDeleteReason?: string }
                                ) => {
                                  const deleteBlocked = Boolean(options?.blockDeleteReason);
                                  return (
                                  <div
                                    key={t.id}
                                    className={[
                                      "grid grid-cols-[1fr_70px_100px_140px] items-baseline gap-3",
                                      isChild ? "pl-4 border-l-2 border-slate-200" : ""
                                    ].join(" ")}
                                  >
                                    <div className="min-w-0">
                                      <div className="truncate text-sm font-semibold text-slate-800">
                                        {isChild ? `└ ${t.name}` : t.name}
                                      </div>
                                      <div className="mt-0.5 whitespace-pre-line text-sm text-slate-600">{t.description}</div>
                                    </div>
                                    <div className="text-right text-sm font-medium text-slate-700">
                                      {formatTreatmentAdminTimeColumn(t)}
                                    </div>
                                    <div className="text-right text-sm font-semibold text-slate-800">
                                      {new Intl.NumberFormat("ja-JP", {
                                        style: "currency",
                                        currency: "JPY",
                                        maximumFractionDigits: 0
                                      }).format(t.price_yen)}
                                    </div>
                                    <div className="flex flex-col items-end gap-1">
                                      {isManager ? (
                                        <div className="flex items-center gap-2">
                                          <button
                                            type="button"
                                            onClick={() => setEditingTreatment(t)}
                                            className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50"
                                          >
                                            ✏️ 編集
                                          </button>
                                          <button
                                            type="button"
                                            disabled={deleteBlocked || savingTreatment}
                                            title={deleteBlocked ? options?.blockDeleteReason : undefined}
                                            aria-disabled={deleteBlocked || savingTreatment}
                                            onClick={async () => {
                                              if (deleteBlocked) return;
                                              if (!confirm("このメニューを削除しますか？")) return;
                                              try {
                                                setSavingTreatment(true);
                                                await deleteTreatment(t.id);
                                                const data = await getTreatments();
                                                setTreatments(data);
                                                setFlash("メニューを削除しました");
                                              } catch (err) {
                                                setFlash(`エラー: ${err instanceof Error ? err.message : "メニューの削除に失敗しました"}`);
                                              } finally {
                                                setSavingTreatment(false);
                                              }
                                            }}
                                            className={[
                                              "inline-flex h-8 items-center justify-center whitespace-nowrap rounded-xl border px-3 text-xs font-medium shadow-sm",
                                              deleteBlocked
                                                ? "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400"
                                                : "border-red-200 bg-white text-red-700 hover:bg-red-50",
                                              savingTreatment && !deleteBlocked ? "opacity-50 cursor-wait" : ""
                                            ].join(" ")}
                                          >
                                            🗑️ 削除
                                          </button>
                                        </div>
                                      ) : null}
                                      {deleteBlocked ? (
                                        <p
                                          className="max-w-[140px] text-right text-[10px] leading-snug text-slate-500"
                                          title={options?.blockDeleteReason}
                                        >
                                          子ありのため削除不可
                                        </p>
                                      ) : null}
                                    </div>
                                  </div>
                                );
                                };

                                return (
                                  <li key={parent.id} className="px-3 py-3 space-y-3">
                                    {renderRow(parent, false, {
                                      blockDeleteReason:
                                        children.length > 0 ? parentDeleteBlockedReason : undefined
                                    })}
                                    {children.length > 0 ? (
                                      <div className="space-y-2">{children.map((child) => renderRow(child, true))}</div>
                                    ) : null}
                                    {isManager ? (
                                      <button
                                        type="button"
                                        onClick={() => setCreatingChildForParent(parent)}
                                        className="inline-flex h-8 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 text-xs font-medium text-slate-600 hover:bg-slate-100"
                                      >
                                        ➕ 子オプションを追加
                                      </button>
                                    ) : null}
                                  </li>
                                );
                              })
                            )}
                          </ul>
                        </div>

                        {isManager && (
                          <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
                              onClick={() => setCreatingTreatment(true)}
                            >
                              ➕親メニューを追加
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </Card>
                </div>
              )
            },
            {
              id: "message-templates",
              label: "💬送信メッセージ管理",
              content: (
                <div className="space-y-4">
                  <MessageTemplatesSection />
                </div>
              )
            }
          ]}
        />
      </Card>

      {creatingTreatment ? (
        <TreatmentModal
          key="create-root"
          mode="create"
          treatment={null}
          defaultSlotMinutes={defaultSlotDurationMinutes}
          slotIntervalMinutes={slotIntervalMinutes}
          headcountEnabled={headcountEnabled}
          headcountMax={headcountMax}
          headcountLimitSettings={headcountLimitSettings}
          onClose={() => setCreatingTreatment(false)}
          onSubmit={async (treatment) => {
            try {
              setSavingTreatment(true);
              const quantityError = validateHeadcountQuantityValue(
                treatment.quantityUnit,
                treatment.quantityValue,
                headcountLimitSettings
              );
              if (quantityError) throw new Error(quantityError);
              const dbFields = treatmentFormToDbPayload(treatment, defaultSlotDurationMinutes);
              await createTreatment({
                name: treatment.name,
                description: treatment.description,
                price_yen: treatment.priceYen,
                parent_id: null,
                ...dbFields
              });
              const data = await getTreatments();
              setTreatments(data);
              setFlash("メニューを追加しました");
            } catch (err) {
              setFlash(`エラー: ${err instanceof Error ? err.message : "メニューの追加に失敗しました"}`);
            } finally {
              setSavingTreatment(false);
            }
          }}
        />
      ) : null}

      {creatingChildForParent ? (
        <TreatmentModal
          key={`create-child-${creatingChildForParent.id}`}
          mode="create"
          treatment={{
            name: "",
            description: "",
            quantityUnit: "none",
            quantityValue: null,
            slotDurationMinutes: null,
            priceYen: 0,
            parentId: creatingChildForParent.id,
            parentName: creatingChildForParent.name
          }}
          defaultSlotMinutes={defaultSlotDurationMinutes}
          slotIntervalMinutes={slotIntervalMinutes}
          headcountEnabled={headcountEnabled}
          headcountMax={headcountMax}
          headcountLimitSettings={headcountLimitSettings}
          parentMenu={
            treatments.find((t) => t.id === creatingChildForParent.id) ?? null
          }
          siblingChildren={treatments.filter((t) => t.parent_id === creatingChildForParent.id)}
          onClose={() => setCreatingChildForParent(null)}
          onSubmit={async (treatment) => {
            try {
              setSavingTreatment(true);
              const quantityError = validateHeadcountQuantityValue(
                treatment.quantityUnit,
                treatment.quantityValue,
                headcountLimitSettings
              );
              if (quantityError) throw new Error(quantityError);
              const parentRow = treatments.find((t) => t.id === creatingChildForParent.id);
              const childSiblings = treatments.filter((t) => t.parent_id === creatingChildForParent.id);
              const guestError = validateGuestCountInputTreatment(
                treatment.allowsGuestCountInput ?? false,
                creatingChildForParent.id,
                parentRow,
                childSiblings,
                treatment.quantityUnit
              );
              if (guestError) throw new Error(guestError);
              const siblingUnitError = validateGuestCountSiblingUnit(
                treatment.allowsGuestCountInput ?? false,
                treatment.quantityUnit,
                childSiblings
              );
              if (siblingUnitError) throw new Error(siblingUnitError);
              const dbFields = treatmentFormToDbPayload(treatment, defaultSlotDurationMinutes);
              await createTreatment({
                name: treatment.name,
                description: treatment.description,
                price_yen: treatment.priceYen,
                parent_id: creatingChildForParent.id,
                allows_guest_count_input: treatment.allowsGuestCountInput ?? false,
                ...dbFields
              });
              const data = await getTreatments();
              setTreatments(data);
              setFlash("子オプションを追加しました");
            } catch (err) {
              setFlash(`エラー: ${err instanceof Error ? err.message : "子オプションの追加に失敗しました"}`);
            } finally {
              setSavingTreatment(false);
            }
          }}
        />
      ) : null}

      {editingTreatment ? (
        <TreatmentModal
          key={editingTreatment.id}
          mode="edit"
          defaultSlotMinutes={defaultSlotDurationMinutes}
          slotIntervalMinutes={slotIntervalMinutes}
          headcountEnabled={headcountEnabled}
          headcountMax={headcountMax}
          headcountLimitSettings={headcountLimitSettings}
          parentMenu={
            editingTreatment.parent_id
              ? treatments.find((t) => t.id === editingTreatment.parent_id) ?? null
              : null
          }
          siblingChildren={
            editingTreatment.parent_id
              ? treatments.filter(
                  (t) => t.parent_id === editingTreatment.parent_id && t.id !== editingTreatment.id
                )
              : []
          }
          treatment={{
            id: editingTreatment.id,
            name: editingTreatment.name,
            description: editingTreatment.description,
            quantityUnit: editingTreatment.quantity_unit,
            quantityValue: editingTreatment.quantity_value,
            slotDurationMinutes: editingTreatment.slot_duration_minutes,
            priceYen: editingTreatment.price_yen,
            parentId: editingTreatment.parent_id,
            parentName: editingTreatment.parent_id
              ? treatments.find((t) => t.id === editingTreatment.parent_id)?.name
              : undefined,
            allowsGuestCountInput: editingTreatment.allows_guest_count_input ?? false
          }}
          onClose={() => setEditingTreatment(null)}
          onSubmit={async (treatment) => {
            if (!treatment.id) return;
            try {
              setSavingTreatment(true);
              const quantityError = validateHeadcountQuantityValue(
                treatment.quantityUnit,
                treatment.quantityValue,
                headcountLimitSettings
              );
              if (quantityError) throw new Error(quantityError);
              const parentRow = treatment.parentId
                ? treatments.find((t) => t.id === treatment.parentId)
                : undefined;
              const childSiblings = treatments.filter(
                (t) => t.parent_id === treatment.parentId && t.id !== treatment.id
              );
              const guestError = validateGuestCountInputTreatment(
                treatment.allowsGuestCountInput ?? false,
                treatment.parentId,
                parentRow,
                childSiblings,
                treatment.quantityUnit
              );
              if (guestError) throw new Error(guestError);
              const siblingUnitError = treatment.parentId
                ? validateGuestCountSiblingUnit(
                    treatment.allowsGuestCountInput ?? false,
                    treatment.quantityUnit,
                    childSiblings
                  )
                : null;
              if (siblingUnitError) throw new Error(siblingUnitError);
              const dbFields = treatmentFormToDbPayload(treatment, defaultSlotDurationMinutes);
              await updateTreatment(treatment.id, {
                name: treatment.name,
                description: treatment.description,
                price_yen: treatment.priceYen,
                allows_guest_count_input: treatment.allowsGuestCountInput ?? false,
                ...dbFields
              });
              const data = await getTreatments();
              setTreatments(data);
              setFlash("メニューを更新しました");
            } catch (err) {
              setFlash(`エラー: ${err instanceof Error ? err.message : "メニューの更新に失敗しました"}`);
            } finally {
              setSavingTreatment(false);
            }
          }}
        />
      ) : null}
    </div>
  );
}
