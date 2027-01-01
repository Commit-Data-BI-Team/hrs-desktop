import { expect, test, type Locator, type Page } from '@playwright/test'
import type { ElectronApplication } from 'playwright'
import { button, days, lastMonth, pickDay, run } from './saving-app'
import { answer, connectJira, EMAIL, jiraMain, SITE } from './jira-main'

// What can be chosen from Jira: the switch in Manual report, and lists that are longer than one page of Jira. The window
// and electron/ipc/jira.ts are the real ones, only Jira is invented.

test.setTimeout(60_000)

type Line = { key: string; summary: string }
const lines = (name: string, from: number, count: number): Line[] =>
  Array.from({ length: count }, (_, i) => ({ key: `DEMO-${from + i}`, summary: `${name} ${from + i}` }))

/** Jira with this many epics, and work items in the first one. As the real one it gives at most 100 lines at once, the
    next ones only for the token of the page before, and it does not know startAt. */
async function jiraWith(epics: number, items: number) {
  const x = { epics: [{ key: 'DEMO-1', summary: 'Website' }, ...lines('Epic', 1001, epics - 1)], second: [] as Line[], items: lines('Task', 2001, items), others: [] as Line[], logged: [] as Line[], create: 400, away: 0, parentAway: 0, epicsAway: 0, secondAway: 0, rest: Promise.resolve(), held: Promise.resolve() }
  const projects: string[] = []
  const list = (jql: string) => {
    const project = /^project = (\w+)/.exec(jql)?.[1] ?? ''
    if (project && !projects.includes(project)) projects.push(project)
    if (project !== (projects[0] ?? '')) return jql.includes('issuetype = Epic') && project === projects[1] ? x.second : []
    return jql.includes('issuetype = Epic') ? x.epics : jql.includes('worklogDate') ? x.logged : []
  }
  const main = await jiraMain(async (url, options) => {
    if (url.pathname === '/rest/api/3/myself') return { accountId: 'u-dana' }
    if (url.pathname === '/rest/api/3/search/jql') {
      const jql = url.searchParams.get('jql')!, token = url.searchParams.get('nextPageToken')
      const from = token ? Number(/^\+(\d+)=$/.exec(token)![1]) : 0
      if (token) await x.rest
      if (jql.startsWith('parent = ')) await x.held
      if ((token && x.away) || (jql.startsWith('parent = ') && x.parentAway)) return answer('<html>Bad Gateway</html>', x.away || x.parentAway)
      const all = jql.startsWith('parent = DEMO-1 ') ? x.items : jql.startsWith('parent = DEMO-1001 ') ? x.others : list(jql)
      const epicsAway = x.epicsAway || (jql.startsWith(`project = ${projects[1]} `) && x.secondAway)
      if (epicsAway && jql.includes('issuetype = Epic')) return answer('<html>Bad Gateway</html>', epicsAway)
      const to = from + Math.min(100, Number(url.searchParams.get('maxResults') ?? 50))
      return {
        issues: all.slice(from, to).map(({ key, summary }) => ({ id: key.slice(5), key, fields: { summary } })),
        isLast: to >= all.length, ...(to < all.length && { nextPageToken: `+${to}=` })
      }
    }
    const log = /^\/rest\/api\/3\/issue\/([^/]+)\/worklog$/.exec(url.pathname)
    if (log) return { startAt: 0, total: 1, worklogs: [{ id: log[1].slice(5), timeSpentSeconds: 60, author: { accountId: 'u-dana' } }] }
    if (url.pathname === '/rest/api/3/issue/DEMO-1') return { fields: { project: { key: 'DEMO' } } }
    if (url.pathname === '/rest/api/3/issue' && options.method === 'POST') return answer({ errors: { priority: 'Priority is required.' } }, x.create)
    return {}
  })
  return Object.assign(x, main)
}

