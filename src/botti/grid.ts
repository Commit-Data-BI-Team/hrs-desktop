import type { Table } from '../ai/contract'
import type { Made } from './behind'
import type { Cell, Data, Field, Kind, Sort } from './page'
import { amountOf, byOrder, isAmount, loose, namesOf, valueText } from './values'

// A table of the app as a page reads it: every cell with its words and its value, and what it is made of. An engine names columns and rows
// as it saw them in the words, so both stand beside each other here. What is not there is unknown, and nothing in this file fails.

/** from: the rows of table.data that it is made of. */
export type Row = { text: string[]; value: Cell[]; from: number[] }
export type Grid = {
  fields: Field[]
  rows: Row[]
  /** The sums in words, '' where there is none, as numbers, and what stands in front of them: "Total", "5 days". */
  total: string[]
  sums: (number | null)[]
  first: string
  /** Of a table by two dimensions, with a column for each second value: the names of both and of their amount. */
  pair?: string[]
  /** The column with the sum of the others. */
  whole?: number
  /** Of such a table, for each column: the field of table.data that it is made of, and in which of its rows. */
  made?: { field: number; has: (row: number) => boolean }[]
}

/** What belongs to none of the others stands behind them, however much it is. */
export const isRest = (name: string) => ['other', 'others', 'notsorted', 'ללאסיווג', 'אחר'].includes(loose(name))
/** The numbers of the rows are for the engine. */
export const isNumbering = ({ name }: Field) => name === 'No.'

const LENGTH = /^([+−-]?)(\d[\d,]*):(\d\d)( over)?$/, AMOUNT = /^([+−-]?)(\d[\d,]*(?:\.\d+)?)%?$/, EMPTY = /^(?:—|new)?$/
/** What the words of a cell are worth: "37:30" are 2250 minutes. null: nothing that can be counted. */
export function worth(text: string, unit = ''): number | null {
  const plain = (unit ? text.replace(unit, '') : text).trim(), length = LENGTH.exec(plain), found = length ?? AMOUNT.exec(plain)
  if (!found) return null
  const value = Number(found[2].replace(/,/g, '')) * (length ? 60 : 1) + (length ? Number(length[3]) : 0)
  return /[−-]/.test(found[1]) || length?.[4] ? -value : value
}
/** What a column of words holds. */
export function kindOf(cells: string[]): Kind {
  const known = cells.map(cell => cell.trim()).filter(cell => !EMPTY.test(cell)), all = (test: RegExp) => known.length > 0 && known.every(cell => test.test(cell))
  return all(LENGTH) ? 'hours' : !all(AMOUNT) ? 'name' : all(/%$/) ? 'percent' : all(/^\d+$/) ? 'count' : 'number'
}
/** A column by its name. */
export const placeOf = ({ fields }: Grid, name: string) => (loose(name) ? fields.findIndex(field => loose(field.name) === loose(name)) : -1)

/** A cell as a page writes it: with the minus that every other number here has. */
const said = (words = '') => words.replace(/^-(?=\d)/, '−')
/** The table as it is read. Older ones have nothing but their words. */
function printed({ head, rows, total }: Table): Grid {
  const fields = head.map((name, i): Field => ({ name, kind: i ? kindOf([...rows, total].map(row => row[i] ?? '')) : 'name' }))
  return { fields, total: total.map(said), sums: fields.map((field, i) => (isAmount(field) ? worth(total[i] ?? '') : null)), first: total.find(Boolean) ?? '', rows: rows.map(row => ({ text: head.map((_, i) => said(row[i])), from: [], value: fields.map((field, i) => (isAmount(field) ? worth(row[i] ?? '') : row[i] || null)) })) }
}
/** What a cell of the values says. A name that nobody knows is no dash: it is left empty, as in the words. */
const written = (field: Field, cell: Cell | undefined, today: string) => (!isAmount(field) && (cell ?? '') === '' ? '' : valueText(field, cell, today))
/** The words leave out what is beyond their forty rows: in a list of days the oldest ones, which come first. */
const isLater = ({ notes }: Table) => notes.some(note => /^and \d+ more, earlier/.test(note))

