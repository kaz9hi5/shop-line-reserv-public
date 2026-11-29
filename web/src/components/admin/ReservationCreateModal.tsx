"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import Image from "next/image";
import { Modal } from "@/components/ui/Modal";
import type { AdminReservation } from "@/components/admin/reservationTypes";
import { formatTreatmentDescription, getTreatments } from "@/lib/treatments";
import { searchLineUsers } from "@/lib/reservations";
import { selectFromTable } from "@/lib/admin-db-proxy";
import { LINE_EMOJIS, UNICODE_EMOJI_CATEGORIES } from "@/lib/message-templates";
import type { Database } from "@/lib/database.types";
import { INPUT_MAX_LENGTH } from "@/lib/input-validation";
import { getBusinessHoursForDate } from "@/lib/availability";
import { getAppSettings } from "@/lib/settings";
import { alignTimeToSlotInterval, parseCustomerSlotIntervalMinutes } from "@/lib/business-hours-time";
import { buildBusinessHoursDisplaySlots, mergeSlotTimesWithReservations } from "@/lib/time-slot-grid";
import { formatTreatmentCustomerPriceLine } from "@/lib/treatment-slot-duration";
import { entryUsesGuestCountInput } from "@/lib/headcount-reservation";
import {
  buildTreatmentsById,
  formatSelectionDisplayName,
  formatSelectionQuantitySnapshot,
  getRootTreatments,
  isTreatmentSelectionComplete,
  listOptionChipChildren,
  MAX_PARENT_TREATMENTS,
  resolveSelectionDurationMinutes,
  resolveSelectionTotalPrice,
  selectionFromReservationItems,
  setAdditionalGuestCount,
  toggleChildSelection,
  toggleParentSelectionWithAutoGuest,
  type TreatmentCatalogItem,
  type TreatmentSelectionEntry
} from "@/lib/treatment-selection";

type Treatment = Database["public"]["Tables"]["treatments"]["Row"];

const MENU_FILTER_MIN_COUNT = 8;

function formatMonthDay(dateYmd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateYmd);
  if (!match) return dateYmd;
  return `${Number(match[2])}/${Number(match[3])}`;
}

function scrollChildIntoContainer(container: HTMLElement, child: HTMLElement) {
  const containerRect = container.getBoundingClientRect();
  const childRect = child.getBoundingClientRect();
  if (childRect.top < containerRect.top) {
    container.scrollTop -= containerRect.top - childRect.top;
  } else if (childRect.bottom > containerRect.bottom) {
    container.scrollTop += childRect.bottom - containerRect.bottom;
  }
}

