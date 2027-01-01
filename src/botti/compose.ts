import type { Table } from '../ai/contract'
import { sideOf, type Direction } from '../ai/said'
import { cleaned } from '../ai/words'
import type { Page, View } from './page'
import { drawnFrom } from './read'
import { isAmount, loose } from './values'

// How the views of a page stand together: from which side it is read, which ones share a row, what is only a heading, where the notes of the
// tables are said, and the lines of a longer text.

/** The direction of a page as a whole: that of its answer, or else that of its other words. Every part of it begins at this side. */
export function directionOfPage({ say, views }: Pick<Page, 'say' | 'views'>, tables: Table[]): Direction {
  const others = views.map(view => [view.title, view.as === 'text' ? view.text : '', view.note].join('\n')).join('\n')
  return sideOf(cleaned(say), ...tables) ?? sideOf(cleaned(others), ...tables) ?? 'ltr'
}

/** half: beside the one before or behind it. heading: words between two groups, without a card. */
export type Place = 'full' | 'half' | 'heading'
/** Half a page is too little for a long text, and for more than a name with one number. */
const LONG = 240, isNarrow = (view: View, tables: Table[]) =>
  view.as === 'text' ? view.text.length <= LONG : view.as !== 'table' || (view.fields.length || tables[view.table - 1]?.head.length || 0) <= 2
/** About how high a view is in half a page, in pixels. */
function highOf(view: View, tables: Table[]): number {
  const title = view.title.trim() ? 60 : 32
  if (view.as === 'text') return title + view.text.split('\n').reduce((sum, line) => sum + Math.ceil((line.length + 1) / 26), 0) * 18
  if (view.as === 'numbers') return title + view.figures.length * 56
  const { data, rows = [] } = tables[view.table - 1] ?? {}, fields = data?.fields ?? [], cells: unknown[][] = data?.rows ?? rows, lines = (count: number) => Math.min(count, view.top || 8)
  if (view.as === 'items') return title + lines(cells.length) * (view.more.length ? 48 : 36)
  if (view.as === 'table') return title + 30 + lines(cells.length) * 27
  // The names below a ring, the bars below each other, or columns beside each other.
  const { mark = 'bar', x = '', y = '', color = '' } = view.layers[0] ?? {}, at = (name: string) => fields.findIndex(field => loose(field.name) === loose(name)), different = (name: string) => new Set(cells.map(row => row[at(name)])).size
  if (mark === 'pie' || mark === 'ring') return 200 + Math.min(different(color), 6) * 24
  return 60 + (isAmount(fields[at(x)]) && !isAmount(fields[at(y)]) ? lines(different(y)) * 27 : 170)
}
/** One number beside a ring with six names would stand in an empty card. Below each other the two need less room. */
function isPair(one: View, other: View, tables: Table[]) {
  const [low, high] = [highOf(one, tables), highOf(other, tables)].sort((a, b) => a - b)
  return low >= high * 0.55
}
const isHeading = (view: View) => view.as === 'text' && !view.text.trim() && !view.note.trim() && !view.tone && !!view.title.trim()
export function placesOf(views: View[], tables: Table[]): Place[] {
  const places = views.map((view): Place => (isHeading(view) ? 'heading' : 'full')), isHalf = (i: number) => views[i]?.width === 'half' && places[i] === 'full' && isNarrow(views[i], tables)
  for (let i = 0; i < views.length; i++) if (isHalf(i) && isHalf(i + 1) && isPair(views[i], views[i + 1], tables)) { places[i] = places[i + 1] = 'half'; i++ }
  return places
}
/** The views line by line: one, or two that stand beside each other. */
export function linesOf(places: Place[]): number[][] {
  const lines: number[][] = []
  for (let i = 0; i < places.length; i++) lines.push(places[i] === 'half' ? [i, ++i] : [i])
  return lines
}

