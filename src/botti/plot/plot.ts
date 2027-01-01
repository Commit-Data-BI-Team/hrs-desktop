import type { Box } from './shapes'

// What a chart is once it is laid out: outlines, words and places to point at, all in px from its top left corner. Whatever mark an engine
// asks for becomes these few things, so one component can draw them all and every mark answers in the same way.

/** at: the place that a shape belongs to, of: its series, '' or nothing: to all of them. back: something else matters here. */
type Whose = { at?: string; of?: string; back?: boolean }
export type Shape = Whose & { key: string; d: string; fill?: string; stroke?: string; wide?: number; dash?: string; blunt?: boolean; /** Where a small chart stands among others. */ shift?: string }
/** Shapes that come together. how they grow, and from where. */
export type Sheet = { key: string; how: 'up' | 'across' | 'along' | 'turn' | 'fade'; from: [x: number, y: number]; shapes: Shape[] }
/** x: its left end, its middle or its right end, as side says. y: its middle. wide: it is longer, and cut here. more: quiet words behind it. */
export type Word = Whose & { key: string; text: string; more?: string; x: number; y: number; wide?: number; side?: 'middle' | 'end'; look?: 'small' | 'bold' | 'large' | 'huge'; name?: boolean; color?: string; /** It stands on the accent, and is as dark or light as that needs as long as the mark below it is strong. */ isOn?: 'strong' | 'quiet' }
/** The number first, then what it is, then what it is made of or what else is known. */
export type Tip = { value: string; name: string; parts: { key: string; color: string; text: string; value: string }[]; more: [name: string, value: string][] }
/** Something to point at. box: where it is drawn, hit: where a pointer means it. */
export type Spot = {
  key: string; at: string; of: string; rows: number[]; /** The amounts that it shows. */ fields?: number[]; title: string; said: string
  tip: Tip
  /** The part of the tip that is meant. */
  part: string
  box: Box
  hit: Box
  /** What the tip stands beside, when that is not the box. */
  anchor?: Box
  /** How far a pointer in its hit is away from it, where that is not simply a box. Infinity: it is not meant. */
  far?: (x: number, y: number) => number
  /** For the arrow keys. */
  place: [column: number, row: number]
  /** The tip stands at the side of the chart where the pointer is not. Otherwise it stands above the mark, or below it. */
  beside?: boolean
  below?: boolean
  /** Behind the marks and on them, while it is looked at. */
  under?: string
  over?: Shape[]
  shift?: string
}
/** A name in the legend. */
export type Key = { key: string; text: string; color: string; look: 'dot' | 'line' | 'dash' | 'dots' | 'tick'; at?: string; of: string; rows: number[]; fields?: number[]; back?: boolean; /** Many times are named as one, from the first to the last of them. */ to?: string; steps?: string[] }
export type Plot = { high: number; /** It can stand higher where there is room. */ isUpright?: boolean; rules: Shape[]; sheets: Sheet[]; words: Word[]; spots: Spot[]; keys: Key[]; /** So many there are in all, when some are left out. true: they are left out of several small charts, so no number says it. */ more?: number | true; /** What is said in the place of a chart. */ empty?: string; /** The values that its scale is made of, for the small charts beside it. */ reach?: number[][]; /** A time goes through it from left to right, in every language. */ isTimed?: boolean; /** Its places are counted from the right. */ isMirrored?: boolean }
/** How large letters are, whether all of them are as wide as each other, and whether a finger has to find its place. */
export type Look = { text: number; small: number; mono: boolean; touch: boolean }

export const NOTHING: Plot = { high: 0, rules: [], sheets: [], words: [], spots: [], keys: [] }

const outside = ({ x, y, wide, high }: Box, px: number, py: number) => Math.hypot(Math.max(x - px, 0, px - x - wide), Math.max(y - py, 0, py - y - high))
/** What a pointer means: of all that it can mean the nearest, and of two that lie on each other the smaller one. -1: nothing. */
export function spotAt(spots: Spot[], x: number, y: number) {
  let best = -1, least = Infinity
  spots.forEach(({ hit, box, far }, i) => {
    if (outside(hit, x, y) > 0) return
    const away = (far ? far(x, y) : outside(box, x, y)) + Math.min(0.9, (box.wide * box.high) / 1e6)
    if (away < least) { least = away; best = i }
  })
  return best
}
const ARROWS: Record<string, [column: number, row: number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
/** Where an arrow key leads: on in its line, and only at the end of it to the nearest mark of another one. In a chart with one row or one column all four of them lead on, and where people read to the left that is on. null: it is no such key. */
export function stepFrom(spots: Spot[], from: number, key: string, isMirrored = false): number | null {
  if (key === 'Home') return 0
  if (key === 'End') return spots.length - 1
  const step = ARROWS[key], now = spots[from]
  if (!step || !now) return null
  const along = step[0] ? 0 : 1, way = step[along], cross = 1 - along
  const next = (line: 0 | 1, on: 0 | 1, turn = 1) => spots.map((spot, i) => ({ i, ahead: (spot.place[line] - now.place[line]) * way * turn, aside: Math.abs(spot.place[on] - now.place[on]) })).filter(({ ahead }) => ahead > 0).sort((a, b) => Number(a.aside > 0) - Number(b.aside > 0) || a.ahead - b.ahead || a.aside - b.aside)[0]
  const flat = (line: 0 | 1) => spots.every(({ place }) => place[line] === now.place[line])
  return (next(along as 0 | 1, cross as 0 | 1) ?? (flat(along as 0 | 1) ? next(cross as 0 | 1, along as 0 | 1, isMirrored ? -1 : 1) : undefined))?.i ?? from
}
/** Those of these marks or names that open something. The others only say what they are. */
export const liveOf = <T extends Pick<Spot, 'key' | 'rows' | 'fields'>>(all: T[], leads: (one: T) => boolean) => new Set(all.filter(one => one.rows.length > 0 && leads(one)).map(({ key }) => key))
/** One of several that light up together. */
export const among = (all: string, key: string) => `${all}\u0002${key}`
/** Whether a shape stays strong while something is picked or looked at. */
export const belongs = (one: Whose, { at, of }: { at: string; of: string }) => (!at || !one.at || one.at === at) && (!of || !one.of || one.of === of || one.of.startsWith(among(of, '')))

/** Whether marks can glide from where they were to where they are now. In another order they would cross each other, and what is all new has no place to come from: then a chart arrives again. */
export function canGlide(before: Plot, after: Plot) {
  const marksOf = ({ sheets }: Plot) => sheets.flatMap(({ key, shapes }) => shapes.map(shape => `${key} ${shape.key}`)), places = new Map(marksOf(before).map((key, i) => [key, i])), now = marksOf(after), kept = now.flatMap(key => places.get(key) ?? [])
  return !before.isMirrored === !after.isMirrored && kept.every((place, i) => !i || place > kept[i - 1]) && (kept.length > 0 || !now.length)
}

/** Several charts as one. */
export function together(plots: Plot[]): Plot {
  return {
    high: Math.max(0, ...plots.map(({ high }) => high)), rules: plots.flatMap(({ rules }) => rules), sheets: plots.flatMap(({ sheets }) => sheets), words: plots.flatMap(({ words }) => words), spots: plots.flatMap(({ spots }) => spots), keys: plots[0]?.keys ?? [], isTimed: plots.some(({ isTimed }) => isTimed)
  }
}
