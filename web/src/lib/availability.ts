import type { Database } from "./database.types";
import type { ReservationTimeBlock } from "./reservations";
import { selectFromTable } from "./admin-db-proxy";
import { formatYmdInJst } from "./settings";
import {
  canStartTreatmentAt,
  CUSTOMER_SLOT_INTERVAL_MINUTES,
  type BusinessHoursConfig
} from "./time-slot-grid";
import {
  type CustomerSlotIntervalMinutes,
  parseCustomerSlotIntervalMinutes
} from "./business-hours-time";

type AppSettings = Database["public"]["Tables"]["app_settings"]["Row"];
type BusinessHoursOverride = Database["public"]["Tables"]["business_hours_overrides"]["Row"];
const DEFAULT_SHOP_ID = "default";

type BusinessHours = BusinessHoursConfig;

/**
 * Get app settings (via Edge Function)
 */
async function getAppSettings(): Promise<AppSettings> {
  try {
    const data = await selectFromTable<AppSettings>("app_settings", {
      where: { shop_id: DEFAULT_SHOP_ID },
      limit: 1
    });
    
    if (!data || data.length === 0) {
      throw new Error("App settings not found");
    }

    return data[0];
  } catch (error) {
    throw new Error(`Failed to fetch app settings: ${error instanceof Error ? error.message : "Unknown error"}`);
  }
}

/**
 * Get business hours for a specific date
 */
export async function getBusinessHoursForDate(date: Date): Promise<BusinessHours> {
  const settings = await getAppSettings();
  const dateStr = formatYmdInJst(date);

  // Check for override (via Edge Function)
  const overrideData = await selectFromTable<BusinessHoursOverride>("business_hours_overrides", {
    where: { day: dateStr },
    limit: 1
  });
  const override = overrideData && overrideData.length > 0 ? overrideData[0] : null;

  if (override) {
    const overrideTyped = override as BusinessHoursOverride;
    return {
      openTime: overrideTyped.open_time,
      closeTime: overrideTyped.close_time,
      lunchEnabled: overrideTyped.lunch_enabled,
      lunchStart: overrideTyped.lunch_start || undefined,
      lunchEnd: overrideTyped.lunch_end || undefined
    };
  }

  // Use default
  return {
    openTime: settings.default_open_time,
    closeTime: settings.default_close_time,
    lunchEnabled: settings.default_lunch_enabled,
    lunchStart: settings.default_lunch_start || undefined,
    lunchEnd: settings.default_lunch_end || undefined
  };
}

/**
 * Parse time string (HH:mm) to minutes from midnight
 */
function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

/**
 * Format minutes from midnight to time string (HH:mm)
 */
function minutesToTime(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

/**
 * Get available time slots for a date (canStartTreatmentAt のみ。他予約との重複は見ない)
 */
export async function getAvailableTimeSlots(
  date: Date,
  treatmentDurationMinutes: number,
  _existingReservations: ReservationTimeBlock[],
  slotIntervalMinutes?: CustomerSlotIntervalMinutes
): Promise<string[]> {
  const businessHours = await getBusinessHoursForDate(date);
  const openMinutes = timeToMinutes(businessHours.openTime);
  const closeMinutes = timeToMinutes(businessHours.closeTime);

  let interval = slotIntervalMinutes;
  if (interval == null) {
    try {
      const settings = await getAppSettings();
      interval = parseCustomerSlotIntervalMinutes(settings.customer_slot_interval_minutes);
    } catch {
      interval = CUSTOMER_SLOT_INTERVAL_MINUTES;
    }
  }

  const availableSlots: string[] = [];

  for (let minutes = openMinutes; minutes < closeMinutes; minutes += interval) {
    if (!canStartTreatmentAt(minutes, treatmentDurationMinutes, businessHours)) {
      continue;
    }
    availableSlots.push(minutesToTime(minutes));
  }

  return availableSlots;
}

/**
 * Calculate next available time after a reservation
 * Based on: reservation start time + treatment duration
 */
export function calculateNextAvailableTime(
  reservationStartTime: string, // HH:mm
  treatmentDurationMinutes: number
): string {
  const startMinutes = timeToMinutes(reservationStartTime);
  const nextMinutes = startMinutes + treatmentDurationMinutes;
  return minutesToTime(nextMinutes);
}

