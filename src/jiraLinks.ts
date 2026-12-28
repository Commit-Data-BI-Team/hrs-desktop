import dayjs from 'dayjs'
import type { Author } from './people'
import { dayFingerprint, type JiraDeleteTarget } from './reportDeletion'

type Report = { taskId: number; hours_HHMM: string; comment: string; reporting_from: string; projectInstance: string; from?: string; to?: string }
type Link = { issueKey: string; loggedAt: string; worklogId?: string }
type Links = Record<string, Link>
type Match = { key: string; entry: Link }
const identity = (entry: Link) => JSON.stringify([entry.issueKey, entry.worklogId || null, entry.worklogId ? null : entry.loggedAt])

// A legacy slot only helps *reject* conflicting data; by itself it is not a link.
export function jiraSlotKey(r: Report, date: string) {
  return r.from && r.to ? 'slot:' + [date, r.taskId, r.from, r.to, r.hours_HHMM].join('|') : null
}
function fingerprint(r: Report, date: string) {
  return [date, r.taskId, r.hours_HHMM, r.comment || '', r.reporting_from || '', r.projectInstance || '']
}
export function getJiraTrackingKeys(r: Report, date: string) {
  const fields = fingerprint(r, date)
  const exact = 'report:v2:' + JSON.stringify(fields)
  return r.from && r.to ? ['timed:v2:' + JSON.stringify([...fields, r.from, r.to]), exact] : [exact]
}

export function findJiraLoggedEntry(entries: Links, r: Report, date: string, strict = false): Match | null {
  const keys = getJiraTrackingKeys(r, date)
  const timed = keys.length === 2
  const fail = (link: Link): never => {
    throw Object.assign(Error('Check Jira ' + link.issueKey + ' / ' + (link.worklogId || 'unknown ID') +
      ': conflicting or incomplete HRS link for ' + date + ' ' + (r.from || '') + ' ' + r.hours_HHMM + ' ' + r.comment +
      '. Nothing was changed.'), { link })
  }
  if (timed && entries[keys[0]]) {
    const entry = entries[keys[0]]
    if (strict && !entry.worklogId) fail(entry)
    return { key: keys[0], entry }
  }
  const legacySlot = jiraSlotKey(r, date)
  const slot = legacySlot && entries[legacySlot]
  const legacy = fingerprint(r, date).join('|')
  const candidates = [...keys, legacy].filter(key => entries[key]).map(key => ({ key, entry: entries[key] }))
  const match = candidates[0]
  const mismatchedSlot = slot && (!match || identity(slot) !== identity(match.entry))
  const conflict = match && (candidates.some(v => identity(v.entry) !== identity(match.entry)) ||
    (timed && Object.entries(entries).some(([key, entry]) =>
      (key.startsWith('timed:v2:') || (key.startsWith('slot:') && key !== legacySlot)) &&
      identity(entry) === identity(match.entry))))
  if (conflict || mismatchedSlot) {
    const suspect = slot || match.entry
    if (strict) fail(suspect)
    return null
  }
  if (strict) {
    if (match && (!match.entry.worklogId || !timed)) fail(match.entry)
    if (!match && timed) {
      // New links don't create slot aliases. A changed comment or changed
      // duration in a previously linked slot is still a conflict, not permission
      // to infer a different worklog from a similar comment elsewhere.
      const prefix = 'timed:v2:' + JSON.stringify([date, r.taskId]).slice(0, -1) + ','
      for (const [key, entry] of Object.entries(entries)) {
        if (!key.startsWith(prefix)) continue
        let values: unknown
        try { values = JSON.parse(key.slice('timed:v2:'.length)) } catch { fail(entry) }
        if (Array.isArray(values) && values[6] === r.from && values[7] === r.to) fail(entry)
      }
    }
  }
  return match ?? null
}

export function withJiraLoggedEntryAliases(entries: Links, report: Report, date: string, link: Link) {
  const next = { ...entries }
  const { issueKey, loggedAt, worklogId } = link
  for (const key of getJiraTrackingKeys(report, date)) next[key] = { issueKey, loggedAt, worklogId }
  return next
}

export function withoutJiraLoggedEntryAliases(entries: Links, match: Pick<Match, 'entry'>) {
  return Object.fromEntries(Object.entries(entries).filter(([, entry]) => identity(entry) !== identity(match.entry)))
}

/** The reports of a day, each with the worklog it is linked to. */
export const withWorklogs = <T extends Report>(rows: T[], date: string, entries: Links) =>
  rows.map(row => ({ ...row, worklogId: findJiraLoggedEntry(entries, row, date)?.entry.worklogId }))

