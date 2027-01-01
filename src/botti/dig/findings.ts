import { spansOf } from '../../ai/tables'
import type { Dig, Finding } from '../page'
import { draft, none, type Asked, type Draft } from './draft'
import { listed, written, type Col } from './sheet'

// What stands out in the month that is shown. The app finds it by itself, the most important first.

export async function findingsOf(q: Dig, { source, read }: Asked): Promise<Draft> {
  const title = 'What stands out'
  if (!source.findings) return none(title, ['What stands out is not known here.'])
  const found = await source.findings().catch(() => undefined)
  if (!found) return none(title, [found === null ? 'What stands out is not known yet: the month is still being read.' : 'What stands out did not load.'])
  // Of a month that did not load nothing stands out either.
  const { lost } = found.length ? { lost: [] } : await read.months(spansOf(q, source.today)[0])
  if (lost.length) return none(title, lost)
  // Each of them has a number of its own kind, so the numbers are words here.
  const words = (of: 'value' | 'before') => (finding: Finding) => (finding[of] === null ? null : written({ name: '', kind: finding.kind }, finding[of], source.today)), cols: Col<Finding>[] = [
    { name: 'Finding', kind: 'text', cell: ({ text }) => text }, { name: 'Now', kind: 'text', cell: words('value') }, { name: 'Before', kind: 'text', cell: words('before') }, { name: 'Day', kind: 'day', cell: ({ day }) => day || null }, { name: 'Weight', kind: 'number', adds: false, quiet: true, cell: ({ weight }) => weight }
  ]
  return draft({ title, notes: [], extra: rows => ({ asks: rows.map(({ items: [{ question }] }) => question) }), ...listed([...found].sort((a, b) => b.weight - a.weight), cols) }, q, source.today)
}
