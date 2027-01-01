import dayjs from 'dayjs'
import { hoursOnly } from './dayIntegrity'
import type { Author } from './people'
import { dayFingerprint, type JiraDeleteTarget } from './reportDeletion'
import { refused } from './waiting'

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

/** Every change of the links is made on what is stored by then, one after the other. A save and a change that waited can run side by side,
    and none of them takes the link of the other one away. What could not be stored is made again with the next change. */
export function linkKeeper(read: () => Promise<Links>, write: (links: Links) => Promise<unknown>) {
  let last: Promise<unknown> = Promise.resolve(), open: ((links: Links) => Links)[] = []
  return (change: (links: Links) => Links): Promise<Links> => {
    const job = last.then(async () => {
      open.push(change)
      const next = open.reduce((links, each) => each(links), await read())
      await write(next)
      open = []
      return next
    })
    last = job.catch(() => {})
    return job
  }
}

/** The reports of a day, each with the worklog it is linked to. */
export const withWorklogs = <T extends Report>(rows: T[], date: string, entries: Links) =>
  rows.map(row => ({ ...row, worklogId: findJiraLoggedEntry(entries, row, date)?.entry.worklogId }))

type Update = {
  issueKey: string; worklogId: string; seconds: number; comment: string; expectedAccount: string; authorId?: string
  started?: string; previousStarted?: string
}
// A report that went to another task can belong to another Jira issue. One worklog is added to the new issue, and only then the old one
// is deleted, so Jira never misses these hours. issue null = the new task has none, so nothing is added.
export type JiraMove = {
  issue: string | null; started: string; row: Report
  /** delete: the old worklog is there. deleting: perhaps. add, adding: it is gone, or there never was one. */
  step: 'delete' | 'deleting' | 'add' | 'adding'
  /** The new worklog as long as the old one may be there. back: it is taken back, because the old one cannot be deleted. kept: it is gone again. */
  copy?: 'sent' | 'refused' | 'there' | 'back' | 'kept'
  /** What Jira said about the old one. */
  why?: string
}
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

// HRS may keep only the hours of a report it was sent with times, and it writes blanks in its own way.
export const isReport = (kept: Report, sent: Report) => kept.taskId === sent.taskId && kept.hours_HHMM === sent.hours_HHMM &&
  text(kept.comment) === text(sent.comment) && (!kept.from || hoursOnly(kept) || (kept.from === sent.from && kept.to === sent.to))
// Until Jira has followed the last move of a report, another edit of it would leave a worklog behind.
export function hasPendingMove(store: Storage, whose: Whose, date: string, report: Report) {
  return pendingJiraEdits(store, whose).some(edit => edit.date === date && !!edit.move && isReport(report, edit.move.row))
}
// The key of a move that only adds: there is no worklog to replace yet. One HRS task has one report at a time.
export const addOnly = (date: string, report: Report) => 'new:' + [date, report.taskId, report.from, report.to].join('|')

