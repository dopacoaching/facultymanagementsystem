'use client'
import { useState } from 'react'
import { listNoClass, markNoClass } from '@/services/entries.service'
import { useAsyncResource } from '@/hooks/useAsyncResource'
import { FormField } from '@/components/ui/FormField'
import { ErrorAlert } from '@/components/ui/Skeleton'
import { useToast } from '@/components/ui/Toast'
import { Icon } from '@/components/ui/Icon'
import { addDays, toLocalISO, todayLocal } from '@/utils/date'
import { CheckRow } from './EntryParts'
import s from './Entry.module.css'

function fmtDay(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

/** Fixed reasons offered in the dropdown; anything else goes under Other (typed). */
export const FIXED_REASONS = ['Faculty cancellation', 'No schedule']
export const OTHER = 'OTHER'

/**
 * "No Class" marker for the coordinator's campus. A day with no entries and no
 * marker is red-flagged on the HR/Admin Entries Report, so days without any
 * teaching must be confirmed here.
 *
 * `staffCampus`: HR/Admin marking from their Push Board for this campus. There is
 * no "Marked by" to pick — the server records their own login.
 */
export function NoClassCard({ accessToken, teachers, batches = [], staffCampus }: {
  accessToken: string
  teachers: string[]
  /** Campuses that run several batches: lets the teacher mark only some of them. */
  batches?: { _id: string; name: string }[]
  staffCampus?: string
}) {
  const toast = useToast()
  const today = todayLocal()
  const [date, setDate] = useState(today)
  const [reasonKind, setReasonKind] = useState('')
  const [otherReason, setOtherReason] = useState('')
  const [by, setBy] = useState('')
  const [batchIds, setBatchIds] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const recent = useAsyncResource(
    () => listNoClass(addDays(today, -60), today, accessToken),
    [accessToken],
    { enabled: !!accessToken },
  )

  // HR/Admin get every campus's markers back: show only this campus's.
  const recentDays = (recent.data ?? []).filter((n) => !staffCampus || n.campusName === staffCampus)

  async function mark() {
    setError('')
    if (!date) { setError('Select the date'); return }
    if (!staffCampus && !by) { setError('Select who is marking this'); return }
    if (!reasonKind) { setError('Select the reason'); return }
    const reason = reasonKind === OTHER ? otherReason.trim() : reasonKind
    if (!reason) { setError('Enter the reason for no class'); return }
    setSaving(true)
    try {
      await markNoClass({
        date, reason, batchIds: batchIds.length ? batchIds : undefined,
        ...(staffCampus ? { campusName: staffCampus } : { markedByName: by }),
      }, accessToken)
      const which = batchIds.length ? batches.filter((b) => batchIds.includes(b._id)).map((b) => b.name).join(', ') : ''
      toast.success('Marked as No Class', `${fmtDay(date)} is recorded as a day with no class${which ? ` for ${which}` : ''}.`)
      setBatchIds([])
      setReasonKind('')
      setOtherReason('')
      recent.refetch()
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Could not mark No Class')
    } finally { setSaving(false) }
  }

  return (
    <details className={`card card-quiet ${s.noClass}`}>
      <summary>
        <span>No Class</span>
        <span className={s.noClassChevron}><Icon name="chevronDown" size={18} /></span>
      </summary>
      <div className={s.noClassBody}>
        {staffCampus ? (
          <p className={`${s.muted} ${s.lead}`}>
            Mark a day with no class at {staffCampus}. It is recorded as marked by you. Remove a mistake from No Class Days.
          </p>
        ) : (
          <p className={`${s.muted} ${s.lead}`}>
            If no class was held at your campus on a day, mark it here. Otherwise the day shows as
            &ldquo;report not submitted&rdquo; for HR. Marked by mistake? You can edit it from History for 24 hours; after that ask HR.
          </p>
        )}

        {error && (
          <div className="alert alert-warning" role="alert">
            <span className="alert-icon" aria-hidden="true">!</span>{error}
          </div>
        )}

        <div className="input-group">
          <FormField label="Date" htmlFor="nc-date" required>
            <input id="nc-date" type="date" className="input" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
          </FormField>
          {!staffCampus && (
            <FormField label="Marked by" htmlFor="nc-by" required>
              <select id="nc-by" className="input" value={by} onChange={(e) => setBy(e.target.value)}>
                <option value="">— select —</option>
                {teachers.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </FormField>
          )}
        </div>
        {batches.length > 1 && (
          <FormField label="Batches" htmlFor="nc-batches" hint="Tick only the batches that had no class. Leave all unticked if the whole campus had none.">
            <div id="nc-batches" role="group" aria-label="Batches" className={s.checkList}>
              {batches.map((b) => {
                const checked = batchIds.includes(b._id)
                return (
                  <CheckRow
                    key={b._id}
                    checked={checked}
                    onChange={() => setBatchIds(checked ? batchIds.filter((id) => id !== b._id) : [...batchIds, b._id])}
                  >
                    {b.name}
                  </CheckRow>
                )
              })}
            </div>
          </FormField>
        )}
        <FormField label="Reason" htmlFor="nc-reason" required>
          <select id="nc-reason" className="input" value={reasonKind} onChange={(e) => setReasonKind(e.target.value)}>
            <option value="">— select —</option>
            {FIXED_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
            <option value={OTHER}>Other</option>
          </select>
        </FormField>
        {reasonKind === OTHER && (
          <FormField label="Enter the reason" htmlFor="nc-other" required hint="e.g. holiday, exam day">
            <input id="nc-other" className="input" value={otherReason} maxLength={120} autoFocus onChange={(e) => setOtherReason(e.target.value)} />
          </FormField>
        )}
        <div className={s.inlineActions}>
          <button type="button" className="btn btn-outline" onClick={mark} disabled={saving}>
            {saving ? <><span className="spinner" /> Saving…</> : 'Mark as No Class'}
          </button>
        </div>

        {recent.status === 'error' && (
          <ErrorAlert message={recent.error?.message ?? ''} what="Couldn't load your No Class days" onRetry={recent.refetch} />
        )}
        {recentDays.length > 0 && (
          <ul className={s.noClassList} aria-label="Recent No Class days">
            {recentDays.map((n) => (
              <li key={n._id} className={s.noClassItem}>
                <span className={s.noClassDay}>{fmtDay(n.day ?? toLocalISO(new Date(n.date)))}</span>
                {n.batchIds?.length ? (
                  <span className="badge badge-gray">{n.batchIds.map((id) => batches.find((b) => b._id === id)?.name ?? 'Batch').join(', ')}</span>
                ) : null}
                {n.reason && <span className={s.muted}>{n.reason}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  )
}
