import type { Plot, Shape, Word } from './plot'
import type { Box } from './shapes'

// The page of a Hebrew answer runs from right to left, and its charts go along: names stand at the right and bars grow to the left. Nothing
// is laid out a second time for that. Every place of the finished chart is counted from the other side.

const px = (value: number) => Math.round(value * 100) / 100
/** The same outline as it looks from behind. Without a width it turns around its own beginning. */
export function turnedOver(d: string, wide = 0): string {
  return d.replace(/([MLHCAha])([^MLHVCAZhva]*)/g, (_, way: string, text: string) => {
    const isArc = way === 'A' || way === 'a', isStep = way === 'a' || way === 'h', aside = (value: number) => px(isStep ? -value : wide - value)
    // An arc has its width, its height and three more numbers before the place where it ends. The last of these says which way it bends.
    return way + text.trim().split(/\s+/).map(Number).map((value, i) => (isArc ? (i % 7 === 4 ? 1 - value : i % 7 === 5 ? aside(value) : value) : way === 'H' || way === 'h' || i % 2 === 0 ? aside(value) : value)).join(' ')
  })
}

/** A chart as a page from right to left shows it: the same marks and words, and what a pointer or an arrow key finds is where it is seen. Twice is as if nothing had happened. */
export function mirrored(plot: Plot, wide: number): Plot {
  // A small chart has its outlines at its own place, and that place moves to the other side.
  const outline = (d: string, shift?: string) => { const [, x, y] = /translate\((\S+) (\S+)\)/.exec(shift ?? '') ?? []; return x === undefined ? { d: turnedOver(d, wide) } : { d: turnedOver(d), shift: `translate(${px(wide - Number(x))} ${y})` } }
  const shape = (one: Shape): Shape => ({ ...one, ...outline(one.d, one.shift) }), box = (one: Box): Box => ({ ...one, x: wide - one.x - one.wide }), OTHER: Record<string, Word['side']> = { middle: 'middle', end: undefined, start: 'end' }
  return {
    ...plot, isMirrored: !plot.isMirrored, rules: plot.rules.map(shape),
    sheets: plot.sheets.map(sheet => ({ ...sheet, from: [wide - sheet.from[0], sheet.from[1]], shapes: sheet.shapes.map(shape) })),
    words: plot.words.map(word => ({ ...word, x: wide - word.x, side: OTHER[word.side ?? 'start'] })),
    spots: plot.spots.map(spot => {
      const { under, shift, over, far, anchor, place: [column, row] } = spot, below = under === undefined ? null : outline(under, shift)
      return { ...spot, box: box(spot.box), hit: box(spot.hit), anchor: anchor && box(anchor), far: far && ((x, y) => far(wide - x, y)), place: [-column, row], over: over?.map(shape), ...(below && { under: below.d, shift: below.shift }) }
    })
  }
}
