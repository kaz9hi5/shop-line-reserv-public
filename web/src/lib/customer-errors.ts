import {
  EDGE_ERROR_ALREADY_CANCELLED,
  EDGE_WARNING_CHANGE_CLOSED,
  EDGE_WARNING_CHANGE_UNCHANGED,
  EDGE_ERROR_FRIEND_REQUIRED,
  EDGE_ERROR_RESERVATION_SUSPENDED,
  EDGE_ERROR_LINE_USER_UNCONFIRMED,
  EDGE_ERROR_RESERVATION_NOT_FOUND,
  EDGE_ERROR_TOKEN_EXPIRED,
  EDGE_ERROR_TOKEN_INVALID,
  EDGE_ERROR_TOKEN_ISSUE_FAILED,
  EDGE_WARNING_DAILY_LIMIT,
  EDGE_WARNING_DEADLINE_PASSED,
  EDGE_WARNING_GUEST_COUNT_RANGE,
  EDGE_WARNING_GUEST_COUNT_REQUIRED,
  EDGE_WARNING_GUEST_COUNT_WITHOUT_OPTION,
  EDGE_WARNING_HOURLY_LIMIT
} from "@/lib/edge-errors";

/**
 * 顧客画面の表示文言。キーが無い、または空のコードは出さない。
 * ログはコードだけ。WARNING は console.warn、それ以外は console.error。
 * Edge が返すコードの文言もここだけに置く。
 */

export const CUSTOMER_ERROR_LINE_USER_ID_MISSING = "CUSTOMER_ERROR_LINE_USER_ID_MISSING";
export const CUSTOMER_ERROR_LINE_APP_REQUIRED = "CUSTOMER_ERROR_LINE_APP_REQUIRED";
export const CUSTOMER_ERROR_AUTH_MISSING = "CUSTOMER_ERROR_AUTH_MISSING";
export const CUSTOMER_ERROR_TOKEN_MISSING = "CUSTOMER_ERROR_TOKEN_MISSING";
export const CUSTOMER_ERROR_RESERVABLE_DAYS_FAILED = "CUSTOMER_ERROR_RESERVABLE_DAYS_FAILED";
export const CUSTOMER_ERROR_LINE_PROFILE_FAILED = "CUSTOMER_ERROR_LINE_PROFILE_FAILED";
export const CUSTOMER_ERROR_LIMIT_CHECK_FAILED = "CUSTOMER_ERROR_LIMIT_CHECK_FAILED";
export const CUSTOMER_ERROR_LIMIT_CHECK_FAILED_SHORT = "CUSTOMER_ERROR_LIMIT_CHECK_FAILED_SHORT";
export const CUSTOMER_ERROR_RESERVATION_CREATE_FAILED = "CUSTOMER_ERROR_RESERVATION_CREATE_FAILED";
export const CUSTOMER_ERROR_RESERVATION_ID_MISSING = "CUSTOMER_ERROR_RESERVATION_ID_MISSING";
export const CUSTOMER_ERROR_RESERVATION_NOT_FOUND = "CUSTOMER_ERROR_RESERVATION_NOT_FOUND";
export const CUSTOMER_ERROR_RESERVATION_LOAD_FAILED = "CUSTOMER_ERROR_RESERVATION_LOAD_FAILED";
export const CUSTOMER_ERROR_CANCEL_PARAMS_MISSING = "CUSTOMER_ERROR_CANCEL_PARAMS_MISSING";
export const CUSTOMER_ERROR_CANCEL_NOT_FOUND = "CUSTOMER_ERROR_CANCEL_NOT_FOUND";
export const CUSTOMER_ERROR_ALREADY_CANCELLED = "CUSTOMER_ERROR_ALREADY_CANCELLED";
export const CUSTOMER_ERROR_CANCEL_FAILED = "CUSTOMER_ERROR_CANCEL_FAILED";
export const CUSTOMER_ERROR_CHANGE_PARAMS_MISSING = "CUSTOMER_ERROR_CHANGE_PARAMS_MISSING";
export const CUSTOMER_ERROR_CHANGE_FAILED = "CUSTOMER_ERROR_CHANGE_FAILED";
export const CUSTOMER_ERROR_TREATMENTS_LOAD_FAILED = "CUSTOMER_ERROR_TREATMENTS_LOAD_FAILED";
export const CUSTOMER_ERROR_SETTINGS_LOAD_FAILED = "CUSTOMER_ERROR_SETTINGS_LOAD_FAILED";
export const CUSTOMER_ERROR_TIME_SLOT_LOAD_FAILED = "CUSTOMER_ERROR_TIME_SLOT_LOAD_FAILED";

