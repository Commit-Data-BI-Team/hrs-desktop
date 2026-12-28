import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { clock } from '../clock'
import { weekday, type CommitmentScope, type WorkDay } from '../commitments'
import { employeeKey, employeeLabels, getSharedProjectKey } from '../sharedProjects'
import { useHolidays, type useTeamHours } from '../teamData'
import {
  dayLabel,
  fold,
  hoursByCustomer,
  isFiltered,
  matchAccounts,
  missingLabel,
  NO_FILTER,
  personLines,
  personMonth,
  projectCaps,
  teamCalendar,
  teamFilter,
  teamHeadline,
  teamProjects,
  unsyncedHours,
  type PersonMonth,
  type TaskCap,
  type TeamDay,
  type TeamFilter,
  type TeamPerson,
  type TeamProject,
  type TeamRow
} from '../teamView'
import type { ProjectMission } from '../types/hrs'
import { failed, plainMessage } from '../plainWords'
import { capTone } from '../projectUsage'
import { isWeb } from '../shell'
import { AllocationAccounts, AllocationsStatus, PersonAllocations, useCommitmentManager, type CommitmentManager } from './Commitments'
import { Slide } from './motion'
import { Name, Names } from './Names'
import { Renamable, type Naming } from './Renamable'
import { capNames, CapUse, TeamCaps, useCaps, type CapRow, type OpenWhatIf } from './TeamCaps'
import './MonthTeam.css'
import './Team.css'

type ChosenNames = { person: string; customer: string; work: string }
/** What is open and chosen. The app keeps it, so another tab or a closed tray never resets it. */
export type TeamState = {
  view: 'people' | 'projects'
  filterOpen: boolean
  filter: TeamFilter
  /** What the chosen person, customer and project or task are called, for a month that does not have them. */
  names: ChosenNames
  /** The open person: the employee number, or 'account:' and an allocation account that belongs to no person for certain. */
  person: string
  day: string
  project: string
  allPeople: boolean
  allProjects: boolean
  accounts: boolean
  allCaps: boolean
  whatIf: OpenWhatIf | null
}
export const TEAM_START: TeamState = {
  view: 'people', filterOpen: false, filter: NO_FILTER, names: { person: '', customer: '', work: '' }, person: '', day: '', project: '', allPeople: false, allProjects: false, accounts: false, allCaps: false, whatIf: null
}

type TeamProps = {
  memory: { current: TeamState }
  /** YYYY-MM, the month of the header. */
  month: string
  today: string
  people: TeamPerson[]
  /** The employee number of the person who is signed in to HRS. */
  self: string
  /** The manager's own allocation account and the employee number it is linked to. */
  own: { employeeId: string; profileId: string } | null
  hours: ReturnType<typeof useTeamHours>
  /** The day targets HRS gives the manager for this month, null while they are loading, 'unknown' when they did not load. */
  calendar: WorkDay[] | 'unknown' | null
  onRetryCalendar: () => void
  /** Every synced report of the month. */
  rows: TeamRow[]
  rowsLoading: boolean
  rowsError: string
  onRetryRows: () => void
  /** The shared caps could not be read, so an empty list says nothing about them. */
  capsFailed: boolean
  onRetryCaps: () => void
  missions: ProjectMission[]
  /** The shared tasks that have a cap of their own. */
  taskCaps: TaskCap[]
  scope: CommitmentScope
  onAllocations: () => void
  /** Exports what this filter shows; the words name it in the dialog. */
  onExport: (filter: TeamFilter, words: string[]) => void
  isInternal: (customer: string) => boolean
  customerName: (customer: string) => string
  /** The customer's name with the pencil that changes it on this device. */
  onRenameCustomer: Naming['onRenameCustomer']
}
type Member = { person: TeamPerson; state: 'ready' | 'loading' | 'failed'; month: PersonMonth | null; lines: TeamRow[]; error: string; fetchedAt: string; note?: string }
type Option = { value: string; label: string }

const ACCOUNT = 'account:'
const EVERYBODY = 'everybody'
const FIRST = 10
const total = (rows: { minutes: number }[]) => rows.reduce((sum, row) => sum + row.minutes, 0)
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** The whole team as one line: the hours of each day and all reports. Day targets are personal, so it has none. */
function together(members: Member[]): Member | null {
  const loading = members.some(member => member.state === 'loading')
  const ready = members.filter(member => member.month)
  if (members.length < 2 || (!loading && !ready.length)) return null
  const logged = new Map<string, number>()
  for (const member of ready) for (const [date, minutes] of member.month?.logged ?? []) logged.set(date, (logged.get(date) ?? 0) + minutes)
  return {
    person: { id: EVERYBODY, name: 'Everybody' },
    state: loading ? 'loading' : 'ready',
    month: loading ? null : { days: [], missing: [], logged, total: ready.reduce((sum, member) => sum + (member.month?.total ?? 0), 0) },
    lines: ready.flatMap(member => member.lines.map(line => ({ ...line, employee: member.person.name }))),
    error: '',
    fetchedAt: '',
    note: !loading && ready.length < members.length ? `without ${plural(members.length - ready.length, 'person', 'people')}` : ''
  }
}

