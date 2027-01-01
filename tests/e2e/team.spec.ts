import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import { expectRows } from './row-look'
import { change, defaultWork, exportedRows, exportedScope, people, profiles, retail, server, withTeam } from './team-app'
import { hiddenTest } from './hidden-screens'

// The Team screen in the running app, with an invented team on Wed 23 Dec 2026 (see team-app.ts).
const TABS = ['Log', 'Botti', 'Team', 'My month', 'Settings']
const tab = (page: Page, name: string) => page.getByRole(TABS.includes(name) ? 'tab' : 'button', { name, exact: true }).first().click()
const openTeam = (page: Page) => tab(page, 'Team')
const person = (page: Page, name: string) => page.locator('.team-person').filter({ has: page.getByRole('button', { name: new RegExp(`^${name}`) }) })
const head = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) })
/** One letter per workday square: done, short, missing, today. */
const squares = (page: Page, name: string) =>
  person(page, name).locator('.tu-days > i').evaluateAll(days => days.map(day => (day.className ? day.className.replace('is-', '')[0] : 'd')).join(''))
const filterBox = (page: Page) => page.locator('.team-filter')
const cap = (page: Page, text: string) => page.locator('.team-cap').filter({ hasText: text })
const dialog = (page: Page) => page.getByRole('dialog', { name: /^Export (December|November) 2026$/ })
/** The customer of the file: all of them, or one from the list, which shows its hours. */
async function exportFor(page: Page, customer: string, hours = '') {
  await dialog(page).getByRole('textbox', { name: 'Customer' }).click()
  await page.getByRole('listbox').getByRole('option', { name: new RegExp(`^${customer}\\s*${hours}$`) }).click()
  await expect(dialog(page).getByRole('textbox', { name: 'Customer' })).toHaveValue(customer)
}
const release = (app: ElectronApplication) => app.evaluate(() => (globalThis as any).team.release())
async function saveExport(page: Page, app: ElectronApplication) {
  const before = (await server<unknown[]>(app, 'exports')).length
  await dialog(page).getByRole('button', { name: 'Export', exact: true }).click()
  await expect(dialog(page)).toBeHidden()
  await expect.poll(async () => (await server<unknown[]>(app, 'exports')).length).toBe(before + 1)
  return exportedRows(app)
}

test('People: missing days are the same with every filter, a holiday and today are never missing, and nothing is asked twice', async () => {
  await withTeam(async (page, app) => {
    await change(app, { hold: true })
    await openTeam(page)
    // A few requests at a time, and nobody is called missing or complete before the hours are there.
    await expect.poll(() => server<number>(app, 'active')).toBe(3)
    await expect(page.locator('.team-person')).toHaveCount(4)
    await expect(page.locator('.team-person').first()).toContainText('loading')
    await expect(page.locator('.team')).not.toContainText(/complete|without a report|up to date/)
    await release(app)

    await expect(page.getByText('2 people have days without a report', { exact: true })).toBeVisible()
    await expect(page.locator('.team-person .team-head')).toHaveText([/Dana Levi.*13, 17 Dec.*117:00/, /Omer Katz.*22 Dec.*121:00/, /E2E Manager.*complete.*135:00/, /נועה בר.*complete.*135:00/])
    // 1-3, 6, 7, 9, 10, 13-17, 20-23 December: the holiday on the 8th has no square, today is open.
    expect(await squares(page, 'Dana Levi')).toBe('dddddddmdddmdddo')
    expect(await squares(page, 'Omer Katz')).toBe('ddddddddddsdddmo')
    expect(await server(app, 'peak')).toBe(3)
    expect((await server<{ employeeId: string }[]>(app, 'hours')).map(query => query.employeeId).sort()).toEqual(Object.values(people).sort())

    await tab(page, 'Filter')
    await filterBox(page).getByLabel('Customer').selectOption({ label: retail })
    await expect(person(page, 'Dana Levi')).toContainText('18:00 of 117:00')
    await expect(person(page, 'Omer Katz')).toContainText('0:00 of 121:00')
    await expect(person(page, 'Dana Levi')).toContainText('13, 17 Dec')
    await expect(page.getByText('2 people have days without a report', { exact: true })).toBeVisible()
    expect(await squares(page, 'Dana Levi')).toBe('dddddddmdddmdddo')

    // Another tab changes nothing here, and coming back asks HRS for nobody again.
    await head(page, 'Omer Katz').click()
    await tab(page, 'Settings')
    await tab(page, 'Log')
    await openTeam(page)
    await expect(head(page, 'Omer Katz')).toHaveAttribute('aria-expanded', 'true')
    await expect(page.locator('.team-on')).toContainText(retail)
    await expect(person(page, 'Dana Levi')).toContainText('18:00 of 117:00')
    expect(await server<unknown[]>(app, 'hours')).toHaveLength(4)
    await tab(page, 'Clear filter')
    await expect(page.locator('.team-on')).toHaveCount(0)
    await expect(person(page, 'Dana Levi')).not.toContainText('of 117:00')

    // Every month is read once; the header decides which one.
    await tab(page, 'Previous month')
    await expect(page.getByText('4 people have days without a report', { exact: true })).toBeVisible()
    await expect(person(page, 'Dana Levi')).toContainText('1, 2, 3 +19')
    expect((await server<unknown[]>(app, 'hours')).slice(4)).toEqual(expect.arrayContaining([{ employeeId: people.dana, fromDate: '2026-11-01', toDate: '2026-11-30', customerId: '' }]))
    await tab(page, 'Next month')
    await expect(person(page, 'Dana Levi')).toContainText('13, 17 Dec')
    await tab(page, 'Next month')
    await expect(page.getByText('This month has not started', { exact: true })).toBeVisible()
    await expect(page.locator('.team')).not.toContainText(/No report on|complete/)
    await tab(page, 'Previous month')
    await expect(page.getByText('2 people have days without a report', { exact: true })).toBeVisible()
    expect(await server<unknown[]>(app, 'hours')).toHaveLength(12)
  })
})

