import { expect, test, type Page } from '@playwright/test'
import { button, days, lastMonth, pickDay, preview, row, run, smart, type Ctx } from './saving-app'

// Hours can always be reported, changed and deleted. When HRS gives no answer, the day is looked up by itself: nobody has to
// press anything, no day is locked, and what HRS took stands on the screen at once.
test.setTimeout(150_000)
const date = days[1]
const dialog = (page: Page) => page.getByRole('dialog')
const says = (page: Page) => dialog(page).getByRole('status')
const press = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true }).first().click()
const alert = (page: Page) => smart(page).getByRole('alert')
/** What Supabase got for this day. */
const copies = async (get: Ctx['get']) => (await get()).sync.filter((s: { start: string }) => s.start === date).map((s: { rows: unknown[] }) => s.rows.length)
const logWork = (page: Page) => smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
const log = async (page: Page, text: string) => { await preview(page, text); await logWork(page) }
const edit = async (page: Page, comment: string) => {
  await press(page, 'Edit')
  await dialog(page).getByLabel('Comment', { exact: true }).fill(comment)
  await press(page, 'Save')
}

test('a report without an answer is looked up by itself: HRS has it, or it can be logged now', async () => run({ mode: { [date]: 'unclear' } }, async ({ page, get, set, hours }) => {
  await lastMonth(page)
  await pickDay(page, date)
  await log(page, 'Acme 9-12, prepared the plan')
  await expect(smart(page)).toContainText('Report saved.')
  await expect(alert(page)).toHaveCount(0)
  await expect.poll(async () => (await copies(get)).at(-1)).toBe(1)
  await set({ mode: { [date]: 'lost' } })
  await log(page, 'Acme 13-14, follow up')
  await expect(alert(page)).toHaveText('HRS did not save this report. You can log it now.')
  await set({ mode: {} })
  await logWork(page)
  await expect(smart(page)).toContainText('Report saved.')
  expect((await hours())[date]).toHaveLength(2)
  expect((await get()).posts).toHaveLength(3)
  await expect.poll(async () => (await copies(get)).at(-1)).toBe(2)
}))

test('while HRS does not answer at all the screen says so, and it goes on by itself when HRS is back', async () => run({ mode: { [date]: 'away' } }, async ({ page, set, hours }) => {
  await lastMonth(page)
  await pickDay(page, date)
  await log(page, 'Acme 9-12, prepared the plan')
  await expect(alert(page)).toContainText(/^HRS did not answer, so it is not clear yet whether this report of .* was saved\. This is checked by itself\.$/)
  await page.waitForTimeout(1500)
  await expect(alert(page)).toContainText('This is checked by itself.')
  await set({ dayAway: false, mode: {} })
  await expect(alert(page)).toHaveText('HRS did not save this report. You can log it now.', { timeout: 20_000 })
  await logWork(page)
  await expect(smart(page)).toContainText('Report saved.')
  expect((await hours())[date]).toHaveLength(1)
}))

test('a deletion and a change without an answer end by themselves too, and the day is never locked', async () => run({
  held: { [date]: [row(101, '09:00', '12:00', 'Planning'), row(102, '13:00', '15:00', 'Triage')] }
}, async ({ page, get, set, hours }) => {
  await lastMonth(page)
  await pickDay(page, date)
  await button(page, 'Edit reports').click()
  await set({ mode: { [date]: 'lost' } })
  await press(page, 'Delete')
  await expect(says(page)).toHaveText('HRS did not delete this. Try again.')
  await edit(page, 'Planning the week')
  await expect(says(page)).toHaveText('HRS did not save this change. Try again.')
  expect((await hours())[date]).toEqual(['101 09:00 12:00 Planning', '102 13:00 15:00 Triage'])
  await set({ mode: { [date]: 'unclear' } })
  await edit(page, 'Planning the week')
  await expect(says(page)).toHaveText('Report saved.')
  await expect(dialog(page)).toContainText('Planning the week')
  await press(page, 'Delete')
  await expect(says(page)).toContainText('Deleted from HRS and Supabase')
  await expect(dialog(page)).not.toContainText('Planning the week')
  await set({ mode: {} })
  await press(page, 'Delete')
  await expect(says(page)).toContainText('Deleted from HRS and Supabase')
  expect((await hours())[date]).toEqual([])
  expect((await get()).posts).toHaveLength(5)
  await expect(page.getByText(/locked|Check day/)).toHaveCount(0)
}))

test('once the second try went through, nothing says any more that HRS did not delete the report', async () => run({
  held: { [date]: [row(101, '09:00', '12:00', 'Planning'), row(102, '13:00', '15:00', 'Triage')] }
}, async ({ page, set, hours }) => {
  await lastMonth(page)
  await pickDay(page, date)
  await button(page, 'Edit reports').click()
  await set({ mode: { [date]: 'lost' } })
  await press(page, 'Delete')
  await expect(says(page)).toHaveText('HRS did not delete this. Try again.')
  await expect(page.locator('.log-messages')).toContainText('HRS did not delete this. Try again.')
  await set({ mode: {}, pause: 800 })
  await press(page, 'Delete')
  // Already while HRS is being asked again.
  await expect(page.getByText(/HRS did not delete this/)).toHaveCount(0, { timeout: 700 })
  await expect(says(page)).toHaveText('Deleted from HRS and Supabase, and from Jira where it was linked.')
  await expect(page.getByText(/HRS did not delete this/)).toHaveCount(0)
  await expect(dialog(page).getByRole('alert')).toHaveCount(0)
  expect((await hours())[date]).toEqual(['102 13:00 15:00 Triage'])
  await dialog(page).press('Escape')
  await expect(page.locator('.log-messages')).toHaveCount(0)
}))

test('the day shows at once what was saved, changed and deleted, also while HRS still answers the month as it was', async () => run({ noTimes: true }, async ({ page, set }) => {
  await lastMonth(page)
  await pickDay(page, date)
  await set({ monthBehind: true })
  await log(page, 'Acme 9-12, prepared the plan')
  await expect(smart(page)).toContainText('Report saved.')
  await button(page, 'Edit reports').click({ timeout: 4000 })
  await expect(dialog(page)).toContainText('prepared the plan')
  await expect(dialog(page)).toContainText('09:00–12:00')
  await press(page, 'Edit')
  await dialog(page).getByLabel('End', { exact: true }).fill('14:00')
  await press(page, 'Save')
  await expect(says(page)).toContainText('Report saved.')
  await expect(dialog(page)).toContainText('09:00–14:00', { timeout: 4000 })
  await press(page, 'Delete')
  await expect(says(page)).toContainText('Deleted from HRS')
  await expect(dialog(page)).toContainText('No reports for this day.', { timeout: 4000 })
}))