export const CUSTOMER_WARNING_NO_RESERVABLE_DAYS = "CUSTOMER_WARNING_NO_RESERVABLE_DAYS";
export const CUSTOMER_WARNING_MENU_REQUIRED = "CUSTOMER_WARNING_MENU_REQUIRED";
export const CUSTOMER_WARNING_DAILY_LIMIT = "CUSTOMER_WARNING_DAILY_LIMIT";
export const CUSTOMER_WARNING_HOURLY_LIMIT = "CUSTOMER_WARNING_HOURLY_LIMIT";
export const CUSTOMER_WARNING_LIMIT_REACHED = "CUSTOMER_WARNING_LIMIT_REACHED";
export const CUSTOMER_WARNING_FRIEND_ADD_INCOMPLETE = "CUSTOMER_WARNING_FRIEND_ADD_INCOMPLETE";
export const CUSTOMER_WARNING_FRIEND_ADD_PENDING = "CUSTOMER_WARNING_FRIEND_ADD_PENDING";
export const CUSTOMER_WARNING_FRIEND_ADD_DONE = "CUSTOMER_WARNING_FRIEND_ADD_DONE";

export type CustomerErrorParams = Record<string, string | number>;

export type CustomerErrorRef = {
  code: string;
  params?: CustomerErrorParams;
};

type CustomerErrorTemplate = string | ((params: CustomerErrorParams) => string);

const SESSION_EXPIRED =
  "セッションの有効期限が切れました。LINEアプリから再度アクセスして、最初からやり直してください。";

const CUSTOMER_MESSAGES = {
  [EDGE_ERROR_FRIEND_REQUIRED]: "LINE公式アカウントにお友達登録が必要です。",
  [EDGE_ERROR_RESERVATION_SUSPENDED]:
    "ただいまこのアカウントからの予約を受け付けていません。ご用の方は店舗へお問い合わせください。",
  [EDGE_ERROR_LINE_USER_UNCONFIRMED]:
    "LINEユーザーが確認できませんでした。LINEアプリから再度アクセスしてください。",
  [EDGE_ERROR_TOKEN_ISSUE_FAILED]:
    "認証トークンの取得に失敗しました。LINEアプリから再度アクセスしてください。",
  [EDGE_ERROR_TOKEN_EXPIRED]: SESSION_EXPIRED,
  [EDGE_ERROR_TOKEN_INVALID]: SESSION_EXPIRED,
  [EDGE_ERROR_ALREADY_CANCELLED]: "この予約は既にキャンセルされています",
  [EDGE_WARNING_CHANGE_CLOSED]: "この予約は変更期限を過ぎているため、変更できません。",
  [EDGE_WARNING_CHANGE_UNCHANGED]:
    "メニューまたは日時を変更してください。お名前とLINE表示名だけの変更はできません。",
  [EDGE_WARNING_DEADLINE_PASSED]:
    "この日時は予約・変更の受付期限を過ぎています。別の日時を選んでください。",
  [EDGE_WARNING_GUEST_COUNT_WITHOUT_OPTION]:
    "追加人数は、該当オプションを選んだときだけ指定できます。",
  [EDGE_WARNING_GUEST_COUNT_REQUIRED]: "追加来店人数を入力してください。",
  [EDGE_WARNING_GUEST_COUNT_RANGE]: (params) =>
    `追加来店人数は 0〜${params.max ?? ""} の範囲で入力してください（時間毎の上限から親1人分を除いた人数）。`,
  [EDGE_WARNING_DAILY_LIMIT]: (params) =>
    `日毎の上限数（${params.limit ?? ""}件）に達しています 別の時間帯を選択してください。`,
  [EDGE_WARNING_HOURLY_LIMIT]: (params) =>
    `時間毎の上限数（${params.limit ?? ""}）に達しています 別の時間帯を選択してください。`,
  [CUSTOMER_ERROR_LINE_USER_ID_MISSING]:
    "LINEユーザーIDが取得できませんでした。LINEアプリから再度アクセスしてください。",
  [CUSTOMER_ERROR_LINE_APP_REQUIRED]: "LINEアプリからアクセスしてください。",
  [CUSTOMER_ERROR_AUTH_MISSING]: "認証情報がありません。LINEアプリから再度アクセスしてください。",
  [CUSTOMER_ERROR_TOKEN_MISSING]:
    "認証トークンが見つかりません。LINEアプリから再度アクセスしてください。",
  [CUSTOMER_ERROR_RESERVABLE_DAYS_FAILED]:
    "予約可能日の取得に失敗しました。しばらくしてから再読み込みしてください。",
  [CUSTOMER_ERROR_LINE_PROFILE_FAILED]: "LINEユーザー情報の取得に失敗しました。",
  [CUSTOMER_ERROR_LIMIT_CHECK_FAILED]:
    "予約上限の確認に失敗しました。しばらくしてから再試行してください。",
  [CUSTOMER_ERROR_LIMIT_CHECK_FAILED_SHORT]: "予約上限の確認に失敗しました。",
  [CUSTOMER_ERROR_RESERVATION_CREATE_FAILED]: "予約の確定に失敗しました。",
  [CUSTOMER_ERROR_RESERVATION_ID_MISSING]: "予約IDが指定されていません。",
  [CUSTOMER_ERROR_RESERVATION_NOT_FOUND]: "予約情報が見つかりませんでした。",
  [CUSTOMER_ERROR_RESERVATION_LOAD_FAILED]: "予約情報の読み込みに失敗しました。",
  [CUSTOMER_ERROR_CANCEL_PARAMS_MISSING]: "予約IDまたはトークンが指定されていません",
  [CUSTOMER_ERROR_CANCEL_NOT_FOUND]: "予約が見つかりませんでした",
  [CUSTOMER_ERROR_ALREADY_CANCELLED]: "この予約は既にキャンセルされています",
  [CUSTOMER_ERROR_CANCEL_FAILED]: "キャンセルに失敗しました。",
  [CUSTOMER_ERROR_CHANGE_PARAMS_MISSING]: "予約IDまたはトークンが指定されていません",
  [CUSTOMER_ERROR_CHANGE_FAILED]: "予約の変更に失敗しました。",
  [CUSTOMER_ERROR_TREATMENTS_LOAD_FAILED]: "",
  [CUSTOMER_ERROR_SETTINGS_LOAD_FAILED]: "",
  [CUSTOMER_ERROR_TIME_SLOT_LOAD_FAILED]: "",
  [CUSTOMER_WARNING_NO_RESERVABLE_DAYS]:
    "この期間に予約可能な日がありません。別の週をご確認いただくか、営業日・空き状況の設定をご確認ください。",
  [CUSTOMER_WARNING_MENU_REQUIRED]: "メニューを1つ以上選んでください。",
  [CUSTOMER_WARNING_DAILY_LIMIT]: (params) =>
    `日毎の上限数（${params.limit ?? ""}件）に達しています。現在の予約数: ${params.current ?? ""}件`,
  [CUSTOMER_WARNING_HOURLY_LIMIT]: (params) =>
    `時間毎の上限数（${params.limit ?? ""}）に達しています。現在使用: ${params.current ?? ""}`,
  [CUSTOMER_WARNING_LIMIT_REACHED]: "予約上限に達しています。別の時間帯を選択してください。",
  [CUSTOMER_WARNING_FRIEND_ADD_INCOMPLETE]:
    "友だち追加が完了していない可能性があります。もう一度お試しください。",
  [CUSTOMER_WARNING_FRIEND_ADD_PENDING]:
    "友だち追加は完了しました。反映まで少々お待ちいただき、LINE のメニューから予約画面をもう一度開いてください。",
  [CUSTOMER_WARNING_FRIEND_ADD_DONE]:
    "友だち追加が完了しました。LINE のメニューから予約画面をもう一度開いてください。"
} as const satisfies Record<string, CustomerErrorTemplate>;

