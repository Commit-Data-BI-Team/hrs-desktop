import { expect, test } from '@playwright/test'
import { clock } from '../../src/clock'
import { createDayTimes, dayLook, type KnownDay } from '../../src/dayTimes'
import { allDay, isCancelled, meetingKey, meetingsInHrs, meetingsToReport, pastMidnight, type HrsReport, type WrittenReport } from '../../src/meetingsToReport'
import {
  syncHint, syncProblem, syncStep, syncedLabel, type DuoMethod, type DuoState, type SyncPhase
} from '../../src/logOverview'
import { followWrittenMeeting, noteWrittenMeetings, writtenMeetings } from '../../src/writtenMeetings'
import { niceDate, niceDates, niceRange } from '../../src/niceDates'

const month = '2026-12'
const now = new Date('2026-12-22T15:00:00').getTime()
const meeting = (day: string, from: string, to: string, subject = 'Weekly status', lastDay = day) => ({
  subject, startTime: `${day} ${from}:00`, endTime: `${lastDay} ${to}:00`
})
const none = () => false
const list = (meetings: ReturnType<typeof meeting>[], at = now, reported: (key: string) => boolean = none, of = month) =>
  meetingsToReport(meetings, of, at, reported).rows.map(row => `${row.date} ${row.from}-${row.to} ${row.subject}`)

test('only finished one-day meetings of the month are to be reported, in time order', () => {
  expect(list([
    meeting('2026-12-22', '14:30', '15:00', 'Ends right now'),
    meeting('2026-12-22', '14:30', '15:01', 'Still running'),
    meeting('2026-12-23', '09:00', '10:00', 'Tomorrow'),
    meeting('2026-12-13', '10:00', '11:00', 'סטטוס שבועי'),
    meeting('2026-12-13', '08:30', '09:00', 'Early'),
    meeting('2026-11-30', '10:00', '11:00', 'Last month'),
    meeting('2026-12-14', '00:00', '00:00', 'All day', '2026-12-15'),
    meeting('2026-12-14', '23:00', '01:00', 'Over midnight', '2026-12-15'),
    meeting('2026-12-15', '10:00', '10:00', 'No length'),
    meeting('2026-12-15', '11:00', '10:00', 'Backwards'),
    { subject: 'Broken', startTime: 'soon', endTime: '' },
    meeting('2026-12-16', '09:00', '09:30', '  ')
  ])).toEqual([
    '2026-12-13 08:30-09:00 Early',
    '2026-12-13 10:00-11:00 סטטוס שבועי',
    '2026-12-16 09:00-09:30 Meeting',
    '2026-12-22 14:30-15:00 Ends right now'
  ])
})

test('a reported meeting and a second copy of the same meeting are not counted', () => {
  const daily = meeting('2026-12-13', '09:00', '09:15', 'Daily')
  const review = meeting('2026-12-13', '10:00', '11:00', 'Review')
  const all = [daily, { ...daily }, review]
  expect(list(all)).toHaveLength(2)
  const left = meetingsToReport(all, month, now, key => key === meetingKey(daily))
  expect(left.rows.map(row => row.meeting)).toEqual([review])
  expect(left.finished).toBe(2)
  // "None left" and "none yet" are different answers.
  expect(meetingsToReport(all, month, now, () => true)).toEqual({ rows: [], finished: 2 })
  expect(meetingsToReport(all, month, new Date('2026-12-01T08:00:00').getTime(), none)).toEqual({ rows: [], finished: 0 })
  expect(list([], now)).toEqual([])
  expect(list(all, new Date('2027-01-05T08:00:00').getTime(), none, '2027-01')).toEqual([])
})

