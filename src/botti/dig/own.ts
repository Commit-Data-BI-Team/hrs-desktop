import type { Table } from '../../ai/contract'
import { several } from '../../ai/tables'
import { work, type Read } from '../calc'
import { behindIn, sameReports } from '../behind'
import type { Behind, Calc, Cell, Data, Field } from '../page'
import { addsUp, brief, isAmount, isTime, reachOf, readable, reportsIn, say, together, written, type Col, type Row, type Sheet } from './sheet'

// The columns that an engine asked for, on a table that is made already. A formula can also take a value out of another table of the
// conversation, from the row that is about the same.

/** For comparing names: capitals, spaces and the kind of a dash or a quote say nothing. */
export const plainName = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\s\u200e\u200f\u2066-\u2069"'`׳״‘’“”]+/g, '')
export function fieldAt(fields: Field[], name: string) {
  const exact = fields.findIndex(field => field.name === name.trim()), plain = plainName(name)
  return exact >= 0 || !plain ? exact : fields.findIndex(field => plainName(field.name) === plain)
}
export const fieldsText = (fields: Field[]) => `The fields are ${fields.map(({ name }) => name).join(', ')}.`
const add = (values: Cell[]): Cell => { const known = values.filter(value => typeof value === 'number'); return known.length ? known.reduce((sum, value) => sum + value, 0) : null }

/** The row before: in a table of customers and weeks the week before of the same customer. */
function beforeOf<T>({ rows, by, cols }: Sheet<T>) {
  const [first, second] = [0, 1].map(at => by.length > 1 && isTime(cols[at])), last = new Map<string, number>()
  return rows.map(({ keys }, i) => { const series = by.length < 2 || (first && second) ? '' : first ? keys[1] : keys[0], found = last.get(series) ?? -1; last.set(series, i); return found })
}

