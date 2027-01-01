import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Select } from '@mantine/core'
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react'
import dayjs from 'dayjs'
import { dayName, type Matter } from '../settingsMatters'
import { jiraAway, plainAnswer, waitsForLink } from '../settingsWords'
import { isWeb } from '../shell'
import { glide } from './motion'
import { nameRows, pickField } from './PickField'
import { Fact, Field, Link, Press, Row, Said, Trouble, useAsk, useFirst, useSteady, Wrong, type Ask } from './SettingsParts'

// The five accounts of the Settings screen. A row says who is connected; opened, it holds everything about the account.
// When the account has a problem, the row says that instead, and what solves it stands directly below.

/** A matter of an account, and whether its press is the one that matters most on the screen. */
type Need = { matter?: Matter; first: boolean }
const need = (matter?: Matter) => (matter && !matter.done ? matter.why : undefined)
const look = (first: boolean) => (first ? 'go' : 'btn')

const submit = (action: () => unknown) => (event: FormEvent) => {
  event.preventDefault()
  void action()
}

/** The fact of an account: its problem, who is connected, or what it is good for. */
const Who = ({ matter, known = true, unread = 'Checking…', who, use }: { matter?: Matter; known?: boolean; unread?: string; who: string | null; use: string }) =>
  need(matter) ? <Fact tone={matter?.tone} title={matter?.text}>{matter?.text}</Fact> : <Fact title={who ?? undefined}>{who ? <bdi>{who}</bdi> : known ? use : unread}</Fact>

const UntilQuit = () => <span className="set-state tu-warn">Kept until you quit</span>
const NoKeychain = () => (
  <div className="tu-note is-warn">
    The system keychain is not available, so this password is kept only until you quit. Check the keychain, then save the password again.
  </div>
)

export type HrsSettings = {
  /** The saved sign-in. */
  user: string | null
  saved: boolean
  /** Only until the app quits, because there is no keychain. */
  temporary: boolean
  draft: { user: string; password: string }
  onUser: (user: string) => void
  onPassword: (password: string) => void
  automatic: boolean
  onAutomatic: (on: boolean) => void
  error: string | null
  onSave: () => Promise<void>
  /** What is still saved after all, or null. */
  onRemove: () => Promise<string | null>
}
export function HrsAccount({ hrs, unread }: { hrs: HrsSettings; unread: boolean }) {
  const ask = useAsk()
  const [left, setLeft] = useState<string | null>(null)
  const { user, password } = hrs.draft
  const untilQuit = hrs.saved && hrs.temporary
  return (
    <Row id="hrs" name="HRS" fact={<Who who={hrs.user} use="Signed in" />} end={untilQuit && <UntilQuit />}>
      <form className="set-part" onSubmit={submit(() => user && password && ask.press('save', hrs.onSave))}>
        <Field label="HRS user name" value={user} onChange={hrs.onUser} />
        <Field label="Password" secret saved={hrs.saved && user === hrs.user} value={password} onChange={hrs.onPassword} />
        <label className="set-line">
          <span>Sign in automatically</span>
          <input type="checkbox" role="switch" className="tu-switch" checked={hrs.automatic} disabled={unread} onChange={event => hrs.onAutomatic(event.currentTarget.checked)} />
        </label>
        {hrs.automatic && !hrs.saved && <p className="tu-muted">Save a password first.</p>}
        {untilQuit && <NoKeychain />}
        {/* The typed password is gone when it was saved. */}
        <Trouble error={ask.last === 'remove' ? left : ask.last === 'save' && password ? hrs.error : null} service="HRS" running={Boolean(ask.busy)} />
        <div className="set-foot">
          <Press submit look="go" word="Save" wait="Saving…" busy={ask.busy === 'save'} disabled={!user || !password} />
          {(hrs.user || hrs.saved) && (
            <Press look="quiet" word="Remove saved sign-in" wait="Removing…" busy={ask.busy === 'remove'} onPress={() => void ask.press('remove', async () => setLeft(await hrs.onRemove()))} />
          )}
          {ask.last === 'save' && !password && <Said>Saved</Said>}
        </div>
      </form>
    </Row>
  )
}

