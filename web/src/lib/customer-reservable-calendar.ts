import { CustomerFlowError } from "@/lib/customer-errors";
import { EDGE_ERROR_TOKEN_EXPIRED, EDGE_ERROR_TOKEN_INVALID } from "@/lib/edge-errors";
import { formatYmdInJst } from "@/lib/settings";
import { getReservableCalendarDays, issueCustomerToken } from "@/lib/reservations";

function isTokenExpiredError(error: unknown): boolean {
  const code =
    error instanceof CustomerFlowError
      ? error.code
      : error instanceof Error
        ? error.message
        : String(error);
  return (
    code === EDGE_ERROR_TOKEN_EXPIRED ||
    code === EDGE_ERROR_TOKEN_INVALID ||
    code === "TOKEN_EXPIRED" ||
    code.includes("有効期限が切れ") ||
    code.includes("トークンが無効")
  );
}

/** 顧客トークン期限切れ時は1回だけ再発行してカレンダー RPC を再試行する */
export async function fetchReservableCalendarDaysWithRetry(options: {
  lineUserId: string;
  customerToken: string;
  onTokenRefreshed: (token: string) => void;
  treatmentId: string;
  startDateYmd: string;
  endDateYmd: string;
  durationMinutes: number;
  slotConsumption: number;
}): Promise<string[]> {
  const call = (token: string) =>
    getReservableCalendarDays(
      token,
      options.treatmentId,
      options.startDateYmd,
      options.endDateYmd,
      options.durationMinutes,
      options.slotConsumption
    );

  try {
    return await call(options.customerToken);
  } catch (error) {
    if (!isTokenExpiredError(error)) {
      throw error;
    }
    const issued = await issueCustomerToken(options.lineUserId);
    options.onTokenRefreshed(issued.token);
    return await call(issued.token);
  }
}

/** 2週間グリッド表示用: RPC の日付と JST の暦日・過去日フィルタ */
export function buildReservableDatesForWeekView(
  weekStart: Date,
  rpcDays: string[],
  isPastDateJst: (date: Date) => boolean
): Set<string> {
  const rpcSet = new Set(rpcDays);
  const ymds = new Set<string>();
  for (let i = 0; i < 14; i++) {
    const date = new Date(weekStart);
    date.setDate(date.getDate() + i);
    if (isPastDateJst(date)) continue;
    const ymd = formatYmdInJst(date);
    if (rpcSet.has(ymd)) {
      ymds.add(ymd);
    }
  }
  return ymds;
}

export function calendarRangeYmd(weekStart: Date): { startYmd: string; endYmd: string } {
  const rangeStart = new Date(weekStart);
  rangeStart.setHours(0, 0, 0, 0);
  const rangeEnd = new Date(rangeStart);
  rangeEnd.setDate(rangeEnd.getDate() + 13);
  return {
    startYmd: formatYmdInJst(rangeStart),
    endYmd: formatYmdInJst(rangeEnd)
  };
}

export { isTokenExpiredError };
