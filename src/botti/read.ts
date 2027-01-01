import type { Table } from '../ai/contract'
import { dayWords, rangeWords } from '../allocationDates'
import { clock } from '../clock'
import { capTone, isGoal } from '../projectUsage'
import { adds, gridFor, inOrder, isNumbering, isRest, kindOf, madeOf, placeOf, sumOf, sumText, telling, worth, type Grid, type Row } from './grid'
import { behindIn, type Made } from './behind'
import type { Behind, Cell, Data, Field, Figure, Sort, View } from './page'
import { amountOf, byOrder, dateOf, isAmount, isTime, loose, namesOf, timeText, UNKNOWN, valueText } from './values'

// What each view of a page says, taken out of its table: figures, lines with their groups, exact numbers, and the reports behind them.

type Of<As extends View['as']> = Extract<View, { as: As }>
/** For what belongs to a cap: within it, close to it, over it. For what is missing: over. */
export type BarTone = '' | 'ok' | 'warn' | 'over'

// ---------- one number ----------

/** part: of the whole, 0 to 100, or null. */
export type Found = { name: string; value: string; of: string; part: number | null; tone: BarTone; made: Made }

const isTotal = (row: string) => /^(?:|totals?|sum|all|everything|overall|סהכ|סךהכל|הכל)$/.test(loose(row))
/** The rows that an engine means by a name. The first column goes before the others. */
function rowsOf({ fields, rows }: Grid, name: string, today: string) {
  const want = loose(name), start = `${name.trim().toLowerCase()} `, places = fields.flatMap((field, i) => (isAmount(field) ? [] : [i]))
  const has = ({ text, value }: Row, at: number) => loose(text[at]) === want || (value[at] !== null && namesOf(fields[at], value[at], today).includes(want))
  const find = (is: (row: Row, at: number) => boolean) => places.map(at => rows.filter(row => is(row, at))).find(found => found.length) ?? []
  const exact = find(has), close = exact.length ? exact : find(({ text }, at) => text[at].toLowerCase().startsWith(start))
  // "Acme" is Acme / Web shop, as long as nothing else begins with it.
  return exact.length || close.length === 1 ? close : []
}
function lookFor({ name, row, field, of }: Figure, grid: Grid, today: string): Found {
  const isAll = isTotal(row) || loose(row) === loose(grid.first), rows = isAll ? grid.rows : rowsOf(grid, row, today)
  const read = (at: number, rows: Row[], isAll: boolean): { text: string; value: number | null } => {
    if (at < 0) return { text: '', value: null }
    if (isAll && grid.total[at]) return { text: grid.total[at], value: grid.sums[at] }
    if (rows.length !== 1) { const text = sumText(grid, rows, at, today); return { text, value: text ? sumOf(rows, at) : null } }
    return { text: rows[0].text[at], value: amountOf(rows[0].value[at]) ?? worth(rows[0].text[at], grid.fields[at].unit) }
  }
  // A part of its own sum: the field of the whole is the same one, or the engine says "total".
  const at = placeOf(grid, field), own = !!of && (loose(of) === loose(field) || isTotal(of)), now = read(at, rows, isAll), whole = !of ? null : own ? read(at, grid.rows, true) : read(placeOf(grid, of), rows, isAll)
  const part = whole?.value && now.value !== null && whole.value > 0 ? Math.max(0, (now.value * 100) / whole.value) : null
  return {
    name: name || field, value: now.text || UNKNOWN, of: whole && whole.text !== UNKNOWN ? whole.text : '', part: part === null ? null : Math.min(100, part), tone: part !== null && loose(field) === 'used' && !rows.some(({ text }) => isGoal(text[placeOf(grid, 'Kind')])) ? (capTone(part) as BarTone) : '',
    made: at < 0 ? { rows: [] } : madeOf(grid, rows, [at], isAll)
  }
}
/** A number of a table by its row and its column. A table by two dimensions has two forms, and either one can know it. */
export function figureOf(figure: Figure, grids: Grid[], today: string): Found {
  const all = grids.map(grid => lookFor(figure, grid, today))
  return all.find(({ value }) => value !== UNKNOWN) ?? all[0]
}