export type TeamSettings = {
  /** Whether it was asked who is signed in. */
  known: boolean
  /** The last question had no answer. */
  unread: boolean
  email: string | null
  manager: boolean
  /** The HRS employee number, when there is a valid one. */
  number: number | null
  draft: { email: string; password: string }
  onEmail: (email: string) => void
  onPassword: (password: string) => void
  message: string | null
  error: string | null
  /** Something is asked or sent, here or on another screen. */
  busy: boolean
  /** The day that is chosen on Log, and the month the screens show. */
  day: Date
  month: Date
  onMonth: (step: 1 | -1) => void
  onSignIn: () => Promise<void>
  onSignUp: () => Promise<void>
  onSendLink: () => Promise<void>
  onSignOut: () => Promise<void>
  onRefresh: () => Promise<void>
  /** HRS did not say that this account is of the same person, so the person says it. */
  unconfirmed: boolean
  onConfirm: () => Promise<void>
  onCopy: (date: Date, wholeMonth: boolean) => Promise<{ synced: number; error: string | null }>
}
const SERVICE = 'Supabase'
const NOT_LINKED = 'Your hours are not copied until an administrator links your account.'
/** Every press for Supabase answers in one place. */
export function TeamAccount({ team, matter, first, ask, today, onOpen }: Need & { team: TeamSettings; ask: Ask; today: string; onOpen: () => void }) {
  const why = need(matter)
  const { email, password } = team.draft
  const busy = team.busy || Boolean(ask.busy)
  const running = Boolean(ask.busy), refused = waitsForLink(team.error)
  const link = useSteady(refused ? team.error : waitsForLink(team.message) ? team.message : null, running)
  /** The error of the last press stands where it was made. One from before Settings was opened has no press. */
  const trouble = (...places: string[]) => <Trouble error={!refused && places.includes(ask.last) ? team.error : null} service={SERVICE} running={running} />
  const refresh = (word: string, wait: string, kind: 'link' | 'go' | 'btn' = 'link') => (
    <Press look={kind} word={word} wait={wait} about="Supabase" busy={ask.busy === 'team refresh'} disabled={busy}
      onPress={() => void ask.press('team refresh', team.onRefresh)} />
  )
  const role = `${team.manager ? 'Manager, employee' : 'Employee'} number ${team.number}`

  const below = why === 'number' ? (
    <div className="set-line is-tall"><p className="tu-muted">{NOT_LINKED}</p>{refresh('Refresh', 'Refreshing…')}</div>
  ) : why === 'unread' ? (
    <div className="set-line is-tall">
      <p className="tu-muted" role="status">{plainAnswer(team.error, SERVICE) || 'Supabase did not answer.'} Your hours are copied later.</p>
      {refresh('Try again', 'Trying…', look(first))}
    </div>
  ) : why === 'foreign' ? (
    <div className="set-line is-tall">
      <p className="tu-muted">Somebody else is signed in to HRS. Sign in here as the same person.</p>
      <Press look={look(first)} word="Sign in" about="Supabase" onPress={onOpen} />
    </div>
  ) : why === 'same' ? (
    <>
      <div className="set-line is-tall">
        <p className="tu-muted"><bdi>{team.email}</bdi>, employee {team.number}</p>
        <Press look={look(first)} word="Yes, it is mine" wait="Confirming…" about="Supabase" busy={ask.busy === 'team same'} disabled={busy}
          onPress={() => void ask.press('team same', team.onConfirm)} />
      </div>
      {trouble('team same')}
    </>
  ) : matter?.done && team.email ? (
    <p className="tu-muted">{role}</p>
  ) : null

  return (
    <Row id="team" name="Supabase" below={below} connect={team.known && !team.email && !why}
      fact={<Who matter={matter} known={team.known} who={team.email} use="Shared projects" />}
      end={matter?.done && team.email && <Said>Connected</Said>}>
      {/* Without an answer nobody has to sign in again. */}
      {team.email || why === 'unread' ? (
        <>
          <div className="set-part">
            {why && team.number && <p><bdi>{team.email}</bdi></p>}
            <div className="set-line"><span className="tu-name" role="status">{team.number ? role : <bdi>{team.email}</bdi>}</span>{refresh('Refresh', 'Refreshing…')}</div>
            {!team.number && !team.unread && <p className="tu-muted">{NOT_LINKED}</p>}
            {trouble('', 'team refresh')}
          </div>
          {team.number && <CopyAgain team={team} ask={ask} busy={busy} today={today} trouble={trouble} />}
          <div className="set-part">
            {trouble('team out')}
            <div className="set-foot">
              <Press look="quiet" word="Sign out" wait="Signing out…" about="Supabase" busy={ask.busy === 'team out'} disabled={busy}
                onPress={() => void ask.press('team out', team.onSignOut)} />
            </div>
          </div>
        </>
      ) : (
        <form className="set-part" onSubmit={submit(() => email.trim() && password && !busy && ask.press('team in', team.onSignIn))}>
          <Field label="Supabase e-mail" inputMode="email" autoComplete="username" value={email} onChange={team.onEmail} />
          <Field label="Password" secret autoComplete="current-password" value={password} onChange={team.onPassword} />
          {link && (
            <div className="tu-note" role="status">
              {link}{' '}
              <Press look="link" word="Send it again" wait="Sending…" busy={ask.busy === 'team link'} disabled={busy || !email.trim()}
                onPress={() => void ask.press('team link', team.onSendLink)} />
            </div>
          )}
          {trouble('', 'team refresh', 'team in', 'team up', 'team link', 'team out')}
          <div className="set-foot">
            <Press submit look="go" word="Sign in" wait="Signing in…" busy={ask.busy === 'team in'} disabled={busy || !email.trim() || !password} />
            <Press look="btn" word="Create account" wait="Creating…" busy={ask.busy === 'team up'} disabled={busy || !email.trim() || !password}
              onPress={() => void ask.press('team up', team.onSignUp)} />
          </div>
        </form>
      )}
    </Row>
  )
}

