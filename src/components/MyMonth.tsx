import { Fragment, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { clock } from '../clock'
import type { Commitment, Goal } from '../commitments'
import { withTimeout } from '../monthLoader'
import {
  FACT_RE,
  VISIBLE_TIPS,
  barSlice,
  barTip,
  buildModel,
  buildTips,
  chartBasis,
  compare,
  compareHours,
  dayText,
  decimal,
  droppedProjects,
  goalsFor,
  hoursShort,
  missingReason,
  monthLong,
  monthShort,
  monthTitle,
  paceText,
  pickOrder,
  plural,
  projectLines,
  projectNames,
  shareText,
  sharedWithMe,
  stretchName,
  weekdayName
} from '../monthModel'
import type { Model, ProjectLine, ProjectReport, Slice, Tip } from '../monthModel'
import type { Months } from '../months'
import { monthDays, recentMonths } from '../personalInsights'
import type { InsightMonth } from '../personalInsights'
import { capPercent, capTone, useProjectUsage } from '../projectUsage'
import { CommitmentMeter } from './Commitments'
import { glide, Tick } from './motion'
import { Name, Names } from './Names'
import { Renamable, type Naming } from './Renamable'
import './MonthTeam.css'
import './MyMonth.css'

/** Hours of colleagues on my projects. The caller decides whose rows may be seen. */
export type MonthSharing = {
  state: 'off' | 'loading' | 'error' | 'ready'
  /** The last refresh failed, so `rows` may be behind. */
  stale: boolean
  rows: ReturnType<typeof sharedWithMe>
  /** My own employee id in `rows`. */
  me: string
  capMinutes: (customer: string, project: string) => number
  retry: () => void
}
type MyMonthProps = {
  /** The month in the header, YYYY-MM. */
  month: string
  /** The Israel local day. */
  today: string
  /** The signed-in reporter. Months read for anybody else are never shown. */
  scopeKey: string
  /** Everything that is read so far. It is kept and filled outside this screen. */
  store: Months
  /** Fingerprint of the header's month as the tray has it, null while it is loading. */
  monthToken: string | null
  /** "Try again" also reads what the months need and the tray does not have. */
  onRetry: () => void
  /** null when this account has no commitments, then there is no such row. */
  commitments: { rows: Commitment[]; error: string; loading: boolean; retry: () => void } | null
  sharing: MonthSharing
  customerName: (customer: string) => string
  /** An empty name brings the original one back. */
  onRenameCustomer: (customer: string, name: string) => void
  onOpenDay: (date: string) => void
  onExport: () => void
  onAsk: () => void
  /** Opens the row of Supabase in Settings. */
  onSettings: () => void
}
type Ranking = { key: string; state: 'busy' | 'done' | 'off'; order: number[] }

const VISIBLE_PROJECTS = 8
/** Up to so many shared projects show their people at once, a longer list starts closed. */
const OPEN_SHARED = 2
const MAX_FACTS = 6
const AI_TIMEOUT_MS = 30_000
const BAR_HEIGHT = 52
const NO_GOALS: Goal[] = []

// Optional order by the model on this computer, from computed figures only. Without it, or when it fails, the standard order stays.
function useRanking(tips: Tip[], scope: string) {
  const [ranking, setRanking] = useState<Ranking | null>(null)
  const run = useRef(0)
  const candidates = tips.slice(0, MAX_FACTS)
  const facts = candidates.map(tip => tip.fact)
  const key = `${scope}\n${facts.join('\n')}`
  const ranker = window.hrs?.summarizeInsights
  const available = typeof ranker === 'function' && facts.length > 1 && facts.every(fact => FACT_RE.test(fact))
  // An order counts only for the exact facts it was made from.
  const current = ranking?.key === key ? ranking : null
  const rank = () => {
    const id = ++run.current
    setRanking({ key, state: 'busy', order: [] })
    void withTimeout(Promise.resolve().then(() => ranker(facts)), AI_TIMEOUT_MS)
      .then(result => pickOrder(result, facts.length), () => [] as number[])
      .then(order => {
        if (run.current === id) setRanking({ key, state: order.length ? 'done' : 'off', order })
      })
  }
  return {
    tips: current?.state === 'done' ? current.order.map(index => candidates[index]) : tips.slice(0, VISIBLE_TIPS),
    state: current?.state ?? null,
    available,
    rank,
    reset: () => setRanking(null)
  }
}

/** A line that opens in place: its value and then the chevron at the end. Its content exists only while it is open. */
function Fold({ className, head, end, start = false, children }: { className: string; head: ReactNode | ((open: boolean) => ReactNode); end?: ReactNode; start?: boolean; children: ReactNode }) {
  const id = useId()
  const [open, setOpen] = useState(start)
  return (
    <div className={`${className}${open ? ' is-open' : ''}`} data-glide>
      <button type="button" className="tu-open mm-head" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => glide(() => setOpen(value => !value))}>
        {typeof head === 'function' ? head(open) : head}
        <span className="tu-end tu-num">{end}</span>
        <span className="tu-chevron is-end" aria-hidden="true" />
      </button>
      {open && <div id={id} className="tu-inside mm-body">{children}</div>}
    </div>
  )
}