export class CustomerFlowError extends Error {
  readonly code: string;
  readonly params?: CustomerErrorParams;

  constructor(code: string, params?: CustomerErrorParams) {
    super(code);
    this.name = "CustomerFlowError";
    this.code = code;
    this.params = params;
  }
}

export function logAppCode(code: string) {
  if (code.includes("_WARNING_")) console.warn(code);
  else console.error(code);
}

export function customerErrorMessage(code: string, params?: CustomerErrorParams): string | null {
  const entry = (CUSTOMER_MESSAGES as Record<string, CustomerErrorTemplate | undefined>)[code];
  if (typeof entry === "function") {
    const text = entry(params ?? {}).trim();
    return text.length > 0 ? text : null;
  }
  if (typeof entry !== "string") return null;
  const text = entry.trim();
  return text.length > 0 ? text : null;
}

export function presentCustomerError(code: string, params?: CustomerErrorParams): string | null {
  logAppCode(code);
  return customerErrorMessage(code, params);
}

export function describeCustomerError(
  error: unknown,
  fallbackCode: string
): { code: string; message: string | null } {
  if (error instanceof CustomerFlowError) {
    logAppCode(error.code);
    return { code: error.code, message: customerErrorMessage(error.code, error.params) };
  }
  logAppCode(fallbackCode);
  return { code: fallbackCode, message: customerErrorMessage(fallbackCode) };
}