export type Worklog = { id?: string; authorId?: string | null; started?: string | null; seconds?: number | null; comment?: string | null }
type Old = { issueKey: string; worklogId: string; authorId?: string; expectedAccount: string; retryUncertain: boolean }
type MoveSteps = {
  // Whether the old worklog is still there. It throws when it may not be deleted: with a new one beside it the hours would count twice.
  there: (target: Old) => Promise<boolean>
  remove: (target: Old) => Promise<boolean>
  // Deletes the new worklog again.
  back: (target: Old) => Promise<boolean>
  // On a retry: the worklog that the report has by now, because it was deleted and logged again since.
  linked: () => Promise<string | undefined>
  // On a retry: the day as HRS has it now. A report that was changed or deleted since gets no worklog.
  day: () => Promise<Report[]>
  // The user's own worklogs on an issue that no other report is linked to.
  own: (issueKey: string) => Promise<Worklog[]>
  add: (worklog: { issueKey: string; started: string; seconds: number; comment: string }) => Promise<string | undefined>
  link: (link: Link) => Promise<void>
}
/** A change that waited is given up with these: only a person can tell what Jira has to say now. */
export const REPORT_CHANGED = 'JIRA_REPORT_CHANGED', HAS_HOURS = 'JIRA_HAS_HOURS'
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
  const mark = (change: Partial<JiraMove>) => { move = { ...move, ...change }; store.setItem(key, JSON.stringify({ ...edit, move })) }
  const { issueKey, worklogId, authorId, expectedAccount, seconds, comment } = edit, { issue, started, row } = move
  const old = () => move.step === 'delete' || move.step === 'deleting'
  const target = (): Old => ({ issueKey, worklogId, authorId, expectedAccount, retryUncertain: move.step === 'deleting' })
  const gone = () => mark({ step: move.copy === 'sent' ? 'adding' : 'add', copy: undefined })
  const remove = async () => {
    const what = target()
    mark({ step: 'deleting' })
    try {
      if (await steps.remove(what) !== true)
        throw Error('JIRA_DELETE_UNCERTAIN: Jira did not confirm the deletion.')
    } catch (error) {
      // A refusal is not a lost answer.
      if (!what.retryUncertain && !/JIRA_DELETE_UNCERTAIN/.test(String(error))) mark({ step: 'delete' })
      throw error
    }
    gone()
  }
  // The old issue can refuse the deletion although this account may delete there, for example because the issue is closed. Then the new
  // worklog goes again, so the hours count once. That is written down first: from then on the old one stays, whatever the answer is.
  const takeBack = async () => {
    const { why } = move, copy = await steps.linked()
    if (copy !== worklogId) {
      try {
        if (copy && await steps.back({ ...target(), issueKey: issue!, worklogId: copy, retryUncertain: true }) !== true)
          throw Error('JIRA_DELETE_UNCERTAIN: Jira did not confirm the deletion.')
      } catch (error) {
        if (!refused(error)) throw error
        // Neither of them goes. Both stay, and both are named.
        mark({ copy: 'there', why: undefined })
        throw Error(why)
      }
      await steps.link({ issueKey, worklogId, loggedAt: new Date().toISOString() })
    }
    mark({ copy: 'kept', why: undefined })
    throw Error(why)
  }
  const removeLast = async () => {
    const unsure = move.step === 'deleting'
    try { await remove() } catch (error) {
      if (!issue || move.copy !== 'there' || !refused(error)) throw error
      // After a lost answer the old one can be gone. Then the new one is the only one, and it stays.
      if (unsure && !await steps.there(target()).catch(why => { if (refused(why)) return false; throw why })) throw error
      mark({ step: 'delete', copy: 'back', why: error instanceof Error ? error.message : String(error) })
      await takeBack()
    }
  }
  running.add(key)
  try {
    if (move.copy === 'back') await takeBack()
    // The list of links can still name the old worklog for this report. That is not the new one.
    if (issue && move.copy !== 'there' && (confirmed || [undefined, worklogId].includes(await steps.linked()))) {
      const reports = confirmed ? [] : await steps.day()
      // It was changed or deleted somewhere else. Nobody presses for this, so nothing is deleted or added on a guess.
      if (!confirmed && !reports.some(report => isReport(report, row))) throw Error(REPORT_CHANGED + ': ' + issue)
      if (old() && !await steps.there(target())) gone()
      // It arrived although its answer was lost, or the person added it while it waited.
      const mine = confirmed ? [] : (await steps.own(issue).catch(error => {
        // The new issue is gone, or this account does not see it: the same as when it refuses the worklog.
        if (old() && !move.copy && refused(error)) mark({ copy: 'refused' })
        throw error
      })).filter(log => log.id)
      const lost = mine.find(log => log.seconds === seconds &&
        Date.parse(log.started ?? '') === Date.parse(started) && text(log.comment) === text(comment))
      // Typed by hand it seldom says the very same. With a second one beside it the hours would count twice.
      const others = reports.filter(report => !isReport(report, row))
      const fits = lost ? [] : mine.filter(log => {
        const said = text(log.comment), [day, time] = clockAt(log.started, started)
        // It says what another report of this day says, and this one does not.
        if (said && !text(comment).includes(said) && others.some(report => log.seconds === lasts(report) && text(report.comment).includes(said))) return false
        return minute(log.started) === minute(started) || (day === edit.date && log.seconds === seconds && !others.some(report => report.from === time))
      })
      // The one at the very time first: another one may stand for the next report.
      const byHand = fits.find(log => minute(log.started) === minute(started)) ?? fits[0]
      if (byHand) {
        // From now on it stands for this report, so the next one that waits with as many hours does not stop at it as well.
        if (!old()) await steps.link({ issueKey: issue, worklogId: byHand.id, loggedAt: new Date().toISOString() })
        throw Error(HAS_HOURS + ': ' + issue)
      }
      mark(old() ? { copy: 'sent' } : { step: 'adding' })
      const added = lost ? lost.id : await steps.add({ issueKey: issue, started, seconds, comment }).catch(error => {
        if (old() && refused(error)) mark({ copy: 'refused' })
        throw error
      })
      await steps.link({ issueKey: issue, worklogId: added, loggedAt: new Date().toISOString() })
      if (old()) mark({ copy: 'there' })
    }
    if (old()) await removeLast()
    store.removeItem(key)
  } finally { running.delete(key) }
}

