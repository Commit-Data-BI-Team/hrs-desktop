import { expect, type Page } from '@playwright/test'
import type { ElectronApplication } from 'playwright'
import { button } from './saving-app'
import { answer, connectJira, jiraMain } from './jira-main'

// For the tests of new shared tasks: the window and electron/ipc/jira.ts are the real ones, only Jira and Supabase are invented.

export type Refusal = { status: number; body?: unknown } | 'lost' | null
type Issue = { key: string; id: string; epic: string; summary: string; estimate: number }

/** A Jira with two epics. `post`, `parent` and `estimate` say what goes wrong; a lost answer comes after the issue was made. */
export async function jiraForTasks() {
  const x = { refused: false, issues: [] as Issue[], post: null as Refusal, parent: null as Refusal, estimate: null as Refusal, found: true, late: 0 }
  const refuse = (how: Refusal) => {
    if (how === 'lost') throw new TypeError('fetch failed')
    return answer(how!.body ?? '<html><body>Bad Gateway</body></html>', how!.status)
  }
  const main = await jiraMain((url, options) => {
    if (x.refused) return answer('', 401)
    const body = options.body ? JSON.parse(String(options.body)) : null
    if (url.pathname === '/rest/api/3/myself') return { accountId: 'u-dana' }
    if (url.pathname === '/rest/api/3/search/jql') {
      const jql = url.searchParams.get('jql')!
      if (jql.includes('issuetype = Epic')) return { isLast: true, issues: [{ id: '1', key: 'DEMO-1', fields: { summary: 'Website' } }, { id: '2', key: 'DEMO-2', fields: { summary: 'App' } }] }
      if (!jql.includes('currentUser()') || !x.found) return { isLast: true, issues: [] }
      // The newest one comes first, and a search that lags does not know it yet.
      const known = x.issues.filter(({ epic }) => jql.includes(`parent = ${epic} `)).reverse().slice(x.late-- > 0 ? 1 : 0)
      return { isLast: true, issues: known.map(({ id, key, summary }) => ({ id, key, fields: { summary } })) }
    }
    if (/\/issue\/DEMO-[12]$/.test(url.pathname)) return x.parent ? refuse(x.parent) : { fields: { project: { key: 'DEMO' } } }
    if (url.pathname === '/rest/api/3/issue') {
      if (x.post && x.post !== 'lost' && x.post.status < 500) return refuse(x.post)
      const issue = { id: String(9000 + x.issues.length), key: `DEMO-${90 + x.issues.length}`, epic: body.fields.parent.key, summary: body.fields.summary, estimate: 0 }
      x.issues.push(issue)
      return x.post ? refuse(x.post) : answer({ id: issue.id, key: issue.key }, 201)
    }
    const issue = x.issues.find(issue => url.pathname === `/rest/api/3/issue/${issue.key}`)
    if (!issue) return {}
    if (options.method === 'PUT') {
      if (x.estimate) return refuse(x.estimate)
      const [, hours = 0, minutes = 0] = /^(?:(\d+)h)? ?(?:(\d+)m)?$/.exec(body.fields.timetracking.originalEstimate)!
      issue.estimate = Number(hours) * 3600 + Number(minutes) * 60
      return new Response(null, { status: 204 })
    }
    return { fields: { timeoriginalestimate: issue.estimate } }
  })
  return Object.assign(x, main)
}

