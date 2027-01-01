import { MantineProvider } from '@mantine/core'
import '@mantine/core/styles.css'
import type { ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import '../../src/index.css'
import '../../src/components/tray-ui.css'
import '../../src/components/Botti.css'
import { WorkPart } from '../../src/components/WorkPart'
import { slotsOf } from '../../src/botti/colors'
import type { Lineage, Why, WorkThread } from '../../src/botti/contract'
import type { Data } from '../../src/botti/page'
import { timeline } from '../../src/botti/story'
import { lineage } from '../../src/botti/threads'
import type { InsightRow } from '../../src/personalInsights'
import { rows as sixMonths } from './botti-data'

// Work on a page of Botti with invented work, each state as a scene of its own.

const TODAY = '2026-12-17'
type Told = { id: string; name: string; customer: string; project: string; task?: string; key?: string; series?: true; after?: [id: string, words: string[]][]; steps: [date: string, hours: number, text: string, why?: Why, shared?: string[]][] }
const WORK: Told[] = [
  { id: 'api', name: 'Payments API', customer: 'Acme', project: 'Web shop', task: 'Payments', key: 'NW-31', steps: [
    ['2026-11-03', 6, 'Endpoints for the payments API'], ['2026-11-04', 7.5, 'Payments API, card tokens', 'words', ['payments', 'api']], ['2026-11-10', 5, 'NW-31 error codes', 'key', ['NW-31']], ['2026-11-17', 6, 'continued', 'goes-on'], ['2026-11-19', 4, 'Payments API handed over', 'words', ['payments', 'api']]] },
  { id: 'screen', name: 'Payments screen', customer: 'Acme', project: 'Web shop', task: 'Payments', key: 'NW-42', after: [['api', ['payments']]], steps: [
    ['2026-11-23', 5, 'Draft of the payments screen'], ['2026-11-24', 6, 'Payments screen, form and checks', 'words', ['payments', 'screen']], ['2026-12-01', 7, 'NW-42 saved cards', 'key', ['NW-42']], ['2026-12-02', 5.5, 'המשך', 'goes-on'], ['2026-12-08', 6, 'Payments screen on phones', 'words', ['payments', 'screen']], ['2026-12-14', 3.5, 'NW-42 fixes after the review', 'key', ['NW-42']]] },
  { id: 'refund', name: 'Refunds', customer: 'Acme', project: 'Web shop', task: 'Payments', key: 'NW-57', after: [['screen', ['payments']]], steps: [
    ['2026-12-09', 5, 'Refunds on the payments screen'], ['2026-12-10', 4, 'Refunds, part of an order', 'words', ['refunds']], ['2026-12-15', 6.5, 'NW-57 refunds to vouchers', 'key', ['NW-57']], ['2026-12-16', 4, 'continued', 'goes-on']] },
  { id: 'fraud', name: 'Fraud rules for card payments over 5,000 and for orders from new accounts', customer: 'Acme', project: 'Order checks', task: 'Payments', after: [['screen', ['card', 'payments']]], steps: [
    ['2026-12-10', 3, 'Fraud rules for card payments over 5,000 and for orders from new accounts'], ['2026-12-13', 4.5, 'Fraud rules, list of blocked cards', 'words', ['fraud', 'rules']], ['2026-12-17', 3, 'Fraud rules, tests', 'words', ['fraud', 'rules']]] },
  { id: 'orders', name: 'ממשק הזמנות', customer: 'גלים', project: 'ממשקים', task: 'ממשק הזמנות', steps: [
    ['2026-09-07', 6, 'בניית ממשק הזמנות'], ['2026-09-08', 8, 'המשך מאתמול', 'goes-on'], ['2026-11-09', 5, 'תקלה בממשק ההזמנות', 'words', ['ממשק', 'הזמנות']], ['2026-11-12', 4, 'המשך', 'goes-on'], ['2026-12-03', 6, 'שינוי מבנה הטבלאות בממשק ההזמנות', 'words', ['ממשק', 'הזמנות']], ['2026-12-10', 2, 'בדיקות', 'task']] },
  { id: 'suppliers', name: 'ממשק ספקים', customer: 'גלים', project: 'ממשקים', task: 'ממשק ספקים', after: [['orders', ['ממשק']]], steps: [
    ['2026-12-14', 5, 'אפיון ממשק ספקים'], ['2026-12-16', 4.5, 'ממשק ספקים, טעינה ראשונה', 'words', ['ממשק', 'ספקים']]] },
  { id: 'dashboard', name: 'Sales dashboard', customer: 'Contoso', project: 'Reports', task: 'Dashboards', key: 'CT-9', steps: [
    ['2026-07-06', 7, 'Sales dashboard kickoff'], ['2026-07-07', 8, 'Data model for the sales dashboard', 'words', ['sales', 'dashboard']], ['2026-07-13', 6, 'Sales dashboard, first version', 'words', ['sales', 'dashboard']], ['2026-08-03', 8, 'Sales dashboard filters', 'words', ['sales', 'dashboard']], ['2026-08-04', 6, 'cont.', 'goes-on'], ['2026-08-17', 7, 'Dashboard review with finance', 'words', ['dashboard']],
    ['2026-10-05', 5, 'CT-9 slow query', 'key', ['CT-9']], ['2026-10-06', 6, 'New index for the sales dashboard', 'words', ['sales', 'dashboard']], ['2026-11-11', 6, 'Sales dashboard, access for managers', 'words', ['sales', 'dashboard']], ['2026-12-07', 4, 'CT-9 yearly totals', 'key', ['CT-9']]] },
  { id: 'regions', name: 'Regional view', customer: 'Contoso', project: 'Reports', task: 'Dashboards', after: [['dashboard', ['dashboard']]], steps: [
    ['2026-11-25', 7, 'Regional view for the sales dashboard'], ['2026-11-26', 5, 'Regional view, map', 'words', ['regional', 'view']], ['2026-12-07', 4, 'Regional view, fixes after the review', 'words', ['regional', 'view']], ['2026-12-15', 2.5, 'Regional view shown to finance', 'words', ['regional', 'view']]] },
  { id: 'status', name: 'Weekly status', customer: 'Contoso', project: 'Reports', task: 'Meetings', series: true, steps: ['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22', '2026-11-29', '2026-12-06', '2026-12-13'].map((date): Told['steps'][number] => [date, 1, 'Weekly status', 'words', ['weekly', 'status']]) },
  { id: 'move', name: 'Storage migration', customer: 'Globex', project: 'Cloud move', task: 'Migration', steps: [
    ['2026-08-10', 9, 'Migration step 1, storage'], ['2026-08-11', 8, 'continued', 'goes-on'], ['2026-11-05', 7, 'Storage migration, last bucket', 'words', ['storage', 'migration']], ['2026-11-18', 6, 'Checks after the migration', 'words', ['migration']]] },
  { id: 'backup', name: 'Backup of the moved database', customer: 'Globex', project: 'Cloud move', task: 'Migration', after: [['move', ['moved']]], steps: [
    ['2026-12-06', 7.5, 'Backup of the moved database'], ['2026-12-13', 3, 'Backup, restore test', 'words', ['backup']]] },
  { id: 'excel', name: 'Export to Excel', customer: 'Northwind', project: 'Support', task: 'Support', steps: [['2026-12-03', 2.5, 'Export to Excel fails for large files']] },
  { id: 'login', name: 'Login error', customer: 'Northwind', project: 'Support', task: 'Support', steps: [['2026-12-08', 1.5, 'Login error on a new laptop']] },
  { id: 'course', name: 'Course for new analysts', customer: 'Orchid', project: 'Training', task: 'Course', steps: [['2026-10-21', 8, 'Course for new analysts'], ['2026-12-09', 3, 'Course for new analysts, day 2', 'words', ['course', 'analysts']]] },
  { id: 'team', name: 'Team meeting', customer: 'Office', project: 'Internal', task: 'Internal', series: true, steps: ['2026-11-05', '2026-11-12', '2026-11-19', '2026-11-26', '2026-12-03', '2026-12-10', '2026-12-17'].map((date): Told['steps'][number] => [date, 1.5, 'Team meeting', 'words', ['team', 'meeting']]) },
  { id: 'plan', name: 'Planning of next year', customer: 'Office', project: 'Internal', task: 'Internal', steps: [['2026-12-17', 2, 'Planning of next year']] }
]
/** Six matters in the same two weeks: five lines, and the one with the fewest days as dots. */
const SIX: Told[] = ([['Order archive', 'Acme', [1, 3, 8, 13, 16]], ['Price list', 'Contoso', [1, 6, 9, 14, 17]], ['ניתוח מכירות', 'גלים', [2, 7, 10, 15]], ['Access rights', 'Globex', [2, 6, 13, 17]], ['Night load', 'Northwind', [3, 8, 14, 16]], ['Course material', 'Orchid', [2, 9, 15]]] as const)
  .map(([name, customer, days]) => ({ id: name, name, customer, project: name, steps: days.map((day, i): Told['steps'][number] => [`2026-12-${String(day).padStart(2, '0')}`, 2.5, i ? `${name}, part ${i + 1}` : name, i ? 'words' : 'first', i ? name.toLowerCase().split(' ') : []]) }))
/** Reports whose comment says nothing. */
const SILENT: [date: string, customer: string, project: string, hours: number][] = [['2026-12-01', 'Northwind', 'Support', 2], ['2026-12-09', 'Northwind', 'Support', 1], ['2026-12-16', 'Northwind', 'Support', 0.5]]

/** The reports of this work with their times, and the lineage as it is told above. */
function made(work: Told[], silent = SILENT): { rows: InsightRow[]; lineage: Lineage } {
  const told = [...work.flatMap(({ id, steps, ...matter }) => steps.map(([date, hours, comment]) => ({ ...matter, thread: id, date, hours, comment }))), ...silent.map(([date, customer, project, hours]) => ({ customer, project, task: project, key: undefined, series: undefined, thread: '', date, hours, comment: 'שוטף' }))]
    .sort((a, b) => a.date.localeCompare(b.date))
  let day = '', clock = 0
  const time = (at: number) => `${String(Math.floor(at)).padStart(2, '0')}:${at % 1 ? '30' : '00'}`
  const rows = told.map(({ date, hours, comment, customer, project, task, key, series }): InsightRow => {
    if (date !== day) [day, clock] = [date, 9]
    const from = time(clock)
    clock += hours
    return { date, customer, project, task, comment, minutes: hours * 60, from, to: time(clock), issueKey: key, meeting: !!series, category: customer === 'Office' ? 'internal' : 'client' }
  })
  const threads = work.map(({ id, name, customer, project, task, key, series, after = [], steps }): WorkThread => ({
    id, name, customer, project, tasks: task ? [task] : [], issueKeys: key ? [key] : [], first: steps[0][0], last: steps[steps.length - 1][0], days: steps.length, minutes: steps.reduce((sum, [, hours]) => sum + hours * 60, 0), series: !!series,
    steps: steps.map(([date, hours, text, why = 'first', shared = []]) => ({ date, minutes: hours * 60, text, why, shared, rows: told.flatMap((row, i) => (row.thread === id && row.date === date ? [i] : [])) })), after: after.map(([id, words]) => ({ id, words }))
  }))
  return { rows, lineage: { threads, of: told.map(({ thread }) => threads.findIndex(({ id }) => id === thread)) } }
}

const root = createRoot(document.getElementById('root')!)
const calls: string[] = []
Object.assign(window, { calls })
const say = (what: string) => (text: string) => { calls.push(`${what}: ${text}`) }
let count = 0
type Made = { rows: InsightRow[]; lineage: Lineage }
const REAL = made(WORK), nameOf = (customer: string) => (customer === 'Office' ? 'Internal work' : customer)
/** The table of a page: the work of these days, or only that of some matters. */
const daysOf = ({ rows, lineage }: Made, from: string, ids?: string[]): Data['threads'] => {
  const list = timeline(rows, lineage, rows.flatMap(({ date }, i) => (date >= from && date <= TODAY ? [i] : []))).filter(({ id }) => !ids || ids.includes(id))
  return { all: lineage, ids: list.map(({ id }) => id), lines: list.map(({ line }) => line) }
}
const mattersOf = ({ lineage }: Made, ids = [...lineage.threads].sort((a, b) => b.last.localeCompare(a.last)).map(({ id }) => id)): Data['threads'] => ({ all: lineage, ids })
/** A card of a page as src/components/BottiViews.tsx makes it: the title comes from there. */
const card = (title: string, threads: Data['threads'], { rows }: Made = REAL, more: { width?: number; onAsk?: undefined } = {}) => (
  <section key={count++} className="tu-card" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 'var(--tu-gap-line)', width: more.width }}>
    <h3 className="tu-title">{title}</h3>
    <WorkPart threads={threads!} today={TODAY} slots={slotsOf(rows)} customerName={nameOf} onOpenDay={say('day')} onLog={say('log')} onAsk={'onAsk' in more ? undefined : say('ask')} />
  </section>
)
const show = (...cards: ReactNode[]) => flushSync(() => root.render(
  <MantineProvider defaultColorScheme="dark"><div id="tray-panel"><div className="tu bo" lang="en" dir="ltr">{cards}</div></div></MantineProvider>))
