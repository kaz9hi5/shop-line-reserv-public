import { issueSignInCredentials, isShopLocalEmail } from "./auth-credentials.ts";
import type { AllowedIpRow, AuthUserInfo } from "./types.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SupabaseAdmin = any;

type StaffAuthRow = {
  id: string;
  auth_user_id: string | null;
  shop_id: string;
};

async function resolveAuthUserIdForAllowedIp(
  supabase: SupabaseAdmin,
  allowedIp: AllowedIpRow,
): Promise<string | null> {
  if (allowedIp.staff_id) {
    const { data: staff, error: staffError } = await supabase
      .from("staff")
      .select("id, auth_user_id, shop_id, role")
      .eq("id", allowedIp.staff_id)
      .is("deleted_at", null)
      .maybeSingle();

    if (!staffError && staff?.auth_user_id) {
      return staff.auth_user_id;
    }

    if (!staffError && staff && !staff.auth_user_id) {
      const linked = await tryLinkStaffFromAdminShopUsers(supabase, staff as StaffAuthRow & { role: string });
      if (linked) return linked;
    }
  }

  return allowedIp.auth_user_id;
}

async function tryLinkStaffFromAdminShopUsers(
  supabase: SupabaseAdmin,
  staff: StaffAuthRow & { role?: string },
): Promise<string | null> {
  const staffRole = staff.role ?? "manager";
  const { data: asu, error } = await supabase
    .from("admin_shop_users")
    .select("user_id")
    .eq("shop_id", staff.shop_id)
    .eq("role", staffRole)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();

  if (error || !asu?.user_id) return null;

  const { error: updateErr } = await supabase
    .from("staff")
    .update({ auth_user_id: asu.user_id })
    .eq("id", staff.id)
    .is("auth_user_id", null);

  if (updateErr) {
    console.error("[auth-bootstrap] staff auth_user_id sync failed:", updateErr);
    return null;
  }

  return asu.user_id;
}

export async function createAuthUserForStaff(
  supabase: SupabaseAdmin,
  staffId: string,
): Promise<AuthUserInfo | null> {
  try {
    const { data: staff, error: staffError } = await supabase
      .from("staff")
      .select("id, name, role, auth_user_id")
      .eq("id", staffId)
      .is("deleted_at", null)
      .maybeSingle();

    if (staffError || !staff) {
      console.error("[createAuthUserForStaff] Failed to get staff:", JSON.stringify(staffError));
      return null;
    }

    if (staff.auth_user_id) {
      const { data: authUserData, error: getUserError } = await supabase.auth.admin.getUserById(
        staff.auth_user_id,
      );
      if (getUserError || !authUserData?.user?.email) return null;
      return issueSignInCredentials(supabase, staff.auth_user_id, authUserData.user.email);
    }

    const baseEmail = `${staff.name.toLowerCase().replace(/[^a-z0-9]/g, ".")}@shop.local`;
    let email = baseEmail;
    let counter = 1;
    let emailAvailable = false;
    let attempts = 0;
    const maxAttempts = 10;

    while (!emailAvailable && attempts < maxAttempts) {
      const { data: usersList, error: listError } = await supabase.auth.admin.listUsers();
      if (listError) {
        emailAvailable = true;
        break;
      }
      const emailExists = usersList?.users?.some((user: { email?: string }) => user.email === email);
      if (!emailExists) {
        emailAvailable = true;
        break;
      }
      email = `${baseEmail.split("@")[0]}.${counter}@shop.local`;
      counter++;
      attempts++;
    }

    if (!emailAvailable) {
      console.error("[createAuthUserForStaff] Too many email conflicts");
      return null;
    }

    let tempPassword: string;
    try {
      tempPassword = crypto.randomUUID();
    } catch {
      tempPassword = `temp_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    }

    const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
      email,
      email_confirm: true,
      password: tempPassword,
      user_metadata: {
        staff_id: staff.id,
        staff_name: staff.name,
        staff_role: staff.role,
      },
    });

    if (authError || !authUser?.user?.id) {
      console.error("[createAuthUserForStaff] createUser failed:", JSON.stringify(authError));
      return null;
    }

    await supabase
      .from("staff")
      .update({ auth_user_id: authUser.user.id })
      .eq("id", staffId);

    return {
      auth_user_id: authUser.user.id,
      email,
      temp_password: tempPassword,
      auth_method: "password",
    };
  } catch (error) {
    console.error("[createAuthUserForStaff] Exception:", error);
    return null;
  }
}

function isAuthHeaderValidForUser(
  supabase: SupabaseAdmin,
  req: Request,
  expectedAuthUserId: string,
): Promise<boolean> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader) return Promise.resolve(false);
  const token = authHeader.replace(/^Bearer\s+/i, "");
  return supabase.auth.getUser(token).then(
    ({ data: { user }, error }: { data: { user: { id: string } | null }; error: { message: string } | null }) =>
      !error && user?.id === expectedAuthUserId,
    () => false,
  );
}

/**
 * 許可 IP + staff 紐付け済みのとき、未ログインならクライアント用資格情報を返す。
 * auth_user_id は staff.auth_user_id を優先（C-lite）。
 */
export async function prepareAuthUserInfoForAllowedIp(
  supabase: SupabaseAdmin,
  req: Request,
  clientIp: string,
  allowedIp: AllowedIpRow,
): Promise<AuthUserInfo | null> {
  if (!allowedIp.staff_id) return null;

  const resolvedAuthUserId = await resolveAuthUserIdForAllowedIp(supabase, allowedIp);

  console.log("[auth-bootstrap] Auth user check:", {
    hasAllowedIp: true,
    auth_user_id: resolvedAuthUserId,
    legacy_auth_user_id: allowedIp.auth_user_id,
    staff_id: allowedIp.staff_id,
    ip: clientIp,
  });

  if (!resolvedAuthUserId) {
    const created = await createAuthUserForStaff(supabase, allowedIp.staff_id);
    if (!created) return null;

    await supabase
      .from("admin_allowed_ips")
      .update({ auth_user_id: created.auth_user_id })
      .eq("ip", clientIp);

    console.log(`[auth-bootstrap] Linked auth_user_id ${created.auth_user_id} to IP ${clientIp}`);
    return created;
  }

  const valid = await isAuthHeaderValidForUser(supabase, req, resolvedAuthUserId);
  if (valid) {
    console.log("[auth-bootstrap] Valid session already established");
    return null;
  }

  const { data: authUserData, error: getUserError } = await supabase.auth.admin.getUserById(
    resolvedAuthUserId,
  );
  if (getUserError || !authUserData?.user?.email) {
    console.error("[auth-bootstrap] getUserById failed:", getUserError?.message);
    return null;
  }

  const email = authUserData.user.email;

  // 本番メールはパスワードを上書きしない → 自動 bootstrap せず手動ログインへ
  if (!isShopLocalEmail(email)) {
    console.log("[auth-bootstrap] Production email: skip auto bootstrap (manual login required)");
    return null;
  }

  const credentials = await issueSignInCredentials(supabase, resolvedAuthUserId, email);
  console.log(`[auth-bootstrap] Password reset for shop.local user: ${email}`);
  return credentials;
}