type Update = {
  issueKey: string; worklogId: string; seconds: number; comment: string; expectedAccount: string; authorId?: string
  started?: string; previousStarted?: string
}
// A report that went to another task can belong to another Jira issue. Its old worklog is deleted and one is
// added to the new issue. issue null = the new task has none, so nothing is added.
export type JiraMove = { issue: string | null; started: string; row: Report; step: 'delete' | 'deleting' | 'add' | 'adding' }
export type PendingJiraEdit = Update & { date: string; owner: string; /** Who noted it. */ by?: Author; move?: JiraMove; /** What the worklog said before. */ mark?: string }
const allEdits = 'hrs.jira-edit.v1:'
const editKey = (edit: PendingJiraEdit) => allEdits + encodeURIComponent(edit.owner) + ':' + JSON.stringify([edit.expectedAccount, edit.issueKey, edit.worklogId])
/** An owner, or the question whether a change is meant. */
type Whose = string | ((edit: PendingJiraEdit) => unknown)
export function pendingJiraEdits(store: Storage, whose: Whose): PendingJiraEdit[] {
  const edits: PendingJiraEdit[] = []
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i)
    if (!key?.startsWith(allEdits)) continue
    const edit = JSON.parse(store.getItem(key) || 'null') as PendingJiraEdit | null
    if (edit && editKey(edit) === key && (typeof whose === 'string' ? edit.owner === whose : whose(edit))) edits.push(edit)
  }
  return edits
}
function checkEditDay({ started, previousStarted, date, move }: PendingJiraEdit) {
  if (move && move.started.slice(0, 10) !== date) throw Error('Jira edit times must match the original report day.')
  if (started === undefined && previousStarted === undefined) return
  if (typeof started !== 'string' || typeof previousStarted !== 'string' ||
      started.slice(0, 10) !== date || previousStarted.slice(0, 10) !== date)
    throw Error('Jira edit times must match the original report day.')
}
export async function queueJiraEdit(store: Storage, edit: PendingJiraEdit, waiting: PendingJiraEdit[] = []) {
  if (!edit.owner || !edit.expectedAccount || !edit.worklogId || !edit.issueKey) throw Error('Missing Jira edit identity.')
  checkEditDay(edit)
  store.setItem(editKey(edit), JSON.stringify(edit))
  // An older change of this worklog, or of the report that had this place, can wait since an earlier sign-in. Only the last one counts.
  for (const old of waiting) if (old.worklogId === edit.worklogId && editKey(old) !== editKey(edit)) store.removeItem(editKey(old))
  return edit
}
export async function retryJiraEdit(store: Storage, edit: PendingJiraEdit, send: (payload: Update) => Promise<boolean>) {
  const key = editKey(edit)
  const current = () => store.getItem(key) === JSON.stringify(edit)
  if (!current()) throw Error('This edit was replaced. Refresh pending updates.')
  checkEditDay(edit)
  const { issueKey, worklogId, expectedAccount, seconds, comment, authorId, started, previousStarted } = edit
  const timing = started === undefined ? {} : { started, previousStarted }
  if (await send({ issueKey, worklogId, expectedAccount, seconds, comment, authorId, ...timing }) !== true)
    throw Error('Jira did not confirm the worklog update.')
  if (current()) store.removeItem(key)
}

// HRS may keep only the hours of a report it was sent with times.
const isReport = (kept: Report, sent: Report) => kept.taskId === sent.taskId && kept.hours_HHMM === sent.hours_HHMM &&
  (kept.comment || '') === (sent.comment || '') && (!kept.from || (kept.from === sent.from && kept.to === sent.to))
// Until Jira has followed the last move of a report, another edit of it would leave a worklog behind.
export function hasPendingMove(store: Storage, whose: Whose, date: string, report: Report) {
  return pendingJiraEdits(store, whose).some(edit => edit.date === date && !!edit.move && isReport(report, edit.move.row))
}
// The key of a move that only adds: there is no worklog to replace yet. One HRS task has one report at a time.
export const addOnly = (date: string, report: Report) => 'new:' + [date, report.taskId, report.from, report.to].join('|')

