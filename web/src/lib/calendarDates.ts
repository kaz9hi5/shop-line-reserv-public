/**
 * True when the given calendar date (local year/month/day) is strictly before today's local date.
 * Matches admin DayCalendar / reservation-day boundaries (local midnight).
 */
export function isPastCalendarDate(date: Date): boolean {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const targetDate = new Date(date);
  targetDate.setHours(0, 0, 0, 0);
  return targetDate < today;
}