test('a list from Jira is read page by page, up to 200 lines and all of it when that is asked', async () => {
  const keys = (rows: Line[]) => rows.map(row => row.key)
  const small = await jiraWith(150, 130)
  expect(keys(await small.call('jira:getEpics'))).toEqual(keys(small.epics))
  expect(keys(await small.call('jira:getWorkItems', 'DEMO-1'))).toEqual(keys(small.items))
  const details = await small.call('jira:getWorkItemDetails', 'DEMO-1')
  expect([keys(details.items), details.partial]).toEqual([keys(small.items), false])

  const large = await jiraWith(450, 230)
  expect(keys(await large.call('jira:getEpics'))).toEqual(keys(large.epics).slice(0, 200))
  expect(keys(await large.call('jira:getWorkItems', 'DEMO-1'))).toEqual(keys(large.items).slice(0, 200))
  const first = await large.call('jira:getWorkItemDetails', 'DEMO-1')
  expect([keys(first.items), first.partial]).toEqual([keys(large.items).slice(0, 200), true])
  expect(keys(await large.call('jira:getEpics', true))).toEqual(keys(large.epics))
  expect(keys(await large.call('jira:getWorkItems', 'DEMO-1', true))).toEqual(keys(large.items))
  // Neither of them is asked again a moment later.
  const asked = large.asked.length
  for (const all of [undefined, true]) {
    await large.call('jira:getEpics', all)
    await large.call('jira:getWorkItems', 'DEMO-1', all)
  }
  expect(large.asked).toHaveLength(asked)
})

test('what is new in Jira is found a minute later, not after half an hour', async () => {
  const jira = await jiraWith(2, 2), real = Date.now
  const count = async () => [await jira.call<Line[]>('jira:getEpics'), await jira.call<Line[]>('jira:getEpics', true), await jira.call<Line[]>('jira:getWorkItems', 'DEMO-1', true)].map(list => list.length)
  expect(await count()).toEqual([2, 2, 2])
  jira.epics.push(...lines('New epic', 1501, 1))
  jira.items.push(...lines('New task', 2501, 1))
  expect(await count()).toEqual([2, 2, 2])
  try {
    Date.now = () => real() + 61_000
    expect(await count()).toEqual([3, 3, 3])
  } finally { Date.now = real }
})

test('the epics of a second project stand where they are seen, also when the first one fills the list', async () => {
  const jira = await jiraWith(250, 1)
  jira.second = lines('Other', 5001, 30)
  const seen = (await jira.call<Line[]>('jira:getEpics')).slice(0, 200)
  expect(seen.slice(0, 4).map(epic => epic.summary)).toEqual(['Website', 'Other 5001', 'Epic 1001', 'Other 5002'])
  expect(seen.filter(epic => epic.summary.startsWith('Other'))).toHaveLength(30)
  // A short list stays as it was: one project after the other.
  const short = await jiraWith(3, 1)
  short.second = lines('Other', 5001, 2)
  expect((await short.call<Line[]>('jira:getEpics')).map(epic => epic.summary)).toEqual(['Website', 'Epic 1001', 'Epic 1002', 'Other 5001', 'Other 5002'])
})

test('the search for the worklogs of a day misses nothing, and says so when it does', async () => {
  const jira = await jiraWith(1, 0)
  const found = async () => { const { worklogs, partial } = await jira.call('jira:findWorklogsForDate', '2026-12-20'); return [worklogs.length, partial] }
  for (const [count, answer] of [[130, [130, false]], [200, [200, false]], [230, [200, true]]] as const) {
    jira.logged = lines('Task', 3001, count)
    expect(await found()).toEqual(answer)
  }
})

