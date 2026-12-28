import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { button, chooseTask, day, days, lastMonth, row, run, smart } from './saving-app'

// A meeting that was reported is not offered a second time, whatever its comment and its task are, and a meeting that was
// not reported stays in the list.
test.setTimeout(120_000)
const meeting = (date: string, from: string, to: string, subject: string) => ({
  subject, startTime: `${date} ${from}:00`, endTime: `${date} ${to}:00`, participants: 'Dana Example',
  attendeeEmails: ['dana@example.invalid'], attendanceEmails: [], attendanceCount: null
})
const rows = (page: Page) => page.locator('.sbp-row')
const open = (page: Page) => page.getByRole('region', { name: 'Meetings to report', exact: true }).locator('.tu-row bdi')

/** HRS leaves out the times in the answer for a month. The answer for a single day still has them. */
const monthWithoutTimes = (app: ElectronApplication) => app.evaluate(({ ipcMain }) => {
  const read = (ipcMain as any)._invokeHandlers.get('hrs:getReports')
  ipcMain.removeHandler('hrs:getReports')
  ipcMain.handle('hrs:getReports', async (event, from: string, to: string, ...more) => {
    const answer = await read(event, from, to, ...more)
    return from === to ? answer : { ...answer, days: answer.days.map((day: any) => ({ ...day, reports: day.reports.map(({ from: _from, to: _to, ...report }: any) => report) })) }
  })
})

/** Logs one of the listed meetings with Smart Log, on this task and with this comment. */
async function report(page: Page, listed: number, subject: string, task: string, comment: string) {
  const list = button(page, `${listed} to report`)
  if (await list.getAttribute('aria-expanded') !== 'true') await list.click()
  await button(page, 'Report all').click()
  await expect(rows(page)).toHaveCount(listed)
  // While the days are read the boxes are locked and look unticked.
  await expect(rows(page).first().getByRole('checkbox').first()).toBeEnabled()
  for (const row of await rows(page).all()) if (!(await row.innerText()).includes(subject)) await row.getByRole('checkbox').first().uncheck()
  await chooseTask(page, task)
  const row = rows(page).filter({ hasText: subject })
  await row.locator('.sbp-toggle').click()
  await row.getByLabel('Comment', { exact: true }).fill(comment)
  await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
  await expect(smart(page)).toContainText('1 report saved', { timeout: 20_000 })
  await button(page, 'Close Smart Log').click()
}
const restart = async (page: Page) => {
  await page.reload()
  await page.evaluate(() => { window.confirm = () => true; return window.hrs.setTrayPinned(true) })
  await lastMonth(page)
}