test('one person whose hours fail does not hide the others, is not called missing, and is retried alone', async () => {
  await withTeam(async (page, app) => {
    await change(app, { fail: [people.dana], holidaysFail: true })
    await openTeam(page)
    await expect(person(page, 'Dana Levi')).toContainText('could not be loaded')
    await expect(person(page, 'Dana Levi')).not.toContainText(/No report on|complete|0:00/)
    await expect(person(page, 'Omer Katz')).toContainText('22 Dec')
    await expect(page.getByText('1 could not be loaded', { exact: true })).toBeVisible()
    // Opened, it says so in words, not in those of the service.
    await head(page, 'Dana Levi').click()
    await expect(page.getByRole('group', { name: 'Details of Dana Levi' })).toHaveText('HRS did not give these hours.')
    await head(page, 'Dana Levi').click()
    await change(app, { fail: [] })
    await tab(page, 'Try again: Dana Levi')
    await expect(person(page, 'Dana Levi')).toContainText('13, 17')
    const asked = (await server<{ employeeId: string }[]>(app, 'hours')).map(query => query.employeeId)
    expect(asked.filter(id => id !== people.dana)).toHaveLength(3)

    // Without the holidays the 8th looks like an empty day: the screen says so and does not wait for ever.
    await expect(person(page, 'Dana Levi')).toContainText('8, 13, 17 Dec')
    await expect(page.getByText('Holidays could not be loaded, so one may look like a missing day')).toBeVisible()
    await expect(cap(page, retail)).toContainText('At 2:51 a day, until Sun 27 Dec') // 57 hours over 20 days, the 8th among them
    await change(app, { holidaysFail: false })
    await page.getByRole('region', { name: 'People' }).getByRole('button', { name: 'Try again', exact: true }).click()
    await expect(person(page, 'Dana Levi')).toContainText('No report on 13, 17 Dec')
    await tab(page, 'Try again: the holidays of the caps')
    await expect(page.locator('.team')).not.toContainText(/holidays could not be loaded/i)
    await expect(cap(page, retail)).toContainText('At 3:00 a day, until Thu 24 Dec')
  })
})

test('while the own month is not there nobody is called missing: only it has the days off of HRS', async () => {
  // Nobody worked on these two workdays, and only HRS knows why.
  const daysOff = ['2026-12-20', '2026-12-21']
  await withTeam(async (page, app) => {
    const card = page.getByRole('region', { name: 'People' })
    const line = 'Your own month did not load from HRS, so missing days are not shown'
    await change(app, { daysOff })
    await page.reload()
    await openTeam(page)
    await expect(card.getByRole('status')).toHaveText('2 people have days without a report')
    await expect(person(page, 'Dana Levi')).toContainText('No report on 13, 17 Dec')
    expect(await squares(page, 'Dana Levi')).toBe('dddddddmdddmdo')

    await change(app, { reportsFail: true })
    await page.reload()
    await openTeam(page)
    await expect(card.getByRole('status')).toHaveText('Days off are not known yet')
    await expect(card).toContainText(line)
    await expect(page.locator('.team-person .team-head')).toHaveText(['Dana Levi99:00', 'E2E Manager117:00', 'Omer Katz103:00', 'נועה בר117:00'])
    await expect(page.locator('.team')).not.toContainText(/No report on|short day|complete|up to date|without a report/)
    // An empty day is only empty, and the hours of the others are there.
    await head(page, 'Dana Levi').click()
    const details = page.getByRole('group', { name: 'Details of Dana Levi' })
    await expect(details.getByRole('button', { name: 'Wed 9 Dec, 9:00' })).toBeVisible()
    await details.getByRole('button', { name: 'Sun 13 Dec', exact: true }).click()
    await expect(details.getByRole('region', { name: 'Reports of Sun 13 Dec' })).toContainText('No report on this day')

    await change(app, { reportsFail: false })
    await card.getByRole('button', { name: 'Try again', exact: true }).click()
    await expect(person(page, 'Dana Levi')).toContainText('No report on 13, 17 Dec')
    await expect(page.locator('.team')).not.toContainText(line)
  }, { work: defaultWork().filter(item => !daysOff.includes(item.date)) })
})

