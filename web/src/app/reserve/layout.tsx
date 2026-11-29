"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ReservationProvider } from "@/contexts/ReservationContext";
import { CustomerFontSizeProvider } from "@/components/reserve/CustomerFontSize";
import { ReserveFriendRequiredScreen } from "@/components/reserve/ReserveFriendRequiredScreen";
import { ReserveReservationSuspendedScreen } from "@/components/reserve/ReserveReservationSuspendedScreen";
import {
  CUSTOMER_ERROR_LINE_APP_REQUIRED,
  CUSTOMER_ERROR_LINE_USER_ID_MISSING,
  customerErrorMessage,
  CustomerFlowError,
  logAppCode
} from "@/lib/customer-errors";
import { EDGE_ERROR_FRIEND_REQUIRED, EDGE_ERROR_RESERVATION_SUSPENDED, EDGE_ERROR_TOKEN_ISSUE_FAILED } from "@/lib/edge-errors";
import { isFriendRequiredError, isReservationSuspendedError } from "@/lib/line-friend-gate";
import { issueCustomerToken } from "@/lib/reservations";
import liff from "@line/liff";

function ReserveLayoutContent({
  children
}: {
  children: React.ReactNode;
}) {
  const searchParams = useSearchParams();
  const [lineUserId, setLineUserId] = useState<string | null>(null);
  const [customerToken, setCustomerToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [failureCode, setFailureCode] = useState<string | null>(null);
  const [friendRequired, setFriendRequired] = useState(false);
  const [reservationSuspended, setReservationSuspended] = useState(false);
  const [liffInitialized, setLiffInitialized] = useState(false);

  // LIFF初期化とLINEユーザーID取得
  useEffect(() => {
    if (typeof window === "undefined") {
      setLoading(false);
      logAppCode(CUSTOMER_ERROR_LINE_USER_ID_MISSING);
      setFailureCode(CUSTOMER_ERROR_LINE_USER_ID_MISSING);
      return;
    }

    // URLパラメータから取得を試みる
    const paramLineUserId = searchParams.get("line_user_id");
    if (paramLineUserId) {
      setLineUserId(paramLineUserId);
      setLiffInitialized(true);
      return;
    }

    // セッションストレージから取得を試みる
    const stored = sessionStorage.getItem("reservation_state");
    if (stored) {
      try {
        const parsed = JSON.parse(stored) as { lineUserId?: string };
        if (parsed.lineUserId) {
          setLineUserId(parsed.lineUserId);
          setLiffInitialized(true);
          return;
        }
      } catch (e) {
        // パースエラーは無視してLIFF取得を試みる
      }
    }

    // LIFF経由でLINEユーザーIDを取得（顧客向け予約用 LIFF）
    const liffId = process.env.NEXT_PUBLIC_RESERVE_LIFF_ID;
    if (!liffId) {
      console.warn("NEXT_PUBLIC_RESERVE_LIFF_ID is not set. LIFF features will be disabled.");
      setLoading(false);
      logAppCode(CUSTOMER_ERROR_LINE_USER_ID_MISSING);
      setFailureCode(CUSTOMER_ERROR_LINE_USER_ID_MISSING);
      return;
    }

    const liffIdString: string = liffId;

    async function initLiff() {
      try {
        await liff.init({ liffId: liffIdString });
        setLiffInitialized(true);

        // ログイン済みの場合、プロフィールを取得
        if (liff.isLoggedIn()) {
          try {
            const profile = await liff.getProfile();
            if (profile?.userId) {
              setLineUserId(profile.userId);
              return;
            }
          } catch (profileErr) {
            console.error("Failed to get profile:", profileErr);
            // プロフィール取得に失敗した場合はログインを促す
          }
        }

        // LIFFアプリ内で実行されている場合、ログインを促す
        if (liff.isInClient()) {
          if (!liff.isLoggedIn()) {
            liff.login({
              redirectUri: window.location.href
            });
            return;
          }
        }

        // LIFFアプリ外（ブラウザ）で実行されている場合
        if (!liff.isInClient()) {
          setLoading(false);
          logAppCode(CUSTOMER_ERROR_LINE_APP_REQUIRED);
          setFailureCode(CUSTOMER_ERROR_LINE_APP_REQUIRED);
          return;
        }

        setLoading(false);
        logAppCode(CUSTOMER_ERROR_LINE_USER_ID_MISSING);
        setFailureCode(CUSTOMER_ERROR_LINE_USER_ID_MISSING);
      } catch {
        setLoading(false);
        logAppCode(CUSTOMER_ERROR_LINE_USER_ID_MISSING);
        setFailureCode(CUSTOMER_ERROR_LINE_USER_ID_MISSING);
      }
    }

    initLiff();
  }, [searchParams]);

  useEffect(() => {
    if (!lineUserId || !liffInitialized) return;
    let isMounted = true;
    async function loadToken() {
      setLoading(true);
      setFriendRequired(false);
      setReservationSuspended(false);
      try {
        console.log(`[ReserveLayout] Requesting token for line_user_id: ${lineUserId}`);
        const tokenData = await issueCustomerToken(lineUserId!);
        console.log(`[ReserveLayout] Token received successfully`);
        if (isMounted) {
          setCustomerToken(tokenData.token);
          setLoading(false);
        }
      } catch (err) {
        if (isMounted) {
          if (isReservationSuspendedError(err)) {
            logAppCode(EDGE_ERROR_RESERVATION_SUSPENDED);
            setReservationSuspended(true);
            setFailureCode(null);
          } else if (isFriendRequiredError(err)) {
            logAppCode(EDGE_ERROR_FRIEND_REQUIRED);
            setFriendRequired(true);
            setFailureCode(null);
          } else if (err instanceof CustomerFlowError) {
            logAppCode(err.code);
            setFailureCode(err.code);
          } else {
            logAppCode(EDGE_ERROR_TOKEN_ISSUE_FAILED);
            setFailureCode(EDGE_ERROR_TOKEN_ISSUE_FAILED);
          }
          setLoading(false);
        }
      }
    }
    loadToken();
    return () => {
      isMounted = false;
    };
  }, [lineUserId, liffInitialized]);

  useEffect(() => {
    if (loading || friendRequired || reservationSuspended || failureCode) return;
    if (!lineUserId || !customerToken) logAppCode(CUSTOMER_ERROR_LINE_USER_ID_MISSING);
  }, [loading, friendRequired, reservationSuspended, failureCode, lineUserId, customerToken]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-slate-900 mx-auto mb-4"></div>
          <p className="text-slate-600">読み込み中...</p>
        </div>
      </div>
    );
  }

  async function retryAfterFriendAdded() {
    const tokenData = await issueCustomerToken(lineUserId!);
    setCustomerToken(tokenData.token);
    setFriendRequired(false);
  }

  if (reservationSuspended) {
    return <ReserveReservationSuspendedScreen />;
  }

  if (friendRequired) {
    return <ReserveFriendRequiredScreen onRetry={retryAfterFriendAdded} />;
  }

  const failureMessage = failureCode
    ? customerErrorMessage(failureCode)
    : customerErrorMessage(CUSTOMER_ERROR_LINE_USER_ID_MISSING);

  if (failureCode || !lineUserId || !customerToken) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-xl shadow-sm p-6 text-center">
          <div className="text-4xl mb-4">⚠️</div>
          <h1 className="text-xl font-bold text-slate-900 mb-2">エラー</h1>
          {failureMessage ? <p className="text-slate-600 mb-4">{failureMessage}</p> : null}
          <p className="text-sm text-slate-500 mb-6">
            セッションの有効期限が切れた可能性があります。LINEアプリから再度アクセスして、最初からやり直してください。
          </p>
          <a
            href="https://line.me/"
            className="inline-flex items-center justify-center rounded-xl bg-slate-900 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
          >
            LINEに戻る
          </a>
        </div>
      </div>
    );
  }

  return (
    <CustomerFontSizeProvider>
      <ReservationProvider
        initialLineUserId={lineUserId}
        initialCustomerToken={customerToken}
      >
        {children}
      </ReservationProvider>
    </CustomerFontSizeProvider>
  );
}

export default function ReserveLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-slate-900 mx-auto mb-4"></div>
          <p className="text-slate-600">読み込み中...</p>
        </div>
      </div>
    }>
      <ReserveLayoutContent>
        {children}
      </ReserveLayoutContent>
    </Suspense>
  );
}
