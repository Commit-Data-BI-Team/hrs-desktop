import * as XLSX from 'xlsx'
import { clock } from './clock'
import { employeeKey, employeeLabels, getSharedProjectKey } from './sharedProjects'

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

type Cell = string | number | { t: 'n'; v: number; z: string }
// Excel, Numbers and Sheets count in days from 30 December 1899. The numbers are made from the written date and time, never
// from a moment, so no time zone and no change of the clock can move them.
const numberCell = (v: number, z: string): Cell => ({ t: 'n', v, z })
const dayNumber = (year: number, month: number, day: number) => (Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / 86_400_000
/** One report. A total stays written out: the preview of a Mac shows the number of 60:15 hours as 12:15. */
const duration = (minutes: number) => numberCell(Math.max(0, minutes) / 1440, '[h]:mm')
/** Not rounded, so that the rows add up to the total. */
const decimalHours = (minutes: number) => numberCell(Math.max(0, minutes) / 60, '0.00')

function dateCell(date: string): Cell {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  return parts ? numberCell(dayNumber(Number(parts[1]), Number(parts[2]), Number(parts[3])), 'yyyy-mm-dd') : date
}

function timeCell(value: string): Cell {
  const time = cleanTime(value)
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return time
  return numberCell((Number(time.slice(0, 2)) * 60 + Number(time.slice(3))) / 1440, 'hh:mm')
}

/** This moment on the clock of the person who exports. */
const localTime = (at: Date) =>
  numberCell(dayNumber(at.getFullYear(), at.getMonth() + 1, at.getDate()) + (at.getHours() * 60 + at.getMinutes()) / 1440, 'yyyy-mm-dd hh:mm')

function cleanTime(value: string) {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})/)
  if (!match) return value.trim()
  return `${match[1].padStart(2, '0')}:${match[2]}`
}

export function sanitizeReportFilePart(value: string) {
  return (
    value
      .normalize('NFKC')
      .trim()
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[.-]+|[.-]+$/g, '')
      .slice(0, 80) || 'customer'
  )
}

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

  const detailHeaders = [
    'Date',
    'Day',
    'Employee',
    'Customer',
    'Project',
    'Task',
    'From',
    'To',
    'Duration',
    'Decimal hours',
    'Comment',
    'Reporting from',
    'Source'
  ]
  const detailRows = rows.map(row => {
    const parsedDate = new Date(`${row.date}T12:00:00`)
    const day = Number.isNaN(parsedDate.valueOf())
      ? ''
      : parsedDate.toLocaleDateString('en-US', { weekday: 'long' })
    return [
      dateCell(row.date),
      day,
      row.employee,
      row.customer,
      row.project,
      row.task,
      timeCell(row.fromTime),
      timeCell(row.toTime),
      duration(row.minutes),
      decimalHours(row.minutes),
      row.comment,
      row.reportingFrom,
      row.source
    ]
  })
  const detailTotalRow = [
    'TOTAL',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    clock(totalMinutes),
    decimalHours(totalMinutes),
    '',
    '',
    ''
  ]

  const summaryData: Cell[][] = [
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
  summaryData.push(detailHeaders, ...detailRows, detailTotalRow)
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryData)
  summarySheet['!cols'] = [
    { wch: 12 },
    { wch: 18 },
    { wch: 24 },
    { wch: 26 },
    { wch: 28 },
    { wch: 30 },
    { wch: 9 },
    { wch: 9 },
    { wch: 11 },
    { wch: 14 },
    { wch: 55 },
    { wch: 18 },
    { wch: 18 }
  ]
  if (rows.length) {
    summarySheet['!autofilter'] = {
      ref: `A${summaryDailyHeaderRow}:M${summaryDailyHeaderRow + rows.length}`
    }
  }
  const detailsSheet = XLSX.utils.aoa_to_sheet([detailHeaders, ...detailRows, detailTotalRow])
  detailsSheet['!cols'] = [
    { wch: 12 },
    { wch: 12 },
    { wch: 24 },
    { wch: 26 },
    { wch: 28 },
    { wch: 30 },
    { wch: 9 },
    { wch: 9 },
    { wch: 11 },
    { wch: 14 },
    { wch: 55 },
    { wch: 18 },
    { wch: 18 }
  ]
  if (rows.length) {
    detailsSheet['!autofilter'] = { ref: `A1:M${rows.length + 1}` }
  }

  const workbook = XLSX.utils.book_new()
  workbook.Props = {
    Title: `HRS Desktop report ${options.monthKey}`,
    Subject: options.customer
      ? `Detailed hours for ${options.customer}`
      : `Detailed monthly hours for ${options.monthLabel}`,
    Author: 'HRS Desktop',
    CreatedDate: generatedAt
  }
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary')
  XLSX.utils.book_append_sheet(workbook, detailsSheet, 'Detailed hours')
  return XLSX.write(workbook, { bookType: 'xlsx', type: 'base64', compression: true })
}
