import {
  ADMIN_ERROR_EDGE_FORBIDDEN,
  ADMIN_ERROR_EDGE_NON_2XX,
  ADMIN_ERROR_EDGE_UNAVAILABLE,
  ADMIN_ERROR_EDGE_UNREACHABLE,
  ADMIN_WARNING_EDGE_RATE_LIMITED,
  adminErrorMessage
} from "./admin-errors";
import { getClientIpForProxy } from "./client-ip-for-proxy";
import { getEffectiveShopIdForProxy } from "./client-current-shop-for-proxy";
import { generateDeviceFingerprint } from "./device-fingerprint";
import { supabase } from "./supabase";

type DbOperation = "select" | "insert" | "update" | "delete" | "rpc";

type DbProxyRequest = {
  operation: DbOperation;
  table?: string;
  function_name?: string;
  conditions?: {
    select?: string;
    where?: Record<string, any>;
    order?: { column: string; ascending: boolean };
    limit?: number;
  };
  data?: Record<string, any>;
  updates?: Record<string, any>;
  rpc_params?: Record<string, any>;
};

type DbProxyResponse<T = any> = {
  ok: boolean;
  data?: T;
  error?: string;
  /** デバッグ用: invoke 失敗時の詳細（status, context など） */
  errorDetail?: string;
  role?: "manager" | "staff" | "unauthorized";
  auth_user_info?: {
    auth_user_id: string;
    email: string;
    temp_password: string;
  };
};

function extractFunctionsInvokeHttpStatus(
  error: unknown,
  errorDetail?: string
): number | undefined {
  const e = error as { context?: { status?: number }; status?: number };
  if (typeof e?.context?.status === "number") return e.context.status;
  if (typeof e?.status === "number") return e.status;
  const m = (errorDetail ?? "").match(/status=(\d{3})/);
  if (m) return parseInt(m[1], 10);
  return undefined;
}

/**
 * supabase.functions.invoke が失敗したとき、英語の汎用メッセージをユーザー向け日本語に寄せる
 */
function humanizeFunctionsInvokeError(rawMessage: string, httpStatus?: number): string {
  if (httpStatus === 503 || httpStatus === 502 || httpStatus === 504) {
    return adminErrorMessage(ADMIN_ERROR_EDGE_UNAVAILABLE) ?? rawMessage;
  }
  if (httpStatus === 429) {
    return adminErrorMessage(ADMIN_WARNING_EDGE_RATE_LIMITED) ?? rawMessage;
  }
  if (httpStatus === 401 || httpStatus === 403) {
    return adminErrorMessage(ADMIN_ERROR_EDGE_FORBIDDEN) ?? rawMessage;
  }
  if (rawMessage.includes("Failed to send a request to the Edge Function")) {
    return adminErrorMessage(ADMIN_ERROR_EDGE_UNREACHABLE) ?? rawMessage;
  }
  if (
    rawMessage === "Edge Function returned a non-2xx status code" ||
    rawMessage.startsWith("Edge Function returned a non-2xx")
  ) {
    return (
      adminErrorMessage(
        ADMIN_ERROR_EDGE_NON_2XX,
        httpStatus != null ? { status: httpStatus } : undefined
      ) ?? rawMessage
    );
  }
  return rawMessage;
}

/**
 * Call admin-db-proxy Edge Function to execute database operations
 * This function handles device fingerprinting and role-based access control
 */
