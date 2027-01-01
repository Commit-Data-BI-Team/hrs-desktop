import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import type { PlanTask } from '../../src/ai/contract'
import { KEY, inventedAi } from '../ai/invented-ai.mjs'
import { docx, p } from './office-files'
import { button, lastMonth, run, tab, type Ctx } from './saving-app'
import { choose, dialog, field, openAddTask, openAddTaskIn, start } from './task-app'

// The tasks of a project out of its documents: chosen, read by the connected engine, changed, and added one after the other.
// The app is the real one. The engine, Jira and Supabase are invented, and the window that chooses files answers by itself.

test.setTimeout(90_000)
const task = (name: string, hours = 0, more: Partial<PlanTask> = {}): PlanTask => ({ name, hours, days: 0, description: '', ...more })
const PLAN = { tasks: [task('Launch page', 8, { description: 'Text and pictures.\nIn two languages.' }), task('Sign-up form', 12.5), task('טופס הרשמה', 0, { days: 2 })], total: 60, day: 0, note: 'The offer and the plan differ.' }
type World = Ctx & { ai: Awaited<ReturnType<typeof inventedAi>> } & Awaited<ReturnType<typeof start>> & { files: (...names: string[]) => Promise<void> }

async function inApp(seed: Record<string, unknown>, body: (world: World) => Promise<void>, engine = 'claude') {
  const ai = await inventedAi(), dir = await mkdtemp(path.join(tmpdir(), 'hrs-documents-'))
  process.env.HRS_AI_ORIGIN = ai.origin
  try {
    await run({ shared: [], ...seed }, async ctx => {
      const { app, page } = ctx
      if (engine) await page.evaluate(([engine, key]) => window.hrs.ai!.connect(engine as 'claude', key), [engine, KEY])
      const world = await start(app, page)
      await writeFile(path.join(dir, 'plan.docx'), docx(p('Launch page, 8 hours')))
      await writeFile(path.join(dir, 'offer.pdf'), '%PDF-1.7 invented')
      await writeFile(path.join(dir, 'old.doc'), 'x')
      const files = (...names: string[]) => app.evaluate(({ dialog }, chosen) => { dialog.showOpenDialog = (async () => ({ canceled: !chosen.length, filePaths: chosen })) as never }, names.map(name => path.join(dir, name)))
      await body({ ...ctx, ...world, ai, files })
    })
  } finally { delete process.env.HRS_AI_ORIGIN; ai.close(); await rm(dir, { recursive: true, force: true }) }
}
const box = dialog
const press = (page: Page, name: string | RegExp) => box(page).getByRole('button', { name, exact: typeof name === 'string' })
const rows = (page: Page) => box(page).getByRole('list', { name: 'Tasks from the documents' }).getByRole('listitem')
const lines = (page: Page) => rows(page).evaluateAll(all => all.map(row => `${(row.querySelector('input[type=checkbox]') as HTMLInputElement).checked ? 'x' : '-'} ${[...row.querySelectorAll('.sbp-toggle .tu-row > *')].map(part => part.textContent).filter(Boolean).join(' ')}`))
const inRow = (page: Page, label: string) => box(page).locator('.sbp-edit').getByLabel(label, { exact: true })
const wrong = (page: Page) => box(page).getByRole('alert')
async function fromDocuments(page: Page) {
  await openAddTask(page)
  await press(page, 'From documents').click()
}
/** The three tasks of PLAN are a list for Acme Labs, and it is chosen where they go. */
async function listed({ page, ai, files }: World) {
  ai.plans({ ...PLAN, note: '' })
  await files('plan.docx')
  await fromDocuments(page)
  await press(page, 'Choose documents…').click()
  await expect(rows(page)).toHaveCount(3)
  await choose(page, 'Task in HRS', /Design sync/)
  await choose(page, 'Jira epic', /DEMO-1/)
}
/** Another project of the same customer, and the cap that somebody has set for a project. */
const APP = { taskId: 104, taskName: 'App design', customerName: 'Acme Labs', projectName: 'Mobile app', projectInstance: 'Mobile app', reporting_mode: 'FROM_TO', commentsRequired: true, isActiveTask: true }
const cap = (projectName: string, hours: number) => ({ customerName: 'Acme Labs', projectName, hours, mine: true, setBy: null })