test('an epic is only empty when Jira has answered, and what is left out of a list is never called nothing', async () => {
  const jira = await jiraWith(450, 230)
  jira.away = 502
  for (const name of ['jira:getEpics', 'jira:getWorkItems']) await expect(jira.call(name, ...(name === 'jira:getEpics' ? [true] : ['DEMO-1', true])), name).rejects.toThrow(/^JIRA 502/)
  jira.away = 0
  jira.parentAway = 502
  await expect(jira.call('jira:getWorkItems', 'DEMO-1')).rejects.toThrow(/^JIRA 502/)
  await expect(jira.call('jira:getWorkItemDetails', 'DEMO-1')).rejects.toThrow(/^JIRA 502/)
  jira.parentAway = 0
  expect(await jira.call('jira:getWorkItems', 'DEMO-1')).toHaveLength(200)
  expect((await jira.call('jira:getWorkItemDetails', 'DEMO-1')).items).toHaveLength(200)
  expect(await jira.call('jira:getWorkItems', 'DEMO-1', true)).toHaveLength(230)
  expect(await jira.call('jira:getEpics', true)).toHaveLength(450)
})

test('a list that an older version has kept is read again, because it may end too early', async () => {
  const jira = await jiraWith(1, 130), old = { items: jira.items.slice(0, 100).map(item => ({ ...item, timespent: 0, worklogs: [] })), fetchedAt: new Date().toISOString() }
  jira.stores['jira-cache'] = { workItemsLight: { 'DEMO-1': old }, workItemDetails: { 'DEMO-1': { ...old, partial: false } } }
  expect(await jira.call('jira:getWorkItems', 'DEMO-1')).toHaveLength(130)
  expect((await jira.call('jira:getWorkItemDetails', 'DEMO-1')).items).toHaveLength(130)
  // What this version keeps is used after a restart.
  const kept = jira.stores['jira-cache'], next = await jiraWith(1, 130)
  next.stores['jira-cache'] = kept
  expect(await next.call('jira:getWorkItems', 'DEMO-1')).toHaveLength(130)
  expect((await next.call('jira:getWorkItemDetails', 'DEMO-1')).items).toHaveLength(130)
  expect(next.asked).toEqual([])
})

/** The tray with this Jira. */
async function start(app: ElectronApplication, page: Page, jira: Awaited<ReturnType<typeof jiraMain>>) {
  await connectJira(app, jira)
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  await button(page, 'Manual report').click()
}
const recent = (page: Page, name: string) => page.locator('.quicklog-recent-shortcut').filter({ hasText: name }).click()
/** Reports of the month before, so that the form offers both customers on the first days of a month as well. */
const worked = { [days[0]]: [{ taskId: 101, from: '09:00', to: '12:00', comment: 'Drew the page' }, { taskId: 102, from: '13:00', to: '15:00', comment: 'Sorted tickets' }] }
const addTask = (page: Page) => page.getByRole('dialog', { name: 'Add task', exact: true })
const choose = async (page: Page, name: string, option: RegExp) => {
  await addTask(page).getByRole('textbox', { name, exact: true }).click()
  await page.getByRole('option', { name: option }).click()
}

test('Log to Jira says why it is off for a customer without an epic, and works as soon as there is one', async () => run({ held: worked, shared: [] }, async ({ app, page }) => {
  await start(app, page, await jiraWith(1, 1))
  const toggle = page.getByRole('switch', { name: 'Log to Jira', exact: true }), why = page.getByText('This customer has no Jira epic yet.')
  await expect(toggle).toBeDisabled()
  await expect(why).toHaveCount(0) // There is no customer yet.
  await recent(page, 'Acme Labs')
  await expect(why).toBeVisible()
  await page.waitForTimeout(500)
  await expect(why).toBeVisible()
  await expect(toggle).toBeDisabled()
  await expect(toggle).not.toBeChecked()

  // The way that the sentence names. The epic is kept although Jira refuses the task itself.
  await page.locator('#manual-task').fill('')
  await page.getByRole('option', { name: /^Add a task…/ }).click()
  await addTask(page).getByRole('textbox', { name: 'Task name', exact: true }).fill('Launch page')
  await choose(page, 'Task in HRS', /Design sync/)
  await choose(page, 'Jira epic', /DEMO-1/)
  await addTask(page).getByRole('button', { name: 'Add task', exact: true }).click()
  await expect(addTask(page).getByRole('alert')).toContainText('Adding the task failed.')
  await addTask(page).getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(toggle).toBeEnabled()
  await expect(why).toHaveCount(0)
  await page.getByText('Log to Jira', { exact: true }).click()
  await expect(toggle).toBeChecked()
  await expect(page.getByRole('textbox', { name: 'Work item', exact: true })).toHaveValue(/DEMO-2001 · Task 2001/)
  await page.waitForTimeout(500)
  await expect(toggle).toBeChecked()

  await recent(page, 'Northwind')
  await expect(why).toBeVisible()
  await expect(toggle).toBeDisabled()
  await expect(toggle).not.toBeChecked()
}))

