import { shareText } from '../../monthModel'
import { roomIn } from '../letters'
import { byOrder, isTime, valueText } from '../values'
import { amountIn, bySize, coloursOf, COLOURS, detailsOf, greyOf, groupsOf, INK, joined, sumOf, type Given, type Group } from './cast'
import { CARD } from './marks'
import { nameOf, type Space } from './measure'
import { NOTHING, type Plot, type Shape, type Spot, type Word } from './plot'
import { rounded, slice, type Box } from './shapes'

// The parts of one whole: a pie, a ring, or one long bar, with a line for each part. The lines are what a key goes through, so a part that is
// too thin to be hit has the same room as every other one.

export type Part = Group & { value: number; known: boolean; color: string }
/** The largest five and all the others as one. Times stay in their order. */
export function partsOf(given: Given, rows: number[], color: number, size: number, most = COLOURS, known?: Group[]): Part[] {
  const mine = new Set(rows), part = (group: Group, colour: string): Part => { const { value } = amountIn(given, group.rows, size); return { ...group, value: Math.max(0, value ?? 0), known: value !== null, color: colour } }
  // A part of a page of small pies: the parts and the colours of all of them.
  if (known) return known.map((group): Part => part({ ...group, rows: group.rows.filter(row => mine.has(row)) }, (group as Part).color)).filter(({ value }) => value > 0)
  const field = given.data.fields[color], groups = color < 0 ? [] : groupsOf(given, rows, color), time = isTime(field), inOrder = time ? groups.sort((a, b) => byOrder(field, a.cell, b.cell)) : groups.sort(bySize(given, size))
  const kept = time ? inOrder : joined(inOrder, Math.min(COLOURS, given.view.top || COLOURS, most), greyOf(given, color)), colours = coloursOf(given, color, kept)
  return kept.map((group, i) => part(group, colours[i]))
}

const TAU = 2 * Math.PI, GAP = 2, ROUND = 3
/** Where each part begins and ends, in turns from the top. Together they are exactly one turn. */
export function turnsOf(values: number[]): [from: number, to: number][] {
  const whole = sumOf(values)
  let done = 0
  return values.map(value => { const from = done / (whole || 1); done += value; return [from, done / (whole || 1)] })
}

