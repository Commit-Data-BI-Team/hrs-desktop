import { IconX } from '@tabler/icons-react'
import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { Table } from '../ai/contract'
import { dayWords } from '../allocationDates'
import type { Made } from '../botti/behind'
import { hoursOf, reportsOf, toldOf } from '../botti/read'
import { clock } from '../clock'
import { plural } from '../monthModel'
import { boxOf, Joined, Named } from './AnswerWords'
import { glide } from './motion'
import './BottiReports.css'

/** What was pressed on a page: a mark, a figure or a row, and what its number is made of. */
export type Picked = { id: string; title: string; made: Made; table: Table }
/** What stands open. */
export type Opening = {
  isOpen: (id: string) => boolean
  /** The one that was opened last. */
  last: Picked | undefined
  /** The second press on the same one closes it. null: nothing is meant any more. */
  press: (picked: Picked | null) => void
  close: (id: string) => void
  /** Without a movement of its own. */
  clear: () => void
  onKeyDown: (event: KeyboardEvent) => void
}

/** many: every row opens for itself. Otherwise one takes the place of the other. tables: when they are read again, other reports can stand in these rows. */
export function useOpening(many: boolean, tables: (Table | undefined)[]): Opening {
  const [open, setOpen] = useState<Picked[]>([]), opener = useRef<HTMLElement | null>(null), all = open.filter(({ table }) => tables.includes(table)), last = all[all.length - 1]
  const close = (id: string) => {
    glide(() => setOpen(all.filter(one => one.id !== id)))
    // The keyboard goes on where it was before.
    opener.current?.focus({ preventScroll: true })
  }
  return {
    last, close, clear: () => setOpen([]), isOpen: id => all.some(one => one.id === id),
    press: picked => {
      if (picked) opener.current = document.activeElement as HTMLElement | null
      glide(() => setOpen(!picked ? [] : all.some(({ id }) => id === picked.id) ? all.filter(({ id }) => id !== picked.id) : [...(many ? all : []), picked]))
    },
    onKeyDown: event => { if (event.key === 'Escape' && last) { event.stopPropagation(); close(last.id) } }
  }
}

const FIRST = 8
/** A comment stands as the browser itself would put it, by its first letter. */
const asWritten = (text: string) => (/^[^\p{L}]*[\u0590-\u08ff]/u.test(text) ? 'rtl' : 'ltr')
type Props = Pick<Picked, 'table' | 'made'> & {
  today: string
  onOpenDay: (date: string) => void
  /** Where they do not stand right below their row, they say what they belong to, and can be closed there. */
  title?: string
  onClose?: () => void
}
/** The reports that a number is made of, the newest first, and their sum. A press on one opens its day. */
export function Reports({ table: { data }, made, today, onOpenDay, title, onClose }: Props) {
  const [all, setAll] = useState(false), reports = useMemo(() => reportsOf(data, made), [data, made]), told = useMemo(() => toldOf(reports), [reports])
  const isShort = told.length <= FIRST + 1, shown = all || isShort ? told : told.slice(0, FIRST)
  // Those of one day are told apart by their times.
  const isDay = reports.length > 1 && reports.every(({ date, from, to }) => date === reports[0].date && from && to)
  return (
    <div className="br">
      {title && <div className="br-top"><h4 className="tu-name" dir={boxOf(title)} title={title}><Joined>{title}</Joined></h4>{onClose && <button type="button" className="tu-icon" aria-label="Close the reports" title="Close" onClick={onClose}><IconX size={14} /></button>}</div>}
      <ul>
        {shown.map(({ report: { date, from, to, minutes, person }, what, where, isNew }, i) => {
          const day = dayWords(date, today), said = (
            <>
              <span className="br-day" dir="ltr">{isDay ? `${from}–${to}` : isNew ? day : <span className="br-again">{day}</span>}</span>
              <span className="br-what" dir={asWritten(what)} title={what || undefined}><Named text={what || 'No comment'} dir={asWritten(what)} /></span>
              <span className="tu-num">{clock(minutes)}</span>
              {where && <span className="br-where"><Joined>{where}</Joined></span>}
            </>
          )
          // The day of a colleague is not one of this person.
          return <li key={i} className={i < FIRST ? undefined : 'is-more'}>{person ? <div className="br-report">{said}</div> : <button type="button" className="br-report" title={`Open ${day}`} onClick={() => onOpenDay(date)}>{said}</button>}</li>
        })}
      </ul>
      {!isShort && <button type="button" className="tu-link" aria-expanded={all} onClick={() => glide(() => setAll(now => !now))}>{all ? 'Show fewer' : `Show all ${told.length}`}</button>}
      {(told.length > 1 || title) && <p className="br-sum"><span dir="ltr">{plural(told.length, 'report')}</span><span className="tu-num">{hoursOf(reports)}</span></p>}
    </div>
  )
}
