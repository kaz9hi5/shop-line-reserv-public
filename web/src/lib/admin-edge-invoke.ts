import { getClientIpForProxy } from "./client-ip-for-proxy";
import { getEffectiveShopIdForProxy } from "./client-current-shop-for-proxy";
import { generateDeviceFingerprint } from "./device-fingerprint";
import { supabase } from "./supabase";

export type AdminEdgeResponse<T = unknown> = {
  ok: boolean;
  data?: T;
  error?: string;
  role?: "manager" | "staff" | "unauthorized";
  auth_user_info?: {
    auth_user_id: string;
    email: string;
    temp_password: string;
  };
  shop_id?: string;
  user_id?: string | null;
  is_ip_in_allowlist?: boolean;
};

async function buildAdminEdgeHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  const { data: { session } } = await supabase.auth.getSession();

  if (session?.access_token && session.expires_at) {
    const expiresAt = session.expires_at * 1000;
    if (expiresAt > Date.now()) {
      headers.Authorization = `Bearer ${session.access_token}`;
    }
  }

  const clientIp = getClientIpForProxy();
  if (clientIp) headers["X-Client-IP"] = clientIp;
  headers["X-Current-Shop-Id"] = getEffectiveShopIdForProxy();
  if (typeof window !== "undefined") {
    headers["X-Device-Fingerprint"] = generateDeviceFingerprint();
  }
  return headers;
}

export async function invokeAdminEdgeFunction<T = unknown>(
  functionName: string,
  body: Record<string, unknown>,
): Promise<AdminEdgeResponse<T>> {
  const headers = await buildAdminEdgeHeaders();
  const { data, error } = await supabase.functions.invoke<AdminEdgeResponse<T>>(functionName, {
    body,
    headers,
  });

  if (error) {
    let errorMessage = error.message || `Failed to call ${functionName}`;
    if (data && typeof data === "object" && "error" in data) {
      errorMessage = String((data as { error?: string }).error ?? errorMessage);
    }
    return {
      ok: false,
      error: errorMessage,
      role: (data && typeof data === "object" && "role" in data)
        ? (data as AdminEdgeResponse<T>).role
        : "unauthorized",
    };
  }

  if (data && typeof data === "object" && "ok" in data && !data.ok) {
    return {
      ok: false,
      error: (data as AdminEdgeResponse<T>).error || "Edge Function returned an error",
      role: (data as AdminEdgeResponse<T>).role || "unauthorized",
    };
  }

  return (data ?? { ok: false, error: "empty response" }) as AdminEdgeResponse<T>;
}
