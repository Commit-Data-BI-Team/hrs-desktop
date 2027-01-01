import { FAINT, INK, REST, type Frame } from './cast'
import { isStacked, paintOf, type Piece } from './measure'
import type { Shape, Sheet } from './plot'
import { circle, part, rounded, through, type Box, type Turn } from './shapes'

// The marks of a chart with an amount along one side and names or a time along the other: bars, lines, areas, strokes and dots, and any of
// them on each other. They do not know whether the amounts go up or to the right.

export const TRACK = 'var(--tu-track)', HAIR = 'var(--tu-line)', CARD = 'var(--tu-card)'

/** zero: where nothing is, unit: px for each of the amounts, middle: of a place across the bars. */
export type Axes = { across: boolean; zero: number; unit: number; middle: (p: number) => number }
type Drawn = { shapes: Shape[]; /** The box of a mark, by its place and its series. */ boxes: Map<string, Box> }
export const at = (p: number, s: number) => `${p} ${s}`

/** Around a mark that is looked at. */
export const ringOf = ({ x, y, wide, high }: Box, isRound: boolean): Shape => ({ key: 'ring', d: isRound ? circle(x + wide / 2, y + high / 2, wide / 2 + 1.5) : rounded({ x: x - 1, y: y - 1, wide: wide + 2, high: high + 2 }, 4), stroke: INK, wide: 1.5 })

/** A dot with an edge that sets it apart from what is below it. r: as it is seen, inside of the edge. Grey would let the others shine through, so it has a ground of its own. */
export function dotOf(shape: Omit<Shape, 'd'>, x: number, y: number, r: number, edge = 1.5): Shape[] {
  const d = circle(x, y, r + edge / 2), dot: Shape = { ...shape, d, stroke: CARD, wide: edge }
  return shape.fill === REST || shape.fill === FAINT ? [{ ...dot, key: `${shape.key} ground`, fill: CARD }, dot] : [dot]
}
/** What runs over bars has a thin edge, because a bar can be as light as it is. whole: the edge has no gaps where the line has some. */
const edged = (shape: Shape, whole = false): Shape[] => [{ ...shape, key: `${shape.key} edge`, stroke: CARD, wide: (shape.wide ?? 1) + 2.5, dash: whole ? undefined : shape.dash }, shape]
/** A line across the whole chart runs over what is filled, and behind dots and lines, which it would cut in two. */
export function crossed({ cuts }: Frame, sheets: Sheet[], lines: Shape[], across: boolean): Sheet[] {
  if (!lines.length) return sheets
  // A bar that lies is as thin as two dashes, so what is beyond the line is cut off from it.
  const isOn = (mark: string) => cuts.some(cut => cut.mark === mark), own: Sheet = { key: 'refs', how: 'fade', from: [0, 0], shapes: isOn('bar') ? lines.flatMap(line => edged(line, across)) : lines }
  return isOn('bar') || isOn('area') ? [...sheets, own] : [own, ...sheets]
}

/** thick: a whole bar, thin: one of several beside each other, step: from one of these to the next. */
export type Sizes = { thick: number; thin: number; step: number }
function barsOf(frame: Frame, c: number, pieces: Piece[][], { across, zero, unit, middle }: Axes, { thick, thin, step }: Sizes): Drawn {
  const { series, ends } = frame.cuts[c], paint = paintOf(frame), beside = !isStacked(frame.cuts[c]) && series.length > 1, all = beside ? (series.length - 1) * step + thin : thick
  const boxes = new Map<string, Box>(), shapes = pieces.flatMap((own, p) => own.flatMap((piece): Shape[] => {
    const { s, from, to } = piece, one = series[s], place = frame.places[p], down = to < from, low = middle(p) - all / 2 + (beside ? s * step : 0), wide = beside ? thin : thick
    const inWay = own.filter(other => other.to < other.from === down), start = (ends ? from : Math.abs(from)) * unit, length = Math.abs(to - from) * unit, radius = Math.min(4, wide / 3)
    if (!length) return []
    // Two pixels between the parts, but a small part stays there.
    const first = beside || ends || from === 0, gap = first ? 0 : Math.min(2, length * 0.6), stop = start + (first && inWay.length === 1 ? Math.max(1.5, length) : length), end = beside || ends ? stop : Math.max(stop, ...inWay.map(({ to }) => Math.abs(to) * unit))
    const turn: Turn = (along, aside) => { const way = zero + (across !== down ? along : -along); return across ? [way, aside] : [aside, way] }, [x0, y0] = turn(start + gap, low), [x1, y1] = turn(stop, low + wide)
    const box = { x: Math.min(x0, x1), y: Math.min(y0, y1), wide: Math.abs(x1 - x0), high: Math.abs(y1 - y0) }, { color, back } = paint(one, p, to - from)
    boxes.set(at(p, s), box)
    return [{ key: `${c} ${place.key}\u0001${one.key}`, d: ends ? rounded(box, radius) : part(start + gap, stop, end, low, low + wide, radius, turn), fill: color, at: place.key, of: one.key, back }]
  }))
  return { shapes, boxes }
}

