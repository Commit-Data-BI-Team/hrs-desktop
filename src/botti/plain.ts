import type { Table } from '../ai/contract'
import { clock } from '../clock'
import { wrongView } from './fit'
import type { Page, View } from './page'
import { sentenceOf } from './sentence'
import { isAmount, isTime, shapeOf, type Shape } from './shape'
import { chart, exact, figure, items, layer, numbers, type Card } from './views'

// The page for one table when nobody composed one. What it looks like follows from what the columns hold and from the values: few parts of
// a whole are a ring, many are bars, what runs in time is columns, and where a picture would say no more than the numbers there is none.

/** null: this table is something else. */
type Form = (shape: Shape, card: Card) => View | null
/** So many parts of a circle can be told apart, so many bars are read without scrolling, and so many days still stand beside each other. */
const PARTS = 6, BARS = 10, DAYS = 62
/** A smaller part is not looked for in a circle, and beside a larger one there is nothing left to compare. Longer names need a line of their own. */
const SMALL = 0.04, ALL = 0.95, LONG = 28
const PARTNERS = ['Person', 'Project', 'Customer', 'Task']
/** Each of these belongs to one of those before it. */
const INSIDE = ['customer', 'project', 'task', 'work']

/** Matters and tasks out of the mail are shown with everything that can be done with them, and what stands out is a sentence. */
const asWork: Form = ({ first: { name }, threads, mail, has }, card) =>
  threads ? items(card, name, { more: ['Customer'], value: 'Hours' }) : mail ? items(card, name, { more: ['Who', 'Until'].filter(has) }) : name === 'Finding' ? items(card, name) : null

/** What is used of a limit: the bar of each is as long as its own limit, because a small one can be full, too. */
const asBudgets: Form = ({ first, rows, has, cell, amount, title }, card) => {
  const limit = ['Cap', 'Hours'].find(has), [row] = rows, kinds = new Set(rows.map(row => cell(row, 'Kind')))
  if (!has('Used') || !has('Left') || !limit) return null
  // A single number turns red the fuller it is, which is wrong for a goal. So that is always a line.
  if (rows.length < 2 && !/\bgoal\b/i.test(String(cell(row, 'Kind')))) return numbers(card, [figure(String(cell(row, 'Task') ?? title(row)), title(row), 'Used', limit), figure(amount(row, 'Left') < 0 ? 'Against the cap' : 'Left', title(row), 'Left')])
  // Whether it is used or left stands beside the hours. The kind is only said where there are several.
  return items(card, first.name, { more: ['Task', ...(kinds.size > 1 ? ['Kind'] : []), 'Used', 'Left'].filter(has), value: 'Percent', bar: 'Percent', top: 8 })
}

/** Two times: as a whole what each of them has, week by week the old one as a stroke, and else who has more and who has less. */
const asTwoTimes: Form = ({ table: { head }, fields, rows, first, main, has, cell, amount, title }, card) => {
  if (!has('Difference')) return null
  const [row, other] = rows, name = title(row), amounts = fields.filter(field => isAmount(field) && field.name !== 'Difference' && field.name !== 'Percent'), [now, then] = amounts
  if (first.name === 'Time') {
    const of = amounts.find(({ name }) => other && amount(row, name) - amount(other, name) === amount(row, 'Difference')) ?? main!
    return numbers(card, [...rows.map(row => figure(title(row), title(row), of.name)), figure('Difference', name, 'Difference')])
  }
  if (!first.name || rows.length < 2) return numbers(card, head.filter(name => name && name !== first.name && name !== 'Percent' && name !== 'Compared with').map(field => figure(field, name, field)))
  if (!then || rows.every(row => cell(row, 'Difference') === null)) return null
  return isTime(first) ? chart(card, [layer('bar', { x: first.name, y: now.name }), layer('tick', { x: first.name, y: then.name })]) : chart(card, [layer('bar', { x: 'Difference', y: first.name })], { sort: 'most' })
}

