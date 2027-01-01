import { expect, test, type Locator, type Page } from '@playwright/test'
import dayjs from 'dayjs'
import type { AiAnswer, AiState, Step, StepEdit, StepRow } from '../../src/ai/contract'
import { onPhone, phoneTest } from './phone-look'
import { button, days, lastMonth, opener, pickDay, row, run, smart, tab, type Ctx } from './saving-app'
import { niceDate } from '../../src/niceDates'

// Smart Log with an engine. The engine is invented: it answers what the test says, and everything it was told is kept.
test.setTimeout(150_000)
const step = (more: Partial<Step>): AiAnswer => ({ step: { kind: 'report', text: '', choices: [], table: 0, look: [], rows: [], edits: [], ...more } })
/** task: "@Triage" stands for the number that the facts give to this task, report: "@2026-11-08 2" for the second one of a day, meeting: "@Weekly" for its title. */
const line = (more: Partial<StepRow>): StepRow => ({ date: days[0], from: '', to: '', minutes: 0, task: '', customer: '', comment: '', meeting: '', said: '', guessed: [], ...more })
const edit = (more: Partial<StepEdit>): StepEdit => ({ report: '', remove: false, date: '', from: '', to: '', minutes: 0, task: '', comment: '', ...more })
type Told = { facts: string; turns: { from: string; text: string }[] }
type Engine = Ctx & {
  /** What it says next. With hold it waits for `go`. */
  next: (...answers: (AiAnswer | 'hold' | 'throw')[]) => Promise<void>
  go: (answer: AiAnswer) => Promise<void>
  told: () => Promise<Told[]>
  stops: () => Promise<number>
}
const CLAUDE: AiState = { engine: 'claude', model: 'one', modelName: 'One', kept: ['claude'], who: '', problem: null }
const withEngine = (seed: Parameters<typeof run>[0], body: (x: Engine) => Promise<void>, state: AiState = CLAUDE) => run(seed, async x => {
  await x.app.evaluate(({ ipcMain }, state) => {
    const it = (globalThis as any).invented = { state, answers: [] as any[], told: [] as any[], stops: 0, release: (_: any) => {} }
    const number = (facts: string, name: string) => {
      const at = (pattern: string) => new RegExp(pattern, 'm').exec(facts)?.[1] ?? name
      const [date, nth] = name.split(' ')
      if (/^\d{4}-/.test(date)) return [...(new RegExp(`^${date}.*$`, 'm').exec(facts)?.[0] ?? '').matchAll(/\b(r\d+) /g)][Number(nth || 1) - 1]?.[1] ?? name
      return at(`^(t\\d+) .*\\| ${name}$`) === name ? at(`^(m\\d+) .*"${name}`) : at(`^(t\\d+) .*\\| ${name}$`)
    }
    const mock = (name: string, f: (...a: any[]) => unknown) => { ipcMain.removeHandler(name); ipcMain.handle(name, (_event, ...a) => f(...a)) }
    mock('ai:state', () => it.state)
    mock('ai:stop', () => { it.stops++ })
    mock('ai:turn', async (call: any) => {
      it.told.push(call)
      let answer = it.answers.shift() ?? { problem: 'busy' }
      if (answer === 'throw') throw Error('fetch failed')
      if (answer === 'hold') answer = await new Promise(done => { it.release = done })
      return JSON.parse(JSON.stringify(answer).replace(/"@([^"]+)"/g, (_, name) => JSON.stringify(number(call.facts, name))))
    })
  }, state)
  // The app asked for the state when it opened.
  await x.page.reload()
  await x.page.evaluate(() => { window.confirm = () => true; return window.hrs.setTrayPinned(true) })
  await expect(x.page.locator('.tray-no-tasks')).toHaveCount(0)
  await body({
    ...x,
    next: (...answers) => x.app.evaluate((_e, list) => { (globalThis as any).invented.answers.push(...list) }, answers),
    go: answer => x.app.evaluate((_e, one) => { (globalThis as any).invented.release(one) }, answer),
    told: () => x.app.evaluate(() => (globalThis as any).invented.told),
    stops: () => x.app.evaluate(() => (globalThis as any).invented.stops)
  })
})
const box = (page: Page) => page.getByLabel('Describe work')
async function tell(page: Page, sentence: string) {
  if (await opener(page).isVisible()) await opener(page).click()
  await box(page).fill(sentence)
  await box(page).press('Enter')
}
const change = async (page: Page, words: string) => {
  await page.getByLabel(/^Change it/).fill(words)
  await page.getByLabel(/^Change it/).press('Enter')
}
const list = (page: Page) => smart(page).getByRole('list', { name: 'Planned reports' }).getByRole('listitem')
async function start(page: Page, date = days[0]) {
  await lastMonth(page)
  await pickDay(page, date)
}
const nice = (date: string) => niceDate(dayjs(date).format('YYYY-MM-DD'))

