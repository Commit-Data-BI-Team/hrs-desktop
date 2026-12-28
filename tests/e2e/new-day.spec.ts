import { expect, test, type Page } from '@playwright/test'
import { button, opener, preview, row, run, smart, type Ctx } from './saving-app'

// Something waits in Log while the day changes. What was written keeps its day; what is written now belongs to today.
test.setTimeout(150_000)
const text = (page: Page) => page.getByLabel('Describe work')
const content = (page: Page) => page.locator('.tray-content')
const chosen = (page: Page) => page.locator('.tray-day-button.is-selected')
const log = (page: Page) => smart(page).getByRole('button', { name: 'Log work', exact: true })
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true })
const ask = (page: Page) => smart(page).getByRole('group', { name: 'Smart Log question' })
const posts = async (x: Ctx) => (await x.get()).posts.map((p: { date: string; rows: string[] }) => `${p.date} ${p.rows.at(-1)}`)

/** The app is opened at this time, written by the clock of the page. */
async function openAt(page: Page, time: string, day: string) {
  await page.clock.install({ time: new Date(time) })
  await page.reload()
  await page.evaluate(() => { window.confirm = () => true; return window.hrs.setTrayPinned(true) })
  await expect(content(page)).toContainText(day, { timeout: 20_000 })
  await expect(page.locator('.tray-no-tasks')).toHaveCount(0)
}
/** Nobody touched the window until then, and it is opened again. */
async function wakeAt({ page, app }: Ctx, time: string) {
  await page.clock.setSystemTime(new Date(time))
  await app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('app:trayOpened') })
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')) })
}
async function write(page: Page, sentence: string) {
  if (await opener(page).isVisible()) await opener(page).click()
  await text(page).fill(sentence)
}
/** The line under the field, the calendar and its day line name the same day. */
async function meansDay(page: Page, day: string) {
  await expect(smart(page)).toContainText(`Without a date: ${day}`)
  await expect(chosen(page)).toHaveAttribute('data-day', new RegExp(`-0?${day.split(' ')[1]}$`))
  await expect(page.locator('.quick-report-day strong')).toHaveText(day)
}
async function logs(x: Ctx, all: string[]) {
  await log(x.page).click()
  await expect.poll(() => posts(x), { timeout: 20_000 }).toEqual(all)
  await expect(smart(x.page)).toContainText('Report saved.', { timeout: 20_000 })
}
const OLD = 'Acme 16-17, call with Ron', NEW = 'Acme 9-10, standup'
const SUNDAY = '2026-12-27 101 16:00 17:00 call with Ron', MONDAY = '2026-12-28 101 09:00 10:00 standup'

test('a sentence typed over last night\'s text belongs to the new day', async () => run({}, async x => {
  const { page } = x
  await openAt(page, '2026-12-27T18:00:00', 'Sun 27 Dec')
  await write(page, OLD)
  await meansDay(page, 'Sun 27 Dec')
  await wakeAt(x, '2026-12-28T08:00:00')
  await write(page, NEW)
  await meansDay(page, 'Mon 28 Dec')
  await preview(page, NEW)
  await expect(field(page, 'Date')).toHaveValue('2026-12-28')
  await logs(x, [MONDAY])
}))

test('last night\'s text closed with the ×: a new one belongs to the new day at once', async () => run({}, async x => {
  const { page } = x
  await openAt(page, '2026-12-27T18:00:00', 'Sun 27 Dec')
  await write(page, OLD)
  await wakeAt(x, '2026-12-28T08:00:00')
  await button(page, 'Close Smart Log').click()
  await write(page, NEW)
  await meansDay(page, 'Mon 28 Dec')
  await preview(page, NEW)
  await logs(x, [MONDAY])
}))

test('last night\'s draft is logged on its day, and the next sentence belongs to the new one', async () => run({}, async x => {
  const { page } = x
  await openAt(page, '2026-12-27T18:00:00', 'Sun 27 Dec')
  await preview(page, OLD)
  await expect(field(page, 'Date')).toHaveValue('2026-12-27')
  await wakeAt(x, '2026-12-28T08:00:00')
  await expect(field(page, 'Date')).toHaveValue('2026-12-27')
  await expect(chosen(page)).toHaveAttribute('data-day', '2026-12-27')
  await logs(x, [SUNDAY])
  await write(page, NEW)
  await meansDay(page, 'Mon 28 Dec')
  await preview(page, NEW)
  await logs(x, [SUNDAY, MONDAY])
}))