test('a cancelled meeting is known by the word that Outlook puts before its subject', () => {
  for (const subject of ['Canceled: Weekly status', 'Cancelled: Review', ' CANCELED : Review', 'בוטל: סטטוס שבועי', 'מבוטל: סקירה', '\u200fבוטל: סטטוס שבועי'])
    expect(isCancelled(subject), subject).toBe(true)
  // The word inside a real title says nothing about the meeting.
  for (const subject of ['', 'Canceled orders review', 'Review of what was canceled: Q4', 'בוטל המנוי: שיחת שימור', 'טיפול בפרויקט שבוטל: סיכום', 'ביטולים: סטטוס'])
    expect(isCancelled(subject), subject).toBe(false)
})

test('an entry from midnight to midnight is for the whole day, however many days it has', () => {
  for (const lastDay of ['2026-12-15', '2026-12-18']) expect(allDay(meeting('2026-12-14', '00:00', '00:00', 'Office day', lastDay))).toBe(true)
  for (const other of [
    meeting('2026-12-14', '00:00', '00:30', 'Night shift'),
    meeting('2026-12-14', '22:00', '00:00', 'Release call', '2026-12-15'),
    { subject: 'Broken', startTime: 'soon', endTime: '' }
  ]) expect(allDay(other), other.subject).toBe(false)
})

const report = (date: string, comment: string, minutes: number, from?: string, to?: string): HrsReport => ({ date, comment, minutes, from, to })
const found = (meetings: ReturnType<typeof meeting>[], reports: HrsReport[], written: WrittenReport[] = []) =>
  Array.from(meetingsInHrs(meetings, reports, written), key => key.split('|').slice(0, 2).join(' ').slice(0, -3))

test('a meeting past midnight is named, and a report by hand on its first day stands for it', () => {
  const release = meeting('2026-12-14', '22:00', '00:00', 'Release call', '2026-12-15')
  const deploy = meeting('2026-12-13', '23:00', '00:30', 'Deployment', '2026-12-14')
  const late = (meetings: ReturnType<typeof meeting>[], at = now, reported: (key: string) => boolean = none, of = month) =>
    pastMidnight(meetings, of, at, reported).map(item => item.subject)
  expect(late([release, deploy, { ...deploy }])).toEqual(['Deployment', 'Release call'])
  expect(late([
    meeting('2026-12-15', '00:00', '00:00', 'Whole day', '2026-12-16'),
    meeting('2026-12-15', '17:00', '08:00', 'Two nights', '2026-12-17'),
    meeting('2026-12-15', '22:00', '23:59', 'Same day'),
    meeting('2026-11-30', '23:00', '01:00', 'Last month', '2026-12-01'),
    { subject: 'Broken', startTime: 'soon', endTime: '' }
  ])).toEqual([])
  expect(late([release], new Date('2026-12-14T23:59:00').getTime())).toEqual([])
  expect(late([release], new Date('2026-12-15T00:00:00').getTime())).toEqual(['Release call'])
  expect(late([meeting('2026-12-31', '23:00', '01:00', 'New year', '2027-01-01')], new Date('2027-01-02T08:00:00').getTime())).toEqual(['New year'])
  // It is over, so a month with nothing else is not a month without a meeting.
  expect(meetingsToReport([release], month, now, none)).toEqual({ rows: [], finished: 1 })

  const known = (...reports: HrsReport[]) => late([release], now, key => meetingsInHrs([release, before], reports).has(key))
  const before = meeting('2026-12-14', '22:00', '22:30', 'Weekly status')
  expect(known()).toEqual(['Release call'])
  expect(known(report('2026-12-14', 'Went live with the team', 119, '22:00', '23:59'))).toEqual([])
  expect(known(report('2026-12-14', ' release call', 120))).toEqual([])
  // Another day, another time, or the report of another meeting at that time says nothing.
  for (const other of [
    report('2026-12-15', 'Release call', 30, '00:00', '00:30'),
    report('2026-12-14', 'Went live with the team', 120, '20:00', '22:00'),
    report('2026-12-14', 'Went live with the team', 120),
    report('2026-12-14', 'Open points', 30, '22:00', '22:30')
  ]) expect(known(other)).toEqual(['Release call'])
})

