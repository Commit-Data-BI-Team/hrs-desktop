import type { Figure, Layer, Mark, View } from './page'

// The views of a page that no engine composed. Whoever makes one says only what matters, and the rest is empty.

type Of<As extends View['as']> = Extract<View, { as: As }>
/** What every view has: the title and the number of its table, and mostly nothing more. */
export type Card = { title: string; table: number; note?: string; width?: View['width'] }
const whole = { note: '', width: 'full' as const }

export const layer = (mark: Mark, places: Partial<Layer>): Layer => ({ mark, x: '', y: '', x2: '', color: '', size: '', label: '', stack: '', ...places })
export const chart = (card: Card, layers: Layer[], more: Partial<Of<'chart'>> = {}): Of<'chart'> => ({ as: 'chart', ...whole, ...card, layers, facet: '', sort: '', top: 0, lines: [], near: [], ...more })
export const items = (card: Card, name: string, more: Partial<Of<'items'>> = {}): Of<'items'> => ({ as: 'items', ...whole, ...card, name, more: [], value: '', bar: '', group: '', sort: '', top: 0, ...more })
/** of: the field with the whole. The field itself means its own sum. */
export const figure = (name: string, row: string, field: string, of = ''): Figure => ({ name, row, field, of })
/** Four of them fit beside each other. */
export const numbers = (card: Card, figures: Figure[]): Of<'numbers'> => ({ as: 'numbers', ...whole, ...card, figures: figures.slice(0, 4) })
export const exact = (card: Card): Of<'table'> => ({ as: 'table', ...whole, ...card, fields: [], sort: '', top: 0 })
