import { expect, test } from '@playwright/test'
import * as XLSX from 'xlsx'
import {
  buildDetailedReportWorkbookBase64,
  sanitizeReportFilePart,
  type DetailedReportEntry
} from '../../src/reportExport'

const rows: DetailedReportEntry[] = [
  {
    date: '2026-09-03',
    employee: 'Eden Levi',
    customer: 'Telos',
    rawCustomer: 'Telos',
    project: 'Price transparency',
    task: 'Monthly report',
    minutes: 90,
    hoursHHMM: '01:30',
    fromTime: '09:00:00',
    toTime: '10:30:00',
    comment: 'Prepared the customer report',
    reportingFrom: 'OFFICE',
    source: 'hrs'
  },
  {
    date: '2026-09-04',
    employee: 'Chen Aharon',
    customer: 'Telos',
    rawCustomer: 'Telos',
    project: 'Price transparency',
    task: 'QA',
    minutes: 60,
    hoursHHMM: '01:00',
    fromTime: '11:15',
    toTime: '12:15',
    comment: 'בדיקות ותיקונים',
    reportingFrom: 'HOME',
    source: 'supabase'
  }
]

/** What a person sees in the cells. */
const shown = (sheet: XLSX.WorkSheet) => XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: '' })
const book = (entries: DetailedReportEntry[], generatedAt = new Date('2026-12-27T08:00:05Z')) =>
  XLSX.read(buildDetailedReportWorkbookBase64(entries, { monthKey: '2026-12', monthLabel: 'December 2026', generatedAt }), { type: 'base64', cellNF: true })
const entry = (date: string, from: string, to: string, change: Partial<DetailedReportEntry> = {}): DetailedReportEntry => ({
  date, employeeId: '11', employee: 'Dana Example', customer: 'Acme Labs', rawCustomer: 'Acme Labs', project: 'Website', task: 'Review',
  minutes: Number(to.slice(0, 2)) * 60 + Number(to.slice(3, 5)) - Number(from.slice(0, 2)) * 60 - Number(from.slice(3, 5)),
  hoursHHMM: '', fromTime: from, toTime: to, comment: 'Ledger', reportingFrom: 'OFFICE', source: 'hrs', ...change
})

test('dates, times and durations are numbers with a format, so that Excel can sort, group and add them up', () => {
  const sheet = book([entry('2026-12-01', '09:00:00', '12:10:00')]).Sheets['Detailed hours']
  expect(sheet.A2).toMatchObject({ t: 'n', v: 46357, z: 'yyyy-mm-dd', w: '2026-12-01' })
  expect(sheet.G2).toMatchObject({ t: 'n', v: 0.375, z: 'hh:mm', w: '09:00' })
  expect(sheet.H2).toMatchObject({ t: 'n', z: 'hh:mm', w: '12:10' })
  expect(sheet.I2).toMatchObject({ t: 'n', v: 190 / 1440, z: '[h]:mm', w: '3:10' })
  expect(sheet.J2).toMatchObject({ t: 'n', v: 190 / 60, z: '0.00', w: '3.17' })
  // The end of a day is not its beginning, and what HRS did not say stays empty.
  expect(book([entry('2026-12-01', '20:00', '24:00')]).Sheets['Detailed hours'].H2.v).toBe('24:00')
  const total = book([entry('2026-12-01', '09:00', '18:00', { fromTime: '', toTime: '' })]).Sheets['Detailed hours']
  expect([total.G2?.v ?? '', total.H2?.v ?? '', total.I2.w]).toEqual(['', '', '9:00'])
})

