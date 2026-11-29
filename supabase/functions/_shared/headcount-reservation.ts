import { parseQuantityUnit, type TreatmentSlotFields } from "./treatment-slot-duration.ts";
import {
  EDGE_WARNING_GUEST_COUNT_RANGE,
  EDGE_WARNING_GUEST_COUNT_REQUIRED,
  EDGE_WARNING_GUEST_COUNT_WITHOUT_OPTION
} from "./error-codes.ts";

export type HeadcountHourlyLimitMode = "per_reservation" | "per_person";

export type HeadcountLimitSettings = {
  reservation_limit_mode: string | null;
  reservation_hourly_limit: number | null;
  headcount_hourly_limit_mode?: string | null;
};

export type GuestCountSelectionEntry = {
  parentId: string;
  childIds: string[];
  additionalGuestCount?: number;
};

export type TreatmentWithGuestFlag = TreatmentSlotFields & {
  allows_guest_count_input?: boolean | null;
};

export function parseHeadcountHourlyLimitMode(
  value: string | null | undefined
): HeadcountHourlyLimitMode {
  return value === "per_person" ? "per_person" : "per_reservation";
}

export function headcountMaxFromSettings(settings: HeadcountLimitSettings): number {
  return settings.reservation_hourly_limit ?? 1;
}

export function maxAdditionalGuestsFromSettings(settings: HeadcountLimitSettings): number {
  return Math.max(headcountMaxFromSettings(settings) - 1, 0);
}

export function isHeadcountParentOnePerson(parent: TreatmentSlotFields): boolean {
  return (
    parseQuantityUnit(parent.quantity_unit) === "headcount" &&
    (parent.quantity_value ?? 1) === 1
  );
}

export function findGuestCountInputChildId(
  entry: GuestCountSelectionEntry,
  treatmentsById: Map<string, TreatmentWithGuestFlag>
): string | null {
  for (const childId of entry.childIds) {
    const child = treatmentsById.get(childId);
    if (child?.allows_guest_count_input) return childId;
  }
  return null;
}

export function entryUsesGuestCountInput(
  entry: GuestCountSelectionEntry,
  treatmentsById: Map<string, TreatmentWithGuestFlag>
): boolean {
  const parent = treatmentsById.get(entry.parentId);
  if (!parent || !isHeadcountParentOnePerson(parent)) return false;
  return findGuestCountInputChildId(entry, treatmentsById) != null;
}

export function effectiveHeadcountForEntry(
  entry: GuestCountSelectionEntry,
  treatmentsById: Map<string, TreatmentWithGuestFlag>
): number {
  const parent = treatmentsById.get(entry.parentId);
  if (!parent || parseQuantityUnit(parent.quantity_unit) !== "headcount") return 0;

  const fixed = parent.quantity_value ?? 1;
  if (fixed > 1) return fixed;

  if (entryUsesGuestCountInput(entry, treatmentsById)) {
    return 1 + (entry.additionalGuestCount ?? 0);
  }
  return 1;
}

export function maxHeadcountInTreatments(treatments: TreatmentSlotFields[]): number {
  let max = 0;
  for (const treatment of treatments) {
    if (parseQuantityUnit(treatment.quantity_unit) !== "headcount") continue;
    if (treatment.quantity_value != null && treatment.quantity_value > max) {
      max = treatment.quantity_value;
    }
  }
  return max;
}

export function resolveSlotConsumption(
  mode: HeadcountHourlyLimitMode,
  treatmentIds: string[],
  treatmentsById: Map<string, TreatmentSlotFields>
): number {
  if (mode !== "per_person") return 1;
  const treatments = treatmentIds
    .map((id) => treatmentsById.get(id))
    .filter((t): t is TreatmentSlotFields => t != null);
  const max = maxHeadcountInTreatments(treatments);
  return max > 0 ? max : 1;
}

export function resolveSlotConsumptionFromSelection(
  mode: HeadcountHourlyLimitMode,
  selection: GuestCountSelectionEntry[],
  treatmentsById: Map<string, TreatmentWithGuestFlag>
): number {
  if (mode !== "per_person") return 1;
  let max = 1;
  for (const entry of selection) {
    const count = effectiveHeadcountForEntry(entry, treatmentsById);
    if (count > max) max = count;
  }
  return max;
}

export function validateGuestCountSelection(
  selection: GuestCountSelectionEntry[],
  treatmentsById: Map<string, TreatmentWithGuestFlag>,
  settings: HeadcountLimitSettings
): { code: string; params?: Record<string, number> } | null {
  const maxExtra = maxAdditionalGuestsFromSettings(settings);

  for (const entry of selection) {
    const needsInput = entryUsesGuestCountInput(entry, treatmentsById);
    if (!needsInput) {
      if (entry.additionalGuestCount != null && entry.additionalGuestCount > 0) {
        return { code: EDGE_WARNING_GUEST_COUNT_WITHOUT_OPTION };
      }
      continue;
    }

    const value = entry.additionalGuestCount;
    if (value == null || !Number.isFinite(value)) {
      return { code: EDGE_WARNING_GUEST_COUNT_REQUIRED };
    }
    const n = Math.floor(value);
    if (n < 0 || n > maxExtra) {
      return { code: EDGE_WARNING_GUEST_COUNT_RANGE, params: { max: maxExtra } };
    }
  }
  return null;
}
