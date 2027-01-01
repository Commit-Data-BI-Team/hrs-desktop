import { weekday } from '../commitments'
import type { MonthEntries } from '../monthLoader'
import type { InsightRow } from '../personalInsights'
import type { Route } from '../smartLog'
import { fold } from '../teamView'

// The reports that Botti looks at. Minutes and YYYY-MM-DD, no clock.

const NONE = 'No customer'
/** The reports of these months up to today, oldest first. What is reported for later days counts nowhere yet. */
export const rowsOf = (entries: MonthEntries, months: string[], today: string): InsightRow[] =>
  months.flatMap(month => {
    const entry = entries[month]
    return entry?.state === 'ready' ? entry.data.rows.filter(row => row.date <= today && row.minutes > 0).map(row => (row.customer.trim() ? row : { ...row, customer: NONE })) : []
  }).sort((a, b) => a.date.localeCompare(b.date) || (a.from ?? '').localeCompare(b.from ?? ''))

/** Who the hours went to, the one with the most first. */
export function customersOf(rows: InsightRow[]): string[] {
  const hours = new Map<string, number>()
  for (const { customer, minutes } of rows) hours.set(customer, (hours.get(customer) ?? 0) + minutes)
  return [...hours].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([customer]) => customer)
}

/** The tasks of these reports that HRS does not offer any more, such as closed ones. A question can name them, too. Nothing is ever logged on them. */
export function pastRoutes(rows: InsightRow[], routes: Route[], shown: (customer: string) => string): Route[] {
  const keyOf = (...names: string[]) => names.map(name => fold(name)).join('\n'), known = new Set(routes.map(route => keyOf(route.customerName, route.projectName, route.name)))
  return rows.flatMap(({ customer, project, task = '', taskId = 0 }) => {
    const key = keyOf(customer, project, task)
    if (known.has(key) || customer === NONE) return []
    known.add(key)
    return [{ id: `past ${key}`, taskId, taskValue: '', name: task || project, projectName: project, customerName: customer, alias: shown(customer), issue: '', label: task || project }]
  })
}

/** The first day of its week, a Sunday. */
export const weekOf = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) - weekday(date) * 86_400_000).toISOString().slice(0, 10)
