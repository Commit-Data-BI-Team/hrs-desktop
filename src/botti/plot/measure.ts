import { ACCENT, amountIn, amountText, backOf, detailsOf, groupsOf, OTHERS, REST, type Amount, type Cut, type Frame, type Given, type Group, type Kind, type Series } from './cast'
import type { Cell, Field } from '../page'
import type { Key, Look, Spot, Tip } from './plot'
import type { Scale } from '../scale'
import { amountFrom, amountOf, dateOf, isAmount, isDate, isTime, loose, namesOf, valueText } from '../values'

// What the marks of a chart with two axes measure, before anything has a place: what lies on what, where a line across the chart stands,
// and what is said about each mark.

/** The room for a chart. small: it is one of several. scale, reach, among: the scale, the values and the rows of all of these, so that they can be compared. */
export type Space = { wide: number; look: Look; /** Every row, however many there are. */ all: boolean; small: boolean; scale?: Scale; reach?: number[][]; among?: number[]; /** So much higher than usual an upright chart stands, beside a card that is higher. */ grow?: number }
/** One mark: from here to there. */
export type Piece = { s: number; p: number; from: number; to: number; amount: Amount }
export type Measured = { field: Field; pieces: Piece[][][]; low: number; high: number }

const PERCENT: Field = { name: 'Share', kind: 'percent' }
/** More lines than these nobody reads while the pointer moves. */
const PARTS = 9
/** Several colours lie on each other. */
export const isStacked = ({ mark, stack, series }: Cut) => (mark === 'bar' || mark === 'area') && stack !== 'side' && series.length > 1
function piecesOf(cut: Cut, p: number): Piece[] {
  const { series, amounts, stack, ends } = cut, known = series.map((_, s) => ({ s, p, amount: amounts[s][p], value: amounts[s][p].value })).filter((one): one is typeof one & { value: number } => one.value !== null)
  const whole = stack === 'share' ? known.reduce((sum, { value }) => sum + Math.abs(value), 0) : 0
  let above = 0, below = 0
  return known.map(({ s, amount, value }) => {
    const size = stack === 'share' ? (whole ? (value * 100) / whole : 0) : value, end = ends?.[p] ?? null, start = !isStacked(cut) ? 0 : size < 0 ? below : above
    if (size < 0) below += size; else above += size
    return end === null ? { s, p, amount, from: start, to: start + size } : { s, p, amount, from: Math.min(value, end), to: Math.max(value, end) }
  })
}
export function measured(frames: Frame[]): Measured & { of: Piece[][][][] } {
  const of = frames.map(({ cuts, places }) => cuts.map(cut => places.map((_, p) => piecesOf(cut, p)))), all = of.flat(3), [first] = frames[0].cuts
  return { of, pieces: of[0], field: first.stack === 'share' && first.series.length > 1 ? PERCENT : first.series[0]?.field ?? PERCENT, low: all.reduce((least, { from, to }) => Math.min(least, from, to), 0), high: all.reduce((most, { from, to }) => Math.max(most, from, to), 0) }
}
/** The smallest value that is drawn, for a line that does not have to begin at zero. */
export const lowest = (pieces: Piece[][][]) => { const all = pieces.flat(2); return all.length ? all.reduce((least, { to }) => Math.min(least, to), Infinity) : 0 }