/** One day or a whole month, written again from HRS. The month asks before it starts. */
type CopyProps = { team: TeamSettings; ask: Ask; busy: boolean; today: string; trouble: (...places: string[]) => ReactNode }
function CopyAgain({ team, ask, busy, today, trouble }: CopyProps) {
  const [copied, setCopied] = useState<{ what: string; reports: number } | null>(null)
  const [asking, setAsking] = useState(false)
  const question = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLDivElement>(null)
  const day = dayName(dayjs(team.day).format('YYYY-MM-DD'), today)
  const month = dayjs(team.month).format('MMMM YYYY')
  const copy = async (what: string, wholeMonth: boolean) => {
    setCopied(null)
    const answer = await ask.press(wholeMonth ? 'team month' : 'team day', () => team.onCopy(wholeMonth ? team.month : team.day, wholeMonth))
    if (!answer.error) setCopied({ what, reports: answer.synced })
  }
  const said = (what: string) => copied?.what === what && (
    <span className={copied.reports ? 'tu-ok' : 'tu-muted'} role="status">
      {copied.reports ? `${copied.reports} ${copied.reports === 1 ? 'report' : 'reports'} copied` : 'No reports to copy'}
    </span>
  )
  /** The focus goes with the question, and back to the word that asked it. */
  const turn = (open: boolean) => {
    glide(() => setAsking(open))
    if (open) question.current?.focus()
    else line.current?.querySelector<HTMLElement>('.tu-link')?.focus()
  }
  return (
    <div className="set-part">
      <h4>Copy hours changed in HRS</h4>
      <div className="set-line">
        <span className="set-what">{day}{said(day) || <span className="tu-muted">chosen on Log</span>}</span>
        <Press look="link" word="Copy" wait="Copying…" about={day} busy={ask.busy === 'team day'} disabled={busy} onPress={() => void copy(day, false)} />
      </div>
      {trouble('team day')}
      {asking ? (
        <div ref={question} className="set-part set-ask" role="group" aria-label={`Copy all of ${month} again?`} tabIndex={-1}
          onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); turn(false) } }}>
          <div>
            <p>Copy all of {month} again?</p>
            <p className="tu-muted">If old employee numbers are still under review, cancel and copy only the day.</p>
          </div>
          <div className="set-foot">
            <Press look="go" word={`Copy ${dayjs(team.month).format('MMMM')}`} disabled={busy} onPress={() => { turn(false); void copy(month, true) }} />
            <Press look="quiet" word="Cancel" onPress={() => turn(false)} />
          </div>
        </div>
      ) : (
        <div className="set-line" ref={line}>
          <span className="set-what">
            <span className="set-month" role="group" aria-label="Month to copy">
              <button type="button" className="tu-icon" aria-label="Earlier month" disabled={busy} onClick={() => team.onMonth(-1)}><IconChevronLeft size={14} stroke={1.8} /></button>
              <span aria-live="polite">{month}</span>
              <button type="button" className="tu-icon" aria-label="Later month" disabled={busy} onClick={() => team.onMonth(1)}><IconChevronRight size={14} stroke={1.8} /></button>
            </span>
            {said(month)}
          </span>
          <Press look="link" word="Copy…" wait="Copying…" about={month} busy={ask.busy === 'team month'} disabled={busy} onPress={() => turn(true)} />
        </div>
      )}
      {trouble('team month')}
    </div>
  )
}

