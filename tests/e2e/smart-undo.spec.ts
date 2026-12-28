import { expect, test, type Page } from '@playwright/test'
import { button, days, lastMonth, opener, pickDay, preview, run, smart, type Ctx } from './saving-app'

// The × of Smart Log clears what was written. For a minute it can be taken back.
test.setTimeout(150_000)
const text = (page: Page) => page.getByLabel('Describe work')
const undo = (page: Page) => page.locator('.tray-smart-slot').getByRole('button', { name: 'Undo', exact: true })
const close = (page: Page) => button(page, 'Close Smart Log').click()
async function write(page: Page, sentence: string) {
  if (await opener(page).isVisible()) await opener(page).click()
  await text(page).fill(sentence)
}
/** The page has its own clock from here on. */
async function withClock(page: Page, time?: string) {
  await page.clock.install(time ? { time: new Date(time) } : {})
  await page.reload()
  await page.evaluate(() => { window.confirm = () => true; return window.hrs.setTrayPinned(true) })
  await expect(page.locator('.tray-no-tasks')).toHaveCount(0)
}

test('the × is taken back with the text and the draft as it was, and the report is logged once', async () => run({}, async x => {
  const { page, hours } = x
  await lastMonth(page)
  await pickDay(page, days[0])
  // Nothing was written, so there is nothing to take back.
  await opener(page).click()
  await close(page)
  await expect(opener(page)).toContainText('What did you do?')
  await expect(undo(page)).toHaveCount(0)

  await preview(page, 'Acme 9-10 design call with Ron')
  await smart(page).getByLabel('End', { exact: true }).fill('10:30')
  await smart(page).getByLabel('Draft comment').fill('Design call')
  // Undo takes the place of the ×: a double click is not both of them.
  await button(page, 'Close Smart Log').dblclick()
  await page.waitForTimeout(500)
  await expect(opener(page)).toContainText('Text cleared.')
  await expect(page.locator('body')).not.toContainText('Ron')
  await undo(page).click()
  await expect(text(page)).toHaveValue('Acme 9-10 design call with Ron')
  await expect(text(page)).toBeFocused()
  await expect(smart(page).getByLabel('End', { exact: true })).toHaveValue('10:30')
  await expect(smart(page).getByLabel('Draft comment')).toHaveValue('Design call')
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Report saved')
  expect((await hours())[days[0]]).toEqual(['101 09:00 10:30 Design call'])

  // It is in HRS: closing it now takes nothing away.
  await close(page)
  await expect(opener(page)).toContainText('What did you do?')
  await expect(undo(page)).toHaveCount(0)
}))

test('Undo is also there when Smart Log is opened again, until something new is typed or a minute is over', async () => run({}, async ({ page }) => {
  await withClock(page)
  await write(page, 'Acme 9-10 first')
  await close(page)
  // Opened to look for the text, closed, and opened again.
  await opener(page).click()
  await expect(smart(page)).toContainText('Text cleared.')
  await close(page)
  await opener(page).click()
  await undo(page).click()
  await expect(text(page)).toHaveValue('Acme 9-10 first')
  await expect(text(page)).toBeFocused()
  await expect(undo(page)).toHaveCount(0)

  await close(page)
  await write(page, 'A')
  await expect(undo(page)).toHaveCount(0)
  await text(page).fill('')
  await close(page)
  await expect(opener(page)).toContainText('What did you do?')
  await expect(undo(page)).toHaveCount(0)

  await write(page, 'Acme 9-10 second')
  await close(page)
  await page.clock.runFor(55_000)
  await expect(undo(page)).toBeVisible()
  await page.clock.runFor(6_000)
  await expect(undo(page)).toHaveCount(0)
  await expect(opener(page)).toContainText('What did you do?')
}))

test('a list that had stopped comes back with what was saved, and only the rest is sent', async () => run({}, async x => {
  const { page, hours, set } = x
  await set({ mode: { [days[1]]: 'refuse' } })
  await preview(page, `Acme 9-12 from ${days[0]} to ${days[4]}, regular work`)
  await button(page, 'Log 5 reports').click()
  await expect(page.locator('.sbp-note')).toContainText('Confirmed 1 of 5')
  await close(page)
  await undo(page).click()
  await expect(page.locator('.sbp-tag')).toHaveText(['saved', 'not saved', 'not sent', 'not sent', 'not sent'])
  await set({ mode: {} })
  await button(page, 'Continue with 4 left').click()
  // Closed while HRS is still asked about the days: they are asked for again, from the closed line and from the open field.
  await set({ dayPause: 1500 })
  await close(page)
  await undo(page).click()
  await expect(page.locator('.sbp-row')).toHaveCount(4)
  await close(page)
  await set({ dayPause: 0 })
  await opener(page).click()
  await undo(page).click()
  await button(page, 'Log 4 reports').click()
  await expect(page.locator('.sbp-note')).toHaveText('All 4 reports saved.')
  const saved = await hours()
  for (const date of days) expect(saved[date]).toEqual(['101 09:00 12:00 regular work'])
  await close(page)
  await expect(undo(page)).toHaveCount(0)
}))

test('a day that is chosen after the × is the day of the text that is taken back', async () => run({}, async ({ page }) => {
  await lastMonth(page)
  await pickDay(page, days[0])
  await write(page, 'Acme 9-10 design call')
  await close(page)
  await pickDay(page, days[2])
  await undo(page).click()
  await button(page, 'Preview').click()
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(days[2])
}))

test('the text of one HRS account is never brought back for another one', async () => run({}, async x => {
  const { page, set } = x
  await write(page, 'Acme 9-10 design call')
  await close(page)
  await expect(undo(page)).toBeVisible()
  await set({ session: 'somebody-else' })
  await button(page, 'Next month').click()
  await button(page, 'Previous month').click()
  await expect(undo(page)).toHaveCount(0)
  await expect(opener(page)).toContainText('What did you do?')
}))

test('a text that is taken back after midnight is still the one of the day before', async () => run({}, async x => {
  const { page } = x
  await withClock(page, '2026-12-31T23:59:20')
  await write(page, 'Acme 16-17, call with Ron')
  await expect(smart(page)).toContainText('Without a date: Thu 31 Dec')
  await close(page)
  await page.clock.runFor(50_000)
  // The app looks for a new day once a minute, and when somebody comes back to its window.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.locator('.tray-month-label')).toHaveText('January 2027')
  await undo(page).click()
  await button(page, 'Preview').click()
  await expect(smart(page).getByRole('group', { name: 'Smart Log question' })).toContainText('Is this for Thu 31 Dec 2026 or Fri 1 Jan?')
  expect((await x.get()).posts).toEqual([])
  await smart(page).getByRole('button', { name: 'Thu 31 Dec 2026' }).click()
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2026-12-31')
}))
