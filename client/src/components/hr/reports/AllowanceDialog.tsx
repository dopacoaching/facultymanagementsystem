'use client'
import { useEffect, useId, useMemo, useState } from 'react'
import { listAllowances, saveAllowance, type AllowanceRow } from '@/services/entries.service'
import { Modal } from '@/components/ui/Modal'
import { ErrorAlert } from '@/components/ui/Skeleton'
import { useToast } from '@/components/ui/Toast'
import { toLocalISO, todayLocal } from '@/utils/date'
import { fmtDay } from './reportShared'
import s from './Reports.module.css'

export interface AllowanceDraft {
  facultyId: string
  date: string
  ta: number
  accommodation: number
  note: string
}

interface AllowanceDialogProps {
  /** Existing amounts to change (faculty and date are then fixed); null = add new. */
  editing: AllowanceDraft | null
  faculty: { _id: string; name: string }[]
  /** The month the calendar opens on (any YYYY-MM-DD in it). */
  defaultDate: string
  accessToken: string
  onClose: () => void
  onSaved: () => void
}

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Calendar cells for a month: leading blanks so the 1st falls under its weekday (Monday first), then each day. */
function monthCells(ym: string): (string | null)[] {
  const [y, m] = ym.split('-').map(Number)
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7
  const days = new Date(y, m, 0).getDate()
  return [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: days }, (_, i) => toLocalISO(new Date(y, m - 1, i + 1))),
  ]
}
function shiftMonth(ym: string, by: number): string {
  const [y, m] = ym.split('-').map(Number)
  return toLocalISO(new Date(y, m - 1 + by, 1)).slice(0, 7)
}
function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
}

/** HR/Admin: enter the TA and accommodation of one faculty on one or more days (same amounts on each),
 *  or change / clear the amounts of one existing day. */
