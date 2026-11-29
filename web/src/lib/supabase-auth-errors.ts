import type { AuthError } from "@supabase/supabase-js";
import {
  ADMIN_ERROR_AUTH_EMAIL_UNCONFIRMED,
  ADMIN_ERROR_AUTH_FAILED,
  ADMIN_ERROR_AUTH_INVALID_CREDENTIALS,
  adminErrorMessage
} from "./admin-errors";

/**
 * Supabase Auth の英語メッセージをログイン画面向けに日本語へ寄せる。
 */
export function humanizeSupabaseAuthError(error: AuthError): string {
  const raw = (error.message ?? "").trim();
  const lower = raw.toLowerCase();

  if (
    lower.includes("invalid login credentials") ||
    lower.includes("invalid_credentials") ||
    (error.status === 400 && lower.includes("invalid") && lower.includes("credential"))
  ) {
    return adminErrorMessage(ADMIN_ERROR_AUTH_INVALID_CREDENTIALS) ?? "";
  }

  if (lower.includes("email not confirmed") || lower.includes("email_not_confirmed")) {
    return adminErrorMessage(ADMIN_ERROR_AUTH_EMAIL_UNCONFIRMED) ?? "";
  }

  return raw || (adminErrorMessage(ADMIN_ERROR_AUTH_FAILED) ?? "");
}
