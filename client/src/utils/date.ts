/**
 * Local-date helpers.
 *
 * `new Date().toISOString().slice(0, 10)` returns the UTC calendar day, which
 * in IST (UTC+5:30) is *yesterday* between midnight and 05:30 local time —
 * wrong default session dates, wrong max-date pickers, and wrong "today"
 * dashboard windows. Always use these helpers for calendar-day strings.
 */

/** Format a Date as YYYY-MM-DD in the user's local timezone. */
export function toLocalISO(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Start of a history list's default range: the 1st of this month, or a week back if that is earlier —
 *  so on the 1st the last days of the previous month (still editable) are not hidden. */
export function defaultHistoryFrom(now: Date = indiaNow()): string {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const weekAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7)
  return toLocalISO(weekAgo < monthStart ? weekAgo : monthStart)
}

/** Every campus is in India: calendar days are India days, whatever time zone a device is set to.
 *  (A phone left on a US time zone otherwise shows each stored date a day early.) */
export const APP_TIME_ZONE = 'Asia/Kolkata'

/** YYYY-MM-DD of an instant (a Date or a stored ISO string) in India time. */
export function indiaDay(v: Date | string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Date(v).toLocaleDateString('en-CA', { timeZone: APP_TIME_ZONE })
}

/** A Date whose year / month / day are India's today (at local noon), for calendar maths such as
 *  "1st of this month" or "30 days back". Not a real point in time — never use it for clock times. */
export function indiaNow(): Date {
  const [y, m, d] = indiaDay(new Date()).split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}

/** Today's date as YYYY-MM-DD in India time — the same on every device. */
export function todayLocal(): string {
  return indiaDay(new Date())
}

/** A stored session / No Class date as its calendar day (YYYY-MM-DD), the same on every device. */
export const sessionDay = (v: string | Date): string => indiaDay(v)

/** Shows a stored session date, e.g. "16 Dec 2026" (or "16 Dec"), the same on every device. */
export function fmtSessionDate(v: string | Date, withYear = true): string {
  return new Date(v).toLocaleDateString('en-IN', {
    day: '2-digit', month: 'short', ...(withYear ? { year: 'numeric' as const } : {}), timeZone: APP_TIME_ZONE,
  })
}

/** Add n days to a YYYY-MM-DD string (parsed at local noon to dodge DST/offset edges). */
export function addDays(dateStr: string, n: number): string {
  const d = new Date(dateStr + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return toLocalISO(d)
}

/** True for a complete 'YYYY-MM' value with a plausible year. Browsers without a month picker (desktop
 *  Firefox/Safari) hand over half-typed text such as '2', '2026-1' or '0002-10' while the user types. */
export const isMonthValue = (v: string): boolean => {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(v)
  return !!m && Number(m[1]) >= 2000
}

/** First and last selectable day of a 'YYYY-MM' month: the end of the month, capped at today.
 *  `max < min` means the whole month is in the future. */
export function monthRange(month: string, today: string = todayLocal()): { min: string; max: string } {
  const [y, m] = month.split('-').map(Number)
  const end = `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`
  return { min: `${month}-01`, max: end < today ? end : today }
}

/** The date to show after the month changes: the current one if it still falls in the month, else
 *  today if that is in the month, else the month's last selectable day. Never empty for a past month —
 *  an empty date input opens its picker on today's month, where every day is out of range. */
export function dateForMonth(prevDate: string, month: string, today: string = todayLocal()): string {
  if (!isMonthValue(month)) return prevDate
  const { min, max } = monthRange(month, today)
  if (max < min) return ''                       // a future month: nothing is selectable
  if (prevDate >= min && prevDate <= max) return prevDate
  return today >= min && today <= max ? today : max
}
