export type QuantityUnit = "minute" | "headcount" | "none";

export type TreatmentSlotFields = {
  quantity_unit: string;
  quantity_value: number | null;
  slot_duration_minutes: number | null;
  duration_minutes: number;
};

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
