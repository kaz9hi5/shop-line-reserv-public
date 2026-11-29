import type { AuthUserInfo } from "./types.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SupabaseAdmin = any;

/** Edge 自動生成・店内 bootstrap 用のローカル識別子メール */
export function isShopLocalEmail(email: string): boolean {
  return email.trim().toLowerCase().endsWith("@shop.local");
}

/**
 * サインイン用クレデンシャルを発行する。
 * - @shop.local: 一時パスワードを設定（従来どおり）
 * - 本番メール: パスワードは変更せず magic link の token_hash を返す
 */
export async function issueSignInCredentials(
  supabase: SupabaseAdmin,
  authUserId: string,
  email: string,
): Promise<AuthUserInfo> {
  if (isShopLocalEmail(email)) {
    const tempPassword = crypto.randomUUID();
    const { error: updatePasswordError } = await supabase.auth.admin.updateUserById(authUserId, {
      password: tempPassword,
    });
    if (updatePasswordError) {
      console.error("[auth-credentials] Password reset failed:", updatePasswordError);
      throw updatePasswordError;
    }
    return {
      auth_user_id: authUserId,
      email,
      temp_password: tempPassword,
      auth_method: "password",
    };
  }

  const { data, error } = await supabase.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) {
    console.error("[auth-credentials] generateLink failed:", error?.message ?? "no hashed_token");
    throw error ?? new Error("generateLink failed");
  }

  return {
    auth_user_id: authUserId,
    email,
    token_hash: tokenHash,
    auth_method: "otp",
  };
}