test('without an engine the way to one is there', () => inApp({}, async ({ page }) => {
  await fromDocuments(page)
  await expect(box(page)).toContainText('Documents are read by ChatGPT, Claude or Gemini.')
  await expect(press(page, 'Choose documents…')).toBeDisabled()
  await press(page, 'Connect one').click()
  await expect(box(page)).toBeHidden()
  await expect(page.locator('[data-row=ai] > button')).toHaveAttribute('aria-expanded', 'true')
}, ''))

test('documents become tasks that are checked, changed and added at once', () => inApp({
  shared: [{ id: '00000000-0000-4000-8000-000000000021', customerName: 'Acme Labs', projectName: 'Website revamp', name: 'sign-up  FORM', jiraIssueKey: 'DEMO-50', hrsTaskIds: ['101'], originalHrsTaskId: '101', virtual: true, shared: true, status: 'in_progress', assignedEmployees: [], dependencies: [], createdAt: '2025-01-01T00:00:00Z' }]
}, async ({ page, ai, files, jira, world, get }) => {
  ai.plans(PLAN)
  await files('plan.docx', 'offer.pdf')
  await fromDocuments(page)
  await expect(box(page)).toContainText('Claude reads them. They are sent to Anthropic.')
  await press(page, 'Choose documents…').click()
  await expect(rows(page)).toHaveCount(3)
  // The documents themselves went to the engine, and nothing else did.
  const sent = JSON.stringify(ai.heard.at(-1)!.body)
  expect(sent).toContain('Launch page, 8 hours')
  expect(sent).not.toMatch(/Acme|Design sync/)
  await expect(box(page)).toContainText('plan.docx')
  await expect(box(page)).toContainText('The offer and the plan differ.')
  expect(await lines(page)).toEqual(['x Launch page 8:00 Text and pictures. In two languages.', 'x Sign-up form 12:30', 'x טופס הרשמה 18:00'])
  await expect(box(page)).toContainText('38:30 total')
  await expect(box(page)).toContainText('The documents say 60:00 for the project.')

  // What is missing is told at its field.
  await press(page, 'Add 3 tasks').click()
  await expect(box(page).getByText('Choose the task in HRS.')).toBeVisible()
  await choose(page, 'Task in HRS', /Design sync/)
  await choose(page, 'Jira epic', /DEMO-1/)
  // Only now it is known what this project has already.
  expect(await lines(page)).toEqual(['x Launch page 8:00 Text and pictures. In two languages.', '- Sign-up form 12:30 already there', 'x טופס הרשמה 18:00'])
  await expect(field(page, 'Project cap')).toHaveValue('60')
  // Another length of a day changes the tasks that were given in days.
  await field(page, 'Hours in a day').fill('8')
  expect((await lines(page))[2]).toBe('x טופס הרשמה 16:00')

  // The same name twice cannot be told apart in Jira.
  await rows(page).nth(2).locator('.sbp-toggle').click()
  await inRow(page, 'Task name').fill('launch PAGE')
  await expect(rows(page).nth(0)).toContainText('Another task has this name.')
  await expect(press(page, 'Add 2 tasks')).toBeDisabled()
  // The field says it, too, for somebody who does not see the line above it.
  await expect(inRow(page, 'Task name')).toHaveAttribute('aria-invalid', 'true')
  await expect(inRow(page, 'Task name')).toHaveAccessibleDescription('Another task has this name.')
  await expect(inRow(page, 'Hours')).toHaveAttribute('aria-invalid', 'false')
  await inRow(page, 'Task name').fill('טופס הרשמה')
  await expect(inRow(page, 'Task name')).toHaveAttribute('aria-invalid', 'false')
  await inRow(page, 'Hours').fill('10:75')
  await expect(inRow(page, 'Hours')).toHaveAttribute('aria-invalid', 'true')
  await expect(inRow(page, 'Hours')).toHaveAccessibleDescription('Write 40 or 40:30.')
  await inRow(page, 'Hours').fill('10:30')
  await inRow(page, 'Description').fill('With a check of the address.')
  await expect(box(page)).toContainText('18:30 total')
  // A press beside it does not close it, and what was changed is still there after it was closed.
  await page.mouse.click(3, 3)
  await press(page, 'Cancel').click()
  await expect(box(page)).toBeHidden()
  await openAddTask(page)
  await expect(rows(page)).toHaveCount(3)
  await expect(field(page, 'Task in HRS')).toHaveValue(/Design sync/)
  await expect(field(page, 'Jira epic')).toHaveValue(/DEMO-1/)

  await press(page, 'Add 2 tasks').click()
  await expect(box(page)).toBeHidden()
  await expect(page.getByText('2 tasks added.')).toBeVisible()
  expect(jira.issues.map(({ key, summary, estimate }) => [key, summary, estimate / 3600])).toEqual([['DEMO-90', 'Launch page', 8], ['DEMO-91', 'טופס הרשמה', 10.5]])
  expect((await world()).shared.slice(1)).toEqual(['DEMO-90 Launch page 8', 'DEMO-91 טופס הרשמה 10.5'])
  // The hours of the project are set once, with the first task.
  const { shared } = await get()
  expect(shared.slice(1).map((one: any) => [one.plannedHours, one.projectCappedHours, one.notes])).toEqual([[8, 60, 'Text and pictures.\nIn two languages.'], [10.5, null, 'With a check of the address.']])
  // The list was used up.
  await openAddTask(page, true)
  await expect(press(page, 'One task')).toHaveAttribute('aria-pressed', 'true')
}))

