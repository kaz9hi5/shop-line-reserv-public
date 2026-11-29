/** 顧客向け予約枠の刻み（分）。DB: app_settings.customer_slot_interval_minutes */
export type CustomerSlotIntervalMinutes = 15 | 30 | 60;

export const CUSTOMER_SLOT_INTERVAL_OPTIONS: readonly CustomerSlotIntervalMinutes[] = [15, 30, 60];

export function isCustomerSlotIntervalMinutes(value: number): value is CustomerSlotIntervalMinutes {
  return value === 15 || value === 30 || value === 60;
}

export function parseCustomerSlotIntervalMinutes(value: unknown, fallback: CustomerSlotIntervalMinutes = 15): CustomerSlotIntervalMinutes {
  const n = typeof value === "number" ? value : Number(value);
  return isCustomerSlotIntervalMinutes(n) ? n : fallback;
}

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => h);

export function getMinuteOptionsForInterval(interval: CustomerSlotIntervalMinutes): readonly number[] {
  if (interval === 60) return [0];
  if (interval === 30) return [0, 30];
  return [0, 15, 30, 45];
}

/** HH:mm 選択肢一覧（営業時間・昼休憩用） */
export function buildTimeOptionsForInterval(interval: CustomerSlotIntervalMinutes): readonly string[] {
  const minutes = getMinuteOptionsForInterval(interval);
  const out: string[] = [];
  for (const h of HOUR_OPTIONS) {
    for (const m of minutes) {
      out.push(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
    }
  }
  return out;
}

export function splitTimeHm(time: string): { hour: number; minute: number } {
  const s = time.trim().substring(0, 5);
  const [h, m] = s.split(":").map(Number);
  return {
    hour: Number.isFinite(h) ? Math.max(0, Math.min(23, h)) : 0,
    minute: Number.isFinite(m) ? m : 0
  };
}

export function combineTimeHm(hour: number, minute: number): string {
  const h = Math.max(0, Math.min(23, hour));
  const m = Math.max(0, Math.min(59, minute));
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function timeStringToMinutes(hhmm: string): number {
  const { hour, minute } = splitTimeHm(hhmm);
  return hour * 60 + minute;
}

/** 分を枠刻みに合わせて丸め、1 日の範囲に収めた HH:mm */
export function alignTimeToSlotInterval(time: string, interval: CustomerSlotIntervalMinutes): string {
  const m = timeStringToMinutes(time);
  const rounded = Math.round(m / interval) * interval;
  const clamped = Math.max(0, Math.min(23 * 60 + 60 - interval, rounded));
  return combineTimeHm(Math.floor(clamped / 60), clamped % 60);
}

/** メニュー所要時間など、枠刻みの倍数の選択肢（デフォルト最大 12 時間） */
export function buildDurationMinuteOptions(
  interval: CustomerSlotIntervalMinutes,
  maxMinutes = 720
): number[] {
  const out: number[] = [];
  for (let m = interval; m <= maxMinutes; m += interval) {
    out.push(m);
  }
  return out;
}

/** 所要時間を枠刻みに丸める */
export function snapDurationToSlotInterval(
  value: number | null | undefined,
  interval: CustomerSlotIntervalMinutes,
  maxMinutes = 720
): number {
  if (value == null || !Number.isFinite(value) || value < interval) return interval;
  const snapped = Math.round(value / interval) * interval;
  return Math.max(interval, Math.min(maxMinutes, snapped));
}

export function ensureStartBeforeEnd(
  start: string,
  end: string,
  options: readonly string[]
): { start: string; end: string } {
  let si = options.indexOf(start);
  let ei = options.indexOf(end);
  if (si < 0) si = 0;
  if (ei < 0) ei = options.length - 1;
  if (si >= ei) {
    ei = Math.min(si + 1, options.length - 1);
  }
  if (ei <= si) {
    si = Math.max(0, ei - 1);
  }
  return { start: options[si], end: options[ei] };
}

/** ISO 時刻を JST で秒精度まで比較用キーにする */
export function formatIsoToJstSecondKey(iso: string): string {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  })
    .format(new Date(iso))
    .replace(" ", "T");
}

/** 初回 insert のみで未更新（予約枠刻み未保存）とみなす */
export function isAppSettingsPristineInJst(createdAt: string, updatedAt: string): boolean {
  return formatIsoToJstSecondKey(createdAt) === formatIsoToJstSecondKey(updatedAt);
}

/** デフォルト営業時間を一度でも保存済み（created_at ≠ updated_at @ JST） */
export function isDefaultBusinessHoursConfiguredInJst(createdAt: string, updatedAt: string): boolean {
  return !isAppSettingsPristineInJst(createdAt, updatedAt);
}
