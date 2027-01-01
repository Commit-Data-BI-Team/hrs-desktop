import { roomIn } from '../letters'
import type { Field } from '../page'
import { scaleFor } from '../scale'
import { isAmount, isTime, lineText, valueText } from '../values'
import { spread, type Tick } from './axis'
import { ACCENT, amountIn, bySize, coloursOf, detailsOf, groupsOf, INK, kindsOf, REST, together, type Given, type Group } from './cast'
import { lineAround } from './clear'
import { CARD, HAIR, TRACK } from './marks'
import { legendOf, nameOf, type Space } from './measure'
import { NOTHING, type Plot, type Shape, type Spot, type Word } from './plot'
import { circle, type Box } from './shapes'

// Two amounts of the same things: each is a dot, and how large it is can say a third.

const HIGH = 176, LINE = 16, HEAD = 20
const touch = (a: Box, b: Box) => a.x < b.x + b.wide && b.x < a.x + a.wide && a.y < b.y + b.high && b.y < a.y + a.high

type Whose = { name: number; color: number; amounts: number[] }
const looseIn = (given: Given, amounts: number[]) => ({ rows }: Group) => amounts.some(at => at >= 0 && amountIn(given, rows, at).isLimit)
/** The first field that tells the rows of these groups apart, whose amounts cannot be added up. */
const tellerOf = (given: Given, groups: Group[], { name, color, amounts }: Whose) => given.data.fields.findIndex((field, at) => at !== name && at !== color && !isAmount(field) && groups.filter(looseIn(given, amounts)).some(({ rows }) => new Set(rows.map(row => given.data.rows[row][at])).size > 1))
/**
 * Whose dot is whose: one for each name in each colour. Where these rows have amounts that cannot be added up each of them has a dot of its
 * own, with the word that tells it apart behind its name.
 */