test('the rows add up to the total line, and a total of more than a day is written out for every reader', () => {
  const rows = Array.from({ length: 35 }, (_, index) => entry(`2026-12-${String(index % 28 + 1).padStart(2, '0')}`, '09:00', ['12:10', '13:41', '13:50'][index % 3], { task: `Task ${index}` }))
  const minutes = rows.reduce((sum, row) => sum + row.minutes, 0)
  const { Summary, 'Detailed hours': details } = book(rows).Sheets
  const column = (name: string) => rows.map((_, index) => details[name + (index + 2)].v as number).reduce((sum, value) => sum + value, 0)
  const text = `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
  expect(minutes).toBeGreaterThan(100 * 60)
  expect(column('I') * 1440).toBeCloseTo(minutes, 8)
  expect(column('J')).toBeCloseTo(details.J37.v, 10)
  // The preview of a Mac shows a number of 60:15 hours as 12:15, so the totals are text. Their decimal hours are numbers.
  for (const [duration, hours] of [[details.I37, details.J37], [Summary.B7, Summary.B8]]) {
    expect(duration).toMatchObject({ t: 's', v: text })
    expect(hours).toMatchObject({ t: 'n', v: minutes / 60, z: '0.00', w: (minutes / 60).toFixed(2) })
  }
  expect(details.A37.v).toBe('TOTAL')
})

test('no time zone and no change of the clock moves a day or an hour', () => {
  const zone = process.env.TZ
  const days = ['2026-03-26', '2026-03-27', '2026-03-28', '2026-10-24', '2026-10-25', '2026-10-26', '2026-12-31', '2027-01-01']
  try {
    // Israel changes the clock on 27 March and 25 October 2026.
    for (const [name, generated] of [['Asia/Jerusalem', '2026-12-27 10:00'], ['UTC', '2026-12-27 08:00'], ['America/New_York', '2026-12-27 03:00'], ['Pacific/Auckland', '2026-12-27 21:00'], ['Pacific/Honolulu', '2026-12-26 22:00']]) {
      process.env.TZ = name
      expect(new Date('2026-12-27T08:00:00Z').getHours(), name).toBe(Number(generated.slice(11, 13)))
      const { Summary, 'Detailed hours': details } = book(days.map(day => entry(day, '00:30', '02:30'))).Sheets
      expect(shown(details).slice(1, -1).map(row => [row[0], row[1], row[6], row[7], row[8]]), name).toEqual(days.map((day, index) =>
        [day, ['Thursday', 'Friday', 'Saturday', 'Saturday', 'Sunday', 'Monday', 'Thursday', 'Friday'][index], '00:30', '02:30', '2:00']))
      expect(days.map((_, index) => details[`A${index + 2}`].v)).toEqual([46107, 46108, 46109, 46319, 46320, 46321, 46387, 46388])
      expect([Summary.A9.v, Summary.B9.t, Summary.B9.w], name).toEqual(['Generated', 'n', generated])
    }
  } finally {
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  }
})

test('a customer or project that HRS spells in two ways has one line and one name', () => {
  const two = { customer: 'acme  labs', rawCustomer: 'acme  labs', project: 'WebSite' }
  const { Summary, 'Detailed hours': details } = book([
    entry('2026-12-02', '09:00', '15:00'), entry('2026-12-01', '09:00', '12:00', two), entry('2026-12-03', '09:00', '10:00', { customer: 'Orchid Labs', rawCustomer: 'Orchid Labs' })
  ]).Sheets
  const summary = shown(Summary), first = summary.findIndex(row => row[0] === 'Aggregated totals') + 2
  expect(summary.slice(first, first + 3).map(row => row.slice(0, 5))).toEqual([
    ['Acme Labs', 'Website', 'Dana Example', '2', '9:00'], ['Orchid Labs', 'Website', 'Dana Example', '1', '1:00'], ['TOTAL', '', '', '3', '10:00']
  ])
  expect(shown(details).slice(1, -1).map(row => row.slice(3, 5))).toEqual([['Acme Labs', 'Website'], ['Acme Labs', 'Website'], ['Orchid Labs', 'Website']])
})

test('builds a detailed monthly workbook with times, comments, and totals', () => {
  const content = buildDetailedReportWorkbookBase64(rows, {
    monthKey: '2026-09',
    monthLabel: 'September 2026',
    generatedAt: new Date('2026-09-06T08:00:00Z')
  })
  const workbook = XLSX.read(content, { type: 'base64' })

  expect(workbook.SheetNames).toEqual(['Summary', 'Detailed hours'])
  const summary = XLSX.utils.sheet_to_json<Array<string | number>>(workbook.Sheets.Summary, {
    header: 1,
    raw: true
  })
  const dailyLabelIndex = summary.findIndex(row => row[0] === 'Daily row data')
  expect(dailyLabelIndex).toBeGreaterThan(-1)
  expect(summary[dailyLabelIndex + 1]).toEqual([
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
  ])
  expect(shown(workbook.Sheets.Summary)[dailyLabelIndex + 2]).toContain('2026-09-03')
  expect(summary[dailyLabelIndex + 2]).toContain('Prepared the customer report')
  expect(shown(workbook.Sheets.Summary)[dailyLabelIndex + 3]).toContain('2026-09-04')
  expect(summary[dailyLabelIndex + 3]).toContain('בדיקות ותיקונים')

  const details = XLSX.utils.sheet_to_json<Array<string | number>>(
    workbook.Sheets['Detailed hours'],
    { header: 1, raw: true }
  )
  expect(details[0]).toEqual([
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
  ])
  expect(details[1]).toContain('Prepared the customer report')
  expect(shown(workbook.Sheets['Detailed hours'])[1]).toContain('09:00')
  expect(details[2]).toContain('בדיקות ותיקונים')
  expect(shown(workbook.Sheets['Detailed hours']).at(-1)).toContain('2:30')
})

test('creates safe cross-platform customer filenames', () => {
  expect(sanitizeReportFilePart(' Telos: Prices / Hours? ')).toBe('Telos-Prices-Hours')
  expect(sanitizeReportFilePart('ביקורופא')).toBe('ביקורופא')
})
