import { redirect } from "next/navigation";

/** 旧URL互換: アクセス許可は設定画面に集約 */
export default function AdminIpManagementRedirectPage() {
  redirect("/admin/settings?tab=ip-management");
}
