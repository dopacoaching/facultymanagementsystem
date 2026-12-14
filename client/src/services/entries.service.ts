import { apiFetch } from './api'

export interface EntryRow {
  _id: string
  /** YYYY-MM-DD */
  date: string
  /** A joint IG class lists every school as 'IG 1 + IG 2'. */
  campusName: string
  /** The schools/campuses the entry covers (several for a joint IG class). */
  campusNames: string[]
  /** One class taught to several IG schools at once. */
  isJoint: boolean
  /** Pushed by an HR/Admin login from their Push Board (not by the campus). */
  byStaff: boolean
  facultyId: string
  facultyName: string
  facultyType: string
  subject: string
  chapter: string
  classMode: string
  startTime: string
  endTime: string
  durationHours: number
  /** Temporary faculty only, and only for HR/Admin: the hourly rate in force that day and hours x rate (₹).
   *  Both null when not applicable, or when the faculty has no rate set yet. */
  payRate: number | null
  pay: number | null
  /** Studio only. SHOOT hours are already multiplied in durationHours. */
  entryType: 'LIVE' | 'SHOOT' | null
  updatedByName: string
  comment: string
  batchName: string
  /** Primary batch first, then any others that sat the same class. */
  batchIds: string[]
  /** Logged by an IG school (no campus name) — edited through the IG endpoints. */
  isIG: boolean
  breakMinutes: number | null
  lunchBreakMinutes: number | null
  afternoonBreakMinutes: number | null
  /** HR/Admin only, filled in by the report page: manually entered TA / accommodation (Rs), carried on the
   *  faculty's first shown entry of that day so it is never counted twice. */
  ta?: number
  accommodation?: number
}

export interface NoClassRow {
  _id: string
  campusName: string
  date: string
  reason: string
  /** Campuses with batches: the batches marked No Class. Empty = the whole campus. */
  batchIds: string[]
  batchNames: string[]
}

export interface EntriesReport {
  from: string
  to: string
  campuses: string[]
  /** True for HR/Admin: temporary faculty's pay is shown on each session. */
  showPay: boolean
  sessions: EntryRow[]
  noClass: NoClassRow[]
  /** Past days with no entry and no No Class marker, per campus. */
  missing: { campusName: string; /** set for campuses with several batches */ batchName?: string; dates: string[] }[]
  truncated: boolean
}

export function getEntriesReport(
  from: string, to: string, token: string, opts: { missingOnly?: boolean } = {},
): Promise<EntriesReport> {
  const extra = opts.missingOnly ? '&missingOnly=1' : ''
  return apiFetch<EntriesReport>(`/hr/reports/entries?from=${from}&to=${to}${extra}`, { token })
}

export interface NoClassDoc {
  _id: string
  campusName: string
  date: string
  reason?: string
  batchIds?: string[]
  batchNames?: string[]
  /** YYYY-MM-DD as written by the server (timezone-proof). */
  day?: string
  markedByName?: string
  /** When it was marked — a class teacher may edit it for 24 hours after. */
  createdAt?: string
}

/** A class teacher's own edit of a No Class entry within the 24-hour window. */
export function updateNoClassEntry(
  id: string,
  data: { date: string; reason: string; markedByName?: string; batchIds: string[] },
  token: string,
): Promise<NoClassDoc> {
  return apiFetch<NoClassDoc>(`/academics/no-class?id=${id}`, { method: 'PATCH', body: data, token })
}

export function markNoClass(
  data: { date: string; reason?: string; markedByName?: string; campusName?: string; batchIds?: string[] },
  token: string,
): Promise<NoClassDoc> {
  return apiFetch<NoClassDoc>('/academics/no-class', { method: 'POST', body: data, token })
}

export function listNoClass(from: string, to: string, token: string): Promise<NoClassDoc[]> {
  return apiFetch<NoClassDoc[]>(`/academics/no-class?from=${from}&to=${to}`, { token })
}

export function updateNoClass(id: string, reason: string, token: string): Promise<NoClassDoc> {
  return apiFetch<NoClassDoc>(`/academics/no-class?id=${id}`, { method: 'PATCH', body: { reason }, token })
}

export function removeNoClass(id: string, token: string): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>(`/academics/no-class?id=${id}`, { method: 'DELETE', token })
}

/** TA / accommodation HR or Admin entered for a faculty on a day (Rs). */
export interface AllowanceRow {
  _id: string
  facultyId: string
  facultyName: string
  facultyType: string
  /** YYYY-MM-DD */
  date: string
  ta: number
  accommodation: number
  note: string
}

export function listAllowances(from: string, to: string, token: string): Promise<AllowanceRow[]> {
  return apiFetch<AllowanceRow[]>(`/hr/reports/allowances?from=${from}&to=${to}`, { token })
}

/** Sets (replaces) the same amounts for a faculty on each of the given days; both 0 removes them. */
export function saveAllowance(
  data: { facultyId: string; dates: string[]; ta: number; accommodation: number; note?: string },
  token: string,
): Promise<{ ok: true; saved: number; removed: number }> {
  return apiFetch<{ ok: true; saved: number; removed: number }>('/hr/reports/allowances', { method: 'PUT', body: data, token })
}
