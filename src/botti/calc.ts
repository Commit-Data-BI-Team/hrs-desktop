import type { Calc, Cell, Kind } from './page'

// The columns that an engine makes out of the others: "[Hours] * 250", "[Used] / [Cap] * 100", "running([Hours])". It is a small language
// of its own, so nothing that an engine writes is ever run as code. A length of time counts in hours: 7:30 is 7.5, and times 250 that is money.

/** A field in each row. total: of all rows together. adds: several of its values can be added up. ofAll: it is one number of all rows, which stands in each of them. */
export type Read = { kind: Kind; values: Cell[]; total: Cell; adds: boolean; ofAll?: boolean }
export type Reads = {
  /** So many rows. */
  count: number
  /** A field of this table (0) or of table 5 of the conversation, or in words why there is none. */
  field: (table: number, name: string) => Read | string
  /** The row before each row, -1 for the first one. */
  before: number[]
}
/** A value that a formula took: a field, and the row that it is in. */
export type Origin = { table: number; name: string; row: number }
/**
 * total: how several rows are one. The sum of them, or the formula over their sums (hours a day are all hours by all days), or null when it
 * says nothing: a running sum has no sum. uses: the fields that it takes from each row. ofAll: as for a field. overs: other rows are in it. from: what the value of a row is
 * made of. What is a number of all rows only stands beside it, unless there is nothing else.
 */
export type Worked = { values: Cell[]; total: 'sum' | null | ((of: (table: number, name: string) => Cell) => Cell); uses: { table: number; name: string }[]; ofAll: boolean; overs: boolean; from: (row: number) => Origin[] }

/** What is wrong with a formula, in words for the engine. */
class Mistake extends Error {}

// ---------- reading ----------

type Token = { is: 'number' | 'field' | 'word' | 'sign' | 'end'; text: string }
/** over: of all rows. row: in each row. */
const CALLS = { total: 'over', mean: 'over', median: 'over', max: 'over', min: 'over', running: 'row', before: 'row', round: 'row' } as const
type Call = keyof typeof CALLS
const NAMES = Object.keys(CALLS) as Call[], CALLED = new Map<string, Call>([...NAMES.map(name => [name, name] as const), ['sum', 'total'], ['average', 'mean'], ['avg', 'mean']])
type Node =
  | { is: 'number'; value: number }
  | { is: 'field'; table: number; name: string }
  | { is: 'minus'; of: Node }
  | { is: 'two'; sign: string; a: Node; b: Node }
  | { is: 'call'; name: Call; of: Node[] }

const TOKEN = /\s*(?:(\d{1,3}(?:,\d{3})+(?![\d,])(?:\.\d+)?|\d+(?::[0-5]\d(?!\d)|\.\d+)?|\.\d+)|\[([^[\]]*)\]|(\p{L}+)|([-+*/(),]))/uy
const SAME: Record<string, string> = { '×': '*', '÷': '/', '−': '-', '–': '-' }
function tokens(how: string): Token[] {
  const text = how.replace(/[×÷−–](?![^[]*\])/g, sign => SAME[sign]).trim(), found: Token[] = []
  if (!text) throw new Mistake('the formula is empty.')
  for (TOKEN.lastIndex = 0; TOKEN.lastIndex < text.length;) {
    const at = TOKEN.lastIndex, [all, number, field, word, sign] = TOKEN.exec(text) ?? []
    if (!all) throw new Mistake(text[at] === '[' ? '"]" is missing.' : `"${text.slice(at).trim()[0]}" cannot stand in a formula.`)
    found.push(number !== undefined ? { is: 'number', text: number } : field !== undefined ? { is: 'field', text: field } : word ? { is: 'word', text: word } : { is: 'sign', text: sign })
  }
  return found
}
function parse(how: string): Node {
  const list = tokens(how)
  let at = 0
  const next = (): Token => list[at] ?? { is: 'end', text: '' }, isSign = (...signs: string[]) => next().is === 'sign' && signs.includes(next().text)
  const close = () => { if (!isSign(')')) throw new Mistake('")" is missing.'); at += 1 }
  const chain = (signs: string[], part: () => Node) => (): Node => {
    let a = part()
    while (isSign(...signs)) { const { text: sign } = list[at++]; a = { is: 'two', sign, a, b: part() } }
    return a
  }
  const one = (): Node => {
    const { is, text } = next()
    at += 1
    if (is === 'number') { const [hours, minutes = '0'] = text.replace(/,/g, '').split(':'); return { is: 'number', value: Number(hours) + Number(minutes) / 60 } }
    if (is === 'field') { const [, table = '0', name] = /^\s*(?:(\d+)\s*:)?\s*(.*?)\s*$/s.exec(text)!; return { is: 'field', table: Number(table), name } }
    if (is === 'sign' && text === '-') return { is: 'minus', of: one() }
    if (is === 'sign' && text === '+') return one()
    if (is === 'sign' && text === '(') { const inside = sum(); close(); return inside }
    if (is === 'word') return call(text)
    throw new Mistake(`a number or a field is missing ${is === 'end' ? 'at the end' : `before "${text}"`}.`)
  }
  const call = (word: string): Node => {
    const name = CALLED.get(word.toLowerCase())
    if (!name) throw new Mistake(`"${word}" is not known. There are ${NAMES.join(', ')}, and fields stand in brackets.`)
    if (!isSign('(')) throw new Mistake(`"(" is missing after ${word}.`)
    const of: Node[] = []
    do { at += 1; of.push(sum()) } while (isSign(','))
    close()
    if (of.length > 1 && !['max', 'min', 'round'].includes(name) || of.length > 2 && name === 'round') throw new Mistake(`${word} takes ${name === 'round' ? 'a value and the digits' : 'one value'}.`)
    return { is: 'call', name, of }
  }
  const sum: () => Node = chain(['+', '-'], chain(['*', '/'], one)), whole = sum()
  if (next().is !== 'end') throw new Mistake(`"${next().text}" cannot stand there.`)
  return whole
}

