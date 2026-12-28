import { expect, test, type Page } from '@playwright/test'
import type { ElectronApplication } from 'playwright'
import { button, run } from './saving-app'
import { answer, connectJira, jiraMain } from './jira-main'

// A new task makes an issue in Jira, a task on this computer and one for the team. When one of these steps fails, the next
// try goes on from there. The window and electron/ipc/jira.ts are the real ones, only Jira and the team data are invented.

test.setTimeout(60_000)
type Refusal = { status: number; body?: unknown } | 'lost' | null
type Issue = { key: string; id: string; summary: string; estimate: number }

/** A Jira with one epic. `post`, `parent` and `estimate` say what goes wrong; a lost answer comes after the issue was made. */
async function jiraForTasks() {
  const x = { refused: false, issues: [] as Issue[], post: null as Refusal, parent: null as Refusal, estimate: null as Refusal, found: true, late: 0 }
  const refuse = (how: Refusal) => {
    if (how === 'lost') throw new TypeError('fetch failed')
    return answer(how!.body ?? '<html><body>Bad Gateway</body></html>', how!.status)
  }
  const main = await jiraMain((url, options) => {
    if (x.refused) return answer('', 401)
    const body = options.body ? JSON.parse(String(options.body)) : null
    if (url.pathname === '/rest/api/3/myself') return { accountId: 'u-dana' }
    if (url.pathname === '/rest/api/3/search/jql') {
      const jql = url.searchParams.get('jql')!
      if (jql.includes('issuetype = Epic')) return { isLast: true, issues: [{ id: '1', key: 'DEMO-1', fields: { summary: 'Website' } }] }
      return { isLast: true, issues: jql.includes('currentUser()') && x.found && x.late-- <= 0 ? x.issues.map(({ id, key, summary }) => ({ id, key, fields: { summary } })) : [] }
    }
    if (url.pathname === '/rest/api/3/issue/DEMO-1') return x.parent ? refuse(x.parent) : { fields: { project: { key: 'DEMO' } } }
    if (url.pathname === '/rest/api/3/issue') {
      if (x.post && x.post !== 'lost' && x.post.status < 500) return refuse(x.post)
      const issue = { id: String(9000 + x.issues.length), key: `DEMO-${90 + x.issues.length}`, summary: body.fields.summary, estimate: 0 }
      x.issues.push(issue)
      return x.post ? refuse(x.post) : answer({ id: issue.id, key: issue.key }, 201)
    }
    const issue = x.issues.find(issue => url.pathname === `/rest/api/3/issue/${issue.key}`)
    if (!issue) return {}
    if (options.method === 'PUT') {
      if (x.estimate) return refuse(x.estimate)
      const [, hours = 0, minutes = 0] = /^(?:(\d+)h)? ?(?:(\d+)m)?$/.exec(body.fields.timetracking.originalEstimate)!
      issue.estimate = Number(hours) * 3600 + Number(minutes) * 60
      return new Response(null, { status: 204 })
    }
    return { fields: { timeoriginalestimate: issue.estimate } }
  })
  return Object.assign(x, main)
}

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

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Add task', exact: true })
const field = (page: Page, name: string) => dialog(page).getByRole('textbox', { name, exact: true })
/** Opens the dialog for the task of Acme Labs in HRS. */
async function openAddTask(page: Page) {
  if (!await page.locator('#manual-task').isVisible()) await button(page, 'Manual report').click()
  await page.locator('.quicklog-recent-shortcut').filter({ hasText: 'Acme Labs' }).click()
  await expect(page.locator('#manual-task')).toHaveValue(/\S/)
  await page.locator('#manual-task').fill('')
  await page.getByRole('option', { name: /Add (a )?task/i }).click()
  await expect(dialog(page)).toBeVisible()
}
const choose = async (page: Page, name: string, option: RegExp) => {
  await field(page, name).click()
  await page.getByRole('option', { name: option }).click()
}
const add = (page: Page) => dialog(page).getByRole('button', { name: 'Add task', exact: true })
/** Real Jira module, and a team that takes every task. `broken` lets one call of the window fail. */
async function start(app: ElectronApplication, page: Page, refused = false) {
  const jira = Object.assign(await jiraForTasks(), { refused })
  await connectJira(app, jira)
  await app.evaluate(({ ipcMain }) => {
    const state = Object.assign(globalThis as any, { broken: '', missions: [] })
    const handlers = (ipcMain as any)._invokeHandlers as Map<string, (...a: any[]) => any>
    for (const name of ['pm:upsertMission', 'pm:addSyncAuditEntry']) {
      const real = handlers.get(name)!
      ipcMain.removeHandler(name)
      ipcMain.handle(name, async (...args) => {
        if (state.broken === name) throw Error('ENOSPC: no space left on device, write')
        const made = await real(...args)
        if (name === 'pm:upsertMission') state.missions.push(made.id)
        return made
      })
    }
    ipcMain.removeHandler('supabase:upsertSharedFictiveTask')
    ipcMain.handle('supabase:upsertSharedFictiveTask', (_event, task) => {
      const stored = { ...task, shared: true, virtual: true, hrsTaskIds: [task.originalHrsTaskId], assignedEmployees: [], dependencies: [], createdAt: '2025-01-01T00:00:00Z' }
      state.fixture.shared = [...state.fixture.shared.filter((other: any) => other.id !== task.id), stored]
      return stored
    })
  })
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  const world = (patch: object = {}) => app.evaluate((_e, patch) => {
    const state = Object.assign(globalThis as any, patch)
    // What the team has, one line per task, and the numbers of the tasks on this computer.
    return { shared: state.fixture.shared.map((task: any) => [task.jiraIssueKey, task.name, task.cappedHours].join(' ')) as string[], missions: [...new Set(state.missions)] as string[] }
  }, patch)
  return { jira, world }
}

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
