import { budgetsFor, CAP, isCap, type Spent } from '../../ai/look/caps'
import { placeName } from '../../ai/look/choose'
import { when } from '../../ai/tables'
import { clock } from '../../clock'
import type { Dig } from '../page'
import { asQuery, draft, none, type Asked, type Draft } from './draft'
import { amount, CUSTOMER, PROJECT, TASK } from './reports'
import { listed, type Col } from './sheet'

// The hour budgets of projects and tasks and the goals of the person: a row for each of them, the fullest first.

const [CAPPED, USED, LEFT, PERCENT] = CAP
/** A task has its hours out of the budget of its project, so several of them are never one sum. */
const single: Partial<Col<Spent>> = { adds: false, total: () => null }
const stateOf = (budget: Spent) => (!isCap(budget) ? budget.status!.toLowerCase() : budget.spent === null ? null : budget.spent > budget.minutes ? 'over' : 'within')

export async function capsOf(q: Dig, { source, read }: Asked): Promise<Draft> {
  const { title, spans, rows, notes } = await budgetsFor(asQuery(q), source, read), hasGoal = rows.some(row => !isCap(row))
  if (!rows.length) return none(title, notes)
  const cols: Col<Spent>[] = [
    { ...PROJECT, cell: row => placeName(row, source) }, ...(rows.some(({ task }) => task) ? [{ ...TASK, cell: ({ task }: Spent) => task || null }] : []), { name: 'Kind', kind: 'name', cell: ({ kind }) => kind },
    ...(hasGoal ? [{ name: 'Month', kind: 'month', cell: ({ month }) => (month ? `${month}-01` : null) } satisfies Col<Spent>] : []), { name: 'State', kind: 'name', cell: stateOf },
    amount(CAPPED, 'hours', { ...single, name: 'Cap' }), amount(USED, 'hours', single), amount(LEFT, 'hours', { ...single, words: left => (left === null ? '—' : Number(left) < 0 ? `${clock(-Number(left))} over` : clock(Number(left))) }), amount(PERCENT, 'percent', single),
    ...spans.map((span, i): Col<Spent> => ({ name: when(span), kind: 'hours', ...single, cell: ({ inTime }) => inTime[i] })), { ...CUSTOMER, quiet: true, cell: ({ customer }) => source.shown(customer) }
  ]
  return draft({ title, notes, ...listed(rows, cols) }, q, source.today)
}
