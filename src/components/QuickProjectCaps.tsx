import { useId, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { glide, Tick } from './motion'
import { Names } from './Names'
import { Renamable, type Naming } from './Renamable'
import { clock } from '../clock'
import type { ProjectMission } from '../types/hrs'
import type { Goal } from '../commitments'
import { NOT_SET_UP } from '../plainWords'
import { projectNames } from '../monthModel'
import { capPercent, capTone, useProjectUsage } from '../projectUsage'
import { getGlobalProjectCapMinutes, getSharedProjectKey } from '../sharedProjects'
import type { Cap } from './CapNotes'
import './QuickProjectCaps.css'

type OwnRow = { date: string; customer: string; project: string; minutes: number; task: string; taskId: string | null; missionId: string | null }
type QuickProjectCapsProps = Partial<Naming> & {
  month: string
  /** The Israel calendar day. In a month that is over nothing is "left" any more, it is short. */
  today: string
  owner: string
  rows: OwnRow[]
  missions: ProjectMission[]
  revision: unknown
  taskUsage: Record<string, { usedSeconds: number }>
  goals?: Goal[]
  /** Why my allocations could not be read. A row without a goal then does not mean that there is none. */
  goalsError?: string
  onRetryGoals?: () => void
  /** True while the user writes a report: only the title line stays, and a click opens the list anyway. */
  folded?: boolean
  /** The cap of a project, or of its shared task, as it can be changed. */
  capOf?: (customer: string, project: string, taskId?: string) => Cap | null
  onCap?: (cap: Cap, used: number | null) => void
}
type TaskLine = { key: string; /** The shared task that it is. */ id?: string; name: string; minutes: number; capMinutes: number | null; usedMinutes: number | null }
type ProjectLine = { key: string; customer: string; project: string; minutes: number; capMinutes: number | null; tasks: TaskLine[] }

const MAX_PROJECTS = 6
const NO_GOALS: Goal[] = []
const GOAL_TONE: Record<string, string> = { Behind: 'is-warn', Complete: 'is-ok', 'Starts later': 'is-later' }
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const fold = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
const isPositive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0
const isUsage = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0
const isLive = (mission: ProjectMission) => Boolean(mission.shared) && !mission.archivedAt && mission.status !== 'archived'
const byHours = (a: { minutes: number }, b: { minutes: number }) => b.minutes - a.minutes


/** Reported for a day of the open month that is still to come. My month and Team leave it out of their totals too. */
const isLater = (row: OwnRow, today: string) => text(row.date) > today && text(row.date).startsWith(today.slice(0, 7))

// Own rows only: every positive entry of the displayed month is counted exactly once per project and once per task.
function buildProjects(month: string, today: string, rows: OwnRow[], missions: ProjectMission[], taskUsage: QuickProjectCapsProps['taskUsage']): ProjectLine[] {
  const shared = (missions ?? []).filter(mission => mission.shared)
  const live = shared.filter(isLive)
  const sharedById = new Map(shared.map(mission => [mission.id, mission] as const))
  const projects = new Map<string, ProjectLine>()
  const taskMaps = new Map<string, Map<string, TaskLine>>()
  for (const row of rows ?? []) {
    if (!row || !isPositive(row.minutes) || !text(row.date).startsWith(`${month}-`) || isLater(row, today)) continue
    const customer = text(row.customer)
    const projectName = text(row.project)
    const key = getSharedProjectKey(customer, projectName)
    let project = projects.get(key)
    let tasks = taskMaps.get(key)
    if (!project || !tasks) {
      const cap = getGlobalProjectCapMinutes(live, customer, projectName)
      project = { key, customer, project: projectName, minutes: 0, capMinutes: isPositive(cap) ? cap : null, tasks: [] }
      tasks = new Map<string, TaskLine>()
      projects.set(key, project)
      taskMaps.set(key, tasks)
    }
    project.minutes += row.minutes
    // A shared task is recognised only through an explicit missionId that belongs to this very project.
    const mission = row.missionId ? sharedById.get(row.missionId) : undefined
    const mapped = mission && getSharedProjectKey(mission.customerName, mission.projectName ?? '') === key ? mission : undefined
    const label = text(row.task)
    const taskKey = mapped ? `m:${mapped.id}` : row.taskId || row.missionId ? `t:${row.taskId ?? ''}:${row.missionId ?? ''}` : `n:${fold(label)}`
    let task = tasks.get(taskKey)
    if (!task) {
      const capMinutes = mapped && isLive(mapped) && isPositive(mapped.cappedHours) ? mapped.cappedHours * 60 : null
      const used = mapped ? taskUsage?.[mapped.id]?.usedSeconds : undefined
      task = { key: taskKey, id: mapped?.id, name: (mapped && text(mapped.name)) || label || 'Untitled task', minutes: 0, capMinutes, usedMinutes: capMinutes !== null && isUsage(used) ? used / 60 : null }
      tasks.set(taskKey, task)
    }
    task.minutes += row.minutes
  }
  return Array.from(projects.values())
    .map(project => ({
      ...project,
      tasks: Array.from(taskMaps.get(project.key)?.values() ?? []).sort((a, b) => Number(b.capMinutes !== null) - Number(a.capMinutes !== null) || byHours(a, b)),
    }))
    .sort(byHours)
}

// Personal commitment goals join the cards by canonical project key. A commitment with no entries this month
// gets a zero-hour card after the logged projects; with no goals the list is returned untouched.
function withGoals(projects: ProjectLine[], goals: Goal[], missions: ProjectMission[]): { projects: ProjectLine[]; goalByKey: Map<string, Goal> } {
  const goalByKey = new Map<string, Goal>()
  for (const goal of goals ?? []) {
    if (!goal || typeof goal.key !== 'string' || !goal.key || goalByKey.has(goal.key)) continue
    goalByKey.set(goal.key, goal)
  }
  if (!goalByKey.size) return { projects, goalByKey }
  const listed = new Set(projects.map(project => project.key))
  const live = (missions ?? []).filter(isLive)
  const extra: ProjectLine[] = []
  for (const goal of goalByKey.values()) {
    if (listed.has(goal.key)) continue
    const customer = text(goal.customer)
    const projectName = text(goal.project)
    const cap = getGlobalProjectCapMinutes(live, customer, projectName)
    extra.push({ key: goal.key, customer, project: projectName, minutes: 0, capMinutes: isPositive(cap) ? cap : null, tasks: [] })
  }
  if (!extra.length) return { projects, goalByKey }
  const targetOf = (line: ProjectLine) => {
    const target = goalByKey.get(line.key)?.target
    return isPositive(target) ? target : 0
  }
  extra.sort((a, b) => targetOf(b) - targetOf(a))
  return { projects: [...projects, ...extra], goalByKey }
}

// How full a cap is. Everybody uses it up over all months (the server counts from the day the cap was set or the
// task was created), so it is never compared with the hours of one month. Unknown hours are said in words: they
// never look like zero or like a full bar.
function CapBar({ label, name, cap, used }: { label: 'Cap' | 'Task cap'; name: string; cap: number; used: number | null | undefined }) {
  const percent = capPercent(used, cap)
  const full = `${label === 'Cap' ? 'Project' : 'Task'} cap for ${name}`
  if (percent === null) {
    const state = used === undefined ? 'loading' : 'unavailable'
    return (
      <span className="quick-project-capbar" title={`${full}: ${clock(cap)}, the hours used are ${state === 'loading' ? 'still loading' : 'unavailable right now'}`}>
        {label}
        {state === 'loading' ? <span className="tu-bar is-mini" role="img" aria-label={`${full}: loading`} /> : null}
        <span className="quick-project-percent">{state === 'loading' ? '…' : state}</span>
      </span>
    )
  }
  const tone = capTone(percent)
  const value = `${clock(used ?? 0)} of ${clock(cap)}, ${percent}%, used by everyone since the ${label === 'Cap' ? 'cap was set' : 'task was created'}`
  return (
    <span className={`quick-project-capbar is-${tone}`} title={`${full}: ${value}`}>
      {label}
      <span className="tu-bar is-mini" role="meter" aria-label={full} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, percent)} aria-valuetext={value}>
        <i style={{ width: `${Math.min(100, percent)}%` }} />
      </span>
      <span className={`quick-project-percent${percent > 100 ? ' tu-bad' : ''}`}>{percent}%</span>
    </span>
  )
}

