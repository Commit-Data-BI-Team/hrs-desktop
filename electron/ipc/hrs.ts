import { app, BrowserWindow, ipcMain, powerMonitor, session, Session } from 'electron'
import dayjs from 'dayjs'
import { createHash } from 'node:crypto'
import { adminSessionLogin, employeeFromSelfPage, employeeFromSelfPayload, isSignedInAs, namesOne, selectSessionEmployee } from '../hrs/employeeIdentity'
import { assertValidDay, needsDayDetails, resolveDayRows, type DayRow, withTimes } from '../../src/dayIntegrity'
import { NoAnswer, RejectedWrite, writeDay, written } from '../hrs/dayWriter'
import { discardLegacyHrsTokens, clearCustomAuth, getCustomAuth, setCustomAuth } from '../hrs/config'
import { clearHrsCredentials, getHrsCredentials, setHrsCredentials } from '../hrs/credentials'
import { emptyMail, mailIsFor } from '../mail/empty'
import {
  validateDate,
  validateExactObject,
  validateNumberRange,
  validateStringLength
} from '../utils/validation'

const HRS_ORIGIN = 'https://hrs.comm-it.co.il'
const ADMIN_KEY_URL = `${HRS_ORIGIN}/admin/reactuserreporting/`
const EMPLOYEE_ADMIN_URL = `${HRS_ORIGIN}/admin/sysmanage/employee/`
const HRS_CACHE_TTL_MS = 5 * 60 * 1000
const HRS_E2E = !app.isPackaged && process.env.HRS_E2E === '1'
const TIME_HHMM_REGEX = /^(?:[01]?\d|2[0-3]):[0-5]\d$/
const HOURS_HHMM_REGEX = /^\d{1,2}:[0-5]\d$/
const MAX_SAFE_ENTITY_ID = 1_000_000_000

type EmployeeAdminItem = {
  id: string
  priorityId: string
  fullName: string
  role: string
  internalId: string
  username: string
  email: string
  phone: string
  pnl: string
  nextPnl: string
  userRoles: string
  reportsTo: string
  positionType: string
  maximumHours: string
  isSubContractor: boolean
  isActive: boolean
  href: string
}

type EmployeeAccessResult = {
  hasAccess: boolean
  hasEmployees: boolean
  currentEmployeeName: string | null
  currentEmployee: EmployeeAdminItem | null
  employees: EmployeeAdminItem[]
  allEmployeesCount: number
  source: 'directReports' | 'accessibleRows' | 'none'
}

type HrsIdentity = {
  employeeId: string | null
  employeeName: string | null
  email: string | null
  username: string | null
  source: 'employee_admin' | 'api_payload' | 'html' | 'credentials' | 'none'
}

type EmployeeHoursEntry = {
  date: string
  employee: string
  customer: string
  task: string
  milestone: string
  hoursHHMM: string
  minutes: number
  rawValue: string
  taskId: string | null
}

type EmployeeHoursDay = {
  date: string
  totalMinutes: number
  entries: EmployeeHoursEntry[]
}

type EmployeeHoursReport = {
  employeeId: string
  employeeName: string
  fromDate: string
  toDate: string
  customerId: string
  customerOptions: Array<{ value: string; label: string }>
  dateColumns: string[]
  days: EmployeeHoursDay[]
  entries: EmployeeHoursEntry[]
  totalMinutes: number
  sourceUrl: string
  fetchedAt: string
}

const E2E_TASKS = [
  {
    taskId: 101,
    taskName: 'Design sync',
    customerName: 'Acme Labs',
    projectName: 'Website revamp',
    projectInstance: 'Website revamp',
    reporting_mode: 'FROM_TO',
    commentsRequired: true,
    projectColor: '#6bd1e7',
    isActiveTask: true
  },
  {
    taskId: 102,
    taskName: 'Bug triage',
    customerName: 'Northwind',
    projectName: 'Core platform',
    projectInstance: 'Core platform',
    reporting_mode: 'FROM_TO',
    commentsRequired: true,
    projectColor: '#f0c36b',
    isActiveTask: true
  },
  {
    taskId: 103,
    taskName: 'Reporting',
    customerName: 'Globex',
    projectName: 'Analytics',
    projectInstance: 'Analytics',
    reporting_mode: 'FROM_TO',
    commentsRequired: false,
    projectColor: '#7bd38a',
    isActiveTask: true
  }
]