export async function callAdminDbProxy<T = any>(request: DbProxyRequest): Promise<DbProxyResponse<T>> {
  try {
    // Get current session token for Authorization header
    // Only include Authorization header if session is valid and not expired
    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    const headers: Record<string, string> = {};
    
    // Check if session is valid (exists, has access_token, and not expired)
    if (session?.access_token && session.expires_at) {
      const expiresAt = session.expires_at * 1000; // Convert to milliseconds
      const now = Date.now();
      const isValidSession = expiresAt > now;
      
      if (isValidSession) {
        headers["Authorization"] = `Bearer ${session.access_token}`;
      }
    }
    
    // Send client IP so Edge Function can match allowlist when behind Docker/proxy (connection IP ≠ real IP)
    const clientIp = getClientIpForProxy();
    if (clientIp) {
      headers["X-Client-IP"] = clientIp;
    }
    headers["X-Current-Shop-Id"] = getEffectiveShopIdForProxy();
    // is_admin_ip_allowed と同一のフィンガープリント（Edge が staff_id null 時に DB と同期するため）
    if (typeof window !== "undefined") {
      headers["X-Device-Fingerprint"] = generateDeviceFingerprint();
    }

    const { data, error } = await supabase.functions.invoke("admin-db-proxy", {
      body: request,
      headers
    });

    // If there's an error from the invoke call itself (network error, etc.)
    if (error) {
      // 403 ゲート初回など「想定内の失敗」が多いため error ではなく debug（コンソールを汚さない）
      console.debug("[callAdminDbProxy] Invoke error:", error);
      // Try to get error message from data if available (403 errors may have data with error message)
      let errorMessage = error.message || "Failed to call admin-db-proxy";
      if (data && typeof data === 'object' && 'error' in data) {
        errorMessage = (data as any).error || errorMessage;
      }
      // Try to parse error message from error context
      try {
        if (error.context && error.context.body) {
          const errorBody = typeof error.context.body === 'string' ? JSON.parse(error.context.body) : error.context.body;
          if (errorBody.error) {
            errorMessage = errorBody.error;
          }
        }
      } catch (e) {
        // Ignore parsing errors
      }
      // デバッグ用: context / その他のプロパティを収集
      let errorDetail: string | undefined;
      try {
        const errAny = error as { context?: { status?: number; statusText?: string; body?: unknown }; status?: number; statusText?: string };
        const ctx = errAny.context;
        if (ctx) {
          const parts: string[] = [];
          if (ctx.status != null) parts.push(`status=${ctx.status}`);
          if (ctx.statusText) parts.push(`statusText=${ctx.statusText}`);
          if (ctx.body != null) parts.push(`body=${JSON.stringify(ctx.body).slice(0, 300)}`);
          if (parts.length > 0) errorDetail = parts.join(", ");
        }
        // context がなくても status 等が直接ついている場合
        if (!errorDetail && (errAny.status != null || errAny.statusText)) {
          errorDetail = [errAny.status != null && `status=${errAny.status}`, errAny.statusText].filter(Boolean).join(", ");
        }
        // cause がある場合（ネットワークエラー等）
        const cause = (error as { cause?: unknown }).cause;
        if (!errorDetail && cause) {
          errorDetail = `cause=${cause instanceof Error ? cause.message : String(cause)}`;
        }
      } catch (_e) {
        // ignore
      }
      const httpStatus = extractFunctionsInvokeHttpStatus(error, errorDetail);
      const looksGenericClientMessage =
        errorMessage.includes("Edge Function returned a non-2xx") ||
        errorMessage.includes("Failed to send a request to the Edge Function") ||
        errorMessage === "Failed to call admin-db-proxy";
      const isGenericInvokeFailure =
        looksGenericClientMessage ||
        (httpStatus != null && httpStatus >= 500) ||
        httpStatus === 429 ||
        ((httpStatus === 401 || httpStatus === 403) && looksGenericClientMessage);
      if (isGenericInvokeFailure) {
        errorMessage = humanizeFunctionsInvokeError(errorMessage, httpStatus);
      }
      return {
        ok: false,
        error: errorMessage,
        errorDetail,
        role: (data && typeof data === 'object' && 'role' in data) ? (data as any).role : "unauthorized"
      };
    }

    // Check if the response indicates an error (even if HTTP status was 2xx)
    if (data && typeof data === 'object' && 'ok' in data && !data.ok) {
      console.error("[callAdminDbProxy] Response indicates error:", data);
      return {
        ok: false,
        error: data.error || "Edge Function returned an error",
        role: data.role || "unauthorized"
      };
    }

    return data as DbProxyResponse<T>;
  } catch (e) {
    console.error("[callAdminDbProxy] Exception:", e);
    return {
      ok: false,
      error: e instanceof Error ? e.message : "Unknown error occurred",
      role: "unauthorized"
    };
  }
}

