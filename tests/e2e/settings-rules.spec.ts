import { expect, test } from '@playwright/test'
import { dayName, keepMatters, mattersOnTop, type SettingsFacts, type Waiting } from '../../src/settingsMatters'
import { jiraAway, notDeleted, notInJira, notInTeamData, openLink, passing, plainAnswer, waitsForLink } from '../../src/settingsWords'

// What stands on top of Settings, and in which words the services answer there. No app, only the rules.

const calm: SettingsFacts = {
  today: '2026-12-23',
  calendar: { connected: true, error: null, renewed: false },
  team: { connected: true, numbered: true, foreign: false, unread: false },
  jira: { refused: false },
  update: { state: 'idle', manual: false },
  waiting: []
}
const facts = (change: Partial<SettingsFacts>): SettingsFacts => ({ ...calm, ...change })
const said = (change: Partial<SettingsFacts>) => mattersOnTop(facts(change)).map(matter => [matter.tone, matter.name, matter.text].join(' | '))
const REJECTED = 'Microsoft rejected the saved username or password. Open Settings, Calendar, save the current Microsoft password, then sync again.'

test('nothing stands on top when nothing is wrong, or when an account is not set up at all', () => {
  expect(mattersOnTop(calm)).toEqual([])
  for (const state of ['disabled', 'idle', 'checking'] as const) expect(said({ update: { state, manual: false } })).toEqual([])
  // Without a version nothing was found yet, so the failed check stands beside the version of this app.
  expect(said({ update: { state: 'error', manual: false } })).toEqual([])
  const nobody = { connected: false, numbered: false, foreign: false, unread: false }
  expect(said({ team: nobody, calendar: { connected: false, error: REJECTED, renewed: false } })).toEqual([])
})

test('what does not work comes first, then what can wait in the order of its days, and the update last', () => {
  const waiting: Waiting[] = [
    { kind: 'month', date: '2026-11' },
    { kind: 'deletion', date: '2026-12-15' },
    { kind: 'edit', date: '2026-12-17', key: '9001', issue: 'VDA-147' },
    { kind: 'copy', date: '2026-12-21' },
    { kind: 'copy', date: '2026-12-20' },
    { kind: 'check', date: '2026-12-22' }
  ]
  expect(said({
    waiting,
    calendar: { connected: true, error: REJECTED, renewed: false },
    team: { connected: true, numbered: false, foreign: false, unread: false },
    jira: { refused: true },
    update: { state: 'available', version: '1.0.31', manual: false }
  })).toEqual([
    'bad | Calendar | Password rejected',
    'bad | Jira | Could not sign in',
    'warn | Team data | No employee number yet',
    'warn | Nov 2026 | Not copied under your name',
    'warn | Tue 15 Dec | Deletion not confirmed',
    'warn | Thu 17 Dec | VDA-147 not changed in Jira yet',
    'warn | Sun 20 Dec | Not in team data yet',
    'warn | Mon 21 Dec | Not in team data yet',
    'warn | Tue 22 Dec | Not sure HRS saved it',
    ' | Update | 1.0.31'
  ])
})

test('the calendar is a matter only for what another password or user name can solve, and until it was saved', () => {
  const calendar = (error: string | null, renewed = false) => said({ calendar: { connected: true, error, renewed } })
  expect(calendar(REJECTED)).toEqual(['bad | Calendar | Password rejected'])
  expect(calendar('The Microsoft password has expired and must be changed before meetings can sync.')).toEqual(['bad | Calendar | Password expired'])
  expect(calendar('Microsoft could not find the saved account. Open Settings, Calendar, and verify the saved username.')).toEqual(['bad | Calendar | User name not known'])
  expect(calendar(REJECTED, true)).toEqual([])
  for (const other of [null, 'The Microsoft account is locked. Unlock it before trying meeting sync again.', 'DUO verification timed out. Start a new sync.']) {
    expect(calendar(other)).toEqual([])
  }
})