/** A change that Jira refuses is given up: nothing more is sent. How far it came is in the edit that comes back. */
export function leaveJiraEdit(store: Storage, edit: PendingJiraEdit) {
  const key = editKey(edit)
  if (running.has(key) || store.getItem(key) !== JSON.stringify(edit)) throw Error('This edit was replaced. Refresh pending updates.')
  store.removeItem(key)
  return edit
}

/** The links after a move was given up: as long as the old worklog may be there and no new one took its place, it belongs to the moved
    report. So the next change or deletion finds it, and its hours are not added a second time. */
export function keepOldWorklog(links: Links, { issueKey, worklogId, date, move }: PendingJiraEdit) {
  const stays = (move?.step === 'delete' || move?.step === 'deleting') && move.copy !== 'there'
  return stays && !findJiraLoggedEntry(links, move.row, date)?.entry.worklogId
    ? withJiraLoggedEntryAliases(links, move.row, date, { issueKey, worklogId, loggedAt: new Date().toISOString() }) : links
}

/** What a worklog says, or has to say for a report. started is null when HRS keeps only the hours. */
export type Said = { started: string | null; seconds: number; comment: string }
const minute = (time?: string | null) => Math.floor(Date.parse(time ?? '') / 60_000)
const lasts = ({ hours_HHMM }: Report) => { const [hours, minutes] = hours_HHMM.split(':').map(Number); return (hours * 60 + minutes) * 60 }
/** The day and the time that the clock showed where the report was written. The computer can be in another time zone now. */
function clockAt(time: string | null | undefined, written: string) {
  const at = minute(time) * 60_000, [, sign, hours, minutes] = /([+-])(\d\d):?(\d\d)$/.exec(written) ?? []
  if (!Number.isFinite(at)) return ['', '']
  return (sign ? new Date(at + Number(sign + 1) * (Number(hours) * 60 + Number(minutes)) * 60_000).toISOString() : dayjs(at).format('YYYY-MM-DDTHH:mm')).slice(0, 16).split('T')
}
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

/** `why` the change before this one is not in Jira, in plain words. */
export const jiraWaits = (why = 'Try again in a moment.') => 'Jira does not have the last change of this report yet. ' + why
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
  if (link?.worklogId && changing.includes(link.worklogId)) throw Error(jiraWaits())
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
