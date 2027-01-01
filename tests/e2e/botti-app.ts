import { expect, type Page } from '@playwright/test'
import { _electron as electron, type ElectronApplication } from 'playwright'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { AiState } from '../../src/ai/contract'
import type { ThreadAnswer } from '../../src/botti/contract'
import type { ThoughtAnswer } from '../../src/botti/page'
import type { MailAnswer, MailState, MailStep } from '../../src/mail/contract'
import type { InsightRow } from '../../src/personalInsights'
import { monthOf, MONTHS, TODAY } from './botti-data'

// The app with the invented months of botti-data.ts in its HRS, for the tests of the screen of Botti.

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
const months = MONTHS.map(month => monthOf(month)), all = months.flatMap(({ rows }) => rows)
const tasks = [...new Map(all.map(({ taskId, task, customer, project }) => [taskId, { taskId, taskName: task, customerName: customer, projectName: project, projectInstance: project, reporting_mode: 'FROM_TO', commentsRequired: true, isActiveTask: true, reports: [] }])).values()]
/** The reports of a day stand behind each other from nine in the morning. */
const reportsOf = (rows: InsightRow[]) => {
  let at = 9 * 60
  return rows.map(({ taskId, task, project, minutes, comment }) => ({ taskId, taskName: task, projectInstance: project, hours_HHMM: hhmm(minutes), comment, reporting_from: 'OFFICE', from: hhmm(at), to: hhmm(at += minutes) }))
}
const days = months.flatMap(({ days }) => days.map(({ date, minWorkLog, isHoliday }) => ({ date, minWorkLog, isHoliday, reports: reportsOf(all.filter(row => row.date === date)) })))

export type Desk = {
  ai: AiState | null
  /** What the engine says, one after the other. 'later': it thinks until somebody presses Cancel. */
  answers: (ThoughtAnswer | 'later')[]
  told: unknown[]
  /** The months that were asked for. */
  asked: string[]
  failing: string[]
  held: string[]
  /** What the engine says about the comments. null: it is busy. */
  threads: ThreadAnswer | null
  comments: unknown[]
  mail: MailState
  /** What a reading of the mail does, step by step, and how it ends. Without an end it goes on until somebody presses Cancel. */
  reading: { steps: MailStep[]; end: MailAnswer | null }
  reads: unknown[]
  marks: string[]
}
type Botti = { app: ElectronApplication; page: Page; set: (change: Partial<Desk>) => Promise<void>; get: () => Promise<Desk> }
export async function withBotti(body: (x: Botti) => Promise<void>, start: Partial<Desk> = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), 'hrs-botti-')), app = await electron.launch({
    args: ['.', `--user-data-dir=${dir}`], env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', HRS_SPRINT_E2E_ROLE: 'employee', E2E_USE_FILE: '1' }
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(12_000)
    await page.waitForLoadState('domcontentloaded')
    // Botti saves files by itself. They go into a folder of this test, never into the one of whoever runs it.
    await mkdir(path.join(dir, 'Downloads'))
    await app.evaluate(({ app }, folder) => app.setPath('downloads', folder), path.join(dir, 'Downloads'))
    await page.clock.setFixedTime(`${TODAY}T10:00:00+02:00`)
    await app.evaluate(({ ipcMain }, { tasks, days, start }) => {
      const desk = ((globalThis as any).desk = {
        ai: null, answers: [], told: [], asked: [], failing: [], held: [], threads: null, comments: [], mail: { read: '', from: '', threads: 0, left: 0, account: '', tasks: [] }, reading: { steps: [], end: null }, reads: [], marks: [],
        waiting: [] as (() => void)[], thinking: [] as (() => void)[], mailing: [] as (() => void)[], ...start
      })
      const mock = (channel: string, answer: (...args: any[]) => unknown) => { ipcMain.removeHandler(channel); ipcMain.handle(channel, (_event, ...args) => answer(...args)) }
      mock('hrs:getSessionKey', () => 'session-a')
      mock('hrs:getWorkLogs', () => tasks)
      mock('hrs:getReports', async (from: string, to: string) => {
        const month = from.slice(0, 7)
        desk.asked.push(month)
        if (desk.held.includes(month)) await new Promise<void>(go => { desk.waiting.push(go) })
        if (desk.failing.includes(month)) throw new Error('HRS is away (fixture)')
        return { days: days.filter(({ date }) => date >= from && date <= to), weekend: 'Fri-Sat', totalDays: 0, totalHours: 0, totalHoursNeeded: 0, closed_date: '2026-11-30' }
      })
      mock('hrs:logWork', () => { throw new Error('Nothing is saved in this test') })
      mock('holidays:getIsraeli', () => [])
      mock('supabase:getSharedFictiveTasks', () => ({ available: true, globalHoursAvailable: true, tasks: [] }))
      mock('supabase:getSharedFictiveTaskUsage', () => [])
      mock('supabase:getWorkReports', () => [])
      mock('ai:state', () => desk.ai ?? { engine: null, model: '', modelName: '', kept: [], who: '', problem: null })
      mock('ai:stop', () => { for (const go of desk.thinking.splice(0)) go() })
      mock('ai:think', async (call: unknown) => {
        desk.told.push(call)
        const answer = desk.answers.shift() ?? { problem: 'busy' }
        if (answer !== 'later') return answer
        await new Promise<void>(go => { desk.thinking.push(go) })
        return { problem: 'stopped' }
      })
      mock('ai:threads', (items: unknown) => { desk.comments.push(items); return desk.threads ?? { problem: 'busy' } })
      mock('ai:stopThreads', () => {})
      mock('mail:state', () => desk.mail)
      ipcMain.removeHandler('mail:read')
      ipcMain.handle('mail:read', async ({ sender }, how: unknown) => {
        desk.reads.push(how ?? {})
        const { steps, end } = desk.reading
        for (const step of steps) sender.send('mail:step', step)
        if (!end) { await new Promise<void>(go => { desk.mailing.push(go) }); return { stopped: true } }
        if (end.state) desk.mail = end.state
        return end
      })
      mock('mail:stop', () => { for (const go of desk.mailing.splice(0)) go() })
      mock('mail:mark', (id: string, mark: string) => { desk.marks.push(`${id} ${mark}`) })
      mock('mail:open', () => {})
    }, { tasks, days, start })
    await page.reload()
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    await expect(page.locator('.tray-month-label')).toHaveText('December 2026')
    await body({
      app, page,
      set: change => app.evaluate((_electron, change) => {
        const desk = (globalThis as any).desk
        Object.assign(desk, change)
        if (change.held) for (const go of desk.waiting.splice(0)) go()
      }, change),
      get: () => app.evaluate(() => { const { waiting: _, thinking: __, mailing: ___, ...desk } = (globalThis as any).desk; return desk })
    })
  } finally {
    await app.close().catch(() => undefined)
    await rm(dir, { recursive: true, force: true })
  }
}
