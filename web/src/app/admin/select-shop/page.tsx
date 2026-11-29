"use client";

import { Card } from "@/components/ui/Card";
import {
  getStoredCurrentShopId,
  listMyAdminShops,
  setStoredCurrentShopId,
  type AdminUserShop,
} from "@/lib/admin-auth-flow";
import { setCurrentShopIdForProxy } from "@/lib/client-current-shop-for-proxy";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

export default function AdminSelectShopPage() {
  const router = useRouter();
  const [shops, setShops] = useState<AdminUserShop[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        setLoading(true);
        setError(null);
        const rows = await listMyAdminShops();
        if (cancelled) return;
        setShops(rows);

        if (rows.length === 1) {
          setStoredCurrentShopId(rows[0].shop_id);
          setCurrentShopIdForProxy(rows[0].shop_id);
          router.replace("/admin");
          return;
        }

        const stored = getStoredCurrentShopId();
        if (stored && rows.some((row) => row.shop_id === stored)) {
          setCurrentShopIdForProxy(stored);
          router.replace("/admin");
        }
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "店舗一覧の取得に失敗しました。");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const hasShops = useMemo(() => shops.length > 0, [shops]);

  if (loading) {
    return (
      <Card title="店舗情報の取得中">
        <p className="text-sm leading-6 text-slate-700">所属店舗を確認しています...</p>
      </Card>
    );
  }

  if (error) {
    return (
      <Card title="店舗情報の取得エラー">
        <p className="text-sm leading-6 text-slate-700">{error}</p>
      </Card>
    );
  }

  if (!hasShops) {
    return (
      <Card title="権限エラー">
        <p className="text-sm leading-6 text-slate-700">
          所属店舗が見つかりませんでした。店長にアカウント設定を確認してください。
        </p>
      </Card>
    );
  }

  return (
    <Card title="店舗を選択">
      <p className="mb-3 text-sm leading-6 text-slate-700">
        複数店舗に所属しています。利用する管理画面を選択してください。
      </p>
      <div className="space-y-2">
        {shops.map((shop) => (
          <button
            key={shop.shop_id}
            type="button"
            onClick={() => {
              setStoredCurrentShopId(shop.shop_id);
              setCurrentShopIdForProxy(shop.shop_id);
              router.replace("/admin");
            }}
            className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-sm text-slate-800 shadow-sm hover:bg-slate-50"
          >
            <span className="font-semibold">{shop.shop_id}</span>
            <span className="text-xs text-slate-500">{shop.role}</span>
          </button>
        ))}
      </div>
    </Card>
  );
}
