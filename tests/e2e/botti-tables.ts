import type { Table } from '../../src/ai/contract'
import { dayWords } from '../../src/allocationDates'
import { dig } from '../../src/botti/dig'
import type { Cell, Data, Dig, Field } from '../../src/botti/page'
import { clock } from '../../src/clock'
import { worldOf } from '../ai/botti-world'
import { TODAY } from './botti-data'

// The tables of a page of Botti: what the app itself says about the invented months, and small ones for what these months do not have.

export const DECEMBER = { from: '2026-12-01' }, QUARTER = { from: '2026-10-01' }, HALF = { from: '2026-07-01' }
const ASK: Dig = { about: 'reports', ...DECEMBER, to: TODAY, versusFrom: '', versusTo: '', customers: [], projects: [], tasks: [], people: [], words: '', by: '', split: '', groups: [], only: '', list: false, calc: [] }
/** What the app looks up for these questions. They are about December, unless they say otherwise. */
export const lookUp = (...looks: Partial<Dig>[]) => dig(looks.map(look => ({ ...ASK, ...look })), worldOf(), null)

/** A table by hand. A cell with two values has its words and what they stand for. */
export function plain(title: string, fields: Field[], cells: (Cell | [text: string, value: Cell])[][], { total = [], notes = [], ...more }: Partial<Pick<Table, 'total' | 'notes'>> & Omit<Partial<Data>, 'fields' | 'rows'> = {}): Table {
  const words = (cell: Cell, { kind }: Field) => (cell === null ? '—' : kind === 'hours' ? clock(Number(cell)) : kind === 'percent' ? `${cell}%` : kind === 'day' ? dayWords(String(cell), TODAY) : String(cell))
  return { title, head: fields.map(({ name }) => name), rows: cells.map(row => row.map((cell, i) => (Array.isArray(cell) ? cell[0] : words(cell, fields[i])))), total, notes, data: { fields, rows: cells.map(row => row.map(cell => (Array.isArray(cell) ? cell[1] : cell))), ...more } }
}
