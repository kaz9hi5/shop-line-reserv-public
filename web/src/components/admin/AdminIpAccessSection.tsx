"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui/Card";
import { BusyOverlay } from "@/components/ui/BusyOverlay";
import { useAdminAccess } from "@/components/admin/AdminAccessContext";
import {
  getAllowedIps,
  removeAllowedIp as removeAllowedIpDb,
  isIpAllowed
} from "@/lib/access-logs";
import { getActiveStaff, createStaff, deleteStaff, updateStaffName, getCurrentStaffInfo } from "@/lib/staff";
import { listShopAdminUsersForManager, type AdminUserShop } from "@/lib/admin-auth-flow";
import {
  buildExternalLoginInviteUrl,
  issueAdminLineInvite,
} from "@/lib/issue-admin-line-invite";
import { AdminLineInviteModal } from "@/components/admin/AdminLineInviteModal";
import { updateTable } from "@/lib/admin-db-proxy";
import { getBrowserInfo, decodeDeviceFingerprint } from "@/lib/device-fingerprint";
import { INPUT_MAX_LENGTH } from "@/lib/input-validation";
import type { Database } from "@/lib/database.types";
import type { StaffRow } from "@/lib/staff";

type AdminAllowedIp = Database["public"]["Tables"]["admin_allowed_ips"]["Row"];

