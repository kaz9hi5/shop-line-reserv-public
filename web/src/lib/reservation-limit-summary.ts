export type ReservationLimitSummaryBadges = {
  dailyText: string | null;
  hourlyText: string | null;
  dayCountText: string | null;
  isUnset: boolean;
};

export type ReservationLimitInfo = {
  dailyLimit: number | null;
  hourlyLimit: number | null;
  limitMode: "daily" | "hourly" | "both" | null;
  currentCount?: number;
};

/** 営業日ごとの予約上限上書き（UI 状態） */
export type DayReservationLimitOverride =
  | { enabled: false }
  | {
      enabled: true;
      dailyLimit: number | null;
      hourlyLimit: number | null;
    };

/** グローバル設定と日別上書きから、その日に適用する上限を解決 */
export function effectiveReservationLimits(
  global: Pick<ReservationLimitInfo, "dailyLimit" | "hourlyLimit" | "limitMode">,
  override?: DayReservationLimitOverride | null
): Pick<ReservationLimitInfo, "dailyLimit" | "hourlyLimit" | "limitMode"> {
  const { limitMode } = global;
  if (!override?.enabled || !limitMode) {
    return {
      dailyLimit: global.dailyLimit,
      hourlyLimit: global.hourlyLimit,
      limitMode
    };
  }
  return {
    dailyLimit: limitMode === "hourly" ? global.dailyLimit : override.dailyLimit,
    hourlyLimit: limitMode === "daily" ? global.hourlyLimit : override.hourlyLimit,
    limitMode
  };
}

export function reservationLimitOverrideFromRow(
  row: { daily_limit: number | null; hourly_limit: number | null } | null | undefined
): DayReservationLimitOverride {
  if (!row) return { enabled: false };
  return {
    enabled: true,
    dailyLimit: row.daily_limit,
    hourlyLimit: row.hourly_limit
  };
}

function formatLimitValue(limit: number | null): string {
  return limit != null ? `${limit}件` : "上限なし";
}

/** 予約一覧・カレンダー横に表示する上限設定サマリー用のバッジ文言 */
export function buildReservationLimitSummaryBadges(
  info: ReservationLimitInfo | null
): ReservationLimitSummaryBadges {
  if (!info?.limitMode) {
    return {
      dailyText: null,
      hourlyText: null,
      dayCountText:
        info?.currentCount != null ? `この日の予約: ${info.currentCount}件` : null,
      isUnset: true
    };
  }

  const showDaily = info.limitMode === "daily" || info.limitMode === "both";
  const showHourly = info.limitMode === "hourly" || info.limitMode === "both";

  return {
    dailyText: showDaily ? `日毎 ${formatLimitValue(info.dailyLimit)}` : null,
    hourlyText: showHourly ? `時間毎 ${formatLimitValue(info.hourlyLimit)}` : null,
    dayCountText:
      info.currentCount != null
        ? `この日の予約: ${info.currentCount}件`
        : null,
    isUnset: false
  };
}
