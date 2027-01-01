import { expect, test, type Page } from '@playwright/test'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import * as XLSX from 'xlsx'
import type { AiState } from '../../src/ai/contract'
import type { ThoughtAnswer } from '../../src/botti/page'
import { readThought } from '../../src/botti/rules'
import { clock } from '../../src/clock'
import { MAIL } from '../ai/botti-world'
import { withBotti } from './botti-app'
import { monthOf } from './botti-data'

// The screen of Botti in the running app. It is one conversation: it opens with a sentence about the month, everything else comes of what is asked,
// and something to choose from appears only when the engine or the app has to know something.
test.setTimeout(120_000)
const CLAUDE: AiState = { engine: 'claude', model: 'one', modelName: 'One', kept: ['claude'], who: '', problem: null }
const gives = (step: object): ThoughtAnswer => ({ thought: readThought(step)! })
const hours = (months: string[], customer?: string) => clock(months.flatMap(month => monthOf(month).rows).filter(row => !customer || row.customer === customer).reduce((sum, { minutes }) => sum + minutes, 0))
const open = async (page: Page) => { await page.getByRole('tab', { name: 'Botti', exact: true }).click(); await expect(page.locator('.bo')).toBeVisible() }
const now = (page: Page) => page.getByRole('region', { name: 'Right now', exact: true }), answer = (page: Page) => page.getByRole('region', { name: 'Answer', exact: true }), card = (page: Page) => page.getByRole('region', { name: 'Ask Botti' })
const ask = async (page: Page, text: string) => { const field = card(page).getByRole('textbox'); await field.fill(text); await field.press('Enter') }
const DECEMBER = `Acme took ${hours(['2026-12'], 'Acme')}.`

test('it opens with the field and one sentence, and nothing else', async () => withBotti(async ({ page, get }) => {
  await open(page)
  await expect(now(page)).toContainText(hours(['2026-12']))
  // No places, no spans, no prepared questions: one field.
  await expect(page.locator('.bo').locator('[role=tab], [role=tablist], .tu-seg, select')).toHaveCount(0)
  await expect(card(page).getByRole('button')).toHaveText(['Connect AI', ''])
  await expect(card(page).getByRole('textbox')).toHaveAttribute('placeholder', 'Ask anything about your work')
  // No card, no list, no chart: what there is to see comes when somebody asks.
  await expect(now(page).getByRole('status')).toHaveCount(1)
  await expect(page.locator('.bo').locator('.tu-card, svg:not(button svg), li, h2, h3')).toHaveCount(0)
  await expect(now(page).getByRole('button')).toHaveCount(0)
  // It is made by the app alone.
  expect(await get()).toMatchObject({ told: [], comments: [], reads: [] })
  // Another month in the header is another sentence.
  await page.getByRole('button', { name: 'Previous month' }).click()
  await expect(now(page)).toContainText(hours(['2026-11']))
}))

test('what is behind a number opens, and from there the day', async () => withBotti(async ({ page }) => {
  await open(page)
  await ask(page, 'Hours by customer in December')
  const reports = monthOf('2026-12').rows.filter(({ customer }) => customer === 'Contoso')
  await answer(page).getByRole('button', { name: /Contoso/ }).first().click()
  await expect(answer(page).locator('.br-report')).toHaveCount(reports.length)
  await answer(page).locator('.br-report').first().click()
  await expect(page.getByRole('tab', { name: 'Log', exact: true })).toHaveAttribute('aria-selected', 'true')
  // The conversation is still there afterwards.
  await page.getByRole('tab', { name: 'Botti', exact: true }).click()
  await expect(answer(page)).toContainText('Hours by customer in December')
}))

test('the customers of an answer keep their colours when another month was open meanwhile', async () => withBotti(async ({ page }) => {
  await open(page)
  await ask(page, 'Hours by customer in December')
  const colours = () => answer(page).locator('[style*="--bo-"]').evaluateAll(marks => marks.map(mark => mark.getAttribute('style')))
  await expect.poll(async () => (await colours()).length).toBeGreaterThan(1)
  const before = await colours()
  await page.getByRole('tab', { name: 'Log', exact: true }).click()
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Previous month' }).click()
  await open(page)
  await expect(answer(page)).toContainText('Hours by customer in December')
  expect(await colours()).toEqual(before)
}))