function Row({ name, value, children }: { name: string; value: string | number; children: ReactNode }) {
  return <Fold className="tu-item mm-row" head={<span>{name}</span>} end={<span className="tu-muted">{value}</span>}>{children}</Fold>
}

/** The value at the end of a line that does not open. It stands under the one above it, so a list with shares keeps their column free. */
function Value({ children, share }: { children: ReactNode; share?: string }) {
  return <span className="tu-end tu-num">{children}{share !== undefined && <span className="tu-muted mm-share">{share}</span>}</span>
}

function Bars({ model, today }: { model: Model; today: string }) {
  const [tip, setTip] = useState('')
  const focused = useRef('')
  const bars = model.views.map(view => ({ view, slice: barSlice(view, model) }))
  const peak = Math.max(1, ...bars.map(bar => bar.slice?.summary.total ?? 0))
  const shown = model.views.find(view => view.month === tip)
  // Without one hour to draw there is no picture; the lines around it say why. While a month loads, its place stays.
  if (bars.every(({ view, slice }) => view.status === 'error' || (view.status === 'ready' && !slice?.summary.total))) return null
  return (
    <>
      <div className="mm-bars" role="group" aria-label={`Hours of ${bars.length} months`}>
        {bars.map(({ view, slice }, index) => {
          const minutes = slice?.summary.total ?? 0
          const state = view.status !== 'ready' ? view.status : !slice ? 'missing' : 'ready'
          const value = state === 'loading' ? '' : state === 'error' ? '!' : !slice ? '—' : `${hoursShort(minutes)}${slice.basis === 'short' ? '*' : ''}`
          return (
            <button
              key={view.month}
              type="button"
              className={`mm-bar is-${state}${index === bars.length - 1 ? ' is-current' : ''}`}
              aria-label={barTip(view)}
              onClick={() => setTip(view.month)}
              onFocus={() => { focused.current = view.month; setTip(view.month) }}
              onBlur={() => { focused.current = ''; setTip('') }}
              onMouseEnter={() => setTip(view.month)}
              onMouseLeave={() => setTip(focused.current)}
            >
              <span aria-hidden="true">{value}</span>
              <i aria-hidden="true" style={{ height: Math.max(2, Math.round((minutes * BAR_HEIGHT) / peak)) }} />
              <span aria-hidden="true">
                {monthShort(view.month)}
                {view.month.endsWith('-01') ? ` ’${view.month.slice(2, 4)}` : ''}
              </span>
            </button>
          )
        })}
      </div>
      {/* What the bars compare is known when there is one. The line keeps its place until then. */}
      <p className={`tu-small mm-basis${shown ? '' : ' tu-muted'}`}>{shown ? barTip(shown) : model.views.some(view => view.status === 'ready') ? chartBasis(model, today) : '\u00a0'}</p>
    </>
  )
}

