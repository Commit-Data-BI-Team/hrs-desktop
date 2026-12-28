import { expect, test, type Page } from '@playwright/test'
import dayjs from 'dayjs'
import { button, days, lastMonth, pickDay, run, tab, type Ctx } from './saving-app'

// Manual report never uses a task that its Task field does not show, and never puts another one in the place of the chosen one.
test.setTimeout(120_000)
const task = (page: Page) => page.locator('#manual-task')
const note = (page: Page) => page.locator('#manual-note')
const log = (page: Page) => page.locator('.tray-log-submit')
const OTHER = '00000000-0000-4000-8000-000000000002'

async function open({ page }: Ctx) {
  await lastMonth(page)
  await pickDay(page, days[0])
  await button(page, 'Manual report').click()
  await page.getByLabel('Comment', { exact: true }).fill('Prepared the demo')
}
async function project(page: Page, name: string) {
  await page.locator('#manual-project').click()
  await page.getByRole('option', { name }).click()
}
type Task = [id: number, name: string, customer: string | null, project: string]
const DESIGN: Task = [101, 'Design sync', 'Acme Labs', 'Website revamp'], RETAINER: Task = [105, 'Retainer', 'Acme Labs', 'Website revamp']
const TRIAGE: Task = [102, 'Triage', 'Northwind', 'Core platform']
/** What HRS lists from now on. */
const lists = ({ app }: Ctx, ...tasks: Task[]) => app.evaluate(({ ipcMain }, tasks) => {
  ipcMain.removeHandler('hrs:getWorkLogs')
  ipcMain.handle('hrs:getWorkLogs', () => tasks.map(([taskId, taskName, customerName, projectName]) => ({
    taskId, taskName, customerName, projectName, projectInstance: projectName, reporting_mode: 'FROM_TO', commentsRequired: true, isActiveTask: true
  })))
}, tasks)
async function restart({ page }: Ctx) {
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
}
const form = (page: Page) => Promise.all(['project', 'customer', 'task', 'comment'].map(id => page.locator('#manual-' + id).inputValue()))
const sent = async (x: Ctx) => (await x.get()).posts.map((p: any) => p.rows).flat()
const clear = (page: Page) => page.locator('.manual-report .pick-field').filter({ has: task(page) }).locator('[data-combined-clear-section] button').click()
const team = async (x: Ctx) => (await x.get()).sync.at(-1)?.rows.map((r: any) => [r.task, r.shared])

test('two shared tasks on one HRS task: the report is not sent before one of them is chosen', async () => run({ shared: [{}, { id: OTHER, name: 'Press kit', jiraIssueKey: 'DEMO-8' }] }, async x => {
  const { page } = x
  await open(x)
  await project(page, 'Website revamp')
  await expect(page.locator('#manual-customer')).toHaveValue('Acme Labs')
  await expect(task(page)).toHaveValue('')
  await expect(note(page)).toHaveText('Still needed: task')
  await expect(async () => {
    await log(page).click({ force: true })
    expect(await page.evaluate(() => document.activeElement?.id)).toBe('manual-task')
  }).toPass({ timeout: 10_000 })
  await page.keyboard.press('ControlOrMeta+Enter')
  await page.waitForTimeout(600)
  expect((await x.get()).posts).toEqual([])
  await task(page).click()
  await page.getByRole('option', { name: 'Press kit' }).click()
  await log(page).click()
  await expect.poll(() => team(x), { timeout: 15_000 }).toEqual([['Press kit', OTHER]])
  // Jira comes after the team data.
  await expect.poll(async () => (await x.get()).jira.map((j: any) => j.issueKey), { timeout: 15_000 }).toEqual(['DEMO-8'])
}))

test('a recent report leads to the shared task that stands in the place of its HRS task; among several it asks', async () => {
  const recent = (page: Page) => page.locator('.quicklog-recent-shortcut')
  await run({ shared: [{}] }, async x => {
    await open(x)
    // It keeps the name of what was reported, and a name that the person gave it.
    await recent(x.page).filter({ hasText: 'Acme Labs · Design sync' }).click()
    await expect.poll(() => form(x.page)).toEqual(['Website revamp', 'Acme Labs', 'Launch page · Shared', 'Prepared the demo'])
  })
  await run({ shared: [{}, { id: OTHER, name: 'Press kit', jiraIssueKey: 'DEMO-8' }] }, async x => {
    await open(x)
    await recent(x.page).filter({ hasText: 'Acme Labs · Design sync' }).click()
    await expect.poll(() => form(x.page)).toEqual(['Website revamp', 'Acme Labs', '', 'Prepared the demo'])
    await expect(note(x.page)).toHaveText('Still needed: task')
  })
})