test('HRS holds a meeting when the day and the times agree', () => {
  const alpha = meeting('2026-12-13', '15:00', '16:00', 'Alpha  review')
  expect(found([alpha], [report('2026-12-13', ' alpha review ', 60, '15:00', '16:00')])).toEqual(['Alpha  review 2026-12-13 15:00'])
  for (const other of [
    report('2026-12-13', 'Alpha review', 60, '10:00', '11:00'),
    report('2026-12-13', 'Alpha review', 30, '15:00', '15:30'),
    report('2026-12-13', 'Another subject', 75, '15:00', '16:15'),
    report('2026-12-14', 'Alpha review', 60, '15:00', '16:00')
  ]) expect(found([alpha], [other])).toEqual([])
  expect(found([], [])).toEqual([])
})

test('a meeting reported in other words is found by its exact times, but one report never stands for two meetings', () => {
  const [weekly, call, later] = [meeting('2026-12-13', '15:00', '16:00'), meeting('2026-12-13', '15:00', '16:00', 'Parallel call'), meeting('2026-12-13', '16:00', '17:00', 'Later')]
  const other = report('2026-12-13', 'Open points with Dana', 60, '15:00', '16:00')
  expect(found([weekly, later], [other])).toEqual(['Weekly status 2026-12-13 15:00'])
  // Nobody knows which of the two it was, so both stay in the list.
  expect(found([weekly, call], [other])).toEqual([])
  expect(found([weekly, call], [other, { ...other, comment: 'Second' }])).toHaveLength(2)
  // The report with the subject belongs to its own meeting and says nothing about the other one.
  expect(found([weekly, call], [{ ...other, comment: 'Weekly status' }])).toEqual(['Weekly status 2026-12-13 15:00'])
  expect(found([weekly, call], [{ ...other, comment: 'Weekly status' }, other])).toHaveLength(2)
  // A cancelled meeting is not waiting for a report. The same meeting twice in the calendar is one.
  expect(found([weekly, meeting('2026-12-13', '15:00', '16:00', 'Canceled: Call')], [other])).toEqual(['Weekly status 2026-12-13 15:00'])
  expect(found([weekly, meeting('2026-12-13', '15:00', '16:00', 'Weekly  status')], [other])).toHaveLength(2)
})

const wrote = (of: ReturnType<typeof meeting>, taskId: number, comment: string, from: string, to: string, minutes = 60): WrittenReport =>
  ({ key: meetingKey(of), date: of.startTime.slice(0, 10), taskId, comment, from, to, minutes })
const on = (taskId: number, item: HrsReport) => ({ ...item, taskId })

test('the report that this app wrote for a meeting is recognised as long as HRS has it unchanged', () => {
  const [weekly, later] = [meeting('2026-12-13', '15:00', '16:00'), meeting('2026-12-13', '17:00', '18:00')]
  const written = [wrote(weekly, 7, 'Open points', '15:15', '16:15')]
  const timed = on(7, report('2026-12-13', 'Open points', 60, '15:15', '16:15')), untimed = on(7, report('2026-12-13', 'Open points', 60))
  for (const held of [timed, untimed, { ...timed, comment: ' open  points' }])
    expect(found([weekly, later], [held], written), JSON.stringify(held)).toEqual(['Weekly status 2026-12-13 15:00'])
  // Deleted or changed on the HRS page: the meeting is offered again.
  for (const held of [[], [on(8, untimed)], [{ ...untimed, comment: 'Other' }], [{ ...untimed, minutes: 45 }], [{ ...timed, from: '15:30', to: '16:30' }], [{ ...untimed, date: '2026-12-14' }]])
    expect(found([weekly, later], held, written), JSON.stringify(held)).toEqual([])
  // Two meetings with equal reports, and HRS has only one of them left.
  const both = [wrote(weekly, 7, 'שוטף', '15:00', '16:00'), wrote(later, 7, 'שוטף', '17:00', '18:00')], plain = on(7, report('2026-12-13', 'שוטף', 60))
  expect(found([weekly, later], [plain, plain], both)).toHaveLength(2)
  expect(found([weekly, later], [plain], both)).toEqual([])
  expect(found([weekly, later], [{ ...plain, from: '17:00', to: '18:00' }], both)).toEqual(['Weekly status 2026-12-13 17:00'])
  // The one report with the subject belongs to the meeting for which it was written, so the other one stays in the list.
  expect(found([weekly, later], [on(7, report('2026-12-13', 'Weekly status', 60))], [wrote(weekly, 7, 'Weekly status', '15:00', '16:00')])).toEqual(['Weekly status 2026-12-13 15:00'])
  // The title was changed in the calendar later: the times still tell.
  expect(found([meeting('2026-12-13', '15:00', '16:00', 'New title')], [on(7, report('2026-12-13', 'Open points', 60, '15:00', '16:00'))], [wrote(weekly, 7, 'Open points', '15:00', '16:00')])).toHaveLength(1)
})

