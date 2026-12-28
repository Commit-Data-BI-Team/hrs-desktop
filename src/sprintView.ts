import { clock } from './clock'
import { jiraRefusal } from './integrationEditor'
import { messageOf } from './loads'
import { PROGRAM } from './plainWords'
import { capPercent, capTone } from './projectUsage'
import { dayLabel } from './teamView'
import type { JiraSprint, JiraSprintIssue, SupabaseSprintTaskUsage } from './types/hrs'

// What the Sprint screen says, as pure functions: dates as the rest of the app writes them, the budget of a task, and
// what a refusal of Jira or of the team data means for the person in front of it.

/**
 * The hours of one shared task during the sprint, and the minutes everybody reported on the whole
 * task in all months: absent while they load, null when they are unavailable.
 */
export type SprintTaskHours = SupabaseSprintTaskUsage & { totalMinutes?: number | null }

export function dateInIsrael(value: string | null | undefined) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find(item => item.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

const yearOf = (date: string) => date.slice(0, 4)
/** 23 Dec */
const dayOf = (date: string) => dayLabel(date).slice(4)

/** 13–31 Dec, 29 Nov – 12 Dec. A year is said only when it is not this one, and once when both days share it. */
export function sprintSpan(start: string | null, end: string | null, today: string) {
  const year = (date: string) => (yearOf(date) === yearOf(today) ? '' : ` ${yearOf(date)}`)
  if (!start || !end || start === end) {
    const day = end ?? start
    return day ? `${start === end ? '' : end ? 'until ' : 'from '}${dayOf(day)}${year(day)}` : 'no dates'
  }
  const first = start.slice(0, 7) === end.slice(0, 7)
    ? `${Number(start.slice(8))}–`
    : `${dayOf(start)}${yearOf(start) === yearOf(end) ? '' : year(start)} – `
  return first + dayOf(end) + year(end)
}

/** How long the sprint still runs. Empty when Jira has no end for it. */
export function sprintLeft(sprint: Pick<JiraSprint, 'state' | 'endDate'>, today: string) {
  if (sprint.state === 'closed') return 'ended'
  const end = dateInIsrael(sprint.endDate)
  if (!end) return ''
  const days = Math.round((Date.parse(end) - Date.parse(today)) / 86_400_000)
  if (days < 0) return 'ended, still open in Jira'
  return days === 0 ? 'ends today' : `${days} ${days === 1 ? 'day' : 'days'} left`
}

/** Tue 22 Dec, 14:05. */
export function momentLabel(value: string | null | undefined, today: string) {
  const date = dateInIsrael(value)
  if (!value || !date) return ''
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' }).format(new Date(value))
  return `${dayLabel(date)}${yearOf(date) === yearOf(today) ? '' : ` ${yearOf(date)}`}, ${time}`
}

/**
 * What the whole task may take, in minutes. Without a budget of its own the Jira estimate counts, because
 * it covers the whole issue as well. A budget of zero is no budget, as on the server.
 */
export function taskBudget(issue: JiraSprintIssue, usage: SprintTaskHours) {
  const own = Math.max(0, usage.budgetSeconds ?? 0)
  return { minutes: Math.round((own || Math.max(0, issue.estimateSeconds || 0)) / 60), estimated: !own }
}

/** The whole task against its budget. The hours of one sprint are never subtracted from it. */
export function budgetUse(issue: JiraSprintIssue, usage: SprintTaskHours) {
  const { minutes, estimated } = taskBudget(issue, usage)
  const total = usage.totalMinutes
  const used = typeof total === 'number' ? Math.round(total) : total
  const percent = capPercent(used, minutes)
  /** Minutes until the budget is used up, below zero when it is passed, null when nothing is known. */
  const left = percent === null ? null : minutes - (used ?? 0)
  return { minutes, estimated, used, percent, tone: capTone(percent), left }
}

/** 7:00 / 8:00. What still loads is "…"; what could not be loaded is said in words, so no number looks right by mistake. */
export function usedOf(used: number | null | undefined, budget: number) {
  if (used === null) return budget ? `Unavailable, budget ${clock(budget)}` : 'Unavailable'
  const hours = used === undefined ? '…' : clock(used)
  return budget ? `${hours} / ${clock(budget)}` : hours
}

export type SprintProblem = {
  text: string
  /** Trying again does not help: this sign-in in Settings has to be renewed. */
  settings?: 'jira' | 'team'
}

const CODES: [RegExp, string, SprintProblem['settings']?][] = [
  [/^JIRA_AUTH_REQUIRED|^JIRA 401/, 'Jira did not accept the sign-in.', 'jira'],
  [/^JIRA_REQUEST_TIMEOUT/, 'Jira took too long to answer.'],
  [/^JIRA 403/, 'Your Jira user has no permission for it.'],
  [/^JIRA 404/, 'Jira did not find it.'],
  [/^JIRA 429/, 'Jira is busy at the moment.'],
  [/^JIRA 5\d\d/, 'Jira has a problem at the moment.'],
  [/^JIRA \d+/, 'Jira did not accept it.'],
  [/^No Jira transition .*progress/i, 'Jira offers no step from its status to In progress.'],
  [/^No Jira transition .*done/i, 'Jira offers no step from its status to Done.'],
  [/^No Jira transition/i, 'Jira offers no such step from its status.'],
  [/^No Jira Scrum boards/i, 'Jira has no sprint board for your projects.'],
  [/^No active or past Jira sprints/i, 'Jira has no active or past sprint.'],
  [/not enabled for HRS sprint/i, 'This Jira project is not set up in this app.'],
  [/report hours on this task/i, 'Report hours on this task first.'],
  [/profile is not linked/i, 'Your account has no employee number yet. Ask an administrator.'],
  [/authentication is required|auth required|jwt|refresh token/i, 'The team data needs a new sign-in.', 'team'],
  [/^Only managers/i, 'Only a manager can move work items.'],
  [/^Every reporting employee/i, 'Not everybody who reported hours has confirmed it yet.'],
  [/not linked to this Jira issue/i, 'Its shared task belongs to another work item.'],
  [/not installed|migration/i, 'It is not set up yet. Ask an administrator.']
]

/** What went wrong, in plain words. Codes, JSON and pages of a server are never shown. */
export function sprintProblem(reason: unknown, service = 'Jira'): SprintProblem {
  const message = messageOf(reason)
  // Jira says which field it misses. Its other refusals have a sentence of their own below.
  const refusal = /^JIRA 4(?!01|03|04|29)\d\d/.test(message) ? jiraRefusal(message) : ''
  if (refusal) return { text: refusal }
  const known = CODES.find(([code]) => code.test(message))
  if (known) return { text: known[1], ...(known[2] ? { settings: known[2] } : {}) }
  if (/fetch failed|network|offline|ENOTFOUND|ECONN|EAI_AGAIN|timed? ?out|too long/i.test(message)) return { text: `${service} cannot be reached.` }
  // A sentence may be shown as it is; names from the code or the database and parts of a page may not.
  const readable = message.length <= 160 && /^\p{L}.* \S/u.test(message) && !PROGRAM.test(message) && !/\w_\w|^(?:Unknown error|Invalid|No handler|String too)\b/.test(message)
  return { text: readable ? message.replace(/[^.!?]$/, '$&.') : `${service} did not answer as expected.` }
}

/** What to say about the sprints that Jira did not give this time. A project that it always refuses is not one of them. */
export function missingSprints(boards: PromiseSettledResult<unknown>[], sprints: PromiseSettledResult<unknown>[]): SprintProblem | undefined {
  const failed = (results: PromiseSettledResult<unknown>[]) => results.flatMap(result => (result.status === 'rejected' ? [result.reason as unknown] : []))
  const none = failed(sprints).length === sprints.length
  const reasons = [...failed(sprints), ...failed(boards)].filter(reason => none || !/^JIRA 4(?!29)/.test(messageOf(reason)))
  if (!reasons.length) return undefined
  const problem = sprintProblem(reasons[0])
  return { ...problem, text: `${none ? 'The list of sprints was not refreshed.' : 'Some sprints did not load.'} ${problem.text}` }
}
