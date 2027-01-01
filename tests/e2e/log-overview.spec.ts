import { expect, test } from '@playwright/test'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { hiddenTest } from './hidden-screens'

// The two boxes at the top of Log in the real app, with invented data only. For the window it is always
// Tuesday 22 December 2026, 15:00, so every run sees the same month.
const TODAY = '2026-12-22'

async function start(run: (page: Page, app: ElectronApplication) => Promise<void>, seed: Record<string, unknown> = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-log-overview-'))
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${dir}`],
    env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', HRS_SPRINT_E2E_ROLE: 'employee', E2E_USE_FILE: '1' }
  })
  try {
    const page = await app.firstWindow()
    await page.clock.setFixedTime(new Date(`${TODAY}T15:00:00`))
    await app.evaluate(({ ipcMain }, { today, seed }) => {
      const mock = (name: string, answer: (...args: any[]) => unknown) => {
        ipcMain.removeHandler(name)
        ipcMain.handle(name, (_event, ...args) => answer(...args))
      }
      const report = (hours: string, comment: string, from?: string, to?: string) => ({
        taskId: 101, taskName: 'Design sync', projectInstance: 'Website revamp', reporting_from: 'OFFICE',
        hours_HHMM: hours, comment, from, to
      })
      const x: any = {
        reports: 'ok', // or 'wait', or 'fail', or 'none': an answer without any day
        sync: 'ok', // or 'wait', or the text of an error
        meetings: [], held: [], asked: [], writes: [], duo: [], synced: [],
        days: {
          '2026-10-07': [],
          '2026-11-05': [],
          '2026-12-10': [report('06:00', 'Three hours short', '09:00', '15:00')],
          '2026-12-13': [],
          '2026-12-14': [report('08:30', 'Half an hour short', '09:00', '17:30')],
          '2026-12-16': [], // a holiday
          '2026-12-17': [],
          // HRS keeps the reports of some tasks without times.
          '2026-12-20': [report('00:30', 'Daily'), report('08:30', 'Build')]
        },
        ...seed
      }
      Object.assign(globalThis, { fixture: x })
      mock('hrs:getReports', (from: string, to: string) => {
        const answer = () => {
          const days = []
          for (let ms = Date.parse(from); ms <= Date.parse(to); ms += 864e5) {
            const date = new Date(ms).toISOString().slice(0, 10)
            const work = new Date(ms).getUTCDay() < 5
            const usual = work && date < today ? [report('09:00', 'Design work', '09:00', '18:00')] : []
            days.push({ date, reports: x.days[date] ?? usual, isHoliday: date === '2026-12-16', minWorkLog: work ? 9 : 0 })
          }
          return { days, weekend: 'Fri-Sat', totalDays: days.length, totalHours: 0, totalHoursNeeded: 180, closed_date: '2026-10-31' }
        }
        x.asked.push(from)
        // A single day is read before and after a save; only the month can be slow, empty or fail here.
        if (from !== to && x.reports === 'none') return { days: [], weekend: 'Fri-Sat', totalDays: 0, totalHours: 0, totalHoursNeeded: 0, closed_date: '2026-10-31' }
        if (from !== to && x.reports === 'fail') throw Error('HRS is not available')
        if (from !== to && x.reports === 'wait') return new Promise(resolve => x.held.push(() => resolve(answer())))
        return answer()
      })
      mock('hrs:logWork', (day: any) => {
        x.writes.push(day)
        x.days[day.date] = day.workLogs.map((log: any) => ({ ...log, taskName: 'Design sync', projectInstance: 'Website revamp' }))
        return true
      })
      mock('hrs:getEmployees', () => ({ source: 'none', hasEmployees: false, employees: [] }))
      mock('holidays:getIsraeli', () => [])
      mock('smart-log:status', () => ({ phase: 'ready', notice: false, engineBytes: 0 }))
      mock('smart-log:extract', () => null)
      mock('supabase:getWorkReports', () => [])
      mock('supabase:prepareReportSync', () => 'snapshot')
      mock('supabase:syncWorkReports', (sent: any) => ({ synced: sent.rows.length }))
      mock('meetings:run', (options: any) => {
        x.synced.push(options.month)
        const meetings = x.meetings.filter((meeting: any) => meeting.startTime.startsWith(options.month))
        const result = { month: options.month, count: meetings.length, meetings }
        if (x.sync === 'ok') return result
        if (x.sync !== 'wait') throw Error(x.sync)
        return new Promise((resolve, reject) => { x.end = (error?: string) => (error ? reject(Error(error)) : resolve(result)) })
      })
      mock('meetings:cancel', () => { x.end('Meeting sync cancelled.'); return true })
      mock('meetings:duo-action', (choice: any) => { x.duo.push(choice); return true })
    }, { today: TODAY, seed })
    await page.reload()
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    await expect(page.locator('.tray-month-label')).toHaveText('December 2026')
    await run(page, app)
  } finally {
    await app.close()
    await fs.rm(dir, { force: true, recursive: true })
  }
}

const meeting = (day: string, from: string, to: string, subject: string, lastDay = day) => ({
  subject, startTime: `${day} ${from}:00`, endTime: `${lastDay} ${to}:00`,
  participants: 'Fixture Guest', attendeeEmails: ['guest@example.invalid'], attendanceEmails: [], attendanceCount: null
})
const LONG = 'פגישת התנעה עם כל הגורמים בפרויקט הדגמה ותכנון לוחות הזמנים לרבעון הבא כולל אורחים'
const MEETINGS = [
  meeting('2026-12-21', '14:00', '15:00', LONG),
  meeting('2026-12-13', '10:00', '11:00', 'סטטוס שבועי'),
  meeting('2026-12-17', '09:30', '10:30', 'Payments design review'),
  meeting('2026-12-22', '14:00', '14:30', 'Ended today'),
  meeting('2026-12-22', '14:45', '15:15', 'Still running'),
  meeting('2026-12-23', '10:00', '11:00', 'Tomorrow'),
  meeting('2026-12-15', '00:00', '00:00', 'Whole day', '2026-12-16'),
  meeting('2026-12-20', '09:00', '09:30', 'Daily'), // in HRS already, there without times
  meeting('2026-12-21', '10:00', '11:00', 'בוטל: סנכרון חודשי') // cancelled, so it is no meeting at all
]

const set = (app: ElectronApplication, values: Record<string, unknown>) =>
  app.evaluate((_electron, values) => { Object.assign((globalThis as any).fixture, values) }, values)
const get = (app: ElectronApplication, name: string) =>
  app.evaluate((_electron, name) => (globalThis as any).fixture[name], name)
const send = (app: ElectronApplication, channel: string, text?: string) =>
  app.evaluate(({ BrowserWindow }, [channel, text]) => {
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send(channel as string, text)
  }, [channel, text])
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const rows = (page: Page) => region(page, 'Meetings to report').locator('.tu-row')
const selectedDay = (page: Page) => page.locator('.tray-day-button.is-selected .tray-day-number')

/** In every state: two boxes of one height, nothing wider than the window, no short text cut, everything easy to hit. */
async function expectFit(page: Page) {
  const layout = await page.locator('.log-overview').evaluate(root => {
    const boxes = Array.from(root.querySelectorAll('.lo-boxes > *'), box => box.getBoundingClientRect())
    const cut = (element: Element) => getComputedStyle(element).overflowX !== 'visible' && element.scrollWidth > element.clientWidth
    const outside = (element: Element) => {
      const own = element.getBoundingClientRect(), box = element.closest('.lo-boxes > *')!.getBoundingClientRect()
      return own.left < box.left || own.right > box.right || own.top < box.top || own.bottom > box.bottom
    }
    return {
      boxes: boxes.length,
      heights: new Set(boxes.map(box => Math.round(box.height))).size,
      tooHigh: boxes.some(box => box.height > 76),
      tooWide: document.documentElement.scrollWidth > window.innerWidth,
      cut: Array.from(root.querySelectorAll('.lo-boxes *')).filter(cut).map(element => element.textContent),
      outside: Array.from(root.querySelectorAll('.lo-boxes > * *')).filter(outside).map(element => element.textContent),
      hardToHit: Array.from(root.querySelectorAll('button')).filter(b => b.getBoundingClientRect().height < 23.5).map(b => b.textContent),
      innerScroll: Array.from(root.querySelectorAll('*')).filter(e => /auto|scroll/.test(getComputedStyle(e).overflowY)).length
    }
  })
  expect(layout).toEqual({ boxes: 2, heights: 1, tooHigh: false, tooWide: false, cut: [], outside: [], hardToHit: [], innerScroll: 0 })
}

test('meetings to report: the number is the list, and a reported meeting leaves both', () => start(async (page, app) => {
  const box = region(page, 'Meetings')
  await expect(box).toContainText('Not synced')
  await expect(box.getByRole('button', { name: /report/i })).toHaveCount(0)
  await expectFit(page)
  await button(page, 'Sync Meetings').click()
  await expect(box).toContainText('Synced 15:00')

  // Over, on one day, in this month and not in HRS yet: four of the eight.
  await expect(button(page, '4 to report')).toHaveAttribute('aria-expanded', 'false')
  await expect(region(page, 'Meetings to report')).toHaveCount(0)
  await button(page, '4 to report').click()
  await expect(button(page, '4 to report')).toHaveAttribute('aria-expanded', 'true')
  await expect(rows(page).locator('bdi')).toHaveText(['סטטוס שבועי', 'Payments design review', LONG, 'Ended today'])
  await expect(rows(page).first()).toContainText('10:00–11:00')
  await expect(page.locator('.lo-day h4')).toHaveText(['Sun 13 Dec', 'Thu 17 Dec', 'Mon 21 Dec', 'Tue 22 Dec'])
  await expectFit(page)

  // The day card of the calendar agrees: HRS holds the short meeting of the 20th, although without its times.
  await page.locator('button.tray-day-button:not(.is-outside)').filter({ hasText: /^20$/ }).hover()
  await expect(page.locator('.calendar-day-hover-meetings').last()).toContainText('Logged')
  await page.mouse.move(3, 3)
  await expect(page.locator('.calendar-day-hover-meetings')).toHaveCount(0)

  // An entry for the whole day is named on its day, and there is nothing to report.
  const wholeDay = page.locator('button.tray-day-button:not(.is-outside)').filter({ hasText: /^15$/ })
  await wholeDay.hover()
  await expect(page.locator('.calendar-day-hover-meetings').getByRole('listitem')).toHaveText(['All dayWhole day'])
  await expect(page.locator('.calendar-day-hover-meetings').getByRole('button')).toHaveCount(0)
  await expect(wholeDay).not.toHaveClass(/has-meetings/)
  await expect(wholeDay).not.toHaveAccessibleName(/meeting/)
  await page.mouse.move(3, 3)

  // A meeting joins the list when it ends, also while the window just stays open.
  await page.clock.setFixedTime(new Date(`${TODAY}T15:15:00`))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(button(page, '5 to report')).toBeVisible()
  await expect(rows(page)).toHaveCount(5)

  // The filter was behind a right click; now it has a name.
  await button(page, 'Filter').click()
  const names = page.getByRole('group', { name: 'Meeting names' })
  await names.getByRole('checkbox', { name: /^Still running/ }).uncheck()
  await expect(button(page, '4 to report')).toBeVisible()
  await expect(button(page, 'Filter · 1 hidden')).toBeVisible()
  await names.getByRole('button', { name: 'Hide all' }).click()
  await expect(button(page, '8 hidden')).toBeVisible()
  await expect(rows(page)).toHaveCount(0)
  await expect(button(page, 'Report all')).toBeDisabled()
  await names.getByRole('button', { name: 'Show all' }).click()
  await expect(rows(page)).toHaveCount(5)
  await expectFit(page)

  // "Log" is the same dialog as before. The month cannot be read again after the save, and still nothing is offered twice.
  await button(page, 'Log סטטוס שבועי, Sun 13 Dec 10:00').click()
  const dialog = page.getByRole('dialog', { name: 'Log meeting', exact: true })
  await dialog.getByRole('textbox', { name: 'Project', exact: true }).click()
  await page.getByRole('option', { name: /Website revamp/ }).first().click()
  await dialog.getByRole('textbox', { name: 'Task', exact: true }).click()
  await page.getByRole('option', { name: /Design sync/ }).first().click()
  expect(await get(app, 'writes')).toEqual([])
  await set(app, { reports: 'fail' })
  await dialog.getByRole('button', { name: 'Log meeting', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(button(page, '4 to report')).toBeVisible()
  await expect(rows(page).locator('bdi').first()).toHaveText('Payments design review')
  const missing = region(page, 'Missing this month')
  await expect(missing).toContainText('Not up to date')
  await expectFit(page)
  await set(app, { reports: 'ok' })
  await button(page, 'Try again: load the reports').click()
  // Sunday the 13th has one of nine hours now: not empty any more, but short.
  await expect(button(page, 'Short days 3')).toBeVisible()
  await expect(button(page, 'Unreported days 1')).toBeVisible()
  await expect(button(page, 'Fill 20:30')).toBeVisible()
  const writes = await get(app, 'writes')
  expect(writes).toHaveLength(1)
  expect(writes[0].date).toBe('2026-12-13')
  expect(writes[0].workLogs).toMatchObject([{ from: '10:00', to: '11:00', hours_HHMM: '01:00', comment: 'סטטוס שבועי' }])

  // After a restart HRS itself says what is reported; the meetings come from the saved copy.
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  await expect(region(page, 'Meetings')).toContainText('Synced 15:00')
  await button(page, '4 to report').click()
  await expect(rows(page).locator('bdi').first()).toHaveText('Payments design review')

  // "Report all" hands the month to Smart Log, which gets the room of the boxes. Nothing is saved by it.
  await button(page, 'Report all').click()
  const planned = region(page, 'Smart Log').getByRole('list', { name: 'Planned reports' }).getByRole('listitem')
  await expect(planned).toHaveCount(4)
  await expect(planned.first()).toContainText('Payments design review')
  await expect(page.locator('.log-overview')).toHaveCount(0)
  expect(await get(app, 'writes')).toHaveLength(1)
}, { meetings: MEETINGS }))

test('a meeting past midnight is named with what to do, until its day has a report of it', () => start(async (page, app) => {
  await button(page, 'Sync Meetings').click()
  await button(page, '1 past midnight').click()
  const list = region(page, 'Meetings to report')
  await expect(list).toContainText('A report cannot go past midnight. Add this one in Manual report:')
  await expect(list.getByRole('listitem')).toHaveText(['Mon 7 Dec22:00–00:00Release call'])
  await expect(list.getByRole('button', { name: 'Report all' })).toBeDisabled()
  await expectFit(page)
  // The card of its day does not offer a Log that would only be refused.
  await page.locator('button.tray-day-button:not(.is-outside)').filter({ hasText: /^7$/ }).hover()
  const card = page.locator('.calendar-day-hover-meetings').last()
  await expect(card.getByRole('listitem')).toHaveText(['22:00–00:00Release callPast midnight'])
  // Beside a long name it stays on one line.
  await card.locator('bdi').evaluate(name => { name.textContent = 'Release call with every customer of the region and all of their teams' })
  const height = (words: string) => card.getByText(words, { exact: true }).evaluate(part => part.getBoundingClientRect().height)
  expect(await height('Past midnight')).toBe(await height('22:00–00:00'))
  await expect(card.getByRole('button')).toHaveCount(0)
  await page.mouse.move(3, 3)
  await set(app, { days: { '2026-12-07': [{ taskId: 101, taskName: 'Design sync', projectInstance: 'Website revamp', reporting_from: 'OFFICE',
    hours_HHMM: '01:59', comment: 'Went live', from: '22:00', to: '23:59' }] } })
  await button(page, 'Previous month').click()
  await button(page, 'Next month').click()
  await expect(button(page, 'All reported')).toBeVisible()
}, { meetings: [meeting('2026-12-07', '22:00', '00:00', 'Release call', '2026-12-08')] }))

test('missing hours: closed workdays only, each counter leads to its days, and every month has its own numbers', () => start(async (page, app) => {
  // Today (the 22nd) is a workday without a report, and still open: it is not missing. The 16th is a holiday.
  await expect(button(page, 'Short days 2')).toBeVisible()
  await expect(button(page, 'Unreported days 2')).toBeVisible()
  await expect(button(page, 'Fill 21:30')).toBeVisible()
  await expectFit(page)
  for (const [counter, day] of [['Short days 2', '10'], ['Short days 2', '14'], ['Short days 2', '10'], ['Unreported days 2', '13'], ['Unreported days 2', '17']]) {
    await button(page, counter).click()
    await expect(selectedDay(page), counter).toHaveText(day)
  }
  // Selecting a day opens nothing.
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await button(page, 'Sync Meetings').click()
  await button(page, '5 to report').click()

  const month = async (direction: string, label: string) => {
    await button(page, direction).click()
    await expect(page.locator('.tray-month-label')).toHaveText(label)
  }
  await month('Previous month', 'November 2026')
  await expect(button(page, 'Unreported days 1')).toBeVisible()
  await expect(button(page, 'Short days 0')).toBeDisabled()
  await expect(button(page, 'Fill 9:00')).toBeVisible()
  // The meetings of December stay in December, also on the first days of December that this month shows.
  await expect(region(page, 'Meetings')).toContainText('Not synced')
  await expect(page.getByRole('button', { name: /to report$/ })).toHaveCount(0)
  await expect(rows(page)).toHaveCount(0)
  await expect(page.locator('.tray-day-button.has-meetings')).toHaveCount(0)
  await button(page, 'Sync Meetings').click()
  await expect(region(page, 'Meetings')).toContainText('No meetings this month')
  expect(await get(app, 'synced')).toEqual(['2026-12', '2026-11'])

  await month('Next month', 'December 2026')
  await expect(button(page, '5 to report')).toBeVisible()
  await expect(page.locator('.tray-day-button.has-meetings')).not.toHaveCount(0)
  await month('Next month', 'January 2027')
  await expect(region(page, 'Missing this month')).toContainText('Nothing missing')
  await expect(button(page, 'Unreported days 0')).toBeDisabled()
  await expect(page.getByRole('button', { name: /^Fill/ })).toHaveCount(0)
  await expectFit(page)

  await month('Previous month', 'December 2026')
  await button(page, 'Fill 21:30').click()
  // The days behind both counters, each with exactly what it lacks.
  await expect(region(page, 'Smart Log').getByRole('list', { name: 'Planned reports' }).getByRole('listitem')).toHaveCount(4)
  await expect(region(page, 'Smart Log')).toContainText('21:30 total')
  expect(await get(app, 'writes')).toEqual([])
}, { meetings: [...MEETINGS, meeting('2026-12-03', '10:00', '11:00', 'First week')] }))

test('a month that loads or cannot be loaded never shows 0', () => start(async (page, app) => {
  const missing = region(page, 'Missing this month')
  const unknown = async (state: string) => {
    await expect(missing).toContainText(state)
    await expect(button(page, 'Short days –')).toBeDisabled()
    await expect(button(page, 'Unreported days –')).toBeDisabled()
    await expect(missing).not.toContainText('Nothing missing')
    await expect(page.getByRole('button', { name: /^Fill/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /\d+ to report$/ })).toHaveCount(0)
    await expectFit(page)
  }
  const back = async (label: string) => {
    await button(page, 'Previous month').click()
    await expect(page.locator('.tray-month-label')).toHaveText(label)
  }
  await expect(button(page, 'Unreported days 2')).toBeVisible()
  // The app loads the month before the visible one in advance. From here on HRS does not answer any more.
  await expect.poll(() => get(app, 'asked')).toContain('2026-11-01')
  await page.evaluate(() => window.hrs.getPreferences())
  await set(app, { reports: 'fail' })
  await back('November 2026')
  await expect(button(page, 'Unreported days 1')).toBeVisible()
  await back('October 2026')
  await unknown('Could not load')

  // Without the reports nobody knows which meetings are reported, so none is offered.
  await button(page, 'Sync Meetings').click()
  await button(page, 'Reports not loaded').click()
  await expect(region(page, 'Meetings to report')).toContainText('Your HRS reports are not loaded')
  await expect(button(page, 'Report all')).toBeDisabled()
  await expectFit(page)

  await set(app, { reports: 'wait' })
  await button(page, 'Try again: load the reports').click()
  await unknown('Loading…')
  await expect(region(page, 'Meetings')).toContainText('Checking reports…')
  await app.evaluate(() => {
    const x = (globalThis as any).fixture
    x.reports = 'ok'
    x.held.splice(0).forEach((answer: () => void) => answer())
  })
  await expect(button(page, 'Unreported days 1')).toBeVisible()
  await expect(button(page, 'Fill 9:00')).toBeVisible()
  await expect(button(page, '1 to report')).toBeVisible()

  // An answer without any day says nothing about the month: neither "nothing missing" nor a month of empty days.
  await set(app, { asked: [], reports: 'none' })
  await back('September 2026')
  await expect.poll(() => get(app, 'asked')).toContain('2026-08-01')
  await back('August 2026')
  await unknown('Could not load')
  await set(app, { reports: 'ok' })
  await button(page, 'Try again: load the reports').click()
  await expect(missing).toContainText('Nothing missing')
}, { meetings: [meeting('2026-10-07', '10:00', '11:00', 'Autumn review')] }))

hiddenTest('without the list of holidays nothing is offered to fill, and My month says why its numbers may be off', () => start(async (page, app) => {
  await expect(button(page, 'Fill 21:30')).toBeVisible()
  const holidays = (fails: boolean) => app.evaluate(({ ipcMain }, fails) => {
    ipcMain.removeHandler('holidays:getIsraeli')
    ipcMain.handle('holidays:getIsraeli', () => {
      if (fails) throw Error('Hebcal is not available')
      return [{ date: '2026-12-13', name: 'חג הדגמה', nameEnglish: 'Demo holiday', category: 'major', yomTov: true }]
    })
  }, fails)
  await holidays(true)
  await page.reload()
  const missing = region(page, 'Missing this month')
  await expect(missing).toContainText('No holiday list')
  await expect(button(page, 'Unreported days 2')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Fill/ })).toHaveCount(0)
  await expectFit(page)
  await page.getByRole('tab', { name: 'My month', exact: true }).click()
  await expect(page.locator('.mm')).toContainText('Holidays did not load, so one may count as a workday.')

  await holidays(false)
  await page.locator('.mm').getByRole('button', { name: 'Try again', exact: true }).first().click()
  await expect(page.locator('.mm')).not.toContainText('Holidays did not load')
  await page.getByRole('tab', { name: 'Log', exact: true }).click()
  await button(page, 'Try again: load the holidays').click()
  // The 13th is a holiday now, so its nine hours are not missing any more.
  await expect(button(page, 'Fill 12:30')).toBeVisible()
  await expect(button(page, 'Unreported days 1')).toBeVisible()
}))

test('a sync shows its step, asks for the Duo choice, can be stopped, and a failure says what to do', () => start(async (page, app) => {
  const box = region(page, 'Meetings')
  const status = box.getByRole('status')
  const sync = async (name = 'Sync Meetings') => {
    await button(page, name).click()
    await expect(status).toHaveText('2/4 Signing in to Microsoft')
    await expect(button(page, 'Sync Meetings')).toHaveCount(0)
    await expectFit(page)
  }
  await sync()
  await send(app, 'meetings:duo-action-required')
  await expect(status).toHaveText('2/4 Duo approval needed')
  await expect(box).toContainText('Continue below')
  await expectFit(page)
  const choice = page.getByRole('group', { name: 'Choose how to approve in Duo' })
  await choice.getByRole('button', { name: 'Send Duo push' }).click()
  // Nothing says "approve on your phone" before Duo confirmed that it sent the request.
  await expect(status).toHaveText('2/4 Sending the push')
  await expect(box).not.toContainText('Continue below')
  await expect(choice.getByRole('button', { name: 'Make a call' })).toBeDisabled()
  await expectFit(page)
  await send(app, 'meetings:progress', 'DUO push request confirmed by DUO.')
  await expect(status).toHaveText('2/4 Approve on your phone')
  await expect(box).toContainText('Open Duo Mobile now')
  await expect(choice).toHaveCount(0)
  await expectFit(page)
  // The phone may be in another room.
  await send(app, 'meetings:progress', 'Waiting for DUO approval and Microsoft redirect (43s remaining).')
  await expect(status).toHaveText('2/4 Approve on your phone')
  await expect(box).toContainText('Still waiting for approval')
  await expectFit(page)
  await send(app, 'meetings:progress', 'Fetching calendarView events from Microsoft Graph.')
  await expect(status).toHaveText('3/4 Getting the meetings')

  // Stopping it is not a failure.
  await button(page, 'Cancel meeting sync').click()
  await expect(status).toHaveText('Not synced')
  await expect(page.getByRole('alert')).toHaveCount(0)

  await sync()
  await send(app, 'meetings:duo-action-required')
  await choice.getByRole('button', { name: 'Use Duo passcode' }).click()
  const passcode = page.getByRole('group', { name: 'Enter Duo passcode' })
  await expect(passcode.getByRole('button', { name: 'Verify' })).toBeDisabled()
  await passcode.getByRole('textbox', { name: 'Duo passcode' }).fill('12 34-56')
  await passcode.getByRole('button', { name: 'Verify' }).click()
  await expect(status).toHaveText('2/4 Checking the passcode')
  await send(app, 'meetings:progress', 'DUO passcode accepted.')
  await expect(status).toHaveText('2/4 Passcode accepted')
  await expect(passcode).toHaveCount(0)
  expect(await get(app, 'duo')).toEqual([{ action: 'push', passcode: null }, { action: 'passcode', passcode: '123456' }])

  // The sync goes on in another month, and says which month it is about.
  await button(page, 'Previous month').click()
  await expect(page.locator('.tray-month-label')).toHaveText('November 2026')
  await expect(box).toContainText('December')
  await app.evaluate(() => (globalThis as any).fixture.end('Microsoft rejected the saved username or password. Open Settings, Calendar, save the current Microsoft password, then sync again.'))
  const alert = region(page, 'Meeting sync').getByRole('alert')
  await expect(alert).toContainText('December: Microsoft did not accept the saved user name or password.')
  await expect(status).toHaveText('Not synced')
  await expectFit(page)
  await button(page, 'Next month').click()
  await expect(page.locator('.tray-month-label')).toHaveText('December 2026')
  await expect(alert).toHaveCount(0)

  await set(app, { sync: 'Meeting sync timed out. Start a new sync.' })
  await button(page, 'Sync Meetings').click()
  await expect(status).toHaveText('Sync failed')
  await expect(alert).toContainText('took too long')
  await expect(page.getByRole('button', { name: 'Open Settings' })).toHaveCount(0)
  await button(page, 'Close this message').click()
  await expect(alert).toHaveCount(0)

  await set(app, { sync: 'The Microsoft password has expired and must be changed before meetings can sync.' })
  await button(page, 'Sync Meetings').click()
  await expect(alert).toContainText('password has expired')
  await expectFit(page)
  await button(page, 'Open Settings').click()
  await expect(page.getByRole('group', { name: 'Calendar', exact: true })).toBeVisible()
  await expect(page.getByLabel('Microsoft user name', { exact: true })).toBeFocused()
  await page.getByRole('tab', { name: 'Log', exact: true }).click()
  await set(app, { sync: 'ok' })
  await button(page, 'Try again: Sync Meetings').click()
  await expect(status).toHaveText('Synced 15:00')
  await expect(alert).toHaveCount(0)
  await expect(button(page, '4 to report')).toBeVisible()
}, { meetings: MEETINGS, sync: 'wait' }))

test('a busy month: the first eight, the rest on request, and no scroll box of its own', () => start(async page => {
  await button(page, 'Sync Meetings').click()
  await button(page, '16 to report').click()
  await expect(rows(page)).toHaveCount(8)
  await expectFit(page)
  await button(page, 'Show all 16').click()
  await expect(rows(page)).toHaveCount(16)
  // Two meetings of one day stand under one date.
  await expect(page.locator('.lo-day h4').first()).toHaveText('Tue 1 Dec')
  await expect(page.locator('.lo-day').first().locator('.tu-row')).toHaveCount(2)
  await button(page, 'Filter').click()
  const names = page.getByRole('group', { name: 'Meeting names' })
  await expect(names.getByRole('checkbox')).toHaveCount(12)
  await button(page, '4 more names').click()
  await expect(names.getByRole('checkbox')).toHaveCount(16)
  await expectFit(page)
}, {
  meetings: Array.from({ length: 16 }, (_, i) =>
    meeting(`2026-12-${String(1 + (i >> 1)).padStart(2, '0')}`, i % 2 ? '13:00' : '09:00', i % 2 ? '13:30' : '10:00', `${LONG} ${i + 1}`))
}))