/** The cap of one shared task with its hours, also under the task that was chosen in Manual report. */
export function TaskCap({ name, cap, used, change }: { name: string; cap: number; used: number | null; change?: ReactNode }) {
  if (used === null) return <span className="quick-project-under">Task cap {clock(cap)} · the hours used are unavailable right now {change}</span>
  return (
    <span className="quick-project-under">
      <CapBar label="Task cap" name={name} cap={cap} used={used} />
      <span className="tu-num">{clock(used)} / {clock(cap)}</span>
      {change}
    </span>
  )
}

function GoalBar({ goal, name }: { goal: Goal; name: string }) {
  const percent = capPercent(goal.actual, goal.target) ?? 0
  const value = `${clock(goal.actual)} of ${clock(goal.target)}, ${percent}%, ${goal.status}`
  return (
    <span
      className={`tu-bar is-mini quick-project-goal ${GOAL_TONE[goal.status] ?? ''}`}
      role="meter"
      aria-label={`My goal for ${name}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.min(100, percent)}
      aria-valuetext={value}
      title={`My hours against my goal for this month: ${value}`}
    >
      <i style={{ width: `${Math.min(100, percent)}%` }} />
    </span>
  )
}

function goalLeft(goal: Goal, monthOver: boolean) {
  const left = Math.round(goal.target - goal.actual)
  if (left <= 0) return 'Goal reached'
  if (monthOver) return `${clock(left)} short of the goal`
  const days = Math.max(0.1, Math.round(goal.daysLeft * 10) / 10)
  return `${clock(left)} left${goal.daysLeft > 0 ? ` ≈ ${days} workday${days === 1 ? '' : 's'}` : ''}`
}

/** What one click adds: everything behind the two bars in words, and the tasks. */
function Details({ project, name, goal, outside, used, monthOver, capOf, onCap, customerName, onRenameCustomer }: Pick<QuickProjectCapsProps, 'capOf' | 'onCap' | keyof Naming> & { project: ProjectLine; name: string; goal?: Goal; outside: number; used: number | null | undefined; monthOver: boolean }) {
  const facts: [term: string, value: ReactNode][] = []
  // Who set a cap or is a manager changes it here.
  const change = (spent: number | null | undefined, taskId?: string) => {
    const cap = onCap && capOf?.(project.customer, project.project, taskId)
    return cap?.mine ? <button type="button" className="tu-link" aria-label={`Change the cap of ${cap.name}`} onClick={() => onCap!(cap, spent ?? null)}>Change</button> : null
  }
  if (goal) {
    const share = `${Math.round(goal.percent * 100) / 100}% of my time`
    if (goal.target > 0) {
      facts.push(['My goal', <>{capPercent(goal.actual, goal.target)}% · <span className={goal.status === 'Behind' ? 'tu-warn' : undefined}>{goal.status}</span> · {share}</>])
      if (!monthOver && goal.expected > 0 && goal.expected < goal.target) facts.push(['Expected', `${clock(goal.expected)} by today`])
    } else facts.push(['My goal', `${share}, no goal hours in this month`])
    if (goal.future > 0) facts.push(['Planned', `${clock(goal.future)} already reported for later days`])
    // Hours before or after the dates of my allocation count for the month but not for the goal. One minute is only rounding.
    if (goal.target > 0 && outside > 0) {
      facts.push(['To the goal', goalLeft(goal, monthOver)])
      facts.push(['Outside goal', `${clock(outside)} before or after the goal dates`])
    }
  }
  if (project.capMinutes !== null) {
    const cap = project.capMinutes, known = capPercent(used, cap) !== null, left = Math.round(cap - (used ?? 0))
    const state = !known ? `${clock(cap)} · ${used === undefined ? 'loading the hours used…' : 'the hours used are unavailable right now'}`
      : <>{clock(used ?? 0)} / {clock(cap)} · {left >= 0 ? `${clock(left)} left` : <span className="tu-bad">{clock(-left)} over</span>}</>
    facts.push(['Project cap', <>{state} {change(used)}</>])
    if (known) facts.push(['Counted', 'Everybody, since the cap was set'])
  }
  return (
    <>
      {facts.length > 0 && (
        <dl className="quick-project-facts">
          {facts.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {project.tasks.length > 0 && (
        <ul className="quick-project-tasks" aria-label={`My tasks in ${name}`}>
          {project.tasks.map(task => (
            <li key={task.key} className={task.capMinutes !== null ? 'has-cap' : undefined}>
              <span className="quick-project-task">
                <bdi>{task.name}</bdi>
                <span className="tu-num tu-end" title="My hours this month">{clock(task.minutes)}</span>
              </span>
              {task.capMinutes !== null && <TaskCap name={task.name} cap={task.capMinutes} used={task.usedMinutes} change={task.id && change(task.usedMinutes, task.id)} />}
            </li>
          ))}
        </ul>
      )}
      {project.customer && customerName && onRenameCustomer && (
        <Renamable customer={project.customer} customerName={customerName} onRenameCustomer={onRenameCustomer}>
          {/* The name that HRS keeps, once there is another one. */}
          {customerName(project.customer) !== project.customer && <span className="tu-muted">In HRS: <bdi>{project.customer}</bdi></span>}
        </Renamable>
      )}
    </>
  )
}

// The cap of my tasks that is closest to its end, with the hours it is based on. Unknown hours never win.
function fullestTask(tasks: TaskLine[]) {
  let best: { task: TaskLine; cap: number; percent: number } | null = null
  for (const task of tasks) {
    const percent = task.capMinutes === null ? null : capPercent(task.usedMinutes, task.capMinutes)
    if (percent !== null && task.capMinutes !== null && percent > (best?.percent ?? -1)) best = { task, cap: task.capMinutes, percent }
  }
  return best
}

type ProjectRowProps = Pick<QuickProjectCapsProps, 'capOf' | 'onCap' | keyof Naming> & {
  project: ProjectLine
  goal?: Goal
  /** My minutes of the month before or after the dates of my allocation. */
  outside: number
  /** All-time minutes of the project: undefined while they load, null when they are unavailable. */
  used: number | null | undefined
  monthOver: boolean
  isOpen: boolean
  onToggle: () => void
}

function ProjectRow({ project, goal, outside, used, monthOver, isOpen, onToggle, capOf, onCap, customerName, onRenameCustomer }: ProjectRowProps) {
  const detailId = useId()
  const names = projectNames(project.customer, project.project, customerName)
  const name = names.join(' / ')
  const target = goal && goal.target > 0 ? goal : null
  // The first line is always the month, so the lines add up to the title. A goal for a part of the month has its own numbers.
  const partly = target !== null && outside > 0
  const cap = project.capMinutes
  const task = fullestTask(project.tasks)
  // The project cap has the bar. A task of mine that is closer to its own end is still named, in red.
  const taskFirst = cap !== null && task !== null && capTone(task.percent) === 'over' && task.percent > (capPercent(used, cap) ?? 0)
  return (
    <li className="quick-project-cap" data-glide>
      {/* The whole block opens the details; the button in it serves the keyboard and screen readers. */}
      <div className="quick-project-head" onClick={onToggle}>
        <button type="button" className="quick-project-toggle" aria-expanded={isOpen} aria-controls={isOpen ? detailId : undefined}>
          <Names names={names} whole={isOpen} />
          <span className="quick-project-hours tu-num tu-end" title={target && !partly ? 'My hours this month / my goal' : 'My hours this month'}>
            {clock(project.minutes)}
            {target && !partly && <span className="tu-muted"> / {clock(target.target)}</span>}
          </span>
          <i className="tu-chevron is-end" aria-hidden="true" />
        </button>
        {(target || cap !== null || task) && (
          <div className="quick-project-under">
            {cap !== null
              ? <CapBar label="Cap" name={name} cap={cap} used={used} />
              : task && <CapBar label="Task cap" name={task.task.name} cap={task.cap} used={task.task.usedMinutes} />}
            {taskFirst && (
              <span className="tu-num tu-bad" title={`${task.task.name}: ${clock(task.task.usedMinutes ?? 0)} of ${clock(task.cap)} used`}>Task {task.percent}%</span>
            )}
            {target && (
              <span className="quick-project-left tu-num tu-end">
                <GoalBar goal={target} name={name} />
                {partly ? `Goal ${clock(target.actual)} / ${clock(target.target)}` : goalLeft(target, monthOver)}
              </span>
            )}
          </div>
        )}
      </div>
      {isOpen && (
        <div id={detailId} className="tu-inside quick-project-details">
          <Details project={project} name={name} goal={goal} outside={outside} used={used} monthOver={monthOver} capOf={capOf} onCap={onCap} customerName={customerName} onRenameCustomer={onRenameCustomer} />
        </div>
      )}
    </li>
  )
}

export function QuickProjectCaps({ month, today, owner, rows, missions, revision, taskUsage, goals, goalsError = '', onRetryGoals, folded = false, capOf, onCap, customerName, onRenameCustomer }: QuickProjectCapsProps) {
  const baseId = useId()
  const built = useMemo(() => buildProjects(month, today, rows, missions, taskUsage), [month, today, rows, missions, taskUsage])
  const later = useMemo(
    () => (rows ?? []).reduce((sum, row) => sum + (row && isPositive(row.minutes) && text(row.date).startsWith(`${month}-`) && isLater(row, today) ? row.minutes : 0), 0),
    [month, today, rows]
  )
  // Without goals this is the very same list, so totals, caps and usage requests behave exactly as before.
  const { projects, goalByKey } = useMemo(() => withGoals(built, goals ?? NO_GOALS, missions), [built, goals, missions])
  const capped = useMemo(() => projects.filter(project => project.capMinutes !== null), [projects])
  // Asked here and not in the list, so folding the box never asks again.
  const usage = useProjectUsage(`${owner}\n${month}`, capped, revision)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [all, setAll] = useState(false)
  // A click on the title opens a folded box until the next time it is folded.
  const [wasFolded, setWasFolded] = useState(folded)
  const [peek, setPeek] = useState(false)
  if (folded !== wasFolded) {
    setWasFolded(folded)
    setPeek(false)
  }

  if (!projects.length && later <= 0) return null
  const monthOver = month < today.slice(0, 7)
  // Where allocations were never set up nobody has goals, so there is nothing to miss or to retry.
  const goalsFailed = Boolean(goalsError) && !NOT_SET_UP.test(goalsError)
  const shown = !folded || peek
  const title = (
    <>
      <span id={`${baseId}-title`} className="tu-title">My projects</span>
      <span className="quick-project-total tu-num tu-end" title="My hours this month">
        <strong><Tick>{clock(projects.reduce((sum, project) => sum + project.minutes, 0))}</Tick></strong>
      </span>
    </>
  )

  return (
    <section className="tu tu-card quick-project-caps" aria-labelledby={`${baseId}-title`}>
      {folded ? (
        <button type="button" className="tu-open quick-project-title" aria-expanded={shown} aria-controls={shown ? `${baseId}-list` : undefined} onClick={() => glide(() => setPeek(value => !value))}>
          {title}
          <i className="tu-chevron is-end" aria-hidden="true" />
        </button>
      ) : (
        <div className="quick-project-title">{title}</div>
      )}
      {shown && (
        <ul id={`${baseId}-list`} className="quick-project-list">
          {(all ? projects : projects.slice(0, MAX_PROJECTS)).map(project => {
            const key = `${owner}\n${month}\n${project.key}`
            const goal = goalByKey.get(project.key)
            // In a month that has not started all hours are planned ones. One minute is only rounding.
            const outside = goal ? Math.round(project.minutes) - goal.actual - (month > today.slice(0, 7) ? goal.future : 0) : 0
            return (
              <ProjectRow
                key={project.key}
                project={project}
                goal={goal}
                outside={outside > 1 ? outside : 0}
                used={usage[project.key]}
                monthOver={monthOver}
                isOpen={Boolean(open[key])}
                capOf={capOf}
                onCap={onCap}
                customerName={customerName}
                onRenameCustomer={onRenameCustomer}
                onToggle={() => glide(() => setOpen(previous => ({ ...previous, [key]: !previous[key] })))}
              />
            )
          })}
        </ul>
      )}
      {shown && projects.length > MAX_PROJECTS && (
        <div className="quick-project-last" data-glide>
          <button type="button" className="tu-link" aria-expanded={all} onClick={() => glide(() => setAll(value => !value))}>
            {all ? 'Show fewer' : `Show all ${projects.length}`}
          </button>
        </div>
      )}
      {shown && later > 0 && <p className="quick-project-last tu-muted" data-glide>{clock(later)} more reported for later days</p>}
      {shown && goalsFailed && (
        <p className="quick-project-last tu-muted" data-glide>
          My goals could not be loaded.
          {onRetryGoals && <button type="button" className="tu-link" onClick={onRetryGoals}>Try again</button>}
        </p>
      )}
    </section>
  )
}
