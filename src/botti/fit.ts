import type { Table } from '../ai/contract'
import { reportsIn } from './behind'
import type { Data, Field, FileAsk, Layer, View } from './page'
import { gridsOf } from './grid'
import { dataOf, fieldAt, fieldOf, isMoments, rolesOf } from './plot/cast'
import { unclear } from './read'
import { amountOf, isAmount, isDate, loose, namesOf } from './values'

// Whether a view can be drawn at all. An engine makes mistakes like anybody who has only read a table: a column that has another name, a pie
// of what went down. It is told in words what is wrong and what there is, so that it can put it right. Everything that has a good form
// although it was asked for in a poor one is no mistake: the chart takes that form.

const listed = (names: string[], most = 14) => `${names.slice(0, most).join(', ')}${names.length > most ? ` and ${names.length - most} more` : ''}`
const quoted = (names: string[]) => names.map(name => `"${name}"`).join(' and ')
const ROUND = ['pie', 'ring', 'tile'], isPlace = (field?: Field) => !!field && (isDate(field) || field.kind === 'time')

/** The names that no column has. An engine reads the words of a table, in which a customer can be a column. */
function unknownIn(names: string[], number: number, { head }: Table, data: Data, isRead: boolean): string {
  const wrong = [...new Set(names)].filter(name => loose(name) && fieldAt(data, name) < 0 && !(isRead && head.some(one => loose(one) === loose(name))))
  if (!wrong.length) return ''
  const owner = data.fields.find((field, at) => !isAmount(field) && data.rows.some(row => namesOf(field, row[at] ?? null, '').includes(loose(wrong[0]))))
  return `Table ${number} has no field ${quoted(wrong)}. Its fields are ${listed((isRead ? [...new Set([...head, ...data.fields.map(({ name }) => name)])] : data.fields.map(({ name }) => name)).filter(Boolean))}.${owner && !isRead ? ` "${wrong[0]}" is one of the values of ${owner.name}: put ${owner.name} on color, or name it in near.` : ''}`
}

function wrongLayer(layer: Layer, number: number, data: Data): string {
  const { mark } = layer, { fields, rows } = data, at = (name: string) => fieldAt(data, name), field = (name: string): Field | undefined => fields[at(name)], amounts = fields.filter(isAmount).map(({ name }) => name), named = [layer.x, layer.y, layer.color, layer.label].filter(name => field(name) && !isAmount(field(name)))
  const a = /^[aeiou]/.test(mark) ? 'An' : 'A', below = (name: string) => rows.some(row => (amountOf(row[at(name)]) ?? 0) < 0)
  if (ROUND.includes(mark)) {
    const size = [layer.size, layer.color, layer.y, layer.x].find(name => isAmount(field(name)))
    if (!named.length) return `${a} ${mark} needs a color field with names, such as a customer.`
    if (size && below(size)) return `${a} ${mark} needs a size field with amounts that are not negative, and ${field(size)!.name} goes below zero. Bars can show that.`
  }
  if (mark === 'cell' && ![layer.x, layer.y].some(name => field(name) && !isAmount(field(name)))) return 'A cell needs a name or a time on x and on y, and an amount on color.'
  if (mark === 'span' && !(isPlace(field(layer.x)) && (isPlace(field(layer.x2)) || field(layer.x)?.kind === 'week' || field(layer.x)?.kind === 'month'))) {
    const places = fields.filter(isPlace).map(({ name }) => name)
    return `A span goes from x to x2, and both are days or times. ${places.length ? `Table ${number} has ${listed(places)}.` : `Table ${number} has none.`}`
  }
  if (mark === 'flow') {
    const [from, to] = [at(layer.x), at(layer.y)]
    if (from < 0 || to < 0 || from === to || isAmount(fields[from]) || isAmount(fields[to])) return 'A flow goes from the names in x to other names in y, and its size is an amount.'
    if (layer.size && below(layer.size)) return `A flow cannot be narrower than nothing, and ${field(layer.size)!.name} goes below zero. Bars can show that.`
  }
  if (['bar', 'line', 'area', 'dot', 'tick'].includes(mark) && field(layer.x) && field(layer.y) && !isMoments(mark, field(layer.x), field(layer.y)) && ![layer.x, layer.y, layer.size, layer.color].some(name => isAmount(field(name)) || field(name)?.kind === 'time')) return `${a} ${mark} needs an amount on x or on y. ${amounts.length ? `Table ${number} has ${listed(amounts)}.` : `Table ${number} has none.`}`
  return ''
}

