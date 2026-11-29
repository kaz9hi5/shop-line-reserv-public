"use client";

import { useMemo } from "react";
import type { AdminReservation } from "@/components/admin/reservationTypes";
import { isPastCalendarDate } from "@/lib/calendarDates";
import type { ReservationLimitSummaryBadges } from "@/lib/reservation-limit-summary";
import { ReservationLimitSummaryBar } from "@/components/admin/ReservationLimitSummaryBar";

function timeToMinutes(time: string): number {
  const normalized = time.length >= 5 ? time.substring(0, 5) : time;
  const [hours, minutes] = normalized.split(":").map(Number);
  return hours * 60 + (minutes || 0);
}

function slotsInHour(hourLabel: string, bookableSlotTimes: readonly string[]): string[] {
  const hourStart = timeToMinutes(hourLabel);
  const hourEnd = hourStart + 60;
  return bookableSlotTimes.filter((t) => {
    const m = timeToMinutes(t);
    return m >= hourStart && m < hourEnd;
  });
}

function reservationsInHour(hourLabel: string, reservations: AdminReservation[]): AdminReservation[] {
  const hourStart = timeToMinutes(hourLabel);
  const hourEnd = hourStart + 60;
  return reservations.filter((r) => {
    const m = timeToMinutes(r.time);
    return m >= hourStart && m < hourEnd;
  });
}

export function DayCalendar({
  date,
  reservations,
  onClickReserved,
  onClickAvailable,
  onEdit,
  onArrive,
  onCancel,
  limitChecks,
  limitSummary,
  hourRows,
  bookableSlotTimes
}: {
  date: Date;
  reservations: AdminReservation[];
  onClickReserved: (r: AdminReservation) => void;
  onClickAvailable: (time: string) => void;
  onEdit: (r: AdminReservation) => void;
  onArrive: (r: AdminReservation) => void;
  onCancel: (r: AdminReservation) => void;
  limitChecks?: Map<string, { isLimitReached: boolean; reason?: string }>;
  limitSummary?: ReservationLimitSummaryBadges;
  /** 表の行（毎時 :00） */
  hourRows?: string[];
  /** 予約枠刻みに合わせた予約可能開始時刻 */
  bookableSlotTimes?: string[];
}) {
  const isPast = useMemo(() => isPastCalendarDate(date), [date]);
  const rows = hourRows ?? [];
  const bookable = bookableSlotTimes ?? [];

  const reservedTimes = useMemo(
    () => new Set(reservations.map((r) => (r.time.length >= 5 ? r.time.substring(0, 5) : r.time))),
    [reservations]
  );

  return (
    <div className="overflow-hidden rounded-2xl ring-1 ring-slate-200/70">
      <div className="grid grid-cols-[80px_1fr] bg-slate-100/70 px-3 py-2 text-xs font-semibold text-slate-600">
        <div>時間</div>
        <div className="flex min-w-0 items-center justify-between gap-2">
          <span className="shrink-0">予約</span>
          {limitSummary ? <ReservationLimitSummaryBar summary={limitSummary} /> : null}
        </div>
      </div>

      <ul className="divide-y divide-slate-200/70 bg-white">
        {rows.map((hour) => {
          const items = reservationsInHour(hour, reservations);
          const hourSlots = slotsInHour(hour, bookable);
          const openSlots = hourSlots.filter((t) => !reservedTimes.has(t));

          return (
            <li
              key={hour}
              className="grid grid-cols-[80px_1fr] gap-3 bg-white px-3 py-3 hover:bg-slate-50/60"
            >
              <div className="py-2 text-sm font-medium text-slate-700">{hour}</div>

              <div className="space-y-2">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center gap-2 rounded-xl px-2 py-2 hover:bg-slate-50/60"
                  >
                    <span className="text-xs font-medium text-slate-500 tabular-nums">{item.time}</span>
                    {isPast ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onClickReserved(item)}
                          className="flex min-w-0 max-w-[200px] flex-wrap items-center gap-2 text-left"
                        >
                          <span className="text-sm font-semibold text-slate-800">{item.name}</span>
                          <span className="text-sm text-slate-600">/ {item.menu}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onClickReserved(item)}
                          className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/70 hover:bg-slate-200 transition-colors"
                          title="予約詳細"
                        >
                          詳細
                        </button>
                      </>
                    ) : item.arrivedAt ? (
                      <>
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/70">
                          ☺️ ご来店
                        </span>
                        <span className="text-sm font-semibold text-slate-800">{item.name}</span>
                        <span className="text-sm text-slate-600">/ {item.menu}</span>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onArrive(item);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200/70 hover:bg-slate-200 transition-colors"
                          title="来店確認"
                        >
                          <IconCalendarCheck className="h-3.5 w-3.5" />
                          来店
                        </button>
                        <button
                          type="button"
                          onClick={() => onClickReserved(item)}
                          className="flex min-w-0 max-w-[200px] flex-wrap items-center gap-2 text-left"
                        >
                          <span className="text-sm font-semibold text-slate-800">{item.name}</span>
                          <span className="text-sm text-slate-600">/ {item.menu}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onEdit(item);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800 ring-1 ring-sky-200/70 hover:bg-sky-100 transition-colors"
                          title="予約変更"
                        >
                          <IconSparkle className="h-3.5 w-3.5" />
                          変更
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (confirm("この予約をキャンセルしますか？")) {
                              onCancel(item);
                            }
                          }}
                          className="inline-flex items-center rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-600 ring-1 ring-red-200/70 hover:bg-red-100 transition-colors"
                          title="予約キャンセル"
                        >
                          キャンセル
                        </button>
                      </>
                    )}
                  </div>
                ))}

                {!isPast
                  ? openSlots.map((slotTime) => {
                      const limitCheck = limitChecks?.get(slotTime);
                      const isDisabled = limitCheck?.isLimitReached ?? false;
                      return (
                        <button
                          key={slotTime}
                          type="button"
                          onClick={() => onClickAvailable(slotTime)}
                          disabled={isDisabled}
                          className={[
                            "flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left",
                            isDisabled ? "cursor-not-allowed opacity-50" : "hover:bg-slate-50/60"
                          ].join(" ")}
                          title={limitCheck?.reason}
                        >
                          <span
                            className={[
                              "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1",
                              isDisabled
                                ? "bg-slate-100 text-slate-500 ring-slate-200/70"
                                : "bg-sky-50 text-sky-800 ring-sky-200/70"
                            ].join(" ")}
                          >
                            <IconSparkle className="h-3.5 w-3.5" />
                            {isDisabled ? "上限" : `${slotTime} 空き`}
                          </span>
                          <span
                            className={[
                              "text-sm",
                              isDisabled ? "text-slate-400" : "text-slate-500"
                            ].join(" ")}
                          >
                            {isDisabled ? "予約上限に達しています" : "クリックで予約作成"}
                          </span>
                        </button>
                      );
                    })
                  : null}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function IconCalendarCheck({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path
        d="M8 3v2M16 3v2M4.5 8.5h15"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M6.5 5.5h11A2 2 0 0 1 19.5 7.5v11a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2Z"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="M9 14.2l1.8 1.8L15.5 11.3"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function IconSparkle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path
        d="M12 3l1.2 4.2L17.5 9 13.2 10.8 12 15l-1.2-4.2L6.5 9l4.3-1.8L12 3Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="M18.5 13.5l.7 2.2 2.3.8-2.3.8-.7 2.2-.7-2.2-2.3-.8 2.3-.8.7-2.2Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}