test('after a failure in the middle the rest is added, and nothing twice', () => inApp({}, async ({ page, ai, files, jira, world }) => {
  ai.plans({ ...PLAN, note: '', total: 0 })
  await files('plan.docx')
  await fromDocuments(page)
  await press(page, 'Choose documents…').click()
  await choose(page, 'Task in HRS', /Design sync/)
  await choose(page, 'Jira epic', /DEMO-1/)
  await expect(field(page, 'Project cap')).toHaveValue('')
  // The second one is lost: Jira made its issue, but the answer did not arrive.
  const done = jira.issues.push.bind(jira.issues)
  jira.issues.push = issue => { const length = done(issue); if (length === 2) jira.post = 'lost'; return length }
  await press(page, 'Add 3 tasks').click()
  await expect(box(page).getByRole('alert')).toHaveText(/Sign-up form.* was not added\. Jira did not say whether it made the task\. Try again\./)
  expect(await lines(page)).toEqual(['x Launch page 8:00 added · Text and pictures. In two languages.', 'x Sign-up form 12:30', 'x טופס הרשמה 18:00'])
  await expect(rows(page).nth(0).getByRole('checkbox')).toBeDisabled()
  expect((await world()).shared).toEqual(['DEMO-90 Launch page 8'])
  jira.post = null
  await world({ broken: 'pm:upsertMission' })
  await press(page, 'Continue with 2 left').click()
  await expect(box(page).getByRole('alert')).toHaveText(/Sign-up form.* was not added\. The disk is full\./)
  await world({ broken: '' })
  await press(page, 'Continue with 2 left').click()
  await expect(box(page)).toBeHidden()
  await expect(page.getByText('2 tasks added.')).toBeVisible()
  expect(jira.issues.map(({ key, summary }) => [key, summary])).toEqual([['DEMO-90', 'Launch page'], ['DEMO-91', 'Sign-up form'], ['DEMO-92', 'טופס הרשמה']])
  expect((await world()).shared).toEqual(['DEMO-90 Launch page 8', 'DEMO-91 Sign-up form 12.5', 'DEMO-92 טופס הרשמה 18'])
}))

