"use client";

import { useEffect, useId, useRef, useState } from "react";
import { callRpc } from "@/lib/admin-db-proxy";

const MIN_CANCEL_COUNT = 3;

type FrequentCancelCustomer = {
  line_user_id: string;
  name: string | null;
  line_display_name: string | null;
  cancel_count: number;
  last_arrived_at: string | null;
  reservation_suspended: boolean;
};

const lastVisitDateFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  month: "numeric",
  day: "numeric"
});

function formatLastVisitDate(value: string | null): string {
  if (!value) return "無し";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "無し";
  const parts = lastVisitDateFormat.formatToParts(date);
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  if (!month || !day) return "無し";
  return `${month}月${day}日`;
}

function LabeledValue({
  label,
  value,
  emphasize = false
}: {
  label: string;
  value: string;
  emphasize?: boolean;
}) {
  return (
    <div className="flex min-w-0 items-baseline gap-x-2">
      <dt className="shrink-0 text-slate-500">{label}</dt>
      <dd
        className={`min-w-0 truncate ${emphasize ? "font-semibold text-slate-900" : "text-slate-800"}`}
      >
        {value}
      </dd>
    </div>
  );
}

type FrequentCancelCustomersProps = {
  refreshKey: number;
};

function FrequentCancelCustomerList({
  customers,
  pendingLineUserId,
  onToggleSuspended
}: {
  customers: FrequentCancelCustomer[];
  pendingLineUserId: string | null;
  onToggleSuspended: (customer: FrequentCancelCustomer) => void;
}) {
  return (
    <ul className="mt-3 divide-y divide-slate-100">
      {customers.map((customer) => {
        const name = customer.name?.trim() || "未登録";
        const lineDisplayName = customer.line_display_name?.trim() || "—";
        const suspended = customer.reservation_suspended === true;
        const pending = pendingLineUserId === customer.line_user_id;
        return (
          <li key={customer.line_user_id} className="py-2">
            <div className="space-y-1 text-sm">
              <dl className="flex min-w-0 items-baseline gap-x-4">
                <LabeledValue label="お名前" value={name} emphasize />
                <LabeledValue label="LINE名" value={lineDisplayName} />
              </dl>
              <div className="flex min-w-0 items-center gap-x-4">
                <dl className="flex min-w-0 items-baseline gap-x-4">
                  <LabeledValue label="回数" value={`${customer.cancel_count}回`} emphasize />
                  <LabeledValue label="前回" value={formatLastVisitDate(customer.last_arrived_at)} />
                  <LabeledValue label="予約" value={suspended ? "停止中" : "受付中"} emphasize />
                </dl>
                <button
                  type="button"
                  disabled={pendingLineUserId !== null}
                  onClick={() => onToggleSuspended(customer)}
                  className="ml-auto shrink-0 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {pending ? "更新中..." : suspended ? "予約を再開する" : "予約を止める"}
                </button>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function FrequentCancelCustomers({ refreshKey }: FrequentCancelCustomersProps) {
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [customers, setCustomers] = useState<FrequentCancelCustomer[]>([]);
  const [pendingLineUserId, setPendingLineUserId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [openMode, setOpenMode] = useState<"hover" | "click" | null>(null);
  const open = openMode !== null;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const rows = await callRpc<FrequentCancelCustomer[]>("list_customers_cancel_count_at_least", {
          p_min_count: MIN_CANCEL_COUNT
        });
        if (!cancelled) setCustomers(Array.isArray(rows) ? rows : []);
      } catch (error) {
        console.error("[FrequentCancelCustomers] load failed:", error);
        if (!cancelled) setCustomers([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMode(null);
    };
    const onPointerDown = (event: PointerEvent) => {
      const root = rootRef.current;
      if (!root || root.contains(event.target as Node)) return;
      setOpenMode(null);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  async function toggleSuspended(customer: FrequentCancelCustomer) {
    const nextSuspended = customer.reservation_suspended !== true;
    const confirmed = window.confirm(
      nextSuspended
        ? "このお客様の予約を止めますか？予約画面では案内だけが表示されます。"
        : "このお客様の予約を再開しますか？"
    );
    if (!confirmed) return;

    setPendingLineUserId(customer.line_user_id);
    setActionError(null);
    try {
      await callRpc("set_line_user_reservation_suspended", {
        p_line_user_id: customer.line_user_id,
        p_suspended: nextSuspended
      });
      setCustomers((current) =>
        current
          .map((row) =>
            row.line_user_id === customer.line_user_id
              ? { ...row, reservation_suspended: nextSuspended }
              : row
          )
          .filter((row) => row.cancel_count >= MIN_CANCEL_COUNT || row.reservation_suspended)
      );
    } catch (error) {
      console.error("[FrequentCancelCustomers] suspend update failed:", error);
      setActionError("予約停止の更新に失敗しました。もう一度お試しください。");
    } finally {
      setPendingLineUserId(null);
    }
  }

  if (customers.length === 0) return null;

  return (
    <div
      ref={rootRef}
      className="relative mb-4"
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse") return;
        setOpenMode((mode) => (mode === "click" ? "click" : "hover"));
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== "mouse") return;
        setOpenMode((mode) => (mode === "click" ? "click" : null));
      }}
    >
      <button
        type="button"
        className="text-left text-sm font-semibold text-slate-800 underline decoration-slate-300 underline-offset-4 hover:decoration-slate-500"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          setOpenMode((mode) => (mode === "click" ? null : "click"));
        }}
      >
        キャンセルが3回以上、または予約停止中のお客様を表示します（{customers.length}人）
      </button>
      {open ? (
        <div
          id={panelId}
          role="region"
          aria-label="キャンセルが3回以上、または予約停止中のお客様"
          className="absolute left-0 right-0 z-30 mt-2 max-h-[50vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 shadow-lg"
        >
          <p className="text-xs leading-5 text-slate-600">
            前回の来店確認から数えたキャンセル回数です。来店を押すと回数は0に戻ります。予約停止は残ります。
          </p>
          <p className="mt-2 text-xs leading-5 text-slate-600">
            いたずら予約と判断したら「予約を止める」を押してください。止めたお客様は予約画面で案内だけが表示され、予約・変更・キャンセルはできません。すでに入っている予約は、この管理画面からキャンセルしてください。「予約を再開する」で再び受け付けます。
          </p>
          {actionError ? <p className="mt-2 text-xs text-red-700">{actionError}</p> : null}
          <FrequentCancelCustomerList
            customers={customers}
            pendingLineUserId={pendingLineUserId}
            onToggleSuspended={(customer) => {
              void toggleSuspended(customer);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