test('a sentence goes to the engine with the facts, and its rows are reviewed and logged as every other list', async () => withEngine({ held: { [days[1]]: [row(103, '09:00', '18:00', 'Numbers')] } }, async ({ page, next, told, hours }) => {
  await start(page)
  await expect(smart(page)).toHaveCount(0)
  await next(step({ rows: [
    line({ from: '09:00', to: '13:30', task: '@Triage', said: 'Northwind', comment: 'tickets' }),
    line({ from: '13:30', to: '18:00', task: '@Reporting', said: 'Globex' })
  ] }))
  await opener(page).click()
  await expect(smart(page).locator('.sl-title')).toContainText('Claude')
  await expect(smart(page)).not.toContainText('Connect AI')
  await tell(page, 'half a day Northwind tickets and half Globex')
  await expect(list(page)).toHaveText([/09:00–13:30.*Northwind.*tickets/, /13:30–18:00.*Globex/])
  const [call] = await told()
  expect(call.turns).toEqual([{ from: 'person', text: 'half a day Northwind tickets and half Globex' }])
  expect(call.facts).toMatch(/^t\d+ Northwind \| Core platform \| Triage$/m)
  expect(call.facts).toMatch(new RegExp(`^${days[1]} \\w+ 9:00/9:00: r\\d+ 09:00-18:00 t\\d`, 'm'))
  expect(call.facts).toContain(`Chosen in the calendar: ${days[0]}`)
  expect(call.facts).toContain('DRAFT ON THE SCREEN, not saved yet: none')
  await button(page, 'Log 2 reports').click()
  await expect(smart(page)).toContainText('All 2 reports saved')
  expect((await hours())[days[0]]).toEqual(['102 09:00 13:30 tickets', expect.stringMatching(/^103 13:30 18:00 /)])

  // The conversation goes on, and HRS is read again before the next message.
  await next(step({ rows: [line({ date: days[2], from: '09:00', to: '12:00', task: '@Triage', said: 'Northwind too' })] }))
  await tell(page, 'and on Tuesday Northwind too, until noon')
  await expect(list(page)).toHaveCount(1)
  const last = (await told())[1]
  expect(last.turns.map(({ from }) => from)).toEqual(['person', 'engine', 'person'])
  expect(last.facts).toMatch(new RegExp(`^${days[0]} \\w+ 9:00/9:00: r\\d+ 09:00-13:30 t\\d.*; r\\d+ 13:30-18:00 t\\d`, 'm'))
}))

test('an open task has to be chosen, and what was guessed is on its row until the person sets it', async () => withEngine({ shared: [{}, { id: '00000000-0000-4000-8000-000000000002', name: 'Landing page', jiraIssueKey: 'DEMO-8' }] }, async ({ page, next, hours }) => {
  await start(page)
  await next(step({ rows: [line({ from: '09:00', to: '12:00', customer: 'Acme Labs', said: 'Acme' }), line({ date: days[1], from: '09:00', to: '18:00', task: '@Triage', said: 'Northwind', comment: 'Handled the tickets', guessed: ['hours', 'comment'] })] }))
  await tell(page, 'Acme 9-12 and on Monday Northwind, write a comment')
  await expect(list(page).nth(1)).toContainText('Check hours, comment')
  await expect(smart(page).getByText('Task for Acme Labs')).toBeVisible()
  await expect(button(page, 'Log 2 reports')).toBeDisabled()
  await expect(smart(page)).toContainText('Choose the task above.')
  const pick = smart(page).locator('.sbp-pick select')
  await expect(pick.locator('option')).toHaveCount(3)
  await pick.selectOption({ index: 1 })
  await expect(button(page, 'Log 2 reports')).toBeEnabled()
  // Its own words and its own hours are looked at, one after the other.
  await list(page).nth(1).getByRole('button').first().click()
  await list(page).nth(1).getByLabel('Comment').fill('Tickets of Monday')
  await expect(list(page).nth(1)).toContainText('Check hours')
  await expect(list(page).nth(1)).not.toContainText('comment,')
  await list(page).nth(1).getByLabel('End').fill('17:00')
  await expect(list(page).nth(1)).not.toContainText('Check')
  await button(page, 'Log 2 reports').click()
  await expect(smart(page)).toContainText('All 2 reports saved')
  expect((await hours())[days[1]]).toEqual(['102 09:00 17:00 Tickets of Monday'])
}))

