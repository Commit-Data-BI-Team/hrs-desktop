import { shiftDay } from '../../capForecast'
import { weekday } from '../../commitments'
import { weekdayName } from '../../monthModel'
import { roomIn } from '../letters'
import type { Field } from '../page'
import { byOrder, dateOf, isDate, isTime, UNKNOWN, valueText } from '../values'
import { settle, shortText, spread, ticksOf } from './axis'
import { amountIn, amountText, bySize, detailsOf, goingOn, groupsOf, INK, joined, strength, sumOf, together, type Given, type Group } from './cast'
import { nameOf, type Space } from './measure'
import { NOTHING, type Look, type Plot, type Shape, type Spot, type Word } from './plot'
import { TALL } from './rows'
import { rounded, type Box } from './shapes'

// One square for each pair of values, as strong as its amount. A time and the days of the week make a calendar of it, and a few weeks look
// like a page of a calendar.

const STRENGTHS = [0, 26, 44, 62, 81, 100], LINE = 16, GAP = 12, QUIET = 'var(--tu-muted)'
/** How strong a square is. least, most: where the weakest one begins and where the strongest one is reached. over: one value is far above the others. */
type Steps = { of: (value: number) => number; least: number; most: number; over: boolean }
/**
 * Five equal steps for what is more than nothing. When one value is far above all others they would all look alike, so the steps end where most
 * of them do; and when none is small, they begin where the smallest ones are.
 */
export function stepsOf(values: number[]): Steps {
  const known = values.filter(value => value > 0).sort((a, b) => a - b), at = (part: number) => known[Math.floor((known.length - 1) * part)] ?? 0, largest = at(1), over = known.length > 4 && largest > at(0.9) * 2.2, most = over ? at(0.9) : largest
  const low = at(0.08), least = known.length > 4 && low > most * 0.4 ? low : 0
  return { of: value => (value <= 0 ? 0 : Math.min(5, Math.max(1, Math.ceil(((value - least) / (most - least || 1)) * 5 - 1e-9)))), least, most, over }
}
export const paint = (level: number) => (level ? strength(STRENGTHS[level]) : 'var(--tu-faint)')

