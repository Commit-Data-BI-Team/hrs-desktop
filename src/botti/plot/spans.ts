import { dayWords, rangeWords } from '../../allocationDates'
import { roomIn } from '../letters'
import type { Cell, Field } from '../page'
import { amountFrom, amountOf, dateOf, isDate, isTime, timeText, UNKNOWN, valueText } from '../values'
import { after, dayText, spread, ticksOf } from './axis'
import { ACCENT, bySize, coloursOf, detailsOf, groupsOf, INK, kindsOf, REST, sumOf, type Given, type Group } from './cast'
import { lineAround } from './clear'
import { HAIR } from './marks'
import { legendOf, nameOf, type Space } from './measure'
import { NOTHING, type Plot, type Shape, type Spot, type Word } from './plot'
import { TALL } from './rows'
import { rounded, type Box } from './shapes'
import { daysOf, uprightsOf } from './upright'

// From here to there: when things ran, or the hours of each day. Whatever overlaps in one line gets a lane of its own.

const LINE = 16, GAP = 12, DAY = 864e5, QUIET = 'var(--tu-muted)'
const dayNumber = (date: string) => Math.round(Date.parse(date) / DAY), dateAt = (day: number) => new Date(day * DAY).toISOString().slice(0, 10)
type Span = { row: number; from: number; to: number; open: boolean; lane: number }

/** What begins and ends at the same moment has its place as well, so that nothing lies on it. */
const LEAST = 0.01
/** Lanes, so that nothing lies on anything else: each one takes the first that is free. */
export function lanesOf<T extends { from: number; to: number }>(spans: T[]): (T & { lane: number })[] {
  const ends: number[] = []
  return [...spans].sort((a, b) => a.from - b.from || b.to - a.to).map(span => { let lane = ends.findIndex(end => end <= span.from); if (lane < 0) lane = ends.length; ends[lane] = Math.max(span.to, span.from + LEAST); return { ...span, lane } })
}