test('the draft is changed in words and taken back, and a change that failed leaves it as it is', async () => withEngine({}, async ({ page, next, told }) => {
  await start(page)
  await next(step({ rows: [line({ from: '09:00', to: '12:00', task: '@Triage', said: 'Northwind' })] }))
  await tell(page, 'Northwind 9-12')
  await expect(list(page)).toHaveText([/09:00–12:00.*Northwind/])
  await next(step({ kind: 'change', rows: [line({ from: '09:00', to: '12:00', task: '@Triage' }), line({ from: '12:00', to: '14:00', task: '@Reporting', said: 'two hours Globex' })] }))
  await change(page, 'and then two hours Globex')
  await expect(list(page)).toHaveText([/09:00–12:00.*Northwind/, /12:00–14:00.*Globex/])
  const call = (await told())[1]
  expect(call.facts).toMatch(new RegExp(`DRAFT ON THE SCREEN, not saved yet, \\d+:\\d\\d in total\\n1\\. ${days[0]} Sun 09:00-12:00 t\\d+`))
  expect(call.turns).toHaveLength(3)
  await button(page, 'Undo last change').click()
  await expect(list(page)).toHaveText([/09:00–12:00.*Northwind/])
  // What was taken back was never said: the engine hears the conversation without it.
  await next({ problem: 'limit' })
  await change(page, 'something nobody can read')
  await expect(smart(page)).toContainText('Read without AI: Claude is at its limit')
  await expect(list(page)).toHaveText([/09:00–12:00.*Northwind/])
  expect((await told())[2].turns).toHaveLength(3)
  await expect(page.getByLabel(/^Change it/)).toHaveValue('something nobody can read')
}))

test('a mistake of the engine goes back to it once, in words', async () => withEngine({}, async ({ page, next, told }) => {
  await start(page)
  await next(step({ rows: [line({ from: '09:00', to: '12:00', task: 't99', said: 'Northwind' })] }), step({ rows: [line({ from: '09:00', to: '12:00', task: '@Triage', said: 'Northwind' })] }))
  await tell(page, 'Northwind 9-12')
  await expect(list(page)).toHaveText([/09:00–12:00.*Northwind/])
  expect((await told())[1].turns.at(-1)).toEqual({ from: 'app', text: expect.stringContaining('Row 1: t99 is no task of the facts.') })
  // Twice wrong is no answer. The rules of the app read then.
  await next(...Array.from({ length: 2 }, () => step({ rows: [line({ from: '09:00', to: '12:00', task: 't99', said: 'Globex' })] })))
  await tell(page, 'Globex 14-15')
  await expect(smart(page)).toContainText('Read without AI: Claude gave no clear answer')
  await expect(smart(page).getByLabel('Start', { exact: true })).toHaveValue('14:00')
}))

test('one field for reports and questions: a question gets an answer, the next one knows it, and × ends the conversation', async () => withEngine({}, async ({ page, next, told }) => {
  await start(page)
  await opener(page).click()
  await expect(box(page)).toHaveAttribute('placeholder', /or ask/)
  await box(page).fill('how much did I work in November?')
  await expect(button(page, 'Preview')).toHaveCount(0)
  await expect(button(page, 'Ask')).toBeEnabled()
  const look = { about: 'reports' as const, from: days[0].slice(0, 8) + '01', to: days[4], versusFrom: '', versusTo: '', customers: [], projects: [], tasks: [], people: [], words: '', by: '' as const, only: '' as const, list: false }
  await next(step({ kind: 'look', look: [look] }), step({ kind: 'answer', text: 'Nothing yet.' }))
  await box(page).press('Enter')
  const answer = smart(page).getByRole('group', { name: 'Answer' })
  await expect(answer).toContainText('Nothing yet.')
  await expect(list(page)).toHaveCount(0)
  // The question stands in the answer now, so the field is free.
  await expect(answer).toContainText('how much did I work in November?')
  await expect(box(page)).toHaveValue('')
  await expect(box(page)).toBeFocused()
  // The answer stays while the next message is typed, and that one belongs to the same conversation.
  await next(step({ kind: 'answer', text: 'The same.' }))
  await box(page).fill('and in October?')
  await expect(answer).toContainText('Nothing yet.')
  await box(page).press('Enter')
  await expect(answer).toContainText('The same.')
  expect((await told()).map(({ turns }) => turns.length)).toEqual([1, 3, 5])
  await button(page, 'Close Smart Log').click()
  await expect(opener(page)).toBeVisible()
  await next(step({ kind: 'answer', text: 'New.' }))
  await tell(page, 'hello?')
  await expect(answer).toContainText('New.')
  expect((await told())[3].turns).toHaveLength(1)
}))

