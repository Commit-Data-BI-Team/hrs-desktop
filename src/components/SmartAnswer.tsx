import { IconX } from '@tabler/icons-react'
import { useEffect, useRef, useState } from 'react'
import type { Answer } from '../ai/contract'
import { cleaned } from '../ai/words'
import { isTouch } from '../shell'
import { entryDirection } from '../smartNote'
import { AnswerTable } from './AnswerTable'
import { directionOf, Said, Words } from './AnswerWords'
import { keepFocus } from './focus'
import './SmartQuickLog.css'
import './SmartAnswer.css'

type Props = {
  answer: Answer
  /** The next question is on its way. This answer stays until then. */
  busy: boolean
  onAsk: (text: string) => void
  onClose: () => void
}

/** The answer to a question, inside the card of Smart Log: the sentence of the engine, and below it the numbers of the app. */
export function SmartAnswer({ answer, busy, onAsk, onClose }: Props) {
  const { question, table } = answer, text = cleaned(answer.text)
  const [next, setNext] = useState('')
  const field = useRef<HTMLInputElement>(null), asked = useRef<Answer | null>(null)
  useEffect(() => {
    if (!asked.current || busy) return
    // Without a new answer the question stays, to be asked again.
    if (asked.current !== answer) setNext('')
    asked.current = null
    // On a phone the keyboard would cover the answer.
    if (!isTouch) keepFocus(field.current)
  }, [busy, answer])
  const send = () => {
    if (!next.trim() || busy) return
    // The button goes away with the answer, so the focus waits in the field.
    if (!isTouch) field.current?.focus({ preventScroll: true })
    asked.current = answer
    onAsk(next.trim())
  }

  // Without a sentence the sum of the table takes its place.
  const only = !table ? [] : table.total.length ? table.total : table.rows.length === 1 ? table.rows[0] : []
  // Of a cap the rest is asked for, and not its size.
  const cell = (...heads: string[]) => heads.map(head => only[table!.head.indexOf(head)]).find(Boolean) ?? '', left = text || !table ? '' : cell('Left')
  const sum = text || !table ? '' : left ? (/over$/.test(left) ? left : `${left} left`) : cell('Missing', 'Over', 'Hours'), side = directionOf(text, table)
  return (
    <div className="sa" role="group" aria-label="Answer">
      <div className="tu-row sa-top">
        <p className="tu-small tu-muted sa-question" dir={directionOf(question, table)} title={question}>{question}</p>
        <button type="button" className="tu-icon sl-close" aria-label="Close the answer" title="Close" onClick={onClose}><IconX size={15} /></button>
      </div>
      <div key={JSON.stringify([question, text, table])} className="sa-new">
        {text ? <p className="sa-text" role="status" dir={side}><Said text={text} dir={side} /></p> : table && (
          <div role="status">{sum && <p className="tu-big">{sum}</p>}<p className={sum ? undefined : 'sa-text'}><Words>{table.title}</Words></p></div>
        )}
        {table && <AnswerTable table={table} headed={!text} />}
      </div>
      <div className="tu-row sl-reply" data-glide>
        <label className="tu-field"><small>Ask more</small>
          <input ref={field} type="text" dir={entryDirection(next)} placeholder="And last month?" disabled={busy} value={next}
            onChange={event => setNext(event.currentTarget.value)}
            onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); send() } }} />
        </label>
        {!!next.trim() && <button type="button" className="tu-btn" disabled={busy} onClick={send}>{busy ? 'Asking…' : 'Ask'}</button>}
      </div>
    </div>
  )
}