test('reading can be stopped, goes on while the dialog is closed, and says why nothing was found', () => inApp({}, async ({ page, ai, files }) => {
  await files('plan.docx')
  ai.meet('hang')
  await fromDocuments(page)
  await press(page, 'Choose documents…').click()
  await expect(box(page)).toContainText('Claude is reading the document.')
  await press(page, 'Cancel').click()
  await expect(press(page, 'Choose documents…')).toBeEnabled()
  await expect(box(page)).not.toContainText('is reading')

  await files('old.doc')
  await press(page, 'Choose documents…').click()
  await expect(box(page).getByRole('alert')).toHaveText(/old\.doc.* has an old format\. Save it as \.docx or \.pptx\./)
  await files('plan.docx')
  ai.meet('limit', 'limit')
  await press(page, 'Choose documents…').click()
  await expect(box(page).getByRole('alert')).toHaveText('Claude is at its limit.')
  ai.plans({ tasks: [], total: 0, day: 0, note: '' })
  await press(page, 'Choose documents…').click()
  await expect(box(page).getByRole('alert')).toHaveText('No tasks found in these documents.')
  // Nothing was chosen, so nothing changes.
  await files()
  await press(page, 'Choose documents…').click()
  await expect(press(page, 'Choose documents…')).toBeEnabled()

  await files('plan.docx')
  ai.plans(PLAN)
  ai.meet('slow')
  await press(page, 'Choose documents…').click()
  await expect(box(page)).toContainText('Claude is reading the document.')
  await box(page).getByRole('button', { name: /close/i }).click()
  await expect(box(page)).toBeHidden()
  await openAddTask(page)
  await expect(rows(page)).toHaveCount(3, { timeout: 15_000 })
  // Other documents that cannot be read leave these tasks, and what was said about them goes with the next change.
  await files('old.doc')
  await press(page, 'Other documents…').click()
  await expect(wrong(page)).toHaveText(/old\.doc.* has an old format/)
  await expect(rows(page)).toHaveCount(3)
  await rows(page).nth(0).getByRole('checkbox').uncheck()
  await expect(wrong(page)).toHaveCount(0)
  // One task is still possible.
  await press(page, 'One task').click()
  await expect(field(page, 'Task name')).toBeVisible()
  await expect(button(page, 'Add task')).toBeVisible()
}))

test('why nothing was found while the dialog was closed is said when it opens again, and only once', () => inApp({}, async ({ page, ai, files }) => {
  await files('plan.docx')
  ai.plans({ tasks: [], total: 0, day: 0, note: '' })
  ai.meet('slow')
  await fromDocuments(page)
  await press(page, 'Choose documents…').click()
  await expect(box(page)).toContainText('Claude is reading the document.')
  await box(page).getByRole('button', { name: /close/i }).click()
  // Another customer can choose documents as soon as the engine has answered. Nothing of this one is said there.
  await openAddTaskIn(page, 'Core platform')
  await press(page, 'From documents').click()
  await expect(press(page, 'Choose documents…')).toBeEnabled()
  await expect(wrong(page)).toHaveCount(0)
  await press(page, 'Cancel').click()
  await openAddTask(page)
  await expect(press(page, 'From documents')).toHaveAttribute('aria-pressed', 'true')
  await expect(wrong(page)).toHaveText('No tasks found in these documents.')
  // It was read, so the next time the dialog starts with one task.
  await press(page, 'Cancel').click()
  await openAddTask(page)
  await expect(press(page, 'One task')).toHaveAttribute('aria-pressed', 'true')
  await press(page, 'From documents').click()
  await expect(wrong(page)).toHaveCount(0)
}))

