import { formatYmdInJst, upsertBusinessDay } from "./settings";

export type DayStatus = "open" | "holiday" | "closed" | "unset";

export const WEEKDAY_TOGGLE_OPTIONS = [
  { label: "月", value: 1 },
  { label: "火", value: 2 },
  { label: "水", value: 3 },
  { label: "木", value: 4 },
  { label: "金", value: 5 },
  { label: "土", value: 6 },
  { label: "日", value: 0 }
] as const;

export function parseDefaultClosedWeekdays(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((n): n is number => typeof n === "number" && n >= 0 && n <= 6))].sort(
    (a, b) => a - b
  );
}

function formatYmdLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseYmdToLocalDate(ymd: string): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function getBulkFillDateRange(params: {
  todayYmd: string;
  displayedMonthStart: Date;
  displayedMonthEnd: Date;
}): { startYmd: string; endYmd: string } | null {
  const monthStartYmd = formatYmdLocal(params.displayedMonthStart);
  const monthEndYmd = formatYmdLocal(params.displayedMonthEnd);

  if (monthEndYmd < params.todayYmd) return null;

  const startYmd = params.todayYmd > monthStartYmd ? params.todayYmd : monthStartYmd;
  return { startYmd, endYmd: monthEndYmd };
}

function iterateYmdRange(startYmd: string, endYmd: string): string[] {
  const days: string[] = [];
  let cur = startYmd;
  while (cur <= endYmd) {
    days.push(cur);
    const next = parseYmdToLocalDate(cur);
    next.setDate(next.getDate() + 1);
    cur = formatYmdLocal(next);
  }
  return days;
}

export type BulkFillPlanItem = { ymd: string; status: "open" | "closed" };

export function planBulkBusinessDays(params: {
  startYmd: string;
  endYmd: string;
  closedWeekdays: number[];
  currentDayStatus: Record<string, DayStatus>;
}): { toApply: BulkFillPlanItem[]; skippedCount: number } {
  const closedSet = new Set(params.closedWeekdays);
  const toApply: BulkFillPlanItem[] = [];
  let skippedCount = 0;

  for (const ymd of iterateYmdRange(params.startYmd, params.endYmd)) {
    const current = params.currentDayStatus[ymd] ?? "unset";
    if (current === "open" || current === "holiday") {
      skippedCount += 1;
      continue;
    }
    const dow = parseYmdToLocalDate(ymd).getDay();
    toApply.push({ ymd, status: closedSet.has(dow) ? "closed" : "open" });
  }

  return { toApply, skippedCount };
}

export function shouldShowNextMonthUnsetBanner(params: {
  todayYmd: string;
  nextMonthUnsetCount: number;
}): boolean {
  if (params.nextMonthUnsetCount <= 0) return false;
  const today = parseYmdToLocalDate(params.todayYmd);
  const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0);
  const daysUntilEnd = Math.round((monthEnd.getTime() - today.getTime()) / 86400000);
  return daysUntilEnd <= 7;
}

export function countUnsetDaysInRange(
  days: Date[],
  businessDays: { day: string; staff_id: string | null }[],
  staffId: string,
  todayYmd: string
): number {
  return days.filter((d) => {
    const ymd = formatYmdLocal(d);
    if (ymd < todayYmd) return false;
    const row = businessDays.find((bd) => bd.day === ymd && bd.staff_id === staffId);
    return !row;
  }).length;
}

export async function applyBulkBusinessDays(
  items: BulkFillPlanItem[],
  staffId: string
): Promise<void> {
  await Promise.all(items.map(({ ymd, status }) => upsertBusinessDay(ymd, status, staffId)));
}

export function todayYmdInJst(): string {
  return formatYmdInJst(new Date());
}
