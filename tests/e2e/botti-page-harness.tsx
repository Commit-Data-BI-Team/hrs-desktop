import { MantineProvider } from '@mantine/core'
import '@mantine/core/styles.css'
import { createRoot } from 'react-dom/client'
import '../../src/index.css'
import '../../src/components/tray-ui.css'
import '../../src/components/Botti.css'
import type { Table } from '../../src/ai/contract'
import { colorOf, slotsOf } from '../../src/botti/colors'
import type { Dig, Figure, Layer, Page, Tint, View } from '../../src/botti/page'
import { BottiPage, type BottiPageProps } from '../../src/components/BottiPage'
import { rows, TODAY } from './botti-data'
import { HALF, lookUp, plain, QUARTER } from './botti-tables'

// Pages as different engines put them together, each as a scene of its own, about the invented months. "-open" shows what a press opens.
const root = createRoot(document.getElementById('root')!), slots = slotsOf(rows())
const tint: Tint = ({ of }, name) => (of === 'customer' && name in slots ? colorOf(slots, name) : null)
// The screen around a page sets these. The larger letters of a phone go before its own.
const ROOM = '.bo { --tu-gap-line: 10px; --tu-gap-field: 14px; --tu-gap-block: 14px } .bo .tu-card { padding: 16px; border-radius: 14px } :where(.bo) .tu-title { font-size: 13px }'
let key = 0
/** What a press asked of the screen. */
const heard: string[] = [], hear = (what: string) => (words: string) => { heard.push(`${what}: ${words}`) }
/** What an engine asked the app for, or a table by hand, and what it put together with the answers. */
type Scene = { question: string; looks: (Partial<Dig> | Table)[]; page: Page }
const show = async ({ question, looks, page }: Scene, more: Partial<BottiPageProps> = {}) => {
  const tables = await Promise.all(looks.map(async look => ('head' in look ? look : (await lookUp(look))[0]))), shown = { question, page, tables }
  root.render(<MantineProvider key={++key} defaultColorScheme="dark"><style>{ROOM}</style><div id="tray-panel"><div className="tu bo" lang="en" dir="ltr">
    <BottiPage shown={shown} tint={tint} today={TODAY} busy={false} onAsk={hear('ask')} onOpenDay={hear('day')} onLog={hear('log')} {...more} />
  </div></div></MantineProvider>)
}

type Frame = Partial<Pick<View, 'title' | 'note' | 'width'>>
const frame = ({ title = '', note = '', width = 'full' }: Frame) => ({ title, note, width }), half: Frame = { width: 'half' }
type Of<As extends View['as']> = Extract<View, { as: As }>
const text = (words: string, { tone = '', ...more }: Frame & Partial<Pick<Of<'text'>, 'tone'>> = {}): View => ({ as: 'text', text: words, tone, ...frame(more) })
const numbers = (table: number, figures: [name: string, row: string, field: string, of?: string][], more: Frame = {}): View => ({ as: 'numbers', table, figures: figures.map(([name, row, field, of = '']): Figure => ({ name, row, field, of })), ...frame(more) })
const layer = (mark: Layer['mark'], more: Partial<Layer>): Layer => ({ mark, x: '', y: '', x2: '', color: '', size: '', label: '', stack: '', ...more })
const chart = (table: number, layers: Layer[], { facet = '', sort = '', top = 0, lines = [], near = [], ...more }: Frame & Partial<Omit<Of<'chart'>, 'as' | 'table' | 'layers'>> = {}): View => ({ as: 'chart', table, layers, facet, sort, top, lines, near, ...frame(more) })
const items = (table: number, name: string, { more = [], value = '', bar = '', group = '', sort = '', top = 0, ...rest }: Frame & Partial<Omit<Of<'items'>, 'as' | 'table' | 'name'>> = {}): View => ({ as: 'items', table, name, more, value, bar, group, sort, top, ...frame(rest) })
const exact = (table: number, fields: string[] = [], { sort = '', top = 0, ...more }: Frame & Partial<Pick<Of<'table'>, 'sort' | 'top'>> = {}): View => ({ as: 'table', table, fields, sort, top, ...frame(more) })
const page = (question: string, say: string, looks: Scene['looks'], views: View[] = [], next: string[] = []): Scene => ({ question, looks, page: { say, views, next } })