export function ReservationCreateModal({
  dateYmd,
  initialTime,
  mode,
  initialReservation,
  onClose,
  onSubmit
}: {
  dateYmd: string;
  initialTime: string;
  mode: "create" | "edit";
  initialReservation?: AdminReservation;
  onClose: () => void;
  onSubmit: (
    r: AdminReservation,
    selection: TreatmentSelectionEntry[],
    lineUserId: string
  ) => void | Promise<void>;
}) {
  const [name, setName] = useState<string>(() => initialReservation?.name ?? "");
  const [lineUserId, setLineUserId] = useState<string>(() => initialReservation?.lineUserId ?? "");
  const [lineDisplayName, setLineDisplayName] = useState<string>(() => initialReservation?.lineDisplayName ?? "");
  const [time, setTime] = useState<string>(() => initialReservation?.time ?? initialTime);
  const [timeOptions, setTimeOptions] = useState<string[]>([]);
  const [loadingTimeOptions, setLoadingTimeOptions] = useState(true);
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [loadingTreatments, setLoadingTreatments] = useState(true);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [selection, setSelection] = useState<TreatmentSelectionEntry[]>([]);
  const [maxAdditionalGuests, setMaxAdditionalGuests] = useState(0);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [defaultSlotDurationMinutes, setDefaultSlotDurationMinutes] = useState(60);

  // LINEユーザー検索関連
  const [lineUserSearchQuery, setLineUserSearchQuery] = useState<string>("");
  const [lineUserSearchResults, setLineUserSearchResults] = useState<Array<{
    lineUserId: string;
    name: string;
    lineDisplayName?: string;
    pictureUrl?: string;
    lastReservationDate?: string;
    lastReservationDateTime?: string;
    isSelectable: boolean;
  }>>([]);
  const [showLineUserSearchResults, setShowLineUserSearchResults] = useState(false);
  const [searchingLineUsers, setSearchingLineUsers] = useState(false);
  const [selectedLineUser, setSelectedLineUser] = useState<{
    lineUserId: string;
    name: string;
    lineDisplayName?: string;
    pictureUrl?: string;
  } | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [emojiPickerCategory, setEmojiPickerCategory] = useState<"line" | "unicode">("line");
  const [unicodeEmojiCategoryIndex, setUnicodeEmojiCategoryIndex] = useState(0);
  const lineUserSearchRef = useRef<HTMLDivElement>(null);
  const emojiPickerRef = useRef<HTMLDivElement>(null);
  const menuListRef = useRef<HTMLDivElement>(null);
  const prevSelectedIdsRef = useRef<string[]>([]);
  const [customerSectionOpen, setCustomerSectionOpen] = useState(
    () => !(initialReservation?.lineUserId?.trim() && initialReservation?.name?.trim())
  );
  const [menuFilter, setMenuFilter] = useState("");

  // Load treatments
  useEffect(() => {
    let cancelled = false;
    async function loadTreatments() {
      try {
        setLoadingTreatments(true);
        setMenuError(null);
        const [data, settings, items] = await Promise.all([
          getTreatments(),
          getAppSettings(),
          mode === "edit" && initialReservation?.id
            ? selectFromTable<{
                treatment_id: string;
                parent_treatment_id: string | null;
                guest_count: number | null;
                sort_order: number;
              }>("reservation_treatment_items", {
                where: { reservation_id: initialReservation.id },
                order: { column: "sort_order", ascending: true }
              })
            : Promise.resolve([])
        ]);
        if (cancelled) return;
        setDefaultSlotDurationMinutes(settings.default_slot_duration_minutes ?? 60);
        setMaxAdditionalGuests(Math.max((settings.reservation_hourly_limit ?? 1) - 1, 0));
        setTreatments(data);
        if (items.length > 0) {
          setSelection(selectionFromReservationItems(items));
        } else if (initialReservation?.menu) {
          const found = data.find((t) => !t.parent_id && t.name === initialReservation.menu);
          setSelection(found ? [{ parentId: found.id, childIds: [] }] : []);
        } else {
          setSelection([]);
        }
      } catch (err) {
        console.error("Failed to load treatments:", err);
        if (!cancelled) {
          setMenuError(err instanceof Error ? err.message : "メニューの読み込みに失敗しました");
        }
      } finally {
        if (!cancelled) setLoadingTreatments(false);
      }
    }

    void loadTreatments();
    return () => {
      cancelled = true;
    };
  }, [mode, initialReservation?.id, initialReservation?.menu]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoadingTimeOptions(true);
        const date = new Date(`${dateYmd}T00:00:00`);
        const [businessHours, settings] = await Promise.all([
          getBusinessHoursForDate(date),
          getAppSettings()
        ]);
        const interval = parseCustomerSlotIntervalMinutes(settings.customer_slot_interval_minutes);
        const baseSlots = buildBusinessHoursDisplaySlots(businessHours, interval);
        const extras = [initialTime, initialReservation?.time].filter(
          (t): t is string => Boolean(t)
        );
        const slots = mergeSlotTimesWithReservations(baseSlots, extras);
        if (!cancelled) {
          setTimeOptions(slots);
          setTime((prev) => {
            const normalized = prev.length >= 5 ? prev.substring(0, 5) : prev;
            if (slots.includes(normalized)) return normalized;
            if (slots.length === 0) return normalized;
            return alignTimeToSlotInterval(normalized, interval);
          });
        }
      } catch (err) {
        console.error("Failed to load time options:", err);
        if (!cancelled) setTimeOptions([]);
      } finally {
        if (!cancelled) setLoadingTimeOptions(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dateYmd, initialTime, initialReservation?.time]);

  const catalog = useMemo(() => treatments as TreatmentCatalogItem[], [treatments]);
  const treatmentsById = useMemo(() => buildTreatmentsById(catalog), [catalog]);
  const rootTreatments = useMemo(() => getRootTreatments(catalog), [catalog]);
  const selectionReady = isTreatmentSelectionComplete(selection, treatmentsById);
  const selectionPrice = selectionReady
    ? resolveSelectionTotalPrice(selection, treatmentsById)
    : initialReservation?.priceYen;
  const selectionQuantity = selectionReady
    ? formatSelectionQuantitySnapshot(selection, treatmentsById)
    : "";
  const priceLabel =
    selectionPrice != null
      ? `${selectionQuantity ? `${selectionQuantity} / ` : ""}¥${selectionPrice.toLocaleString("ja-JP")}`
      : "—";
  const timeLabel = time.length >= 5 ? time.substring(0, 5) : time;
  const canCollapseCustomer = Boolean(name.trim() && lineUserId.trim());
  const atParentLimit = selection.length >= MAX_PARENT_TREATMENTS;
  const showMenuFilter = rootTreatments.length >= MENU_FILTER_MIN_COUNT;

  const visibleRoots = useMemo(() => {
    const selectedIds = new Set(selection.map((entry) => entry.parentId));
    const selected = rootTreatments.filter((parent) => selectedIds.has(parent.id));
    const rest = rootTreatments.filter((parent) => !selectedIds.has(parent.id));
    const query = menuFilter.trim().toLowerCase();
    const filteredRest = query
      ? rest.filter((parent) => parent.name.toLowerCase().includes(query))
      : rest;
    return { selected, rest: filteredRest };
  }, [menuFilter, rootTreatments, selection]);

  useEffect(() => {
    if (!name.trim() || !lineUserId.trim()) {
      setCustomerSectionOpen(true);
    }
  }, [name, lineUserId]);

  useEffect(() => {
    const ids = selection.map((entry) => entry.parentId);
    const added = ids.find((id) => !prevSelectedIdsRef.current.includes(id));
    prevSelectedIdsRef.current = ids;
    if (!added || !menuListRef.current) return;
    const el = menuListRef.current.querySelector(`[data-parent-id="${added}"]`);
    if (el instanceof HTMLElement) {
      scrollChildIntoContainer(menuListRef.current, el);
    }
  }, [selection]);


  // LINEユーザー検索
  useEffect(() => {
    if (lineUserSearchQuery.trim().length >= 2) {
      const timeoutId = setTimeout(async () => {
        setSearchingLineUsers(true);
        try {
          const results = await searchLineUsers(lineUserSearchQuery);
          setLineUserSearchResults(results);
          setShowLineUserSearchResults(results.length > 0);
        } catch (err) {
          console.error("Failed to search LINE users:", err);
          setLineUserSearchResults([]);
          setShowLineUserSearchResults(false);
        } finally {
          setSearchingLineUsers(false);
        }
      }, 300); // デバウンス

      return () => clearTimeout(timeoutId);
    } else {
      setLineUserSearchResults([]);
      setShowLineUserSearchResults(false);
    }
  }, [lineUserSearchQuery]);

  // クリックアウトサイドで検索結果と絵文字ピッカーを閉じる
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (lineUserSearchRef.current && !lineUserSearchRef.current.contains(event.target as Node)) {
        setShowLineUserSearchResults(false);
      }
      if (emojiPickerRef.current && !emojiPickerRef.current.contains(event.target as Node)) {
        setShowEmojiPicker(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Clear error when user edits inputs
  useEffect(() => {
    setSubmitError(null);
  }, [name, lineUserId, lineDisplayName, time, selection]);

  const menuRows = [...visibleRoots.selected, ...visibleRoots.rest];
  const menuPane = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0">
        <div className="mb-1 flex items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-600">商品（メニュー）</div>
          <div className={["text-xs font-semibold", atParentLimit ? "text-slate-900" : "text-slate-500"].join(" ")}>
            {selection.length}/{MAX_PARENT_TREATMENTS}
          </div>
        </div>
        <p className="mb-2 text-xs text-slate-500">
          親メニューを最大{MAX_PARENT_TREATMENTS}つまで選べます。
          {atParentLimit ? "外すと別のメニューを選べます。" : null}
        </p>
        {showMenuFilter ? (
          <input
            value={menuFilter}
            onChange={(e) => setMenuFilter(e.target.value)}
            placeholder="メニュー名で絞り込み"
            className="mb-2 h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
          />
        ) : null}
        {visibleRoots.selected.length > 0 ? (
          <div className="mb-2 flex flex-wrap gap-2">
            {visibleRoots.selected.map((parent) => (
              <button
                key={parent.id}
                type="button"
                aria-label={`${parent.name}を外す`}
                onClick={() =>
                  setSelection((prev) => toggleParentSelectionWithAutoGuest(prev, parent.id, catalog))
                }
                className="inline-flex max-w-full items-center gap-1 rounded-full bg-slate-900 px-3 py-1 text-xs font-medium text-white"
              >
                <span className="truncate">{parent.name}</span>
                <span aria-hidden="true">×</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <div ref={menuListRef} className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain">
        {loadingTreatments ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500">
            メニューを読み込んでいます
          </div>
        ) : menuError ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {menuError}
          </div>
        ) : rootTreatments.length === 0 ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            メニューが登録されていません
          </div>
        ) : menuRows.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500">
            該当するメニューがありません
          </div>
        ) : (
          menuRows.map((parent) => {
            const isSelected = selection.some((entry) => entry.parentId === parent.id);
            const locked = !isSelected && atParentLimit;
            const entry = selection.find((item) => item.parentId === parent.id);
            const chipChildren = listOptionChipChildren(catalog, parent.id);
            const showHeadcount = entry != null && entryUsesGuestCountInput(entry, treatmentsById);
            const description = parent.description
              ? formatTreatmentDescription(parent.description)
              : "";
            return (
              <div
                key={parent.id}
                data-parent-id={parent.id}
                className={[
                  "rounded-xl border",
                  isSelected ? "border-slate-900 bg-slate-50 p-3" : "border-slate-200 px-3 py-2",
                  locked ? "opacity-50" : ""
                ].join(" ")}
              >
                <label
                  title={locked ? "親メニューは3つまでです" : undefined}
                  className={[
                    "flex gap-3",
                    isSelected ? "items-start" : "items-center",
                    locked ? "cursor-not-allowed" : "cursor-pointer"
                  ].join(" ")}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    disabled={locked}
                    onChange={() =>
                      setSelection((prev) =>
                        toggleParentSelectionWithAutoGuest(prev, parent.id, catalog)
                      )
                    }
                    className={[
                      "h-4 w-4 rounded border-slate-300 text-slate-900",
                      isSelected ? "mt-0.5" : ""
                    ].join(" ")}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-slate-900">{parent.name}</span>
                      <span className="shrink-0 text-xs text-slate-700">
                        {formatTreatmentCustomerPriceLine(parent)}
                      </span>
                    </span>
                    {isSelected && description ? (
                      <span className="mt-1 block whitespace-pre-line text-xs font-normal text-slate-600">
                        {description}
                      </span>
                    ) : null}
                  </span>
                </label>
                {isSelected && showHeadcount ? (
                  <div className="mt-3 pl-7">
                    <p className="mb-2 text-xs font-semibold text-slate-600">合計人数</p>
                    <div className="flex flex-wrap gap-2">
                      {Array.from({ length: maxAdditionalGuests + 1 }, (_, extra) => {
                        const selected = (entry?.additionalGuestCount ?? 0) === extra;
                        return (
                          <button
                            key={extra}
                            type="button"
                            onClick={() =>
                              setSelection((prev) =>
                                setAdditionalGuestCount(prev, parent.id, extra)
                              )
                            }
                            className={[
                              "min-w-[3.25rem] rounded-xl px-3 py-1.5 text-xs font-medium",
                              selected
                                ? "bg-slate-900 text-white"
                                : "bg-white text-slate-700 ring-1 ring-slate-200"
                            ].join(" ")}
                          >
                            {extra + 1}人
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
                {isSelected && chipChildren.length > 0 ? (
                  <div className="mt-3 pl-7">
                    <p className="mb-2 text-xs font-semibold text-slate-600">オプション（複数可）</p>
                    <div className="flex flex-wrap gap-2">
                      {chipChildren.map((child) => {
                        const active = entry?.childIds.includes(child.id) ?? false;
                        return (
                          <button
                            key={child.id}
                            type="button"
                            onClick={() =>
                              setSelection((prev) =>
                                toggleChildSelection(prev, parent.id, child.id, treatmentsById)
                              )
                            }
                            className={[
                              "rounded-full px-3 py-1.5 text-xs font-medium ring-1",
                              active
                                ? "bg-slate-900 text-white ring-slate-900"
                                : "bg-white text-slate-700 ring-slate-200"
                            ].join(" ")}
                          >
                            {child.name}
                            <span className="ml-1 opacity-80">
                              {formatTreatmentCustomerPriceLine(child)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <>
      {submitError ? (
        <div className="sticky top-3 z-40">
          <div className="mx-auto max-w-5xl px-4">
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-lg ring-1 ring-black/10">
              <div className="min-w-0 truncate">{submitError}</div>
              <button
                type="button"
                onClick={() => setSubmitError(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-white/80 hover:bg-white/10"
                aria-label="閉じる"
              >
                ×
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <Modal
        title={mode === "create" ? "予約作成" : "予約変更"}
        onClose={onClose}
        size="lg"
        fill
        scrollBody={false}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 text-sm font-medium text-slate-800">
              <span className="mr-2 text-xs font-semibold text-slate-500">数量 / 価格</span>
              <span className="truncate">{priceLabel}</span>
            </div>
            <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
            >
              ❌ キャンセル
            </button>
            <button
              type="button"
              onClick={() => {
                setSubmitError(null);

                // バリデーション
                if (!name.trim()) {
                  setSubmitError("お名前を入力してください。");
                  return;
                }
                if (name.trim().length > INPUT_MAX_LENGTH.reservation.userName) {
                  setSubmitError(`お名前は${INPUT_MAX_LENGTH.reservation.userName}文字以内で入力してください。`);
                  return;
                }
                if (!lineUserId.trim()) {
                  setSubmitError("LINEユーザーIDを入力してください。");
                  return;
                }
                if (!selectionReady) {
                  setSubmitError("商品（メニュー）を選択してください。");
                  return;
                }

                const r: AdminReservation = {
                  id: initialReservation?.id ?? crypto.randomUUID(),
                  dateYmd,
                  time,
                  name: name.trim(),
                  lineUserId: lineUserId.trim(),
                  lineDisplayName: lineDisplayName.trim() || undefined,
                  menu: formatSelectionDisplayName(selection, treatmentsById),
                  durationMinutes: resolveSelectionDurationMinutes(
                    selection,
                    treatmentsById,
                    defaultSlotDurationMinutes
                  ),
                  priceYen: resolveSelectionTotalPrice(selection, treatmentsById),
                  via: initialReservation?.via ?? "phone"
                };
                
                // 即座にダイアログを閉じる
                onClose();
                
                // 保存処理は親コンポーネントで実行される（保存中・結果は親のバナーで表示）
                Promise.resolve(onSubmit(r, selection, lineUserId.trim())).catch((err: unknown) => {
                  console.error("[ReservationCreateModal] onSubmit error:", err);
                  // エラーは親コンポーネントのflashメッセージで通知される
                });
              }}
              disabled={!selectionReady || loadingTreatments || !name.trim() || !lineUserId.trim()}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed"
              title={
                loadingTreatments
                  ? "読み込み中..."
                  : !selectionReady
                    ? "商品を選択してください"
                    : !name.trim()
                      ? "お名前を入力してください"
                      : !lineUserId.trim()
                        ? "LINEユーザーIDを入力してください"
                        : "保存"
              }
            >
              💾 保存
            </button>
            </div>
          </div>
      }
    >
  <div className="flex min-h-0 flex-1 flex-col">
    {customerSectionOpen ? (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto sm:grid-cols-2 sm:grid-rows-[minmax(0,1fr)] sm:overflow-hidden">
    <div className="min-h-0 sm:overflow-y-auto">
    <div className="mb-3 flex items-center justify-between gap-2">
      <div className="text-xs font-semibold text-slate-600">お客様</div>
      {canCollapseCustomer ? (
        <button
          type="button"
          onClick={() => setCustomerSectionOpen(false)}
          className="inline-flex h-8 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
        >
          閉じる
        </button>
      ) : null}
    </div>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-1">
    <Field label="日付">
      <div className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium leading-10 text-slate-700">
        {dateYmd}
      </div>
    </Field>
    <Field label="時間">
      <select
        value={time.length >= 5 ? time.substring(0, 5) : time}
        onChange={(e) => setTime(e.target.value)}
        disabled={loadingTimeOptions || timeOptions.length === 0}
        className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500"
      >
        {loadingTimeOptions ? (
          <option value={time.length >= 5 ? time.substring(0, 5) : time}>
            {time ? (time.length >= 5 ? time.substring(0, 5) : time) : "読み込み中..."}
          </option>
        ) : timeOptions.length === 0 ? (
          <option value="">営業時間内の枠がありません</option>
        ) : (
          timeOptions.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))
        )}
      </select>
    </Field>
    </div>
    <Field label="予約するお客様を検索" className="mt-3">
      <div ref={lineUserSearchRef} className="relative">
        <div ref={emojiPickerRef} className="relative">
        <div className="flex gap-2">
          <input
            value={lineUserSearchQuery}
            onChange={(e) => {
              const value = e.target.value;
              setLineUserSearchQuery(value);
              if (value.length >= 2) {
                setShowLineUserSearchResults(true);
              } else {
                setShowLineUserSearchResults(false);
                setSelectedLineUser(null);
                setLineUserId("");
                setName("");
                setLineDisplayName("");
                setCustomerSectionOpen(true);
              }
            }}
            onFocus={() => {
              if (lineUserSearchResults.length > 0) {
                setShowLineUserSearchResults(true);
              }
            }}
            placeholder="お客様のお名前・LINE表示名で検索（2文字以上）"
            className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
          />
          <div>
            <button
              type="button"
              onClick={() => setShowEmojiPicker(!showEmojiPicker)}
              className="h-10 w-10 flex-shrink-0 rounded-xl border border-slate-200 bg-white text-lg shadow-sm hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-400/50 transition-colors"
              title="絵文字を追加"
            >
              😊
            </button>
            {showEmojiPicker && (
              <div className="absolute inset-x-0 top-full z-50 mt-1 flex max-h-80 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
                {/* タブ切り替え */}
                <div className="flex border-b border-slate-200 flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => setEmojiPickerCategory("line")}
                    className={`flex-1 px-3 py-2 text-xs font-medium ${emojiPickerCategory === "line"
                        ? "text-purple-700 bg-purple-50 border-b-2 border-purple-700"
                        : "text-slate-600 hover:bg-slate-50"
                      }`}
                  >
                    LINE絵文字
                  </button>
                  <button
                    type="button"
                    onClick={() => setEmojiPickerCategory("unicode")}
                    className={`flex-1 px-3 py-2 text-xs font-medium ${emojiPickerCategory === "unicode"
                        ? "text-purple-700 bg-purple-50 border-b-2 border-purple-700"
                        : "text-slate-600 hover:bg-slate-50"
                      }`}
                  >
                    Unicode絵文字
                  </button>
                </div>

                {/* LINE絵文字 */}
                {emojiPickerCategory === "line" && (
                  <div className="p-2 flex-1 overflow-hidden flex flex-col min-h-0">
                    <div className="text-xs font-semibold text-slate-600 mb-2 px-1 flex-shrink-0">LINE絵文字</div>
                    <div className="grid grid-cols-6 gap-1 overflow-y-auto flex-1">
                      {LINE_EMOJIS.map((emoji) => (
                        <button
                          key={`${emoji.productId}-${emoji.emojiId}`}
                          type="button"
                          onClick={() => {
                            setLineUserSearchQuery(prev => prev + emoji.emoji);
                            setShowEmojiPicker(false);
                          }}
                          className="h-10 w-10 rounded-lg hover:bg-slate-100 text-xl flex items-center justify-center transition-colors"
                          title={emoji.displayName}
                        >
                          {emoji.emoji}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Unicode絵文字 */}
                {emojiPickerCategory === "unicode" && (
                  <div className="flex flex-col flex-1 overflow-hidden min-h-0">
                    {/* カテゴリタブ - 固定高さにして横スクロールのみ */}
                    <div className="flex border-b border-slate-200 overflow-x-auto overflow-y-hidden flex-shrink-0 h-10">
                      {UNICODE_EMOJI_CATEGORIES.map((category, index) => (
                        <button
                          key={category.name}
                          type="button"
                          onClick={() => setUnicodeEmojiCategoryIndex(index)}
                          className={`px-3 py-2 text-xs font-medium whitespace-nowrap flex-shrink-0 h-full ${unicodeEmojiCategoryIndex === index
                              ? "text-purple-700 bg-purple-50 border-b-2 border-purple-700"
                              : "text-slate-600 hover:bg-slate-50"
                            }`}
                        >
                          {category.name}
                        </button>
                      ))}
                    </div>
                    {/* 絵文字グリッド */}
                    <div className="overflow-y-auto flex-1 p-2 min-h-0">
                      <div className="grid grid-cols-8 gap-1">
                        {UNICODE_EMOJI_CATEGORIES[unicodeEmojiCategoryIndex]?.emojis.map((item, idx) => (
                          <button
                            key={`${unicodeEmojiCategoryIndex}-${idx}`}
                            type="button"
                            onClick={() => {
                              setLineUserSearchQuery(prev => prev + item.emoji);
                              setShowEmojiPicker(false);
                            }}
                            className="h-10 w-10 rounded-lg hover:bg-slate-100 text-xl flex items-center justify-center transition-colors"
                            title={item.name}
                          >
                            {item.emoji}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        </div>
        {lineUserSearchQuery.length >= 2 && (
          <div className="mt-1 text-xs text-slate-500">
            2文字以上入力すると、お客様を特定または選択できます
          </div>
        )}
        {searchingLineUsers && (
          <div className="absolute right-14 top-1/2 -translate-y-1/2 text-xs text-slate-400">
            検索中...
          </div>
        )}
        {showLineUserSearchResults && lineUserSearchResults.length > 0 && (
          <div className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg">
            {lineUserSearchResults.map((user) => {
              const isSelectable = user.isSelectable !== false; // Default to true if not specified
              return (
                <button
                  key={user.lineUserId}
                  type="button"
                  onClick={() => {
                    if (!isSelectable) return; // 選択不可の場合は何もしない
                    setLineUserId(user.lineUserId);
                    setLineUserSearchQuery("");
                    setName(user.name);
                    if (user.lineDisplayName) {
                      setLineDisplayName(user.lineDisplayName);
                    }
                    setSelectedLineUser({
                      lineUserId: user.lineUserId,
                      name: user.name,
                      lineDisplayName: user.lineDisplayName,
                      pictureUrl: user.pictureUrl
                    });
                    setShowLineUserSearchResults(false);
                    if (user.name.trim()) {
                      setCustomerSectionOpen(false);
                    }
                  }}
                  disabled={!isSelectable}
                  className={[
                    "w-full px-3 py-2 text-left text-sm border-b border-slate-100 last:border-b-0 flex items-center gap-3",
                    isSelectable
                      ? "hover:bg-slate-50 cursor-pointer"
                      : "opacity-50 cursor-not-allowed bg-slate-50"
                  ].join(" ")}
                >
                  {user.pictureUrl ? (
                    <Image
                      src={user.pictureUrl}
                      alt={user.name || user.lineDisplayName || ""}
                      width={40}
                      height={40}
                      className="rounded-full object-cover flex-shrink-0"
                      onError={(e) => {
                        // Hide image on error
                        (e.target as HTMLImageElement).style.display = "none";
                      }}
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-slate-200 flex-shrink-0 flex items-center justify-center text-slate-400 text-xs">
                      {user.name?.[0]?.toUpperCase() || user.lineDisplayName?.[0]?.toUpperCase() || "?"}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    {user.lineDisplayName && user.name && user.name !== user.lineDisplayName && (
                      <div className="text-xs text-slate-500 truncate">LINE: {user.lineDisplayName}</div>
                    )}
                    <div className="font-medium text-slate-900 truncate">{user.name || user.lineDisplayName || ""}</div>
                    {user.lastReservationDateTime && !isSelectable && (
                      <div className="text-xs text-red-600 font-semibold">
                        最新予約日時: {user.lastReservationDateTime}（日時を過ぎるまで選択不可）
                      </div>
                    )}
                    {user.lastReservationDate && isSelectable && (
                      <div className="text-xs text-slate-400">
                        最終予約: {user.lastReservationDate}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Field>
    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-1">
    <Field label="お名前（必須）">
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={INPUT_MAX_LENGTH.reservation.userName}
        required
        aria-required="true"
        className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-slate-400/50"
      />
      <div className="mt-1 text-xs text-slate-500">
        友だち追加時はお名前は登録されません。入力したお名前は次回から検索対象になります。
      </div>
    </Field>
    <Field label="LINE表示名">
      <input
        value={lineDisplayName}
        onChange={(e) => setLineDisplayName(e.target.value)}
        readOnly
        disabled
        className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-600 shadow-sm cursor-not-allowed"
      />
      <div className="mt-1 text-xs text-slate-500">
        LINE表示名は友だち登録時点の情報です。
      </div>
    </Field>
    </div>
    <Field label="LINEユーザーID" className="mt-3">
      <input
        value={selectedLineUser ? `${selectedLineUser.name}${selectedLineUser.lineDisplayName ? ` (LINE: ${selectedLineUser.lineDisplayName})` : ""} - ${selectedLineUser.lineUserId}` : lineUserId}
        readOnly
        disabled
        className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-600 shadow-sm cursor-not-allowed"
      />
    </Field>
    </div>
    <div className="flex max-h-[50vh] min-h-[12rem] flex-col overflow-hidden sm:h-full sm:max-h-none sm:min-h-0">
      {menuPane}
    </div>
    </div>
    ) : (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
        <div className="flex min-w-0 flex-1 items-baseline gap-2 text-sm text-slate-800">
          <span className="shrink-0 font-medium">{formatMonthDay(dateYmd)}</span>
          <span className="shrink-0">{timeLabel}</span>
          <span className="truncate font-semibold">{name.trim()}</span>
          {lineDisplayName.trim() && lineDisplayName.trim() !== name.trim() ? (
            <span className="truncate text-xs text-slate-500">{lineDisplayName.trim()}</span>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => setCustomerSectionOpen(true)}
          className="inline-flex h-8 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
        >
          変更
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {menuPane}
      </div>
    </div>
    )}
  </div>

      </Modal >
    </>
  );
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block ${className || ""}`}>
      <div className="mb-1 text-xs font-semibold text-slate-600">{label}</div>
      {children}
    </label>
  );
}


