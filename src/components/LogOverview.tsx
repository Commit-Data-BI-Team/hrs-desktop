import { Component, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { CSSProperties, HTMLAttributes, RefObject } from 'react'
import { IconX } from '@tabler/icons-react'
import dayjs from 'dayjs'
import { clock } from '../clock'
import { allDay, meetingKey, meetingsToReport, overnight, pastMidnight, type CalendarMeeting, type MeetingRow } from '../meetingsToReport'
import { syncHint, syncProblem, syncStep, syncedLabel, type DuoMethod, type DuoState, type SyncPhase } from '../logOverview'
import { readable } from '../plainWords'
import { isWeb } from '../shell'
import { keepFocus } from './focus'
import { glide, Tick } from './motion'
import './LogOverview.css'

// The two boxes at the top of Log: what the calendar still has to report, and what the month still misses.
export type MeetingName = { key: string; label: string; count: number; shown: boolean }
/** 'stale': the numbers are from before, because the last refresh failed. */
export type MonthReports = 'loading' | 'failed' | 'stale' | 'ready'

type Props<T extends CalendarMeeting> = {
  /** The month of the header, YYYY-MM. */
  month: string
  /** The day selected in the calendar, YYYY-MM-DD. */
  selected: string
  /** A report is being written, with Smart Log or by hand, and needs the room. */
  writing: boolean
  /** A save is running, so nothing here may start another one. */
  busy: boolean
  /** Whether the HRS reports of the month are known. An unknown number is never shown as 0. */
  reports: MonthReports
  short: ReadonlySet<string>
  empty: ReadonlySet<string>
  missingMinutes: number
  /** The holidays of the month could not be read, so one of them may be counted as a day without a report. */
  holidaysFailed: boolean
  sync: {
    running: boolean
    /** The month that is or was last synced. It can differ from the header. */
    month: string
    phase: SyncPhase
    duo: DuoState
    sending: DuoMethod | null
    /** The last line of the calendar script. */
    progress: string | null
    error: string | null
    /** When this month was last synced. */
    at: string | null
    /** A Microsoft sign-in is saved. */
    signIn: boolean
  }
  /** The meetings of the month that the filter shows. */
  meetings: T[]
  names: MeetingName[]
  /** Reported meetings by their key. */
  reported: Readonly<Record<string, boolean>>
  /** HRS is still asked whether some of the other meetings are reported in other words. */
  checking: boolean
  onSync(): void
  onCancelSync(): void
  onCloseProblem(): void
  onAccess(): void
  onDuo(method: DuoMethod, passcode?: string): void
  onShowName(key: string, shown: boolean): void
  onShowAllNames(): void
  onHideAllNames(): void
  onLog(meeting: T): void
  onReportAll(): void
  onSelectDay(date: string): void
  onFill(): void
  onHolidays(): void
  /** Absent when the message below the calendar already offers to load everything again. */
  onReload?(): void
}

const FIRST_MEETINGS = 8
/** As long as every other question to HRS may take. */
const PATIENCE = 12_000
const FIRST_NAMES = 12
const FIRST_LATE = 3
const Chevron = () => <i className="tu-chevron" aria-hidden="true" />
const subjectOf = (meeting: CalendarMeeting) => (meeting.subject || '').trim() || 'Meeting'
const timesOf = (meeting: CalendarMeeting) => [meeting.startTime, meeting.endTime].map(time => dayjs(time.replace(' ', 'T')).format('HH:mm'))
/** The lines of a list on a phone come in one after the other (phone.css). Those further down come together. */
const inTurn = (turn: number) => ({ '--turn': Math.min(turn, 9) }) as CSSProperties
const DOT = <span className="tu-muted" aria-hidden="true">·</span>

/** A meeting becomes reportable the minute it ends, also while the window just stays open. */
function useMinute() {
  const minute = () => Math.floor(Date.now() / 60_000)
  const [now, setNow] = useState(minute)
  useEffect(() => {
    const update = () => setNow(minute())
    const timer = window.setInterval(update, 15_000)
    window.addEventListener('focus', update)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', update)
    }
  }, [])
  return now * 60_000
}

