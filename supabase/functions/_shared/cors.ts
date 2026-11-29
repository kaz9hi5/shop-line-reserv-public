export const corsHeaders: Record<string, string> = {
  "access-control-allow-origin": "*",
  // admin-db-proxy: ブラウザから X-Client-IP を付与（プロキシ背後で allowlist 照合するため）。プリフライトで許可が必要。
  "access-control-allow-headers":
    "authorization, x-client-info, apikey, content-type, x-client-ip, x-device-fingerprint, x-current-shop-id",
  "access-control-allow-methods": "POST, OPTIONS"
};