test('a month that did not load says so, and the sentence is about the others', async () => withBotti(async ({ page, set }) => {
  await open(page)
  await expect(now(page).getByRole('status').first()).toContainText('October did not load.')
  await expect(now(page)).toContainText(hours(['2026-12']))
  await set({ failing: [] })
  await now(page).getByRole('button', { name: 'Try again' }).click()
  await expect(now(page)).not.toContainText('did not load')
}, { failing: ['2026-10'] }))

test('a question without an engine is answered by the app, and a report goes to Smart Log', async () => withBotti(async ({ page, get }) => {
  await open(page)
  await ask(page, 'Hours by customer in December')
  await expect(answer(page)).toContainText(hours(['2026-12'], 'Acme'))
  await expect(now(page)).toHaveCount(0)
  await ask(page, 'Hours by week in November')
  await expect(answer(page).getByRole('heading', { name: 'Hours by week in November' })).toBeVisible()
  // An earlier page stands in front again, and × leads back to the beginning.
  const earlier = page.getByRole('region', { name: 'Earlier questions' }).getByRole('button')
  await expect(earlier).toHaveText(['Hours by customer in December'])
  await earlier.click()
  await expect(answer(page)).toContainText(hours(['2026-12'], 'Acme'))
  await answer(page).getByRole('button', { name: 'Close the answer' }).click()
  await expect(answer(page)).toHaveCount(0)
  await expect(now(page)).toContainText(hours(['2026-12']))
  await expect(earlier).toHaveCount(2)
  // What the app finds by itself is one question away, also without an engine. A line of it asks the next one.
  await ask(page, 'What stands out?')
  await expect(answer(page).getByRole('listitem').first()).toBeVisible()
  await ask(page, 'Which meetings are not reported?')
  await expect(answer(page)).toContainText('Meetings to report')
  await ask(page, 'Which days miss hours?')
  await expect(answer(page)).toContainText('Days that miss hours')
  await ask(page, 'Acme 3 hours today')
  await card(page).getByRole('button', { name: 'Continue in Smart Log' }).click()
  await expect(page.getByLabel('Describe work')).toHaveValue('Acme 3 hours today')
  expect((await get()).told).toEqual([])
}))

test('the connected engine looks, puts a page together, and asks when it needs to know something', async () => withBotti(async ({ page, get }) => {
  await open(page)
  await expect(card(page)).toContainText('Claude')
  await ask(page, 'Which customer took the most of December?')
  await expect(answer(page)).toContainText(DECEMBER)
  await expect(answer(page).getByRole('region', { name: 'December by customer' })).toBeVisible()
  const [first] = (await get()).told as { facts: string; turns: { from: string; text: string }[] }[]
  expect(first.facts).toContain('The person looks at 2026-12.')
  expect(first.turns.map(({ from }) => from)).toEqual(['app', 'person', 'app'])
  expect(first.turns[1].text).toBe('Which customer took the most of December?')
  // Another direction for this answer. Before it goes there, the engine has to know something.
  await answer(page).getByRole('button', { name: 'And who took November?' }).click()
  const question = card(page).getByRole('group', { name: 'Question of the AI' })
  await expect(question).toContainText('And who took November?')
  await expect(question).toContainText('With or without meetings?')
  await expect(card(page).getByRole('textbox')).toHaveAttribute('placeholder', 'Your answer')
  await question.getByRole('button', { name: 'Without' }).click()
  await expect(answer(page)).toContainText('Globex, by far.')
  await expect(answer(page).getByRole('heading', { name: 'And who took November? · Without' })).toBeVisible()
  await expect(question).toHaveCount(0)
  const { told } = await get(), last = JSON.stringify(told[told.length - 1])
  for (const said of ['Which customer took the most of December?', 'And who took November?', 'With or without meetings?']) expect(last).toContain(said)
}, { ai: CLAUDE, answers: [
  gives({ kind: 'look', doing: 'Looking at December', look: [{ about: 'reports', from: '2026-12-01', to: '2026-12-17', by: 'customer' }] }),
  gives({ kind: 'page', say: DECEMBER, views: [{ as: 'table', title: 'December by customer', table: 5 }], next: ['And who took November?'] }),
  gives({ kind: 'ask', text: 'With or without meetings?', choices: ['With', 'Without'] }), gives({ kind: 'page', say: 'Globex, by far.' })
] }))

