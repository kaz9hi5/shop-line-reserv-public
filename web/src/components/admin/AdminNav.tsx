"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useState } from "react";
import { getCurrentRole } from "@/lib/admin-db-proxy";

/** グローバルナビ。店長専用リンクは `managerOnly` のみ（設定画面に集約） */
/** 予約一覧はクエリで明示（店長の `/admin` からのリダイレクトと同一 URL にそろえる） */
const SCHEDULE_HREF = "/admin?view=calendar";
const BUSINESS_HOURS_HREF = "/admin/business-hours";
/** 設定は店長ナビから開いたときアクセス許可タブを既定にする */
const SETTINGS_HREF = "/admin/settings?tab=ip-management";

const items: Array<{
  href: string;
  label: string;
  managerOnly?: boolean;
}> = [
  { href: SCHEDULE_HREF, label: "🗒️予約一覧と予約受付" },
  { href: BUSINESS_HOURS_HREF, label: "🗓️営業日と🕰️時間設定" },
  { href: SETTINGS_HREF, label: "⚙️設定", managerOnly: true }
];

export function AdminNav() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [staffRole, setStaffRole] = useState<"manager" | "staff" | null | "loading">("loading");

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const role = await getCurrentRole();
        if (!mounted) return;
        if (role === "manager") setStaffRole("manager");
        else if (role === "staff") setStaffRole("staff");
        else setStaffRole(null);
      } catch (error) {
        console.error("Failed to get admin role:", error);
        if (mounted) setStaffRole(null);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  /** 確定前は店長専用リンクのみ非表示（一般スタッフへの誤表示フラッシュ防止） */
  const visibleItems =
    staffRole === "loading"
      ? items.filter((item) => !item.managerOnly)
      : staffRole === "manager"
        ? items
        : items.filter((item) => !item.managerOnly);

  return (
    <nav className="flex flex-wrap gap-2">
      {visibleItems.map((it) => {
        const onSchedule =
          pathname === "/admin" &&
          (searchParams.get("view") === "calendar" || searchParams.get("view") === null);
        const onBusinessHours = pathname === "/admin/business-hours";
        const active =
          it.href === SCHEDULE_HREF
            ? onSchedule
            : it.href === BUSINESS_HOURS_HREF
              ? onBusinessHours
              : pathname === "/admin/settings";

        return (
          <Fragment key={it.href}>
            <Link
              href={it.href}
              className={[
                "inline-flex items-center justify-center rounded-xl border px-3 py-2 text-center text-xs font-semibold leading-5 shadow-sm",
                "max-w-full whitespace-normal",
                active
                  ? "border-slate-300 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              ].join(" ")}
            >
              {it.label}
            </Link>
          </Fragment>
        );
      })}
    </nav>
  );
}
