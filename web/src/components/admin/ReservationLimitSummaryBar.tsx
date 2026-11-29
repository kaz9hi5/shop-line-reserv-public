import type { ReservationLimitSummaryBadges } from "@/lib/reservation-limit-summary";

/** 日毎／時間毎の上限バッジ（予約一覧・営業日設定で共通） */
export function ReservationLimitBadges({
  summary,
  showDayCount = false
}: {
  summary: ReservationLimitSummaryBadges;
  showDayCount?: boolean;
}) {
  return (
    <>
      {summary.isUnset ? (
        <span className="rounded-lg bg-slate-50 px-2 py-1 ring-1 ring-slate-200/70">
          予約上限: 未設定
        </span>
      ) : (
        <>
          {summary.dailyText ? (
            <span className="rounded-lg bg-white px-2 py-1 ring-1 ring-slate-200">
              {summary.dailyText}
            </span>
          ) : null}
          {summary.hourlyText ? (
            <span className="rounded-lg bg-white px-2 py-1 ring-1 ring-slate-200">
              {summary.hourlyText}
            </span>
          ) : null}
        </>
      )}
      {showDayCount && summary.dayCountText ? (
        <span className="text-slate-500">{summary.dayCountText}</span>
      ) : null}
    </>
  );
}

/** DayCalendar ヘッダー「予約」列内・右寄せ */
export function ReservationLimitSummaryBar({
  summary
}: {
  summary: ReservationLimitSummaryBadges;
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 text-xs font-normal text-slate-600">
      <ReservationLimitBadges summary={summary} showDayCount />
    </div>
  );
}