export function Team(props: TeamProps) {
  const { memory, month, today, people, self, own, hours, calendar, rows, rowsLoading, rowsError, onRetryRows, missions, taskCaps, scope, onAllocations, onExport, isInternal, customerName, onRenameCustomer } = props
  const [state, setState] = useState(memory.current)
  const patch = (change: Partial<TeamState>) => setState(prev => ({ ...prev, ...change }))
  useEffect(() => {
    memory.current = state
  }, [memory, state])
  const { filter } = state
  const id = useId()
  const accountsRef = useRef<HTMLDivElement>(null)
  const filterRef = useRef<HTMLButtonElement>(null)

  const holidays = useHolidays(useMemo(() => [month], [month]))
  const ready = calendar !== null && holidays.settled(month)
  const unknown = calendar === 'unknown'
  const members = useMemo<Member[]>(() => {
    const closed = Array.from(holidays.closed)
    const reports = people.map(person => hours.byPerson.get(person.id))
    const logged = reports.flatMap((item, index) => (item?.value && people[index].id !== self ? [new Map(item.value.entries.map(entry => [entry.date, entry.minutes]))] : []))
    const days = unknown ? null : calendar ?? []
    const others = days && teamCalendar(days, logged)
    return people.map((person, index) => {
      const item = reports[index]
      const entries = item?.value?.entries
      return {
        person,
        state: entries && ready ? 'ready' : item?.error && !entries && !item.loading ? 'failed' : 'loading',
        month: entries && ready ? personMonth(month, today, person.id === self ? days : others, closed, entries) : null,
        lines: entries ? personLines(person, entries, rows, customerName) : [],
        error: item && !item.loading ? item.error : '',
        fetchedAt: item?.value?.fetchedAt ?? ''
      }
    })
    // rows is rebuilt whenever a customer gets another name on this device, so customerName needs no place here.
  }, [people, self, hours.byPerson, calendar, holidays, ready, month, today, rows])

  const shared = useMemo(() => new Set(teamProjects(rows, isInternal).filter(project => project.shared).map(project => project.key)), [rows, isInternal])
  const matches = useMemo(() => teamFilter(filter, shared, isInternal), [filter, shared, isInternal])
  const narrowed = isFiltered({ ...filter, person: '' })
  const projects = useMemo(() => teamProjects(rows.filter(matches), isInternal), [rows, matches, isInternal])
  const options = useFilterOptions(people, rows, members, filter, state.names, customerName)
  const words = describeFilter(filter, options)

  // Hours are missing only in a list that was read. While it is read again HRS can know more, so what was compared stands.
  const compared = useRef<typeof hours.byPerson | null>(null)
  if (!rowsLoading) compared.current = rowsError ? null : hours.byPerson
  const unsynced = rowsLoading && !rows.length ? [] : unsyncedHours(people, person => compared.current?.get(person)?.value?.entries, rows, filter, isInternal)

  // Caps of projects that are worked on this month are read first. A cap is everybody's, so a chosen person hides none.
  const caps = useCaps(
    `${scope.url} ${scope.profileId}`,
    useMemo(() => {
      const worked = new Map(teamProjects(rows, isInternal).map(project => [project.key, project.totalMinutes]))
      return projectCaps(missions).sort((a, b) => (worked.get(b.key) ?? 0) - (worked.get(a.key) ?? 0))
    }, [missions, rows, isInternal]),
    today,
    state.whatIf
  )
  const capFilter = useMemo(() => teamFilter({ ...filter, person: '', shared: false, work: filter.work.startsWith('project:') ? filter.work : '' }, shared, isInternal), [filter, shared, isInternal])
  const shownCaps = { ...caps, rows: caps.rows.filter(row => capFilter({ employee: '', rawCustomer: row.cap.customer, project: row.cap.project, task: '' })) }

  // The accounts are only known once their list was read, so a person's account is looked up from the list itself.
  const [accounts, setAccounts] = useState<{ byPerson: Map<string, string>; rest: string[] } | null>(null)
  const account = state.view !== 'people' ? '' : state.person.startsWith(ACCOUNT) ? state.person.slice(ACCOUNT.length) : (accounts?.byPerson.get(state.person) ?? '')
  const manager = useCommitmentManager(scope, account, onAllocations)
  const accountList = manager.people
  useEffect(() => setAccounts(accountList && matchAccounts(people, accountList, own)), [accountList, people, own?.employeeId, own?.profileId])
  const openPerson = (person: string) => {
    // While an allocation is being saved its person stays open, so the answer is seen.
    if (!manager.busy) patch({ person: state.person === person ? '' : person, day: '' })
  }

  // When one of these changes, the blocks around it slide to their new places.
  const look = JSON.stringify([state.view, state.filterOpen, words.length > 0, state.person, state.day, state.project, state.allPeople, state.allProjects, state.allCaps, state.whatIf?.key, state.accounts])
  return (
    <Slide when={look}><div className="tu team">
      <div className="tu-row team-top">
        <div className="tu-seg" role="group" aria-label="Team view">
          {(['people', 'projects'] as const).map(view => (
            <button key={view} type="button" aria-pressed={state.view === view} onClick={() => patch({ view })}>{view === 'people' ? 'People' : 'Projects'}</button>
          ))}
        </div>
        <button ref={filterRef} type="button" className={`tu-btn tu-end${state.filterOpen || words.length ? ' is-on' : ''}`} aria-expanded={state.filterOpen} aria-controls={state.filterOpen ? `${id}-filter` : undefined} onClick={() => patch({ filterOpen: !state.filterOpen })}>
          Filter
        </button>
        <button type="button" className="tu-btn" onClick={() => onExport(filter, words)}>Export</button>
      </div>
      {state.filterOpen && <FilterBox id={`${id}-filter`} filter={filter} options={options} onFilter={(change, names) => patch({ filter: { ...filter, ...change }, names: { ...state.names, ...names } })} />}
      {/* Below the form, so its fields do not move while something is chosen. */}
      {words.length > 0 && (
        <div className="team-on">
          <p><span className="tu-muted">Filter: </span>{words.map((word, index) => <Fragment key={index}>{index > 0 && <span className="tu-muted"> · </span>}<bdi>{word}</bdi></Fragment>)}</p>
          <button type="button" className="tu-link tu-num" onClick={() => {
            patch({ filter: NO_FILTER })
            filterRef.current?.focus()
          }}>
            Clear filter
          </button>
        </div>
      )}

      {state.view === 'people' ? (
        <PeopleCard
          members={members} month={month} today={today} filter={filter} open={state.person} locked={manager.busy} hours={hours} holidaysFailed={holidays.failed} onRetryHolidays={holidays.retry}
          daysOffKnown={!unknown} onRetryDaysOff={props.onRetryCalendar}
          minutesOf={member => (narrowed ? total(member.lines.filter(matches)) : null)}
          onOpen={openPerson} all={state.allPeople} onAll={allPeople => patch({ allPeople })}
          renderOpen={member => (
            <PersonDetails
              member={member} month={month} today={today} names={holidays.names} day={state.day} onDay={day => patch({ day })}
              lines={narrowed ? member.lines.filter(matches) : member.lines} narrowed={narrowed} isInternal={isInternal}
            >
              {member.person.id !== EVERYBODY && (
                <Allocations
                  manager={manager} account={accounts?.byPerson.get(member.person.id) ?? ''} others={accounts?.rest.length ?? 0} name={member.person.name}
                  onOthers={() => {
                    patch({ accounts: true })
                    window.requestAnimationFrame(() => accountsRef.current?.scrollIntoView({ block: 'center' }))
                  }}
                />
              )}
            </PersonDetails>
          )}
        />
      ) : (
        <ProjectsCard
          projects={projects} caps={caps.byKey} taskCaps={taskCaps} filtered={words.length > 0} loading={rowsLoading} error={rowsError} onRetry={onRetryRows}
          open={state.project} onOpen={project => patch({ project: state.project === project ? '' : project })}
          all={state.allProjects} onAll={allProjects => patch({ allProjects })} customerName={customerName} onRenameCustomer={onRenameCustomer}
          unsynced={unsynced}
        />
      )}

      <TeamCaps
        caps={shownCaps} failed={props.capsFailed} onRetry={props.onRetryCaps} today={today} filtered={words.length > 0} customerName={customerName}
        all={state.allCaps} onAll={allCaps => patch({ allCaps })} open={state.whatIf} onOpen={whatIf => patch({ whatIf })}
      />

      {state.view === 'people' && !state.person && manager.error && !accountList && <AllocationsStatus manager={manager} />}
      {state.view === 'people' && accounts && accounts.rest.length > 0 && (
        <div className="team-accounts" data-glide ref={accountsRef}>
          <AllocationAccounts
            manager={manager} accounts={accounts.rest} open={state.accounts} onOpen={open => patch({ accounts: open })}
            selected={state.person.startsWith(ACCOUNT) ? account : ''} onSelect={next => openPerson(next ? ACCOUNT + next : state.person)}
          />
        </div>
      )}
    </div></Slide>
  )
}