test('a click on a person shows the month, a day with its reports, the hours by customer and the allocations of that person only', async () => {
  const saturday = { employeeId: people.dana, date: '2026-12-12', customer: 'Orchid Bank', project: 'Payments', task: 'Architecture', from: '20:00', to: '22:00', comment: 'Release', synced: true }
  await withTeam(async (page, app) => {
    await openTeam(page)
    await head(page, 'Dana Levi').click()
    const details = page.getByRole('group', { name: 'Details of Dana Levi' })
    await expect(details.locator('.team-day')).toHaveCount(31)
    await expect(details.getByRole('button', { name: /^Wed 9 Dec/ })).toContainText('9:00')
    await expect(details.getByRole('region')).toHaveCount(0) // no day is chosen by itself
    await details.getByRole('button', { name: /^Wed 9 Dec/ }).click()
    const day = details.getByRole('region', { name: 'Reports of Wed 9 Dec' })
    await expect(day.locator('li')).toHaveCount(2)
    await expect(day.locator('li').first()).toContainText(retail)
    for (const text of ['פרויקט BI', 'אפיון', '09:00–12:00', 'גיבוש דרישות', '3:00']) await expect(day.locator('li').first()).toContainText(text)
    await expect(day.locator('li').last()).toContainText('12:00–18:00')
    await details.getByRole('button', { name: /^Sun 13 Dec, no report/ }).click()
    await expect(details.getByRole('region', { name: 'Reports of Sun 13 Dec' })).toContainText('No report on this day')
    await expect(details.getByRole('button', { name: /^Tue 8 Dec.*חג הדגמה/ })).toBeVisible()
    await expect(details).toContainText('100% for customers · 0% internal')
    await expect(details.locator('.team-hours').filter({ hasText: retail })).toContainText('18:00')
    await expect(details.locator('.team-hours').filter({ hasText: 'Orchid Bank' })).toContainText('101:00')

    // Hours on a weekend count and can be opened; a filter that hides them does not call the day empty.
    await details.getByRole('button', { name: 'Sat 12 Dec, 2:00' }).click()
    await expect(details.getByRole('region', { name: 'Reports of Sat 12 Dec' })).toContainText('20:00–22:00')
    await tab(page, 'Filter')
    await filterBox(page).getByLabel('Customer').selectOption({ label: retail })
    await expect(details.getByRole('region', { name: 'Reports of Sat 12 Dec' })).toContainText('Nothing here matches the filter')
    await tab(page, 'Clear filter')
    await tab(page, 'Filter')

    // Her allocation is changed under her own account.
    await details.getByRole('button', { name: 'Change % for Orchid Bank / Payments' }).click()
    await details.getByLabel('New %').fill('50')
    await details.getByRole('button', { name: 'Save change' }).click()
    await expect.poll(() => server(app, 'writes')).toEqual([{ kind: 'replace', id: 'a1', start: '2026-12-23', percent: 50 }])

    // Omer's account has another spelling of his name; the employee number connects them.
    await head(page, 'Omer Katz').click()
    await expect(details).toHaveCount(0)
    const omer = page.getByRole('group', { name: 'Details of Omer Katz' })
    await expect(omer).toContainText('No current or upcoming allocations')
    await omer.getByRole('button', { name: 'Add an allocation' }).click()
    await omer.getByLabel(/^Customer/).selectOption({ label: 'Orchid Bank' })
    await omer.getByLabel('%', { exact: true }).fill('30')
    await omer.getByRole('button', { name: 'Add allocation' }).dblclick()
    await expect(omer.getByLabel('Current and upcoming allocations')).toContainText('30%')
    expect((await server<unknown[]>(app, 'writes')).slice(1)).toEqual([
      { kind: 'add', value: { profileId: profiles.omer, customer: 'Orchid Bank', project: 'Payments', percent: 30, start: '2026-12-23', end: null } }
    ])

    // Internal hours of somebody else, and an account that belongs to nobody in the list is still there.
    await head(page, 'נועה בר').click()
    await expect(page.getByRole('group', { name: 'Details of נועה בר' })).toContainText('67% for customers · 33% internal')
    await page.getByRole('button', { name: /^Accounts without a match/ }).click()
    await expect(page.locator('.commitments-person-head')).toHaveText([/Rina Former/])
  }, { work: [...defaultWork(), saturday] })
})