function readParams(value: unknown): CustomerErrorParams | undefined {
  if (!value || typeof value !== "object") return undefined;
  const params: CustomerErrorParams = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === "number" && Number.isFinite(item)) params[key] = item;
    else if (typeof item === "string" && item.length > 0) params[key] = item;
  }
  return Object.keys(params).length > 0 ? params : undefined;
}

const LEGACY_EDGE_CODES: Record<string, string> = {
  FRIEND_REQUIRED: EDGE_ERROR_FRIEND_REQUIRED,
  TOKEN_EXPIRED: EDGE_ERROR_TOKEN_EXPIRED,
  "reservation not found": EDGE_ERROR_RESERVATION_NOT_FOUND,
  "reservation already cancelled": EDGE_ERROR_ALREADY_CANCELLED
};

function parseKnownCustomerError(raw: string): CustomerErrorRef | null {
  if (LEGACY_EDGE_CODES[raw]) return { code: LEGACY_EDGE_CODES[raw] };
  if (raw === EDGE_ERROR_FRIEND_REQUIRED || raw.includes("お友達登録が必要")) {
    return { code: EDGE_ERROR_FRIEND_REQUIRED };
  }
  if (raw === EDGE_ERROR_TOKEN_EXPIRED || raw.includes("有効期限が切れ") || raw.includes("トークンが無効")) {
    return { code: raw.includes("トークンが無効") ? EDGE_ERROR_TOKEN_INVALID : EDGE_ERROR_TOKEN_EXPIRED };
  }
  if (raw.includes("LINEユーザーが確認できませんでした")) {
    return { code: EDGE_ERROR_LINE_USER_UNCONFIRMED };
  }
  if (raw.includes("トークンの発行に失敗")) {
    return { code: EDGE_ERROR_TOKEN_ISSUE_FAILED };
  }
  if (raw.includes("受付期限を過ぎ")) {
    return { code: EDGE_WARNING_DEADLINE_PASSED };
  }
  if (raw.includes("追加人数は、該当オプションを選んだときだけ指定できます")) {
    return { code: EDGE_WARNING_GUEST_COUNT_WITHOUT_OPTION };
  }
  if (raw.includes("追加来店人数を入力してください")) {
    return { code: EDGE_WARNING_GUEST_COUNT_REQUIRED };
  }

  const guestRange = raw.match(/追加来店人数は 0〜(\d+) の範囲/);
  if (guestRange) {
    return { code: EDGE_WARNING_GUEST_COUNT_RANGE, params: { max: Number(guestRange[1]) } };
  }

  const dailyFull = raw.match(/^日毎の上限数（(\d+)件）に達しています。現在の予約数: (\d+)件$/);
  if (dailyFull) {
    return {
      code: CUSTOMER_WARNING_DAILY_LIMIT,
      params: { limit: Number(dailyFull[1]), current: Number(dailyFull[2]) }
    };
  }
  const dailyShort = raw.match(/^日毎の上限数（(\d+)件）に達しています$/);
  if (dailyShort) {
    return { code: EDGE_WARNING_DAILY_LIMIT, params: { limit: Number(dailyShort[1]) } };
  }

  const hourlyFull = raw.match(/^時間毎の上限数（(\d+)）に達しています。現在使用: (\d+)$/);
  if (hourlyFull) {
    return {
      code: CUSTOMER_WARNING_HOURLY_LIMIT,
      params: { limit: Number(hourlyFull[1]), current: Number(hourlyFull[2]) }
    };
  }
  const hourlyShort = raw.match(/^時間毎の上限数（(\d+)）に達しています$/);
  if (hourlyShort) {
    return { code: EDGE_WARNING_HOURLY_LIMIT, params: { limit: Number(hourlyShort[1]) } };
  }

  if (raw.includes("上限")) return { code: CUSTOMER_WARNING_LIMIT_REACHED };
  return null;
}

export function resolveCustomerApiError(payload: {
  error?: unknown;
  error_code?: unknown;
  error_params?: unknown;
}): CustomerErrorRef {
  const errorCode = typeof payload.error_code === "string" ? payload.error_code.trim() : "";
  const raw = typeof payload.error === "string" ? payload.error.trim() : "";
  const params = readParams(payload.error_params);
  const normalized = LEGACY_EDGE_CODES[errorCode] ?? errorCode;

  if (
    normalized === EDGE_ERROR_FRIEND_REQUIRED ||
    raw === EDGE_ERROR_FRIEND_REQUIRED ||
    raw.includes("お友達登録が必要")
  ) {
    return { code: EDGE_ERROR_FRIEND_REQUIRED };
  }
  if (normalized) return params ? { code: normalized, params } : { code: normalized };

  const known = raw ? parseKnownCustomerError(raw) : null;
  if (known) return known;
  if (raw) return { code: raw };
  return { code: "CUSTOMER_ERROR_REQUEST_FAILED" };
}