/** Another day makes the open list longer or shorter. When its first part is out of sight, the page scrolls along and the calendar stays under the finger. */
class MeetingsCard extends Component<HTMLAttributes<HTMLElement> & { day: string; box: RefObject<HTMLElement> }> {
  getSnapshotBeforeUpdate(before: { day: string }) {
    const box = this.props.box.current, first = before.day !== this.props.day && box?.querySelector('.lo-chosen')
    return first && first.getBoundingClientRect().bottom < 48 ? box!.getBoundingClientRect().bottom : null
  }
  componentDidUpdate(_props: unknown, _state: unknown, bottom: number | null) {
    if (bottom !== null) window.scrollBy(0, this.props.box.current!.getBoundingClientRect().bottom - bottom)
  }
  render() {
    const { day: _day, box, ...props } = this.props
    return <section {...props} ref={box} />
  }
}

export function LogOverview<T extends CalendarMeeting>(props: Props<T>) {
  const { month, busy, reports, sync, meetings, names, reported } = props
  const now = useMinute()
  const listId = useId()
  const [open, setOpen] = useState(false)
  // On a phone the list goes as it came, so it stays until it has faded.
  const [leaving, setLeaving] = useState(false), list = useRef<HTMLElement>(null)
  useEffect(() => {
    if (leaving) void Promise.allSettled(list.current?.getAnimations().map(move => move.finished) ?? []).then(() => setLeaving(false))
  }, [leaving])
  const { rows, finished } = useMemo(
    () => meetingsToReport(meetings, month, now, key => Boolean(reported[key])),
    [meetings, month, now, reported]
  )
  const late = useMemo(() => pastMidnight(meetings, month, now, key => Boolean(reported[key])), [meetings, month, now, reported])
  const known = reports === 'ready' || reports === 'stale'
  // The first number of a month waits until HRS told which meetings are reported, but not for long. From then on
  // it only changes: a list that somebody reads is never taken away again.
  const [counted, setCounted] = useState('')
  const waits = known && props.checking && counted !== month
  useEffect(() => {
    if (!known || !names.length || counted === month) return
    if (!waits) return setCounted(month)
    const timer = window.setTimeout(() => setCounted(month), PATIENCE)
    return () => window.clearTimeout(timer)
  }, [month, known, waits, counted, !names.length])
  const loading = reports === 'loading' || waits
  // Sync and Cancel take each other's place: whoever pressed one of them goes on from the other.
  const pressed = useRef(false), meetingBox = useRef<HTMLElement>(null)
  useEffect(() => {
    if (pressed.current) keepFocus(meetingBox.current?.querySelector<HTMLElement>('.lo-line:nth-child(-n + 2) > button:last-child'))
    pressed.current = sync.running
  }, [sync.running])
  // A sync that was running when the writing began may still need an answer on the phone, so the boxes stay for it.
  // They also stay when it ends, because the text field must not move while somebody types.
  const stay = useRef(false)
  stay.current = props.writing && (stay.current || sync.running)
  if (props.writing && !stay.current) return null

  const problem = syncProblem(sync.error)
  const elsewhere = sync.month !== month && Boolean(sync.month)
  const failed = !sync.running && sync.phase === 'error' && Boolean(problem) && !elsewhere
  const hint = sync.running ? syncHint(sync.duo, sync.sending, sync.progress) : ''
  const hidden = names.reduce((sum, name) => sum + (name.shown ? 0 : name.count), 0)
  const summary = !known
    ? 'Reports not loaded'
    : rows.length
      ? `${rows.length} to report`
      : late.length ? `${late.length} past midnight`
      : finished
        ? 'All reported'
        : meetings.length
          ? 'Nothing to report yet'
          : `${hidden} hidden`

  const day = (dates: ReadonlySet<string>) => {
    const all = Array.from(dates)
    // The first such day, and from there on the next one.
    return all[(all.indexOf(props.selected) + 1) % all.length]
  }
  const counter = (label: string, tone: string, dates: ReadonlySet<string>, help: string) => (
    <button
      type="button"
      className="lo-line lo-count"
      title={help}
      disabled={!known || !dates.size || busy}
      onClick={() => props.onSelectDay(day(dates))}
    >
      <span className="tu-name">{label}</span>
      {known && dates.size > 0 && <i className={`tu-dot tu-end ${tone}`} aria-hidden="true" />}
      <span className="tu-num"><Tick>{known ? dates.size : '–'}</Tick></span>
    </button>
  )

  const syncAgain = (
    <button type="button" className="tu-link tu-num" aria-label={failed ? 'Try again: Sync Meetings' : 'Sync Meetings'} onClick={() => { pressed.current = true; props.onSync() }}>
      {failed ? 'Try again' : 'Sync'}
    </button>
  )
  // The second line of the box says how the sync stands, the third one is what comes next.
  const next = hint ? (
    <span className="tu-warn tu-name">{hint}</span>
  ) : names.length && !loading ? (
    <button
      type="button"
      className={`tu-link ${known && (rows.length || late.length) ? '' : 'is-quiet'}`}
      aria-expanded={open}
      aria-controls={open ? listId : undefined}
      onClick={() => glide(() => setOpen(!open))}
    >
      {summary}
      <Chevron />
    </button>
  ) : names.length ? (
    <span className="tu-muted">Checking reports…</span>
  ) : sync.at && !sync.running ? (
    <span className="tu-muted">No meetings this month</span>
  ) : null

  // A phone has one line for all of it, and a tap anywhere on the line opens the list below it.
  const phoneMeetings = () => {
    const listed = names.length > 0 && !loading
    const said = sync.running ? hint || syncStep(sync.phase, sync.duo, sync.sending)
      : names.length ? loading ? 'Checking reports…' : ''
      : failed ? 'Sync failed' : sync.at ? 'No meetings this month' : 'Not synced'
    // Beside the number: how many are on the chosen day, or else that the calendar was not read today.
    const today = dayjs(now), chosen = dayjs(props.selected), here = known ? rows.filter(row => row.date === props.selected).length : 0
    const date = chosen.isSame(today, 'day') ? 'today' : chosen.format('ddd D')
    const beside = here ? here < rows.length ? `${here} ${date === 'today' ? '' : 'on '}${date}` : date
      : [today, dayjs(month).endOf('month')].every(day => dayjs(sync.at).isBefore(day, 'day')) ? `synced ${dayjs(sync.at).format('D MMM')}` : ''
    return (
      <MeetingsCard box={meetingBox} day={props.selected} className="tu-card lo-meetings" aria-label="Meetings">
        <div className="lo-line">
          <h3 className="tu-title">Meetings</h3>
          {sync.running && <i className="lo-spin" aria-hidden="true" />}
          {said && (
            <span role="status" className={`tu-name ${hint ? 'tu-warn' : failed ? 'tu-bad' : 'tu-muted'}`}>
              {sync.running && elsewhere && `${dayjs(sync.month).format('MMMM')} · `}{said}
            </span>
          )}
          {listed && (
            <button type="button" className="lo-toggle" aria-label={said ? summary : undefined} aria-expanded={open} aria-controls={open ? listId : undefined}
              onClick={() => glide(() => { setOpen(!open); setLeaving(open) })}>
              {!said && (
                <span className="lo-sum">
                  <span className={known && (rows.length || late.length) ? undefined : 'tu-muted'}><Tick>{summary}</Tick></span>
                  {beside && !open && <span className="tu-muted">· {beside}</span>}
                </span>
              )}
              <Chevron />
            </button>
          )}
          {sync.running
            ? <button type="button" className="tu-link tu-num" aria-label="Cancel meeting sync" onClick={props.onCancelSync}>Cancel</button>
            : syncAgain}
        </div>
        {(open || leaving) && listed && (
          <MeetingList key={month} id={listId} box={list} leaving={leaving} known={known} rows={known ? rows : []} late={known ? late : []}
            empty="" hidden={hidden} filterFirst={!meetings.length} list={props} />
        )}
      </MeetingsCard>
    )
  }

  return (
    <div className="tu log-overview">
      <div className="lo-boxes">
        {isWeb ? phoneMeetings() : <section ref={meetingBox} className="tu-card" aria-label="Meetings">
          <div className="lo-line">
            <h3 className="tu-title">Meetings</h3>
            {sync.running && elsewhere && <span className="tu-muted tu-name">· {dayjs(`${sync.month}-01`).format('MMMM')}</span>}
            {sync.running && (
              <button type="button" className="tu-link tu-end" aria-label="Cancel meeting sync" onClick={props.onCancelSync}>
                Cancel
              </button>
            )}
          </div>
          <div className="lo-line">
            {sync.running && <i className="lo-spin" aria-hidden="true" />}
            <span role="status" className={`tu-name ${sync.running ? '' : failed ? 'tu-bad' : 'tu-muted'}`}>
              {sync.running ? syncStep(sync.phase, sync.duo, sync.sending) : failed ? 'Sync failed' : sync.at ? syncedLabel(sync.at, now) : 'Not synced'}
            </span>
            {!sync.running && <>{DOT}{syncAgain}</>}
          </div>
          <div className="lo-line">
            {next ?? (!sync.running && !sync.signIn && !failed && <button type="button" className="tu-link tu-num" onClick={props.onAccess}>Set up sign-in</button>)}
          </div>
        </section>}
        <section className="tu-card lo-missing" aria-label="Missing this month">
          {counter('Short days', 'tu-warn', props.short, 'Go to the next short day')}
          {counter('Unreported days', 'tu-bad', props.empty, 'Go to the next unreported day')}
          <div className="lo-line">
            {reports === 'loading' ? (
              <span role="status" className="tu-muted">Loading…</span>
            ) : reports !== 'ready' ? (
              <>
                <span role="status" className="tu-bad tu-name">{known ? 'Not up to date' : 'Could not load'}</span>
                {props.onReload && <>{DOT}<button type="button" className="tu-link tu-num" aria-label="Try again: load the reports" onClick={props.onReload}>Try again</button></>}
              </>
            ) : props.holidaysFailed && props.missingMinutes > 0 ? (
              <>
                <span role="status" className="tu-warn tu-name" title="Holidays could not be loaded, so one may look like a missing day">No holiday list</span>
                {DOT}
                <button type="button" className="tu-link tu-num" aria-label="Try again: load the holidays" onClick={props.onHolidays}>Try again</button>
              </>
            ) : props.missingMinutes > 0 ? (
              <button type="button" className="tu-link" title="Opens in Smart Log" disabled={busy} onClick={props.onFill}>
                Fill {clock(props.missingMinutes)}
              </button>
            ) : (
              <span className="tu-muted">Nothing missing</span>
            )}
          </div>
        </section>
      </div>
      {(problem || (sync.running && sync.duo === 'choose')) && (
        <section className={`tu-note lo-note${problem ? ' is-bad' : ''}`} aria-label="Meeting sync">
          {problem && (
            <div className="lo-problem" role="alert">
              <p title={sync.error ? readable(sync.error) : undefined}>
                {!sync.running && elsewhere && <>{dayjs(`${sync.month}-01`).format('MMMM')}: </>}
                {problem.text}
                {problem.access && (
                  <> <button type="button" className="tu-link" onClick={props.onAccess}>Open Settings</button></>
                )}
              </p>
              {!sync.running && (
                <button type="button" className="tu-icon" aria-label="Close this message" onClick={props.onCloseProblem}><IconX size={14} /></button>
              )}
            </div>
          )}
          {sync.running && sync.duo === 'choose' && <DuoChoice sending={sync.sending} onChoose={props.onDuo} />}
        </section>
      )}
      {!isWeb && open && names.length > 0 && !loading && (
        <MeetingList
          key={month}
          id={listId}
          known={known}
          rows={known ? rows : []}
          late={known ? late : []}
          empty={
            !known
              ? 'Your HRS reports are not loaded, so the reported meetings are not known.'
              : !meetings.length
                ? 'The filter hides all the meetings.'
                : finished
                  ? 'Everything is reported.'
                  : 'No meeting of this month is over yet.'
          }
          hidden={hidden}
          filterFirst={!meetings.length}
          list={props}
        />
      )}
    </div>
  )
}

