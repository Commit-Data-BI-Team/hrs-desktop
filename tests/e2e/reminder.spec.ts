import { test, expect, type Page } from '@playwright/test'
import { _electron as electron } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { dueReminder, type ReminderFacts } from '../../src/reminder'

// The reminder about missing hours came two to five times at once, came on holidays, opened nothing, and never came while HRS
// had ended the sign-in.
const due = (now: string, facts: Partial<ReminderFacts> = {}) => dueReminder({
  now: new Date(now), start: 9, midday: 13, end: 18, idleAfter: 30, idle: 60, weekend: [5, 6], holidays: [],
  last: { idle: null, midday: null, end: null }, signedOut: false, ...facts
})

test('which reminder is due: each once a day, none on a day off, and none before the holidays are known', () => {
  // Wed 23 Dec 2026
  expect(['08:59', '09:00', '12:59', '13:00', '17:59', '18:00', '23:59'].map(time => due(`2026-12-23T${time}:00`)))
    .toEqual([null, 'idle', 'idle', 'midday', 'midday', 'end', 'end'])
  expect(due('2026-12-23T10:00:00', { idle: 29 })).toBeNull()
  expect(due('2026-12-23T14:00:00', { idle: 0 })).toBe('midday')
  expect(due('2026-12-23T14:00:00', { last: { idle: null, midday: '2026-12-23', end: null } })).toBeNull()
  expect(due('2026-12-23T18:10:00', { last: { idle: null, midday: '2026-12-23', end: '2026-12-22' } })).toBe('end')
  expect(due('2026-12-25T18:10:00')).toBeNull()
  expect(due('2026-12-27T18:10:00')).toBe('end')
  expect(due('2026-12-27T18:10:00', { weekend: [0, 6] })).toBeNull()

  const pesach = [{ date: '2027-04-21', yomTov: false }, { date: '2027-04-22', yomTov: true }]
  expect(due('2027-04-22T18:10:00', { holidays: pesach })).toBeNull()
  expect(due('2027-04-21T18:10:00', { holidays: pesach })).toBe('end')
  expect(due('2027-04-22T18:10:00', { holidays: undefined })).toBeNull()
  expect(due('2027-04-22T18:10:00', { holidays: null })).toBe('end')

  // HRS ends the sign-in every night: only the two hours of the day call somebody to sign in.
  expect(['10:00', '13:00', '18:00'].map(time => due(`2026-12-23T${time}:00`, { signedOut: true }))).toEqual([null, 'midday', 'end'])
  expect(due('2027-04-22T18:10:00', { signedOut: true, holidays: pesach })).toBeNull()
})

type World = {
  now: string
  signedIn?: boolean
  reminder?: boolean
  /** A saved user name and password, with which the app signs in by itself. */
  savedLogin?: boolean
  /** Days on which nobody works, and how long the list of them takes. */
  holidays?: string[]
  holidaysTake?: number
}
type Desk = {
  page: Page
  visible: () => Promise<boolean>
  /** What the system was asked to show. Nothing is really shown. */
  shown: () => Promise<string[]>
  press: () => Promise<void>
  hide: () => Promise<void>
  /** HRS ends the sign-in. */
  end: () => Promise<void>
  /** How often a request went to the phone. */
  phone: () => Promise<number>
  /** The clock of the window goes on to this time, and the check of the next minute runs. */
  until: (time: string) => Promise<void>
}