function Breakdown({ cur, prev, where, calendar }: { cur: Slice; prev: Slice | null; where: string; calendar: boolean }) {
  const now = cur.summary
  const kinds = [
    { id: 'client' as const, label: 'Customers' },
    { id: 'internal' as const, label: 'Internal' },
    { id: 'unknown' as const, label: 'Unknown' }
  ].filter(kind => kind.id !== 'unknown' || now.unknown > 0)
  const changed = (minutes: number, before: number | null | undefined) => (typeof before === 'number' ? compare(minutes, before, where).short : '')
  const peak = now.meetings ? weekdayName(now.peakDay) : ''
  const meetingNote = now.meetings === null
    ? 'No synced calendar for this month'
    : ['Part of the hours above', peak ? `most on ${peak}s` : '', calendar ? '' : 'at least this much, no synced calendar'].filter(Boolean).join(' · ')
  return (
    <>
      <div className="mm-split" aria-hidden="true">
        {kinds.map(kind => <i key={kind.id} className={`mm-${kind.id}`} style={{ flexGrow: now[kind.id] }} />)}
      </div>
      <ul className="mm-list">
        {kinds.map(kind => (
          <li key={kind.id} className="tu-row">
            <span className={`tu-dot mm-${kind.id}`} aria-hidden="true" />
            <span>{kind.label}</span>
            <span className="tu-small tu-muted">{changed(now[kind.id], prev?.summary[kind.id])}</span>
            <Value share={shareText(now[kind.id], now.total)}>{clock(now[kind.id])}</Value>
          </li>
        ))}
      </ul>
      {now.unknown > 0 && <p className="tu-small tu-muted">Unknown: HRS names no customer for these reports.</p>}
      <ul className="mm-list mm-facts">
        <li className="tu-row">
          <span>Meetings</span>
          {now.meetings !== null && <span className="tu-small tu-muted">{changed(now.meetings, prev?.summary.meetings)}</span>}
          {now.meetings === null ? <Value share=""><span className="tu-muted">Unknown</span></Value> : <Value share={shareText(now.meetings, now.total)}>{clock(now.meetings)}</Value>}
        </li>
        <li className="tu-small tu-muted mm-under">{meetingNote}</li>
        <li className="tu-row">
          <span>Customers per reported day</span>
          {prev && prev.summary.total > 0 && <span className="tu-small tu-muted">was {decimal(prev.summary.averageClients)}</span>}
          <Value share="">{decimal(now.averageClients)}</Value>
        </li>
      </ul>
      {prev && <p className="tu-small tu-muted">Compared with {where}</p>}
    </>
  )
}

function Reports({ reports, named }: { reports: ProjectReport[]; named: boolean }) {
  return (
    <Fold className="mm-line" head={<span>{plural(reports.length, 'report')}</span>}>
      <ul className="mm-reports">
        {reports.map((report, index) => (
          <li key={index} className="tu-item">
            <div className="tu-row">
              <span className="tu-num">{dayText(report.date)}</span>
              {report.from && report.to && <span className="tu-num tu-muted">{report.from}–{report.to}</span>}
              {named && <Name muted>{report.task}</Name>}
              <Value share="">{clock(report.minutes)}</Value>
            </div>
            {report.comment && <p className="tu-small tu-muted mm-comment" dir="auto" title={report.comment}>{report.comment}</p>}
          </li>
        ))}
      </ul>
    </Fold>
  )
}

function TaskList({ tasks, share }: { tasks: { task: string; minutes: number }[]; share?: string }) {
  return (
    <ul className="mm-list">
      {tasks.map(item => (
        <li key={item.task} className="tu-row">
          <Name>{item.task}</Name>
          <Value share={share}>{clock(item.minutes)}</Value>
        </li>
      ))}
    </ul>
  )
}

