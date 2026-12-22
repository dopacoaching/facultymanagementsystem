import { useId } from 'react'
import { Icon } from '@/components/ui/Icon'
import type { Session } from '@/types'
import { SUBJECT_OPTIONS } from '@/components/coordinator/log-session/types'
import { ENTRY_TYPES, ENTRY_TYPE_LABELS, usesFullBreak, type EntryType } from '@/lib/constants/entryTypes'
import { BatchPicker } from './BatchPicker'
import { ChapterChips } from '@/components/coordinator/log-session/ChapterChips'
import { BreakRows, breaksFromMinutes, type BreaksInput } from '@/components/coordinator/log-session'
import { sessionDay } from '@/utils/date'

export interface EditClassSessionForm {
  facultyId: string
  /** Studio entries only; '' hides the selector. */
  entryType: EntryType | ''
  /** Shoot entries: time taken as whole hours + minutes (no start/end/break). */
  shootHours: string
  shootMinutes: string
  subject: string
  /** One class, one subject, one or more chapters. */
  chapters: string[]
  classMode: 'ONLINE' | 'OFFLINE' | 'ONLINE_DOUBT_CLEARANCE' | 'OFFLINE_DOUBT_CLEARANCE' | ''
  /** Only for faculty who log Class / Doubt Clearance separately (see showCategory). */
  sessionCategory: 'CLASS' | 'DOUBT_CLEARANCE' | ''
  updatedByName: string
  comment: string
  startTime: string
  endTime: string
  breaks: BreaksInput
  sessionDate: string
}

export function formFromSession(s: Session): EditClassSessionForm {
  // A Shoot is edited by the time actually taken, not the multiplied hours.
  const rawMins = s.entryType === 'SHOOT' ? Math.round((s.rawDurationHours ?? s.durationHours) * 60) : 0
  return {
    facultyId:     s.facultyId && typeof s.facultyId === 'object' ? s.facultyId._id : s.facultyId,
    entryType:     s.entryType ?? '',
    shootHours:    s.entryType === 'SHOOT' ? String(Math.floor(rawMins / 60)) : '',
    shootMinutes:  s.entryType === 'SHOOT' ? String(rawMins % 60) : '',
    subject:       s.subject,
    chapters:      s.chapters?.length ? s.chapters : s.chapter ? [s.chapter] : [],
    classMode:     s.classMode ?? '',
    sessionCategory: s.sessionCategory ?? '',
    updatedByName: s.updatedByName ?? '',
    comment:       s.comment ?? '',
    startTime:     s.startTime ?? '',
    endTime:       s.endTime ?? '',
    // 0 / absent ⇒ Nil row; the manager re-confirms any real value here.
    breaks:        breaksFromMinutes(s.breakMinutes, s.lunchBreakMinutes, s.afternoonBreakMinutes),
    sessionDate:   sessionDay(s.sessionDate),
  }
}

/** True when the type, times, breaks or Shoot time differ from the saved entry. Hours
 *  are only recalculated then, so editing e.g. the chapter never alters hours that
 *  were saved under an older break rule. */
export function timingChanged(form: EditClassSessionForm, original: EditClassSessionForm): boolean {
  const b = (x: EditClassSessionForm) => JSON.stringify(x.breaks)
  return form.entryType !== original.entryType
    || form.startTime !== original.startTime || form.endTime !== original.endTime
    || b(form) !== b(original)
    || form.shootHours !== original.shootHours || form.shootMinutes !== original.shootMinutes
}

const CLASS_MODE_OPTIONS = [
  { value: 'ONLINE',                  label: 'Online' },
  { value: 'OFFLINE',                 label: 'Offline' },
  { value: 'ONLINE_DOUBT_CLEARANCE',  label: 'Online Doubt Clearance' },
  { value: 'OFFLINE_DOUBT_CLEARANCE', label: 'Offline Doubt Clearance' },
] as const

