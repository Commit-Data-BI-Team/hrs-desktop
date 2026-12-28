import { Select, TextInput } from '@mantine/core'
import dayjs from 'dayjs'
import { useEffect, useState } from 'react'
import { clock } from '../clock'
import { meetingPeople } from '../meetingRules'
import { failed, readable } from '../plainWords'
import { dayLabel } from '../teamView'
import { JiraSelect } from './JiraSelect'
import { field, nameList, TrayDialog } from './TrayDialog'

type Choice = { value: string; label: string }

/** What stops the meeting from being logged. Each belongs to one field, and is told there. */
export const MEETING_NEEDS = {
  customer: 'Choose a customer.',
  task: 'Choose a task.',
  jira: 'Choose a Jira work item, or switch off Log to Jira.'
}
/** Why there is nothing to choose in Jira. */
export const MEETING_JIRA = { off: 'Connect Jira in Settings to log meetings there.', epic: 'This customer has no Jira epic yet. Choose one with “Add a task…” under Task in Manual report, or switch off Log to Jira.' }

type Props = {
  opened: boolean
  meeting: { subject?: string | null; startTime: string; endTime: string; participants?: string | null; attendeeEmails?: string[] | null } | null
  /** How many meetings are logged at once. */
  count: number
  projects: Choice[]
  project: string | null
  onProject: (project: string | null) => void
  customers: Choice[]
  customer: string | null
  onCustomer: (customer: string | null) => void
  tasks: Choice[]
  task: string | null
  onTask: (task: string | null) => void
  /** The chosen task when it is one of the app: the whole team's or only this person's, with its limits. Used minutes are missing while nobody could be asked. early: a meeting is older than the shared task. */
  counts: { team: boolean; used?: number; cap: number; projectCap: number; early?: string } | null
  /** Whose meetings get this customer from now on: an address, a domain, a name, or only this meeting. */
  rules: Choice[]
  rule: string | null
  onRule: (rule: string | null) => void
  ownRule: string
  onOwnRule: (rule: string) => void
  jira: {
    connected: boolean
    /** Whether it is connected is known. */
    known: boolean
    on: boolean
    /** The task is always logged to Jira. */
    always: boolean
    onChange: (on: boolean) => void
    /** Where the time goes, KEY-1 · name. */
    target: string | null
    issues: Choice[]
    onAll: () => Promise<void>
    issue: string | null
    onIssue: (issue: string | null) => void
    loading: boolean
    error: string | null
  }
  error: string | null
  busy: boolean
  onLog: () => void
  onCancel: () => void
  onClose: () => void
}

const day = (time: string) => time.slice(0, 10)
const at = (time: string) => dayjs(time.replace(' ', 'T')).format('HH:mm')
/** email:dana@example.com becomes the end of the sentence "Use this customer for …". */
const whom = (rule: string, name = rule) => `Meetings with ${rule.startsWith('domain:') ? 'anyone at ' : ''}${name.replace(/^(?:email|domain|name):/, '')}`
const ONCE = 'only this meeting', OTHER = 'somebody else'
/** Which hours of a task of the app this meeting adds to. */
function countsFor({ team, used, cap, projectCap }: NonNullable<Props['counts']>) {
  const whose = team ? 'Shared task' : 'Your own task', project = projectCap ? ` Project cap ${clock(projectCap)}.` : ''
  if (!cap) return `${whose}.${project}`
  return used === undefined ? `${whose}, cap ${clock(cap)}.${project}` : `${whose}, ${clock(used)} of ${clock(cap)} used.${project}`
}
/** "Dana, Omer", but "Example, Dana; Katz, Omer". */
const separator = (names: string[]) => (names.some(name => name.includes(',')) ? '; ' : ', ')

