const encoder = new TextEncoder();

export function base64UrlEncode(bytes: Uint8Array): string {
  let bin = "";
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hmacSha256(secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return new Uint8Array(sig);
}

export type AdminInvitePayload = {
  auth_user_id: string;
  shop_id: string;
  exp: number;
};

export async function signAdminInviteToken(secret: string, payload: AdminInvitePayload): Promise<string> {
  const payloadJson = JSON.stringify(payload);
  const sig = await hmacSha256(secret, payloadJson);
  return `${base64UrlEncode(encoder.encode(payloadJson))}.${base64UrlEncode(sig)}`;
}

export async function verifyAdminInviteToken(
  secret: string,
  token: string,
): Promise<AdminInvitePayload | null> {
  const trimmed = token.trim();
  const parts = trimmed.split(".");
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  try {
    const payloadBytes = base64UrlDecode(payloadB64);
    const payloadJson = new TextDecoder().decode(payloadBytes);
    const sigActual = base64UrlDecode(sigB64);
    const sigExpected = await hmacSha256(secret, payloadJson);
    if (!timingSafeEqual(sigActual, sigExpected)) return null;
    const payload = JSON.parse(payloadJson) as {
      auth_user_id?: unknown;
      shop_id?: unknown;
      exp?: unknown;
    };
    if (
      typeof payload.auth_user_id !== "string" ||
      typeof payload.shop_id !== "string" ||
      typeof payload.exp !== "number"
    ) {
      return null;
    }
    if (payload.exp * 1000 < Date.now()) return null;
    return {
      auth_user_id: payload.auth_user_id,
      shop_id: payload.shop_id,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}
