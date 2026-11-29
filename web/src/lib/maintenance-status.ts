/**
 * 各サービスのメンテナンス情報を取得するユーティリティ
 * DBを使わず、クライアント側で直接Status APIを取得
 */

export interface MaintenanceInfo {
  id: string;
  service: "supabase" | "vercel" | "line";
  name: string;
  status: "scheduled" | "in_progress" | "completed";
  scheduledFor?: string; // ISO 8601形式
  scheduledUntil?: string; // ISO 8601形式
  impact: "none" | "minor" | "major" | "critical";
  url: string;
  affectedComponents?: Array<{ id: string; name: string }>;
  /** タイトル・incident 本文を連結したもの（リージョン判定のみ。UIには出さない） */
  regionScanText?: string;
}

type MaintenanceSummary = {
  change: string;
  impact: string;
  action: string;
};

const maintenanceSummaryMap: Record<string, MaintenanceSummary> = {
  "supabase:z3qp8rln72pl": {
    change: "Supabaseのバックアップ方式を新方式へ移行",
    impact:
      "Postgresの再起動が発生するため、数秒程度のダウンタイムが発生。既存のDB接続やコネクションプーラー接続が切れる可能性あり（再接続推奨）",
    action: "特になし"
  }
};

/**
 * Supabase / Vercel は環境変数が未定義・空・形式不正のとき、そのサービスの Status は取得しない。
 * LINE は NEXT_PUBLIC_MAINTENANCE_LINE_ENABLED が true / 1 のときのみ取得する。
 * いずれも有効でないときは外部 Status API / RSS にアクセスしない。
 *
 * NEXT_PUBLIC_* はクライアントで参照するため必須。
 */

const SUPABASE_AWS_REGION_TOKEN_RE = /^[a-z]{2}-[a-z0-9]+-\d+$/i;
const VERCEL_POP_TOKEN_RE = /^[A-Za-z]{3}\d+$/;

function parseValidatedSupabaseRegionsEnv(raw: string | undefined): ReadonlySet<string> | null {
  if (raw === undefined || raw.trim() === "") return null;
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (parts.length === 0 || !parts.every((p) => SUPABASE_AWS_REGION_TOKEN_RE.test(p))) {
    return null;
  }
  return new Set(parts.map((p) => p.toLowerCase()));
}

function parseValidatedVercelPopsEnv(raw: string | undefined): ReadonlySet<string> | null {
  if (raw === undefined || raw.trim() === "") return null;
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (parts.length === 0 || !parts.every((p) => VERCEL_POP_TOKEN_RE.test(p))) {
    return null;
  }
  return new Set(parts.map((p) => p.toUpperCase()));
}

function isLineMaintenanceEnabled(): boolean {
  const v = process.env.NEXT_PUBLIC_MAINTENANCE_LINE_ENABLED;
  return v === "true" || v === "1";
}

const resolvedSupabaseAwsRegions = parseValidatedSupabaseRegionsEnv(
  process.env.NEXT_PUBLIC_MAINTENANCE_SUPABASE_AWS_REGIONS
);
const resolvedVercelPops = parseValidatedVercelPopsEnv(process.env.NEXT_PUBLIC_MAINTENANCE_VERCEL_POPS);

/** メンテナンス情報の取得が一部でも有効か（無効ならバナーは外部に問い合わせない） */
export function isMaintenanceStatusFetchingConfigured(): boolean {
  return (
    resolvedSupabaseAwsRegions !== null || resolvedVercelPops !== null || isLineMaintenanceEnabled()
  );
}

function normalizeImpact(raw: unknown): MaintenanceInfo["impact"] {
  if (raw === "major" || raw === "critical" || raw === "minor" || raw === "none") {
    return raw;
  }
  return "minor";
}

function buildRegionScanText(
  name: string,
  incidentUpdates: Array<{ body?: string }> | undefined
): string {
  const bodies = (incidentUpdates ?? []).map((u) => u.body ?? "").join("\n");
  return [name, bodies].filter(Boolean).join("\n");
}

function mergeAffectedComponents(
  fromIncidents: Array<{ id: string; name: string }> | undefined,
  topLevel: Array<{ id?: string; name?: string }> | undefined
): Array<{ id: string; name: string }> | undefined {
  const byId = new Map<string, { id: string; name: string }>();
  for (const c of fromIncidents ?? []) {
    byId.set(c.id, c);
  }
  for (const c of topLevel ?? []) {
    const id = c.id?.trim();
    const name = c.name?.trim();
    if (id && name) byId.set(id, { id, name });
  }
  const arr = [...byId.values()];
  return arr.length > 0 ? arr : undefined;
}