for (const times of [true, false]) test(`a meeting reported in other words is still reported after a restart, ${times ? 'with' : 'without'} times in the month`, async () => run({ meetings: [
  meeting(days[0], '10:00', '11:00', 'Weekly status'), meeting(days[1], '10:00', '11:00', 'Design review')
] }, async ({ page, app, hours, web }) => {
  if (!times) await monthWithoutTimes(app)
  await web(days[0], [{ taskId: 103, from: '14:00', to: '15:00', comment: 'Other work' }])
  await lastMonth(page)
  await button(page, 'Sync Meetings').click()
  await expect(button(page, '2 to report')).toBeVisible()
  await report(page, 2, 'Weekly status', 'Triage', 'Open points with Dana')
  await expect(button(page, '1 to report')).toBeVisible()
  await restart(page)
  await expect(button(page, '1 to report')).toBeVisible()

  // With other words in the report it is still the report of this meeting.
  const dialog = page.getByRole('dialog').and(page.locator(':not(.calendar-day-hover-dropdown)'))
  const act = async (name: 'Edit' | 'Delete', report: number) => expect(async () => {
    if (!(await dialog.count())) await day(page, days[0]).click({ button: 'right', timeout: 1000 })
    await dialog.getByRole('button', { name, exact: true }).nth(report).click({ timeout: 1000 })
  }).toPass({ timeout: 20_000 })
  const leave = async (text: string) => {
    await expect(dialog).toContainText(text, { timeout: 20_000 })
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  }
  expect((await hours())[days[0]]).toEqual(['103 14:00 15:00 Other work', '102 10:00 11:00 Open points with Dana'])
  await act('Edit', 1)
  await dialog.getByLabel('Comment', { exact: true }).fill('Agreed on the next step')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await leave('Report saved')
  await expect(button(page, '1 to report')).toBeVisible()
  await restart(page)
  await expect(button(page, '1 to report')).toBeVisible()

  // Deleting another report of that day says nothing about the meeting. Deleting its own report brings it back.
  await act('Delete', 0)
  await leave('Deleted from HRS')
  expect((await hours())[days[0]]).toEqual(['102 10:00 11:00 Agreed on the next step'])
  await expect(button(page, '1 to report')).toBeVisible()
  await restart(page)
  await expect(button(page, '1 to report')).toBeVisible()
  await act('Delete', 0)
  await leave('Deleted from HRS')
  expect((await hours())[days[0]]).toEqual([])
  await expect(button(page, '2 to report')).toBeVisible()
  await restart(page)
  await expect(button(page, '2 to report')).toBeVisible()
}))

test('a meeting is offered again when its report left HRS, also when the team data did not follow', async () => run({ meetings: [
  meeting(days[0], '10:00', '11:00', 'Weekly status')
] }, async ({ page, set, hours }) => {
  await lastMonth(page)
  await button(page, 'Sync Meetings').click()
  await report(page, 1, 'Weekly status', 'Design sync', 'Weekly status')
  await expect(button(page, 'All reported')).toBeVisible()
  await set({ sbFail: [days[0]] })
  const dialog = page.getByRole('dialog').and(page.locator(':not(.calendar-day-hover-dropdown)'))
  await day(page, days[0]).click({ button: 'right' })
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(dialog).toContainText('Deleted in HRS', { timeout: 20_000 })
  expect((await hours())[days[0]]).toEqual([])
  await page.keyboard.press('Escape')
  await expect(button(page, '1 to report')).toBeVisible()
}))

test('of two meetings at the same time only the reported one leaves the list', async () => run({ meetings: [
  meeting(days[0], '10:00', '11:00', 'Weekly status'), meeting(days[0], '10:00', '11:00', 'Parallel call')
] }, async ({ page }) => {
  await lastMonth(page)
  await button(page, 'Sync Meetings').click()
  await expect(button(page, '2 to report')).toBeVisible()
  await report(page, 2, 'Weekly status', 'Design sync', 'Open points with Dana')
  await expect(button(page, '1 to report')).toBeVisible()
  await restart(page)
  await button(page, '1 to report').click()
  await expect(open(page)).toHaveText(['Parallel call'])
}))

test('meetings of one name or of one time stay apart after a change in words: each is logged once, and the one that was left out is still offered', async () => run({ meetings: [
  meeting(days[0], '10:00', '11:00', 'Weekly status'), meeting(days[0], '15:00', '16:00', 'Design review'), meeting(days[0], '15:00', '16:00', 'Weekly status'),
  meeting(days[1], '12:00', '13:00', 'Planning')
] }, async ({ page, hours }) => {
  await lastMonth(page)
  await button(page, 'Sync Meetings').click()
  await button(page, '4 to report').click()
  await button(page, 'Report all').click()
  await expect(rows(page)).toHaveCount(4)
  const left = rows(page).filter({ hasText: 'Design review' }).getByRole('checkbox').first()
  await expect(left).toBeEnabled()
  await left.uncheck()
  await chooseTask(page, 'Triage')
  const change = smart(page).getByLabel('Change it', { exact: true })
  await change.fill('skip Monday')
  await change.press('Enter')
  await expect(rows(page)).toHaveCount(2)
  await button(page, 'Log 2 reports').click()
  await expect(smart(page)).toContainText('2 reports saved', { timeout: 20_000 })
  expect((await hours())[days[0]]).toEqual(['102 10:00 11:00 Weekly status', '102 15:00 16:00 Weekly status'])
  await button(page, 'Close Smart Log').click()
  const list = button(page, '2 to report')
  if (await list.getAttribute('aria-expanded') !== 'true') await list.click()
  await expect(open(page)).toHaveText(['Design review', 'Planning'])
}))