/** How many rows a figure means when they have no common value: the caps of two projects with one name do not add up. Otherwise 0. */
export function unclear(figure: Figure, grids: Grid[], today: string): number {
  if (isTotal(figure.row) || figureOf(figure, grids, today).value !== UNKNOWN) return 0
  const counts = grids.map(grid => { const at = placeOf(grid, figure.field); return at < 0 ? 0 : rowsOf(grid, figure.row, today).filter(({ value }) => amountOf(value[at]) !== null).length })
  return Math.max(0, ...counts.filter(count => count > 1))
}

// ---------- lines ----------

export type Line = {
  key: string
  name: string
  /** The field of the name with its value, for the colour that it has everywhere. */
  field: Field | null
  raw: string
  more: string
  value: string
  /** 0 to 100, or null without a bar. */
  bar: number | null
  tone: BarTone
  /** The day that it stands for, or ''. */
  day: string
  /** The words with which Smart Log begins, when this still has to be reported, or ''. */
  log: string
  /** Its row of table.data, or several in a table by two dimensions. */
  from: number[]
  /** What its number is made of. */
  made: Made
}
export type Section = { name: string; field: Field | null; sum: string; lines: Line[] }

const low = (name: string) => (/^\p{Lu}\p{Ll}/u.test(name) ? name[0].toLowerCase() + name.slice(1) : name)
/** "1 report", "1 day missing". */
const single = (words: string) => words.replace(/^people\b/, 'person').replace(/^(\w+?)(ies|(?<!s)s)\b/, (_, stem: string, end: string) => stem + (end === 'ies' ? 'y' : ''))
/** A value with what it is, wherever that is not plain by itself: "12 reports", "2:30 per day", "until Wed 23 Dec". */
function phrase(field: Field, text: string, value: Cell, today: string): string {
  const name = low(field.name.trim())
  if (!text || text === UNKNOWN || isNumbering(field)) return ''
  // What stands out has a number of its own kind in every row, so there the numbers are words.
  switch (field.kind === 'text' || field.kind === 'name' ? kindOf([text]) : field.kind) {
    case 'count': return `${text} ${amountOf(value) === 1 ? single(name) : name}`
    case 'hours': return name === 'hours' || /\s\p{L}+$/u.test(text) ? text : name === 'left' && (amountOf(value) ?? 0) < 0 ? `${text.slice(1)} over` : `${text} ${name}`
    case 'percent': return name === 'share' || name === 'percent' || text === 'new' ? text : `${text} ${name}`
    case 'number': return field.unit ? text : `${name} ${text}`
    case 'day': return name === 'day' || name === 'date' ? text : `${name} ${text}`
    // Everybody knows the year of this year's months.
    case 'month': return valueText(field, value, today)
    default: return text
  }
}
/** What is said together: 5:30 of 9:00, 09:00–12:30, 2–23 Dec. */
const WITH: Record<string, string[]> = { reported: ['target'], used: ['cap', 'hours'], from: ['to'], first: ['last'] }
/** The quiet line below a name. isDull: a number that is the same everywhere tells nobody anything, unless it is the whole of another one. */
function moreOf({ fields }: Grid, { text, value }: Row, places: number[], isDull: (at: number) => boolean, today: string) {
  const name = (at: number) => loose(fields[at].name), partner = (at: number) => places.find(other => value[at] !== null && value[other] !== null && WITH[name(at)]?.includes(name(other)))
  const taken = places.map(partner)
  return places.flatMap(at => {
    const other = partner(at)
    if (taken.includes(at)) return []
    if (other === undefined) return (!isDull(at) && phrase(fields[at], text[at], value[at], today)) || []
    const [a, b] = [value[at], value[other]].map(String)
    return name(at) === 'from' ? `${text[at]}–${text[other]}` : name(at) === 'first' ? (a === b ? dayWords(a, today) : rangeWords(a, b, today)) : `${text[at]} of ${text[other]}`
  }).join(' · ')
}
/** What is left to report, as somebody would type it. The title of a meeting stands behind "note:", because it can hold times and days of its own. */
function logOf(grid: Grid, { text, value }: Row, day: string, today: string) {
  const at = (name: string) => placeOf(grid, name), words = (name: string) => { const said = text[at(name)] ?? ''; return said === UNKNOWN ? '' : said }, amount = (name: string) => amountOf(value[at(name)])
  if (!day || day > today) return ''
  if (at('Meeting') >= 0) {
    // A list of the meetings that are to be reported does not say so in every row.
    if (at('State') >= 0 && loose(words('State')) !== 'toreport') return ''
    const [from, to] = [amount('From'), amount('To')], times = from !== null && to !== null ? `${timeText(from)}-${timeText(to)}` : words('Time').replace('–', '-')
    return [[dayWords(day, today), times].filter(Boolean).join(' '), words('Customer'), words('Meeting') && `note: ${words('Meeting')}`].filter(Boolean).join(', ')
  }
  const reported = amount('Reported'), missing = amount('Missing') ?? (reported === null ? 0 : (amount('Target') ?? 0) - reported)
  return missing > 0 ? `${dayWords(day, today)}, ` : ''
}