test('the only task is filled in as soon as the project is chosen, and an emptied field is asked for again', async () => run({ shared: [{}] }, async x => {
  const { page } = x
  await open(x)
  await project(page, 'Website revamp')
  await expect(task(page)).toHaveValue('Launch page · Shared')
  await clear(page)
  await expect(task(page)).toHaveValue('')
  await expect(note(page)).toHaveText('Still needed: task')
  await log(page).click({ force: true })
  await page.waitForTimeout(600)
  expect((await x.get()).posts).toEqual([])
  // A plain HRS task as well.
  await project(page, 'Core platform')
  await expect(task(page)).toHaveValue('Triage')
  await expect(note(page)).toContainText('will have 9:00')
  await clear(page)
  await expect(note(page)).toHaveText('Still needed: task')
  // Chosen again, the project fills it again.
  await project(page, 'Website revamp')
  await expect(task(page)).toHaveValue('Launch page · Shared')
  await log(page).click()
  await expect.poll(() => team(x), { timeout: 15_000 }).toEqual([['Launch page', '00000000-0000-4000-8000-000000000001']])
}))

test('a task that HRS gives without a customer cannot be chosen: the line names it, and it can be logged', async () => run({}, async x => {
  const { page } = x
  await lists(x, DESIGN, [103, 'Reporting', null, 'Analytics'])
  await restart(x)
  await open(x)
  await project(page, 'Analytics')
  await expect(note(page)).toContainText(new RegExp(`^Reporting · ${dayjs(days[0]).format('ddd D MMM')} will have 9:00`))
  await log(page).click()
  await expect.poll(() => sent(x), { timeout: 15_000 }).toEqual(['103 09:00 18:00 Prepared the demo'])
}))

test('with one customer in several projects nothing is filled, and nothing changes by itself, before the project is chosen', async () => run({}, async x => {
  const { page } = x
  await lists(x, DESIGN, [106, 'Kickoff', 'Acme Labs', 'Portal'])
  await restart(x)
  await open(x)
  expect(await page.evaluate(async () => {
    let changes = 0
    const watch = new MutationObserver(list => { changes += list.length })
    watch.observe(document.querySelector('.manual-report')!, { subtree: true, childList: true, attributes: true })
    await new Promise(done => setTimeout(done, 1_000))
    watch.disconnect()
    return changes
  })).toBe(0)
  expect(await form(page)).toEqual(['', '', '', 'Prepared the demo'])
  await project(page, 'Portal')
  await expect.poll(() => form(page)).toEqual(['Portal', 'Acme Labs', 'Kickoff', 'Prepared the demo'])
}))

// The only one that is left in the list is not the one that was chosen.
for (const [closed, before, after, left, next, logged] of [
  ['task', [DESIGN, RETAINER, TRIAGE], [RETAINER, TRIAGE], ['Website revamp', 'Acme Labs'], ['task', 'Retainer'], 105],
  ['project', [DESIGN, TRIAGE], [TRIAGE], ['', ''], ['project', 'Core platform'], 102]
] as const) test(`a ${closed} that HRS closes while it is chosen leaves its field empty`, async () => run({}, async x => {
  const { page, app } = x
  await lists(x, ...before)
  await restart(x)
  await open(x)
  await project(page, 'Website revamp')
  if (closed === 'task') {
    await task(page).click()
    await page.getByRole('option', { name: 'Design sync' }).click()
  }
  await expect.poll(() => form(page)).toEqual(['Website revamp', 'Acme Labs', 'Design sync', 'Prepared the demo'])
  await lists(x, ...after)
  await app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('app:trayOpened') })
  await expect(task(page)).not.toHaveValue('Design sync')
  await page.waitForTimeout(1_000)
  expect(await form(page)).toEqual([...left, '', 'Prepared the demo'])
  await expect(note(page)).toContainText('Still needed: ')
  await log(page).click({ force: true })
  await page.waitForTimeout(600)
  expect(await sent(x)).toEqual([])
  await page.locator('#manual-' + next[0]).click()
  await page.getByRole('option', { name: next[1] }).click()
  await expect(note(page)).toContainText('will have 9:00')
  await log(page).click()
  await expect.poll(() => sent(x), { timeout: 15_000 }).toEqual([`${logged} 09:00 18:00 Prepared the demo`])
}))

