import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { isTouch } from '../shell'
import { Popover, Select, Tooltip } from '@mantine/core'
import {
  IconBold, IconItalic, IconList, IconListNumbers, IconPaperclip, IconPhoto, IconRefresh, IconStar,
  IconTextDirectionLtr, IconTextDirectionRtl, IconX
} from '@tabler/icons-react'
import dayjs from 'dayjs'
import { plainServiceText } from '../integrationEditor'
import type { IntegrationAttachment, IntegrationRecentMessage } from '../types/hrs'
import { keepFocus } from './focus'
import { JiraSelect } from './JiraSelect'
import { DoneMark, glide } from './motion'
import { pickField, type Choice } from './PickField'
import './JiraSlackPanel.css'

export type UpdateService = 'jira' | 'slack'
export type UpdatePerson = {
  key: string
  label: string
  email: string | null
  avatarUrl: string | null
  jiraAccountId?: string
  slackUserId?: string
}
type Direction = 'auto' | 'ltr' | 'rtl'

type Props = {
  customer: string | null
  customers: Choice[]
  onCustomer: (customer: string | null) => void
  /** `connected` is null while it is not known yet. */
  jira: {
    connected: boolean | null
    on: boolean
    issue: string
    issues: Choice[]
    onAll: () => Promise<void>
    why: string
    onIssue: (key: string) => void
    status: string | null
    statuses: Choice[]
    statusLoading: boolean
    onStatus: (id: string | null) => void
    /** Issues or statuses that could not be read. What is chosen can still be sent. */
    problem: string
    onRetry: () => void
  }
  slack: { connected: boolean | null; on: boolean; channel: string | null; channels: Choice[]; onChannel: (id: string | null) => void }
  onService: (service: UpdateService, on: boolean) => void
  onSettings: (service: UpdateService) => void
  /** Where a press on the main action goes now. After a half-failed sending only the service that is still missing. */
  targets: UpdateService[]
  text: string
  direction: Direction
  shownDirection: 'ltr' | 'rtl'
  onDirection: (direction: Direction) => void
  onText: (text: string, cursor: number) => void
  editor: RefObject<HTMLTextAreaElement>
  tools: { bold: () => void; italic: () => void; bullets: () => void; numbers: () => void; tidy: () => void; image: () => void; file: () => void; busy: boolean; /** A chosen file is on its way from the phone. */ adding: boolean }
  files: IntegrationAttachment[]
  onRemoveFile: (id: string) => void
  people: {
    open: boolean
    found: UpdatePerson[]
    searching: boolean
    /** What went wrong while searching, in plain words. */
    problem: string
    /** Nothing was typed after the @ yet. */
    idle: boolean
    isFavorite: (person: UpdatePerson) => boolean
    onFavorite: (person: UpdatePerson) => void
    onPick: (person: UpdatePerson) => void
  }
  replyTo: IntegrationRecentMessage | null
  onReply: (message: IntegrationRecentMessage) => void
  /** Clears the text and starts a new message; also leaves a reply. */
  onNew: () => void
  sending: boolean
  sent: string | null
  problem: string | null
  onSend: () => void
  messages: IntegrationRecentMessage[]
  messagesLoading: boolean
  messagesProblem: string | null
  onRefresh: () => void
  onClose: () => void
}

const NAME = { jira: 'Jira', slack: 'Slack' } as const

function when(at: string) {
  const time = dayjs(at), now = dayjs()
  return time.format(time.isSame(now, 'day') ? '[Today,] HH:mm' : time.isSame(now, 'year') ? 'ddd D MMM, HH:mm' : 'ddd D MMM YYYY, HH:mm')
}

