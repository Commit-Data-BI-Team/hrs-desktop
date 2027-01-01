import type { Field } from './page'

// The lines behind a chart, for whatever a table holds: hours, percents, counts, money, times of the day, and what goes below zero.

/** lines: where they stand, without the zero. */
export type Scale = { from: number; to: number; lines: number[] }
const TENTHS = [1, 2, 3, 4, 5, 10, 20, 25, 50], CLEAN: Partial<Record<Field['kind'], number[]>> = { hours: TENTHS, count: TENTHS, percent: [1, 2, 5, 10, 20, 25, 50], time: [1, 2, 3, 4, 6, 12] }
/** The clean steps of a kind, the smallest one first. */
function* stepsOf({ kind }: Field, distance: number) {
  const steps = CLEAN[kind] ?? [1, 2, 2.5, 5], unit = kind === 'hours' || kind === 'time' ? 60 : 1
  if (kind === 'hours' && distance < 60) yield* [15, 30]
  // Only a plain number can be smaller than one.
  for (let more = CLEAN[kind] ? 1 : 10 ** Math.floor(Math.log10(distance) - 1); ; more *= CLEAN[kind] ? 100 : 10) for (const step of steps) yield step * more * unit
}
const exact = (value: number) => Math.round(value * 1e9) / 1e9
/**
 * low, high: the smallest and the largest value that is drawn. zero: bars begin at zero, a line does not have to. The chart ends at its
 * highest value and not at the next clean one, so that the marks have all of its height.
 */
export function scaleFor(field: Field, low: number, high: number, most = 3, zero = true): Scale {
  // Values that lie close together would be a flat line far above zero.
  const free = field.kind === 'time' || (!zero && low > high * 0.6), bottom = free ? low : Math.min(0, low), top = free ? high : Math.max(0, high)
  const end = top > bottom ? top : bottom + (field.kind === 'hours' || field.kind === 'time' ? 60 : field.kind === 'percent' ? 100 : 1)
  for (const step of stepsOf(field, end - bottom)) {
    const from = free ? exact(Math.floor(bottom / step + 1e-9) * step) : bottom, next = exact(Math.ceil(end / step - 1e-9) * step), to = next - end < step * 0.12 ? next : end
    const first = Math.ceil(from / step - 1e-9), lines = Array.from({ length: Math.floor(to / step + 1e-9) - first + 1 }, (_, i) => exact((first + i) * step)).filter(value => value !== 0)
    if (lines.length <= most + (free ? 1 : 0)) return { from, to, lines }
  }
  return { from: bottom, to: end, lines: [] }
}