export type Worklog = { id?: string; authorId?: string | null; started?: string | null; seconds?: number | null; comment?: string | null }
type MoveSteps = {
  remove: (target: { issueKey: string; worklogId: string; authorId?: string; expectedAccount: string; retryUncertain: boolean }) => Promise<boolean>
  // On a retry: whether the report has a worklog by now, because it was deleted and logged again since.
  linked: () => Promise<boolean>
  // On a retry: the day as HRS has it now. A report that was deleted since gets no worklog.
  day: () => Promise<Report[]>
  // The user's own worklogs on an issue that no other report is linked to.
  own: (issueKey: string) => Promise<Worklog[]>
  add: (worklog: { issueKey: string; started: string; seconds: number; comment: string }) => Promise<string | undefined>
  link: (link: Link) => Promise<void>
}
const running = new Set<string>()
const text = (value?: string | null) => (value ?? '').replace(/\s+/g, ' ').trim()
// Each step is written down before it is sent. After a lost answer the next run first looks at what Jira has,
// so a worklog is neither deleted twice nor added twice. HRS is never written here.
export async function runJiraMove(store: Storage, edit: PendingJiraEdit, steps: MoveSteps, confirmed = false) {
  const key = editKey(edit)
  if (!edit.move || store.getItem(key) !== JSON.stringify(edit)) throw Error('This edit was replaced. Refresh pending updates.')
  if (running.has(key)) throw Error('This Jira update is already running.')
  checkEditDay(edit)
  let move = edit.move
  const mark = (step: JiraMove['step']) => { move = { ...move, step }; store.setItem(key, JSON.stringify({ ...edit, move })) }
  running.add(key)
  try {
    if (move.step === 'delete' || move.step === 'deleting') {
      const { issueKey, worklogId, authorId, expectedAccount } = edit
      const retryUncertain = move.step === 'deleting'
      mark('deleting')
      try {
        if (await steps.remove({ issueKey, worklogId, authorId, expectedAccount, retryUncertain }) !== true)
          throw Error('JIRA_DELETE_UNCERTAIN: Jira did not confirm the deletion.')
      } catch (error) {
        // A refusal is not a lost answer.
        if (!retryUncertain && !/JIRA_DELETE_UNCERTAIN/.test(String(error))) mark('delete')
        throw error
      }
      mark('add')
    }
    const { issue, started, row } = move
    if (issue && (confirmed || !await steps.linked())) {
      // The change waits on: the report can come back, and only the user can give it up.
      if (!confirmed && !(await steps.day()).some(report => isReport(report, row)))
        throw Error('This report is no longer in HRS, so nothing was added to Jira ' + issue + '.' +
          (move.step === 'adding' ? ' Check that issue for a worklog of ' + edit.date + '.' : ''))
      const { seconds, comment } = edit
      const lost = move.step === 'adding' && (await steps.own(issue)).find(log => log.id && log.seconds === seconds &&
        Date.parse(log.started ?? '') === Date.parse(started) && text(log.comment) === text(comment))
      mark('adding')
      const worklogId = lost ? lost.id : await steps.add({ issueKey: issue, started, seconds, comment })
      await steps.link({ issueKey: issue, worklogId, loggedAt: new Date().toISOString() })
    }
    store.removeItem(key)
  } finally { running.delete(key) }
}

/** The user gives a waiting change up, and Jira stays as it is. Returned are the issues where a worklog without its report may be. */
export function leaveJiraEdit(store: Storage, edit: PendingJiraEdit): string[] {
  const key = editKey(edit)
  if (running.has(key) || store.getItem(key) !== JSON.stringify(edit)) throw Error('This edit was replaced. Refresh pending updates.')
  store.removeItem(key)
  const { issueKey, move } = edit
  return !move || move.step === 'add' ? [] : [move.step === 'adding' ? move.issue ?? issueKey : issueKey]
}

/** What a worklog says, or has to say for a report. started is null when HRS keeps only the hours. */
export type Said = { started: string | null; seconds: number; comment: string }
const minute = (time?: string | null) => Math.floor(Date.parse(time ?? '') / 60_000)
const says = (log: Worklog, said: Said) => log.seconds === said.seconds && text(log.comment) === text(said.comment) &&
  // The computer can be in another time zone now. What the clock showed is what the report says.
  (!said.started || minute(log.started) === minute(said.started) || log.started?.slice(0, 16) === said.started.slice(0, 16))
// What a worklog said when it was noted. A journal keeps no text of a report.
const markOf = (log: Worklog) =>
  dayFingerprint([{ taskId: 0, hours_HHMM: String(log.seconds), comment: text(log.comment), from: String(minute(log.started)) }])