// ---------- values out of another table ----------
const isName = ({ kind }: Field) => kind === 'name' || kind === 'text'
const cellKey = (value: Cell | undefined) => (value === null || value === undefined ? null : plainName(String(value)))
/** For each row those of another table that are about the same: the same customer, the same week. Lists are compared by their first column. shared: what both are added up by. */
function alike<T>({ by, rows, cols }: Sheet<T>, { fields: [first], rows: others, keys = [] }: Data) {
  const shared = by.flatMap((of, at) => { const other = keys.find(key => key.of === of); return other ? [{ of, at, all: other.all }] : [] })
  const column = cols.slice(0, Math.max(1, by.length)).findIndex(col => col.kind === first.kind || (isName(col) && isName(first))), found = new Map<string, number[]>()
  const own = ({ keys, cells }: Row<T>) => (shared.length ? shared.map(({ at }) => keys[at]).join('\n') : cellKey(cells[column]))
  others.forEach((cells, i) => { const key = shared.length ? shared.map(({ all }) => all[i]).join('\n') : cellKey(cells[0]); if (key !== null) found.set(key, [...(found.get(key) ?? []), i]) })
  return { shared, partners: rows.map(row => { const key = own(row); return key === null ? [] : found.get(key) ?? [] }) }
}
type Partner = Read & {
  title: string
  /** What did not load there. */
  gone: string[]
  /** What some rows have there together, or null. A row that belongs to several of them counts once. all: with what only the other table has. */
  whole: (places: number[], all: boolean) => Cell
  /** It has a row there, but not this value. */
  lacks: (place: number) => boolean
  /** The names of those rows of which nothing is known there. */
  unknown: (places: number[]) => string[]
  /** What only the other table has, although it would be here as well: "Contoso with 10:00". */
  more: string[]
  /** The reports of this row there, or of what only the other table has. */
  behind: (place?: number) => Behind[]
}
/** A field of table 5, for each row of this one, or in words why there is none. */
function partnerOf<T>(sheet: Sheet<T>, number: number, name: string, tables: Table[], today: string): Partner | string {
  const table = tables[number - 1], data = table?.data, there = data && reachOf(data), { rows, cols, reach } = sheet
  if (!table) return `there is no table ${number} before this one.`
  if (!data || (!data.rows.length && !there)) return `table ${number} has no rows.`
  const at = fieldAt(data.fields, name), field = data.fields[at]
  if (!field) return `table ${number} has no field "${name}". Its fields are ${data.fields.map(({ name }) => name).join(', ')}.`
  const { shared, partners } = alike(sheet, data), adds = isAmount(field) && field.adds !== false, valueOf = (i: number) => data.rows[i][at]
  // Who is not in it has nothing there, unless it was left out or something did not load.
  const isNothing = ({ keys }: Row<T>) => there?.gone.length === 0 && shared.length > 0 && there.knows(shared.map(({ of, at }) => ({ of, key: keys[at] })))
  if (rows.length && !rows.some((row, i) => partners[i].length || isNothing(row))) return `table ${number} has no row that is about the same as one of these.`
  // A customer with a row for each month there is the sum of them here. Of two reports of one day nobody knows which one is meant.
  const twice = partners.findIndex(some => some.length > 1 && !(adds && data.keys?.length))
  if (twice >= 0) return `table ${number} has more than one row for ${rows[twice].cells[0]}.`

  const values = partners.map((some, i) => (some.length > 1 ? add(some.map(valueOf)) : some.length ? valueOf(some[0]) : isNothing(rows[i]) ? there!.nothing[at] : null))
  const used = new Set(partners.flat()), alone = !reach || sheet.filtered || !shared.length ? [] : data.rows.flatMap((_, i) => (!used.has(i) && reach.knows(shared.map(({ of, all }) => ({ of, key: all[i] }))) ? [i] : [])), more = new Map<string, number>()
  for (const i of alone) {
    const value = valueOf(i), name = shared.map(({ of }) => { const k = data.fields.findIndex(field => field.of === of || field.kind === of); return brief(written(data.fields[k], data.rows[i][k], today), 60) }).join(' · ')
    if (typeof value === 'number' && value) more.set(name, (more.get(name) ?? 0) + value)
  }
  return {
    kind: field.kind, title: table.title, gone: there?.gone ?? [], values, total: data.total?.[at] ?? (adds ? add(data.rows.map((_, i) => valueOf(i))) : null),
    // The hours of a month stand beside every customer of it, and are no sum of these rows.
    behind: place => behindIn(data, { rows: place === undefined ? alone : partners[place], fields: [at] }),
    adds: adds && used.size === partners.flat().length, lacks: place => partners[place].length > 0 && values[place] === null, more: [...more].map(([name, value]) => `${name} with ${written(field, value, today)}`),
    unknown: places => places.filter(place => !partners[place].length && !isNothing(rows[place])).map(place => (shared.length ? shared.map(({ at }) => at) : [0]).map(k => say(cols[k], rows[place].cells[k], rows[place].cells, today)).join(' · ')),
    whole: (places, all) => {
      const some = [...new Set([...places.flatMap(place => partners[place]), ...(all ? alone : [])])]
      if (some.length === data.rows.length && typeof data.total?.[at] === 'number') return data.total[at]
      return !some.length ? there?.nothing[at] ?? null : adds ? add(some.map(valueOf)) : some.length === 1 ? valueOf(some[0]) : null
    }
  }
}