function apart(given: Given, rows: number[], whose: Whose): Group[] {
  const { data, today } = given, { name, color, amounts } = whose, isLoose = looseIn(given, amounts)
  if (name < 0) return rows.map(row => ({ key: `${row}`, cell: null, text: '', more: '', near: false, rest: 0, rows: [row] }))
  const groups = groupsOf(given, rows, name).flatMap(group => (color < 0 || color === name ? [group] : [...together(group.rows, row => String(data.rows[row][color]))].map(([key, rows]) => ({ ...group, key: `${group.key}\u0001${key}`, rows }))))
  if (!groups.some(isLoose)) return groups
  const by = tellerOf(given, groups, whose), saidOf = (row: number) => (by < 0 ? '' : valueText(data.fields[by], data.rows[row][by], today))
  return groups.flatMap(group => (isLoose(group) || group.rows.length < 2 ? group.rows.map(row => ({ ...group, key: `${group.key}\u0001${row}`, more: [group.more, saidOf(row)].filter(Boolean).join(' · '), rows: [row] })) : [group]))
}
/** name: whose dots they are, -1 when nobody says it. */
export function dotsOf(given: Given, rows: number[], { x, y, size, color, name: asked }: { x: number; y: number; size: number; color: number; name: number }, { wide, look, small, reach, among }: Space): Plot {
  // When a customer has several dots, the colour says the customer, and beside each dot stands what it is of: its month.
  const amounts = [x, y, size], teller = asked >= 0 && asked === color ? tellerOf(given, groupsOf(given, rows, asked), { name: asked, color, amounts }) : -1, name = teller < 0 ? asked : teller
  const { data, today } = given, { fields } = data, roomOf = roomIn(look), one = (own: number[], at: number) => (at < 0 ? null : amountIn(given, own, at).value), groups = apart(given, rows, { name, color, amounts })
  const known = groups.flatMap(group => { const px = one(group.rows, x), py = one(group.rows, y); return px === null || py === null ? [] : [{ group, px, py, weight: Math.abs(one(group.rows, size) ?? 0) }] })
  if (!known.length) return { ...NOTHING, empty: 'Nothing is known here.' }
  const own = [known.map(({ px }) => px), known.map(({ py }) => py), known.map(({ weight }) => weight)], [xs, ys, weights] = reach ?? own, high = small ? 104 : HIGH, most = Math.max(1e-9, ...weights), radius = (weight: number) => (size < 0 ? (known.length > 60 ? 3.5 : 5) : 3 + (small ? 7 : 12) * Math.sqrt(weight / most)), edge = Math.max(...weights.map(radius)) + 2
  const across = scaleFor(fields[x], Math.min(...xs), Math.max(...xs), wide < 260 ? 3 : 4, false), up = scaleFor(fields[y], Math.min(...ys), Math.max(...ys), small ? 2 : 3, false), write = (field: Field, value: number, to: number) => lineText(field, value, to)
  const left = Math.ceil(Math.max(0, ...up.lines.map(value => roomOf(write(fields[y], value, up.to), look.small)))) + 8, x0 = left + edge, unitX = (wide - x0 - edge) / (across.to - across.from), unitY = high / (up.to - up.from), atX = (value: number) => x0 + (value - across.from) * unitX, atY = (value: number) => HEAD + (up.to - value) * unitY

  const kinds = color === name ? [] : kindsOf(given, rows, color, bySize(given, size < 0 ? y : size), among), kindOf = new Map(kinds.flatMap(kind => kind.rows.map(row => [row, kind] as const)))
  const bigFirst = [...known].sort((a, b) => b.weight - a.weight || b.py - a.py), ownColours = color >= 0 && color === name ? new Map(coloursOf(given, name, bigFirst.map(({ group }) => group)).map((colour, i) => [bigFirst[i].group.key, colour])) : null
  const nearName = known.some(({ group }) => group.near), nearKind = kinds.some(({ near }) => near)
  // The large ones lie below, so that none hides another.
  const dots = [...(size < 0 ? known : bigFirst)].map(({ group, px, py, weight }) => {
    const kind = kindOf.get(group.rows[0]), away = (nearName && !group.near) || (nearKind && !kind?.near), colour = ownColours?.get(group.key) ?? kind?.color ?? ACCENT, r = radius(weight)
    return { group, px, py, weight, kind, r, cx: atX(px), cy: atY(py), color: away && colour === ACCENT ? REST : colour, back: away && colour !== ACCENT }
  })
  const shapes = dots.map(({ group, cx, cy, r, color, back, kind }): Shape => ({ key: group.key, d: circle(cx, cy, r), fill: size < 0 ? color : `color-mix(in srgb, ${color} 72%, transparent)`, stroke: CARD, wide: 1.5, back, at: group.key, of: kind?.key ?? '' }))

  // ----- names beside the dots: what is near, else the outermost ones, as long as nothing touches
  type Named = { box: Box; word: Word }
  const blocks = dots.map(({ cx, cy, r }): Box => ({ x: cx - r - 4, y: cy - r - 1, wide: 2 * r + 8, high: 2 * r + 2 })), title: Box = { x: 0, y: 0, wide: roomOf(fields[y].name, look.small) + 8, high: 14 }, order = [...dots].sort((a, b) => Number(b.group.near) - Number(a.group.near) || b.weight - a.weight || (b.px - across.from) * unitX + (b.py - up.from) * unitY - (a.px - across.from) * unitX - (a.py - up.from) * unitY)
  // A name that ends just before another dot would be read as the name of that one.
  const isTaken = (group: Group, { x, wide: room }: Box, middle: number) => dots.some(other => other.group !== group && Math.abs(other.cy - middle) < 9 && Math.min(Math.abs(other.cx - other.r - x - room), Math.abs(x - other.cx - other.r)) < 14)
  const named = (some: typeof dots) => some.reduce<Named[]>((texts, { group, cx, cy, r }) => {
    const text = nameOf(group), room = Math.min(120, roomOf(text, look.small)), inside = Math.max(left, Math.min(wide - room - 1, cx - room / 2)), places: [number, number][] = [[cx + r + 5, cy], [inside, cy - r - 9], [inside, cy + r + 9], [cx - r - 5 - room, cy]]
    const free = places.map(([x, middle]) => ({ middle, box: { x, y: middle - 7, wide: room, high: 14 } })).find(({ middle, box }) => box.x >= left && box.x + room <= wide - 1 && middle >= 6 && middle <= HEAD + high - 6 && !touch(title, box) && !texts.some(text => touch(text.box, { ...box, x: box.x - 7, wide: box.wide + 14 })) && !blocks.some((block, i) => dots[i].group !== group && touch(block, box)) && !isTaken(group, box, middle))
    return free ? [...texts, { box: free.box, word: { key: `name ${group.key}`, text, x: free.box.x, y: free.middle, wide: room + 2, look: 'small', name: true, color: INK, at: group.key } }] : texts
  }, [])
  const first = name < 0 || small ? [] : order.slice(0, nearName ? order.filter(({ group }) => group.near).length : 12), once = named(first), lost = first.filter(({ group }) => once.every(({ word }) => word.at !== group.key))
  // A name that found no room may have some when it comes first, because its neighbour can stand at another side.
  const again = lost.length ? named([...lost, ...first.filter(dot => !lost.includes(dot))]) : once, texts = again.length > once.length ? again : once
  const bottom = HEAD + high, labels = [...new Set([across.from, 0, ...across.lines])].filter(value => value >= across.from && value <= across.to).sort((a, b) => a - b).map((value): Tick => ({ at: value, text: write(fields[x], value, across.to) })), under = spread([labels, labels.filter((_, i) => i % 2 === 0), labels.slice(-1)], atX, 0, wide, look)
  const words: Word[] = [
    { key: 'up', text: fields[y].name, x: 0, y: 7, look: 'small', name: true, wide }, ...up.lines.map((value): Word => ({ key: `up ${value}`, text: write(fields[y], value, up.to), x: 0, y: atY(value) + ((value - up.from) * unitY < 14 ? -8 : 8), look: 'small' })),
    ...under.map((word): Word => ({ key: `across ${word.at}`, text: word.text, x: word.x, y: bottom + 5 + LINE / 2, look: 'small' })),
    { key: 'across', text: fields[x].name, x: wide, y: bottom + 5 + LINE * 1.5 - 1, side: 'end', look: 'small', name: true, wide }, ...texts.map(({ word }) => word)
  ]
  const rules: Shape[] = [...up.lines.map((value): Shape => ({ key: `up ${value}`, d: lineAround(words, look, [0, Math.round(atY(value)) + 0.5], [wide, Math.round(atY(value)) + 0.5]), stroke: HAIR, wide: 1 })), { key: 'floor', d: `M0 ${Math.round(bottom) + 0.5}H${wide}`, stroke: TRACK, wide: 1 }]
  const inOrder = [...dots].sort((a, b) => a.cx - b.cx || a.cy - b.cy), spots = inOrder.map(({ group, px, py, cx, cy, r, kind, color: colour }, i): Spot => {
    const said: [string, string][] = [[fields[x].name, valueText(fields[x], px, today)], [fields[y].name, valueText(fields[y], py, today)], ...(size < 0 || size === x || size === y ? [] : [[fields[size].name, valueText(fields[size], one(group.rows, size), today)] as [string, string]])], own = nameOf(group), title = [own, kinds.length && known.some(one => one.group !== group && nameOf(one.group) === own) && valueText(fields[color], data.rows[group.rows[0]][color], today)].filter(Boolean).join(' · ')
    return {
      key: group.key, at: group.key, of: '', rows: group.rows, title: title || said.map(([name, value]) => `${name} ${value}`).join(' · '), said: [title, ...said.map(([name, value]) => `${name} ${value}`)].filter(Boolean).join(', '), part: '', place: [i, 0], box: { x: cx - r, y: cy - r, wide: 2 * r, high: 2 * r }, hit: { x: 0, y: 0, wide, high: bottom + 4 },
      tip: { value: '', name: own, parts: [], more: [...said, ...detailsOf(given, group.rows, [x, y, size, name, ...(kinds.length ? [] : [color])], 2)] }, far: (px, py) => { const away = Math.max(0, Math.hypot(px - cx, py - cy) - r); return away > 22 ? Infinity : away + r / 1000 },
      over: [{ key: 'ring', d: circle(cx, cy, r + 2), stroke: INK, wide: 1.5 }, ...(kind ? [{ key: 'dot', d: circle(cx, cy, r), fill: colour }] : [])]
    }
  })
  return { high: bottom + 5 + 2 * LINE, rules, words, spots, reach: own, sheets: [{ key: 'dots', how: 'fade', from: [0, 0], shapes }], keys: legendOf(kinds.map(kind => ({ ...kind, isTime: isTime(fields[color]) }))) }
}
/** A chart of two amounts, and not of an amount for each name. */
export const isPair = (x?: Field, y?: Field) => isAmount(x) && isAmount(y)
