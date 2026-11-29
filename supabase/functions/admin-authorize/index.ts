import { applyOffNetworkRolePolicy, resolveAdminAuthContext } from "../_shared/admin/authorize.ts";
import { resolveClientIp } from "../_shared/admin/client-ip.ts";
import { jsonResponse, methodNotAllowed, optionsResponse } from "../_shared/admin/responses.ts";
import { createServiceSupabase } from "../_shared/admin/supabase-client.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();
  if (req.method !== "POST") return methodNotAllowed();

  try {
    const supabase = createServiceSupabase();
    const { connectionIp, clientIp } = resolveClientIp(req);

    console.log("[admin-authorize] me:", JSON.stringify({ clientIp }));

    const auth = await resolveAdminAuthContext(supabase, req, clientIp, connectionIp);
    const role = applyOffNetworkRolePolicy(auth);

    return jsonResponse({
      ok: true,
      role,
      shop_id: auth.effectiveShopId,
      user_id: auth.jwtUserId,
      is_ip_in_allowlist: auth.isIpInAllowlist,
      outside_login_enabled: auth.outsideLoginEnabled,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown error";
    console.error("[admin-authorize] Error:", message);
    return jsonResponse({ ok: false, error: message, role: "unauthorized" }, 500);
  }
});