test('last night\'s text that is previewed unchanged asks once which day it is for', async () => run({}, async x => {
  const { page } = x
  await openAt(page, '2026-12-27T18:00:00', 'Sun 27 Dec')
  await write(page, OLD)
  await wakeAt(x, '2026-12-28T08:00:00')
  await preview(page, OLD)
  await expect(ask(page)).toContainText('Is this for Sun 27 Dec or Mon 28 Dec?')
  await expect(ask(page).getByRole('button')).toHaveText(['Sun 27 Dec', 'Mon 28 Dec', 'Cancel'])
  expect(await posts(x)).toEqual([])
  await ask(page).getByRole('button', { name: 'Sun 27 Dec' }).click()
  await expect(field(page, 'Date')).toHaveValue('2026-12-27')
  await expect(ask(page)).toHaveCount(0)
  await logs(x, [SUNDAY])
  // It was one answer for one text.
  await write(page, NEW)
  await meansDay(page, 'Mon 28 Dec')

  // The other answer, for a text that says "yesterday" and for one of a day that was chosen by hand.
  await wakeAt(x, '2026-12-28T18:00:00')
  await text(page).fill('yesterday Acme 11-12, notes')
  await wakeAt(x, '2026-12-29T08:00:00')
  await preview(page, 'yesterday Acme 11-12, notes')
  await expect(ask(page)).toContainText('Is this for Sun 27 Dec or Mon 28 Dec?')
  await ask(page).getByRole('button', { name: 'Sun 27 Dec' }).click()
  await expect(field(page, 'Date')).toHaveValue('2026-12-27')
  await button(page, 'Close Smart Log').click()
}))

test('midnight with the window open: what is typed anew is for today, and a sentence that is just being finished is asked about', async () => run({}, async x => {
  const { page } = x
  await openAt(page, '2026-12-27T23:58:00', 'Sun 27 Dec')
  await write(page, OLD)
  await meansDay(page, 'Sun 27 Dec')
  await page.clock.runFor(180_000)
  await meansDay(page, 'Mon 28 Dec')
  await write(page, NEW)
  await preview(page, NEW)
  await expect(field(page, 'Date')).toHaveValue('2026-12-28')
  await button(page, 'Close Smart Log').click()

  await page.clock.setSystemTime(new Date('2026-12-28T23:59:30'))
  await write(page, 'Acme 20-23, release')
  await page.clock.runFor(60_000)
  await text(page).press('End')
  await text(page).pressSequentially(' notes')
  await meansDay(page, 'Tue 29 Dec')
  await smart(page).getByRole('button', { name: 'Preview', exact: true }).click()
  await ask(page).getByRole('button', { name: 'Mon 28 Dec' }).click()
  await expect(field(page, 'Date')).toHaveValue('2026-12-28')
  // Corrected after the answer: it is asked again instead of moving to the new day in silence.
  await text(page).press('End')
  await text(page).pressSequentially(' 2')
  await smart(page).getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(ask(page)).toContainText('Is this for Mon 28 Dec or Tue 29 Dec?')
}))

test('"yesterday" in a change of the list is the day before it was typed, also when it is answered or finished after midnight', async () => run({}, async x => {
  const { page } = x, change = () => smart(page).getByLabel('Change it')
  await openAt(page, '2026-12-27T23:50:00', 'Sun 27 Dec')
  await preview(page, 'Acme 9-10 standup, Globex 11-12 report')
  await change().fill('add yesterday 13-14')
  await change().press('Enter')
  await expect(ask(page)).toContainText('Which customer is the new row for?')
  await wakeAt(x, '2026-12-28T08:00:00')
  await ask(page).getByRole('button', { name: 'Acme Labs' }).click()
  await expect(smart(page)).toContainText('Sat 26 Dec')
  await page.clock.setSystemTime(new Date('2026-12-28T23:59:30'))
  await change().fill('add yesterday Globex 17')
  await page.clock.runFor(60_000)
  await change().press('End')
  await change().pressSequentially('-18')
  await change().press('Enter')
  await smart(page).getByRole('button', { name: /^Log 4/ }).click()
  await expect(smart(page)).toContainText('All 4 reports saved.', { timeout: 20_000 })
  const held = Object.fromEntries((await x.get()).posts.map((p: { date: string; rows: string[] }) => [p.date, p.rows.map(row => row.slice(0, 15))]))
  expect(held).toEqual({ '2026-12-26': ['101 13:00 14:00'], '2026-12-27': ['101 09:00 10:00', '103 11:00 12:00', '103 17:00 18:00'] })
}))

