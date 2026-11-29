"use client";

import { Card } from "@/components/ui/Card";
import { AdminReservationListPage } from "@/components/admin/AdminReservationListPage";
import { useAdminAccess } from "@/components/admin/AdminAccessContext";
import { getStoredCurrentShopId, listMyAdminShops } from "@/lib/admin-auth-flow";
import { generateDeviceFingerprint } from "@/lib/device-fingerprint";
import { gateAddAllowedIp } from "@/lib/staff";
import { getCurrentRole } from "@/lib/admin-db-proxy";
import { useState, useEffect, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";

export default function AdminPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const calendarExplicit = searchParams.get("view") === "calendar";
  const { currentIp, isLoading, ipDetectionError, isAllowed, retryIpDetection, lastIpDetectedAtMs, isOffNetworkRecheckEligible, offNetworkRecheck } = useAdminAccess();
  const [managerName, setManagerName] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [flash, setFlash] = useState<string | null>(null);
  const [checkingShopSelection, setCheckingShopSelection] = useState(true);
  /** 店長は `/admin` 単体では URL を「予約一覧と予約受付」と同じにそろえるまで予約本体を出さない */
  const [allowReservationHome, setAllowReservationHome] = useState(false);

  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(null), 5000);
    return () => window.clearTimeout(t);
  }, [flash]);

  const dismissFlash = () => setFlash(null);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function checkShopSelection() {
      try {
        const shops = await listMyAdminShops();
        if (cancelled) return;

        if (shops.length <= 1) {
          setCheckingShopSelection(false);
          return;
        }

        const stored = getStoredCurrentShopId();
        const hasStoredShop = stored && shops.some((shop) => shop.shop_id === stored);
        if (!hasStoredShop) {
          router.replace("/admin/select-shop");
          return;
        }
      } catch {
        // admin_shop_users 未作成環境では通常表示を継続する
      } finally {
        if (!cancelled) setCheckingShopSelection(false);
      }
    }

    void checkShopSelection();
    return () => {
      cancelled = true;
    };
  }, [router]);

  useEffect(() => {
    if (!isAllowed || isLoading || checkingShopSelection) {
      setAllowReservationHome(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const role = await getCurrentRole();
        if (cancelled) return;
        if (role === "manager" && !calendarExplicit) {
          router.replace("/admin?view=calendar");
          return;
        }
        setAllowReservationHome(true);
      } catch (err) {
        console.error("[AdminPage] getCurrentRole failed:", err);
        if (!cancelled) setAllowReservationHome(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAllowed, isLoading, checkingShopSelection, router, calendarExplicit]);

  const secondsUntilNextRefresh = useMemo(() => {
    // AdminAccessContext refreshes IP every 10 seconds.
    if (!lastIpDetectedAtMs) return 10;
    const elapsedSec = Math.floor((nowMs - lastIpDetectedAtMs) / 1000);
    const remain = 10 - (elapsedSec % 10);
    return Math.max(0, Math.min(10, remain));
  }, [lastIpDetectedAtMs, nowMs]);

  // 店外切替の再確認中はゲート側の単一 UI に任せる（403 の二重表示を防ぐ）
  if (isOffNetworkRecheckEligible || offNetworkRecheck.active) {
    return null;
  }

  // IPアドレス取得中または許可判定中、または店長の `/admin`→`?view=calendar` 寄せの確認中
  if (isLoading || checkingShopSelection || (isAllowed && !allowReservationHome)) {
    return (
      <Card title={isAllowed ? "読み込み中" : "IPアドレス取得中"}>
        <p className="text-sm leading-6 text-slate-700">
          {isAllowed ? "権限を確認しています…" : "現在のIPアドレスを取得しています..."}
        </p>
      </Card>
    );
  }

  // IPアドレス取得エラー
  if (ipDetectionError) {
    return (
      <Card title="IPアドレス取得エラー">
        <p className="text-sm leading-6 text-slate-700">
          IPアドレスの取得に失敗しました。
        </p>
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

  // IPアドレスが未設定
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

  // 許可済み（IP＋ロールOK）の場合は予約一覧（DayCalendar）を表示
  if (isAllowed) {
    return <AdminReservationListPage />;
  }

  // 許可リストに未登録の場合は403画面（店長用パスワード入力でIP追加）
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
          店員のお一人である事を確認します。店長から聞いたパスワード（管理画面の「IPアドレス管理」メンバー編集で設定）を入力してボタンを押してください。
        </div>
        <div className="mt-2 flex gap-2">
          <input
            value={managerName}
            onChange={(e) => setManagerName(e.target.value)}
            className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
          />
          <button
            type="button"
            onClick={async () => {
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
                // Refresh the page state by re-detecting IP; context will re-check allowlist.
                await retryIpDetection();
              } catch (err) {
                console.error("Failed to add allowed IP:", err);
                const baseMsg = err instanceof Error ? err.message : "不明なエラー";
                const isEdgeFnUnreachable = typeof baseMsg === "string" && baseMsg.includes("Failed to send a request to the Edge Function");
                const fullMsg = isEdgeFnUnreachable
                  ? "サーバーに接続できませんでした。しばらく待ってから再度お試しください。"
                  : `IPアドレスの追加に失敗しました: ${baseMsg}`;
                setFlash(fullMsg);
              } finally {
                setVerifying(false);
              }
            }}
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


