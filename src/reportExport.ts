import { clock } from './clock'
import { employeeKey, employeeLabels, getSharedProjectKey } from './sharedProjects'
import { cleanTime, dateCell, decimalHours, duration, filePart, localTime, rowsOf, sheetOf, timeCell, weekdayOf, workbookBase64, type SheetCell } from './workbook'

export type DetailedReportEntry = {
  date: string
  employeeId?: string | null
  employee: string
  customer: string
  rawCustomer: string
  project: string
  task: string
  minutes: number
  hoursHHMM: string
  fromTime: string
  toTime: string
  comment: string
  reportingFrom: string
  source: string
}

export type DetailedReportWorkbookOptions = {
  monthKey: string
  monthLabel: string
  customer?: string | null
  generatedAt?: Date
}

export const sanitizeReportFilePart = (value: string) => filePart(value, '-', 'customer')

export function buildDetailedReportWorkbookBase64(
  entries: DetailedReportEntry[],
  options: DetailedReportWorkbookOptions
) {
  // Two people of one name are two lines of the summary, with their employee numbers as on the Team screen.
  const names = employeeLabels(entries)
  // HRS can spell one customer or project in two ways. The file has the first spelling only, so its filters find all of it.
  const spelling = new Map<string, string>()
  const spelled = (key: string, name: string) => {
    if (!spelling.has(key)) spelling.set(key, name)
    return spelling.get(key) as string
  }
  const rows = entries.map(row => {
    const key = getSharedProjectKey(row.rawCustomer, row.project)
    return { ...row, employee: names.get(employeeKey(row)) ?? row.employee, customer: spelled(key.split('\u0000')[0], row.customer), project: spelled(key, row.project) }
  }).sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      cleanTime(a.fromTime).localeCompare(cleanTime(b.fromTime)) ||
      a.employee.localeCompare(b.employee) ||
      a.customer.localeCompare(b.customer) ||
      a.project.localeCompare(b.project) ||
      a.task.localeCompare(b.task)
  )
  const totalMinutes = rows.reduce((sum, row) => sum + Math.max(0, row.minutes), 0)
  const generatedAt = options.generatedAt ?? new Date()
  const sources = Array.from(new Set(rows.map(row => row.source).filter(Boolean))).sort()

  const summaryGroups = new Map<
    string,
    { customer: string; project: string; employee: string; entries: number; minutes: number }
  >()
  for (const row of rows) {
    const key = `${getSharedProjectKey(row.rawCustomer, row.project)}\u0000${row.employee}`
    const current = summaryGroups.get(key) ?? {
      customer: row.customer,
      project: row.project,
      employee: row.employee,
      entries: 0,
      minutes: 0
    }
    current.entries += 1
    current.minutes += Math.max(0, row.minutes)
    summaryGroups.set(key, current)
  }

  const groupedRows = Array.from(summaryGroups.values()).sort(
    (a, b) =>
      a.customer.localeCompare(b.customer) ||
      a.project.localeCompare(b.project) ||
      a.employee.localeCompare(b.employee)
  )

  const columns = [
    { name: 'Date', width: 12 },
    { name: 'Day', width: 12 },
    { name: 'Employee', width: 24 },
    { name: 'Customer', width: 26 },
    { name: 'Project', width: 28 },
    { name: 'Task', width: 30 },
    { name: 'From', width: 9 },
    { name: 'To', width: 9 },
    { name: 'Duration', width: 11 },
    { name: 'Decimal hours', width: 14 },
    { name: 'Comment', width: 55 },
    { name: 'Reporting from', width: 18 },
    { name: 'Source', width: 18 }
  ]
  const detailRows = rows.map(row => [
    dateCell(row.date),
    weekdayOf(row.date),
    row.employee,
    row.customer,
    row.project,
    row.task,
    timeCell(row.fromTime),
    timeCell(row.toTime),
    duration(row.minutes),
    decimalHours(Math.max(0, row.minutes)),
    row.comment,
    row.reportingFrom,
    row.source
  ])
  const total = ['TOTAL', '', '', '', '', '', '', '', clock(totalMinutes), decimalHours(totalMinutes), '', '', '']

  const summaryData: SheetCell[][] = [
    ['HRS Desktop detailed report'],
    ['Month', options.monthLabel],
    ['Scope', options.customer ? 'Customer' : 'All customers'],
    ['Customer', options.customer ?? 'All customers'],
    ['Employees', new Set(rows.map(employeeKey)).size],
    ['Entries', rows.length],
    ['Total duration', clock(totalMinutes)],
    ['Total decimal hours', decimalHours(totalMinutes)],
    ['Generated', localTime(generatedAt)],
    ['Sources', sources.join(', ')],
    [],
    ['Aggregated totals'],
    ['Customer', 'Project', 'Employee', 'Entries', 'Duration', 'Decimal hours'],
    ...groupedRows.map(row => [
      row.customer,
      row.project,
      row.employee,
      row.entries,
      clock(row.minutes),
      decimalHours(row.minutes)
    ]),
    ['TOTAL', '', '', rows.length, clock(totalMinutes), decimalHours(totalMinutes)],
    [],
    ['Daily row data']
  ]
  const summaryDailyHeaderRow = summaryData.length + 1
  summaryData.push(columns.map(({ name }) => name), ...detailRows, total)
  const summarySheet = rowsOf(summaryData)
  // The second column has the names of the projects, too.
  summarySheet['!cols'] = columns.map(({ width }, i) => ({ wch: i === 1 ? 18 : width }))
  if (rows.length) {
    summarySheet['!autofilter'] = {
      ref: `A${summaryDailyHeaderRow}:M${summaryDailyHeaderRow + rows.length}`
    }
  }

  return workbookBase64([['Summary', summarySheet], ['Detailed hours', sheetOf({ columns, rows: detailRows, total })]], {
    Title: `HRS Desktop report ${options.monthKey}`,
    Subject: options.customer
      ? `Detailed hours for ${options.customer}`
      : `Detailed monthly hours for ${options.monthLabel}`,
    CreatedDate: generatedAt
  })
}
