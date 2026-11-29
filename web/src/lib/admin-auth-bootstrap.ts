import { invokeAdminEdgeFunction } from "./admin-edge-invoke";

export type AdminBootstrapResult = {
  role: "manager" | "staff" | "unauthorized";
  auth_user_info?: import("./admin-auth-session").AdminAuthUserInfo;
};

export async function bootstrapAdminSession(): Promise<AdminBootstrapResult> {
  const response = await invokeAdminEdgeFunction("admin-auth-bootstrap", {
    action: "bootstrap",
  });

  if (!response.ok) {
    throw new Error(response.error || "セッションの起動に失敗しました。");
  }

  return {
    role: response.role || "unauthorized",
    auth_user_info: response.auth_user_info,
  };
}

export async function touchTrustedDeviceViaBootstrap(params: {
  userId: string;
  deviceId: string;
  ip: string;
}): Promise<void> {
  const response = await invokeAdminEdgeFunction("admin-auth-bootstrap", {
    action: "touch-trusted-device",
    params: {
      user_id: params.userId,
      device_id: params.deviceId,
      ip: params.ip,
    },
  });

  if (!response.ok) {
    throw new Error(response.error || "信頼端末の更新に失敗しました。");
  }
}