type Lined = Drawn & { areas: Shape[]; /** The last point that is known. */ ends: Map<number, { p: number; x: number; y: number }> }
function linesOf(frame: Frame, c: number, pieces: Piece[][], { zero, unit, middle }: Axes, floor: number): Lined {
  const cut = frame.cuts[c], paint = paintOf(frame), stacked = isStacked(cut), boxes = new Map<string, Box>(), ends: Lined['ends'] = new Map(), areas: Shape[] = [], shapes: Shape[] = [], dots: Shape[] = []
  const onBars = frame.cuts.some(({ mark }) => mark === 'bar'), inOrder = cut.series.map((one, s) => ({ one, s })).reverse().sort((a, b) => Number(a.one.near) - Number(b.one.near))
  for (const { one, s } of inOrder) {
    const runs: { p: number; x: number; y: number; low: number }[][] = [[]], { color, back } = paint(one, -1)
    pieces.forEach((own, p) => {
      const piece = own.find(piece => piece.s === s)
      if (!piece) return void (runs[runs.length - 1].length && runs.push([]))
      const x = middle(p), y = zero - piece.to * unit
      runs[runs.length - 1].push({ p, x, y, low: stacked ? zero - piece.from * unit : floor })
      boxes.set(at(p, s), { x: x - 4, y: y - 4, wide: 8, high: 8 })
      ends.set(s, { p, x, y })
    })
    const known = runs.filter(run => run.length), lines = known.filter(run => run.length > 1), key = `${c} ${one.key}`, end = ends.get(s)
    if (cut.mark === 'area' && lines.length) areas.push({ key, d: lines.map(run => `${through([...run.map(({ x, y }): [number, number] => [x, y]), ...[...run].reverse().map(({ x, low }): [number, number] => [x, low])])}Z`).join(''), fill: `color-mix(in srgb, ${color} ${stacked ? 58 : 16}%, transparent)`, of: one.key, back })
    if (lines.length) { const line: Shape = { key, d: lines.map(run => through(run.map(({ x, y }) => [x, y]))).join(''), stroke: color, wide: stacked ? 1.5 : one.near ? 2.5 : 2, of: one.key, back }; shapes.push(...(onBars ? edged(line) : [line])) }
    // A point without neighbours would be nothing at all.
    known.filter(run => run.length === 1).forEach(([{ p, x, y }]) => dots.push({ key: `${key} ${p}`, d: circle(x, y, 2.5), fill: color, of: one.key, back }))
    if (end && !stacked && lines.length) dots.push({ key: `${key} end`, d: circle(end.x, end.y, 4), fill: color, stroke: CARD, wide: 2, of: one.key, back })
  }
  return { areas, shapes: [...shapes, ...dots], boxes, ends }
}

/** Strokes across the bars, or dots. Two dots at one place are held together by a line, many of them stand on a thin one. */
function pointsOf(frame: Frame, c: number, pieces: Piece[][], { across, zero, unit, middle }: Axes, thick: number): Drawn {
  const { mark, series } = frame.cuts[c], paint = paintOf(frame), boxes = new Map<string, Box>(), place = (value: number, aside: number): [number, number] => (across ? [zero + value * unit, aside] : [aside, zero - value * unit]), half = thick / 2 + 4, isMany = series.filter(({ whole }) => !whole).length > 2
  const shapes = pieces.flatMap((own, p) => {
    const values = own.map(({ to }) => to), free = isMany ? 0 : 7 / unit, [first, last] = [Math.min(...values) + free, Math.max(...values) - free], held: Shape[] = mark === 'dot' && own.length > 1 && last > first ? [{ key: `${c} ${p}`, d: through([place(first, middle(p)), place(last, middle(p))]), stroke: TRACK, wide: isMany ? 1 : 3, at: frame.places[p].key }] : []
    return [...held, ...[...own].sort((a, b) => Number(series[a.s].near) - Number(series[b.s].near)).flatMap(({ s, to }): Shape[] => {
      const [x, y] = place(to, middle(p)), one = series[s], { color, back } = paint(one, p), whose = { key: `${c} ${frame.places[p].key}\u0001${one.key}`, at: frame.places[p].key, of: one.key, back }
      boxes.set(at(p, s), mark === 'dot' ? { x: x - 5, y: y - 5, wide: 10, high: 10 } : across ? { x: x - 2, y: y - half, wide: 4, high: 2 * half } : { x: x - half, y: y - 2, wide: 2 * half, high: 4 })
      return mark === 'dot' ? dotOf({ ...whose, fill: color }, x, y, 4, 2) : edged({ ...whose, d: through([place(to, middle(p) - half), place(to, middle(p) + half)]), stroke: color, wide: 2, blunt: true })
    })]
  })
  return { shapes, boxes }
}

/** Every mark of a frame in the order in which they lie on each other. */
export function marksOf(frame: Frame, pieces: Piece[][][], axes: Axes, sizes: Sizes, floor: number): { sheets: Sheet[]; boxes: Map<string, Box>[]; ends: Map<number, { p: number; x: number; y: number }>[] } {
  const sheets: Sheet[] = [], boxes: Map<string, Box>[] = [], ends: Map<number, { p: number; x: number; y: number }>[] = [], from: [number, number] = axes.across ? [axes.zero, 0] : [0, axes.zero]
  frame.cuts.forEach(({ mark }, c) => {
    const lined = mark === 'line' || mark === 'area' ? linesOf(frame, c, pieces[c], axes, floor) : null, drawn = lined ?? (mark === 'bar' ? barsOf(frame, c, pieces[c], axes, sizes) : pointsOf(frame, c, pieces[c], axes, sizes.thick))
    if (lined?.areas.length) sheets.push({ key: `${c} area`, how: 'along', from, shapes: lined.areas })
    sheets.push({ key: `${c}`, how: lined ? 'along' : mark === 'bar' ? (axes.across ? 'across' : 'up') : 'fade', from, shapes: drawn.shapes })
    boxes.push(drawn.boxes)
    ends.push(lined?.ends ?? new Map())
  })
  return { sheets, boxes, ends }
}