test('epics that did not come say so and are asked for again, also those of one project', async () => run({ shared: [] }, async ({ app, page }) => {
  const jira = await jiraWith(2, 1)
  jira.second = lines('Other', 5001, 1)
  jira.epicsAway = 502
  await start(app, page, jira)
  const epic = addTask(page).getByRole('textbox', { name: 'Jira epic', exact: true }), options = page.getByRole('option')
  const open = async () => {
    await recent(page, 'Acme Labs')
    await page.locator('#manual-task').fill('')
    await page.getByRole('option', { name: /^Add a task…/ }).click()
    await choose(page, 'Task in HRS', /Design sync/)
  }
  await open()
  const why = addTask(page).getByRole('alert'), again = why.getByRole('button', { name: 'Try again', exact: true })
  await expect(why).toHaveText('The epics did not load. Jira has a problem of its own right now. Try again')
  await expect(epic).toBeDisabled()
  await expect(epic).toHaveAttribute('placeholder', 'Not loaded')
  // Nobody has to close the dialog, and what was typed stays.
  await addTask(page).getByRole('textbox', { name: 'Task name', exact: true }).fill('Launch page')
  jira.epicsAway = 0
  jira.secondAway = 503
  await again.click()
  await expect(why).toHaveCount(0)
  await epic.click()
  await expect(options).toHaveText(['DEMO-1 · Website', 'DEMO-1001 · Epic 1001'])
  await expect(addTask(page).getByRole('textbox', { name: 'Task name', exact: true })).toHaveValue('Launch page')
  // The other project answers the next time, without a restart.
  await page.keyboard.press('Escape')
  await addTask(page).getByRole('button', { name: 'Cancel', exact: true }).click()
  jira.secondAway = 0
  await open()
  await epic.click()
  await expect(options).toHaveText(['DEMO-1 · Website', 'DEMO-1001 · Epic 1001', 'DEMO-5001 · Other 5001'])
}))

test('an account without epics is not asked for them all the time', async () => run({ shared: [] }, async ({ app, page }) => {
  const jira = await jiraWith(1, 1)
  jira.epics = []
  await connectJira(app, jira)
  await app.evaluate(({ ipcMain }) => {
    const state = globalThis as any, real = ((ipcMain as any)._invokeHandlers as Map<string, (...args: any[]) => any>).get('jira:getEpics')!
    state.asks = 0
    ipcMain.removeHandler('jira:getEpics')
    ipcMain.handle('jira:getEpics', (...args) => { state.asks++; return real(...args) })
  })
  await page.reload()
  const asks = () => app.evaluate(() => (globalThis as any).asks as number)
  await expect.poll(asks).toBeGreaterThan(0)
  await page.waitForTimeout(1500)
  expect(await asks()).toBeLessThan(5)
}))

