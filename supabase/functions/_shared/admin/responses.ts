import { corsHeaders } from "../cors.ts";

export function jsonResponse(
  body: unknown,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "content-type": "application/json" },
  });
}

export function optionsResponse(): Response {
  return new Response("ok", { headers: corsHeaders });
}

export function methodNotAllowed(): Response {
  return jsonResponse({ ok: false, error: "method not allowed" }, 405);
}
