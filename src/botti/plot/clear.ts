import { roomIn } from '../letters'
import type { Look, Word } from './plot'
import type { Box } from './shapes'

// A hairline that runs through a word makes both of them harder to read, so it is interrupted there.

/** Where a word stands. */
export function boxOf({ text, more, x, y, wide = Infinity, side, look }: Word, letters0: Look): Box {
  const letters = look === 'small' ? letters0.small : look === 'huge' ? 26 : look === 'large' ? 20 : letters0.text, room = Math.min(wide, roomIn(letters0)(text + (more ? ` · ${more}` : ''), letters, !!look && look !== 'small'))
  return { x: side === 'end' ? x - room : side === 'middle' ? x - room / 2 : x, y: y - letters / 2, wide: room, high: letters }
}
/** What fits has nowhere to be cut: letters are a little wider in one system than in another. */
export const uncut = (word: Word, look: Look): Word => (word.wide !== undefined && boxOf({ ...word, wide: undefined }, look).wide <= word.wide ? { ...word, wide: undefined } : word)
const AROUND = 3
/** A line that goes down or to the right, without the parts on which words stand. */
export function lineAround(words: Word[], look: Look, [x0, y0]: [x: number, y: number], [x1, y1]: [x: number, y: number]): string {
  const down = x0 === x1, at = down ? x0 : y0, end = down ? y1 : x1
  const inWay = words.map(word => boxOf(word, look)).flatMap(({ x, y, wide, high }): [number, number][] => { const [side, broad, start, long] = down ? [x, wide, y, high] : [y, high, x, wide]; return at > side - 1 && at < side + broad + 1 ? [[start - AROUND, start + long + AROUND]] : [] }).sort((a, b) => a[0] - b[0])
  let now = down ? y0 : x0, d = ''
  const upTo = (stop: number) => { if (stop - now > 2) d += down ? `M${at} ${now}V${stop}` : `M${now} ${at}H${stop}` }
  for (const [start, stop] of inWay) { upTo(Math.min(start, end)); now = Math.max(now, stop) }
  upTo(end)
  return d
}
