import dayjs from 'dayjs'

// Which meetings of a month still need a report, decided in one place: the number on the Log screen, the rows
// below it and "Report all". Pure: the caller supplies the meetings, the HRS reports and "now".
export type CalendarMeeting = { subject: string; startTime: string; endTime: string }
export type MeetingRow<T extends CalendarMeeting = CalendarMeeting> = {
  key: string
  meeting: T
  date: string
  from: string
  to: string
  minutes: number
  subject: string
}
/** One HRS report. HRS keeps the reports of some tasks without times: then from and to are empty or equal. */
export type HrsReport = { date: string; comment: string; minutes: number; taskId?: number; from?: string | null; to?: string | null }
/** The report that this app wrote for a meeting. Its comment, task and times can differ from the calendar. */
export type WrittenReport = { key: string; date: string; comment: string; minutes: number; taskId: number; from: string; to: string }

const at = (value: string) => dayjs(value.replace(' ', 'T'))
const tidy = (text: string) => text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()

/** Outlook puts this word before the subject of a cancelled meeting that is still in the calendar. A title that only contains it stays. */
export const isCancelled = (subject: string) => /^[\s\p{Cf}]*(?:cancell?ed|בוטל|מבוטל)\s*:/iu.test(subject)

/** The same meeting twice in the calendar has one key, and is reported once. */
export function meetingKey(meeting: CalendarMeeting) {
  return `${meeting.subject || ''}|${meeting.startTime}|${meeting.endTime}`
}

/** A meeting that can become one report: it starts and ends on the same day, at different minutes. */
function toRow<T extends CalendarMeeting>(meeting: T): (MeetingRow<T> & { end: number }) | null {
  const start = at(meeting.startTime)
  const end = at(meeting.endTime)
  if (!start.isValid() || !end.isValid() || !start.isSame(end, 'day')) return null
  const minutes = end.hour() * 60 + end.minute() - (start.hour() * 60 + start.minute())
  if (minutes <= 0) return null
  return {
    key: meetingKey(meeting),
    meeting,
    date: start.format('YYYY-MM-DD'),
    from: start.format('HH:mm'),
    to: end.format('HH:mm'),
    minutes,
    // The name that "Log" writes into the report.
    subject: (meeting.subject || '').trim() || 'Meeting',
    end: end.valueOf()
  }
}

/** An entry for whole days, from midnight to midnight. It is shown on its day, and nothing of it can be reported. */
export const allDay = (meeting: CalendarMeeting) => [meeting.startTime, meeting.endTime].every(time => at(time).format('HH:mm') === '00:00')

/** A meeting that ends at midnight or later. A report cannot do that, so the meeting is only named and never offered. */
export function overnight(meeting: CalendarMeeting) {
  const start = at(meeting.startTime), end = at(meeting.endTime)
  // An entry for whole days starts and ends at the same time of the day.
  return start.add(1, 'day').isSame(end, 'day') && end.format('HH:mm') < start.format('HH:mm')
}

/** The meetings of a month that are over, go past midnight and are not reported yet, each once and in time order. */
export function pastMidnight<T extends CalendarMeeting>(meetings: T[], month: string, now: number, isReported: (key: string) => boolean): T[] {
  const late = meetings.filter(meeting => overnight(meeting) && meeting.startTime.startsWith(`${month}-`) && at(meeting.endTime).valueOf() <= now)
  return Array.from(new Map(late.map(meeting => [meetingKey(meeting), meeting])).values())
    .filter(meeting => !isReported(meetingKey(meeting)))
    .sort((a, b) => a.startTime.localeCompare(b.startTime))
}

/**
 * The meetings to report in a month (YYYY-MM): over, on one day, not reported yet, each once and in time order.
 * `finished` counts all the meetings that are over, so "none left" and "none yet" can be told apart.
 */
