import { expect, test, type Page } from '@playwright/test'
import { _electron as electron, type ElectronApplication } from 'playwright'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { build } from 'vite'
import type { Route } from '../../src/smartLog'
import type { Harness, HarnessData, Report, WhileProbe } from './smart-harness'

// The real Smart Log panel in the app window, on its own and with invented data: the lists that one click on the Log
// screen asks for (the buttons belong to another part of that screen) and the fields of a draft.

const route = (taskId: number, customerName: string, projectName: string, name: string): Route =>
  ({ id: 'r' + taskId, taskId, taskValue: String(taskId), name, projectName, customerName, issue: '', alias: '', label: name })
const routes = [route(101, 'Acme Labs', 'Website revamp', 'Design sync'), route(102, 'Northwind', 'Core platform', 'Triage')]
const report = (from: string, to: string, hours_HHMM: string, taskId = 102): Report => ({ taskId, from, to, hours_HHMM, comment: 'שוטף' })
const full = report('09:00', '18:00', '09:00')
const short: Record<string, Report[]> = { '2026-12-10': [report('09:00', '15:00', '06:00')], '2026-12-13': [], '2026-12-17': [], '2026-12-22': [report('09:00', '15:30', '06:30')], '2026-12-23': [] }
const data: HarnessData = {
  today: '2026-12-23', month: '2026-12', routes,
  days: Array.from({ length: 31 }, (_, i) => {
    const date = `2026-12-${String(i + 1).padStart(2, '0')}`, work = new Date(date).getUTCDay() < 5, holiday = date === '2026-12-06'
    return { date, minWorkLog: work ? 9 : 0, isHoliday: holiday, reports: short[date] ?? (work && !holiday && date < '2026-12-23' ? [full] : []) }
  }),
  meetings: [
    { date: '2026-12-14', from: '10:00', to: '11:00', subject: 'Weekly review', customer: 'Acme Labs', logged: false, key: 'm1' },
    { date: '2026-12-15', from: '13:00', to: '13:30', subject: 'Hiring talk', logged: false, key: 'm2' },
    { date: '2026-12-16', from: '13:00', to: '13:30', subject: 'Reported already', logged: true, key: 'm3' },
    { date: '2026-12-29', from: '13:00', to: '13:30', subject: 'Next week', logged: false, key: 'm4' }
  ]
}

