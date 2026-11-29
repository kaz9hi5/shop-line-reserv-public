import { syncAllowedIpForInviteTarget } from "../_shared/admin/sync-invite-ip.ts";
import {
  EDGE_ERROR_INVITE_IN_STORE_REQUIRED,
  EDGE_ERROR_INVITE_MANAGER_ONLY,
  EDGE_ERROR_INVITE_METHOD_NOT_ALLOWED,
  EDGE_ERROR_INVITE_SERVER_MISCONFIGURED,
  EDGE_ERROR_INVITE_SHOP_ID_REQUIRED,
  EDGE_ERROR_INVITE_TARGET_ID_REQUIRED,
  EDGE_ERROR_INVITE_TARGET_NOT_ELIGIBLE,
  EDGE_ERROR_INVITE_UNAUTHORIZED,
  EDGE_ERROR_INVITE_UNEXPECTED
} from "../_shared/error-codes.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { signAdminInviteToken } from "../_shared/adminInviteToken.ts";
import { resolveAdminAuthContext } from "../_shared/admin/authorize.ts";
import { resolveClientIp } from "../_shared/admin/client-ip.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/**
 * 店長のみ: 対象スタッフの LINE 初回紐付け用招待トークンを発行する。
 * Authorization: Bearer <Supabase JWT>、X-Current-Shop-Id 必須。
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: EDGE_ERROR_INVITE_METHOD_NOT_ALLOWED }), {
      status: 405,
      headers: { ...corsHeaders, "content-type": "application/json" },
    });
  }
  try {
    const secret = Deno.env.get("ADMIN_LINE_INVITE_SECRET");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!secret || !supabaseUrl || !anonKey || !serviceKey) {
      const missing = [
        !secret ? "ADMIN_LINE_INVITE_SECRET" : null,
        !supabaseUrl ? "SUPABASE_URL" : null,
        !anonKey ? "SUPABASE_ANON_KEY" : null,
        !serviceKey ? "SUPABASE_SERVICE_ROLE_KEY" : null,
      ].filter(Boolean);
      console.error("admin-invite-issue: missing secrets:", missing.join(", "));
      return new Response(JSON.stringify({ ok: false, error: EDGE_ERROR_INVITE_SERVER_MISCONFIGURED }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }
    const authHeader = req.headers.get("authorization");
    const token = authHeader?.replace(/^Bearer\s+/i, "").trim() ?? "";
    if (!token) {
      return new Response(JSON.stringify({ ok: false, error: EDGE_ERROR_INVITE_UNAUTHORIZED }), {
        status: 401,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }
    const shopId = req.headers.get("x-current-shop-id")?.trim() ?? "";
    if (!shopId) {
      return new Response(JSON.stringify({ ok: false, error: EDGE_ERROR_INVITE_SHOP_ID_REQUIRED }), {
        status: 400,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }
    const body = (await req.json().catch(() => ({}))) as { target_auth_user_id?: string };
    const targetAuthUserId = String(body?.target_auth_user_id ?? "").trim();
    if (!targetAuthUserId) {
      return new Response(JSON.stringify({ ok: false, error: EDGE_ERROR_INVITE_TARGET_ID_REQUIRED }), {
        status: 400,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }

    const supabaseUser = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userErr } = await supabaseUser.auth.getUser(token);
    if (userErr || !userData?.user?.id) {
      return new Response(JSON.stringify({ ok: false, error: EDGE_ERROR_INVITE_UNAUTHORIZED }), {
        status: 401,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }
    const callerId = userData.user.id;

    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { connectionIp, clientIp } = resolveClientIp(req);
    const auth = await resolveAdminAuthContext(supabase, req, clientIp, connectionIp);

    if (auth.jwtUserId !== callerId || !auth.isManager || auth.effectiveShopId !== shopId) {
      return new Response(JSON.stringify({ ok: false, error: EDGE_ERROR_INVITE_MANAGER_ONLY }), {
        status: 403,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }

    if (!auth.isIpInAllowlist) {
      return new Response(JSON.stringify({ ok: false, error: EDGE_ERROR_INVITE_IN_STORE_REQUIRED }), {
        status: 403,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }

    const { data: enabledRow, error: enableErr } = await supabase
      .from("admin_shop_users")
      .update({ outside_login_enabled: true })
      .eq("user_id", targetAuthUserId)
      .eq("shop_id", shopId)
      .eq("is_active", true)
      .select("user_id")
      .maybeSingle();
    if (enableErr || !enabledRow) {
      return new Response(JSON.stringify({ ok: false, error: EDGE_ERROR_INVITE_TARGET_NOT_ELIGIBLE }), {
        status: 400,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }

    await syncAllowedIpForInviteTarget(supabase, {
      clientIp,
      shopId,
      targetAuthUserId,
    });

    const defaultTtlSec = 60 * 60 * 24 * 3; // 3 days（再発行で延長できるため短め）
    const ttlSec = Math.min(
      Math.max(60, parseInt(Deno.env.get("ADMIN_LINE_INVITE_TTL_SEC") ?? String(defaultTtlSec), 10) || defaultTtlSec),
      60 * 60 * 24 * 30,
    );
    const exp = Math.floor(Date.now() / 1000) + ttlSec;
    const inviteToken = await signAdminInviteToken(secret, {
      auth_user_id: targetAuthUserId,
      shop_id: shopId,
      exp,
    });

    return new Response(
      JSON.stringify({
        ok: true,
        invite_token: inviteToken,
        expires_at: new Date(exp * 1000).toISOString(),
        expires_in_sec: ttlSec,
      }),
      { status: 200, headers: { ...corsHeaders, "content-type": "application/json" } },
    );
  } catch (e) {
    console.error("admin-invite-issue", e);
    return new Response(JSON.stringify({ ok: false, error: EDGE_ERROR_INVITE_UNEXPECTED }), {
      status: 200,
      headers: { ...corsHeaders, "content-type": "application/json" },
    });
  }
});