/** Complete lists of Jira, or a failure. */
export type JiraLook = {
  /** The user's own worklogs on an issue, or everybody's. */
  issue: (issueKey: string, own: boolean) => Promise<Worklog[]>
  /** The user's own worklogs of the day on every issue. Only for a customer who is in Jira. */
  day?: () => Promise<(Worklog & { issueKey: string })[]>
}
// Null: Jira does not have the issue any more, or does not show it to this user.
const visible = (look: JiraLook, issueKey: string, own = true) => look.issue(issueKey, own).catch(error => {
  if (/\bJIRA 404\b/.test(String(error))) return null
  throw error
})

export const JIRA_WAITS = 'Jira still waits for the last change of this report. Retry it in Settings before changing it again.'
export type JiraSide = {
  /** The worklog of this report. It says what the report says. */
  target?: JiraDeleteTarget
  /** The stored link of this report. It goes with the report, also when Jira stays as it is. */
  link?: Link
  /** Only a person can tell what this is, so Jira stays as it is and HRS changes only after a yes. */
  ask?: string
  /** Issues where a worklog may stay behind. */
  left?: string[]
}
/**
 * What Jira has for a report that is changed or deleted in HRS. The stored number finds the worklog, and it is only touched as long as it
 * says what the report says. `others`: the other reports of the day, whose worklogs are never the one of this report.
 */
export async function jiraSideOf(report: Report, date: string, { links, others, changing, taken = [], issue, said, next }: {
  links: Links; others: Report[]; /** Worklogs that wait for a change of their report. */ changing: string[]; taken?: string[]
  /** The issue of its shared task. */ issue?: string | null; said: Said; /** After the edit. */ next?: Said
}, look: JiraLook): Promise<JiraSide> {
  const key = (row: Report) => getJiraTrackingKeys(row, date)[0]
  // Of two equal reports the one that stays keeps the worklog.
  if (others.some(row => key(row) === key(report))) return {}
  const theirs = others.flatMap(row => findJiraLoggedEntry(links, row, date)?.entry ?? [])
  let link: Link | undefined, sure = true
  try {
    const match = findJiraLoggedEntry(links, report, date, true)
    const loose = (row: Report) => fingerprint({ ...row, projectInstance: '' }, date).join('|')
    link = match?.entry
    sure = !match || match.key === key(report) || !others.some(row => loose(row) === loose(report))
  } catch (error) {
    link = (error as { link?: Link }).link
    if (!link) throw error
    sure = false
  }
  if (link && !sure && theirs.some(entry => identity(entry) === identity(link!))) link = undefined

  const at = link?.issueKey ?? issue
  if (link?.worklogId && changing.includes(link.worklogId)) throw Error(JIRA_WAITS)
  const own = at ? (await visible(look, at))?.map(log => ({ ...log, issueKey: at })) : await look.day?.() ?? []
  if (!own) return { link, ask: `Jira does not show ${at} any more.` }
  const unsure = (issueKey: string) => ({ link, ask: `Jira has a worklog that may belong to this report (${issueKey}).` })
  if (link?.worklogId) {
    const { issueKey, worklogId } = link
    const log = own.find(log => log.id === worklogId)
    if (log && sure && log.authorId) return says(log, said) || (next && says(log, next))
      ? { link, target: { issueKey, worklogId, authorId: log.authorId, mark: await markOf(log) } }
      : { link, ask: `Jira has other times or another comment for this report (${issueKey}).` }
    if (log || (await visible(look, issueKey, false))?.some(log => log.id === worklogId)) return unsure(issueKey)
  }
  // No link, or its worklog is gone. What looks the same can have been added by hand or on another computer.
  const held = [...changing, ...taken, ...theirs.map(entry => entry.worklogId)]
  const free = own.filter(log => log.id && !held.includes(log.id) && dayjs(minute(log.started) * 60_000).format('YYYY-MM-DD') === date)
  const same = free.find(log => says(log, said))
  if (same) return unsure(same.issueKey)
  const near = free.filter(log => !(next && says(log, next)) && (at ? log.seconds === said.seconds || minute(log.started) === minute(said.started)
    : says(log, { ...said, started: null })))
  return { link, left: near.map(log => log.issueKey) }
}

/** A worklog that was noted before, as Jira has it now. hidden: Jira does not show its issue. */
export async function worklogNow({ issueKey, worklogId, mark }: JiraDeleteTarget, look: JiraLook, next?: Said) {
  const own = await visible(look, issueKey)
  const log = own?.find(log => log.id === worklogId)
  return !own ? 'hidden' : !log ? 'gone' : !mark || mark === await markOf(log) || (next && says(log, next)) ? 'same' : 'changed'
}
