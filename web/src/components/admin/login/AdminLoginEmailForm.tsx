"use client";

import { useAdminAccess } from "@/components/admin/AdminAccessContext";
import { Card } from "@/components/ui/Card";
import { touchTrustedDeviceForCurrentUser } from "@/lib/admin-auth-flow";
import { humanizeSupabaseAuthError } from "@/lib/supabase-auth-errors";
import { supabase } from "@/lib/supabase";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function AdminLoginEmailForm() {
  const router = useRouter();
  const { currentIp } = useAdminAccess();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const { data, error: signError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signError) {
        setError(humanizeSupabaseAuthError(signError));
        return;
      }
      if (!data.session) {
        setError("セッションの開始に失敗しました。");
        return;
      }
      await touchTrustedDeviceForCurrentUser(currentIp);
      router.replace("/admin");
    } catch (err) {
      setError(err instanceof Error ? err.message : "ログインに失敗しました。");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card title="メールでログイン（店内ネットワーク想定）">
        <p className="text-sm leading-6 text-slate-600">
          配布された管理用アカウントのメールアドレスとパスワードでサインインします。店内の許可 IP から接続している想定です。
        </p>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          店外から管理画面に入る場合は、店長から送られた招待リンクを LINE アプリ内で開いてください（この画面からは開始できません）。
        </p>
        <form onSubmit={onSubmit} className="mt-4 space-y-3">
          <label className="block text-sm text-slate-700">
            メール
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(ev) => setEmail(ev.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
              required
            />
          </label>
          <label className="block text-sm text-slate-700">
            パスワード
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(ev) => setPassword(ev.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
              required
            />
          </label>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white disabled:opacity-50"
          >
            {submitting ? "送信中…" : "ログイン"}
          </button>
        </form>
      </Card>
  );
}
