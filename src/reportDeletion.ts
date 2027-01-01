import type { Author } from './people'
import { refused } from './waiting'

// HRS replaces an entire day. Journal only fingerprints and exact Jira IDs, never
// credentials or report text. A lost response is not evidence that a write failed.
export type JiraDeleteTarget = { issueKey: string; worklogId: string; authorId?: string; /** What it said when it was noted. */ mark?: string }
type JiraLink = { issueKey: string; loggedAt: string; worklogId?: string }
export type DeleteOwner = { profileId: string; employeeId: number }
export type DeleteJob = DeleteOwner & {
  date: string; selected: number[]; before: string; after: string
  by?: Author
  jiraAccount: string; targets: JiraDeleteTarget[]; completed: number
  phase: 'jira' | 'hrs-sent' | 'hrs-confirmed' | 'supabase'
  uncertain?: number
  // One mark for each report that goes or stays: they tell what HRS did when the day changed in another way since.
  removed?: Mark[]; kept?: string[]
  // unsure: a report like the deleted one is there, so Jira was not touched. left: issues where a worklog may remain.
  unsure?: boolean; left?: string[]
  // Links of the deleted reports whose worklog is gone or stays in Jira.
  loose?: JiraLink[]
}
type Mark = { taskId: number; hours: string; from: string; to: string; hash: string; worklogId?: string }
// Without a team account the deletion belongs to the sign-in at HRS.
export const hrsOwner = (session: string): DeleteOwner => ({ profileId: 'session-' + session, employeeId: 0 })
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const prefix = 'hrs.personal-delete.v1:'
const ownerPrefix = (owner: DeleteOwner) => prefix + encodeURIComponent(owner.profileId) + ':' + owner.employeeId + ':'
const key = (owner: DeleteOwner, date: string) => ownerPrefix(owner) + date
export function pendingDeleteDates(store: Storage, owner: DeleteOwner) {
  const p = ownerPrefix(owner)
  return Array.from({ length: store.length }, (_, i) => store.key(i) ?? '')
    .filter(k => k.startsWith(p)).map(k => k.slice(p.length)).sort()
}
/** The deletions that wait without a team account, each under its sign-in at HRS. */
export const signInDeletes = (store: Storage) => Array.from({ length: store.length }, (_, i) => store.key(i) ?? '')
  .filter(k => k.startsWith(prefix + 'session-')).flatMap(k => {
    try {
      const { profileId, employeeId, date } = JSON.parse(store.getItem(k) ?? '')
      return readDeleteJob(store, { profileId, employeeId }, date) ?? []
    } catch { return [] }
  })
export function readDeleteJob(store: Store, owner: DeleteOwner, date: string): DeleteJob | null {
  const raw = store.getItem(key(owner, date))
  if (!raw) return null
  const job: DeleteJob = JSON.parse(raw)
  if (job.profileId !== owner.profileId || job.employeeId !== owner.employeeId || job.date !== date ||
      !['jira','hrs-sent','hrs-confirmed','supabase'].includes(job.phase) || !Array.isArray(job.targets) ||
      job.targets.some(t => !t?.worklogId || !t.issueKey) ||
      (job.uncertain !== undefined && job.uncertain !== job.completed) ||
      [job.removed, job.kept, job.left, job.loose].some(list => list !== undefined && !Array.isArray(list)) ||
      !Array.isArray(job.selected) || !Number.isInteger(job.completed) || job.completed < 0 ||
      job.completed > job.targets.length) throw Error('Invalid pending deletion. No writes were attempted.')
  return job
}
type Report = { taskId: number; hours_HHMM: string; comment?: string; reporting_from?: string; projectInstance?: string; from?: string; to?: string }
export async function dayFingerprint(rows: Report[]) {
  const payload = rows.map(r => [r.taskId, r.hours_HHMM, r.comment || '', r.reporting_from || '',
    r.projectInstance || '', r.from || '', r.to || ''])
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)))
  return Array.from(new Uint8Array(raw), b => b.toString(16).padStart(2, '0')).join('')
}
export const deletionSelectionKey = (r: Report & { dateKey: string; dayIndex: number }) =>
  JSON.stringify([r.dateKey, r.dayIndex, r.taskId, r.hours_HHMM, r.comment, r.reporting_from, r.projectInstance, r.from, r.to])

