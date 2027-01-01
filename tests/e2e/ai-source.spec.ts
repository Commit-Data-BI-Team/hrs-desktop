import { expect, test } from '@playwright/test'
import { buildSync } from 'esbuild'
import type { Page } from 'playwright'
import type { Query, Table } from '../../src/ai/contract'
import { change, defaultWork, people, server, withTeam } from './team-app'
import { hiddenTest } from './hidden-screens'

// What the app hands to Smart Log for questions about the data, taken from the running app: the tables that come out of it have the
// numbers of My month, Team and Log.
test.setTimeout(90_000)

const code = buildSync({ entryPoints: ['src/ai/look.ts'], bundle: true, write: false, format: 'iife', globalName: 'looked', footer: { js: 'window.looked = looked' }, logLevel: 'error' }).outputFiles[0].text
const DEC = { from: '2026-12-01', to: '2026-12-23' }
/** The answers to these questions from what Smart Log was drawn with last. That stands in React's own tree; what React notes on an element can be older. */
async function ask(page: Page, ...queries: Partial<Query>[]): Promise<Table[]> {
  await page.evaluate(code)
  return page.evaluate(queries => {
    const lookOf = (part: any): unknown => { for (let at = part; at; at = at.sibling) { const own = at.memoizedProps?.look, look = own?.month ? own : lookOf(at.child); if (look) return look } }
    const [, root] = Object.entries(document.getElementById('root')!).find(([name]) => name.startsWith('__reactContainer$'))! as [string, any]
    return (window as any).looked.lookUp(queries, lookOf(root.stateNode.current))
  }, queries.map(more => ({ about: 'reports', ...DEC, versusFrom: '', versusTo: '', customers: [], projects: [], tasks: [], people: [], words: '', by: '', only: '', list: false, ...more })))
}
const column = ({ head, rows }: Table, name: string) => { expect(head).toContain(name); return rows.map(row => row[head.indexOf(name)]) }
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click()
const flat = (texts: string[]) => texts.map(text => text.replace(/\s+/g, ' ').trim())

// The manager forgot the 21st, worked for customers on two days, and has hours on a day that is still to come.
const mine = (date: string, customer: string, project: string, task: string, from: string, to: string, comment: string) => ({ employeeId: people.manager, date, customer, project, task, from, to, comment, synced: true })
const work = () => [
  ...defaultWork().filter(({ employeeId, date }) => employeeId !== people.manager || !['2026-12-20', '2026-12-21', '2026-12-22'].includes(date)),
  mine('2026-12-20', 'Orchid Bank', 'Payments', 'Architecture', '09:00', '13:30', 'Plan of the ledger'), mine('2026-12-20', 'Globex', 'Website', 'Review', '13:30', '18:00', 'First look'),
  mine('2026-12-22', 'Orchid Bank', 'Payments', 'Architecture', '09:00', '12:15', 'Interfaces'), mine('2026-12-22', 'Commit', 'Management', 'One on one', '13:00', '16:00', 'Talks'),
  mine('2026-12-23', 'Globex', 'Website', 'Review', '08:00', '09:30', 'Second look'), mine('2026-12-27', 'Commit', 'Management', 'One on one', '09:00', '18:00', 'Planned'),
  mine('2026-11-03', 'Orchid Bank', 'Payments', 'Architecture', '09:00', '12:00', 'Interfaces'), mine('2026-11-04', 'Orchid Bank', 'Payments', 'Architecture', '09:00', '12:00', 'Interfaces')
]

hiddenTest('My month and Team show a manager the same numbers', async () => withTeam(async page => {
  await tab(page, 'My month')
  await expect(page.locator('.mm > section').first()).toContainText('days reported')
  const [month, projects, missing] = await ask(page, {}, { by: 'project' }, { about: 'days', only: 'missing' })
  await expect(page.locator('.mm .tu-big')).toHaveText(month.total[1])
  await expect(page.locator('.mm > section').first()).toContainText(`${month.total[month.head.indexOf('Days')]} days reported · ${missing.rows.length} day missing`)
  expect(column(missing, 'Day')).toEqual(['Mon 21 Dec'])
  await page.locator('.mm-row > button').filter({ hasText: 'Projects' }).first().click()
  const lines = page.locator('.mm-row .mm-line > button')
  await expect(lines).toHaveCount(projects.rows.length)
  expect(flat(await lines.allInnerTexts()).sort()).toEqual(projects.rows.map(([name, hours, share]) => `${name} ${hours}${share}`).sort())

  await tab(page, 'Team')
  await expect(page.locator('.team-person')).toHaveCount(4)
  await expect(page.locator('.team-cap')).not.toHaveCount(0)
  const [team, caps] = await ask(page, { about: 'team' }, { about: 'caps', from: '', to: '' })
  const shown = await page.locator('.team-person').evaluateAll(list => list.map(person => [person.querySelector('bdi')!.textContent!, person.querySelector('.tu-end')!.textContent!]))
  expect(team.rows.map(([name, hours]) => [name, hours]).sort()).toEqual(shown.sort())
  expect(Object.fromEntries(team.rows.map(row => [row[0], row[row.length - 1]]))).toEqual({ 'E2E Manager': '1', 'Dana Levi': '2', 'Omer Katz': '1', 'נועה בר': '0' })
  for (const [i, name] of column(caps, 'Project').entries()) if (column(caps, 'Kind')[i] === 'Project cap') {
    await expect(page.locator('.team-cap').filter({ hasText: name.split(' / ').pop()! }).locator('.tu-end').first()).toContainText(column(caps, 'Used')[i])
  }
}, { work: work() }))

