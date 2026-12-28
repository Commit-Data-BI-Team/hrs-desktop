import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import dayjs from 'dayjs'
import { keepMatters, mattersOnTop, type Matter, type UpdatePhase, type Waiting } from '../settingsMatters'
import { passing, plainAnswer } from '../settingsWords'
import { APP, isWeb, keepText } from '../shell'
import { glide, Slide } from './motion'
import { CalendarAccount, HrsAccount, JiraAccount, SlackAccount, TeamAccount, type CalendarSettings, type HrsSettings, type JiraSettings, type SlackSettings, type TeamSettings } from './SettingsAccounts'
import { AiRow, type LocalModel } from './SettingsAi'
import { keepFocus } from './focus'
import { Bar, Fact, Item, OpenRow, Press, Row, Said, SwitchRow, Trouble, useAsk, useFirst, type Ask, type SettingsRow } from './SettingsParts'
import { WebCalendar, WebHrs } from './SettingsWeb'
import './Settings.css'

// The Settings screen. On top stands what needs the user, each matter with the one press that solves it. Below it are the
// five accounts, and last the app itself. In the usual state everything is closed and there is nothing to do.

export type { SettingsRow }
export type UpdateSettings = {
  state: UpdatePhase
  message?: string
  version?: string | null
  /** Of this app. */
  current: string
  date?: string
  news: string[]
  percent?: number
  /** Only the full installer can bring it. */
  manual: boolean
  /** A press for the update is on its way. */
  busy: boolean
  run: (action: 'check' | 'download' | 'install' | 'manual-install') => void
}
export type Theme<T extends string> = { value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }
type Projects = {
  /** Hidden from the project list, by name. */
  hidden: string[]
  /** Whose project it is, when that is clear. */
  customerOf: (project: string) => string | null
  onShow: (project: string) => void
  onShowAll: () => void
}

type Props<T extends string> = {
  /** YYYY-MM-DD */
  today: string
  /** The saved settings. macOS holds them back while it asks for the Keychain, and what is not read yet cannot be changed. */
  saved: { state: 'read' | 'waiting' | 'failed'; onRead: () => void }
  /** Whose hours wait. Those of somebody else are not solved when they are gone. */
  owner: string
  /** The row that a press on another screen leads to. */
  target: SettingsRow | null
  onArrived: () => void
  hrs: HrsSettings
  team: TeamSettings & { foreign: boolean }
  calendar: CalendarSettings & { /** Of the last sync. */ error: string | null; renewed: boolean }
  jira: JiraSettings & { refused: boolean }
  slack: SlackSettings
  waiting: Waiting[]
  onSend: (item: Waiting) => Promise<unknown>
  /** Jira stays as it is, and the row is settled. */
  onLeave: (item: Waiting) => Promise<unknown>
  update: UpdateSettings
  theme: Theme<T>
  reminder: { on: boolean; onChange: (on: boolean) => void }
  ai: LocalModel
  projects: Projects
}

const ACCOUNTS = ['hrs', 'team', 'calendar', 'jira', 'slack'] as const
type Account = (typeof ACCOUNTS)[number]
const FIRST_WAITING = 4
const FIRST_PROJECTS = 8

