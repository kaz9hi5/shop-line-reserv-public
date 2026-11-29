"use client";

import { useState, useEffect, useMemo } from "react";
import { Card } from "@/components/ui/Card";
import { AdminNav } from "@/components/admin/AdminNav";
import { FrequentCancelCustomers } from "@/components/admin/FrequentCancelCustomers";
import { MaintenanceBanner } from "@/components/admin/MaintenanceBanner";
import { DayCalendar } from "@/components/admin/DayCalendar";
import { ReservationDetailModal } from "@/components/admin/ReservationDetailModal";
import { ReservationCreateModal } from "@/components/admin/ReservationCreateModal";
import type { AdminReservation } from "@/components/admin/reservationTypes";
import {
  getAdminReservationsByDate,
  getReservedDates,
  checkReservationLimit,
  cancelReservation,
  markReservationArrived,
  createReservationFromAdmin,
  changeReservation
} from "@/lib/reservations";
import { getAppSettings, getReservationLimitOverride } from "@/lib/settings";
import { getBusinessHoursForDate } from "@/lib/availability";
import { parseCustomerSlotIntervalMinutes } from "@/lib/business-hours-time";
import {
  buildAdminDayCalendarHourRows,
  buildBusinessHoursDisplaySlots,
  mergeSlotTimesWithReservations
} from "@/lib/time-slot-grid";
import { isPastCalendarDate } from "@/lib/calendarDates";
import {
  buildReservationLimitSummaryBadges,
  effectiveReservationLimits
} from "@/lib/reservation-limit-summary";
import { resendLineMessage } from "@/lib/edge-functions";
import type { TreatmentSelectionEntry } from "@/lib/treatment-selection";

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

function startOfWeekMonday(d: Date): Date {
  const date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = date.getDay();
  const diff = (day + 6) % 7;
  date.setDate(date.getDate() - diff);
  return date;
}

function endOfWeekSunday(d: Date): Date {
  return addDays(startOfWeekMonday(d), 6);
}

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

function endOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0);
}

function formatYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatLabel(date: Date): string {
  const weekday = ["日", "月", "火", "水", "木", "金", "土"][date.getDay()];
  const m = date.getMonth() + 1;
  const d = date.getDate();
  return `${m}/${d}（${weekday}）`;
}