// ---------- computing ----------

type Values = (number | null)[]
const asNumber = (cell: Cell) => (typeof cell === 'number' && Number.isFinite(cell) ? cell : null)
/** How a value enters a formula: a length and a time of the day in hours, a day by its number. null: it is no number. */
function entering(kind: Kind): ((cell: Cell) => number | null) | null {
  if (kind === 'name' || kind === 'text') return null
  if (kind === 'hours' || kind === 'time') return cell => { const minutes = asNumber(cell); return minutes === null ? null : minutes / 60 }
  if (kind === 'day' || kind === 'week' || kind === 'month') return cell => asNumber(Date.parse(`${cell}T00:00:00Z`) / 86_400_000)
  return asNumber
}
/** Without what is only the noise of a computer: 2.0000000000000004 is 2. */
const leaving = (as: Calc['as'], value: number | null): Cell => { const out = value === null ? null : asNumber(Number((as === 'hours' ? value * 60 : value).toPrecision(12))); return out === 0 ? 0 : out }

const known = (values: Values) => values.filter(value => value !== null)
const OVER: Record<'total' | 'mean' | 'median' | 'max' | 'min', (all: number[]) => number> = {
  total: all => all.reduce((sum, value) => sum + value, 0),
  mean: all => OVER.total(all) / all.length,
  median: all => { const sorted = [...all].sort((a, b) => a - b), half = (all.length - 1) / 2; return (sorted[Math.floor(half)] + sorted[Math.ceil(half)]) / 2 },
  max: all => all.reduce((most, value) => Math.max(most, value)), min: all => all.reduce((least, value) => Math.min(least, value))
}
function joined(sign: string, a: number | null, b: number | null) {
  if (a === null || b === null) return null
  return sign === '+' ? a + b : sign === '-' ? a - b : sign === '*' ? a * b : b ? a / b : null
}
const isOver = (node: Node) => node.is === 'call' && CALLS[node.name] === 'over' && node.of.length === 1
const parts = (node: Node): Node[] => (node.is === 'two' ? [node.a, node.b] : node.is === 'minus' ? [node.of] : node.is === 'call' ? node.of : [])
const some = (node: Node, test: (node: Node) => boolean): boolean => test(node) || parts(node).some(part => some(part, test))
/** The fields that it takes from each row. */
const taken = (node: Node): Extract<Node, { is: 'field' }>[] => (node.is === 'field' ? [node] : isOver(node) ? [] : parts(node).flatMap(taken))
/** It is another number in every row. */
const varies = (node: Node) => taken(node).length > 0
/** What comes out of the sums is the sum of what comes out of the rows. */
function isLinear(node: Node): boolean {
  if (node.is !== 'two') return node.is === 'field' || (node.is === 'minus' && isLinear(node.of))
  const { sign, a, b } = node
  return sign === '+' || sign === '-' ? isLinear(a) && isLinear(b) : varies(b) ? sign === '*' && !varies(a) && isLinear(b) : isLinear(a)
}