test('a night over the turn of the year takes the calendar to January, and the old draft stays in December', async () => run({}, async x => {
  const { page } = x
  await openAt(page, '2026-12-31T18:00:00', 'Thu 31 Dec')
  await preview(page, OLD)
  await expect(field(page, 'Date')).toHaveValue('2026-12-31')
  await wakeAt(x, '2027-01-01T09:00:00')
  await expect(page.locator('.tray-month-label')).toHaveText('January 2027')
  await expect(field(page, 'Date')).toHaveValue('2026-12-31')
  await logs(x, ['2026-12-31 101 16:00 17:00 call with Ron'])
  await write(page, NEW)
  await meansDay(page, 'Fri 1 Jan')
  await expect(page.locator('.tray-month-label')).toHaveText('January 2027')
  await preview(page, NEW)
  await expect(field(page, 'Date')).toHaveValue('2027-01-01')
}))

test('an open day and a deletion in it keep their day over midnight, also at the turn of the year, and then the calendar goes on', async () => run({ noTimes: true }, async x => {
  const { page, app } = x, window_ = page.getByRole('dialog'), touch = () => page.keyboard.press('Shift')
  const inHrs = (date: string) => app.evaluate(async (_e, date) => (await (globalThis as any).fixture.read(date)).map((r: any) => r.comment), date)
  const shows = (times: string[]) => expect(window_.locator('.re-where .tu-end')).toHaveText(times)
  const three = [row(101, '09:00', '10:00', 'one'), row(102, '10:00', '11:00', 'two'), row(103, '11:00', '12:00', 'three')]
  await x.web('2026-12-28', three)
  await x.web('2026-12-31', three)
  await x.web('2027-01-01', [])
  await openAt(page, '2026-12-28T23:58:00', 'Mon 28 Dec')
  for (const [day, date, night, next, month] of [
    ['Mon 28 Dec', '2026-12-28', '2026-12-29T00:01:00', 'Tue 29 Dec', 'December 2026'],
    ['Thu 31 Dec', '2026-12-31', '2027-01-01T00:01:00', 'Fri 1 Jan', 'January 2027']]) {
    await wakeAt(x, date + 'T23:58:00')
    await expect(page.locator('.quick-report-day strong')).toHaveText(day)
    await button(page, 'Edit reports').click()
    await shows(['09:00–10:00', '10:00–11:00', '11:00–12:00'])
    // The day changes while HRS still works on the deletion.
    await x.set({ pause: 1200 })
    await window_.getByRole('button', { name: 'Delete', exact: true }).nth(1).click()
    await wakeAt(x, night)
    await touch()
    await expect.poll(() => inHrs(date), { timeout: 20_000 }).toEqual(['one', 'three'])
    await shows(['09:00–10:00', '11:00–12:00'])
    await x.set({ pause: 0 })
    await touch()
    await window_.getByRole('button', { name: 'Delete', exact: true }).first().click()
    await expect.poll(() => inHrs(date), { timeout: 20_000 }).toEqual(['three'])
    await shows(['11:00–12:00'])
    await expect(window_).toContainText(day)
    await page.keyboard.press('Escape')
    await expect(page.locator('.quick-report-day strong')).toHaveText(next)
    await expect(page.locator('.tray-month-label')).toHaveText(month)
    await expect(page.locator('.quick-report-day')).toContainText('No reports')
  }
}))

test('a manual report of 31 December is logged on its day, and the calendar goes on to January', async () => run({}, async x => {
  const { page } = x
  await openAt(page, '2026-12-31T18:00:00', 'Thu 31 Dec')
  await button(page, 'Manual report').click()
  await page.getByRole('textbox', { name: 'Project', exact: true }).click()
  await page.getByRole('option', { name: /Core platform/ }).first().click()
  await field(page, 'Comment').fill('closing the year')
  await wakeAt(x, '2027-01-01T09:00:00')
  await expect(field(page, 'Report date')).toHaveValue('2026-12-31')
  await expect(page.locator('.tray-month-label')).toHaveText('December 2026')
  await button(page, 'Log work').click()
  await expect.poll(() => posts(x), { timeout: 20_000 }).toEqual(['2026-12-31 102 09:00 18:00 closing the year'])
  await expect(field(page, 'Report date')).toHaveValue('2027-01-01')
  await expect(page.locator('.tray-month-label')).toHaveText('January 2027')
  await expect(page.locator('.quick-report-day')).toContainText(/Fri 1 Jan ?(No|1) report/)
  await field(page, 'Comment').fill('next one')
  await page.waitForTimeout(1500)
  await expect(field(page, 'Report date')).toHaveValue('2027-01-01')
  await expect(page.locator('.tray-month-label')).toHaveText('January 2027')
}))

