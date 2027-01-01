import type { Table } from '../../ai/contract'
import { lineOf } from '../../ai/look/read'
import { several } from '../../ai/tables'
import { fold } from '../../teamView'
import type { Matters, Sorted } from '../dig'
import type { Behind, Sorting } from '../page'
import { isNotSorted } from './by'
import { counted, type Asked } from './draft'
import { plainName } from './own'
import { behindOf } from './reports'

// The categories that an engine made for the rows of a table. They are kept by what the rows are about and not by their numbers, so they
// hold for any other time, too.

/** Fields that can stand beside the categories in one table. */
const TAKEN = ['Customer', 'Project', 'Task', 'Comment', 'Meeting', 'Matter', 'Work', 'Began', 'Person', 'Kind', 'State', 'Day', 'Week', 'Month', 'Weekday', 'Hour', 'Time', 'From', 'To', 'Hours', 'Share', 'Of all hours', 'Reports', 'Meetings', 'To report', 'People', 'Customers', 'Projects', 'Tasks', 'To do', 'Who', 'Until', 'Answered', 'Asked', 'Subject', 'Days', 'Per day', 'First', 'Last', 'Since', 'Steps', 'After', 'Comes again', 'Compared with', 'Difference', 'Percent', 'Total', 'Other', 'Earlier', 'No.'].map(plainName)

/** A report by what stands in it. */
const reportKey = ({ date, minutes, customer, project, task, comment }: Behind) => ['report', date, minutes, ...[customer, project, task, comment].map(fold)].join('\n')
/** A matter that began earlier has another id in a longer time. It is the same one when it has a report that was sorted with it. */
export function sortedIn(sorted: Sorted | null, { rows, all: { threads, of } }: Matters, source: Asked['source']): Sorted | null {
  if (sorted?.of !== 'thread') return sorted
  const groupOf = new Map(sorted.groupOf), behind = behindOf(source)
  rows.forEach((row, i) => {
    const id = threads[of[i]]?.id, [report] = behind(lineOf({ category: 'unknown', meeting: false, ...row })), group = sorted.groupOf.get(reportKey(report))
    if (id && group && !groupOf.has(id)) groupOf.set(id, group)
  })
  return { ...sorted, groupOf }
}

/** A string says for the engine what is wrong. */
export function sortBy({ table: number, name, groups }: Sorting, tables: Table[]): Sorted | string {
  const table = tables[number - 1], keys = table?.data?.keys, wrong: string[] = []
  if (!table) return `There is no table ${number}, so nothing was sorted.`
  if (keys?.length !== 1 || keys[0].of === 'group') return `Table ${number} cannot be sorted, because its rows are not single customers, projects, tasks, pieces of work, matters or tasks from the mail. Look by one of them first.`
  const [{ of, all }] = keys, places = new Map<number, string>(), groupOf = new Map<string, string>(), names = new Map<string, string>()
  if (!name.trim()) wrong.push('The categories have no name.')
  for (const { name: said, rows } of groups) {
    const label = said.trim(), group = names.get(fold(label)) ?? label
    names.set(fold(label), group)
    if (!label) { wrong.push('A category has no name.'); continue }
    const isRow = (row: number) => row >= 1 && row <= all.length, missing = [...new Set(rows.filter(row => !isRow(row)))]
    if (missing.length) wrong.push(`Table ${number} has no row ${several(missing.map(String), 5)}. It has ${counted(all.length, of)}.`)
    // This is what a row without a category is called anyway.
    if (isNotSorted(label)) continue
    for (const row of rows) if (isRow(row)) {
      const before = places.get(row)
      if (before !== undefined && before !== group) wrong.push(`Row ${row} is in "${before}" and in "${group}".`)
      places.set(row, before ?? group)
      groupOf.set(all[row - 1], before ?? group)
      if (of === 'thread') for (const report of table.data!.behind?.[row - 1] ?? []) groupOf.set(reportKey(report.whole ?? report), before ?? group)
    }
  }
  if (!wrong.length && !groupOf.size) wrong.push('No row is in a category.')
  return wrong.length ? `Nothing was sorted. ${[...new Set(wrong)].slice(0, 6).join(' ')}` : { name: TAKEN.includes(plainName(name)) ? `${name.trim()} group` : name.trim(), of, groupOf }
}
