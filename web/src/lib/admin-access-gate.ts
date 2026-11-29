import { adminErrorMessage } from "./admin-errors";
import { logAppCode } from "./customer-errors";
import { EDGE_ERROR_GATE_UNKNOWN } from "./edge-errors";
import { invokeAdminEdgeFunction } from "./admin-edge-invoke";
import type { AdminAccessFlowContext } from "./admin-auth-flow";

export async function checkAdminIpAllowed(ip: string, deviceFingerprint: string): Promise<boolean> {
  const response = await invokeAdminEdgeFunction<unknown>("admin-access-gate", {
    action: "check-ip",
    params: { ip, device_fingerprint: deviceFingerprint },
  });

  if (!response.ok || response.data === undefined) return false;

  const result = response.data;
  if (result === true) return true;
  if (typeof result === "object" && result !== null && "allowed" in result) {
    return (result as { allowed?: boolean }).allowed === true;
  }
  return false;
}

export async function resolveAdminAccessFlowContextViaGate(
  ip: string,
  deviceId: string,
  userId: string | null,
): Promise<AdminAccessFlowContext> {
  const response = await invokeAdminEdgeFunction<AdminAccessFlowContext>("admin-access-gate", {
    action: "flow-context",
    params: { ip, device_id: deviceId, user_id: userId },
  });

  if (!response.ok || !response.data) {
    throw new Error(response.error || "接続先の判定に失敗しました。");
  }
  return response.data;
}

export async function gateAddAllowedIpViaGate(params: {
  ip: string;
  managerName: string;
  deviceFingerprint: string;
}): Promise<boolean> {
  const normalizedManagerName = params.managerName
    .normalize("NFKC")
    .replace(/\u3000/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const response = await invokeAdminEdgeFunction<{ success?: boolean; error?: string }>(
    "admin-access-gate",
    {
      action: "gate-add-ip",
      params: {
        ip: params.ip,
        manager_name: normalizedManagerName,
        device_fingerprint: params.deviceFingerprint,
      },
    },
  );

  if (!response.ok) {
    throw new Error(messageForGate(response.error) || "gate_add_allowed_ip failed");
  }

  const raw = response.data;
  if (raw?.success === true) return true;
  if (raw?.error) throw new Error(messageForGate(raw.error) || "gate_add_allowed_ip が失敗しました。");
  throw new Error("gate_add_allowed_ip が失敗しました。");
}

function messageForGate(code: string | undefined): string {
  if (!code) return "";
  const message = adminErrorMessage(code);
  if (message) return message;
  if (/^[A-Z0-9_]+$/.test(code)) {
    logAppCode(code);
    return adminErrorMessage(EDGE_ERROR_GATE_UNKNOWN) ?? "";
  }
  return code;
}