/** Every row of the values. The words of the app come first, because "3:00 over", "+3:00" and "new" say more than a value. */
function listed(table: Table, { fields, rows, total }: Data, alike: boolean, today: string): Grid {
  const places = fields.map((field, i) => (alike ? table.head.findIndex((head, k) => loose(head) === loose(field.name) || (!head && !k && !i)) : -1)), more = Math.max(0, rows.length - table.rows.length), skip = isLater(table) ? more : 0
  /** They are the words of this row when their numbers are its values. */
  const wordsOf = (row: number) => {
    const words = table.rows[row - skip] ?? [], fits = (field: Field, i: number) => { const said = worth(words[places[i]] ?? '', field.unit), amount = amountOf(rows[row]?.[i]); return !isAmount(field) || said === null || amount === null || Math.abs(said - amount) < 1 }
    return fields.every(fits) ? words : []
  }
  /** A long comment is cut only for the engine. */
  const textOf = (field: Field, cell: Cell | undefined, words: string | undefined) => (words === undefined || (field.kind === 'text' && cell) ? written(field, cell, today) : said(words))
  const sums = fields.map((field, i) => (isAmount(field) ? amountOf(total?.[i]) ?? worth(table.total[places[i]] ?? '', field.unit) : null))
  return {
    fields, sums, first: table.total.find(Boolean) ?? '', total: fields.map((field, i) => said(table.total[places[i]]) || (sums[i] === null ? '' : valueText(field, sums[i], today))),
    rows: rows.map((cells, row) => { const words = wordsOf(row); return { from: [row], value: fields.map((_, i) => cells?.[i] ?? null), text: fields.map((field, i) => textOf(field, cells?.[i], words[places[i]])) } })
  }
}

/** A table by two dimensions, with a column for each second value. The rows that the words leave out are put together from the values. */
function crossed(table: Table, { fields, rows, keys = [] }: Data, today: string): Grid {
  const grid = printed(table), at = fields.findIndex((field, i) => i > 1 && isAmount(field)), amount = fields[at]
  if (!amount) return grid
  const [first, second] = fields, named = fields.flatMap((field, i) => (i > 1 && !isAmount(field) ? [i] : []))
  /** Two tasks can have one name. Then the project stands behind it. */
  const names = rows.map(cells => { const own = namesOf(second, cells[1] ?? null, today); return [...own, ...named.flatMap(i => own.map(name => `${name}(${loose(String(cells[i] ?? ''))})`))] })
  const columns = table.head.map(loose), isOwn = (head: string) => names.some(own => own.includes(head)), isSum = (head: string) => head === 'total' || head === loose(amount.name), isLeft = (head: string) => isRest(head) || head === 'earlier'
  /** Which of the values a column adds up. null: it is none of them, such as the project of a task. */
  const parts = columns.map((head, i): ((row: number) => boolean) | null => (!i ? null : isOwn(head) ? row => names[row].includes(head) : isSum(head) ? () => true : isLeft(head) ? row => !names[row].some(name => columns.includes(name)) : null))
  const fieldOf = (i: number) => (i ? fields.findIndex(({ name }) => loose(name) === columns[i]) : 0), groups = new Map<Cell, number[]>()
  rows.forEach(([cell], row) => { const key = keys[0]?.all[row] ?? cell ?? null, group = groups.get(key); if (group) group.push(row); else groups.set(key, [row]) })
  const lines = [...groups.values()], left = new Set(lines), skip = isLater(table) ? Math.max(0, lines.length - grid.rows.length) : 0
  const valueOf = (group: number[], i: number): Cell => {
    const part = parts[i], field = fieldOf(i)
    if (!part) return field < 0 || isAmount(fields[field]) ? null : rows[group[0]][field] ?? null
    const values = group.filter(part).map(row => amountOf(rows[row][at])), known = values.filter(value => value !== null)
    return (values.length && !known.length) || (amount.adds === false && known.length > 1) ? null : known.reduce((sum, value) => sum + value, 0)
  }
  /** The line of the words is about this group when it has its name, or else its numbers. */
  const isOf = ({ text, value }: Row, group: number[]) => namesOf(first, rows[group[0]][0] ?? null, today).includes(loose(text[0])) || (parts.some(Boolean) && parts.every((part, i) => { const own = part && valueOf(group, i); return own === null || value[i] === null || Math.abs(Number(value[i]) - Number(own)) < 1 }))
  const rowOf = (group: number[], said?: Row): Row => {
    const value = columns.map((_, i) => (parts[i] && said?.value[i] != null ? said.value[i] : valueOf(group, i) ?? said?.value[i] ?? null))
    return { from: group, value, text: value.map((cell, i) => said?.text[i] ?? written(!i ? first : parts[i] ? amount : fields.find(({ name }) => loose(name) === columns[i]) ?? grid.fields[i], cell, today)) }
  }
  const known = grid.rows.map((row, i) => {
    const near = lines[i + skip], group = near && left.has(near) && isOf(row, near) ? near : lines.find(group => left.has(group) && isOf(row, group))
    if (!group) return row
    left.delete(group)
    return rowOf(group, row)
  })
  // No more than the words leave out, or a row that is called otherwise there would be here twice.
  const more = [...left].slice(0, Math.max(0, lines.length - grid.rows.length)).map(group => rowOf(group))
  return {
    ...grid, pair: [first.name, second.name, amount.name], whole: columns.findIndex((head, i) => i > 0 && !isOwn(head) && isSum(head)), made: columns.map((_, i) => (parts[i] ? { field: at, has: parts[i] } : { field: fieldOf(i), has: () => true })), rows: isLater(table) ? [...more, ...known] : [...known, ...more],
    fields: grid.fields.map((field, i) => (!i ? { ...first, name: field.name } : parts[i] ? { ...amount, name: field.name } : fields.find(({ name }) => loose(name) === columns[i]) ?? field))
  }
}

