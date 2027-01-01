import { expect, test } from '@playwright/test'
import { dayName, keepMatters, mattersOnTop, type SettingsFacts } from '../../src/settingsMatters'
import { CONFIRM_REPORT_ACCOUNT, MISSING_EMPLOYEE_MAPPING, WRONG_REPORT_ACCOUNT } from '../../src/reportProfile'
import { away, jiraAway, jiraLater, notDeleted, openLink, plainAnswer, supabaseLater, waitsForLink } from '../../src/settingsWords'

// What stands on top of Settings, and in which words the services answer there. No app, only the rules.

const calm: SettingsFacts = {
  calendar: { connected: true, error: null, renewed: false },
  team: { connected: true, numbered: true, foreign: false, unread: false, unconfirmed: false },
  jira: { refused: false },
  update: { state: 'idle', manual: false }
}
const facts = (change: Partial<SettingsFacts>): SettingsFacts => ({ ...calm, ...change })
const said = (change: Partial<SettingsFacts>) => mattersOnTop(facts(change)).map(matter => [matter.tone, matter.name, matter.text].join(' | '))
const REJECTED = 'Microsoft rejected the saved username or password. Open Settings, Calendar, save the current Microsoft password, then sync again.'

test('nothing stands on top when nothing is wrong, or when an account is not set up at all', () => {
  expect(mattersOnTop(calm)).toEqual([])
  for (const state of ['disabled', 'idle', 'checking'] as const) expect(said({ update: { state, manual: false } })).toEqual([])
  // Without a version nothing was found yet, so the failed check stands beside the version of this app.
  expect(said({ update: { state: 'error', manual: false } })).toEqual([])
  const nobody = { connected: false, numbered: false, foreign: false, unread: false, unconfirmed: false }
  expect(said({ team: nobody, calendar: { connected: false, error: REJECTED, renewed: false } })).toEqual([])
})

