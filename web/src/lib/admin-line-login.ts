import { supabase } from "./supabase";
import type { AdminAuthUserInfo } from "./admin-auth-session";

export type AdminLineLoginCredentials = AdminAuthUserInfo;

/**
 * LINE の id_token（LIFF）を検証し、管理用 Supabase ユーザーのサインイン情報を取得する。
 */
export async function fetchAdminCredentialsFromLineIdToken(
  idToken: string,
  invite?: string | null
): Promise<AdminLineLoginCredentials> {
  const body: { id_token: string; invite?: string } = { id_token: idToken };
  const trimmed = invite?.trim();
  if (trimmed) body.invite = trimmed;

  const { data, error } = await supabase.functions.invoke<{
    ok?: boolean;
    email?: string;
    temp_password?: string;
    token_hash?: string;
    auth_method?: "password" | "otp";
    error?: string;
  }>("admin-line-login", { body });
  if (error) {
    const msg = error.message || "";
    if (msg === "Load failed" || msg.toLowerCase().includes("failed to fetch")) {
      throw new Error(
        "admin-line-login に接続できませんでした。Edge Function のデプロイとネットワーク接続を確認してください。"
      );
    }
    throw new Error(msg);
  }
  if (data && typeof data === "object" && "ok" in data && !data.ok) {
    const code = (data as { error?: string }).error;
    if (code === "not_linked") {
      throw new Error(
        "LINE アカウントと管理ユーザーが紐付いていません。店長から送られた招待リンクを LINE アプリ内で開き直してください。"
      );
    }
    if (code === "invite_invalid") {
      throw new Error(
        "招待リンクが無効または期限切れです。ADMIN_LINE_INVITE_SECRET 変更後は店長に再発行を依頼してください。"
      );
    }
    if (code === "invite_target_not_eligible") {
      throw new Error(
        "店外ログインの設定が完了していません（outside_login_enabled）。店長が招待を再発行しているか確認してください。"
      );
    }
    if (code === "invite_line_conflict") {
      throw new Error(
        "この LINE アカウントは別の管理ユーザーに既に紐付いています。店長に確認してください。"
      );
    }
    if (code === "line_verify_failed") {
      throw new Error(
        "LINE トークンの検証に失敗しました。Supabase Secrets の LINE_CHANNEL_ID が LINE Login チャネル ID（数値）になっているか確認してください。"
      );
    }
    if (code === "server_misconfigured") {
      throw new Error(
        "サーバー設定が不完全です（LINE_CHANNEL_ID / ADMIN_LINE_INVITE_SECRET）。システム管理者に連絡してください。"
      );
    }
    if (code === "db_error" || code === "link_insert_failed") {
      throw new Error("LINE 紐付けの保存に失敗しました。店長に連絡してください。");
    }
    if (code === "auth_user_missing") {
      throw new Error(
        "管理ユーザーの Auth アカウントが見つかりません。admin_shop_users の user_id が Supabase Auth に存在するか店長に確認してください。"
      );
    }
    if (code === "password_update_failed") {
      throw new Error("ログイン用パスワードの更新に失敗しました。しばらく待ってから再度お試しください。");
    }
    if (code === "no_sub" || code === "no_auth_user") {
      throw new Error("LINE ユーザー情報を取得できませんでした。再度お試しください。");
    }
    if (code === "unexpected") {
      throw new Error("サーバーで予期しないエラーが発生しました。しばらく待ってから再度お試しください。");
    }
    throw new Error(`LINE ログインに失敗しました（${code ?? "unknown"}）。`);
  }
  const email = data?.email;
  const authMethod = data?.auth_method ?? (data?.token_hash ? "otp" : "password");
  if (!email) {
    throw new Error("LINE ログインに失敗しました（無効な応答）。");
  }
  if (authMethod === "otp") {
    if (!data?.token_hash) {
      throw new Error("LINE ログインに失敗しました（無効な応答）。");
    }
    return {
      auth_user_id: "",
      email,
      token_hash: data.token_hash,
      auth_method: "otp",
    };
  }
  if (!data?.temp_password) {
    throw new Error("LINE ログインに失敗しました（無効な応答）。");
  }
  return {
    auth_user_id: "",
    email,
    temp_password: data.temp_password,
    auth_method: "password",
  };
}