function uniqueLowercased(strings: string[]): string[] {
  return [...new Set(strings.map((s) => s.toLowerCase()))];
}

function extractAwsRegionsFromText(text: string): string[] {
  const m = [...text.matchAll(/\b(?:ap|eu|us|ca|sa|me|af)-[a-z0-9]+-\d+\b/gi)];
  return m.length > 0 ? uniqueLowercased(m.map((x) => x[0])) : [];
}

function extractVercelPopCodesFromText(text: string): string[] {
  const m = [...text.matchAll(/\b[A-Z]{3}\d+\b/g)];
  return m.length > 0 ? [...new Set(m.map((x) => x[0].toUpperCase()))] : [];
}

function isSupabaseRegionalComponentName(name: string): boolean {
  return /^[a-z]{2}-[a-z0-9]+-\d+$/i.test(name.trim());
}

/** 例: "HND1 - Tokyo, Japan" */
function isVercelColocationComponentName(name: string): boolean {
  return /^[A-Za-z]{3}\d+\s*-\s*/.test(name.trim());
}

/**
 * Vercel Status APIからメンテナンス情報を取得
 */
async function fetchVercelMaintenance(): Promise<MaintenanceInfo[]> {
  try {
    const response = await fetch("https://www.vercel-status.com/api/v2/summary.json", {
      cache: "no-store" // クライアント側では常に最新情報を取得
    });

    if (!response.ok) {
      console.error("Vercel Status API error:", response.status);
      return [];
    }

    const data = await response.json();
    const maintenances: MaintenanceInfo[] = [];

    // scheduled_maintenancesから取得
    if (data.scheduled_maintenances) {
      for (const maint of data.scheduled_maintenances) {
        if (maint.status === "scheduled" || maint.status === "in_progress") {
          const fromUpdates = extractAffectedComponents(maint.incident_updates);
          const affectedComponents = mergeAffectedComponents(fromUpdates, maint.components);
          const regionScanText = buildRegionScanText(maint.name, maint.incident_updates);
          maintenances.push({
            id: maint.id,
            service: "vercel",
            name: maint.name,
            status: maint.status,
            scheduledFor: maint.scheduled_for,
            scheduledUntil: maint.scheduled_until,
            impact: normalizeImpact(maint.impact),
            url: maint.shortlink || "https://www.vercel-status.com/",
            affectedComponents,
            regionScanText
          });
        }
      }
    }

    return maintenances;
  } catch (error) {
    console.error("Failed to fetch Vercel maintenance:", error);
    return [];
  }
}

/**
 * Supabase Status Pageからメンテナンス情報を取得
 * RSS feedをパースする方法も検討可能だが、ここでは簡易的にStatus page APIを使用
 */
async function fetchSupabaseMaintenance(): Promise<MaintenanceInfo[]> {
  try {
    // Supabase Status Page API (Atlassian Statuspage)
    const response = await fetch("https://status.supabase.com/api/v2/summary.json", {
      cache: "no-store"
    });

    if (!response.ok) {
      console.error("Supabase Status API error:", response.status);
      return [];
    }

    const data = await response.json();
    const maintenances: MaintenanceInfo[] = [];

    // scheduled_maintenancesから取得
    if (data.scheduled_maintenances) {
      for (const maint of data.scheduled_maintenances) {
        if (maint.status === "scheduled" || maint.status === "in_progress") {
          const fromUpdates = extractAffectedComponents(maint.incident_updates);
          const affectedComponents = mergeAffectedComponents(fromUpdates, maint.components);
          const regionScanText = buildRegionScanText(maint.name, maint.incident_updates);
          maintenances.push({
            id: maint.id,
            service: "supabase",
            name: maint.name,
            status: maint.status,
            scheduledFor: maint.scheduled_for,
            scheduledUntil: maint.scheduled_until,
            impact: normalizeImpact(maint.impact),
            url: maint.shortlink || "https://status.supabase.com/",
            affectedComponents,
            regionScanText
          });
        }
      }
    }

    return maintenances;
  } catch (error) {
    console.error("Failed to fetch Supabase maintenance:", error);
    return [];
  }
}

/**
 * LINE API Statusからメンテナンス情報を取得
 * LINE API StatusはRSS feedのみのため、簡易的な実装
 */
