import {
  effectiveHeadcountForEntry,
  entryUsesGuestCountInput,
  parseHeadcountHourlyLimitMode,
  resolveSlotConsumptionFromSelection,
  type HeadcountHourlyLimitMode,
  type TreatmentWithGuestFlag
} from "./headcount-reservation.ts";
import { parseQuantityUnit, resolveTreatmentSlotDurationMinutes, type TreatmentSlotFields } from "./treatment-slot-duration.ts";

export const MAX_PARENT_TREATMENTS = 3;

export type TreatmentSelectionEntry = {
  parentId: string;
  childIds: string[];
  additionalGuestCount?: number;
};

export type TreatmentRow = TreatmentSlotFields & {
  id: string;
  name: string;
  price_yen: number;
  parent_id: string | null;
  allows_guest_count_input?: boolean | null;
};

export type TreatmentItemInput = {
  treatment_id: string;
  parent_treatment_id: string | null;
  guest_count?: number | null;
};

export function parseTreatmentSelection(value: unknown): TreatmentSelectionEntry[] | null {
  if (!Array.isArray(value)) return null;
  const result: TreatmentSelectionEntry[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return null;
    const parentId = String((entry as { parentId?: unknown }).parentId ?? "").trim();
    if (!parentId) return null;
    const rawChildIds = (entry as { childIds?: unknown }).childIds;
    const childIds = Array.isArray(rawChildIds)
      ? rawChildIds.map((id) => String(id).trim()).filter(Boolean)
      : [];
    let additionalGuestCount: number | undefined;
    const rawExtra = (entry as { additionalGuestCount?: unknown }).additionalGuestCount;
    if (rawExtra != null) {
      const n = Number(rawExtra);
      if (!Number.isFinite(n)) return null;
      additionalGuestCount = Math.floor(n);
    }
    result.push({
      parentId,
      childIds,
      ...(additionalGuestCount != null ? { additionalGuestCount } : {})
    });
  }
  return result.length > 0 ? result : null;
}

export function buildTreatmentItemInputs(selection: TreatmentSelectionEntry[]): TreatmentItemInput[] {
  const items: TreatmentItemInput[] = [];
  for (const entry of selection) {
    items.push({ treatment_id: entry.parentId, parent_treatment_id: null });
    for (const childId of entry.childIds) {
      items.push({ treatment_id: childId, parent_treatment_id: entry.parentId });
    }
  }
  return items;
}

export function resolveSelectionSlotConsumption(
  selection: TreatmentSelectionEntry[],
  treatmentsById: Map<string, TreatmentRow>,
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
  treatmentIds: string[],
  treatmentsById: Map<string, TreatmentRow>,
  defaultSlotMinutes: number
): number {
  let max = 0;
  for (const id of treatmentIds) {
    const treatment = treatmentsById.get(id);
    if (!treatment) continue;
    max = Math.max(max, resolveTreatmentSlotDurationMinutes(treatment, defaultSlotMinutes));
  }
  return max > 0 ? max : defaultSlotMinutes;
}

export function formatQuantityLabel(treatment: TreatmentRow): string {
  switch (treatment.quantity_unit) {
    case "minute":
      return `${treatment.quantity_value ?? treatment.duration_minutes}分`;
    case "headcount":
      return treatment.quantity_value != null ? `${treatment.quantity_value}人` : "";
    default:
      return "";
  }
}

export function formatSelectionDisplayName(
  selection: TreatmentSelectionEntry[],
  treatmentsById: Map<string, TreatmentRow>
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
  treatmentsById: Map<string, TreatmentRow>
): string {
  const parts: string[] = [];
  for (const entry of selection) {
    const parent = treatmentsById.get(entry.parentId);
    if (parent && parseQuantityUnit(parent.quantity_unit) === "headcount") {
      const total = effectiveHeadcountForEntry(entry, treatmentsById);
      if (total > 0) parts.push(`${total}人`);
    } else if (parent) {
      const label = formatQuantityLabel(parent);
      if (label) parts.push(label);
    }
    for (const childId of entry.childIds) {
      const child = treatmentsById.get(childId);
      if (!child || child.allows_guest_count_input) continue;
      const label = formatQuantityLabel(child);
      if (label) parts.push(label);
    }
  }
  return parts.join(" / ");
}

export function resolveSelectionTotalPrice(
  treatmentIds: string[],
  treatmentsById: Map<string, TreatmentRow>
): number {
  let total = 0;
  for (const id of treatmentIds) {
    const treatment = treatmentsById.get(id);
    if (treatment) total += treatment.price_yen;
  }
  return total;
}

export function collectTreatmentIdsFromSelection(selection: TreatmentSelectionEntry[]): string[] {
  const ids: string[] = [];
  for (const entry of selection) {
    ids.push(entry.parentId);
    ids.push(...entry.childIds);
  }
  return ids;
}
