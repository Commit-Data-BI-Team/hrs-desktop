// The outlines of what a chart is made of, as paths for SVG. Places in px, from the top left corner.

export type Box = { x: number; y: number; wide: number; high: number }
/** Which way a bar grows: along it from its base, and across it, become x and y. */
export type Turn = (along: number, across: number) => [x: number, y: number]

const px = (value: number) => Math.round(value * 100) / 100
const at = (x: number, y: number) => `${px(x)} ${px(y)}`
/** A line through these places. */
export const through = (points: [number, number][]) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${at(x, y)}`).join('')

export function rounded({ x, y, wide, high }: Box, radius: number) {
  const r = Math.max(0, Math.min(radius, wide / 2, high / 2)), curve = (dx: number, dy: number) => `a${px(r)} ${px(r)} 0 0 1 ${px(dx)} ${px(dy)}`
  return `M${at(x + r, y)}h${px(wide - 2 * r)}${curve(r, r)}v${px(high - 2 * r)}${curve(-r, r)}h${px(2 * r - wide)}${curve(-r, -r)}v${px(2 * r - high)}${curve(r, -r)}Z`
}
export const circle = (x: number, y: number, r: number) => rounded({ x: x - r, y: y - r, wide: 2 * r, high: 2 * r }, r)

const STEPS = [0, 0.25, 0.5, 0.75, 1]
/**
 * A part of a bar. The bar as a whole is square at its base and round at its end, so a part that reaches into the curve is cut along it, also
 * when it is thinner than the curve. Every part has as many corners as any other, so that one can glide into the next.
 */
export function part(from: number, to: number, end: number, low: number, high: number, radius: number, turn: Turn) {
  const r = Math.max(0, Math.min(radius, end, (high - low) / 2)), straight = Math.min(Math.max(from, end - r), to)
  const inset = (along: number) => { const deep = r - (end - along); return deep <= 0 ? 0 : r - Math.sqrt(Math.max(0, r * r - deep * deep)) }
  const side = [from, ...STEPS.map(step => straight + (to - straight) * step)]
  return `${through([...side.map(along => turn(along, low + inset(along))), ...side.reverse().map(along => turn(along, high - inset(along)))])}Z`
}

/** thin: too narrow for an outline, so it is a line of this width. */
export type Slice = { d: string; thin: number }
/** A part of a pie or a ring, clockwise from the top, angles in turns. Its edges keep the same distance to the next part from the middle to the rim, and its corners are round. */
export function slice(x: number, y: number, inner: number, outer: number, start: number, end: number, gap: number, round: number): Slice {
  const from = start * 2 * Math.PI, to = end * 2 * Math.PI, middle = (from + to) / 2, half = (to - from) / 2
  type Place = [x: number, y: number]
  const on = (r: number, angle: number): Place => [x + r * Math.sin(angle), y - r * Math.cos(angle)]
  /** Away from an edge, across it: clockwise, or back. */
  const off = ([px0, py0]: Place, angle: number, by: number): Place => [px0 + by * Math.cos(angle), py0 + by * Math.sin(angle)]
  const arc = (r: number, place: Place, large = false, back = false) => `A${px(r)} ${px(r)} 0 ${large ? 1 : 0} ${back ? 0 : 1} ${at(...place)}`
  if (end - start > 0.9999) {
    const ring = (r: number, back: boolean) => `M${at(x, y - r)}${arc(r, [x, y + r], true, back)}${arc(r, [x, y - r], true, back)}Z`
    return { d: ring(outer, false) + (inner ? ring(inner, true) : ''), thin: 0 }
  }
  // Every corner is a small circle. Its middle leans in from the edge of the slice by this angle.
  const lean = (r: number, away: number) => Math.asin(Math.min(1, (gap / 2 + r) / away)), r = [round, 2, 1, 0.4].find(r => half > lean(r, outer - r) + 0.002)
  const line = (): Slice => ({ d: through([on(Math.max(inner, outer * 0.14), middle), on(outer, middle)]), thin: Math.max(1.2, half * (inner + outer) - gap) })
  if (!r) return line()
  const a = from + lean(r, outer - r), b = to - lean(r, outer - r)
  const rim = `M${at(...off(on(outer - r, a), from, -r))}${arc(r, on(outer, a))}${arc(outer, on(outer, b), b - a > Math.PI)}${arc(r, off(on(outer - r, b), to, r))}`
  if (inner) {
    // There is less room at the hole than at the rim, so its corners can be smaller.
    const s = [r, 1, 0.4, 0].find(s => s <= r && half > lean(s, inner + s) + 0.002)
    if (s === undefined) return line()
    const c = to - lean(s, inner + s), d = from + lean(s, inner + s)
    return { d: `${rim}L${at(...off(on(inner + s, c), to, s))}${arc(s, on(inner, c))}${arc(inner, on(inner, d), c - d > Math.PI, true)}${arc(s, off(on(inner + s, d), from, -s))}Z`, thin: 0 }
  }
  // Half a pie and more: its edges pass the middle.
  if (half >= Math.PI / 2) return { d: `${rim}L${at(...off([x, y], to, -gap / 2))}L${at(...off([x, y], from, gap / 2))}Z`, thin: 0 }
  // The tips meet in the middle of a pie, so they are nearly sharp.
  const small = Math.min(r, 1), tip = on(Math.min(outer - r, (gap / 2 + small) / Math.sin(half)), middle)
  return { d: `${rim}L${at(...off(tip, to, small))}${arc(small, off(tip, from, -small))}Z`, thin: 0 }
}

/** A band that flows from one side to the other: from this top to that top, equally wide on its way. */
export function band(x0: number, top0: number, x1: number, top1: number, wide: number) {
  const middle = (x0 + x1) / 2
  return `M${at(x0, top0)}C${at(middle, top0)} ${at(middle, top1)} ${at(x1, top1)}V${px(top1 + wide)}C${at(middle, top1 + wide)} ${at(middle, top0 + wide)} ${at(x0, top0 + wide)}Z`
}

/** Fields that fill a box exactly, as large as their amounts and as close to squares as they can be, the largest one first (Bruls, Huizing, van Wijk: Squarified treemaps, 2000). */
export function squares(amounts: number[], box: Box): Box[] {
  const all = amounts.reduce((sum, amount) => sum + amount, 0), out: Box[] = []
  let { x, y, wide, high } = box, left = all
  for (let i = 0; i < amounts.length;) {
    const side = Math.min(wide, high), area = (wide * high) / (left || 1)
    // The longest side against the shortest one, for the worst of a row.
    const worst = (row: number[]) => { const sum = row.reduce((total, amount) => total + amount, 0) * area, thick = sum / side; return Math.max(...row.map(amount => { const long = (amount * area) / thick; return Math.max(long / thick, thick / long) })) }
    let count = 1
    while (i + count < amounts.length && worst(amounts.slice(i, i + count + 1)) <= worst(amounts.slice(i, i + count))) count += 1
    const row = amounts.slice(i, i + count), sum = row.reduce((total, amount) => total + amount, 0), thick = i + count === amounts.length ? Math.max(wide, high) : (sum * area) / side
    let done = 0
    for (const amount of row) {
      const long = (side * amount) / (sum || 1)
      out.push(wide >= high ? { x, y: y + done, wide: thick, high: long } : { x: x + done, y, wide: long, high: thick })
      done += long
    }
    if (wide >= high) { x += thick; wide -= thick } else { y += thick; high -= thick }
    left -= sum
    i += count
  }
  return out
}
