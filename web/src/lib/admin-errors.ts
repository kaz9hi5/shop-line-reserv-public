import {
  EDGE_ERROR_INVITE_IN_STORE_REQUIRED,
  EDGE_ERROR_INVITE_MANAGER_ONLY,
  EDGE_ERROR_INVITE_METHOD_NOT_ALLOWED,
  EDGE_ERROR_INVITE_SERVER_MISCONFIGURED,
  EDGE_ERROR_INVITE_SHOP_ID_REQUIRED,
  EDGE_ERROR_INVITE_TARGET_ID_REQUIRED,
  EDGE_ERROR_INVITE_TARGET_NOT_ELIGIBLE,
  EDGE_ERROR_INVITE_UNAUTHORIZED,
  EDGE_ERROR_INVITE_UNEXPECTED,
  EDGE_ERROR_GATE_UNKNOWN,
  EDGE_WARNING_GATE_SCHEMA_CACHE
} from "@/lib/edge-errors";
import { logAppCode } from "@/lib/customer-errors";

/** 管理画面の表示文言。キーが無い、または空のコードは出さない。 */

export const ADMIN_ERROR_INVITE_LOGIN_REQUIRED = "ADMIN_ERROR_INVITE_LOGIN_REQUIRED";
export const ADMIN_ERROR_INVITE_RESPONSE_INVALID = "ADMIN_ERROR_INVITE_RESPONSE_INVALID";
export const ADMIN_ERROR_AUTH_INVALID_CREDENTIALS = "ADMIN_ERROR_AUTH_INVALID_CREDENTIALS";
export const ADMIN_ERROR_AUTH_EMAIL_UNCONFIRMED = "ADMIN_ERROR_AUTH_EMAIL_UNCONFIRMED";
export const ADMIN_ERROR_AUTH_FAILED = "ADMIN_ERROR_AUTH_FAILED";
export const ADMIN_ERROR_LIFF_EDGE_UNREACHABLE = "ADMIN_ERROR_LIFF_EDGE_UNREACHABLE";
export const ADMIN_ERROR_LIFF_LOAD_FAILED = "ADMIN_ERROR_LIFF_LOAD_FAILED";
export const ADMIN_ERROR_LIFF_ID_MISMATCH = "ADMIN_ERROR_LIFF_ID_MISMATCH";
export const ADMIN_ERROR_LIFF_LOGIN_FAILED = "ADMIN_ERROR_LIFF_LOGIN_FAILED";
export const ADMIN_ERROR_LIFF_ID_EMPTY = "ADMIN_ERROR_LIFF_ID_EMPTY";
export const ADMIN_ERROR_LIFF_ID_NOT_URL = "ADMIN_ERROR_LIFF_ID_NOT_URL";
export const ADMIN_ERROR_EDGE_UNAVAILABLE = "ADMIN_ERROR_EDGE_UNAVAILABLE";
export const ADMIN_ERROR_EDGE_FORBIDDEN = "ADMIN_ERROR_EDGE_FORBIDDEN";
export const ADMIN_ERROR_EDGE_UNREACHABLE = "ADMIN_ERROR_EDGE_UNREACHABLE";
export const ADMIN_ERROR_EDGE_NON_2XX = "ADMIN_ERROR_EDGE_NON_2XX";
export const ADMIN_WARNING_EDGE_RATE_LIMITED = "ADMIN_WARNING_EDGE_RATE_LIMITED";

type AdminErrorTemplate = string | ((params: Record<string, string | number>) => string);

const INVITE_FAILED = "招待リンクの発行に失敗しました。";