test('work items that did not load say so, and where the worklog goes without one', async () => run({ held: worked, shared: [] }, async ({ app, page }) => {
  const jira = await jiraWith(1, 3)
  await jira.call('jira:setMapping', 'Acme Labs', 'DEMO-1')
  jira.parentAway = 502
  await start(app, page, jira)
  await recent(page, 'Acme Labs')
  const item = page.getByRole('textbox', { name: 'Work item', exact: true }), why = page.getByText(/^The work items did not load\./)
  await page.getByText('Log to Jira', { exact: true }).click()
  await expect(why).toHaveText('The work items did not load. Jira has a problem of its own right now. The worklog goes to the epic DEMO-1. Try again')
  await expect(item).toHaveCount(0)
  // It belongs to this customer only.
  await recent(page, 'Northwind')
  await expect(why).toHaveCount(0)
  await recent(page, 'Acme Labs')
  await page.getByText('Log to Jira', { exact: true }).click()
  await expect(why).toBeVisible()
  jira.parentAway = 0
  await why.getByRole('button', { name: 'Try again', exact: true }).click()
  await expect(why).toHaveCount(0)
  await expect(item).toHaveValue(/^DEMO-2001 · Task 2001/)
}))

test('without a chosen work item the worklog goes to the epic that the form names', async () => {
  // Two places can know the epic of a customer. The form looks into both.
  for (const place of ['epic of the customer', 'project mapping', 'epic without work items']) await run({ shared: [] }, async ({ app, page, hours }) => {
    const empty = place === 'epic without work items', jira = await jiraWith(2, empty ? 0 : 3)
    if (place !== 'project mapping') await jira.call('jira:setMapping', 'Acme Labs', 'DEMO-1')
    else {
      await jira.call('jira:setMapping', 'Acme Labs', 'DEMO-1001')
      await page.evaluate(() => window.hrs.upsertCustomerProjectMapping({ hrsCustomerName: 'Acme Labs', jiraProjectKeys: [], jiraEpicKeys: ['DEMO-1'], defaultJiraIssueKey: 'DEMO-1', active: true }))
    }
    jira.parentAway = empty ? 0 : 502
    await start(app, page, jira)
    await lastMonth(page)
    await pickDay(page, days[0])
    await recent(page, 'Acme Labs')
    await page.getByText('Log to Jira', { exact: true }).click()
    if (empty) await expect(page.getByRole('textbox', { name: 'Work item', exact: true })).toHaveAttribute('placeholder', 'None yet. Goes to the epic DEMO-1.')
    else await expect(page.getByText(/^The work items did not load\. .* The worklog goes to the epic DEMO-1\./)).toBeVisible()
    await page.getByLabel('Start', { exact: true }).fill('09:00')
    await page.getByLabel('End', { exact: true }).fill('10:00')
    await page.getByLabel('Comment', { exact: true }).fill('prepared the page')
    await button(page, 'Log work').click()
    await expect.poll(async () => (await hours())[days[0]], place).toEqual(['101 09:00 10:00 prepared the page'])
    await expect.poll(() => jira.asked.filter(line => line.startsWith('POST ')), place).toEqual(['POST /rest/api/3/issue/DEMO-1/worklog'])
  })
})

