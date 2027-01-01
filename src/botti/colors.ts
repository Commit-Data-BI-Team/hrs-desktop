import type { InsightRow } from '../personalInsights'

// A customer has one colour everywhere on the screen of Botti. There are five that everybody can tell apart (docs/DESIGN.md);
// the customers after the fifth share a grey.

const SLOTS = 5
/** customer → 1…5, 0 for the grey one. */
export type Slots = Readonly<Record<string, number>>
/** The customers with the most hours get the colours. known: those of before stay, so that nothing changes its colour while months arrive. */
export function slotsOf(rows: InsightRow[], known: Slots = {}): Slots {
  const hours = new Map<string, number>()
  for (const { customer, minutes, category } of rows) if (category === 'client') hours.set(customer, (hours.get(customer) ?? 0) + minutes)
  const slots: Record<string, number> = {}, taken = new Set<number>()
  for (const customer of hours.keys()) if (known[customer]) { slots[customer] = known[customer]; taken.add(known[customer]) }
  const free = Array.from({ length: SLOTS }, (_, i) => i + 1).filter(slot => !taken.has(slot))
  for (const [customer] of [...hours].filter(([customer]) => !slots[customer]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) slots[customer] = free.shift() ?? 0
  return slots
}
export const colorOf = (slots: Slots, customer: string) => (slots[customer] ? `var(--bo-${slots[customer]})` : 'var(--bo-rest)')