export type CalendarSettings = {
  /** The saved sign-in was read. Nothing can be saved before. */
  ready: boolean
  user: string
  saved: boolean
  temporary: boolean
  /** The user name that was typed and not saved yet. A password never waits outside of its field. */
  draft: string | null
  onDraft: (user: string | null) => void
  /** Saves another sign-in, or removes it with two empty strings. It throws when that did not work. */
  onSave: (user: string, password: string) => Promise<void>
}
const CHECKED = 'Checked at the next sync'
export function CalendarAccount({ calendar, matter, first, unread, onOpen }: Need & { calendar: CalendarSettings; unread: string; onOpen: () => void }) {
  const ask = useAsk()
  const { draft, onDraft: setDraft } = calendar
  const [password, setPassword] = useState('')
  const [failed, setFailed] = useState(false)
  const connected = Boolean(calendar.user && calendar.saved)
  const why = need(matter)
  const user = draft ?? calendar.user
  const free = calendar.ready && !ask.busy
  const untilQuit = connected && calendar.temporary
  const save = async (place: string, name: string, secret: string) => {
    if (!free) return
    await ask.press(place, () => calendar.onSave(name, secret)).then(() => { setDraft(null); setPassword(''); setFailed(false) }, () => setFailed(true))
  }
  const saving = submit(() => user.trim() && password && save('save', user.trim(), password))
  const trouble = failed && (
    <Wrong running={Boolean(ask.busy)}>{connected ? 'Could not save this. The sign-in that was saved before is still there.' : 'Could not save this. Try again.'}</Wrong>
  )
  const typed = draft !== null || Boolean(password)
  const answer = ask.last === 'save' && !failed && !typed
  const below = why === 'user' ? (
    <div className="set-line is-tall">
      <p className="tu-muted">Microsoft does not know <bdi>{calendar.user}</bdi>.</p>
      <Press look={look(first)} word="Correct it" about="Microsoft user name" onPress={onOpen} />
    </div>
  ) : why === 'password' || (matter?.done && matter.why === 'password' && connected) ? (
    <>
      <form className="set-quick" onSubmit={saving}>
        {why ? (
          <Field label="New password" secret maxLength={300} autoComplete="current-password" disabled={!free} value={password} onChange={setPassword} />
        ) : (
          <Field label="New password" value="" hint={CHECKED} disabled onChange={() => undefined} />
        )}
        {why ? <Press submit look={look(first)} word="Save" wait="Saving…" about="calendar password" busy={ask.busy === 'save'} disabled={!free || !password} /> : <Said>Saved</Said>}
      </form>
      {trouble}
    </>
  ) : null

  return (
    <Row id="calendar" name="Calendar" below={below} connect={calendar.ready && !connected && !why}
      fact={<Who matter={matter} known={calendar.ready} unread={unread} who={connected ? calendar.user : null} use="Meetings to report" />} end={untilQuit && !why && <UntilQuit />}>
      <form className="set-part" onSubmit={saving}>
        <Field label="Microsoft user name" maxLength={200} autoComplete="username" disabled={!free} value={user} onChange={setDraft} />
        <Field label="Password" secret saved={connected && user === calendar.user} maxLength={300} autoComplete="current-password" disabled={!free}
          value={password} onChange={setPassword} />
        {untilQuit && <NoKeychain />}
        {trouble}
        <div className="set-foot">
          <Press submit look="go" word="Save" wait="Saving…" busy={ask.busy === 'save'} disabled={!free || !user.trim() || !password} />
          {connected && <Press look="quiet" word="Disconnect" wait="Disconnecting…" about="calendar" busy={ask.busy === 'remove'} disabled={!free} onPress={() => void save('remove', '', '')} />}
          {answer ? <Said>Saved</Said> : (typed || !connected) && <span className="set-said tu-muted">{CHECKED}</span>}
        </div>
      </form>
    </Row>
  )
}

