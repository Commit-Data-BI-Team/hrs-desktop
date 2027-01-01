import { expect, test, type Locator, type Page } from '@playwright/test'
import { _electron as electron, type ElectronApplication } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { openManualReport } from './manual-form'

// How the Log screen and the dialog of a day are set: what stands on one line, how a length and a time are written, and
// what is said only once. Invented data only. For the window it is always Wednesday 23 December 2026, 15:10.
const LONG = 'סטטוס שבועי עם צוות הדוחות של הסופרמרקט ועדכון לוחות הזמנים לרבעון הבא, כולל אורחים מכל הסניפים'

async function start(run: (page: Page, app: ElectronApplication) => Promise<void>, fails: string[] = []) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-log-look-'))
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${dir}`],
    env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', HRS_SPRINT_E2E_ROLE: 'employee', E2E_USE_FILE: '1' }
  })
  try {
    const page = await app.firstWindow()
    await page.clock.setFixedTime(new Date('2026-12-23T15:10:00'))
    await app.evaluate(({ ipcMain }, { fails, LONG }) => {
      const x = ((globalThis as any).fixture = { fails })
      const mock = (name: string, answer: (...args: any[]) => unknown) => {
        ipcMain.removeHandler(name)
        ipcMain.handle(name, async (_event, ...args) => { if (x.fails.includes(name)) throw Error('HRS_TEMPORARY_UNAVAILABLE: HRS returned 503'); return answer(...args) })
      }
      const tasks = [
        ['Architecture', 'Orchid Bank', 'Payments'], ['דוחות הנהלה', 'סופרמרקט הדגמה הגדול', 'מערכת ניהול מלאי ארצית'],
        ['Planning', 'Maple Foods International Holdings', 'Data lake migration and governance program'],
        ['Triage', 'Northwind', 'Core platform'], ['Reviews', 'Initech', 'TPS'], ['QA', 'ביטוח הדגמה', 'מנוע תביעות'], ['Lab support', 'Umbrella', 'Research'], ['Design sync', 'Acme Labs', 'Website revamp']
      ].map(([taskName, customerName, projectName], i) => ({ taskId: 101 + i, taskName, customerName, projectName, projectInstance: projectName, projectColor: '#6bd1e7', reporting_mode: 'FROM_TO', commentsRequired: true, isActiveTask: true, reports: [] }))
      const report = (n: number, from: string, to: string, hours_HHMM: string, comment: string) => {
        const { taskId, taskName, projectInstance } = tasks[n % tasks.length]
        return { taskId, taskName, projectInstance, hours_HHMM, comment, reporting_from: 'OFFICE', from, to }
      }
      const saved: Record<string, unknown[]> = { '2026-12-07': [report(0, '09:00', '12:20', '03:20', LONG), report(1, '12:20', '14:10', '01:50', 'שוטף'), report(2, '14:10', '18:00', '03:50', 'Weekly status')] }
      mock('hrs:getWorkLogs', () => tasks)
      mock('hrs:getReports', (from: string, to: string) => {
        const days = []
        for (let ms = Date.parse(from); ms <= Date.parse(to); ms += 864e5) {
          const date = new Date(ms).toISOString().slice(0, 10), n = Number(date.slice(8)), work = new Date(ms).getUTCDay() < 5
          days.push({ date, reports: saved[date] ?? (work && date < '2026-12-23' ? [report(n, '09:00', '12:20', '03:20', 'שוטף'), report(n + 1, '12:20', '18:00', '05:40', 'Planning')] : []), isHoliday: false, minWorkLog: work ? 9 : 0 })
        }
        return { days, weekend: 'Fri-Sat', totalDays: days.length, totalHours: 0, totalHoursNeeded: 180, closed_date: '2026-10-31' }
      })
      mock('hrs:logWork', (day: any) => { saved[day.date] = day.workLogs.map((log: any) => ({ ...log, taskName: 'x', projectInstance: 'x' })); return true })
      mock('hrs:getEmployees', () => ({ source: 'none', hasEmployees: false, employees: [] }))
      mock('holidays:getIsraeli', () => [])
      mock('smart-log:status', () => ({ phase: 'ready', notice: false, engineBytes: 0 }))
      mock('supabase:getWorkReports', () => [])
      mock('supabase:getSharedFictiveTasks', () => ({ available: true, globalHoursAvailable: true, tasks: [] }))
      mock('supabase:prepareReportSync', () => 'snapshot')
      mock('supabase:syncWorkReports', (sent: any) => ({ synced: sent.rows.length }))
      mock('meetings:run', ({ month }: any) => {
        const meetings = [['07', '09:00', '09:30', 'Daily'], ['22', '09:30', '10:10', LONG]].map(([day, from, to, subject]) => ({
          subject, startTime: `2026-12-${day} ${from}:00`, endTime: `2026-12-${day} ${to}:00`, participants: 'Fixture Guest', attendeeEmails: ['guest@example.invalid'], attendanceEmails: [], attendanceCount: null
        }))
        return { month, count: meetings.length, meetings }
      })
    }, { fails, LONG })
    await page.reload()
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    await expect(page.locator('.tray-day-button.is-selected .tray-day-number')).toHaveText('23')
    await run(page, app)
  } finally {
    await app.close()
    await fs.rm(dir, { force: true, recursive: true })
  }
}

const day = (page: Page, n: number) => page.locator('button.tray-day-button:not(.is-outside)').filter({ has: page.locator('.tray-day-number', { hasText: new RegExp(`^${n}$`) }) })
const cards = (page: Page) => page.locator('.calendar-day-hover-dropdown:visible')
/** Shows the card of a day. While the first data arrives the window grows and the day can move away from the pointer. */
const point = (page: Page, n: number) => expect(async () => {
  await page.mouse.move(3, 3)
  await day(page, n).hover()
  await expect(cards(page).filter({ hasText: new RegExp(`\\b${n} Dec`) })).toBeVisible({ timeout: 1500 })
}).toPass()
/** Where the letters begin and end, not the box around them. */
const letters = (texts: Locator) => texts.evaluateAll(elements => elements.map(element => {
  const range = document.createRange()
  range.selectNodeContents(element)
  const { left, right, top } = range.getBoundingClientRect()
  return { left, right, top, text: element.textContent }
}))
/** One line for all of them: nothing stands more than half a pixel off. */
const spread = (places: number[]) => Math.max(...places) - Math.min(...places)
// A length has no leading zero. A time of day has one: 09:00–12:20.
const PADDED = /(?<![\d–:])0\d:\d\d(?!–)/

test('names, links and titles of Log begin on one line, and all the hours end on one', () => start(async page => {
  await expect(page.locator('.quick-project-cap')).toHaveCount(6)
  const starts = await letters(page.locator([
    '.lo-boxes > :first-child .tu-title', '.lo-boxes > :first-child .tu-link:first-child', '.quick-project-title .tu-title', '.quick-project-toggle bdi:first-child',
    '.quick-project-last > .tu-link', '.quick-report-day > strong', '.sl-toggle > .tu-title', '.manual-toggle > span'
  ].join(', ')))
  expect(starts.length).toBeGreaterThanOrEqual(13)
  expect(spread(starts.map(text => text.left)), JSON.stringify(starts)).toBeLessThan(1)
  const hours = await letters(page.locator('.quick-project-total > strong, .quick-project-hours'))
  expect(hours).toHaveLength(7)
  expect(spread(hours.map(text => text.right)), JSON.stringify(hours)).toBeLessThan(1)
  // One rhythm: without a second line every row is as high as the others.
  expect(new Set(await page.locator('.quick-project-cap').evaluateAll(rows => rows.map(row => Math.round(row.getBoundingClientRect().height)))).size).toBe(1)
  for (const text of [page.locator('.quick-project-caps'), page.locator('.lo-boxes')]) await expect(text).not.toContainText(PADDED)
}))

test('the manual report is one group of equal fields, and a saved report is said once, under the button', () => start(async page => {
  await openManualReport(page)
  // The name of every field stands above its value, on the same line at the left.
  const fields = await page.locator('.manual-card .manual-report .tu-field').evaluateAll(found => found.map(field => {
    const name = field.querySelector('small, label')!, control = field.querySelector('input, textarea')!, shown = field.querySelector('span[aria-hidden]') ?? control
    const above = name.getBoundingClientRect(), value = shown.getBoundingClientRect(), style = getComputedStyle(shown)
    return { name: name.textContent, off: Math.abs(above.left - value.left - parseFloat(style.paddingLeft)), over: above.bottom <= value.top + parseFloat(style.paddingTop) + 1 }
  }))
  expect(fields.map(field => field.name)).toEqual(['Project', 'Customer', 'Task', 'Date', 'Start', 'End', 'Comment'])
  for (const field of fields) expect(field, field.name!).toMatchObject({ over: true })
  expect(Math.max(...fields.map(field => field.off)), JSON.stringify(fields)).toBeLessThan(1)

  const recent = page.getByRole('group', { name: 'Recent tasks' }).getByRole('button')
  await expect(recent.first()).toBeVisible()
  for (const text of await recent.allInnerTexts()) expect(text).toMatch(/^[^>→]+ · [^>→]+$/)
  await recent.first().click()
  const note = page.locator('#manual-note'), go = page.locator('.tray-log-submit')
  await expect(note).toHaveText('Still needed: a comment')
  const size = await go.boundingBox()
  await page.getByLabel('Comment', { exact: true }).fill('Prepared the demo')
  await expect(note).toHaveText('Wed 23 Dec will have 9:00 of 9:00')
  expect(await go.boundingBox()).toEqual(size) // the button does not change its place or size when it can be pressed
  await go.click()
  await expect(note).toHaveText('Report saved.')
  await expect(page.getByText('Report saved.')).toHaveCount(1)
  // The next report needs a comment again, and the line says so. The report before does not come back into it.
  const comment = page.getByLabel('Comment', { exact: true })
  await comment.fill('ab')
  await expect(note).toHaveText('Still needed: a comment of at least 3 letters')
  await comment.fill('')
  await expect(note).toHaveText('Still needed: a comment')
  await page.getByLabel('Start', { exact: true }).fill('19:00')
  await page.getByLabel('End', { exact: true }).fill('20:00')
  await comment.fill('Prepared it again')
  await go.click()
  await expect(note).toHaveText('Report saved.')
  await recent.nth(1).click()
  await expect(note).toHaveText('Still needed: a comment')
}))

test('the card over a day has one width, times from–to and lengths without a leading zero', () => start(async page => {
  await page.getByRole('button', { name: 'Sync Meetings' }).click()
  await expect(page.locator('.lo-boxes')).toContainText('Synced 15:10')
  const card = cards(page).last()
  const inside = async () => {
    const box = (await card.boundingBox())!
    expect(Math.round(box.width)).toBe(300)
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(await page.evaluate(() => innerWidth))
    await expect(card).not.toContainText(/→|->/)
    await expect(card).not.toContainText(PADDED)
  }
  await point(page, 7)
  await expect(card.locator('.tu-item > :first-child > .tu-num')).toHaveText(['3:50', '3:20', '1:50'])
  await expect(card.getByRole('list', { name: 'Meetings' })).toContainText('09:00–09:30')
  await inside()
  const ends = await letters(card.locator('.tu-num.tu-end'))
  expect(spread(ends.map(text => text.right)), JSON.stringify(ends)).toBeLessThan(1)
  await page.mouse.move(3, 3)
  await expect(cards(page)).toHaveCount(0)
  // A long subject is cut inside the card, and its Log stays.
  await point(page, 22)
  await expect(card).toContainText('09:30–10:10')
  await expect(card.getByRole('button', { name: 'Log', exact: true })).toBeInViewport({ ratio: 1 })
  await inside()
}))

test('the dialog of a day: one title, and Edit and Delete at the same place under a short and a long comment', () => start(async page => {
  const dialog = page.getByRole('dialog', { name: /^Mon 7 Dec/ })
  await point(page, 7)
  await day(page, 7).click({ button: 'right' })
  await expect(dialog.locator('.tray-day-editor-title')).toHaveText('Mon 7 Dec3 reports · 9:00')
  await expect(dialog.getByRole('article')).toHaveCount(3)
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter(move => move.playState === 'running').length)).toBe(0) // it has arrived
  await expect(dialog).not.toContainText(/→|->/)
  const edit = await letters(dialog.getByRole('button', { name: 'Edit', exact: true })), remove = await letters(dialog.getByRole('button', { name: 'Delete', exact: true }))
  const names = await letters(dialog.locator('.re-report .tu-title'))
  expect(edit).toHaveLength(3)
  expect(spread([...edit, ...names].map(text => text.left)), JSON.stringify([edit, names])).toBeLessThan(1)
  expect(spread(remove.map(text => text.left))).toBeLessThan(1)
  edit.forEach((text, i) => expect(text.top).toBeCloseTo(remove[i].top, 0))
  // A short Hebrew comment stays under its report instead of at the other end of the line.
  expect((await letters(dialog.locator('.re-comment').filter({ hasText: /^שוטף$/ })))[0].left).toBeCloseTo(names[1].left, 0)
  const ends = await letters(dialog.locator('.re-report .tu-end'))
  expect(spread(ends.map(text => text.right)), JSON.stringify(ends)).toBeLessThan(1)
  // The card of the day does not lie over the dialog, and it is there again afterwards.
  await expect(cards(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await point(page, 14)
}))

test('a customer that was renamed here has its new name on the card, in the reports and in the question before deleting', () => start(async page => {
  await page.evaluate(() => localStorage.setItem('hrs-report-customer-aliases-v1', JSON.stringify({ 'orchid bank': 'Blue Harbor', 'maple foods international holdings': 'Blue Harbor' })))
  await page.reload()
  await page.evaluate(() => {
    Object.assign(window, { confirm: (text: string) => { Object.assign(window, { asked: text }); return false } })
    return window.hrs.setTrayPinned(true)
  })
  await expect(page.locator('.tray-day-button.is-selected .tray-day-number')).toHaveText('23')
  await point(page, 7)
  // Two customers with one name stay two, each with its own hours.
  await expect(cards(page).last().locator('li > .tu-row:first-child')).toHaveText(['Blue Harbor3:50', 'Blue Harbor3:20', 'סופרמרקט הדגמה הגדול1:50'])
  await day(page, 7).click({ button: 'right' })
  const dialog = page.getByRole('dialog', { name: /^Mon 7 Dec/ })
  await expect(dialog.locator('.re-report .tu-title')).toHaveText(['Blue Harbor', 'סופרמרקט הדגמה הגדול', 'Blue Harbor'])
  await dialog.getByRole('button', { name: 'Delete', exact: true }).first().click()
  const asked = await page.evaluate(() => (window as any).asked as string)
  expect(asked).toMatch(/Blue Harbor.*Architecture/)
  expect(asked).not.toContain('Orchid')
}))

test('when neither the tasks nor the reports come, one message says so and has the one way out', () => start(async (page, app) => {
  const retry = page.getByRole('button', { name: /^(?:try again|retry)/i })
  await expect(page.locator('.tray-no-tasks')).toContainText('Your HRS tasks and reports did not load')
  await expect(page.getByRole('region', { name: 'Missing this month' })).toContainText('Could not load')
  await expect(retry).toHaveCount(1)
  await app.evaluate(() => { (globalThis as any).fixture.fails = [] })
  await retry.click()
  await expect(page.locator('.tray-no-tasks')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Unreported days 0' })).toBeVisible()
  await expect(retry).toHaveCount(0)
}, ['hrs:getWorkLogs', 'hrs:getReports']))