export function wholeOf(given: Given, rows: number[], { color, size, form }: { color: number; size: number; form: 'pie' | 'ring' | 'strip' }, { wide, look, small }: Space, shared?: Group[]): Plot {
  const roomOf = roomIn(look), { today, data } = given, parts = partsOf(given, rows, color, size, COLOURS, shared), values = parts.map(({ value }) => value), whole = sumOf(values), field = data.fields[size] ?? { name: 'Rows', kind: 'count' as const }
  if (!whole) return { ...NOTHING, empty: parts.some(({ known }) => known) ? 'Everything here is zero.' : 'Nothing is known here.' }
  const written = parts.map(({ value, known }) => (known ? valueText(field, value, today) : '—')), shares = parts.map(({ value, known }) => (known ? shareText(value, whole) : '')), isShare = field.kind === 'percent'
  const some = parts.some(({ near }) => near), back = ({ near }: Part) => some && !near, turns = turnsOf(values)

  // ----- where the picture and its lines stand
  const line = look.touch ? 34 : 24, valueRoom = Math.ceil(Math.max(...written.map(text => roomOf(text, look.text)))), shareRoom = isShare ? 0 : Math.ceil(Math.max(...shares.map(text => roomOf(text, look.small)))), longest = Math.ceil(Math.max(...parts.map(part => roomOf(nameOf(part), look.text))))
  const round = form !== 'strip', across = small ? Math.min(104, wide) : wide >= 340 ? 136 : 124, beside = round && !small && wide - across - 24 >= 16 + Math.min(longest, 92) + valueRoom + shareRoom + 24, thick = small ? 14 : 20
  const listLeft = beside ? across + 26 : 0, listHigh = small ? 0 : parts.length * line, high = beside ? Math.max(across, listHigh) : (round ? across : thick) + (small ? 0 : listHigh + 14), listTop = beside ? (high - listHigh) / 2 : high - listHigh
  const outer = across / 2, inner = form === 'ring' ? outer * (small ? 0.68 : 0.66) : 0, cx = beside ? outer : wide / 2, cy = beside ? high / 2 : outer
  // Beside a long name in half a card there is only room for the share. The number itself is in the tip.
  const both = !isShare && wide - listLeft - 16 - valueRoom - shareRoom - 22 >= Math.min(longest, 200), nameRoom = wide - listLeft - 16 - 10 - (both ? valueRoom + shareRoom + 12 : isShare ? valueRoom : shareRoom)

  const outlines = parts.flatMap((one, i): Shape[] => {
    const [from, to] = turns[i], whose = { key: one.key, of: one.key, back: back(one) }
    if (!one.value) return []
    if (!round) { const start = from * wide, stop = to * wide, gap = i && stop - start > 3 ? GAP : 0; return [{ ...whose, d: rounded({ x: start + gap, y: 0, wide: Math.max(1, stop - start - gap), high: thick }, Math.min(4, (stop - start) / 3)), fill: one.color }] }
    const { d, thin } = slice(cx, cy, inner, outer, from, to, GAP, ROUND)
    return [{ ...whose, d, ...(thin ? { stroke: one.color, wide: thin, blunt: true } : { fill: one.color }) }]
  })
  const rowOf = (i: number): Box => ({ x: listLeft, y: listTop + i * line, wide: wide - listLeft, high: line }), middle = (i: number) => listTop + (i + 0.5) * line
  const dots = small ? [] : parts.map((one, i): Shape => ({ key: `dot ${one.key}`, d: rounded({ x: listLeft, y: middle(i) - 4, wide: 8, high: 8 }, 4), fill: one.color, of: one.key, back: back(one) }))
  const sum = valueText(field, whole, today), hole = 2 * inner - 14, big = roomOf(sum, 20, true) <= hole && !small
  const words: Word[] = [
    ...(small ? [] : parts.flatMap((one, i): Word[] => {
      const whose = { of: one.key }, ink = back(one) ? undefined : INK, quiet = ink ? undefined : 'var(--tu-muted)'
      return [
        { key: `name ${one.key}`, text: one.text, more: one.more || undefined, x: listLeft + 16, y: middle(i), wide: nameRoom, name: true, color: one.rest ? 'var(--tu-muted)' : quiet, ...whose },
        ...(both || isShare ? [{ key: `value ${one.key}`, text: written[i], x: wide - (isShare ? 0 : shareRoom + 12), y: middle(i), side: 'end' as const, color: one.known ? quiet : 'var(--tu-muted)', ...whose }] : []),
        ...(isShare ? [] : [{ key: `share ${one.key}`, text: shares[i], x: wide, y: middle(i), side: 'end' as const, look: 'small' as const, color: both ? undefined : quiet ?? INK, ...whose }])
      ]
    })),
    ...(form === 'ring' && roomOf(sum, big ? 20 : 12, true) <= hole + 10 ? [{ key: 'sum', text: sum, x: cx, y: cy - (small ? 0 : 7), side: 'middle' as const, look: big ? 'large' as const : 'bold' as const }, ...(small ? [] : [{ key: 'of', text: field.name, x: cx, y: cy + 12, side: 'middle' as const, look: 'small' as const, wide: hole + 6, name: true }])] : [])
  ]

  const spots = parts.map((one, i): Spot => {
    const [from, to] = turns[i], row = rowOf(i), half = ((to - from) / 2) * TAU, at = ((from + to) / 2) * TAU, on = (r: number, angle: number): [number, number] => [cx + r * Math.sin(angle), cy - r * Math.cos(angle)], ring = (inner + outer) / 2
    const [ax, ay] = round ? on(ring, at) : [((from + to) / 2) * wide, thick / 2], [tx, ty] = round ? on(outer + 4, at) : [ax, 0], [rx0, ry0] = on(outer + 4, at - half + 0.02), [rx1, ry1] = on(outer + 4, at + half - 0.02), arc = half > 0.03 && to - from < 0.999
    const inRow = (x: number, y: number) => !small && x >= row.x - 8 && y >= row.y && y < row.y + row.high
    return {
      key: one.key, at: '', of: one.key, rows: one.rows, title: nameOf(one), said: [nameOf(one), written[i], shares[i]].filter(Boolean).join(', '), part: '', place: [0, i],
      tip: { value: written[i], name: nameOf(one), parts: [], more: [...(isShare || !one.known ? [] : [['Share', shares[i]] as [string, string]]), ...(one.rest ? [] : detailsOf(given, one.rows, [color, size]).filter(([name]) => name !== 'Share'))] },
      box: small ? { x: ax - 8, y: ay - 8, wide: 16, high: 16 } : row, hit: { x: -8, y: -6, wide: wide + 16, high: high + 12 }, anchor: { x: tx, y: ty, wide: 0, high: round ? 0 : thick }, below: round && ty > cy + 1,
      far: (x, y) => {
        if (inRow(x, y)) return 0
        if (!round) return y < thick + 4 ? Math.max(0, Math.abs(x - ax) - Math.max(half / TAU * wide, 4)) + half / 100 : Infinity
        const away = Math.hypot(x - cx, y - cy), turn = Math.atan2(x - cx, cy - y), aside = Math.abs(((turn - at + 3 * Math.PI) % TAU + TAU) % TAU - Math.PI)
        // A part that is thinner than a finger or a pointer has room on both of its sides.
        return away > outer + 6 || away < inner - 8 ? Infinity : Math.max(0, aside * Math.max(away, ring) - Math.max(half * Math.max(away, ring), look.touch ? 9 : 4)) + half / 100
      },
      under: small ? undefined : rounded({ x: row.x - 8, y: row.y, wide: row.wide + 16, high: row.high }, 6),
      over: round && one.value ? [arc ? { key: 'arc', d: `M${rx0} ${ry0}A${outer + 4} ${outer + 4} 0 ${half > Math.PI / 2 ? 1 : 0} 1 ${rx1} ${ry1}`, stroke: one.color, wide: 2 } : { key: 'arc', d: rounded({ x: ax - 5, y: ay - 5, wide: 10, high: 10 }, 5), fill: one.color, stroke: CARD, wide: 2 }] : []
    }
  })
  return {
    high, rules: [], words, spots, keys: small ? parts.map(one => ({ key: one.key, of: one.key, text: nameOf(one), color: one.color, look: 'dot', rows: one.rows, back: back(one) })) : [],
    sheets: [{ key: 'parts', how: round ? 'turn' : 'across', from: [round ? cx : 0, cy], shapes: outlines }, { key: 'dots', how: 'fade', from: [0, 0], shapes: dots }]
  }
}