let app: ElectronApplication, page: Page, dir = '', code = ''
test.beforeAll(async () => {
  const made = await build({
    configFile: false, logLevel: 'silent', esbuild: { jsx: 'automatic' }, define: { 'process.env.NODE_ENV': '"production"' },
    build: { write: false, minify: false, lib: { entry: path.resolve('tests/e2e/smart-harness.tsx'), formats: ['iife'], name: 'smartHarness' } }
  })
  code = (Array.isArray(made) ? made : [made]).flatMap(part => ('output' in part ? part.output : []))
    .map(file => (file.type === 'chunk' ? file.code : '')).join('\n')
  dir = await mkdtemp(path.join(tmpdir(), 'hrs-smart-request-'))
  app = await electron.launch({ args: ['.', '--user-data-dir=' + dir], env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', E2E_USE_FILE: '1' } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  // The day of the data: in another year the app writes the year behind each date.
  await page.clock.setFixedTime(new Date(`${data.today}T15:00:00`))
  await page.evaluate(() => { window.confirm = () => true; return window.hrs.setTrayPinned(true) })
  await page.evaluate(code)
})
test.afterAll(async () => {
  await app?.close()
  await rm(dir, { recursive: true, force: true })
})

const smart = () => page.locator('#smart-harness')
const rows = () => smart().locator('.sbp-row')
const task = () => smart().getByLabel(/^Customer and task/)
const replace = () => smart().getByRole('group', { name: 'Replace unsaved work' })
const h = <T>(use: (harness: Harness) => T) => page.evaluate(`(${use})(window.harness)`) as Promise<T>
async function mount(patch: Partial<HarnessData> = {}) {
  await page.evaluate(next => (window as any).mountSmartLog(next), { ...data, ...patch })
  await expect(smart().getByRole('button', { name: 'Open Smart Log' })).toBeVisible()
}

test('Fill shows exactly the missing days, asks for the task once and logs what was reviewed', async () => {
  await mount()
  await h(x => x.ask('fill'))
  await expect(rows()).toHaveCount(4)
  await expect(rows().locator('b')).toHaveText(['Thu 10 Dec', 'Sun 13 Dec', 'Thu 17 Dec', 'Tue 22 Dec'])
  // 3 + 9 + 9 + 2:30 hours, the same as in the counter on the Log screen.
  await expect(smart().locator('.sbp-total')).toHaveText('23:30 total')
  await expect(rows().nth(0)).toContainText('15:00–18:00')
  await expect(rows().nth(3)).toContainText('15:30–18:00')
  await expect(smart().getByText('December: 2 days without a report, 2 days with too few hours.')).toBeVisible()
  // Nothing is chosen silently.
  await expect(task()).toHaveCount(1)
  await expect(task()).toHaveValue('')
  await expect(smart().locator('.sbp-go')).toBeDisabled()
  // The task that is used most comes first.
  await expect(task().locator('option')).toHaveText([/Choose a task/, /Triage/, /Design sync/])
  await task().selectOption('r102')
  // One day differs, one day was not worked.
  await rows().nth(1).locator('.sbp-toggle').click()
  await rows().nth(1).getByRole('combobox', { name: 'Customer and task', exact: true }).selectOption('r101')
  await smart().getByLabel('Include Thu 17 Dec').uncheck()
  await smart().getByRole('button', { name: 'Log 3 reports' }).click()
  await expect(smart().getByText('All 3 reports saved.')).toBeVisible()
  expect(await h(x => x.sent.map(f => [f.date, f.from, f.to, f.route.taskId, f.comment]))).toEqual([
    ['2026-12-10', '15:00', '18:00', 102, 'שוטף'], ['2026-12-13', '09:00', '18:00', 101, 'שוטף'], ['2026-12-22', '15:30', '18:00', 102, 'שוטף']
  ])
})

test('the meetings list has the subject as comment and fills in only what is known', async () => {
  await mount()
  await h(x => x.ask('meetings'))
  await expect(rows()).toHaveCount(2)
  await expect(rows().nth(0)).toContainText('Acme Labs')
  await expect(rows().nth(0)).toContainText('Weekly review')
  await expect(rows().nth(1)).toContainText('No task yet')
  // The whole day is reported on Triage already, so this task would be the same hours twice.
  await task().selectOption('r102')
  await expect(rows().nth(1).locator('.sbp-tag')).toHaveText('overlaps same task in HRS')
  await expect(smart().locator('.sbp-go')).toBeDisabled()
  await task().selectOption('r101')
  await expect(rows().nth(1).locator('.sbp-tag')).toHaveText('overlaps other work')
  await smart().getByRole('button', { name: 'Log 2 reports' }).click()
  await expect(smart().getByText('All 2 reports saved.')).toBeVisible()
  expect(await h(x => x.sent.map(f => [f.date, f.from, f.to, f.route.taskId, f.comment, f.meeting]))).toEqual([
    ['2026-12-14', '10:00', '11:00', 101, 'Weekly review', 'm1'], ['2026-12-15', '13:00', '13:30', 101, 'Hiring talk', 'm2']
  ])
})

test('each click is handled once, and unsaved work is replaced only after a yes', async () => {
  await mount()
  await h(x => x.ask('fill'))
  await expect(rows()).toHaveCount(4)
  await h(x => x.redraw())
  await h(x => x.setOpen(false))
  await h(x => x.setOpen(true))
  await expect(rows()).toHaveCount(4)
  expect(await h(x => x.reads)).toBe(1)
  // An untouched list is simply replaced by the next one.
  await h(x => x.ask('meetings'))
  await expect(rows()).toHaveCount(2)
  await expect(replace()).toHaveCount(0)
  // A task was chosen: this is work now.
  await task().selectOption('r101')
  await h(x => x.ask('fill'))
  await expect(replace()).toContainText('Replace what is here with the missing hours of December?')
  await expect(smart().locator('.sbp-go')).toBeDisabled()
  await replace().getByRole('button', { name: 'Keep my work' }).click()
  await expect(rows()).toHaveCount(2)
  await expect(task()).toHaveValue('r101')
  await expect(smart().locator('.sbp-go')).toBeEnabled()
  await h(x => x.ask('fill'))
  await replace().getByRole('button', { name: 'Replace', exact: true }).click()
  await expect(rows()).toHaveCount(4)
  await expect(task()).toHaveValue('')

  // The same for a sentence that was typed but not read yet.
  await mount()
  await h(x => x.setOpen(true))
  await smart().getByLabel('Describe work').fill('Acme 9-11, prepared slides')
  await h(x => x.ask('meetings'))
  await expect(replace()).toContainText('Replace what is here with the unreported meetings of December?')
  await expect(smart().getByLabel('Describe work')).toHaveValue('Acme 9-11, prepared slides')
  expect(await h(x => x.sent)).toEqual([])
})

test('a request never disturbs a running save', async () => {
  await mount()
  await h(x => { x.ask('meetings'); x.hold = true })
  await task().selectOption('r101')
  await smart().getByRole('button', { name: 'Log 2 reports' }).click()
  await expect(smart().getByText('Saving 1 of 2')).toBeVisible()
  await h(x => x.ask('fill'))
  await expect(replace().getByRole('button', { name: 'Replace', exact: true })).toBeDisabled()
  await expect(rows()).toHaveCount(2)
  await h(x => { x.hold = false; x.release() })
  await expect(smart().getByText('All 2 reports saved.')).toBeVisible()
  // The result is read first. Only then the new list may take its place.
  await replace().getByRole('button', { name: 'Replace', exact: true }).click()
  await expect(rows()).toHaveCount(4)
  expect(await h(x => x.sent.length)).toBe(2)
})

test('a request waits for the tasks, and one that was closed before never starts later', async () => {
  await mount({ routes: [] })
  await h(x => { x.setBusy(true); x.ask('fill') })
  await expect(smart().getByText('Waiting for HRS…')).toBeVisible()
  expect(await h(x => x.reads)).toBe(0)
  await smart().getByRole('button', { name: 'Close Smart Log' }).click()
  await page.evaluate(next => (window as any).harness.setRoutes(next), routes)
  await h(x => { x.setBusy(false); x.setOpen(true) })
  await expect(smart().getByLabel('Describe work')).toBeVisible()
  await expect(rows()).toHaveCount(0)
  expect(await h(x => x.reads)).toBe(0)
  await h(x => x.ask('fill'))
  await expect(rows()).toHaveCount(4)

  await mount({ days: data.days.map(day => ({ ...day, reports: day.minWorkLog ? [full] : [] })), meetings: [] })
  await h(x => x.ask('fill'))
  await expect(smart().getByText('No hours are missing in December.')).toBeVisible()
  await h(x => x.ask('meetings'))
  await expect(smart().getByText('No meetings to report in December.')).toBeVisible()
  await expect(rows()).toHaveCount(0)
})

test('hours changed by hand win over the length in the text, and an open end follows the start', async () => {
  const field = (name: string) => smart().getByLabel(name, { exact: true })
  const log = () => smart().getByRole('button', { name: 'Log work', exact: true })
  const preview = async (sentence: string) => {
    await smart().getByLabel('Describe work').fill(sentence)
    await smart().getByRole('button', { name: 'Preview', exact: true }).click()
    await expect(log()).toBeVisible()
  }
  await mount()
  await h(x => x.setOpen(true))
  await preview('Acme 9-11, slides')
  await expect(smart().getByText('Wed 23 Dec will have 2:00 of 9:00', { exact: true })).toBeVisible()
  await field('End').fill('11:30')
  await expect(smart().getByText('Wed 23 Dec will have 2:30 of 9:00', { exact: true })).toBeVisible()
  await log().click()
  await expect(smart().getByText('Report saved.')).toBeVisible()
  expect(await h(x => x.sent.map(f => [f.date, f.from, f.to, f.comment]))).toEqual([['2026-12-23', '09:00', '11:30', 'slides']])

  // The text says how long, but not when it began. Another length is told, and it is the user's choice.
  await preview('Acme until 11, 3 hours')
  await expect(smart().getByText('Still needed: a start time. The text says 3:00 h.')).toBeVisible()
  await expect(log()).toBeDisabled()
  await field('Start').fill('09:00')
  await expect(smart().getByText('will have 2:00 of 9:00. The text says 3:00 h.')).toBeVisible()
  await expect(log()).toBeEnabled()
  await field('Start').fill('08:00')
  await expect(smart().getByText('Wed 23 Dec will have 3:00 of 9:00', { exact: true })).toBeVisible()

  // While the start is typed, the end keeps its distance. An end set by hand stays.
  await preview('Acme 45/13 3 hours')
  await expect(smart().getByText('The date in the text was not understood. Choose it.')).toBeVisible()
  await field('Date').fill('2026-12-22')
  await field('Start').fill('08:03')
  await field('Start').fill('08:30')
  await expect(field('End')).toHaveValue('11:30')
  await field('End').fill('12:00')
  await field('Start').fill('09:00')
  await expect(field('End')).toHaveValue('12:00')
})

test('the answer to "which week" counts for every line of a list and never lands in a comment', async () => {
  await mount()
  await h(x => x.setOpen(true))
  await smart().getByLabel('Describe work').fill('Acme Sunday 9-12, comment: slides\nNorthwind Thursday 13-17, comment: backlog')
  await smart().getByRole('button', { name: 'Preview', exact: true }).click()
  const ask = smart().getByRole('group', { name: 'Smart Log question' })
  await expect(ask).toContainText('Which week do you mean?')
  await expect(ask.locator('.sl-choices button')).toHaveText(['This week, 20–24 Dec', 'Last week, 13–17 Dec'])
  await ask.getByRole('button', { name: 'Last week, 13–17 Dec' }).click()
  await expect(rows().locator('b')).toHaveText(['Sun 13 Dec', 'Thu 17 Dec'])
  await expect(rows().nth(0)).toContainText('slides')
  await smart().getByRole('button', { name: 'Log 2 reports' }).click()
  await expect(smart().getByText('All 2 reports saved.')).toBeVisible()
  expect(await h(x => x.sent.map(f => [f.date, f.from, f.to, f.route.taskId, f.comment]))).toEqual([
    ['2026-12-13', '09:00', '12:00', 101, 'slides'], ['2026-12-17', '13:00', '17:00', 102, 'backlog']
  ])
})

test('a typed correction changes the fields of one draft, can be undone, and a suggested answer completes a question', async () => {
  const field = (name: string) => smart().getByLabel(name, { exact: true }), change = () => smart().getByLabel('Change it')
  const fix = async (text: string) => { await change().fill(text); await change().press('Enter') }
  await mount()
  await h(x => x.setOpen(true))
  await smart().getByLabel('Describe work').fill('Acme yesterday 9-11, slides')
  await smart().getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(field('End')).toHaveValue('11:00')
  await fix('add 30 minutes')
  await expect(field('End')).toHaveValue('11:30')
  await expect(rows()).toHaveCount(0)
  await fix('לא אתמול, שלשום')
  await expect(field('Date')).toHaveValue('2026-12-21')
  await fix('move to Northwind')
  await expect(task()).toHaveValue('r102')
  await expect(field('Draft comment')).toHaveValue('slides')
  await smart().getByRole('button', { name: 'Undo last change' }).click()
  await expect(task()).toHaveValue('r101')
  await expect(field('End')).toHaveValue('11:30')
  // Several reports: the app asks what is meant, and a click on an answer is enough.
  await smart().getByLabel('Describe work').fill('Acme from 2026-12-20 to 2026-12-22 9-17')
  await smart().getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(rows()).toHaveCount(3)
  await fix('6 hours')
  await smart().getByRole('group', { name: 'Smart Log question' }).getByRole('button', { name: 'In total', exact: true }).click()
  await expect(smart().locator('.sbp-total')).toHaveText('6:00 total')
  await fix('add 30 minutes')
  await smart().getByRole('group', { name: 'Smart Log question' }).getByRole('button', { name: 'Each day', exact: true }).click()
  await expect(smart().locator('.sbp-total')).toHaveText('7:30 total')
  // An answer that is a whole sentence stands on its own: behind "remove Northwind 14-15" it would remove the report.
  await smart().getByLabel('Describe work').fill('today Acme 9-12, Northwind 13-17')
  await smart().getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(smart().locator('.sbp-total')).toHaveText('7:00 total')
  await fix('remove Northwind 14-15')
  await smart().getByLabel('Your answer').fill('Northwind 13-14')
  await smart().getByRole('button', { name: 'Answer', exact: true }).click()
  await expect(smart().locator('.sbp-total')).toHaveText('4:00 total')
  await expect(rows()).toHaveCount(2)
})

/** The page of a phone, built anew as after it was thrown away. */
const start = async (today: string) => {
  await page.evaluate(() => { document.documentElement.dataset.shell = 'web' })
  await page.evaluate(code)
  await mount({ today })
  await h(x => x.setOpen(true))
}
const hide = (hidden: boolean) => page.evaluate(now => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => now })
  document.dispatchEvent(new Event('visibilitychange'))
}, hidden)
const window_ = async () => {
  await page.evaluate(() => { delete document.documentElement.dataset.shell; delete (document as any).hidden; sessionStorage.clear() })
  await page.evaluate(code)
}
test('a text that a phone puts aside overnight comes back with its day', async () => {
  try {
    await start('2026-12-22')
    await smart().getByLabel('Describe work').fill('Acme 9-11, prepared slides')
    await hide(true)
    await start('2026-12-23')
    await expect(smart().getByLabel('Describe work')).toHaveValue('Acme 9-11, prepared slides')
    await smart().getByRole('button', { name: 'Preview', exact: true }).click()
    await smart().getByRole('group', { name: 'Smart Log question' }).getByRole('button', { name: 'Tue 22 Dec', exact: true }).click()
    await expect(smart().getByLabel('Date', { exact: true })).toHaveValue('2026-12-22')
    // A text that an older version put aside has no day.
    await page.evaluate(() => sessionStorage.setItem('hrs-typed-smart-log', 'Acme 9-12, notes'))
    await start('2026-12-23')
    await expect(smart().getByLabel('Describe work')).toHaveValue('Acme 9-12, notes')
  } finally { await window_() }
})