test('what was written for a meeting is kept per user, for the last months, and follows a change of the report', () => {
  const kept = new Map<string, string>()
  Object.assign(globalThis, { localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value) } } })
  try {
    const day = new Date().toISOString().slice(0, 10)
    const [weekly, later, old] = [meeting(day, '15:00', '16:00'), meeting(day, '17:00', '18:00'), meeting('2020-01-06', '15:00', '16:00')]
    const as = (comment: string, from?: string, to?: string, taskId = 7) => on(taskId, report(day, comment, 60, from, to))
    noteWrittenMeetings('dana', [wrote(old, 7, 'Old', '15:00', '16:00'), wrote(weekly, 7, 'First', '15:00', '16:00')])
    noteWrittenMeetings('dana', [wrote(weekly, 7, 'Again', '15:00', '16:00'), wrote(later, 7, 'Again', '17:00', '18:00')])
    noteWrittenMeetings('', [wrote(weekly, 7, 'Nobody', '15:00', '16:00')])
    const now = () => writtenMeetings('dana').map(item => `${item.taskId} ${item.from} ${item.comment}`)
    expect(now()).toEqual(['7 15:00 Again', '7 17:00 Again'])
    expect(writtenMeetings('noam')).toEqual([])
    // Another comment or task with the same times is still the report of this meeting.
    followWrittenMeeting('dana', as('Again', '15:00', '16:00'), as('Better words', '15:00', '16:00', 8))
    expect(now()).toEqual(['8 15:00 Better words', '7 17:00 Again'])
    // Other work, and a report that only looks alike.
    followWrittenMeeting('dana', as('Again', '09:00', '10:00'))
    followWrittenMeeting('noam', as('Again', '17:00', '18:00'))
    expect(now()).toHaveLength(2)
    // Moved to another time or deleted: it does not count for the meeting any more, also when HRS keeps no times.
    followWrittenMeeting('dana', as('Better words', '15:00', '16:00', 8), as('Better words', '12:00', '13:00', 8))
    expect(now()).toEqual(['7 17:00 Again'])
    followWrittenMeeting('dana', as('Again'))
    expect(now()).toEqual([])
    for (const broken of ['{', '5', '[null,{"key":1},{"key":"a"}]']) {
      kept.set('hrs-meeting-reports:v1:dana', broken)
      expect(now(), broken).toEqual([])
    }
  } finally { delete (globalThis as { localStorage?: unknown }).localStorage }
})

test('a report that HRS keeps without times still counts, unless it is unclear which meeting it was', () => {
  const morning = meeting('2026-12-13', '09:00', '09:30', 'Sync')
  const evening = meeting('2026-12-13', '16:00', '16:30', 'Sync')
  const untimed = report('2026-12-13', 'Sync', 30)
  expect(found([morning], [untimed])).toEqual(['Sync 2026-12-13 09:00'])
  expect(found([morning], [report('2026-12-13', 'Sync', 30, '00:00', '00:00')])).toEqual(['Sync 2026-12-13 09:00'])
  expect(found([morning], [report('2026-12-13', 'Sync', 45)])).toEqual([])
  // One report, two equal meetings: neither may disappear.
  expect(found([morning, evening], [untimed])).toEqual([])
  expect(found([morning, evening], [untimed, untimed])).toHaveLength(2)
  expect(found([morning, evening], [untimed, report('2026-12-13', 'Sync', 30, '16:00', '16:30')])).toHaveLength(2)
  expect(found([morning, { ...morning }], [untimed])).toEqual(['Sync 2026-12-13 09:00'])
})

