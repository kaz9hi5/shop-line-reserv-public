import { supabase } from "./supabase";

export type AdminAuthUserInfo = {
  auth_user_id: string;
  email: string;
  temp_password?: string;
  token_hash?: string;
  auth_method?: "password" | "otp";
};

/**
 * bootstrap / LINE ログイン共通: Edge から返った資格情報でセッションを確立する。
 */
export async function establishAuthSessionFromInfo(
  info: AdminAuthUserInfo,
): Promise<{ session: Awaited<ReturnType<typeof supabase.auth.getSession>>["data"]["session"]; error: Error | null }> {
  if (info.auth_method === "otp" && info.token_hash) {
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: info.token_hash,
      type: "email",
    });
    return { session: data?.session ?? null, error: error as Error | null };
  }

  if (!info.temp_password) {
    return { session: null, error: new Error("サインイン情報が不足しています。") };
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email: info.email,
    password: info.temp_password,
  });
  return { session: data?.session ?? null, error: error as Error | null };
}

export async function establishAuthSession(
  email: string,
  password: string,
): Promise<{ session: Awaited<ReturnType<typeof supabase.auth.getSession>>["data"]["session"]; error: Error | null }> {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  return { session: data?.session ?? null, error: error as Error | null };
}
