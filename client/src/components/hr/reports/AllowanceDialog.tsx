'use client'
import { useId, useState } from 'react'
import { saveAllowance } from '@/services/entries.service'
import { Modal } from '@/components/ui/Modal'
import { ErrorAlert } from '@/components/ui/Skeleton'
import { useToast } from '@/components/ui/Toast'
import { toLocalISO } from '@/utils/date'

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
  /** Pre-selected date for a new entry. */
  defaultDate: string
  accessToken: string
  onClose: () => void
  onSaved: () => void
}

/** HR/Admin: enter, change or clear the TA and accommodation amount of one faculty on one day. */
export function AllowanceDialog({ editing, faculty, defaultDate, accessToken, onClose, onSaved }: AllowanceDialogProps) {
  const uid = useId()
  const toast = useToast()
  const today = toLocalISO(new Date())
  const [facultyId, setFacultyId] = useState(editing?.facultyId ?? '')
  const [date, setDate] = useState(editing?.date ?? (defaultDate > today ? today : defaultDate))
  const [ta, setTa] = useState(editing?.ta ? String(editing.ta) : '')
  const [accommodation, setAccommodation] = useState(editing?.accommodation ? String(editing.accommodation) : '')
  const [note, setNote] = useState(editing?.note ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function save() {
    if (!facultyId) { setError('Select a faculty'); return }
    if (!date) { setError('Select the date'); return }
    const t = ta.trim() === '' ? 0 : Number(ta)
    const a = accommodation.trim() === '' ? 0 : Number(accommodation)
    if (!Number.isFinite(t) || !Number.isFinite(a) || t < 0 || a < 0) { setError('Amounts must be zero or more'); return }
    if (!editing && t === 0 && a === 0) { setError('Enter a TA or accommodation amount'); return }
    setSaving(true); setError('')
    try {
      const res = await saveAllowance({ facultyId, date, ta: t, accommodation: a, note: note.trim() }, accessToken)
      toast.success(res.removed ? 'Removed' : 'Saved', res.removed ? 'TA and accommodation cleared.' : 'TA and accommodation saved.')
      onSaved()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Could not save')
    } finally { setSaving(false) }
  }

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
            {saving ? <><span className="spinner spinner-on-solid" /> Saving…</> : 'Save'}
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
        <div className="form-group">
          <label className="label" htmlFor={`${uid}-date`}>Date</label>
          <input id={`${uid}-date`} type="date" className="input" value={date} max={today} disabled={!!editing} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="form-group">
          <label className="label" htmlFor={`${uid}-ta`}>TA amount (₹)</label>
          <input id={`${uid}-ta`} type="number" inputMode="numeric" min={0} step={1} className="input" value={ta} placeholder="Leave empty if none" onChange={(e) => setTa(e.target.value)} />
        </div>
        <div className="form-group">
          <label className="label" htmlFor={`${uid}-acc`}>Accommodation amount (₹)</label>
          <input id={`${uid}-acc`} type="number" inputMode="numeric" min={0} step={1} className="input" value={accommodation} placeholder="Leave empty if none" onChange={(e) => setAccommodation(e.target.value)} />
        </div>
        <div className="form-group">
          <label className="label" htmlFor={`${uid}-note`}>Note (optional)</label>
          <input id={`${uid}-note`} className="input" value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} />
        </div>
        {editing && <p className="help-text" style={{ margin: 0 }}>Clear both amounts and save to remove this entry.</p>}
      </form>
    </Modal>
  )
}