/** Employees, customers, projects and tasks of the month; each list follows the choices before it and keeps its own. */
function useFilterOptions(people: TeamPerson[], rows: TeamRow[], members: Member[], filter: TeamFilter, chosen: ChosenNames, customerName: (customer: string) => string) {
  return useMemo(() => {
    const lines = [...rows, ...members.flatMap(member => member.lines)]
    const sorted = (found: Map<string, string>, current: string, name: string) => {
      if (current && !found.has(current)) found.set(current, name)
      return Array.from(found, ([value, label]): Option => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label))
    }
    const list = (from: TeamRow[], value: (row: TeamRow) => string, label: (row: TeamRow) => string, current: string, name: string) => {
      const found = new Map<string, string>()
      for (const row of from) if (!found.has(value(row))) found.set(value(row), label(row))
      return sorted(found, current, name)
    }
    const ofPerson = filter.person ? lines.filter(line => employeeKey(line) === filter.person) : lines
    const ofCustomer = filter.customer ? ofPerson.filter(line => fold(line.rawCustomer) === filter.customer) : ofPerson
    // Two customers can have a project of the same name, so the customer is named unless it is chosen already.
    const projectLabel = (line: TeamRow) =>
      filter.customer || fold(line.project) === fold(line.rawCustomer) ? line.project : `${line.project} · ${customerName(line.rawCustomer)}`
    const work = (kind: string) => (filter.work.startsWith(`${kind}:`) ? filter.work : '')
    return {
      people: sorted(employeeLabels([...rows, ...people.map(person => ({ employeeId: person.id, employee: person.name }))]), filter.person, chosen.person),
      customers: list(ofPerson, line => fold(line.rawCustomer), line => customerName(line.rawCustomer), filter.customer, chosen.customer),
      projects: list(ofCustomer, line => `project:${getSharedProjectKey(line.rawCustomer, line.project)}`, projectLabel, work('project'), chosen.work),
      tasks: list(ofCustomer, line => `task:${fold(line.task)}`, line => line.task, work('task'), chosen.work)
    }
    // rows changes with every name, see above.
  }, [people, rows, members, filter, chosen])
}