function Projects({ cur, prev, where, open, ...naming }: Naming & { cur: Slice; prev: Slice | null; where: string; open: boolean }) {
  const [all, setAll] = useState(false)
  const lines = useMemo(() => projectLines(cur, prev), [cur, prev])
  const dropped = droppedProjects(cur, prev)
  const names = (item: Pick<ProjectLine, 'customer' | 'project'>) => projectNames(item.customer, item.project, naming.customerName)
  return (
    <>
      {(all ? lines : lines.slice(0, VISIBLE_PROJECTS)).map(line => (
        <Fold
          key={line.key}
          className="mm-line"
          head={shown => <Names names={names(line)} whole={shown} />}
          end={<>{clock(line.minutes)}<span className="tu-muted mm-share">{shareText(line.minutes, cur.summary.total)}</span></>}
        >
          <Renamable customer={line.customer} {...naming}>
            <span className="tu-muted">{line.before === null ? plural(line.tasks.length, 'task') : compareHours(line.minutes, line.before, where)}</span>
          </Renamable>
          <TaskList tasks={line.tasks} share="" />
          <Reports reports={line.reports} named={line.tasks.length > 1} />
        </Fold>
      ))}
      {lines.length > VISIBLE_PROJECTS && (
        <button type="button" className="tu-link" aria-expanded={all} onClick={() => glide(() => setAll(value => !value))}>
          {all ? 'Show fewer' : `Show all ${lines.length}`}
        </button>
      )}
      {dropped.length > 0 && (
        <div className="tu-small tu-muted mm-list">
          In {where}, but not {open ? 'yet ' : ''}this month:
          {dropped.map(item => (
            <div key={`${item.customer}\n${item.project}`} className="tu-row">
              <Names names={names(item)} />
              <Value share="">{clock(item.minutes)}</Value>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

function Goals({ goals, model, prev, earlier, where, customerName }: { goals: Goal[]; model: Model; prev: Slice | null; earlier: Goal[] | null; where: string } & Pick<Naming, 'customerName'>) {
  return (
    <ul>
      {goals.map(goal => (
        <li key={goal.key} className="tu-item mm-goal">
          <CommitmentMeter
            goal={goal}
            names={projectNames(goal.customer, goal.project, customerName)}
            pace={paceText(goal, model, prev, earlier?.find(item => item.key === goal.key), where)}
            over={model.when === 'past'}
          />
        </li>
      ))}
    </ul>
  )
}

function Shared({ sharing, scopeKey, revision, ...naming }: Naming & { sharing: MonthSharing; scopeKey: string; revision: unknown }) {
  const { rows, me, capMinutes } = sharing
  const capped = rows
    .map(row => ({ key: row.key, customer: row.rawCustomer, project: row.project, cap: capMinutes(row.rawCustomer, row.project) }))
    .filter(row => row.cap > 0)
  const usage = useProjectUsage(scopeKey, capped, revision)
  return (
    <>
      {rows.map(row => {
        const cap = capped.find(item => item.key === row.key)?.cap ?? 0
        const used = usage[row.key]
        const percent = capPercent(used, cap)
        const people = [...row.employees].sort((a, b) => Number(b.employeeId === me) - Number(a.employeeId === me))
        return (
          <Fold
            key={row.key}
            className="mm-line"
            start={rows.length <= OPEN_SHARED}
            head={shown => <Names names={projectNames(row.rawCustomer, row.project, naming.customerName)} whole={shown} />}
            end={clock(row.totalMinutes)}
          >
            <Renamable customer={row.rawCustomer} {...naming}>
              <span className="tu-muted">{people.length} people</span>
            </Renamable>
            {cap > 0 && (
              <div className={`tu-row tu-small tu-muted is-${capTone(percent)}`}>
                <span className="tu-num">Cap {clock(cap)}</span>
                {percent !== null && <span className="tu-bar is-mini" aria-hidden="true"><i style={{ width: `${Math.min(100, percent)}%` }} /></span>}
                <span>
                  {typeof used === 'number'
                    ? <>{clock(used)} used by everybody so far, <span className={used > cap ? 'tu-bad' : undefined}>{percent}%</span></>
                    : used === null ? 'usage is unavailable' : 'loading usage…'}
                </span>
              </div>
            )}
            {people.map(person => (
              <Fold
                key={person.employeeId ?? person.employee}
                className="mm-line"
                head={<Name>{person.employeeId === me ? 'You' : person.employee}</Name>}
                end={clock(person.totalMinutes)}
              >
                <TaskList tasks={person.tasks.map(item => ({ task: item.task, minutes: item.totalMinutes }))} />
              </Fold>
            ))}
          </Fold>
        )
      })}
      <p className="tu-small tu-muted">Colleagues&apos; hours as last synced</p>
    </>
  )
}

/** Stands here until it is known whose month it is. When the reports are read and that is still unknown, nothing else will come. */
export function MonthWaiting({ ended, onRetry }: { ended: boolean; onRetry: () => void }) {
  return (
    <div className="tu mm">
      {ended
        ? <div className="tu-note is-bad" role="alert">Your month did not load. <button type="button" className="tu-link" onClick={onRetry}>Try again</button></div>
        : <div className="tu-card"><p className="tu-muted" role="status">Loading your month…</p></div>}
    </div>
  )
}

/** The reporter's own month and the projects shared with colleagues. */
export function MyMonth({
  month, today, scopeKey, store, monthToken, onRetry, commitments, sharing, customerName, onRenameCustomer, onOpenDay, onExport, onAsk, onSettings
}: MyMonthProps) {
  const months = useMemo(() => recentMonths(month), [month])
  const entries = useSyncExternalStore(store.subscribe, () => store.of(scopeKey))
  /** The numbers for which "Try again" was pressed. Their line about the holidays goes, and only an answer brings it back. */
  const [asked, setAsked] = useState<InsightMonth | null>(null)
  const retry = () => { setAsked(data); onRetry(); store.retry() }
  const model = useMemo(() => buildModel([...months].reverse(), entries, today), [months, entries, today])
  const view = model.views[model.views.length - 1]
  const before = model.views[model.views.length - 2]
  const data = view?.data ?? null
  const cur = view?.like ?? null
  const prev = model.when === 'ahead' ? null : before?.like ?? null
  const where = prev && before ? stretchName(prev, before.month) : ''
  const total = cur?.summary.total ?? 0
  const days = useMemo(() => (data ? monthDays(data, today) : null), [data, today])

  const rows = commitments?.rows
  const goals = useMemo(() => (data && rows?.length ? goalsFor(data, today, rows) : NO_GOALS), [data, today, rows])
  // The month before is measured at the same point, or as a finished month, with the percentages valid then.
  const earlier = useMemo(
    () => (before?.data && prev && rows?.length ? goalsFor(before.data, prev.basis === 'matched' ? prev.through : today, rows, prev.rows) : null),
    [before, prev, rows, today]
  )
  const tips = useMemo(
    () => (cur && data && days && before && model.when !== 'ahead' ? buildTips(cur, prev, before.month, model.when === 'open', goals ?? NO_GOALS, days.missing.length, data.calendar) : []),
    [cur, data, days, before, prev, model.when, goals]
  )
  const ranking = useRanking(tips, `${scopeKey}\n${month}`)

  const title = monthTitle(month)
  const broken = view?.status === 'error'
  const failed = broken ? 0 : model.views.filter(({ month, status }) => {
    const entry = entries[month]
    return status === 'error' || (entry?.state === 'ready' && entry.failed)
  }).length
  const compared = prev && total > 0 ? compare(total, prev.summary.total, where) : null
  const beside = model.when === 'ahead' ? `${monthLong(month)} has not started` : compared ? compared.text : total > 0 ? missingReason(before, model) : ''
  const naming = { customerName, onRenameCustomer }
  // While there is no month behind a row it has no value; the card above says why, and so does the opened row.
  const wait = cur ? null : ''
  const waiting = !cur && <p className="tu-muted">{broken ? `${title} did not load.` : `Loading ${title}…`}</p>
  const nothing = <p className="tu-muted">Nothing reported in {title}{model.when === 'past' ? '' : ' yet'}.</p>
  const again = (action: () => void) => <button type="button" className="tu-link" onClick={action}>Try again</button>

  return (
    <div className="tu mm">
      <section className="tu-card" aria-label={title} aria-busy={!view || view.status === 'loading'}>
        <div className="tu-row mm-top">
          {cur ? (
            <>
              <strong className="tu-big tu-num"><Tick>{clock(total)}</Tick></strong>
              <span className={`tu-end mm-beside ${compared?.tone === 'less' ? 'tu-warn' : 'tu-muted'}`}>{beside}</span>
            </>
          ) : broken ? (
            <p role="alert">{title} did not load. {again(retry)}</p>
          ) : (
            <span className="tu-muted" role="status">Loading {title}…</span>
          )}
        </div>
        {/* The line is there from the start, so nothing moves when the month arrives. */}
        {!days && !broken && <p aria-hidden="true">{'\u00a0'}</p>}
        {days && (
          <p className="tu-muted">
            {days.reported ? `${plural(days.reported, 'day')} reported` : `No days reported${model.when === 'past' ? '' : ' yet'}`}
            {days.missing.length > 0 && (
              <>
                {' · '}
                <button type="button" className="tu-link is-bad" title={`Open ${dayText(days.missing[0].date)} in the log`} onClick={() => onOpenDay(days.missing[0].date)}>
                  {plural(days.missing.length, 'day')} missing<span className="tu-chevron" aria-hidden="true" />
                </button>
              </>
            )}
          </p>
        )}
        {days && days.later > 0 && <p className="tu-small tu-muted">{clock(days.later)} more reported for later days</p>}
        {data?.holidaysKnown === false && data !== asked && <p className="tu-small tu-muted">Holidays did not load, so one may count as a workday. {again(retry)}</p>}
        {data?.namesKnown === false && data !== asked && <p className="tu-small tu-muted">Some customers did not load, so their projects stand in their place. {again(retry)}</p>}
        <Bars model={model} today={today} />
        {failed > 0 && <p className="tu-small tu-muted">{plural(failed, 'month')} did not load. {again(retry)}</p>}
      </section>

      <section className="tu-card mm-rows" aria-label={`${title} in detail`}>
        <Row name="Time breakdown" value={wait ?? (cur && total > 0 ? `${shareText(cur.summary.client, total)} for customers` : 'No hours')}>
          {waiting || (cur && total > 0 ? <Breakdown cur={cur} prev={prev} where={where} calendar={data?.calendar === true} /> : nothing)}
        </Row>
        <Row name="Projects" value={wait ?? cur?.summary.projects.length ?? 0}>
          {waiting || (cur && total > 0 ? <Projects cur={cur} prev={prev} where={where} open={model.when === 'open'} {...naming} /> : nothing)}
        </Row>
        {commitments && (
          <Row name="My goals" value={commitments.error ? 'Unavailable' : commitments.loading ? '' : wait ?? (goals ? goals.length : 'Unavailable')}>
            {commitments.error ? (
              <p>My goals could not be loaded. {again(commitments.retry)}</p>
            ) : commitments.loading ? (
              <p className="tu-muted">Loading my goals…</p>
            ) : waiting || (!goals ? (
              <p className="tu-muted">HRS has no complete work calendar for {title}, so goals are not calculated.</p>
            ) : goals.length ? (
              <Goals goals={goals} model={model} prev={prev} earlier={earlier} where={where} customerName={customerName} />
            ) : (
              <p className="tu-muted">No goals in {title}.</p>
            ))}
          </Row>
        )}
        <Row name="Suggestions" value={wait ?? ranking.tips.length}>
          {waiting || (ranking.tips.length ? (
            <>
              <ol className="mm-tips">
                {ranking.tips.map(tip => (
                  <li key={tip.id}>
                    {tip.subject && projectNames(tip.subject.customer, tip.subject.project, customerName).map((name, index) => <Fragment key={index}>{index > 0 && '/ '}<bdi>{name}</bdi> </Fragment>)}
                    {tip.text}
                  </li>
                ))}
              </ol>
              {ranking.available && (
                <button type="button" className="tu-link" disabled={ranking.state === 'busy'} onClick={ranking.state === 'done' ? ranking.reset : ranking.rank}>
                  {ranking.state === 'busy' ? 'Ranking…' : ranking.state === 'done' ? 'Standard order' : 'Rank with local AI'}
                </button>
              )}
              {ranking.state && ranking.state !== 'busy' && (
                <p className="tu-small tu-muted" role="status">
                  {ranking.state === 'done' ? 'Ranked by the local AI' : 'Local AI is not available.'}
                </p>
              )}
            </>
          ) : (
            <p className="tu-muted">Nothing to suggest for {title}.</p>
          ))}
        </Row>
        <Row name="Shared projects" value={sharing.state === 'off' ? 'Not connected' : sharing.state === 'error' ? 'Unavailable' : sharing.state === 'loading' ? '' : sharing.rows.length}>
          {sharing.state === 'off' ? (
            <p className="tu-muted">Hours of colleagues need Supabase. <button type="button" className="tu-link" onClick={onSettings}>Open Settings</button></p>
          ) : sharing.state === 'error' ? (
            <p>Hours of colleagues could not be loaded. {again(sharing.retry)}</p>
          ) : sharing.state === 'loading' ? (
            <p className="tu-muted">Loading hours of colleagues…</p>
          ) : (
            <>
              {sharing.rows.length ? (
                <Shared sharing={sharing} scopeKey={scopeKey} revision={monthToken} {...naming} />
              ) : (
                <p className="tu-muted">No colleague reported on your projects in {title}.</p>
              )}
              {sharing.stale && (
                <p className="tu-small tu-muted">The last refresh failed, so this may be behind. {again(sharing.retry)}</p>
              )}
            </>
          )}
        </Row>
        <div className="tu-item mm-row mm-last" data-glide>
          <button type="button" className="tu-open mm-export" aria-label="Export detailed XLSX report" onClick={onExport}><span className="tu-link">Export</span></button>
          <button type="button" className="tu-open" onClick={onAsk}><span className="tu-link">Ask</span></button>
        </div>
      </section>
    </div>
  )
}