function size(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** The Jira app writes into Slack channels under its own name; there the message is from Slack. */
const author = (message: IntegrationRecentMessage) =>
  message.source === 'slack' && /^(?:jira(?: cloud)?|atlassian)$/i.test(message.authorName.trim()) ? 'Slack' : message.authorName

/** The # stands in front of a channel, also when its name is Hebrew. */
const direction = (name: string | null) => name?.startsWith('#') ? 'ltr' : undefined

/** Fills the window under the head. The screen behind it stays as it is, with everything that was typed there. */
export function JiraSlackSheet({ children }: { children: ReactNode }) {
  // Read before the sheet is there: from then on the sheet scrolls and not the window.
  const [stood] = useState(() => document.querySelector('.tray-content')?.scrollTop ?? 0)
  const sheet = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const opener = document.activeElement
    const text = sheet.current?.querySelector('textarea')
    // Somebody who walks through the tabs with the arrow keys stays in the tabs.
    if (text && !isTouch && !opener?.closest('[role="tablist"]')) {
      text.focus({ preventScroll: true })
      text.setSelectionRange(text.value.length, text.value.length)
    }
    return () => {
      requestAnimationFrame(() => {
        if (!(opener instanceof HTMLElement) || !opener.isConnected) return
        document.querySelector('.tray-content')?.scrollTo(0, stood)
        keepFocus(opener)
      })
    }
  }, [stood])

  // Tab goes round in the sheet, because what is behind it cannot be seen.
  const stay = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return
    const stops = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button, input, textarea, [tabindex="0"]'))
      .filter(stop => !stop.matches(':disabled') && stop.tabIndex >= 0 && stop.offsetParent)
    const [first, last] = event.shiftKey ? [stops[stops.length - 1], stops[0]] : [stops[0], stops[stops.length - 1]]
    if (document.activeElement !== last) return
    event.preventDefault()
    first?.focus()
  }

  const screen = document.getElementById('tray-panel')
  return screen && createPortal(
    <div ref={sheet} className="tray-integration-sheet" role="dialog" aria-modal="true" aria-label="Update Jira and Slack" onKeyDown={stay}>
      {children}
    </div>, screen)
}

/** A line "name, value" that opens in place. While it is open the value stands in the field and not here too. */
function Row({ name, value, missing, quiet, note, warn, end, children }: {
  name: string
  value: string | null
  missing: string
  quiet?: boolean
  note?: string
  warn?: boolean
  end?: ReactNode
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const inside = useId()
  const shown = open && Boolean(children)
  return (
    <div className="tu-item up-row">
      <div className="up-line">
        <button type="button" className="tu-open" aria-expanded={children ? shown : undefined} aria-controls={shown ? inside : undefined}
          disabled={!children} onClick={() => glide(() => setOpen(!open))}>
          <span className="up-pair">
            <span className="up-key">{name}</span>
            {!shown && <span className={`up-two${quiet || !value ? ' tu-muted' : ''}`}>
              <bdi className="tu-name" dir={direction(value)} title={value ?? undefined}>{value ?? missing}</bdi>
              {note && <small className={`tu-name ${warn ? 'tu-warn' : 'tu-muted'}`}>{note}</small>}
            </span>}
          </span>
          {children && <i className="tu-chevron is-end" aria-hidden="true" />}
        </button>
        {end}
      </div>
      {shown && <div id={inside} className="tu-inside up-inside">{children}</div>}
    </div>
  )
}

/** Something could not be read: what happened, and the press that tries it again. */
const Trouble = ({ text, busy, onRetry }: { text: string; busy?: boolean; onRetry: () => void }) => (
  <div className="tu-note is-warn" role="status">
    {text} <button type="button" className="tu-link" disabled={busy} onClick={onRetry}>Try again</button>
  </div>
)

/** A tool keeps the place of the cursor in the text: the press never takes the focus away from it. */
const keepCursor = (event: MouseEvent) => event.preventDefault()

/** Only the first tool is a stop for the Tab key, so that Tab goes from the text to Send. The arrow keys reach the others. */
function Tool({ name, tip, first, on, disabled, onPress, children }: {
  name: string
  tip: string
  first?: boolean
  on?: boolean
  disabled?: boolean
  onPress: () => void
  children: ReactNode
}) {
  return (
    <Tooltip label={tip} openDelay={350}>
      <button type="button" className="tu-icon" aria-label={name} aria-pressed={on} disabled={disabled} tabIndex={first ? 0 : -1}
        onMouseDown={keepCursor} onClick={onPress}>
        {children}
      </button>
    </Tooltip>
  )
}

function walkTools(event: KeyboardEvent<HTMLDivElement>) {
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
  if (!step) return
  const all = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled)'))
  event.preventDefault()
  all[(all.findIndex(tool => tool === document.activeElement) + step + all.length) % all.length]?.focus()
}

