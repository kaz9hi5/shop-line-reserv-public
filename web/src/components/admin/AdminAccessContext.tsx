"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname } from "next/navigation";
import { isIpAllowed } from "@/lib/access-logs";
import { setCurrentShopIdForProxy } from "@/lib/client-current-shop-for-proxy";
import { setClientIpForProxy } from "@/lib/client-ip-for-proxy";
import { getClientIp } from "@/lib/ip-detection";
import {
  getStoredCurrentShopId,
  listMyAdminShops,
  setStoredCurrentShopId,
} from "@/lib/admin-auth-flow";
import { supabase } from "@/lib/supabase";
import { establishAuthSessionFromInfo } from "@/lib/admin-auth-session";
import { checkAndGetAuthUserInfo } from "@/lib/admin-db-proxy-check-auth";
import type { Session } from "@supabase/supabase-js";

type OutsideLoginEligibility = "unknown" | "yes" | "no";
type OffNetworkRecheckState = {
  active: boolean;
  attempts: number;
  maxAttempts: number;
  remainingSec: number;
  detectedIp: string;
};

/** 店内許可 IP でセッションを使ったことがあるか（別タブ／再起動後も検知するため sessionStorage と同期） */
const ADMIN_HAS_BEEN_ALLOWLISTED_KEY = "admin_has_been_allowlisted_session";
const OFF_NETWORK_RECHECK_MAX_ATTEMPTS = 3;
const OFF_NETWORK_RECHECK_INTERVAL_MS = 10_000;
const OFF_NETWORK_RECHECK_TOTAL_MS = 30_000;

type AdminAccessState = {
  currentIp: string;
  isAllowed: boolean;
  /** IPがallowlistに存在するか（session bypassを含まない生の結果） */
  isIpInAllowlist: boolean;
  isLoading: boolean;
  ipDetectionError: string | null;
  lastIpDetectedAtMs: number | null;
  /** IP が変わらなくても許可リスト RPC をやり直したときに増える（ゲートの再接続判定用） */
  networkRefreshGeneration: number;
  setCurrentIp: (ip: string) => void;
  retryIpDetection: () => Promise<void>;
  /** ローディング UI を立てず IP を取り直し、許可リスト判定を再走させる */
  silentRefreshAdminNetwork: () => Promise<void>;
  session: Session | null;
  authUserId: string | null;
  /** 許可 IP での自動セッション確立を試み終えたか（ゲートのログイン誘導用） */
  sessionBootstrapComplete: boolean;
  /** 店内許可 IP から店外へ切り替わった直後（再確認モーダル表示対象） */
  isOffNetworkRecheckEligible: boolean;
  offNetworkRecheck: OffNetworkRecheckState;
};

const AdminAccessContext = createContext<AdminAccessState | null>(null);

function normalizeIp(ip: string) {
  return ip.trim();
}

function isAdminLineLoginPath(pathname: string): boolean {
  if (pathname === "/admin/login/line") return true;
  if (pathname !== "/admin/login") return false;
  if (typeof window === "undefined") return false;
  const search = window.location.search;
  return search.includes("invite=") || /[?&]line=/.test(search);
}

function isValidIpLoose(ip: string) {
  // モック用：厳密バリデーションは後で。現状は空以外を許容。
  return normalizeIp(ip).length > 0;
}

