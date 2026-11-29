"use client";

import { useAdminAccess } from "@/components/admin/AdminAccessContext";
import { Card } from "@/components/ui/Card";
import {
  ADMIN_ERROR_LIFF_EDGE_UNREACHABLE,
  ADMIN_ERROR_LIFF_ID_EMPTY,
  ADMIN_ERROR_LIFF_ID_MISMATCH,
  ADMIN_ERROR_LIFF_ID_NOT_URL,
  ADMIN_ERROR_LIFF_LOAD_FAILED,
  ADMIN_ERROR_LIFF_LOGIN_FAILED,
  adminErrorMessage
} from "@/lib/admin-errors";
import { touchTrustedDeviceForCurrentUser } from "@/lib/admin-auth-flow";
import { establishAuthSessionFromInfo } from "@/lib/admin-auth-session";
import { fetchAdminCredentialsFromLineIdToken } from "@/lib/admin-line-login";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

type LiffApi = typeof import("@line/liff").default;

function formatLiffError(err: unknown, stage: "init" | "login" | "edge"): string {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  if (lower.includes("load failed") || lower.includes("failed to fetch")) {
    if (stage === "edge") {
      return adminErrorMessage(ADMIN_ERROR_LIFF_EDGE_UNREACHABLE) ?? "";
    }
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    return adminErrorMessage(ADMIN_ERROR_LIFF_LOAD_FAILED, { origin }) ?? "";
  }

  if (msg.includes("invalid LIFF") || msg.includes("LIFF app")) {
    return adminErrorMessage(ADMIN_ERROR_LIFF_ID_MISMATCH) ?? "";
  }

  return msg || (adminErrorMessage(ADMIN_ERROR_LIFF_LOGIN_FAILED) ?? "");
}

function validateLiffId(liffId: string): string | null {
  const trimmed = liffId.trim();
  if (!trimmed) return adminErrorMessage(ADMIN_ERROR_LIFF_ID_EMPTY);
  if (trimmed.includes("liff.line.me") || trimmed.includes("/") || trimmed.includes("http")) {
    return adminErrorMessage(ADMIN_ERROR_LIFF_ID_NOT_URL);
  }
  return null;
}

function buildLineLoginRedirectUri(): string {
  const url = new URL(window.location.href);
  if (url.pathname.endsWith("/admin/login/line")) {
    return url.toString();
  }
  if (!url.searchParams.has("line")) {
    url.searchParams.set("line", "1");
  }
  return url.toString();
}

async function loadLiff(): Promise<LiffApi> {
  const mod = await import("@line/liff");
  return mod.default;
}

function getLiffIdToken(liff: LiffApi): string | null {
  const anyLiff = liff as { getIDToken?: () => string | null; getIdToken?: () => string | null };
  if (typeof anyLiff.getIDToken === "function") {
    return anyLiff.getIDToken() ?? null;
  }
  if (typeof anyLiff.getIdToken === "function") {
    return anyLiff.getIdToken() ?? null;
  }
  return null;
}

type AdminLoginLineFlowProps = {
  invite: string | null;
};