/** The day of this person that a row stands for. Those of colleagues are none. */
const dayOf = (grid: Grid, value: Cell[], name: number) => {
  const at = [placeOf(grid, 'Day'), placeOf(grid, 'Date'), grid.fields[name]?.kind === 'day' ? name : -1].find(at => at >= 0) ?? -1
  return at < 0 || placeOf(grid, 'Person') >= 0 ? '' : dateOf(value[at])
}

/** Lines that would say the same say what tells them apart: the month of a goal, the day of a weekly meeting. */
function apartOf({ fields, rows }: Grid, said: number[]) {
  const same = new Map<string, Row[]>(), apart = new Map<Row, number[]>(), names = said.filter(at => fields[at] && !isAmount(fields[at]))
  for (const row of rows) { const key = names.map(at => row.text[at]).join('\n'), list = same.get(key); if (list) list.push(row); else same.set(key, [row]) }
  for (const list of same.values()) if (list.length > 1) {
    const at = fields.findIndex((field, i) => !isAmount(field) && !isNumbering(field) && !said.includes(i) && list.some(({ text }) => text[i] !== list[0].text[i]))
    if (at >= 0) for (const row of list) apart.set(row, [at])
  }
  return apart
}

/** Who shows the lines of a list when the screen does, with everything that can be done with them: tasks out of the mail, matters, or their days. */
export type Shower = 'mail' | 'matters' | 'days'
/** It has these headings already. */
const isHeadedBy = (shower: Shower, field: Field) => (shower === 'mail' ? loose(field.name) === 'state' : shower === 'days' && field.kind === 'day')
/** Each of its lines says this by itself. */
const isSaidBy = (shower: Shower, field: Field) => (shower === 'mail' ? field.of === 'person' || loose(field.name) === 'until' : field.of === 'customer')