function wrongChart({ layers, facet }: Extract<View, { as: 'chart' }>, number: number, table: Table, data: Data): string {
  const [first] = layers
  if (!first) return 'A chart needs a layer.'
  if (!data.rows.length) return `Table ${number} has no rows. Say in words that nothing was found, or take another table.`
  const unknown = unknownIn([...layers.flatMap(({ x, y, x2, color, size }) => [x, y, x2, color, size]), facet], number, table, data, false)
  if (unknown) return unknown
  const wrong = [...new Set(layers.map(layer => wrongLayer(layer, number, data)).filter(Boolean))]
  if (wrong.length) return wrong.slice(0, 2).join(' ')
  if (isMoments(first.mark, data.fields[fieldAt(data, first.x)], data.fields[fieldAt(data, first.y)])) return nothingIn([first.size, first.color], number, data)
  if (ROUND.includes(first.mark) || ['cell', 'span', 'flow'].includes(first.mark)) return nothingIn([first.size, first.color, first.x, first.y], number, data)

  // Every layer has the axes of the first one.
  const [main] = rolesOf([first], data).layers, measured = fieldOf(data, main.value)
  for (const layer of layers.slice(1)) {
    if (rolesOf([first, layer], data).layers.length > 1) continue
    const [own] = rolesOf([layer], data).layers, field = fieldOf(data, own.value)
    return own.base !== main.base ? `The layers of a chart share their axes. The first one has ${fields(data, main.base)}, another one ${fields(data, own.base)}: that is a view of its own.` : `One chart has one scale. ${measured.name} is ${KINDS[measured.kind] ?? 'something else'} and ${field.name} is ${KINDS[field.kind] ?? 'something else'}: put it into a view of its own.`
  }
  return nothingIn([data.fields[main.value]?.name ?? ''], number, data)
}
const KINDS: Partial<Record<Field['kind'], string>> = { hours: 'a length of time', percent: 'a percent', count: 'a count', number: 'a number', time: 'a time of the day' }
const fields = ({ fields }: Data, at: number) => fields[at]?.name ?? 'none'
/** A chart of nothing would be an empty place on the page. */
function nothingIn(names: string[], number: number, data: Data) {
  const at = names.map(name => fieldAt(data, name)).find(at => isAmount(data.fields[at])) ?? -1, values = data.rows.flatMap(row => amountOf(row[at]) ?? [])
  return at < 0 || values.some(Boolean) ? '' : values.length ? `Every ${data.fields[at].name} in table ${number} is zero. Say that in words.` : `Table ${number} does not know any ${data.fields[at].name}. Say that in words.`
}

const TOTAL = /^(?:|totals?|sum|all|everything|overall|סהכ|סךהכל|הכל)$/
/** A row by any of its names, or by the beginning of one: "Acme" is "Acme / Web shop" as well. */
function hasRow(name: string, { rows, total }: Table, data: Data) {
  const want = loose(name)
  return TOTAL.test(want) || want === loose(total[0] ?? '') || rows.some(row => row.some(cell => loose(cell).startsWith(want))) || data.fields.some((field, at) => !isAmount(field) && data.rows.some(row => namesOf(field, row[at] ?? null, '').some(one => one.startsWith(want))))
}

const noTable = (number: number, { length }: Table[]) => `There is no table ${number}.${length > 1 ? ` There are tables 1 to ${length}.` : length ? ' There is only table 1.' : ''}`
/** What is wrong with a sheet of a file, in the same way. */
export function wrongSheet({ table: number, as }: FileAsk['sheets'][number], tables: Table[]): string {
  const table = tables[number - 1]
  return !table ? noTable(number, tables) : !table.rows.length ? `Table ${number} has no rows, so there is nothing to export.`
    : as === 'reports' && !reportsIn(table).length ? `Table ${number} is not made of reports. Take it as a table, or look up the reports.` : ''
}
/** What is wrong with a view, in words for the engine that made it, or ''. */
export function wrongView(view: View, tables: Table[]): string {
  if (view.as === 'text') return ''
  const { table: number } = view, table = tables[number - 1]
  if (!table) return noTable(number, tables)
  const data = dataOf(table)
  if (view.as === 'chart') return wrongChart(view, number, table, data)
  if (view.as === 'table') return unknownIn(view.fields, number, table, data, true)
  if (view.as === 'items') return unknownIn([view.name, view.value, view.bar, view.group], number, table, data, true)
  const unknown = unknownIn(view.figures.flatMap(({ field, of }) => [field, ...(TOTAL.test(loose(of)) ? [] : [of])]), number, table, data, true), missing = [...new Set(view.figures.map(({ row }) => row))].filter(row => !hasRow(row, table, data))
  const grids = unknown || missing.length ? [] : gridsOf(table, ''), several = view.figures.map(figure => ({ ...figure, count: grids.length ? unclear(figure, grids, '') : 0 })).find(({ count }) => count > 1)
  if (several) return `"${several.row}" is ${several.count} rows of table ${number}, and their ${several.field} does not add up. Look it up with a filter that leaves one of them, or show them all as a table.`
  return [unknown, missing.length ? `Table ${number} has no row ${quoted(missing)}. ${table.rows.length ? `Its rows are ${listed(table.rows.map(([first]) => first), 10)}${table.total.length ? ', and total' : ''}.` : 'It is empty.'}` : ''].filter(Boolean).join(' ')
}