/**
 * Select data from a table
 */
export async function selectFromTable<T = any>(
  table: string,
  options?: {
    select?: string;
    where?: Record<string, any>;
    order?: { column: string; ascending: boolean };
    limit?: number;
  }
): Promise<T[]> {
  // Convert options to conditions for the API
  const conditions = options ? {
    select: options.select,
    where: options.where,
    order: options.order,
    limit: options.limit
  } : undefined;
  
  const response = await callAdminDbProxy<T[]>({
    operation: "select",
    table,
    conditions
  });

  if (!response.ok || !response.data) {
    throw new Error(response.error || "Failed to select data");
  }

  return response.data;
}

/**
 * Insert data into a table
 */
export async function insertIntoTable<T = any>(
  table: string,
  data: Record<string, any>
): Promise<T> {
  const response = await callAdminDbProxy<T>({
    operation: "insert",
    table,
    data
  });

  if (!response.ok || !response.data) {
    console.error("[insertIntoTable] Error response:", response);
    throw new Error(response.error || "Failed to insert data");
  }

  // If array is returned, return first item
  if (Array.isArray(response.data)) {
    return response.data[0];
  }

  return response.data;
}

/**
 * Update data in a table
 */
export async function updateTable<T = any>(
  table: string,
  updates: Record<string, any>,
  where?: Record<string, any>
): Promise<T[]> {
  const response = await callAdminDbProxy<T[]>({
    operation: "update",
    table,
    updates,
    conditions: where ? { where } : undefined
  });

  if (!response.ok || !response.data) {
    throw new Error(response.error || "Failed to update data");
  }

  return response.data;
}

/**
 * Delete data from a table (logical delete)
 */
export async function deleteFromTable<T = any>(
  table: string,
  where: Record<string, any>
): Promise<T[]> {
  const response = await callAdminDbProxy<T[]>({
    operation: "delete",
    table,
    conditions: { where }
  });

  // For physical delete operations (business_days, business_hours_overrides),
  // if the record doesn't exist, it's treated as success (idempotent)
  // Edge Function should handle this, but we also handle it here for safety
  if (!response.ok) {
    // Check if error is about no rows being affected (idempotent operation)
    const errorMsg = response.error?.toLowerCase() || "";
    if (errorMsg.includes("no rows") || errorMsg.includes("not found") || errorMsg.includes("pgrst116")) {
      // No rows to delete is fine - treat as success
      return [];
    }
    throw new Error(response.error || "Failed to delete data");
  }

  return response.data || [];
}

/**
 * Call a PostgreSQL RPC function
 */
export async function callRpc<T = any>(
  functionName: string,
  params?: Record<string, any>
): Promise<T> {
  const response = await callAdminDbProxy<T>({
    operation: "rpc",
    function_name: functionName,
    rpc_params: params
  });

  if (!response.ok || response.data === undefined) {
    const baseError = response.error || "Failed to call RPC function";
    const detail = (response as { errorDetail?: string }).errorDetail;
    const fullError = detail ? `${baseError} [詳細: ${detail}]` : baseError;
    throw new Error(fullError);
  }

  return response.data;
}

/**
 * Get current user role from the proxy
 */
export async function getCurrentRole(): Promise<"manager" | "staff" | "unauthorized"> {
  const { getCurrentAdminRole } = await import("./admin-authorize");
  return getCurrentAdminRole();
}

/**
 * Establish session for auth user (client-side sign-in)
 * This is called when auth_user_info is returned from Edge Function
 */
export { establishAuthSession, establishAuthSessionFromInfo } from "./admin-auth-session";
export type { AdminAuthUserInfo } from "./admin-auth-session";