test('the team data has one matter at a time, and somebody else signed in is the worst of them', () => {
  const team = { connected: true, numbered: false, foreign: false, unread: false }
  expect(said({ team: { ...team, foreign: true, unread: true } })).toEqual(['bad | Team data | Belongs to somebody else'])
  expect(said({ team: { ...team, unread: true } })).toEqual(['warn | Team data | Could not be reached'])
  expect(said({ team })).toEqual(['warn | Team data | No employee number yet'])
})

test('Jira needs a new token only when it refused the saved one; when it does not answer, that can wait', () => {
  const jira = (problem: string | null, refused = false) => said({ jira: { refused, problem } })
  expect(jira(null)).toEqual([])
  expect(jira('JIRA_AUTH_REQUIRED', true)).toEqual(['bad | Jira | Could not sign in'])
  for (const away of ['JIRA 503: <html>', 'JIRA 429: Rate limit exceeded', 'JIRA_REQUEST_TIMEOUT', 'Loading Jira status timed out.', 'fetch failed']) {
    expect(jira(away)).toEqual(['warn | Jira | Could not be reached'])
    expect(jiraAway(away)).toMatch(/ You stay connected\.$/)
    expect(jiraAway(away)).not.toMatch(/JIRA|token|<|_/)
  }
  expect(jira('JIRA 403: {}')).toEqual(['warn | Jira | Refused this account'])
  expect(jiraAway('JIRA 403: {}')).toBe('Jira refused this account. Ask your Jira administrator for access.')
  // A site that is switched off. Nobody asked for a work item here.
  expect(jiraAway('JIRA 404: <html><title>Page unavailable</title>')).toBe('Jira is not available at the moment. Try again later. You stay connected.')
})

test('an update is a matter from the moment it was found until it runs, also when it did not arrive', () => {
  const update = (state: SettingsFacts['update']['state'], version?: string, manual = false) => said({ update: { state, version, manual } })
  for (const state of ['available', 'downloading', 'ready'] as const) expect(update(state, '1.0.31')).toEqual([' | Update | 1.0.31'])
  expect(update('available')).toEqual([' | Update | A new version'])
  expect(update('idle', '1.0.31', true)).toEqual([' | Update | 1.0.31'])
  expect(update('error', '1.0.31')).toEqual(['bad | Update | 1.0.31 was not downloaded'])
  // GitHub is asked again: what was found stays.
  expect(update('checking', '1.0.31')).toEqual([' | Update | 1.0.31'])
})

test('a day that waits twice for the same press stands there once', () => {
  const day: Waiting = { kind: 'copy', date: '2026-12-20' }
  expect(mattersOnTop(facts({ waiting: [day, { ...day }] }))).toHaveLength(1)
  const edit: Waiting = { kind: 'edit', date: '2026-12-17', key: '9001', issue: 'VDA-147' }
  expect(mattersOnTop(facts({ waiting: [edit, { ...edit, key: '9002', issue: 'VDA-12' }] }))).toHaveLength(2)
})

test('a solved matter keeps its place, a new one takes its own, and the list stays the same object while nothing changes', () => {
  const waiting: Waiting[] = [{ kind: 'copy', date: '2026-12-20' }, { kind: 'copy', date: '2026-12-22' }]
  const before = keepMatters([], mattersOnTop(facts({ waiting })))
  expect(keepMatters(before, mattersOnTop(facts({ waiting })))).toBe(before)

  const solved = keepMatters(before, mattersOnTop(facts({ waiting: [waiting[1]] })))
  expect(solved.map(matter => [matter.name, Boolean(matter.done)])).toEqual([['Sun 20 Dec', true], ['Tue 22 Dec', false]])

  // Another day between the two, and a password that stopped working above them.
  const more = keepMatters(solved, mattersOnTop(facts({
    waiting: [waiting[1], { kind: 'copy', date: '2026-12-21' }], calendar: { connected: true, error: REJECTED, renewed: false }
  })))
  expect(more.map(matter => [matter.name, Boolean(matter.done)])).toEqual([['Calendar', false], ['Sun 20 Dec', true], ['Mon 21 Dec', false], ['Tue 22 Dec', false]])

  // It waits again: the same row, not solved any more.
  expect(keepMatters(solved, mattersOnTop(facts({ waiting }))).map(matter => Boolean(matter.done))).toEqual([false, false])
})

