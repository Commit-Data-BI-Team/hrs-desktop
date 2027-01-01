import { expect, test, type Page } from '@playwright/test'
import { _electron as electron, type ElectronApplication } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { hiddenTest } from './hidden-screens'

// What the look review of 1.0.29 found. Invented data only.
type Fixture = { reported?: number[]; refuse?: string; slow?: string[]; noTasks?: string }
const answers = ({ ipcMain }: Electron.CrossProcessExports, fx: Fixture) => {
  const mock = (name: string, answer: (...args: any[]) => unknown) => { ipcMain.removeHandler(name); ipcMain.handle(name, async (_event, ...args) => { if (fx.slow?.includes(name)) await new Promise(() => {}); return answer(...args) }) }
  const task = (taskId: number, taskName: string, customerName: string, projectName: string) => ({ taskId, taskName, customerName, projectName, projectInstance: projectName, projectColor: '#6bd1e7', reporting_mode: 'FROM_TO', commentsRequired: true, isActiveTask: true })
  const tasks = [task(101, 'Advice', 'Demo Retail', 'BI'), task(102, 'Review', 'Orchid Bank', 'Payments'), task(103, 'Planning', 'Maple Foods', 'Data lake')]
  const today = new Date().toISOString().slice(0, 10)
  const rows = (day: string) => { const week = new Date(day + 'T00:00:00Z').getUTCDay(), n = Number(day.slice(8)); const t = tasks[n % 3]; return week > 4 || day >= today || (day.startsWith(today.slice(0, 7)) && fx.reported && !fx.reported.includes(n)) ? [] : [{ taskId: t.taskId, taskName: t.taskName, projectInstance: t.projectInstance, hours_HHMM: '09:00', comment: 'Demo', reporting_from: 'OFFICE', from: '09:00', to: '18:00' }] }
  mock('hrs:getWorkLogs', (date?: string) => { if (fx.noTasks) throw Error(fx.noTasks); return tasks.map(t => ({ ...t, reports: (date ? rows(String(date).slice(0, 10)) : []).filter(r => r.taskId === t.taskId).map((r, i) => ({ id: i + 1, ...r, hours: 9 })) })) })
  mock('hrs:getReports', (from: string, to: string) => { const days = []; for (let at = Date.parse(from); at <= Date.parse(to); at += 864e5) { const date = new Date(at).toISOString().slice(0, 10); days.push({ date, reports: rows(date), isHoliday: false, minWorkLog: new Date(at).getUTCDay() > 4 ? 0 : 9 }) } return { days, weekend: 'Fri-Sat', totalDays: days.length, totalHours: days.reduce((sum, d) => sum + d.reports.length * 9, 0), totalHoursNeeded: 180, closed_date: '2020-01-31' } })
  mock('hrs:logWork', () => { if (fx.refuse) throw Error(fx.refuse); return true })
  mock('jira:findWorklogsForDate', () => ({ worklogs: [], partial: false })); mock('holidays:getIsraeli', () => []); mock('smart-log:status', () => ({ phase: 'ready', notice: false, engineBytes: 0 })); mock('smart-log:extract', () => null)
  mock('supabase:getSharedFictiveTasks', () => ({ available: true, globalHoursAvailable: true, tasks: [] })); mock('supabase:getCommitments', () => ({ people: [], rows: [] }))
}
async function withTray(fx: Fixture, run: (page: Page, app: ElectronApplication) => Promise<void>, reduced = false) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-look-review-'))
  const app = await electron.launch({ args: ['.', `--user-data-dir=${dir}`], env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', HRS_SPRINT_E2E_ROLE: 'manager', E2E_USE_FILE: '1' } })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await app.evaluate(answers, fx)
    if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.reload()
    await page.evaluate(() => { window.confirm = () => true; return window.hrs.setTrayPinned(true) })
    await (await app.browserWindow(page)).evaluate(win => { win.show(); win.focus() })
    if (!fx.slow) { await expect(page.locator('.tray-day-button.has-reports').first()).toBeVisible({ timeout: 20000 }); await page.waitForTimeout(1200) }
    await run(page, app)
  } finally {
    await app.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
}
/** Notes a number on every frame from now until 500 ms after the click. */
const during = (page: Page, click: string, value: string) => page.evaluate(([click, value]) => new Promise<number[]>(done => {
  const read = new Function('return ' + value) as () => number, seen: number[] = [read()], end = performance.now() + 500
  const frame = () => { seen.push(read()); if (performance.now() < end) requestAnimationFrame(frame); else done(seen) }
  ;(new Function('return ' + click)() as HTMLElement).click(); requestAnimationFrame(frame)
}), [click, value])
const fill = async (page: Page) => { await page.locator('.lo-boxes button').filter({ hasText: /^Fill/ }).click(); await expect(page.locator('.sbp-row').first()).toBeVisible(); await page.waitForTimeout(700) }
const few = () => { const list: number[] = [], now = new Date(); for (let n = 1; n < now.getDate(); n++) if (new Date(now.getFullYear(), now.getMonth(), n).getDay() < 5) list.push(n); return list.slice(0, Math.max(0, list.length - 4)) }

test('closing a row of the list leaves the content of Smart Log where it is', async () => {
  await withTray({ reported: few() }, async page => {
    await fill(page); await page.locator('.sbp-toggle').first().click(); await page.waitForTimeout(500)
    const top = await during(page, `document.querySelector('.sbp-toggle')`, `document.querySelector('.sbp-sum').getBoundingClientRect().top`)
    const lowest = Math.min(top[0], top.at(-1)!), highest = Math.max(top[0], top.at(-1)!)
    expect(Math.max(...top) - highest, `from ${top[0]} to ${top.at(-1)}, on the way ${Math.max(...top)}`).toBeLessThan(4)
    expect(lowest - Math.min(...top)).toBeLessThan(4)
  })
})
hiddenTest('Export moves with the rows of My month and is never drawn over them', async () => {
  await withTray({}, async page => {
    await page.getByRole('tab', { name: 'My month' }).click(); await page.waitForTimeout(1500)
    await page.locator('.mm-head').filter({ hasText: 'Projects' }).first().click(); await page.waitForTimeout(500)
    const air = await during(page, `[...document.querySelectorAll('.mm-head')].find(e => /^Projects/.test(e.innerText))`, `document.querySelector('.mm-export').getBoundingClientRect().top - [...document.querySelectorAll('.mm-row > .mm-head')].filter(e => /^Shared/.test(e.innerText))[0].getBoundingClientRect().bottom`)
    expect(Math.min(...air)).toBeGreaterThan(-4)
  })
})
test('a long list does not grow a second time after it was drawn, and its button is inside', async () => {
  await withTray({ reported: [] }, async page => {
    await page.evaluate(() => { const heights: number[] = (window as any).heights = []; window.addEventListener('resize', () => heights.push(innerHeight)) })
    await fill(page)
    test.skip(await page.locator('.sbp-row').count() < 7, 'needs seven missing days in this month')
    const heights = await page.evaluate(() => (window as any).heights)
    // The first step is the empty Smart Log card, the second the list.
    expect(heights.length, `window heights ${heights}`).toBeLessThanOrEqual(2)
    expect(await page.evaluate(() => { const button = [...document.querySelectorAll('.sbp button')].find(b => /^Log \d/.test((b as HTMLElement).innerText))!; return Math.round(button.getBoundingClientRect().bottom - innerHeight) })).toBeLessThanOrEqual(0)
  })
})
test('a refused manual report says so in plain words', async () => {
  await withTray({ refuse: 'HRS_TEMPORARY_UNAVAILABLE: HRS returned 503' }, async page => {
    await page.getByRole('button', { name: 'Manual report', exact: true }).click()
    await page.locator('.manual-report .quicklog-recent-route').first().click(); await page.waitForTimeout(500)
    await page.locator('.manual-report textarea').first().fill('Demo'); await page.locator('.tray-log-submit').click()
    const alert = page.locator('#tray-panel .tu-note.is-bad'); await expect(alert).toBeVisible(); await page.waitForTimeout(500)
    expect(await alert.innerText()).not.toMatch(/invoking remote method|[A-Z]+_[A-Z]+/)
    expect(await alert.innerText()).toBe('The report was not saved. HRS is not available at the moment.')
    expect(await alert.evaluate(e => Math.round(e.getBoundingClientRect().bottom - innerHeight))).toBeLessThanOrEqual(0)
  })
})
test('Edit opens inside the dialog without moving its title', async () => {
  await withTray({}, async page => {
    await page.locator('.tray-day-button.has-reports:not(.is-outside)').first().click({ button: 'right' }); await page.waitForTimeout(700)
    const top = await during(page, `[...document.querySelectorAll('[role=dialog] button')].find(b => b.innerText === 'Edit')`, `document.querySelector('.tray-day-editor-title').getBoundingClientRect().top`)
    expect(Math.abs(top[0] - top.at(-1)!), `title from ${top[0]} to ${top.at(-1)}`).toBeLessThan(8)
  })
})
test('after a change typed on the keyboard no frame is drawn around the whole of Smart Log, and Tab goes on inside it', async () => {
  await withTray({ reported: few() }, async page => {
    await fill(page); test.skip(await page.locator('.sbp-row').count() < 2, 'needs two missing days in this month')
    const box = page.getByLabel('Change it'); await box.fill('all of them 9-12'); await box.press('Enter')
    await expect(page.getByRole('button', { name: 'Undo last change' })).toBeVisible(); await page.waitForTimeout(400)
    const at = () => page.evaluate(() => { const e = document.activeElement as HTMLElement; return { inside: !!e.closest('.sl-root'), control: e.matches('button, input, textarea, select'), ring: getComputedStyle(e).outlineStyle } })
    const now = await at(); expect(now.inside).toBe(true); if (!now.control) expect(now.ring).toBe('none')
    await page.keyboard.press('Tab'); expect(await at()).toMatchObject({ inside: true, control: true })
  })
})
test('a pinned window does not blink when another window is clicked', async () => {
  await withTray({}, async (page, app) => {
    await page.evaluate(() => { const seen: number[] = (window as any).seen = []; const frame = () => { seen.push(+getComputedStyle(document.querySelector('.tray-shell')!).opacity); requestAnimationFrame(frame) }; frame() })
    const tray = await app.browserWindow(page)
    await app.evaluate(({ BrowserWindow }) => { (globalThis as any).other = new BrowserWindow({ width: 220, height: 120, x: 40, y: 60, show: true }) })
    for (let i = 0; i < 3; i++) { await tray.evaluate(win => win.focus()); await page.waitForTimeout(500); await app.evaluate(() => (globalThis as any).other.focus()); await page.waitForTimeout(400) }
    await app.evaluate(() => (globalThis as any).other.destroy())
    expect(Math.min(...await page.evaluate(() => (window as any).seen))).toBeGreaterThan(0.99)
  })
})
test('with Reduce Motion on, the lines of the start do not move', async () => {
  await withTray({ slow: ['hrs:getWorkLogs', 'hrs:getReports', 'hrs:getEmployees', 'supabase:getStatus'] }, async page => {
    await page.waitForTimeout(400)
    expect(await page.evaluate(() => document.getAnimations().filter(move => move.playState === 'running').map(move => (move as CSSAnimation).animationName))).toEqual([])
  }, true)
})
test('when HRS does not give the tasks once, Log says so and Try again brings them', async () => {
  await withTray({ noTasks: 'HRS_TEMPORARY_UNAVAILABLE: HRS returned 503' }, async (page, app) => {
    await app.evaluate(answers, {})
    const smart = page.getByRole('button', { name: 'Open Smart Log' }); await expect(smart).toBeDisabled()
    const retry = page.locator('#tray-panel, .tray-content').getByRole('button', { name: 'Try again', exact: true }).first()
    await expect(retry, 'a way to load the tasks again').toBeVisible({ timeout: 3000 })
    await retry.click(); await expect(smart).toBeEnabled({ timeout: 5000 })
  })
})
