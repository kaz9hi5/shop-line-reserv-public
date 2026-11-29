import type { Database } from "./database.types";

export type QuantityUnit = "minute" | "headcount" | "none";

export type TreatmentSlotFields = Pick<
  Database["public"]["Tables"]["treatments"]["Row"],
  "quantity_unit" | "quantity_value" | "slot_duration_minutes" | "duration_minutes"
>;

export function parseQuantityUnit(value: string | null | undefined): QuantityUnit {
  if (value === "headcount" || value === "none") return value;
  return "minute";
}

export function resolveTreatmentSlotDurationMinutes(
  treatment: TreatmentSlotFields,
  defaultSlotMinutes: number
): number {
  switch (parseQuantityUnit(treatment.quantity_unit)) {
    case "minute":
      return treatment.quantity_value ?? treatment.duration_minutes;
    case "headcount":
      return defaultSlotMinutes;
    case "none":
      return defaultSlotMinutes;
    default:
      return treatment.duration_minutes;
  }
}

export function formatTreatmentQuantityLabel(treatment: TreatmentSlotFields): string {
  switch (parseQuantityUnit(treatment.quantity_unit)) {
    case "minute": {
      const minutes = treatment.quantity_value ?? treatment.duration_minutes;
      return `${minutes}分`;
    }
    case "headcount":
      return treatment.quantity_value != null ? `${treatment.quantity_value}人` : "";
    case "none":
      return "";
    default:
      return `${treatment.duration_minutes}分`;
  }
}

export function formatTreatmentCustomerPriceLine(
  treatment: TreatmentSlotFields & { price_yen: number }
): string {
  const quantityLabel = formatTreatmentQuantityLabel(treatment);
  const price = `¥${treatment.price_yen.toLocaleString("ja-JP")}`;
  return quantityLabel ? `${quantityLabel} / ${price}` : price;
}

export function formatTreatmentAdminTimeColumn(
  treatment: TreatmentSlotFields & { allows_guest_count_input?: boolean | null }
): string {
  if (treatment.allows_guest_count_input) {
    return "追加人数";
  }
  switch (parseQuantityUnit(treatment.quantity_unit)) {
    case "minute":
      return `${treatment.quantity_value ?? treatment.duration_minutes}分`;
    case "headcount":
      return treatment.quantity_value != null ? `${treatment.quantity_value}人` : "-";
    case "none":
      return "-";
    default:
      return `${treatment.duration_minutes}分`;
  }
}

export function formatReservationTreatmentPriceLine(reservation: {
  treatment_quantity_snapshot: string;
  treatment_price_yen_snapshot: number;
}): string {
  const price = `¥${reservation.treatment_price_yen_snapshot.toLocaleString("ja-JP")}`;
  return reservation.treatment_quantity_snapshot
    ? `${reservation.treatment_quantity_snapshot} / ${price}`
    : price;
}

export function buildTreatmentDbFields(input: {
  quantityUnit: QuantityUnit;
  quantityValue: number | null;
  slotDurationMinutes: number | null;
  defaultSlotMinutes: number;
}): {
  quantity_unit: QuantityUnit;
  quantity_value: number | null;
  slot_duration_minutes: number | null;
  duration_minutes: number;
} {
  const { quantityUnit, quantityValue, slotDurationMinutes, defaultSlotMinutes } = input;
  if (quantityUnit === "minute") {
    const minutes = quantityValue ?? 60;
    return {
      quantity_unit: "minute",
      quantity_value: minutes,
      slot_duration_minutes: minutes,
      duration_minutes: minutes
    };
  }
  if (quantityUnit === "headcount") {
    return {
      quantity_unit: "headcount",
      quantity_value: quantityValue,
      slot_duration_minutes: null,
      duration_minutes: defaultSlotMinutes
    };
  }
  return {
    quantity_unit: "none",
    quantity_value: null,
    slot_duration_minutes: null,
    duration_minutes: defaultSlotMinutes
  };
}
