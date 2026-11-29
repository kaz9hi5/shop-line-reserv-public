import { resolveAdminAuthContext } from "../_shared/admin/authorize.ts";
import { resolveClientIp } from "../_shared/admin/client-ip.ts";
import { jsonResponse, methodNotAllowed, optionsResponse } from "../_shared/admin/responses.ts";
import { createServiceSupabase } from "../_shared/admin/supabase-client.ts";

type BootstrapAction = "bootstrap" | "touch-trusted-device";

type BootstrapRequestBody = {
  action: BootstrapAction;
  params?: Record<string, unknown>;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();
  if (req.method !== "POST") return methodNotAllowed();

  try {
    const body = (await req.json()) as BootstrapRequestBody;
    const action = body.action;
    const params = body.params ?? {};
    const supabase = createServiceSupabase();
    const { connectionIp, clientIp } = resolveClientIp(req);

    console.log("[admin-auth-bootstrap] Request:", JSON.stringify({ action, clientIp }));

    if (action === "touch-trusted-device") {
      const authHdr = req.headers.get("authorization");
      if (!authHdr) {
        return jsonResponse({ ok: false, error: "Unauthorized", role: "unauthorized" }, 403);
      }
      const token = authHdr.replace(/^Bearer\s+/i, "");
      const { data: { user: touchUser }, error: touchUserErr } = await supabase.auth.getUser(token);
      if (touchUserErr || !touchUser?.id || String(params.user_id) !== touchUser.id) {
        return jsonResponse({ ok: false, error: "Unauthorized", role: "unauthorized" }, 403);
      }
      const { data, error } = await supabase.rpc("touch_trusted_device", {
        p_user_id: params.user_id,
        p_device_id: params.device_id,
        p_ip: params.ip ?? clientIp,
      });
      if (error) {
        return jsonResponse({ ok: false, error: error.message, role: "unauthorized" });
      }
      return jsonResponse({ ok: true, data, role: "unauthorized" });
    }

    if (action === "bootstrap") {
      const auth = await resolveAdminAuthContext(supabase, req, clientIp, connectionIp, {
        prepareAuthBootstrap: true,
      });

      if (!auth.allowedIp || auth.isUnauthorized) {
        return jsonResponse({
          ok: false,
          error: "許可された店内ネットワークからのアクセスが必要です。",
          role: auth.role,
        }, 403);
      }

      return jsonResponse({
        ok: true,
        role: auth.role,
        auth_user_info: auth.authUserInfo ?? undefined,
      });
    }

    return jsonResponse({ ok: false, error: `unknown action: ${action}` }, 400);
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown error";
    console.error("[admin-auth-bootstrap] Error:", message);
    return jsonResponse({ ok: false, error: message }, 500);
  }
});