test('of two equal meetings on one day the logged one is known after a restart, also without times in the month', async () => run({ meetings: [
  meeting(days[0], '10:00', '11:00', 'Weekly status'), meeting(days[0], '15:00', '16:00', 'Weekly status')
] }, async ({ page, app }) => {
  await monthWithoutTimes(app)
  await lastMonth(page)
  await button(page, 'Sync Meetings').click()
  await button(page, '2 to report').click()
  await page.getByRole('button', { name: /^Log Weekly status/ }).last().click()
  const dialog = page.getByRole('dialog', { name: 'Log meeting', exact: true })
  await dialog.getByRole('textbox', { name: 'Project', exact: true }).click()
  await page.getByRole('option', { name: /Core platform/ }).first().click()
  await dialog.getByRole('textbox', { name: 'Task', exact: true }).click()
  await page.getByRole('option', { name: /Triage/ }).first().click()
  await dialog.getByRole('button', { name: 'Log meeting', exact: true }).click()
  await expect(dialog).toHaveCount(0, { timeout: 20_000 })
  await expect(button(page, '1 to report')).toBeVisible()
  await restart(page)
  await button(page, '1 to report').click()
  await expect(page.getByRole('button', { name: /^Log Weekly status/ })).toHaveCount(1)
  await expect(page.getByRole('region', { name: 'Meetings to report', exact: true })).toContainText('10:00')
}))

test('a meeting that was reported in other words outside the app is known by its times, and a day is asked for them once', async () => run({ noTimes: true, held: {
  [days[0]]: [row(102, '10:00', '11:00', 'Open points')], [days[1]]: [row(103, '09:00', '18:00', 'Regular day')], [days[2]]: [row(101, '10:00', '11:00', 'Weekly status')]
}, meetings: days.slice(0, 4).map(date => meeting(date, '10:00', '11:00', 'Weekly status')) }, async ({ page, get, web }) => {
  // On the first of a month the copy to the team data asks for that day too.
  const asked = async () => (await get()).details.filter((date: string) => days.includes(date)).sort()
  const again = async () => {
    await button(page, 'Next month').click()
    await lastMonth(page)
  }
  await lastMonth(page)
  await button(page, 'Sync Meetings').click()
  // The meeting inside a full day, and the one on a day without reports.
  await expect(button(page, '2 to report')).toBeVisible()
  expect(await asked()).toEqual([days[0], days[1]])
  await again()
  await expect(button(page, '2 to report')).toBeVisible()
  await web(days[0], [row(102, '14:00', '15:00', 'Something else')])
  await again()
  await expect(button(page, '3 to report')).toBeVisible()
  expect(await asked()).toEqual([days[0], days[0], days[1]])
}))