test('a day has a year only when it is another one', () => {
  expect(dayName('2026-12-20', '2026-12-23')).toBe('Sun 20 Dec')
  expect(dayName('2025-12-20', '2026-12-23')).toBe('20 Dec 2025')
})

test('every answer is a sentence for people, without codes, addresses or the words of Electron', () => {
  const ipc = (text: string) => `Error invoking remote method 'supabase:signIn': Error: ${text}`
  // The exact texts of Supabase Auth, of the Jira and Slack handlers and of the rules in src and electron.
  const cases: [string, string, RegExp][] = [
    ['the team data', 'Invalid login credentials', /e-mail or the password is not right/],
    ['the team data', 'User already registered', /already an account.*Sign in instead/],
    ['the team data', 'Password should be at least 8 characters.', /at least 8 characters/],
    ['the team data', 'Unable to validate email address: invalid format', /not a complete e-mail/],
    ['the team data', 'For security purposes, you can only request this after 42 seconds.', /Wait 42 seconds/],
    ['the team data', 'email rate limit exceeded', /Wait a few minutes/],
    ['the team data', 'Signups not allowed for this instance', /Ask an administrator/],
    ['the team data', 'TypeError: fetch failed', /^There is no connection to the team data\. Check your internet\.$/],
    ['the team data', 'HRS_DAY_CHANGED: This day changed in HRS. Look at it again and repeat the step.', /HRS has changed this day/],
    ['the team data', 'There is no connection.', /^There is no connection to the team data\. Check your internet\.$/],
    ['the team data', 'AUTH_REQUIRED', /HRS ended the sign-in/],
    ['the team data', 'HRS_TEMPORARY_UNAVAILABLE: HRS returned 503', /HRS is not available.*Try again later/],
    ['the team data', 'Refresh shared tasks before restoring the assignment.', /not loaded yet\. Try again/],
    ['the team data', 'PGRST301: JWSError', /^The team data did not accept this\. Try again\.$/],
    ['Jira', 'Jira credentials are invalid (HTTP 401)', /did not accept this e-mail and token/],
    ['Jira', 'JIRA_AUTH_REQUIRED', /ended the sign-in/],
    ['Jira', 'JIRA_REQUEST_TIMEOUT', /did not answer in time/],
    ['Jira', 'Loading Jira status timed out.', /has not answered yet/],
    ['Jira', 'JIRA 500: {"errorMessages":["try later"]}', /not available at the moment/],
    ['Jira', 'JIRA 429: {"message":"slow down"}', /is busy at the moment/],
    ['Jira', 'JIRA_DELETE_UNCERTAIN: Verify the result before retrying.', /nothing happens twice/],
    ['Jira', 'Reconnect the original Jira account.', /another Jira account/],
    ['Slack', 'Invalid Slack bot token. Expected xoxb- token.', /starts with xoxb-/],
    ['Slack', 'Slack auth.test failed: invalid_auth', /did not accept this token/],
    ['Slack', 'Slack conversations.list failed: missing_scope', /may not read the channels/],
    ['HRS', 'ENOTFOUND hrs.example.invalid', /no connection to HRS/]
  ]
  for (const [service, text, expected] of cases) {
    const words = plainAnswer(ipc(text), service)
    expect(words, text).toMatch(expected)
    expect(words, text).toMatch(/^[A-Z].*\.$/)
    expect(words, text).not.toMatch(/remote method|Error|[{}]|\b[A-Z]+_[A-Z_]+\b|\b[45]\d\d\b/)
    expect(words.length, text).toBeLessThan(140)
  }
  expect(plainAnswer(null, 'Jira')).toBe('')
  // What was written for people already is not changed.
  expect(plainAnswer('This Jira update is already running.', 'Jira')).toBe('This Jira update is already running.')
})

