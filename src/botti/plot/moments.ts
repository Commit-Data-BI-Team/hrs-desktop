import { dayWords, rangeWords } from '../../allocationDates'
import { shiftDay } from '../../capForecast'
import { roomIn } from '../letters'
import { amountOf, byOrder, dateOf, isAmount, isDate, isTime, valueText } from '../values'
import { after, shortText, spread, ticksOf } from './axis'
import { ACCENT, amountIn, amountText, bySize, coloursOf, detailsOf, goingOn, groupsOf, INK, joined, kindsOf, REST, sumOf, together, type Given, type Group, type Kind } from './cast'
import { turned, wordsUnder } from './cells'
import { lineAround } from './clear'
import { dotOf, HAIR, TRACK } from './marks'
import { legendOf, nameOf, type Space } from './measure'
import { NOTHING, type Plot, type Shape, type Spot, type Word } from './plot'
import { TALL } from './rows'
import { circle, rounded, through } from './shapes'
import { daysOf, uprightsOf } from './upright'

// What happened when: a line for each name, and on it a dot for each day on which something happened, as large as its amount. Where only a few
// places are across, such as the days of the week, it is a grid of dots.

const LINE = 16, GAP = 12, QUIET = 'var(--tu-muted)'
/** Places that are narrower than this are a course of time with the names of its months below it, and no grid. */
const NARROW = 14
/** What happened in one place. r: how wide it is to either side, tall: how high. */
type Dot = { key: string; group: Group; column: number; kind?: Kind; rows: number[]; value: number | null; x: number; y: number; r: number; tall: number; turn: number }

