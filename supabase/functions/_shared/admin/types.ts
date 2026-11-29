export type AdminRole = "manager" | "staff" | "unauthorized";

export type AllowedIpRow = {
  ip: string;
  device_fingerprint: string | null;
  staff_id: string | null;
  auth_user_id: string | null;
};

export type AuthUserInfo = {
  auth_user_id: string;
  email: string;
  temp_password?: string;
  token_hash?: string;
  auth_method?: "password" | "otp";
};