test('what does not work comes first, then what can wait, and the update last', () => {
  expect(said({
    calendar: { connected: true, error: REJECTED, renewed: false },
    team: { connected: true, numbered: false, foreign: false, unread: false, unconfirmed: false },
    jira: { refused: true },
    update: { state: 'available', version: '1.0.31', manual: false }
  })).toEqual([
    'bad | Calendar | Password rejected',
    'bad | Jira | Could not sign in',
    'warn | Supabase | No employee number yet',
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

test('Supabase has one matter at a time, and somebody else signed in is the worst of them', () => {
  const team = { connected: true, numbered: false, foreign: false, unread: false, unconfirmed: false }
  expect(said({ team: { ...team, foreign: true, unread: true } })).toEqual(['bad | Supabase | Belongs to somebody else'])
  expect(said({ team: { ...team, unread: true } })).toEqual(['warn | Supabase | Could not be reached'])
  expect(said({ team: { ...team, unconfirmed: true } })).toEqual(['warn | Supabase | No employee number yet'])
  expect(said({ team: { ...team, numbered: true, unconfirmed: true } })).toEqual(['warn | Supabase | Is this your account?'])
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

test('a solved matter keeps its place, a new one takes its own, and the list stays the same object while nothing changes', () => {
  const calendar = { connected: true, error: REJECTED, renewed: false }, jira = { refused: true }, update = { state: 'available' as const, version: '1.0.31', manual: false }
  const before = keepMatters([], mattersOnTop(facts({ calendar, update })))
  expect(keepMatters(before, mattersOnTop(facts({ calendar, update })))).toBe(before)

  const names = (list: typeof before) => list.map(matter => [matter.name, Boolean(matter.done)])
  const solved = keepMatters(before, mattersOnTop(facts({ update })))
  expect(names(solved)).toEqual([['Calendar', true], ['Update', false]])
  // A token that stopped working stands between the two.
  expect(names(keepMatters(solved, mattersOnTop(facts({ jira, update }))))).toEqual([['Calendar', true], ['Jira', false], ['Update', false]])
  // It is there again: the same row, not solved any more.
  expect(names(keepMatters(solved, mattersOnTop(facts({ calendar, update }))))).toEqual([['Calendar', false], ['Update', false]])
})

test('a day has a year only when it is another one', () => {
  expect(dayName('2026-12-20', '2026-12-23')).toBe('Sun 20 Dec')
  expect(dayName('2025-12-20', '2026-12-23')).toBe('20 Dec 2025')
})

test('every answer is a sentence for people, without codes, addresses or the words of Electron', () => {
  const ipc = (text: string) => `Error invoking remote method 'supabase:signIn': Error: ${text}`
  // The exact texts of Supabase Auth, of the Jira and Slack handlers and of the rules in src and electron.
  const cases: [string, string, RegExp][] = [
    ['Supabase', 'Invalid login credentials', /e-mail or the password is not right/],
    ['Supabase', 'User already registered', /already an account.*Sign in instead/],
    ['Supabase', 'Password should be at least 8 characters.', /at least 8 characters/],
    ['Supabase', 'Unable to validate email address: invalid format', /not a complete e-mail/],
    ['Supabase', 'For security purposes, you can only request this after 42 seconds.', /Wait 42 seconds/],
    ['Supabase', 'email rate limit exceeded', /Wait a few minutes/],
    ['Supabase', 'Signups not allowed for this instance', /Ask an administrator/],
    ['Supabase', 'TypeError: fetch failed', /^There is no connection to Supabase\. Check your internet\.$/],
    ['Supabase', 'HRS_DAY_CHANGED: This day changed in HRS. Look at it again and repeat the step.', /HRS has changed this day/],
    ['Supabase', 'There is no connection.', /^There is no connection to Supabase\. Check your internet\.$/],
    ['Supabase', 'AUTH_REQUIRED', /HRS ended the sign-in/],
    ['Supabase', 'HRS_TEMPORARY_UNAVAILABLE: HRS returned 503', /HRS is not available.*Try again later/],
    ['Supabase', 'Refresh shared tasks before restoring the assignment.', /not loaded yet\. Try again/],
    ['Supabase', 'PGRST301: JWSError', /^Supabase did not accept this\. Try again\.$/],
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

test('a service that cannot help right now is told apart from one answer that only one day gets', () => {
  const deletion = 'Deleted in HRS. Jira deletion not confirmed for TEST-8 / 12. 0 of 1 Jira deletions confirmed. '
  for (const [text, service] of [
    ['JIRA_REQUEST_TIMEOUT', 'Jira'], ['JIRA_AUTH_REQUIRED', 'Jira'], ['JIRA 429: slow down', 'Jira'], ['JIRA 503: later', 'Jira'], [deletion + 'JIRA 503: later', 'Jira'],
    ['Supabase does not answer.', 'Supabase'], [deletion + 'Supabase does not answer.', 'Supabase'],
    ["Error invoking remote method 'hrs:getReports': Error: AUTH_REQUIRED", 'HRS'], ['HRS_TEMPORARY_UNAVAILABLE: HRS returned 502', 'HRS']
  ] as const) for (const asked of ['HRS', 'Jira', 'Supabase'] as const) expect(away(Error(text), asked), text).toBe(service)
  // Nobody is named, so it is the one that was asked.
  for (const text of ['fetch failed', 'There is no connection.']) for (const asked of ['HRS', 'Jira', 'Supabase'] as const) expect(away(Error(text), asked), text).toBe(asked)
  for (const one of ['JIRA_REPORT_CHANGED: TEST-8', 'JIRA_HAS_HOURS: TEST-8', 'Reconnect the original Jira account.', 'JIRA 404: gone', 'JIRA 403: no',
    'JIRA_WORKLOG_DELETE_PERMISSION_REQUIRED: TEST-8', 'JIRA_DELETE_UNCERTAIN: Verify the result before retrying.', 'Ownership review required: two people.']) expect(away(Error(one), 'Jira'), one).toBeNull()
  expect(plainAnswer('JIRA_WORKLOG_DELETE_PERMISSION_REQUIRED: TEST-8', 'Jira')).toBe('This Jira account may not change it.')
})

test('the dialog of a day says what became of a deletion, who did not help, and what is safe', () => {
  const said = (text: string) => notDeleted(text)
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
  expect(said('HRS deletion not confirmed. 0 Jira deletions confirmed; Supabase was not changed. Retry the original selection. HRS_PENDING_VERIFICATION: Check this day in HRS before trying again.'))
    .toBe('HRS did not answer, so it is not clear yet whether this was deleted. This is checked by itself.')
  const jira = 'Deleted in HRS. Jira deletion not confirmed for TEST-8 / 12. 0 of 1 Jira deletions confirmed. '
  expect(said(jira + 'JIRA 503: later')).toBe('Deleted in HRS. Jira gets it later.')
  expect(said(jira + 'JIRA_AUTH_REQUIRED')).toBe('Deleted in HRS. Jira gets it once it is connected again in Settings.')
  expect(said('Deleted in HRS; linked Jira worklogs are cleared. Not in Supabase yet for 2026-12-12. fetch failed')).toBe('Deleted in HRS. Supabase gets it later.')
  expect(said('Nothing more was deleted, because the last deletion of this day is not finished. ' + jira + 'JIRA 503: later'))
    .toBe('Nothing was deleted. The last deletion of this day is still on its way. Jira is not available at the moment. Try again later.')
  expect(said('Nothing more was deleted, because the last deletion of this day is not finished. ' + jira + 'JIRA_AUTH_REQUIRED'))
    .toBe('Nothing was deleted. The last deletion of this day is still on its way. Jira ended the sign-in. Create a new token and connect again.')
})

test('hours that only HRS has go on by themselves: nothing sends anybody to Settings, except for a connection', () => {
  const when = ['Sun 8 Nov 10:00', 'Sun 8 Nov 14:00']
  for (const reason of ["Error invoking remote method 'jira:addWorklog': Error: JIRA_REQUEST_TIMEOUT", 'fetch failed', 'JIRA 503: down', 'JIRA 429: busy', 'Reconnect the original Jira account.'])
    expect(jiraLater('DEMO-7', reason, when), reason).toBe('Jira gets it later.')
  for (const reason of ['JIRA_AUTH_REQUIRED', 'Connect Jira first.']) expect(jiraLater('DEMO-7', reason), reason).toBe('Jira gets it once it is connected again in Settings.')
  // What Jira refuses stays as it is, with the reason of Jira when it gave one.
  expect(jiraLater('DEMO-7', 'JIRA 403: {"errorMessages":["You do not have the permission"]}', when)).toBe('Jira DEMO-7 stays as it is for Sun 8 Nov 10:00, Sun 8 Nov 14:00. This Jira account may not change it.')
  expect(jiraLater('DEMO-7', 'JIRA 400: {"errorMessages":[],"errors":{"comment":"Comment is required"}}')).toBe('Jira DEMO-7 stays as it is. Jira refused it: Comment is required.')
  for (const reason of ['fetch failed', 'Supabase did not confirm every report. Retry sync only.', 'SOME_CODE {"x":1}']) expect(supabaseLater(reason), reason).toBe('Supabase gets it later.')
  expect(supabaseLater('Sign in to Supabase in Settings.')).toBe('Supabase gets it once it is connected in Settings.')
  // What only a person can solve is not called "later".
  for (const [reason, words] of [
    [CONFIRM_REPORT_ACCOUNT, 'Supabase gets it once you confirm your account in Settings.'],
    [WRONG_REPORT_ACCOUNT, 'Supabase gets it once your own account is connected in Settings.'],
    [MISSING_EMPLOYEE_MAPPING, 'Supabase gets it once an administrator links your account.'],
    ['Ownership review required: two people.', 'Supabase does not take it yet. Ask an administrator.']
  ]) expect(supabaseLater(`Error invoking remote method 'supabase:prepareReportSync': Error: ${reason}`)).toBe(words)
})

test('the sentence about the link in the e-mail is recognized, so it can be sent again', () => {
  expect(openLink(' dana@example.invalid ')).toBe('Open the link we sent to dana@example.invalid on this computer, while HRS Desktop is running. Then sign in here.')
  expect(waitsForLink(null, openLink('dana@example.invalid'))).toBe(true)
  expect(waitsForLink('It is on its way again. ' + openLink('dana@example.invalid'), null)).toBe(true)
  expect(waitsForLink('Invalid login credentials', null)).toBe(false)
})
