/** 接続元 IP（Edge が見るアドレス） */
export function getConnectionIp(req: Request): string {
  const forwardedFor = req.headers.get("x-forwarded-for");
  if (forwardedFor) {
    return forwardedFor.split(",")[0].trim();
  }
  const realIp = req.headers.get("x-real-ip");
  if (realIp) {
    return realIp;
  }
  return "unknown";
}

export function isPrivateOrLocalIp(ip: string): boolean {
  if (!ip || ip === "unknown") return true;
  if (ip.startsWith("127.")) return true;
  if (ip.startsWith("10.")) return true;
  if (ip.startsWith("192.168.")) return true;
  if (ip.startsWith("172.")) {
    const second = parseInt(ip.split(".")[1] ?? "0", 10);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

/**
 * allowlist 照合に使うクライアント IP。
 * Docker 等で connection IP が private のときは X-Client-IP を優先する。
 */
export function resolveClientIp(req: Request): { connectionIp: string; clientIp: string } {
  const connectionIp = getConnectionIp(req);
  const headerClientIp = req.headers.get("x-client-ip")?.trim() || null;
  const clientIp =
    isPrivateOrLocalIp(connectionIp) && headerClientIp ? headerClientIp : connectionIp;
  return { connectionIp, clientIp };
}