test('a question about the draft is answered beside its field, and the draft stays', async () => withEngine({}, async ({ page, next, go }) => {
  await start(page)
  await next(step({ rows: [line({ from: '09:00', to: '12:00', task: '@Triage', said: 'Northwind' })] }), 'hold')
  await tell(page, 'Northwind 9-12')
  await expect(list(page)).toHaveCount(1)
  const field = page.getByLabel(/^Change it/), answer = smart(page).getByRole('group', { name: 'Answer' })
  await field.fill('how much would that be?')
  await expect(button(page, 'Ask')).toBeVisible()
  await field.press('Enter')
  await expect(smart(page).locator('.sl-refine')).toContainText('Claude is reading…')
  await go(step({ kind: 'answer', text: 'Three hours.' }))
  await expect(answer).toContainText('Three hours.')
  expect((await answer.boundingBox())!.y).toBeGreaterThan((await list(page).boundingBox())!.y)
  await expect(field).toHaveValue('')
  await expect(field).toBeFocused()
  await expect(button(page, 'Log work')).toBeEnabled()
  // Without an answer the question stays where it was typed, and so does the answer before it.
  await next({ problem: 'busy' })
  await field.fill('and with the lunch?')
  await field.press('Enter')
  await expect(smart(page)).toContainText('No answer: Claude is busy')
  await expect(field).toHaveValue('and with the lunch?')
  await expect(answer).toContainText('Three hours.')
  await expect(list(page)).toHaveCount(1)
}))

test('the next question can be asked in the answer itself, also beside a draft', async () => withEngine({}, async ({ page, next, told }) => {
  await start(page)
  const answer = smart(page).getByRole('group', { name: 'Answer' }), more = page.getByLabel('Ask more'), ask = async (question: string) => { await more.fill(question); await more.press('Enter') }
  await next(step({ kind: 'answer', text: 'Nothing yet.' }), step({ kind: 'answer', text: 'The same.' }), { problem: 'busy' })
  await tell(page, 'how much did I work in November?')
  await expect(answer).toContainText('Nothing yet.')
  await ask('and in October?')
  await expect(answer).toContainText('The same.')
  await expect(answer).toContainText('and in October?')
  await expect(box(page)).toHaveValue('')
  expect((await told()).map(({ turns }) => turns.length)).toEqual([1, 3])
  await ask('and in May?')
  await expect(smart(page)).toContainText('No answer: Claude is busy')
  await expect(box(page)).toHaveValue('and in May?')
  await expect(answer).toContainText('The same.')
  await next(step({ rows: [line({ from: '09:00', to: '12:00', task: '@Triage', said: 'Northwind' })] }), step({ kind: 'answer', text: 'Three hours.' }), step({ kind: 'answer', text: 'At 12:00.' }))
  await tell(page, 'Northwind 9-12')
  await expect(list(page)).toHaveCount(1)
  await change(page, 'how much is that?')
  await expect(answer).toContainText('Three hours.')
  await ask('when does it end?')
  await expect(answer).toContainText('At 12:00.')
  await expect(page.getByLabel(/^Change it/)).toHaveValue('')
  await expect(list(page)).toHaveCount(1)
  await expect(button(page, 'Log work')).toBeEnabled()
}))

test('a question of the engine is answered with a press, and goes on in the same conversation', async () => withEngine({}, async ({ page, next, told }) => {
  await start(page)
  await next(step({ kind: 'ask', text: 'Which one, Northwind or Globex?', choices: ['Northwind', 'Globex'] }))
  await tell(page, 'the usual, 9-12')
  const ask = smart(page).getByRole('group', { name: 'Smart Log question' })
  await expect(ask).toContainText('Which one, Northwind or Globex?')
  await next(step({ rows: [line({ from: '09:00', to: '12:00', task: '@Reporting', said: 'Globex' })] }))
  await ask.getByRole('button', { name: 'Globex' }).click()
  await expect(list(page)).toHaveText([/09:00–12:00.*Globex/])
  expect((await told())[1].turns.map(({ from, text }) => from === 'person' ? text : from)).toEqual(['the usual, 9-12', 'engine', 'Globex'])
  // About a draft: it stays as it is until the answer came.
  await next(step({ kind: 'ask', text: 'How much more?', choices: [] }))
  await change(page, 'more')
  await expect(ask).toContainText('How much more?')
  await expect(button(page, 'Log work')).toBeDisabled()
  await button(page, 'Keep draft').click()
  await expect(ask).toHaveCount(0)
  await expect(list(page)).toHaveText([/09:00–12:00.*Globex/])
}))

