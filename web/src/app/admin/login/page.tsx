"use client";

import { AdminLoginEmailForm } from "@/components/admin/login/AdminLoginEmailForm";
import { AdminLoginLineFlow } from "@/components/admin/login/AdminLoginLineFlow";
import { Card } from "@/components/ui/Card";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

function AdminLoginRouter() {
  const searchParams = useSearchParams();
  const invite = searchParams.get("invite");
  const lineParam = searchParams.get("line");
  const lineFlag = lineParam != null && lineParam.length > 0;
  const lineIntent = Boolean(invite) || lineFlag;
  const offNetwork = searchParams.get("reason") === "off_network";

  return (
    <div className="max-w-md space-y-4">
      {offNetwork ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950">
          接続先の IP が店内の許可リストから外れたため、セッションを終了しました。店内の許可ネットワークから再度ログインするか、店外ログインが有効なアカウントの方は LINE の招待リンクからお進みください。
        </div>
      ) : null}
      {lineIntent ? <AdminLoginLineFlow invite={invite} /> : <AdminLoginEmailForm />}
    </div>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-md">
          <Card title="ログイン">
            <p className="text-sm text-slate-700">読み込み中...</p>
          </Card>
        </div>
      }
    >
      <AdminLoginRouter />
    </Suspense>
  );
}