export function AdminAccessProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const [currentIp, setCurrentIpState] = useState<string>("");
  const [networkRefreshGeneration, setNetworkRefreshGeneration] = useState(0);
  const [isAllowedState, setIsAllowedState] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isCheckingAllowed, setIsCheckingAllowed] = useState(false);
  const [ipDetectionError, setIpDetectionError] = useState<string | null>(null);
  const [lastIpDetectedAtMs, setLastIpDetectedAtMs] = useState<number | null>(null);
  const ipRefreshInFlightRef = useRef(false);
  
  // Supabase Auth session management
  const [session, setSession] = useState<Session | null>(null);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [sessionBootstrapComplete, setSessionBootstrapComplete] = useState(false);
  const sessionEstablishedRef = useRef(false);
  const [hasBeenAllowlistedSession, setHasBeenAllowlistedSession] = useState(false);
  const [outsideLoginEligibility, setOutsideLoginEligibility] =
    useState<OutsideLoginEligibility>("unknown");
  const offNetworkSignOutInFlightRef = useRef(false);
  const [offNetworkRecheck, setOffNetworkRecheck] = useState<OffNetworkRecheckState>({
    active: false,
    attempts: 0,
    maxAttempts: OFF_NETWORK_RECHECK_MAX_ATTEMPTS,
    remainingSec: OFF_NETWORK_RECHECK_TOTAL_MS / 1000,
    detectedIp: "",
  });

  useEffect(() => {
    try {
      if (
        typeof window !== "undefined" &&
        sessionStorage.getItem(ADMIN_HAS_BEEN_ALLOWLISTED_KEY) === "1"
      ) {
        setHasBeenAllowlistedSession(true);
      }
    } catch {
      /* ignore */
    }
  }, []);

  // Auto-detect IP address on mount
  useEffect(() => {
    async function detectIp() {
      try {
        setIsLoading(true);
        setIpDetectionError(null);
        const ip = await getClientIp();
        const normalized = normalizeIp(ip);
        setCurrentIpState(normalized);
        setClientIpForProxy(normalized || null);
        setLastIpDetectedAtMs(Date.now());
      } catch (err) {
        console.error("Failed to detect IP:", err);
        setIpDetectionError(err instanceof Error ? err.message : "IPアドレスの取得に失敗しました");
      } finally {
        setIsLoading(false);
      }
    }

    detectIp();
  }, []);

  // Auto-refresh IP address every 10 seconds (silent: do not toggle isLoading)
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      if (cancelled) return;
      if (ipRefreshInFlightRef.current) return;
      ipRefreshInFlightRef.current = true;
      try {
        const ip = await getClientIp();
        const next = normalizeIp(ip);
        if (!cancelled) setLastIpDetectedAtMs(Date.now());
        if (!cancelled && next && next !== currentIp) {
          setCurrentIpState(next);
          setClientIpForProxy(next || null);
          setIpDetectionError(null);
        }
      } catch (err) {
        // Don't spam UI with periodic errors.
        // Only surface error if we don't have a valid current IP yet.
        if (!cancelled && !currentIp) {
          setIpDetectionError(err instanceof Error ? err.message : "IPアドレスの取得に失敗しました");
        }
      } finally {
        ipRefreshInFlightRef.current = false;
      }
    };

    const id = window.setInterval(() => {
      void tick();
    }, 10_000);

    // Run once soon after mount as well (without showing loading)
    void tick();

    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [currentIp]);

  // Keep proxy client IP header source synchronized even after retries/state restore.
  useEffect(() => {
    setClientIpForProxy(currentIp ? normalizeIp(currentIp) : null);
  }, [currentIp]);

  // Check if IP is allowed - allowedIps の変更も監視
  useEffect(() => {
    async function checkIp() {
      const ip = normalizeIp(currentIp);
      if (!ip) {
        setIsAllowedState(false);
        setIsCheckingAllowed(false);
        return;
      }

      try {
        setIsCheckingAllowed(true);
        const allowed = await isIpAllowed(ip);
        setIsAllowedState(allowed);
      } catch (err) {
        console.error("Failed to check IP:", err);
        setIsAllowedState(false);
      } finally {
        setIsCheckingAllowed(false);
      }
    }

    if (currentIp && !isLoading) {
      checkIp();
    } else if (!currentIp && !isLoading) {
      setIsCheckingAllowed(false);
    }
  }, [currentIp, isLoading, networkRefreshGeneration]);

  const silentRefreshAdminNetwork = useCallback(async () => {
    try {
      const ip = await getClientIp();
      const next = normalizeIp(ip);
      setLastIpDetectedAtMs(Date.now());
      if (next) {
        setCurrentIpState((prev) => (prev === next ? prev : next));
        setClientIpForProxy(next || null);
        setIpDetectionError(null);
      }
    } catch (err) {
      console.error("[AdminAccessContext] silent network refresh failed:", err);
    } finally {
      setNetworkRefreshGeneration((g) => g + 1);
    }
  }, []);

  // A: /admin トップへ来たときゲート前提を再走（クライアント遷移でも）
  useEffect(() => {
    if (pathname.startsWith("/admin/login")) return;
    if (pathname !== "/admin") return;
    void silentRefreshAdminNetwork();
  }, [pathname, silentRefreshAdminNetwork]);

  // B: タブ復帰時に再走（テザリング切替など）
  useEffect(() => {
    if (pathname.startsWith("/admin/login")) return;
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      void silentRefreshAdminNetwork();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [pathname, silentRefreshAdminNetwork]);

  // 一度でも is_admin_ip_allowed 上の許可 IP になったら true（店内でセッションを使った痕跡）
  useEffect(() => {
    if (!isAllowedState) return;
    setHasBeenAllowlistedSession(true);
    try {
      if (typeof window !== "undefined") {
        sessionStorage.setItem(ADMIN_HAS_BEEN_ALLOWLISTED_KEY, "1");
      }
    } catch {
      /* ignore */
    }
  }, [isAllowedState]);

  // 店外 LINE 許可ユーザーか（いずれかの所属で outside_login_enabled）
  useEffect(() => {
    if (!session?.user?.id) {
      setOutsideLoginEligibility("unknown");
      return;
    }
    let cancelled = false;
    setOutsideLoginEligibility("unknown");
    void (async () => {
      try {
        const rows = await listMyAdminShops();
        if (cancelled) return;
        const yes = rows.some((r) => r.outside_login_enabled);
        setOutsideLoginEligibility(yes ? "yes" : "no");
      } catch {
        if (cancelled) return;
        setOutsideLoginEligibility("unknown");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session?.user?.id]);

  const signOutForOffNetwork = useCallback(async () => {
    if (offNetworkSignOutInFlightRef.current) return;
    offNetworkSignOutInFlightRef.current = true;
    try {
      await supabase.auth.signOut();
    } finally {
      try {
        if (typeof window !== "undefined") {
          sessionStorage.removeItem(ADMIN_HAS_BEEN_ALLOWLISTED_KEY);
        }
      } catch {
        /* ignore */
      }
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      window.location.assign(`${origin}/admin/login?reason=off_network`);
    }
  }, []);

  // 許可 IP から外れた場合は、即時サインアウトせずに 30 秒だけ再確認
  useEffect(() => {
    if (offNetworkSignOutInFlightRef.current) return;
    if (!session?.access_token) return;
    if (!hasBeenAllowlistedSession) return;
    if (isAllowedState) return;
    if (outsideLoginEligibility !== "no") return;
    if (offNetworkRecheck.active) return;

    setOffNetworkRecheck({
      active: true,
      attempts: 0,
      maxAttempts: OFF_NETWORK_RECHECK_MAX_ATTEMPTS,
      remainingSec: OFF_NETWORK_RECHECK_TOTAL_MS / 1000,
      detectedIp: currentIp,
    });
  }, [
    session,
    hasBeenAllowlistedSession,
    isAllowedState,
    outsideLoginEligibility,
    offNetworkRecheck.active,
    currentIp,
  ]);

  // 再確認モーダルの表示 IP を追従
  useEffect(() => {
    if (!offNetworkRecheck.active) return;
    if (offNetworkRecheck.detectedIp === currentIp) return;
    setOffNetworkRecheck((prev) => ({ ...prev, detectedIp: currentIp }));
  }, [currentIp, offNetworkRecheck.active, offNetworkRecheck.detectedIp]);

  // 再確認中に許可 IP へ戻ったら解除
  useEffect(() => {
    if (!offNetworkRecheck.active) return;
    if (!isAllowedState) return;
    setOffNetworkRecheck((prev) => ({ ...prev, active: false, attempts: 0, remainingSec: 0 }));
  }, [offNetworkRecheck.active, isAllowedState]);

  // 10秒ごと（最大3回）に再確認し、30秒で自動サインアウト
  useEffect(() => {
    if (!offNetworkRecheck.active) return;

    const startedAt = Date.now();
    let attempts = 0;

    const countdownId = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const remainMs = Math.max(0, OFF_NETWORK_RECHECK_TOTAL_MS - elapsed);
      setOffNetworkRecheck((prev) => ({
        ...prev,
        remainingSec: Math.ceil(remainMs / 1000),
      }));
    }, 1000);

    const recheckId = window.setInterval(() => {
      attempts += 1;
      setOffNetworkRecheck((prev) => ({ ...prev, attempts }));
      void silentRefreshAdminNetwork();
      if (attempts >= OFF_NETWORK_RECHECK_MAX_ATTEMPTS) {
        window.clearInterval(recheckId);
      }
    }, OFF_NETWORK_RECHECK_INTERVAL_MS);

    const signOutId = window.setTimeout(() => {
      void signOutForOffNetwork();
    }, OFF_NETWORK_RECHECK_TOTAL_MS);

    return () => {
      window.clearInterval(countdownId);
      window.clearInterval(recheckId);
      window.clearTimeout(signOutId);
    };
  }, [offNetworkRecheck.active, silentRefreshAdminNetwork, signOutForOffNetwork]);

  // Check existing session on mount
  useEffect(() => {
    async function checkSession() {
      const { data: { session: existingSession }, error } = await supabase.auth.getSession();
      if (existingSession) {
        // Check if session is still valid
        const expiresAt = existingSession.expires_at ? existingSession.expires_at * 1000 : null;
        const now = Date.now();
        const isValid = expiresAt ? expiresAt > now : false;
        
        if (isValid) {
          setSession(existingSession);
          setAuthUserId(existingSession.user.id);
          sessionEstablishedRef.current = true;
        } else {
          // Clear expired session
          await supabase.auth.signOut();
          setSession(null);
          setAuthUserId(null);
          sessionEstablishedRef.current = false;
        }
      }
    }
    checkSession();
  }, []);

  // Monitor auth state changes
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (event === "SIGNED_OUT") {
          try {
            if (typeof window !== "undefined") {
              sessionStorage.removeItem(ADMIN_HAS_BEEN_ALLOWLISTED_KEY);
            }
          } catch {
            /* ignore */
          }
          setHasBeenAllowlistedSession(false);
        }
        setSession(session);
        setAuthUserId(session?.user?.id || null);
        if (session) {
          sessionEstablishedRef.current = true;
        } else {
          sessionEstablishedRef.current = false;
        }
      }
    );
    
    return () => {
      subscription.unsubscribe();
    };
  }, []);

  // admin-db-proxy へ店舗スコープを送る（localStorage と in-memory を同期）
  useEffect(() => {
    if (!session?.user?.id) {
      setCurrentShopIdForProxy(null);
      return;
    }
    const stored = getStoredCurrentShopId();
    if (stored?.trim()) {
      setCurrentShopIdForProxy(stored.trim());
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const rows = await listMyAdminShops();
        if (cancelled || rows.length !== 1) return;
        const sid = rows[0].shop_id;
        setStoredCurrentShopId(sid);
        setCurrentShopIdForProxy(sid);
      } catch {
        /* ロール確定前など失敗してもサーバ側フォールバックに任せる */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session?.user?.id]);

  // Establish session when IP is allowed (first access)
  // Note: This runs after IP is detected and allowed, but also checks for existing sessions
  useEffect(() => {
    let cancelled = false;

    async function establishSession() {
      const finishBootstrap = () => {
        if (!cancelled) setSessionBootstrapComplete(true);
      };

      if (sessionEstablishedRef.current) {
        finishBootstrap();
        return;
      }

      if (session) {
        finishBootstrap();
        return;
      }

      if (isLoading || !currentIp) {
        return;
      }

      if (!isAllowedState) {
        finishBootstrap();
        return;
      }

      // 店外 LINE ログイン中は店内 IP 向け bootstrap を走らせない（admin-auth-bootstrap 干渉防止）
      if (isAdminLineLoginPath(pathname)) {
        finishBootstrap();
        return;
      }

      try {
        const { data: { session: existingSession } } = await supabase.auth.getSession();

        if (existingSession) {
          setSession(existingSession);
          setAuthUserId(existingSession.user.id);
          sessionEstablishedRef.current = true;
          return;
        }

        const { auth_user_info } = await checkAndGetAuthUserInfo();

        if (auth_user_info) {
          try {
            const { session: newSession, error: signInError } = await establishAuthSessionFromInfo(
              auth_user_info
            );

            if (signInError) {
              console.error("[AdminAccessContext] Failed to sign in:", signInError);
            } else if (newSession) {
              setSession(newSession);
              setAuthUserId(newSession.user.id);
              sessionEstablishedRef.current = true;
            } else {
              console.warn("[AdminAccessContext] No session returned from establishAuthSession");
            }
          } catch (establishErr) {
            console.error("[AdminAccessContext] Exception during establishAuthSession:", establishErr);
          }
        }
      } catch (err) {
        console.error("[AdminAccessContext] Failed to establish session:", err);
      } finally {
        finishBootstrap();
      }
    }

    setSessionBootstrapComplete(false);
    void establishSession();

    return () => {
      cancelled = true;
    };
  }, [isAllowedState, isLoading, currentIp, session, pathname]);

  const retryIpDetection = async () => {
    try {
      setIsLoading(true);
      setIpDetectionError(null);
      const ip = await getClientIp();
      const normalized = normalizeIp(ip);
      setCurrentIpState(normalized);
      setClientIpForProxy(normalized || null);
      setLastIpDetectedAtMs(Date.now());
    } catch (err) {
      console.error("Failed to detect IP:", err);
      setIpDetectionError(err instanceof Error ? err.message : "IPアドレスの取得に失敗しました");
    } finally {
      setIsLoading(false);
    }
  };

  // 許可リスト上の IP、または DB 上で店外ログインが有効なユーザーのセッションのみ「許可済み」とみなす
  const isAllowedEffective = useMemo(() => {
    if (isAllowedState) return true;
    if (outsideLoginEligibility !== "yes") return false;
    if (!session?.access_token || !session.expires_at) return false;
    return session.expires_at * 1000 > Date.now();
  }, [isAllowedState, outsideLoginEligibility, session]);

  // 店内許可 IP から店外へ切り替わった場合（outside_login 非対象）は再確認 UI を優先
  const isOffNetworkRecheckEligible = useMemo(() => {
    if (offNetworkSignOutInFlightRef.current) return false;
    if (!session?.access_token) return false;
    if (!hasBeenAllowlistedSession) return false;
    if (isAllowedState) return false;
    if (outsideLoginEligibility !== "no") return false;
    return true;
  }, [
    session?.access_token,
    hasBeenAllowlistedSession,
    isAllowedState,
    outsideLoginEligibility,
  ]);

  const value = useMemo<AdminAccessState>(
    () => ({
      currentIp,
      isAllowed: isAllowedEffective,
      isIpInAllowlist: isAllowedState,
      isLoading: isLoading || isCheckingAllowed,
      ipDetectionError,
      lastIpDetectedAtMs,
      networkRefreshGeneration,
      setCurrentIp: (ip) => setCurrentIpState(normalizeIp(ip)),
      retryIpDetection,
      silentRefreshAdminNetwork,
      session,
      authUserId,
      sessionBootstrapComplete,
      isOffNetworkRecheckEligible,
      offNetworkRecheck,
    }),
    [
      currentIp,
      isAllowedEffective,
      isAllowedState,
      isLoading,
      isCheckingAllowed,
      ipDetectionError,
      lastIpDetectedAtMs,
      networkRefreshGeneration,
      silentRefreshAdminNetwork,
      session,
      authUserId,
      sessionBootstrapComplete,
      isOffNetworkRecheckEligible,
      offNetworkRecheck,
    ]
  );

  return <AdminAccessContext.Provider value={value}>{children}</AdminAccessContext.Provider>;
}

export function useAdminAccess() {
  const ctx = useContext(AdminAccessContext);
  if (!ctx) throw new Error("useAdminAccess must be used within AdminAccessProvider");
  return ctx;
}