/** More or less than before has its plus as well, also where only the plus is shown. */
export const isSigned = ({ data }: Given, { cuts: [{ series }] }: Frame) => [...new Set(series.map(({ at }) => at))].some(at => data.rows.some(row => (amountOf(row[at] ?? null) ?? 0) < 0))
/** A line across the chart: at a value, or at a place of the base (2.5 is the middle of the third one). */
export type Ref = { key: string; text: string; written: string; value: number | null; at: number }
/** The second one is dotted, so that they can be told apart. */
export const dashOf = ({ key }: Ref) => (Number(key) % 2 ? '1.5 3.5' : '5 4')
/** Its name among the colours, where it has no room for one of its own. */
export const refKey = (ref: Ref): Key => ({ key: `ref ${ref.key}`, text: `${ref.text} ${ref.written}`.trim(), color: 'var(--tu-muted)', look: Number(ref.key) % 2 ? 'dots' : 'dash', of: '', rows: [] })
/** Where a value as somebody wrote it stands among these places, and how it is written. 2.5 is the middle of the third one, and a day can be inside of a week or a month. */
export function placeAmong(base: Field, cells: Cell[], text: string, today: string): { at: number; written: string } | null {
  const name = loose(text), date = isDate(base) ? dateOf(text.trim()) : '', found = cells.findIndex(cell => cell !== null && (date ? dateOf(cell) === date : namesOf(base, cell, today).includes(name)))
  if (found >= 0) return { at: found + 0.5, written: valueText(base, cells[found], today) }
  const days = base.kind === 'week' ? 7 : base.kind === 'month' ? 31 : 1, since = (cell: Cell) => (Date.parse(date) - Date.parse(dateOf(cell))) / 864e5, inside = date ? cells.findIndex((cell, p) => dateOf(cell) <= date && (p + 1 < cells.length ? date < dateOf(cells[p + 1]) : base.kind !== 'day' && since(cell) < days)) : -1
  return inside < 0 ? null : { at: inside + Math.min(1, since(cells[inside]) / days), written: valueText({ ...base, kind: 'day' }, date, today) }
}
export function refsOf(given: Given, frame: Frame, field: Field): Ref[] {
  const { view, today } = given, { base, places, left, cuts: [cut] } = frame, measures = [...new Set(cut.series.map(({ at }) => at))]
  // What a place has in all, also one that is left out or is one of the others. A day on which nobody worked is no part of a usual day, and
  // a name that only another small chart has is none of this one.
  const own = (rows: number[]) => measures.map(at => amountIn(given, rows, at))
  const all = () => [...places.flatMap((place, p) => (place.rest ? groupsOf(given, place.rows, frame.at, frame.weekly).map(({ rows }) => own(rows)) : place.rows.length ? [own(place.rows)] : isTime(base ?? undefined) ? [cut.amounts.map(amounts => amounts[p])] : [])), ...left.map(({ rows }) => own(rows))]
  const totalsOf = (amounts: Amount[][]) => amounts.map(own => own.flatMap(({ value }) => value ?? [])).flatMap(values => { const sum = values.reduce((all, value) => all + value, 0); return !values.length || (!sum && base?.kind === 'day') ? [] : [sum] }).sort((a, b) => a - b)
  // The mean of what days have in all says nothing about several dots or lines that a day has beside each other.
  const isWhole = isStacked(cut) || cut.series.length < 2 || (cut.stack !== 'side' && places.every((_, p) => cut.amounts.filter(own => own[p].value !== null).length < 2))
  return view.lines.flatMap(({ at, text }, i): Ref[] => {
    const name = loose(at), mean = /^(?:mean|average|avg|ממוצע)$/.test(name), median = /^(?:median|חציון)$/.test(name), key = `${i}`
    if (mean || median) {
      const amounts = all(), values = totalsOf(amounts), half = values.length >> 1
      if (values.length < 2 || amounts.some(own => own.some(({ isLimit }) => isLimit)) || cut.stack === 'share' || !isWhole) return []
      const value = mean ? values.reduce((all, value) => all + value, 0) / values.length : values.length % 2 ? values[half] : (values[half - 1] + values[half]) / 2
      return [{ key, text: text || (mean ? 'Mean' : 'Median'), written: valueText(field, value, today, isSigned(given, frame)), value, at: 0 }]
    }
    const value = amountFrom(field, at)
    if (value !== null) return [{ key, text, written: valueText(field, value, today), value, at: 0 }]
    if (!base) return []
    const place = placeAmong(base, places.map(({ cell }) => cell), at, today)
    return place ? [{ key, text, written: text ? '' : place.written, value: null, at: place.at }] : []
  })
}

// ---------- what is said about a mark ----------

/** The colour of a mark: that of its place, or of its series. When something is near, the others lose the accent: then the one that matters is the only one in colour. */
export function paintOf(frame: Frame) {
  const back = backOf(frame), { own, places } = frame
  /** p: -1 for what goes through all places, such as a line. */
  return (one: Series, p: number, value = 0): { color: string; back: boolean } => {
    const place: Group | null = places[p] ?? null, away = back(place, one), plain = one.color === ACCENT && !!one.whole && !own
    return plain && (place?.rest || away || (value < 0 && !place?.near)) ? { color: REST, back: false } : { color: own?.[p] ?? one.color, back: away }
  }
}
const titleOf = (...names: string[]) => names.filter(Boolean).join(' · ')
/** Of very many parts the first ones, and the one that is meant. */
function few(parts: Tip['parts'], part = ''): Tip['parts'] {
  if (parts.length <= PARTS) return parts
  const first = parts.slice(0, PARTS - 1), own = first.some(({ key }) => key === part) ? undefined : parts.find(({ key }) => key === part), kept = own ? [...first.slice(0, -1), own] : first
  return [...kept, { key: 'more', color: 'transparent', text: `${parts.length - kept.length} more`, value: '' }]
}
export const nameOf = ({ text, more }: Group) => titleOf(text, more)

