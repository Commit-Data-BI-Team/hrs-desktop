import { useEffect, useId, useMemo, useState } from 'react'
import { capForecast, FULL_DAY, horizon, monthsBetween, paceOf, paceWindow, shiftDay, whatIf, type CapForecast, type WhatIfInput } from '../capForecast'
import { clock } from '../clock'
import { capPercent, capTone } from '../projectUsage'
import { useCapUsage, useHolidays } from '../teamData'
import { plainMessage } from '../plainWords'
import { dayLabel, farDay, fold, type ProjectCap } from '../teamView'
import { Names } from './Names'
import { When } from './When'

export type OpenWhatIf = WhatIfInput & { key: string }
export type CapRow = {
  cap: ProjectCap
  loading: boolean
  error: string
  used: number | null
  percent: number | null
  /** Minutes a workday, 0 when nobody reports, null when it could not be read. */
  pace: number | null
  doneToday: number
  forecast: CapForecast | null
  /** The counting started after the last finished workday. */
  young: boolean
}
type Caps = {
  rows: CapRow[]
  byKey: Map<string, CapRow>
  answer: ReturnType<typeof whatIf> | null
  /** Whether every holiday through this day is known, so the date is final. */
  settled: (date: string) => boolean
  holidaysFailed: boolean
  retryHolidays: () => void
  retry: (cap: ProjectCap) => void
}

// 20 workdays with the longest holiday season between them are less than seven weeks.
const WINDOW_DAYS = 50
export const NO_WHAT_IF = { share: '30', hours: null, more: '', by: '' }

/** What each cap has used, its present pace and the day it ends. The holidays are read only as far as the dates go. */
export function useCaps(scope: string, caps: ProjectCap[], today: string, open: OpenWhatIf | null): Caps {
  const start = shiftDay(today, -WINDOW_DAYS)
  const [through, setThrough] = useState(today)
  const months = useMemo(() => monthsBetween(start, through > today ? through : today), [start, today, through])
  const holidays = useHolidays(months)
  const { closed, settled: monthSettled } = holidays
  const settled = (date: string) => monthsBetween(today, date).every(monthSettled)
  const known = monthsBetween(start, today).every(monthSettled)
  const span = useMemo(() => (known ? paceWindow(today, closed) : null), [known, today, closed])
  const usage = useCapUsage(scope, caps, today, span)

  const rows = useMemo(
    () =>
      caps.map((cap): CapRow => {
        const { value, error } = usage.get(cap)
        const used = value ? value.used : null
        const doneToday = usage.doneToday(cap)
        const pace = !value || !span || value.recent === null ? null : (paceOf(value.recent, span, closed, cap.created)?.minutes ?? 0)
        return {
          cap, used, pace, doneToday,
          loading: !value && !error,
          error: value && value.recent === null ? 'The pace is not available.' : value ? '' : error,
          percent: capPercent(used, cap.minutes),
          young: Boolean(span && cap.created > span.to),
          forecast: used === null || pace === null ? null : capForecast({ cap: cap.minutes, used, today, closed, doneToday, pace })
        }
      }),
    [caps, usage, span, closed, today]
  )
  const asked = open ? rows.find(row => row.cap.key === open.key) : undefined
  const answer =
    open && asked && asked.used !== null
      ? whatIf({ cap: asked.cap.minutes, used: asked.used, today, closed, doneToday: asked.doneToday, pace: asked.pace ?? 0 }, open)
      : null

  // A holiday only ever moves a date further away, so reading on to the last date settles after a step or two.
  const dates = [...rows.map(row => row.forecast), answer?.forecast].map(forecast => (forecast?.kind === 'until' ? forecast.date : ''))
  if (open?.by && open.by <= horizon(today)) dates.push(open.by)
  const last = dates.reduce((a, b) => (b > a ? b : a), today)
  useEffect(() => {
    if (last.slice(0, 7) > through.slice(0, 7)) setThrough(last)
  }, [last, through])
  return { rows, byKey: useMemo(() => new Map(rows.map(row => [row.cap.key, row])), [rows]), answer, settled, holidaysFailed: holidays.failed, retryHolidays: holidays.retry, retry: usage.retry }
}

/** A project called like its customer is named once. */
export const capNames = (customer: string, project: string) => (project && fold(project) !== fold(customer) ? [customer, project] : [customer])

