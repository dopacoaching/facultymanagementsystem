import { useEffect, useId, useState } from 'react'
import { apiFetch } from '@/services/api'
import { chapterSubjectOf } from '@/lib/constants/labSubjects'
import s from './Log.module.css'
import { OTHER_OPTION, OTHER_OPTION_LABEL, OtherChapterInput } from './OtherChapterInput'

/** Subjects the syllabus endpoint knows; others (Psychology, Computer Science...) only have HR-added chapters. */
const SYLLABUS_SUBJECTS = ['PHYSICS', 'CHEMISTRY', 'BIOLOGY', 'BOTANY', 'ZOOLOGY', 'MATHS', 'ENGLISH', 'MALAYALAM', 'ARABIC']

interface SyllabusChapter {
  _id: string
  chapterName: string
}

/** Chapters a subject offers: the syllabus plus those HR/Admin added. Teachers can only pick from these. */
export function useChapterOptions(subjectRaw: string, accessToken: string | null): { options: string[]; loading: boolean } {
  const subject = subjectRaw ? chapterSubjectOf(subjectRaw) : ''
  const [options, setOptions] = useState<string[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!accessToken || !subject) { setOptions([]); return }
    let cancelled = false
    setLoading(true)
    Promise.all([
      (SYLLABUS_SUBJECTS.includes(subject)
        ? apiFetch<SyllabusChapter[]>(`/academics/syllabus/chapters?subject=${encodeURIComponent(subject)}`, { token: accessToken })
            .then((data) => data.map((c) => c.chapterName)).catch(() => [] as string[])
        : Promise.resolve([] as string[])),
      apiFetch<string[]>(`/academics/chapter-options?subject=${encodeURIComponent(subject)}`, { token: accessToken })
        .catch(() => [] as string[]),
    ])
      .then(([syllabus, added]) => {
        if (cancelled) return
        const seen = new Set(syllabus.map((n) => n.toLowerCase()))
        setOptions([...syllabus, ...added.filter((n) => !seen.has(n.toLowerCase()))])
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [subject, accessToken])

  return { options, loading }
}

interface ChaptersFieldProps {
  subject: string
  accessToken: string | null
  value: string[]
  onChange: (v: string[]) => void
}

/** Multi-select chapter picker. Chapters on the subject's list, or "Other" with a typed
 *  description of what was covered; new list chapters are added by HR/Admin on the Chapters page. */
export function ChaptersField({ subject, accessToken, value, onChange }: ChaptersFieldProps) {
  const id = useId()
  const { options, loading } = useChapterOptions(subject, accessToken)
  const [otherOpen, setOtherOpen] = useState(false)

  const available = options.filter((o) => !value.includes(o))
  const noList = !!subject && !loading && options.length === 0

  return (
    <div className="form-group">
      <label className="label" htmlFor={id}>Chapters</label>
      {value.length > 0 && (
        <div className={s.chips}>
          {value.map((name) => (
            <span key={name} className={s.chip}>
              {name}
              <button
                type="button"
                aria-label={`Remove ${name}`}
                onClick={() => onChange(value.filter((v) => v !== name))}
                className={s.chipRemove}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      <select
        id={id}
        className="input"
        value=""
        disabled={!subject || loading}
        onChange={(e) => {
          if (e.target.value === OTHER_OPTION) setOtherOpen(true)
          else if (e.target.value) onChange([...value, e.target.value])
        }}
      >
        <option value="">
          {!subject ? 'Select a subject first'
            : loading ? 'Loading chapters…'
            : noList ? 'No chapters for this subject yet'
            : available.length === 0 ? 'All chapters added'
            : value.length ? '— add another chapter —'
            : '— select a chapter —'}
        </option>
        {available.map((name) => <option key={name} value={name}>{name}</option>)}
        <option value={OTHER_OPTION}>{OTHER_OPTION_LABEL}</option>
      </select>
      {otherOpen && (
        <OtherChapterInput
          existing={value}
          onAdd={(name) => { onChange([...value, name]); setOtherOpen(false) }}
          onCancel={() => setOtherOpen(false)}
        />
      )}
      {noList ? (
        <span className="help-text">No chapters are set up for this subject yet. Pick &ldquo;Other&rdquo; and type what was covered, or ask HR to add the chapters.</span>
      ) : (
        <span className="help-text">Add every chapter this class covered. Not on the list? Pick &ldquo;Other&rdquo; and type what was covered.</span>
      )}
    </div>
  )
}