/** Everything that is said about the marks of one place, and which of them are there. */
export function sayingsOf(given: Given, frame: Frame, field: Field) {
  const { today } = given, { cuts, places, own } = frame, paint = paintOf(frame), all = cuts.flatMap((cut, c) => cut.series.map((one, s) => ({ c, s, one, cut }))), [first] = cuts
  const signed = isSigned(given, frame), sums = isStacked(first)
  return places.map((place, p) => {
    const known = all.map(item => ({ ...item, amount: item.cut.amounts[item.s][p], end: item.cut.ends?.[p] ?? null })), whole = known.filter(({ c }) => !c).reduce((sum, { amount: { value } }) => sum + (value ?? 0), 0)
    const text = ({ one, amount, end }: (typeof known)[number]) => (end === null ? amountText(one.field, amount, today, signed) : `${valueText(one.field, amount.value, today)}–${valueText(one.field, end, today)}`)
    const single = all.length === 1, parts = single ? [] : known.filter(({ amount: { value } }) => value !== null && (value !== 0 || !sums)).map(item => ({
      key: item.one.key, color: own ? own[p] : paint(item.one, p, item.amount.value ?? 0).color, text: nameOf(item.one),
      value: first.stack === 'share' && !item.c && whole ? `${text(item)} · ${valueText(PERCENT, (Math.abs(item.amount.value ?? 0) * 100) / whole, today)}` : text(item)
    }))
    // Who is not in a place that nobody knows anything about does not make it nothing.
    const nothing = known.every(({ amount: { value, rows } }) => value === null || (place.rows.length > 0 && !rows.length)), total = single ? text(known[0]) : nothing ? '—' : sums ? valueText(first.series[0].field, whole, today, signed) : '', name = titleOf(isAmount(frame.base ?? undefined) ? `${frame.base!.name} ${place.text}` : place.text, place.more) || (single ? all[0].one.text : '')
    const more = place.rest || !single ? [] : detailsOf(given, place.rows, [frame.at, all[0].one.at, first.to])
    const tip: Tip = { value: total, name, parts, more }
    return { tip, total, name, nothing, rows: place.rows, said: titleOf(name, total, ...few(parts).map(({ text, value }) => `${text} ${value}`.trim())), known, field }
  })
}
export type Saying = ReturnType<typeof sayingsOf>[number]
/** What a pointer finds at a place: all of it, or one series in it. */
export function meant(place: Group, saying: Saying, one?: Series): Pick<Spot, 'at' | 'of' | 'rows' | 'fields' | 'title' | 'said' | 'tip' | 'part'> {
  const part = one && saying.tip.parts.find(({ key }) => key === one.key), rows = one && saying.tip.parts.length ? saying.known.find(item => item.one === one)!.amount.rows : saying.rows
  return { at: place.key, of: part ? one.key : '', rows, fields: part ? [one.at] : saying.known.map(({ one }) => one.at), title: titleOf(part ? part.text : '', saying.name), said: part ? titleOf(part.text, part.value, saying.name) : saying.said, tip: { ...saying.tip, parts: few(saying.tip.parts, part?.key) }, part: part ? one.key : '' }
}
/** More times than these are not named one by one. */
const TIMES = 7
/** What each colour stands for. Many times are one name: from the first to the last of them they grow stronger. What matters has its own name as well. */
export function legendOf(kinds: (Kind & { look?: Key['look']; isTime?: boolean; whole?: boolean; at?: number })[], some = kinds.some(({ near }) => near)): Key[] {
  const times = kinds.filter(({ isTime }) => isTime), isMany = times.length > TIMES, stepAt = (i: number) => times[Math.round((i * (times.length - 1)) / (TIMES - 1))].color
  const named = kinds.filter(({ isTime, near }) => !isMany || !isTime || near).map(({ look = 'dot', whole, at, ...one }): Key => ({ ...(at === undefined ? {} : { fields: [at] }), key: one.key, of: one.key, text: nameOf(one), color: one.color, look, rows: one.rows, back: some && !one.near && !whole }))
  return isMany ? [{ key: 'times', of: '', text: nameOf(times[0]), to: nameOf(times[times.length - 1]), steps: Array.from({ length: TIMES }, (_, i) => stepAt(i)), color: '', look: 'dot', rows: [] }, ...named] : named
}
/** The names of the colours, when there is more than one. */
export function keysOf({ cuts, own, places }: Frame, named: ReadonlySet<string>): Key[] {
  const all = cuts.flatMap(({ mark, series }) => series.map(one => ({ mark, one }))), left = all.filter(({ one }) => !named.has(one.key))
  // The last one without a name of its own is what the chart is about.
  if (left.length < 2) return []
  // Whoever had nothing at any of these places has no bar, so there is nothing that its colour would explain.
  const isThere = ({ one }: (typeof all)[number]) => cuts.some(({ mark, series, amounts }) => { const s = series.indexOf(one); return s >= 0 && (mark !== 'bar' || amounts[s].some(({ value }) => value !== 0)) })
  const keys = legendOf(left.filter(isThere).map(({ mark, one }) => ({ ...one, color: own && !one.rest && all[0].one === one ? own[places.findIndex(({ rest }) => !rest)] ?? one.color : one.color, look: mark === 'line' ? 'line' : mark === 'tick' ? 'tick' : 'dot' })), all.some(({ one }) => one.near)), isOther = new Set(left.filter(({ one }) => one.other).map(({ one }) => one.key)), others = keys.filter(({ key }) => isOther.has(key))
  // Names that share a grey have one place among the colours.
  return others.length < 2 ? keys : [...keys.filter(key => !others.includes(key)), { ...others[0], key: OTHERS, of: OTHERS, text: `Other (${others.length})`, color: REST, rows: others.flatMap(({ rows }) => rows) }]
}