/** What is written in a square: in its middle, or the number of its day at one edge and its hours at the other. */
type Inside = { text: string; edge?: 'left' | 'right' }
type Cell = { key: string; at: string; of: string; box: Box; rows: number[]; value: number | null; name: string; back: boolean; place: [number, number]; text?: string; /** Outside of the time that the table covers. */ absent?: boolean; /** The one day that matters. */ ringed?: boolean }
const inset = ({ x, y, wide, high }: Box, by: number): Box => ({ x: x + by, y: y + by, wide: wide - 2 * by, high: high - 2 * by })
/** What all of these charts share: the squares, what is said about them, and how strong is how much. */
function draw(given: Given, cells: Cell[], { value: at, shown }: { value: number; shown: number[] }, space: Space, top: number, left: number, words: Word[], radius: number, inside?: (cell: Cell) => Inside[]): Plot {
  const { today, data } = given, field: Field = data.fields[at] ?? ROWS, values = cells.flatMap(({ value, absent }) => (absent ? [] : value ?? [])), all = space.reach?.[0] ?? values, steps = stepsOf(all)
  if (cells.every(({ value }) => value === null)) return { ...NOTHING, empty: 'Nothing is known here.' }
  // Its colour is how much it is. So a single one that matters has a ring around it, and the others stay as strong as they are.
  const shapes = cells.flatMap(({ key, at, of, box, value, back, absent, ringed }): Shape[] => (absent ? [] : [
    { key, at, of, back, d: ringed ? rounded(inset(box, 3), Math.max(1, radius - 2.5)) : rounded(box, radius), ...(value === null ? { fill: 'none', stroke: 'var(--tu-line)', wide: 1 } : { fill: paint(steps.of(value)) }) },
    ...(ringed ? [{ key: `near ${key}`, at, of, d: rounded(inset(box, 0.75), Math.max(1, radius - 0.75)), stroke: INK, wide: 1.5 }] : [])
  ]))
  const spots = cells.filter(({ absent }) => !absent).map((cell): Spot => {
    const { key, at: whose, of, box, value, rows, name, place } = cell, text = value === null ? UNKNOWN : rows.length ? amountText(field, amountIn(given, rows, at), today) : valueText(field, value, today)
    return {
      key, at: whose, of, rows, title: name, said: `${name}: ${text}`, part: '', place, box, hit: { x: box.x - 1, y: box.y - 1, wide: box.wide + 3, high: box.high + 3 },
      tip: { value: text, name, parts: [], more: detailsOf(given, rows, [...shown, at], 3) }, over: [{ key: 'ring', d: rounded({ x: box.x - 0.75, y: box.y - 0.75, wide: box.wide + 1.5, high: box.high + 1.5 }, radius + 0.75), stroke: INK, wide: 1.5 }]
    }
  })
  if (inside) words = [...words, ...cells.flatMap(cell => {
    const { box: { x, y, wide, high }, value, absent, at, of, back } = cell, isStrong = !absent && value !== null && steps.of(value) > 2
    return inside(cell).filter(({ text }) => text).map(({ text, edge }): Word => ({
      key: `in ${cell.key} ${edge ?? ''}`, text, x: edge === 'left' ? x + 7 : edge ? x + wide - 7 : x + wide / 2, y: y + high / 2, side: edge === 'left' ? undefined : edge ? 'end' : 'middle', look: 'small', color: absent || edge === 'left' ? QUIET : INK, isOn: isStrong ? (edge === 'left' ? 'quiet' : 'strong') : undefined, at, of, back
    }))
  })]
  const plot: Plot = { high: top, rules: [], sheets: [{ key: 'cells', how: 'fade', from: [0, 0], shapes }], words, spots, keys: [], reach: [values] }
  if (space.small) return plot
  const { high, words: said, shapes: squares } = strengthsOf(given, at, all, space, top, left)
  return { ...plot, high, words: [...words, ...said], sheets: [{ ...plot.sheets[0], shapes: [...shapes, ...squares] }] }
}
const ROWS: Field = { name: 'Rows', kind: 'count' }
/** How strong is how much: nothing at all, and then from the weakest to the strongest one. */
export function strengthsOf({ data, today }: Given, at: number, values: number[], { wide, look }: Space, top: number, left: number): { high: number; words: Word[]; shapes: Shape[] } {
  type Step = { text?: string; levels?: number[] }
  const roomOf = roomIn(look)
  // Of a few reports there are not five strengths.
  const field = data.fields[at] ?? ROWS, steps = stepsOf(values), [least, most] = [steps.least, steps.most].map(value => valueText(field, value, today)), used = new Set(values.map(steps.of)), y = top + 14, none: Step[] = steps.least && !values.includes(0) ? [] : [{ text: valueText(field, 0, today) }, { levels: [0] }], rest: Step[] = [...(steps.least && least !== most ? [{ text: least }] : []), { levels: [1, 2, 3, 4, 5].filter(level => used.has(level)) }, { text: `${most}${steps.over ? '+' : ''}` }]
  const textsOf = (key: Step[]) => key.reduce((sum, { text }) => sum + (text ? roomOf(text, look.small) + 10 : 0), 0), countOf = (key: Step[]) => key.reduce((sum, { levels = [] }) => sum + levels.length, 0), pitchOf = (key: Step[]) => Math.min(12, (wide - textsOf(key)) / countOf(key))
  // In a narrow card nothing at all says by itself what it is, and the squares of the others are a little smaller.
  const whole = [...none, ...rest], key = pitchOf(whole) < 12 ? rest : whole, pitch = Math.max(7, pitchOf(key)), side = pitch - 2
  let x = left + textsOf(key) + 12 * countOf(key) > wide ? 0 : left
  const shapes: Shape[] = [], words: Word[] = []
  key.forEach(({ text, levels = [] }, i) => {
    if (text) { if (i && key[i - 1].levels && steps.least && i < key.length - 1) x += 9; words.push({ key: `step ${text} ${i}`, text, x, y, look: 'small' }); x += Math.ceil(roomOf(text, look.small)) + 6 }
    levels.forEach(level => { shapes.push({ key: `step ${level}`, d: rounded({ x, y: y - side / 2, wide: side, high: side }, 2.5), fill: paint(level) }); x += pitch })
    if (levels.length && key[i + 1]?.text) x += 4
  })
  return { high: y + LINE / 2, words, shapes }
}