test('reports of HRS are changed in the form of their day, one after the other, and the next day is offered', async () => withEngine({
  held: { [days[0]]: [row(102, '09:00', '12:00', 'Tickets'), row(103, '12:00', '15:00', 'Numbers')], [days[1]]: [row(102, '09:00', '18:00', 'Monday')] }
}, async ({ page, next, hours }) => {
  await start(page)
  await next(step({ kind: 'edit', edits: [edit({ report: `@${days[0]} 1`, to: '11:00' }), edit({ report: `@${days[0]} 2`, task: '@Design sync', comment: 'Call' }), edit({ report: `@${days[1]}`, minutes: 480 })] }))
  await tell(page, 'Northwind on Sunday until 11, Globex was the Acme call, and Monday 8 hours')
  const editor = page.getByRole('dialog')
  await expect(editor.getByLabel('End', { exact: true })).toHaveValue('11:00')
  await expect(editor.getByLabel('Start', { exact: true })).toHaveValue('09:00')
  expect((await hours())[days[0]]).toHaveLength(2)
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  // The second one of this day, on the day as it is now.
  await expect(editor.getByLabel('Start', { exact: true })).toHaveValue('12:00')
  await expect(editor.getByLabel('Comment')).toHaveValue('Call')
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(editor.locator('.re-form')).toHaveCount(0)
  expect((await hours())[days[0]]).toEqual(['102 09:00 11:00 Tickets', '101 12:00 15:00 Call'])
  await editor.getByRole('button', { name: /Close/ }).first().click()
  await expect(smart(page)).toContainText(`Next: ${nice(days[1])}, 1 change`)
  await smart(page).getByRole('button', { name: 'Open', exact: true }).click()
  await expect(editor.getByLabel('End', { exact: true })).toHaveValue('17:00')
  await editor.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => (await hours())[days[1]]).toEqual(['102 09:00 17:00 Monday'])
  await editor.getByRole('button', { name: /Close/ }).first().click()
  await expect(page.getByText('Next:')).toHaveCount(0)
}))

test('reports are only deleted after the question of today, once for a day', async () => withEngine({
  held: { [days[0]]: [row(102, '09:00', '12:00', 'Tickets'), row(103, '12:00', '15:00', 'Numbers'), row(101, '15:00', '18:00', 'Design')] }
}, async ({ page, next, hours }) => {
  await start(page)
  await page.evaluate(() => { const w = window as any; w.asked = []; window.confirm = text => { w.asked.push(text); return w.asked.length > 1 } })
  const both = step({ kind: 'edit', edits: [edit({ report: `@${days[0]} 1`, remove: true }), edit({ report: `@${days[0]} 3`, remove: true })] })
  await next(both, both)
  await tell(page, 'delete Northwind and Acme on Sunday')
  await expect.poll(() => page.evaluate(() => (window as any).asked.map((text: string) => text.replace(/[\u2066-\u2069]/g, '')))).toEqual([
    `Delete these 2 reports of ${nice(days[0])} from HRS and Supabase? Jira worklogs that belong to them are deleted, too.\n\nNorthwind · Triage · 09:00–12:00\nAcme Labs · Design sync · 15:00–18:00`])
  // No is no.
  expect((await hours())[days[0]]).toHaveLength(3)
  await page.getByRole('dialog').getByRole('button', { name: /Close/ }).first().click()
  await tell(page, 'delete Northwind and Acme on Sunday')
  await expect.poll(async () => (await hours())[days[0]]).toEqual(['103 12:00 15:00 Numbers'])
  await page.getByRole('dialog').getByRole('button', { name: /Close/ }).first().click()
  // Nobody asked for a deletion: the day opens, and that is all.
  await next(step({ kind: 'edit', edits: [edit({ report: `@${days[0]}`, remove: true })] }))
  await tell(page, 'Globex 9-12 on Sunday')
  await expect(page.getByRole('dialog')).toContainText('Choose the report to delete.')
  await page.waitForTimeout(600)
  expect(await page.evaluate(() => (window as any).asked)).toHaveLength(2)
  expect((await hours())[days[0]]).toHaveLength(1)
}))