async function desk(world: World, verify: (desk: Desk) => Promise<void>) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-reminder-'))
  await fs.writeFile(path.join(dir, 'hrs-preferences.json'), JSON.stringify({ hrsCredentialFlowMigrationVersion: 1, preferences: { reminderEnabled: world.reminder !== false, autoLoginEnabled: Boolean(world.savedLogin) } }))
  const app = await electron.launch({ args: ['.', '--user-data-dir=' + dir], env: { ...process.env, HRS_E2E: '1', E2E_USE_FILE: '1' } })
  try {
    const page = await app.firstWindow()
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible({ timeout: 30_000 })
    await app.evaluate(({ ipcMain, Notification }, world) => {
      const state = { list: [] as Electron.Notification[], signedIn: world.signedIn !== false, phone: 0 }
      Object.assign(globalThis, { reminders: state })
      // The system answers a little later.
      Notification.prototype.show = function (this: Electron.Notification) { state.list.push(this); setTimeout(() => this.emit('show'), 80) }
      const mock = (name: string, answer: (...args: any[]) => unknown) => { ipcMain.removeHandler(name); ipcMain.handle(name, (_event, ...args) => answer(...args)) }
      const signedIn = () => { if (!state.signedIn) throw Error('AUTH_REQUIRED') }
      mock('hrs:checkSession', () => state.signedIn)
      mock('hrs:getCredentials', () => ({ username: world.savedLogin ? 'dana@example.invalid' : null, hasPassword: Boolean(world.savedLogin), passwordTemporary: false }))
      mock('hrs:autoLogin', () => { state.phone++; return (state.signedIn = true) })
      mock('hrs:getWorkLogs', () => { signedIn(); return [{ taskId: 101, taskName: 'Design sync', customerName: 'Acme Labs', projectName: 'Website revamp', projectInstance: 'Website revamp', reporting_mode: 'FROM_TO', isActiveTask: true }] })
      mock('hrs:getReports', async (from: string, to: string) => {
        signedIn()
        await new Promise(done => setTimeout(done, 30))
        const days = []
        for (let day = new Date(from + 'T12:00:00Z'); day.toISOString().slice(0, 10) <= to; day.setUTCDate(day.getUTCDate() + 1)) {
          days.push({ date: day.toISOString().slice(0, 10), minWorkLog: 9, isHoliday: false, reports: [] })
        }
        return { days, weekend: 'Fri-Sat', closed_date: from, totalHoursNeeded: 180 }
      })
      mock('holidays:getIsraeli', async (month: string) => {
        await new Promise(done => setTimeout(done, world.holidaysTake ?? 0))
        return (world.holidays ?? []).filter(date => date.startsWith(month)).map(date => ({ date, name: 'חג', nameEnglish: 'Holiday', category: 'major', yomTov: true }))
      })
    }, world)
    await page.clock.install({ time: new Date(world.now) })
    await page.reload()
    await expect(world.signedIn === false ? page.getByRole('button', { name: 'Sign in to HRS' }) : page.locator('.tray-day-button').first()).toBeVisible({ timeout: 20_000 })
    const tray = await app.browserWindow(page)
    const seen = (hidden: boolean) => page.evaluate(hidden => {
      for (const [name, value] of [['hidden', hidden], ['visibilityState', hidden ? 'hidden' : 'visible']] as const) Object.defineProperty(document, name, { configurable: true, value })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
    await verify({
      page,
      visible: () => tray.evaluate(window => window.isVisible()),
      shown: () => app.evaluate(() => (globalThis as any).reminders.list.map((one: Electron.Notification) => `${one.title}: ${one.body}`)),
      press: async () => {
        await app.evaluate(() => { (globalThis as any).reminders.list.at(-1).emit('click') })
        await seen(false)
      },
      hide: async () => { await tray.evaluate(window => window.hide()); await seen(true) },
      end: () => app.evaluate(() => { (globalThis as any).reminders.signedIn = false }),
      phone: () => app.evaluate(() => (globalThis as any).reminders.phone as number),
      until: async time => {
        await page.clock.setSystemTime(new Date(time))
        await page.clock.runFor(61_000)
        await page.waitForTimeout(1_000)
      }
    })
  } finally {
    await app.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
}

const chosenDay = (page: Page) => page.locator('.tray-day-button.is-selected').getAttribute('data-day')

test('a start in the afternoon and the end of the day bring one reminder each, and a press on it opens Log on today', async () => {
  await desk({ now: '2026-12-23T14:00:00' }, async ({ page, visible, shown, press, hide, until }) => {
    await page.waitForTimeout(2_000)
    expect(await shown()).toEqual(['Mid-day reminder: Missing 9:00 today.'])
    await page.getByRole('button', { name: 'Previous month' }).click()
    await page.getByRole('button', { name: 'Next month' }).click()
    await until('2026-12-23T18:00:05')
    await until('2026-12-23T18:02:00')
    expect(await shown()).toEqual(['Mid-day reminder: Missing 9:00 today.', 'End of day reminder: Missing 9:00 today.'])

    // Another day was looked at. The reminder speaks of today.
    await page.locator('.tray-day-button[data-day="2026-12-21"]').click()
    await page.getByRole('tab', { name: 'Settings', exact: true }).click()
    await hide()
    expect(await visible()).toBe(false)
    await press()
    await expect(page.getByRole('tab', { name: 'Log', exact: true })).toHaveAttribute('aria-selected', 'true')
    expect(await visible()).toBe(true)
    expect(await chosenDay(page)).toBe('2026-12-23')

    // A report that was begun for another day keeps its day.
    await page.locator('.tray-day-button[data-day="2026-12-21"]').click()
    await page.getByRole('button', { name: 'Manual report', exact: true }).click()
    await page.getByLabel('Comment', { exact: true }).fill('Prepared the plan')
    await page.getByRole('tab', { name: 'Settings', exact: true }).click()
    await hide()
    await press()
    await expect(page.getByLabel('Comment', { exact: true })).toHaveValue('Prepared the plan')
    expect(await chosenDay(page)).toBe('2026-12-21')
  })
})

test('no reminder on a holiday, also when its list comes late or another month is on the screen', async () => {
  await desk({ now: '2027-04-22T14:00:00', holidays: ['2027-04-22'], holidaysTake: 1_200 }, async ({ page, shown, until }) => {
    await page.waitForTimeout(2_500)
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Previous month' }).click()
    await page.waitForTimeout(2_000)
    await until('2027-04-22T18:00:05')
    expect(await shown()).toEqual([])
  })
})

test('while HRS has ended the sign-in, one notification at the hour of the reminder says so', async () => {
  const asked = 'Sign in to HRS: You are signed out, so your hours of today cannot be checked.'
  await desk({ now: '2026-12-23T12:50:00', signedIn: false }, async ({ page, visible, shown, press, hide, until }) => {
    await page.waitForTimeout(1_000)
    expect(await shown()).toEqual([])
    await until('2026-12-23T13:00:05')
    await until('2026-12-23T13:02:00')
    expect(await shown()).toEqual([asked])
    await hide()
    await press()
    expect(await visible()).toBe(true)
  })
  await desk({ now: '2027-04-22T18:10:00', signedIn: false, holidays: ['2027-04-22'], holidaysTake: 600 }, async ({ page, shown }) => {
    await page.waitForTimeout(2_000)
    expect(await shown()).toEqual([])
  })
  await desk({ now: '2026-12-23T18:10:00', signedIn: false, reminder: false }, async ({ page, shown }) => {
    await page.waitForTimeout(1_500)
    expect(await shown()).toEqual([])
  })
})

test('the sign-in ends while the window is closed: the reminder says so, and only opening it asks the phone', async () => {
  await desk({ now: '2026-12-23T17:50:00', savedLogin: true }, async ({ page, shown, press, hide, end, phone, until }) => {
    await expect.poll(shown).toEqual(['Mid-day reminder: Missing 9:00 today.'])
    // Another month is on the screen. It is not read again every minute, so nobody else notices the end.
    await page.getByRole('button', { name: 'Previous month' }).click()
    await expect(page.locator('.tray-day-button[data-day="2026-11-10"]')).toBeVisible()
    await page.waitForTimeout(1_000)
    await hide()
    await end()
    await until('2026-12-23T18:00:05')
    await until('2026-12-23T18:02:00')
    expect((await shown()).slice(1)).toEqual(['Sign in to HRS: You are signed out, so your hours of today cannot be checked.'])
    expect(await phone()).toBe(0)
    await press()
    await expect(page.locator('.tray-day-button').first()).toBeVisible({ timeout: 20_000 })
    expect(await phone()).toBe(1)
  })
})