type Used = { percent: number | null; used: number | null; loading?: boolean; cap: { minutes: number } }
/** The thin bar with the colours of every other cap bar. Without a value there is none. */
const CapBar = ({ row }: { row: Used }) => row.percent === null && !row.loading ? null : (
  <span className={`tu-bar is-mini is-${capTone(row.percent)}`} aria-hidden="true"><i style={{ width: `${Math.min(100, row.percent ?? 0)}%` }} /></span>
)
/** 66:00 / 60:00. Red only when more than the cap is used. */
const capNumbers = (row: Used) => `${row.used === null ? (row.loading ? '…' : '—') : clock(row.used)} / ${clock(row.cap.minutes)}`
const isPassed = (row: Used) => row.used !== null && row.used > row.cap.minutes
/** What a project or a task has used of its cap, in one quiet line. */
export function CapUse({ row }: { row: Used }) {
  return (
    <span className="tu-num tu-end cap-use">
      <span>{capNumbers(row)}</span>
      <CapBar row={row} />
      <span className={`cap-percent${isPassed(row) ? ' tu-bad' : ''}`}>{row.percent === null ? '' : `${row.percent}%`}</span>
    </span>
  )
}

// Most urgent first: what is used up and still worked on, then by date. A finished project is no news.
const rank = (row: CapRow) => {
  const kind = row.forecast?.kind
  if (kind === 'used') return row.pace ? 0 : 5
  return kind === 'until' ? 1 : row.loading || !kind ? 2 : kind === 'far' ? 3 : 4
}
const isUrgent = (row: CapRow) => rank(row) < 2
const byUrgency = (a: CapRow, b: CapRow) =>
  rank(a) - rank(b) ||
  (a.forecast?.kind === 'until' && b.forecast?.kind === 'until' ? a.forecast.date.localeCompare(b.forecast.date) : 0) ||
  (b.percent ?? 0) - (a.percent ?? 0)

function outlook(row: CapRow, settled: Caps['settled'], today: string) {
  const { forecast, pace, young, cap } = row
  if (row.loading) return 'Checking…'
  if (!forecast) return (plainMessage(row.error, '') || 'The hours used could not be loaded').replace(/\.$/, '')
  const daily = `${clock(pace ?? 0)} a day`
  if (forecast.kind === 'used') return `Used up${forecast.over ? `, ${clock(forecast.over)} over` : ''}${pace ? `, still ${daily}` : ''}`
  if (forecast.kind === 'idle') return young ? `Counted since ${dayLabel(cap.created)}, no pace yet` : 'Nobody reported in the last 20 workdays'
  return `At ${daily}, ${forecast.kind === 'far' ? 'not within 12 months' : settled(forecast.date) ? `until ${farDay(forecast.date, today)}` : 'until…'}`
}