/** The rows of a table as lines, in their groups. shower: they are shown by the screen. */
export function sectionsOf(view: Of<'items'>, grids: Grid[], today: string, shower?: Shower): Section[] {
  const grid = gridFor(grids, [view.name, view.value, view.group, view.bar, ...view.more]), { fields, rows } = grid
  const named = placeOf(grid, view.name), name = named >= 0 ? named : Math.max(0, fields.findIndex(field => !isAmount(field) && !isNumbering(field))), group = placeOf(grid, view.group), value = placeOf(grid, view.value), bar = placeOf(grid, view.bar)
  const isDull = (at: number) => isAmount(fields[at]) && rows.length > 1 && rows.every(row => row.value[at] === rows[0].value[at])
  const more = [...new Set(view.more.map(name => placeOf(grid, name)))].filter(at => at >= 0 && at !== name && at !== group && at !== value)
  const isPart = fields[bar]?.kind === 'percent', most = Math.max(0, ...rows.map(row => amountOf(row.value[bar]) ?? 0)), hasBars = most > 0 && (isPart || !isDull(bar)), isMissing = hasBars && loose(fields[bar].name) === 'missing', isCap = isPart && placeOf(grid, 'Used') >= 0, kind = placeOf(grid, 'Kind')
  const sorted = inOrder(grid, rows, view.sort, value >= 0 && isAmount(fields[value]) ? value : bar >= 0 ? bar : telling(grid), name)
  const groups = new Map<string, Row[]>()
  for (const row of sorted) { const key = row.text[group] ?? '', list = groups.get(key); if (list) list.push(row); else groups.set(key, [row]) }
  // A heading for nearly every line puts nothing in order. Then the group is the first thing that the line says, if it is one of this page.
  const isLoose = group >= 0 && ((!!shower && isHeadedBy(shower, fields[group])) || (groups.size > 3 && groups.size * 1.5 >= rows.length && (!shower || isSaidBy(shower, fields[group])))), apart = apartOf(grid, [name, group, ...more])
  const said = (row: Row) => [...(isLoose ? [group] : []), ...(apart.get(row) ?? []), ...more]
  // The number that stands in the line, or else the one that its bar shows.
  const number = [[value], [bar], more].find(some => some.some(at => isAmount(fields[at]))) ?? []
  const line = (row: Row): Line => {
    const date = dayOf(grid, row.value, name), amount = amountOf(row.value[bar]) ?? 0
    return {
      key: row.from.join() || row.text.join('\n'), name: row.text[name] || UNKNOWN, field: fields[name] ?? null, raw: String(row.value[name] ?? ''), more: moreOf(grid, row, said(row), isDull, today), value: value < 0 ? '' : row.text[value] || UNKNOWN,
      bar: hasBars ? Math.min(100, (Math.max(0, amount) * 100) / (isPart ? 100 : most)) : null, tone: isMissing ? 'over' : hasBars && isCap && !isGoal(row.text[kind]) ? (capTone(amount) as BarTone) : '', day: date, log: logOf(grid, row, date, today), from: row.from, made: madeOf(grid, [row], number)
    }
  }
  const counts = value >= 0 && adds(grid, value), isLast = (name: string) => isRest(name) || !name || name === UNKNOWN, sorting = [...groups].sort(([a, x], [b, y]) => {
    const last = Number(isLast(a)) - Number(isLast(b))
    if (last || group < 0) return last
    if (view.sort === 'name') return byOrder(fields[group], x[0].value[group], y[0].value[group])
    return view.sort && counts && !isTime(fields[group]) ? (sumOf(x, value) - sumOf(y, value)) * (view.sort === 'most' ? -1 : 1) : 0
  })
  if (group < 0 || isLoose) return sorted.length ? [{ name: '', field: null, sum: '', lines: sorting.flatMap(([, list]) => list).map(line) }] : []
  // One line is its own sum, unless the other groups have one.
  const hasSums = value >= 0 && sorting.some(([, list]) => list.length > 1)
  return sorting.map(([name, list]) => ({ name: name || UNKNOWN, field: fields[group], sum: hasSums ? sumText(grid, list, value, today) : '', lines: list.map(line) }))
}
/** The first so many lines, in their groups. One more line is no reason to hide it. */
export function firstOf(sections: Section[], most: number): Section[] {
  let left = most
  if (sections.reduce((sum, { lines }) => sum + lines.length, 0) <= most + 1) return sections
  return sections.flatMap(section => { const lines = section.lines.slice(0, Math.max(0, left)); left -= lines.length; return lines.length ? [{ ...section, lines }] : [] })
}

type Threads = NonNullable<Data['threads']>
/** Matters with nothing but these rows, in this order. */
export function threadsOf(given: Threads, rows: number[]): Threads {
  const { ids, lines } = given, known = rows.filter(row => ids[row] !== undefined && (!lines || lines[row]))
  return { ...given, ids: known.map(row => ids[row]), ...(lines && { lines: known.map(row => lines[row]) }) }
}

// ---------- exact numbers ----------

/**
 * A table with these columns, in this order. ends: the columns that stand at the end, in line. isDated: its rows are times. own: the words that
 * then stand beside them, or -1: a comment or a title before a name. from: the rows of table.data behind each of its rows. days: the day that
 * each of them stands for, or ''. made: what the numbers of each row are made of.
 */