export const dialog = (page: Page) => page.getByRole('dialog', { name: /^Add tasks?$/ })
export const field = (page: Page, name: string) => dialog(page).getByRole('textbox', { name, exact: true })
/** Opens the dialog for the task of Acme Labs in HRS. When it has several shared tasks, `several`, the shortcut leaves the choice open. */
export async function openAddTask(page: Page, several = false) {
  if (!await page.locator('#manual-task').isVisible()) await button(page, 'Manual report').click()
  await page.locator('.quicklog-recent-shortcut').filter({ hasText: 'Acme Labs' }).click()
  await expect(page.locator('#manual-task')).toHaveValue(several ? '' : /\S/)
  await (several ? page.locator('#manual-task').click() : page.locator('#manual-task').fill(''))
  await page.getByRole('option', { name: /Add (a )?task/i }).click()
  await expect(dialog(page)).toBeVisible()
}
/** Opens it for the task in HRS of another project, as somebody does who chooses the project in the form. */
export async function openAddTaskIn(page: Page, project: string) {
  if (!await page.locator('#manual-task').isVisible()) await button(page, 'Manual report').click()
  await page.locator('#manual-project').click()
  await page.getByRole('option', { name: project }).click()
  // Its only task in HRS is chosen by itself. The form takes a new project over after 150 ms, and until then the old task is still there.
  await page.waitForTimeout(400)
  await expect(page.locator('#manual-task')).toHaveValue(/\S/)
  await page.locator('#manual-task').fill('')
  await page.getByRole('option', { name: /Add (a )?task/i }).click()
  await expect(dialog(page)).toBeVisible()
}
export const choose = async (page: Page, name: string, option: RegExp) => {
  await field(page, name).click()
  await page.getByRole('option', { name: option }).click()
}
export const add = (page: Page) => dialog(page).getByRole('button', { name: 'Add task', exact: true })
/** Real Jira module, and a team that takes every task. `broken` lets one call of the window fail, `away` the sharing of the tasks with these
    names. `moreTasks` in the fixture are more tasks in HRS, `projectHours` the caps that projects have. */
export async function start(app: ElectronApplication, page: Page, refused = false) {
  const jira = Object.assign(await jiraForTasks(), { refused })
  await connectJira(app, jira)
  await app.evaluate(({ ipcMain }) => {
    const state = Object.assign(globalThis as any, { broken: '', away: [], missions: [] })
    const handlers = (ipcMain as any)._invokeHandlers as Map<string, (...a: any[]) => any>
    for (const name of ['pm:upsertMission', 'pm:addSyncAuditEntry']) {
      const real = handlers.get(name)!
      ipcMain.removeHandler(name)
      ipcMain.handle(name, async (...args) => {
        if (state.broken === name) throw Error('ENOSPC: no space left on device, write')
        const made = await real(...args)
        if (name === 'pm:upsertMission') state.missions.push(made.id)
        return made
      })
    }
    const tasks = handlers.get('hrs:getWorkLogs')!
    ipcMain.removeHandler('hrs:getWorkLogs')
    ipcMain.handle('hrs:getWorkLogs', async (...args) => [...await tasks(...args), ...state.fixture.moreTasks ?? []])
    ipcMain.removeHandler('supabase:upsertSharedFictiveTask')
    ipcMain.handle('supabase:upsertSharedFictiveTask', (_event, task) => {
      if (state.away.includes(task.name)) throw Error('fetch failed')
      const stored = { ...task, shared: true, virtual: true, hrsTaskIds: [task.originalHrsTaskId], assignedEmployees: [], dependencies: [], createdAt: '2025-01-01T00:00:00Z' }
      state.fixture.shared = [...state.fixture.shared.filter((other: any) => other.id !== task.id), stored]
      // The rules of electron/ipc/supabase.ts: only who has set a cap changes it, and only with one that was typed. The answer says which one holds.
      const caps = state.fixture.projectHours, set = caps.find((cap: any) => cap.customerName === task.customerName && cap.projectName === task.projectName), hours = task.projectCappedHours
      if (set?.mine && hours !== null && !task.repeat && !task.projectCapIfNone) set.hours = hours
      if (!set && hours > 0) caps.push({ customerName: task.customerName, projectName: task.projectName, hours, mine: true, setBy: null })
      return { ...stored, projectCappedHours: set?.hours ?? (hours || null) }
    })
  })
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  const world = (patch: object = {}) => app.evaluate((_e, patch) => {
    const state = Object.assign(globalThis as any, patch)
    const { shared, projectHours, slack } = state.fixture
    return {
      // What the team has, one line per task, and the caps of the projects.
      shared: shared.map((task: any) => [task.jiraIssueKey, task.name, task.cappedHours].join(' ')) as string[],
      caps: projectHours.map((cap: any) => [cap.projectName, cap.hours].join(' ')) as string[],
      // The numbers of the tasks on this computer, and the ones that were told in Slack.
      missions: [...new Set(state.missions)] as string[],
      told: slack.flatMap(({ lines }: any) => lines.filter((line: string) => /^DEMO-/.test(line)).map((line: string) => line.split(',')[0])) as string[]
    }
  }, patch)
  return { jira, world }
}