/** The table with its new columns. One that is wrong is left out, and the engine is told why. tables: those of the conversation. */
export function withOwn<T>(sheet: Sheet<T>, calc: Calc[], tables: Table[], today: string): Sheet<T> {
  const { rows, reach } = sheet, cols = [...sheet.cols], hints = [...(sheet.hints ?? [])], before = beforeOf(sheet), place = new Map(rows.map((row, i) => [row, i])), used = new Set<number>(), same = sameReports()
  if (sheet.behind && calc.length) for (const row of rows) reportsIn(sheet, row).forEach(report => same(0, report))
  for (const { name: said, how, as, unit: behind } of calc) {
    const name = said.trim(), unit = behind.trim(), partners = new Map<string, Partner>()
    if (!name || fieldAt(cols, name) >= 0) { hints.push(name ? `There is a field "${name}" already, so yours was left out.` : 'A column without a name was left out.'); continue }
    const own = (field: string): Read | string => {
      const at = fieldAt(cols, field), [total] = at < 0 ? [null] : together([cols[at]], rows)
      return at < 0 ? `there is no field "${field}". ${fieldsText(cols)}` : { kind: cols[at].kind, values: rows.map(({ cells }) => cells[at]), total, adds: addsUp(cols[at], at, rows, total), ofAll: cols[at].ofAll }
    }
    const other = (table: number, field: string) => { const found = partnerOf(sheet, table, field, tables, today); if (typeof found !== 'string') partners.set(`${table}:${field}`, found); return found }
    const made = work({ how, as }, { count: rows.length, before, field: (table, field) => (table ? other(table, field) : own(field)) })
    if (typeof made === 'string') { hints.push(`"${name}" was left out: ${made}`); continue }

    const at = cols.length, { total, uses } = made, others = uses.flatMap(({ table, name }) => partners.get(`${table}:${name}`) ?? []), mine = uses.flatMap(({ table, name }) => (table ? [] : [fieldAt(cols, name)]))
    mine.forEach(column => used.add(column))
    const lost = [...partners.values()].flatMap(({ title, gone }) => (gone.length ? [`${name} does not count ${several(gone, 5)}: missing in "${title}".`] : []))
    /** What some rows are together, one sum against the other, and what a reader has to know about it. */
    const sumOf = (some: Row<T>[]): { sum: Cell; says: string[] } => {
      if (!total || others.some(({ total }) => total === null)) return { sum: null, says: lost }
      const isAll = some === rows, known = some.filter(({ cells }) => mine.every(column => cells[column] !== null)), placesOf = (some: Row<T>[]) => some.map(row => place.get(row)!)
      const why = others.flatMap(({ title, unknown, more }) => {
        const names = unknown(placesOf(known)), isOut = isAll && more.length > 0 && (total === 'sum' || !!reach?.gone.length)
        return [...(names.length ? [`"${title}" says nothing about ${several(names)}`] : []), ...(isOut ? [`only "${title}" has ${several(more)}`] : [])]
      })
      if (why.length) return { sum: null, says: [...lost, `${name} has no total: ${why.join(', and ')}.`] }
      // A row without one of its values would be in one sum and not in the other. A column of one's own leaves it out by itself.
      const both = known.filter(row => !others.some(({ lacks }) => lacks(place.get(row)!))), own = (col: Col<T>) => together([col], col.own ? some : both)[0]
      return {
        sum: total === 'sum' ? add(some.map(({ cells }) => cells[at])) : total((table, field) => (table ? partners.get(`${table}:${field}`)!.whole(placesOf(both), isAll) : own(cols[fieldAt(cols, field)]))),
        says: [...lost, ...(isAll ? others : []).flatMap(({ title, more }) => (more.length ? [`${name} also counts in its total what is only in "${title}": ${several(more)}.`] : []))]
      }
    }
    // Only a value that is made of nothing but its row has the reports of its row.
    const isOwn = !others.length && made.uses.length > 0 && mine.every(column => !cols[column].from && !cols[column].apart) && rows.every((_, i) => made.from(i).every(({ row }) => row === i))
    const known = new Map<number, Behind[]>(), behindOf = (i: number) => [...new Set(made.from(i).flatMap(({ table, name, row }) => (table ? partners.get(`${table}:${name}`)!.behind(row).map(report => same(table, report)) : reportsIn(sheet, rows[row], cols[fieldAt(cols, name)]))))]
    const apart = isOwn || !sheet.behind ? undefined : { of: (row: Row<T>) => { const i = made.uses.length ? place.get(row)! : 0, found = known.get(i) ?? behindOf(i); known.set(i, found); return found }, more: uses.flatMap(({ table, name }) => (table ? partners.get(`${table}:${name}`)!.behind().map(report => same(table, report)) : [])) }
    cols.push({ name, kind: as, apart, ...(unit ? { unit } : {}), own: true, ofAll: made.ofAll, overs: made.overs, total: total ? some => sumOf(some).sum : undefined, says: some => sumOf(some).says })
    rows.forEach((row, i) => row.cells.push(made.values[i]))
  }
  return { ...sheet, cols: readable(cols, used), hints }
}