const NOVEMBER: Partial<Dig> = { versusFrom: '2026-11-01', versusTo: '2026-11-17' }, customers: Partial<Dig> = { by: 'customer' }, weeks: Partial<Dig> = { by: 'week', split: 'customer', ...QUARTER }, crossed: Partial<Dig> = { by: 'month', split: 'customer', ...HALF }, december: Partial<Dig> = { about: 'days' }, months: Partial<Dig> = { about: 'days', by: 'month', ...HALF }
const gaps: Partial<Dig> = { about: 'days', only: 'gaps', ...QUARTER }, caps: Partial<Dig> = { about: 'caps', ...QUARTER }, mail: Partial<Dig> = { about: 'mail' }, meetings: Partial<Dig> = { about: 'meetings', only: 'toReport' }
const ring = layer('ring', { color: 'Customer', size: 'Hours' }), ranking = layer('bar', { x: 'Hours', y: 'Customer' }), columns = layer('bar', { x: 'Week', y: 'Hours', color: 'Customer', stack: 'stack' })

const SUMMARY = `דצמבר היה חודש של Acme. 43:00 שעות הלכו למסך התשלומים ולזיכויים, שהם 40% מהחודש.

מה הסתיים:
- מסך התשלומים של Acme עלה לאוויר ב-1.12 (NW-42)
- תצוגת האזורים של Contoso תוקנה אחרי הביקורת
- הגיבוי של בסיס הנתונים שעבר ב-Globex נבדק

מה פתוח:
- זיכויים במסך התשלומים: נשארו בדיקות, 3:30 שעות ביום האחרון
- ממשק הספקים של גלים: מיפוי השדות מחכה לאישור

בסך הכל דווחו 106:30 שעות מתוך 117:00. ביום אחד, 15.12, חסרות 4:00 שעות.`
const LETTER = `**Acme**
- Payments screen is live since 1 December.
- Refunds are built, two days of tests are left.

**Contoso**
- The regional view was fixed after the review with finance.
- The weekly status takes 1:00 every Sunday.

1. Close the refunds before 24 December.
2. Agree on the fields for the suppliers of גלים.`

/** Nine columns, three of them made by the engine. */
const nine: Partial<Dig> = { ...months, calc: [{ name: 'Per day', how: '[Reported] / [Workdays]', as: 'hours', unit: '' }, { name: 'Part', how: '[Reported] / [Target] * 100', as: 'percent', unit: '' }, { name: 'Worth', how: '[Reported] * 300', as: 'number', unit: '₪' }] }
const LONG_NAMES = plain('Hours by project', [{ name: 'Project', kind: 'name', of: 'project' }, { name: 'Task', kind: 'text' }, { name: 'Hours', kind: 'hours' }, { name: 'Share', kind: 'percent' }], [
  ['המרכז הארצי לתיאום מערכות מידע / הקמת ממשקי ספקים ומערכת הזמנות', 'אפיון, פיתוח ובדיקות של ממשק ההזמנות החדש מול הספקים', 7950, 62], ['Northwind International Trading / Support and maintenance of the export', 'Export to Excel fails for large files with more than one currency', 2610, 20],
  ['גלים / ממשקים', 'תיעוד', 1500, 12], ['Acme', 'Refunds', 750, 6]
], { total: ['Total', '', '213:30', ''] })
const OLD: Table = { title: 'Hours by customer · December 2026', head: ['Customer', 'Hours', 'Share'], rows: [['Acme', '61:30', '43%'], ['גלים', '40:00', '28%'], ['Contoso', '41:00', '29%']], total: ['Total', '142:30', ''], notes: ['November did not load.'] }
/** One that can only be read by whoever reads its values. */
const FAULTY: Table = { ...OLD, notes: [], data: { rows: [], get fields(): never { throw new Error('Acme 43:00') } } }
const NOBODY: Table = plain('Hours by customer', [{ name: 'Customer', kind: 'name', of: 'customer' }, { name: 'Hours', kind: 'hours' }], [], { notes: ['Nothing was reported between 20 and 24 Dec.'] })