test('what can work later is not given up; everything else can be', () => {
  for (const later of ['fetch failed', 'There is no connection.', 'JIRA_REQUEST_TIMEOUT', 'JIRA 429: slow down', 'JIRA 503: later', "Error invoking remote method 'hrs:getReports': Error: AUTH_REQUIRED",
    'HRS_TEMPORARY_UNAVAILABLE: HRS returned 502', 'HRS did not answer for this day. Nothing was saved. Try again.', 'Deleted in HRS. Jira deletion not confirmed for TEST-8 / 12. Retry in Settings. JIRA 500: x'])
    expect(passing(later), later).toBe(true)
  for (const never of ['This report is no longer in HRS, so nothing was added to Jira TEST-8.', 'Reconnect the original Jira account.', 'JIRA 404: gone', 'JIRA 403: no',
    'JIRA_WORKLOG_DELETE_PERMISSION_REQUIRED: TEST-8', 'JIRA_DELETE_UNCERTAIN: Verify the result before retrying.', 'JIRA_AUTH_REQUIRED']) expect(passing(never), never).toBe(false)
  expect(plainAnswer('JIRA_WORKLOG_DELETE_PERMISSION_REQUIRED: TEST-8', 'Jira')).toBe('This Jira account may not change it.')
  // Jira's own reason, when it gave one.
  expect(notInJira('DEMO-7', 'JIRA 400: {"errorMessages":[],"errors":{"comment":"Comment is required"}}')).toBe('Not in Jira DEMO-7 yet. Jira refused it: Comment is required. Send it again in Settings.')
})

test('a deletion that stopped says how far it came, and why it stopped', () => {
  const jira = 'Deleted in HRS. Jira deletion not confirmed for TEST-8 / second. 0 of 1 Jira deletions confirmed. Retry in Settings. '
  const team = 'Deleted in HRS; linked Jira worklogs are cleared. Not in the team data yet for 2026-12-12. Retry in Settings. '
  expect(plainAnswer(jira + 'Reconnect the original Jira account.', 'HRS'))
    .toBe('Deleted in HRS, but not in Jira yet. This change belongs to another Jira account. Connect that one first.')
  expect(plainAnswer(team + 'fetch failed', 'HRS'))
    .toBe('Deleted in HRS, but not in the team data yet. There is no connection to the team data. Check your internet.')
})

