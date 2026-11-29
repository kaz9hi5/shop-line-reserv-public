"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** 予約確定は名前確認（`/reserve/name`）で行う */
export default function ConfirmRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/reserve/name");
  }, [router]);

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <p className="text-slate-600">読み込み中...</p>
    </div>
  );
}