function minutesToHHMM(totalMinutes: number) {
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

const fixtureDays = new Map<string, DayRow[]>()
function buildE2EReport(startDate: string, endDate: string) {
  const start = dayjs(startDate)
  const end = dayjs(endDate)
  const days = []
  let totalMinutes = 0
  let cursor = start

  while (cursor.isSame(end, 'day') || cursor.isBefore(end, 'day')) {
    const date = cursor.format('YYYY-MM-DD')
    const weekday = cursor.day()
    const reports = []

    if (weekday !== 0 && weekday !== 6 && cursor.date() % 3 === 0) {
      const task = E2E_TASKS[cursor.date() % E2E_TASKS.length]
      const minutes = 90
      reports.push({
        taskId: task.taskId,
        taskName: task.taskName,
        projectInstance: task.projectInstance,
        hours_HHMM: minutesToHHMM(minutes),
        from: '09:00', to: '10:30',
        comment: 'E2E log',
        reporting_from: 'HRS'
      })
      totalMinutes += minutes
    }

    if (cursor.date() === 1) {
      const task = E2E_TASKS[1]
      const minutes = 120
      reports.push({
        taskId: task.taskId,
        taskName: task.taskName,
        projectInstance: task.projectInstance,
        hours_HHMM: minutesToHHMM(minutes),
        from: '11:00', to: '13:00',
        comment: 'Kickoff',
        reporting_from: 'HRS'
      })
      totalMinutes += minutes
    }

    const override = fixtureDays.get(date)
    if (override) {
      const sum = (rows: DayRow[]) => rows.reduce((n, row) => n + (parseHoursToMinutes(row.hours_HHMM) ?? 0), 0)
      totalMinutes += sum(override) - sum(reports)
    }
    days.push({
      date,
      minWorkLog: 0,
      isHoliday: false,
      reports: override ?? reports
    })

    cursor = cursor.add(1, 'day')
  }

  const totalHours = Math.round((totalMinutes / 60) * 10) / 10

  return {
    totalHoursNeeded: 160,
    totalHours,
    closed_date: end.format('YYYY-MM-DD'),
    totalDays: days.length,
    days,
    weekend: 'Sat-Sun'
  }
}

const hrsCache = new Map<string, { expiresAt: number; value: unknown }>()

function getCachedValue<T>(key: string): T | null {
  const entry = hrsCache.get(key)
  if (!entry) return null
  if (Date.now() > entry.expiresAt) {
    hrsCache.delete(key)
    return null
  }
  return entry.value as T
}

function setCachedValue(key: string, value: unknown) {
  hrsCache.set(key, { expiresAt: Date.now() + HRS_CACHE_TTL_MS, value })
}

function validateTime(value: unknown, fieldName: string): string {
  const safe = validateStringLength(value, 4, 5)
  if (!TIME_HHMM_REGEX.test(safe)) {
    throw new Error(`Invalid ${fieldName}: expected HH:MM`)
  }
  return safe
}

function validateHoursHHMM(value: unknown): string {
  const safe = validateStringLength(value, 4, 5)
  if (!HOURS_HHMM_REGEX.test(safe)) {
    throw new Error('Invalid hours_HHMM format')
  }
  return safe
}

// Existing comments may contain formatting; never trim or flatten other rows. writeDay knows which ones are new and limits them.
function validateComment(value: unknown) {
  if (typeof value !== 'string' || value.includes('\0')) throw Error('Invalid HRS comment')
  return value
}

function validateLogWorkPayload(payload: unknown) {
  const safePayload = validateExactObject<{ date?: unknown; workLogs?: unknown }>(
    payload ?? {},
    ['date', 'workLogs'],
    'log work payload'
  )
  const date = validateDate(safePayload.date)
  if (dayjs(date).format('YYYY-MM-DD') !== date) throw Error('Invalid calendar date')
  if (!Array.isArray(safePayload.workLogs)) {
    throw new Error('Invalid workLogs: expected array')
  }
  if (safePayload.workLogs.length > 200) {
    throw new Error('Too many work logs in one request')
  }
  const workLogs = safePayload.workLogs.map(item => {
    const safeItem = validateExactObject<{
      id?: unknown
      from?: unknown
      to?: unknown
      hours_HHMM?: unknown
      hours?: unknown
      comment?: unknown
      notSaved?: unknown
      reporting_from?: unknown
      taskId?: unknown
    }>(
      item,
      ['id', 'from', 'to', 'hours_HHMM', 'hours', 'comment', 'notSaved', 'reporting_from', 'taskId'],
      'work log item'
    )
    return {
      id: validateNumberRange(safeItem.id, 1, MAX_SAFE_ENTITY_ID, { integer: true }),
      from: safeItem.from === '' && safeItem.to === '' ? '' : validateTime(safeItem.from, 'from'),
      to: safeItem.from === '' && safeItem.to === '' ? '' : validateTime(safeItem.to, 'to'),
      hours_HHMM: validateHoursHHMM(safeItem.hours_HHMM),
      hours: validateNumberRange(safeItem.hours, 0, 24),
      comment: validateComment(safeItem.comment),
      notSaved: typeof safeItem.notSaved === 'boolean' ? safeItem.notSaved : false,
      reporting_from: safeItem.reporting_from === '' ? '' : validateStringLength(safeItem.reporting_from, 1, 100),
      taskId: validateNumberRange(safeItem.taskId, 1, MAX_SAFE_ENTITY_ID, { integer: true })
    }
  })
  return { date, workLogs }
}

function decodeHtml(value: string): string {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

function stripHtml(value: string): string {
  return decodeHtml(value.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

function extractFirstMatch(html: string, pattern: RegExp): string {
  const match = html.match(pattern)
  return match?.[1] ? stripHtml(match[1]) : ''
}

function extractBooleanIcon(rowHtml: string, className: string): boolean {
  const cellPattern = new RegExp(`<td[^>]*class=["'][^"']*${className}[^"']*["'][^>]*>([\\s\\S]*?)<\\/td>`, 'i')
  const cell = rowHtml.match(cellPattern)?.[1] ?? ''
  return /alt=["']True["']/i.test(cell) || /icon-yes/i.test(cell)
}

function parseEmployeeRows(html: string): EmployeeAdminItem[] {
  const tbody = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i)?.[1] ?? ''
  const rows = Array.from(tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)).map(match => match[1])
  return rows
    .map(rowHtml => {
      const href = decodeHtml(
        rowHtml.match(/<th[^>]*class=["'][^"']*field-id[^"']*["'][^>]*>[\s\S]*?<a[^>]*href=["']([^"']+)["']/i)?.[1] ?? ''
      )
      return {
        id: extractFirstMatch(rowHtml, /<th[^>]*class=["'][^"']*field-id[^"']*["'][^>]*>([\s\S]*?)<\/th>/i),
        priorityId: extractFirstMatch(rowHtml, /<td[^>]*class=["'][^"']*field-priority_id[^"']*["'][^>]*>([\s\S]*?)<\/td>/i),
        fullName: extractFirstMatch(rowHtml, /<td[^>]*class=["'][^"']*field-full_name[^"']*["'][^>]*>([\s\S]*?)<\/td>/i),
        role: extractFirstMatch(rowHtml, /<td[^>]*class=["'][^"']*field-job_title[^"']*["'][^>]*>([\s\S]*?)<\/td>/i),
        internalId: extractFirstMatch(rowHtml, /<td[^>]*class=["'][^"']*field-internal_id[^"']*["'][^>]*>([\s\S]*?)<\/td>/i),
        username: extractFirstMatch(rowHtml, /<td[^>]*class=["'][^"']*field-username[^"']*["'][^>]*>([\s\S]*?)<\/td>/i),
        email: extractFirstMatch(rowHtml, /<td[^>]*class=["'][^"']*field-email[^"']*["'][^>]*>([\s\S]*?)<\/td>/i),
        phone: extractFirstMatch(rowHtml, /<td[^>]*class=["'][^"']*field-phone[^"']*["'][^>]*>([\s\S]*?)<\/td>/i),
        pnl: extractFirstMatch(rowHtml, /<td[^>]*class=["'][^"']*field-pnl[^"']*["'][^>]*>([\s\S]*?)<\/td>/i),
        nextPnl: extractFirstMatch(rowHtml, /<td[^>]*class=["'][^"']*field-next_pnl[^"']*["'][^>]*>([\s\S]*?)<\/td>/i),
        userRoles: extractFirstMatch(rowHtml, /<td[^>]*class=["'][^"']*field-user_roles_to_display[^"']*["'][^>]*>([\s\S]*?)<\/td>/i),
        reportsTo: extractFirstMatch(rowHtml, /<td[^>]*class=["'][^"']*field-reports_to[^"']*["'][^>]*>([\s\S]*?)<\/td>/i),
        positionType: extractFirstMatch(rowHtml, /<td[^>]*class=["'][^"']*field-partial_position_type[^"']*["'][^>]*>([\s\S]*?)<\/td>/i),
        maximumHours: extractFirstMatch(rowHtml, /<td[^>]*class=["'][^"']*field-Maximum_hours[^"']*["'][^>]*>([\s\S]*?)<\/td>/i),
        isSubContractor: extractBooleanIcon(rowHtml, 'field-is_sub_contractor'),
        isActive: extractBooleanIcon(rowHtml, 'field-is_active'),
        href: href.startsWith('http') ? href : `${HRS_ORIGIN}${href}`
      }
    })
    .filter(employee => employee.id && employee.fullName)
}

function ddmmyyyyToIso(value: string): string | null {
  const match = value.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (!match) return null
  return `${match[3]}-${match[2]}-${match[1]}`
}

function parseHoursToMinutes(value: string): number | null {
  const clean = stripHtml(value).trim()
  if (!clean || clean === '-' || clean === '–') return null
  const hhmm = clean.match(/^(\d{1,3}):([0-5]\d)$/)
  if (hhmm) {
    return Number(hhmm[1]) * 60 + Number(hhmm[2])
  }
  const decimal = clean.replace(',', '.').match(/^(\d+(?:\.\d+)?)$/)
  if (decimal) {
    return Math.round(Number(decimal[1]) * 60)
  }
  return null
}

function formatMinutesHHMM(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60)
  const minutes = Math.abs(totalMinutes % 60)
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

function parseSelectOptions(html: string, selectId: string): Array<{ value: string; label: string }> {
  const select = html.match(
    new RegExp(`<select[^>]*id=["']${selectId}["'][^>]*>([\\s\\S]*?)<\\/select>`, 'i')
  )?.[1]
  if (!select) return []
  return Array.from(select.matchAll(/<option[^>]*value=["']([^"']*)["'][^>]*>([\s\S]*?)<\/option>/gi))
    .map(match => ({
      value: decodeHtml(match[1] ?? ''),
      label: stripHtml(match[2] ?? '')
    }))
    .filter(option => option.label || option.value)
}

function parseNestedMetaCells(leftCellHtml: string): string[] {
  const innerRow =
    leftCellHtml.match(/<table[^>]*>[\s\S]*?<tr[^>]*>([\s\S]*?)<\/tr>[\s\S]*?<\/table>/i)?.[1] ??
    leftCellHtml
  return Array.from(innerRow.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi))
    .map(match => stripHtml(match[1] ?? ''))
}

function extractElementInner(html: string, tagName: string, openPattern: RegExp): string | null {
  const openMatch = openPattern.exec(html)
  if (!openMatch) return null
  const tokenPattern = new RegExp(`<\\/?${tagName}\\b[^>]*>`, 'gi')
  tokenPattern.lastIndex = openMatch.index
  let depth = 0
  let openEnd = -1
  let tokenMatch: RegExpExecArray | null
  while ((tokenMatch = tokenPattern.exec(html))) {
    const token = tokenMatch[0]
    if (token.startsWith('</')) {
      depth -= 1
      if (depth === 0 && openEnd >= 0) {
        return html.slice(openEnd, tokenMatch.index)
      }
    } else {
      depth += 1
      if (depth === 1 && openEnd < 0) {
        openEnd = tokenPattern.lastIndex
      }
    }
  }
  return null
}

function extractTopLevelElementInners(html: string, tagName: string): string[] {
  const tokenPattern = new RegExp(`<\\/?${tagName}\\b[^>]*>`, 'gi')
  const items: string[] = []
  let depth = 0
  let openEnd = -1
  let tokenMatch: RegExpExecArray | null
  while ((tokenMatch = tokenPattern.exec(html))) {
    const token = tokenMatch[0]
    if (token.startsWith('</')) {
      depth -= 1
      if (depth === 0 && openEnd >= 0) {
        items.push(html.slice(openEnd, tokenMatch.index))
        openEnd = -1
      }
    } else {
      if (depth === 0) {
        openEnd = tokenPattern.lastIndex
      }
      depth += 1
    }
  }
  return items
}

function parseEmployeeHoursReportHtml(
  html: string,
  options: { employeeId: string; fromDate: string; toDate: string; customerId: string; sourceUrl: string }
): EmployeeHoursReport {
  const table = extractElementInner(html, 'table', /<table[^>]*id=["']result_list["'][^>]*>/i)
  if (!table) {
    throw new Error('Employee hours table not found')
  }

  const header = extractElementInner(table, 'thead', /<thead[^>]*>/i) ?? ''
  const dateColumns = Array.from(header.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi))
    .map(match => ddmmyyyyToIso(stripHtml(match[1] ?? '')))
    .filter((date): date is string => Boolean(date))

  const tbody = extractElementInner(table, 'tbody', /<tbody[^>]*>/i) ?? ''
  const rows = extractTopLevelElementInners(tbody, 'tr')
  const entries: EmployeeHoursEntry[] = []
  let employeeName = ''

  for (const rowHtml of rows) {
    if (/>\s*Total\s*</i.test(rowHtml)) continue
    const leftMatch = rowHtml.match(/<td[^>]*colspan=["']5["'][^>]*>([\s\S]*?<\/table>)\s*<\/td>/i)
    if (!leftMatch?.[0]) continue
    const [employee = '', customer = '', task = '', milestone = ''] = parseNestedMetaCells(leftMatch[1])
    if (!employeeName && employee) employeeName = employee
    const taskId =
      rowHtml.match(/date_click\(["']?[^,"']+,([^,"']+),/i)?.[1] ??
      rowHtml.match(/task_move_all\(["']?[^,"']+,([^,"']+)/i)?.[1] ??
      null
    const remainder = rowHtml.slice((leftMatch.index ?? 0) + leftMatch[0].length)
    const cells = Array.from(remainder.matchAll(/<td[^>]*?(?:title=["']([^"']*)["'])?[^>]*>([\s\S]*?)<\/td>/gi))

    dateColumns.forEach((date, index) => {
      const cell = cells[index]
      if (!cell) return
      const rawValue = stripHtml(cell[1] || cell[2] || '')
      const minutes = parseHoursToMinutes(rawValue)
      if (minutes === null || minutes <= 0) return
      entries.push({
        date,
        employee,
        customer,
        task,
        milestone,
        hoursHHMM: formatMinutesHHMM(minutes),
        minutes,
        rawValue,
        taskId
      })
    })
  }

  const days = dateColumns.map(date => {
    const dayEntries = entries.filter(entry => entry.date === date)
    const totalMinutes = dayEntries.reduce((sum, entry) => sum + entry.minutes, 0)
    return { date, totalMinutes, entries: dayEntries }
  })

  return {
    employeeId: options.employeeId,
    employeeName,
    fromDate: options.fromDate,
    toDate: options.toDate,
    customerId: options.customerId,
    customerOptions: parseSelectOptions(html, 'customer_select'),
    dateColumns,
    days,
    entries,
    totalMinutes: entries.reduce((sum, entry) => sum + entry.minutes, 0),
    fetchedAt: new Date().toISOString(),
    sourceUrl: options.sourceUrl
  }
}

function validateEmployeeHoursPayload(payload: unknown) {
  const safe = validateExactObject<{
    employeeId?: unknown
    fromDate?: unknown
    toDate?: unknown
    customerId?: unknown
  }>(payload ?? {}, ['employeeId', 'fromDate', 'toDate', 'customerId'], 'employee hours payload')
  const employeeId = validateStringLength(safe.employeeId, 1, 40)
  if (!/^\d+$/.test(employeeId)) {
    throw new Error('Invalid employeeId')
  }
  const fromDate = validateDate(safe.fromDate)
  const toDate = validateDate(safe.toDate)
  if (toDate < fromDate) {
    throw new Error('Invalid period: toDate is before fromDate')
  }
  const customerIdRaw = safe.customerId === undefined || safe.customerId === null ? '' : validateStringLength(safe.customerId, 0, 40)
  if (customerIdRaw && !/^\d+$/.test(customerIdRaw)) {
    throw new Error('Invalid customerId')
  }
  return { employeeId, fromDate, toDate, customerId: customerIdRaw }
}

async function fetchEmployeeAccess(cookieHeader: string, searchForSelf = false): Promise<EmployeeAccessResult> {
  console.log('[EMPLOYEES ACCESS DEBUG] probing employee admin page')
  const res = await fetch(EMPLOYEE_ADMIN_URL, {
    headers: {
      Cookie: cookieHeader,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      Referer: EMPLOYEE_ADMIN_URL,
      'Cache-Control': 'no-cache',
      Pragma: 'no-cache'
    }
  })
  if (res.status === 401 || res.status === 403 || res.redirected || res.url.includes('/admin/login/')) {
    console.log(
      `[EMPLOYEES ACCESS DEBUG] no employee access status=${res.status} redirected=${res.redirected} url=${res.url}`
    )
    return {
      hasAccess: false,
      hasEmployees: false,
      currentEmployeeName: null,
      currentEmployee: null,
      employees: [],
      allEmployeesCount: 0,
      source: 'none'
    }
  }
  if (!res.ok) {
    throw new Error(`employee admin ${res.status}`)
  }

  const html = await res.text()
  const looksLikeEmployeeAdmin =
    /<table\b[^>]*\bid=["']result_list["']/i.test(html) &&
    /\bfield-(?:username|email)\b/i.test(html) &&
    /field-full_name/i.test(html)
  if (!looksLikeEmployeeAdmin) {
    console.log('[EMPLOYEES ACCESS DEBUG] employee admin markers missing')
    return {
      hasAccess: false,
      hasEmployees: false,
      currentEmployeeName: null,
      currentEmployee: null,
      employees: [],
      allEmployeesCount: 0,
      source: 'none'
    }
  }

  const employees = parseEmployeeRows(html)
  const login = adminSessionLogin(html)
  let currentEmployee = selectSessionEmployee(employees, login)
  // A paginated directory may not include the signed-in user on its first page.
  if (searchForSelf && !currentEmployee && login && /class=["'][^"']*\bpaginator\b/i.test(html)) {
    const search = new URL(EMPLOYEE_ADMIN_URL)
    search.searchParams.set('q', login)
    const hit = await fetch(search, {
      headers: { Cookie: cookieHeader, Accept: 'text/html' }, redirect: 'error', signal: AbortSignal.timeout(10000)
    })
    if (hit.ok) {
      const page = await hit.text()
      if (adminSessionLogin(page) === login) currentEmployee = selectSessionEmployee(parseEmployeeRows(page), login)
    }
  }
  const currentEmployeeName = currentEmployee?.fullName ?? null
  const directReports = currentEmployeeName
    ? employees.filter(employee => employee.id !== currentEmployee?.id && employee.reportsTo === currentEmployeeName)
    : []
  const visibleEmployees = directReports.length
    ? directReports
    : employees.filter(employee => employee.id !== currentEmployee?.id)

  console.log(
    `[EMPLOYEES ACCESS DEBUG] parsed rows=${employees.length} current=${currentEmployeeName ?? 'unknown'} directReports=${directReports.length} visible=${visibleEmployees.length}`
  )

  return {
    hasAccess: true,
    hasEmployees: visibleEmployees.length > 0,
    currentEmployeeName,
    currentEmployee: currentEmployee ?? null,
    employees: visibleEmployees,
    allEmployeesCount: employees.length,
    source: directReports.length ? 'directReports' : visibleEmployees.length ? 'accessibleRows' : 'none'
  }
}

export async function getSessionHrsIdentity(fresh = false): Promise<HrsIdentity> {
  const cookie = await getCookieHeader(getLoginSession())
  const key = 'identity:' + createHash('sha256').update(cookie).digest('hex')
  const cached = getCachedValue<HrsIdentity>(key)
  if (!fresh && cached) return cached
  const identity = await resolveHrsIdentity()
  if (cookie !== await getCookieHeader(getLoginSession())) throw new Error('HRS session changed. Try again.')
  setCachedValue(key, identity.employeeId ? identity : null)
  return identity
}

async function resolveHrsIdentity(): Promise<HrsIdentity> {
  const loginSession = getLoginSession()
  const cookieHeader = await getCookieHeader(loginSession)

  try {
    const employeeAccess = await fetchEmployeeAccess(cookieHeader, true)
    const current = employeeAccess.currentEmployee
    if (current?.id) {
      return {
        employeeId: current.id,
        employeeName: current.fullName || employeeAccess.currentEmployeeName,
        email: current.email || null,
        username: current.username || null,
        source: 'employee_admin'
      }
    }
  } catch (error) {
    console.warn(
      `[HRS IDENTITY DEBUG] employee admin identity lookup failed: ${
        error instanceof Error ? error.message : String(error)
      }`
    )
  }

  try {
    const targetDate = getLocalIsoDate()
    const res = await fetch(
      `${HRS_ORIGIN}/api/user_work_logs/?date=${encodeURIComponent(targetDate)}`,
      {
        headers: {
          Cookie: cookieHeader,
          Accept: 'application/json'
        }
      }
    )
    if (res.ok) {
      const payload = await res.json()
      const identity = employeeFromSelfPayload(payload)
      if (identity?.employeeId) {
        return {
          ...identity,
          source: 'api_payload'
        }
      }
    }
  } catch (error) {
    console.warn(
      `[HRS IDENTITY DEBUG] work-log payload identity lookup failed: ${
        error instanceof Error ? error.message : String(error)
      }`
    )
  }

  try {
    const customAuth = await ensureCustomAuth(loginSession)
    const date = getLocalIsoDate()
    const report = await fetch(`${HRS_ORIGIN}/api/getReports/?startDate=${date}&endDate=${date}`, {
      headers: { Cookie: cookieHeader, CustomAuth: customAuth, Accept: 'application/json' },
      redirect: 'manual', signal: AbortSignal.timeout(10000)
    }).catch(() => null)
    if (report?.ok) {
      const identity = employeeFromSelfPayload(await report.json().catch(() => null))
      if (identity) return { ...identity, source: 'api_payload' }
    }
    const reactUrl = `${HRS_ORIGIN}/react/hrs/hoursreporting/?key=${encodeURIComponent(customAuth)}`
    const res = await fetch(reactUrl, {
      headers: {
        Cookie: cookieHeader,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      }
    })
    if (res.ok) {
      const html = await res.text()
      const identity = employeeFromSelfPage(html)
      if (identity?.employeeId) {
        return {
          ...identity,
          source: 'html'
        }
      }
    }
  } catch (error) {
    console.warn(
      `[HRS IDENTITY DEBUG] react page identity lookup failed: ${
        error instanceof Error ? error.message : String(error)
      }`
    )
  }

  return {
    employeeId: null,
    employeeName: null,
    email: null,
    username: null,
    source: 'none'
  }
}

async function fetchEmployeeHoursReport(
  cookieHeader: string,
  payload: { employeeId: string; fromDate: string; toDate: string; customerId: string }
): Promise<EmployeeHoursReport> {
  const url = new URL(`${HRS_ORIGIN}/admin/edithoursreport/`)
  url.searchParams.set('from_date', payload.fromDate)
  url.searchParams.set('to_date', payload.toDate)
  url.searchParams.set('employee_id', payload.employeeId)
  url.searchParams.set('customer_select', payload.customerId)

  console.log(
    `[EMPLOYEE HOURS DEBUG] fetching employee=${payload.employeeId} from=${payload.fromDate} to=${payload.toDate} customer=${payload.customerId || 'all'}`
  )
  const res = await fetch(url.toString(), {
    headers: {
      Cookie: cookieHeader,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      Referer: `${HRS_ORIGIN}/admin/hoursreport/`,
      'Cache-Control': 'no-cache',
      Pragma: 'no-cache'
    }
  })
  if (res.status === 401 || res.status === 403 || res.redirected || res.url.includes('/admin/login/')) {
    console.log(
      `[EMPLOYEE HOURS DEBUG] auth required status=${res.status} redirected=${res.redirected} url=${res.url}`
    )
    throw new Error('AUTH_REQUIRED')
  }
  if (!res.ok) {
    throw new Error(`employee hours ${res.status}`)
  }
  const html = await res.text()
  const report = parseEmployeeHoursReportHtml(html, {
    ...payload,
    sourceUrl: url.toString()
  })
  console.log(
    `[EMPLOYEE HOURS DEBUG] parsed employee=${report.employeeName || payload.employeeId} dates=${report.dateColumns.length} entries=${report.entries.length} totalMinutes=${report.totalMinutes}`
  )
  return report
}

let cacheEpoch = 0
let cacheOwner: string | undefined
function invalidateHrsCache() {
  // Also evict overlapping employee-hours ranges, and reject late GET results
  // that started before the write. The cache is small and process-local.
  cacheEpoch++
  hrsCache.clear()
}

export async function getHrsSessionKey(): Promise<string> {
  if (HRS_E2E) return 'e2e'
  return sessionKey(await getCookieHeader(getLoginSession()))
}

const EMPLOYEE_DATA_DENIED = 'Employee data is available to managers only.'
const FIRST_MANAGER_NOT_ELIGIBLE = 'This HRS account is not eligible to become the first manager.'

// Supplied by main.ts through registerHrsIpc. It is injected rather than imported because
// ./supabase already imports this module.
type EmployeeDataAuthorizer = () => unknown
let employeeDataAuthorizer: EmployeeDataAuthorizer | null = null

// Fails closed: a missing authorizer, a rejection or a failed role lookup all produce the same
// manager-only error, so the authorizer's own wording never reaches the renderer.
async function requireEmployeeDataAccess(): Promise<void> {
  const authorize = employeeDataAuthorizer
  if (!authorize) throw new Error(EMPLOYEE_DATA_DENIED)
  try {
    await authorize()
  } catch {
    throw new Error(EMPLOYEE_DATA_DENIED)
  }
}

// Authorizes before any validation, cached read or fetch, and again before the result leaves
// the main process, so a role change during the HRS round trip cannot release the data.
async function managerOnlyEmployeeData<T>(read: () => T | Promise<T>): Promise<T> {
  await requireEmployeeDataAccess()
  const result = await read()
  await requireEmployeeDataAccess()
  return result
}

// Main-process only (never registered on ipcMain). Decides first-manager bootstrap eligibility
// without handing roster data to the renderer: resolves only when the signed-in HRS account is
// `employeeId`, has direct reports, and the HRS session did not change during the lookup.
// Every other outcome, including lookup failures and HRS_E2E, throws the same data-free error.
export async function assertFirstManagerEligibility(employeeId: unknown): Promise<void> {
  const expected = typeof employeeId === 'number' ? String(employeeId)
    : typeof employeeId === 'string' ? employeeId.trim() : ''
  let eligible = false
  if (expected && !HRS_E2E) {
    try {
      const cookie = await getCookieHeader(getLoginSession())
      // Only the eligibility fields are read; nothing else leaves this function.
      const access: {
        hasAccess?: unknown
        hasEmployees?: unknown
        source?: unknown
        currentEmployee?: { id?: unknown } | null
      } = await fetchEmployeeAccess(cookie)
      const cookieAfter = await getCookieHeader(getLoginSession())
      const [session, sessionAfter] = await Promise.all([sessionKey(cookie), sessionKey(cookieAfter)])
      const currentId = access.currentEmployee?.id
      eligible = access.hasAccess === true &&
        access.hasEmployees === true &&
        access.source === 'directReports' &&
        (typeof currentId === 'string' || typeof currentId === 'number') &&
        String(currentId).trim() === expected &&
        Boolean(session) && session === sessionAfter
    } catch {
      eligible = false
    }
  }
  if (!eligible) throw new Error(FIRST_MANAGER_NOT_ELIGIBLE)
}

// One sign-in is one person, so a screen that only wants to know who it is asks HRS once per sign-in.
let knownLogin: { session: string; login: string | null } | null = null
export async function getHrsSessionLogin(remembered = false): Promise<string | null> {
  if (HRS_E2E) return 'e2e@hrs.local'
  try {
    const cookie = await getCookieHeader(getLoginSession())
    const session = sessionKey(cookie)
    if (remembered && knownLogin?.session === session) return knownLogin.login
    const res = await fetch(HRS_ORIGIN + '/admin/', {
      headers: { Cookie: cookie, Accept: 'text/html' },
      redirect: 'manual', signal: AbortSignal.timeout(remembered ? 4000 : 10000)
    })
    const login = res.ok ? adminSessionLogin(await res.text()) : null
    if (cookie === await getCookieHeader(getLoginSession())) {
      if (res.status < 500) knownLogin = { session, login }
      if (login) mailIsFor(login)
      return login
    }
  } catch { /* Unknown login requires user confirmation. */ }
  return null
}

async function cachedRead<T>(key: string, fresh: boolean, read: (cookie: string) => Promise<T>) {
  const cookie = await getCookieHeader(getLoginSession())
  const epoch = cacheEpoch
  if (!fresh) {
    const hit = getCachedValue<T>(key)
    if (hit !== null) return hit
  }
  const value = await read(cookie)
  if (cookie !== await getCookieHeader(getLoginSession()) || epoch !== cacheEpoch) {
    throw new Error('HRS session or reports changed. Refresh and try again.')
  }
  setCachedValue(key, value)
  return value
}

async function hrsJson(cookie: string, path: string, auth?: string) {
  const res = await fetch(HRS_ORIGIN + path, {
    headers: {
      Cookie: cookie, Accept: 'application/json', 'Cache-Control': 'no-cache',
      ...(auth ? { CustomAuth: auth } : {})
    },
    redirect: 'manual', signal: AbortSignal.timeout(15000)
  })
  if (loginResponse(res)) {
    clearCustomAuth()
    throw new Error('AUTH_REQUIRED')
  }
  if (!res.ok) throw new Error('HRS_TEMPORARY_UNAVAILABLE: HRS returned ' + res.status)
  return res.json()
}

function loginResponse(res: Response) {
  if (res.status >= 500) return false
  return res.redirected || (res.status >= 300 && res.status < 400) ||
    [401, 403].includes(res.status) || res.url.includes('/admin/login/') ||
    /(?:text\/html|application\/xhtml)/i.test(res.headers.get('content-type') || '')
}

const detailsPath = (date: string) => '/api/user_work_logs/?date=' + date
const reportsPath = (start: string, end: string) => '/api/getReports/?startDate=' + start + '&endDate=' + end

async function saveDay(payload: ReturnType<typeof validateLogWorkPayload>, guard: unknown) {
  const { date, workLogs } = payload
  for (const row of workLogs) {
    const minutes = parseHoursToMinutes(row.hours_HHMM)
    if (!minutes || Math.abs(row.hours * 60 - minutes) > 0.5) throw Error('Inconsistent HRS duration')
  }
  let cookie = '', auth = ''
  return writeDay(date, workLogs, guard, {
    currentSession: getHrsSessionKey,
    async read(expectedSession, readBack) {
      if (HRS_E2E) return buildE2EReport(date, date).days[0].reports
      const login = getLoginSession()
      cookie = await getCookieHeader(login)
      if (sessionKey(cookie) !== expectedSession) throw Error('HRS session changed.')
      // The day is read back with the key of the save. If HRS does not take it any more, it did not take the save either.
      if (!readBack) auth = await ensureCustomAuth(login)
      if (cookie !== await getCookieHeader(login)) throw Error('HRS session changed')
      const report = await hrsJson(cookie, reportsPath(date, date), auth)
      const days = Array.isArray(report?.days)
        ? report.days.filter((day: { date?: string }) => typeof day?.date === 'string' && dayjs(day.date).format('YYYY-MM-DD') === date)
        : []
      if (days.length !== 1 || !Array.isArray(days[0].reports)) throw Error('Missing personal HRS day')
      const rows: DayRow[] = days[0].reports
      const details = rows.some(needsDayDetails) ? await hrsJson(cookie, detailsPath(date)) : []
      // After a save only what HRS has counts, also when it does not say every time clearly.
      if (readBack) return withTimes(rows, details) as DayRow[]
      const timed = resolveDayRows(rows, details)
      assertValidDay(timed, timed)
      return timed
    },
    async post() {
      if (HRS_E2E) {
        fixtureDays.set(date, workLogs.map(row => ({ ...E2E_TASKS.find(t => t.taskId === row.taskId), ...row })))
        return
      }
      await postLogWork(cookie, auth, payload)
    },
    invalidate: invalidateHrsCache
  })
}

/**
 * Why the app could not sign in by itself: HRS refused the saved password, the window was closed, no approval came from
 * the phone, or HRS did not answer. After 'away' nothing was sent to the phone; after 'cut' that is not known.
 */
const LOGIN_ENDS = ['refused', 'closed', 'late', 'away', 'cut', 'absent'] as const
export type LoginEnd = typeof LOGIN_ENDS[number]

export function registerHrsIpc(
  openLoginWindow: (options?: { username?: string; password?: string; autoSubmit?: boolean }) => Promise<boolean>,
  closeLoginWindow?: () => void,
  authorizeEmployeeData?: EmployeeDataAuthorizer
) {
  // No authorizer means employee data stays denied (see requireEmployeeDataAccess).
  employeeDataAuthorizer = typeof authorizeEmployeeData === 'function' ? authorizeEmployeeData : null
  // Keep a single unsent tray draft in process memory only. No credentials,
  // no disk history, and no write/replay action is available through this IPC.
  let draft: { session:string; value:string } | null = null
  ipcMain.handle('hrs:trayDraft', async (_event, owner:unknown, value?:unknown) => {
    if (typeof owner !== 'string' || owner !== await getHrsSessionKey()) throw Error('HRS session changed.')
    if (draft && draft.session !== owner) draft = null
    if (value === undefined) return draft?.value ?? null
    if (value === null) draft = null
    else if (typeof value === 'string' && value.length <= 16384) draft = { session:owner, value }
    else throw Error('Invalid draft')
    return null
  })
  ipcMain.handle('hrs:getSessionKey', getHrsSessionKey)
  // A mark of the person who is signed in to HRS. It stays the same from one sign-in to the next. Empty when HRS does not say who it is:
  // its page can also greet with a first name, which another person may have too.
  ipcMain.handle('hrs:getSessionUser', async (_event, owner: unknown) => {
    const login = (await getHrsSessionLogin(true))?.trim().toLowerCase() ?? ''
    return namesOne(login) && owner === await getHrsSessionKey() ? createHash('sha256').update(login).digest('hex').slice(0, 16) : ''
  })
  ipcMain.handle('hrs:logWork', (_event, payload: unknown, guard: unknown) =>
    saveDay(validateLogWorkPayload(payload), guard))
  ipcMain.handle('hrs:deleteLog', (_event, date: unknown, guard: unknown) =>
    saveDay(validateLogWorkPayload({ date, workLogs: [] }), guard))

  if (HRS_E2E) {
    ipcMain.handle('hrs:connectViaAdminLogin', async () => true)
    ipcMain.handle('hrs:getCredentials', async () => ({
      username: 'e2e@hrs.local',
      hasPassword: false,
      passwordTemporary: false
    }))
    ipcMain.handle('hrs:setCredentials', async () => true)
    ipcMain.handle('hrs:clearCredentials', async () => true)
    ipcMain.handle('hrs:autoLogin', async () => true)
    ipcMain.handle('hrs:checkSession', async () => true)
    ipcMain.handle('hrs:getWorkLogs', async () => E2E_TASKS)
    ipcMain.handle('hrs:getReports', async (_event, startDate: string, endDate: string) =>
      buildE2EReport(startDate, endDate)
    )
    ipcMain.handle('hrs:getEmployees', () => managerOnlyEmployeeData(() => ({
      hasAccess: true,
      hasEmployees: true,
      currentEmployeeName: 'E2E Manager',
      currentEmployee: {
        id: '1000',
        priorityId: '1000',
        fullName: 'E2E Manager',
        role: 'Manager',
        internalId: 'E2E-0',
        username: 'e2e@hrs.local',
        email: 'e2e@hrs.local',
        phone: '',
        pnl: 'E2E',
        nextPnl: '',
        userRoles: 'Manager',
        reportsTo: '',
        positionType: 'Full position',
        maximumHours: '0',
        isSubContractor: false,
        isActive: true,
        href: `${HRS_ORIGIN}/admin/sysmanage/employee/1000/change/`
      },
      allEmployeesCount: 2,
      source: 'directReports',
      employees: [
        {
          id: '1001',
          priorityId: '1001',
          fullName: 'E2E Employee',
          role: 'Engineer',
          internalId: 'E2E-1',
          username: 'e2e.employee',
          email: 'employee@hrs.local',
          phone: '',
          pnl: 'E2E',
          nextPnl: '',
          userRoles: 'Employee',
          reportsTo: 'E2E Manager',
          positionType: 'Full position',
          maximumHours: '0',
          isSubContractor: false,
          isActive: true,
          href: `${HRS_ORIGIN}/admin/sysmanage/employee/1001/change/`
        }
      ]
    })))
    ipcMain.handle('hrs:getIdentity', async () => ({
      employeeId: '1000',
      employeeName: 'E2E Manager',
      email: 'e2e@hrs.local',
      username: 'e2e@hrs.local',
      source: 'employee_admin'
    }))
    ipcMain.handle('hrs:getEmployeeHoursReport', async (_event, payload: unknown) => {
      await requireEmployeeDataAccess()
      const safe = validateEmployeeHoursPayload(payload)
      const dateColumns = []
      let cursor = dayjs(safe.fromDate)
      const end = dayjs(safe.toDate)
      while (cursor.isSame(end, 'day') || cursor.isBefore(end, 'day')) {
        dateColumns.push(cursor.format('YYYY-MM-DD'))
        cursor = cursor.add(1, 'day')
      }
      const entries: EmployeeHoursEntry[] = [
        {
          date: dateColumns[0] ?? safe.fromDate,
          employee: 'E2E Employee',
          customer: 'Acme Labs',
          task: 'Design sync',
          milestone: 'Implementation',
          hoursHHMM: '02:30',
          minutes: 150,
          rawValue: '2:30',
          taskId: '101'
        }
      ]
      return {
        employeeId: safe.employeeId,
        employeeName: 'E2E Employee',
        fromDate: safe.fromDate,
        toDate: safe.toDate,
        customerId: safe.customerId,
        customerOptions: [
          { value: '', label: 'All' },
          { value: '1', label: 'Acme Labs' }
        ],
        dateColumns,
        days: dateColumns.map(date => {
          const dayEntries = entries.filter(entry => entry.date === date)
          return {
            date,
            entries: dayEntries,
            totalMinutes: dayEntries.reduce((sum, entry) => sum + entry.minutes, 0)
          }
        }),
        entries,
        totalMinutes: entries.reduce((sum, entry) => sum + entry.minutes, 0),
        fetchedAt: new Date().toISOString(),
        sourceUrl: `${HRS_ORIGIN}/admin/edithoursreport/`
      }
    })

    return
  }

  discardLegacyHrsTokens()
  ipcMain.handle('hrs:connectViaAdminLogin', async () => {
    await openLoginWindow()
    // Anybody can sign in there. What is kept for the one before goes away when HRS says who it was.
    await getHrsSessionLogin(true)
    try {
      await ensureCustomAuth(getLoginSession())
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.warn('[hrs] CustomAuth not available yet:', message)
    }
    return true
  })

  ipcMain.handle('hrs:getCredentials', async () => {
    const creds = await getHrsCredentials()
    return {
      username: creds.username,
      hasPassword: Boolean(creds.password),
      passwordTemporary: creds.temporary
    }
  })

  ipcMain.handle('hrs:setCredentials', async (_event, username: string, password: string) => {
    const safeUsername = validateStringLength(username, 1, 200)
    if (typeof password !== 'string' || password.length < 1 || password.length > 300) {
      throw new Error('HRS password must contain between 1 and 300 characters')
    }
    const safePassword = password.replace(/\0/g, '')
    if (!safePassword.length) throw new Error('HRS password cannot be empty')
    const login = await getHrsSessionLogin(true), saved = login && namesOne(login) ? null : (await getHrsCredentials()).username
    await setHrsCredentials(safeUsername, safePassword)
    // Another person: hours that are logged from now on may not go into the record of the one before.
    if (!isSignedInAs(safeUsername, login, saved)) {
      await getLoginSession().cookies.remove(HRS_ORIGIN + '/api/', 'sessionid')
      // Where nobody was known before, it need not be another one. Nor is it one when only the password is new: HRS can greet with a first name in Hebrew.
      if ((login || saved) && !isSignedInAs(safeUsername, null, saved)) emptyMail()
    }
    return true
  })

  ipcMain.handle('hrs:clearCredentials', async () => {
    closeLoginWindow?.()
    emptyMail()
    return clearHrsCredentials()
  })

  // byHand: the saved password cannot be used, so the window of HRS is only shown and nothing is filled in.
  // opened: somebody pressed the button or opened the window, whatever the computer says about it.
  ipcMain.handle('hrs:autoLogin', async (_event, byHand?: boolean, opened?: boolean) => {
    // Locked, or not touched for ten minutes: nobody would approve the request on the phone.
    if (byHand !== true && opened !== true && ['locked', 'idle'].includes(powerMonitor.getSystemIdleState(600))) return 'absent'
    const creds = await getHrsCredentials()
    if (byHand !== true && (!creds.username || !creds.password)) return false
    try {
      await openLoginWindow(byHand === true ? {} : {
        username: creds.username ?? '',
        password: creds.password ?? '',
        autoSubmit: true
      })
    } catch (error) {
      return LOGIN_ENDS.find(end => error instanceof Error && error.message === end) ?? 'closed'
    }
    // The sign-in worked. A key that cannot be read yet says nothing against it.
    await ensureCustomAuth(getLoginSession()).catch(() => {})
    // The saved password may have been refused, and somebody else signed in by hand in the same window.
    const login = (await getHrsSessionLogin(true))?.trim().toLowerCase()
    const saved = (creds.username ?? '').trim().toLowerCase()
    if (byHand === true) {
      // Anybody can type there. The work that was begun is offered only to the saved user, so it has to be that one.
      return login === saved || login?.split('@')[0] === saved || login === saved.split('@')[0] ? true : 'other'
    }
    return login?.includes('@') && saved.includes('@') && login !== saved ? 'other' : true
  })

  ipcMain.handle('hrs:checkSession', async () => {
    try {
      const loginSession = getLoginSession()
      const cookieHeader = await getCookieHeader(loginSession)
      await hrsJson(cookieHeader, detailsPath(getLocalIsoDate()))
      void ensureCustomAuth(loginSession).catch(() => {})
      return true
    } catch (err) {
      if (err instanceof Error && err.message === 'AUTH_REQUIRED') {
        return false
      }
      if (err instanceof Error && err.message.startsWith('HRS_TEMPORARY_UNAVAILABLE:')) {
        throw err
      }
      throw new Error(
        `HRS_TEMPORARY_UNAVAILABLE: Could not reach HRS while checking the session. ${
          err instanceof Error ? err.message : String(err)
        }`
      )
    }
  })

  ipcMain.handle('hrs:getWorkLogs', (_event, date?: string, fresh?: boolean) => {
    const target = date ? validateDate(date) : getLocalIsoDate()
    return cachedRead('worklogs:' + target, fresh === true, cookie => hrsJson(cookie, detailsPath(target)))
  })

  ipcMain.handle('hrs:getReports', async (_event, startDate: string, endDate: string, fresh = false) => {
    const start = validateDate(startDate), end = validateDate(endDate)
    if (start === end) await written(start)
    return cachedRead('reports:' + start + ':' + end, fresh, async cookie => {
      const auth = await ensureCustomAuth(getLoginSession())
      if (cookie !== await getCookieHeader(getLoginSession())) throw Error('HRS session changed')
      return hrsJson(cookie, reportsPath(start, end), auth)
    })
  })

  ipcMain.handle('hrs:getEmployees', () => managerOnlyEmployeeData(() =>
    cachedRead('employees:access', false, cookie => fetchEmployeeAccess(cookie))))

  ipcMain.handle('hrs:getIdentity', (_event, fresh?: boolean) => getSessionHrsIdentity(fresh === true))

  ipcMain.handle('hrs:getEmployeeHoursReport', (_event, payload: unknown) => managerOnlyEmployeeData(() => {
    const safe = validateEmployeeHoursPayload(payload)
    return cachedRead('employee-hours:' + JSON.stringify(safe), false, cookie => fetchEmployeeHoursReport(cookie, safe))
  }))
}

function getLocalIsoDate(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getLoginSession() {
  return session.fromPartition('persist:hrs')
}

function sessionKey(cookie: string) {
  const id = cookie.split('; ').filter(part => part.startsWith('sessionid=') && part.length > 10)
  if (id.length !== 1) throw new Error('AUTH_REQUIRED')
  return createHash('sha256').update(HRS_ORIGIN + ':' + id[0]).digest('hex')
}

async function getCookieHeader(loginSession: Session): Promise<string> {
  const cookies = await loginSession.cookies.get({ url: HRS_ORIGIN + '/api/' })
  const cookie = cookies.map(c => c.name + '=' + c.value).sort().join('; ')
  let owner: string | undefined
  try {
    owner = sessionKey(cookie)
  } finally {
    if (owner !== cacheOwner) {
      cacheOwner = owner
      invalidateHrsCache()
      clearCustomAuth()
    }
  }
  return cookie
}

async function ensureCustomAuth(loginSession: Session): Promise<string> {
  const cookie = await getCookieHeader(loginSession)
  const owner = sessionKey(cookie)
  const existing = getCustomAuth(owner)
  if (existing) return existing
  const key = await fetchCustomAuth(loginSession).catch(async () => {
    // A page without the key can be an error page. Whether the sign-in is over, HRS has to say itself.
    await hrsJson(cookie, detailsPath(getLocalIsoDate()))
    throw new Error('HRS is not available at the moment.')
  })
  if (owner !== await getHrsSessionKey()) throw new Error('HRS session changed.')
  setCustomAuth(key, owner)
  return key
}

function extractKeyFromHtmlOrDom(): string | null {
  const links = Array.from(document.querySelectorAll('a')) as HTMLAnchorElement[]
  for (const a of links) {
    const href = a.href || ''
    const idx = href.indexOf('key=')
    if (idx >= 0) {
      const key = new URL(href).searchParams.get('key')
      if (key && key.length > 10) return key
    }
  }

  const text = document.documentElement?.innerHTML || ''
  const m = text.match(/key=([0-9a-f]{20,64})/i)
  if (m?.[1]) return m[1]

  return null
}

async function fetchCustomAuth(loginSession: Session): Promise<string> {
  return new Promise((resolve, reject) => {
    const win = new BrowserWindow({
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        session: loginSession
      }
    })

    let done = false
    let timeoutId: NodeJS.Timeout | null = null

    const fail = (err: unknown) => {
      if (done) return
      done = true
      if (timeoutId) clearTimeout(timeoutId)
      try { win.close() } catch {}
      reject(err instanceof Error ? err : new Error('AUTH_REQUIRED'))
    }
    const succeed = (key: string) => {
      if (done) return
      done = true
      if (timeoutId) clearTimeout(timeoutId)
      try { win.close() } catch {}
      resolve(key)
    }
    timeoutId = setTimeout(() => {
      fail(new Error('AUTH_REQUIRED'))
    }, 20000)

    const tryExtract = async () => {
      try {
        const source = new URL(win.webContents.getURL())
        if (source.origin !== HRS_ORIGIN || !/^\/(admin|react)\//.test(source.pathname)) return
        const key = await win.webContents.executeJavaScript(
          `(${extractKeyFromHtmlOrDom.toString()})()`,
          true
        )
        if (key) succeed(key)
      } catch {}
    }

    const onNav = () => {
      // HRS asks for the sign-in here, so no key will come.
      if (win.webContents.getURL().startsWith(HRS_ORIGIN + '/admin/login/')) return fail(new Error('AUTH_REQUIRED'))
      void tryExtract()
    }

    win.webContents.on('did-navigate', onNav)
    win.webContents.on('did-finish-load', onNav)
    win.webContents.on('did-redirect-navigation', onNav)

    win.loadURL(ADMIN_KEY_URL).catch(fail)
  })
}

// Before there is a connection nothing was sent.
const NOT_SENT = /^(?:ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|UND_ERR_CONNECT_TIMEOUT)$/
const unanswered = (error: unknown): never => {
  throw (error as Error)?.name === 'TimeoutError' ? new NoAnswer('HRS did not answer in time.')
    : new NoAnswer('The connection to HRS was lost.', NOT_SENT.test(String((error as { cause?: { code?: string } })?.cause?.code)))
}
/** The reason of a refusal, when HRS gives one in words. */
function reasonOf(data: unknown) {
  const said = data && typeof data === 'object' ? ['error', 'detail', 'message'].map(name => (data as Record<string, unknown>)[name]) : []
  const reason = said.find((value): value is string => typeof value === 'string' && !!value.trim())
  return reason ? ' HRS says: ' + reason.replace(/\s+/g, ' ').trim().slice(0, 200).replace(/[.!]?$/, '.') : ''
}

async function postLogWork(cookieHeader: string, customAuth: string, payload: unknown) {
  const res = await fetch(`${HRS_ORIGIN}/api/log_work/`, {
    method: 'POST',
    headers: {
      Cookie: cookieHeader,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      CustomAuth: customAuth
    },
    body: JSON.stringify(payload),
    redirect: 'manual',
    signal: AbortSignal.timeout(45000)
  }).catch(unanswered)
  if (loginResponse(res)) {
    clearCustomAuth()
    const page = res.status < 400
    // The key alone can have ended, too. Whether the sign-in is over, HRS has to say itself.
    const signedIn = await hrsJson(cookieHeader, detailsPath(getLocalIsoDate())).then(() => true, error => page && !String(error).includes('AUTH_REQUIRED'))
    throw signedIn ? new RejectedWrite('HRS did not accept the report. Nothing was saved. Try again.', page) : new RejectedWrite('AUTH_REQUIRED')
  }
  if (res.status >= 400 && res.status < 500) throw new RejectedWrite('HRS rejected the save (' + res.status + ').' + reasonOf(await res.json().catch(() => null)))
  if (!res.ok) throw new NoAnswer('HRS answered with error ' + res.status + '.', res.status === 500 || res.status === 503)
  const body = (await res.text().catch(unanswered)).trim()
  if (body.startsWith('<')) throw new RejectedWrite('HRS did not accept the report. Nothing was saved. Sign in again, then try once more.', true)
  if (body) {
    let data: any
    try { data = JSON.parse(body) } catch { return } // Words instead of data: the day itself says what became of it.
    if (data === false || data?.error || data?.success === false || data?.ok === false) {
      throw new RejectedWrite('HRS rejected the save.' + reasonOf(data))
    }
  }
}