test('while the work items load nothing is logged to the epic, and a report without Jira does not wait for them', async () => run({ shared: [] }, async ({ app, page, hours }) => {
  const jira = await jiraWith(1, 3)
  await jira.call('jira:setMapping', 'Acme Labs', 'DEMO-1')
  let free = () => {}
  jira.held = new Promise(done => { free = done })
  await start(app, page, jira)
  await lastMonth(page)
  await pickDay(page, days[0])
  await recent(page, 'Acme Labs')
  const toggle = page.getByText('Log to Jira', { exact: true }), item = page.getByRole('textbox', { name: 'Work item', exact: true }), note = page.locator('#manual-note')
  const fill = async (from: string, to: string) => {
    await page.getByLabel('Start', { exact: true }).fill(from)
    await page.getByLabel('End', { exact: true }).fill(to)
    await page.getByLabel('Comment', { exact: true }).fill('prepared the page')
  }
  const refused = async () => {
    await toggle.click()
    await expect(item).toHaveAttribute('placeholder', 'Loading…')
    await expect(button(page, 'Log work')).toHaveAttribute('aria-disabled', 'true')
    await button(page, 'Log work').click({ force: true })
    await expect(note).toHaveText('Still needed: a Jira work item (still loading)')
  }
  await fill('09:00', '10:00')
  await refused()
  // Without Jira it can be logged at once, however long Jira takes.
  await toggle.click()
  await expect(note).not.toContainText('Still needed')
  await button(page, 'Log work').click()
  await expect.poll(async () => (await hours())[days[0]]).toEqual(['101 09:00 10:00 prepared the page'])
  await expect(note).toHaveText('Report saved.')
  await fill('10:00', '11:00')
  await refused()
  free()
  await expect(item).toHaveValue(/^DEMO-2001 · Task 2001/)
  await button(page, 'Log work').click()
  await expect.poll(async () => (await hours())[days[0]]).toEqual(['101 09:00 10:00 prepared the page', '101 10:00 11:00 prepared the page'])
  await expect.poll(() => jira.asked.filter(line => line.startsWith('POST '))).toEqual(['POST /rest/api/3/issue/DEMO-2001/worklog'])
}))

test('the chosen work item stays while the shared tasks are read again, and starts anew with another task or customer', async () => run({ shared: [] }, async ({ app, page, hours }) => {
  const jira = await jiraWith(2, 3)
  jira.others = lines('Other', 3001, 2)
  await jira.call('jira:setMapping', 'Acme Labs', 'DEMO-1')
  await jira.call('jira:setMapping', 'Northwind', 'DEMO-1001')
  await app.evaluate(({ ipcMain }) => {
    const real = ((ipcMain as any)._invokeHandlers as Map<string, (...args: any[]) => any>).get('hrs:getWorkLogs')!
    ipcMain.removeHandler('hrs:getWorkLogs')
    ipcMain.handle('hrs:getWorkLogs', async (...args) => { const tasks = await real(...args); return [...tasks, { ...tasks[0], taskId: 105, taskName: 'Retainer' }] })
  })
  await start(app, page, jira)
  await lastMonth(page)
  await pickDay(page, days[0])
  const item = page.getByRole('textbox', { name: 'Work item', exact: true })
  const pick = async (field: string, name: string) => {
    await page.locator('#manual-' + field).click()
    await page.getByRole('option', { name }).click()
  }
  await pick('project', 'Website revamp')
  await pick('task', 'Design sync')
  await page.waitForTimeout(500) // The form takes a new task over a moment later.
  await page.getByText('Log to Jira', { exact: true }).click()
  await expect(item).toHaveValue(/^DEMO-2001/)
  await item.click()
  await page.getByRole('option', { name: /^DEMO-2003/ }).click()
  await page.getByLabel('Start', { exact: true }).fill('09:00')
  await page.getByLabel('End', { exact: true }).fill('10:00')
  await page.getByLabel('Comment', { exact: true }).fill('prepared the page')
  // The window does this twice a minute, and whenever somebody comes back to it.
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')) })
  await page.waitForTimeout(1_000)
  await expect(item).toHaveValue(/^DEMO-2003/)
  await button(page, 'Log work').click()
  await expect.poll(async () => (await hours())[days[0]]).toEqual(['101 09:00 10:00 prepared the page'])
  await expect.poll(() => jira.asked.filter(line => line.startsWith('POST '))).toEqual(['POST /rest/api/3/issue/DEMO-2003/worklog'])

  await pick('task', 'Retainer')
  await expect(item).toHaveValue(/^DEMO-2001/)
  await pick('project', 'Core platform')
  await page.waitForTimeout(500)
  await page.getByText('Log to Jira', { exact: true }).click()
  await expect(item).toHaveValue(/^DEMO-3001/)
}))

