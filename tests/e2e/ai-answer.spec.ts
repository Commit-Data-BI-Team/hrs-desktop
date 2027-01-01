import { expect, test, type CDPSession, type Page } from '@playwright/test'
import { _electron as electron, type ElectronApplication } from 'playwright'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { build } from 'vite'
import type { Answer, Table } from '../../src/ai/contract'
import { lookUp } from '../../src/ai/look'
import { QUESTIONS, RETAIL, sourceOf, TODAY } from '../ai/questions'
import type { AnswerHarness } from './answer-harness'
import { onPhone, phoneTest } from './phone-look'

// The answer as it stands in Smart Log, with tables that the app really computed from the invented months.

let app: ElectronApplication, page: Page, devtools: CDPSession, dir = '', code = '', css = ''
test.beforeAll(async () => {
  const made = await build({
    configFile: false, logLevel: 'silent', esbuild: { jsx: 'automatic' }, define: { 'process.env.NODE_ENV': '"production"' },
    build: { write: false, minify: false, lib: { entry: path.resolve('tests/e2e/answer-harness.tsx'), formats: ['iife'], name: 'answerHarness', cssFileName: 'answer' } }
  })
  const files = (Array.isArray(made) ? made : [made]).flatMap(part => ('output' in part ? part.output : []))
  code = files.map(file => (file.type === 'chunk' ? file.code : '')).join('\n')
  css = files.map(file => (file.type === 'asset' && file.fileName.endsWith('.css') ? String(file.source) : '')).join('\n')
  dir = await mkdtemp(path.join(tmpdir(), 'hrs-answer-'))
  app = await electron.launch({ args: ['.', '--user-data-dir=' + dir], env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', E2E_USE_FILE: '1' } })
  page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.clock.setFixedTime(new Date(`${TODAY}T15:00:00`))
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  await ready()
})
test.afterAll(async () => {
  await app?.close()
  await rm(dir, { recursive: true, force: true })
})

/** The styles of the component stand behind those of the app and before those of the phone, as in a build. */
async function ready() {
  await page.evaluate(text => {
    const style = document.createElement('style'), phone = [...document.querySelectorAll('style')].find(other => other.textContent?.includes('Only the web version loads this file'))
    style.textContent = text
    if (phone) phone.before(style)
    else document.head.append(style)
  }, css)
  await page.evaluate(code)
}
async function screen(width: number, phone: boolean) {
  if (phone) { await onPhone(page, width, 1000); await ready() }
  devtools = await page.context().newCDPSession(page)
  await devtools.send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: phone })
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
}
/** By the session that set the size: any other one, and page.screenshot(), gives the window its own size back. */
async function picture(file: string) {
  const { data } = await devtools.send('Page.captureScreenshot', { format: 'png' })
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, Buffer.from(data, 'base64'))
}

const box = () => page.locator('.sa')
const field = () => box().getByLabel('Ask more')
const rows = () => box().locator('.sa-row')
const heads = () => box().locator('thead th:visible').allInnerTexts().then(texts => texts.map(text => text.replace(/\s+/g, ' ')))
const h = <T>(use: (harness: AnswerHarness) => T) => page.evaluate(`(${use})(window.harness)`) as Promise<T>
const mount = (answer: Answer) => page.evaluate(first => (window as any).mountAnswer(first), answer)

/** The answer to a question of the set, with the table that the app computes for it. */
async function answerTo(ask: string, table = 0): Promise<Answer> {
  const found = QUESTIONS.find(question => question.ask === ask)!
  return { question: ask, text: found.say, table: (await lookUp(found.queries, sourceOf(found)))[table] }
}
const long: Table = {
  title: 'Hours by day, 1–23 Dec 2026', head: ['Day', 'Hours', 'Share', 'Reports'],
  rows: Array.from({ length: 23 }, (_, i) => [`Tue ${i + 1} Dec`, `${i + 1}:30`, `${i + 1}%`, '1']), total: ['Total', '287:30', '100%', '23'], notes: ['and 12 more']
}

