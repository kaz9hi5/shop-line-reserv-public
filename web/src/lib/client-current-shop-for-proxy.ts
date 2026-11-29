/**
 * 管理画面で選択中の店舗ID。admin-db-proxy へ `X-Current-Shop-Id` として送る。
 * 顧客向けページでは未設定のまま（プロキシ側は `default` として扱う想定）。
 */
let currentShopIdForProxy: string | null = null;

export function setCurrentShopIdForProxy(shopId: string | null): void {
  currentShopIdForProxy = shopId ? shopId.trim() || null : null;
}

export function getCurrentShopIdForProxy(): string | null {
  return currentShopIdForProxy;
}

export function getEffectiveShopIdForProxy(): string {
  return currentShopIdForProxy?.trim() || "default";
}
