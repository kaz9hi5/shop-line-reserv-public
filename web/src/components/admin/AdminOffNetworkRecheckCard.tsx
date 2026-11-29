"use client";

import { Card } from "@/components/ui/Card";

type OffNetworkRecheckState = {
  active: boolean;
  attempts: number;
  maxAttempts: number;
  remainingSec: number;
  detectedIp: string;
};

export function AdminOffNetworkRecheckCard({
  offNetworkRecheck,
}: {
  offNetworkRecheck: OffNetworkRecheckState;
}) {
  return (
    <Card title="ネットワークを再確認しています">
      <p className="text-sm leading-6 text-slate-700">
        店内の許可ネットワーク外と判定されました。通信切替直後は一時的に誤判定されることがあります。
      </p>
      <p className="mt-2 text-sm leading-6 text-slate-700">
        このまま10秒以内に「店内にいる判定」にならない場合、セキュリティのためログアウトします（再確認は最大30秒まで継続）。
      </p>
      <div className="mt-3 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
        <p>現在の検出IP: {offNetworkRecheck.detectedIp || "未検出"}</p>
        {offNetworkRecheck.active ? (
          <p className="mt-1">
            再確認回数: {offNetworkRecheck.attempts}/{offNetworkRecheck.maxAttempts}（残り{" "}
            {offNetworkRecheck.remainingSec}秒）
          </p>
        ) : (
          <p className="mt-1">接続先を確認しています…</p>
        )}
      </div>
    </Card>
  );
}