function describeFilter(filter: TeamFilter, options: ReturnType<typeof useFilterOptions>) {
  const label = (list: Option[], value: string) => (value ? (list.find(option => option.value === value)?.label ?? value) : '')
  return [
    label(options.people, filter.person), label(options.customers, filter.customer), label([...options.projects, ...options.tasks], filter.work),
    filter.shared ? 'shared projects only' : '', filter.internal ? '' : 'without internal projects'
  ].filter(Boolean)
}

/** Names of both directions in one line, each kept apart from the comma after it. */
export function Words({ words }: { words: string[] }) {
  return <>{words.map((word, index) => <span key={index}>{index ? ', ' : ''}<bdi>{word}</bdi></span>)}</>
}

function FilterBox(props: {
  id: string
  filter: TeamFilter
  options: ReturnType<typeof useFilterOptions>
  onFilter: (change: Partial<TeamFilter>, names?: Partial<ChosenNames>) => void
}) {
  const { id, filter, options, onFilter } = props
  const choices = (list: Option[]) => list.map(option => <option key={option.value} value={option.value}>{option.label}</option>)
  const chosen = (select: HTMLSelectElement) => select.selectedOptions[0]?.text ?? ''
  return (
    <div id={id} className="tu-card team-filter">
      <label className="tu-field field-choice">
        <small>Person</small>
        <select value={filter.person} onChange={event => onFilter({ person: event.target.value }, { person: chosen(event.target) })}>
          <option value="">Everybody</option>
          {choices(options.people)}
        </select>
      </label>
      <label className="tu-field field-choice">
        <small>Customer</small>
        <select value={filter.customer} onChange={event => onFilter({ customer: event.target.value, work: '' }, { customer: chosen(event.target) })}>
          <option value="">All customers</option>
          {choices(options.customers)}
        </select>
      </label>
      <label className="tu-field field-choice team-wide">
        <small>Project or task</small>
        <select value={filter.work} onChange={event => onFilter({ work: event.target.value }, { work: chosen(event.target) })}>
          <option value="">All projects and tasks</option>
          <optgroup label="Projects">{choices(options.projects)}</optgroup>
          <optgroup label="Tasks">{choices(options.tasks)}</optgroup>
        </select>
      </label>
      <label className="team-option team-wide">
        <span>Show internal projects</span>
        <input type="checkbox" role="switch" className="tu-switch tu-end" checked={filter.internal} onChange={event => onFilter({ internal: event.target.checked })} />
      </label>
      <label className="team-option team-wide">
        <span>Only shared projects</span>
        <input type="checkbox" role="switch" className="tu-switch tu-end" checked={filter.shared} onChange={event => onFilter({ shared: event.target.checked })} />
      </label>
    </div>
  )
}

