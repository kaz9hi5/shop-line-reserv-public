import { EDGE_ERROR_GATE_UNKNOWN, EDGE_WARNING_GATE_SCHEMA_CACHE } from "../error-codes.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SupabaseAdmin = any;

export function normalizeManagerNameInput(raw: unknown): string {
  return String(raw ?? "")
    .normalize("NFKC")
    .replace(/\u3000/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isSchemaCacheRetryableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const maybe = error as { code?: string; message?: string };
  return maybe.code === "PGRST002" || (maybe.message ?? "").includes("schema cache");
}

function formatGateAddIpUserError(error: unknown): string {
  if (isSchemaCacheRetryableError(error)) {
    return EDGE_WARNING_GATE_SCHEMA_CACHE;
  }
  if (error instanceof Error) return error.message;
  try {
    return JSON.stringify(error);
  } catch {
    return EDGE_ERROR_GATE_UNKNOWN;
  }
}

export type GateAddIpParams = {
  p_ip?: unknown;
  p_device_fingerprint?: unknown;
  p_manager_name?: unknown;
};

export type GateAddIpResult = { success: boolean; error?: string };

export async function handleGateAddAllowedIp(
  supabase: SupabaseAdmin,
  rpcParams: GateAddIpParams | undefined,
): Promise<GateAddIpResult> {
  const normalizedInputManagerName = normalizeManagerNameInput(rpcParams?.p_manager_name);
  const targetIp = rpcParams?.p_ip ? String(rpcParams.p_ip).trim() : "";
  const targetFp = rpcParams?.p_device_fingerprint ? String(rpcParams.p_device_fingerprint).trim() : "";

  if (!targetIp) {
    return { success: false, error: "IPアドレスが取得できませんでした" };
  }
  if (!normalizedInputManagerName) {
    return { success: false, error: "パスワードを入力してください" };
  }

  let managerFetchResult: Array<{ name?: string | null }> = [];
  try {
    const { data: rows, error: fetchError } = await supabase
      .from("staff")
      .select("name")
      .eq("role", "manager")
      .is("deleted_at", null)
      .limit(50);
    if (fetchError) throw fetchError;
    managerFetchResult = rows ?? [];
  } catch (managerFetchErr) {
    return { success: false, error: formatGateAddIpUserError(managerFetchErr) };
  }

  const matched = managerFetchResult.some((row) => {
    const normalizedRowName = normalizeManagerNameInput(row?.name ?? "");
    return normalizedRowName.length > 0 && normalizedRowName === normalizedInputManagerName;
  });

  if (!matched) {
    return { success: false, error: "パスワードが一致しません" };
  }

  const upsertPayload: Record<string, unknown> = { ip: targetIp };
  if (targetFp) {
    upsertPayload.device_fingerprint = targetFp;
  }

  try {
    const { error: upsertError } = await supabase
      .from("admin_allowed_ips")
      .upsert(upsertPayload, { onConflict: "ip" });
    if (upsertError) throw upsertError;
  } catch (upsertErr) {
    return { success: false, error: formatGateAddIpUserError(upsertErr) };
  }

  return { success: true };
}
