"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/Modal";

function formatInviteExpiry(iso: string, expiresInSec: number): string {
  const dateLabel = new Date(iso).toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const days = Math.floor(expiresInSec / 86400);
  const hours = Math.floor((expiresInSec % 86400) / 3600);
  if (days >= 1) {
    return `${dateLabel} まで（約${days}日間）`;
  }
  if (hours >= 1) {
    return `${dateLabel} まで（約${hours}時間）`;
  }
  const minutes = Math.max(1, Math.floor(expiresInSec / 60));
  return `${dateLabel} まで（約${minutes}分）`;
}

export function AdminLineInviteModal({
  inviteUrl,
  expiresAt,
  expiresInSec,
  targetRole,
  onClose,
}: {
  inviteUrl: string;
  expiresAt: string;
  expiresInSec: number;
  targetRole: "manager" | "staff";
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Modal
      title="店外ログイン用招待リンク"
      onClose={onClose}
      footer={
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
          >
            閉じる
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-sm text-slate-700">
        <p>
          対象: {targetRole === "manager" ? "店長" : "店員"}（管理ユーザー）
          <br />
          対象の店長・店員には、予め公式 LINE アカウントに友だち追加してもらってください。
          <br />
          このリンク（<code className="text-xs">liff.line.me</code>）を LINE Business から店員に送信し、
          <strong>LINE アプリ内</strong>で開いてもらうと、初回の店外ログイン紐付けが完了します。
        </p>

        <label className="block">
          <div className="mb-1 text-xs font-semibold text-slate-600">招待 URL</div>
          <textarea
            readOnly
            value={inviteUrl}
            rows={3}
            className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 shadow-sm"
          />
        </label>

        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex h-9 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
        >
          {copied ? "✓ コピーしました" : "📋 URL をコピー"}
        </button>

        <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 ring-1 ring-slate-200/70">
          <div className="font-semibold text-slate-700">有効期限</div>
          <div className="mt-1">{formatInviteExpiry(expiresAt, expiresInSec)}</div>
        </div>

        <ul className="list-disc space-y-1 pl-5 text-xs leading-relaxed text-slate-600">
          <li>期限切れ前に再度「招待リンクを発行」を押せば、新しいリンクを取得できます（有効期限の延長）。</li>
        </ul>
      </div>
    </Modal>
  );
}