interface EditClassSessionModalProps {
  /** Teacher edits: chapters the subject offers, suggested on the Chapter box. */
  chapterOptions?: string[]
  form: EditClassSessionForm
  setForm: (updater: (f: EditClassSessionForm) => EditClassSessionForm) => void
  error: string
  saving: boolean
  onClose: () => void
  onSubmit: () => void
  /** Teacher edits: pick "Updated by" from the campus's teachers instead of free text. */
  teacherNames?: string[]
  /** Latest selectable date (teachers can't back-date into the future). */
  maxDate?: string
  /** Teacher edits at a campus with several batches: which batches sat this class. */
  /** Active faculty to choose from; omit to hide the selector. */
  faculty?: { _id: string; name: string; subject: string }[]
  /** Show the Class / Doubt Clearance picker (faculty who must log it). */
  showCategory?: boolean
  batches?: { _id: string; name: string }[]
  batchIds?: string[]
  onBatchIdsChange?: (ids: string[]) => void
}

export function EditClassSessionModal({
  form, setForm, error, saving, onClose, onSubmit, teacherNames, maxDate, chapterOptions, faculty, showCategory, batches, batchIds, onBatchIdsChange,
}: EditClassSessionModalProps) {
  const uid = useId()
  return (
    <div
      role="dialog" aria-modal="true" aria-label="Edit Class Session"
      className="modal-backdrop"
      onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}
    >
      <div className="modal-panel modal-md">
        <div className="modal-header">
          <h2>Edit Class Session</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="modal-close"><Icon name="x" size={16} /></button>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); onSubmit() }}>
        <div className="modal-body">
          {error && <div className="alert alert-error" role="alert" style={{ marginBottom: 'var(--space-4)' }}><span className="alert-icon"><Icon name="alert" size={16} /></span>{error}</div>}
          <div className="input-group-3">
            {faculty && (
              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="label" htmlFor={`${uid}-faculty`}>Faculty</label>
                <select id={`${uid}-faculty`} className="input" value={form.facultyId} onChange={(e) => setForm((f) => ({ ...f, facultyId: e.target.value }))}>
                  {!faculty.some((x) => x._id === form.facultyId) && <option value={form.facultyId}>(current faculty)</option>}
                  {faculty.map((x) => <option key={x._id} value={x._id}>{x.name} — {x.subject}</option>)}
                </select>
              </div>
            )}
            {form.entryType !== '' && (
              <div className="form-group">
                <label className="label" htmlFor={`${uid}-entry-type`}>Entry type</label>
                <select id={`${uid}-entry-type`} className="input" value={form.entryType}
                  onChange={(e) => setForm((f) => ({ ...f, entryType: e.target.value as EntryType }))}>
                  {ENTRY_TYPES.map((t) => <option key={t} value={t}>{ENTRY_TYPE_LABELS[t]}</option>)}
                </select>
              </div>
            )}
            <div className="form-group">
              <label className="label" htmlFor={`${uid}-subject`}>Subject</label>
              <select id={`${uid}-subject`}
                className="input"
                value={form.subject}
                onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value, chapters: f.subject === e.target.value ? f.chapters : [] }))}
              >
                {!SUBJECT_OPTIONS.some((o) => o.value === form.subject) && <option value={form.subject}>{form.subject}</option>}
                {SUBJECT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div className="form-group" style={{ gridColumn: 'span 2' }}>
              <span className="label">Chapters</span>
              <ChapterChips
                value={form.chapters}
                onChange={(v) => setForm((f) => ({ ...f, chapters: v }))}
                options={chapterOptions}
                restrict={!!chapterOptions}
              />
              <span className="help-text">
                {chapterOptions
                  ? 'Add every chapter this class covered. A missing chapter must be added by HR.'
                  : 'Add every chapter this class covered.'}
              </span>
            </div>
            {batches && batches.length > 1 && batchIds && onBatchIdsChange && (
              <BatchPicker batches={batches} value={batchIds} onChange={onBatchIdsChange} />
            )}
            {showCategory && (
              <div className="form-group">
                <label className="label" htmlFor={`${uid}-category`}>Session type</label>
                <select id={`${uid}-category`} className="input" value={form.sessionCategory}
                  onChange={(e) => setForm((f) => ({ ...f, sessionCategory: e.target.value as EditClassSessionForm['sessionCategory'] }))}>
                  <option value="CLASS">Class</option>
                  <option value="DOUBT_CLEARANCE">Doubt Clearance</option>
                </select>
              </div>
            )}
            <div className="form-group">
              <label className="label" htmlFor={`${uid}-class-mode`}>Class Mode</label>
              <select id={`${uid}-class-mode`} className="input" value={form.classMode}
                onChange={(e) => setForm((f) => ({ ...f, classMode: e.target.value as EditClassSessionForm['classMode'] }))}>
                <option value="">— select —</option>
                {CLASS_MODE_OPTIONS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="label" htmlFor={`${uid}-session-date`}>Session Date</label>
              <input id={`${uid}-session-date`} type="date" className="input" value={form.sessionDate} max={maxDate}
                onChange={(e) => setForm((f) => ({ ...f, sessionDate: e.target.value }))} />
            </div>
            <div className="form-group">
              <label className="label" htmlFor={`${uid}-updated-by`}>Updated By</label>
              {teacherNames ? (
                <select id={`${uid}-updated-by`} className="input" value={form.updatedByName} onChange={(e) => setForm((f) => ({ ...f, updatedByName: e.target.value }))}>
                  {form.updatedByName && !teacherNames.includes(form.updatedByName) && (
                    <option value={form.updatedByName}>{form.updatedByName}</option>
                  )}
                  {teacherNames.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              ) : (
                <input id={`${uid}-updated-by`} className="input" value={form.updatedByName} onChange={(e) => setForm((f) => ({ ...f, updatedByName: e.target.value }))} />
              )}
            </div>
            <div className="form-group" style={{ gridColumn: '1 / -1' }}>
              <label className="label" htmlFor={`${uid}-comment`}>Comment</label>
              <textarea id={`${uid}-comment`} className="input" rows={2} maxLength={500} value={form.comment} style={{ resize: 'vertical' }}
                onChange={(e) => setForm((f) => ({ ...f, comment: e.target.value }))} />
            </div>
            {form.entryType === 'SHOOT' ? (
              <>
                <div className="form-group">
                  <label className="label" htmlFor={`${uid}-total-hours`}>Total Hours</label>
                  <input id={`${uid}-total-hours`} type="number" min={0} step={1} className="input" value={form.shootHours} onChange={(e) => setForm((f) => ({ ...f, shootHours: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="label" htmlFor={`${uid}-minutes`}>Minutes</label>
                  <input id={`${uid}-minutes`} type="number" min={0} max={59} step={1} className="input" value={form.shootMinutes} onChange={(e) => setForm((f) => ({ ...f, shootMinutes: e.target.value }))} />
                </div>
              </>
            ) : (
              <>
                <div className="form-group">
                  <label className="label" htmlFor={`${uid}-start-time`}>Start Time</label>
                  <input id={`${uid}-start-time`} type="time" className="input" value={form.startTime} onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="label" htmlFor={`${uid}-end-time`}>End Time</label>
                  <input id={`${uid}-end-time`} type="time" className="input" value={form.endTime} onChange={(e) => setForm((f) => ({ ...f, endTime: e.target.value }))} />
                </div>
              </>
            )}
          </div>
          {form.entryType !== 'SHOOT' && (
            <BreakRows breaks={form.breaks} onBreaksChange={(b) => setForm((f) => ({ ...f, breaks: b }))} fullDeduction={usesFullBreak(form.entryType)} />
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <><span className="spinner" /> Saving…</> : 'Save Changes'}
          </button>
        </div>
        </form>
      </div>
    </div>
  )
}