export type JiraSettings = {
  known: boolean
  connected: boolean
  email: string | null
  draft: { email: string; token: string }
  onEmail: (email: string) => void
  onToken: (token: string) => void
  error: string | null
  /** Why Jira did not answer who is signed in. The connection stays. */
  problem: string | null
  onRefresh: () => Promise<unknown>
  /** Something is saved, here or on another screen. */
  busy: boolean
  /** Where a token is made. */
  address: string
  copied: boolean
  onCopy: () => void
  onConnect: () => Promise<void>
  onDisconnect: () => Promise<void>
}
export function JiraAccount({ jira, matter, first, onOpen }: Need & { jira: JiraSettings; onOpen: () => void }) {
  const ask = useAsk()
  const why = need(matter)
  const { email, token } = jira.draft
  const ready = Boolean(email.trim() && token.trim())
  const busy = jira.busy || Boolean(ask.busy)
  const connecting = submit(() => ready && !busy && ask.press('in', jira.onConnect))
  const trouble = (told = true) => <Trouble error={told ? jira.error : null} service="Jira" running={Boolean(ask.busy)} />
  // It stands there closed and opened, because an opened row says no more about it.
  const away = why === 'unread' && (
    <div className="set-line is-tall">
      <p className="tu-muted" role="status">{jiraAway(jira.problem ?? '')}</p>
      <Press look={look(first)} word="Try again" wait="Trying…" about="Jira" busy={ask.busy === 'again'} disabled={busy} onPress={() => void ask.press('again', jira.onRefresh)} />
    </div>
  )
  const below = away || (why && (
    <>
      <p className="tu-muted">Jira did not accept the saved token. It may have expired.</p>
      {email.trim() ? (
        <form className="set-quick" onSubmit={connecting}>
          <Field label="New API token" token value={token} onChange={jira.onToken} />
          <Press submit look={look(first)} word="Save" wait="Saving…" about="Jira token" busy={ask.busy === 'in'} disabled={busy || !ready} />
        </form>
      ) : (
        <div className="set-foot"><Press look={look(first)} word="Connect" about="Jira" onPress={onOpen} /></div>
      )}
      {trouble(ask.last === 'in')}
    </>
  ))
  return (
    <Row id="jira" name="Jira" below={below} connect={jira.known && !jira.connected && !why} end={matter?.done && jira.connected && <Said>Connected</Said>}
      fact={<Who matter={matter} known={jira.known} who={jira.connected ? jira.email || 'Connected' : null} use="Worklogs" />}>
      {jira.connected ? (
        <div className="set-part">
          {why && <p><bdi>{jira.email}</bdi></p>}
          {away || trouble()}
          <div className="set-foot">
            <Press look="quiet" word="Disconnect" wait="Disconnecting…" about="Jira" busy={ask.busy === 'out'} disabled={busy} onPress={() => void ask.press('out', jira.onDisconnect)} />
          </div>
        </div>
      ) : (
        <>
          <form className="set-part" onSubmit={connecting}>
            <Field label="Jira e-mail" inputMode="email" autoComplete="email" value={email} onChange={jira.onEmail} />
            <Field label="API token" token value={token} onChange={jira.onToken} />
            {trouble()}
            <div className="set-foot">
              <Press submit look="go" word="Connect" wait="Connecting…" about="Jira" busy={ask.busy === 'in'} disabled={busy || !ready} />
              {/* Whoever has no Jira account any more gets no new token. */}
              {why && <Press look="quiet" word="Disconnect" wait="Disconnecting…" about="Jira" busy={ask.busy === 'out'} disabled={busy} onPress={() => void ask.press('out', jira.onDisconnect)} />}
            </div>
          </form>
          <div className="set-part">
            <h4 className="tu-muted">How to get a token</h4>
            <ol className="set-steps">
              {isWeb ? <li><div className="set-line"><Link word="Open the token page" to={jira.address} /></div></li> : (
                <li>
                  <div className="set-line">
                    <span>Open this address</span>
                    <Press look="link" word={jira.copied ? 'Copied' : 'Copy'} about="address of the token page" onPress={jira.onCopy} />
                  </div>
                  <span className="tu-small tu-muted set-address">{jira.address.replace('https://', '')}</span>
                </li>
              )}
              <li>Create an API token (not the one with scopes)</li>
              <li>Paste it above and press Connect</li>
            </ol>
          </div>
        </>
      )}
    </Row>
  )
}

