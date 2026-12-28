import dayjs from 'dayjs'
import { reportText, type HrsReport, type WrittenReport } from './meetingsToReport'

// Which report this app wrote for which meeting. HRS knows nothing about meetings, so a report with another comment, task
// or time could not be told from other work after a restart. Kept on this computer, per HRS user, for the last months.
const prefix = 'hrs-meeting-reports:v1:'
const MONTHS = 3
const LIMIT = 500

const isReport = (value: unknown): value is WrittenReport => {
  const report = value as WrittenReport | null
  return Boolean(report && typeof report === 'object') &&
    [report!.key, report!.date, report!.comment, report!.from, report!.to].every(part => typeof part === 'string') &&
    Number.isFinite(report!.taskId) && Number.isFinite(report!.minutes)
}

export function writtenMeetings(owner: string): WrittenReport[] {
  if (!owner) return []
  try {
    const list: unknown = JSON.parse(localStorage.getItem(prefix + owner) ?? '[]')
    return Array.isArray(list) ? list.filter(isReport) : []
  } catch {
    return []
  }
}

function keep(owner: string, list: WrittenReport[]) {
  const first = dayjs().subtract(MONTHS, 'month').format('YYYY-MM-DD')
  // Without room for it the meeting is only offered again.
  try { localStorage.setItem(prefix + owner, JSON.stringify(list.filter(report => report.date >= first).slice(-LIMIT))) } catch { /* see above */ }
}

/** For reports that HRS confirmed. */
export function noteWrittenMeetings(owner: string, reports: WrittenReport[]) {
  if (!owner || !reports.length) return
  const keys = new Set(reports.map(report => report.key))
  keep(owner, [...writtenMeetings(owner).filter(report => !keys.has(report.key)), ...reports])
}

/** A report was changed or deleted in this app. With the same times it still stands for the meeting, otherwise nobody knows. */
export function followWrittenMeeting(owner: string, before: HrsReport, after?: HrsReport) {
  const list = writtenMeetings(owner)
  const timed = Boolean(before.from && before.to && before.from !== before.to)
  const same = (report: WrittenReport) => reportText(before) === reportText(report, timed ? undefined : '')
  if (!list.some(same)) return
  const stays = after?.taskId && reportText({ ...after, taskId: before.taskId, comment: before.comment }) === reportText(before)
  keep(owner, list.flatMap(report => !same(report) ? [report] : stays ? [{ ...report, taskId: after.taskId!, comment: after.comment }] : []))
}