test('a sentence first, its numbers in weight, and below it the table with a bar for each share', async () => {
  await screen(430, false)
  await mount(await answerTo('break down my hours by customer'))
  await expect(box().locator('.sa-question')).toHaveText('break down my hours by customer')
  await expect(box().locator('.sa-text')).toHaveText('Orchid Bank comes first with 59 hours (55%), then קמעונאות הדגמה with 26 and Globex with 18.5.')
  await expect(box().locator('.sa-text')).toHaveAttribute('dir', 'ltr') // a Hebrew customer does not turn an English sentence around
  await expect(box().locator('.sa-text strong')).toHaveText(['59 hours', '55%'])
  await expect(box().getByText('Hours by customer, 1–23 Dec 2026')).toBeVisible()
  expect(await heads()).toEqual(['Customer', 'Hours', 'Share', 'Reports', 'Days'])
  await expect(rows()).toHaveCount(5)
  await expect(rows().first()).toHaveText(/^Orchid Bank59:0055%1010$/)
  await expect(box().locator('.sa-total')).toHaveText('Total107:15100%2114')
  expect(await box().locator('.sa-bar i').evaluateAll(bars => bars.map(bar => (bar as HTMLElement).style.width))).toEqual(['55%', '24%', '17%', '3%', '1%'])
  // Numbers of one column end on one edge.
  const ends = await box().locator('.sa-row td:nth-child(2), .sa-total td:nth-child(2)').evaluateAll(cells => cells.map(cell => Math.round(cell.getBoundingClientRect().right)))
  expect(new Set(ends).size).toBe(1)
})

test('an answer in Hebrew runs from the right, and a number stays behind the English name it follows', async () => {
  const answer = await answerTo('כמה שעות עבדתי על אורכיד החודש?')
  await mount({ ...answer, text: 'עבדת על Orchid Bank 59 שעות החודש, 22:00- פחות מנובמבר.' })
  const text = box().locator('.sa-text')
  await expect(text).toHaveAttribute('dir', 'rtl')
  await expect(box().locator('.sa-question')).toHaveAttribute('dir', 'rtl')
  const place = (word: string) => text.evaluate((element, word) => {
    const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT), range = document.createRange()
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const at = node.textContent!.indexOf(word)
      if (at < 0) continue
      range.setStart(node, at)
      range.setEnd(node, at + word.length)
      return range.getBoundingClientRect().left
    }
    return NaN
  }, word)
  // From the right: "עבדת על", the customer, 59, "שעות".
  const [verb, name, number, unit] = [await place('עבדת'), await place('Orchid'), await place('59'), await place('שעות')]
  expect(verb).toBeGreaterThan(name)
  expect(name).toBeGreaterThan(number)
  expect(number).toBeGreaterThan(unit)
})

test('eight rows and then all of them, and back', async () => {
  await mount({ question: 'every day?', text: 'You worked 287:30.', table: long })
  await expect(rows()).toHaveCount(8)
  await expect(box().locator('.sa-total')).toContainText('287:30')
  await box().getByRole('button', { name: 'Show all 23' }).click()
  await expect(rows()).toHaveCount(23)
  const fewer = box().getByRole('button', { name: 'Show fewer' })
  await expect(fewer).toHaveAttribute('aria-expanded', 'true')
  await expect(fewer).toBeFocused()
  await fewer.click()
  await expect(rows()).toHaveCount(8)
  await expect(box().getByText('and 12 more')).toBeVisible()
  // One more than eight takes the place of the button.
  await h(x => x.show({ question: 'nine?', text: '', table: null }))
  await mount({ question: 'nine?', text: 'Nine.', table: { ...long, rows: long.rows.slice(0, 9) } })
  await expect(rows()).toHaveCount(9)
  await expect(box().getByRole('button', { name: /^Show/ })).toHaveCount(0)
})