test('a report moves to another day: it is logged there first, and only then its old one is offered for removal', async () => withEngine({ held: { [days[0]]: [row(102, '09:00', '12:00', 'Tickets')] } }, async ({ page, next, hours }) => {
  await start(page)
  const moves = step({ kind: 'edit', edits: [edit({ report: `@${days[0]}`, date: days[1] })] }), old = page.getByRole('group', { name: 'Next day' })
  await next(moves)
  await tell(page, 'Northwind was on Monday')
  await expect(list(page)).toHaveText([new RegExp(`${nice(days[1])}.*09:00–12:00.*Northwind.*Tickets`)])
  await expect(old).toHaveText(`Then: ${nice(days[0])}, delete 1`)
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('1 report saved')
  expect(await hours()).toMatchObject({ [days[0]]: ['102 09:00 12:00 Tickets'], [days[1]]: ['102 09:00 12:00 Tickets'] })
  // Something else can be written first. It waits.
  await next(step({ rows: [line({ date: days[2], from: '09:00', to: '10:00', task: '@Reporting', said: 'Globex' })] }))
  await tell(page, 'Globex 9-10 on Tuesday')
  await expect(list(page)).toHaveText([/09:00–10:00.*Globex/])
  await expect(old).toHaveText(`Then: ${nice(days[0])}, delete 1`)
  await button(page, 'Back').click()
  await expect(old).toHaveText(`Next: ${nice(days[0])}, delete 1OpenSkip`)
  await button(page, 'Open').click()
  await expect.poll(async () => (await hours())[days[0]]).toEqual([])
  await page.getByRole('dialog').getByRole('button', { name: /Close/ }).first().click()
  await expect(old).toHaveCount(0)
}))

test('a report that was to move stays where it is in HRS when that was taken back or left out', async () => withEngine({ held: { [days[0]]: [row(102, '09:00', '12:00', 'Tickets')] } }, async ({ page, next, hours }) => {
  await start(page)
  const old = page.getByRole('group', { name: 'Next day' }), globex = line({ date: days[1], from: '13:00', to: '15:00', task: '@Reporting', said: 'Globex' })
  const moves = step({ kind: 'edit', edits: [edit({ report: `@${days[0]}`, date: days[1] })] })
  await next(step({ rows: [globex] }), moves)
  await tell(page, 'Globex on Monday 13-15')
  await expect(list(page)).toHaveCount(1)
  await change(page, 'and Northwind of Sunday was on Monday')
  await expect(list(page)).toHaveCount(2)
  await expect(old).toHaveText(`Then: ${nice(days[0])}, delete 1`)
  await button(page, 'Undo last change').click()
  await expect(list(page)).toHaveCount(1)
  await expect(old).toHaveCount(0)
  // Moved again, and then to another day: it is still the same report.
  await next(moves, step({ kind: 'change', rows: [globex, line({ date: days[2], from: '09:00', to: '12:00', task: '@Triage', comment: 'Tickets' })] }))
  await change(page, 'Northwind of Sunday was on Monday')
  await expect(list(page)).toHaveCount(2)
  await change(page, 'no, on Tuesday')
  await expect(list(page).nth(1)).toContainText(nice(days[2]))
  await expect(old).toHaveText(`Then: ${nice(days[0])}, delete 1`)
  await next(step({ kind: 'change', rows: [globex] }))
  await change(page, 'leave Northwind out')
  await expect(list(page)).toHaveCount(1)
  await expect(old).toHaveCount(0)
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('1 report saved')
  await expect(old).toHaveCount(0)
  expect((await hours())[days[0]]).toEqual(['102 09:00 12:00 Tickets'])
}))

for (const width of [0, 320]) (width ? phoneTest : test)(`what the engine wrote is read to its end before a press, ${width ? 'on the narrowest phone' : 'in the window'}`, async () => withEngine({
  held: { [days[0]]: [row(102, '09:00', '12:00', 'Tickets'), row(103, '12:00', '18:00', 'Numbers')] }
}, async ({ page, next }) => {
  if (width) await onPhone(page, width, 740)
  await expect(page.locator('.tray-no-tasks')).toHaveCount(0)
  await start(page)
  /** Nothing of this text is cut off, and nothing on the page ends behind the edge of the screen. A phone would show the page smaller then, and innerWidth grows with it. */
  const whole = async (text: Locator) => {
    await expect.poll(() => text.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1)).toBe(true)
    await expect.poll(() => page.evaluate(edge => [...document.querySelectorAll('.tray-content *')].filter(el => el.getBoundingClientRect().right > edge).map(el => el.textContent), width || 430)).toEqual([])
  }
  const own = 'Fixed the urgent faults of the order screen and wrote down what Dana and Ron decided about the next release', typed = 'prepared all the slides for the design review of Tuesday'
  await next(step({ rows: [
    line({ date: days[1], from: '09:00', to: '12:00', task: '@Triage', said: 'Northwind', comment: typed }),
    line({ date: days[1], from: '12:00', to: '18:00', task: '@Reporting', said: 'Globex', comment: own, guessed: ['comment'] })
  ] }))
  await tell(page, `On Monday Northwind 9-12, ${typed}, then Globex until 18, write a comment`)
  await expect(list(page).nth(1)).toContainText('Check comment')
  await expect(list(page).nth(1).locator('.sbp-own')).toHaveText(own)
  await whole(list(page).nth(1).locator('.sbp-own'))
  // What the person typed is cut in the window only, where the mouse shows the rest.
  if (width) await whole(list(page).nth(0).locator('.sbp-what > bdi').last())
  await button(page, 'Back').click()

  const choice = 'Only the days of this week that have no report at all, and the ones with less than four hours'
  await next(step({ kind: 'ask', text: 'Which days?', choices: ['Today', choice] }))
  await tell(page, 'fill the days with Globex')
  await whole(smart(page).getByRole('button', { name: choice }).locator('bdi'))
  await button(page, 'Cancel').click()

  await next(step({ kind: 'edit', edits: [edit({ report: `@${days[0]}`, date: days[1] }), edit({ report: `@${days[0]} 2`, to: '17:00' })] }))
  await tell(page, 'Northwind of Sunday was on Monday, and Globex on Sunday only until 17')
  await button(page, 'Log work').click()
  const old = page.getByRole('group', { name: 'Next day' }).locator('span')
  await expect(old).toHaveText(`Next: ${nice(days[0])}, 1 change, delete 1`)
  await whole(old)
}))