test('a question can be cancelled, and without an answer of the engine the app says why', async () => withBotti(async ({ page }) => {
  await open(page)
  const field = card(page).getByRole('textbox')
  await ask(page, 'Where did my time go?')
  await expect(card(page)).toContainText('Claude is reading…')
  await card(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(card(page)).not.toContainText('Claude is reading…')
  await expect(field).toHaveValue('Where did my time go?')
  await field.press('Enter')
  await expect(card(page)).toContainText('No answer: Claude is busy')
  await ask(page, 'Hours by customer in December')
  await expect(card(page)).toContainText('Answered without AI: Claude is busy')
  await expect(answer(page)).toContainText(hours(['2026-12'], 'Acme'))
}, { ai: CLAUDE, answers: ['later'] }))

test('for a question about matters the engine reads the comments by itself, and only once', async () => withBotti(async ({ page, get }) => {
  await open(page)
  await ask(page, 'How did the payments screen come about?')
  await expect(answer(page)).toContainText('It began in October.')
  await ask(page, 'And the refunds?')
  await expect(answer(page)).toContainText('They began in December.')
  const { comments } = await get()
  expect(comments).toHaveLength(1)
  // What a comment says goes there, but no hours.
  expect(JSON.stringify(comments)).toContain('Sales dashboard')
  expect(JSON.stringify(comments)).not.toContain('minutes')
}, { ai: CLAUDE, threads: { plan: { threads: [], single: [] } } as never, answers: [
  gives({ kind: 'look', doing: 'Following the payments screen', look: [{ about: 'threads', from: '2026-10-01', to: '2026-12-17' }] }), gives({ kind: 'page', say: 'It began in October.', views: [{ as: 'items', table: 5 }] }),
  gives({ kind: 'look', doing: 'Following the refunds', look: [{ about: 'threads', from: '2026-10-01', to: '2026-12-17' }] }), gives({ kind: 'page', say: 'They began in December.', views: [{ as: 'items', table: 6 }] })
] }))

const OWE: ThoughtAnswer[] = [gives({ kind: 'look', doing: 'Looking at your mail', look: [{ about: 'mail', from: '2026-12-03', to: '2026-12-31' }] }), gives({ kind: 'page', say: 'Dana waits for a price.', views: [{ as: 'items', title: 'Owed', table: 5 }] })]
test('the mail is read when the person allows it, and then its tasks are in the conversation', async () => withBotti(async ({ page, get, set }) => {
  await open(page)
  // Nothing is offered before a question needs it. Then it says what is read and who gets it.
  await expect(page.locator('.bo')).not.toContainText(/mail/i)
  await ask(page, 'What do I still owe people?')
  await expect(card(page)).toContainText('Your mail of the last two weeks, in all folders, is read and sent to Anthropic.')
  expect((await get()).reads).toEqual([])
  await card(page).getByRole('button', { name: 'Read my mail' }).click()
  await expect(answer(page)).toContainText('Dana waits for a price.')
  const task = answer(page).getByRole('listitem').filter({ hasText: 'Send Dana the price of the refund screen' })
  await expect(task).toContainText('Dana Levi')
  await task.getByRole('button').click()
  await expect(task).toContainText('You have not answered')
  await task.getByRole('button', { name: 'Done' }).click()
  await expect.poll(async () => (await get()).marks).toEqual(['1 done'])
  await expect(task.getByRole('button', { name: 'Undo' })).toBeVisible()
  // From then on nobody is asked again.
  await set({ answers: OWE })
  await ask(page, 'And now?')
  await expect(card(page).getByRole('button', { name: 'Read my mail' })).toHaveCount(0)
  await answer(page).getByRole('button', { name: 'Close the answer' }).click()
  await expect(now(page)).toContainText(hours(['2026-12']))
  await expect(page.locator('.bo')).not.toContainText(/your mail/i)
}, { ai: CLAUDE, answers: OWE, reading: { steps: [{ at: 'mail', done: 12, of: 46 }], end: { state: MAIL } } }))

test('a question goes on without the mail when the person does not want it read', async () => withBotti(async ({ page, get }) => {
  await open(page)
  await ask(page, 'What do I still owe people?')
  await card(page).getByRole('button', { name: 'Go on without mail' }).click()
  await expect(answer(page)).toContainText('I do not know your mail.')
  const { told, reads } = await get()
  expect(reads).toEqual([])
  expect(JSON.stringify(told[told.length - 1])).toContain('The mail was not read.')
}, { ai: CLAUDE, answers: [OWE[0], gives({ kind: 'page', say: 'I do not know your mail.' })] }))

test('an Excel file is in Downloads with its answer, once, and can be opened from there', async () => withBotti(async ({ app, page, set }) => {
  const downloads = await app.evaluate(({ app, shell, dialog }) => {
    const seen = (globalThis as any).files = { opened: [] as string[], shown: [] as string[], dialogs: 0, to: '' }
    shell.openPath = async file => { seen.opened.push(file); return '' }
    shell.showItemInFolder = file => { seen.shown.push(file) }
    dialog.showSaveDialog = (async () => { seen.dialogs++; return { canceled: !seen.to, filePath: seen.to } }) as typeof dialog.showSaveDialog
    return app.getPath('downloads')
  })
  const seen = () => app.evaluate(() => (globalThis as any).files), file = answer(page).getByRole('region', { name: 'Excel file' }), reports = monthOf('2026-12').rows, total = `${reports.length} reports, ${hours(['2026-12'])}`
  await writeFile(path.join(downloads, 'December 2026.xlsx'), 'of somebody else')
  await open(page)
  await ask(page, 'export December to Excel')
  await expect(file).toContainText('December 2026 (2).xlsx')
  await expect(file).toContainText(total)
  await expect(file.getByRole('button')).toHaveText(['Show in folder', 'Open'])
  const book = XLSX.read(await readFile(path.join(downloads, 'December 2026 (2).xlsx'))), rows = XLSX.utils.sheet_to_json<string[]>(book.Sheets.Reports, { header: 1, raw: false })
  expect([rows.length, rows[0][0], rows.at(-1)![0], rows.at(-1)![4]]).toEqual([reports.length + 2, 'Date', 'TOTAL', hours(['2026-12'])])
  await file.getByRole('button', { name: 'Open' }).click()
  await file.getByRole('button', { name: 'Show in folder' }).click()
  await expect.poll(seen).toMatchObject({ opened: [path.join(downloads, 'December 2026 (2).xlsx')], shown: [path.join(downloads, 'December 2026 (2).xlsx')], dialogs: 0 })

  // An engine asks for it in its own way. Back at the first answer nothing is saved once more.
  await set({ ai: CLAUDE, answers: [gives({ kind: 'page', say: 'כל הדיווחים של דצמבר.', file: { name: 'דצמבר 2026', sheets: [{ name: 'דיווחים', table: 1, as: 'reports' }] } })] })
  await page.reload()
  await open(page)
  await ask(page, 'תוציא לי את דצמבר לאקסל')
  await expect(answer(page)).toContainText('כל הדיווחים של דצמבר.')
  await expect(file).toContainText('דצמבר 2026.xlsx')
  await expect(file.getByRole('button', { name: 'Open' })).toBeVisible()
  await answer(page).getByRole('button', { name: 'Close the answer' }).click()
  await page.getByRole('region', { name: 'Earlier questions' }).getByRole('button', { name: 'תוציא לי את דצמבר לאקסל' }).click()
  await expect(file.getByRole('button', { name: 'Open' })).toBeVisible()
  expect((await readdir(downloads)).sort()).toEqual(['December 2026 (2).xlsx', 'December 2026.xlsx', 'דצמבר 2026.xlsx'])

  // The folder cannot be written to: it says so, and the window for saving is offered.
  const other = path.join(path.dirname(downloads), 'Other')
  await mkdir(other)
  await rm(downloads, { recursive: true })
  await set({ answers: [gives({ kind: 'page', say: 'Every report of December.', file: { name: 'December', sheets: [{ table: 1, as: 'reports' }] } })] })
  await ask(page, 'December as a file')
  await expect(file).toContainText('Not saved')
  await app.evaluate((_electron, to) => { (globalThis as any).files.to = to }, path.join(other, 'Mine.xlsx'))
  await file.getByRole('button', { name: 'Save' }).click()
  await expect(file).toContainText('Mine.xlsx')
  await expect(file).toContainText(total)
  expect([await readdir(other), (await seen()).dialogs]).toEqual([['Mine.xlsx'], 1])
}))

test('a file without a month that did not load says so', async () => withBotti(async ({ app, page }) => {
  const downloads = await app.evaluate(({ app }) => app.getPath('downloads')), file = answer(page).getByRole('region', { name: 'Excel file' }), lost = 'October 2026 did not load and is not counted.'
  await open(page)
  await ask(page, 'export the last 3 months to Excel')
  await expect(file).toContainText(lost)
  await expect(file.getByRole('button', { name: 'Open' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  const [name] = await readdir(downloads), book = XLSX.read(await readFile(path.join(downloads, name)))
  expect(XLSX.utils.sheet_to_json<string[]>(book.Sheets.Reports, { header: 1 }).at(-1)).toEqual([lost])
}, { failing: ['2026-10'] }))