const NOTHING: Grid = { fields: [], rows: [], total: [], sums: [], first: '' }
/** The forms of a table. The first one is how it is read; one by two dimensions has a second one, with a row for each pair. */
export function gridsOf(table: Table | undefined, today: string): Grid[] {
  if (!table) return [NOTHING]
  const { head, data } = table
  if (!data?.fields.length) return [printed(table)]
  const alike = head.every((name, i) => (!name && !i) || name === 'No.' || data.fields.some(field => loose(field.name) === loose(name)))
  return alike ? [listed(table, data, true, today)] : [crossed(table, data, today), listed(table, data, false, today)]
}
/** The form that knows most of these columns. */
export function gridFor(grids: Grid[], names: string[]) {
  const known = (grid: Grid) => names.filter(name => placeOf(grid, name) >= 0).length
  return grids.reduce((best, grid) => (known(grid) > known(best) ? grid : best))
}

export const sumOf = (rows: Row[], at: number) => rows.reduce((sum, { value }) => sum + (amountOf(value[at]) ?? 0), 0)
/** Hours a day and the days of several customers are not added up. An older table says so only by a total that its rows do not make. */
export function adds({ fields, rows, sums }: Grid, at: number) {
  const field = fields[at], whole = sums[at] ?? null
  if (!isAmount(field) || field.adds === false) return false
  if (whole === null) return field.kind === 'hours' && !/\bper\b|average|mean|usual|longest/i.test(field.name)
  return Math.abs(sumOf(rows, at) - whole) <= (field.kind === 'percent' ? rows.length / 2 : 1)
}
/** The sum of these rows in words, or '' when it says nothing. */
export function sumText(grid: Grid, rows: Row[], at: number, today: string) {
  if (!rows.some(({ value }) => amountOf(value[at]) !== null) || !adds(grid, at)) return ''
  return valueText(grid.fields[at], sumOf(rows, at), today, rows.some(({ text }) => text[at].startsWith('+')))
}

/** What the numbers of these rows in these columns are made of. Names and days are made of the whole row. */
export function madeOf({ fields, made }: Grid, rows: Row[], columns: number[], isAll = false): Made {
  const own = columns.filter(at => isAmount(fields[at])), all = rows.flatMap(({ from }) => from)
  return { rows: made && own.length ? all.filter(row => own.some(at => made[at].has(row))) : all, fields: own.map(at => made?.[at].field ?? at), ...(isAll ? { isAll } : {}) }
}

/** The rows as a view wants them. at: the column that counts. What is not known stands at the end, and so does what is left over. */
export function inOrder({ fields }: Grid, rows: Row[], sort: Sort, at: number, name: number): Row[] {
  const last = ({ text }: Row) => Number(isRest(text[name] ?? '')), way = sort === 'most' ? -1 : 1
  if (sort === 'name' && fields[name]) return [...rows].sort((a, b) => last(a) - last(b) || byOrder(fields[name], a.value[name], b.value[name]))
  if (!sort || sort === 'name' || !isAmount(fields[at])) return rows
  return [...rows].sort((a, b) => {
    const [x, y] = [amountOf(a.value[at]), amountOf(b.value[at])]
    return last(a) - last(b) || (x === null || y === null ? Number(x === null) - Number(y === null) : (x - y) * way)
  })
}
/** The first of these columns that tells the rows apart. The target of every day is the same. Beside a column for each month their sum counts. */
export function telling({ fields, rows, whole = -1 }: Grid, places = fields.map((_, i) => i)) {
  if (places.includes(whole)) return whole
  const amounts = places.filter(i => isAmount(fields[i]) && !isNumbering(fields[i]))
  return amounts.find(i => new Set(rows.map(({ value }) => value[i])).size > 1) ?? amounts[0] ?? -1
}