test('a first task that only the team does not see yet is added, and the cap goes with the first one that the team has', () => inApp({ slackOn: true }, async x => {
  const { page, jira, world } = x
  await listed(x)
  await expect(field(page, 'Project cap')).toHaveValue('60')
  await world({ away: ['Launch page'] })
  await press(page, 'Add 3 tasks').click()
  await expect(wrong(page)).toHaveText(/Launch page.* was added, but the team does not see it yet\. There is no connection\./)
  expect(await lines(page)).toEqual(['x Launch page 8:00 added · Text and pictures. In two languages.', 'x Sign-up form 12:30', 'x טופס הרשמה 18:00'])
  expect(await world()).toMatchObject({ shared: [], caps: [], told: ['DEMO-90: Launch page'] })
  await press(page, 'Continue with 2 left').click()
  await expect(box(page)).toBeHidden()
  await expect(page.getByText('2 tasks added.')).toBeVisible()
  expect(await world()).toMatchObject({
    shared: ['DEMO-91 Sign-up form 12.5', 'DEMO-92 טופס הרשמה 18'], caps: ['Website revamp 60'],
    told: ['DEMO-90: Launch page', 'DEMO-91: Sign-up form', 'DEMO-92: טופס הרשמה']
  })
  // The first one waits on this computer. It is sent again by itself, for example when the window is used again.
  await world({ away: [] })
  await expect.poll(async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    return (await world()).shared
  }).toContain('DEMO-90 Launch page 8')
  expect(jira.issues.map(issue => issue.summary)).toEqual(['Launch page', 'Sign-up form', 'טופס הרשמה'])
}))

test('after Supabase failed in the middle, a typed cap is not sent again', () => inApp({ slackOn: true }, async x => {
  const { page, jira, world, set } = x
  await listed(x)
  await field(page, 'Project cap').fill('70')
  await world({ away: ['Sign-up form'] })
  await press(page, 'Add 3 tasks').click()
  await expect(wrong(page)).toHaveText(/Sign-up form.* was added, but the team does not see it yet\./)
  expect((await lines(page)).slice(1)).toEqual(['x Sign-up form 12:30 added', 'x טופס הרשמה 18:00'])
  expect(await world()).toMatchObject({ shared: ['DEMO-90 Launch page 8'], caps: ['Website revamp 70'], told: ['DEMO-90: Launch page', 'DEMO-91: Sign-up form'] })
  // It is the cap of the project now, also when the documents say another one. A colleague changes it before the rest is added.
  await expect(field(page, 'Project cap')).toHaveValue('70')
  await set({ projectHours: [cap('Website revamp', 90)] })
  await world({ away: [] })
  await press(page, 'Continue with 1 left').click()
  await expect(box(page)).toBeHidden()
  await expect.poll(async () => (await world()).shared.length).toBe(3)
  expect((await world()).caps).toEqual(['Website revamp 90'])
  expect(jira.issues.map(issue => issue.key)).toEqual(['DEMO-90', 'DEMO-91', 'DEMO-92'])
}))

test('what a failed try has made stays with its project and epic', () => inApp({ moreTasks: [APP] }, async x => {
  const { page, jira, world, get } = x
  await listed(x)
  await world({ broken: 'pm:upsertMission' })
  await press(page, 'Add 3 tasks').click()
  await expect(wrong(page)).toHaveText(/Launch page.* was not added\. The disk is full\./)
  await world({ broken: '' })
  // The tasks belong to the other project after all. The issue of the first try stays where it is.
  await choose(page, 'Task in HRS', /App design/)
  await choose(page, 'Jira epic', /DEMO-2/)
  await press(page, 'Add 3 tasks').click()
  await expect(box(page)).toBeHidden()
  expect(jira.issues.map(({ key, epic }) => `${key} ${epic}`)).toEqual(['DEMO-90 DEMO-1', 'DEMO-91 DEMO-2', 'DEMO-92 DEMO-2', 'DEMO-93 DEMO-2'])
  expect((await get()).shared.map((task: any) => `${task.jiraIssueKey} ${task.projectName}`)).toEqual(['DEMO-91 Mobile app', 'DEMO-92 Mobile app', 'DEMO-93 Mobile app'])
}))