// A report with the Jira worklog it is linked to.
type Linked = Report & { worklogId?: string }
type Steps = {
  store: Store; owner: DeleteOwner; date: string; by?: Author
  // Nobody can tell whether whoever is here now is the one who deleted.
  guessed?: boolean
  verifyOwner: () => Promise<void>; readDayHash: () => Promise<string>
  // The day as HRS has it now, and the worklogs that wait for a change of their report.
  readDay: () => Promise<{ rows: Linked[]; changing: string[] }>
  reconcile: () => Promise<void>
  // In the place of reconcile when another deletion of the day follows, which copies the day to Supabase.
  ended: (job: DeleteJob) => Promise<void>
  // later: not in one go with the deletion in HRS. 'left': the worklog is not the noted one any more, so it stays.
  deleteJira: (target: JiraDeleteTarget, expectedAccount: string, retryUncertain: boolean, later: boolean) => Promise<'left' | void>
}
type Selection = {
  selected: number[]; before: string; after: string
  removed?: Linked[]; kept?: Report[]
  resolveJira: () => Promise<{ account: string; targets: JiraDeleteTarget[]; left?: string[]; loose?: JiraLink[] }>
  writeDay: () => Promise<void>
}
const changed = 'The HRS day has changed. Look at it again and choose what to delete; no further deletion was attempted.'
const message = (e: unknown) => e instanceof Error ? e.message : String(e)

const rowFingerprint = (row: Report) => dayFingerprint([{ ...row, projectInstance: '' }])
async function marks({ removed, kept }: Selection): Promise<Pick<DeleteJob, 'removed' | 'kept'>> {
  return removed && kept ? {
    removed: await Promise.all(removed.map(async row => ({ taskId: row.taskId, hours: row.hours_HHMM,
      from: row.from || '', to: row.to || '', hash: await rowFingerprint(row), worklogId: row.worklogId }))),
    kept: await Promise.all(kept.map(rowFingerprint))
  } : {}
}
// What became of a deletion that HRS did not answer. HRS replaces the whole day, so one of its reports that is still
// there proves that nothing was deleted, whatever else happened to the day since.
async function outcome(job: DeleteJob, { rows, changing }: { rows: Linked[]; changing: string[] }, guessed?: boolean) {
  const rest = await Promise.all(rows.map(async row => ({ ...row, hash: await rowFingerprint(row) })))
  // The deleted reports are missing in the day of another person, too. Only one that stayed shows whose day it is.
  let known = !guessed
  for (const hash of job.kept ?? []) {
    const i = rest.findIndex(row => row.hash === hash)
    if (i >= 0) { rest.splice(i, 1); known = true }
  }
  const held = [...changing, ...rows.map(row => row.worklogId)]
  const removed = job.removed ?? []
  // The same report with another worklog was logged after the deletion.
  if (job.targets.some(target => held.includes(target.worklogId)) || removed.some(mark =>
    rest.some(row => row.hash === mark.hash && (!row.worklogId || row.worklogId === mark.worklogId)))) return 'not done'
  // A new report of the same task or time can be the deleted one, changed on the website: its worklog stays.
  const like = (mark: Mark, row: Report) => row.taskId === mark.taskId || (mark.from && mark.to && row.from && row.to
    ? row.from < mark.to && mark.from < row.to : row.hours_HHMM === mark.hours)
  return !known || !job.removed || removed.some(mark => rest.some(row => !row.worklogId && like(mark, row))) ? 'unsure' : 'done'
}

/** HRS deleted the reports and another Jira account has the worklogs: the person leaves them there, so that the deletion can end. */
export function leaveJiraTargets(store: Store, owner: DeleteOwner, date: string) {
  const job = readDeleteJob(store, owner, date)
  if (job?.phase !== 'hrs-confirmed') return
  const left = [...job.left ?? [], ...job.targets.slice(job.completed).map(target => target.issueKey)]
  store.setItem(key(owner, date), JSON.stringify({ ...job, phase: 'supabase', completed: job.targets.length, uncertain: undefined, left }))
}

