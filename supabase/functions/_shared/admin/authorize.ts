import type { AllowedIpRow, AdminRole, AuthUserInfo } from "./types.ts";
import { prepareAuthUserInfoForAllowedIp } from "./auth-bootstrap.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SupabaseAdmin = any;

export type ResolveAuthContextOptions = {
  /** is_admin_ip_allowed RPC 等で upfront 取得をスキップ */
  skipAllowlistFetch?: boolean;
  /** 未ログイン時も auth_user_info を準備する */
  prepareAuthBootstrap?: boolean;
  includeDebugContext?: boolean;
  debugContext?: Record<string, unknown>;
};

export type ResolvedAdminAuth = {
  clientIp: string;
  connectionIp: string;
  role: AdminRole;
  isManager: boolean;
  isStaff: boolean;
  isUnauthorized: boolean;
  allowedIp: AllowedIpRow | null;
  /** admin_allowed_ips に clientIp が登録されているか */
  isIpInAllowlist: boolean;
  /** いずれかの所属で outside_login_enabled=true */
  outsideLoginEnabled: boolean;
  authUserInfo: AuthUserInfo | null;
  jwtUserId: string | null;
  effectiveShopId: string;
};

async function resolveOutsideLoginEnabled(
  supabase: SupabaseAdmin,
  jwtUserId: string | null,
): Promise<boolean> {
  if (!jwtUserId) return false;
  const { data, error } = await supabase
    .from("admin_shop_users")
    .select("outside_login_enabled")
    .eq("user_id", jwtUserId)
    .eq("is_active", true)
    .eq("outside_login_enabled", true)
    .limit(1);
  if (error) {
    console.error("[authorize] outside_login_enabled check failed:", error);
    return false;
  }
  return (data?.length ?? 0) > 0;
}

/** 店外 IP かつ outside_login 非対象の認可済みユーザーは unauthorized 扱い */
export function applyOffNetworkRolePolicy(auth: ResolvedAdminAuth): AdminRole {
  if (auth.isUnauthorized) return auth.role;
  if (auth.isIpInAllowlist || auth.outsideLoginEnabled) return auth.role;
  return "unauthorized";
}

/** 店内 IP または店外 LINE 許可ユーザーのみ CRUD 可。admin_allowed_ips は常に店内 IP 必須 */
export function assertAdminCrudNetworkAccess(
  auth: ResolvedAdminAuth,
  table?: string,
): void {
  if (auth.isUnauthorized) return;
  if (table === "admin_allowed_ips") {
    if (!auth.isIpInAllowlist) {
      throw new Error("Unauthorized");
    }
    return;
  }
  if (auth.isIpInAllowlist || auth.outsideLoginEnabled) return;
  throw new Error("Unauthorized: off-network access is not permitted");
}

async function fetchAllowedIp(
  supabase: SupabaseAdmin,
  clientIp: string,
): Promise<AllowedIpRow | null> {
  const { data: row, error: ipError } = await supabase
    .from("admin_allowed_ips")
    .select("ip, device_fingerprint, staff_id, auth_user_id")
    .eq("ip", clientIp)
    .maybeSingle();
  if (ipError) throw ipError;
  return row ?? null;
}

async function resolveRoleFromAllowedIp(
  supabase: SupabaseAdmin,
  req: Request,
  clientIp: string,
  allowedIp: AllowedIpRow,
): Promise<string | null> {
  if (allowedIp.staff_id) {
    const { data: staff, error: staffError } = await supabase
      .from("staff")
      .select("role")
      .eq("id", allowedIp.staff_id)
      .is("deleted_at", null)
      .maybeSingle();
    if (!staffError && staff?.role) return staff.role;
    return null;
  }

  if (!clientIp || clientIp === "unknown") return null;

  const headerFp = req.headers.get("x-device-fingerprint")?.trim() || "";
  const storedFp = allowedIp.device_fingerprint ? String(allowedIp.device_fingerprint).trim() : "";
  const fpForRpc = headerFp || storedFp;

  const { data: ipAllowedPayload, error: ipAllowedRpcError } = await supabase.rpc(
    "is_admin_ip_allowed",
    { p_ip: clientIp, p_device_fingerprint: fpForRpc },
  );
  if (ipAllowedRpcError) {
    console.error("[authorize] is_admin_ip_allowed failed:", ipAllowedRpcError);
    return null;
  }

  const raw = ipAllowedPayload as unknown;
  const payload =
    raw && typeof raw === "object" && !Array.isArray(raw) && "allowed" in raw
      ? (raw as { allowed?: boolean; role?: string | null })
      : null;

  if (payload?.allowed === true && payload.role) {
    const refreshed = await fetchAllowedIp(supabase, clientIp);
    if (refreshed) Object.assign(allowedIp, refreshed);
    return payload.role;
  }
  return null;
}

