import {
  effectiveHeadcountForEntry,
  entryUsesGuestCountInput,
  isHeadcountParentOnePerson,
  parseHeadcountHourlyLimitMode,
  resolveSlotConsumptionFromSelection,
  type HeadcountHourlyLimitMode,
  type TreatmentWithGuestFlag
} from "./headcount-reservation";
import {
  formatTreatmentQuantityLabel,
  parseQuantityUnit,
  resolveTreatmentSlotDurationMinutes,
  type TreatmentSlotFields
} from "./treatment-slot-duration";

export const MAX_PARENT_TREATMENTS = 3;

export type TreatmentSelectionEntry = {
  parentId: string;
  childIds: string[];
  /** 親1人＋追加人数オプション選択時の追加来店人数 */
  additionalGuestCount?: number;
};

export type TreatmentCatalogItem = TreatmentSlotFields & {
  id: string;
  name: string;
  description: string;
  price_yen: number;
  parent_id: string | null;
  allows_guest_count_input?: boolean | null;
};

export type TreatmentItemInput = {
  treatment_id: string;
  parent_treatment_id: string | null;
  guest_count?: number | null;
};

export function getRootTreatments(treatments: TreatmentCatalogItem[]): TreatmentCatalogItem[] {
  return treatments.filter((t) => !t.parent_id);
}

export function getChildTreatments(
  treatments: TreatmentCatalogItem[],
  parentId: string
): TreatmentCatalogItem[] {
  return treatments.filter((t) => t.parent_id === parentId);
}

export function buildTreatmentsById(
  treatments: TreatmentCatalogItem[]
): Map<string, TreatmentCatalogItem> {
  return new Map(treatments.map((t) => [t.id, t]));
}

export function collectSelectedTreatmentIds(selection: TreatmentSelectionEntry[]): string[] {
  const ids: string[] = [];
  for (const entry of selection) {
    ids.push(entry.parentId);
    for (const childId of entry.childIds) {
      ids.push(childId);
    }
  }
  return ids;
}

export function resolveSelectionSlotConsumption(
  selection: TreatmentSelectionEntry[],
  treatmentsById: Map<string, TreatmentCatalogItem>,
  headcountHourlyLimitMode: HeadcountHourlyLimitMode | string | null | undefined
): number {
  const mode = parseHeadcountHourlyLimitMode(
    typeof headcountHourlyLimitMode === "string" ? headcountHourlyLimitMode : null
  );
  return resolveSlotConsumptionFromSelection(
    mode,
    selection,
    treatmentsById as Map<string, TreatmentWithGuestFlag>
  );
}

export function resolveSelectionDurationMinutes(
  selection: TreatmentSelectionEntry[],
  treatmentsById: Map<string, TreatmentCatalogItem>,
  defaultSlotMinutes: number
): number {
  let max = 0;
  for (const id of collectSelectedTreatmentIds(selection)) {
    const treatment = treatmentsById.get(id);
    if (!treatment) continue;
    max = Math.max(max, resolveTreatmentSlotDurationMinutes(treatment, defaultSlotMinutes));
  }
  return max > 0 ? max : defaultSlotMinutes;
}

export function resolveSelectionTotalPrice(
  selection: TreatmentSelectionEntry[],
  treatmentsById: Map<string, TreatmentCatalogItem>
): number {
  let total = 0;
  for (const id of collectSelectedTreatmentIds(selection)) {
    const treatment = treatmentsById.get(id);
    if (treatment) total += treatment.price_yen;
  }
  return total;
}

export function formatSelectionDisplayName(
  selection: TreatmentSelectionEntry[],
  treatmentsById: Map<string, TreatmentCatalogItem>
): string {
  const parts: string[] = [];
  for (const entry of selection) {
    const parent = treatmentsById.get(entry.parentId);
    if (!parent) continue;
    const childNames = entry.childIds
      .map((id) => treatmentsById.get(id)?.name)
      .filter((name): name is string => Boolean(name));
    parts.push(childNames.length > 0 ? `${parent.name}（${childNames.join("・")}）` : parent.name);
  }
  return parts.join(" / ");
}

