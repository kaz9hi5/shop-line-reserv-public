import type { CustomerErrorRef } from "./customer-errors";
import {
  EDGE_WARNING_GUEST_COUNT_RANGE,
  EDGE_WARNING_GUEST_COUNT_REQUIRED,
  EDGE_WARNING_GUEST_COUNT_WITHOUT_OPTION
} from "./edge-errors";
import {
  parseQuantityUnit,
  type QuantityUnit,
  type TreatmentSlotFields
} from "./treatment-slot-duration";

export type HeadcountHourlyLimitMode = "per_reservation" | "per_person";

export type HeadcountLimitSettings = {
  reservation_limit_mode: "daily" | "hourly" | "both" | null;
  reservation_hourly_limit: number | null;
  headcount_hourly_limit_mode?: HeadcountHourlyLimitMode | string | null;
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

/** 単位「人数」をメニューに使えるか（時間毎上限が数値で設定されているか） */
export function canUseHeadcountUnit(settings: HeadcountLimitSettings): boolean {
  const mode = settings.reservation_limit_mode;
  const hourly = settings.reservation_hourly_limit;
  return (mode === "hourly" || mode === "both") && hourly != null && hourly > 0;
}

/** 人数メニューで選べる人数の上限（= 時間毎の上限数） */
export function headcountMaxFromSettings(settings: HeadcountLimitSettings): number {
  return settings.reservation_hourly_limit ?? 1;
}

/** 追加人数の上限（親1人分を除く） */
export function maxAdditionalGuestsFromSettings(settings: HeadcountLimitSettings): number {
  const hourly = headcountMaxFromSettings(settings);
  return Math.max(hourly - 1, 0);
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

/** 1予約あたりの来店人数（親1人＋追加人数、または固定人数メニュー） */
export function effectiveHeadcountForEntry(
  entry: GuestCountSelectionEntry,
  treatmentsById: Map<string, TreatmentWithGuestFlag>
): number {
  const parent = treatmentsById.get(entry.parentId);
  if (!parent || parseQuantityUnit(parent.quantity_unit) !== "headcount") return 0;

  const fixed = parent.quantity_value ?? 1;
  if (fixed > 1) return fixed;

  if (entryUsesGuestCountInput(entry, treatmentsById)) {
    const extra = entry.additionalGuestCount ?? 0;
    return 1 + extra;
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
): CustomerErrorRef | null {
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

export function validateHeadcountQuantityValue(
  quantityUnit: QuantityUnit,
  quantityValue: number | null,
  settings: HeadcountLimitSettings
): string | null {
  if (quantityUnit !== "headcount") return null;
  if (!canUseHeadcountUnit(settings)) {
    return "単位「人数」を使うには、店の営業情報で「時間毎」の上限数を設定してください。";
  }
  const max = headcountMaxFromSettings(settings);
  const value = quantityValue ?? 0;
  if (value < 1 || value > max) {
    return `人数は 1〜${max} の範囲で設定してください（時間毎の予約上限に合わせています）`;
  }
  return null;
}

export function validateGuestCountInputTreatment(
  allowsGuestCountInput: boolean,
  parentId: string | null | undefined,
  parentTreatment: { quantity_unit: string; quantity_value: number | null } | undefined,
  siblingTreatments: Array<{ allows_guest_count_input?: boolean | null }>,
  childQuantityUnit?: string
): string | null {
  if (!allowsGuestCountInput) return null;
  if (childQuantityUnit != null && parseQuantityUnit(childQuantityUnit) !== "none") {
    return "追加人数入力の子オプションは単位「無」にしてください（人数は予約時に入力します）。";
  }
  if (!parentId) {
    return "追加人数入力は子オプションのみ設定できます。";
  }
  if (!parentTreatment || parseQuantityUnit(parentTreatment.quantity_unit) !== "headcount") {
    return "追加人数入力を使うには、親メニューを単位「人数」かつ1人に設定してください。";
  }
  if ((parentTreatment.quantity_value ?? 1) !== 1) {
    return "追加人数入力を使う親メニューは、人数を1人に固定してください。";
  }
  const other = siblingTreatments.some((t) => t.allows_guest_count_input);
  if (other) {
    return "同じ親の下で、追加人数入力を有効にできる子オプションは1つまでです。";
  }
  return null;
}

/** 追加人数の子と単位「分」の子は同じ親に置けない。別の子は単位「無」のみ。 */
export function validateGuestCountSiblingUnit(
  allowsGuestCountInput: boolean,
  quantityUnit: string,
  siblingTreatments: Array<{
    allows_guest_count_input?: boolean | null;
    quantity_unit?: string | null;
  }>
): string | null {
  const siblingHasGuest = siblingTreatments.some((t) => t.allows_guest_count_input);
  const siblingHasMinute = siblingTreatments.some(
    (t) => parseQuantityUnit(t.quantity_unit) === "minute"
  );
  if (!allowsGuestCountInput && parseQuantityUnit(quantityUnit) === "minute" && siblingHasGuest) {
    return "追加人数入力の子がある親には、単位「分」の子オプションは追加できません。別の子は単位「無」にしてください。";
  }
  if (allowsGuestCountInput && siblingHasMinute) {
    return "単位「分」の子がある親には、追加人数入力を設定できません。追加人数と一緒に付けられる子は単位「無」だけです。";
  }
  return null;
}

export function validateHeadcountTreatmentsAgainstSettings(
  treatments: Array<{
    name: string;
    quantity_unit: string;
    quantity_value: number | null;
    allows_guest_count_input?: boolean | null;
    parent_id?: string | null;
  }>,
  settings: HeadcountLimitSettings
): string | null {
  const headcountMenus = treatments.filter((t) => parseQuantityUnit(t.quantity_unit) === "headcount");
  if (headcountMenus.length === 0) return null;

  if (!canUseHeadcountUnit(settings)) {
    return `人数単位のメニュー（${headcountMenus.map((t) => t.name).join("、")}）があります。先にメニューを変更するか、時間毎の予約上限を設定してください。`;
  }

  const max = headcountMaxFromSettings(settings);
  const over = headcountMenus.filter((t) => (t.quantity_value ?? 0) > max);
  if (over.length > 0) {
    return `人数が時間毎の上限（${max}）を超えるメニューがあります: ${over.map((t) => t.name).join("、")}`;
  }

  for (const t of treatments) {
    if (!t.allows_guest_count_input) continue;
    if (!t.parent_id) {
      return `「${t.name}」は子オプションのみ追加人数入力を設定できます。`;
    }
  }

  return null;
}