test('tasks of another project with the same names are never taken over, also when their first try failed', () => inApp({ moreTasks: [APP] }, async x => {
  const { page, ai, jira, get } = x
  await listed(x)
  await press(page, 'Add 3 tasks').click()
  await expect(box(page)).toBeHidden()
  // The documents of the other project name two of them again, with other hours. It goes to the same epic, and at first Jira does not answer.
  ai.plans({ ...PLAN, tasks: [task('Launch page', 12), task('Sign-up form', 3)], total: 0, note: '' })
  await openAddTaskIn(page, 'Mobile app')
  await press(page, 'From documents').click()
  await press(page, 'Choose documents…').click()
  await expect(rows(page)).toHaveCount(2)
  await expect(field(page, 'Task in HRS')).toHaveValue('App design · Mobile app')
  await expect(field(page, 'Jira epic')).toHaveValue(/DEMO-1/)
  jira.parent = 'lost'
  await press(page, 'Add 2 tasks').click()
  await expect(wrong(page)).toHaveText(/Launch page.* was not added\./)
  jira.parent = null
  await press(page, 'Add 2 tasks').click()
  await expect(box(page)).toBeHidden()
  expect(jira.issues.map(({ key, summary, estimate }) => `${key} ${summary} ${estimate / 3600}`)).toEqual(['DEMO-90 Launch page 8', 'DEMO-91 Sign-up form 12.5', 'DEMO-92 טופס הרשמה 18', 'DEMO-93 Launch page 12', 'DEMO-94 Sign-up form 3'])
  expect((await get()).shared.map((task: any) => `${task.jiraIssueKey} ${task.projectName} ${task.cappedHours}`)).toEqual(['DEMO-90 Website revamp 8', 'DEMO-91 Website revamp 12.5', 'DEMO-92 Website revamp 18', 'DEMO-93 Mobile app 12', 'DEMO-94 Mobile app 3'])
}))

test('the same task is one issue, whichever way it is tried again', () => inApp({}, async x => {
  const { page, jira, world } = x
  await listed(x)
  await world({ broken: 'pm:upsertMission' })
  await press(page, 'Add 3 tasks').click()
  await expect(wrong(page)).toHaveText(/Launch page.* was not added\. The disk is full\./)
  await world({ broken: '' })
  // The same documents are read once more, then the first task is added alone.
  await press(page, 'Other documents…').click()
  await expect(press(page, 'Add 3 tasks')).toBeEnabled()
  await expect(wrong(page)).toHaveCount(0)
  await press(page, 'One task').click()
  await field(page, 'Task name').fill('launch page')
  await choose(page, 'Task in HRS', /Design sync/)
  await expect(field(page, 'Jira epic')).toHaveValue(/DEMO-1/)
  await press(page, 'Add task').click()
  await expect(box(page)).toBeHidden()
  await openAddTask(page)
  expect(await lines(page)).toEqual(['- Launch page 8:00 already there · Text and pictures. In two languages.', 'x Sign-up form 12:30', 'x טופס הרשמה 18:00'])
  await press(page, 'Add 2 tasks').click()
  await expect(box(page)).toBeHidden()
  expect(jira.issues.map(issue => `${issue.key} ${issue.summary}`)).toEqual(['DEMO-90 Launch page', 'DEMO-91 Sign-up form', 'DEMO-92 טופס הרשמה'])
}))