async function fetchLineMaintenance(): Promise<MaintenanceInfo[]> {
  try {
    // 簡易実装: LINE API StatusのRSS feedを取得してパース
    const response = await fetch("https://api.line-status.info/history.atom", {
      cache: "no-store"
    });

    if (!response.ok) {
      console.error("LINE Status RSS error:", response.status);
      return [];
    }

    const xmlText = await response.text();
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlText, "text/xml");

    const entries = xmlDoc.querySelectorAll("entry");
    const maintenances: MaintenanceInfo[] = [];
    const keywords = ["messaging api", "push", "webhook", "メッセージ", "プッシュ", "ウェブフック", "Messaging API"];

    entries.forEach((entry) => {
      const title = entry.querySelector("title")?.textContent || "";
      const link = entry.querySelector("link")?.getAttribute("href") || "https://api.line-status.info/";
      const published = entry.querySelector("published")?.textContent;
      const content = entry.querySelector("content")?.textContent || "";

      const maintenanceRelated =
        title.toLowerCase().includes("maintenance") ||
        title.includes("メンテナンス") ||
        content.toLowerCase().includes("maintenance") ||
        content.includes("メンテナンス");

      const keywordMatched = keywords.some((keyword) => {
        const lower = keyword.toLowerCase();
        return (
          title.toLowerCase().includes(lower) ||
          content.toLowerCase().includes(lower) ||
          title.includes(keyword) ||
          content.includes(keyword)
        );
      });

      if (maintenanceRelated && keywordMatched) {
        const scheduledUntil = published ? new Date(published).toISOString() : undefined;

        maintenances.push({
          id: link,
          service: "line",
          name: title,
          status: "scheduled",
          scheduledUntil,
          impact: "minor",
          url: link,
          affectedComponents: [{ id: "messaging-api", name: "Messaging API" }]
        });
      }
    });

    return maintenances;
  } catch (error) {
    console.error("Failed to fetch LINE maintenance:", error);
    return [];
  }
}

/**
 * すべてのサービスのメンテナンス情報を取得
 */
export async function fetchAllMaintenanceStatus(): Promise<MaintenanceInfo[]> {
  const fetchSupabase = resolvedSupabaseAwsRegions !== null;
  const fetchVercel = resolvedVercelPops !== null;
  const fetchLine = isLineMaintenanceEnabled();

  if (!fetchSupabase && !fetchVercel && !fetchLine) {
    return [];
  }

  try {
    const [vercel, supabase, line] = await Promise.all([
      fetchVercel ? fetchVercelMaintenance() : Promise.resolve([]),
      fetchSupabase ? fetchSupabaseMaintenance() : Promise.resolve([]),
      fetchLine ? fetchLineMaintenance() : Promise.resolve([])
    ]);

    return [...vercel, ...supabase, ...line];
  } catch (error) {
    console.error("Failed to fetch maintenance status:", error);
    return [];
  }
}

/**
 * 期限が過ぎていないメンテナンス情報のみをフィルタリング
 */
export function filterActiveMaintenance(maintenances: MaintenanceInfo[]): MaintenanceInfo[] {
  const now = new Date();

  return maintenances.filter((maint) => {
    if (!shouldNotifyMaintenance(maint)) {
      return false;
    }

    // scheduledUntilが設定されている場合、期限をチェック
    if (maint.scheduledUntil) {
      const until = new Date(maint.scheduledUntil);
      return until > now;
    }

    // scheduledUntilが設定されていない場合、scheduledForをチェック
    if (maint.scheduledFor) {
      const scheduled = new Date(maint.scheduledFor);
      return scheduled >= now || maint.status !== "completed";
    }

    return maint.status !== "completed";
  });
}

function extractAffectedComponents(
  incidentUpdates: Array<{ affected_components?: Array<{ code?: string; name?: string }> }> | undefined
): Array<{ id: string; name: string }> | undefined {
  if (!incidentUpdates || incidentUpdates.length === 0) {
    return undefined;
  }

  const latestWithComponents = [...incidentUpdates]
    .reverse()
    .find((update) => update.affected_components && update.affected_components.length > 0);

  if (!latestWithComponents?.affected_components) {
    return undefined;
  }

  const components = latestWithComponents.affected_components
    .map((component) => {
      const id = component.code?.trim();
      const name = component.name?.trim();
      if (!id || !name) return null;
      return { id, name };
    })
    .filter((component): component is { id: string; name: string } => component !== null);

  return components.length > 0 ? components : undefined;
}