test('the dialog of a day says what became of a deletion, who did not help, and what is safe', () => {
  const said = (text: string) => notDeleted(text, 'Sun 8 Nov'), check = ' Press Check for Sun 8 Nov in Settings.'
  // Before anything was sent, or refused: the day is as it was.
  expect(said('Nothing was deleted. HRS rejected the save (400).')).toBe('HRS refused the deletion. Nothing was deleted.')
  expect(said('Nothing was deleted. HRS rejected the save (400). The comment of the report 15:00–16:00 has more than 2,000 characters. If that is the reason, shorten it first.'))
    .toBe('HRS refused the deletion. Nothing was deleted. The comment of the report 15:00–16:00 has more than 2,000 characters. If that is the reason, shorten it first.')
  expect(said("Error invoking remote method 'hrs:logWork': Error: HRS did not accept the report. Nothing was saved. Try again.")).toBe('HRS refused the deletion. Nothing was deleted. Try again.')
  expect(said('TypeError: fetch failed')).toBe('There is no connection to HRS. Nothing was deleted. Check your internet.')
  expect(said('TimeoutError: The operation was aborted due to timeout')).toBe('HRS did not answer in time. Nothing was deleted. Try again.')
  expect(said("Error invoking remote method 'hrs:getReports': Error: AUTH_REQUIRED")).toBe('HRS ended the sign-in. Nothing was deleted. Sign in again, then try again.')
  expect(said("Error invoking remote method 'hrs:logWork': Error: HRS_DAY_CHANGED: This day changed in HRS. Look at it again and repeat the step."))
    .toBe('This day changed in HRS. Nothing was deleted. Look at it again and repeat the step.')
  expect(said('The HRS day has changed. Look at it again and choose what to delete; no further deletion was attempted. 0 Jira deletions already confirmed.'))
    .toBe('HRS has changed this day. Nothing was deleted. Look at it on Log, then try again.')
  expect(said('The HRS day has changed. Look at it again and choose what to delete; no further deletion was attempted. 1 Jira deletions already confirmed.'))
    .toBe('HRS has changed this day. Nothing was deleted in HRS. Look at it on Log, then try again.')
  expect(said('Nothing was deleted. HRS_NOT_SAVED: HRS answered with error 500. The day is as it was. Try again.')).toBe('HRS answered with error 500. Nothing was deleted. Try again.')
  expect(said('HRS_DIFFERENT: This day was not saved as you sent it. HRS has other hours for it now, so look at them first.')).toBe('HRS has other hours for this day now. Look at them, then delete again.')
  // Another service has its own name already, and a sentence that says it is not said twice.
  for (const answer of ['fetch failed', 'JIRA_REQUEST_TIMEOUT', 'JIRA 503: later', 'JIRA_AUTH_REQUIRED'])
    expect(said(plainAnswer(answer, 'Jira'))).toMatch(/^[^.]*\bJira\b[^.]*\. Nothing was deleted\./)
  expect(said('Nothing was deleted.')).toBe('Nothing was deleted.')
  // HRS did it, or nobody knows.
  expect(said('HRS deletion not confirmed. 0 Jira deletions confirmed; the team data was not changed. Retry the original selection. HRS_PENDING_VERIFICATION: Check this day in HRS before trying again.'))
    .toBe('HRS did not answer, so it is not clear yet whether this was deleted. This is checked by itself.')
  const jira = 'Deleted in HRS. Jira deletion not confirmed for TEST-8 / 12. 0 of 1 Jira deletions confirmed. Retry in Settings. JIRA 503: later'
  expect(said(jira)).toBe('Deleted in HRS, but not in Jira yet. Jira is not available at the moment.' + check)
  expect(said('Deleted in HRS; linked Jira worklogs are cleared. Not in the team data yet for 2026-12-12. Retry in Settings. fetch failed'))
    .toBe('Deleted in HRS, but not in the team data yet. There is no connection to the team data. Check your internet.' + check)
  expect(said('Nothing more was deleted, because the last deletion of this day is not finished. ' + jira))
    .toBe('Nothing more was deleted, because the last deletion of this day is not finished. It is deleted in HRS, but not in Jira yet. Jira is not available at the moment.' + check)
})

test('hours that only HRS has say why, and where they are sent again, once', () => {
  expect(notInJira('DEMO-7', "Error invoking remote method 'jira:addWorklog': Error: JIRA_REQUEST_TIMEOUT", ['Sun 8 Nov 10:00', 'Sun 8 Nov 14:00']))
    .toBe('Not in Jira DEMO-7 yet: Sun 8 Nov 10:00, Sun 8 Nov 14:00. Jira did not answer in time. Send it again in Settings.')
  expect(notInJira('DEMO-7', 'JIRA 403: {"errorMessages":["You do not have the permission"]}')).toBe('Not in Jira DEMO-7 yet. This Jira account may not change it. Send it again in Settings.')
  expect(notInTeamData('fetch failed')).toBe('Not in the team data yet. There is no connection to the team data. Check your internet. Send it again in Settings.')
  expect(notInTeamData('Supabase did not confirm every report. Retry sync only.')).toBe('Not in the team data yet. Not every report arrived. Send it again in Settings.')
  expect(notInTeamData('SOME_CODE {"x":1}')).toBe('Not in the team data yet. The team data did not accept this. Send it again in Settings.')
})

test('the sentence about the link in the e-mail is recognized, so it can be sent again', () => {
  expect(openLink(' dana@example.invalid ')).toBe('Open the link we sent to dana@example.invalid on this computer, while HRS Desktop is running. Then sign in here.')
  expect(waitsForLink(null, openLink('dana@example.invalid'))).toBe(true)
  expect(waitsForLink('It is on its way again. ' + openLink('dana@example.invalid'), null)).toBe(true)
  expect(waitsForLink('Invalid login credentials', null)).toBe(false)
})