test('a day is asked for its times once, two at a time, and nothing in an answer leads to another question', async () => {
  const day = (date: string, ...comments: string[]) => {
    const rows = comments.map(comment => ({ taskId: 7, hours_HHMM: '01:00', comment }))
    return { date, look: dayLook(rows), rows }
  }
  const slot = (comment: string, from = '10:00', to = '11:00') => ({ from, to, hours_HHMM: '01:00', comment })
  let at = { session: 'dana', epoch: 0 }, running = 0, together = 0, silent = false
  let shown: Record<string, KnownDay<any>>[] = [], asked: string[] = []
  const ask = createDayTimes(async date => {
    asked.push(date)
    together = Math.max(together, ++running)
    await new Promise(done => setTimeout(done, 5))
    running--
    if (silent) throw Error('HRS did not answer')
    return [{ taskId: 7, reports: [slot('B', '14:00', '15:00'), slot('A')] }]
  }, () => at, days => shown.push(days))
  /** What was asked, once all the answers are shown together. */
  const round = async (...days: ReturnType<typeof day>[]) => {
    ask(days)
    await expect.poll(() => running).toBe(0)
    await new Promise(done => setTimeout(done, 15))
    const all = asked, times = shown.length
    asked = []
    return { all, times }
  }
  const times = (date: string) => shown.at(-1)?.[date]?.rows.map((row: any) => row.from)

  expect(await round(day('1', 'A', 'B'), day('2', 'A', 'B'), day('3', 'A', 'B'), day('4', 'A', 'B'), day('5', 'Other words'))).toEqual({ all: ['1', '2', '3', '4', '5'], times: 1 })
  expect(together).toBe(2)
  expect([times('1'), times('5')]).toEqual([['10:00', '14:00'], ['']])
  // The same reports in another order, and a day whose answer said something else than the month.
  expect(await round(day('1', 'B', 'A'), day('5', 'Other words'))).toEqual({ all: [], times: 1 })
  // A day that changed is asked alone. Without an answer its last times stay, and it is left in peace for a while.
  silent = true
  expect((await round(day('1', 'A', 'B', 'C'), day('2', 'A', 'B'))).all).toEqual(['1'])
  expect(times('1')).toEqual(['10:00', '14:00'])
  expect((await round(day('1', 'A', 'B', 'C'))).all).toEqual([])
  silent = false
  const clock = Date.now
  try {
    Date.now = () => clock() + 6 * 60_000
    expect((await round(day('1', 'A', 'B', 'C'))).all).toEqual(['1'])
  } finally { Date.now = clock }
  // A report is saved while HRS answers: that answer may be older than the report.
  ask([day('6', 'A', 'B')])
  at = { ...at, epoch: 1 }
  await round(day('6', 'A', 'B'))
  expect(times('6')).toBeUndefined()
  expect((await round(day('6', 'A', 'B'))).all).toEqual(['6'])
  expect(times('6')).toEqual(['10:00', '14:00'])
  // Another month is opened before the round is over.
  ask([day('7', 'A'), day('8', 'A'), day('9', 'A')])
  expect((await round(day('10', 'A'))).all).toEqual(['7', '8', '10'])
  // What was known to somebody else counts for nobody.
  at = { session: 'noam', epoch: 2 }
  silent = true
  expect((await round(day('2', 'A', 'B'))).all).toEqual(['2'])
  expect(times('2')).toEqual([])
})

