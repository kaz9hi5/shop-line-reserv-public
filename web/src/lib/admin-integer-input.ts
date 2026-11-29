/** 管理画面: 0 埋めを避ける非負整数入力（空文字は未入力） */
export function formatAdminIntegerField(mode: "create" | "edit", value: number | undefined | null): string {
  if (mode === "create") return "";
  if (value == null || !Number.isFinite(value)) return "";
  return String(Math.trunc(value));
}

export function parseAdminNonNegativeInteger(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n < 0) return null;
  return n;
}

export function sanitizeAdminIntegerInput(raw: string): string {
  return raw.replace(/[^\d]/g, "");
}