const ADMIN_MESSAGES = {
  [EDGE_ERROR_INVITE_SERVER_MISCONFIGURED]:
    "サーバー設定が不完全です。システム管理者に連絡してください。",
  [EDGE_ERROR_INVITE_MANAGER_ONLY]: "店長のみ招待リンクを発行できます。",
  [EDGE_ERROR_INVITE_IN_STORE_REQUIRED]:
    "招待リンクの発行は、店内の許可ネットワークから行ってください。",
  [EDGE_ERROR_INVITE_TARGET_NOT_ELIGIBLE]:
    "対象ユーザーをこの店舗で招待できません。別店舗・無効化・未登録などの可能性があります。設定を確認してください。",
  [EDGE_ERROR_INVITE_UNAUTHORIZED]: "ログインセッションが無効です。再度ログインしてからお試しください。",
  [EDGE_ERROR_INVITE_SHOP_ID_REQUIRED]: "店舗 ID が取得できません。ページを再読み込みしてください。",
  [EDGE_ERROR_INVITE_TARGET_ID_REQUIRED]: "対象ユーザー ID が空です。",
  [EDGE_ERROR_INVITE_UNEXPECTED]: INVITE_FAILED,
  [EDGE_ERROR_INVITE_METHOD_NOT_ALLOWED]: INVITE_FAILED,
  [ADMIN_ERROR_INVITE_LOGIN_REQUIRED]: "ログインが必要です。",
  [ADMIN_ERROR_INVITE_RESPONSE_INVALID]: "招待リンクの応答が不正です。",
  [ADMIN_ERROR_AUTH_INVALID_CREDENTIALS]:
    "メールアドレスまたはパスワードが Supabase Auth の登録内容と一致しません。 ※ この結果は IP 許可リストとは無関係です（ログイン成功後にアプリ側で IP を判定します）。",
  [ADMIN_ERROR_AUTH_EMAIL_UNCONFIRMED]:
    "メール確認が済んでいません。Supabase でユーザーを確認済みにするか、確認メールのリンクから完了してください。",
  [ADMIN_ERROR_AUTH_FAILED]: "ログインに失敗しました。",
  [ADMIN_ERROR_LIFF_EDGE_UNREACHABLE]:
    "admin-line-login に接続できませんでした。Supabase Edge Function（admin-line-login）がデプロイされているか、端末のネットワークを確認してください。",
  [ADMIN_ERROR_LIFF_LOAD_FAILED]: (params) =>
    [
      "LIFF の読み込みに失敗しました（Load failed）。",
      "次を確認してください:",
      `・LINE Developers の LIFF Endpoint が ${params.origin ?? ""}/admin/login/line と一致している`,
      "・Vercel の NEXT_PUBLIC_ADMIN_LINE_LOGIN_LIFF_ID が LINE Login チャネルの LIFF ID（数字-英字）",
      "・招待 URL が https://liff.line.me/（LIFF ID）?invite=… 形式",
      "・LIFF Scope に openid が含まれている"
    ].join("\n"),
  [ADMIN_ERROR_LIFF_ID_MISMATCH]:
    "LIFF ID または Endpoint URL が一致していません。LINE Developers の設定を確認してください。",
  [ADMIN_ERROR_LIFF_LOGIN_FAILED]: "LINE ログインに失敗しました。",
  [ADMIN_ERROR_LIFF_ID_EMPTY]: "LIFF ID が空です。",
  [ADMIN_ERROR_LIFF_ID_NOT_URL]:
    "NEXT_PUBLIC_ADMIN_LINE_LOGIN_LIFF_ID には URL ではなく LIFF ID（例: 1234567890-AbCdEfGh）だけを設定してください。",
  [ADMIN_ERROR_EDGE_UNAVAILABLE]:
    "Supabase の Edge Function が一時的に利用できません（混雑やメンテナンスの可能性があります）。しばらく待ってから再度お試しください。",
  [ADMIN_WARNING_EDGE_RATE_LIMITED]: "リクエストが集中しています。少し待ってから再度お試しください。",
  [ADMIN_ERROR_EDGE_FORBIDDEN]:
    "認証または権限の問題で Edge Function にアクセスできませんでした。ログイン状態と IP 許可を確認してください。",
  [ADMIN_ERROR_EDGE_UNREACHABLE]:
    "Edge Function に接続できませんでした。ネットワークと Supabase の状態を確認し、再度お試しください。",
  [ADMIN_ERROR_EDGE_NON_2XX]: (params) =>
    params.status
      ? `Edge Function が一時的にエラーを返しました（HTTP ${params.status}）。しばらく待ってから再度お試しください。`
      : "Edge Function が一時的にエラーを返しました。しばらく待ってから再度お試しください。",
  [EDGE_WARNING_GATE_SCHEMA_CACHE]:
    "Supabase のスキーマキャッシュ更新中のため、一時的にIPを保存できませんでした。数秒待って再試行してください。",
  [EDGE_ERROR_GATE_UNKNOWN]: "不明なエラーが発生しました。"
} as const satisfies Record<string, AdminErrorTemplate>;

const LEGACY_INVITE_CODES: Record<string, string> = {
  server_misconfigured: EDGE_ERROR_INVITE_SERVER_MISCONFIGURED,
  manager_only: EDGE_ERROR_INVITE_MANAGER_ONLY,
  in_store_required: EDGE_ERROR_INVITE_IN_STORE_REQUIRED,
  target_not_eligible: EDGE_ERROR_INVITE_TARGET_NOT_ELIGIBLE,
  unauthorized: EDGE_ERROR_INVITE_UNAUTHORIZED,
  shop_id_required: EDGE_ERROR_INVITE_SHOP_ID_REQUIRED,
  target_auth_user_id_required: EDGE_ERROR_INVITE_TARGET_ID_REQUIRED,
  unexpected: EDGE_ERROR_INVITE_UNEXPECTED,
  method_not_allowed: EDGE_ERROR_INVITE_METHOD_NOT_ALLOWED
};

export function normalizeAdminErrorCode(code: string | undefined): string | null {
  if (!code) return null;
  return LEGACY_INVITE_CODES[code] ?? code;
}

export function adminErrorMessage(
  code: string,
  params?: Record<string, string | number>
): string | null {
  const entry = (ADMIN_MESSAGES as Record<string, AdminErrorTemplate | undefined>)[code];
  if (typeof entry === "function") {
    const text = entry(params ?? {}).trim();
    return text.length > 0 ? text : null;
  }
  if (typeof entry !== "string") return null;
  const text = entry.trim();
  return text.length > 0 ? text : null;
}

export function presentAdminError(code: string, params?: Record<string, string | number>): string | null {
  logAppCode(code);
  return adminErrorMessage(code, params);
}
