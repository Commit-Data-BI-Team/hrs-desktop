import { expect, test } from '@playwright/test'
import { button, run } from './saving-app'
import { answer } from './jira-main'
import { add, choose, dialog, field, jiraForTasks, openAddTask, start, type Refusal } from './task-app'

// A new task makes an issue in Jira, a task on this computer and one for the team. When one of these steps fails, the next
// try goes on from there. The window and electron/ipc/jira.ts are the real ones, only Jira and Supabase are invented.

test.setTimeout(60_000)
test('an issue that Jira made is told, also when its hours could not be written, and hours of any length are taken', async () => {
  const jira = await jiraForTasks()
  const make = (hours: number, more: object = {}) => jira.call('jira:createIssue', { parentIssueKey: 'DEMO-1', summary: 'Launch page', estimateSeconds: Math.round(hours * 3600), ...more })
  expect(await make(9)).toMatchObject({ key: 'DEMO-90', estimateProblem: null })
  // 1.33 hours are no whole minutes. Jira stores minutes.
  expect(await make(1.33)).toMatchObject({ key: 'DEMO-91', estimateProblem: null })
  jira.estimate = { status: 400, body: { errors: { timetracking: "Field 'timetracking' cannot be set." } } }
  expect(await make(9)).toMatchObject({ key: 'DEMO-92', estimateProblem: expect.stringContaining('cannot be set') })
  expect(jira.issues.map(issue => issue.estimate)).toEqual([9 * 3600, 80 * 60, 0])
})

test('an issue whose answer was lost is looked for before another one is made', async () => {
  const jira = await jiraForTasks()
  const make = (summary: string, more: object = {}) => jira.call('jira:createIssue', { parentIssueKey: 'DEMO-1', summary, ...more }).then(issue => issue.key, error => error.message)
  // Nothing was sent, or Jira refused it: there is no issue, and the reason is told as it is.
  jira.parent = 'lost'
  expect(await make('Launch page')).toBe('fetch failed')
  jira.parent = null
  jira.post = { status: 400, body: { errors: { priority: 'Priority is required.' } } }
  expect(await make('Launch page')).toContain('Priority is required.')
  expect(jira.issues).toEqual([])
  for (const lost of ['lost', { status: 504 }] as Refusal[]) {
    jira.issues.length = 0
    jira.post = lost
    expect(await make('Launch page')).toMatch(/^Jira did not say whether it made the task\. /)
    jira.post = null
    expect(await make('Launch page', { again: true })).toBe('DEMO-90')
    expect(await make('Another page', { again: true })).toBe('DEMO-91') // Nobody made this one yet.
    expect(jira.issues.map(issue => issue.summary)).toEqual(['Launch page', 'Another page'])
  }
  // The search shows a new issue only some seconds later. Until then it is looked for again.
  jira.issues.length = 0
  jira.post = 'lost'
  expect(await make('Late page')).toMatch(/^Jira did not say whether it made the task\. /)
  jira.post = null
  jira.late = 2
  expect(await make('Late page', { again: true })).toBe('DEMO-90')
  expect(await make('Another page', { again: true })).toBe('DEMO-91')
  // The search of Jira lags behind. What was made here a moment ago is known without it.
  jira.found = false
  expect(await make('Another page', { again: true })).toBe('DEMO-91')
  expect(await make('Launch page', { issueKey: 'DEMO-90' })).toBe('DEMO-90')
  // Without a try before it, the same name is a second task.
  expect(await make('Another page')).toBe('DEMO-92')
  expect(jira.issues).toHaveLength(3)
})

test('the issue of another task with the same name is never the one of an earlier try', async () => {
  const jira = await jiraForTasks()
  const make = (more: object = {}) => jira.call('jira:createIssue', { parentIssueKey: 'DEMO-1', summary: 'Design', ...more }).then(issue => issue.key, error => error.message)
  // Two projects of a customer share one epic, and both have this task. The first try for the second one leaves nothing in Jira.
  expect(await make()).toBe('DEMO-90')
  jira.parent = 'lost'
  expect(await make()).toBe('fetch failed')
  jira.parent = null
  // What was made here last is known without a search, everything before it only by the search. An old task can have a key of another form.
  expect(await make({ again: true, taken: ['DEMO-90', 'BY HAND'] })).toBe('DEMO-91')
  expect(await make({ summary: 'Testing' })).toBe('DEMO-92')
  expect(await make({ again: true, taken: ['DEMO-90', 'DEMO-91'] })).toBe('DEMO-93')
  // An answer that was lost is still looked for, also while the search shows only the issues of the others.
  jira.post = 'lost'
  expect(await make()).toMatch(/^Jira did not say whether it made the task\. /)
  jira.post = null
  jira.late = 1
  expect(await make({ again: true, taken: ['DEMO-90', 'DEMO-91', 'DEMO-93'] })).toBe('DEMO-94')
  expect(jira.issues).toHaveLength(5)
})

