import { ADMIN_ERROR_INVITE_LOGIN_REQUIRED, ADMIN_ERROR_INVITE_RESPONSE_INVALID, presentAdminError } from "./admin-errors";
import { EDGE_ERROR_INVITE_TARGET_ID_REQUIRED } from "./edge-errors";
import { formatAdminInviteIssueError } from "./admin-invite-issue-errors";
import { getClientIpForProxy } from "./client-ip-for-proxy";
import { getEffectiveShopIdForProxy } from "./client-current-shop-for-proxy";
import { generateDeviceFingerprint } from "./device-fingerprint";
import { supabase } from "./supabase";

export type IssueAdminLineInviteResult = {
  invite_token: string;
  expires_at: string;
  expires_in_sec: number;
};

/**
 * 店長セッションで Edge Function `admin-invite-issue` を呼び、店外 LINE 初回紐付け用トークンを取得する。
 */
export async function issueAdminLineInvite(targetAuthUserId: string): Promise<IssueAdminLineInviteResult> {
  const trimmed = targetAuthUserId.trim();
  if (!trimmed) {
    throw new Error(presentAdminError(EDGE_ERROR_INVITE_TARGET_ID_REQUIRED) ?? "");
  }
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) {
    throw new Error(presentAdminError(ADMIN_ERROR_INVITE_LOGIN_REQUIRED) ?? "");
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "X-Current-Shop-Id": getEffectiveShopIdForProxy(),
  };
  const clientIp = getClientIpForProxy();
  if (clientIp) headers["X-Client-IP"] = clientIp;
  if (typeof window !== "undefined") {
    headers["X-Device-Fingerprint"] = generateDeviceFingerprint();
  }

  const { data, error } = await supabase.functions.invoke<{
    ok?: boolean;
    invite_token?: string;
    expires_at?: string;
    expires_in_sec?: number;
    error?: string;
  }>("admin-invite-issue", {
    body: { target_auth_user_id: trimmed },
    headers,
  });
  if (error) {
    throw new Error(error.message);
  }
  if (!data || typeof data !== "object" || !data.ok) {
    const code = data && typeof data === "object" ? (data as { error?: string }).error : undefined;
    throw new Error(formatAdminInviteIssueError(code) ?? "");
  }
  const invite_token = data.invite_token;
  const expires_at = data.expires_at;
  const expires_in_sec = data.expires_in_sec;
  if (!invite_token || !expires_at || typeof expires_in_sec !== "number") {
    throw new Error(presentAdminError(ADMIN_ERROR_INVITE_RESPONSE_INVALID) ?? "");
  }
  return { invite_token, expires_at, expires_in_sec };
}

/** 現在オリジン基準の店外向けログイン URL（招待クエリ付き）。LIFF 経由を優先 */
export function buildExternalLoginInviteUrl(inviteToken: string): string {
  const q = encodeURIComponent(inviteToken);
  const liffId = process.env.NEXT_PUBLIC_ADMIN_LINE_LOGIN_LIFF_ID?.trim();
  if (liffId) {
    return `https://liff.line.me/${liffId}?invite=${q}`;
  }
  if (typeof window !== "undefined") {
    return `${window.location.origin}/admin/login?line=1&invite=${q}`;
  }
  return `/admin/login?line=1&invite=${q}`;
}