export function JiraSlackPanel(props: Props) {
  const { jira, slack, people, replyTo, targets, tools, files, messages } = props
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  // What came of sending stands below the button, and that can be below the edge of the window.
  const outcome = useRef<HTMLDivElement>(null), told = useRef(`${props.sent}${props.problem}`)
  useEffect(() => {
    const now = `${props.sent}${props.problem}`
    if (now === told.current) return
    told.current = now
    if (props.sent || props.problem) (props.problem && outcome.current?.nextElementSibling || outcome.current)?.scrollIntoView({ block: 'nearest' })
  }, [props.sent, props.problem])
  const [only, setOnly] = useState<'all' | UpdateService>('all')
  const [openProblem, setOpenProblem] = useState('')

  const replyId = replyTo && `${replyTo.source}:${replyTo.id}`
  useEffect(() => {
    // The answer is written at the top, under the words it answers.
    if (replyId) requestAnimationFrame(() => panel.current?.closest('.tray-integration-sheet')?.scrollTo({ top: 0 }))
  }, [replyId])

  const issue = jira.issues.find(option => option.value === jira.issue)
  const channel = slack.channels.find(option => option.value === slack.channel)
  const status = jira.statuses.find(option => option.value === jira.status)
  const connect = (service: UpdateService) => <button type="button" className="tu-link tu-num" onClick={() => props.onSettings(service)}>Connect in Settings</button>
  const onOff = (service: UpdateService, on: boolean) => replyTo ? null : (
    <button type="button" role="switch" className="tu-switch" aria-checked={on} aria-label={`Send to ${NAME[service]}`}
      onClick={() => props.onService(service, !on)} />
  )
  const unknown = (connected: boolean | null) => connected === null ? 'Checking…' : 'Not connected'

  const jiraRow = !jira.connected
    ? <Row name="Jira" value={null} missing={unknown(jira.connected)} end={jira.connected === false && connect('jira')} />
    : <Row name="Jira" value={jira.issue ? issue?.label ?? jira.issue : null}
        missing={jira.issues.length ? 'Choose a work item' : props.customer ? 'No work item for this customer' : 'Choose a customer first'}
        quiet={!jira.on && !replyTo} warn={Boolean(jira.problem)}
        note={jira.problem ? 'Not all choices loaded' : status && (jira.on || replyTo) ? `Status changes to ${status.label}` : ''}
        end={jira.issue && onOff('jira', jira.on)}>
        {jira.issues.length > 0 && <>
          <JiraSelect {...pickField()} label="Jira work item" placeholder="Choose" data={jira.issues} onAll={jira.onAll} value={jira.issue || null}
            nothingFoundMessage="No such work item" onChange={value => { if (value) jira.onIssue(value) }} />
          {jira.why && <p className="tu-small tu-muted">{jira.why}</p>}
          {jira.problem ? <Trouble text={jira.problem} onRetry={jira.onRetry} />
            : <Select {...pickField()} label="Status change (optional)" placeholder={jira.statusLoading ? 'Loading…' : 'Keep the status'} data={jira.statuses}
                value={jira.status} clearable disabled={jira.statusLoading} nothingFoundMessage="No such status" onChange={jira.onStatus} />}
        </>}
      </Row>
  const slackRow = !slack.connected
    ? <Row name="Slack" value={null} missing={unknown(slack.connected)} end={slack.connected === false && connect('slack')} />
    : <Row name="Slack" value={slack.channel ? channel?.label ?? slack.channel : null} missing="Choose a channel"
        quiet={!slack.on && !replyTo} end={slack.channel && onOff('slack', slack.on)}>
        <Select {...pickField()} label="Slack channel" placeholder="Choose" data={slack.channels} value={slack.channel} nothingFoundMessage="No such channel"
          onChange={slack.onChannel} />
      </Row>

  const ready = Boolean(props.text.trim()) && targets.length > 0 && !props.sending && !tools.adding
  // While a connection is still being read nobody knows yet what is missing.
  const asking = jira.connected === null || slack.connected === null
  const needs = [!props.text.trim() && 'a text', !targets.length && !asking && (jira.issue || slack.channel ? 'Jira or Slack switched on' : 'a work item or a channel')].filter(Boolean)
  const action = props.sending ? 'Sending…'
    : replyTo ? `Reply in ${NAME[replyTo.source]}`
      : targets.length ? `Send to ${targets.map(target => NAME[target]).join(' and ')}` : 'Send update'

  const sources = (['jira', 'slack'] as const).filter(source => messages.some(message => message.source === source))
  const filter = sources.length === 2 ? only : 'all'
  const listed = messages.filter(message => filter === 'all' || message.source === filter)

  return (
    <div ref={panel} className="tu tray-communicate-panel up">
      <header className="up-head">
        <h3 className="tu-title">Update Jira and Slack</h3>
        <button type="button" className="tu-icon" aria-label="Close customer update" onClick={props.onClose}><IconX size={15} stroke={1.8} /></button>
      </header>

      <section className="tu-card up-compose">
        <div className="up-rows" key={replyId ?? ''}>
          {replyTo ? <>
            <div className="tu-item up-quote">
              <p className="tu-row">
                <span className="tu-name">Reply to <bdi className="up-from">{author(replyTo)}</bdi></span>
                <button type="button" className="tu-link tu-end tu-num" disabled={props.sending} onClick={props.onNew}>{props.sent ? 'New message' : 'Cancel'}</button>
              </p>
              <p className="up-words tu-muted">{replyTo.text}</p>
            </div>
            {replyTo.source === 'jira' ? jiraRow : slackRow}
          </> : <>
            <Row name="For" value={props.customer} missing="Choose a customer">
              <Select {...pickField()} label="Customer" placeholder="Choose" data={props.customers} value={props.customer} clearable
                nothingFoundMessage="No such customer" onChange={props.onCustomer} />
            </Row>
            {jiraRow}
            {slackRow}
          </>}
        </div>

        <Popover opened={people.open} position="bottom-start" width="target" offset={4} withinPortal={false} trapFocus={false} withRoles={false}>
          <Popover.Target>
            <div className="tu-field up-text">
              <small className="tu-row">
                <label htmlFor={`${id}text`}>{replyTo ? 'Reply' : 'Update'}</label>
                <span id={`${id}hint`} className="tu-end">@ to mention someone</span>
              </small>
              <textarea
                id={`${id}text`}
                ref={props.editor}
                aria-describedby={`${id}hint`}
                placeholder={replyTo ? 'Write a reply' : 'What is new?'}
                value={props.text}
                readOnly={props.sending}
                dir={props.direction}
                data-text-direction={props.shownDirection}
                style={{ direction: props.shownDirection, textAlign: props.shownDirection === 'rtl' ? 'right' : 'left' }}
                onChange={event => props.onText(event.currentTarget.value, event.currentTarget.selectionStart ?? event.currentTarget.value.length)}
                onKeyDown={event => {
                  // While people are offered, Tab and the arrow go to them and not to the tools in between.
                  if (!people.open || event.shiftKey || (event.key !== 'Tab' && event.key !== 'ArrowDown')) return
                  const first = panel.current?.querySelector<HTMLElement>('.up-person')
                  if (!first) return
                  event.preventDefault()
                  first.focus()
                }}
              />
              {(files.length > 0 || tools.adding) && (
                <ul className="up-files" aria-label="Attached">
                  {files.map(file => (
                    <li key={file.id} className="tu-row">
                      {file.previewDataUrl && <img src={file.previewDataUrl} alt={file.name} />}
                      <span className="up-two">
                        <bdi className="tu-name" title={file.name}>{file.name}</bdi>
                        <small className="tu-muted">{size(file.size)}</small>
                      </span>
                      <button type="button" className="tu-icon tu-end" aria-label={`Remove ${file.name}`} disabled={props.sending} onClick={() => props.onRemoveFile(file.id)}>
                        <IconX size={14} stroke={1.8} />
                      </button>
                    </li>
                  ))}
                  {tools.adding && <li className="tu-muted"><span role="status">Adding…</span></li>}
                </ul>
              )}
              <div className="up-tools" role="toolbar" aria-label="Writing tools" onKeyDown={walkTools}>
                {/* What is being sent stays as it is: another text would be another comment when it has to be sent again. */}
                <Tool name="Bold selected text" tip="Bold" first disabled={props.sending} onPress={tools.bold}><IconBold size={15} stroke={1.8} /></Tool>
                <Tool name="Italicize selected text" tip="Italic" disabled={props.sending} onPress={tools.italic}><IconItalic size={15} stroke={1.8} /></Tool>
                <Tool name="Toggle bulleted list" tip="Bulleted list" disabled={props.sending} onPress={tools.bullets}><IconList size={15} stroke={1.8} /></Tool>
                <Tool name="Toggle numbered list" tip="Numbered list" disabled={props.sending} onPress={tools.numbers}><IconListNumbers size={15} stroke={1.8} /></Tool>
                <i />
                <Tool name="Left to right" tip="Left to right" on={props.direction === 'ltr'}
                  disabled={props.sending} onPress={() => props.onDirection(props.direction === 'ltr' ? 'auto' : 'ltr')}><IconTextDirectionLtr size={15} stroke={1.8} /></Tool>
                <Tool name="Right to left" tip="Right to left" on={props.direction === 'rtl'}
                  disabled={props.sending} onPress={() => props.onDirection(props.direction === 'rtl' ? 'auto' : 'rtl')}><IconTextDirectionRtl size={15} stroke={1.8} /></Tool>
                <i />
                <Tool name="Insert image" tip="Picture…" disabled={tools.busy} onPress={tools.image}><IconPhoto size={15} stroke={1.8} /></Tool>
                <Tool name="Attach" tip="File…" disabled={tools.busy} onPress={tools.file}><IconPaperclip size={15} stroke={1.8} /></Tool>
                <button type="button" className="tu-link is-quiet tu-end" title={props.text.trim() ? 'Tidies lists and empty lines' : 'Starts with status, progress, blockers and next step'}
                  tabIndex={-1} disabled={props.sending} onMouseDown={keepCursor} onClick={tools.tidy}>{props.text.trim() ? 'Tidy up' : 'Template'}</button>
                {!replyTo && (props.text.trim() || files.length > 0) && (
                  <button type="button" className="tu-link is-quiet" tabIndex={-1} disabled={props.sending} onMouseDown={keepCursor}
                    onClick={() => { if (window.confirm(files.length ? 'Clear the text and the attached files?' : 'Clear the text?')) props.onNew() }}>Clear</button>
                )}
              </div>
            </div>
          </Popover.Target>
          <Popover.Dropdown className="up-people">
            <div role="listbox" aria-label="People">
              {people.found.map(person => {
                const favorite = people.isFavorite(person)
                return (
                  <div key={person.key} role="option" tabIndex={0} aria-selected={false} className="up-person"
                    onMouseDown={keepCursor} onClick={() => people.onPick(person)}
                    onKeyDown={event => {
                      if (event.target !== event.currentTarget) return
                      const step = event.key === 'ArrowDown' ? event.currentTarget.nextElementSibling : event.key === 'ArrowUp' ? event.currentTarget.previousElementSibling ?? props.editor.current : null
                      if (step instanceof HTMLElement) step.focus()
                      else if (event.key === 'Enter' || event.key === ' ') people.onPick(person)
                      else return
                      event.preventDefault()
                    }}>
                    <span className="up-two">
                      <bdi className="tu-name">{person.label}</bdi>
                      {person.email && <small className="tu-name tu-muted">{person.email}</small>}
                    </span>
                    <small className="tu-num tu-muted">{[person.jiraAccountId && 'Jira', person.slackUserId && 'Slack'].filter(Boolean).join(', ')}</small>
                    <button type="button" className={`tu-icon${favorite ? ' is-on' : ''}`}
                      aria-label={`${favorite ? 'Remove' : 'Add'} ${person.label} ${favorite ? 'from' : 'to'} favorites`}
                      title={favorite ? 'No longer first in the list' : 'Always first in the list'}
                      onMouseDown={keepCursor}
                      onClick={event => { event.stopPropagation(); people.onFavorite(person) }}>
                      <IconStar size={15} stroke={1.6} fill={favorite ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                )
              })}
            </div>
            <div role="status">
              {people.problem ? <div className="tu-note is-warn">{people.problem}</div>
                : (people.searching || !people.found.length) && (
                  <p className="tu-muted">{people.searching ? 'Looking for people…' : people.idle ? 'Type a name.' : 'Nobody found.'}</p>
                )}
            </div>
          </Popover.Dropdown>
        </Popover>

        {/* It stays focusable while it cannot be pressed, so the keyboard does not lose its place after sending. */}
        <button type="button" className="tu-go" aria-disabled={!ready} aria-busy={props.sending} onClick={() => { if (ready) props.onSend() }}>{action}</button>
        {!ready && !props.sending && !props.sent && needs.length > 0 && <p className="up-needs tu-muted">Still needed: {needs.join(' and ')}</p>}
        <div ref={outcome} role="status" className="up-sent">{props.sent && <p className="tu-row tu-ok"><DoneMark />{props.sent}</p>}</div>
        {props.problem && <div role="alert" className="tu-note is-bad up-problem">{props.problem}</div>}
      </section>

      {(jira.connected && jira.issue || slack.connected && slack.channel) && (
        <section className="tu-card up-messages" aria-label="Recent messages">
          <div className="tu-row up-messages-head">
            <h3 className="tu-title">Recent messages</h3>
            {sources.length === 2 && (
              <div className="tu-seg tu-end" role="group" aria-label="Messages from">
                {(['all', 'jira', 'slack'] as const).map(source => (
                  <button key={source} type="button" aria-pressed={filter === source} onClick={() => glide(() => setOnly(source))}>
                    {source === 'all' ? 'All' : NAME[source]}
                  </button>
                ))}
              </div>
            )}
            <Tooltip label="Read them again" openDelay={350}>
              <button type="button" className={`tu-icon${sources.length === 2 ? '' : ' tu-end'}`} aria-label="Refresh recent Jira and Slack messages"
                aria-busy={props.messagesLoading} disabled={props.messagesLoading} onClick={props.onRefresh}>
                <IconRefresh size={15} stroke={1.8} />
              </button>
            </Tooltip>
          </div>

          {props.messagesProblem && <Trouble text={props.messagesProblem} busy={props.messagesLoading} onRetry={props.onRefresh} />}
          {openProblem && <div role="alert" className="tu-note is-bad">{openProblem}</div>}

          {listed.map(message => {
            const who = author(message)
            return (
              <article key={`${message.source}:${message.id}`} className="tu-item up-message">
                <p className="tu-row">
                  <bdi className="tu-name up-from">{who}</bdi>
                  <small className="tu-num tu-muted">
                    {[who === 'Slack' ? '' : NAME[message.source], when(message.createdAt),
                      message.replyCount ? `${message.replyCount} ${message.replyCount === 1 ? 'reply' : 'replies'}` : ''].filter(Boolean).join(' · ')}
                  </small>
                  <button type="button" className="tu-link is-quiet tu-end tu-num" aria-label={`Reply to ${message.authorName} on ${NAME[message.source]}`}
                    disabled={props.sending} onClick={() => props.onReply(message)}>Reply</button>
                </p>
                <p className="up-words" title={message.text}>{message.text}</p>
                {message.source === 'jira' && Boolean(message.attachments?.length) && (
                  <div className="up-attached" aria-label="Jira attachments">
                    {message.attachments?.map(file => (
                      <button key={file.id} type="button" className="tu-link" aria-label={`Open Jira attachment ${file.name}`} title="Opens in Jira"
                        onClick={() => {
                          setOpenProblem('')
                          void window.hrs.openJiraAttachment({ id: file.id, filename: file.name })
                            .catch(error => setOpenProblem(`${file.name} did not open. ${plainServiceText(error, 'Jira')}`))
                        }}>
                        {file.previewDataUrl && <img src={file.previewDataUrl} alt="" />}
                        <bdi className="tu-name">{file.name}</bdi>
                      </button>
                    ))}
                  </div>
                )}
              </article>
            )
          })}
          {!listed.length && (props.messagesLoading || !props.messagesProblem) && (
            <p className="tu-muted">{props.messagesLoading ? 'Loading messages…' : 'No messages yet.'}</p>
          )}
        </section>
      )}
    </div>
  )
}