// The app goes on by itself with a deletion that stopped. Without a selection it can finish the exact frozen Jira
// targets only after positive HRS confirmation; it can never initiate another HRS write.
export async function runDeletionDay(s: Steps, selection?: Selection) {
  const k = key(s.owner, s.date)
  let job = readDeleteJob(s.store, s.owner, s.date)
  const save = (v: DeleteJob) => { s.store.setItem(k, JSON.stringify(v)); return v }
  await s.verifyOwner()
  if (job && !job.completed && (job.phase === 'jira' || job.phase === 'hrs-sent')) {
    const now = await s.readDayHash()
    const found = now === job.after && !s.guessed ? 'done' : now === job.before ? 'not done' : await outcome(job, await s.readDay(), s.guessed)
    if (found === 'not done') {
      s.store.removeItem(k)
      job = null
      if (!selection) throw Error('Open Edit reports for that day and delete the same reports again. 0 Jira deletions already confirmed.')
    } else job = save(found === 'done' ? { ...job, phase: 'hrs-confirmed' }
      : { ...job, phase: 'supabase', unsure: true, left: job.targets.map(t => t.issueKey), targets: [], loose: undefined })
  }
  let left: string[] = []
  if (job && selection && (job.phase === 'hrs-confirmed' || job.phase === 'supabase')) {
    // It ends before another one begins, so that none of its worklogs is forgotten.
    const last = job
    const ended = await runDeletionDay({ ...s, reconcile: () => s.ended(last) }).catch(e => {
      throw Error('Nothing more was deleted, because the last deletion of this day is not finished. ' + message(e))
    })
    left = ended?.left ?? []
    job = null
  } else if (job && selection && (job.before !== selection.before || job.after !== selection.after ||
      JSON.stringify(job.selected) !== JSON.stringify(selection.selected))) {
    throw Error('HRS has not confirmed the last deletion of this day yet. Nothing was deleted. Try again in a moment.')
  }
  if (!job) {
    if (!selection) return
    if (await s.readDayHash() !== selection.before) throw Error(changed)
    const { account, targets, loose, ...jira } = await selection.resolveJira()
    left.push(...jira.left ?? [])
    if (new Set(targets.map(t => t.issueKey + ':' + t.worklogId)).size !== targets.length) {
      throw Error('Two reports point to the same Jira worklog. Nothing was deleted.')
    }
    if (targets.some(t => !t.authorId || !t.issueKey || !t.worklogId || !account)) {
      throw Error('Could not verify the original Jira account and worklog. Nothing was deleted.')
    }
    job = save({ ...s.owner, date: s.date, by: s.by, before: selection.before, after: selection.after, ...await marks(selection),
      selected: selection.selected, jiraAccount: account, targets, completed: 0, phase: 'jira', ...(left.length ? { left } : {}), ...(loose?.length ? { loose } : {}) })
  }
  // 'jira' also covers journals from the old Jira-first implementation.
  if (job.phase === 'jira' || job.phase === 'hrs-sent') {
    if (!selection) throw Error('Open Edit reports for that day and delete the same reports again. ' + job.completed + ' Jira deletions already confirmed.')
    await s.verifyOwner()
    if (await s.readDayHash() !== job.before) {
      if (job.completed === 0 && job.phase === 'jira' && job.uncertain === undefined) s.store.removeItem(k)
      throw Error(changed + ' ' + job.completed + ' Jira deletions already confirmed.')
    }
    if (job.targets.slice(job.completed).some(target => !target.authorId)) {
      // Never carry unverified pre-upgrade slot matches forward into a new write.
      if (job.completed === 0 && job.phase === 'jira') s.store.removeItem(k)
      throw Error('Legacy Jira link requires review. ' + job.completed + ' Jira deletions already confirmed. Open the day again.')
    }
    job = save({ ...job, phase: 'hrs-sent' })
    let writeError = '', now = ''
    try { await selection.writeDay() } catch (e) { writeError = message(e) }
    // A save that went through was read back already, and HRS may write the rest of the day in its own way.
    if (writeError) try {
      await s.verifyOwner()
      now = await s.readDayHash()
    } catch { /* retain uncertain step */ }
    if (writeError && now !== job.after) {
      // As with every save, only this answer leaves open what HRS did. After any other one nothing was sent, or HRS refused it:
      // the day is as it was, so no deletion waits and another selection may follow.
      if (!writeError.includes('HRS_PENDING_VERIFICATION') && !job.completed) {
        s.store.removeItem(k)
        throw Error((writeError.includes('HRS_DIFFERENT') ? '' : 'Nothing was deleted. ') + writeError)
      }
      throw Error('HRS deletion not confirmed. ' + job.completed +
        ' Jira deletions confirmed; Supabase was not changed. Retry the original selection. ' + writeError)
    }
    job = save({ ...job, phase: 'hrs-confirmed' })
  }
  if (job.phase === 'hrs-confirmed') {
    while (job.completed < job.targets.length) {
      const target = job.targets[job.completed]
      await s.verifyOwner()
      const retry = job.uncertain === job.completed
      job = save({ ...job, uncertain: job.completed })
      let stays: string | void
      try {
        stays = await s.deleteJira(target, job.jiraAccount, retry, !selection).catch(e => {
          // Asking again would not change that, so this worklog stays and the rest goes on.
          if (refused(e)) return 'left' as const
          throw e
        })
      } catch (e) {
        // A definitive preflight or HTTP rejection is not a lost DELETE response.
        if (!retry && !/JIRA_DELETE_UNCERTAIN/.test(message(e))) {
          job = save({ ...job, uncertain: undefined })
        }
        throw Error('Deleted in HRS. Jira deletion not confirmed for ' + target.issueKey + ' / ' + target.worklogId +
          '. ' + job.completed + ' of ' + job.targets.length + ' Jira deletions confirmed. ' + message(e))
      }
      job = save({ ...job, completed: job.completed + 1, uncertain: undefined, ...(stays ? { left: [...job.left ?? [], target.issueKey] } : {}) })
    }
    job = save({ ...job, phase: 'supabase' })
  }
  try { await s.verifyOwner(); await s.reconcile() }
  catch (e) { throw Error('Deleted in HRS; linked Jira worklogs are cleared. Not in Supabase yet for ' +
    s.date + '. ' + message(e)) }
  s.store.removeItem(k)
  return job
}