/** Days as a calendar. dates: of each row. */
function calendarOf(given: Given, rows: number[], dates: Map<number, string>, value: number, shown: number[], isWritten: boolean, space: Space): Plot {
  const { wide, look, small, all } = space, { today, data, isNear } = given, byDate = together(rows.filter(row => dates.get(row)), row => dates.get(row)!), days = [...new Set(dates.values())].filter(Boolean).sort(), first = days[0], last = days[days.length - 1]
  if (!first) return { ...NOTHING, empty: 'Nothing is known here.' }
  const start = shiftDay(first, -weekday(first)), weeks: string[] = []
  for (let week = start; week <= last && weeks.length < 160; week = shiftDay(week, 7)) weeks.push(week)
  // A square is a day, also where a week and a day of the week say which one. Another field can say it as well.
  const dated = data.fields.flatMap(({ kind }, at) => (kind === 'day' && rows.every(row => [dates.get(row), ''].includes(dateOf(data.rows[row][at] ?? null))) ? [at] : [])), others = shown.filter(at => !dated.includes(at))
  const nearIn = (fields: number[]) => (row: number) => fields.some(at => isNear(at, data.rows[row][at] ?? null)), isDay = nearIn(dated), isLine = nearIn(others), some = rows.some(isLine), field: Field = { name: 'Day', kind: 'day' }, line = days.some(day => weekday(day) > 4) ? 7 : 5
  const cellOf = (date: string, box: Box, place: [number, number]): Cell => {
    const own = byDate.get(date) ?? []
    // A day without a report is left out of the table. Inside of the time that it covers that means nothing, not unknown.
    return { key: date, at: `w${weeks.findIndex(week => date < shiftDay(week, 7))}`, of: `d${weekday(date)}`, box, rows: own, value: own.length ? amountIn(given, own, value).value : 0, name: valueText(field, date, today), back: some && !own.some(isLine), ringed: own.some(isDay), place, absent: date < first || date > last }
  }
  if (weeks.length <= 6) {
    const pitch = (wide + 4) / line, high = Math.min(pitch, small ? 22 : 34), head = LINE + 2, words = Array.from({ length: line }, (_, day): Word => ({ key: `day ${day}`, text: weekdayName(day).slice(0, pitch < 22 ? 1 : small || pitch < 30 ? 2 : 3), x: day * pitch + (pitch - 4) / 2, y: 7, side: 'middle', look: 'small', of: `d${day}` }))
    // The rest of a month is there as well, without its squares.
    const month = (date: string) => date.slice(0, 7), cells = weeks.flatMap((week, w) => Array.from({ length: line }, (_, day) => cellOf(shiftDay(week, day), { x: day * pitch, y: head + w * high, wide: pitch - 4, high: high - 4 }, [day, w]))).filter(({ key }) => month(key) >= month(first) && month(key) <= month(last)), months = month(first) !== month(last)
    // With its number and its hours in it a day needs room for both, and then the hours stand in one column.
    const roomOf = roomIn(look), hours = ({ value: own }: Cell) => (own ? valueText(data.fields[value] ?? ROWS, own, today) : ''), longest = isWritten && !small ? Math.max(...cells.map(cell => roomOf(hours(cell), look.small))) : 0, both = longest > 0 && pitch - 4 >= longest + roomOf('30', look.small) + 20
    const number = (key: string, room: number) => { const day = String(Number(key.slice(8))), full = shortText(field, key); return months && day === '1' && roomOf(full, look.small) <= room ? full : day }
    return draw(given, cells, { value, shown: [...others, ...dated] }, space, head + weeks.length * high, 0, words, 6, small ? undefined : cell => (both ? [{ text: number(cell.key, pitch - 24 - (hours(cell) ? longest : 0)), edge: 'left' }, { text: hours(cell), edge: 'right' }] : [{ text: number(cell.key, pitch - 12) }]))
  }
  // More weeks than can be told apart: the last ones, and a word brings back the others.
  const left = Math.ceil(roomIn(look)('Wed', look.small)) + 8, room = Math.floor((wide - left) / 7), shownWeeks = weeks.length > room && !all ? weeks.slice(-room) : weeks, pitch = (wide - left + 2) / shownWeeks.length, high = Math.min(22, Math.max(12, pitch))
  const cells = shownWeeks.flatMap((week, w) => Array.from({ length: line }, (_, day) => cellOf(shiftDay(week, day), { x: left + w * pitch, y: day * high, wide: Math.max(1, pitch - 2), high: high - 2 }, [w, day])))
  const ticks = spread(ticksOf({ name: '', kind: 'week' }, shownWeeks), at => left + (at + 0.5) * pitch - 1, 0, wide, look)
  const words: Word[] = [
    // Where the lines are as low as the letters every second name says it as well.
    ...Array.from({ length: line }, (_, day) => day).filter(day => high >= look.small + 3 || day % 2 === 0).map((day): Word => ({ key: `day ${day}`, text: weekdayName(day).slice(0, 3), x: 0, y: day * high + high / 2 - 1, look: 'small', of: `d${day}` })),
    ...ticks.map((tick): Word => ({ key: `under ${tick.at}`, text: tick.text, x: tick.x, y: line * high + 9, look: 'small' }))
  ]
  return { ...draw(given, cells, { value, shown: [...others, ...dated] }, space, line * high + LINE + 2, left, words, pitch < 9 ? 2 : 3), more: shownWeeks.length < weeks.length ? weeks.length : undefined }
}