test('a draft and a list come back as they were left when a phone threw the page away', async () => {
  const again = async () => { await hide(true); await start('2026-12-23') }
  try {
    await start('2026-12-23')
    await smart().getByLabel('Describe work').fill('Acme 9-10, slides')
    await smart().getByRole('button', { name: 'Preview', exact: true }).click()
    await smart().getByLabel('Draft comment').fill('typed by hand')
    await smart().getByLabel('End', { exact: true }).fill('11:15')
    await smart().getByLabel(/^Change it/).fill('until 12')
    await again()
    await expect(smart().getByLabel('Describe work')).toHaveValue('Acme 9-10, slides')
    await expect(smart().getByLabel('Draft comment')).toHaveValue('typed by hand')
    await expect(smart().getByLabel('End', { exact: true })).toHaveValue('11:15')
    await expect(smart().getByLabel(/^Change it/)).toHaveValue('until 12')

    await smart().getByLabel(/^Change it/).fill('')
    await smart().getByLabel('Describe work').fill('Acme from 2026-12-20 to 2026-12-22 9-10')
    await smart().getByRole('button', { name: 'Preview', exact: true }).click()
    await expect(rows()).toHaveCount(3)
    const ticks = () => smart().getByRole('checkbox', { name: /^Include / })
    await expect(ticks().first()).toBeEnabled()
    const first = await ticks().first().isChecked()
    await ticks().first().setChecked(!first)
    await again()
    await expect(rows()).toHaveCount(3)
    await expect(ticks().first()).toBeEnabled()
    expect(await ticks().first().isChecked()).toBe(!first)
  } finally { await window_() }
})