test('a meeting that HRS has in other words is not logged a second time, also when its times come late', async () => run({ noTimes: true, noDays: true, held: {
  [days[0]]: [row(102, '10:00', '11:00', 'Open points')]
}, meetings: [meeting(days[0], '10:00', '11:00', 'Weekly status'), meeting(days[1], '10:00', '11:00', 'Design review')] }, async ({ page, set, get, hours }) => {
  await lastMonth(page)
  await button(page, 'Sync Meetings').click()
  await button(page, '2 to report').click()
  await set({ noDays: false })
  await page.getByRole('button', { name: /^Log Weekly status/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Log meeting', exact: true })
  await dialog.getByRole('textbox', { name: 'Project', exact: true }).click()
  await page.getByRole('option', { name: /Website revamp/ }).first().click()
  await dialog.getByRole('textbox', { name: 'Task', exact: true }).click()
  await page.getByRole('option', { name: /Design sync/ }).first().click()
  await dialog.getByRole('button', { name: 'Log meeting', exact: true }).click()
  await expect(dialog).toContainText('The report was not saved. HRS already has a report of this meeting')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)

  // The list says it before a task is chosen, and takes only the other one.
  await button(page, 'Report all').click()
  await expect(rows(page)).toHaveCount(2)
  const held = rows(page).filter({ hasText: 'Weekly status' })
  await expect(held).toContainText('already in HRS')
  await expect(held.getByRole('checkbox').first()).not.toBeChecked()
  await chooseTask(page, 'Design sync')
  await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
  await expect(smart(page)).toContainText('1 report saved', { timeout: 20_000 })
  expect((await get()).posts).toHaveLength(1)
  expect((await hours())[days[0]]).toEqual(['102 10:00 11:00 Open points'])
  expect((await hours())[days[1]]).toEqual(['101 10:00 11:00 Design review'])
}))

/** HRS answers for a month as if this report were not there yet. */
const monthIsLate = (app: ElectronApplication, comment: string) => app.evaluate(({ ipcMain }, comment) => {
  const read = (ipcMain as any)._invokeHandlers.get('hrs:getReports'), x = (globalThis as any).fixture
  x.late = comment
  ipcMain.removeHandler('hrs:getReports')
  ipcMain.handle('hrs:getReports', async (event, from: string, to: string, ...more) => {
    const answer = await read(event, from, to, ...more)
    return from === to ? answer : { ...answer, days: answer.days.map((day: any) => ({ ...day, reports: day.reports.filter((report: any) => report.comment !== x.late) })) }
  })
}, comment)

test('a report that is deleted or rewritten on the HRS website brings its meeting back, one that HRS shows late does not', async () => run({ noTimes: true, meetings:
  [0, 1, 2].map(i => meeting(days[i], '10:00', '11:00', ['Weekly status', 'Design review', 'Planning'][i]))
}, async ({ page, app, set, web, hours }) => {
  const again = async () => {
    await button(page, 'Next month').click()
    await lastMonth(page)
    await expect(button(page, 'Next month')).toBeEnabled()
    await page.waitForTimeout(400)
  }
  await monthIsLate(app, 'Open points with Dana')
  await lastMonth(page)
  await button(page, 'Sync Meetings').click()
  await report(page, 3, 'Weekly status', 'Triage', 'Open points with Dana')
  await again()
  await expect(button(page, '2 to report')).toBeVisible()
  await set({ late: '' })
  await again()
  await report(page, 2, 'Design review', 'Triage', 'Notes for the design')
  await report(page, 1, 'Planning', 'Triage', 'Plan of the week')
  await expect(button(page, 'All reported')).toBeVisible()

  // Moved to another time in the app: it is still the report of this meeting.
  await day(page, days[2]).click({ button: 'right' })
  const dialog = page.getByRole('dialog').and(page.locator(':not(.calendar-day-hover-dropdown)'))
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click()
  await dialog.getByLabel('Start', { exact: true }).fill('12:00')
  await dialog.getByLabel('End', { exact: true }).fill('13:00')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog).toContainText('Report saved', { timeout: 20_000 })
  await page.keyboard.press('Escape')
  await again()
  expect((await hours())[days[2]]).toEqual(['102 12:00 13:00 Plan of the week'])
  await expect(button(page, 'All reported')).toBeVisible()

  await web(days[0], [])
  await again()
  await expect(button(page, '1 to report')).toBeVisible()
  await web(days[1], [row(103, '14:00', '16:00', 'Report for the board')])
  await again()
  await expect(button(page, '2 to report')).toBeVisible()
}))
