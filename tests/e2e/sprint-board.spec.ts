import { expect, type Page } from '@playwright/test'
import { _electron as electron, type ElectronApplication } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { hiddenTest as test } from './hidden-screens'

async function launch(role?: string) {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-sprint-tray-'))
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${userDataDir}`],
    env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', HRS_SPRINT_E2E_ROLE: role, E2E_USE_FILE: '1' }
  })
  return { app, userDataDir }
}

/** The fields and the four columns: the board itself, not only its tab. */
async function expectBoard(tray: Page) {
  await expect(tray.getByRole('textbox', { name: 'Sprint', exact: true })).toBeVisible()
  await expect(tray.getByRole('radiogroup', { name: 'Status' }).getByRole('radio')).toHaveCount(4)
}

test('Sprint board remains inside Tray and cannot open the large Main page', async () => {
  const { app, userDataDir } = await launch()
  try {
    const tray = await app.firstWindow()
    await tray.waitForLoadState('domcontentloaded')
    await tray.getByRole('tab', { name: 'Sprint', exact: true }).click()
    await expectBoard(tray)
    await expect(tray.getByRole('button', { name: 'Expand' })).toHaveCount(0)
    const opening = await tray.evaluate(async () => ({
      main: await window.hrs.openMainWindow(),
      sprint: await window.hrs.openSprintWindow(),
      reports: await window.hrs.openReportsWindow(),
      settings: await window.hrs.openSettingsWindow(),
      meetings: await window.hrs.openMeetingsWindow(),
      floating: await window.hrs.openFloatingTimer()
    }))
    expect(opening).toEqual({ main: true, sprint: false, reports: false, settings: false, meetings: false, floating: false })
    await tray.waitForTimeout(150)
    expect(app.windows()).toHaveLength(1)
    expect(new URL(tray.url()).searchParams.get('tray')).toBe('1')
  } finally {
    await app.close()
    await fs.rm(userDataDir, { recursive: true, force: true })
  }
})

test('employee can read the Tray Sprint board without seeing edit controls', async () => {
  const { app, userDataDir } = await launch('employee')
  try {
    const tray = await app.firstWindow()
    await tray.waitForLoadState('domcontentloaded')
    await tray.getByRole('tab', { name: 'Sprint', exact: true }).click()
    await expectBoard(tray)
    await expect(tray.locator('.sprint-head')).not.toContainText('drag')
    await expect(tray.locator('[data-issue-key]').first()).toBeVisible()
    await expect(tray.locator('[data-issue-key][draggable="true"]')).toHaveCount(0)
    await expect(tray.getByRole('button', { name: 'Expand' })).toHaveCount(0)
    expect(app.windows()).toHaveLength(1)
  } finally {
    await app.close()
    await fs.rm(userDataDir, { recursive: true, force: true })
  }
})

/** An invented sprint with six issues in progress. `sprintDemo` in the main process says what Jira and Supabase answer. */
const installDemo = (app: ElectronApplication) =>
  app.evaluate(({ ipcMain }) => {
    const mock = (channel: string, fn: (...args: any[]) => unknown) => {
      ipcMain.removeHandler(channel)
      ipcMain.handle(channel, async (_event, ...args) => {
        if (state.hold[channel]) await new Promise<void>(done => state.waiting.push(done))
        if (state.fail[channel]) throw new Error(state.fail[channel])
        return fn(...args)
      })
    }
    const hour = 3600
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString()
    const task = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
    // Hours of this sprint and of all months per task; task 3 has no answer for all months at first.
    const state = ((globalThis as any).sprintDemo = {
      sprint: { 1: 2, 2: 1.5, 3: 1, 4: 1, 5: 0.5 } as Record<number, number>,
      all: { 1: 7, 2: 5.5, 4: 2, 5: 0.5 } as Record<number, number>,
      budget: { 1: 8, 2: 4, 3: 8, 4: null, 5: 0 } as Record<number, number | null>,
      status: {} as Record<number, 'todo' | 'indeterminate' | 'done'>,
      confirmed: {} as Record<number, string | null>,
      /** Who else has to confirm: people who reported before this sprint, and when they did. */
      others: {} as Record<string, string | null>,
      answer: 'ok' as 'ok' | 'fail' | 'wait',
      waiting: [] as (() => void)[],
      /** What a call is refused with, as the service says it. */
      fail: {} as Record<string, string>,
      /** Calls that are answered only when `waiting` is let go. */
      hold: {} as Record<string, boolean>,
      calls: [] as unknown[][]
    })
    const issue = (n: number, summary: string, hours: number) => {
      const statusCategoryKey = state.status[n] ?? 'indeterminate'
      const statusName = { todo: 'To Do', indeterminate: 'In Progress', done: 'Done' }[statusCategoryKey]
      return { key: `DEMO-${n}`, summary, statusName, statusCategoryKey, assigneeName: 'Noa Levi', timespent: 0, estimateSeconds: hours * hour }
    }
    mock('jira:getStatus', () => ({
      configured: true, hasCredentials: true, email: 'demo@example.invalid', baseUrl: 'https://demo.example.invalid', projectKey: 'DEMO', projectKeys: ['DEMO'], projectName: 'Demo'
    }))
    mock('jira:getBoards', () => [{ id: 7, name: 'Demo board', type: 'scrum', projectKey: 'DEMO' }])
    mock('jira:getSprints', () => [
      { id: 70, name: 'Demo sprint 7', state: 'active', goal: 'Invented goal', startDate: day(-9), endDate: day(4), originBoardId: 7 }
    ])
    mock('jira:getBacklogIssues', () => [])
    mock('jira:getSprintIssues', () => [
      issue(1, 'Nearly used up', 0), issue(2, 'Over its budget', 0), issue(3, 'Total unknown', 0),
      issue(4, 'Only a Jira estimate', 3), issue(5, 'Budget of zero', 0), issue(6, 'Not a shared task', 5)
    ])
    mock('jira:getSprintIssueDetails', (issueKey: string) => ({
      issueKey, description: 'First line of an invented description\nSecond line of it',
      attachments: [1, 2, 3].map(n => ({ id: String(n), name: `drawing-${n}.png`, mimeType: 'image/png', previewDataUrl: null })),
      comments: [1, 2].map(n => ({ id: `c${n}`, authorName: 'Noa Levi', text: `Invented comment ${n}`, createdAt: day(-n) }))
    }))
    mock('jira:startSprintIssue', (key: string) => { state.calls.push(['start', key]); state.status[Number(key.slice(5))] = 'indeterminate'; return true })
    mock('jira:completeSprintIssueByConsensus', (payload: any) => { state.calls.push(['done', payload.issueKey]); state.status[Number(payload.issueKey.slice(5))] = 'done'; return true })
    const allTime = (start: string) => start < '2000-01-01'
    mock('supabase:getSprintTaskUsage', (query: any) =>
      query.issueKeys.filter((key: string) => key !== 'DEMO-6').map((key: string) => {
        const n = Number(key.slice(5))
        const usedSeconds = ((allTime(query.startDate) ? state.all[n] : state.sprint[n]) ?? 0) * hour
        const budget = state.budget[n]
        return {
          issueKey: key, taskId: task(n), taskName: key, usedSeconds, budgetSeconds: budget === null ? null : budget * hour,
          employees: [
            { employeeId: 2, employeeName: 'Noa Levi', seconds: usedSeconds, completedAt: state.confirmed[n] ?? null },
            ...Object.entries(state.others).map(([employeeName, completedAt], i) => ({ employeeId: 3 + i, employeeName, seconds: 0, completedAt }))
          ],
          completionAvailable: true, completionRequiredCount: 1 + Object.keys(state.others).length,
          completionCount: [state.confirmed[n], ...Object.values(state.others)].filter(Boolean).length
        }
      }))
    mock('supabase:setSprintTaskCompletion', (payload: any) => {
      const completedAt = payload.completed ? day(0) : null
      state.calls.push(['confirm', payload.taskId.slice(-1), payload.completed])
      state.confirmed[Number(payload.taskId.slice(-1))] = completedAt
      return { completedAt }
    })
    mock('supabase:getSharedFictiveTaskUsage', async (query: any) => {
      const answer = Object.entries(allTime(query.startDate) ? state.all : state.sprint)
        .filter(([n]) => query.taskIds.includes(task(Number(n))))
        .map(([n, hours]) => ({ taskId: task(Number(n)), usedSeconds: hours * hour, contributorCount: 2, lastReportedAt: null, employees: [] }))
      if (state.answer === 'fail') throw new Error('offline')
      if (state.answer === 'wait') await new Promise<void>(done => state.waiting.push(done))
      return answer
    })
  })

type Demo = {
  app: ElectronApplication
  tray: Page
  /** Another answer of Jira or Supabase: single values of a list are added to it. */
  change: (patch: Record<string, unknown>) => Promise<void>
  calls: () => Promise<unknown[][]>
  row: (n: number) => ReturnType<Page['locator']>
  toggle: (n: number) => Promise<void>
}

/** The Sprint tab of an employee, or of a manager, with the invented sprint. `before` runs ahead of the first look at it. */
async function withDemo(body: (demo: Demo) => Promise<void>, options: { role?: string; before?: (demo: Demo) => Promise<void> } = {}) {
  const { app, userDataDir } = await launch(options.role ?? 'employee')
  try {
    const tray = await app.firstWindow()
    await tray.waitForLoadState('domcontentloaded')
    await installDemo(app)
    const row = (n: number) => tray.locator(`[data-issue-key="DEMO-${n}"]`)
    const demo: Demo = {
      app, tray, row,
      change: patch =>
        app.evaluate((_electron, patch) => {
          const state = (globalThis as any).sprintDemo
          for (const [key, value] of Object.entries(patch)) {
            state[key] = value !== null && typeof value === 'object' && Object.keys(value).length ? { ...state[key], ...value } : value
          }
        }, patch),
      calls: () => app.evaluate(() => (globalThis as any).sprintDemo.calls.splice(0)),
      toggle: n => row(n).locator('.tu-open').click()
    }
    await options.before?.(demo)
    await tray.reload()
    await tray.evaluate(() => window.hrs.setTrayPinned(true))
    await tray.getByRole('tab', { name: 'Sprint', exact: true }).click()
    await body(demo)
  } finally {
    await app.close()
    await fs.rm(userDataDir, { recursive: true, force: true })
  }
}

// A budget covers the whole task, so everything ever reported on it counts and not only the hours of this sprint.
test('a sprint row subtracts all reported hours of the task and says so when they are unknown', () => withDemo(async ({ app, tray, change, row, toggle }) => {
  const refresh = () => tray.getByRole('button', { name: 'Refresh', exact: true }).click()
  const hours = (n: number) => row(n).locator('.sprint-issue-hours')

  // 8h budget: 5h were reported before this sprint and 2h in it, so 1h is left and not 6h.
  await toggle(1)
  await expect(row(1)).toContainText('1:00 left')
  await expect(row(1)).not.toContainText('6:00 left')
  await expect(row(1)).toContainText('7:00 / 8:00')
  await expect(row(1).getByRole('meter')).toHaveAttribute('aria-valuetext', /7:00 \/ 8:00.*88%/)
  // What was reported during the sprint, and by whom, is still said in the row.
  await expect(hours(1)).toHaveText('2:00')
  await expect(row(1).getByLabel('Noa Levi reported 2:00')).toBeVisible()
  // More than the budget is said without opening the row. Only one row is open at a time.
  await expect(row(2)).toContainText('1:30 over budget')
  await toggle(2)
  await expect(tray.locator('.sprint-issue-details')).toHaveCount(1)
  await expect(row(2)).toContainText('5:30 / 4:00')
  await expect(row(2).getByRole('meter')).toHaveAttribute('aria-valuenow', '100')
  // An unknown total is said in words: no number is left over and no bar looks empty or full.
  await toggle(3)
  await expect(row(3)).toContainText('Unavailable, budget 8:00')
  await expect(row(3)).not.toContainText(/left|over/)
  await expect(row(3).getByRole('meter')).toHaveCount(0)
  // Without a budget the Jira estimate of the whole issue counts, also against all hours.
  await toggle(4)
  await expect(row(4)).toContainText(/Jira estimate used, all months\s*2:00 \/ 3:00/)
  await expect(row(4)).toContainText('1:00 left')
  await toggle(5)
  await expect(row(5)).toContainText(/no budget\s*0:30/)
  await expect(row(5).getByRole('meter')).toHaveCount(0)
  await toggle(6)
  await expect(row(6)).toContainText('Not linked to a shared task')
  await expect(row(6)).toContainText(/Jira estimate\s*5:00/)
  // Several issues in one column scroll; they are not squeezed until only their key is left. A row that opens stands still first.
  await expect.poll(() => tray.locator('[data-issue-key]').evaluateAll(rows => rows.filter(row => row.scrollHeight > row.clientHeight + 1).length)).toBe(0)

  // What Jira knows of an issue opens in its row, with room between the lines.
  const details = row(6).locator('.sprint-issue-details')
  await expect(details).toContainText('Invented comment 2')
  const room = await details.evaluate(element => {
    const lines = Array.from(element.querySelectorAll(':scope > section > *, :scope > div'))
    const rows = lines.map(line => line.getBoundingClientRect()).sort((a, b) => a.top - b.top)
    const gaps: number[] = []
    let bottom = rows[0].bottom
    for (const row of rows.slice(1)) {
      if (row.top >= bottom - 1) gaps.push(row.top - bottom) // the same line otherwise
      bottom = Math.max(bottom, row.bottom)
    }
    const round = (value: number) => Math.round(value * 10) / 10
    const inComments = Array.from(element.querySelectorAll('.sprint-comment')).map(comment =>
      round(comment.children[1].getBoundingClientRect().top - comment.children[0].getBoundingClientRect().bottom))
    const heights = Array.from(element.querySelectorAll('.sprint-detail-description, .sprint-comment > *')).map(line => {
      const style = getComputedStyle(line)
      return Math.round((parseFloat(style.lineHeight) / parseFloat(style.fontSize)) * 100) / 100
    })
    return { gaps: gaps.length, least: round(Math.min(...gaps)), inComments, lineHeight: Math.min(...heights) }
  })
  expect(room.gaps).toBeGreaterThanOrEqual(7)
  expect(room.least).toBeGreaterThanOrEqual(8)
  expect(room.inComments).toHaveLength(2)
  expect(Math.min(...room.inComments)).toBeGreaterThanOrEqual(4) // who wrote it and the text belong together
  expect(room.lineHeight).toBeGreaterThanOrEqual(1.5)

  const header = tray.locator('.sprint-head')
  await expect(header).toContainText(/\d+ \w{3}.* · 4 days left/)
  await expect(header).toContainText(/Hours this sprint\s*6:00/)
  // One total is missing, so the sum of the whole tasks is unknown and not merely lower.
  await expect(header).toContainText(/Budget used, all months\s*Unavailable, budget 23:00/)
  await toggle(3)
  await change({ all: { 3: 4 } })
  await refresh()
  await expect(row(3)).toContainText('4:00 left')
  await expect(header).toContainText(/Budget used, all months\s*18:30 \/ 23:00/)

  // While a changed total is on its way the old number is gone and nothing is guessed.
  await toggle(1)
  await change({ sprint: { 1: 3 }, all: { 1: 8 }, answer: 'wait' })
  await refresh()
  await expect(hours(1)).toHaveText('3:00')
  await expect(row(1)).toContainText('… / 8:00')
  await expect(row(1)).not.toContainText('left')
  await expect(row(2)).toContainText('1:30 over budget')
  await app.evaluate(() => (globalThis as any).sprintDemo.waiting.forEach((done: () => void) => done()))
  await expect(row(1)).toContainText(/8:00 \/ 8:00\s*Used up/)

  await change({ answer: 'fail' })
  await refresh()
  await expect(row(1)).toContainText('Unavailable, budget 8:00')
  await expect(hours(1)).toHaveText('3:00')
  await expect(tray.locator('[data-issue-key]').filter({ hasText: /left|over budget|Used up/ })).toHaveCount(0)
}))

test('an open issue stays open while the board is read again every minute', () => withDemo(async ({ tray, change, row, toggle }) => {
  await toggle(1)
  await expect(row(1)).toContainText('Invented comment 2')
  await expect(row(1).locator('.tu-open')).toBeFocused()
  await row(1).evaluate(element => { (window as any).openRow = element.querySelector('.sprint-issue-details') })
  await change({ sprint: { 1: 4 }, all: { 1: 9 } })
  await tray.clock.runFor(61_000)
  await expect(row(1).locator('.sprint-issue-hours')).toHaveText('4:00')
  await expect(row(1)).toContainText('1:00 over')
  await expect(row(1)).toContainText('Invented comment 2')
  // It was not drawn anew: the same element, and the keyboard is where it was.
  expect(await row(1).evaluate(element => (window as any).openRow === element.querySelector('.sprint-issue-details'))).toBe(true)
  await expect(row(1).locator('.tu-open')).toBeFocused()
  await expect(tray.getByRole('button', { name: 'Refresh', exact: true })).toBeVisible()
}, { before: async ({ tray }) => { await tray.clock.install() } }))

test('work is started and marked done in the row, undone with the same button, and the keyboard goes on', () => withDemo(async ({ tray, change, calls, row, toggle }) => {
  const column = (name: string) => tray.getByRole('radio', { name: new RegExp(`^${name}`) })
  const said = tray.locator('.sprint-said')
  await expect(column('In progress')).toHaveText('In progress 5')
  await column('To do').click()
  await expect(column('To do')).toHaveText('To do 1')
  await toggle(1)
  await row(1).getByRole('button', { name: 'Start work' }).focus()
  await tray.keyboard.press('Enter')
  await expect(said).toHaveText('DEMO-1 is in progress now')
  await expect(tray.getByText('Nothing left to start.')).toBeVisible()
  await expect(said).toBeFocused() // the pressed row is gone from here
  expect(await calls()).toEqual([['start', 'DEMO-1']])

  // Two people reported hours, one of them before this sprint: the first confirmation is kept, and can be taken back.
  await column('In progress').click()
  await expect(said).toHaveCount(0)
  await expect(row(1)).toBeVisible()
  if (!(await row(1).locator('.sprint-issue-details').count())) await toggle(1)
  await row(1).getByRole('button', { name: 'Mark done' }).focus()
  await tray.keyboard.press('Enter')
  await expect(row(1)).toContainText('Done confirmed')
  await expect(row(1)).toContainText('1 of 2 confirmed')
  await expect(row(1).getByRole('listitem')).toHaveText([/^Noa Leviconfirmed/, /^Dana Examplenot confirmed/])
  const undo = row(1).getByRole('button', { name: 'Undo', exact: true })
  await expect(undo).toBeFocused()
  await tray.keyboard.press('Enter')
  await expect(row(1).getByRole('button', { name: 'Mark done' })).toBeFocused()
  await expect(row(1)).not.toContainText('Done confirmed')
  expect(await calls()).toEqual([['confirm', '1', true], ['confirm', '1', false]])

  // The last one who confirms moves the issue to Done in Jira. The button says so before.
  await change({ others: { 'Dana Example': '2026-12-20T08:00:00.000Z' } })
  await tray.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(row(1).getByRole('button', { name: 'Mark done' })).toHaveCount(0)
  await row(1).getByRole('button', { name: 'Confirm and move to Done', exact: true }).click()
  await expect(said).toHaveText('DEMO-1 is done: everybody who reported hours confirmed it')
  await expect(row(1)).toHaveCount(0)
  await expect(column('Done')).toHaveText('Done 1')
  expect(await calls()).toEqual([['confirm', '1', true], ['done', 'DEMO-1']])
}, { before: ({ change }) => change({ status: { 1: 'todo' }, others: { 'Dana Example': null } }) }))

test('whoever turns out to be the last one to confirm still moves the work item, also when a refresh comes in between', () => withDemo(async ({ app, tray, change, calls, row, toggle }) => {
  const letGo = () => app.evaluate(() => { const state = (globalThis as any).sprintDemo; state.hold = {}; state.waiting.splice(0).forEach((done: () => void) => done()) })
  const dana = (completedAt: string | null) => change({ others: { 'Dana Example': completedAt } })
  await toggle(1)
  await expect(row(1).getByRole('button', { name: 'Mark done' })).toBeVisible()
  await dana('2026-12-20T08:00:00.000Z') // Dana confirms, and this window does not know it yet.
  await change({ hold: { 'supabase:getSprintTaskUsage': true } })
  await row(1).getByRole('button', { name: 'Mark done' }).click()
  await expect.poll(() => app.evaluate(() => (globalThis as any).sprintDemo.waiting.length)).toBe(1)
  await tray.clock.runFor(61_000)
  await expect.poll(() => app.evaluate(() => (globalThis as any).sprintDemo.waiting.length)).toBe(2)
  await letGo()
  await expect(tray.locator('.sprint-said')).toHaveText('DEMO-1 is done: everybody who reported hours confirmed it')
  expect(await calls()).toEqual([['confirm', '1', true], ['done', 'DEMO-1']])

  // The other way round: the button promised it, but somebody else has reported hours since. Then the list says who is missing.
  await toggle(2)
  await expect(row(2).getByRole('button', { name: 'Confirm and move to Done', exact: true })).toBeVisible()
  await dana(null)
  await row(2).getByRole('button', { name: 'Confirm and move to Done', exact: true }).click()
  await expect(row(2)).toContainText('Done confirmed')
  await expect(row(2)).toContainText('of 2 confirmed')
  await expect(row(2).getByRole('listitem').last()).toHaveText(/^Dana Examplenot confirmed/)
  expect(await calls()).toEqual([['confirm', '2', true]])

  // Without the answer who has confirmed, nothing is moved, and that is said where it was pressed.
  await toggle(3)
  await change({ fail: { 'supabase:getSprintTaskUsage': 'TypeError: fetch failed' } })
  await row(3).getByRole('button', { name: 'Mark done' }).click()
  await expect(row(3).getByRole('alert')).toHaveText('Your confirmation is saved, but it is not known who else has confirmed. Press the button again.')
  await change({ fail: {} })
  await row(3).getByRole('button', { name: 'Mark done' }).click()
  await expect(row(3)).toContainText('Done confirmed')
  await expect(row(3).getByRole('alert')).toHaveCount(0)
  expect(await calls()).toEqual([['confirm', '3', true], ['confirm', '3', true]])
}, { before: async ({ tray, change }) => { await tray.clock.install(); await change({ others: { 'Dana Example': null } }) } }))

test('what everybody has confirmed and Jira did not move has a button for that step alone', () => withDemo(async ({ app, tray, change, calls, row, toggle }) => {
  const button = (n: number, name: string) => row(n).getByRole('button', { name, exact: true })
  await toggle(1)
  await expect(button(1, 'Move to Done')).toHaveCount(0)
  await button(1, 'Confirm and move to Done').click()
  await expect(row(1).getByRole('alert')).toHaveText('Everybody has confirmed, but the work item did not move to Done. Jira refused it: Resolution is required.')
  // The answer goes with its row, and the way out stays. It takes no confirmation back and saves none.
  await toggle(1)
  await toggle(1)
  await expect(button(1, 'Undo')).toBeVisible()
  await change({ fail: {}, hold: { 'jira:completeSprintIssueByConsensus': true } })
  await button(1, 'Move to Done').focus()
  await tray.keyboard.press('Enter')
  await expect(button(1, 'Moving…')).toBeFocused()
  await expect(button(1, 'Undo')).toHaveAttribute('aria-disabled', 'true')
  await tray.keyboard.press('Enter')
  await expect.poll(() => app.evaluate(() => (globalThis as any).sprintDemo.waiting.length)).toBe(1)
  await app.evaluate(() => { const state = (globalThis as any).sprintDemo; state.hold = {}; state.waiting.splice(0).forEach((done: () => void) => done()) })
  await expect(tray.locator('.sprint-said')).toHaveText('DEMO-1 is done: everybody who reported hours confirmed it')
  await expect(row(1)).toHaveCount(0)
  expect(await calls()).toEqual([['confirm', '1', true], ['done', 'DEMO-1']])

  // Somebody else has reported hours since: nothing is moved, and the list says who is missing.
  await toggle(2)
  await expect(button(2, 'Move to Done')).toBeVisible()
  await change({ others: { 'Dana Example': null } })
  await button(2, 'Move to Done').click()
  await expect(row(2).getByRole('listitem').last()).toHaveText(/^Dana Examplenot confirmed/)
  await expect(button(2, 'Move to Done')).toHaveCount(0)
  await expect(button(2, 'Undo')).toBeVisible()
  expect(await calls()).toEqual([])
}, { before: ({ change }) => change({ confirmed: { 2: '2026-12-20T08:00:00.000Z' }, fail: { 'jira:completeSprintIssueByConsensus': 'JIRA 400: {"errorMessages":[],"errors":{"resolution":"Resolution is required."}}' } }) }))

test('a refusal is said in plain words where it was pressed, and what did not load can be tried again', () => withDemo(async ({ tray, change, row, toggle }) => {
  const board = tray.locator('.sprint-board-root')
  // Never a code, JSON or a page of a server.
  const isPlain = async () => expect(await board.innerText()).not.toMatch(/[{}<>_]|Error|JIRA \d|HTTP|https?:/)
  await expect(board.getByRole('alert')).toHaveText('The work items did not load. Jira has a problem at the moment. Try again')
  await isPlain()
  await change({ fail: {} })
  await board.getByRole('button', { name: 'Try again' }).click()
  await expect(row(1)).toBeVisible()
  await expect(board.getByRole('alert')).toHaveCount(0)

  await change({ fail: { 'supabase:setSprintTaskCompletion': 'TypeError: fetch failed', 'jira:getSprintIssueDetails': 'JIRA_REQUEST_TIMEOUT' } })
  await toggle(1)
  await expect(row(1)).toContainText('The details did not load. Jira took too long to answer. Try again')
  await row(1).getByRole('button', { name: 'Confirm and move to Done' }).click()
  await expect(row(1).getByRole('alert')).toHaveText('Not saved. Supabase cannot be reached.')
  await expect(row(1).getByRole('button', { name: 'Confirm and move to Done' })).toBeEnabled()
  await isPlain()
  // The answer goes with its row.
  await toggle(1)
  await expect(board.getByRole('alert')).toHaveCount(0)

  // Hours that cannot be read again stay as they were read last, and are not shown as none.
  await change({ fail: { 'supabase:getSprintTaskUsage': 'JWT expired {"code":"PGRST301"}' } })
  await tray.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(tray.locator('.sprint-head')).toContainText('The hours could not be read again. Supabase needs a new sign-in. Open Settings')
  await expect(tray.locator('.sprint-head')).toContainText(/Hours this sprint\s*6:00/)
  await isPlain()
}, { before: ({ change }) => change({ fail: { 'jira:getSprintIssues': 'JIRA 500: {"errorMessages":["<b>Internal server error</b>"]}' } }) }))

test('without issues, Jira or Supabase one line says so and leads out', () => withDemo(async ({ app, tray, row }) => {
  await expect(row(1)).toBeVisible()
  await tray.getByRole('radio', { name: /^Backlog/ }).click()
  await expect(tray.getByText('The backlog is empty.')).toBeVisible()
  await tray.getByRole('radio', { name: /^In progress/ }).click()

  // Everything filtered away: who it was, and the way back.
  await tray.getByRole('textbox', { name: 'Hours reported by', exact: true }).click()
  await tray.getByRole('option', { name: /Noa Levi/ }).click()
  await expect(row(6)).toHaveCount(0)
  await expect(tray.locator('.sprint-head')).toContainText('Hours this sprint, everybody')
  await app.evaluate(() => { (globalThis as any).sprintDemo.status = { 1: 'done', 2: 'done', 3: 'done', 4: 'done', 5: 'done' } })
  await tray.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(tray.getByText('No work item here has hours of Noa Levi. Show everybody')).toBeVisible()
  await tray.getByRole('button', { name: 'Show everybody' }).click()
  await expect(row(6)).toBeVisible()

  const answer = (channel: string, value: unknown) => app.evaluate(({ ipcMain }, [channel, value]) => {
    ipcMain.removeHandler(channel as string)
    ipcMain.handle(channel as string, () => value)
  }, [channel, value] as const)
  const again = async () => { await tray.reload(); await tray.getByRole('tab', { name: 'Sprint', exact: true }).click() }
  const leadsOut = async () => {
    await tray.locator('.sprint-board-root').getByRole('button', { name: 'Open Settings' }).click()
    await expect(tray.getByRole('tab', { name: 'Settings', exact: true })).toHaveAttribute('aria-selected', 'true')
  }
  await answer('supabase:getStatus', { configured: true, url: 'https://demo.example.invalid', hasPublishableKey: true, email: null, profile: null })
  await again()
  await expect(tray.locator('.sprint-head')).toContainText('Hours need Supabase. Open Settings')
  await expect(row(6)).toBeVisible()
  await leadsOut()

  await answer('jira:getStatus', { configured: false, hasCredentials: false, email: null, baseUrl: '', projectKey: '', projectKeys: [], projectName: '' })
  await again()
  await expect(tray.locator('.sprint-board-root')).toHaveText('Sprint needs Jira. Open Settings')
  await leadsOut()
}))

test('the columns are one choice for the keyboard, and a row opens with it', () => withDemo(async ({ tray, row }) => {
  const checked = tray.getByRole('radio', { checked: true })
  await expect(checked).toHaveText('In progress 6')
  await checked.focus()
  for (const [key, text] of [['ArrowRight', 'Done 0'], ['ArrowRight', 'Backlog 0'], ['ArrowLeft', 'Done 0'], ['Home', 'Backlog 0'], ['End', 'Done 0'], ['ArrowLeft', 'In progress 6']]) {
    await tray.keyboard.press(key)
    await expect(checked).toHaveText(text)
    await expect(checked).toBeFocused()
  }
  await tray.keyboard.press('Tab')
  const first = row(1).locator('.tu-open')
  await expect(first).toBeFocused()
  await expect(first).toHaveAttribute('aria-expanded', 'false')
  await tray.keyboard.press('Enter')
  await expect(first).toHaveAttribute('aria-expanded', 'true')
  await expect(tray.locator(`[id="${await first.getAttribute('aria-controls')}"]`)).toContainText('Invented comment 1')
}))

// The old separate window is still there for managers. Its rows are dragged between the four columns.
test('the wide board moves an issue by dragging and takes the move back', () => withDemo(async ({ app, tray, calls, row }) => {
  await tray.goto(tray.url().replace(/\?.*$/, ''))
  await expect(tray.locator('[data-sprint-column]')).toHaveCount(4)
  await expect(row(1)).toHaveAttribute('draggable', 'true')
  await row(1).locator('.tu-open').dragTo(tray.locator('[data-sprint-column="done"]'))
  await expect(tray.locator('.sprint-said')).toContainText('DEMO-1 moved from In progress to Done')
  await expect(tray.locator('[data-sprint-column="done"]').locator('[data-issue-key="DEMO-1"]')).toBeVisible()
  await tray.getByRole('button', { name: 'Undo the move of DEMO-1' }).click()
  await expect(tray.locator('.sprint-said')).toHaveText('Undone')
  await expect(tray.locator('[data-sprint-column="indeterminate"]').locator('[data-issue-key="DEMO-1"]')).toBeVisible()
  expect(await calls()).toEqual([['transition', 'DEMO-1', '3'], ['sprint', 'DEMO-1'], ['transition', 'DEMO-1', '2']])
  expect(app.windows()).toHaveLength(1)
}, {
  role: 'manager',
  before: async ({ app }) => {
    await app.evaluate(({ ipcMain }) => {
      const state = (globalThis as any).sprintDemo
      const mock = (channel: string, fn: (payload: any) => unknown) => {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, (_event, payload) => fn(payload))
      }
      const steps = [['1', 'To Do', 'todo'], ['2', 'In Progress', 'indeterminate'], ['3', 'Done', 'done']]
      mock('app:getRequestedMainView', () => 'sprints')
      mock('jira:getTransitions', () => steps.map(([id, toStatusName]) => ({ id, name: toStatusName, toStatusName })))
      mock('jira:transitionSprintIssue', ({ issueKey, transitionId }) => {
        state.calls.push(['transition', issueKey, transitionId])
        state.status[Number(issueKey.slice(5))] = steps.find(([id]) => id === transitionId)![2]
        return true
      })
      mock('jira:moveIssuesToSprint', ({ issueKeys }) => { state.calls.push(['sprint', ...issueKeys]); return true })
    })
  }
}))

test('a refresh that nobody asked for keeps the last board when it fails, says so quietly, and leaves the answer to a press', () => withDemo(async ({ app, tray, change, row, toggle }) => {
  const board = tray.locator('.sprint-board-root'), quiet = tray.locator('.sprint-about [role="status"]')
  const everything = async () => {
    await expect(tray.getByRole('textbox', { name: 'Sprint', exact: true })).toHaveValue('Demo sprint 7')
    await expect(tray.locator('[data-issue-key]')).toHaveCount(6)
    await expect(tray.locator('.sprint-head')).toContainText(/Hours this sprint\s*6:00/)
  }
  await everything()
  await expect(quiet).toHaveCount(0)
  // Every request for the sprints fails when the list is read again after five minutes.
  await change({ fail: { 'jira:getSprints': 'JIRA 503: <html>' } })
  await tray.clock.runFor(5 * 60_000 + 1000)
  await expect(quiet).toHaveText('The list of sprints was not refreshed. Jira has a problem at the moment.')
  await everything()
  // Now the work items as well. The board says how old it is.
  await change({ fail: { 'jira:getSprintIssues': 'TypeError: fetch failed' } })
  await tray.clock.runFor(61_000)
  await expect(quiet).toHaveText(/^Not refreshed since \d\d:\d\d\. Jira cannot be reached\.$/)
  await everything()
  await expect(board.getByRole('alert')).toHaveCount(0)

  // Whoever presses Refresh gets the answer to it, and the next refresh by itself does not take it away.
  await tray.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(board.getByRole('alert')).toHaveText('The work items could not be read again. Jira cannot be reached. Try again')
  await expect(quiet).toHaveCount(0)
  await tray.clock.runFor(61_000)
  await expect(board.getByRole('alert')).toHaveText('The work items could not be read again. Jira cannot be reached. Try again')
  await everything()

  // Jira is back: one press reads the sprints and the work items again.
  await change({ fail: {} })
  await tray.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(board.getByRole('alert')).toHaveCount(0)
  await expect(quiet).toHaveCount(0)
  await everything()

  await change({ fail: { 'supabase:setSprintTaskCompletion': 'TypeError: fetch failed' } })
  await toggle(1)
  await row(1).getByRole('button', { name: 'Confirm and move to Done' }).click()
  await expect(row(1).getByRole('alert')).toHaveText('Not saved. Supabase cannot be reached.')
  await tray.clock.runFor(6 * 60_000)
  await expect(row(1).getByRole('alert')).toHaveText('Not saved. Supabase cannot be reached.')
  await toggle(1)

  // A refresh by itself that overtakes a pressed one gives the answer in its place.
  await change({ fail: { 'jira:getSprintIssues': 'JIRA_REQUEST_TIMEOUT' }, hold: { 'jira:getSprintIssues': true } })
  await tray.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(tray.getByRole('button', { name: 'Refreshing…', exact: true })).toBeVisible()
  await tray.clock.runFor(61_000)
  await app.evaluate(() => { const state = (globalThis as any).sprintDemo; state.hold = {}; state.waiting.splice(0).forEach((done: () => void) => done()) })
  await expect(board.getByRole('alert')).toHaveText('The work items could not be read again. Jira took too long to answer. Try again')
  await expect(tray.getByRole('button', { name: 'Refresh', exact: true })).toBeVisible()
  await everything()
}, { before: async ({ tray }) => { await tray.clock.install() } }))

test('the answer to a press goes when its work item has moved on after all, and with the column it was given in', () => withDemo(async ({ tray, change, row, toggle }) => {
  const board = tray.locator('.sprint-board-root'), column = (name: string) => tray.getByRole('radio', { name: new RegExp(`^${name}`) })
  await column('To do').click()
  await toggle(1)
  await row(1).getByRole('button', { name: 'Start work' }).click()
  await expect(row(1).getByRole('alert')).toHaveText('Not started. Jira took too long to answer.')
  await column('Done').click()
  await expect(board.getByRole('alert')).toHaveCount(0)
  await column('To do').click()
  await row(1).getByRole('button', { name: 'Start work' }).click()
  await expect(row(1).getByRole('alert')).toBeVisible()
  // Jira had done it. The next refresh by itself brings the work item where it is.
  await change({ status: { 1: 'indeterminate' } })
  await tray.clock.runFor(61_000)
  await expect(column('To do')).toHaveText('To do 0')
  await expect(board.getByRole('alert')).toHaveCount(0)

  // What was done is told for some minutes, not until the evening.
  await change({ status: { 2: 'todo' }, fail: {} })
  await tray.clock.runFor(61_000)
  await toggle(2)
  await row(2).getByRole('button', { name: 'Start work' }).click()
  await expect(tray.locator('.sprint-said')).toHaveText('DEMO-2 is in progress now')
  await tray.clock.runFor(5 * 60_000 + 1000)
  await expect(tray.locator('.sprint-said')).toHaveCount(0)
}, { before: async ({ tray, change }) => { await tray.clock.install(); await change({ status: { 1: 'todo' }, fail: { 'jira:startSprintIssue': 'JIRA_REQUEST_TIMEOUT' } }) } }))

test('a board that does not answer takes no other one away, and its own sprints stay', () => withDemo(async ({ app, tray, row }) => {
  const quiet = tray.locator('.sprint-about [role="status"]'), sprints = tray.getByRole('textbox', { name: 'Sprint', exact: true })
  const away = (second: boolean) => app.evaluate((_electron, second) => { (globalThis as any).secondAway = second }, second)
  const listed = async () => {
    await sprints.click()
    const names = await tray.getByRole('option', { name: /sprint/ }).locator('bdi, .tu-name').allInnerTexts()
    await tray.keyboard.press('Escape')
    return [...new Set(names)]
  }
  await expect(row(1)).toBeVisible()
  await expect(quiet).toHaveText('Some sprints did not load. Jira has a problem at the moment.')
  expect(await listed()).toEqual(['Demo sprint 7'])
  await away(false)
  await tray.getByRole('button', { name: 'Refresh', exact: true }).click()
  await expect(quiet).toHaveCount(0)
  expect(await listed()).toEqual(['Demo sprint 7', 'Second sprint 8'])
  await away(true)
  await tray.clock.runFor(5 * 60_000 + 1000)
  await expect(quiet).toHaveText('Some sprints did not load. Jira has a problem at the moment.')
  expect(await listed()).toEqual(['Demo sprint 7', 'Second sprint 8'])
}, {
  before: async ({ app, tray }) => {
    await tray.clock.install()
    await app.evaluate(({ ipcMain }) => {
      const world = Object.assign(globalThis as any, { secondAway: true })
      const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString()
      const mock = (channel: string, fn: (value: any) => unknown) => { ipcMain.removeHandler(channel); ipcMain.handle(channel, (_event, value) => fn(value)) }
      mock('jira:getBoards', () => [7, 8].map(id => ({ id, name: `Board ${id}`, type: 'scrum', projectKey: 'DEMO' })))
      const dates = { startDate: day(-9), endDate: day(4) }
      mock('jira:getSprints', (board: number) => {
        if (board === 8 && world.secondAway) throw new Error('JIRA 503: Service Unavailable')
        return [{ id: board * 10, name: board === 7 ? 'Demo sprint 7' : 'Second sprint 8', state: 'active', goal: null, ...dates, originBoardId: board }]
      })
    })
  }
}))