test('without a certain match nobody\'s allocation can be changed from a person, and every account is in the last group', async () => {
  await withTeam(async (page, app) => {
    await openTeam(page)
    await head(page, 'Dana Levi').click()
    const details = page.getByRole('group', { name: 'Details of Dana Levi' })
    await expect(details).toContainText('It is not certain which account belongs to Dana Levi')
    await expect(details.getByRole('button', { name: /Change %|allocation$/ })).toHaveCount(0)
    await details.getByRole('button', { name: 'Accounts without a match' }).click()
    await expect(page.locator('.commitments-person-head')).toHaveCount(4)
    await page.locator('.commitments-person-head').filter({ hasText: 'Dana Levi' }).click()
    await expect(page.getByRole('button', { name: 'Change % for Orchid Bank / Payments' })).toHaveCount(1)
    expect(await server(app, 'writes')).toEqual([])
  }, { employeeNumbers: false })
})

test('Projects, the filter and an export that holds exactly what the filter shows', async () => {
  // Noa's last day is in HRS only.
  const work = defaultWork().map(item => (item.employeeId === people.noa && item.date === '2026-12-22' ? { ...item, synced: false } : item))
  await withTeam(async (page, app) => {
    await openTeam(page)
    await expect(page.getByText('2 people have days without a report', { exact: true })).toBeVisible()
    await tab(page, 'Projects')
    const rows = page.getByRole('region', { name: 'Projects' }).locator('.team-head')
    await expect(rows).toHaveText([/Orchid Bank \/ Payments220:00.*140:00 \/ 400:0035%/, /Mobile app84:00/, new RegExp(`${retail}.*18:00.*154:00 / 160:0096%`), /Management135:00/, /Team meetings42:00/])
    await rows.first().click()
    const open = page.getByRole('group', { name: 'People of Orchid Bank / Payments' })
    await expect(open.locator('.team-hours')).toHaveText([/Omer Katz121:00Development121:00/, /Dana Levi99:00Architecture99:00/])
    await expect(page.getByRole('region', { name: 'Projects' })).toContainText('9:00 reported in HRS were not synced by the app and are not included: נועה בר 9:00')

    await tab(page, 'Filter')
    await filterBox(page).getByLabel('Only shared projects').check()
    await expect(rows).toHaveCount(1)
    await expect(page.locator('.team-on')).toContainText('shared projects only')
    await tab(page, 'Clear filter')
    await filterBox(page).getByLabel('Show internal projects').uncheck()
    await expect(rows).toHaveCount(3)
    await tab(page, 'Clear filter')
    await expect(rows).toHaveCount(5)
    await filterBox(page).getByLabel('Customer').selectOption({ label: 'Commit' })
    await expect(page.getByRole('region', { name: 'Projects' })).toContainText('3:00 reported in HRS were not synced')
    await filterBox(page).getByLabel('Customer').selectOption({ label: retail })
    await expect(page.getByRole('region', { name: 'Projects' })).not.toContainText('not synced')
    await tab(page, 'Clear filter')

    // Before, the file held the whole team whatever the filter was.
    await filterBox(page).getByLabel('Person').selectOption({ label: 'Omer Katz' })
    await tab(page, 'Export')
    await expect(dialog(page)).toContainText('With the filter of Team: Omer Katz')
    const omer = await saveExport(page, app)
    expect(new Set(omer.map(row => row.employee))).toEqual(new Set(['Omer Katz']))
    expect(omer).toHaveLength(14)
    expect(await exportedScope(app)).toEqual({ month: 'December 2026 · Omer Katz', scope: 'All customers', customer: 'All customers', employees: 1, entries: 14 })
    expect(omer.find(row => row.date === '2026-12-16')).toEqual({ date: '2026-12-16', employee: 'Omer Katz', customer: 'Orchid Bank', project: 'Payments', task: 'Development', from: '09:00', to: '13:00', duration: '4:00', comment: 'Half a day' })
    // The filter goes along to another month, where nothing matches it.
    await filterBox(page).getByLabel('Project or task').selectOption({ label: 'Development' })
    await tab(page, 'Previous month')
    await expect(page.getByText('No report matches the filter')).toBeVisible()
    await expect(page.locator('.team-on')).toContainText('Filter: Omer Katz · Development')
    await tab(page, 'Export')
    await expect(dialog(page).getByRole('button', { name: 'Export', exact: true })).toBeDisabled()
    await dialog(page).getByRole('button', { name: 'Cancel' }).click()
    await tab(page, 'Next month')
    await expect(rows).toHaveCount(1)
    await tab(page, 'Clear filter')

    // One customer of the month, then the whole month again: the second file is not named after the customer.
    // The choice does not reach an export with another filter, which would be empty with it.
    await tab(page, 'Export')
    await expect(dialog(page)).toContainText('9:00 reported in HRS were not synced')
    await exportFor(page, retail, '\\d+:\\d\\d')
    expect((await saveExport(page, app)).map(row => [row.date, row.customer])).toEqual(['01', '02', '03', '06', '07', '09'].map(day => [`2026-12-${day}`, retail]))
    await tab(page, 'Export')
    await expect(dialog(page).getByRole('textbox', { name: 'Customer' })).toHaveValue(retail)
    await exportFor(page, 'All customers')
    expect(new Set((await saveExport(page, app)).map(row => row.employee))).toEqual(new Set(['Dana Levi', 'Omer Katz', 'E2E Manager', 'נועה בר']))
    expect((await server<{ defaultPath: string }[]>(app, 'exports')).map(file => file.defaultPath)).toEqual([
      'hrs-detailed-Omer-Katz-2026-12.xlsx', `hrs-detailed-customer-${retail.replace(/ /g, '-')}-2026-12.xlsx`, 'hrs-detailed-all-customers-2026-12.xlsx'
    ])
    expect(await exportedScope(app)).toMatchObject({ month: 'December 2026', scope: 'All customers', employees: 4 })
    await tab(page, 'Export')
    await exportFor(page, retail, '\\d+:\\d\\d')
    await dialog(page).getByRole('button', { name: 'Cancel' }).click()
    await filterBox(page).getByLabel('Customer').selectOption({ label: 'Orchid Bank' })
    await tab(page, 'Export')
    expect(new Set((await saveExport(page, app)).map(row => row.customer))).toEqual(new Set(['Orchid Bank']))
    expect(await exportedScope(app)).toMatchObject({ scope: 'Customer', customer: 'Orchid Bank', employees: 3 })
    await tab(page, 'Clear filter')
  }, { work })
})