test('the task list is built only while Smart Log needs it', async () => {
  const probe = async (next: Parameters<WhileProbe['set']>[0] = {}) => {
    await page.evaluate(patch => (window as any).probe.set(patch), next)
    await page.evaluate(() => new Promise(done => setTimeout(done, 30)))
    return page.evaluate(() => {
      const { built, list, none } = (window as any).probe as WhileProbe
      return { built, list, none: list === none }
    })
  }
  await page.evaluate(() => (window as any).mountWhile())
  await expect.poll(() => page.evaluate(() => !!(window as any).probe.list)).toBe(true)
  // Closed: nothing is built, whatever is loaded, and the empty list is always the same one.
  expect(await probe({ input: 2 })).toEqual({ built: 0, list: [], none: true })
  // On screen it follows the app. On another tab or in a hidden window it stays, without new work.
  expect(await probe({ on: true, keep: true })).toEqual({ built: 1, list: [2], none: false })
  expect(await probe({ input: 3 })).toEqual({ built: 2, list: [3], none: false })
  expect(await probe({ on: false, input: 4 })).toEqual({ built: 2, list: [3], none: false })
  expect(await probe({ input: 5 })).toEqual({ built: 2, list: [3], none: false })
  expect(await probe({ on: true })).toEqual({ built: 3, list: [5], none: false })
  expect(await probe({ on: false, keep: false })).toEqual({ built: 3, list: [], none: true })
})