async function resolveRoleFromJwt(
  supabase: SupabaseAdmin,
  req: Request,
  debugContext?: Record<string, unknown>,
  includeDebugContext = false,
): Promise<string | null> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader) return null;

  try {
    const token = authHeader.replace(/^Bearer\s+/i, "");
    const { data: { user }, error: verifyError } = await supabase.auth.getUser(token);
    if (verifyError || !user?.id) return null;

    if (debugContext) debugContext.resolved_auth_user_id = user.id;

    const { data: ipByAuth, error: ipByAuthError } = await supabase
      .from("admin_allowed_ips")
      .select("staff_id")
      .eq("auth_user_id", user.id)
      .maybeSingle();

    if (!ipByAuthError && ipByAuth?.staff_id) {
      const { data: staffByAuth, error: staffByAuthError } = await supabase
        .from("staff")
        .select("role")
        .eq("id", ipByAuth.staff_id)
        .is("deleted_at", null)
        .maybeSingle();
      if (!staffByAuthError && staffByAuth?.role) {
        if (debugContext) {
          debugContext.role_resolution_source = "admin_allowed_ips.staff_id -> staff.role";
          debugContext.role_resolution_note = "resolved_from_ip_linked_staff";
        }
        return staffByAuth.role;
      }
    }

    const shopFromHeaderForStaff = req.headers.get("x-current-shop-id")?.trim() || null;
    const { data: staffByAuthUser, error: staffByAuthUserError } = await supabase
      .from("staff")
      .select("role, shop_id")
      .eq("auth_user_id", user.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: true })
      .limit(shopFromHeaderForStaff ? 10 : 1);

    if (!staffByAuthUserError && staffByAuthUser?.length) {
      const matched = shopFromHeaderForStaff
        ? staffByAuthUser.find((s: { shop_id: string }) => s.shop_id === shopFromHeaderForStaff)
        : staffByAuthUser[0];
      if (matched?.role) {
        if (debugContext) {
          debugContext.role_resolution_source = "staff.auth_user_id -> staff.role";
          debugContext.role_resolution_note = "resolved_from_staff_auth_link";
        }
        return matched.role;
      }
    }

    const shopFromHeader = shopFromHeaderForStaff;
    if (shopFromHeader) {
      const { data: vRow, error: vErr } = await supabase
        .from("admin_shop_users")
        .select("role")
        .eq("user_id", user.id)
        .eq("shop_id", shopFromHeader)
        .eq("is_active", true)
        .maybeSingle();
      if (includeDebugContext && debugContext) {
        debugContext.header_shop_query_error = vErr?.message ?? null;
      }
      if (!vErr && vRow?.role) {
        if (debugContext) {
          debugContext.role_resolution_source = "admin_shop_users header shop match";
          debugContext.role_resolution_note = "resolved_from_header_shop";
          debugContext.fallback_header_shop_match_found = true;
        }
        return vRow.role;
      }
    }

    const { data: vRows, error: v2Err } = await supabase
      .from("admin_shop_users")
      .select("role")
      .eq("user_id", user.id)
      .eq("is_active", true)
      .limit(1);

    if (debugContext) {
      debugContext.fallback_header_shop_match_found = false;
      debugContext.fallback_admin_shop_users_count = vRows?.length ?? 0;
      if (includeDebugContext) debugContext.fallback_active_query_error = v2Err?.message ?? null;
    }

    if (!v2Err && vRows?.[0]?.role) {
      if (debugContext) {
        debugContext.role_resolution_source = "admin_shop_users fallback first active";
        debugContext.role_resolution_note = "resolved_from_first_active_shop";
      }
      return vRows[0].role;
    }

    if (includeDebugContext && debugContext) {
      const { data: diagRows, error: diagErr } = await supabase
        .from("admin_shop_users")
        .select("shop_id, role, is_active")
        .eq("user_id", user.id)
        .limit(10);
      debugContext.admin_shop_users_diag_error = diagErr?.message ?? null;
      debugContext.admin_shop_users_diag_rows = diagRows ?? [];
    }
  } catch (fallbackErr) {
    console.log("[authorize] JWT fallback failed:", fallbackErr);
  }

  return null;
}