/** Days against their target. What is missing or too much is a list, because something can be done about each of them. */
const asDays: Form = ({ rows, first, has, amount, title }, card) => {
  if (!has('Reported')) return null
  const { name, kind } = first, gap = ['Over', 'Missing'].find(has), isGap = Boolean(gap) && rows.every(row => amount(row, gap!) > 0), group = has('Person') && name !== 'Person' ? 'Person' : ''
  if (kind === 'day') {
    if (!has('Target')) return items(card, name, { more: ['State', 'Kind'].filter(has), value: rows.some(row => amount(row, 'Reported')) ? 'Reported' : '', group, top: BARS })
    if (isGap || rows.length < 3) return items(card, name, { more: isGap ? ['Reported', 'Target'] : ['Target'], value: isGap ? gap : 'Reported', group, top: BARS })
    if (group) return chart(card, [layer('cell', { x: name, y: group, color: 'Reported' })])
    if (rows.length > DAYS && has('Week') && has('Weekday')) return calendar(card, 'Reported')
  } else if (!has('Workdays')) {
    // Of days off their number counts, and else what is missing or too much on them.
    const size = gap ?? 'Days'
    return !rows.some(row => amount(row, size)) ? null : rows.length < 2 || (isTime(first) && rows.length < 3) ? numbers(card, rows.map(row => figure(rows.length < 2 ? size : title(row), title(row), size)))
      : isTime(first) ? chart(card, [layer('bar', { x: name, y: size })]) : items(card, name, { more: ['Dates'].filter(has), value: size, top: BARS })
  }
  if (rows.length < 2) return numbers(card, [figure('Reported', title(rows[0]), 'Reported', has('Target') ? 'Target' : ''), ...(gap ? [figure(gap, title(rows[0]), gap)] : [])])
  const targets = new Set(rows.map(row => amount(row, 'Target')).filter(Boolean)), [target] = targets, isAcross = !isTime(first)
  const along = (mark: 'bar' | 'tick', field: string) => layer(mark, isAcross ? { x: field, y: name } : { x: name, y: field })
  // The same target everywhere is one line, not a stroke on each of them.
  return targets.size === 1 ? chart(card, [along('bar', 'Reported')], { lines: [{ at: clock(target), text: 'Target' }] }) : chart(card, [along('bar', 'Reported'), ...(targets.size ? [along('tick', 'Target')] : [])])
}
const calendar = (card: Card, color: string) => chart(card, [layer('cell', { x: 'Week', y: 'Weekday', color })])

/** Reports or meetings one by one, under the day that they belong to. */
const asList: Form = ({ rows, first: { name }, has, isRead, cell }, card) => {
  const what = ['Meeting', 'Comment'].find(has)
  if (name !== 'Day' || !what) return null
  const said = rows.filter(row => cell(row, what)).length * 2 >= rows.length || !has('Task') ? what : 'Task', more = ['Time', ...PARTNERS, 'State'].filter(field => isRead(field) && field !== said), days = new Set(rows.map(row => cell(row, name)))
  return items(card, said, { more, value: 'Hours', group: days.size > 1 ? name : '', top: 20 })
}

const byTwo: Form = ({ first, second, rows, main }, card) => {
  if (!second || !main) return null
  const both = [first, second], count = [0, 1].map(at => new Set(rows.map(row => row[at])).size), at = both.findIndex(isTime), time = both[at], name = both[1 - at], size = main.name
  if (both.every(isTime)) { const [x, y] = first.kind === 'weekday' || first.kind === 'hour' ? [second, first] : both; return chart(card, [layer('cell', { x: x.name, y: y.name, color: size })]) }
  if (time) {
    // One week does not run through anything, so it is divided.
    if (count[at] < 2) return chart(card, [layer('ring', { size, color: name.name })])
    if (time.kind === 'hour' && count[1 - at] > 3) return chart(card, [layer('cell', { x: time.name, y: name.name, color: size })])
    return chart(card, [layer('bar', { x: time.name, y: size, ...(count[1 - at] > 1 ? { color: name.name, stack: 'stack' } : {}) })])
  }
  // Each project has tasks of its own: they stand below it, without colours that nobody could tell apart.
  const pairs = new Set(rows.map(([a, b]) => `${a}\u0000${b}`)).size, [inner] = [1, 0].filter(at => pairs === count[at]).sort((a, b) => INSIDE.indexOf(both[b].of ?? '') - INSIDE.indexOf(both[a].of ?? ''))
  if (inner !== undefined) return items(card, both[inner].name, { value: size, sort: 'most', top: 12, ...(count[1 - inner] < pairs ? { group: both[1 - inner].name } : { bar: size }) })
  return chart(card, [layer('bar', { x: size, y: first.name, color: second.name, stack: 'stack' })], { sort: 'most', top: count[0] > BARS ? BARS - 2 : 0 })
}