hiddenTest('from My month a manager exports his own rows only', async () => {
  await withTeam(async (page, app) => {
    await tab(page, 'My month')
    await page.getByRole('button', { name: /^Export/ }).first().click()
    const mine = await saveExport(page, app)
    expect(new Set(mine.map(row => row.employee))).toHaveProperty('size', 1)
    expect(mine).toHaveLength(15)
    expect(mine[0]).toMatchObject({ date: '2026-12-01', customer: 'Commit', project: 'Management', from: '09:00', to: '18:00', comment: 'Planning' })
  })
})

test('a late answer for another month neither replaces this month nor leaves it loading, and a half loaded month cannot be exported', async () => {
  await withTeam(async (page, app) => {
    await openTeam(page)
    await tab(page, 'Projects')
    await expect(page.getByText('5 projects', { exact: true })).toBeVisible()
    await tab(page, 'Previous month')
    await expect(page.getByText('No reports this month', { exact: true })).toBeVisible()
    await tab(page, 'Next month')
    await expect(page.getByText('5 projects', { exact: true })).toBeVisible()

    // Opening the tab reads December again. The answer comes after November was opened.
    await change(app, { holdRows: true })
    await tab(page, 'Log')
    await openTeam(page)
    await tab(page, 'Export')
    await expect(dialog(page)).toContainText('The reports are still loading…')
    await expect(dialog(page).getByRole('button', { name: 'Export', exact: true })).toBeDisabled()
    await dialog(page).getByRole('button', { name: 'Cancel' }).click()
    await tab(page, 'Previous month')
    await release(app)
    await expect(page.getByText('No reports this month', { exact: true })).toBeVisible()
    await page.waitForTimeout(300)
    await expect(page.getByText('No reports this month', { exact: true })).toBeVisible()
    await tab(page, 'Next month')
    await expect(page.getByText('5 projects', { exact: true })).toBeVisible()

    // When the rows cannot be read again, the old ones stay and both places say so.
    await change(app, { rowsFail: true })
    await tab(page, 'Log')
    await openTeam(page)
    await expect(page.getByRole('region', { name: 'Projects' })).toContainText('The list could not be refreshed')
    await tab(page, 'Export')
    await expect(dialog(page)).toContainText('The reports could not be refreshed, so some may be missing. Supabase is away.')
    await dialog(page).getByRole('button', { name: 'Cancel' }).click()
    await change(app, { rowsFail: false })
    await page.getByRole('region', { name: 'Projects' }).getByRole('button', { name: 'Try again', exact: true }).click()
    await expect(page.getByRole('region', { name: 'Projects' })).not.toContainText('could not be refreshed')
  })
})

test('a list of projects that cannot be read is one line with a way out, and nothing is said about the hours in it', async () => {
  await withTeam(async (page, app) => {
    await change(app, { rowsFail: true })
    await page.reload()
    await openTeam(page)
    await tab(page, 'Projects')
    const note = page.locator('.team').getByRole('alert')
    await expect(note).toHaveText(/^The projects could not be loaded\..*Try again$/)
    await expect(note).toHaveClass(/is-bad/)
    await expect(page.locator('.team')).not.toContainText(/\b0 projects/)
    await tab(page, 'Export')
    await expect(dialog(page).getByRole('status')).toHaveText('The reports could not be loaded. Supabase is away.')
    await dialog(page).getByRole('button', { name: 'Cancel' }).click()
    await change(app, { rowsFail: false })
    await note.getByRole('button', { name: 'Try again', exact: true }).click()
    await expect(page.getByText('5 projects', { exact: true })).toBeVisible()
  })
})

