import { IconX } from '@tabler/icons-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Answer, Table } from '../ai/contract'
import { marksOf, type Mark } from '../ai/numbers'
import { capTone } from '../projectUsage'
import { isTouch } from '../shell'
import { entryDirection } from '../smartNote'
import { keepFocus } from './focus'
import { glide } from './motion'
import './SmartQuickLog.css'
import './SmartAnswer.css'

const FIRST = 8
/** On a narrow screen, or beside long names, only three columns of numbers have room, and two for both. These go first; what is missing or left stays. */
const LONG = 40, LESS = ['Per day', 'People', 'Reports', 'Percent', 'Workdays', 'Days', 'Target', 'Share', 'Hours']
const FIGURE = /^(?:[+-]?\d[\d,.]*(?::\d\d)?%?(?: over)?|—|new)?$/
const HEBREW = /[\u0590-\u08ff]/g, LATIN = /[a-z]/gi
const RUN = /([\u0590-\u08ff](?:[\u0590-\u08ff\s"'׳״.&-]*[\u0590-\u08ff])?)/

/** Names in the direction of their own: a number behind a Hebrew name is not pulled along with it. */
const Words = ({ children }: { children: string }) => <>{children.split(RUN).map((part, i) => (i % 2 ? <bdi key={i}>{part}</bdi> : part))}</>
/** "Orchid Bank / Mobile app · Screens": each name for itself, and no line begins with what stands between them. */
const Names = ({ children }: { children: string }) => <>{children.split(/( [/·] )/).map((part, i) => (i % 2 ? part.replace(' ', '\u00a0') : <bdi key={i}>{part}</bdi>))}</>

/** The direction of the sentence itself. A Hebrew customer in an English answer does not turn it around. */
function directionOf(text: string, table: Table | null) {
  const names = [...new Set((table?.rows ?? []).flat().flatMap(cell => cell.split(/ [/·] /)))].filter(name => /\p{L}/u.test(name)).sort((a, b) => b.length - a.length)
  const own = names.reduce((rest, name) => rest.split(name).join(' '), text), count = (letters: RegExp) => own.match(letters)?.length ?? 0
  return count(HEBREW) + count(LATIN) ? (count(HEBREW) > count(LATIN) ? 'rtl' : 'ltr') : entryDirection(text)
}

/** The sentence. Its lengths and percents, or else its counts, are what the eye looks for, not the times of the day. */
function Said({ text }: { text: string }) {
  const marks = marksOf(text).filter(({ from }, i, all) => from !== all[i - 1]?.from), parts: ReactNode[] = []
  const isLead = ({ kind, at }: Mark) => kind === 'hours' || kind === 'percent' || (kind === 'clock' && !at), lead = marks.some(isLead)
  let done = 0
  for (const mark of marks) {
    const { from, to, kind } = mark, start = /(?:^|[\s(])[+\-−]$/.test(text.slice(0, from)) ? from - 1 : from, said = text.slice(start, to), Tag = (lead ? isLead(mark) : kind === 'count') ? 'strong' : 'span'
    parts.push(text.slice(done, start), <Tag key={from} className={`sa-number${said.length < 24 ? ' is-whole' : ''}`} dir={/\p{L}/u.test(said) ? undefined : 'ltr'}>{said}</Tag>)
    done = to
  }
  return <>{parts}{text.slice(done)}</>
}
/** The head of a column of numbers. A long one stands on two lines: "1–23 Dec" over "2026". */
function Head({ children: text }: { children: string }) {
  const cut = text.length > 8 ? text.lastIndexOf(' ') : -1
  return cut < 0 ? <span>{text}</span> : <><span>{text.slice(0, cut)}</span> <span>{text.slice(cut + 1)}</span></>
}

function Numbers({ table: { title, head, rows, total, notes }, headed }: { table: Table; headed: boolean }) {
  const [all, setAll] = useState(false)
  const shown = all || rows.length <= FIRST + 1 ? rows : rows.slice(0, FIRST)
  const lines = [...rows, total], cell = (row: string[], i: number) => row[i] ?? ''
  const numbers = head.flatMap((_, i) => (i && lines.some(row => cell(row, i)) && lines.every(row => FIGURE.test(cell(row, i))) ? [i] : []))
  // What is the same in every row and stands in the title is not said again.
  const words = head.flatMap((_, i) => (!numbers.includes(i) && rows.some(row => cell(row, i) && !(title.includes(row[i]) && rows.every(other => other[i] === row[i]))) ? [i] : []))
  const [name = 0, ...more] = words, time = head[name] === 'Day' ? more.find(i => head[i] === 'Time') : undefined, beside = more.filter(i => i !== time)
  const rank = (i: number) => (LESS.includes(head[i]) ? LESS.indexOf(head[i]) : LESS.length)
  const kept = [...numbers].sort((a, b) => rank(b) - rank(a) || a - b), place = (i: number) => (kept.indexOf(i) > 2 ? 'is-less' : kept.indexOf(i) > 1 ? 'is-third' : undefined)
  const share = head.findIndex(text => text === 'Share' || text === 'Of all hours'), used = share < 0 && head.includes('Used') ? head.indexOf('Percent') : -1, bar = Math.max(share, used)
  const figures = (row: string[]) => numbers.map(i => <td key={i} className={place(i)}>{cell(row, i)}</td>)
  return (
    <div className={`sa-table${rows.some(row => cell(row, name).length > LONG) ? ' is-long' : ''}${bar < 0 ? '' : ' has-bars'}`}>
      {!headed && <p className="tu-small tu-muted"><Words>{title}</Words></p>}
      {!!rows.length && (
        <table>
          <thead>
            <tr>
              <th scope="col">{head[name]}</th>
              {numbers.map(i => <th key={i} scope="col" className={place(i)}><Head>{head[i]}</Head></th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, i) => {
              const percent = parseInt(cell(row, bar), 10) || 0, quiet = beside.map(k => cell(row, k)).filter(Boolean).join(' · '), more = i < FIRST ? '' : ' is-more'
              return (
                <Fragment key={i}>
                  <tr className={`sa-row${more}`}>
                    <th scope="row">
                      <Names>{cell(row, name)}</Names>
                      {time !== undefined && <span className="tu-muted"> {cell(row, time)}</span>}
                      {quiet && <p className="tu-small tu-muted sa-beside" title={quiet}><Names>{quiet}</Names></p>}
                    </th>
                    {figures(row)}
                  </tr>
                  {/* The line under a row is as full as its share. */}
                  {bar >= 0 && <tr className={`sa-bar${more}`} aria-hidden="true"><td colSpan={numbers.length + 1}><span className={`tu-bar${used < 0 ? '' : ` is-${capTone(percent)}`}`}><i style={{ width: `${Math.min(100, percent)}%` }} /></span></td></tr>}
                </Fragment>
              )
            })}
          </tbody>
          <tfoot>
            {rows.length > FIRST + 1 && (
              <tr>
                <td colSpan={numbers.length + 1}>
                  <button type="button" className="tu-link" aria-expanded={all} onClick={() => glide(() => setAll(value => !value))}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>
                </td>
              </tr>
            )}
            {rows.length > 1 && !!total.length && <tr className="sa-total"><th scope="row">{total[0]}</th>{figures(total)}</tr>}
          </tfoot>
        </table>
      )}
      {notes.map(note => <p key={note} className="tu-small tu-muted"><Words>{note}</Words></p>)}
    </div>
  )
}

type Props = {
  answer: Answer
  /** The next question is on its way. This answer stays until then. */
  busy: boolean
  onAsk: (text: string) => void
  onClose: () => void
}

/** The answer to a question, inside the card of Smart Log: the sentence of the engine, and below it the numbers of the app. */
export function SmartAnswer({ answer, busy, onAsk, onClose }: Props) {
  const { question, table } = answer, text = answer.text.replace(/\*\*|`/g, '').replace(/ +— +/g, ', ').trim()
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
  const sum = text || !table ? '' : only[table.head.findIndex(head => ['Missing', 'Over', 'Hours'].includes(head))] ?? ''
  return (
    <div className="sa" role="group" aria-label="Answer">
      <div className="tu-row sa-top">
        <p className="tu-small tu-muted sa-question" dir={directionOf(question, table)} title={question}>{question}</p>
        <button type="button" className="tu-icon sl-close" aria-label="Close the answer" title="Close" onClick={onClose}><IconX size={15} /></button>
      </div>
      <div key={JSON.stringify([question, text, table])} className="sa-new">
        {text ? <p className="sa-text" role="status" dir={directionOf(text, table)}><Said text={text} /></p> : table && (
          <div role="status">{sum && <p className="tu-big">{sum}</p>}<p className={sum ? undefined : 'sa-text'}><Words>{table.title}</Words></p></div>
        )}
        {table && <Numbers table={table} headed={!text} />}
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