/** The table of a view with the columns that it shows. null: all of them. */
function shownBy(view: View): { table: number; fields: string[] | null } | null {
  switch (view.as) {
    case 'text': return null
    case 'numbers': return { table: view.table, fields: view.figures.flatMap(({ field, of }) => [field, of]) }
    case 'chart': return { table: view.table, fields: drawnFrom(view) }
    case 'items': return { table: view.table, fields: [view.name, view.value, view.bar, view.group, ...view.more] }
    case 'table': return { table: view.table, fields: view.fields.length ? view.fields : null }
  }
}
/**
 * What the tables say about themselves, for each view. Everything is said once on a page, at the first view that shows what it is about: a note
 * that begins with the name of a column explains this column. "and 23 more" is not true here, because every row is shown.
 */
export function notesOf(views: View[], tables: Table[]): string[][] {
  const notes = views.map((): string[] => []), said = new Set(['None.']), shown = views.map(shownBy)
  for (const number of new Set(shown.flatMap(view => view?.table ?? []))) {
    const table = tables[number - 1], isWhole = !!table?.data && table.data.rows.length > table.rows.length, hints = table?.data?.hints ?? []
    for (const note of table?.notes ?? []) if (!hints.includes(note)) {
      const about = table.head.find(head => head.trim() && note.toLowerCase().startsWith(`${head.trim().toLowerCase()} `))
      const at = shown.findIndex(view => view?.table === number && (!about || !view.fields || view.fields.some(field => loose(field) === loose(about))))
      if (at < 0 || said.has(note) || (isWhole && /^and \d+ more/.test(note))) continue
      said.add(note)
      notes[at].push(note)
    }
  }
  return notes
}
/** What stands in the place of a view without rows, when the notes of its table do not say it. */
export const emptyText = (table: Table | undefined) => (!table ? 'There are no numbers for this.' : table.notes.some(note => note !== 'None.') ? '' : 'None.')

// ---------- texts ----------

export type Block = { kind: 'text' | 'head'; text: string } | { kind: 'list'; numbered: boolean; /** The number of its first point. */ start?: number; items: string[] }
const ITEM = /^\s*(?:[-*•–]|(\d{1,2})[.)])\s+/, MARKS = /^#+\s+/
/** The paragraphs, lists and small headings of a text. Some engines mark a heading as in a chat: "## Acme", "**Acme**". */
export function blocksOf(text: string): Block[] {
  const blocks: Block[] = []
  let isOpen = false, counted: { written: string; next: number } | null = null
  for (const line of text.split('\n')) {
    const words = line.trim(), item = ITEM.exec(line), last = blocks[blocks.length - 1]
    if (item) {
      // Some engines write 1. at every point and leave the counting to whoever shows it, also when a point has points of its own below it.
      const numbered = !!item[1], again: number = numbered && last?.kind === 'list' && counted?.written === item[0] ? counted.next : 0, start = numbered ? again || Number(item[1]) : undefined, said = cleaned(line.slice(item[0].length))
      // Any other point that is not the next one begins a list of its own, so it has the number that was written.
      const list = last?.kind === 'list' && last.numbered === numbered && (last.start === undefined || last.start + last.items.length === start) ? last : null
      if (start !== undefined) counted = list && !again ? null : { written: item[0], next: start + 1 }
      if (list) list.items.push(said)
      else blocks.push({ kind: 'list', numbered, start, items: [said] })
    } else if (MARKS.test(words) || /^\*\*[^*]+\*\*:?$/.test(words)) blocks.push({ kind: 'head', text: cleaned(words.replace(MARKS, '')) })
    else if (words && isOpen && last?.kind === 'text') last.text += `\n${cleaned(words)}`
    else if (words) blocks.push({ kind: 'text', text: cleaned(words) })
    isOpen = !!words && blocks[blocks.length - 1]?.kind === 'text'
  }
  return blocks
}
/** Something to send to somebody. */
export const isLong = (text: string) => text.trim().length > 140 || blocksOf(text).length > 1
/** The same words for a mail. */
export const copyOf = (text: string) => text.split('\n').map(line => cleaned(line.replace(MARKS, ''))).join('\n').replace(/\n{3,}/g, '\n\n').trim()