test('a customer that HRS spells in two ways stands once in the export, with all of its hours', async () => {
  const spelled = (item: ReturnType<typeof defaultWork>[number]) => item.customer !== 'Orchid Bank' ? item
    : { ...item, customer: item.employeeId === people.omer ? 'Orchid  Bank' : item.employeeId === people.noa ? 'ORCHID bank' : 'Orchid Bank' }
  const work = [...defaultWork().map(spelled), { employeeId: people.noa, date: '2026-11-15', customer: 'ORCHID bank', project: 'Mobile app', task: 'Discovery', from: '09:00', to: '18:00', comment: 'Interviews', synced: true }]
  await withTeam(async (page, app) => {
    const bank = work.filter(item => /orchid/i.test(item.customer) && item.date > '2026-12')
    const hours = bank.reduce((sum, item) => sum + Number(item.to.slice(0, 2)) - Number(item.from.slice(0, 2)), 0)
    const names = page.getByRole('listbox').getByRole('option')
    await openTeam(page)
    await tab(page, 'Export')
    await dialog(page).getByRole('textbox', { name: 'Customer' }).click()
    await expect(names).toHaveText(['All customers', /:00$/, `Orchid Bank${hours}:00`, new RegExp(retail)])
    await names.nth(2).click()
    await expect(dialog(page)).toContainText(`${bank.length} reports from 3 people · ${hours}:00`)
    const rows = await saveExport(page, app)
    expect(rows).toHaveLength(bank.length)
    expect(new Set(rows.map(row => row.customer))).toEqual(new Set(['Orchid Bank']))

    // The choice goes along to a month that has another spelling, and does not become a second customer there.
    await tab(page, 'Previous month')
    await tab(page, 'Export')
    await expect(dialog(page)).toContainText('1 report · 9:00')
    await expect(dialog(page).getByRole('textbox', { name: 'Customer' })).toHaveValue('ORCHID bank')
    await dialog(page).getByRole('textbox', { name: 'Customer' }).click()
    await expect(names).toHaveText(['All customers', 'ORCHID bank9:00'])
  }, { work })
})

test('hours that only HRS has are named when the list was read, not while it is loading or could not be read', async () => {
  const omer = { employeeId: people.omer, customer: 'Orchid Bank', project: 'Payments', task: 'Development', from: '09:00', to: '18:00', comment: 'Payment screens' }
  const work = [...defaultWork().map(item => ({ ...item, synced: item.employeeId !== people.omer || item.date !== '2026-12-21' })),
    { ...omer, date: '2026-11-15', synced: true }, { ...omer, date: '2026-11-16', synced: false }]
  const hoursRead = async (app: ElectronApplication, fromDate: string) =>
    (await server<{ fromDate: string }[]>(app, 'hours')).filter(item => item.fromDate === fromDate).length
  await withTeam(async (page, app) => {
    const projects = page.getByRole('region', { name: 'Projects' }), missing = page.getByText(/were not synced by the app/)
    const omersDay = '9:00 reported in HRS were not synced by the app and are not included: Omer Katz 9:00'
    await openTeam(page)
    await tab(page, 'Projects')
    await expect(missing).toHaveText(omersDay)

    // Another month: HRS answered, the list not yet.
    await change(app, { holdRows: true })
    await tab(page, 'Previous month')
    await expect.poll(() => hoursRead(app, '2026-11-01')).toBe(4)
    await expect.poll(() => server<number>(app, 'active')).toBe(0)
    await expect(projects).toContainText('Loading the projects…')
    await page.waitForTimeout(200)
    await expect(missing).toHaveCount(0)
    await tab(page, 'Export')
    await expect(dialog(page)).toContainText('The reports are still loading…')
    await expect(missing).toHaveCount(0)
    await dialog(page).getByRole('button', { name: 'Cancel' }).click()
    await release(app)
    await expect(missing).toHaveText(omersDay)

    // Both are read again, and HRS is faster with the day that Dana reported meanwhile: it is synced, nobody has to be asked.
    await tab(page, 'Next month')
    await expect(missing).toHaveText(omersDay)
    await app.evaluate((_electron, day) => { (globalThis as any).team.work.push(day); (globalThis as any).team.holdRows = true },
      { ...omer, employeeId: people.dana, date: '2026-12-13', minutes: 540, synced: true })
    await page.context().clock.setFixedTime(new Date('2026-12-23T08:10:00Z'))
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect.poll(() => hoursRead(app, '2026-12-01')).toBe(8)
    await expect.poll(() => server<number>(app, 'active')).toBe(0)
    await page.waitForTimeout(200)
    await expect(missing).toHaveText(omersDay)

    // When the list cannot be read, nobody knows.
    await change(app, { rowsFail: true })
    await release(app)
    await expect(projects).toContainText('The list could not be refreshed')
    await expect(missing).toHaveCount(0)
    await tab(page, 'Export')
    await expect(dialog(page)).toContainText('could not be refreshed')
    await expect(missing).toHaveCount(0)
    await dialog(page).getByRole('button', { name: 'Cancel' }).click()
    await change(app, { rowsFail: false })
    await projects.getByRole('button', { name: 'Try again', exact: true }).click()
    await expect(missing).toHaveText(omersDay)
  }, { work })
})

