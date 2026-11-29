import { resolveClientIp } from "../_shared/admin/client-ip.ts";
import { handleGateAddAllowedIp } from "../_shared/admin/gate-add-ip.ts";
import { jsonResponse, methodNotAllowed, optionsResponse } from "../_shared/admin/responses.ts";
import { createServiceSupabase } from "../_shared/admin/supabase-client.ts";

type GateAction = "check-ip" | "flow-context" | "gate-add-ip";

type GateRequestBody = {
  action: GateAction;
  params?: Record<string, unknown>;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();
  if (req.method !== "POST") return methodNotAllowed();

  try {
    const body = (await req.json()) as GateRequestBody;
    const action = body.action;
    const params = body.params ?? {};
    const supabase = createServiceSupabase();
    const { clientIp } = resolveClientIp(req);

    console.log("[admin-access-gate] Request:", JSON.stringify({ action, clientIp }));

    if (action === "check-ip") {
      const deviceFingerprint = String(params.device_fingerprint ?? "").trim();
      const { data, error } = await supabase.rpc("is_admin_ip_allowed", {
        p_ip: String(params.ip ?? clientIp).trim() || clientIp,
        p_device_fingerprint: deviceFingerprint,
      });
      if (error) {
        return jsonResponse({ ok: false, error: error.message, role: "unauthorized" });
      }
      return jsonResponse({ ok: true, data, role: "unauthorized" });
    }

    if (action === "flow-context") {
      const { data, error } = await supabase.rpc("resolve_admin_access_flow_context", {
        p_ip: String(params.ip ?? clientIp).trim() || clientIp,
        p_device_id: params.device_id ?? null,
        p_user_id: params.user_id ?? null,
      });
      if (error) {
        return jsonResponse({ ok: false, error: error.message, role: "unauthorized" });
      }
      return jsonResponse({ ok: true, data, role: "unauthorized" });
    }

    if (action === "gate-add-ip") {
      const result = await handleGateAddAllowedIp(supabase, {
        p_ip: params.ip ?? clientIp,
        p_device_fingerprint: params.device_fingerprint ?? params.p_device_fingerprint,
        p_manager_name: params.manager_name ?? params.p_manager_name,
      });
      return jsonResponse({ ok: true, data: result, role: "unauthorized" });
    }

    return jsonResponse({ ok: false, error: `unknown action: ${action}` }, 400);
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown error";
    console.error("[admin-access-gate] Error:", message);
    return jsonResponse({ ok: false, error: message }, 500);
  }
});