test('without the engine the rules read, one line says why, and a question is not read as a report', async () => withEngine({}, async ({ page, next }) => {
  await start(page)
  await next({ problem: 'busy' }, 'throw', { problem: 'credit' }, { problem: 'credit' })
  await tell(page, 'Northwind 9-12 tickets')
  await expect(smart(page)).toContainText('Read without AI: Claude is busy')
  await expect(smart(page).getByLabel('Start', { exact: true })).toHaveValue('09:00')
  await expect(button(page, 'Log work')).toBeEnabled()
  await tell(page, 'Northwind 10-12 tickets')
  await expect(smart(page)).toContainText('Read without AI: Claude was not reached')
  await expect(smart(page).getByLabel('Start', { exact: true })).toHaveValue('10:00')
  // The app answers what it can count itself. What it cannot is said, and is no report either.
  await tell(page, 'how many hours for Northwind?')
  await expect(smart(page)).toContainText('Answered without AI: Claude has no credit left')
  await expect(smart(page)).toContainText('Hours for Northwind')
  await tell(page, 'how many hours a day on average for Northwind?')
  await expect(smart(page)).toContainText('No answer: Claude has no credit left')
  await expect(button(page, 'Log work')).toHaveCount(0)
  await expect(box(page)).toHaveValue('how many hours a day on average for Northwind?')
}))

test('Cancel, × and a new text end the reading, and a late answer changes nothing', async () => withEngine({}, async ({ page, next, go, stops, told }) => {
  await start(page)
  const late = step({ rows: [line({ from: '09:00', to: '12:00', task: '@Triage', said: 'Northwind' })] })
  await next('hold')
  await tell(page, 'Northwind 9-12')
  await expect(smart(page)).toContainText('Claude is reading…')
  await button(page, 'Cancel').click()
  await go(late)
  await page.waitForTimeout(300)
  await expect(list(page)).toHaveCount(0)
  await expect(smart(page)).not.toContainText('Read without AI')
  await expect(box(page)).toHaveValue('Northwind 9-12')
  expect(await stops()).toBe(1)

  await next('hold')
  await box(page).press('Enter')
  await expect.poll(async () => (await told()).length).toBe(2)
  await button(page, 'Close Smart Log').click()
  await go(late)
  await page.waitForTimeout(300)
  await expect(opener(page)).toContainText('Text cleared.')
  expect(await stops()).toBe(2)
}))