/** A meeting becomes a report: whose it is, which task, and what the app remembers for the next one. */
export function MeetingDialog(props: Props) {
  const { meeting, count, customer, project, task, counts, jira, error } = props
  const people = meeting ? meetingPeople(meeting) : []
  const [writes, setWrites] = useState(false)
  // The next meeting starts with its own guest.
  useEffect(() => { if (!props.opened) setWrites(false) }, [props.opened])
  const needs = (need: string) => (error === need ? need : undefined)
  const elsewhere = error && !Object.values(MEETING_NEEDS).includes(error) ? readable(error) : null
  const many = count > 1
  const rules = [{ value: ONCE, label: many ? 'Only these meetings' : 'Only this meeting' }, ...props.rules.map(({ value, label }) => ({ value, label: whom(value, label) }))]
  if (props.rule && !rules.some(({ value }) => value === props.rule)) rules.push({ value: props.rule, label: whom(props.rule) })
  rules.push({ value: OTHER, label: 'Somebody else' })
  const other = writes || Boolean(props.ownRule)
  return (
    <TrayDialog opened={props.opened} title={many ? `Log ${count} meetings` : 'Log meeting'} onClose={props.onClose} onCancel={props.onCancel}
      action={many ? `Log ${count} meetings` : 'Log meeting'} doing="Logging…" onAction={props.onLog} busy={props.busy} error={elsewhere}>
      {meeting ? (
        <div className="td-meeting">
          <div className="tu-title td-subject" dir={many ? undefined : 'auto'}><bdi>{meeting.subject || 'Meeting'}</bdi>{many ? <span className="tu-muted"> and {count - 1} more</span> : null}</div>
          <p className="tu-muted">{dayLabel(day(meeting.startTime))} · {at(meeting.startTime)}–{at(meeting.endTime)}</p>
          {people.length ? <p className="tu-muted">With {people.map((name, index) => <span key={index}>{index ? separator(people) : ''}<bdi>{name}</bdi></span>)}</p> : null}
        </div>
      ) : null}
      <Select {...nameList} clearable label="Project" placeholder="Choose" data={props.projects} value={project} onChange={props.onProject} nothingFoundMessage="No project with this name" />
      <Select {...nameList} clearable label="Customer" placeholder="Choose" data={props.customers} value={customer} onChange={props.onCustomer} nothingFoundMessage="No customer with this name" error={customer ? undefined : needs(MEETING_NEEDS.customer)} />
      <Select {...nameList} clearable label="Task" data={props.tasks} value={task} onChange={props.onTask} nothingFoundMessage="No task with this name" disabled={!project || !customer}
        placeholder={!project || !customer ? 'After the project and customer' : props.tasks.length ? 'Choose' : 'No tasks for this customer'} error={task ? undefined : needs(MEETING_NEEDS.task)} />
      {counts ? <div className="td-hint">{countsFor(counts)}{counts.early ? ` ${many ? 'An earlier meeting is' : 'This meeting is'} ${counts.early}.` : ''}</div> : null}
      <Select {...nameList} label="Use this customer for" data={rules} value={other ? OTHER : props.rule ?? ONCE} nothingFoundMessage="Nobody with this name"
        onChange={value => {
          setWrites(value === OTHER)
          // Whoever was chosen before is not remembered while nobody else is typed.
          props.onRule(value === ONCE || value === OTHER ? null : value)
          if (value !== OTHER) props.onOwnRule('')
        }} />
      {other ? (
        <TextInput {...field} label="Address or domain" placeholder="name@client.com or client.com" autoComplete="off" autoFocus={writes} value={props.ownRule} onChange={event => props.onOwnRule(event.currentTarget.value)} />
      ) : null}

      <div className="td-jira">
        <label className="td-switch">
          <span>Log to Jira{jira.always ? <span className="tu-muted">, always for this task</span> : null}</span>
          <input type="checkbox" role="switch" className="tu-switch" aria-label="Log meeting to Jira" checked={jira.on} disabled={jira.always || !customer || !jira.connected} onChange={event => jira.onChange(event.currentTarget.checked)} />
        </label>
        {jira.on && jira.target ? <div className="td-line tu-small tu-muted">Goes to <bdi>{jira.target}</bdi></div> : null}
        {!jira.connected ? <div className="tu-small tu-muted">{jira.known ? MEETING_JIRA.off : 'Jira has not answered yet.'}</div>
          : jira.loading ? <div className="tu-small tu-muted" role="status">Loading the Jira work items…</div>
            : jira.error ? <div className={`tu-small ${needs(MEETING_NEEDS.jira) ? 'tu-bad' : 'tu-warn'}`} role="alert">{jira.error === MEETING_JIRA.epic ? jira.error : failed('The Jira work items could not be loaded.', jira.error)}</div>
              : jira.on && customer && !jira.target ? <div className={`tu-small ${needs(MEETING_NEEDS.jira) ? 'tu-bad' : 'tu-muted'}`} role="alert">{MEETING_NEEDS.jira}</div> : null}
        {!jira.always && jira.on && jira.target && jira.issues.length ? (
          <JiraSelect {...nameList} clearable label="Jira work item" placeholder="The epic itself" data={jira.issues} onAll={jira.onAll} value={jira.issue} onChange={jira.onIssue} nothingFoundMessage="No work item with this name" disabled={jira.loading} />
        ) : null}
      </div>
    </TrayDialog>
  )
}
