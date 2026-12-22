'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAppSelector } from '@/store/hooks'
import { getAll as getFaculty, getBatches } from '@/services/faculty.service'
import type { Batch } from '@/services/faculty.service'
import { getMyCampus, getPushBoardCampuses, type MyCampus } from '@/services/campus.service'
import { create as createIGSession } from '@/services/ig-session.service'
import { apiFetch } from '@/services/api'
import type { Faculty } from '@/types'
import { useAsyncResource } from '@/hooks/useAsyncResource'
import { ErrorAlert } from '@/components/ui/Skeleton'
import { FormField } from '@/components/ui/FormField'
import { useToast } from '@/components/ui/Toast'
import { NoClassCard } from '@/components/coordinator/NoClassCard'
import { NotSubmittedNotice } from '@/components/coordinator/NotSubmittedNotice'
import { ConfirmEntryModal } from '@/components/coordinator/ConfirmEntryModal'
import { Icon } from '@/components/ui/Icon'
import { StepCard, CheckRow, HoursReadout, SavedPanel } from '@/components/coordinator/EntryParts'
import s from '@/components/coordinator/Entry.module.css'
import { fmtDay } from '@/components/hr/reports/reportShared'
import { todayLocal, dateForMonth, isMonthValue } from '@/utils/date'
import { ENTRY_TYPES, ENTRY_TYPE_LABELS, SHOOT_MULTIPLIER, shootHours, usesFullBreak } from '@/lib/constants/entryTypes'
import {
  EMPTY_FORM, FormState, computeDuration, computeShootDuration, monthBounds, teaBreakAsBreaks, formatHM,
  SUBJECT_OPTIONS, CLASS_MODE_OPTIONS, SubjectField, ChaptersField, BreakRow,
} from '@/components/coordinator/log-session'

const batchCampusOf = (b: Batch) => (b.campusId && typeof b.campusId === 'object' ? b.campusId._id : b.campusId)

/**
 * Push Board — the one session-entry form for class teachers (campus logins)
 * and IG class teachers. Campus is fixed to the login; offline centres and IG
 * schools also pick one of that campus's batches.
 *
 * `staff`: the HR/Admin Push Board. They pick any campus or IG school, and the
 * server records "Entered by" / "Marked by" as their own login.
 */