async function resolveJwtUserId(supabase: SupabaseAdmin, req: Request): Promise<string | null> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader) return null;
  try {
    const token = authHeader.replace(/^Bearer\s+/i, "");
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (!error && user?.id) return user.id;
  } catch {
    /* ignore */
  }
  return null;
}

async function resolveEffectiveShopId(
  supabase: SupabaseAdmin,
  req: Request,
  jwtUserId: string | null,
  isUnauthorized: boolean,
): Promise<string> {
  let effectiveShopId = "default";
  if (!jwtUserId || isUnauthorized) return effectiveShopId;

  const hs = req.headers.get("x-current-shop-id")?.trim();
  let scopedShopId: string | null = null;

  if (hs) {
    const { data: okShop, error: okErr } = await supabase
      .from("admin_shop_users")
      .select("shop_id")
      .eq("user_id", jwtUserId)
      .eq("shop_id", hs)
      .eq("is_active", true)
      .maybeSingle();
    if (!okErr && okShop?.shop_id) scopedShopId = okShop.shop_id;
  }

  if (!scopedShopId) {
    const { data: srows, error: sErr } = await supabase
      .from("admin_shop_users")
      .select("shop_id")
      .eq("user_id", jwtUserId)
      .eq("is_active", true)
      .limit(1);
    if (!sErr && srows?.[0]?.shop_id) scopedShopId = srows[0].shop_id;
  }

  if (scopedShopId) effectiveShopId = scopedShopId;
  return effectiveShopId;
}

function toAdminRole(role: string | null): AdminRole {
  if (role === "manager" || role === "staff") return role;
  return "unauthorized";
}

export async function resolveAdminAuthContext(
  supabase: SupabaseAdmin,
  req: Request,
  clientIp: string,
  connectionIp: string,
  options: ResolveAuthContextOptions = {},
): Promise<ResolvedAdminAuth> {
  const {
    skipAllowlistFetch = false,
    prepareAuthBootstrap = false,
    includeDebugContext = false,
    debugContext,
  } = options;

  let allowedIp: AllowedIpRow | null = null;
  if (!skipAllowlistFetch) {
    try {
      allowedIp = await fetchAllowedIp(supabase, clientIp);
    } catch (ipErr) {
      console.error("[authorize] Error checking allowed IP:", ipErr);
    }
  }

  console.log("[authorize] IP check result:", {
    clientIp,
    found: !!allowedIp,
    ip: allowedIp?.ip ?? null,
    staff_id: allowedIp?.staff_id ?? null,
    auth_user_id: allowedIp?.auth_user_id ?? null,
  });

  let role: string | null = null;
  if (allowedIp) {
    role = await resolveRoleFromAllowedIp(supabase, req, clientIp, allowedIp);
  }
  if (!role) {
    role = await resolveRoleFromJwt(supabase, req, debugContext, includeDebugContext);
  }

  const adminRole = toAdminRole(role);
  const isManager = adminRole === "manager";
  const isStaff = adminRole === "staff";
  const isUnauthorized = !isManager && !isStaff;

  console.log("[authorize] Role check:", {
    clientIp,
    role: adminRole,
    isManager,
    isStaff,
    isUnauthorized,
    allowedIp: allowedIp ? { ip: allowedIp.ip, staff_id: allowedIp.staff_id } : null,
  });

  let authUserInfo: AuthUserInfo | null = null;
  if (prepareAuthBootstrap && allowedIp?.staff_id) {
    authUserInfo = await prepareAuthUserInfoForAllowedIp(supabase, req, clientIp, allowedIp);
  }

  const jwtUserId = await resolveJwtUserId(supabase, req);
  if (jwtUserId && debugContext) debugContext.resolved_jwt_user_id = jwtUserId;

  const isIpInAllowlist = !!allowedIp;
  const outsideLoginEnabled = await resolveOutsideLoginEnabled(supabase, jwtUserId);

  const effectiveShopId = await resolveEffectiveShopId(supabase, req, jwtUserId, isUnauthorized);

  if (debugContext) {
    debugContext.resolved_role = adminRole;
    debugContext.outside_login_enabled = outsideLoginEnabled;
    debugContext.is_ip_in_allowlist = isIpInAllowlist;
  }

  console.log("[authorize] Network policy:", {
    clientIp,
    isIpInAllowlist,
    outsideLoginEnabled,
    role: adminRole,
  });

  return {
    clientIp,
    connectionIp,
    role: adminRole,
    isManager,
    isStaff,
    isUnauthorized,
    allowedIp,
    isIpInAllowlist,
    outsideLoginEnabled,
    authUserInfo,
    jwtUserId,
    effectiveShopId,
  };
}