export function Settings<T extends string>(props: Props<T>) {
  const { today, saved, owner, target, hrs, team, calendar, jira, slack, waiting, update, projects } = props
  const unread = saved.state === 'read' ? '' : saved.state === 'failed' ? 'Not read' : 'Checking…'
  const root = useRef<HTMLDivElement>(null)
  const ask = useAsk()
  /** The phone signs in to the calendar like the desktop app, when the computer that serves it can read one. */
  const calendarHere = !isWeb || window.hrsWeb?.calendar === 'sync'
  const found = mattersOnTop({
    today, waiting, jira, update,
    calendar: calendarHere ? { connected: Boolean(calendar.user && calendar.saved), error: calendar.error, renewed: calendar.renewed } : { connected: true, error: null, renewed: false },
    team: { connected: Boolean(team.email), numbered: Boolean(team.number), foreign: team.foreign, unread: team.unread }
  })
  const [row, setRow] = useState<SettingsRow | null>(null)
  // An account that was opened in the list stays there, whatever happens to it.
  const [opened, setOpened] = useState<readonly string[]>([])
  const [kept, setKept] = useState<{ owner: string; list: Matter[] }>({ owner, list: [] })
  const before = kept.owner === owner ? kept.list : kept.list.filter(matter => !matter.waiting)
  const matters = keepMatters(before, found.filter(matter => !opened.includes(matter.id) || before.some(old => old.id === matter.id)))
  if (matters !== kept.list || kept.owner !== owner) setKept({ owner, list: matters })
  useEffect(() => {
    // Closing the window is leaving Settings: what was solved is not there when it opens again.
    const leave = () => { if (document.visibilityState === 'hidden') setKept(now => ({ ...now, list: [] })) }
    document.addEventListener('visibilitychange', leave)
    return () => document.removeEventListener('visibilitychange', leave)
  }, [])

  const open = (id: SettingsRow) => {
    if (!matters.some(matter => matter.id === id)) setOpened(list => (list.includes(id) ? list : [...list, id]))
    setRow(id)
  }
  const focusRow = (id: SettingsRow) => {
    const item = root.current?.querySelector<HTMLElement>(`[data-row='${id}']`)
    const fields = [...item?.querySelectorAll<HTMLInputElement>('.tu-inside input:not([type=checkbox], [aria-haspopup], :disabled)') ?? []]
    // The phone knows the Microsoft user name from HRS Desktop, so there it is the password that is missing.
    const field = fields.find(one => isWeb && !one.value) ?? fields[0]
    item?.scrollIntoView({ block: 'nearest' })
    ;(field ?? item?.querySelector('button'))?.focus({ preventScroll: true })
  }
  const openAndFocus = (id: SettingsRow) => {
    glide(() => open(id))
    focusRow(id)
  }
  // A press on another screen leads here: its row is open, and the focus is in its first field.
  const [goal, setGoal] = useState<SettingsRow | null>(null)
  useLayoutEffect(() => {
    if (!target) return
    // A new password or token can be typed below the closed row, so there is nothing to open.
    const why = found.find(matter => matter.id === target)?.why
    if (why !== 'password' && !(why === 'token' && jira.draft.email.trim())) open(target)
    setGoal(target)
    props.onArrived()
  }, [target])
  useEffect(() => {
    if (!goal) return
    focusRow(goal)
    setGoal(null)
  }, [goal])

  const matterOf = (id: string) => matters.find(matter => matter.id === id) ?? found.find(matter => matter.id === id)
  const first = matters.find(matter => !matter.done && matter.why !== 'number' && matter.waiting?.kind !== 'month')?.id
  const need = (id: Account) => ({ matter: matterOf(id), first: first === id })
  const accounts: Record<Account, ReactNode> = {
    hrs: isWeb ? <WebHrs key="hrs" /> : <HrsAccount key="hrs" hrs={hrs} unread={Boolean(unread)} />,
    team: <TeamAccount key="team" team={team} ask={ask} today={today} {...need('team')} onOpen={() => openAndFocus('team')} />,
    calendar: calendarHere ? <CalendarAccount key="calendar" calendar={calendar} unread={unread} {...need('calendar')} onOpen={() => openAndFocus('calendar')} /> : <WebCalendar key="calendar" />,
    jira: <JiraAccount key="jira" jira={jira} {...need('jira')} onOpen={() => openAndFocus('jira')} />,
    slack: <SlackAccount key="slack" slack={slack} />
  }
  const others = ACCOUNTS.filter(id => !matters.some(matter => matter.id === id))
  const states: Record<Account, { known: boolean; on: boolean }> = {
    hrs: { known: true, on: true },
    team: { known: team.known, on: Boolean(team.email) },
    calendar: { known: !calendarHere || calendar.ready, on: calendarHere ? Boolean(calendar.user && calendar.saved) : Boolean(window.hrsWeb?.calendar) },
    jira: { known: jira.known, on: jira.connected },
    slack: { known: slack.known, on: slack.connected }
  }
  const on = others.filter(id => states[id].on && !found.some(matter => matter.id === id)).length

  // Whoever fetches a token on a phone may find the page loaded anew. It opens where it was, with the e-mail; a password or a token is never put aside.
  const connecting = useRef<() => string>(() => '')
  connecting.current = () => (row && row !== 'projects' && (row === 'ai' || !states[row].on) ? JSON.stringify([row, team.draft.email, jira.draft.email]) : '')
  useEffect(() => keepText('settings', () => connecting.current(), kept => {
    const [account, teamEmail, jiraEmail] = JSON.parse(kept)
    open(account); team.onEmail(teamEmail); jira.onEmail(jiraEmail)
  }), [])

  const days = matters.filter(matter => matter.waiting)
  const { shown, more } = useFirst(days, FIRST_WAITING, 'days')

  // Answers arrive a while after their press. What stands below them slides to its new place.
  const layout = JSON.stringify([
    matters.map(matter => [matter.id, matter.done, matter.why]), ask.last, team.email, team.number, team.error, team.message, hrs.user, hrs.temporary,
    calendar.user, calendar.temporary, jira.connected, jira.error, jira.problem, slack.connected, slack.error, slack.pairs.length, update.state
  ])
  return (
    <OpenRow.Provider value={{ row, toggle: id => (row === id ? setRow(null) : open(id)) }}>
      <Slide when={layout}>
        <div className="tu set" ref={root}>
          {saved.state === 'waiting' && <div className="tu-note" role="status">Your settings are still being read.{isWeb ? '' : ' If your Mac asks for the Keychain, allow it.'}</div>}
          {saved.state === 'failed' && (
            <div className="tu-note is-bad" role="alert">
              Your settings could not be read, so changes are not saved. <button type="button" className="tu-link" onClick={saved.onRead}>Try again</button>
            </div>
          )}
          {matters.length > 0 && (
            <section className="tu-card" aria-label="What needs you">
              {matters.map(matter =>
                matter.id === 'update' ? (
                  <UpdateRow key="update" matter={matter} first={first === 'update'} update={update} />
                ) : !matter.waiting ? (
                  accounts[matter.id as Account]
                ) : shown.includes(matter) ? (
                  <WaitingRow key={matter.id} matter={matter} first={first === matter.id} ask={ask}
                    copied={Boolean(team.email) && !waiting.some(other => other.kind === 'copy' && other.date === matter.waiting?.date)} busy={team.busy} error={team.error} onSend={props.onSend} onLeave={props.onLeave} />
                ) : matter === days[shown.length] ? (
                  <Item key="more"><div className="set-row"><span className="set-name" />{more}</div></Item>
                ) : null
              )}
            </section>
          )}
          {others.length > 0 && (
            <section className="tu-card" aria-label={others.length < ACCOUNTS.length ? 'Other connections' : 'Connections'}>
              <Item>
                <div className="set-row">
                  <h3 className="tu-title">{others.length < ACCOUNTS.length ? 'Other connections' : 'Connections'}</h3>
                  {others.every(id => states[id].known) && (
                    <span className="tu-muted">{on === others.length ? 'All connected' : `${on} of ${others.length} connected`}</span>
                  )}
                </div>
              </Item>
              {others.map(id => accounts[id])}
            </section>
          )}
          <section className="tu-card" aria-label={APP}>
            <Item>
              <div className="set-row">
                <h3 className="tu-title">{APP}</h3>
                <Version update={update} above={matters.some(matter => matter.id === 'update')} />
              </div>
            </Item>
            <ThemeRow {...props.theme} />
            {!isWeb && <SwitchRow name="Reminder" fact={unread || 'Missing hours on workdays'} checked={props.reminder.on} disabled={Boolean(unread)} onChange={props.reminder.onChange} />}
            <AiRow {...props.ai} team={team.manager} />
            <ProjectsRow {...projects} unread={unread} />
          </section>
        </div>
      </Slide>
    </OpenRow.Provider>
  )
}

