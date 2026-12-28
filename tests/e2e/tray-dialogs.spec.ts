import { test, expect, type Page } from '@playwright/test'
import { niceDate } from '../../src/niceDates'
import { button, chooseTask, days, lastMonth, pickDay, row, run, smart } from './saving-app'

// The dialogs of the tray and the page after a crash: what is missing is told at its own field, in words, and nothing is
// sent before it is there. What the dialogs save is tested with the saving itself.
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })
const field = (page: Page, name: string) => page.getByRole('dialog').getByRole('textbox', { name, exact: true })
/** The words that belong to this field, also for somebody who does not see the window. */
const told = async (page: Page, name: string) => {
  await expect(field(page, name)).toHaveAttribute('aria-invalid', 'true')
  return field(page, name).evaluate(input =>
    (input.getAttribute('aria-describedby') ?? '').split(' ').map(id => document.getElementById(id)?.textContent ?? '').join(' ').trim())
}

test('a new task says at its fields what is missing, and a long or Hebrew name stays inside the window', async () => run({ shared: [{}] }, async ({ page }) => {
  await button(page, 'Manual report').click()
  await page.locator('.quicklog-recent-shortcut').filter({ hasText: 'Acme Labs' }).click()
  await expect(page.locator('#manual-task')).toHaveValue(/\S/)
  await page.locator('#manual-task').fill('')
  await page.getByRole('option', { name: /Add (a )?task/i }).click()
  const add = dialog(page, 'Add task')
  await expect(field(page, 'Task name')).toBeFocused()
  await add.getByRole('button', { name: 'Add task', exact: true }).click()
  expect(await told(page, 'Task name')).toBe('Enter a name.')
  expect(await told(page, 'Task in HRS')).toBe('Choose the task in HRS.')

  await field(page, 'Task name').fill('בדיקת מסכי הדוחות של הלקוח לפני ההשקה '.repeat(4))
  await expect(add.getByText('Enter a name.')).toHaveCount(0)
  await field(page, 'Task in HRS').click()
  await page.getByRole('option', { name: /Design sync/ }).click()
  await expect(add.getByText('Choose the task in HRS.')).toHaveCount(0)
  const box = await add.boundingBox(), width = await page.evaluate(() => window.innerWidth)
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width).toBeLessThanOrEqual(width)
  expect(await add.evaluate(element => [...element.querySelectorAll('*')].filter(child => child.scrollWidth > child.clientWidth + 1 && getComputedStyle(child).overflowX === 'auto').length)).toBe(0)
  await page.keyboard.press('Escape')
  await expect(add).toBeHidden()
}))

test('a meeting is not logged before its customer is chosen, and the field says so', async () => run({ meetings: [
  { subject: 'Weekly status', startTime: `${days[0]} 10:00:00`, endTime: `${days[0]} 11:00:00`, participants: 'Example, Dana; נועה הדגמה', attendeeEmails: ['guest@example.invalid'], attendanceEmails: [], attendanceCount: null }
] }, async ({ page, hours }) => {
  await lastMonth(page)
  await button(page, 'Sync Meetings').click()
  await button(page, '1 to report').click()
  await button(page, /^Log Weekly status/).first().click()
  const meeting = dialog(page, 'Log meeting'), log = meeting.getByRole('button', { name: 'Log meeting', exact: true })
  // A comma inside a name does not make two people of one.
  await expect(meeting).toContainText('With Example, Dana; נועה הדגמה')
  await field(page, 'Use this customer for').click()
  expect((await page.getByRole('option').allTextContents()).slice(-3)).toEqual(['Meetings with Example, Dana', 'Meetings with נועה הדגמה', 'Somebody else'])
  await page.keyboard.press('Escape')
  await expect(field(page, 'Task')).toBeDisabled()
  await log.click()
  expect(await told(page, 'Customer')).toBe('Choose a customer.')
  await field(page, 'Project').click()
  await page.getByRole('option', { name: /Website revamp/ }).click()
  await expect(field(page, 'Customer')).toHaveValue('Acme Labs')
  await expect(meeting.getByText('Choose a customer.')).toHaveCount(0)
  // This customer has one task, so it is chosen already.
  await expect(field(page, 'Task')).toHaveValue('Design sync')
  await meeting.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(meeting).toBeHidden()
  expect((await hours())[days[0]] ?? []).toEqual([])

  // Somebody who is not in the list is typed as an address, and the next meeting with this address knows its customer.
  await button(page, /^Log Weekly status/).first().click()
  await field(page, 'Project').click()
  await page.getByRole('option', { name: /Website revamp/ }).click()
  await field(page, 'Use this customer for').click()
  await page.getByRole('option', { name: 'Somebody else' }).click()
  await field(page, 'Address or domain').fill('Lee@example.invalid')
  await log.click()
  await expect(meeting).toBeHidden()
  await expect.poll(async () => (await page.evaluate(() => window.hrs.getPreferences())).meetingClientMappings).toEqual({ 'email:lee@example.invalid': 'Acme Labs' })
}))

