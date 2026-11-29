"use client";

import { AdminLoginLineFlow } from "@/components/admin/login/AdminLoginLineFlow";
import { Card } from "@/components/ui/Card";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

function AdminLineLoginInner() {
  const invite = useSearchParams().get("invite");
  return <AdminLoginLineFlow invite={invite} />;
}

/** 店外 LINE ログイン専用（LIFF Endpoint は `/admin/login/line` を推奨） */
export default function AdminLineLoginPage() {
  return (
    <Suspense
      fallback={
        <Card title="LINE でログイン（店外）">
          <p className="text-sm text-slate-700">読み込み中…</p>
        </Card>
      }
    >
      <AdminLineLoginInner />
    </Suspense>
  );
}