export function AdminReservationListPage() {
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [reservations, setReservations] = useState<AdminReservation[]>([]);
  const [reservedDates, setReservedDates] = useState<Set<string>>(new Set());
  const [limitChecks, setLimitChecks] = useState<Map<string, { isLimitReached: boolean; reason?: string }>>(new Map());
  const [limitInfo, setLimitInfo] = useState<{
    dailyLimit: number | null;
    hourlyLimit: number | null;
    limitMode: "daily" | "hourly" | "both" | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [detailModalReservation, setDetailModalReservation] = useState<AdminReservation | null>(null);
  const [createModalState, setCreateModalState] = useState<{
    mode: "create" | "edit";
    dateYmd: string;
    initialTime: string;
    initialReservation?: AdminReservation;
  } | null>(null);
  const [dayHourRows, setDayHourRows] = useState<string[]>([]);
  const [dayBookableSlots, setDayBookableSlots] = useState<string[]>([]);
  const [cancelNoticeVersion, setCancelNoticeVersion] = useState(0);

  const selectedYmd = formatYmd(selectedDate);
  const monthStart = useMemo(() => startOfMonth(currentDate), [currentDate]);
  const monthEnd = useMemo(() => endOfMonth(currentDate), [currentDate]);
  const calendarStart = useMemo(() => startOfWeekMonday(monthStart), [monthStart]);
  const calendarEnd = useMemo(() => endOfWeekSunday(monthEnd), [monthEnd]);
  const calendarDays = useMemo(() => {
    const days: Date[] = [];
    for (let d = new Date(calendarStart); d <= calendarEnd; d = addDays(d, 1)) {
      days.push(new Date(d));
    }
    return days;
  }, [calendarStart, calendarEnd]);

  const hideTimeGrid =
    !loading && isPastCalendarDate(selectedDate) && reservations.length === 0;

  const limitSummary = useMemo(
    () =>
      buildReservationLimitSummaryBadges(
        limitInfo ? { ...limitInfo, currentCount: reservations.length } : null
      ),
    [limitInfo, reservations.length]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const [list, dates] = await Promise.all([
          getAdminReservationsByDate(selectedDate),
          getReservedDates(currentDate.getFullYear(), currentDate.getMonth() + 1)
        ]);
        if (!cancelled) {
          setReservations(list);
          setReservedDates(dates);
        }
      } catch (err) {
        if (!cancelled) setFlash(err instanceof Error ? err.message : "予約の取得に失敗しました");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedDate, currentDate]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [businessHours, settings] = await Promise.all([
          getBusinessHoursForDate(selectedDate),
          getAppSettings()
        ]);
        const interval = parseCustomerSlotIntervalMinutes(settings.customer_slot_interval_minutes);
        const baseSlots = buildBusinessHoursDisplaySlots(businessHours, interval);
        const reservationTimes = reservations.map((r) => r.time);
        const bookable = mergeSlotTimesWithReservations(baseSlots, reservationTimes);
        const hourRows = buildAdminDayCalendarHourRows(businessHours);
        if (!cancelled) {
          setDayBookableSlots(bookable);
          setDayHourRows(hourRows);
        }
      } catch {
        if (!cancelled) {
          setDayHourRows([]);
          setDayBookableSlots([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedDate, reservations]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const settings = await getAppSettings();
        const overrideRow = await getReservationLimitOverride(selectedYmd);
        const effective = effectiveReservationLimits(
          {
            dailyLimit: settings.reservation_daily_limit,
            hourlyLimit: settings.reservation_hourly_limit,
            limitMode: settings.reservation_limit_mode
          },
          overrideRow
            ? { enabled: true, dailyLimit: overrideRow.daily_limit, hourlyLimit: overrideRow.hourly_limit }
            : { enabled: false }
        );
        if (!cancelled) {
          setLimitInfo(effective);
        }
      } catch {
        if (!cancelled) setLimitInfo(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedYmd]);

  useEffect(() => {
    if (!limitInfo?.limitMode) {
      setLimitChecks(new Map());
      return;
    }
    if (isPastCalendarDate(selectedDate)) {
      setLimitChecks(new Map());
      return;
    }
    let cancelled = false;
    const map = new Map<string, { isLimitReached: boolean; reason?: string }>();
    (async () => {
      for (const time of dayBookableSlots) {
        if (cancelled) return;
        const check = await checkReservationLimit(selectedYmd, time);
        map.set(time, check);
      }
      if (!cancelled) setLimitChecks(new Map(map));
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedDate, selectedYmd, limitInfo?.limitMode, dayBookableSlots, reservations.length]);

  const commitDayReservations = (list: AdminReservation[]) => {
    setReservations(list);
    setReservedDates((prev) => {
      const marked = prev.has(selectedYmd);
      const hasReservations = list.length > 0;
      if (marked === hasReservations) return prev;
      const next = new Set(prev);
      if (hasReservations) next.add(selectedYmd);
      else next.delete(selectedYmd);
      return next;
    });
  };

  const dismissFlash = () => setFlash(null);

  useEffect(() => {
    if (!flash || saving) return;
    const t = window.setTimeout(() => setFlash(null), 5000);
    return () => window.clearTimeout(t);
  }, [flash, saving]);

  const handleCreateSubmit = async (
    r: AdminReservation,
    selection: TreatmentSelectionEntry[],
    lineUserId: string
  ) => {
    try {
      setSaving(true);
      await createReservationFromAdmin(r, selection, lineUserId);
      setFlash("予約を追加しました");
      setCreateModalState(null);
      const list = await getAdminReservationsByDate(selectedDate);
      commitDayReservations(list);
    } catch (err) {
      setFlash(err instanceof Error ? err.message : "予約の追加に失敗しました");
    } finally {
      setSaving(false);
    }
  };

  const handleEditSubmit = async (
    r: AdminReservation,
    selection: TreatmentSelectionEntry[],
    lineUserId: string
  ) => {
    const initial = createModalState?.initialReservation;
    if (!initial?.id) return;
    try {
      setSaving(true);
      await changeReservation(initial.id, r, selection, lineUserId);
      setFlash("予約を変更しました");
      setCreateModalState(null);
      const list = await getAdminReservationsByDate(selectedDate);
      commitDayReservations(list);
      if (r.dateYmd !== selectedYmd) {
        setReservedDates((prev) => {
          if (prev.has(r.dateYmd)) return prev;
          const next = new Set(prev);
          next.add(r.dateYmd);
          return next;
        });
      }
    } catch (err) {
      setFlash(err instanceof Error ? err.message : "予約の変更に失敗しました");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {saving || flash ? (
        <div className="sticky top-3 z-40">
          <div className="mx-auto max-w-5xl px-4">
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-lg ring-1 ring-black/10">
              <div className="min-w-0 truncate">{saving ? "保存中..." : flash}</div>
              {!saving && flash ? (
                <button
                  type="button"
                  onClick={dismissFlash}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-white/80 hover:bg-white/10"
                  aria-label="閉じる"
                >
                  ×
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <MaintenanceBanner />

      <Card>
        <AdminNav />
      </Card>

      <Card title="予約一覧と予約受付">
        <FrequentCancelCustomers refreshKey={cancelNoticeVersion} />
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[280px_1fr]">
          <div>
            <div className="text-xs font-semibold text-slate-600 mb-2">
              {currentDate.getFullYear()}年{currentDate.getMonth() + 1}月
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold">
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
            <div className="grid grid-cols-7 gap-1 mt-1">
              {calendarDays.map((d) => {
                const ymd = formatYmd(d);
                const isCurrentMonth = d.getMonth() === currentDate.getMonth();
                const isSelected = ymd === selectedYmd;
                const hasReservation = reservedDates.has(ymd);
                const dow = d.getDay();
                const isSat = dow === 6;
                const isSun = dow === 0;
                return (
                  <button
                    key={ymd}
                    type="button"
                    onClick={() => setSelectedDate(new Date(d.getFullYear(), d.getMonth(), d.getDate()))}
                    className={[
                      "relative h-9 rounded-lg text-sm font-medium",
                      isSelected && "bg-slate-900 text-white",
                      !isSelected &&
                        !isCurrentMonth &&
                        !isSat &&
                        !isSun &&
                        "text-slate-300",
                      !isSelected && !isCurrentMonth && isSat && "text-blue-300",
                      !isSelected && !isCurrentMonth && isSun && "text-red-300",
                      !isSelected &&
                        isCurrentMonth &&
                        !isSat &&
                        !isSun &&
                        "text-slate-700 hover:bg-slate-100",
                      !isSelected &&
                        isCurrentMonth &&
                        isSat &&
                        "text-blue-600 hover:bg-blue-50/80",
                      !isSelected &&
                        isCurrentMonth &&
                        isSun &&
                        "text-red-600 hover:bg-red-50/80",
                      hasReservation && isCurrentMonth && !isSelected && "after:absolute after:bottom-1 after:left-1/2 after:-translate-x-1/2 after:w-1 after:h-1 after:rounded-full after:bg-slate-500"
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    {d.getDate()}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 text-xs text-slate-500">選択日: {formatLabel(selectedDate)}</div>
          </div>

          <div>
          {loading ? (
            <p className="text-sm text-slate-500">読み込み中...</p>
          ) : hideTimeGrid ? (
            <p className="text-sm text-slate-500">この日の予約はありません</p>
          ) : dayHourRows.length === 0 ? (
            <p className="text-sm text-slate-500">この日の営業時間が設定されていません</p>
          ) : (
            <DayCalendar
              date={selectedDate}
              reservations={reservations}
              hourRows={dayHourRows}
              bookableSlotTimes={dayBookableSlots}
              limitChecks={limitChecks}
              limitSummary={limitSummary}
              onClickReserved={(r) => setDetailModalReservation(r)}
              onClickAvailable={(time) =>
                setCreateModalState({
                  mode: "create",
                  dateYmd: selectedYmd,
                  initialTime: time
                })
              }
              onEdit={(r) => {
                setDetailModalReservation(null);
                setCreateModalState({
                  mode: "edit",
                  dateYmd: r.dateYmd,
                  initialTime: r.time,
                  initialReservation: r
                });
              }}
              onArrive={async (r) => {
                try {
                  setSaving(true);
                  await markReservationArrived(r.id);
                  setFlash("来店確認しました");
                  setCancelNoticeVersion((version) => version + 1);
                  setDetailModalReservation(null);
                  const list = await getAdminReservationsByDate(selectedDate);
                  commitDayReservations(list);
                } catch (err) {
                  setFlash(err instanceof Error ? err.message : "来店確認に失敗しました");
                } finally {
                  setSaving(false);
                }
              }}
              onCancel={async (r) => {
                try {
                  setSaving(true);
                  await cancelReservation(r.id);
                  setFlash("予約をキャンセルしました");
                  setCancelNoticeVersion((version) => version + 1);
                  setDetailModalReservation(null);
                  const list = await getAdminReservationsByDate(selectedDate);
                  commitDayReservations(list);
                } catch (err) {
                  setFlash(err instanceof Error ? err.message : "キャンセルに失敗しました");
                } finally {
                  setSaving(false);
                }
              }}
            />
          )}
          </div>
        </div>
      </Card>

      {detailModalReservation && (
        <ReservationDetailModal
          reservation={detailModalReservation}
          onClose={() => setDetailModalReservation(null)}
          onEdit={() => {
            setDetailModalReservation(null);
            setCreateModalState({
              mode: "edit",
              dateYmd: detailModalReservation.dateYmd,
              initialTime: detailModalReservation.time,
              initialReservation: detailModalReservation
            });
          }}
          onCancel={async () => {
            try {
              setSaving(true);
              await cancelReservation(detailModalReservation.id);
              setFlash("予約をキャンセルしました");
              setCancelNoticeVersion((version) => version + 1);
              setDetailModalReservation(null);
              const list = await getAdminReservationsByDate(selectedDate);
              commitDayReservations(list);
            } catch (err) {
              setFlash(err instanceof Error ? err.message : "キャンセルに失敗しました");
            } finally {
              setSaving(false);
            }
          }}
          onResendSms={async () => {
            try {
              setSaving(true);
              await resendLineMessage(detailModalReservation.id);
              setFlash("LINEメッセージを再送しました");
            } catch (err) {
              setFlash(err instanceof Error ? err.message : "再送に失敗しました");
            } finally {
              setSaving(false);
            }
          }}
        />
      )}

      {createModalState && (
        <ReservationCreateModal
          dateYmd={createModalState.dateYmd}
          initialTime={createModalState.initialTime}
          mode={createModalState.mode}
          initialReservation={createModalState.initialReservation}
          onClose={() => setCreateModalState(null)}
          onSubmit={
            createModalState.mode === "create"
              ? handleCreateSubmit
              : handleEditSubmit
          }
        />
      )}
    </div>
  );
}
