"use client";

import { AdminAccessForbiddenAddIpForm } from "@/components/admin/AdminAccessForbiddenAddIpForm";
import { AdminOffNetworkRecheckCard } from "@/components/admin/AdminOffNetworkRecheckCard";
import { useAdminAccess } from "@/components/admin/AdminAccessContext";
import { Card } from "@/components/ui/Card";
import {
  type AdminAccessFlowContext,
  resolveAdminAccessFlowContext,
} from "@/lib/admin-auth-flow";
import { getCurrentRole } from "@/lib/admin-db-proxy";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";

function sessionIsValid(session: Session | null): boolean {
  if (!session?.access_token || !session.expires_at) return false;
  return session.expires_at * 1000 > Date.now();
}

export function AdminAccessGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const {
    currentIp,
    isLoading,
    ipDetectionError,
    isIpInAllowlist,
    retryIpDetection,
    lastIpDetectedAtMs,
    session,
    sessionBootstrapComplete,
    networkRefreshGeneration,
    offNetworkRecheck,
    isOffNetworkRecheckEligible,
  } = useAdminAccess();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [role, setRole] = useState<"manager" | "staff" | "unauthorized" | "checking">("checking");
  const [flowContext, setFlowContext] = useState<AdminAccessFlowContext | null>(null);
  const [flowError, setFlowError] = useState<string | null>(null);
  const [flowLoading, setFlowLoading] = useState(true);

  const isLoginRoute = pathname.startsWith("/admin/login");

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (isLoginRoute || !currentIp) {
      setFlowLoading(false);
      return;
    }
    let cancelled = false;
    setFlowLoading(true);
    setFlowError(null);
    (async () => {
      try {
        const ctx = await resolveAdminAccessFlowContext(currentIp);
        if (!cancelled) {
          setFlowContext(ctx);
        }
      } catch (e) {
        if (!cancelled) {
          setFlowError(e instanceof Error ? e.message : "接続先の判定に失敗しました。");
          setFlowContext(null);
        }
      } finally {
        if (!cancelled) setFlowLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentIp, isLoginRoute, networkRefreshGeneration]);

  const canCheckRole = useMemo(() => {
    if (!currentIp) return false;
    if (flowLoading && !isIpInAllowlist) return false;
    // 許可 IP では JWT なしでも admin-db-proxy が IP から role を返せる
    if (isIpInAllowlist && sessionBootstrapComplete) return true;
    return sessionIsValid(session);
  }, [currentIp, isIpInAllowlist, flowLoading, session, sessionBootstrapComplete]);

  const shouldRedirectToInStoreLogin = useMemo(() => {
    if (isLoginRoute || isLoading || flowLoading) return false;
    if (!sessionBootstrapComplete) return false;
    if (!isIpInAllowlist || flowContext?.outside_ip) return false;
    return !sessionIsValid(session);
  }, [
    isLoginRoute,
    isLoading,
    flowLoading,
    sessionBootstrapComplete,
    isIpInAllowlist,
    flowContext?.outside_ip,
    session,
  ]);

  useEffect(() => {
    if (!shouldRedirectToInStoreLogin) return;
    router.replace("/admin/login");
  }, [shouldRedirectToInStoreLogin, router]);

  const showOffNetworkRecheck =
    isOffNetworkRecheckEligible || offNetworkRecheck.active;

  useEffect(() => {
    async function checkRole() {
      if (isLoginRoute) return;
      if (showOffNetworkRecheck) return;
      if (isLoading || !currentIp) return;
      if (!canCheckRole) {
        setRole("checking");
        return;
      }
      setRole("checking");
      try {
        const currentRole = await getCurrentRole();
        setRole(currentRole);
      } catch (err) {
        console.error("Failed to check role:", err);
        setRole("unauthorized");
      }
    }

    void checkRole();
  }, [isLoginRoute, isLoading, currentIp, canCheckRole, flowLoading, showOffNetworkRecheck]);

  const secondsUntilNextRefresh = useMemo(() => {
    if (!lastIpDetectedAtMs) return 10;
    const elapsedSec = Math.floor((nowMs - lastIpDetectedAtMs) / 1000);
    const remain = 10 - (elapsedSec % 10);
    return Math.max(0, Math.min(10, remain));
  }, [lastIpDetectedAtMs, nowMs]);

  if (isLoginRoute) {
    if (isLoading) {
      return (
        <Card title="接続の準備中">
          <p className="text-sm leading-6 text-slate-700">ネットワーク情報を取得しています...</p>
        </Card>
      );
    }
    return <>{children}</>;
  }

  if (isLoading) {
    return (
      <Card title="IPアドレス取得中">
        <p className="text-sm leading-6 text-slate-700">現在のIPアドレスを取得しています...</p>
      </Card>
    );
  }

  if (ipDetectionError) {
    return (
      <Card title="IPアドレス取得エラー">
        <p className="text-sm leading-6 text-slate-700">IPアドレスの取得に失敗しました。</p>
        <p className="mt-2 text-sm text-red-600">{ipDetectionError}</p>
        <div className="mt-4">
          <button
            type="button"
            onClick={retryIpDetection}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
          >
            再試行
          </button>
        </div>
      </Card>
    );
  }

  if (!currentIp) {
    return (
      <Card title="IPアドレス未検出">
        <p className="text-sm leading-6 text-slate-700">
          IPアドレスを検出できませんでした。手動でIPアドレスを設定するか、再試行してください。
        </p>
        <div className="mt-4">
          <button
            type="button"
            onClick={retryIpDetection}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
          >
            再試行
          </button>
        </div>
      </Card>
    );
  }

  if (flowError) {
    return (
      <Card title="接続判定エラー">
        <p className="text-sm leading-6 text-slate-700">{flowError}</p>
        <div className="mt-4">
          <button
            type="button"
            onClick={retryIpDetection}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
          >
            再試行
          </button>
        </div>
      </Card>
    );
  }

  if (flowLoading && !isIpInAllowlist) {
    return (
      <Card title="接続先の判定中">
        <p className="text-sm leading-6 text-slate-700">店内外の接続を確認しています...</p>
      </Card>
    );
  }

  if (showOffNetworkRecheck) {
    return (
      <AdminOffNetworkRecheckCard
        offNetworkRecheck={{
          ...offNetworkRecheck,
          detectedIp: offNetworkRecheck.detectedIp || currentIp,
        }}
      />
    );
  }

  if (flowContext?.outside_ip && !sessionIsValid(session) && !isIpInAllowlist) {
    return (
      <Card title="店外からのアクセス">
        <p className="text-sm leading-6 text-slate-700">
          店内の許可ネットワーク外から接続しています。店外での管理画面は、店長から送られた招待リンクを LINE
          アプリ内で開いてください。
        </p>
        <p className="mt-3 text-sm leading-6 text-slate-600">
          招待リンクなしでこの画面を開いても、ログインは完了しません。
        </p>
      </Card>
    );
  }

  if (flowContext && !flowContext.outside_ip && !isIpInAllowlist) {
    return (
      <AdminAccessForbiddenAddIpForm
        currentIp={currentIp}
        secondsUntilNextRefresh={secondsUntilNextRefresh}
        retryIpDetection={retryIpDetection}
      />
    );
  }

  if (
    isIpInAllowlist &&
    !flowContext?.outside_ip &&
    !sessionIsValid(session) &&
    !sessionBootstrapComplete
  ) {
    return (
      <Card title="接続を確認しています">
        <p className="text-sm leading-6 text-slate-700">ログイン状態を確認しています...</p>
      </Card>
    );
  }

  if (shouldRedirectToInStoreLogin) {
    return (
      <Card title="ログインへ移動中">
        <p className="text-sm leading-6 text-slate-700">店内ネットワークからログイン画面へ移動しています...</p>
      </Card>
    );
  }

  if (role === "checking") {
    return (
      <Card title="権限確認中">
        <p className="text-sm leading-6 text-slate-700">権限を確認しています...</p>
      </Card>
    );
  }

  if (role === "unauthorized") {
    const loggedIn = sessionIsValid(session);
    return (
      <Card title="403（アクセス拒否）">
        <p className="text-sm leading-6 text-slate-700">
          管理画面の操作が許可されていないか、所属店舗の権限が見つかりません。店長または管理者に確認してください。
        </p>
        {loggedIn ? (
          <p className="mt-3 text-sm leading-6 text-slate-700">
            ログインはできているのに画面が進まない場合は、店舗への所属設定が未完了の可能性があります。店長に連絡してください。
          </p>
        ) : null}
        {flowContext?.outside_ip ? (
          <p className="mt-3 text-sm leading-6 text-slate-600">
            店外からアクセスしている場合は、招待リンクを LINE アプリ内で開いてログインしてください。複数店舗に所属している場合は{" "}
            <Link href="/admin/select-shop" className="font-medium text-slate-900 underline underline-offset-2">
              店舗選択
            </Link>
            で利用する店舗を選び直してください。
          </p>
        ) : null}
      </Card>
    );
  }

  return <>{children}</>;
}