test('a draft whose task is closed by now comes back without a task', async () => run({}, async x => {
  const { page } = x
  await lists(x, DESIGN, RETAINER, TRIAGE)
  await restart(x)
  await open(x)
  await project(page, 'Website revamp')
  await task(page).click()
  await page.getByRole('option', { name: 'Design sync' }).click()
  await page.waitForTimeout(600)
  await lists(x, RETAINER, TRIAGE)
  await restart(x)
  await button(page, 'Restore draft').click()
  await expect(page.getByLabel('Comment', { exact: true })).toHaveValue('Prepared the demo')
  await page.waitForTimeout(1_000)
  expect(await form(page)).toEqual(['Website revamp', 'Acme Labs', '', 'Prepared the demo'])
  await expect(note(page)).toHaveText('Still needed: task')
}))

test('the shared task of the only HRS task takes its place when the team data comes later', async () => run({ shared: [{}] }, async x => {
  const { page, app } = x
  await lists(x, DESIGN)
  await app.evaluate(({ ipcMain }) => {
    const tasks = (ipcMain as any)._invokeHandlers.get('supabase:getSharedFictiveTasks')
    ipcMain.removeHandler('supabase:getSharedFictiveTasks')
    ipcMain.handle('supabase:getSharedFictiveTasks', async event => { await new Promise(done => setTimeout(done, 5_000)); return tasks(event) })
  })
  await restart(x)
  await open(x)
  await expect(task(page)).toHaveValue('Design sync')
  await expect(task(page)).toHaveValue('Launch page · Shared')
  await log(page).click()
  await expect.poll(() => team(x), { timeout: 15_000 }).toEqual([['Launch page', '00000000-0000-4000-8000-000000000001']])
}))

test('a shared task that is away while the team signs in again is not replaced by the HRS task behind it, and comes back', async () => run({ shared: [{}] }, async x => {
  const { page, app } = x
  await open(x)
  await project(page, 'Website revamp')
  await expect(task(page)).toHaveValue('Launch page · Shared')
  await app.evaluate(({ ipcMain }) => {
    const status = (ipcMain as any)._invokeHandlers.get('supabase:getStatus')
    let away = true
    ipcMain.removeHandler('supabase:getStatus')
    ipcMain.handle('supabase:getStatus', event => away ? { configured: true, hasPublishableKey: true, url: 'https://example.invalid', email: null, profile: null } : status(event))
    ipcMain.removeHandler('supabase:signIn')
    ipcMain.handle('supabase:signIn', () => { away = false; return true })
  })
  await tab(page, 'Settings').click()
  await button(page, /^Team data/).click()
  await button(page, 'Refresh: team data').click()
  await expect(page.getByLabel('Supabase e-mail', { exact: true })).toBeVisible()
  await tab(page, 'Log').click()
  await expect(page.getByLabel('Comment', { exact: true })).toHaveValue('Prepared the demo')
  await page.waitForTimeout(1_000)
  expect(await form(page)).toEqual(['Website revamp', 'Acme Labs', '', 'Prepared the demo'])
  await tab(page, 'Settings').click()
  await button(page, /^Team data/).click()
  await page.getByRole('group', { name: 'Team data', exact: true }).getByLabel('Password', { exact: true }).fill('invented')
  await button(page, 'Sign in').click()
  await expect(button(page, 'Refresh: team data')).toBeVisible()
  await tab(page, 'Log').click()
  await expect.poll(() => form(page)).toEqual(['Website revamp', 'Acme Labs', 'Launch page · Shared', 'Prepared the demo'])
}))

test('a long Hebrew name in the list of tasks keeps its beginning', async () => run({ shared: [{ name: 'אפיון מסך הכניסה החדש לעובדים ולמנהלים עם כל השדות והבדיקות של הטופס הארוך' }] }, async x => {
  const { page } = x
  await open(x)
  await project(page, 'Website revamp')
  await task(page).click()
  const text = page.getByRole('option', { name: /אפיון/ }).locator('.task-select-option-text')
  await expect(text).toBeVisible()
  expect(await text.evaluate(el => {
    const first = document.createRange(), node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!
    first.setStart(node, 0)
    first.setEnd(node, 1)
    const letter = first.getBoundingClientRect(), row = el.getBoundingClientRect()
    return { cut: el.scrollWidth > el.clientWidth, seen: letter.left >= row.left - 1 && letter.right <= row.right + 1 }
  })).toEqual({ cut: true, seen: true })
}))