const first = row(101, '09:00', '10:00', 'שוטף'), later = { ...first, from: '14:00', to: '15:00' }, call = row(102, '11:00', '12:00', 'call')
test('the day says when each report was, and deletes only what it says', async () => run({ noTimes: true, held: { [days[0]]: [first, call, later] } }, async ({ page, get, web, hours }) => {
  const date = days[0], name = niceDate(date), window_ = page.getByRole('dialog')
  await lastMonth(page)
  await pickDay(page, date)
  await button(page, 'Edit reports').click()
  const times = window_.locator('.re-where .tu-end')
  await expect(times).toHaveText(['09:00–10:00', '11:00–12:00', '14:00–15:00'])
  expect((await get()).details).toEqual([date])
  // The first and the third report have the same words, so each button and the question say which one it is about.
  const told = await window_.getByRole('button', { name: 'Delete', exact: true }).evaluateAll(list => list.map(one =>
    one.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)!.textContent).join(' ')))
  expect(new Set(told).size).toBe(3)
  await page.evaluate(() => { window.confirm = text => { Object.assign(window, { asked: text }); return false } })
  await window_.getByRole('button', { name: 'Delete', exact: true }).nth(2).click()
  expect(await page.evaluate(() => (window as any).asked)).toMatch(/ is deleted, too\.\n\n\u2068\S.*\u2069 · \u206814:00–15:00\u2069$/)
  await page.evaluate(() => { window.confirm = () => true })
  // Only the time changes, so for the list without times the day looks the same as before.
  await window_.getByRole('button', { name: 'Edit', exact: true }).first().click()
  // What was typed is not lost by a click beside the dialog, or with another report that is deleted meanwhile.
  await field(page, 'Comment').fill('Prepared for a while')
  await page.mouse.click(4, 4)
  await expect(field(page, 'Comment')).toHaveValue('Prepared for a while')
  for (const one of await window_.getByRole('button', { name: 'Delete', exact: true }).all()) await expect(one).toBeDisabled()
  await field(page, 'Comment').fill(first.comment)
  await field(page, 'Start').fill('16:00')
  await field(page, 'End').fill('17:00')
  await window_.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(times).toHaveText(['14:00–15:00', '11:00–12:00', '16:00–17:00'])
  // Somebody moves the report on the website while the dialog is open: what is deleted is what was shown, or nothing.
  await web(date, [{ ...first, from: '08:00', to: '09:00' }, call, { ...first, from: '16:00', to: '17:00' }])
  await window_.getByRole('button', { name: 'Delete', exact: true }).first().click()
  await expect(window_.getByRole('status')).toHaveText(`${name}: This day changed in HRS. Nothing was deleted. Look at it again and repeat the step.`)
  await expect(times).toHaveText(['08:00–09:00', '11:00–12:00', '16:00–17:00'])
  expect((await hours())[date]).toHaveLength(3)
  await window_.getByRole('button', { name: 'Delete', exact: true }).first().click()
  await expect(times).toHaveText(['11:00–12:00', '16:00–17:00'])
  expect((await hours())[date]).toEqual(['102 11:00 12:00 call', '101 16:00 17:00 שוטף'])
}))

test('Edit on a day of last month that changed elsewhere says so, shows the day as it is, and the next Edit opens it', async () => run({ noTimes: true, held: { [days[0]]: [first, call] } }, async ({ page, get, web, hours }) => {
  const date = days[0], window_ = page.getByRole('dialog'), edit = window_.getByRole('button', { name: 'Edit', exact: true }), times = window_.locator('.re-where .tu-end')
  await lastMonth(page)
  await pickDay(page, date)
  await button(page, 'Edit reports').click()
  await expect(times).toHaveText(['09:00–10:00', '11:00–12:00'])
  // On the phone the first report is gone, the call is longer, and there is a new one.
  await web(date, [{ ...call, to: '12:30' }, later])
  await edit.nth(1).click()
  await expect(window_.getByRole('alert')).toHaveText('This day changed in HRS. Look at it again, then press Edit once more.')
  await expect(times).toHaveText(['11:00–12:30', '14:00–15:00'])
  await expect(field(page, 'Comment')).toHaveCount(0)
  // HRS was asked for this and is left alone now.
  const asked = (await get()).details.length
  await page.waitForTimeout(700)
  expect((await get()).details).toHaveLength(asked)
  await edit.first().click()
  await expect(field(page, 'End')).toHaveValue('12:30')
  await expect(window_.getByRole('alert')).toHaveCount(0)
  await field(page, 'Comment').fill('longer call')
  await window_.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => (await hours())[date]).toEqual(['102 11:00 12:30 longer call', '101 14:00 15:00 שוטף'])
}))