const ACME = ['fraud', 'refund', 'screen', 'api'], DECEMBER = '2026-12-01'
const button = (text: string) => [...document.querySelectorAll('button')].find(one => one.textContent?.includes(text))!
const press = (text: string) => button(text).click()
const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
const days = (from = DECEMBER) => show(card('December, day by day', daysOf(REAL, from)))
const matters = () => show(card('Matters since October', mattersOf(REAL)))
Object.assign(window, { scenes: {
  days: () => days(),
  daysOpened: () => { days(); press('NW-42 fixes after the review') },
  matters: () => matters(),
  mattersOpened: () => { matters(); press('Refunds') },
  /** With the other parts of a page around it. */
  page: () => {
    show(<p key="say" style={{ padding: '4px 16px 14px', fontSize: 15, lineHeight: 1.5 }}>Refunds came out of the payments screen on 9 December. Since then you worked on them for 19:30.</p>,
      card('Refunds and what they came out of', mattersOf(REAL, ['screen', 'refund'])), card('The days on both', daysOf(REAL, DECEMBER, ['screen', 'refund'])))
    press('Refunds')
  },
  six: () => { const six = made(SIX, []); show(card('December, day by day', daysOf(six, DECEMBER), six)); press('Earlier') },
  all: () => { days(); press('Earlier') },
  older: async () => { days(); press('NW-42 fixes after the review'); await wait(300); press('Payments API') },
  hebrew: () => { show(card('ממשקים', daysOf(REAL, DECEMBER, ['orders', 'suppliers']))); press('בדיקות') },
  name: () => { days(); press('Fraud rules for card') },
  matterName: () => { matters(); press('Fraud rules for card') },
  long: () => { show(card('Sales dashboard', mattersOf(REAL, ['dashboard']))); press('Sales dashboard') },
  longAll: async () => { show(card('Sales dashboard', mattersOf(REAL, ['dashboard']))); press('Sales dashboard'); await wait(300); press('earlier days') },
  oneCustomer: () => show(card('Acme, day by day', daysOf(REAL, '2026-11-15', ACME)), card('What it was about', mattersOf(REAL, ACME), REAL, { onAsk: undefined })),
  everyMatter: () => { matters(); press('Show all') },
  /** Times that begin a few days before a Sunday, in a whole card and in half of one. */
  axis: () => {
    const from = (first: string) => { const threads = made([{ id: 'one', name: 'Access rights', customer: 'Globex', project: 'Cloud move', steps: [[first, 3, 'Access rights'], ['2026-12-03', 2, 'Access rights, tests', 'words', ['access', 'rights']], ['2026-12-17', 2, 'Access rights, guests', 'words', ['access', 'rights']]] }], []); return mattersOf(threads) }
    show(...['2026-11-18', '2026-11-28', '2026-09-28'].flatMap(first => [card('Whole', from(first)), card('Half', from(first), REAL, { width: 196 })]))
  },
  /** An issue on the tasks of two customers: a day has a line for each of them, and the story stands below the one that was pressed. */
  shared: () => {
    const row = (date: string, hours: number, customer: string, project: string, comment: string): InsightRow => ({ date, customer, project, task: project, comment, minutes: hours * 60, from: '09:00', to: '', issueKey: 'NW-42', meeting: false, category: customer === 'Office' ? 'internal' : 'client' })
    const rows = [row('2026-12-08', 5, 'Acme', 'Web shop', 'NW-42 login page'), row('2026-12-09', 4, 'Acme', 'Web shop', 'NW-42 login page, tests'), row('2026-12-09', 2, 'Office', 'Internal', 'NW-42 review of the login page'), row('2026-12-10', 3, 'Office', 'Internal', 'NW-42 login page, second review')]
    const both = { rows, lineage: lineage(rows) }
    show(card('December, day by day', daysOf(both, DECEMBER), both), card('Matters', mattersOf(both), both))
    press('NW-42 review of')
  },
  half: () => { show(card('Matters', mattersOf(REAL, ACME), REAL, { width: 196 }), card('Days', daysOf(REAL, '2026-12-09'), REAL, { width: 196 })); press('Refunds') },
  real: () => { const rows = sixMonths(), real = { rows, lineage: lineage(rows) }; show(card('December, day by day', daysOf(real, DECEMBER), real), card('Matters', mattersOf(real), real)) },
  /** Half a year with almost 400 days of work on 60 matters. It says how long each press takes. */
  many: async () => {
    const work = Array.from({ length: 60 }, (_, i): Told => ({
      id: `m${i}`, name: `${['Order archive', 'Price list', 'ניתוח מכירות', 'Access rights', 'Night load'][i % 5]} ${i}`, customer: ['Acme', 'Contoso', 'גלים', 'Globex', 'Northwind', 'Orchid'][i % 6], project: 'Data', after: i > 9 && i % 3 ? [[`m${i - 7}`, []]] : [],
      steps: Array.from({ length: 4 + (i * 7) % 6 }, (_, k): Told['steps'][number] => [new Date(Date.UTC(2026, 6, 1 + i * 2 + k * (1 + (i * 5) % 9))).toISOString().slice(0, 10), 2.5, `${k % 3 ? 'Load of the' : 'Checks for the'} order archive, part ${k + 1} of matter ${i}`, 'words', ['order', 'archive']]).filter(([date]) => date <= TODAY)
    })).filter(({ steps }) => steps.length)
    const half = made(work, []), said: string[] = [], table = daysOf(half, '2026-07-01'), time = (what: string, run: () => void) => { const start = performance.now(); run(); void document.body.offsetHeight; said.push(`${what} ${Math.round(performance.now() - start)} ms`) }
    time(`${half.rows.length} steps shown`, () => show(card('Half a year', table, half)))
    time('opened', () => document.querySelector<HTMLElement>('.bw-step button')!.click())
    time('closed', () => document.querySelector<HTMLElement>('.bw-step button')!.click())
    while (button('Earlier')) time('earlier', () => press('Earlier'))
    said.push(`${document.querySelectorAll('.bw-step').length} lines, ${document.querySelectorAll('.bw-time *').length} elements`)
    time('all of them, opened', () => document.querySelector<HTMLElement>('.bw-step button')!.click())
    time('matters', () => show(card('Half a year', mattersOf(half), half)))
    time('all matters', () => press('Show all'))
    console.warn(said.join(', '))
  },
  /** What a picture does not show: what stays under the pointer, where the focus goes, what is handed on, and how large the targets are. It says what is wrong. */
  checks: async () => {
    const wrong: string[] = [], place = document.getElementById('root')!, phone = document.documentElement.dataset.shell === 'web'
    let count = 0
    const is = (what: string, now: unknown, right: unknown) => { count++; if (now !== right) wrong.push(`${what}: ${now} instead of ${right}`) }
    const line = (text: string) => [...document.querySelectorAll<HTMLElement>('.tu-open')].find(one => one.textContent?.includes(text))!, top = (one: HTMLElement) => Math.round(one.getBoundingClientRect().top)
    const click = async (one: HTMLElement) => { one.focus({ preventScroll: true }); one.click(); await wait(350) }, focused = () => document.activeElement?.textContent ?? ''
    const stories = () => document.querySelectorAll('.bw-story').length, seen = (one: Element) => { const { top, bottom } = one.getBoundingClientRect(); return bottom > 0 && top < (phone ? innerHeight : 500) }
    const copied: string[] = [], clipboard = (writeText: (text: string) => Promise<void>) => Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    // On a computer the content of the window scrolls, on a phone the page does. Other parts of the page stand above the days, so there is room to do it.
    if (phone) place.style.marginBlock = '2000px'
    else Object.assign(place, { className: 'tray-content' }).style.maxHeight = '500px'
    show(card('Matters', mattersOf(REAL, ACME)), card('December, day by day', daysOf(REAL, DECEMBER)))
    await wait(400)
    const review = line('NW-42 fixes')
    review.scrollIntoView({ block: 'center' })
    let before = top(review)
    await click(review)
    is('the pressed line stays', Math.abs(top(review) - before) < 2, true)
    is('it is open', review.getAttribute('aria-expanded'), 'true')
    is('and keeps the focus', document.activeElement, review)
    const blocked = line('Fraud rules, list')
    blocked.scrollIntoView({ block: 'center' })
    before = top(blocked)
    await click(blocked)
    is('a line below an open story stays, too', Math.abs(top(blocked) - before) < 2, true)
    is('one story at a time', stories(), 1)
    await click(blocked)
    is('the second press closes it', stories(), 0)
    await click(review)
    calls.length = 0
    clipboard(async text => { copied.push(text) })
    for (const text of ['Open day', 'Log more', 'Ask', 'Mon 23 Nov', 'Copy']) await click(button(text))
    is('what is handed on', calls.join(' | '), 'day: 2026-12-14 | log: Acme Payments screen today | ask: Summarize Acme Payments screen, 23 Nov – 14 Dec | day: 2026-11-23')
    is('what is copied', copied.join().split('\n').slice(0, 3).join(' | '), 'Payments screen | Acme / Web shop, Payments, NW-42 | 33:00 on 6 days, 23 Nov – 14 Dec')
    is('the word after it', !!button('Copied'), true)
    await wait(1700)
    clipboard(() => Promise.reject(new Error('no')))
    await click(button('Copy'))
    is('a copy that failed', !!button('Could not copy'), true)
    await click([...document.querySelectorAll<HTMLElement>('.bw-story .tu-link')].find(one => one.textContent === 'Refunds')!)
    is('the focus goes to the other matter', focused().includes('NW-57 refunds to vouchers') || focused().includes('Refunds'), true)
    is('its line is open', document.activeElement?.getAttribute('aria-expanded'), 'true')
    is('and in view', seen(document.activeElement!), true)
    is('its story, too', document.querySelector('.bw-story')?.textContent?.includes('19:30 on 4 days'), true)
    await click([...document.querySelectorAll<HTMLElement>('.bw-story .tu-link')].find(one => one.textContent === 'Payments API')!)
    is('a matter without a line here tells its story in the same place', document.querySelector('.bw-story strong')?.textContent, 'Payments API')
    is('one story still', stories(), 1)
    days()
    const lines = document.querySelectorAll('.bw-step').length
    await click(button('Earlier'))
    is('the focus after Earlier', document.activeElement === [...document.querySelectorAll('.bw-step')].slice(lines).map(one => one.querySelector('button')).find(Boolean), true)
    matters()
    await click(line('Refunds'))
    is('a matter opens in the list of matters, too', document.querySelector('.bw-matters .bw-story')?.textContent?.startsWith('9–16 Dec'), true)
    await click(button('Show all'))
    is('the focus after Show all', document.activeElement, document.querySelectorAll('.bw-matter')[6].querySelector('button'))
    await click(line('Sales dashboard'))
    await click(button('earlier days'))
    is('the focus after the earlier days', focused(), 'Mon 6 Jul')
    days()
    await click(line('NW-42 fixes'))
    const small = [...document.querySelectorAll<HTMLElement>('button')].map(one => [one.textContent, Math.round(one.getBoundingClientRect().height)] as const)
      .filter(([, height]) => height < (phone ? 44 : 24))
    is('targets that are too small', small.map(([text, height]) => `${text} ${height}`).join(', '), '')
    place.className = place.style.cssText = ''
    scrollTo(0, 0)
    console.warn(wrong.length ? `WRONG ${wrong.join('; ')}` : `all ${count} checks are right`)
  }
} })