export function PushBoard({ staff = false }: { staff?: boolean }) {
  const { accessToken, role, campusName } = useAppSelector((s) => s.auth)
  const toast = useToast()

  const facultyRes = useAsyncResource<Faculty[]>(
    () => getFaculty(accessToken!),
    [accessToken],
    { enabled: !!accessToken },
  )
  const facultyList = facultyRes.data ?? []

  // Campus name, teacher names and batch campus come from the campus record that
  // HR/Admin maintain in Setup (looked up from the login).
  const myCampusRes = useAsyncResource<MyCampus>(
    () => getMyCampus(accessToken!),
    [accessToken],
    { enabled: !!accessToken && !staff },
  )
  // HR/Admin: every campus and IG school, and the one picked in the Campus dropdown.
  const campusListRes = useAsyncResource<MyCampus[]>(
    () => getPushBoardCampuses(accessToken!),
    [accessToken],
    { enabled: !!accessToken && staff },
  )
  const [pickedCampus, setPickedCampus] = useState('')
  const campusRes = staff ? campusListRes : myCampusRes
  const myCampus = staff ? campusListRes.data?.find((c) => c.name === pickedCampus) : myCampusRes.data
  const isIG = staff ? myCampus?.kind === 'IG' : role === 'IG_CLASS_TEACHER'
  const batchCampusId = myCampus?.batchCampusId ?? undefined
  const campusLabel = staff ? myCampus?.name ?? null : myCampus?.name ?? (isIG ? null : campusName)
  const teacherNames = myCampus?.teachers ?? []
  const hasEntryTypes = !isIG && myCampus?.hasEntryTypes === true

  const batchesRes = useAsyncResource<Batch[]>(
    () => getBatches(accessToken!),
    [accessToken],
    { enabled: !!accessToken && !!batchCampusId },
  )
  const campusBatches = useMemo(
    () => (batchesRes.data ?? []).filter((b) => batchCampusOf(b) === batchCampusId),
    [batchesRes.data, batchCampusId],
  )
  // A campus linked to batches asks for one — unless it has none set up yet.
  const needsBatch = !!batchCampusId && (batchesRes.status === 'loading' || campusBatches.length > 0)
  // Campuses with several batches may run one class for more than one of them at once.
  const multiBatch = needsBatch && campusBatches.length > 1

  // The date starts empty: the teacher must pick the day the class was taught. A pre-filled "today"
  // was often left as is for yesterday's class, saving it a day late.
  const [form,   setForm]   = useState<FormState>(() => ({ ...EMPTY_FORM(), sessionDate: '' }))
  const [saving, setSaving] = useState(false)
  /** Field-level guidance — the user must fix something. Not retryable. */
  const [validationError, setValidationError] = useState('')
  const validationRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (validationError) validationRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [validationError])
  /** The POST itself failed — retry re-runs the submit. */
  const [submitError, setSubmitError] = useState('')
  const [savedFor, setSavedFor] = useState<string | null>(null)
  /** "Verify your entry" review step, shown after validation and before saving. */
  const [confirming, setConfirming] = useState(false)
  /** Bumped after a save so the not-submitted notice refreshes. */
  const [noticeKey, setNoticeKey] = useState(0)

  // Multi-batch campuses use the checkbox list; single-batch ones the plain select.
  const chosenBatchIds = multiBatch ? form.batchIds : form.batchId ? [form.batchId] : []

  const selectedFaculty = facultyList.find((f) => f._id === form.facultyId)
  const needsSessionCategory = !isIG && Boolean(selectedFaculty?.requiresSessionCategory)
  const dateBounds = monthBounds(form.month)
  // Studio Live: the break is deducted in full — no 15-minute free grace.
  const fullBreak = usesFullBreak(form.entryType)
  const duration = useMemo(
    () => computeDuration(form.startTime, form.endTime, teaBreakAsBreaks(form.teaBreak), { fullBreak }),
    [form.startTime, form.endTime, form.teaBreak, fullBreak]
  )
  const isShoot = hasEntryTypes && form.entryType === 'SHOOT'
  const shootDuration = useMemo(
    () => computeShootDuration(form.shootHours, form.shootMinutes),
    [form.shootHours, form.shootMinutes],
  )
  // A Shoot is entered as hours + minutes (no start/end/break) and counts 1.75x.
  const activeDuration = isShoot ? shootDuration : duration
  const countedHours = isShoot ? shootHours(shootDuration.hours) : duration.hours

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => {
      const updated = { ...prev, [key]: value }
      if (key === 'facultyId') {
        const fac = facultyList.find((f) => f._id === (value as string))
        const match = SUBJECT_OPTIONS.find((s) => s.value === fac?.subject?.toUpperCase())
        if (match) {
          // Auto-fill subject from the faculty's profile — and because chapter
          // options are subject-specific, drop a now-mismatched chapter too.
          if (match.value !== prev.subject) updated.chapters = []
          updated.subject = match.value
        }
      }
      if (key === 'subject' && prev.subject !== value) updated.chapters = []
      if (key === 'month') {
        // Keep the date if it is still in the new month; otherwise land on a day that can be picked.
        // A date not picked yet stays empty.
        updated.sessionDate = prev.sessionDate ? dateForMonth(prev.sessionDate, value as string) : ''
      }
      return updated
    })
  }

  function validate(): string | null {
    if (campusRes.status === 'loading') return staff ? 'The campus list is still loading — try again in a moment' : 'Your campus details are still loading — try again in a moment'
    if (staff && !pickedCampus) return 'Select the campus'
    if (!myCampus || !campusLabel) return staff ? 'Select the campus' : 'Your account is not linked to a campus'
    if (hasEntryTypes && !form.entryType) return 'Select the entry type (Live or Shoot)'
    if (!form.facultyId)           return 'Select the faculty who took the session'
    if (needsSessionCategory && !form.sessionCategory) return 'Select whether this was a Class or Doubt Clearance session'
    if (!isMonthValue(form.month)) return 'Select a valid month & year'
    if (!form.sessionDate)         return 'Select the date the class was taught'
    if (form.sessionDate < dateBounds.min || form.sessionDate > dateBounds.max) {
      return 'The date must be inside the selected month, and not in the future'
    }
    if (!form.subject.trim())      return 'Subject is required'
    if (needsBatch && !chosenBatchIds.length) return multiBatch ? 'Select at least one batch' : 'Select the batch'
    if (!form.classMode)           return 'Select the class mode'
    if (form.chapters.length === 0) return 'Add at least one chapter'
    if (activeDuration.error)      return activeDuration.error
    if (!staff && !form.updatedByName) return 'Select who is filling in this form'
    return null
  }

  /** Validate, then ask the teacher to verify the entry before it is saved. */
  function handleSubmit() {
    if (saving || savedFor) return
    setValidationError(''); setSubmitError('')
    const invalid = validate()
    if (invalid) { setValidationError(invalid); return }
    setConfirming(true)
  }

  async function submitEntry() {
    if (saving || savedFor) return
    setValidationError(''); setSubmitError('')

    const common = {
      facultyId:        form.facultyId,
      classMode:        form.classMode || undefined,
      subject:          form.subject.trim(),
      chapter:          form.chapters.join(', '),
      chapters:         form.chapters,
      startTime:        form.startTime,
      endTime:          form.endTime,
      breakMinutes:          duration.morningBreak,
      lunchBreakMinutes:     0,
      afternoonBreakMinutes: 0,
      updatedByName:    form.updatedByName,
      comment:          form.comment.trim() || undefined,
      durationHours:    duration.hours,
      sessionDate:      form.sessionDate,
    }

    setSaving(true)
    try {
      if (isIG) {
        await createIGSession({ ...common, batchId: chosenBatchIds[0], batchIds: chosenBatchIds }, accessToken!)
      } else {
        await apiFetch('/academics/sessions', {
          method: 'POST',
          token: accessToken!,
          body: {
            ...common,
            // A Shoot has no start/end/break — just the time taken (hours + minutes).
            ...(isShoot
              ? {
                  startTime: undefined, endTime: undefined, breakMinutes: undefined,
                  lunchBreakMinutes: undefined, afternoonBreakMinutes: undefined,
                  durationHours: shootDuration.hours,
                }
              : {}),
            campusName: staff ? campusLabel : campusName,
            // Sent as the time actually taken; the server multiplies a Shoot.
            entryType: hasEntryTypes ? form.entryType : undefined,
            batchId: needsBatch ? chosenBatchIds[0] : undefined,
            batchIds: needsBatch ? chosenBatchIds : undefined,
            sessionCategory: needsSessionCategory ? form.sessionCategory : undefined,
          },
        })
      }
      toast.success('Session pushed', 'The session has been recorded.')
      setSavedFor(selectedFaculty?.name ?? 'the session')
      setNoticeKey((k) => k + 1)
    } catch (e: unknown) {
      setSubmitError(e instanceof Error ? e.message : 'Failed to submit session')
    } finally {
      setSaving(false)
      setConfirming(false)
    }
  }

  /** Clear: keep the month, empty everything else, including the date. "Push another session" keeps the
   *  date just used too — teachers usually push several sessions for the same day. */
  function resetForm(keepDate = false) {
    setForm((prev) => ({ ...EMPTY_FORM(), month: prev.month, sessionDate: keepDate ? prev.sessionDate : '' }))
    setValidationError('')
    setSubmitError('')
  }

  function startAnother() {
    resetForm(true)
    setSavedFor(null)
  }

  const activeFaculty = facultyList.filter((f) => f.isActive)
  const loadError = campusRes.status === 'error'
    ? { message: campusRes.error?.message ?? '', what: staff ? "Couldn't load the campus list" : "Couldn't load your campus details", retry: campusRes.refetch }
    : facultyRes.status === 'error'
    ? { message: facultyRes.error?.message ?? '', what: "Couldn't load the faculty list", retry: facultyRes.refetch }
    : batchesRes.status === 'error'
      ? { message: batchesRes.error?.message ?? '', what: "Couldn't load the batch list", retry: batchesRes.refetch }
      : null

  const totalValue = !activeDuration.error ? formatHM(countedHours * 60) : '—'
  const totalNote = isShoot && !shootDuration.error
    ? `${formatHM(shootDuration.hours * 60)} taken × ${SHOOT_MULTIPLIER} for a Shoot`
    : duration.deductedMinutes > 0 ? `${duration.deductedMinutes}m of break deducted` : 'Calculated automatically'

  return (
    <div className={s.shell}>
      <div className="page-head">
        <div>
          <h1>Push Board</h1>
          <p className="page-subtitle">
            {staff
              ? 'Record a class for any campus or IG school. It counts as that campus\u2019s entry, entered by you.'
              : <>Record a class that has already been taught at {campusLabel ?? 'your campus'}.</>}
          </p>
        </div>
      </div>

      {accessToken && !staff && <NotSubmittedNotice accessToken={accessToken} refreshKey={noticeKey} />}

      {savedFor ? (
        <SavedPanel title="Session pushed" actionLabel="Push another session" onAction={startAnother}>
          Session for {savedFor} has been recorded.
        </SavedPanel>
      ) : (
        <>
          {loadError && (
            <div style={{ marginBottom: 'var(--space-4)' }}>
              <ErrorAlert message={loadError.message} what={loadError.what} onRetry={loadError.retry} />
            </div>
          )}

          {submitError && (
            <div style={{ marginBottom: 'var(--space-4)' }}>
              <ErrorAlert
                message={submitError}
                what="Session could not be submitted"
                onRetry={submitEntry}
                onDismiss={() => setSubmitError('')}
              />
            </div>
          )}

          <form className={s.form} onSubmit={(e) => { e.preventDefault(); handleSubmit() }}>
            <StepCard n={1} title="Class details">
              {hasEntryTypes && (
                <FormField label="Entry type" htmlFor="pb-entry-type" required>
                  <select
                    id="pb-entry-type"
                    className="input"
                    value={form.entryType}
                    onChange={(e) => setField('entryType', e.target.value as FormState['entryType'])}
                  >
                    <option value="">— select —</option>
                    {ENTRY_TYPES.map((t) => <option key={t} value={t}>{ENTRY_TYPE_LABELS[t]}</option>)}
                  </select>
                </FormField>
              )}

              <div className="input-group">
                <FormField label="Month & year" htmlFor="pb-month" required hint="Entering a day from last month? Change this first">
                  <input
                    id="pb-month"
                    type="month"
                    className="input"
                    value={form.month}
                    max={todayLocal().slice(0, 7)}
                    onChange={(e) => setField('month', e.target.value)}
                  />
                </FormField>
                <FormField label="Date" htmlFor="pb-date" required hint="The day the class was taught">
                  <input
                    id="pb-date"
                    type="date"
                    className="input"
                    value={form.sessionDate}
                    min={dateBounds.min}
                    max={dateBounds.max}
                    disabled={!isMonthValue(form.month)}
                    onChange={(e) => setField('sessionDate', e.target.value)}
                  />
                </FormField>
              </div>

              <FormField label="Campus" htmlFor="pb-campus" required>
                {staff ? (
                  <select
                    id="pb-campus"
                    className="input"
                    value={pickedCampus}
                    disabled={campusListRes.status === 'loading'}
                    onChange={(e) => {
                      setPickedCampus(e.target.value)
                      // Batches and Live/Shoot belong to the campus: pick them again.
                      setForm((f) => ({ ...f, batchId: '', batchIds: [], entryType: '' }))
                    }}
                  >
                    <option value="">{campusListRes.status === 'loading' ? 'Loading campuses…' : '— select campus —'}</option>
                    {(['CAMPUS', 'IG'] as const).map((kind) => {
                      const list = (campusListRes.data ?? []).filter((c) => c.kind === kind)
                      return list.length ? (
                        <optgroup key={kind} label={kind === 'IG' ? 'IG schools' : 'Campuses'}>
                          {list.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                        </optgroup>
                      ) : null
                    })}
                  </select>
                ) : (
                  <select id="pb-campus" className="input" value={campusLabel ?? ''} disabled={!campusLabel} onChange={() => {}}>
                    {campusLabel
                      ? <option value={campusLabel}>{campusLabel}</option>
                      : <option value="">Not configured for your account</option>}
                  </select>
                )}
              </FormField>

              {needsBatch && (multiBatch ? (
                <FormField
                  label="Batches"
                  htmlFor="pb-batches"
                  required
                  hint="Tick every batch that attended this class together"
                >
                  <div id="pb-batches" role="group" aria-label="Batches" className={s.checkList}>
                    {batchesRes.status === 'loading' && <span className={s.muted}>Loading batches…</span>}
                    {campusBatches.map((b) => {
                      const checked = form.batchIds.includes(b._id)
                      return (
                        <CheckRow
                          key={b._id}
                          checked={checked}
                          onChange={() => setField(
                            'batchIds',
                            checked ? form.batchIds.filter((id) => id !== b._id) : [...form.batchIds, b._id],
                          )}
                        >
                          {b.name}
                        </CheckRow>
                      )
                    })}
                  </div>
                </FormField>
              ) : (
                <FormField label="Batch" htmlFor="pb-batch" required>
                  <select
                    id="pb-batch"
                    className="input"
                    value={form.batchId}
                    disabled={batchesRes.status === 'loading'}
                    onChange={(e) => setField('batchId', e.target.value)}
                  >
                    <option value="">
                      {batchesRes.status === 'loading' ? 'Loading batches…' : '— select batch —'}
                    </option>
                    {campusBatches.map((b) => (
                      <option key={b._id} value={b._id}>{b.name}</option>
                    ))}
                  </select>
                </FormField>
              ))}

              <FormField label="Class mode" htmlFor="pb-class-mode" required>
                <select
                  id="pb-class-mode"
                  className="input"
                  value={form.classMode}
                  onChange={(e) => setField('classMode', e.target.value as FormState['classMode'])}
                >
                  <option value="">— select —</option>
                  {CLASS_MODE_OPTIONS.map((m) => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
                </select>
              </FormField>
            </StepCard>

            <StepCard n={2} title="Faculty & subject">
              <FormField label="Faculty name" htmlFor="pb-faculty" required>
                <select
                  id="pb-faculty"
                  className="input"
                  value={form.facultyId}
                  disabled={facultyRes.status === 'loading'}
                  onChange={(e) => setField('facultyId', e.target.value)}
                >
                  <option value="">
                    {facultyRes.status === 'loading' ? 'Loading faculty…' : '— select faculty —'}
                  </option>
                  {activeFaculty.map((f) => (
                    <option key={f._id} value={f._id}>{f.name} — {f.subject}</option>
                  ))}
                </select>
              </FormField>

              {needsSessionCategory && (
                <FormField label="Session category" htmlFor="pb-session-category" required>
                  <select
                    id="pb-session-category"
                    className="input"
                    value={form.sessionCategory}
                    onChange={(e) => setField('sessionCategory', e.target.value as FormState['sessionCategory'])}
                  >
                    <option value="">— select —</option>
                    <option value="CLASS">Class</option>
                    <option value="DOUBT_CLEARANCE">Doubt Clearance</option>
                  </select>
                </FormField>
              )}

              <SubjectField value={form.subject} onChange={(v) => setField('subject', v)} />

              <ChaptersField
                subject={form.subject}
                accessToken={accessToken}
                value={form.chapters}
                onChange={(v) => setField('chapters', v)}
              />
            </StepCard>

            <StepCard n={3} title="Time & breaks">
              {isShoot ? (
                <div className="input-group">
                  <FormField label="Total hours" htmlFor="pb-shoot-h" required hint="Time taken for the shoot">
                    <input id="pb-shoot-h" type="number" min={0} step={1} inputMode="numeric" className="input mono" value={form.shootHours} onChange={(e) => setField('shootHours', e.target.value)} />
                  </FormField>
                  <FormField label="Minutes" htmlFor="pb-shoot-m" hint="0–59">
                    <input id="pb-shoot-m" type="number" min={0} max={59} step={1} inputMode="numeric" className="input mono" value={form.shootMinutes} onChange={(e) => setField('shootMinutes', e.target.value)} />
                  </FormField>
                </div>
              ) : (
                <div className="input-group">
                  <FormField label="Time taken — started" htmlFor="pb-start" required hint="When the class actually began">
                    <input
                      id="pb-start"
                      type="time"
                      className="input mono"
                      value={form.startTime}
                      onChange={(e) => setField('startTime', e.target.value)}
                    />
                  </FormField>
                  <FormField label="Time taken — ended" htmlFor="pb-end" required>
                    <input
                      id="pb-end"
                      type="time"
                      className="input mono"
                      value={form.endTime}
                      onChange={(e) => setField('endTime', e.target.value)}
                    />
                  </FormField>
                </div>
              )}

              {!isShoot && (
                <BreakRow
                  label="Break (Tea)"
                  note={fullBreak ? 'deducted in full' : hasEntryTypes ? 'select the entry type first' : 'first 15m free'}
                  field={form.teaBreak}
                  onChange={(patch) => setField('teaBreak', { ...form.teaBreak, ...patch })}
                />
              )}

              <HoursReadout label="Total hours & minutes" value={totalValue} note={totalNote} />
            </StepCard>

            <StepCard n={4} title="Review">
              <FormField label="Comment" htmlFor="pb-comment" hint="Optional — anything HR should know about this class">
                <textarea
                  id="pb-comment"
                  className="input"
                  rows={3}
                  maxLength={500}
                  value={form.comment}
                  onChange={(e) => setField('comment', e.target.value)}
                />
              </FormField>

              {staff ? (
                <FormField label="Updated by" htmlFor="pb-updated-by" hint="Recorded automatically as your HR/Admin login">
                  <input id="pb-updated-by" className="input" value={role === 'ADMIN' ? 'You (Admin)' : 'You (HR)'} readOnly disabled />
                </FormField>
              ) : (
              <FormField label="Updated by" htmlFor="pb-updated-by" required>
                <select
                  id="pb-updated-by"
                  className="input"
                  value={form.updatedByName}
                  onChange={(e) => setField('updatedByName', e.target.value)}
                >
                  <option value="">— select who is filling this in —</option>
                  {teacherNames.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </FormField>
              )}

              {validationError && (
                <div ref={validationRef} className="alert alert-warning" role="alert">
                  <Icon name="alert" size={16} />
                  <span>{validationError}</span>
                </div>
              )}
            </StepCard>

            <div className={s.actions}>
              <button type="button" className="btn btn-ghost" onClick={() => resetForm()} disabled={saving}>
                Clear
              </button>
              <button type="submit" className="btn btn-primary btn-lg" disabled={saving}>
                {saving
                  ? <><span className="spinner spinner-on-solid" /> Saving…</>
                  : <><Icon name="send" size={16} /> Push session</>}
              </button>
            </div>
          </form>
        </>
      )}

      {confirming && (
        <ConfirmEntryModal
          saving={saving}
          onBack={() => setConfirming(false)}
          onConfirm={submitEntry}
          rows={[
            { label: 'Faculty', value: selectedFaculty?.name ?? '' },
            ...(hasEntryTypes ? [{ label: 'Entry type', value: form.entryType ? ENTRY_TYPE_LABELS[form.entryType] : '' }] : []),
            { label: 'Subject', value: SUBJECT_OPTIONS.find((o) => o.value === form.subject)?.label ?? form.subject },
            { label: 'Chapters', value: form.chapters.join(', ') },
            ...(needsBatch ? [{ label: chosenBatchIds.length > 1 ? 'Batches' : 'Batch', value: campusBatches.filter((b) => chosenBatchIds.includes(b._id)).map((b) => b.name).join(', ') }] : []),
            { label: 'Class mode', value: CLASS_MODE_OPTIONS.find((m) => m.value === form.classMode)?.label ?? '' },
            { label: 'Date', value: fmtDay(form.sessionDate) },
            ...(isShoot ? [] : [{ label: 'Time', value: `${form.startTime} – ${form.endTime}` }]),
            { label: 'Total hours', value: formatHM(countedHours * 60) },
            { label: 'Campus', value: campusLabel ?? '' },
            { label: 'Updated by', value: staff ? (role === 'ADMIN' ? 'You (Admin)' : 'You (HR)') : form.updatedByName },
            ...(form.comment.trim() ? [{ label: 'Comment', value: form.comment.trim() }] : []),
          ]}
        />
      )}

      {accessToken && campusLabel && (
        <NoClassCard
          key={campusLabel}
          accessToken={accessToken}
          teachers={teacherNames}
          batches={campusBatches}
          staffCampus={staff ? campusLabel : undefined}
        />
      )}

      <p className={s.footnote}>
        {staff
          ? 'Sessions pushed here are recorded immediately. Correct them from the Entries Report.'
          : 'Sessions pushed here are recorded immediately. Contact the admin to make corrections.'}
      </p>
    </div>
  )
}
