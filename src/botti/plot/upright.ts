import { roomIn } from '../letters'
import type { Cell, Field } from '../page'
import { INK, type Given } from './cast'
import { placeAmong, type Space } from './measure'
import type { Key, Shape, Word } from './plot'

// A line from the top of a chart to its bottom: where today is, or a day that somebody agreed on.

const LINE = 16, QUIET = 'var(--tu-muted)', TODAY = 'today'
type Upright = { key: string; text: string; x: number }
/** Today, when the chart goes on after it, and the days that the view names, as far as they are inside of it. place: of a day among these. isOpen: something ends today only because it is not over. */
export function daysOf({ view, today }: Given, field: Field, cells: Cell[], place: (at: number) => number, isOpen = false): Upright[] {
  const now = placeAmong(field, cells, today, today), isInside = now && now.at > 1 && (isOpen || now.at < cells.length - 1)
  return [
    ...(isInside ? [{ key: TODAY, text: 'Today', x: place(now.at) }] : []),
    ...view.lines.flatMap(({ at, text }, i): Upright[] => { const found = placeAmong(field, cells, at, today); return found ? [{ key: `ref ${i}`, text: text || found.written, x: place(found.at) }] : [] })
  ]
}
/** Their names stand above them. In a small chart, and where two of them would touch, they are among the colours. */
export function uprightsOf(lines: Upright[], { wide, look, small }: Pick<Space, 'wide' | 'look' | 'small'>): { head: number; words: Word[]; keys: Key[]; shapesTo: (bottom: number) => Shape[] } {
  const rooms = lines.map(({ text }) => roomIn(look)(text, look.small)), middles = lines.map(({ x }, i) => Math.min(wide - rooms[i] / 2, Math.max(rooms[i] / 2, x)))
  const isAbove = lines.length > 0 && !small && middles.every((one, i) => middles.every((other, j) => j <= i || Math.abs(one - other) >= (rooms[i] + rooms[j]) / 2 + 8)), head = isAbove ? LINE + 4 : 0
  return {
    head, words: isAbove ? lines.map(({ key, text }, i): Word => ({ key, text, x: middles[i], y: LINE / 2, side: 'middle', look: 'small', color: INK, name: key !== TODAY })) : [],
    keys: isAbove ? [] : lines.map(({ key, text }): Key => ({ key, of: '', text, color: QUIET, look: key === TODAY ? 'dash' : 'dots', rows: [] })),
    shapesTo: bottom => lines.map(({ key, x }): Shape => ({ key, d: `M${Math.round(x) + 0.5} ${head ? head - 3 : 0}V${bottom}`, stroke: QUIET, wide: 1.5, dash: key === TODAY ? '5 4' : '1.5 3.5', blunt: true }))
  }
}