test('hours to fill and the time of a sync are written short', () => {
  expect([27 * 60, 27 * 60 + 30, 45, 75, 9 * 60 + 20, 59.7].map(clock)).toEqual(['27:00', '27:30', '0:45', '1:15', '9:20', '1:00'])
  // The days of a list: the month and the year are said once, and one day has its name.
  const year = new Date().getFullYear()
  expect(niceRange(`${year}-12-20`, `${year}-12-23`)).toBe('20–23 Dec')
  expect(niceRange(`${year}-12-20`, `${year}-12-20`)).toMatch(/^[A-Z][a-z]{2} 20 Dec$/)
  // Another year is said, and only once.
  expect(niceRange(`${year}-12-28`, `${year + 1}-01-03`)).toBe(`28 Dec – 3 Jan ${year + 1}`)
  expect(niceRange(`${year - 1}-12-28`, `${year}-01-03`)).toBe(`28 Dec ${year - 1} – 3 Jan`)
  expect(niceRange('2020-12-20', '2020-12-23')).toBe('20–23 Dec 2020')
  expect(niceDate('2020-12-20')).toBe('Sun 20 Dec 2020')
  expect(niceDate('a note')).toBe('a note')
  expect(niceDates(`Already in HRS: ${year}-12-20, 2020-12-21.`)).toMatch(/^Already in HRS: [A-Z][a-z]{2} 20 Dec, Mon 21 Dec 2020\.$/)
  const at = (time: string) => syncedLabel(new Date(time).toISOString(), now)
  expect(at('2026-12-22T14:42:00')).toBe('Synced 14:42')
  expect(at('2026-12-21T22:42:00')).toBe('Synced 21 Dec 22:42')
  expect(at('2025-12-22T14:42:00')).toBe('Synced 22 Dec 2025')
  expect(syncedLabel('not a date', now)).toBe('Synced')
})

test('every step of a sync fits in one line of half the window', () => {
  const phases: SyncPhase[] = ['idle', 'init', 'auth', 'query', 'finalize', 'done', 'error']
  const duo: DuoState[] = [null, 'choose', 'push', 'call', 'passcode']
  const sending: Array<DuoMethod | null> = [null, 'push', 'call', 'passcode']
  for (const phase of phases) for (const state of duo) for (const sent of sending) {
    expect(syncStep(phase, state, sent).length, `${phase} ${state} ${sent}`).toBeLessThanOrEqual(27)
  }
  // The user is asked to choose only while there is something to choose.
  expect(sending.map(sent => syncHint('choose', sent))).toEqual(['Continue below', '', '', ''])
  // The approval may take more than a minute. Then the box says that it still waits.
  const waiting = (seconds: number) => `Waiting for DUO approval and Microsoft redirect (${seconds}s remaining).`
  expect([null, waiting(75), waiting(46)].map(line => syncHint('push', null, line))).toEqual(Array(3).fill('Open Duo Mobile now'))
  expect(duo.map(state => syncHint(state, null, waiting(45)))).toEqual(['', 'Continue below', 'Still waiting for approval', 'Still waiting for approval', ''])
  // The page for a permission, and Duo beside it, stand in a window of their own.
  expect(['Microsoft asks for your permission. Answer in its window.', 'DUO asks for your approval. Answer in its window.', 'Microsoft has your permission.']
    .map(line => syncHint(null, null, line))).toEqual(['Answer in the browser window', 'Answer in the browser window', ''])
})