test('single reports have what was done below the day, and nothing twice', async () => {
  await mount(await answerTo('when did I work on the migration?'))
  expect(await heads()).toEqual(['Day', 'Hours'])
  await expect(rows().first()).toHaveText('Sun 13 Dec 09:00–18:00Orchid Bank / Payments · Ledger review · Data migration to the new ledger9:00')
  await expect(box().locator('.sa-total')).toHaveText('2 reports13:30')
  // All of one day: the title has it already, so the times lead.
  await mount(await answerTo('What did I do yesterday?'))
  expect(await heads()).toEqual(['Time', 'Hours'])
  await expect(rows().nth(1)).toHaveText(`12:30–18:00${RETAIL} / אתר חדש · פיתוח · תיקון באגים5:30`)
  await mount(await answerTo('how much time went into each task on Payments?'))
  await expect(rows().first()).toHaveText(/^Ledger review28:30/)
})

test('without a sentence the sum stands first, and without rows only the reason', async () => {
  const answer = await answerTo('break down my hours by customer')
  await mount({ ...answer, text: '' })
  await expect(box().locator('.tu-big')).toHaveText('107:15')
  await expect(box().getByText('Hours by customer, 1–23 Dec 2026')).toHaveCount(1)
  // Of a cap it is what is left, and not how large the cap is.
  const cap = await answerTo('how much of the Payments cap was used this month?'), { head, rows: [first] } = cap.table!, left = first[head.indexOf('Left')]
  await mount({ ...cap, text: '', table: { ...cap.table!, rows: [first], total: [] } })
  await expect(box().locator('.tu-big')).toHaveText(/over$/.test(left) ? left : `${left} left`)
  await mount({ ...(await answerTo('how does that compare with November?')), text: '' })
  await expect(box().locator('.tu-big')).toHaveCount(0)
  await expect(box().locator('.sa-text')).toHaveText('Hours for Orchid Bank, 1–23 Dec 2026 and 1–30 Nov 2026')
  await mount(await answerTo('מי עבד על אורכיד החודש?'))
  await expect(box().getByText('Only a manager sees this.')).toBeVisible()
  await expect(box().locator('table')).toHaveCount(0)
  await mount({ question: 'hi', text: 'Hello.', table: null })
  await expect(box().locator('.sa-table')).toHaveCount(0)
})

test('"Ask more" sends once, keeps its text until there is an answer, and goes on in the field', async () => {
  await mount(await answerTo('how many hours did everybody work in December?'))
  await expect(box().getByRole('button', { name: 'Ask', exact: true })).toHaveCount(0)
  await field().fill('   ')
  await field().press('Enter')
  expect(await h(x => x.asked)).toEqual([])
  await field().fill('ובנובמבר?')
  await expect(field()).toHaveAttribute('dir', 'rtl')
  await field().press('Enter')
  await expect(field()).toBeDisabled()
  await expect(box().getByRole('button', { name: 'Asking…' })).toBeDisabled()
  expect(await h(x => x.asked)).toEqual(['ובנובמבר?'])
  // The old answer stays until the new one is there.
  await expect(box().locator('.sa-text')).toContainText('together 496 hours')
  // It failed: the question is still there and can be asked again.
  await h(x => x.busy(false))
  await expect(field()).toHaveValue('ובנובמבר?')
  await expect(field()).toBeFocused()
  await box().getByRole('button', { name: 'Ask', exact: true }).click()
  const next = await answerTo('How many hours did I work in November?')
  await page.evaluate(answer => { (window as any).harness.show(answer); (window as any).harness.busy(false) }, next)
  await expect(box().locator('.sa-text')).toHaveText('You worked 185 hours on 21 days.')
  await expect(field()).toHaveValue('')
  await expect(field()).toBeFocused()
  expect(await h(x => x.asked)).toEqual(['ובנובמבר?', 'ובנובמבר?'])
  await box().getByRole('button', { name: 'Close the answer' }).click()
  expect(await h(x => x.closed)).toBe(1)
})

test('marks of a text format and long dashes do not reach the person', async () => {
  await mount({ question: 'q', text: 'You worked **59:00** — 55% of `all`.', table: null })
  await expect(box().locator('.sa-text')).toHaveText('You worked 59:00, 55% of all.')
})