/** 設定画面「アクセス許可」タブ用（許可 IP・メンバー管理） */
export function AdminIpAccessSection() {
  const { currentIp, isLoading: contextLoading } = useAdminAccess();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [allowedIps, setAllowedIps] = useState<AdminAllowedIp[]>([]);
  const [staffList, setStaffList] = useState<StaffRow[]>([]);
  const [flash, setFlash] = useState<string | null>(null);
  const [currentBrowserInfo, setCurrentBrowserInfo] = useState<{ browser: string; os: string } | null>(null);

  const [staffRows, setStaffRows] = useState<StaffRow[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [newStaffName, setNewStaffName] = useState("");
  const [savingMember, setSavingMember] = useState(false);
  const [staffInfo, setStaffInfo] = useState<{ role: "manager" | "staff" } | null>(null);
  const [adminUsers, setAdminUsers] = useState<AdminUserShop[]>([]);
  const [loadingAdminUsers, setLoadingAdminUsers] = useState(false);
  const [issuingUserId, setIssuingUserId] = useState<string | null>(null);
  const [inviteModal, setInviteModal] = useState<{
    inviteUrl: string;
    expiresAt: string;
    expiresInSec: number;
    targetRole: "manager" | "staff";
  } | null>(null);

  useEffect(() => {
    if (contextLoading || !currentIp) {
      return;
    }

    async function loadData() {
      try {
        setLoading(true);
        let lastErr: unknown;
        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            const ipsData = await getAllowedIps();
            setAllowedIps(ipsData);
            return;
          } catch (err) {
            lastErr = err;
            const errorMsg = err instanceof Error ? err.message : "Unknown error";
            if (errorMsg.includes("Unauthorized") && attempt === 0) {
              await new Promise((r) => window.setTimeout(r, 400));
              continue;
            }
            throw err;
          }
        }
        throw lastErr;
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : "Unknown error";
        if (errorMsg.includes("Unauthorized")) {
          window.location.reload();
          return;
        }
        setFlash(`エラー: ${errorMsg}`);
        console.error("Failed to load allowed IPs:", err);
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [contextLoading, currentIp]);

  useEffect(() => {
    (async () => {
      try {
        const rows = await getActiveStaff();
        setStaffList(rows);
        setStaffRows(rows);
      } catch (err) {
        console.error("Failed to load staff list:", err);
      }
    })();
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const info = await getCurrentStaffInfo();
        if (info && info.role) {
          setStaffInfo({ role: info.role });
        }
      } catch (err) {
        console.error("Failed to load staff info:", err);
      }
    })();
  }, []);

  useEffect(() => {
    async function loadMembers() {
      try {
        setLoadingMembers(true);
        const data = await getActiveStaff();
        setStaffRows(data);
      } catch (err) {
        console.error("Failed to load members:", err);
      } finally {
        setLoadingMembers(false);
      }
    }
    loadMembers();
  }, []);

  useEffect(() => {
    if (!staffInfo || staffInfo.role !== "manager") return;
    let cancelled = false;
    (async () => {
      try {
        setLoadingAdminUsers(true);
        const rows = await listShopAdminUsersForManager();
        if (!cancelled) setAdminUsers(rows);
      } catch (err) {
        console.error("Failed to load admin shop users:", err);
      } finally {
        if (!cancelled) setLoadingAdminUsers(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [staffInfo]);

  useEffect(() => {
    const browserInfo = getBrowserInfo();
    setCurrentBrowserInfo(browserInfo);
  }, []);

  useEffect(() => {
    if (!flash) return;
    const t = window.setTimeout(() => setFlash(null), 5000);
    return () => window.clearTimeout(t);
  }, [flash]);

  const dismissFlash = () => {
    setFlash(null);
  };

  const handleRemoveIp = async (ip: string) => {
    try {
      setSaving(true);
      await removeAllowedIpDb(ip);

      if (currentIp) {
        const stillAllowed = await isIpAllowed(currentIp);
        if (!stillAllowed) {
          window.location.reload();
          return;
        }
      }

      try {
        const ips = await getAllowedIps();
        setAllowedIps(ips);
        setFlash("IPアドレスを削除しました");
      } catch (getErr) {
        const errorMsg = getErr instanceof Error ? getErr.message : "Unknown error";
        if (errorMsg.includes("Unauthorized")) {
          window.location.reload();
          return;
        }
        throw getErr;
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : "Unknown error";
      if (errorMsg.includes("Unauthorized") || (err as { isUnauthorized?: boolean })?.isUnauthorized) {
        window.location.reload();
        return;
      }
      setFlash(`エラー: ${errorMsg}`);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateIpStaffLink = async (ip: string, staffIdOrEmpty: string) => {
    const staffId = staffIdOrEmpty ? staffIdOrEmpty : null;
    try {
      setSaving(true);
      await updateTable<AdminAllowedIp>(
        "admin_allowed_ips",
        {
          staff_id: staffId
        },
        { ip }
      );
      const ips = await getAllowedIps();
      setAllowedIps(ips);
      setFlash("紐づけを更新しました");
    } catch (err) {
      setFlash(`エラー: ${err instanceof Error ? err.message : "紐づけの更新に失敗しました"}`);
    } finally {
      setSaving(false);
    }
  };

  const isManager = staffInfo?.role === "manager";

  const handleIssueInvite = async (user: AdminUserShop) => {
    try {
      setIssuingUserId(user.user_id);
      setSavingMember(true);
      setFlash(null);
      const result = await issueAdminLineInvite(user.user_id);
      const inviteUrl = buildExternalLoginInviteUrl(result.invite_token);
      setInviteModal({
        inviteUrl,
        expiresAt: result.expires_at,
        expiresInSec: result.expires_in_sec,
        targetRole: user.role,
      });
      const rows = await listShopAdminUsersForManager();
      setAdminUsers(rows);
      setFlash(
        "招待リンクを発行しました。対象者には公式 LINE アカウントの友だち追加をあらかじめ依頼してください（招待だけでは友だちにはなりません）。"
      );
    } catch (e) {
      const message = e instanceof Error ? e.message.trim() : "";
      if (message) setFlash(`エラー: ${message}`);
    } finally {
      setIssuingUserId(null);
      setSavingMember(false);
    }
  };

  const shortUserId = (id: string) => `${id.slice(0, 8)}…`;

  return (
    <div className="space-y-4">
      <BusyOverlay
        active={saving || savingMember || !!issuingUserId}
        label={saving ? "保存中..." : savingMember ? "保存中..." : issuingUserId ? "保存中..." : ""}
      />
      {flash ? (
        <div className="sticky top-3 z-40">
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-lg ring-1 ring-black/10">
            <div className="min-w-0 truncate">{flash}</div>
            <button
              type="button"
              onClick={dismissFlash}
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-white/80 hover:bg-white/10"
              aria-label="閉じる"
            >
              ×
            </button>
          </div>
        </div>
      ) : null}

      <Card title="IPアドレス管理">
        <p className="text-sm leading-6 text-slate-600">
          管理画面へのアクセスを許可する IP アドレスを管理します。現在のIPアドレスを確認して、必要に応じて許可リストに追加してください。
        </p>

        <div className="mt-4 flex flex-col gap-4">
          <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/70">
            <div className="text-sm font-semibold text-slate-800">現在のIPアドレス</div>
            <p className="mt-1 text-sm text-slate-600">自動検出されたIPアドレスとブラウザ情報を表示します。</p>
            <div className="mt-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
              {contextLoading ? (
                <div className="text-sm text-slate-500">取得中...</div>
              ) : currentIp ? (
                <div>
                  <div className="text-sm font-semibold text-slate-800">
                    {currentIp}
                    {currentBrowserInfo && (
                      <span className="ml-2 text-xs font-normal text-slate-600">
                        ({currentBrowserInfo.browser} / {currentBrowserInfo.os})
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    {allowedIps.some((ip) => ip.ip === currentIp) ? (
                      <span className="text-emerald-600">✓ 許可リストに登録済み</span>
                    ) : (
                      <span className="text-rose-600">✗ 許可リストに未登録</span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="text-sm text-slate-500">IPアドレスが検出されませんでした</div>
              )}
            </div>
          </div>

          <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/70">
            <div className="text-sm font-semibold text-slate-800">許可 IP アドレス管理</div>
            <p className="mt-1 text-sm text-slate-600">管理画面へのアクセスを許可する IP を管理します（削除＝拒否）。</p>
            <div className="mt-3 space-y-2">
              <ul className="divide-y divide-slate-200/70 overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/70">
                {loading ? (
                  <li className="px-3 py-8 text-center text-sm text-slate-500">読み込み中...</li>
                ) : allowedIps.length === 0 ? (
                  <li className="px-3 py-8 text-center text-sm text-slate-500">許可IPが登録されていません</li>
                ) : (
                  allowedIps.map((ipData) => {
                    const browserInfo = decodeDeviceFingerprint(ipData.device_fingerprint);
                    return (
                      <li key={ipData.ip} className="flex items-center justify-between gap-3 px-3 py-3">
                        <div className="flex-1">
                          <div className="text-sm font-medium text-slate-800">
                            {ipData.ip}
                            {browserInfo && (
                              <span className="ml-2 text-xs font-normal text-slate-600">
                                ({browserInfo.browser} / {browserInfo.os})
                              </span>
                            )}
                          </div>
                          {ipData.staff_id &&
                            (() => {
                              const staff = staffList.find((s) => s.id === ipData.staff_id);
                              return staff ? (
                                <div className="text-xs text-slate-500">
                                  {staff.role === "manager" ? "店長" : "店員"}
                                  {staff.auth_user_id ? (
                                    <span className="ml-1 text-emerald-700">・管理ログイン紐付け済</span>
                                  ) : (
                                    <span className="ml-1 text-amber-700">・管理ログイン未紐付け</span>
                                  )}
                                </div>
                              ) : null;
                            })()}
                          <div className="mt-2">
                            <div className="text-xs font-semibold text-slate-600">IPアドレスとメンバーを紐付け</div>
                            <div className="mt-1">
                              <select
                                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
                                value={ipData.staff_id ?? ""}
                                onChange={(e) => handleUpdateIpStaffLink(ipData.ip, e.target.value)}
                                disabled={saving || staffList.length === 0}
                              >
                                <option value="">未設定</option>
                                {staffList.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.role === "manager" ? `店長（パスワード）: ${s.name}` : `店員: ${s.name}`}
                                    {s.auth_user_id ? " ✓Auth" : ""}
                                  </option>
                                ))}
                              </select>
                            </div>
                            {staffList.length === 0 ? (
                              <div className="mt-1 text-xs text-slate-500">スタッフ一覧を取得できませんでした</div>
                            ) : null}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="text-sm font-medium text-slate-600 hover:text-slate-900"
                          onClick={() => handleRemoveIp(ipData.ip)}
                        >
                          🗑️ 削除
                        </button>
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
          </div>
        </div>
      </Card>

      <Card title="メンバー編集（店長のみ）">
        {isManager && (
          <div className="flex flex-wrap items-end gap-2">
            <label className="block">
              <div className="mb-1 text-xs font-semibold text-slate-600">店員名</div>
              <input
                value={newStaffName}
                onChange={(e) => setNewStaffName(e.target.value)}
                maxLength={INPUT_MAX_LENGTH.staff.name}
                placeholder="例：山田"
                className="h-10 w-[220px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
              />
            </label>
            <button
              type="button"
              disabled={savingMember || !newStaffName.trim()}
              onClick={async () => {
                try {
                  setSavingMember(true);
                  setFlash(null);
                  if (newStaffName.trim().length > INPUT_MAX_LENGTH.staff.name) {
                    setFlash(`エラー: 店員名は${INPUT_MAX_LENGTH.staff.name}文字以内で入力してください`);
                    return;
                  }
                  await createStaff(newStaffName.trim());
                  setNewStaffName("");
                  const data = await getActiveStaff();
                  setStaffRows(data);
                  setStaffList(data);
                  setFlash("メンバーを追加しました");
                } catch (e) {
                  setFlash(`エラー: ${e instanceof Error ? e.message : "追加に失敗しました"}`);
                } finally {
                  setSavingMember(false);
                }
              }}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              ➕ 追加
            </button>
          </div>
        )}

        <div className="mt-4 overflow-x-auto">
          <table className="min-w-[520px] w-full border-separate border-spacing-0">
            <thead>
              <tr className="text-xs font-semibold text-slate-600">
                <th className="border-b border-slate-200 px-2 py-2 align-top text-left font-semibold">
                  <div>名前</div>
                  <div className="mt-0.5 max-w-[16rem] text-[10px] font-normal leading-snug text-slate-500">
                    店長＝403画面で利用する未公開のパスワード（名前は`店長`固定）／店員＝IPでアクセスする店員を特定する名前
                  </div>
                </th>
                <th className="border-b border-slate-100 px-2 py-2" align="left">
                  &nbsp;&nbsp;ロール
                </th>
                <th className="border-b border-slate-100 px-2 py-2" align="left">
                  管理ログイン
                </th>
                {isManager && (
                  <th className="border-b border-slate-100 px-2 py-2" align="left">
                    &nbsp;&nbsp;&nbsp;操作
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {loadingMembers ? (
                <tr>
                  <td className="px-2 py-3 text-sm text-slate-500" colSpan={isManager ? 4 : 3}>
                    読み込み中...
                  </td>
                </tr>
              ) : staffRows.length ? (
                staffRows.map((r) => (
                  <MemberRowItem
                    key={r.id}
                    row={r}
                    isManager={isManager}
                    setGlobalSaving={setSavingMember}
                    onUpdated={async () => {
                      const data = await getActiveStaff();
                      setStaffRows(data);
                      setStaffList(data);
                    }}
                    onDeleted={async () => {
                      const data = await getActiveStaff();
                      setStaffRows(data);
                      setStaffList(data);
                    }}
                    setFlash={setFlash}
                  />
                ))
              ) : (
                <tr>
                  <td className="px-2 py-3 text-sm text-slate-500" colSpan={isManager ? 4 : 3}>
                    メンバーがいません
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {isManager ? (
        <Card title="店外ログイン招待（店長のみ）">
          <p className="text-sm leading-6 text-slate-600">
            店外から LINE で管理画面にログインさせるスタッフ向けに、招待リンクを発行します。対象はあらかじめ店舗に登録済みの管理ユーザーです。
            発行前に公式 LINE アカウントの友だち追加が必要です（招待だけでは友だちにはなりません）。
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="min-w-[640px] w-full border-separate border-spacing-0">
              <thead>
                <tr className="text-xs font-semibold text-slate-600">
                  <th className="border-b border-slate-200 px-2 py-2 text-left">管理ユーザー</th>
                  <th className="border-b border-slate-200 px-2 py-2 text-left">メンバー名</th>
                  <th className="border-b border-slate-200 px-2 py-2 text-left">ロール</th>
                  <th className="border-b border-slate-200 px-2 py-2 text-left">店外ログイン</th>
                  <th className="border-b border-slate-200 px-2 py-2 text-left">操作</th>
                </tr>
              </thead>
              <tbody>
                {loadingAdminUsers ? (
                  <tr>
                    <td className="px-2 py-3 text-sm text-slate-500" colSpan={5}>
                      読み込み中...
                    </td>
                  </tr>
                ) : adminUsers.length ? (
                  adminUsers.map((user) => (
                    <tr key={user.user_id} className="text-sm text-slate-800">
                      <td className="border-b border-slate-100 px-2 py-2 font-mono text-xs">{shortUserId(user.user_id)}</td>
                      <td className="border-b border-slate-100 px-2 py-2 text-xs">
                        {user.staff_name ?? (
                          <span className="text-amber-700">staff 未紐付け</span>
                        )}
                      </td>
                      <td className="border-b border-slate-100 px-2 py-2">
                        <span className="inline-flex rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
                          {user.role === "manager" ? "店長" : "店員"}
                        </span>
                      </td>
                      <td className="border-b border-slate-100 px-2 py-2 text-xs">
                        {user.outside_login_enabled ? (
                          <span className="text-emerald-700">有効</span>
                        ) : (
                          <span className="text-slate-500">未設定</span>
                        )}
                      </td>
                      <td className="border-b border-slate-100 px-2 py-2">
                        <button
                          type="button"
                          disabled={!!issuingUserId}
                          onClick={() => handleIssueInvite(user)}
                          className="inline-flex h-9 items-center justify-center rounded-xl bg-slate-900 px-3 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          🔗 招待リンクを発行
                        </button>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td className="px-2 py-3 text-sm text-slate-500" colSpan={5}>
                      管理ユーザーが見つかりません。Auth 作成と admin_shop_users 登録後、staff.auth_user_id が自動同期されます。
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {inviteModal ? (
        <AdminLineInviteModal
          inviteUrl={inviteModal.inviteUrl}
          expiresAt={inviteModal.expiresAt}
          expiresInSec={inviteModal.expiresInSec}
          targetRole={inviteModal.targetRole}
          onClose={() => setInviteModal(null)}
        />
      ) : null}
    </div>
  );
}

function MemberRowItem({
  row,
  isManager,
  setGlobalSaving,
  onUpdated,
  onDeleted,
  setFlash
}: {
  row: StaffRow;
  isManager: boolean;
  setGlobalSaving: (v: boolean) => void;
  onUpdated: () => Promise<void>;
  onDeleted: () => Promise<void>;
  setFlash: (msg: string | null) => void;
}) {
  const [name, setName] = useState(row.name);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const rowIsManager = row.role === "manager";

  return (
    <tr className="text-sm text-slate-800">
      <td className="border-b border-slate-100 px-2 py-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={INPUT_MAX_LENGTH.staff.name}
          disabled={!isManager}
          readOnly={!isManager}
          placeholder={rowIsManager ? "403画面で入力するパスワード" : "例：山田"}
          className={[
            "h-9 w-full rounded-xl border border-slate-200 px-3 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50",
            !isManager ? "bg-slate-50 text-slate-600 cursor-not-allowed" : "bg-white"
          ].join(" ")}
        />
      </td>
      <td className="border-b border-slate-100 px-2 py-2">
        <span className="inline-flex rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
          {rowIsManager ? "店長" : "店員"}
        </span>
      </td>
      <td className="border-b border-slate-100 px-2 py-2 text-xs">
        {row.auth_user_id ? (
          <span className="text-emerald-700">紐付け済</span>
        ) : (
          <span className="text-slate-500">未紐付け</span>
        )}
      </td>
      {isManager && (
        <td className="border-b border-slate-100 px-2 py-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={saving || name.trim() === row.name}
              onClick={async () => {
                try {
                  setSaving(true);
                  setGlobalSaving(true);
                  setFlash(null);
                  if (name.trim().length > INPUT_MAX_LENGTH.staff.name) {
                    setFlash(`エラー: メンバー名は${INPUT_MAX_LENGTH.staff.name}文字以内で入力してください`);
                    return;
                  }
                  await updateStaffName(row.id, name.trim());
                  await onUpdated();
                  setFlash("メンバー名を更新しました");
                } catch (e) {
                  setFlash(`エラー: ${e instanceof Error ? e.message : "更新に失敗しました"}`);
                } finally {
                  setSaving(false);
                  setGlobalSaving(false);
                }
              }}
              className="inline-flex h-9 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              💾 保存
            </button>
            <button
              type="button"
              disabled={deleting || rowIsManager}
              onClick={async () => {
                if (!confirm(`${row.name} を削除します。よろしいですか？`)) return;
                try {
                  setDeleting(true);
                  setGlobalSaving(true);
                  setFlash(null);
                  await deleteStaff(row.id);
                  await onDeleted();
                  setFlash("メンバーを削除しました");
                } catch (e) {
                  setFlash(`エラー: ${e instanceof Error ? e.message : "削除に失敗しました"}`);
                } finally {
                  setDeleting(false);
                  setGlobalSaving(false);
                }
              }}
              className="inline-flex h-9 items-center justify-center rounded-xl bg-rose-600 px-3 text-xs font-semibold text-white shadow-sm hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              🗑️ 削除
            </button>
            {rowIsManager ? <div className="self-center text-xs text-slate-500">※店長は削除不可</div> : null}
          </div>
        </td>
      )}
    </tr>
  );
}