const six = page('How does this quarter stand?', 'You have reported 475:30 of 495:00 since 1 October, and Acme leads with 160:30. Only Cloud move of Globex is over its budget.', [{ ...months, ...QUARTER }, { ...customers, ...QUARTER }, weeks, caps, gaps, { ...meetings, ...QUARTER }], [
  numbers(1, [['Reported', 'total', 'Reported', 'Target'], ['Missing', 'total', 'Missing'], ['Workdays', 'total', 'Workdays']]),
  chart(2, [ring], { title: 'Where it went', sort: 'most' }),
  chart(3, [columns], { title: 'Week by week' }),
  items(4, 'Project', { title: 'Hour budgets', more: ['Used', 'Left'], value: 'Percent', bar: 'Percent', group: 'Kind', sort: 'most' }),
  items(5, 'Day', { title: 'Days that miss hours', more: ['Reported', 'Target'], value: 'Missing', bar: 'Missing', sort: 'most', top: 5 }),
  items(6, 'Meeting', { title: 'Meetings to report', more: ['Day', 'Time'], value: 'Hours' })
], ['Only Acme', 'By project', 'With last quarter beside it'])

const wait = (ms = 80) => new Promise(done => setTimeout(done, ms))
const press = async (selector: string, at = 0) => { await wait(200); const found = document.querySelectorAll<HTMLElement>(selector)[at]; if (found) found.click(); else console.warn(`nothing to press: ${selector}`); await wait(420) }

/** What the screen does with matters and mail stands in its own parts. Here it is enough to see that they are asked, and for what. */
const Handed = ({ names }: { names: string[] }) => <ul>{names.map((name, i) => <li key={i} className="tu-item"><button type="button" className="tu-open"><bdi className="tu-name">{name}</bdi><span className="tu-chevron is-end" style={{ marginInlineStart: 'auto' }} aria-hidden="true" /></button></li>)}</ul>
const handed: Partial<BottiPageProps> = {
  mail: tasks => <Handed names={tasks.map(({ todo }) => todo)} />,
  threads: ({ ids, lines }) => <Handed names={lines ? lines.map(({ date, text }) => `${date} ${text}`) : ids} />
}
const MATTERS = plain('Matters, 1–17 Dec 2026', [{ name: 'Matter', kind: 'name', of: 'thread' }, { name: 'Customer', kind: 'name', of: 'customer' }, { name: 'Days', kind: 'count' }, { name: 'Hours', kind: 'hours' }], [['Refunds', 'Acme', 5, 1500], ['Supplier interface', 'גלים', 2, 690], ['Regional view', 'Contoso', 3, 1260]],
  { threads: { all: { threads: [], days: [] } as never, ids: ['Refunds', 'Supplier interface', 'Regional view'] } })