const NAME = 'Consolidated reporting platform for the northern region'
const WIDE: Record<string, () => Promise<Answer>> = {
  hours: () => answerTo('כמה שעות עבדתי החודש?'),
  versus: () => answerTo('תשווה בין דצמבר לנובמבר לפי לקוח'),
  list: () => answerTo('What did I do yesterday?'),
  untimed: async () => {
    const { question, text } = await answerTo('What did I do yesterday?')
    return { question, text, table: (await lookUp([{ ...QUESTIONS.find(({ ask }) => ask === question)!.queries[0], from: '2026-12-01', to: TODAY }], sourceOf({ noTimes: true })))[0] }
  },
  missing: () => answerTo('is anybody short on hours?'),
  weeks: () => answerTo('how many hours are missing in each week?'),
  caps: () => answerTo('how much of the Payments cap was used this month?'),
  days: async () => ({ question: 'show me every day of this month with the hours, the share and the number of reports, please, and also the days per week', text: 'You worked 287:30.', table: long }),
  names: async () => ({
    question: 'על איזה פרויקט עבדתי הכי הרבה?', text: `הכי הרבה על ${NAME}: 1,240 שעות, 62% מהזמן.`,
    table: {
      title: `Hours by project for ${RETAIL}, 1–23 Dec 2026`, head: ['Project', 'Hours', 'Of all hours', 'Reports', 'Days', 'Per day'],
      rows: [[`${NAME} / ${NAME}`, '1240:00', '62%', '112', '98', '12:39'], [`${RETAIL} / פלטפורמת הדיווח המאוחדת של מחוז צפון`, '760:00', '38%', '88', '80', '9:30']], total: ['Total', '2000:00', '100%', '200', '131', '15:16'], notes: []
    }
  })
}
for (const [width, phone] of [[460, false], [430, false], [375, true], [320, true]] as const) {
  ;(phone ? phoneTest : test)(`everything fits at ${width} px${phone ? ' on a phone' : ''}`, async ({}, info) => {
    await screen(width, phone)
    for (const [name, answer] of Object.entries(WIDE)) {
      await mount(await answer())
      await page.mouse.move(0, 0)
      await expect(box()).toBeVisible()
      await page.evaluate(() => Promise.all(document.getAnimations().map(move => move.finished.catch(() => {}))))
      await picture(info.outputPath(`${name}-${width}.png`))
      const facts = await box().evaluate(element => {
        const card = element.parentElement!.getBoundingClientRect(), out: string[] = []
        for (const part of element.querySelectorAll('p, th, td, button, input, strong, bdi')) {
          const { left, right, width } = part.getBoundingClientRect()
          if (width && (left < card.left - .5 || right > card.right + .5)) out.push(`${part.tagName} ${part.textContent}`)
        }
        // A number is never broken or cut, and never lies on the next one.
        for (const row of element.querySelectorAll('tr')) {
          const cells = [...row.children].filter(cell => (cell as HTMLElement).offsetParent) as HTMLElement[]
          if (row.className.startsWith('sa-bar')) continue
          for (const [i, cell] of cells.entries()) if (cell.scrollWidth > cell.clientWidth + 1 || (i && cell.getBoundingClientRect().left < cells[i - 1].getBoundingClientRect().right - .5)) out.push(`over: ${cell.textContent}`)
        }
        return { out, name: element.querySelector('.sa-row th')?.getBoundingClientRect().width ?? 999, page: document.documentElement.scrollWidth }
      })
      expect(facts.out, `${name} at ${width}`).toEqual([])
      expect(facts.page, `${name} at ${width}`).toBeLessThanOrEqual(width)
      expect(facts.name, `room for the names, ${name} at ${width}`).toBeGreaterThan(85)
      if (phone) expect((await heads()).length, name).toBeLessThanOrEqual(4)
    }
    // What is missing or left is never the column that goes.
    for (const [name, last] of [['weeks', 'Missing'], ['missing', 'Missing'], ['caps', 'Left'], ['versus', 'Difference']] as const) {
      await mount(await WIDE[name]())
      expect(await heads(), name).toContain(last)
    }
    if (phone) for (const target of await box().getByRole('button').all()) expect(Math.round((await target.boundingBox())!.height), await target.innerText()).toBeGreaterThanOrEqual(44)
  })
}
