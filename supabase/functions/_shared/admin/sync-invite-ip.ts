// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SupabaseAdmin = any;

/**
 * 方針 A: 招待発行時に店内 clientIp 行へ staff_id / auth_user_id を同期する。
 * IP 行が無い場合は何もしない（ゲートで IP 追加済みが前提）。
 */
export async function syncAllowedIpForInviteTarget(
  supabase: SupabaseAdmin,
  params: {
    clientIp: string;
    shopId: string;
    targetAuthUserId: string;
  },
): Promise<void> {
  const { clientIp, shopId, targetAuthUserId } = params;
  if (!clientIp || clientIp === "unknown") return;

  const { data: ipRow, error: ipErr } = await supabase
    .from("admin_allowed_ips")
    .select("ip, staff_id, auth_user_id")
    .eq("ip", clientIp)
    .maybeSingle();

  if (ipErr || !ipRow) {
    console.log("[sync-invite-ip] No allowed IP row for clientIp, skip sync:", clientIp);
    return;
  }

  const { data: linkedStaff } = await supabase
    .from("staff")
    .select("id")
    .eq("auth_user_id", targetAuthUserId)
    .eq("shop_id", shopId)
    .is("deleted_at", null)
    .maybeSingle();

  const updatePayload: Record<string, string> = {};
  if (linkedStaff?.id && ipRow.staff_id !== linkedStaff.id) {
    updatePayload.staff_id = linkedStaff.id;
  }
  if (ipRow.auth_user_id !== targetAuthUserId) {
    updatePayload.auth_user_id = targetAuthUserId;
  }

  if (Object.keys(updatePayload).length === 0) return;

  const { error: updateErr } = await supabase
    .from("admin_allowed_ips")
    .update(updatePayload)
    .eq("ip", clientIp);

  if (updateErr) {
    console.error("[sync-invite-ip] admin_allowed_ips sync failed:", updateErr);
    return;
  }

  console.log("[sync-invite-ip] Synced allowed IP:", { ip: clientIp, ...updatePayload });
}