export function formatSelectionQuantitySnapshot(
  selection: TreatmentSelectionEntry[],
  treatmentsById: Map<string, TreatmentCatalogItem>
): string {
  const parts: string[] = [];
  for (const entry of selection) {
    const parent = treatmentsById.get(entry.parentId);
    if (parent && parseQuantityUnit(parent.quantity_unit) === "headcount") {
      const total = effectiveHeadcountForEntry(entry, treatmentsById);
      if (total > 0) parts.push(`${total}人`);
    } else if (parent) {
      const label = formatTreatmentQuantityLabel(parent);
      if (label) parts.push(label);
    }
    for (const childId of entry.childIds) {
      const child = treatmentsById.get(childId);
      if (!child || child.allows_guest_count_input) continue;
      const label = formatTreatmentQuantityLabel(child);
      if (label) parts.push(label);
    }
  }
  return parts.join(" / ");
}

export function buildTreatmentItemInputs(selection: TreatmentSelectionEntry[]): TreatmentItemInput[] {
  const items: TreatmentItemInput[] = [];
  for (const entry of selection) {
    items.push({ treatment_id: entry.parentId, parent_treatment_id: null });
    for (const childId of entry.childIds) {
      items.push({
        treatment_id: childId,
        parent_treatment_id: entry.parentId,
        guest_count: undefined
      });
    }
  }
  return items;
}

export type ReservationTreatmentItemInsert = {
  reservation_id: string;
  treatment_id: string;
  parent_treatment_id: string | null;
  treatment_name_snapshot: string;
  treatment_price_yen_snapshot: number;
  treatment_quantity_snapshot: string;
  guest_count: number | null;
  sort_order: number;
};

/** 予約明細から、変更画面の選択状態を復元する */
export function selectionFromReservationItems(
  items: Array<{
    treatment_id: string;
    parent_treatment_id: string | null;
    guest_count: number | null;
    sort_order: number;
  }>
): TreatmentSelectionEntry[] {
  const ordered = [...items].sort((a, b) => a.sort_order - b.sort_order);
  const entries: TreatmentSelectionEntry[] = [];
  for (const item of ordered) {
    if (item.parent_treatment_id == null) {
      entries.push({ parentId: item.treatment_id, childIds: [] });
      continue;
    }
    const parent = entries.find((entry) => entry.parentId === item.parent_treatment_id);
    if (!parent) continue;
    parent.childIds.push(item.treatment_id);
    if (item.guest_count != null) {
      parent.additionalGuestCount = item.guest_count;
    }
  }
  return entries;
}

/** メニュー差分の比較。子の並びと追加人数 0 は同一とみなす */
export function selectionFingerprint(selection: TreatmentSelectionEntry[]): string {
  return selection
    .map((entry) => {
      const children = [...entry.childIds].sort().join(",");
      return `${entry.parentId}|${children}|${entry.additionalGuestCount ?? 0}`;
    })
    .sort()
    .join(";");
}

export function buildReservationTreatmentItemRows(
  reservationId: string,
  selection: TreatmentSelectionEntry[],
  treatmentsById: Map<string, TreatmentCatalogItem>
): ReservationTreatmentItemInsert[] {
  return buildTreatmentItemInputs(selection).map((item, index) => {
    const treatment = treatmentsById.get(item.treatment_id);
    if (!treatment) {
      throw new Error("treatment not found while building items");
    }
    const parentEntry = selection.find((entry) => entry.parentId === item.parent_treatment_id);
    const entryForParent = selection.find((entry) => entry.parentId === item.treatment_id);
    let quantitySnapshot = formatTreatmentQuantityLabel(treatment);
    let guestCount: number | null = null;

    if (item.parent_treatment_id == null && entryForParent) {
      const parent = treatmentsById.get(entryForParent.parentId);
      if (parent && parseQuantityUnit(parent.quantity_unit) === "headcount") {
        quantitySnapshot = `${effectiveHeadcountForEntry(entryForParent, treatmentsById)}人`;
      }
    } else if (treatment.allows_guest_count_input && parentEntry) {
      guestCount = parentEntry.additionalGuestCount ?? 0;
      quantitySnapshot = guestCount > 0 ? `追加${guestCount}人` : "";
    }

    return {
      reservation_id: reservationId,
      treatment_id: item.treatment_id,
      parent_treatment_id: item.parent_treatment_id,
      treatment_name_snapshot: treatment.name,
      treatment_price_yen_snapshot: treatment.price_yen,
      treatment_quantity_snapshot: quantitySnapshot,
      guest_count: guestCount,
      sort_order: index
    };
  });
}