export function meetingsToReport<T extends CalendarMeeting>(
  meetings: T[],
  month: string,
  now: number,
  isReported: (key: string) => boolean
): { rows: MeetingRow<T>[]; finished: number } {
  const finished = new Map<string, MeetingRow<T>>()
  for (const meeting of meetings) {
    const row = toRow(meeting)
    if (!row || !row.date.startsWith(`${month}-`) || row.end > now) continue
    const { end: _end, ...rest } = row
    finished.set(row.key, rest)
  }
  const order = (row: MeetingRow<T>) => `${row.date} ${row.from} ${row.to}`
  const rows = Array.from(finished.values())
    .filter(row => !isReported(row.key))
    .sort((a, b) => order(a).localeCompare(order(b)) || a.subject.localeCompare(b.subject))
  return { rows, finished: finished.size + pastMidnight(meetings, month, now, () => false).length }
}

const slot = (report: { from?: string | null; to?: string | null }) =>
  report.from && report.to && report.from !== report.to ? `${report.from}-${report.to}` : ''
/** Two texts are equal when it is the same report. Without times it is compared by its task, comment and length. */
export const reportText = (report: HrsReport, times = slot(report)) =>
  JSON.stringify([report.date, report.taskId, tidy(report.comment), report.minutes, times])

/**
 * Keys of the meetings that HRS already holds, whatever their comment and their task are. Every report stands for one
 * meeting, and the certain ones come first: a report that this app wrote for the meeting and that HRS still has as it
 * was written; the same times and the subject as comment; the same times. A report that HRS sends without times can only
 * be known by its comment and length. With fewer reports than meetings that fit nobody can tell which one was reported,
 * and none of them is hidden. A meeting past midnight is written by hand on its first day: there every report that no
 * other meeting needs counts, when it has the start or the subject of the meeting.
 */
export function meetingsInHrs(meetings: CalendarMeeting[], reports: HrsReport[], written: WrittenReport[] = []): Set<string> {
  const text = (...parts: (string | number)[]) => JSON.stringify(parts)
  // The same meeting twice in the calendar is one meeting, also when only a space in its subject differs.
  const rows = meetings.flatMap(meeting => toRow(meeting) ?? []).map(row => ({ ...row, name: text(row.date, tidy(row.subject), slot(row)) }))
  const names = new Map(rows.map(row => [row.key, row.name]))
  const own = written.flatMap(report => ({ ...report, name: names.get(report.key) ?? '' })).filter(report => report.name)
  const found = new Set<string>()
  const used = new Set<HrsReport>()
  function match<T extends { name: string }>(timed: boolean, open: T[], wanted: (item: T) => string, held: (report: HrsReport) => string) {
    const groups = new Map<string, { names: Set<string>; fits: HrsReport[] }>()
    for (const item of open) {
      if (found.has(item.name)) continue
      const group = groups.get(wanted(item)) ?? { names: new Set(), fits: [] }
      group.names.add(item.name)
      groups.set(wanted(item), group)
    }
    for (const report of reports) if (!used.has(report) && Boolean(slot(report)) === timed) groups.get(held(report))?.fits.push(report)
    for (const { names, fits } of groups.values()) {
      if (fits.length < names.size) continue
      fits.slice(0, names.size).forEach(report => used.add(report))
      names.forEach(name => found.add(name))
    }
  }
  match(true, own, report => reportText(report), report => reportText(report))
  match(false, own, report => reportText(report, ''), report => reportText(report))
  match(true, rows, row => row.name, report => text(report.date, tidy(report.comment), slot(report)))
  // A cancelled meeting needs no report, so it leaves the one in its place to the others.
  match(true, rows.filter(row => !isCancelled(row.subject)), row => text(row.date, slot(row)), report => text(report.date, slot(report)))
  match(false, rows, row => text(row.date, tidy(row.subject), row.minutes), report => text(report.date, tidy(report.comment), report.minutes))
  const late = meetings.filter(meeting => overnight(meeting) && reports.some(report => !used.has(report) && meeting.startTime.startsWith(report.date) &&
    (slot(report) && report.from === at(meeting.startTime).format('HH:mm') || tidy(report.comment) === tidy(meeting.subject))))
  return new Set([...rows.filter(row => found.has(row.name)).map(row => row.key), ...late.map(meetingKey)])
}