test('Log counts the same meetings, also those that were reported in other words', async () => withTeam(async (page, app) => {
  const meeting = (subject: string, start: string, end: string, more = {}) => ({ subject, startTime: `2026-${start}:00`, endTime: `2026-${end}:00`, participants: '', attendeeEmails: [], attendanceEmails: [], attendanceCount: 0, ...more })
  await page.evaluate(({ december, november }) => {
    localStorage.setItem('hrs-meeting-excluded-subjects-v1', JSON.stringify({ '2026-12': ['lunch'] }))
    localStorage.setItem('hrs-report-customer-aliases-v1', JSON.stringify({ globex: 'Globex Europe' }))
    return window.hrs.setPreferences({
      meetingsCacheOwner: '', meetingClientMappings: { 'domain:orchid.example': 'Orchid Bank' },
      meetingsCache: { '2026-12': { updatedAt: '2026-12-23T08:00:00Z', meetings: december }, '2026-11': { updatedAt: '2026-11-30T08:00:00Z', meetings: november } }
    })
  }, {
    december: [
      meeting('Kickoff', '12-20 09:00', '12-20 13:30', { attendeeEmails: ['kim@orchid.example'] }), meeting('Talks', '12-22 13:00', '12-22 16:00'), meeting('Lunch', '12-22 12:15', '12-22 13:00'),
      meeting('Canceled: Weekly', '12-22 10:00', '12-22 11:00'), meeting('Design', '12-22 16:30', '12-22 17:00', { attendeeEmails: ['kim@orchid.example'] }), meeting('Demo', '12-24 10:00', '12-24 11:00')
    ],
    november: [meeting('Kickoff', '11-03 09:00', '11-03 12:00'), meeting('Retro', '11-04 13:00', '11-04 14:00')]
  })
  await page.reload()
  await expect(page.locator('.lo-boxes')).toContainText('1 to report')
  const list = { about: 'meetings' as const, list: true }, day = { from: '2026-12-22', to: '2026-12-22', list: true }
  const [open, all, worked] = await ask(page, { ...list, only: 'toReport' }, { ...list, to: '2026-12-31' }, day)
  expect(open.rows).toEqual([['Tue 22 Dec', '16:30–17:00', 'Design', 'Orchid Bank', '0:30']])
  expect(all.rows.map(row => [row[2], row[4]])).toEqual([['Kickoff', 'Reported'], ['Talks', 'Reported'], ['Design', 'To report'], ['Demo', 'Later']])
  expect(worked.rows).toEqual([['Tue 22 Dec', '09:00–12:15', 'Orchid Bank / Payments', 'Architecture', 'Interfaces', '3:15'], ['Tue 22 Dec', '13:00–16:00', 'Commit / Management', 'One on one', 'Talks', '3:00']])
  // A month that is not on the screen, whose days nobody asked for yet.
  const [november] = await ask(page, { ...list, from: '2026-11-01', to: '2026-11-30' })
  expect(november.rows.map(row => [row[2], row[4]])).toEqual([['Kickoff', 'Reported'], ['Retro', 'To report']])
  // Customers have the name of this device.
  expect(column((await ask(page, { by: 'customer' }))[0], 'Customer')).toEqual(['Commit', 'Orchid Bank', 'Globex Europe'])
  expect(await server(app, 'writes')).toEqual([])
}, { work: work(), noTimes: true }))

hiddenTest('nobody but a manager gets the hours of others, and what does not load is said', async () => {
  await withTeam(async page => {
    await tab(page, 'My month')
    await expect(page.locator('.mm > section').first()).toContainText('days reported')
    const [own, team, person] = await ask(page, {}, { about: 'team' }, { people: ['Omer'] })
    await expect(page.locator('.mm .tu-big')).toHaveText(own.total[1])
    for (const table of [team, person]) expect(table).toMatchObject({ head: [], rows: [], total: [], notes: ['Only a manager sees this.'] })
  }, { role: 'employee', work: work() })
  await withTeam(async (page, app) => {
    await expect(page.getByRole('tab', { name: 'Team', exact: true })).toBeVisible()
    await change(app, { fail: [people.dana], rowsFail: true, usageFail: true })
    const [team, reports, caps] = await ask(page, { about: 'team' }, { people: ['Omer'], list: true, from: '2026-12-22', to: '2026-12-23' }, { about: 'caps', from: '', to: '' })
    expect(column(team, 'Person').sort()).toEqual(['E2E Manager', 'Omer Katz', 'נועה בר'])
    expect(team.notes).toContain('Dana Levi did not load and is not counted.')
    expect(reports.notes).toContain('The projects, times and comments of December 2026 did not load.')
    expect(column(caps, 'Used')).toEqual(caps.rows.map(() => '—'))
    await change(app, { reportsFail: true })
    expect((await ask(page, {}))[0]).toMatchObject({ rows: [], notes: ['December 2026 did not load and is not counted.'] })
  }, { work: work() })
})

hiddenTest('My month leads to the field where it is asked', async ({}, info) => withTeam(async page => {
  const last = page.locator('.mm-last > button')
  await tab(page, 'My month')
  await expect(last).toHaveText(['Export', 'Ask'])
  await page.screenshot({ path: info.outputPath('ask.png') })
  await last.last().click()
  await expect(page.getByRole('tab', { name: 'Log', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByLabel('Describe work')).toBeFocused()
  await expect(page.getByLabel('Describe work')).toBeInViewport()
  await page.keyboard.type('כמה שעות עבדתי החודש?')
  await expect(page.getByLabel('Describe work')).toHaveValue('כמה שעות עבדתי החודש?')
}, { work: work() }))