test('a failed sync is explained in plain words, and points to the saved sign-in only when that can help', () => {
  const ipc = (text: string) => `Error invoking remote method 'meetings:run': Error: ${text}`
  // The exact texts of electron/ipc/meetings.ts, electron/ipc/pythonRuntime.ts and scripts/meetings_fetch.py.
  const cases: Array<[string, RegExp, boolean]> = [
    ['Microsoft rejected the saved username or password. Open Settings, Calendar, save the current Microsoft password, then sync again.', /did not accept/, true],
    ['Microsoft could not find the saved account. Open Settings, Calendar, and verify the saved username.', /does not know the saved user name/, true],
    ['The Microsoft password has expired and must be changed before meetings can sync.', /expired/, true],
    ['The Microsoft account is locked. Unlock it before trying meeting sync again.', /locked/, false],
    ['Microsoft temporarily blocked sign-in after too many attempts. Wait a few minutes, update the saved password, and try again.', /too many sign-in attempts/, true],
    ['Microsoft blocked this background sign-in because of an organizational access policy.', /organization/, false],
    ['Microsoft asks for your permission before the calendar can be read. Nothing was accepted for you.', /accept it, then sync again/, false],
    ['Microsoft needs the approval of an administrator before the calendar can be read.', /organization has to allow/, false],
    ['Microsoft calendar authentication could not be completed in the background. Verify the Microsoft credentials, then try again and approve the DUO choice shown in HRS Desktop.', /sign-in did not finish/, true],
    ['Graph Explorer returned an invalid Microsoft Graph access token. reason=expired', /sign-in did not finish/, true],
    ['The DUO verification request was denied. Start meeting sync again.', /declined/, false],
    ['The DUO login window expired before verification completed. Start meeting sync again and choose Push or Call promptly.', /not approved in time/, false],
    ['DUO verification timed out. Start a new sync.', /not approved in time/, false],
    ['DUO could not deliver the verification request. Try the phone-call option.', /could not reach your phone/, false],
    ['DUO did not confirm that the verification request was delivered. Try meeting sync again or choose the phone-call option.', /could not reach your phone/, false],
    ['DUO rejected the passcode. Generate a new code in Duo Mobile and try again.', /did not accept the passcode/, false],
    ['The DUO phone call button is not available on the sign-in page.', /not available/, false],
    ['DUO was approved, but Graph Explorer did not complete its Microsoft token exchange within 75 seconds. Try meeting sync again.', /approved the sign-in/, false],
    ['Graph calendar request failed (503); no partial month was imported.', /error 503/, false],
    ['Microsoft Graph returned an invalid calendar page; no partial month was imported.', /could not be read/, false],
    ['Calendar month exceeds the supported 5000 events.', /too many meetings/, false],
    ['Meeting sync timed out. Start a new sync.', /took too long/, false],
    ['A meeting sync is already running in this window.', /still closing/, false],
    ['The meeting sync is no longer accepting input.', /stopped before it was done/, false],
    ['Meeting sync is no longer available.', /stopped before it was done/, false],
    ["HTTPSConnectionPool(host='graph.microsoft.com', port=443): Max retries exceeded", /no connection/, false],
    ['File "/x/python3.9/site-packages/selenium/webdriver/remote/webdriver.py" session not created: This version of ChromeDriver only supports Chrome version 140', /Google Chrome/, false],
    ['The macOS calendar runtime is missing or could not start. Reinstall the macOS build of HRS Desktop.', /Install HRS Desktop again/, false]
  ]
  for (const [message, text, access] of cases) {
    const problem = syncProblem(ipc(message))
    expect(problem?.text, message).toMatch(text)
    expect(problem?.access, message).toBe(access)
    expect(problem?.text.length, message).toBeLessThan(130)
  }
  expect(syncProblem('Could not select the DUO verification method: ' + ipc('There is no pending DUO verification choice for this meeting sync.'))?.text).toMatch(/not approved in time/)
  expect(syncProblem('Could not select the DUO verification method: offline')?.text).toMatch(/Choose again/)
  expect(syncProblem('Meetings loaded. Their offline copy could not be saved.')?.text).toMatch(/could not be kept/)
  // Unknown texts are shown, never swallowed; a sync the user stopped is not a problem.
  expect(syncProblem(ipc('Something new'))).toEqual({ text: 'Something new', access: false })
  expect(syncProblem('x'.repeat(900))?.text.length).toBe(200)
  for (const quiet of [null, '', ipc('Meeting sync cancelled.'), ipc('Meeting sync cancelled because the window closed or reloaded.')]) {
    expect(syncProblem(quiet)).toBeNull()
  }
})