export function isTreatmentSelectionComplete(
  selection: TreatmentSelectionEntry[] | undefined,
  treatmentsById?: Map<string, TreatmentCatalogItem>
): boolean {
  if (!selection || selection.length === 0) return false;
  if (!treatmentsById) return true;
  for (const entry of selection) {
    if (!entryUsesGuestCountInput(entry, treatmentsById)) continue;
    const value = entry.additionalGuestCount;
    if (value == null || !Number.isFinite(value) || value < 0) return false;
  }
  return true;
}

export function setAdditionalGuestCount(
  selection: TreatmentSelectionEntry[],
  parentId: string,
  count: number
): TreatmentSelectionEntry[] {
  return selection.map((entry) =>
    entry.parentId === parentId ? { ...entry, additionalGuestCount: count } : entry
  );
}

export function migrateLegacyTreatmentId(
  treatmentId: string | undefined
): TreatmentSelectionEntry[] | undefined {
  if (!treatmentId) return undefined;
  return [{ parentId: treatmentId, childIds: [] }];
}

export function toggleParentSelection(
  selection: TreatmentSelectionEntry[],
  parentId: string
): TreatmentSelectionEntry[] {
  const exists = selection.some((entry) => entry.parentId === parentId);
  if (exists) {
    return selection.filter((entry) => entry.parentId !== parentId);
  }
  if (selection.length >= MAX_PARENT_TREATMENTS) {
    return selection;
  }
  return [...selection, { parentId, childIds: [] }];
}

/** 親1人メニューで追加人数用子が1つだけのとき、その childId */
export function soleGuestCountChildId(
  parentId: string,
  treatments: TreatmentCatalogItem[]
): string | null {
  const parent = treatments.find((t) => t.id === parentId);
  if (!parent || !isHeadcountParentOnePerson(parent)) return null;
  const guestChildren = getChildTreatments(treatments, parentId).filter(
    (c) => c.allows_guest_count_input
  );
  if (guestChildren.length !== 1) return null;
  return guestChildren[0].id;
}

/** 親選択時、追加人数子が1つだけのパターンでは子を自動選択する */
export function toggleParentSelectionWithAutoGuest(
  selection: TreatmentSelectionEntry[],
  parentId: string,
  treatments: TreatmentCatalogItem[]
): TreatmentSelectionEntry[] {
  const exists = selection.some((entry) => entry.parentId === parentId);
  if (exists) {
    return selection.filter((entry) => entry.parentId !== parentId);
  }
  if (selection.length >= MAX_PARENT_TREATMENTS) {
    return selection;
  }
  const autoGuestChildId = soleGuestCountChildId(parentId, treatments);
  return [
    ...selection,
    {
      parentId,
      childIds: autoGuestChildId ? [autoGuestChildId] : [],
      ...(autoGuestChildId ? { additionalGuestCount: 0 } : {})
    }
  ];
}

/** チップ表示用の子（自動追加の追加人数子は除外） */
export function listOptionChipChildren(
  treatments: TreatmentCatalogItem[],
  parentId: string
): TreatmentCatalogItem[] {
  const autoGuestChildId = soleGuestCountChildId(parentId, treatments);
  return getChildTreatments(treatments, parentId).filter((c) => {
    if (autoGuestChildId && c.id === autoGuestChildId) return false;
    return true;
  });
}

export function toggleChildSelection(
  selection: TreatmentSelectionEntry[],
  parentId: string,
  childId: string,
  treatmentsById?: Map<string, TreatmentCatalogItem>
): TreatmentSelectionEntry[] {
  return selection.map((entry) => {
    if (entry.parentId !== parentId) return entry;
    const hasChild = entry.childIds.includes(childId);
    const nextChildIds = hasChild
      ? entry.childIds.filter((id) => id !== childId)
      : [...entry.childIds, childId];

    let additionalGuestCount = entry.additionalGuestCount;
    if (treatmentsById) {
      const nextEntry = { ...entry, childIds: nextChildIds };
      if (!entryUsesGuestCountInput(nextEntry, treatmentsById)) {
        additionalGuestCount = undefined;
      } else if (additionalGuestCount == null) {
        additionalGuestCount = 0;
      }
    }

    return {
      ...entry,
      childIds: nextChildIds,
      additionalGuestCount
    };
  });
}