test('a list stays with its customer and project, and comes back there', () => inApp({ moreTasks: [APP] }, async x => {
  const { page } = x
  await listed(x)
  await press(page, 'Cancel').click()
  // Another customer starts with one task and an empty form, and has no list.
  await openAddTaskIn(page, 'Core platform')
  await expect(press(page, 'One task')).toHaveAttribute('aria-pressed', 'true')
  await expect(field(page, 'Task name')).toHaveValue('')
  await press(page, 'From documents').click()
  await expect(rows(page)).toHaveCount(0)
  await expect(press(page, 'Choose documents…')).toBeEnabled()
  await press(page, 'Cancel').click()
  // So does another project of the same customer. Whoever looks for the list there sees where it goes.
  await openAddTaskIn(page, 'Mobile app')
  await expect(press(page, 'One task')).toHaveAttribute('aria-pressed', 'true')
  await press(page, 'From documents').click()
  await expect(rows(page)).toHaveCount(3)
  await expect(field(page, 'Task in HRS')).toHaveValue('Design sync · Website revamp')
  await press(page, 'Cancel').click()
  await openAddTaskIn(page, 'Website revamp')
  await expect(rows(page)).toHaveCount(3)
  await expect(field(page, 'Task in HRS')).toHaveValue('Design sync · Website revamp')
  await expect(field(page, 'Jira epic')).toHaveValue(/DEMO-1/)
}))

test('a typed cap stays with its project, and a cap that is set holds, also when it is 0', () => inApp({ moreTasks: [APP], projectHours: [cap('Mobile app', 300), cap('Website revamp', 0)] }, async x => {
  const { page, world } = x
  await listed(x)
  await expect(field(page, 'Project cap')).toHaveValue('0')
  await field(page, 'Project cap').fill('90')
  await choose(page, 'Task in HRS', /App design/)
  await expect(field(page, 'Project cap')).toHaveValue('300')
  await expect(box(page)).toContainText('You set the cap.')
  await choose(page, 'Task in HRS', /Design sync/)
  await expect(field(page, 'Project cap')).toHaveValue('0')
  await choose(page, 'Jira epic', /DEMO-1/)
  await press(page, 'Add 3 tasks').click()
  await expect(box(page)).toBeHidden()
  await expect(page.getByText('3 tasks added.')).toBeVisible()
  expect((await world()).caps).toEqual(['Mobile app 300', 'Website revamp 0'])
}))

test('a list can be discarded, and only changes are asked about', () => inApp({}, async x => {
  const { page, world } = x, discard = press(page, 'Discard list'), asks = box(page).getByRole('group', { name: 'Discard this list' })
  await listed(x)
  await discard.click()
  await expect(rows(page)).toHaveCount(0)
  await expect(press(page, 'Choose documents…')).toBeFocused()
  await expect(field(page, 'Task in HRS')).toHaveValue(/Design sync/)

  // The last ones are not wanted after the first one was added.
  await press(page, 'Choose documents…').click()
  await expect(rows(page)).toHaveCount(3)
  await world({ away: ['Launch page'] })
  await press(page, 'Add 3 tasks').click()
  await expect(wrong(page)).toContainText('was added')
  for (const row of [1, 2]) await rows(page).nth(row).getByRole('checkbox').uncheck()
  await expect(press(page, 'Continue with 0 left')).toBeDisabled()
  await discard.click()
  await expect(asks).toContainText('Discard this list with your changes? The tasks that were added stay.')
  await asks.getByRole('button', { name: 'Keep it', exact: true }).click()
  await expect(asks).toHaveCount(0)
  await expect(rows(page)).toHaveCount(3)
  await expect(discard).toBeFocused()
  await discard.click()
  await asks.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(rows(page)).toHaveCount(0)
  await press(page, 'Cancel').click()
  await openAddTask(page)
  await expect(press(page, 'One task')).toHaveAttribute('aria-pressed', 'true')
}))