function MeetingList<T extends CalendarMeeting>({ id, box, leaving, known, rows: all, late: allLate, empty, hidden, filterFirst, list }: {
  id: string
  box?: RefObject<HTMLElement>
  /** It is closed already and only fades. */
  leaving?: boolean
  /** Whether it is known which meetings are reported. */
  known: boolean
  rows: MeetingRow<T>[]
  late: T[]
  empty: string
  hidden: number
  filterFirst: boolean
  list: Props<T>
}) {
  // On a phone all the meetings of the chosen day come first, and below them the other days.
  const chosen = isWeb && list.selected.startsWith(list.month)
    ? list.meetings.filter(meeting => meeting.startTime.startsWith(list.selected)).sort((a, b) => a.startTime.localeCompare(b.startTime)) : null
  const rows = chosen ? all.filter(row => row.date !== list.selected) : all
  const late = chosen ? allLate.filter(meeting => !meeting.startTime.startsWith(list.selected)) : allLate
  const namesId = useId()
  const [filter, setFilter] = useState(filterFirst)
  const [allRows, setAllRows] = useState(false)
  const [allNames, setAllNames] = useState(false)
  // "Show all 9" would take the same line as the one meeting it hides.
  const shown = allRows || rows.length <= FIRST_MEETINGS + 1 ? rows : rows.slice(0, FIRST_MEETINGS)
  const lateShown = allRows || late.length <= FIRST_LATE + 1 ? late : late.slice(0, FIRST_LATE)
  const names = allNames || list.names.length <= FIRST_NAMES + 2 ? list.names : list.names.slice(0, FIRST_NAMES)
  const days = Array.from(new Set(shown.map(row => row.date)))
  let turns = chosen ? chosen.length + 1 : 0
  const turn = () => isWeb ? inTurn(turns++) : undefined
  return (
    <section id={id} ref={box} className={isWeb ? `lo-list${leaving ? ' is-leaving' : ''}` : 'tu-card lo-list'} aria-label="Meetings to report">
      {chosen && <ChosenMeetings key={list.selected} meetings={chosen} none={hidden ? 'None shown' : 'No meetings'} known={known} list={list} />}
      <div className="lo-head" style={turn()}>
        <button type="button" className="tu-link" aria-expanded={filter} aria-controls={filter ? namesId : undefined} onClick={() => glide(() => setFilter(!filter))}>
          Filter{hidden ? ` · ${hidden} hidden` : ''}
          <Chevron />
        </button>
        <button
          type="button"
          className="tu-link tu-end"
          title="Opens in Smart Log"
          disabled={!all.length || list.busy}
          onClick={list.onReportAll}
        >
          Report all
        </button>
      </div>
      {filter && (
        <div id={namesId} className="lo-filter" role="group" aria-label="Meeting names">
          <div className="lo-names">
            {names.map(name => (
              <label key={name.key}>
                <input type="checkbox" className="tu-check" checked={name.shown} onChange={event => list.onShowName(name.key, event.currentTarget.checked)} />
                <bdi className="tu-name" title={name.label}>{name.label}</bdi>
                <span className="tu-num tu-muted tu-end">{name.count}</span>
              </label>
            ))}
          </div>
          <div className="lo-head">
            <button type="button" className="tu-link" onClick={list.onShowAllNames}>Show all</button>
            <button type="button" className="tu-link" onClick={list.onHideAllNames}>Hide all</button>
            {names.length < list.names.length && (
              <button type="button" className="tu-link tu-end" onClick={() => glide(() => setAllNames(true))}>
                {list.names.length - names.length} more names
              </button>
            )}
          </div>
        </div>
      )}
      {rows.length ? (
        <ul>
          {days.map(date => {
            const label = dayjs(date).format('ddd D MMM')
            return (
              <li key={date} className="tu-item lo-day">
                <h4 className="tu-muted tu-num" style={turn()}>{label}</h4>
                <ul>
                  {shown.filter(row => row.date === date).map(row => (
                    <li key={row.key} className="tu-row" style={turn()}>
                      <span className="tu-num tu-muted">{row.from}–{row.to}</span>
                      <bdi className="tu-name" title={row.subject}>{row.subject}</bdi>
                      <button
                        type="button"
                        className="tu-link tu-end tu-num"
                        aria-label={`Log ${row.subject}, ${label} ${row.from}`}
                        disabled={list.busy}
                        onClick={() => list.onLog(row.meeting)}
                      >
                        Log
                      </button>
                    </li>
                  ))}
                </ul>
              </li>
            )
          })}
        </ul>
      ) : !late.length && empty && (
        <p className="tu-muted lo-empty">{empty}</p>
      )}
      {late.length > 0 && (
        <>
          <p className="tu-warn lo-empty">A report cannot go past midnight. Add {late.length > 1 ? 'these' : 'this one'} in Manual report:</p>
          <ul>
            {lateShown.map(meeting => {
              const [from, to] = timesOf(meeting), subject = subjectOf(meeting)
              return (
                <li key={meetingKey(meeting)} className="tu-item lo-day">
                  <h4 className="tu-muted tu-num">{dayjs(meeting.startTime.slice(0, 10)).format('ddd D MMM')}</h4>
                  <p className="tu-row">
                    <span className="tu-num tu-muted">{from}–{to}</span>
                    <bdi className="tu-name" title={subject}>{subject}</bdi>
                  </p>
                </li>
              )
            })}
          </ul>
        </>
      )}
      {shown.length + lateShown.length < rows.length + late.length && (
        <button type="button" className="tu-link" onClick={() => glide(() => setAllRows(true))}>Show all {rows.length + late.length}</button>
      )}
      {isWeb && list.sync.at && <p className="tu-small tu-muted lo-synced">{syncedLabel(list.sync.at, Date.now())}</p>}
    </section>
  )
}

