import { bootstrapAdminSession } from "./admin-auth-bootstrap";
import type { AdminAuthUserInfo } from "./admin-auth-session";

/**
 * 許可 IP からの初回セッション起動（admin-auth-bootstrap 専用 API）
 */
export async function checkAndGetAuthUserInfo(): Promise<{
  auth_user_info?: AdminAuthUserInfo;
  role?: "manager" | "staff" | "unauthorized";
}> {
  const result = await bootstrapAdminSession();
  return {
    auth_user_info: result.auth_user_info,
    role: result.role,
  };
}