const ONLY = 'Only the first 200. Type to search.'
/** Opens a list and looks for a line that is not among its first ones. */
async function find(page: Page, list: Locator, words: string, line: string) {
  const options = page.getByRole('option')
  await list.click()
  await expect(options).toHaveCount(201)
  await expect(options.last()).toHaveText(ONLY)
  await expect(options.last()).toHaveAttribute('data-combobox-disabled', 'true')
  await list.fill(words)
  await expect(options).toHaveText([line])
  await options.click()
  await expect(list).toHaveValue(line)
}

test('a long list from Jira says where it ends, and typing finds the lines after that', async () => run({ shared: [], meetings: [{
  subject: 'Weekly status', startTime: `${days[0]} 10:00:00`, endTime: `${days[0]} 11:00:00`, participants: 'Fixture Guest', attendeeEmails: ['guest@example.invalid'], attendanceEmails: [], attendanceCount: null
}] }, async ({ app, page }) => {
  const jira = await jiraWith(450, 230)
  await jira.call('jira:setMapping', 'Acme Labs', 'DEMO-1')
  await start(app, page, jira)
  await recent(page, 'Acme Labs')

  // The epic of a new task, by its name and by its key.
  await page.locator('#manual-task').fill('')
  await page.getByRole('option', { name: /^Add a task…/ }).click()
  await choose(page, 'Task in HRS', /Design sync/)
  const epic = addTask(page).getByRole('textbox', { name: 'Jira epic', exact: true })
  await expect(epic).toHaveValue('DEMO-1 · Website')
  // What is typed before Jira has given the rest is looked for in the rest too.
  let arrives = () => {}
  jira.rest = new Promise(done => { arrives = done })
  await epic.click()
  await expect(page.getByRole('option').last()).toHaveText(ONLY)
  await epic.fill('epic 1440')
  await expect(page.getByRole('option')).toHaveText(['Looking in Jira…'])
  arrives()
  await expect(page.getByRole('option')).toHaveText(['DEMO-1440 · Epic 1440'])
  await expect(epic).toHaveValue('epic 1440')
  await page.keyboard.press('Tab')
  await expect(epic).toHaveValue('DEMO-1 · Website')
  await find(page, epic, 'demo-1301', 'DEMO-1301 · Epic 1301')
  await addTask(page).getByRole('button', { name: 'Cancel', exact: true }).click()

  // The work item of a report.
  await recent(page, 'Acme Labs')
  await page.getByText('Log to Jira', { exact: true }).click()
  await find(page, page.getByRole('textbox', { name: 'Work item', exact: true }), 'task 2225', 'DEMO-2225 · Task 2225 (0h)')

  // The work item of an update.
  await button(page, 'Update Jira and Slack').click()
  const sheet = page.locator('.tray-integration-sheet')
  await sheet.getByRole('button', { name: /^Jira/ }).click()
  await find(page, sheet.getByRole('textbox', { name: 'Jira work item' }), 'task 2221', 'DEMO-2221 · Task 2221')
  await button(page, 'Close customer update').click()

  // The work item of a meeting.
  await button(page, 'Manual report').click()
  await lastMonth(page)
  await button(page, 'Sync Meetings').click()
  await button(page, '1 to report').click()
  await button(page, /^Log Weekly status/).first().click()
  const meeting = page.getByRole('dialog', { name: 'Log meeting', exact: true })
  await meeting.getByRole('textbox', { name: 'Project', exact: true }).click()
  await page.getByRole('option', { name: /Website revamp/ }).click()
  await meeting.getByRole('switch', { name: 'Log meeting to Jira', exact: true }).click()
  await find(page, meeting.getByRole('textbox', { name: 'Jira work item', exact: true }), 'task 2230', 'DEMO-2230 · Task 2230')
  await expect(meeting).toContainText('Goes to DEMO-2230')
}))