export type Exact = { table: Table; ends: number[]; isDated: boolean; own: number; from: number[][]; made: Made[]; days: string[]; /** The rows that are goals, also when no column says it. */ goals: boolean[] }
export function exactOf(table: Table, grids: Grid[], { fields: names, sort }: { fields: string[]; sort: Sort }): Exact {
  const grid = names.length ? gridFor(grids, names) : grids[0], { fields } = grid, wanted = [...new Set(names.map(name => placeOf(grid, name)))].filter(at => at >= 0)
  const read = table.head.map(head => placeOf(grid, head)).filter(at => at >= 0), chosen = (wanted.length ? wanted : read.length ? read : fields.map((_, i) => i)).filter(at => !isNumbering(fields[at])), isEnd = (at: number) => isAmount(fields[at]) || isTime(fields[at])
  // Without a name nobody knows what the numbers are of, so it comes along, and it stands first.
  const first = [...chosen, ...fields.keys()].find(at => !isAmount(fields[at]) && !isNumbering(fields[at])) ?? 0
  const order = [first, ...chosen.filter(at => at !== first && !isEnd(at)), ...chosen.filter(at => at !== first && isEnd(at))].filter(at => fields[at]), rows = inOrder(grid, grid.rows, sort, telling(grid, order), first)
  const isDated = isTime(fields[first]), words = order.flatMap((at, i) => (i && !isEnd(at) && fields[at].name !== 'Time' ? [i] : []))
  return {
    ends: order.flatMap((at, i) => (i && isEnd(at) ? [i] : [])), isDated, own: isDated ? words.find(i => fields[order[i]].kind === 'text') ?? words[0] ?? -1 : -1, from: rows.map(({ from }) => from), made: rows.map(row => madeOf(grid, [row], order)), days: rows.map(({ value }) => dayOf(grid, value, first)), goals: rows.map(({ text }) => isGoal(text[placeOf(grid, 'Kind')])),
    table: { title: table.title, head: order.map(at => fields[at].name), rows: rows.map(({ text }) => order.map(at => text[at])), total: grid.total.some(Boolean) ? order.map((at, i) => (i ? grid.total[at] ?? '' : grid.first)) : [], notes: [] }
  }
}
/** The columns that a chart is drawn from. */
export const drawnFrom = ({ layers, facet }: Of<'chart'>) => [...new Set([facet, ...layers.flatMap(({ y, color, x, x2, size, label }) => [y, color, x, x2, size, label])].filter(Boolean))]
/** The same numbers as the chart. Those by two dimensions are read with a column for each second value, and beside an amount stands its share. */
export function numbersOf(view: Of<'chart'>, table: Table, grids: Grid[]): Exact {
  const drawn = drawnFrom(view), pair = grids[0].pair?.map(loose)
  return exactOf(table, grids, { fields: pair && drawn.every(name => pair.includes(loose(name))) ? [] : [...drawn, 'Share'], sort: view.sort })
}

// ---------- the reports behind a number ----------

/** Those that something is made of, the newest first. */
export const reportsOf = (data: Data | undefined, made: Made): Behind[] =>
  (data ? behindIn(data, made) : []).sort((a, b) => b.date.localeCompare(a.date) || b.from.localeCompare(a.from))
/** Where a press on a mark of a chart leads: to its reports, to its day when nothing was reported on it, or nowhere. */
export function leadsTo(data: Data | undefined, grids: Grid[], made: Made): 'reports' | { day: string } | null {
  if (reportsOf(data, made).length) return 'reports'
  // The last form of a table has a row for each row of its values.
  const grid = grids[grids.length - 1], [day = '', ...others] = new Set(made.rows.map(row => (grid?.rows[row] ? dayOf(grid, grid.rows[row].value, -1) : '')))
  return day && !others.length ? { day } : null
}
/** what: the comment, or else the task. where: only the names that differ among these reports. isNew: the first one of its day. */
export type Told = { report: Behind; what: string; where: string; isNew: boolean }
export function toldOf(reports: Behind[]): Told[] {
  const names = (['customer', 'project', 'task', 'person'] as const).filter(name => new Set(reports.map(report => report[name])).size > 1)
  return reports.map((report, i) => {
    const what = report.comment.trim() || report.task || report.project || report.customer
    return { report, what, where: [...new Set(names.map(name => report[name]).filter(name => name && name !== what))].join(' · '), isNew: reports[i - 1]?.date !== report.date }
  })
}
export const hoursOf = (reports: Behind[]) => clock(reports.reduce((sum, { minutes }) => sum + minutes, 0))