test('a day chosen by hand counts after midnight, and before it only while the window is in use', async () => run({}, async x => {
  const { page } = x, pick = (date: string) => page.locator(`.tray-day-button[data-day="${date}"]`).click()
  await openAt(page, '2026-12-28T23:50:00', 'Mon 28 Dec')
  await pick('2026-12-24')
  await write(page, OLD)
  await meansDay(page, 'Thu 24 Dec')
  await page.clock.runFor(900_000)
  await write(page, NEW)
  await meansDay(page, 'Thu 24 Dec')
  // A night later that choice is over.
  await wakeAt(x, '2026-12-29T08:00:00')
  await write(page, OLD)
  await meansDay(page, 'Tue 29 Dec')
  await wakeAt(x, '2026-12-30T08:00:00')
  // The old text is for the day that is chosen now, so there is nothing to ask.
  await button(page, 'Whole month').click()
  await pick('2026-12-22')
  await meansDay(page, 'Tue 22 Dec')
  await preview(page, OLD)
  await expect(field(page, 'Date')).toHaveValue('2026-12-22')
  await logs(x, ['2026-12-22 101 16:00 17:00 call with Ron'])
  await write(page, NEW)
  await meansDay(page, 'Tue 22 Dec')
}))

test('a day chosen by hand does not hide that "yesterday" was typed before midnight', async () => run({}, async x => {
  const { page } = x, go = () => smart(page).getByRole('button', { name: 'Preview', exact: true }).click()
  await openAt(page, '2026-12-27T23:55:00', 'Sun 27 Dec')
  await page.locator('.tray-day-button[data-day="2026-12-24"]').click()
  await write(page, 'yesterday Acme 3-4 hours, standup')
  await meansDay(page, 'Thu 24 Dec')
  await page.clock.runFor(480_000)
  await go()
  await expect(ask(page)).toContainText('Is this for Sat 26 Dec or Sun 27 Dec?')
  await ask(page).getByRole('button', { name: 'Sun 27 Dec' }).click()
  await expect(smart(page)).toContainText('"3-4 hours" is not one length.')
  // It was one answer for this text.
  await go()
  await expect(smart(page)).toContainText('"3-4 hours" is not one length.')
  await expect(ask(page)).toHaveCount(0)
  // What is typed after midnight is not asked about.
  await write(page, 'yesterday Acme 11-12, notes')
  await meansDay(page, 'Thu 24 Dec')
  await go()
  await expect(field(page, 'Date')).toHaveValue('2026-12-27')
}))

test('a manual report keeps its date over the night, and the next one has the new date', async () => run({}, async x => {
  const { page } = x, date = () => field(page, 'Report date')
  await openAt(page, '2026-12-27T18:00:00', 'Sun 27 Dec')
  await button(page, 'Manual report').click()
  await page.getByRole('textbox', { name: 'Project', exact: true }).click()
  await page.getByRole('option', { name: /Core platform/ }).first().click()
  await field(page, 'Start').fill('16:00')
  await field(page, 'End').fill('17:00')
  await field(page, 'Comment').fill('call with Ron')
  await wakeAt(x, '2026-12-28T08:00:00')
  await expect(date()).toHaveValue('2026-12-27')
  await button(page, 'Log work').click()
  await expect.poll(() => posts(x), { timeout: 20_000 }).toEqual(['2026-12-27 102 16:00 17:00 call with Ron'])
  await expect(date()).toHaveValue('2026-12-28')

  // Written, and closed for the night: it is offered with its own date and does not hold the calendar back.
  await field(page, 'Comment').fill('minutes of the call')
  await button(page, 'Manual report').click()
  await wakeAt(x, '2026-12-29T08:00:00')
  await expect(page.locator('.log-messages')).toContainText('Unsent draft recovered')
  await expect(page.locator('.log-messages')).toContainText('28 Dec')
  await write(page, NEW)
  await meansDay(page, 'Tue 29 Dec')
  await button(page, 'Restore draft').click()
  await expect(date()).toHaveValue('2026-12-28')
  await expect(field(page, 'Comment')).toHaveValue('minutes of the call')
  await button(page, 'Log work').click()
  await expect.poll(() => posts(x), { timeout: 20_000 }).toEqual(['2026-12-27 102 16:00 17:00 call with Ron', '2026-12-28 102 16:00 17:00 minutes of the call'])
  await expect(date()).toHaveValue('2026-12-29')
}))