type Under = { at: number; text: string; wide: number; x: number; /** The second of two lines. */ row?: number }
/** The words under columns of squares or dots, below this height: a time as far as there is room for it, and all of the names. twice: they need two lines. lost: so much of the names could not be written. */
export function wordsUnder(columns: Group[], field: Field, { pitch, middle, bottom, wide, look }: { pitch: number; middle: (at: number) => number; bottom: number; wide: number; look: Look }): { words: Word[]; twice: boolean; lost: number } {
  const roomOf = roomIn(look), plain: Under[] = isTime(field) ? spread(ticksOf(field, columns.map(({ cell }) => cell)), middle, 0, wide, look, false, field.kind === 'weekday' ? 4 : undefined) : names()
  /** Names that are longer than a square stand in two lines, one up and one down, so that each has the room of two squares, and more of it beside a short one. */
  function names(): Under[] {
    const rooms = columns.map(column => Math.ceil(roomOf(nameOf(column), look.small))), rows = rooms.some(room => room > pitch - 4) ? 2 : 1, all = columns.map((column, at): Under => ({ at, text: nameOf(column), wide: rooms[at], x: 0, row: at % rows }))
    return [0, 1].flatMap(row => {
      const own = all.filter(one => one.row === row), middles = settle(own.map(({ at, wide }) => ({ at: middle(at), long: wide + 6 })), -3, wide + 3, pitch)
      if (middles) return own.map((one, i) => ({ ...one, x: middles[i] - one.wide / 2 }))
      let end = -6
      return own.map(one => { const long = Math.min(one.wide, rows * pitch - 6), x = Math.max(end + 6, Math.min(wide - long, middle(one.at) - long / 2)); end = Math.min(wide, x + long); return { ...one, x, wide: end - x } })
    }).sort((a, b) => a.at - b.at)
  }
  return {
    twice: plain.some(({ row }) => row), lost: isTime(field) ? 0 : sumOf(plain.map(({ text, wide }) => Math.max(0, roomOf(text, look.small) - wide))),
    words: plain.map((word): Word => ({ key: `under ${word.at}`, text: word.text, x: word.x + word.wide / 2, y: bottom + 9 + (word.row ? 14 : 0), side: 'middle', look: 'small', name: !isTime(field), wide: isTime(field) ? undefined : word.wide + 1, color: columns[word.at].near ? INK : undefined, at: columns[word.at].key }))
  }
}
/** A time goes from left to right: a date before the days of the week, and these before names. */
export const turned = (fields: Field[], x: number, y: number) => (y >= 0 && (x < 0 || (isTime(fields[y]) && !isTime(fields[x])) || (fields[x]?.kind === 'weekday' && isDate(fields[y]))) ? [y, x] : [x, y])