export type SlackSettings = {
  known: boolean
  connected: boolean
  /** Which customer gets its messages in which channel. */
  pairs: { customerName: string; channelId: string; channelName: string }[]
  customers: string[]
  channels: { id: string; label: string }[]
  token: string
  onToken: (token: string) => void
  customer: string | null
  onCustomer: (customer: string | null) => void
  channel: string | null
  onChannel: (channel: string | null) => void
  error: string | null
  /** Something is asked or sent, here or on another screen. */
  busy: boolean
  onConnect: () => Promise<void>
  onDisconnect: () => Promise<void>
  onRefresh: () => Promise<void>
  onAdd: () => Promise<void>
  onRemove: (customer: string) => Promise<void>
}
const FIRST_PAIRS = 8
/** The two fields stand side by side, so their lists are wider than they are. */
const wideList = (position: 'bottom-start' | 'bottom-end') => ({ ...nameRows.comboboxProps, width: 220, position })
export function SlackAccount({ slack }: { slack: SlackSettings }) {
  const ask = useAsk()
  const pairs = [...slack.pairs].sort((a, b) => a.customerName.localeCompare(b.customerName))
  const { shown, more } = useFirst(pairs, FIRST_PAIRS, 'customers')
  const customers = [...new Set([...slack.customers, ...pairs.map(pair => pair.customerName)])].filter(Boolean).sort((a, b) => a.localeCompare(b))
  const listed = pairs.some(pair => pair.customerName === slack.customer && pair.channelId === slack.channel)
  const busy = slack.busy || Boolean(ask.busy)
  // The two choices are done with when their pair stands in the list.
  const adding = useRef(false)
  useEffect(() => {
    if (busy || !adding.current) return
    adding.current = false
    if (!listed) return
    slack.onCustomer(null)
    slack.onChannel(null)
  }, [busy, listed])
  const trouble = (...places: string[]) => <Trouble error={places.includes(ask.last) ? slack.error : null} service="Slack" running={Boolean(ask.busy)} />
  const run = (place: string, action: () => Promise<void>) => () => void ask.press(place, action)
  // A phone loads the page anew all the time, and with it the channels are gone.
  const load = () => { if (isWeb && !slack.channels.length && !busy) void slack.onRefresh() }
  return (
    <Row id="slack" name="Slack" connect={slack.known && !slack.connected}
      fact={<Who known={slack.known} use="Customer messages" who={!slack.connected ? null : pairs.length ? `${pairs.length} customer ${pairs.length === 1 ? 'channel' : 'channels'}` : 'No customer channels yet'} />}>
      {slack.connected ? (
        <>
          <form className="set-pairs" onSubmit={submit(() => {
            if (!slack.customer || !slack.channel || listed || busy) return
            adding.current = true
            void ask.press('add', slack.onAdd)
          })}>
            {shown.map(pair => (
              <div key={pair.customerName} className="set-pair" role="group" aria-label={pair.customerName}>
                <bdi title={pair.customerName}>{pair.customerName}</bdi>
                <bdi title={`#${pair.channelName}`}>#{pair.channelName}</bdi>
                <Press look="quiet" word="Remove" wait="Removing…" about={pair.customerName} busy={ask.busy === `remove ${pair.customerName}`} disabled={busy}
                  onPress={run(`remove ${pair.customerName}`, () => slack.onRemove(pair.customerName))} />
              </div>
            ))}
            {more && <div className="set-all">{more}</div>}
            <Select {...pickField()} label="Customer" placeholder="Choose" data={customers} value={slack.customer} onChange={slack.onCustomer}
              nothingFoundMessage="No such customer" comboboxProps={wideList('bottom-start')} />
            <Select {...pickField()} label="Channel" placeholder="Choose" data={slack.channels.map(channel => ({ value: channel.id, label: channel.label }))}
              value={slack.channel} onChange={slack.onChannel} nothingFoundMessage={slack.channels.length ? 'No such channel' : isWeb && busy ? 'Loading…' : 'Press Refresh channels first'}
              onDropdownOpen={load}
              comboboxProps={wideList('bottom-end')} />
            <Press submit look="btn" word="Add" wait="Adding…" about="customer channel" busy={ask.busy === 'add'} disabled={busy || !slack.customer || !slack.channel || listed} />
          </form>
          <div className="set-part">
            {trouble('', 'in', 'add', 'refresh', 'out', ...pairs.map(pair => `remove ${pair.customerName}`))}
            <div className="set-foot">
              <Press look="link" word="Refresh channels" wait="Refreshing…" busy={ask.busy === 'refresh'} disabled={busy} onPress={run('refresh', slack.onRefresh)} />
              <Press look="quiet" word="Disconnect" wait="Disconnecting…" about="Slack" busy={ask.busy === 'out'} disabled={busy} onPress={run('out', slack.onDisconnect)} />
              {ask.last === 'refresh' && !slack.error && <Said>{slack.channels.length} {slack.channels.length === 1 ? 'channel' : 'channels'}</Said>}
            </div>
          </div>
        </>
      ) : (
        <>
          <form className="set-quick" onSubmit={submit(() => slack.token.trim() && !busy && ask.press('in', slack.onConnect))}>
            <Field label="Slack bot token" token hint="xoxb-…" value={slack.token} onChange={slack.onToken} />
            <Press submit look="go" word="Connect" wait="Connecting…" about="Slack" busy={ask.busy === 'in'} disabled={busy || !slack.token.trim()} />
          </form>
          {trouble('', 'in', 'out')}
          {isWeb && (
            <div className="set-part">
              <h4 className="tu-muted">How to get a token</h4>
              <ol className="set-steps">
                <li><div className="set-line"><Link word="Open your Slack apps" to="https://api.slack.com/apps" /></div></li>
                <li>Choose the app, then OAuth & Permissions</li>
                <li>Paste the bot token above and press Connect</li>
              </ol>
            </div>
          )}
        </>
      )}
    </Row>
  )
}