function shouldNotifySupabaseMaintenance(maint: MaintenanceInfo): boolean {
  if (!resolvedSupabaseAwsRegions) return false;

  const scan = maint.regionScanText ?? maint.name;
  const regionsInText = extractAwsRegionsFromText(scan);
  if (regionsInText.length > 0) {
    return regionsInText.some((r) => resolvedSupabaseAwsRegions.has(r));
  }

  const components = maint.affectedComponents ?? [];
  const regionalComponents = components.filter((c) => isSupabaseRegionalComponentName(c.name));
  if (regionalComponents.length > 0) {
    return regionalComponents.some((c) => resolvedSupabaseAwsRegions.has(c.name.toLowerCase()));
  }

  const affectedNames = new Set(components.map((c) => c.name.toLowerCase()));
  const affectedIds = new Set(components.map((c) => c.id.toLowerCase()));

  const supabaseTargets = [
    { id: "mvs609wqrsf7", name: "edge functions" },
    { id: "yz6pcnlscwpb", name: "database" },
    { id: "l3gnd4rfxc2y", name: "realtime" }
  ];

  if (supabaseTargets.some((t) => affectedIds.has(t.id) || affectedNames.has(t.name))) {
    return true;
  }

  if (components.length > 0) {
    return true;
  }

  return maint.impact === "major" || maint.impact === "critical";
}

function vercelColocationMatchesTargetPop(componentName: string): boolean {
  if (!resolvedVercelPops) return false;
  const prefix = componentName.trim().match(/^([A-Za-z]{3}\d+)/)?.[1]?.toUpperCase();
  return Boolean(prefix && resolvedVercelPops.has(prefix));
}

function shouldNotifyVercelMaintenance(maint: MaintenanceInfo): boolean {
  if (!resolvedVercelPops) return false;

  const scan = maint.regionScanText ?? maint.name;
  const popsInText = extractVercelPopCodesFromText(scan);
  if (popsInText.length > 0) {
    return popsInText.some((p) => resolvedVercelPops.has(p));
  }

  const components = maint.affectedComponents ?? [];
  const colocation = components.filter((c) => isVercelColocationComponentName(c.name));
  if (colocation.length > 0) {
    return colocation.some((c) => vercelColocationMatchesTargetPop(c.name));
  }

  return true;
}

export function shouldNotifyMaintenance(maint: MaintenanceInfo): boolean {
  if (maint.service === "supabase") {
    return shouldNotifySupabaseMaintenance(maint);
  }

  if (maint.service === "vercel") {
    return shouldNotifyVercelMaintenance(maint);
  }

  const affectedNames = new Set(
    (maint.affectedComponents ?? []).map((component) => component.name.toLowerCase())
  );
  const affectedIds = new Set(
    (maint.affectedComponents ?? []).map((component) => component.id.toLowerCase())
  );

  if (maint.service === "line") {
    const matched =
      affectedNames.has("messaging api") ||
      affectedIds.has("messaging-api") ||
      maint.name.toLowerCase().includes("messaging api") ||
      maint.name.toLowerCase().includes("push") ||
      maint.name.toLowerCase().includes("webhook");

    if (matched) return true;
  }

  return maint.impact === "major" || maint.impact === "critical";
}

/**
 * サービス名を日本語に変換
 */
export function getServiceName(service: MaintenanceInfo["service"]): string {
  switch (service) {
    case "supabase":
      return "Supabase";
    case "vercel":
      return "Vercel";
    case "line":
      return "LINE";
    default:
      return service;
  }
}

/**
 * 影響度を日本語に変換
 */
export function getImpactLabel(impact: MaintenanceInfo["impact"]): string {
  switch (impact) {
    case "none":
      return "影響なし";
    case "minor":
      return "軽微";
    case "major":
      return "重大";
    case "critical":
      return "致命的";
    default:
      return impact;
  }
}

/**
 * ステータスを日本語に変換
 */
export function getStatusLabel(status: MaintenanceInfo["status"]): string {
  switch (status) {
    case "scheduled":
      return "予定";
    case "in_progress":
      return "実施中";
    case "completed":
      return "完了";
    default:
      return status;
  }
}

const componentLabelMap: Record<string, string> = {
  "edge functions": "エッジ関数",
  database: "データベース",
  realtime: "リアルタイム",
  storage: "ストレージ",
  auth: "認証",
  "messaging api": "メッセージ送信",
  webhook: "Webhook",
  "webhook api": "Webhook"
};

export function getAffectedComponentLabels(components: MaintenanceInfo["affectedComponents"]): string[] {
  if (!components || components.length === 0) return [];

  const labels = components.map((component) => {
    const key = component.name.toLowerCase();
    return componentLabelMap[key] ?? component.name;
  });

  return Array.from(new Set(labels));
}

export function getMaintenanceSummary(maint: MaintenanceInfo): MaintenanceSummary | null {
  const direct = maintenanceSummaryMap[`${maint.service}:${maint.id}`];
  if (direct) return direct;

  if (maint.service === "supabase" && maint.name.includes("Upgrading Project Backup Methods")) {
    return maintenanceSummaryMap["supabase:z3qp8rln72pl"] ?? null;
  }

  return null;
}
