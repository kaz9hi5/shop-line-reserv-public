import { invokeAdminEdgeFunction } from "./admin-edge-invoke";

export type AdminAuthorizeMe = {
  role: "manager" | "staff" | "unauthorized";
  shop_id?: string;
  user_id?: string | null;
  is_ip_in_allowlist?: boolean;
};

export async function getCurrentAdminRole(): Promise<"manager" | "staff" | "unauthorized"> {
  const response = await invokeAdminEdgeFunction<AdminAuthorizeMe>("admin-authorize", {
    action: "me",
  });

  if (!response.ok) {
    return "unauthorized";
  }

  return response.role || "unauthorized";
}