const DAY_TEXT: Record<TeamDay['state'], string> = { done: '', short: 'too short', missing: 'no report', today: 'today' }
const describeDay = (day: TeamDay) =>
  [dayLabel(day.date), day.state === 'missing' ? '' : `${clock(day.minutes)} of ${clock(day.target)}`, DAY_TEXT[day.state]].filter(Boolean).join(', ')

function PeopleCard(props: {
  members: Member[]
  month: string
  today: string
  filter: TeamFilter
  open: string
  /** An allocation is being saved: its person stays open. */
  locked: boolean
  hours: TeamProps['hours']
  holidaysFailed: boolean
  onRetryHolidays: () => void
  /** Without the manager's own month nobody knows which days are off, so none is called missing. */
  daysOffKnown: boolean
  onRetryDaysOff: () => void
  /** The hours that match a customer, project or task filter, or null without one. */
  minutesOf: (member: Member) => number | null
  onOpen: (person: string) => void
  all: boolean
  onAll: (all: boolean) => void
  renderOpen: (member: Member) => ReactNode
}) {
  const { members, month, today, filter, open, locked, hours, holidaysFailed, onRetryHolidays, daysOffKnown, onRetryDaysOff, minutesOf, onOpen, all, onAll, renderOpen } = props
  const id = useId()
  const listed = members.filter(member => !filter.person || member.person.id === filter.person)
  const gaps = (member: Member) => member.month?.missing.length ?? 0
  // People keep their place while the hours arrive, so a click never hits somebody else.
  const urgency = (member: Member) => gaps(member) * 2 + Number(member.state === 'failed')
  const sorted = listed.some(member => member.state === 'loading') ? listed : [...listed].sort((a, b) => urgency(b) - urgency(a))
  // In a big team the complete people wait behind a link; whoever needs attention is always listed.
  const long = sorted.length > FIRST + 2
  const shown = all || !long ? sorted : sorted.filter((member, index) => index < FIRST || urgency(member) > 0 || member.person.id === open)
  const headline = teamHeadline(listed.map(member => ({ missing: gaps(member), state: member.state })), month, today, daysOffKnown)
  // The filter also offers people whose hours were synced but who are not in the manager's list of HRS.
  const elsewhere = Boolean(filter.person) && !listed.length
  // While people are being read the remark stands beside the title, so the list below does not move with each answer.
  const reading = listed.some(member => member.state === 'loading')
  const failed = listed.filter(member => member.state === 'failed')
  const everybody = together(listed)
  return (
    <section className="tu-card" aria-label="People">
      <p className="tu-row team-title" role="status">
        <strong className={`tu-title${headline.tone === 'muted' ? ' tu-muted' : ''}`}>{elsewhere ? 'Not in your HRS list' : headline.text}</strong>
        {reading && headline.note && <span className="tu-muted tu-num tu-end">{headline.note}</span>}
      </p>
      {elsewhere ? (
        <p className="tu-muted team-line">The synced hours of this person are under Projects.</p>
      ) : headline.note && !reading ? (
        <p className="tu-muted team-line">
          <span>{headline.note}</span>
          {failed.length > 1 && <>. <button type="button" className="tu-link" aria-label={`Try again: all ${failed.length}`} onClick={() => failed.forEach(member => hours.retry(member.person.id))}>Try again</button></>}
        </p>
      ) : null}
      {!daysOffKnown && month <= today.slice(0, 7) && (
        <p className="tu-muted team-line">
          <span>Your own month did not load from HRS, so missing days are not shown</span>. <button type="button" className="tu-link" onClick={onRetryDaysOff}>Try again</button>
        </p>
      )}
      {daysOffKnown && holidaysFailed && (
        <p className="tu-muted team-line">
          <span>Holidays could not be loaded, so one may look like a missing day</span>. <button type="button" className="tu-link" onClick={onRetryHolidays}>Try again</button>
        </p>
      )}
      <ul className="team-list">
        {(everybody ? [...shown, everybody] : shown).map(member => {
          const { person, state, month: data, error, note } = member
          const isOpen = open === person.id
          const missing = data?.missing ?? []
          const short = data?.days.filter(day => day.state === 'short').length ?? 0
          const matching = minutesOf(member)
          const again = <button type="button" className={`tu-link${state === 'failed' ? ' team-again' : ''}`} aria-label={`Try again: ${person.name}`} onClick={() => hours.retry(person.id)}>Try again</button>
          return (
            <li key={person.id} className={`tu-item ${member === everybody ? 'team-everybody' : 'team-person'}`}>
              <button type="button" className="tu-open team-head" aria-expanded={isOpen} aria-controls={isOpen ? `${id}-${person.id}` : undefined} disabled={locked && !isOpen} onClick={() => onOpen(person.id)}>
                <span className="team-main">
                  <span className="tu-row">
                    <Name>{person.name}</Name>
                    {state === 'failed' ? (
                      <span className="tu-warn tu-num">could not be loaded</span>
                    ) : state === 'loading' ? (
                      <span className="tu-muted tu-num">loading…</span>
                    ) : missing.length ? (
                      <span className="tu-bad tu-num" title={missing.map(dayLabel).join(', ')}><span className="team-sr">No report on </span>{missingLabel(missing)}</span>
                    ) : data?.days.some(day => day.date < today) ? (
                      <span className="tu-muted tu-num">{short ? plural(short, 'short day', 'short days') : 'complete'}</span>
                    ) : note ? (
                      <span className="tu-muted tu-num">{note}</span>
                    ) : null}
                    {data && (
                      <span className="tu-num tu-end">
                        {matching === null ? clock(data.total) : <>{clock(matching)} <span className="tu-muted">of {clock(data.total)}</span></>}
                      </span>
                    )}
                  </span>
                  {!data && state === 'loading' && member !== everybody && <span className="tu-days" aria-hidden="true"><i className="is-open" /></span>}
                  {data && data.days.length > 0 && (
                    <span className="tu-days" aria-hidden="true">
                      {data.days.map(day => (
                        <i key={day.date} className={day.state === 'done' ? undefined : `is-${day.state === 'today' ? 'open' : day.state}`} title={describeDay(day)} />
                      ))}
                    </span>
                  )}
                </span>
                <span className="tu-chevron is-end" aria-hidden="true" />
              </button>
              {error && (state === 'failed' ? again : <p className="tu-small tu-muted team-late">These hours could not be refreshed. {again}</p>)}
              {isOpen && (
                <div id={`${id}-${person.id}`} className="tu-inside team-open" role="group" aria-label={`Details of ${person.name}`}>
                  {error && state === 'failed' && <p className="tu-muted">{plainMessage(error, 'HRS did not give these hours.')}</p>}
                  {data && renderOpen(member)}
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {long && (all || shown.length < sorted.length) && (
        <button type="button" className="tu-link team-more" aria-expanded={all} onClick={() => onAll(!all)}>{all ? 'Show fewer' : `Show all ${sorted.length}`}</button>
      )}
    </section>
  )
}

function PersonDetails(props: {
  member: Member
  month: string
  today: string
  names: ReadonlyMap<string, string[]>
  day: string
  onDay: (day: string) => void
  /** The person's reports, only the matching ones when a filter is on. */
  lines: TeamRow[]
  narrowed: boolean
  isInternal: (customer: string) => boolean
  children: ReactNode
}) {
  const { member, month, today, names, day, onDay, lines, narrowed, isInternal, children } = props
  const states = new Map(member.month?.days.map(item => [item.date, item]))
  const dates = Array.from({ length: 31 }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`).filter(date => !Number.isNaN(weekday(date)))
  const perDay = new Map<string, number>()
  for (const line of lines) perDay.set(line.date, (perDay.get(line.date) ?? 0) + line.minutes)
  const customers = hoursByCustomer(lines, isInternal)
  const sum = total(lines)
  const internal = total(customers.filter(customer => customer.internal))
  const share = sum ? Math.round((internal * 100) / sum) : 0
  const reports = lines.filter(line => line.date === day)
  return (
    <>
      <div className="team-month" role="group" aria-label="Days of the month">
        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(name => <span key={name} className="tu-muted tu-small" aria-hidden="true">{name}</span>)}
        {dates.map((date, index) => {
          const info = states.get(date)
          const minutes = perDay.get(date) ?? 0
          const holiday = names.get(date)?.join(', ') ?? ''
          const text = [info ? describeDay(info) : dayLabel(date), !info && minutes ? clock(minutes) : '', narrowed && minutes ? `${clock(minutes)} with this filter` : '', holiday].filter(Boolean).join(', ')
          return (
            <button
              key={date} type="button" style={index ? undefined : { gridColumnStart: weekday(date) + 1 }} title={text} aria-label={text} aria-pressed={date === day}
              className={`team-day${info ? ` is-${info.state}` : minutes ? ' is-extra' : ''}${holiday ? ' has-holiday' : ''}${date === today ? ' is-now' : ''}`}
              disabled={date > today && !minutes && !holiday} onClick={() => onDay(date === day ? '' : date)}
            >
              <span>{index + 1}</span>
              {minutes ? <small>{clock(minutes)}</small> : holiday && <small className="team-holiday"><bdi>{isWeb ? holiday.split(/[:,]/)[0] : holiday}</bdi></small>}
            </button>
          )
        })}
      </div>
      {day.startsWith(`${month}-`) && (
        <div className="team-reports" role="region" aria-label={`Reports of ${dayLabel(day)}`}>
          <p className="tu-row">
            <strong className="tu-num">{dayLabel(day)}</strong>
            {names.has(day) && <Name muted>{names.get(day)?.join(', ') ?? ''}</Name>}
            <span className="tu-num tu-end">{reports.length ? clock(total(reports)) : ''}</span>
          </p>
          {!reports.length && (
            <p className={states.get(day)?.state === 'missing' ? 'tu-bad' : 'tu-muted'}>{member.month?.logged.get(day) ? 'Nothing here matches the filter' : 'No report on this day'}</p>
          )}
          <ul className="team-lines">
            {reports.map((line, index) => (
              <li key={index}>
                <div className="tu-row">
                  <Names names={capNames(line.customer, line.project)} />
                  <span className="tu-num tu-end">{clock(line.minutes)}</span>
                </div>
                <p className="tu-muted">
                  {member.person.id === EVERYBODY && <><bdi className="team-who">{line.employee}</bdi> · </>}
                  <bdi>{line.task}</bdi>
                  {line.fromTime && line.toTime && <span className="tu-num" dir="ltr"> · {line.fromTime.slice(0, 5)}–{line.toTime.slice(0, 5)}</span>}
                </p>
                {line.comment && <p dir="auto" className="team-comment">{line.comment}</p>}
              </li>
            ))}
          </ul>
          {reports.some(line => !line.fromTime && !line.comment) && <p className="tu-muted tu-small">Reports that are not synced have no times or comments.</p>}
        </div>
      )}
      <div className="team-block">
        {sum > 0 ? (
          <>
            <p className="tu-row">
              <strong>Hours by customer</strong>
              <span className="tu-muted tu-num tu-end">{100 - share}% for customers · {share}% internal</span>
            </p>
            <ul className="team-lines">
              {customers.map(customer => (
                <li key={customer.key} className="team-hours">
                  <div className="tu-row">
                    {/* One project needs no line of its own under its customer. */}
                    <Names names={customer.projects.length > 1 ? [customer.customer] : capNames(customer.customer, customer.projects[0].project)} />
                    <span className="tu-num tu-end">{clock(customer.minutes)}</span>
                  </div>
                  {customer.projects.length > 1 && customer.projects.map(project => (
                    <div key={project.key} className="tu-row tu-muted team-sub">
                      <Name>{project.project}</Name>
                      <span className="tu-num tu-end">{clock(project.minutes)}</span>
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="tu-muted">{narrowed ? 'No hours match the filter' : 'No hours reported this month'}</p>
        )}
        {member.fetchedAt && <p className="tu-muted tu-small">Hours from HRS, {new Date(member.fetchedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</p>}
      </div>
      {children}
    </>
  )
}

function Allocations(props: { manager: CommitmentManager; account: string; others: number; name: string; onOthers: () => void }) {
  const { manager, account, others, name, onOthers } = props
  return (
    <div className="team-block">
      {account ? (
        <PersonAllocations manager={manager} account={account} />
      ) : (
        <>
          <p><strong>Allocations</strong></p>
          {!manager.people ? (
            <AllocationsStatus manager={manager} />
          ) : others ? (
            <p className="tu-muted">
              It is not certain which account belongs to <bdi>{name}</bdi>, so nothing can be changed here.{' '}
              <button type="button" className="tu-link" onClick={onOthers}>Accounts without a match</button>
            </p>
          ) : (
            <p className="tu-muted">No account in the app has this person's employee number yet.</p>
          )}
        </>
      )}
    </div>
  )
}

const TaskCapLine = ({ task }: { task: TaskCap }) => (
  <span className="tu-row tu-small tu-muted">
    <Name>{task.name}</Name>
    <CapUse row={task} />
  </span>
)

function ProjectsCard(props: {
  projects: TeamProject[]
  caps: ReadonlyMap<string, CapRow>
  taskCaps: TaskCap[]
  filtered: boolean
  loading: boolean
  error: string
  onRetry: () => void
  open: string
  onOpen: (project: string) => void
  all: boolean
  onAll: (all: boolean) => void
  customerName: Naming['customerName']
  onRenameCustomer: Naming['onRenameCustomer']
  unsynced: { id: string; name: string; minutes: number }[]
}) {
  const { projects, caps, taskCaps, filtered, loading, error, onRetry, open, onOpen, all, onAll, customerName, onRenameCustomer, unsynced } = props
  const id = useId()
  const sum = projects.reduce((minutes, project) => minutes + project.totalMinutes, 0)
  const client = projects.reduce((minutes, project) => minutes + (project.internal ? 0 : project.totalMinutes), 0)
  const shown = all ? projects : projects.filter((project, index) => index < FIRST || project.key === open)
  // Without a list nothing can be said about the hours that are missing in it.
  const broken = Boolean(error) && !projects.length
  const again = <button type="button" className="tu-link" disabled={loading} onClick={onRetry}>Try again</button>
  if (broken && !loading) return <div className="tu-note is-bad" role="alert">{failed('The projects could not be loaded.', error)} {again}</div>
  return (
    <section className="tu-card" aria-label="Projects">
      <p className="tu-row team-title" role="status">
        <strong className={`tu-title${projects.length ? '' : ' tu-muted'}`}>
          {projects.length ? plural(projects.length, 'project', 'projects') : loading || broken ? 'Loading the projects…' : filtered ? 'No report matches the filter' : 'No reports this month'}
        </strong>
        {sum > 0 && <span className="tu-num tu-muted">{Math.round((client * 100) / sum)}% for customers</span>}
        {projects.length > 0 && <strong className="tu-num tu-end">{clock(sum)}</strong>}
      </p>
      {error && !broken && <p className="tu-muted team-line">The list could not be refreshed. {again}</p>}
      <ul className="team-list">
        {shown.map((project, index) => {
          const cap = caps.get(project.key)
          const tasks = taskCaps.filter(task => task.projectKey === project.key)
          const isOpen = open === project.key
          return (
            <li key={project.key} className="tu-item">
              <button type="button" className="tu-open team-head" aria-expanded={isOpen} aria-controls={isOpen ? `${id}-${index}` : undefined} onClick={() => onOpen(project.key)}>
                <span className="team-main">
                  <span className="tu-row">
                    <Names names={capNames(project.customer, project.project)} whole={isOpen} />
                    <span className="tu-num tu-end">{clock(project.totalMinutes)}</span>
                  </span>
                  <span className="tu-row tu-small tu-muted">
                    <span className="tu-name"><Words words={project.employees.map(employee => employee.employee)} /></span>
                    {cap && <CapUse row={cap} />}
                  </span>
                  {/* A task that is nearly full is named at once, the others when the project is opened. */}
                  {!isOpen && tasks.filter(task => capTone(task.percent) === 'over').map(task => <TaskCapLine key={task.id} task={task} />)}
                </span>
                <span className="tu-chevron is-end" aria-hidden="true" />
              </button>
              {isOpen && (
                <div id={`${id}-${index}`} className="tu-inside team-open" role="group" aria-label={`People of ${project.customer} / ${project.project}`}>
                  <ul className="team-lines">
                    {project.employees.map(employee => (
                      <li key={employee.employeeId ?? employee.employee} className="team-hours">
                        <div className="tu-row">
                          <Name>{employee.employee}</Name>
                          <span className="tu-num tu-end">{clock(employee.totalMinutes)}</span>
                        </div>
                        {employee.tasks.map(task => (
                          <div key={task.task} className="tu-row tu-muted team-sub">
                            <Name>{task.task}</Name>
                            <span className="tu-num tu-end">{clock(task.totalMinutes)}</span>
                          </div>
                        ))}
                      </li>
                    ))}
                  </ul>
                  {tasks.length > 0 && (
                    <div className="team-block">
                      <p><strong>Task caps</strong></p>
                      <ul className="team-lines">{tasks.map(task => <li key={task.id}><TaskCapLine task={task} /></li>)}</ul>
                    </div>
                  )}
                  <div className="team-rename">
                    <Renamable customer={project.rawCustomer} customerName={customerName} onRenameCustomer={onRenameCustomer}>
                      <span className="tu-name tu-muted">Customer <bdi>{project.customer}</bdi></span>
                    </Renamable>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {(projects.length > shown.length || all) && projects.length > FIRST && (
        <button type="button" className="tu-link team-more" aria-expanded={all} onClick={() => onAll(!all)}>{all ? 'Show fewer' : `Show all ${projects.length}`}</button>
      )}
      {unsynced.length > 0 && !broken && <p className="tu-muted tu-small team-line"><Unsynced people={unsynced} /></p>}
    </section>
  )
}

/** Says which hours HRS has and this list, or this file, does not. */
export function Unsynced({ people }: { people: { id: string; name: string; minutes: number }[] }) {
  const first = [...people].sort((a, b) => b.minutes - a.minutes).slice(0, 3)
  return (
    <>
      {clock(total(people))} reported in HRS were not synced by the app and are not included: {first.map((person, index) => (
        <span key={person.id}>{index ? ', ' : ''}<bdi>{person.name}</bdi> {clock(person.minutes)}</span>
      ))}{people.length > first.length ? ` and ${people.length - first.length} more` : ''}
    </>
  )
}