test('other documents take the place of a changed list only after a question', () => inApp({}, async x => {
  const { page, ai, files } = x, other = press(page, 'Other documents…'), asks = box(page).getByRole('group', { name: 'Replace this list' })
  await listed(x)
  await rows(page).nth(1).getByRole('checkbox').uncheck()
  await other.click()
  await expect(asks).toHaveText(/^Other documents replace this list and your changes\./)
  await expect(asks).toBeInViewport({ ratio: 1 })
  await expect(asks.getByRole('button', { name: 'Choose documents…', exact: true })).toBeFocused()
  await asks.getByRole('button', { name: 'Keep it', exact: true }).click()
  await expect(asks).toHaveCount(0)
  await expect(other).toBeFocused()
  await expect(press(page, 'Add 2 tasks')).toBeEnabled()
  // It is not asked again for the list that was found then.
  ai.plans({ ...PLAN, tasks: [task('Newsletter', 5)], note: '' })
  await files('offer.pdf')
  await other.click()
  await asks.getByRole('button', { name: 'Choose documents…', exact: true }).click()
  await expect(press(page, 'Add 1 task')).toBeEnabled()
  await expect(asks).toHaveCount(0)
  await other.click()
  await expect(press(page, 'Add 1 task')).toBeEnabled()
  await expect(asks).toHaveCount(0)
}))

test('documents are asked for once, and read for one customer at a time', () => inApp({}, async x => {
  const { app, page, ai, files } = x
  // The window that chooses files stays open until somebody closes it.
  await app.evaluate(({ dialog }) => {
    const state = Object.assign(globalThis as any, { windows: 0 })
    dialog.showOpenDialog = (() => new Promise(done => { state.windows++; state.close = () => done({ canceled: true, filePaths: [] }) })) as never
  })
  await fromDocuments(page)
  await press(page, 'Choose documents…').dblclick()
  await expect(press(page, 'Getting the documents…')).toHaveAttribute('aria-disabled', 'true')
  expect(await app.evaluate(() => { (globalThis as any).close(); return (globalThis as any).windows })).toBe(1)
  await files('plan.docx')
  ai.meet('hang')
  await press(page, 'Choose documents…').click()
  await expect(box(page)).toContainText('Claude is reading the document.')
  await box(page).getByRole('button', { name: /close/i }).click()
  await openAddTaskIn(page, 'Core platform')
  await press(page, 'From documents').click()
  await expect(box(page)).toContainText('Claude is still reading the documents of Acme Labs.')
  await expect(press(page, 'Choose documents…')).toBeDisabled()
  await press(page, 'Cancel').click()
  await openAddTask(page)
  await expect(box(page)).toContainText('Claude is reading the document.')
  await press(page, 'Cancel').click()
  await expect(press(page, 'Choose documents…')).toBeEnabled()
}))

for (const [who, stays] of [['dana', true], ['noam', false]] as const)
test(`a list waits for the person whose it is, and nobody else finds it (${who} signs in)`, () => inApp({}, async x => {
  const { app, page, set } = x
  await app.evaluate(({ ipcMain }, who) => {
    ipcMain.removeHandler('hrs:getSessionUser')
    ipcMain.handle('hrs:getSessionUser', (_event, session: string) => session === 'e2e' ? 'dana' : who)
  }, who)
  // The app started before with a name of its own test mode.
  await page.evaluate(() => localStorage.removeItem('hrs.connected-by.v1'))
  await page.reload()
  await lastMonth(page)
  await listed(x)
  await press(page, 'Cancel').click()
  // HRS ends the sign-in, and somebody signs in by hand. A request that is still on its way would find out first.
  await page.waitForTimeout(600)
  await set({ signedIn: false })
  await tab(page, 'Settings').click()
  await tab(page, 'Log').click()
  await page.getByRole('button', { name: 'Sign in to HRS', exact: true }).click()
  await expect(page.locator('.tray-month-label')).toBeVisible()
  await tab(page, 'Log').click()
  await openAddTask(page)
  await expect(press(page, stays ? 'From documents' : 'One task')).toHaveAttribute('aria-pressed', 'true')
  if (!stays) await press(page, 'From documents').click()
  await expect(rows(page)).toHaveCount(stays ? 3 : 0)
}))
