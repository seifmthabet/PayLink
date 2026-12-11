/**
 * The business date is the calendar date in Cairo, not in UTC, and it decides
 * which settlement file a payment belongs to. The offset is never hard-coded:
 * Egypt changes it with daylight saving time, so `Intl` does the work.
 */
export function businessDate(at: Date, timeZone = 'Africa/Cairo'): string {
  // The en-CA locale writes dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

/** True for a real calendar date written as YYYY-MM-DD (rejects 2026-02-30). */
export function isValidBusinessDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}
