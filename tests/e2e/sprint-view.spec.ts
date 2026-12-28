import { expect, test } from '@playwright/test'
import { budgetUse, missingSprints, momentLabel, sprintLeft, sprintProblem, sprintSpan, usedOf, type SprintTaskHours } from '../../src/sprintView'
import type { JiraSprintIssue } from '../../src/types/hrs'
import { loadMain } from './jira-main'

const today = '2026-12-23'

test('the days of a sprint are one range, and a year is said only when it is another one', () => {
  expect(sprintSpan('2026-12-13', '2026-12-31', today)).toBe('13–31 Dec')
  expect(sprintSpan('2026-11-29', '2026-12-12', today)).toBe('29 Nov – 12 Dec')
  expect(sprintSpan('2026-12-20', '2027-01-02', today)).toBe('20 Dec – 2 Jan 2027')
  expect(sprintSpan('2025-12-28', '2026-01-10', today)).toBe('28 Dec 2025 – 10 Jan')
  expect(sprintSpan('2025-03-02', '2025-03-15', today)).toBe('2–15 Mar 2025')
  expect(sprintSpan('2025-03-30', '2025-04-12', today)).toBe('30 Mar – 12 Apr 2025')
  expect(sprintSpan('2026-12-23', '2026-12-23', today)).toBe('23 Dec')
  expect(sprintSpan(null, '2026-12-31', today)).toBe('until 31 Dec')
  expect(sprintSpan('2026-12-13', null, today)).toBe('from 13 Dec')
  expect(sprintSpan(null, null, today)).toBe('no dates')
})

test('how long a sprint still runs is counted in days of Israel', () => {
  const left = (endDate: string | null, state: 'active' | 'closed' = 'active') => sprintLeft({ state, endDate }, today)
  expect(left('2026-12-31T17:00:00.000Z')).toBe('8 days left')
  expect(left('2026-12-24T09:00:00.000Z')).toBe('1 day left')
  expect(left('2026-12-23T21:59:00.000Z')).toBe('ends today')
  expect(left('2026-12-23T22:01:00.000Z')).toBe('1 day left') // already the 24th in Israel
  expect(left('2026-12-20T17:00:00.000Z')).toBe('ended, still open in Jira')
  expect(left('2026-12-31T17:00:00.000Z', 'closed')).toBe('ended')
  expect(left(null)).toBe('')
  expect(momentLabel('2026-12-22T12:05:00.000Z', today)).toBe('Tue 22 Dec, 14:05')
  expect(momentLabel('2025-07-01T06:00:00.000Z', today)).toBe('Tue 1 Jul 2025, 09:00')
  expect(momentLabel('not a date', today)).toBe('')
})

test('a budget is compared with everything ever reported, and nothing is guessed', () => {
  const issue = (hours: number) => ({ estimateSeconds: hours * 3600 }) as JiraSprintIssue
  const usage = (budget: number | null, totalMinutes?: number | null) =>
    ({ usedSeconds: 3600, budgetSeconds: budget === null ? null : budget * 3600, totalMinutes }) as SprintTaskHours
  expect(budgetUse(issue(0), usage(8, 420))).toMatchObject({ minutes: 480, estimated: false, percent: 88, left: 60, tone: 'over' })
  expect(budgetUse(issue(20), usage(4, 330))).toMatchObject({ minutes: 240, estimated: false, left: -90 })
  expect(budgetUse(issue(3), usage(null, 120))).toMatchObject({ minutes: 180, estimated: true, left: 60 })
  expect(budgetUse(issue(0), usage(0, 30))).toMatchObject({ minutes: 0, percent: null, left: null })
  // Still loading, and not available: no part of the budget is claimed to be left.
  expect(budgetUse(issue(0), usage(8))).toMatchObject({ percent: null, left: null })
  expect(budgetUse(issue(0), usage(8, null))).toMatchObject({ percent: null, left: null })
  expect([usedOf(420, 480), usedOf(undefined, 480), usedOf(null, 480), usedOf(30, 0), usedOf(null, 0)])
    .toEqual(['7:00 / 8:00', '… / 8:00', 'Unavailable, budget 8:00', '0:30', 'Unavailable'])
})