/** size: -1 when every row counts as much as any other. label: an amount that is written once for each line. isStroke: strokes instead of dots, as long as their amounts. */
export function momentsOf(given: Given, rows: number[], roles: { x: number; y: number; size: number; color: number; label: number; isStroke: boolean }, space: Space): Plot {
  const { wide, look, small, all, reach, among = rows } = space, { data, today, view } = given, { fields } = data, { color, label, isStroke } = roles, roomOf = roomIn(look), [x, y] = turned(fields, roles.x, roles.y), across = fields[x], down = fields[y]
  const cellOf = (row: number, at: number) => data.rows[row][at] ?? null, isKnown = (row: number) => !isTime(across) || (cellOf(row, x) !== null && cellOf(row, x) !== ''), known = rows.filter(isKnown), every = among.filter(isKnown), mine = new Set(known)
  if (!known.length) return { ...NOTHING, empty: 'Nothing is known here.' }
  const size = every.some(row => amountOf(cellOf(row, roles.size)) !== null) ? roles.size : -1, adds = size < 0 || given.adds[size], larger = bySize(given, size)

  // ----- what is across, and which lines there are. A time goes on where nothing happened.
  const sorted = (groups: Group[]) => groups.sort(view.sort === 'name' ? (a, b) => a.text.localeCompare(b.text, undefined, { numeric: true }) : view.sort === 'least' ? (a, b) => larger(b, a) : larger)
  const columns = isTime(across) ? goingOn(given, groupsOf(given, every, x), x, across) : adds ? joined(sorted(groupsOf(given, every, x)), 12) : sorted(groupsOf(given, every, x)), columnOf = new Map(columns.flatMap(({ rows }, c) => rows.map(row => [row, c] as const)))
  // The days of the week are the same in all small charts.
  const found = down.kind === 'weekday' || down.kind === 'hour' ? goingOn(given, groupsOf(given, every, y), y, down).map(line => ({ ...line, rows: line.rows.filter(row => mine.has(row)) })) : isTime(down) ? groupsOf(given, known, y).sort((a, b) => byOrder(down, a.cell, b.cell)) : sorted(groupsOf(given, known, y))
  const some = isTime(down) || view.top <= 0 ? found : adds && view.sort !== 'least' ? joined(found, view.top) : found.filter(({ near }, i) => i < view.top || near)

  // ----- what happened, and how much of it
  const kinds = color === x || color === y ? [] : kindsOf(given, known, color, larger, among), kindOf = new Map(kinds.flatMap((kind, i) => kind.rows.map(row => [row, i] as const)))
  const events = some.flatMap(group => [...together(group.rows, row => `${columnOf.get(row)} ${kindOf.get(row) ?? ''}`)].map(([key, own]) => ({ key: `${group.key}\u0001${key}`, group, column: columnOf.get(own[0])!, kind: kinds[kindOf.get(own[0]) ?? -1] as Kind | undefined, rows: own, value: amountIn(given, own, size).value })))
  const places = [...together(events, ({ group, column }) => `${group.key}\u0001${column}`).values()].map(own => own.sort((a, b) => kinds.indexOf(a.kind!) - kinds.indexOf(b.kind!)))
  const amounts = events.flatMap(({ value }) => (value ? [Math.abs(value)] : [])), largest = Math.max(1e-9, ...reach?.[0] ?? amounts), isSized = size >= 0 || largest > 1, shareOf = (value: number) => Math.abs(value) / largest

  // ----- names stand beside the lines as long as enough is left for what is across, otherwise above them, whether all of them are shown or not
  const text = small ? look.small : look.text, longestOf = (names: Group[]) => Math.ceil(Math.max(...names.map(line => roomOf(nameOf(line), text)))), longestOwn = longestOf(some), longest = Math.max(longestOwn, ...reach?.[1] ?? []), broad = Math.max(longest, longestOf(found)), rest = wide - broad - GAP, isBeside = rest >= columns.length * 15 ? broad <= wide / 2 : broad <= wide * 0.42 && rest >= 160, left = isBeside ? longest + GAP : 0
  const isSummed = isAmount(fields[label]) && given.adds[label], sums = new Map(isSummed ? some.map(line => [line, valueText(fields[label], amountIn(given, line.rows, label).value, today)] as const) : []), sumRoom = Math.ceil(Math.max(0, ...[...sums.values()].map(sum => roomOf(sum, text)))), right = isBeside && sumRoom ? sumRoom + GAP : 0
  const pitch = (wide - left - right) / columns.length, isCourse = isTime(across) && pitch < NARROW
  // In a grid all that is in one place has room in it.
  const crowd = Math.max(...places.map(own => sumOf(own.map(({ value }) => 2 * Math.sqrt(isSized ? shareOf(value ?? 0) : 1))))), widest = isCourse ? (small ? 5 : 6.5) : Math.max(2, Math.min(small || !isBeside ? 7.5 : 10.5, pitch * 0.44, (pitch * 0.92) / crowd))
  const nameHigh = isBeside ? 0 : text + 6, high = isBeside ? (small ? (look.touch ? 28 : 22) : look.touch ? 34 : 27) : Math.round(nameHigh + 2 * widest + (small ? 9 : look.touch ? 17 : 13)), most = Math.max(3, Math.floor(TALL / high))
  // As many lines as there is room for: the largest ones, and what is near. Without a sort they come as they began.
  const kept = all || some.length <= most + 1 ? null : new Set([...some.filter(({ near }) => near), ...some.filter(({ near }) => !near)].slice(0, most)), lines = some.filter(line => !kept || kept.has(line)), began = new Map(lines.map(line => [line, Math.min(...line.rows.map(row => columnOf.get(row)!))]))
  if (isDate(across) && !isTime(down) && !view.sort) lines.sort((a, b) => Number(!!a.rest) - Number(!!b.rest) || began.get(a)! - began.get(b)!)

  // ----- where everything is. Half of the first dot and half of the last one are beyond their days.
  const from = left + (isCourse ? (isBeside ? 2 : widest + 1) : 0), unit = (wide - right - (isCourse ? widest + 1 : 0) - from) / columns.length, placeOf = (c: number) => from + (c + 0.5) * unit, lineOf = new Map(lines.map((line, l) => [line, l]))
  const cells = columns.map(({ cell }) => cell), uprights = uprightsOf(isDate(across) ? daysOf(given, across, cells, at => from + at * unit) : [], space), { head } = uprights, topOf = (l: number) => head + l * high, middleOf = (l: number) => Math.floor(topOf(l) + (isBeside ? high / 2 : nameHigh + widest + 3)) + 0.5, bottom = head + lines.length * high
  const radiusOf = (value: number | null) => (value === null ? 3 : isSized ? Math.max(2, widest * Math.sqrt(shareOf(value))) : Math.min(widest, 4)), reachOf = (value: number | null) => (isSized && value !== null ? 2 + (Math.min(11, high / 2 - 2) - 2) * shareOf(value) : 6)
  // Several colours in one place stand beside each other. A place that is no more than a day wide has them above each other.
  const isUpright = isCourse && !isStroke, dots = places.filter(([{ group }]) => lineOf.has(group)).flatMap(own => {
    const longOf = ({ value }: { value: number | null }) => (isStroke ? 4 : 2 * radiusOf(value)), long = sumOf(own.map(longOf)), room = isStroke && isCourse ? long : isUpright ? (isBeside ? high - 4 : 2 * widest + 6) : unit - 2, tight = Math.min(1, room / long)
    let at = -(long * tight) / 2
    return own.map((event, turn): Dot => {
      const half = (longOf(event) * tight) / 2, aside = at + half, r = isStroke ? 1 : radiusOf(event.value)
      at += 2 * half
      return { ...event, turn, r, tall: isStroke ? reachOf(event.value) : r, x: placeOf(event.column) + (isUpright ? 0 : aside), y: middleOf(lineOf.get(event.group)!) + (isUpright ? aside : 0) }
    })
  })
  // In a grid it is seen as well where there is nothing.
  const taken = new Set(places.map(([{ group, column }]) => `${group.key}\u0001${column}`)), nothing = isCourse || !adds ? [] : lines.flatMap((group, l) => columns.flatMap(({ rows }, column): Dot[] => (rows.length && !taken.has(`${group.key}\u0001${column}`) ? [{ key: `${group.key}\u0001${column} none`, group, column, rows: [], value: 0, x: placeOf(column), y: middleOf(l), r: 1.5, tall: 1.5, turn: 0 }] : [])))

  // ----- colours. What is near can be a name, a colour or a day. When more than one of them is, only what is all of it is strong, as long as there is any.
  const ownColours = (at: number, groups: Group[]) => { const order = isTime(fields[at]) ? groups : [...groups].sort(larger); return new Map(coloursOf(given, at, order, true).map((colour, i) => [order[i].key, colour])) }
  const lineColours = color === y ? ownColours(y, some) : null, columnColours = color === x && !isTime(across) ? ownColours(x, columns) : null
  const isLine = lines.some(({ near }) => near), tests = [...(isLine ? [({ group }: Dot) => group.near] : []), ...(kinds.some(({ near }) => near) ? [({ kind }: Dot) => !!kind?.near] : []), ...(columns.some(({ near }) => near) ? [({ column }: Dot) => columns[column].near] : [])]
  const isAll = dots.some(dot => tests.every(test => test(dot))), isAway = (dot: Dot) => tests.length > 0 && !(isAll ? tests.every(test => test(dot)) : tests.some(test => test(dot)))
  const colourOf = (dot: Dot) => { const own = lineColours?.get(dot.group.key) ?? columnColours?.get(columns[dot.column].key) ?? dot.kind?.color ?? (dot.group.rest ? REST : ACCENT); return own === ACCENT && !kinds.length && (isAway(dot) || (dot.value ?? 0) < 0) ? REST : own }
  const strokeOf = (x: number, y: number, tall: number) => through([[x, y - tall], [x, y + tall]])
  const markOf = (dot: Dot): Shape[] => {
    const { key, group, kind, value, x, y, r, tall } = dot, colour = colourOf(dot), whose = { key, at: group.key, of: kind?.key ?? '', back: isAway(dot) && colour !== REST }
    if (isStroke) return [{ ...whose, d: strokeOf(x, y, tall), stroke: value === null ? QUIET : colour, wide: 2 }]
    return value === null ? [{ ...whose, d: circle(x, y, r), fill: 'none', stroke: QUIET, wide: 1 }] : dotOf({ ...whose, fill: colour }, x, y, r)
  }
  const shapes: Shape[] = [
    // From the first to the last of them, so that the eye stays in its line.
    ...(isCourse ? lines.flatMap((line, l): Shape[] => { const own = line.rows.map(row => columnOf.get(row)!), first = Math.min(...own), last = Math.max(...own); return last > first ? [{ key: `thread ${l}`, d: through([[placeOf(first), middleOf(l)], [placeOf(last), middleOf(l)]]), stroke: TRACK, wide: 1, at: line.key }] : [] }) : []),
    ...nothing.map(({ key, group, x, y, r }): Shape => ({ key, d: circle(x, y, r), fill: TRACK, at: group.key })),
    // The large ones lie below, so that none hides another.
    ...[...dots].sort((a, b) => b.r - a.r).flatMap(markOf)
  ]

  // ----- the words
  const words: Word[] = lines.flatMap((line, l): Word[] => {
    const ink = line.rest || (isLine && !line.near) ? QUIET : INK, height = isBeside ? topOf(l) + high / 2 : topOf(l) + 3 + text / 2, sum = sums.get(line) ?? '', whose = { at: line.key, look: small ? 'small' as const : undefined, color: ink }
    return [{ key: `name ${line.key}`, text: line.text, more: line.more || undefined, x: 0, y: height, wide: isBeside ? longest + 2 : wide - (sum ? sumRoom + GAP : 0), name: true, ...whose }, ...(sum ? [{ key: `sum ${line.key}`, text: sum, x: wide, y: height, side: 'end' as const, ...whose }] : [])]
  })
  words.push(...uprights.words)
  const rules: Shape[] = []
  let end = bottom
  if (isCourse) {
    const near = columns.flatMap(({ near, cell }, at) => (near ? [{ at, text: shortText(across, cell) }] : [])), strong = near.length <= 3 ? spread([near], placeOf, 0, wide, look) : [], ticks = spread(ticksOf(across, cells), at => from + at * unit, 0, wide, look, true)
    rules.push(...ticks.map(({ at }): Shape => { const line = Math.round(from + at * unit) + 0.5; return { key: `tick ${at}`, d: lineAround(words, look, [line, head], [line, bottom + 2]), stroke: HAIR, wide: 1 } }))
    words.push(...ticks.filter(tick => !strong.some(one => tick.x < one.x + one.wide + 11 && one.x < tick.x + tick.wide + 11)).map((tick): Word => ({ key: `under ${tick.at}`, text: tick.text, x: tick.x, y: bottom + 5 + LINE / 2, look: 'small' })), ...strong.map((one): Word => ({ key: `near ${one.at}`, text: one.text, x: one.x, y: bottom + 5 + LINE / 2, look: 'small', color: INK })))
    end += 5 + LINE
  } else {
    const under = wordsUnder(columns, across, { pitch: unit, middle: placeOf, bottom, wide, look })
    words.push(...under.words)
    end += LINE + 2 + (under.twice ? 14 : 0)
  }
  // How large is how much: the smallest and the largest of them.
  const values = dots.flatMap(({ value }) => (value ? [Math.abs(value)] : [])), least = Math.min(largest, ...values), greatest = Math.max(least, ...values), tallOf = isStroke ? reachOf : radiusOf
  if (size >= 0 && !small && tallOf(greatest) > tallOf(least) * 1.4) {
    const tall = Math.max(LINE / 2, tallOf(greatest)), y = Math.round(end + 5 + tall), sizes = [least, greatest].map(value => { const r = isStroke ? 1 : radiusOf(value), said = valueText(fields[size], value, today); return { key: `size ${value}`, value, r, said, long: 2 * r + 5 + Math.ceil(roomOf(said, look.small)) } }), long = sizes[0].long + 14 + sizes[1].long
    let at = from + long <= wide ? from : 0
    for (const { key, value, r, said, long } of sizes) {
      shapes.push(...(isStroke ? [{ key, d: strokeOf(at + r, y, reachOf(value)), stroke: REST, wide: 2 }] : dotOf({ key, fill: REST }, at + r, y, r)))
      words.push({ key, text: said, x: at + 2 * r + 5, y, look: 'small' })
      at += long + 14
    }
    end = y + tall
  }

  // ----- what a pointer finds: the nearest dot in its line, and at its name all of the line
  const nameEnd = left - GAP / 2, isName = (px: number, py: number, l: number) => (isBeside ? px < nameEnd : py < topOf(l) + nameHigh), spots = lines.flatMap((line, l): Spot[] => {
    const hit = { x: -8, y: topOf(l), wide: wide + 16, high }, under = rounded(hit, 6), name = nameOf(line), filled = dots.filter(({ group }) => group === line), own = [...filled, ...(size < 0 ? [] : nothing.filter(({ group }) => group === line))].sort((a, b) => a.column - b.column || a.turn - b.turn), sum = size >= 0 && adds ? valueText(fields[size], amountIn(given, line.rows, size).value, today) : ''
    const days = isDate(across) ? filled.map(({ column }) => dateOf(columns[column].cell)).sort() : [], last = days.length ? shiftDay(after(days[days.length - 1], across.kind), -1) : ''
    const parts = kinds.flatMap(kind => { const mine = line.rows.filter(row => kinds[kindOf.get(row)!] === kind); return mine.length ? [{ key: kind.key, color: kind.color, text: nameOf(kind), value: adds && size >= 0 ? valueText(fields[size], amountIn(given, mine, size).value, today) : '' }] : [] })
    const whole: Spot = {
      key: `line ${line.key}`, at: line.key, of: '', rows: line.rows, title: name, said: [name, sum].filter(Boolean).join(': '), part: '', place: [0, l], box: { x: 0, y: isBeside ? topOf(l) + high / 2 - 9 : topOf(l), wide: isBeside ? nameEnd : Math.min(wide, longest), high: 18 }, hit, under,
      tip: { value: sum, name, parts, more: [...(last ? [[across.name, days[0] === last ? dayWords(last, today) : rangeWords(days[0], last, today)] as [string, string]] : []), ...detailsOf(given, line.rows, [x, y, size, color], 3)] }, far: (px, py) => (isName(px, py, l) ? 0 : Infinity)
    }
    return [whole, ...own.map((dot, i): Spot => {
      const { key, column, kind, rows, value, x: cx, y: cy, r, tall, turn } = dot, place = [name, nameOf(columns[column])].join(' · '), said = size >= 0 || isSized ? (rows.length && size >= 0 ? amountText(fields[size], amountIn(given, rows, size), today) : valueText(fields[size] ?? { name: '', kind: 'count' }, value, today)) : ''
      const ring: Shape = { key: 'ring', d: isStroke && rows.length ? rounded({ x: cx - 3, y: cy - tall - 2, wide: 6, high: 2 * tall + 4 }, 3) : circle(cx, cy, r + 1.5), stroke: INK, wide: 1.5 }
      return {
        key, at: line.key, of: kind?.key ?? '', rows, title: [kind && nameOf(kind), place].filter(Boolean).join(' · '), said: [place, kind && nameOf(kind), said].filter(Boolean).join(', '), part: '', place: [isCourse ? i + 1 : column + 1 + turn / 10, l], box: { x: cx - r, y: cy - tall, wide: 2 * r, high: 2 * tall }, hit, under, over: [...(rows.length ? markOf(dot).map((shape, i) => ({ ...shape, key: `dot ${i}`, back: false })) : []), ring],
        tip: { value: said, name: place, parts: kind ? [{ key: kind.key, color: kind.color, text: nameOf(kind), value: '' }] : [], more: detailsOf(given, rows, [x, y, size, color], 3) }, far: (px, py) => (isName(px, py, l) ? Infinity : Math.hypot(px - cx, py - cy) <= r ? r / 1000 : 0.5 + Math.abs(px - cx) + Math.abs(py - cy) / 100)
      }
    })]
  })
  const marked = uprights.shapesTo(bottom)
  return {
    isTimed: isTime(across), high: end, rules, words, spots, more: lines.length < found.length ? found.length : undefined, reach: [amounts, [longestOwn]], keys: [...legendOf(kinds.map(kind => ({ ...kind, isTime: isTime(fields[color]) }))), ...uprights.keys],
    sheets: [...(marked.length ? [{ key: 'days', how: 'fade' as const, from: [0, 0] as [number, number], shapes: marked }] : []), { key: 'dots', how: 'fade', from: [0, 0], shapes }]
  }
}
