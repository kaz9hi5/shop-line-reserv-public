import { corsHeaders } from "../_shared/cors.ts";
import { issueSignInCredentials } from "../_shared/admin/auth-credentials.ts";
import { verifyAdminInviteToken } from "../_shared/adminInviteToken.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/**
 * 店外 LIFF: id_token を LINE で検証し、admin_line_auth_links に紐づく管理ユーザー用の
 * 一時パスワードで Supabase Auth へのサインインに使えるクレデンシャルを返す（anon 呼び出し可）。
 * 任意の invite がある場合は検証後に admin_line_auth_links を自動登録してから処理する。
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "Method not allowed" }), {
      status: 200,
      headers: { ...corsHeaders, "content-type": "application/json" },
    });
  }
  try {
    const body = (await req.json().catch(() => ({}))) as { id_token?: string; invite?: string };
    const idToken = String(body?.id_token ?? "");
    const inviteRaw = body?.invite != null ? String(body.invite).trim() : "";
    console.log("[admin-line-login] request:", {
      has_id_token: idToken.length > 0,
      has_invite: inviteRaw.length > 0,
    });
    if (!idToken) {
      console.log("[admin-line-login] reject: id_token is required");
      return new Response(JSON.stringify({ ok: false, error: "id_token is required" }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }
    const clientId = Deno.env.get("LINE_CHANNEL_ID");
    if (!clientId) {
      console.error("admin-line-login: LINE_CHANNEL_ID is not set");
      return new Response(JSON.stringify({ ok: false, error: "server_misconfigured" }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }
    const inviteSecret = Deno.env.get("ADMIN_LINE_INVITE_SECRET");
    if (inviteRaw && !inviteSecret) {
      console.error("admin-line-login: ADMIN_LINE_INVITE_SECRET is not set but invite was sent");
      return new Response(JSON.stringify({ ok: false, error: "server_misconfigured" }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }
    const verifyRes = await fetch("https://api.line.me/oauth2/v2.1/verify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ id_token: idToken, client_id: clientId }),
    });
    const verifyJson = (await verifyRes.json()) as Record<string, unknown>;
    if (!verifyRes.ok) {
      console.log("[admin-line-login] reject: line_verify_failed", verifyJson);
      return new Response(
        JSON.stringify({ ok: false, error: "line_verify_failed", details: verifyJson }),
        { status: 200, headers: { ...corsHeaders, "content-type": "application/json" } },
      );
    }
    const lineUserId = String(verifyJson.sub ?? "");
    if (!lineUserId) {
      return new Response(JSON.stringify({ ok: false, error: "no_sub" }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) {
      return new Response(JSON.stringify({ ok: false, error: "server_misconfigured" }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }
    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: linkRow, error: linkSelectErr } = await supabase
      .from("admin_line_auth_links")
      .select("auth_user_id")
      .eq("line_user_id", lineUserId)
      .maybeSingle();
    if (linkSelectErr) {
      console.error("admin_line_auth_links select:", linkSelectErr);
      return new Response(JSON.stringify({ ok: false, error: "db_error" }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }

    let authUserId: string | null = null;

    if (inviteRaw) {
      const pl = await verifyAdminInviteToken(inviteSecret!, inviteRaw);
      if (!pl) {
        console.log("[admin-line-login] reject: invite_invalid");
        return new Response(JSON.stringify({ ok: false, error: "invite_invalid" }), {
          status: 200,
          headers: { ...corsHeaders, "content-type": "application/json" },
        });
      }
      const { data: eligible, error: elErr } = await supabase
        .from("admin_shop_users")
        .select("user_id")
        .eq("user_id", pl.auth_user_id)
        .eq("shop_id", pl.shop_id)
        .eq("is_active", true)
        .eq("outside_login_enabled", true)
        .maybeSingle();
      if (elErr || !eligible) {
        console.log("[admin-line-login] reject: invite_target_not_eligible", elErr?.message ?? null);
        return new Response(JSON.stringify({ ok: false, error: "invite_target_not_eligible" }), {
          status: 200,
          headers: { ...corsHeaders, "content-type": "application/json" },
        });
      }
      if (linkRow?.auth_user_id && linkRow.auth_user_id !== pl.auth_user_id) {
        return new Response(JSON.stringify({ ok: false, error: "invite_line_conflict" }), {
          status: 200,
          headers: { ...corsHeaders, "content-type": "application/json" },
        });
      }
      if (!linkRow?.auth_user_id) {
        const { error: insErr } = await supabase.from("admin_line_auth_links").upsert(
          {
            line_user_id: lineUserId,
            auth_user_id: pl.auth_user_id,
          },
          { onConflict: "line_user_id" },
        );
        if (insErr) {
          console.error("admin_line_auth_links upsert:", insErr);
          return new Response(JSON.stringify({ ok: false, error: "link_insert_failed" }), {
            status: 200,
            headers: { ...corsHeaders, "content-type": "application/json" },
          });
        }
      }
      authUserId = pl.auth_user_id;
    } else {
      if (!linkRow?.auth_user_id) {
        console.log("[admin-line-login] reject: not_linked (no invite)");
        return new Response(JSON.stringify({ ok: false, error: "not_linked" }), {
          status: 200,
          headers: { ...corsHeaders, "content-type": "application/json" },
        });
      }
      authUserId = linkRow.auth_user_id;
    }

    if (!authUserId) {
      return new Response(JSON.stringify({ ok: false, error: "no_auth_user" }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }

    const { data: userData, error: uErr } = await supabase.auth.admin.getUserById(authUserId);
    if (uErr || !userData?.user?.email) {
      console.log("[admin-line-login] reject: auth_user_missing", uErr?.message ?? null);
      return new Response(JSON.stringify({ ok: false, error: "auth_user_missing" }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }
    const credentials = await issueSignInCredentials(supabase, authUserId, userData.user.email);
    console.log("[admin-line-login] success:", {
      auth_user_id: authUserId,
      line_user_id: lineUserId,
      auth_method: credentials.auth_method,
    });
    return new Response(
      JSON.stringify({
        ok: true,
        email: credentials.email,
        temp_password: credentials.temp_password,
        token_hash: credentials.token_hash,
        auth_method: credentials.auth_method,
      }),
      { status: 200, headers: { ...corsHeaders, "content-type": "application/json" } },
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("generateLink") || msg.includes("Password")) {
      console.error("admin-line-login credentials:", e);
      return new Response(JSON.stringify({ ok: false, error: "password_update_failed" }), {
        status: 200,
        headers: { ...corsHeaders, "content-type": "application/json" },
      });
    }
    console.error("admin-line-login", e);
    return new Response(JSON.stringify({ ok: false, error: "unexpected" }), {
      status: 200,
      headers: { ...corsHeaders, "content-type": "application/json" },
    });
  }
});