test('every row that opens shows it at its end, and all numbers stand on one edge, for people, projects, caps and allocations', async () => {
  await withTeam(async page => {
    await openTeam(page)
    await expect(page.locator('.team-cap')).toHaveCount(2)
    await head(page, 'Dana Levi').click()
    const details = page.getByRole('group', { name: 'Details of Dana Levi' })
    await details.getByRole('button', { name: /^Wed 9 Dec/ }).click()
    await details.getByRole('button', { name: 'Add an allocation' }).click()
    await page.getByRole('button', { name: /^Accounts without a match/ }).click()
    await expectRows(page.locator('.team'), 9)
    await tab(page, 'Projects')
    await page.getByRole('region', { name: 'Projects' }).locator('.team-head').first().click()
    await expectRows(page.locator('.team'), 7)
  })
})

test('Caps running out and What if: exact dates, recalculated while typing, nothing saved and no NaN', async () => {
  await withTeam(async (page, app) => {
    await openTeam(page)
    await expect(page.locator('.team-cap')).toHaveCount(2)
    await expect(page.locator('.team-cap').first()).toContainText(retail)
    await expect(cap(page, retail)).toContainText('154:00 / 160:00')
    await expect(cap(page, retail)).toContainText('At 3:00 a day, until Thu 24 Dec')
    await expect(cap(page, 'Payments')).toContainText('At 2:00 a day, until Tue 22 Jun 2027') // 260 hours are 130 workdays
    // The pace comes from the 20 workdays before today: from 24 November on, because the 8th was a holiday.
    expect(await server<string[]>(app, 'usageCalls')).toContain('Payments:2026-11-24:2026-12-22')

    await cap(page, retail).getByRole('button', { name: /^What if/ }).click()
    const form = page.getByRole('group', { name: /^What if for/ })
    const [share, hours, more, by] = ['Add a person at', 'Hours a day', 'More hours in the cap', 'To finish by'].map(name => form.getByLabel(name))
    await expect(share).toHaveValue('30')
    await expect(hours).toHaveValue('3:00')
    await expect(form).toContainText('6:00 left, 5:42 a day')
    await share.fill('')
    await more.fill('40')
    await expect(form).toContainText('Until Wed 13 Jan 2027') // 46 hours at 3 a day are 16 workdays
    await hours.fill('4:36')
    await expect(form).toContainText('Until Tue 5 Jan 2027')
    await by.fill('2026-12-31')
    await expect(form).toContainText('6:35 a day for 7 workdays')
    await by.fill('2026-12-01')
    await expect(form).toContainText('Pick today or a later day')
    for (const silly of ['abc', '-4', '1e9', '٣', '::', '4:99']) {
      await hours.fill(silly)
      await expect(form).toContainText('Hours are written like 3 or 3:30')
      await expect(hours).toHaveAttribute('aria-invalid', 'true')
      await expect(form).not.toContainText(/NaN|Infinity|Invalid|undefined|null/)
    }
    await hours.fill('')
    await expect(form).toContainText('Not used up without hours')
    await hours.fill('0.01')
    await expect(form).toContainText('Not within 12 months')
    expect(await server(app, 'writes')).toEqual([])
    await cap(page, retail).getByRole('button', { name: /^What if/ }).click()
    await expect(form).toHaveCount(0)
    await expect(cap(page, retail)).toContainText('until Thu 24 Dec')

    // A failed read is said and retried; it is never shown as an unused cap.
    await change(app, { usageFail: true })
    await tab(page, 'Settings')
    await page.clock.setFixedTime(new Date('2026-12-23T08:06:00Z'))
    await openTeam(page)
    await expect.poll(async () => (await server<string[]>(app, 'usageCalls')).length).toBeGreaterThan(4)
    await expect(cap(page, retail)).toContainText('154:00 / 160:00')
  })
})