test('what a service answers becomes plain words, and raw text is never shown', () => {
  const remote = (text: string) => new Error(`Error invoking remote method 'jira:getSprintIssues': Error: ${text}`)
  expect(sprintProblem(remote('JIRA_AUTH_REQUIRED'))).toEqual({ text: 'Jira did not accept the sign-in.', settings: 'jira' })
  expect(sprintProblem(remote('JIRA 502: <html><body>Bad gateway</body></html>'))).toEqual({ text: 'Jira has a problem at the moment.' })
  // Jira's own reason, when it gave one.
  expect(sprintProblem(remote('JIRA 400: {"errorMessages":["Field is required"]}'))).toEqual({ text: 'Jira refused it: Field is required.' })
  expect(sprintProblem(remote('JIRA 400: {"errorMessages":[],"errors":{"resolution":"Resolution is required."}}'))).toEqual({ text: 'Jira refused it: Resolution is required.' })
  expect(sprintProblem(remote('JIRA 400: <html>'))).toEqual({ text: 'Jira did not accept it.' })
  expect(sprintProblem(remote('JIRA 403: {"errorMessages":["No access"]}'))).toEqual({ text: 'Your Jira user has no permission for it.' })
  expect(sprintProblem(remote('TypeError: fetch failed'), 'The team data')).toEqual({ text: 'The team data cannot be reached.' })
  expect(sprintProblem(remote('JWT expired'), 'The team data')).toEqual({ text: 'The team data needs a new sign-in.', settings: 'team' })
  // A sentence made for people stays as it is; everything else is said in general.
  expect(sprintProblem(remote('The sprint was closed by somebody else'))).toEqual({ text: 'The sprint was closed by somebody else.' })
  for (const raw of ['{"code":"PGRST116"}', 'duplicate key value violates unique constraint "task_completion_pkey"', '<!DOCTYPE html>', '', 'x'.repeat(400),
    'Unexpected end of JSON input', "Cannot read properties of undefined (reading 'fields')", 'Invalid Jira transition ID.', 'String too short (minimum 1)']) {
    expect(sprintProblem(remote(raw)).text).toBe('Jira did not answer as expected.')
  }
})

test('sprints that did not come are told, but not a project that Jira always refuses', () => {
  const ok = { status: 'fulfilled' as const, value: [] }
  const no = (reason: string) => ({ status: 'rejected' as const, reason: new Error(`Error invoking remote method 'jira:getSprints': Error: ${reason}`) })
  expect(missingSprints([ok, ok], [ok, ok])).toBeUndefined()
  // An account that sees only one of the two projects gets this answer every time.
  expect(missingSprints([ok, no("JIRA 400: No project could be found with key 'DEMO'.")], [ok])).toBeUndefined()
  expect(missingSprints([ok, no('JIRA 429: slow down')], [ok])?.text).toBe('Some sprints did not load. Jira is busy at the moment.')
  expect(missingSprints([ok, ok], [ok, no('JIRA_REQUEST_TIMEOUT')])?.text).toBe('Some sprints did not load. Jira took too long to answer.')
  expect(missingSprints([ok], [no('JIRA 403: {}')])?.text).toBe('The list of sprints was not refreshed. Your Jira user has no permission for it.')
  expect(missingSprints([no('JIRA_AUTH_REQUIRED')], [no('JIRA_AUTH_REQUIRED')])).toEqual({ text: 'The list of sprints was not refreshed. Jira did not accept the sign-in.', settings: 'jira' })
})

test('the people of a work item are everybody whom its number counts, also those who reported only before this sprint', async () => {
  const taskId = 'aaaaaaaa-0000-4000-8000-000000000001', person = (employeeId: number, employeeName: string, completedAt: string | null) => ({ employeeId, employeeName, completedAt })
  // What the team's database answers: the hours of this sprint, and everybody who ever reported (migration 005).
  const rows: Record<string, unknown[]> = {
    shared_fictive_tasks: [{ id: taskId, jira_issue_key: 'DEMO-1', name: 'Landing page', planned_seconds: null, capped_seconds: null }],
    get_shared_fictive_task_usage: [{ task_id: taskId, used_seconds: 7200, employees: [{ employeeId: 2, employeeName: 'Noa Example', seconds: 7200 }] }],
    get_sprint_task_completion_status: [{ task_id: taskId, required_count: 3, completed_count: 1, completions: [person(3, 'Dana Example', null), person(2, 'Noa Example', '2026-12-20T08:00:00Z'), person(4, 'Omer Example', null)] }]
  }
  const handlers = new Map<string, (...args: unknown[]) => unknown>(), answer = (name: string) => Promise.resolve({ data: rows[name], error: null })
  const { registerSupabaseIpc } = await loadMain<{ registerSupabaseIpc: () => void }>('electron/ipc/supabase.ts', {
    electron: { app: { isPackaged: true, getPath: () => '/nowhere', getVersion: () => '0.0.0', on() {} }, shell: {}, session: {}, BrowserWindow: class {}, safeStorage: { isEncryptionAvailable: () => false },
      ipcMain: { handle: (name: string, handler: (...args: unknown[]) => unknown) => { handlers.set(name, handler) }, on() {} } },
    'electron-store': class { get() {} set() {} delete() {} has() { return false } },
    keytar: { getPassword: async () => null, setPassword: async () => {}, deletePassword: async () => true },
    '@supabase/supabase-js': { createClient: () => ({
      auth: { onAuthStateChange() {}, getUser: async () => ({ data: { user: { id: 'u-noa', email: 'noa@example.invalid' } }, error: null }) },
      from: (table: string) => ({ select: () => ({ in: () => answer(table) }) }), rpc: answer
    }) }
  })
  registerSupabaseIpc()
  const [usage] = await handlers.get('supabase:getSprintTaskUsage')!({}, { issueKeys: ['DEMO-1'], startDate: '2026-12-14', endDate: '2026-12-31' }) as SprintTaskHours[]
  expect(usage.employees.map(({ employeeName, seconds, completedAt }) => [employeeName, seconds, Boolean(completedAt)])).toEqual([['Noa Example', 7200, true], ['Dana Example', 0, false], ['Omer Example', 0, false]])
  expect([usage.completionCount, usage.completionRequiredCount]).toEqual([1, usage.employees.length])
})