/** The chosen day on a phone: its meetings in the order of the day, also those that need no report. */
function ChosenMeetings<T extends CalendarMeeting>({ meetings, none, known, list }: { meetings: T[]; none: string; known: boolean; list: Props<T> }) {
  const day = dayjs(list.selected).format('ddd D MMM')
  return (
    <div className="tu-item lo-day lo-chosen">
      <h4 className="tu-num" style={inTurn(0)}>{day}{!meetings.length && <span className="tu-muted">{none}</span>}</h4>
      <ul>
        {meetings.map((meeting, index) => {
          const key = meetingKey(meeting), subject = subjectOf(meeting), [from, to] = timesOf(meeting)
          return (
            <li key={key} className="tu-row" style={inTurn(index + 1)}>
              <span className="tu-num tu-muted">{allDay(meeting) ? 'All day' : `${from}–${to}`}</span>
              <bdi className="tu-name" title={subject}>{subject}</bdi>
              {allDay(meeting) || !known ? null
                : list.reported[key] ? <span className="tu-num tu-muted tu-end">Logged</span>
                : overnight(meeting) ? <span className="tu-num tu-muted tu-end">Past midnight</span>
                : <button type="button" className="tu-link tu-end tu-num" aria-label={`Log ${subject}, ${day} ${from}`} disabled={list.busy} onClick={() => list.onLog(meeting)}>Log</button>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Microsoft asks for a second approval. Without an answer the sync stops after two minutes. */
function DuoChoice({ sending, onChoose }: { sending: DuoMethod | null; onChoose(method: DuoMethod, passcode?: string): void }) {
  const [typing, setTyping] = useState(false)
  const [code, setCode] = useState('')
  const valid = /^\d{4,10}$/.test(code)
  const busy = sending !== null
  const send = () => {
    if (valid && !busy) onChoose('passcode', code)
  }
  if (typing) {
    return (
      <div className="lo-duo" role="group" aria-label="Enter Duo passcode">
        <label className="tu-field">
          <small>Duo passcode</small>
          <input
            autoFocus
            value={code}
            inputMode="numeric"
            autoComplete="one-time-code"
            aria-label="Duo passcode"
            disabled={busy}
            onChange={event => setCode(event.currentTarget.value.replace(/\D/g, '').slice(0, 10))}
            onKeyDown={event => {
              if (event.key === 'Enter') send()
            }}
          />
        </label>
        <button type="button" className="tu-btn" disabled={!valid || busy} onClick={send}>Verify</button>
        <button type="button" className="tu-link" disabled={busy} onClick={() => { setTyping(false); setCode('') }}>Back</button>
      </div>
    )
  }
  return (
    <>
      <p role="status">Microsoft needs a Duo approval. Choose how:</p>
      <div className="lo-duo" role="group" aria-label="Choose how to approve in Duo">
        <button type="button" className="tu-btn" disabled={busy} onClick={() => onChoose('push')}>Send Duo push</button>
        <button type="button" className="tu-btn" disabled={busy} onClick={() => onChoose('call')}>Make a call</button>
        <button type="button" className="tu-btn" disabled={busy} onClick={() => setTyping(true)}>Use Duo passcode</button>
      </div>
    </>
  )
}