/** HRS ends the sign-in, and says who signs in by hand afterwards. */
async function signedOut({ app, page, set }: Ctx, who: string) {
  await app.evaluate(({ ipcMain }, who) => {
    ipcMain.removeHandler('hrs:getSessionUser')
    ipcMain.handle('hrs:getSessionUser', (_event, session: string) => session === 'e2e' ? 'dana' : who)
  }, who)
  // The app started with a name of its own test mode.
  await page.evaluate(() => localStorage.removeItem('hrs.connected-by.v1'))
  await page.reload()
  await page.evaluate(() => { window.confirm = () => true })
  await page.waitForTimeout(800)
  return async () => {
    await set({ signedIn: false })
    await tab(page, 'Settings').click()
    await tab(page, 'Log').click()
    await expect(button(page, 'Sign in to HRS')).toBeVisible()
  }
}
async function signIn(page: Page) {
  await button(page, 'Sign in to HRS').click()
  await expect(page.locator('.tray-month-label')).toBeVisible()
  await tab(page, 'Log').click()
}
for (const [who, name] of [['the same person', 'dana'], ['another person', 'noam']] as const) test(`HRS ends the sign-in while the engine reads, and ${who} signs in`, async () => withEngine({}, async x => {
  const { page, next, go, told, get } = x, end = await signedOut(x, name)
  await start(page)
  await next(step({ kind: 'answer', text: 'A private answer.' }), 'hold')
  await tell(page, 'how much?')
  await expect(smart(page)).toContainText('A private answer.')
  await tell(page, 'Northwind 9-12')
  await expect.poll(async () => (await told()).length).toBe(2)
  await end()
  await go(step({ rows: [line({ from: '09:00', to: '12:00', task: '@Triage', said: 'Northwind' })] }))
  await signIn(page)
  if (name === 'dana') {
    if (await opener(page).isVisible()) await opener(page).click()
    await expect(box(page)).toHaveValue('Northwind 9-12')
    await expect(list(page)).toHaveText([/09:00–12:00.*Northwind/])
  } else {
    await expect(opener(page)).toContainText('What did you do?')
    await opener(page).click()
    await expect(page.locator('.tray-smart-slot')).not.toContainText(/Northwind|private/)
    // Nor does the engine hear of the one before.
    await next(step({ kind: 'answer', text: 'Hello.' }))
    await tell(page, 'hello?')
    await expect(smart(page)).toContainText('Hello.')
    expect((await told())[2].turns).toHaveLength(1)
  }
  expect((await get()).posts).toEqual([])
}))

test('an answer that comes after midnight is not used for the day before', async () => withEngine({}, async ({ page, next, go }) => {
  await page.clock.install({ time: new Date(dayjs().format('YYYY-MM-DD') + 'T23:58:00') })
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  await next('hold')
  await tell(page, 'today Northwind 9-12')
  await expect(smart(page)).toContainText('Claude is reading…')
  await page.clock.runFor(180_000)
  await go(step({ rows: [line({ date: dayjs().format('YYYY-MM-DD'), from: '09:00', to: '12:00', task: '@Triage', said: 'Northwind' })] }))
  await expect(smart(page)).toContainText('The day changed while planning. Preview again.')
  await expect(list(page)).toHaveCount(0)
}))

test('a meeting is told to the engine and marked as reported', async () => withEngine({ meetings: [{
  subject: 'Weekly sync', startTime: `${days[0]} 10:00:00`, endTime: `${days[0]} 11:00:00`, participants: 'Noa Example', attendeeEmails: ['noa@example.invalid'], attendanceEmails: [], attendanceCount: null
}] }, async ({ page, next, told, hours }) => {
  await start(page)
  await button(page, 'Sync Meetings').click()
  await expect(button(page, '1 to report')).toBeVisible()
  await next(step({ rows: [line({ task: '@Triage', meeting: '@Weekly', said: 'the meeting' })] }))
  await tell(page, 'the meeting of Sunday for Northwind')
  await expect(list(page)).toHaveText([/10:00–11:00.*Northwind.*Weekly sync/])
  expect((await told())[0].facts).toMatch(new RegExp(`^m1 ${days[0]} Sun 10:00-11:00 "Weekly sync"$`, 'm'))
  expect((await told())[0].facts).not.toContain('example.invalid')
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('1 report saved')
  expect((await hours())[days[0]]).toEqual(['102 10:00 11:00 Weekly sync'])
  await next(step({ kind: 'answer', text: 'None.' }))
  await tell(page, 'which meetings are open?')
  await expect(smart(page)).toContainText('None.')
  expect((await told()).at(-1)!.facts).toContain('MEETINGS THAT ARE NOT REPORTED: none')
}))

test('without an engine everything is as before, and one small link leads to the engines', async () => withEngine({}, async ({ page, told }) => {
  await start(page)
  await opener(page).click()
  await expect(button(page, 'Connect AI')).toBeVisible()
  await expect(smart(page)).not.toContainText('no AI')
  await expect(box(page)).toHaveAttribute('placeholder', /several days/)
  await tell(page, 'Northwind 9-12 tickets?')
  await expect(smart(page).getByLabel('Start', { exact: true })).toHaveValue('09:00')
  await expect(page.getByLabel('Change it', { exact: true })).toBeVisible()
  expect(await told()).toEqual([])
  await button(page, 'Connect AI').click()
  await expect(page.getByRole('tab', { name: 'Settings', selected: true })).toBeVisible()
}, { ...CLAUDE, engine: null, kept: [] }))
