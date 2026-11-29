/**
 * Client IP detected by the frontend (e.g. from ipify).
 * Set by AdminAccessContext when IP is detected; read by callAdminDbProxy to send X-Client-IP header.
 * Used so the Edge Function can match the allowlist when the request goes through Docker/proxy (connection IP ≠ real client IP).
 */
let clientIpForProxy: string | null = null;

export function setClientIpForProxy(ip: string | null): void {
  clientIpForProxy = ip ? ip.trim() || null : null;
}

export function getClientIpForProxy(): string | null {
  return clientIpForProxy;
}
