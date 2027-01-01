import { Fragment, useState, type MouseEvent, type ReactNode } from 'react'
import type { Table } from '../ai/contract'
import { directionOf, latin } from '../ai/said'
import { capTone, isGoal } from '../projectUsage'
import { Joined, Words } from './AnswerWords'
import { glide } from './motion'
import './AnswerTable.css'

export const FIRST = 8
/** On a narrow screen, or beside long names, only three columns of numbers have room, and two for both. These go first; what is missing or left stays. */
const LONG = 40, SHORT = 12, LESS = ['Per day', 'People', 'Reports', 'Percent', 'Workdays', 'Days', 'Target', 'Share', 'Hours']
const FIGURE = /^(?:[+-]?\d[\d,.]*(?::\d\d)?%?(?: over)?|—|new)?$/
/** In a wide table most of the numbers can be nothing. Those that are something stand out. */
const NOTHING = /^[+−-]?0(?::00|%)?$/

/** On a page of Botti every column is there that was asked for, and a wide table scrolls beside its names. */
export type OnPage = {
  /** The columns that stand in line at the end. */
  ends: number[]
  /** The rows are times. own: the words that stand beside them in a column of their own, or -1. */
  isDated: boolean
  own: number
  goals: boolean[]
  first: number
  /** What a press on a row does, or null. isOpen: null when it leads somewhere else. below: what stands open under it. */
  press?: (row: number) => { isOpen: boolean | null; below: ReactNode; on: () => void } | null
}

/** The head of a column of numbers. A long one stands on two lines: "1–23 Dec" over "2026". */
function Head({ children: text }: { children: string }) {
  const cut = text.length > 8 ? text.lastIndexOf(' ') : -1
  return <bdi dir={directionOf(text)}>{cut < 0 ? <span>{text}</span> : <><span>{text.slice(0, cut)}</span> <span>{text.slice(cut + 1)}</span></>}</bdi>
}
/** "+12%", "3 of 9:00" and the words of the app are read from left to right, on whichever page they stand. */
const Plain = ({ children: text }: { children: string }) => (latin(text) ? <bdi dir="ltr">{text}</bdi> : <>{text}</>)