/** One row is a few numbers. A part of itself is none of them. */
const asOne: Form = ({ fields, rows, main, cell, title }, card) => (rows.length > 1 || !main ? null
  : numbers(card, [main, ...fields.filter(field => field !== main && isAmount(field))].filter(({ name }) => !['Share', 'Reports', 'Customers', 'Projects', 'Tasks'].includes(name) && cell(rows[0], name) !== null).map(({ name }) => figure(name, title(rows[0]), name))))

/** For customers or for the own company, reported or not: the question was how much it is altogether. */
const asWhole: Form = ({ first: { name }, rows, main, has, amount, title }, card) => (!['', 'Kind', 'State'].includes(name) || !main ? null
  : numbers(card, [figure(main.name, 'total', main.name), ...[...rows].sort((a, b) => amount(b, main.name) - amount(a, main.name)).slice(1, 3).filter(row => amount(row, main.name)).map(row => figure(title(row), title(row), main.name, main.name)), ...['Meetings', 'Days', 'Per day'].filter(has).map(name => figure(name, 'total', name))]))

const byTime: Form = ({ first, rows, main, has, amount, title }, card) => {
  if (!isTime(first) || !main || !rows.some(row => amount(row, main.name))) return null
  if (rows.length < 3) return numbers(card, rows.map(row => figure(title(row), title(row), main.name)))
  return first.kind === 'day' && rows.length > DAYS && has('Week') && has('Weekday') ? calendar(card, main.name)
    : chart(card, [layer(main.kind === 'percent' ? 'line' : 'bar', { x: first.name, y: main.name })])
}

const byName: Form = ({ first, fields, rows, main, has, isRead, amount, total, title }, card) => {
  if (!main) return null
  const { name, of, kind } = first, size = main.name, values = rows.map(row => amount(row, size)), sum = values.reduce((all, value) => all + value, 0), most = Math.max(...values), more = PARTNERS.filter(field => isRead(field) && field !== name && fields.some(one => one.name === field)).slice(-2)
  if (most <= 0) return null
  // Hours of colleagues are compared, and what somebody asked for by name is not all there is.
  const isWhole = of !== 'person' && !has('Of all hours') && values.every(value => value >= 0) && Math.abs((total(size) ?? -rows.length) - sum) <= rows.length / 2, list = items(card, name, { more, value: size, bar: size, sort: 'most', top: BARS })
  if (kind === 'text' || rows.filter(row => title(row).length > LONG).length * 2 > rows.length) return list
  if (rows.length === 2 && of !== 'person') return numbers(card, rows.map(row => figure(title(row), title(row), size, isWhole ? size : '')))
  if (isWhole && most >= sum * ALL) return items(card, name, { more: [...more, 'Share'].filter(isRead), value: size, sort: 'most', top: 5 })
  if (isWhole && values.filter(value => value >= sum * SMALL).length <= PARTS) return chart(card, [layer('ring', { size, color: name })])
  return more.length ? list : chart(card, [layer('bar', { x: size, y: name })], { sort: 'most', top: rows.length > BARS ? BARS - 2 : 0 })
}

const FORMS: Form[] = [asWork, asBudgets, asTwoTimes, asDays, asList, byTwo, asOne, asWhole, byTime, byName]
/** The view that says the most about this table. at: its number on the page. */
export function viewOf(table: Table, at: number): View {
  const shape = shapeOf(table), card = { title: table.title, table: at }
  // The first form that can be drawn, by the same rules as for what an engine composes: nothing but zeros is no picture.
  if (shape) for (const form of FORMS) { const view = form(shape, card); if (view && !wrongView({ ...view, table: 1 } as View, [table])) return view }
  return exact(card)
}

/**
 * The page for a table when nobody composed one: without an engine, and when the page of an engine could not be read. at: the number of the
 * table. say: what an engine said about it. Without that the app says something itself, in the language of the question.
 */
export function plainPage(table: Table, at: number, say = '', question = ''): Page {
  const said = say || sentenceOf(table, question), isNothing = !table.rows.length && table.notes.every(note => note === 'None.')
  // That there is none is said once.
  return { say: said, views: said && isNothing ? [] : [viewOf(table, at)], next: [] }
}
