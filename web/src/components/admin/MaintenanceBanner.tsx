"use client";

import { useEffect, useState } from "react";
import {
  fetchAllMaintenanceStatus,
  filterActiveMaintenance,
  getAffectedComponentLabels,
  getMaintenanceSummary,
  getServiceName,
  getStatusLabel,
  isMaintenanceStatusFetchingConfigured,
  type MaintenanceInfo
} from "@/lib/maintenance-status";

export function MaintenanceBanner() {
  const configured = isMaintenanceStatusFetchingConfigured();
  const [maintenances, setMaintenances] = useState<MaintenanceInfo[]>([]);

  useEffect(() => {
    if (!configured) return;

    let mounted = true;
    let intervalId: NodeJS.Timeout | null = null;

    const fetchMaintenance = async () => {
      try {
        const allMaintenances = await fetchAllMaintenanceStatus();
        if (!mounted) return;

        const activeMaintenances = filterActiveMaintenance(allMaintenances);
        setMaintenances(activeMaintenances);
      } catch (err) {
        if (!mounted) return;
        console.error("Failed to fetch maintenance status:", err);
      }
    };

    // 初回取得
    fetchMaintenance();

    // 5分ごとに更新
    intervalId = setInterval(() => {
      fetchMaintenance();
    }, 5 * 60 * 1000);

    return () => {
      mounted = false;
      if (intervalId) {
        clearInterval(intervalId);
      }
    };
  }, [configured]);

  // 期限切れチェック用のリアルタイム更新（1分ごと）
  useEffect(() => {
    if (!configured) return;

    let mounted = true;
    const intervalId = setInterval(() => {
      if (!mounted) return;
      const activeMaintenances = filterActiveMaintenance(maintenances);
      if (activeMaintenances.length !== maintenances.length) {
        setMaintenances(activeMaintenances);
      }
    }, 60 * 1000);

    return () => {
      mounted = false;
      clearInterval(intervalId);
    };
  }, [configured, maintenances]);

  if (!configured) {
    return null;
  }

  return (
    <section
      aria-label="メンテナンス情報"
      className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3"
    >
      <p className="text-sm leading-6 text-slate-600">
        予約や LINE メッセージに使う外部サービスのメンテナンス予定です。予定があるときは、影響と確認先を表示します。
      </p>
      {maintenances.length > 0 ? (
        <div className="mt-3 space-y-2">
          {maintenances.map((maint) => {
            const summary = getMaintenanceSummary(maint);
            const affectedLabels = getAffectedComponentLabels(maint.affectedComponents);
            const fallbackImpact =
              affectedLabels.length > 0 ? `影響: ${affectedLabels.join("、")}` : null;
            const impactLine = summary ? `影響: ${summary.impact}` : fallbackImpact;
            const actionLine = summary ? `すべきこと: ${summary.action}` : null;

            return (
              <div
                key={maint.id}
                className="rounded-xl border border-yellow-200 bg-yellow-50 px-4 py-3 text-yellow-800"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold">
                        {getServiceName(maint.service)} メンテナンス
                      </span>
                      <span className="text-xs rounded-full bg-white/70 px-2 py-0.5">
                        {getStatusLabel(maint.status)}
                      </span>
                    </div>
                    {impactLine ? <div className="text-sm">{impactLine}</div> : null}
                    {actionLine ? <div className="text-sm">{actionLine}</div> : null}
                  </div>
                  <a
                    href={maint.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="whitespace-nowrap text-xs font-semibold underline hover:no-underline"
                  >
                    詳細を見る
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
