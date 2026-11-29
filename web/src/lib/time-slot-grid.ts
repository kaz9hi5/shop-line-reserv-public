import type { CustomerSlotIntervalMinutes } from "./business-hours-time";
import { parseCustomerSlotIntervalMinutes } from "./business-hours-time";
import type { ReservationTimeBlock } from "./reservations";
import { formatYmdInJst } from "./settings";

export type CustomerSlotStatus = "none" | "available" | "occupied" | "limit";

export interface CustomerTimeSlotCell {
  time: string;
  status: CustomerSlotStatus;
}

export interface CustomerTimeSlotRow {
  label: string;
  slots: CustomerTimeSlotCell[];
}

export interface BusinessHoursConfig {
  openTime: string;
  closeTime: string;
  lunchEnabled: boolean;
  lunchStart?: string;
  lunchEnd?: string;
}

/** 顧客向け枠の刻み（未指定時の既定値。実運用は app_settings.customer_slot_interval_minutes） */
export const CUSTOMER_SLOT_INTERVAL_MINUTES: CustomerSlotIntervalMinutes = 15;

/** 時刻表の行は 1 時間単位 */
export const HOUR_ROW_INTERVAL_MINUTES = 60;

function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function minutesToTime(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

function floorToHour(minutes: number): number {
  return Math.floor(minutes / 60) * 60;
}

export function slotsPerHourForInterval(interval: CustomerSlotIntervalMinutes): number {
  return 60 / interval;
}

export function slotGridColsClass(interval: CustomerSlotIntervalMinutes): string {
  if (interval === 60) return "grid-cols-1";
  if (interval === 30) return "grid-cols-2";
  return "grid-cols-4";
}

export function isTimePointInBusinessHours(timeMinutes: number, businessHours: BusinessHoursConfig): boolean {
  const openMinutes = timeToMinutes(businessHours.openTime);
  const closeMinutes = timeToMinutes(businessHours.closeTime);

  if (timeMinutes < openMinutes || timeMinutes >= closeMinutes) {
    return false;
  }

  if (businessHours.lunchEnabled && businessHours.lunchStart && businessHours.lunchEnd) {
    const lunchStartMinutes = timeToMinutes(businessHours.lunchStart);
    const lunchEndMinutes = timeToMinutes(businessHours.lunchEnd);
    if (timeMinutes >= lunchStartMinutes && timeMinutes < lunchEndMinutes) {
      return false;
    }
  }

  return true;
}

/** 管理画面 DayCalendar の行ラベル（毎時 :00）。営業時間帯と重なる時刻のみ */
export function buildAdminDayCalendarHourRows(businessHours: BusinessHoursConfig): string[] {
  const openMinutes = timeToMinutes(businessHours.openTime);
  const closeMinutes = timeToMinutes(businessHours.closeTime);
  const startHour = Math.floor(openMinutes / 60) * 60;
  const out: string[] = [];
  for (let hourStart = startHour; hourStart < closeMinutes; hourStart += HOUR_ROW_INTERVAL_MINUTES) {
    const hourEnd = hourStart + HOUR_ROW_INTERVAL_MINUTES;
    if (hourEnd > openMinutes && hourStart < closeMinutes) {
      out.push(minutesToTime(hourStart));
    }
  }
  return out;
}

/** 営業時間内（昼休憩除く）の開始時刻一覧。予約枠刻み単位。モーダル・上限チェック用 */
export function buildBusinessHoursDisplaySlots(
  businessHours: BusinessHoursConfig,
  slotIntervalMinutes?: CustomerSlotIntervalMinutes
): string[] {
  const interval = resolveSlotInterval(slotIntervalMinutes);
  const openMinutes = timeToMinutes(businessHours.openTime);
  const closeMinutes = timeToMinutes(businessHours.closeTime);
  const out: string[] = [];
  for (let minutes = openMinutes; minutes < closeMinutes; minutes += interval) {
    if (isTimePointInBusinessHours(minutes, businessHours)) {
      out.push(minutesToTime(minutes));
    }
  }
  return out;
}

/** 営業時間スロットに、枠外の既存予約時刻を足して昇順で返す */
export function mergeSlotTimesWithReservations(
  slots: readonly string[],
  reservationTimes: readonly string[]
): string[] {
  const set = new Set(slots);
  for (const t of reservationTimes) {
    const normalized = t.length >= 5 ? t.substring(0, 5) : t;
    set.add(normalized);
  }
  return Array.from(set).sort((a, b) => timeToMinutes(a) - timeToMinutes(b));
}

/** 施術開始〜終了が営業時間・昼休憩内に収まるか */
export function canStartTreatmentAt(
  startMinutes: number,
  treatmentDurationMinutes: number,
  businessHours: BusinessHoursConfig
): boolean {
  if (!isTimePointInBusinessHours(startMinutes, businessHours)) {
    return false;
  }
  const slotEndMinutes = startMinutes + treatmentDurationMinutes;
  return isTimePointInBusinessHours(slotEndMinutes - 1, businessHours);
}

function buildReservationRanges(reservations: ReservationTimeBlock[]) {
  return reservations.map((r) => {
    const start = new Date(r.start_at);
    const end = new Date(r.end_at);
    return {
      start: start.getHours() * 60 + start.getMinutes(),
      end: end.getHours() * 60 + end.getMinutes()
    };
  });
}

export function slotOverlapsReservation(
  startMinutes: number,
  treatmentDurationMinutes: number,
  reservations: ReservationTimeBlock[]
): boolean {
  const slotEndMinutes = startMinutes + treatmentDurationMinutes;
  const ranges = buildReservationRanges(reservations);
  return ranges.some(
    (range) =>
      (startMinutes >= range.start && startMinutes < range.end) ||
      (slotEndMinutes > range.start && slotEndMinutes <= range.end) ||
      (startMinutes < range.start && slotEndMinutes > range.end)
  );
}

function clampReservationDeadlineHours(deadlineHours: number): number {
  const n = Math.round(Number(deadlineHours));
  if (!Number.isFinite(n)) return 24;
  return Math.min(48, Math.max(1, n));
}

/** 顧客が選んだ JST の暦日と HH:mm を UTC ミリ秒にする */
export function jstSlotStartMs(dateYmd: string, time: string): number {
  const hhmm = time.length >= 5 ? time.slice(0, 5) : time;
  return new Date(`${dateYmd}T${hhmm}:00+09:00`).getTime();
}

/**
 * 新規予約・予約変更で選べる時刻の上限。
 * 来店開始が「現在 + reservation_deadline_hours」より前の枠は選べない。
 */
export function isOutsideReservableDeadline(
  dateYmd: string,
  time: string,
  displayedAt: Date,
  deadlineHours: number
): boolean {
  const slotMs = jstSlotStartMs(dateYmd, time);
  if (!Number.isFinite(slotMs)) return true;
  return slotMs < displayedAt.getTime() + clampReservationDeadlineHours(deadlineHours) * 60 * 60 * 1000;
}

/** JST 当日: ブラウザ現在時刻 + リード未満で開始する枠は「枠なし」扱い */
export function isSameDayLeadBlocked(
  dateYmd: string,
  time: string,
  displayedAt: Date,
  sameDayLeadMinutes: number
): boolean {
  if (dateYmd !== formatYmdInJst(displayedAt)) {
    return false;
  }
  if (sameDayLeadMinutes <= 0) {
    return false;
  }
  const minStartMs = displayedAt.getTime() + sameDayLeadMinutes * 60 * 1000;
  const [hours, minutes] = time.split(":").map(Number);
  const slotStart = new Date(
    `${dateYmd}T${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:00`
  );
  return slotStart.getTime() < minStartMs;
}

function classifySlot(
  startMinutes: number,
  time: string,
  params: {
    defaultOpenMinutes: number;
    defaultCloseMinutes: number;
    dayBusinessHours: BusinessHoursConfig;
    dateYmd: string;
    treatmentDurationMinutes: number;
    reservations: ReservationTimeBlock[];
    sameDayLeadMinutes: number;
    reservationDeadlineHours: number;
    displayedAt: Date;
    limitChecks: Map<string, boolean>;
  }
): CustomerSlotStatus {
  const {
    defaultOpenMinutes,
    defaultCloseMinutes,
    dayBusinessHours,
    dateYmd,
    treatmentDurationMinutes,
    reservations: _reservations,
    sameDayLeadMinutes,
    reservationDeadlineHours,
    displayedAt,
    limitChecks
  } = params;

  if (startMinutes < defaultOpenMinutes || startMinutes >= defaultCloseMinutes) {
    return "none";
  }
  if (!canStartTreatmentAt(startMinutes, treatmentDurationMinutes, dayBusinessHours)) {
    return "none";
  }
  if (isSameDayLeadBlocked(dateYmd, time, displayedAt, sameDayLeadMinutes)) {
    return "none";
  }
  if (isOutsideReservableDeadline(dateYmd, time, displayedAt, reservationDeadlineHours)) {
    return "none";
  }
  if (limitChecks.get(time) === false) {
    return "limit";
  }
  return "available";
}

function resolveSlotInterval(slotIntervalMinutes?: number): CustomerSlotIntervalMinutes {
  return slotIntervalMinutes !== undefined
    ? parseCustomerSlotIntervalMinutes(slotIntervalMinutes)
    : CUSTOMER_SLOT_INTERVAL_MINUTES;
}

/**
 * デフォルト営業時間を 1 時間ごとの行にし、各行に slotInterval 刻みの枠を横並び（15分→3列、30分→2列、60分→1列）で分類する。
 */
export function buildCustomerTimeSlotGrid(params: {
  defaultOpenTime: string;
  defaultCloseTime: string;
  dayBusinessHours: BusinessHoursConfig;
  dateYmd: string;
  treatmentDurationMinutes: number;
  reservations: ReservationTimeBlock[];
  sameDayLeadMinutes: number;
  reservationDeadlineHours: number;
  displayedAt: Date;
  limitChecks: Map<string, boolean>;
  slotIntervalMinutes?: number;
}): CustomerTimeSlotRow[] {
  const slotInterval = resolveSlotInterval(params.slotIntervalMinutes);
  const slotsPerHour = slotsPerHourForInterval(slotInterval);
  const defaultOpen = timeToMinutes(params.defaultOpenTime);
  const defaultClose = timeToMinutes(params.defaultCloseTime);
  const rows: CustomerTimeSlotRow[] = [];

  for (let hourStart = floorToHour(defaultOpen); hourStart < defaultClose; hourStart += HOUR_ROW_INTERVAL_MINUTES) {
    const slots: CustomerTimeSlotCell[] = [];

    for (let i = 0; i < slotsPerHour; i++) {
      const startMinutes = hourStart + i * slotInterval;
      const time = minutesToTime(startMinutes);
      const status = classifySlot(startMinutes, time, {
        defaultOpenMinutes: defaultOpen,
        defaultCloseMinutes: defaultClose,
        dayBusinessHours: params.dayBusinessHours,
        dateYmd: params.dateYmd,
        treatmentDurationMinutes: params.treatmentDurationMinutes,
        reservations: params.reservations,
        sameDayLeadMinutes: params.sameDayLeadMinutes,
        reservationDeadlineHours: params.reservationDeadlineHours,
        displayedAt: params.displayedAt,
        limitChecks: params.limitChecks
      });
      slots.push({ time, status });
    }

    rows.push({
      label: `${minutesToTime(hourStart)}~`,
      slots
    });
  }

  return rows;
}

export function hasSelectableTimeSlot(rows: CustomerTimeSlotRow[]): boolean {
  return rows.some((row) => row.slots.some((slot) => slot.status === "available"));
}

/** 上限チェック対象の時刻（枠あり・当日リード・canStart 成立） */
export function collectTimesForLimitCheck(params: {
  defaultOpenTime: string;
  defaultCloseTime: string;
  dayBusinessHours: BusinessHoursConfig;
  dateYmd: string;
  treatmentDurationMinutes: number;
  reservations: ReservationTimeBlock[];
  sameDayLeadMinutes: number;
  reservationDeadlineHours: number;
  displayedAt: Date;
  slotIntervalMinutes?: number;
}): string[] {
  const slotInterval = resolveSlotInterval(params.slotIntervalMinutes);
  const slotsPerHour = slotsPerHourForInterval(slotInterval);
  const defaultOpen = timeToMinutes(params.defaultOpenTime);
  const defaultClose = timeToMinutes(params.defaultCloseTime);
  const times: string[] = [];

  for (let hourStart = floorToHour(defaultOpen); hourStart < defaultClose; hourStart += HOUR_ROW_INTERVAL_MINUTES) {
    for (let i = 0; i < slotsPerHour; i++) {
      const startMinutes = hourStart + i * slotInterval;
      if (startMinutes < defaultOpen || startMinutes >= defaultClose) continue;
      const time = minutesToTime(startMinutes);
      if (!canStartTreatmentAt(startMinutes, params.treatmentDurationMinutes, params.dayBusinessHours)) {
        continue;
      }
      if (isSameDayLeadBlocked(params.dateYmd, time, params.displayedAt, params.sameDayLeadMinutes)) {
        continue;
      }
      if (
        isOutsideReservableDeadline(
          params.dateYmd,
          time,
          params.displayedAt,
          params.reservationDeadlineHours
        )
      ) {
        continue;
      }
      times.push(time);
    }
  }

  return times;
}