const scenes: Record<string, () => unknown> = {
  say: () => show(page('לאן הלך החודש?', 'רוב החודש הלך ל-Acme: 43:00, שהם 40%. אחריו Globex עם 19:00.', [customers])),
  one: () => show(page('How much is missing?', '12:30 are missing on five days, and the largest gap is Tue 15 Dec.', [december], [numbers(1, [['Missing in December', 'total', 'Missing', '']])], ['Which day?', 'And November?'])),
  goal: () => show(page('How far am I?', 'You are at 106:30 of 117:00.', [december], [numbers(1, [['Reported in December', 'total', 'Reported', 'Target']])])),
  three: () => show(page('How is December?', 'You reported 106:30 of 117:00. The weeks were even, only the first one was short.', [{ about: 'days', by: 'month' }, { by: 'week', split: 'customer' }], [
    numbers(1, [['Reported', 'total', 'Reported', 'Target'], ['Missing', 'total', 'Missing'], ['Workdays', 'total', 'Workdays']]), chart(2, [columns], { title: 'Hours by week and customer' })], ['Only Acme', 'Beside November'])),
  four: () => show(page('Four numbers', 'July to December in four numbers.', [months], [numbers(1, [['Reported', 'total', 'Reported', 'Target'], ['Missing', 'total', 'Missing', 'Target'], ['Workdays', 'total', 'Workdays'], ['Longest month', 'July 2026', 'Reported']], { title: 'Since July' })])),
  pie: () => show(page('A pie of my customers', 'Acme took the largest part of December, 40% of 106:30.', [customers], [chart(1, [layer('pie', { color: 'Customer', size: 'Hours' })], { title: 'Hours by customer, 1–17 Dec', sort: 'most' })], ['By project'])),
  halves: () => show(page('Customers and weekdays', 'Acme leads, and most hours fell on a Thursday.', [customers, { by: 'weekday', ...QUARTER }, { by: 'project' }], [
    chart(1, [ring], { title: 'By customer', ...half }), chart(2, [layer('bar', { x: 'Weekday', y: 'Hours' })], { title: 'By weekday', ...half }), chart(3, [layer('bar', { x: 'Hours', y: 'Project' })], { title: 'By project', sort: 'most' })])),
  figures: () => show(page('Two numbers', 'Acme is ahead of Contoso.', [customers, december], [numbers(1, [['Acme', 'Acme', 'Hours', 'total']], { title: 'Acme', ...half }), numbers(1, [['Contoso', 'Contoso', 'Hours', 'total']], { title: 'Contoso', ...half }), text('Contoso had its meetings only.', { title: 'Why', ...half, tone: 'good' }), text('Acme had a deadline on 1 December.', { title: 'And', ...half, tone: 'warn' })])),
  report: () => show(page('תכתוב לי סיכום של החודש למנהל', 'הסיכום מוכן. אפשר להעתיק אותו כמו שהוא.', [customers], [text(SUMMARY, { title: 'סיכום דצמבר 2026' }), chart(1, [ranking], { title: 'שעות לפי לקוח', sort: 'most' })])),
  letter: () => show(page('Write a status for my manager', '', [], [text(LETTER, { title: '' }), text('The supplier interface waits for an answer since 14 December.', { tone: 'warn' })], ['Shorter', 'In Hebrew'])),
  budgets: () => show(page('How are my budgets?', 'One budget is over: Cloud move of Globex has used 214:00 of 200:00.', [caps], [items(1, 'Project', { title: 'Budgets', more: ['Used', 'Left'], value: 'Percent', bar: 'Percent', group: 'Kind', sort: 'most' })], ['Only those that are nearly full'])),
  missing: () => show(page('Which days miss hours?', '17 days of this quarter miss hours. The longest gap is Wed 28 Oct with 9:00.', [gaps], [items(1, 'Day', { title: 'Days that miss hours', more: ['Reported', 'Target'], value: 'Missing', bar: 'Missing', sort: 'most' })])),
  meetings: () => show(page('Which meetings did I not report?', 'Three meetings are not reported, 2:30 together.', [meetings], [items(1, 'Meeting', { more: ['Day', 'Time', 'Customer'], value: 'Hours' })])),
  nine: () => show(page('Everything by month', 'Here are the six months side by side.', [nine], [exact(1, [], { title: 'By month' })])),
  chosen: () => show(page('Only Acme and גלים by month', 'Acme grew, גלים came back in November.', [crossed], [exact(1, ['Month', 'Acme', 'גלים'], { title: 'By month' })])),
  crossed: () => show(page('A table by month and customer', 'Contoso and Globex were the summer, Acme is the autumn.', [crossed], [exact(1, [], { title: 'Hours by month and customer' })])),
  reports: () => show(page('What did I write for Acme?', 'Eleven reports, most of them about payments and refunds.', [{ list: true, customers: ['Acme'] }], [exact(1, ['Day', 'Comment', 'Hours'], { title: 'Reports for Acme', sort: '' })])),
  mixed: () => show(page('מה עשיתי עם Contoso ועם גלים?', 'ב-Contoso תיקנת את Regional view אחרי הביקורת (6:00), ובגלים בנית את ממשק הספקים.', [{ list: true, from: '2026-12-06' }], [
    text('Contoso and גלים', {}), text('', { title: 'השבוע' }), items(1, 'Comment', { more: ['Day', 'Project'], value: 'Hours', top: 6 }), text('', { title: 'Numbers' }), exact(1, ['Day', 'Project', 'Hours'], { top: 4 })])),
  six: () => show(six),
  quarter: () => show(page('Give me the full picture of this quarter', 'The quarter has 475:30 so far. Acme took a third of it, and October still misses 17:30.', [weeks, { ...customers, ...QUARTER }, months, gaps, crossed], [
    chart(1, [columns], { title: 'Week by week' }), chart(2, [ranking], { title: 'By customer', sort: 'most' }), chart(3, [layer('bar', { x: 'Month', y: 'Reported' }), layer('tick', { x: 'Month', y: 'Target' })], { title: 'Reported and target' }), exact(5, [], { title: 'By month and customer' }), items(4, 'Day', { title: 'Days that miss hours', more: ['Reported'], value: 'Missing', bar: 'Missing', sort: 'most', top: 5 })])),
  compare: () => show(page('December against November', 'גלים took 16:30 less than on the same days of November, and Globex 5:00 more.', [{ ...customers, ...NOVEMBER }], [chart(1, [layer('bar', { x: 'Difference', y: 'Customer' })], { title: 'More and less than in November' }), exact(1, [], { title: '' })])),
  long: () => show(page('By project', 'שני שמות ארוכים, ומספרים שנשארים במקום: 132:30 ו-43:30.', [LONG_NAMES], [items(1, 'Project', { title: 'Hours by project', more: ['Task'], value: 'Hours', bar: 'Share' }), exact(1, ['Project', 'Hours', 'Share'], { title: '' }), chart(1, [layer('bar', { x: 'Hours', y: 'Project' })], { title: 'As a chart', sort: 'most' })])),
  many: () => show(page('Every report since October', '', [{ list: true, ...QUARTER }], [items(1, 'Comment', { title: 'Every report since 1 October', more: ['Project'], value: 'Hours', group: 'Day' })])),
  mail: () => show(page('What do I owe by mail?', 'Four things are open, one waits for somebody else.', [mail], [items(1, 'To do', { title: 'To do', more: ['Who', 'Until'], group: 'State' })])),
  handed: () => show(page('What do I owe, and what am I working on?', 'Four things are open, and three matters are going on.', [mail, MATTERS], [items(1, 'To do', { title: 'By mail', more: ['Who'], top: 3 }), items(2, 'Matter', { title: 'Matters', value: 'Hours', sort: 'most' })]), handed),
  busy: () => show(six, { busy: true }),
  // Hour budgets have no reports behind them. One day of the week, and some customers in some months, have none either.
  bare: () => show(page('Budgets, a week and the months', '', [caps, { about: 'days', from: '2026-10-25', to: '2026-10-29' }, crossed, customers], [
    chart(1, [layer('pie', { color: 'Project', size: 'Used' })], { title: 'Used of every budget' }), chart(2, [layer('bar', { x: 'Day', y: 'Reported' })], { title: 'The last week of October' }),
    chart(4, [ring], { title: 'By customer', ...half }), chart(3, [layer('cell', { x: 'Month', y: 'Customer', color: 'Hours' })], { title: 'By month', ...half })])),
  empty: () => show(page('Nothing', 'There is nothing between 20 and 24 December.', [NOBODY, { ...NOBODY, notes: ['None.'] }, OLD], [
    exact(1, [], { title: 'Hours by customer' }), chart(2, [ring], { title: 'As a ring' }), items(9, 'Customer', { title: 'A table that is not there', value: 'Hours' }), numbers(3, [['Acme', 'Acme', 'Hours', 'total'], ['Nobody', 'Nobody', 'Hours'], ['All', 'total', 'Hours']], { title: 'An older table' }), items(3, 'Customer', { value: 'Hours', bar: 'Share', more: ['Share'] })])),
  // A colour that throws stands for any fault of a part. One of the tables cannot even be read as numbers.
  broken: () => show(page('Faults', 'The parts around a fault stay.', [customers, meetings, FAULTY], [
    chart(1, [ring], { title: 'Hours by customer' }), items(1, 'Customer', { title: 'As lines', value: 'Hours' }), exact(3, [], { title: 'Not even a table' }), items(2, 'Meeting', { title: 'Meetings to report', value: 'Hours' })]), { tint: ({ name }) => { if (name === 'Customer') throw new Error('Acme 43:00'); return null } }),

  // Hebrew pages begin at the right as a whole. What is Latin in them, a number, a date or a name, is read from left to right.
  'he-month': () => show(page('איך נראה הרבעון?', 'דיווחת 475:30 מתוך 495:00 שעות מאז 1 באוקטובר, ו-Acme מוביל עם 160:30. רק Cloud move של Globex עבר את התקציב.', [{ ...months, ...QUARTER }, { ...customers, ...QUARTER }, { by: 'weekday', ...QUARTER }, caps, gaps], [
    numbers(1, [['דווח', 'total', 'Reported', 'Target'], ['חסר', 'total', 'Missing'], ['ימי עבודה', 'total', 'Workdays']]),
    chart(2, [ring], { title: 'לאן הלך הזמן', ...half, sort: 'most' }), chart(3, [layer('bar', { x: 'Weekday', y: 'Hours' })], { title: 'לפי יום בשבוע', ...half }),
    items(4, 'Project', { title: 'תקציבי שעות', more: ['Used', 'Left'], value: 'Percent', bar: 'Percent', group: 'Kind', sort: 'most', note: 'Cloud move עבר את התקציב ב-14:00 שעות.' }),
    items(5, 'Day', { title: 'ימים שחסרות בהם שעות', more: ['Reported', 'Target'], value: 'Missing', bar: 'Missing', sort: 'most', top: 5 })
  ], ['רק Acme', 'לפי פרויקט', 'ומה היה ב-Globex: Cloud move?'])),
  'he-tables': () => show(page('שעות לפי חודש ולקוח, והימים של השבוע', 'Contoso ו-Globex היו הקיץ, Acme הוא הסתיו.', [crossed, { about: 'days', from: '2026-12-06', to: '2026-12-17' }, customers, { list: true, from: '2026-12-08', to: '2026-12-10' }], [
    exact(1, [], { title: 'שעות לפי חודש ולקוח' }), exact(2, ['Day', 'State', 'Reported', 'Target', 'Missing'], { title: 'השבוע ושבוע שעבר' }), exact(3, ['Customer', 'Hours', 'Share'], { title: 'לפי לקוח', sort: 'most' }), exact(4, ['Day', 'Time', 'Comment', 'Hours'], { title: 'הדיווחים של 8–10 בדצמבר' })], ['גם לפי פרויקט'])),
  'he-text': () => show(page('תכתוב לי סיכום של החודש, וגם באנגלית', 'ביום רביעי, 2 בדצמבר, 13:00–15:00, ב-Northwind: "Export fixed", כנראה סגירה של התקלה. הסיכום מוכן ב-Acme / Web shop, ב-C# וב-NW-42.', [customers], [
    text(SUMMARY, { title: 'סיכום דצמבר 2026', note: 'לפי 106:30 שעות, 1–17 Dec 2026.' }), text(LETTER, { title: 'Status for my manager' }), text('ממשק הספקים מחכה לתשובה מ-Dana Levi (גלים), מאז 14.12.', { tone: 'warn' }),
    chart(1, [ranking], { title: 'שעות לפי לקוח: Acme, Globex ו-"Contoso"', sort: 'most', note: 'Only the hours that are reported count.' })], ['קצר יותר', 'רק באנגלית: "Status"'])),
  'he-halves': () => show(page('מה חסר ומה מחכה?', 'חסרות 12:30 שעות, ושלוש פגישות לא דווחו.', [customers, december, meetings, { about: 'days', only: 'gaps' }], [
    numbers(1, [['Acme', 'Acme', 'Hours', 'total']], { title: 'Acme', ...half }), numbers(2, [['חסר בדצמבר', 'total', 'Missing']], { title: 'חסר', ...half }),
    items(3, 'Meeting', { title: 'פגישות לדיווח', more: ['Day', 'Time'], value: 'Hours', ...half }), items(4, 'Day', { title: 'ימים חסרים', more: ['Reported', 'Target'], value: 'Missing', ...half }),
    text('רק פגישות אצל Contoso.', { title: 'למה', ...half, tone: 'good' }), text('ב-1 בדצמבר היה מועד אצל Acme.', { title: 'וגם', ...half, tone: 'warn' }), text('', { title: 'ועוד פעם, מ-Acme ומ-Globex' }), items(3, 'Meeting', { title: 'אותן פגישות', more: ['Day', 'Time', 'Customer'], value: 'Hours' })])),
  'he-given': () => show(page('מה אני חייב, ועל מה אני עובד?', 'ארבעה דברים פתוחים, ושלושה נושאים בעבודה.', [mail, MATTERS], [items(1, 'To do', { title: 'מהמייל', more: ['Who'], group: 'Who' }), items(2, 'Matter', { title: 'נושאים', value: 'Hours', group: 'Customer', sort: 'most' })]), handed),
  'he-names': () => show(page('לפי פרויקט', 'שני שמות ארוכים, ומספרים שנשארים במקום: 132:30 ו-43:30.', [LONG_NAMES], [items(1, 'Project', { title: 'שעות לפי פרויקט', more: ['Task'], value: 'Hours', bar: 'Share' }), exact(1, ['Project', 'Hours', 'Share'], { title: '' }), chart(1, [layer('bar', { x: 'Hours', y: 'Project' })], { title: 'אותו דבר כתרשים', sort: 'most' })])),
  'he-compare': () => show(page('דצמבר מול נובמבר', 'גלים ירד ב-16:30, ו-Globex עלה ב-5:00.', [{ ...customers, ...NOVEMBER }, weeks], [chart(1, [layer('bar', { x: 'Difference', y: 'Customer' })], { title: 'יותר ופחות מנובמבר' }), exact(1, [], { title: 'במספרים' }), chart(2, [columns], { title: 'שבוע אחרי שבוע' })])),
  'he-empty': () => show(page('כלום', 'אין כלום בין 20 ל-24 בדצמבר.', [NOBODY, { ...NOBODY, notes: ['None.'] }, FAULTY], [
    exact(1, [], { title: 'שעות לפי לקוח' }), chart(2, [ring], { title: 'כטבעת' }), items(9, 'Customer', { title: 'טבלה שאיננה', value: 'Hours' }), exact(3, [], { title: 'אפילו לא טבלה' })])),
  // Without a sentence the titles decide, and an English answer keeps its page also with Hebrew words in it.
  'he-silent': () => show(page('טבלה לפי לקוח', '', [customers], [exact(1, [], { title: 'שעות לפי לקוח' }), chart(1, [ranking], { sort: 'most' })], ['רק Acme'])),
  'en-mixed': () => show(page('What is open for גלים?', 'גלים has two open things, 11:30 so far.', [{ ...customers, ...QUARTER }, caps], [text(SUMMARY, { title: 'סיכום דצמבר 2026' }), items(2, 'Project', { title: 'תקציבי שעות', value: 'Percent', bar: 'Percent' }), chart(1, [ranking], { title: 'By customer', sort: 'most', note: 'גלים חזר בנובמבר.' })], ['ומה עם Acme?', 'Only גלים'])),

  'three-open': async () => { await scenes.three(); await press('.bv-figure') },
  'pie-open': async () => { await scenes.pie(); await press('.bc-spot') },
  'halves-open': async () => { await scenes.halves(); await press('.bc-spot') },
  'missing-open': async () => { await scenes.missing(); await press('.bv-line[aria-expanded]', 1) },
  'crossed-open': async () => { await scenes.crossed(); await press('.sa-open', 2) },
  // The numbers go below the names, and what stands open stays in its place.
  'crossed-aside': async () => { await scenes['crossed-open'](); document.querySelector('.sa-wide')!.scrollLeft = 96; await wait() },
  'project-open': async () => { await show(page('By project', '', [{ by: 'project', ...QUARTER }], [items(1, 'Project', { title: 'Hours by project', more: ['Reports', 'Days'], value: 'Hours', bar: 'Share' })])); await press('.bv-line', 1); await press('.br > .tu-link') },
  'pie-read': async () => { await scenes.pie(); await press('.bv-head > .tu-link'); await press('.sa-open', 1) },
  'he-month-open': async () => { await scenes['he-month'](); await press('.bv-figure'); await press('.bv-line[aria-expanded]') },
  'he-tables-open': async () => { await scenes['he-tables'](); await press('.sa-open', 2) },
  'he-tables-aside': async () => { await scenes['he-tables-open'](); document.querySelector('.sa-wide')!.scrollLeft = -96; await wait() },
  'he-halves-open': async () => { await scenes['he-halves'](); await press('.bv-figure') },
  'he-compare-open': async () => { await scenes['he-compare'](); await press('.bc-spot', 1) },
  'many-all': async () => { await scenes.many(); await press('.bv-items > .tu-link') }
}
Object.assign(window, { scenes, heard })
