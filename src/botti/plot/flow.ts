import { shareText } from '../../monthModel'
import { roomIn } from '../letters'
import { byOrder, isTime, valueText } from '../values'
import { amountIn, bySize, coloursOf, COLOURS, detailsOf, greyOf, groupsOf, INK, joined, sumOf, together, type Given, type Group } from './cast'
import { nameOf, type Space } from './measure'
import { NOTHING, type Plot, type Shape, type Spot, type Word } from './plot'
import { band, rounded } from './shapes'

// From the names on one side to those on the other, as wide as what goes there.

const BAR = 5, APART = 10, TEXT = 12
type Side = { group: Group; value: number; y: number; high: number; color: string }

export function flowOf(given: Given, rows: number[], { from, to, size, color }: { from: number; to: number; size: number; color: number }, { wide, look, small }: Space): Plot {
  const roomOf = roomIn(look), { data, today } = given, field = data.fields[size] ?? { name: 'Rows', kind: 'count' as const }, valueOf = (rows: number[]) => Math.max(0, amountIn(given, rows, size).value ?? 0)
  const sideOf = (at: number) => { const groups = groupsOf(given, rows, at), field = data.fields[at]; return isTime(field) ? groups.filter(group => valueOf(group.rows) > 0).sort((a, b) => byOrder(field, a.cell, b.cell)) : joined((given.view.sort === 'name' ? groups.sort((a, b) => a.text.localeCompare(b.text)) : groups.sort(bySize(given, size))).filter(group => valueOf(group.rows) > 0), COLOURS + 1, at === from || at === color ? greyOf(given, at) : undefined) }
  const starts = sideOf(from), ends = sideOf(to), whole = sumOf(starts.map(({ rows }) => valueOf(rows)))
  if (!whole) return { ...NOTHING, empty: rows.length ? 'Everything here is zero.' : 'Nothing is known here.' }

  // A name needs the height of its letters also where little goes through it.
  const most = Math.max(starts.length, ends.length), high = small ? Math.min(200, Math.max(116, most * 24)) : Math.min(320, Math.max(150, most * 42)), letters = (small ? look.small : look.text) + 2
  // So many pixels for each of them that every name has the height of its letters beside the large ones.
  let unit = Math.min(...[starts, ends].map(side => (high - APART * (side.length - 1)) / whole))
  while (unit * whole > 1 && [starts, ends].some(side => sumOf(side.map(({ rows }) => Math.max(valueOf(rows) * unit, letters))) > high)) unit *= 0.97
  const colours = coloursOf(given, from, starts), endColours = coloursOf(given, to, ends), byEnd = color === to
  const stand = (groups: Group[], paints: string[]): Side[] => {
    const own = groups.map((group, i) => ({ group, value: valueOf(group.rows), color: paints[i], high: Math.max(1.5, valueOf(group.rows) * unit), y: 0 })), rooms = own.map(({ high }) => Math.max(high, letters)), free = high - sumOf(rooms), gap = groups.length > 1 ? Math.max(0, free / (groups.length - 1)) : 0, squeeze = free < 0 ? high / sumOf(rooms) : 1
    let y = groups.length === 1 ? free / 2 : 0
    return own.map((one, i) => { const at = y + (rooms[i] * squeeze - one.high) / 2; y += rooms[i] * squeeze + gap; return { ...one, y: at } })
  }
  const left = stand(starts, colours), right = stand(ends, byEnd ? endColours : ends.map(() => 'var(--tu-muted)'))
  const nearStart = starts.some(({ near }) => near), nearEnd = ends.some(({ near }) => near), endOf = new Map(ends.flatMap(({ rows }, i) => rows.map(row => [row, i] as const)))
  const isBack = (start: Group | null, end: Group | null) => (nearStart && !!start && !start.near) || (nearEnd && !!end && !end.near)

  // ----- the bands: at the left in the order of the right side, and the other way round, so that they cross as little as they can
  const reached = right.map(() => 0), bands = left.flatMap((start, i) => { let done = 0; return [...together(start.group.rows, row => String(endOf.get(row) ?? ''))].filter(([key]) => key).map(([key, own]) => ({ i, j: Number(key), rows: own, value: valueOf(own) })).filter(({ value }) => value > 0).sort((a, b) => a.j - b.j).map(one => { const thick = Math.max(0.75, (one.value / start.value) * start.high), top = start.y + done; done += thick; return { ...one, thick, top, end: 0 } }) })
  for (const one of bands) { one.end = right[one.j].y + reached[one.j]; reached[one.j] += one.thick }
  const shapes = bands.map(({ i, j, thick, top, end }): Shape => ({ key: `${i} ${starts[i].key}\u0001${ends[j].key}`, at: starts[i].key, of: ends[j].key, back: isBack(starts[i], ends[j]), d: band(BAR + 1, top, wide - BAR - 1, end, thick), fill: `color-mix(in srgb, ${byEnd ? right[j].color : left[i].color} 40%, transparent)` }))
  const bar = ({ y, high }: Side, x: number) => ({ x, y, wide: BAR, high })
  const bars: Shape[] = [...left.map((side): Shape => ({ key: `start ${side.group.key}`, at: side.group.key, d: rounded(bar(side, 0), 2), fill: side.color, back: nearStart && !side.group.near })), ...right.map((side): Shape => ({ key: `end ${side.group.key}`, of: side.group.key, d: rounded(bar(side, wide - BAR), 2), fill: side.color, back: nearEnd && !side.group.near }))]

  // ----- the names stand on the bands, each at its own side. A long one has more than half of the width where the one across from it is short, and a value stands behind its name where both sides have room for it.
  const size0 = small ? look.small : look.text, between = wide - 2 * (TEXT + 10), total = Math.max(...[...left, ...right].map(({ y, high }) => y + high))
  const [startLabels, endLabels] = [left, right].map(sides => sides.map(({ group, value, y, high }) => {
    const text = valueText(field, value, today), isTall = high >= 34 && !small, name = Math.ceil(roomOf(nameOf(group), size0))
    return { text, isTall, y: Math.min(Math.max(y + high / 2, 6), total - 3), name, long: isTall ? Math.max(name, Math.ceil(roomOf(text, look.small))) : name, hasValue: false, room: 0 }
  }))
  type Label = (typeof startLabels)[number]
  const across = ({ y, isTall }: Label, others: Label[]) => Math.max(0, ...others.filter(other => Math.abs(other.y - y) < (isTall ? 16 : 9) + (other.isTall ? 16 : 9)).map(({ long }) => long))
  const both = [[left, startLabels, endLabels], [right, endLabels, startLabels]] as const
  for (const [sides, own, others] of both) own.forEach((label, i) => { const long = Math.ceil(roomOf(`${nameOf(sides[i].group)} ${label.text}`, size0)) + 6; if (!small && !label.isTall && long + across(label, others) <= between) { label.hasValue = true; label.long = long } })
  for (const [, own, others] of both) for (const label of own) label.room = Math.max(between / 2, between - across(label, others))
  const names = (sides: Side[], labels: Label[], isStart: boolean) => sides.flatMap(({ group }, i): Word[] => {
    const { text, isTall, y, hasValue, room } = labels[i], x = isStart ? TEXT : wide - TEXT, side = isStart ? undefined : 'end' as const, whose = isStart ? { at: group.key } : { of: group.key }, back = isStart ? nearStart && !group.near : nearEnd && !group.near
    return [
      { key: `${isStart} ${group.key}`, text: nameOf(group), x, y: isTall ? y - 7 : y, wide: room, side, look: small ? 'small' : undefined, name: true, color: back ? 'var(--tu-muted)' : INK, ...whose, more: hasValue ? text : undefined },
      ...(isTall ? [{ key: `${isStart} value ${group.key}`, text, x, y: y + 8, side, look: 'small' as const, color: `color-mix(in srgb, ${INK} 72%, transparent)`, back, ...whose }] : [])
    ]
  })
  const sideSpot = ({ group, value, y, high }: Side, i: number, isStart: boolean): Spot => {
    const label = (isStart ? startLabels : endLabels)[i], { text } = label, room = Math.min(label.room, label.name + 6), box = { x: isStart ? 0 : wide - BAR - TEXT - room, y: Math.min(y, y + high / 2 - 9), wide: BAR + TEXT + room, high: Math.max(high, 18) }
    return { key: `${isStart ? 'start' : 'end'} ${group.key}`, at: isStart ? group.key : '', of: isStart ? '' : group.key, rows: group.rows, title: nameOf(group), said: [nameOf(group), text, shareText(value, whole)].join(', '), part: '', box, hit: box, place: [isStart ? 0 : 2, i], tip: { value: text, name: nameOf(group), parts: [], more: [['Share', shareText(value, whole)], ...(group.rest ? [] : detailsOf(given, group.rows, [from, to, size], 3).filter(([name]) => name !== 'Share'))] }, far: () => -1 }
  }
  const spots: Spot[] = [
    ...left.map((side, i) => sideSpot(side, i, true)),
    ...bands.map(({ i, j, rows: own, value, thick, top, end }, at): Spot => {
      const text = valueText(field, value, today), centre = (x: number) => { const t = Math.min(1, Math.max(0, (x - BAR) / (wide - 2 * BAR))), s = solve(t); return top + (end - top) * s + thick / 2 }, middle = centre(wide / 2), title = `${nameOf(starts[i])} · ${nameOf(ends[j])}`
      return {
        key: `${starts[i].key}\u0001${ends[j].key}`, at: starts[i].key, of: ends[j].key, rows: own, title, said: `${title}, ${text}`, part: '', place: [1, at], box: { x: wide / 2 - 12, y: middle - Math.max(6, thick / 2), wide: 24, high: Math.max(12, thick) }, hit: { x: 0, y: -4, wide, high: total + 8 },
        tip: { value: text, name: '', parts: [{ key: 'from', color: left[i].color, text: `Of ${nameOf(starts[i])}`, value: shareText(value, left[i].value) }, { key: 'to', color: right[j].color, text: `Of ${nameOf(ends[j])}`, value: shareText(value, right[j].value) }], more: [] },
        far: (x, y) => { const away = Math.max(0, Math.abs(y - centre(x)) - Math.max(thick / 2, 3)); return away > 6 ? Infinity : away + thick / 1000 }, over: [{ ...shapes[at], back: false, key: 'band', fill: `color-mix(in srgb, ${byEnd ? right[j].color : left[i].color} 42%, transparent)` }]
      }
    }),
    ...right.map((side, i) => sideSpot(side, i, false))
  ]
  // The name of the last one, which can be a hair, hangs a little below it.
  return { high: total + 4, rules: [], sheets: [{ key: 'bands', how: 'along', from: [0, 0], shapes }, { key: 'bars', how: 'fade', from: [0, 0], shapes: bars }], words: [...names(left, startLabels, true), ...names(right, endLabels, false)], spots, keys: [] }
}
/** How far down a band is at this part of its way: the curve of `band`, whose handles are in the middle. */
export function solve(x: number) {
  let low = 0, high = 1
  for (let i = 0; i < 18; i++) { const t = (low + high) / 2, at = 1.5 * t * (1 - t) ** 2 + 1.5 * t * t * (1 - t) + t ** 3; if (at < x) low = t; else high = t }
  const t = (low + high) / 2
  return 3 * t * t * (1 - t) + t ** 3
}
