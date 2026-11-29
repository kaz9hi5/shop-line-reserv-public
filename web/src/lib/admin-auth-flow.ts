import { resolveAdminAccessFlowContextViaGate } from "@/lib/admin-access-gate";
import { touchTrustedDeviceViaBootstrap } from "@/lib/admin-auth-bootstrap";
import { selectFromTable } from "@/lib/admin-db-proxy";
import { supabase } from "@/lib/supabase";

export type AdminUserShop = {
  user_id: string;
  shop_id: string;
  role: "manager" | "staff";
  is_active: boolean;
  outside_login_enabled: boolean;
  staff_name?: string | null;
  staff_id?: string | null;
  auth_linked?: boolean;
};

export type AdminAccessFlowContext = {
  inside_ip: boolean;
  outside_ip: boolean;
  trusted_device: boolean;
  shops: Array<{ shop_id: string; role: "manager" | "staff" }>;
};

const CURRENT_SHOP_STORAGE_KEY = "admin_current_shop_id";
const DEVICE_ID_STORAGE_KEY = "admin_device_id";

function ensureDeviceId(): string {
  if (typeof window === "undefined") return "";
  const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
  if (existing) return existing;
  const generated = crypto.randomUUID();
  window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
  return generated;
}

export async function resolveAdminAccessFlowContext(ip: string): Promise<AdminAccessFlowContext> {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return resolveAdminAccessFlowContextViaGate(ip, ensureDeviceId(), user?.id ?? null);
}

/** 店長が当店舗の admin_shop_users 一覧を取得（招待発行 UI 用） */
export async function listShopAdminUsersForManager(): Promise<AdminUserShop[]> {
  const rows = await selectFromTable<AdminUserShop>("admin_shop_users", {
    select: "user_id, shop_id, role, is_active, outside_login_enabled",
    where: { is_active: true },
    order: { column: "role", ascending: true },
  });
  if (!rows?.length) return [];

  type StaffLinkRow = {
    id: string;
    name: string;
    auth_user_id: string | null;
    shop_id: string;
    role: "manager" | "staff";
  };
  const staffRows = await selectFromTable<StaffLinkRow>("staff", {
    select: "id, name, auth_user_id, shop_id, role",
    where: { deleted_at: null },
  });

  return rows.map((row) => {
    const linked = staffRows?.find(
      (s) => s.auth_user_id === row.user_id && s.shop_id === row.shop_id && s.role === row.role,
    );
    return {
      ...row,
      staff_name: linked?.name ?? null,
      staff_id: linked?.id ?? null,
      auth_linked: !!linked,
    };
  });
}

export async function listMyAdminShops(): Promise<AdminUserShop[]> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return [];
  }

  const rows = await selectFromTable<AdminUserShop>("admin_shop_users", {
    select: "user_id, shop_id, role, is_active, outside_login_enabled",
    where: { user_id: user.id, is_active: true },
    order: { column: "shop_id", ascending: true },
  });
  return rows ?? [];
}

export function getStoredCurrentShopId(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(CURRENT_SHOP_STORAGE_KEY);
}

export function setStoredCurrentShopId(shopId: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(CURRENT_SHOP_STORAGE_KEY, shopId);
}

/**
 * ログイン成功後に trusted_devices を更新（店内の既知端末扱いなど）。
 * `resolve_admin_access_flow_context` と同じ `device_id` を使う必要がある。
 */
export async function touchTrustedDeviceForCurrentUser(clientIp: string): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    throw new Error("未ログインのため信頼端末を更新できません。");
  }
  const ip = (clientIp || "").trim() || "0.0.0.0";
  await touchTrustedDeviceViaBootstrap({
    userId: user.id,
    deviceId: ensureDeviceId(),
    ip,
  });
}