type Words = { press: string; wait: string; /** `copied`: the team data has the day as well. */ solved: (item: Waiting, copied: boolean) => string; said: string; /** Who answers first. */ service: string }
const WORDS: Record<Waiting['kind'], Words | null> = {
  check: { press: 'Check', wait: 'Checking…', solved: (_, copied) => copied ? 'The same in HRS and team data' : 'You can change this day again', said: 'Checked', service: 'HRS' },
  copy: { press: 'Send again', wait: 'Sending…', solved: () => 'In the team data', said: 'Copied', service: 'the team data' },
  edit: { press: 'Send again', wait: 'Sending…', solved: item => `${item.issue} changed in Jira`, said: 'Sent', service: 'Jira' },
  deletion: { press: 'Check', wait: 'Checking…', solved: (_, copied) => copied ? 'Deleted everywhere' : 'Deleted in HRS', said: 'Checked', service: 'HRS' },
  month: null
}
type WaitingProps = { matter: Matter; first: boolean; copied: boolean; ask: Ask; busy: boolean; error: string | null } & Pick<Props<string>, 'onSend' | 'onLeave'>
function WaitingRow({ matter, first, copied, ask, busy, error, onSend, onLeave }: WaitingProps) {
  const item = matter.waiting as Waiting
  const words = WORDS[item.kind]
  const running = ask.busy === matter.id, done = Boolean(matter.done) && !running
  // What went wrong stays below its row when another row is pressed. Solved in another way, it is not wrong any more.
  const [wrong, setWrong] = useState('')
  useEffect(() => { if (matter.done) setWrong('') }, [matter.done])
  useEffect(() => { if (ask.last === matter.id) setWrong(error ?? '') }, [ask.last, error])
  // The user let Jira be: its account can be another one now, or the report is gone from HRS.
  const [left, setLeft] = useState(false)
  const mayLeave = !done && (item.kind === 'edit' || /^Deleted in HRS\. Jira/.test(wrong)) && !passing(wrong)
  const press = (action: typeof onSend, leave: boolean) => { setLeft(leave); void ask.press(matter.id, () => action(item)) }
  // A change is also given up when a later one took its place, and a deletion when its report is still there.
  const givenUp = done && (item.kind === 'edit' || item.kind === 'deletion') && (left || Boolean(wrong))
  const fact = !done ? matter.text : !givenUp ? words?.solved(item, copied)
    : item.kind === 'edit' ? left ? 'Jira stays as it is' : `${item.issue} was not changed in Jira`
      : left || /^A worklog on/.test(wrong) ? 'Deleted in HRS' : 'Deletion not finished'
  return (
    <Item>
      <div className="set-row">
        <span className="set-name">{matter.name}</span>
        <Fact tone={done && !(givenUp && wrong) ? undefined : matter.tone} title={fact}>{fact}</Fact>
        {words && !givenUp && (done ? <Said>{words.said}</Said> : (
          <Press look={first ? 'go' : 'btn'} word={words.press} wait={words.wait} about={`${matter.name}, ${matter.text}`} busy={running} disabled={busy || Boolean(ask.busy)}
            onPress={() => press(onSend, false)} />
        ))}
      </div>
      {!words && <div className="tu-inside"><p className="tu-muted">Choose this month in Team data below and copy it.</p></div>}
      {words && wrong && <div className="tu-inside"><Trouble error={wrong} service={done && item.kind === 'check' ? 'the team data' : words.service} running={running}>
        {mayLeave && <Press look="link" word="Leave Jira as it is" about={`${matter.name}, ${matter.text}`} disabled={busy || Boolean(ask.busy)} onPress={() => press(onLeave, true)} />}
      </Trouble></div>}
    </Item>
  )
}