/** A column of one's own, or in words what is wrong with it. */
export function work({ how, as }: Pick<Calc, 'how' | 'as'>, { count, field, before }: Reads): Worked | string {
  const fields = new Map<string, Read>(), overs = new Map<Node, number | null>()
  const read = (table: number, name: string) => {
    const key = `${table}:${name}`, found = fields.get(key) ?? field(table, name)
    if (typeof found === 'string') throw new Mistake(found)
    fields.set(key, found)
    return found
  }
  const enter = ({ table, name }: { table: number; name: string }, cells: (field: Read) => Cell[]): Values => {
    const found = read(table, name), number = entering(found.kind)
    if (!number) throw new Mistake(`"${name}" is no number.`)
    return cells(found).map(number)
  }
  /** Every row at once. of: where the values of a field come from. */
  function values(node: Node, rows: number, of: (field: Extract<Node, { is: 'field' }>) => Values): Values {
    const each = (value: (row: number) => number | null): Values => Array.from({ length: rows }, (_, row) => value(row))
    switch (node.is) {
      case 'number': return each(() => node.value)
      case 'field': return of(node)
      case 'minus': { const inside = values(node.of, rows, of); return inside.map(value => (value === null ? null : -value)) }
      case 'two': { const a = values(node.a, rows, of), b = values(node.b, rows, of); return a.map((value, row) => joined(node.sign, value, b[row])) }
    }
    const [first] = node.of
    if (isOver(node)) {
      if (!overs.has(node)) {
        // What the table has in its sum line is more than a sum: days that two customers share are one day.
        const all = known(values(first, rows, of)), own = node.name === 'total' && first.is === 'field' ? enter(first, found => [found.total])[0] : null
        overs.set(node, own ?? (all.length ? OVER[node.name as keyof typeof OVER](all) : null))
      }
      return each(() => overs.get(node)!)
    }
    const inside = node.of.map(part => values(part, rows, of)), [main] = inside
    if (node.name === 'before') return each(row => (before[row] >= 0 ? main[before[row]] : null))
    if (node.name === 'running') {
      const sums: Values = []
      main.forEach((value, row) => { sums[row] = (before[row] >= 0 ? sums[before[row]]! : 0) + (value ?? 0) })
      return sums
    }
    if (node.name === 'round') return each(row => { const value = main[row], ten = 10 ** Math.min(6, Math.max(0, Math.round(inside[1]?.[row] ?? 0))); return value === null ? null : Math.round(value * ten) / ten })
    return each(row => { const all = inside.map(value => value[row]); return all.includes(null) ? null : OVER[node.name as 'max' | 'min'](known(all)) })
  }
  /** The fields that a row takes its value from, and the rows that these are in. overs: also those of all rows. */
  function origins(node: Node, row: number, overs: boolean): Origin[] {
    if (node.is === 'field') return [{ table: node.table, name: node.name, row }]
    if (isOver(node)) return overs ? Array.from({ length: count }, (_, at) => origins(parts(node)[0], at, true)).flat() : []
    if (node.is !== 'call' || (node.name !== 'before' && node.name !== 'running')) return parts(node).flatMap(part => origins(part, row, overs))
    const found: Origin[] = []
    for (let at = node.name === 'before' ? before[row] : row; at >= 0; at = node.name === 'before' ? -1 : before[at]) found.push(...origins(node.of[0], at, overs))
    return found
  }
  /** Whether it is a number of each row or one of all rows together. '': somebody typed it. */
  const about = (node: Node): 'row' | 'all' | '' => {
    if (isOver(node)) return 'all'
    if (node.is === 'field') return read(node.table, node.name).ofAll ? 'all' : 'row'
    const inside = parts(node).map(about)
    return inside.includes('row') ? 'row' : inside.includes('all') ? 'all' : ''
  }
  /** A number of all rows is added to one of each row, so a sum would have it once for each of them. */
  const isMixed = (node: Node): boolean => !isOver(node) && ((node.is === 'two' && '+-'.includes(node.sign) && [about(node.a), about(node.b)].sort().join() === 'all,row') || parts(node).some(isMixed))

  try {
    const formula = parse(how), found = values(formula, count, node => enter(node, field => field.values)), uses = taken(formula), made = { values: found.map(value => leaving(as, value)), uses, ofAll: about(formula) === 'all', overs: some(formula, node => isOver(node) || (node.is === 'call' && (node.name === 'running' || node.name === 'before'))), from: (row: number) => { const own = origins(formula, row, false); return own.length || uses.length ? own : origins(formula, row, true) } }
    if (isMixed(formula) || some(formula, node => node.is === 'call' && (node.name === 'running' || node.name === 'before' || (isOver(node) && node.name !== 'total')))) return { ...made, total: null }
    const isLoose = uses.some(({ table, name }) => !read(table, name).adds) || some(formula, node => node.is === 'two' && node.sign === '/' && varies(node.b))
    // Another table can have more than what stands beside these rows, so then one sum is set against the other.
    if (!made.ofAll && !isLoose && !(isLinear(formula) && uses.some(({ table }) => table))) return { ...made, total: 'sum' }
    return { ...made, total: of => leaving(as, values(formula, 1, node => enter(node, () => [of(node.table, node.name)]))[0]) }
  } catch (error) {
    if (error instanceof Mistake) return error.message
    throw error
  }
}
