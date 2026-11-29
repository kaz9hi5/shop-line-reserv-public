"use client";

import { Card } from "@/components/ui/Card";
import { generateDeviceFingerprint } from "@/lib/device-fingerprint";
import { gateAddAllowedIp } from "@/lib/staff";
import { useEffect, useState } from "react";

type Props = {
  currentIp: string;
  secondsUntilNextRefresh: number;
  retryIpDetection: () => Promise<void>;
  onAddSuccess?: () => void;
};

export function AdminAccessForbiddenAddIpForm({
  currentIp,
  secondsUntilNextRefresh,
  retryIpDetection,
  onAddSuccess
}: Props) {
  const [managerName, setManagerName] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(null), 5000);
    return () => window.clearTimeout(t);
  }, [flash]);

  const dismissFlash = () => setFlash(null);

  const handleAddIp = async () => {
    try {
      setFlash(null);
      const input = managerName.trim();
      if (!input) {
        setFlash("パスワードを入力してからボタンを押してください。");
        return;
      }
      setVerifying(true);
      const ok = await gateAddAllowedIp({
        ip: currentIp,
        managerName: input,
        deviceFingerprint: generateDeviceFingerprint()
      });
      if (!ok) {
        setFlash("パスワードが一致しません。IPの追加はできません。");
        return;
      }
      await retryIpDetection();
      onAddSuccess?.();
    } catch (err) {
      console.error("Failed to add allowed IP:", err);
      setFlash(`IPアドレスの追加に失敗しました: ${err instanceof Error ? err.message : "不明なエラー"}`);
    } finally {
      setVerifying(false);
    }
  };

  return (
    <Card title="403（アクセス拒否）">
      {flash ? (
        <div className="mb-3 flex items-start justify-between gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-lg ring-1 ring-black/10">
          <div className="min-w-0 flex-1 whitespace-normal break-words">{flash}</div>
          <button
            type="button"
            onClick={dismissFlash}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white/80 hover:bg-white/10"
            aria-label="閉じる"
          >
            ×
          </button>
        </div>
      ) : null}
      <p className="text-sm leading-6 text-slate-700">
        この IP（<span className="font-semibold">{currentIp}</span>）は許可リストに存在しないため、管理画面へアクセスできません。（IPの再取得まで{secondsUntilNextRefresh}秒）
      </p>
      <div className="mt-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
        <div className="text-xs font-semibold text-slate-600">
          店員のお一人である事を確認します。店長用のパスワード（管理画面の「IPアドレス管理」メンバー編集で設定）を入力してボタンを押してください。
        </div>
        <div className="mt-2 flex gap-2">
          <input
            value={managerName}
            onChange={(e) => setManagerName(e.target.value)}
            className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
          />
          <button
            type="button"
            onClick={handleAddIp}
            disabled={verifying}
            className={[
              "inline-flex h-10 items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-sm hover:bg-slate-800",
              verifying ? "opacity-60 cursor-not-allowed" : ""
            ].join(" ")}
          >
            {verifying ? "確認中..." : "このIPを許可リストに追加"}
          </button>
        </div>
      </div>
    </Card>
  );
}