/** The numbers of the app: a name, a quiet line below it, and its figures at the end. headed: the title stands above it already. */
export function AnswerTable({ table: { title, head, rows, total, notes }, headed, page }: { table: Table; headed: boolean; page?: OnPage }) {
  const [all, setAll] = useState(false), first = page?.first || FIRST
  const shown = all || rows.length <= first + 1 ? rows : rows.slice(0, first)
  const lines = [...rows, total], cell = (row: string[], i: number) => row[i] ?? ''
  const numbers = page?.ends ?? head.flatMap((_, i) => (i && lines.some(row => cell(row, i)) && lines.every(row => FIGURE.test(cell(row, i))) ? [i] : []))
  // What is the same in every row and stands in the title is not said again.
  const words = head.flatMap((_, i) => (!numbers.includes(i) && ((page && !i) || rows.some(row => cell(row, i) && !(title.includes(row[i]) && rows.every(other => other[i] === row[i])))) ? [i] : []))
  const [name = 0, ...more] = words, time = head[name] === 'Day' ? more.find(i => head[i] === 'Time') : undefined, own = page && more.includes(page.own) ? page.own : -1, beside = more.filter(i => i !== time && i !== own)
  const rank = (i: number) => (LESS.includes(head[i]) ? LESS.indexOf(head[i]) : LESS.length)
  const kept = [...numbers].sort((a, b) => rank(b) - rank(a) || a - b), place = (i: number) => (page ? undefined : kept.indexOf(i) > 2 ? 'is-less' : kept.indexOf(i) > 1 ? 'is-third' : undefined)
  const share = head.findIndex(text => text === 'Share' || text === 'Of all hours'), used = share < 0 && head.includes('Used') ? head.indexOf('Percent') : -1, bar = Math.max(share, used)
  const figures = (row: string[]) => numbers.map(i => <td key={i} className={page && row !== total && NOTHING.test(cell(row, i)) ? 'is-nothing' : place(i)}><Plain>{cell(row, i)}</Plain></td>), wide = numbers.length + (own < 0 ? 1 : 2)
  // "short" beside a day needs no more room than its letters.
  const ownClass = own >= 0 && rows.every(row => cell(row, own).length <= SHORT && beside.every(i => !cell(row, i))) ? 'sa-own is-short' : 'sa-own'
  const quiet = (words: string) => words && <p className="tu-small tu-muted sa-beside" title={words}><Joined>{words}</Joined></p>
  const list = !!rows.length && (
    <table>
      <thead>
        <tr>
          <th scope="col"><Plain>{head[name] ?? ''}</Plain></th>
          {own >= 0 && <th scope="col" className={ownClass}><Plain>{head[own]}</Plain></th>}
          {numbers.map(i => <th key={i} scope="col" className={place(i)} title={page && head[i]}><Head>{head[i]}</Head></th>)}
        </tr>
      </thead>
      <tbody>
        {shown.map((row, i) => {
          const percent = parseInt(cell(row, bar), 10) || 0, others = beside.map(k => cell(row, k)).filter(Boolean), more = i < first ? '' : ' is-more', press = page?.press?.(i)
          const said = <><Joined>{cell(row, name)}</Joined>{time !== undefined && <span className="tu-muted"> <Plain>{cell(row, time)}</Plain></span>}</>
          // A press on one of its numbers counts for the row, and the keyboard goes on from its name.
          const on = press ? (event: MouseEvent<HTMLElement>) => { event.currentTarget.querySelector('button')?.focus({ preventScroll: true }); press.on() } : undefined
          return (
            <Fragment key={i}>
              <tr className={`sa-row${more}${press ? ' can-open' : ''}`} onClick={on}>
                <th scope="row">
                  {press ? <button type="button" className="sa-open" aria-expanded={press.isOpen ?? undefined}>{said}<i className="tu-chevron" aria-hidden="true" /></button> : said}
                  {own < 0 && quiet(others.join(' · '))}
                </th>
                {own >= 0 && <td className={ownClass}><Joined>{cell(row, own) || others[0] || ''}</Joined>{quiet(others.slice(cell(row, own) ? 0 : 1).join(' · '))}</td>}
                {figures(row)}
              </tr>
              {/* The line under a row is as full as its share. */}
              {bar >= 0 && <tr className={`sa-bar${more}`} aria-hidden="true"><td colSpan={wide}><span className={`tu-bar${used < 0 || (page ? page.goals[i] : isGoal(cell(row, head.indexOf('Kind')))) ? '' : ` is-${capTone(percent)}`}`}><i style={{ width: `${Math.min(100, percent)}%` }} /></span></td></tr>}
              {press?.below && <tr className="sa-below"><td colSpan={wide}>{press.below}</td></tr>}
            </Fragment>
          )
        })}
      </tbody>
      <tfoot>
        {rows.length > first + 1 && (
          <tr>
            <td colSpan={wide}>
              <button type="button" className="tu-link" aria-expanded={all} onClick={() => glide(() => setAll(value => !value))}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>
            </td>
          </tr>
        )}
        {rows.length > 1 && !!total.length && <tr className="sa-total"><th scope="row" colSpan={own < 0 ? undefined : 2}><Plain>{total[0]}</Plain></th>{figures(total)}</tr>}
      </tfoot>
    </table>
  )
  return (
    <div className={`sa-table${!page && rows.some(row => cell(row, name).length > LONG) ? ' is-long' : ''}${bar < 0 ? '' : ' has-bars'}${page?.isDated ? ' is-dated' : ''}`}>
      {!headed && <p className="tu-small tu-muted"><Words>{title}</Words></p>}
      {page && list ? <div className="sa-wide">{list}</div> : list}
      {notes.map(note => <p key={note} className="tu-small tu-muted"><Words>{note}</Words></p>)}
    </div>
  )
}
