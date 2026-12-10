import { useId, useState } from 'react'
import { OTHER_DETAIL_MAX, otherChapter } from '@/lib/utils/chapters'
import s from './Log.module.css'

/** Value of the "Other" entry in a chapter dropdown. */
export const OTHER_OPTION = '__other__'
export const OTHER_OPTION_LABEL = 'Other (type what was covered)'

/** Box shown after "Other" is picked: the teacher types what the class covered, saved as "Other: …". */
export function OtherChapterInput({ existing, onAdd, onCancel }: {
  existing: string[]
  onAdd: (name: string) => void
  onCancel: () => void
}) {
  const id = useId()
  const [text, setText] = useState('')
  const name = otherChapter(text)
  const duplicate = !!name && existing.some((v) => v.toLowerCase() === name.toLowerCase())

  function add() {
    if (!name || duplicate) return
    onAdd(name)
    setText('')
  }

  return (
    <div className={s.otherBox}>
      <label className="label" htmlFor={id}>Other — what was covered?</label>
      <div className={s.addRow}>
        <input
          id={id}
          className="input"
          autoFocus
          value={text}
          maxLength={OTHER_DETAIL_MAX}
          placeholder="e.g. Revision test, Doubt session"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); add() }
            if (e.key === 'Escape') { e.preventDefault(); onCancel() }
          }}
        />
        <button type="button" className="btn btn-outline" onClick={add} disabled={!name || duplicate}>Add</button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
      </div>
      {duplicate && <span className="help-text">Already added.</span>}
    </div>
  )
}