test('a task that failed after its issue was made goes on with this issue', async () => run({ shared: [] }, async ({ app, page }) => {
  const { jira, world } = await start(app, page)
  await openAddTask(page)
  await field(page, 'Task name').fill('Launch page')
  await choose(page, 'Task in HRS', /Design sync/)
  await choose(page, 'Jira epic', /DEMO-1/)
  await world({ broken: 'pm:upsertMission' })
  await add(page).click()
  const alert = dialog(page).getByRole('alert')
  await expect(alert).toContainText('Adding the task failed. The disk is full. DEMO-90 is in Jira already.')
  // Another step fails the second time, after the task was stored here.
  await world({ broken: 'pm:addSyncAuditEntry' })
  await add(page).click()
  await expect.poll(async () => (await world()).shared).toEqual(['DEMO-90 Launch page '])
  await expect(alert).toContainText('DEMO-90 is in Jira already.')
  await world({ broken: '' })
  await add(page).click()
  await expect(dialog(page)).toBeHidden()
  expect(jira.issues.map(issue => issue.key)).toEqual(['DEMO-90'])
  const { shared, missions } = await world()
  expect(missions).toHaveLength(1)
  expect(shared).toEqual(['DEMO-90 Launch page '])

  // The next task of the same name was wanted: the one before is finished.
  await openAddTask(page)
  await field(page, 'Task name').fill('Launch page')
  await choose(page, 'Task in HRS', /Design sync/)
  await add(page).click()
  await expect(dialog(page)).toBeHidden()
  expect(jira.issues.map(issue => issue.key)).toEqual(['DEMO-90', 'DEMO-91'])
}))

test('another name is a new task, and an answer that was lost does not make a second issue', async () => run({ shared: [] }, async ({ app, page }) => {
  const { jira, world } = await start(app, page)
  await openAddTask(page)
  await field(page, 'Task name').fill('Launch page')
  await choose(page, 'Task in HRS', /Design sync/)
  await choose(page, 'Jira epic', /DEMO-1/)
  jira.post = 'lost'
  await add(page).click()
  const alert = dialog(page).getByRole('alert')
  await expect(alert).toContainText('Adding the task failed. Jira did not say whether it made the task.')
  await expect(alert).not.toContainText(/JIRA|_|remote method/)
  jira.post = null
  // Closed and opened again, it is still the same task.
  await dialog(page).getByRole('button', { name: 'Cancel', exact: true }).click()
  await openAddTask(page)
  await field(page, 'Task name').fill('Launch page')
  await choose(page, 'Task in HRS', /Design sync/)
  await world({ broken: 'pm:upsertMission' })
  await add(page).click()
  await expect(alert).toContainText('DEMO-90 is in Jira already.')
  await world({ broken: '' })
  await field(page, 'Task name').fill('Landing page')
  await add(page).click()
  await expect(dialog(page)).toBeHidden()
  expect(jira.issues.map(issue => [issue.key, issue.summary])).toEqual([['DEMO-90', 'Launch page'], ['DEMO-91', 'Landing page']])
  expect((await world()).shared).toEqual(['DEMO-91 Landing page '])
}))