const FIRST = 3
export function TeamCaps(props: {
  caps: Caps
  /** The shared caps could not be read, so an empty list says nothing about them. */
  failed: boolean
  onRetry: () => void
  today: string
  filtered: boolean
  customerName: (customer: string) => string
  all: boolean
  onAll: (all: boolean) => void
  open: OpenWhatIf | null
  onOpen: (open: OpenWhatIf | null) => void
}) {
  const { caps, today, filtered, customerName, all, onAll, open, onOpen } = props
  const id = useId()
  const sorted = useMemo(() => [...caps.rows].sort(byUrgency), [caps.rows])
  if (!sorted.length) return props.failed ? (
    <div className="tu-note is-bad" role="alert">The caps could not be loaded. <button type="button" className="tu-link" onClick={props.onRetry}>Try again</button></div>
  ) : null
  const urgent = sorted.filter(isUrgent)
  const loading = sorted.filter(row => row.loading).length
  const failed = sorted.filter(row => row.error)
  // An opened calculation stays on screen, wherever new numbers move its project.
  const shown = all ? sorted : sorted.filter(row => urgent.indexOf(row) >= 0 && urgent.indexOf(row) < FIRST || row.cap.key === open?.key)
  return (
    <section className="tu-card" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="tu-title">Caps running out</h3>
      {!urgent.length && !loading && !failed.length && !all && <p className="tu-muted team-line">No cap runs out at the present pace{filtered ? ', with this filter' : ''}</p>}
      <ul className="team-list">
        {shown.map(row => {
          const isOpen = open?.key === row.cap.key
          const customer = customerName(row.cap.customer)
          const name = `${customer} / ${row.cap.project}`
          return (
            <li key={row.cap.key} className="tu-item team-cap">
              <div className="tu-row">
                <Names names={capNames(customer, row.cap.project)} whole={isOpen} />
                <span className={`tu-num tu-end${isPassed(row) ? ' tu-bad' : ''}`}>{capNumbers(row)}</span>
              </div>
              <div className="tu-row">
                <span className="tu-muted team-outlook">{outlook(row, caps.settled, today)}</span>
                <CapBar row={row} />
                {row.error ? (
                  <button type="button" className="tu-link tu-num tu-end" aria-label={`Try again: ${name}`} onClick={() => caps.retry(row.cap)}>Try again</button>
                ) : row.used !== null ? (
                  <button
                    type="button"
                    className="tu-link tu-num team-what-link"
                    aria-expanded={isOpen}
                    aria-controls={isOpen ? `${id}-what` : undefined}
                    aria-label={`What if: ${name}`}
                    onClick={() => onOpen(isOpen ? null : { ...NO_WHAT_IF, key: row.cap.key })}
                  >
                    What if<span className="tu-chevron is-end" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
              {isOpen && open && caps.answer && <WhatIfForm id={`${id}-what`} row={row} name={name} today={today} open={open} answer={caps.answer} settled={caps.settled} onOpen={onOpen} />}
            </li>
          )
        })}
      </ul>
      {loading > 0 && <p className="tu-muted team-line" role="status">Checking {sorted.length - loading} of {sorted.length} caps…</p>}
      {!all && failed.length > 0 && (
        <p className="tu-muted team-line">
          {failed.length} could not be read. <button type="button" className="tu-link" aria-label="Try again: the caps" onClick={() => failed.forEach(row => caps.retry(row.cap))}>Try again</button>
        </p>
      )}
      {caps.holidaysFailed && (
        <p className="tu-muted team-line">
          Some holidays could not be loaded and count as workdays. <button type="button" className="tu-link" aria-label="Try again: the holidays of the caps" onClick={caps.retryHolidays}>Try again</button>
        </p>
      )}
      {sorted.length > shown.length || all ? (
        <button type="button" className="tu-link team-more" aria-expanded={all} onClick={() => onAll(!all)}>
          {all ? 'Show only the urgent ones' : `Show all ${sorted.length}`}
        </button>
      ) : null}
    </section>
  )
}

const RESULT = { used: 'Used up already', idle: 'Not used up without hours', far: 'Not within 12 months' }
function WhatIfForm(props: {
  id: string
  row: CapRow
  name: string
  today: string
  open: OpenWhatIf
  answer: ReturnType<typeof whatIf>
  settled: Caps['settled']
  onOpen: (open: OpenWhatIf) => void
}) {
  const { id, row, name, today, open, answer, settled, onOpen } = props
  const { bad, forecast, needed, pace, left } = answer
  const set = (change: Partial<WhatIfInput>) => onOpen({ ...open, ...change })
  const field = (label: string, value: string, wrong: boolean, change: (value: string) => void, extra: { placeholder?: string; suffix?: string; maxLength: number }) => (
    <label className={`tu-field${wrong ? ' is-missing' : ''}`}>
      <small>{label}</small>
      <span className="tu-row">
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          dir="ltr"
          maxLength={extra.maxLength}
          placeholder={extra.placeholder}
          aria-invalid={wrong || undefined}
          value={value}
          onChange={event => change(event.target.value)}
        />
        {extra.suffix && <span className="tu-muted" aria-hidden="true">{extra.suffix}</span>}
      </span>
    </label>
  )
  const share = Math.round(((needed?.kind === 'pace' ? needed.minutes : 0) * 100) / FULL_DAY)
  return (
    <div id={id} className="team-what" role="group" aria-label={`What if for ${name}`}>
      <div className="team-what-fields">
        {field('Add a person at', open.share, bad.share, value => set({ share: value }), { suffix: '%', placeholder: '0', maxLength: 6 })}
        {field('Hours a day', open.hours ?? (row.pace ? clock(row.pace) : ''), bad.hours, value => set({ hours: value }), { placeholder: '0:00', maxLength: 7 })}
        {field('More hours in the cap', open.more, bad.more, value => set({ more: value }), { placeholder: '0', maxLength: 7 })}
        <When type="date" label="To finish by" min={today} max={horizon(today)} value={open.by} onChange={by => set({ by })} />
      </div>
      <output className="team-what-result">
        {!forecast ? (
          <span className="tu-warn">{bad.share ? 'A percentage is a number up to 100' : 'Hours are written like 3 or 3:30'}</span>
        ) : (
          <>
            <strong>{forecast.kind !== 'until' ? RESULT[forecast.kind] : settled(forecast.date) ? `Until ${farDay(forecast.date, today)}` : 'Until…'}</strong>
            <span className="tu-muted"> {left > 0 ? `${clock(left)} left` : `${clock(-left)} over`}, {clock(pace)} a day</span>
          </>
        )}
      </output>
      <output>
        {!needed ? (
          null
        ) : needed.kind === 'pace' ? (
          <>
            {/* Rounded up: with a minute less the cap would last a day longer. */}
            <strong>{clock(Math.ceil(needed.minutes - 1e-6))} a day</strong>
            <span className="tu-muted"> for {needed.workdays} {needed.workdays === 1 ? 'workday' : 'workdays'}, {share}% of one person</span>
          </>
        ) : (
          <span className="tu-warn">
            {{ used: 'Nothing is left in the cap', past: 'Pick today or a later day', far: 'Pick a day within 12 months', 'no-workdays': 'There is no workday until then' }[needed.kind]}
          </span>
        )}
      </output>
    </div>
  )
}