test('when the manager role is taken away, Team closes at once, also while it is loading', async () => {
  await withTeam(async (page, app) => {
    await change(app, { hold: true })
    await openTeam(page)
    await expect.poll(() => server<number>(app, 'active')).toBe(3)
    const asked = (await server<unknown[]>(app, 'hours')).length
    await app.evaluate(({ BrowserWindow }) => {
      process.env.HRS_SPRINT_E2E_ROLE = 'employee'
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send('app:trayOpened')
    })
    await expect(page.locator('.team')).toHaveCount(0)
    await expect(page.getByRole('tab', { name: 'Team', exact: true })).toHaveCount(0)
    await release(app)
    await expect.poll(() => server<number>(app, 'active')).toBe(0)
    await expect(page.locator('.team')).toHaveCount(0)
    // The people who were still waiting are not asked for.
    expect(await server<unknown[]>(app, 'hours')).toHaveLength(asked)
  })
})

hiddenTest('a regular employee has no Team, asks for nobody\'s hours, and still exports colleagues on shared projects', async () => {
  await withTeam(async (page, app) => {
    await expect(page.getByRole('tab', { name: 'Log', exact: true })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Team', exact: true })).toHaveCount(0)
    await expect(page.locator('.team')).toHaveCount(0)
    await tab(page, 'My month')
    await page.getByRole('button', { name: /^Export/ }).first().click()
    await expect(dialog(page).getByRole('button', { name: 'Export', exact: true })).toBeEnabled()
    const rows = await saveExport(page, app)
    // Dana and Omer share the payments project. The mobile app, internal work and other people's customers stay out.
    expect(new Set(rows.map(row => `${row.employee === 'Omer Katz' ? 'Omer' : 'own'} ${row.project}`))).toEqual(new Set(['own Payments', 'own פרויקט BI', 'Omer Payments']))
    expect(rows.find(row => row.employee === 'Omer Katz' && row.date === '2026-12-16')).toMatchObject({ from: '09:00', to: '13:00', comment: 'Half a day' })
    expect(await server(app, 'hours')).toEqual([])
  }, { role: 'employee' })
})

// Two projects have a cap. Choosing one of them asked the other cap for a task name it does not have, and the window was gone.
test('a project chosen in the filter keeps the screen and shows only its own cap', async () => {
  await withTeam(async page => {
    await openTeam(page)
    await expect(page.locator('.team-cap')).toHaveCount(2)
    await tab(page, 'Filter')
    await filterBox(page).getByLabel('Project or task').selectOption({ label: 'Payments · Orchid Bank' })
    await expect(page.locator('.team-cap')).toHaveCount(1)
    await expect(cap(page, 'Payments')).toBeVisible()
    await filterBox(page).getByLabel('Project or task').selectOption({ label: 'Architecture' })
    await expect(page.locator('.team-cap')).toHaveCount(2) // a cap belongs to a project, so a task hides none
  })
})

test('Everybody shows the days, the reports and the customers of the whole team, and says when somebody is not in it', async () => {
  await withTeam(async (page, app) => {
    await openTeam(page)
    const all = page.locator('.team-everybody')
    await expect(all).toContainText('508:00') // 117 + 121 + 135 + 135, also the hours that were not synced
    await head(page, 'Everybody').click()
    const details = page.getByRole('group', { name: 'Details of Everybody' })
    await expect(details.locator('.team-day')).toHaveCount(31)
    await expect(details.locator('.team-hours').filter({ hasText: retail })).toContainText('18:00')
    await expect(details).not.toContainText('Allocations')
    await details.getByRole('button', { name: /^Wed 9 Dec/ }).click()
    const day = details.getByRole('region', { name: 'Reports of Wed 9 Dec' })
    for (const name of ['Dana Levi', 'Omer Katz', 'נועה בר', 'E2E Manager']) await expect(day).toContainText(name)
    await tab(page, 'Filter')
    await filterBox(page).getByLabel('Person').selectOption({ label: 'Dana Levi' })
    await expect(all).toHaveCount(0) // one person is not a team
    await tab(page, 'Clear filter')
    await change(app, { fail: [people.omer] })
    await page.reload()
    await openTeam(page)
    await expect(all).toContainText('without 1 person')
  })
})

test('a cap of one task is named under its project, and at once when it is nearly used up', async () => {
  await withTeam(async (page, app) => {
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('supabase:getSharedFictiveTaskUsage')
      ipcMain.handle('supabase:getSharedFictiveTaskUsage', (_event, query: { taskIds: string[] }) => query.taskIds.map((taskId, index) => ({ taskId, usedSeconds: (index ? 5 : 8.5) * 3600, employees: [] })))
    })
    await page.reload()
    await openTeam(page)
    await tab(page, 'Projects')
    const row = (name: string) => page.getByRole('region', { name: 'Projects' }).locator('.tu-item').filter({ hasText: name }).first()
    await expect(row('Payments')).toContainText('Shared work 18:30 / 10:0085%')
    await expect(row(retail)).not.toContainText('Shared work 2')
    await row(retail).getByRole('button').first().click()
    await expect(row(retail)).toContainText('Task capsShared work 25:00 / 10:0050%')
  })
})