export function AdminLoginLineFlow({ invite }: AdminLoginLineFlowProps) {
  const router = useRouter();
  const { currentIp } = useAdminAccess();
  const currentIpRef = useRef(currentIp);
  const inviteRef = useRef(invite);

  useEffect(() => {
    currentIpRef.current = currentIp;
  }, [currentIp]);

  useEffect(() => {
    inviteRef.current = invite;
  }, [invite]);

  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<"init" | "liff" | "done" | "error">("init");

  const loginInFlightRef = useRef(false);

  const runLineLogin = useCallback(async () => {
    if (loginInFlightRef.current) return;
    loginInFlightRef.current = true;
    try {
    setError(null);
    setStatus("liff");
    const liffId = process.env.NEXT_PUBLIC_ADMIN_LINE_LOGIN_LIFF_ID?.trim();
    if (!liffId) {
      setError("ログインの準備ができていません（NEXT_PUBLIC_ADMIN_LINE_LOGIN_LIFF_ID 未設定）。店長にお問い合わせください。");
      setStatus("error");
      return;
    }
    const liffIdError = validateLiffId(liffId);
    if (liffIdError) {
      setError(liffIdError);
      setStatus("error");
      return;
    }

    let liff: LiffApi;
    try {
      liff = await loadLiff();
      await liff.init({
        liffId,
        withLoginOnExternalBrowser: true,
      });
    } catch (e) {
      console.error("[AdminLoginLineFlow] liff.init failed:", e);
      setError(formatLiffError(e, "init"));
      setStatus("error");
      return;
    }

    if (!liff.isLoggedIn()) {
      try {
        liff.login({ redirectUri: buildLineLoginRedirectUri() });
      } catch (e) {
        console.error("[AdminLoginLineFlow] liff.login failed:", e);
        setError(formatLiffError(e, "login"));
        setStatus("error");
      }
      return;
    }

    const idToken = getLiffIdToken(liff);
    if (!idToken) {
      setError(
        liff.isInClient()
          ? "LINE から id_token を取得できませんでした。LIFF Scope に openid が含まれているか確認してください。"
          : "LINE ログインが完了していません。招待 URL（liff.line.me/…）を LINE アプリ内で開き直してください。",
      );
      setStatus("error");
      return;
    }

    let cred;
    try {
      cred = await fetchAdminCredentialsFromLineIdToken(idToken, inviteRef.current ?? undefined);
    } catch (e) {
      console.error("[AdminLoginLineFlow] admin-line-login failed:", e);
      setError(formatLiffError(e, "edge"));
      setStatus("error");
      return;
    }

    try {
      const { session: newSession, error: signInError } = await establishAuthSessionFromInfo(cred);
      if (signInError) {
        setError(signInError.message);
        setStatus("error");
        return;
      }
      if (!newSession) {
        setError("セッションの開始に失敗しました。");
        setStatus("error");
        return;
      }
      await touchTrustedDeviceForCurrentUser(currentIpRef.current);
      setStatus("done");
      router.replace("/admin");
    } catch (e) {
      console.error("[AdminLoginLineFlow] signIn failed:", e);
      setError(e instanceof Error ? e.message : "ログインに失敗しました。");
      setStatus("error");
    }
    } finally {
      loginInFlightRef.current = false;
    }
  }, [router]);

  useEffect(() => {
    void runLineLogin();
  }, [runLineLogin]);

  if (status === "done") {
    return (
      <Card title="移動中">
        <p className="text-sm text-slate-700">管理画面へ移動しています...</p>
      </Card>
    );
  }

  return (
    <div className="max-w-md space-y-4">
      <Card title="LINE でログイン（店外）">
        <p className="text-sm leading-6 text-slate-600">
          店外から管理画面にログインする画面です。店長から送られた招待リンク（
          <code className="text-xs">liff.line.me/…</code>）を <strong>LINE アプリ内</strong>
          で開いてください。
        </p>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          LIFF Endpoint は{" "}
          <code className="text-xs">https://（本番ドメイン）/admin/login/line</code>
          （Scope: profile + openid）に設定してください。
        </p>
        {status === "liff" && !error ? (
          <p className="mt-3 text-sm text-slate-700">LINE 認証の処理中です…</p>
        ) : null}
        {error ? <p className="mt-3 text-sm text-red-600 whitespace-pre-wrap">{error}</p> : null}
        <button
          type="button"
          onClick={() => void runLineLogin()}
          className="mt-4 inline-flex h-10 w-full items-center justify-center rounded-xl bg-[#06C755] px-4 text-sm font-semibold text-white disabled:opacity-50"
          disabled={status === "liff" && !error}
        >
          再試行
        </button>
      </Card>
    </div>
  );
}