const releaseDay = (date?: string) => {
  const day = dayjs(date)
  return date && day.isValid() ? day.format(day.isSame(dayjs(), 'year') ? 'ddd D MMM' : 'D MMM YYYY') : ''
}
/** An update, from the first word about it to the restart. */
function UpdateRow({ matter, first, update }: { matter: Matter; first: boolean; update: UpdateSettings }) {
  const { state, version, news, percent, manual, busy, run } = update
  const day = releaseDay(update.date)
  const loading = state === 'downloading' && !manual
  const press = (word: string, wait: string, action: Parameters<typeof run>[0], running = busy) => (
    <Press key={action} look={first ? 'go' : 'btn'} word={word} wait={wait} about="update" busy={running} onPress={() => run(action)} />
  )
  let fact = <Fact tone={null}>{version || 'A new version'}{day && <b>{day}</b>}</Fact>
  let end: ReactNode, reason = ''
  if (manual) end = press('Open download', 'Opening…', 'manual-install')
  else if (state === 'available') end = press('Download', 'Starting…', 'download')
  else if (state === 'ready') end = press('Restart and install', 'Restarting…', 'install')
  else if (loading) end = <span className="tu-muted">Downloading{percent == null ? '…' : `, ${Math.round(percent)}%`}</span>
  else if (state === 'idle') {
    // It was found, then asked for again, and it is not offered any more.
    fact = <Fact>{update.current}</Fact>
    end = <Said>Up to date</Said>
  } else {
    const checking = state === 'checking'
    fact = checking ? <Fact>{version || update.current}</Fact> : <Fact tone="bad">{matter.done ? 'Could not check' : matter.text}</Fact>
    end = press('Try again', 'Checking…', 'check', busy || checking)
    reason = plainAnswer(update.message, 'the download page')
  }
  return (
    <Item>
      <div className="set-row"><span className="set-name">Update</span>{fact}{end}</div>
      {(loading || manual || reason || news.length > 0) && (
        <div className="tu-inside">
          {loading && <Bar label="Update download" percent={percent ?? 0} />}
          {manual && <p>This Mac needs the full installer. Download it, then replace HRS Desktop in Applications.</p>}
          {reason && <p className="tu-muted" title={update.message}>{reason}</p>}
          {news.length > 0 && <ul className="set-news" aria-label="What is new">{news.map((line, index) => <li key={index}><bdi>{line}</bdi></li>)}</ul>}
        </div>
      )}
    </Item>
  )
}