test('the same name goes on with its issue until the team has the task', async () => run({ shared: [] }, async ({ app, page }) => {
  const { jira, world } = await start(app, page)
  const again = async () => {
    await openAddTask(page)
    await field(page, 'Task name').fill('Launch page')
    await choose(page, 'Task in HRS', /Design sync/)
    await add(page).click()
    await expect(dialog(page)).toBeHidden()
  }
  await openAddTask(page)
  await choose(page, 'Task in HRS', /Design sync/)
  await choose(page, 'Jira epic', /DEMO-1/)
  await field(page, 'Task name').fill('Launch page')
  await world({ away: ['Launch page'] })
  await add(page).click()
  await expect(dialog(page)).toBeHidden()
  await expect(page.locator('.manual-report')).toContainText('The team does not see this task yet. There is no connection.')
  // Somebody who does not trust that adds it once more. It is still the same task.
  await again()
  expect(jira.issues.map(issue => issue.key)).toEqual(['DEMO-90'])
  expect((await world({ away: [] })).missions).toHaveLength(1)
  await button(page, 'Try again').click()
  await expect(page.locator('#manual-task')).toHaveValue('Launch page · Shared')
  // The team has it. The next one of this name was wanted, as in the month after this one.
  await again()
  expect(jira.issues.map(issue => issue.key)).toEqual(['DEMO-90', 'DEMO-91'])
}))

test('a task is added although Jira does not take its hours, and that is said', async () => run({ shared: [] }, async ({ app, page }) => {
  const { jira, world } = await start(app, page)
  jira.estimate = { status: 400, body: { errors: { timetracking: "Field 'timetracking' cannot be set." } } }
  await openAddTask(page)
  // Longer ones are refused where the task is stored, after Jira has made the issue.
  await field(page, 'Notes').fill('n'.repeat(5000))
  await field(page, 'Task name').fill('n'.repeat(300))
  expect([(await field(page, 'Task name').inputValue()).length, (await field(page, 'Notes').inputValue()).length]).toEqual([240, 4000])
  await field(page, 'Task name').fill('Launch page')
  await choose(page, 'Task in HRS', /Design sync/)
  await choose(page, 'Jira epic', /DEMO-1/)
  await field(page, 'Task cap').fill('9')
  await add(page).click()
  await expect(dialog(page)).toBeHidden()
  await expect(page.getByText('The task was added. Its hours are not in Jira. Enter them there in DEMO-90.')).toBeVisible()
  expect(jira.issues).toHaveLength(1)
  expect((await world()).shared).toEqual(['DEMO-90 Launch page 9'])
}))

test('without Jira the dialog says so, also for a customer with an epic, and asks Jira again at the next press', async () => run({ shared: [] }, async ({ app, page }) => {
  await page.evaluate(() => window.hrs.upsertCustomerProjectMapping({ hrsCustomerName: 'Acme Labs', jiraProjectKeys: [], jiraEpicKeys: ['DEMO-1'], defaultJiraIssueKey: 'DEMO-1', active: true }))
  const { jira, world } = await start(app, page, true)
  await openAddTask(page)
  await field(page, 'Task name').fill('Launch page')
  await choose(page, 'Task in HRS', /Design sync/)
  await add(page).click()
  await expect(field(page, 'Jira epic')).toHaveAttribute('aria-invalid', 'true')
  await expect(dialog(page)).toContainText('Connect Jira in Settings first.')
  expect(jira.issues).toEqual([])
  jira.refused = false
  await add(page).click()
  await expect(dialog(page)).toBeHidden()
  expect((await world()).shared).toEqual(['DEMO-90 Launch page '])
}))

test('what Jira refuses is told in plain words', async () => run({ shared: [] }, async ({ app, page }) => {
  const { jira } = await start(app, page)
  await openAddTask(page)
  await field(page, 'Task name').fill('Launch page')
  await choose(page, 'Task in HRS', /Design sync/)
  await choose(page, 'Jira epic', /DEMO-1/)
  const alert = dialog(page).getByRole('alert')
  for (const [status, body, words] of [
    [403, { message: 'Forbidden', code: 'SCOPE_MISMATCH' }, 'Your Jira account is not allowed to do this.'],
    [400, { errorMessages: [], errors: { customfield_10011: 'Epic Name is required.' } }, 'Jira refused it: Epic Name is required.'],
    [410, { errorMessages: ['The requested API has been removed. Please migrate to the other one. A full migration guideline is available at https://jira.example.invalid/changelog/#CHANGE-1 and in the forum.'] }, 'Jira refused it.'],
    [429, 'Rate limit exceeded', 'Jira has too many requests right now. Wait a minute.']
  ] as const) {
    jira.post = { status, body }
    await add(page).click()
    await expect(alert).toHaveText(`Adding the task failed. ${words}`)
  }
  expect(jira.issues).toEqual([])
}))