export function AllowanceDialog({ editing, faculty, defaultDate, accessToken, onClose, onSaved }: AllowanceDialogProps) {
  const uid = useId()
  const toast = useToast()
  const today = todayLocal()
  const [facultyId, setFacultyId] = useState(editing?.facultyId ?? '')
  const [month, setMonth] = useState((editing?.date ?? (defaultDate > today ? today : defaultDate)).slice(0, 7))
  const [picked, setPicked] = useState<Set<string>>(() => new Set(editing ? [editing.date] : []))
  const [ta, setTa] = useState(editing?.ta ? String(editing.ta) : '')
  const [accommodation, setAccommodation] = useState(editing?.accommodation ? String(editing.accommodation) : '')
  const [note, setNote] = useState(editing?.note ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  /** Days in the shown month that already have amounts for the chosen faculty. */
  const [existing, setExisting] = useState<Map<string, AllowanceRow>>(new Map())
  useEffect(() => {
    if (editing || !facultyId) { setExisting(new Map()); return }
    let live = true
    const [y, m] = month.split('-').map(Number)
    listAllowances(`${month}-01`, toLocalISO(new Date(y, m, 0)), accessToken)
      .then((rows) => { if (live) setExisting(new Map(rows.filter((r) => r.facultyId === facultyId).map((r) => [r.date, r]))) })
      .catch(() => { if (live) setExisting(new Map()) })
    return () => { live = false }
  }, [editing, facultyId, month, accessToken])

  const cells = useMemo(() => monthCells(month), [month])
  const sortedPicked = useMemo(() => Array.from(picked).sort(), [picked])
  const replacing = sortedPicked.filter((d) => existing.has(d))

  function toggle(d: string) {
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(d)) next.delete(d); else next.add(d)
      return next
    })
  }

  async function save() {
    if (!facultyId) { setError('Select a faculty'); return }
    if (picked.size === 0) { setError('Tick at least one date'); return }
    const t = ta.trim() === '' ? 0 : Number(ta)
    const a = accommodation.trim() === '' ? 0 : Number(accommodation)
    if (!Number.isFinite(t) || !Number.isFinite(a) || t < 0 || a < 0) { setError('Amounts must be zero or more'); return }
    if (!editing && t === 0 && a === 0) { setError('Enter a TA or accommodation amount'); return }
    setSaving(true); setError('')
    try {
      const res = await saveAllowance({ facultyId, dates: sortedPicked, ta: t, accommodation: a, note: note.trim() }, accessToken)
      if (res.saved > 0) toast.success('Saved', `TA and accommodation saved on ${res.saved} ${res.saved === 1 ? 'day' : 'days'}.`)
      else toast.success('Removed', 'TA and accommodation cleared.')
      onSaved()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Could not save')
    } finally { setSaving(false) }
  }

  const total = (Number(ta) || 0) + (Number(accommodation) || 0)

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? 'Edit TA & accommodation' : 'Add TA & accommodation'}
      size="md"
      footer={(
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" form={`${uid}-form`} className="btn btn-primary" disabled={saving}>
            {saving ? <><span className="spinner spinner-on-solid" /> Saving…</>
              : editing || picked.size <= 1 ? 'Save' : `Save for ${picked.size} days`}
          </button>
        </>
      )}
    >
      <form id={`${uid}-form`} className="form-stack" onSubmit={(e) => { e.preventDefault(); save() }}>
        {error && <ErrorAlert message={error} />}
        <div className="form-group">
          <label className="label" htmlFor={`${uid}-faculty`}>Faculty</label>
          <select id={`${uid}-faculty`} className="input" value={facultyId} disabled={!!editing} onChange={(e) => setFacultyId(e.target.value)}>
            <option value="">Select faculty</option>
            {faculty.map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
          </select>
        </div>

        {editing ? (
          <p className="help-text" style={{ margin: 0 }}>Date: <span className="mono">{fmtDay(editing.date)}</span></p>
        ) : (
          <div className="form-group">
            <span className="label" id={`${uid}-dates`}>Dates <span className={s.faint}>(click each day; the same amounts are saved on every ticked day)</span></span>
            <div className={s.calHead}>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setMonth((m) => shiftMonth(m, -1))} aria-label="Previous month">‹</button>
              <span className={s.calTitle}>{monthLabel(month)}</span>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setMonth((m) => shiftMonth(m, 1))} disabled={month >= today.slice(0, 7)} aria-label="Next month">›</button>
            </div>
            <div className={s.calGrid} role="group" aria-labelledby={`${uid}-dates`}>
              {DOW.map((d) => <span key={d} className={s.calDow}>{d}</span>)}
              {cells.map((d, i) => d === null ? <span key={`b${i}`} /> : (
                <button
                  key={d}
                  type="button"
                  className={`${s.calDay} ${existing.has(d) ? s.calHas : ''}`}
                  aria-pressed={picked.has(d)}
                  aria-label={`${fmtDay(d)}${existing.has(d) ? ', already has an amount' : ''}`}
                  disabled={d > today}
                  onClick={() => toggle(d)}
                >
                  {Number(d.slice(8))}
                </button>
              ))}
            </div>
            <div className={s.calLegend}>
              <span><span className={s.calDot} />already has an amount</span>
              {picked.size > 0 && (
                <span>
                  <strong>{picked.size}</strong> {picked.size === 1 ? 'day' : 'days'} ticked
                  {' · '}<button type="button" className="btn btn-ghost btn-sm" style={{ padding: 0, height: 'auto' }} onClick={() => setPicked(new Set())}>Clear</button>
                </span>
              )}
            </div>
            {replacing.length > 0 && (
              <p className="help-text" style={{ margin: 'var(--space-2) 0 0', color: 'var(--color-warning-fg)' }}>
                {replacing.length === 1 ? `${fmtDay(replacing[0])} already has an amount` : `${replacing.length} ticked days already have amounts`} — saving replaces it.
              </p>
            )}
          </div>
        )}

        <div className="form-group">
          <label className="label" htmlFor={`${uid}-ta`}>TA amount per day (₹)</label>
          <input id={`${uid}-ta`} type="number" inputMode="numeric" min={0} step={1} className="input" value={ta} placeholder="Leave empty if none" onChange={(e) => setTa(e.target.value)} />
        </div>
        <div className="form-group">
          <label className="label" htmlFor={`${uid}-acc`}>Accommodation amount per day (₹)</label>
          <input id={`${uid}-acc`} type="number" inputMode="numeric" min={0} step={1} className="input" value={accommodation} placeholder="Leave empty if none" onChange={(e) => setAccommodation(e.target.value)} />
        </div>
        <div className="form-group">
          <label className="label" htmlFor={`${uid}-note`}>Note (optional)</label>
          <input id={`${uid}-note`} className="input" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} />
        </div>
        {!editing && picked.size > 1 && total > 0 && (
          <p className="help-text" style={{ margin: 0 }}>
            Total for {picked.size} days: <strong className="mono">₹{(total * picked.size).toLocaleString('en-IN')}</strong>
          </p>
        )}
        {editing && <p className="help-text" style={{ margin: 0 }}>Clear both amounts and save to remove this day.</p>}
      </form>
    </Modal>
  )
}