/** The version of this app, and whether there is a newer one. */
function Version({ update, above }: { update: UpdateSettings; above: boolean }) {
  const { state, current, busy } = update
  // A page is the newest one each time it is opened.
  if (above || isWeb) return <span className="tu-muted">{current}</span>
  if (state === 'disabled') return <span className="tu-muted">{current}, no automatic updates</span>
  const failed = state === 'error', checking = busy || state === 'checking'
  const known = failed ? ', could not check' : state === 'idle' && /up to date|latest/i.test(update.message ?? '') ? ', up to date' : ''
  return (
    <span className="set-version">
      <span className="tu-muted" role="status" title={failed ? update.message : undefined}>{current}{!checking && known} ·</span>
      <Press look="link" word={failed ? 'Try again' : 'Check now'} wait="Checking…" about="updates" busy={checking} onPress={() => update.run('check')} />
    </span>
  )
}

/** The window in the colours of a theme. The picture keeps its own colours whatever theme is on. */
const Picture = ({ name }: { name: string }) => (
  <svg className={`set-picture is-${name}`} viewBox="0 0 70 46" preserveAspectRatio="none" aria-hidden="true">
    <rect className="is-ground" width="70" height="46" />
    <rect className="is-title" x="26" y="5" width="18" height="2.5" rx="1.25" />
    <rect className="is-group" x="6" y="12" width="58" height="28" rx="4" />
    {Array.from({ length: 15 }, (_, day) => (
      <rect key={day} className={day === 12 ? 'is-chosen' : 'is-day'} x={11 + (day % 5) * 10} y={16.5 + Math.floor(day / 5) * 7} width="8" height="5" rx="1.5" />
    ))}
  </svg>
)
function ThemeRow<T extends string>({ value, options, onChange }: Theme<T>) {
  return (
    <Item>
      <div className="set-row is-theme">
        <span className="set-name">Theme</span>
        <div className="set-themes" role="radiogroup" aria-label="Theme">
          {options.map(option => (
            <label key={option.value} className="set-theme">
              <input type="radio" name="set-theme" value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
              <Picture name={option.value} />
              <span className="tu-small">{option.label}</span>
            </label>
          ))}
        </div>
      </div>
    </Item>
  )
}

/** The projects that are not in the project list. */
function ProjectsRow({ hidden, unread, customerOf, onShow, onShowAll }: Projects & { unread: string }) {
  const { shown, more } = useFirst(hidden, FIRST_PROJECTS, 'hidden projects')
  // The last hidden project came back, and the row that opened became one plain line. The focus goes on from there.
  const none = !hidden.length
  const had = useRef(false)
  const plain = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (none && had.current) keepFocus(plain.current?.closest<HTMLElement>('.tu-item'))
    had.current = !none
  }, [none])
  if (none) {
    return <Item><div className="set-row"><span ref={plain} className="set-name">Projects</span><Fact>{unread || 'None hidden'}</Fact></div></Item>
  }
  return (
    <Row id="projects" name="Projects" fact={<Fact>{hidden.length} hidden</Fact>}>
      <div className="set-part">
        <ul className="set-part">
          {shown.map(project => {
            const customer = customerOf(project)
            return (
              <li key={project} className="set-line">
                <span className="set-names" title={customer ? `${customer} / ${project}` : project}>
                  {customer && <><bdi>{customer}</bdi><span className="tu-muted"> / </span></>}<bdi>{project}</bdi>
                </span>
                <Press look="link" word="Show" about={project} onPress={() => glide(() => onShow(project))} />
              </li>
            )
          })}
        </ul>
        {more}
      </div>
      <div className="set-part">
        {/* "Show all 25" above it opens the list. */}
        <div className="set-foot"><Press look="link" word="Unhide all" about="hidden projects" onPress={() => glide(onShowAll)} /></div>
      </div>
    </Row>
  )
}