export function cellsOf(given: Given, rows: number[], roles: { x: number; y: number; value: number; label: number }, space: Space): Plot {
  const { wide, look, small, all, among = rows } = space, roomOf = roomIn(look), { data, today, view } = given, { value, label } = roles, fields = data.fields, [x, y] = turned(fields, roles.x, roles.y)
  const kind = fields[x]?.kind, days = fields[y]?.kind === 'weekday' || y < 0
  if (days && (kind === 'day' || (kind === 'week' && y >= 0))) return { isTimed: true, ...calendarOf(given, rows, new Map(among.map(row => { const date = dateOf(data.rows[row][x]), day = kind === 'week' ? Number(data.rows[row][y]) : 0; return [row, date && Number.isFinite(day) ? shiftDay(date, day) : ''] })), value, [x, y].filter(at => at >= 0), label >= 0, space) }

  const adds = value < 0 || given.adds[value], groupsBy = (at: number, most: number, weekly = false): Group[] => {
    if (at < 0) return [{ key: '', cell: null, text: '', more: '', near: false, rest: 0, rows: among }]
    const groups = groupsOf(given, among, at, weekly), field: Field = weekly ? { ...fields[at], kind: 'week' } : fields[at]
    if (isTime(field)) return goingOn(given, groups, at, field)
    const sorted = view.sort === 'name' ? groups.sort((a, b) => byOrder(field, a.text, b.text)) : view.sort === 'least' ? groups.sort(bySize(given, value)).reverse() : view.sort || adds ? groups.sort(bySize(given, value)) : groups
    return adds && most ? joined(sorted, most) : sorted
  }
  const pitchOf = (count: number, left: number) => (wide - left + 2) / count, tooMany = kind === 'day' && adds && groupsBy(x, 0).length > wide / 7
  const columns = groupsBy(x, 12, tooMany), lines = groupsBy(y, view.top), field: Field = fields[x] ? (tooMany ? { ...fields[x], kind: 'week' } : fields[x]) : { name: '', kind: 'name' }
  // Names stand beside their squares, or above them when more of all the names can be read then.
  const size = small ? look.small : look.text, rooms = lines.slice(0, 13).map(line => roomOf(nameOf(line), size)), longest = Math.ceil(Math.max(0, ...rooms)), limit = Math.floor(wide * (small || wide < 200 ? 0.46 : 0.36))
  const placed = (isAbove: boolean) => {
    const left = isAbove || !longest ? 0 : Math.min(longest, limit) + GAP, pitch = pitchOf(columns.length, left), under = wordsUnder(columns, field, { pitch, middle: at => left + (at + 0.5) * pitch - 1, bottom: 0, wide, look })
    return { isAbove, left, pitch, under, lost: under.lost + sumOf(rooms.map(room => Math.max(0, room - (isAbove ? wide : limit)))) }
  }
  const beside = placed(false), above = beside.lost > 1 ? placed(true) : beside, { isAbove, left, pitch, under } = above.lost < beside.lost ? above : beside
  const nameHigh = isAbove ? size + 5 : 0, side = isAbove ? (small ? 17 : 20) : look.touch && !small ? 28 : 22, high = nameHigh + side + (isAbove ? 8 : 2), room = Math.floor(TALL / high), many = !all && lines.length > room + 1, shownLines = many ? lines.filter(({ near }, i) => i < room || near) : lines
  const nearX = columns.some(({ near }) => near), nearY = lines.some(({ near }) => near), columnOf = new Map(columns.flatMap(({ rows }, i) => rows.map(row => [row, i] as const)))
  const inside = new Set(rows), cells = shownLines.flatMap((line, l) => { const own = together(line.rows.filter(row => inside.has(row)), row => String(columnOf.get(row) ?? '')); return columns.map((column, c): Cell => {
    const mine = own.get(String(c)) ?? []
    return { key: `${column.key}\u0001${line.key}`, at: column.key, of: line.key, box: { x: left + c * pitch, y: l * high + nameHigh, wide: Math.max(1, pitch - 2), high: side }, rows: mine, value: mine.length ? amountIn(given, mine, value).value : adds && column.rows.length ? 0 : null, name: [nameOf(line), nameOf(column)].filter(Boolean).join(' · '), back: (nearX && !column.near) || (nearY && !line.near), place: [c, l], absent: !column.rows.length && !mine.length }
  }) })
  const bottom = shownLines.length * high - (isAbove ? 6 : 0), isAway = (one: Group, near: boolean) => near && !one.near
  const words: Word[] = [
    ...shownLines.flatMap((line, l): Word[] => (line.text ? [{ key: `name ${line.key}`, text: line.text, more: line.more || undefined, x: 0, y: isAbove ? l * high + size / 2 : (l + 0.5) * high - 1, wide: isAbove ? wide : left - GAP + 2, look: small ? 'small' : undefined, name: true, color: line.rest || isAway(line, nearY) ? QUIET : INK, of: line.key }] : [])),
    ...under.words.map(word => ({ ...word, y: word.y + bottom }))
  ]
  const written = label >= 0 && pitch - 6 >= Math.max(...cells.map(cell => roomOf(valueText(fields[value] ?? ROWS, cell.value ?? 0, today), look.small)))
  const plot = draw(given, cells, { value, shown: [x, y].filter(at => at >= 0) }, space, bottom + LINE + 2 + (under.twice ? 14 : 0), left, words, pitch < 9 ? 2 : 4, written ? cell => (cell.value ? [{ text: valueText(fields[value] ?? ROWS, cell.value, today) }] : []) : undefined)
  return { ...plot, isTimed: isTime(field), more: many ? lines.length : undefined }
}