test('a report until midnight locks nothing: hours are added, changed and deleted beside it', async () => run({ noTimes: true, full: true, gaps: [days[0]],
  held: { [days[0]]: [row(102, '22:00', '00:00', 'Maintenance'), row(103, '09:00', '11:00', 'Monthly report')] } }, async ({ page, hours }) => {
  const date = days[0], window_ = page.getByRole('dialog'), night = '102 22:00 00:00 Maintenance', filled = '101 11:00 16:00 שוטף'
  await lastMonth(page)
  await button(page, /^Fill /).click()
  await chooseTask(page, 'Design sync')
  await smart(page).getByRole('button', { name: /^Log (work|1 report)$/ }).click()
  await expect.poll(async () => (await hours())[date]).toEqual([night, '103 09:00 11:00 Monthly report', filled])
  await pickDay(page, date)
  await button(page, 'Edit reports').click()
  const times = window_.locator('.re-where .tu-end')
  await expect(times).toHaveText(['22:00–00:00', '09:00–11:00', '11:00–16:00'])
  await window_.getByRole('button', { name: 'Edit', exact: true }).nth(1).click()
  await field(page, 'Comment').fill('Yearly report')
  await window_.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => (await hours())[date]).toEqual([night, '103 09:00 11:00 Yearly report', filled])
  // While the form is open its report has no Delete, so the second one would be that of another report.
  await expect(window_.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
  await window_.getByRole('button', { name: 'Delete', exact: true }).nth(1).click()
  await expect.poll(async () => (await hours())[date]).toEqual([night, filled])
}))

test('a deletion that did not work names who did not help and says what is safe', async () => run({ full: true, gaps: [], mapped: { Globex: 'DEMO-1' } }, async ({ page, set, hours }) => {
  const date = days[0], name = niceDate(date)
  await lastMonth(page)
  await pickDay(page, date)
  await button(page, 'Edit reports').click()
  const deletion = async (world: object, says: string, left = 1) => {
    await set(world)
    await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(page.getByRole('dialog').getByRole('status')).toHaveText(`${name}: ${says}`)
    expect((await hours())[date]).toHaveLength(left)
  }
  await deletion({ jiraDown: 'fetch failed' }, 'There is no connection to Jira. Nothing was deleted. Check your internet.')
  await deletion({ jiraDown: 'JIRA_REQUEST_TIMEOUT' }, 'Jira did not answer in time. Nothing was deleted. Try again.')
  await deletion({ jiraDown: '', mode: { [date]: 'refuse' } }, 'HRS refused the deletion. Nothing was deleted.')
  await deletion({ mode: { [date]: 'lost' } }, 'HRS did not answer, so it is not clear yet whether this was deleted. This is checked by itself.')
  await deletion({ mode: {}, sbFail: [date] }, `Deleted in HRS, but not in the team data yet. The team data did not accept this. Press Check for ${name} in Settings.`, 0)
}))

test('after a crash the window says what to do, keeps the error of the program for support, and can be closed', async () => run({}, async ({ app, page }) => {
  await expect(page.locator('.tray-day-button').first()).toBeVisible()
  const close = button(page, 'Close')
  /** Where it stands once the window has stopped opening. */
  const place = async () => {
    let last = '', now = JSON.stringify(await close.boundingBox())
    while (now !== last) { await page.waitForTimeout(200); last = now; now = JSON.stringify(await close.boundingBox()) }
    return now
  }
  const before = await place()
  await page.evaluate(() => {
    Date.prototype.getDate = () => { throw new Error('reading reports of nothing') }
    document.getElementById('tray-tab-reports')?.click()
  })
  await expect(page.getByText('This window stopped working.', { exact: true })).toBeVisible()
  await expect(page.getByText('Quit HRS Desktop and open it again. Your saved reports are safe.', { exact: true })).toBeVisible()
  await expect(page.getByText('reading reports of nothing')).toBeHidden()
  await page.getByText('Details for support', { exact: true }).click()
  await expect(page.getByText('reading reports of nothing')).toBeVisible()
  await expect(page.locator('code')).toHaveText(/hrs-desktop-main\.log$/)
  // The window gets as small as its words. Close stays where it always is, and it works.
  await expect.poll(() => page.evaluate(() => window.innerHeight)).toBeLessThan(280)
  expect(await place()).toEqual(before)
  const window_ = await app.browserWindow(page)
  expect(await window_.evaluate(window => window.isVisible())).toBe(true)
  await close.click()
  await expect.poll(() => window_.evaluate(window => window.isVisible())).toBe(false)
}))