export function spansOf(given: Given, rows: number[], roles: { from: number; to: number; name: number; color: number; label: number; size: number }, { wide, look, small, all, reach, among }: Space): Plot {
  const space = { wide, look, small }, roomOf = roomIn(look), { data, today, view, isNear } = given, { from: start, to: stop, name, color, label, size } = roles, field = data.fields[start], dated = isDate(field), cell = (row: number, at: number): Cell => data.rows[row][at] ?? null
  const place = (value: Cell, kind: Field['kind'], end: boolean) => { if (!dated) return amountOf(value); const date = dateOf(value); return date ? dayNumber(end ? after(date, kind) : date) : null }
  const now = dayNumber(today) + 1, latest = Math.max(...rows.map(row => place(cell(row, stop), data.fields[stop]?.kind ?? field.kind, true) ?? -Infinity), dated ? -Infinity : 0)
  const spans = rows.flatMap((row): Omit<Span, 'lane'>[] => {
    const from = place(cell(row, start), field.kind, false), end = place(cell(row, stop), data.fields[stop]?.kind ?? field.kind, true)
    if (from === null) return []
    // What has no end goes on until today. A shift that ends after midnight ends on the next day.
    const open = end === null, to = open ? Math.max(dated ? now : from, latest) : !dated && end < from ? end + 1440 : end
    return [{ row, from, to: Math.max(to, from), open }]
  })
  if (!spans.length) return { ...NOTHING, empty: 'Nothing is known here.' }
  const byRow = new Map(spans.map(span => [span.row, span])), first = (group: Group) => Math.min(...group.rows.map(row => byRow.get(row)?.from ?? Infinity)), nameField = data.fields[name], timed = isTime(nameField)
  const known = [...byRow.keys()], groups: Group[] = name < 0 ? [{ key: '', cell: null, text: '', more: '', near: false, rest: 0, rows: known }] : groupsOf(given, known, name)
  if (timed) groups.sort((a, b) => (String(a.cell) < String(b.cell) ? -1 : 1))
  else if (view.sort === 'most' || view.sort === 'least') groups.sort((a, b) => (view.sort === 'most' ? 1 : -1) * (size >= 0 ? bySize(given, size)(a, b) : sumOf(b.rows.map(row => byRow.get(row)!.to - byRow.get(row)!.from)) - sumOf(a.rows.map(row => byRow.get(row)!.to - byRow.get(row)!.from))))
  else if (view.sort === 'name') groups.sort((a, b) => a.text.localeCompare(b.text, undefined, { numeric: true }))
  else groups.sort((a, b) => first(a) - first(b))

  // ----- colours: of the field that is asked for, or one for all
  const kinds = color === name ? [] : kindsOf(given, known, color, (a, b) => b.rows.length - a.rows.length, among), kindOf = new Map(kinds.flatMap(kind => kind.rows.map(row => [row, kind] as const))), byCount = [...groups].sort((a, b) => b.rows.length - a.rows.length)
  // A time gets stronger from its first to its last line, among names the one with the most comes first.
  const inOrder = timed ? groups : byCount, lineColours = color >= 0 && color === name ? new Map(coloursOf(given, name, inOrder, true).map((colour, i) => [inOrder[i].key, colour])) : null
  const nearGroup = groups.some(({ near }) => near), nearColour = kinds.some(({ near }) => near), nearTime = !nearGroup && !nearColour && known.some(row => isNear(start, cell(row, start)) || isNear(stop, cell(row, stop)))
  const isBack = (group: Group, row: number) => (nearGroup && !group.near) || (nearColour && !kindOf.get(row)?.near) || (nearTime && !isNear(start, cell(row, start)) && !isNear(stop, cell(row, stop)))

  // One colour for all: then the one that matters keeps it.
  const isPlain = !kinds.length && !lineColours

  // ----- the lines, with their lanes
  // A day in half a card is only "Sun 13": above its bar it would be crossed by the lines of the hours.
  if (nameField?.kind === 'day' && wide < 260) groups.forEach(group => { group.text = dayText(group.cell) })
  const text = small ? look.small : look.text, nameRoom = (group: Group) => roomOf(group.text, text) + (group.more ? roomOf(` · ${group.more}`, text) : 0), longestOwn = Math.ceil(Math.max(0, ...groups.map(nameRoom))), longest = Math.max(longestOwn, ...reach?.[1] ?? []), beside = longest <= wide * 0.36, left = beside && longest ? longest + GAP : 0
  const laneOf = new Map(groups.map(group => [group, lanesOf(group.rows.map(row => byRow.get(row)!))])), thick = 10, step = 13, over = beside || !longest ? 0 : text + 6, highOf = (group: Group) => over + (Math.max(...laneOf.get(group)!.map(({ lane }) => lane)) + 1) * step - 3 + (beside || !longest ? (look.touch ? 22 : 16) : 14)
  // What is written about each of them stands in one column at the end, when every line has only one.
  const texts = new Map(label >= 0 && label !== name ? known.map(row => [row, valueText(data.fields[label], cell(row, label), today)] as const) : []), lined = texts.size > 0 && groups.every(({ rows }) => rows.length === 1), textRoom = lined ? Math.ceil(Math.max(...[...texts.values()].map(text => roomOf(text, look.text)))) : 0, isColumn = lined && textRoom < wide * 0.22, right = isColumn ? textRoom + GAP : 0
  // What is near is there in any case, then the largest of them, as many as are asked for and as there is room for.
  const inTurn = timed || view.sort ? groups : [...groups].sort(bySize(given, size)), near = inTurn.filter(({ near }) => near), wanted = [...near, ...inTurn.filter(({ near }) => !near)].slice(0, view.top > 0 && !timed ? Math.max(view.top, near.length) : undefined), kept = new Set<Group>()
  let tall = 0
  for (const group of wanted) { if (!all && kept.size > 2 && tall + highOf(group) > TALL && wanted.length - kept.size > 1) break; kept.add(group); tall += highOf(group) }
  const lines = groups.filter(group => kept.has(group)), laned = lines.map(group => laneOf.get(group)!), tops = lines.map((_, g) => lines.slice(0, g).reduce((sum, group) => sum + highOf(group), 0)), bottom = tall

  // ----- the time
  const own = spans.flatMap(({ from, to }) => [from, to]), ends = reach?.[0] ?? own, low = Math.min(...ends), high = Math.max(...ends), pad = dated ? 0 : 60, from = dated ? low : Math.floor(low / pad) * pad, to = dated ? Math.max(high, from + 1) : Math.max(Math.ceil(high / pad) * pad, from + pad), unit = (wide - left - right) / (to - from), x = (value: number) => left + (value - from) * unit
  const count = Math.min(800, dated ? to - from : Math.round((to - from) / 60) + 1), cells: Cell[] = Array.from({ length: count }, (_, i) => (dated ? dateAt(from + i) : from + i * 60)), ticks = spread(dated ? ticksOf({ name: '', kind: 'day' }, cells) : [1, 2, 3, 4, 6].map(step => cells.flatMap((value, at) => (Number(value) / 60 % step === 0 ? [{ at, text: timeText(Number(value)) }] : []))), at => (dated ? x(from + at) : x(from + at * 60)), 0, wide - right, look, dated)
  const lineOf = (at: number) => Math.round(dated ? x(from + at) : x(from + at * 60)) + 0.5
  const uprights = uprightsOf(dated ? daysOf(given, { name: '', kind: 'day' }, cells, at => x(from + at), spans.some(({ open }) => open)) : view.lines.flatMap(({ at, text }, i) => { const value = amountFrom(field, at); return value !== null && value >= from && value <= to ? [{ key: `ref ${i}`, text: text || timeText(value), x: x(value) }] : [] }), space), { head } = uprights

  const boxOf = ({ from, to, lane }: Span, g: number): Box => ({ x: x(from), y: head + tops[g] + over + (beside || !longest ? (look.touch ? 11 : 8) : 5) + lane * step, wide: Math.max(3, (to - from) * unit - (to - from ? 1.5 : 0)), high: thick })
  const shapes: Shape[] = [], words: Word[] = [], spots: Spot[] = []
  lines.forEach((group, g) => {
    const top = head + tops[g], quiet = nearGroup && !group.near
    if (longest) words.push({ key: `name ${group.key}`, text: group.text, more: group.more || undefined, x: 0, y: beside ? top + highOf(group) / 2 : top + 5 + text / 2, wide: beside ? longest + 2 : wide - right, look: small ? 'small' : undefined, name: true, color: quiet ? QUIET : INK, at: group.key })
    laned[g].forEach(span => {
      const { row } = span, box = boxOf(span, g), mine = kindOf.get(row), colour = lineColours?.get(group.key) ?? mine?.color ?? ACCENT, key = `${group.key} ${row}`, back = isBack(group, row), whose = { at: group.key, of: mine?.key ?? '' }
      const days = dated ? [dateAt(span.from), dateAt(span.to - 1)] : [], until = dated ? (span.open ? rangeWords(days[0], null, today) : days[0] === days[1] ? dayWords(days[0], today) : rangeWords(days[0], days[1], today)) : `${valueText(field, cell(row, start), today)}–${valueText(data.fields[stop] ?? field, cell(row, stop), today)}`
      shapes.push({ key, ...whose, back: back && !isPlain, d: rounded(box, 3), fill: back && isPlain ? REST : colour })
      const written = texts.get(row) ?? '', room = roomOf(written, look.small), next = laned[g].filter(other => other.lane === span.lane && other.from > span.from).map(({ from }) => x(from))
      if (isColumn) words.push({ key: `label ${key}`, text: written, x: wide, y: beside || !longest ? top + highOf(group) / 2 : top + 5 + text / 2, side: 'end', look: small ? 'small' : undefined, color: written === UNKNOWN || back ? QUIET : INK, ...whose })
      else if (written && box.x + box.wide + 6 + room < Math.min(wide, ...next)) words.push({ key: `label ${key}`, text: written, x: box.x + box.wide + 6, y: box.y + thick / 2, look: 'small', name: true, back, ...whose })
      const title = [mine && nameOf(mine), nameOf(group) || undefined, name < 0 ? until : undefined].filter(Boolean).join(' · ')
      spots.push({
        key, ...whose, rows: [row], title: title || until, said: [nameOf(group), until, mine && nameOf(mine)].filter(Boolean).join(', '), part: '', box, hit: { x: -8, y: top, wide: wide + 16, high: highOf(group) }, place: [laned[g].filter(other => other.from < span.from || (other.from === span.from && other.lane < span.lane)).length, g],
        tip: { value: until, name: nameOf(group), parts: mine ? [{ key: mine.key, color: colour, text: nameOf(mine), value: '' }] : [], more: detailsOf(given, [row], [start, stop, name, color], 3) },
        under: rounded({ x: -8, y: top, wide: wide + 16, high: highOf(group) }, 6), over: [{ key: 'ring', d: rounded({ x: box.x - 1, y: box.y - 1, wide: box.wide + 2, high: box.high + 2 }, 4), stroke: INK, wide: 1.5 }]
      })
    })
  })
  words.push(...uprights.words)
  const end = head + bottom, days = uprights.shapesTo(end), rules: Shape[] = ticks.map(({ at }) => ({ key: `tick ${at}`, d: lineAround(words, look, [lineOf(at), head], [lineOf(at), end + 2]), stroke: HAIR, wide: 1 }))
  words.push(...ticks.map((tick): Word => ({ key: `under ${tick.at}`, text: tick.text, x: tick.x, y: end + 5 + LINE / 2, look: 'small' })))
  return {
    isTimed: true, high: end + 5 + LINE, rules, words, spots, more: lines.length < groups.length ? groups.length : undefined,
    reach: [own, [longestOwn]], keys: [
      ...legendOf(kinds.map(kind => ({ ...kind, isTime: isTime(data.fields[color]) }))), ...uprights.keys
    ],
    sheets: [{ key: 'spans', how: 'along', from: [left, 0], shapes }, ...(days.length ? [{ key: 'days', how: 'fade' as const, from: [0, 0] as [number, number], shapes: days }] : [])]
  }
}