test('a work item that somebody adds in Jira meanwhile is there when the list is opened again', async () => run({ shared: [] }, async ({ app, page }) => {
  const jira = await jiraWith(2, 2)
  await jira.call('jira:setMapping', 'Acme Labs', 'DEMO-1')
  await start(app, page, jira)
  await recent(page, 'Acme Labs')
  await page.getByText('Log to Jira', { exact: true }).click()
  const item = page.getByRole('textbox', { name: 'Work item', exact: true }), options = page.getByRole('option')
  await expect(item).toHaveValue(/DEMO-2001/)
  // A short list is whole already. When Jira does not answer it stays as it is, and nothing is said.
  jira.parentAway = 502
  jira.items.push(...lines('Added meanwhile', 2501, 1))
  await item.click()
  await expect(options).toHaveCount(2)
  await page.waitForTimeout(1_000)
  await expect(options).toHaveText([/DEMO-2001/, /DEMO-2002/])
  await page.keyboard.press('Escape')
  await expect(options).toHaveCount(0)
  jira.parentAway = 0
  await item.click()
  await expect(options).toHaveText([/DEMO-2001/, /DEMO-2002/, /DEMO-2501 · Added meanwhile 2501/])
  await expect(item).toHaveValue(/DEMO-2001/)
}))

test('a list whose rest does not load says so, and asks again when it is opened again', async () => run({ shared: [] }, async ({ app, page }) => {
  const jira = await jiraWith(450, 230)
  await jira.call('jira:setMapping', 'Acme Labs', 'DEMO-1300')
  await start(app, page, jira)
  await recent(page, 'Acme Labs')
  await page.locator('#manual-task').fill('')
  jira.away = 502
  await page.getByRole('option', { name: /^Add a task…/ }).click()
  await choose(page, 'Task in HRS', /Design sync/)
  // The epic of this customer is one of the others. It is not called missing.
  const epic = addTask(page).getByRole('textbox', { name: 'Jira epic', exact: true }), options = page.getByRole('option')
  await expect(epic).toHaveValue('DEMO-1300')
  await epic.click()
  const problem = 'The rest of the list did not load. Jira has a problem of its own right now.'
  await expect(options.last()).toHaveText(problem, { timeout: 20_000 })
  await epic.fill('epic 1440')
  await expect(options).toHaveText([problem])
  await page.keyboard.press('Tab')
  await expect(epic).toHaveValue('DEMO-1300')
  jira.away = 0
  await epic.click()
  await expect(epic).toHaveValue('DEMO-1300 · Epic 1300')
  await expect(options.last()).toHaveText(ONLY)
}))

test('a comment of two lines reaches the worklog with a space between them', async () => {
  const log = { id: '77', author: { accountId: 'u-dana' }, timeSpentSeconds: 60, started: '2026-12-24T09:00:00.000+0200', comment: undefined as unknown }
  const said = () => (log.comment as { content: { content: { text: string }[] }[] }).content[0].content[0].text
  const jira = await jiraMain((url, options) => {
    if (url.pathname.endsWith('/myself')) return { accountId: 'u-dana' }
    if (url.pathname.endsWith('/mypermissions')) return { permissions: { EDIT_OWN_WORKLOGS: { havePermission: true } } }
    if (options.method === 'POST' || options.method === 'PUT') Object.assign(log, JSON.parse(String(options.body)))
    return log
  })
  await jira.call('jira:addWorklog', { issueKey: 'DEMO-7', started: log.started, seconds: 60, comment: 'First line\nSecond line\r\n\tשורה אחרונה' })
  expect(said()).toBe('First line Second line שורה אחרונה')
  await jira.call('jira:updateWorklog', { issueKey: 'DEMO-7', worklogId: '77', expectedAccount: JSON.stringify([SITE, EMAIL]), authorId: 'u-dana', seconds: 120, comment: 'Another\nline' })
  expect([said(), log.timeSpentSeconds]).toEqual(['Another line', 120])
})
