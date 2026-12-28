import { validEmployeeId } from './reportProfile'

export type RecentProject = { customer: string; project: string }
export type RecentProfile = { id: string; employee_id: number | null }
export type RecentReport = {
  id: string
  employee_id: number
  customer: string
  project: string | null
  report_date: string
  seconds: number
  source: string
  synced_by: string | null
}

const PLACEHOLDER = /^(no (customer|client|project)|unknown|n\/a|-+)$/
const fold = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const clean = (value: unknown) => {
  const text = typeof value === 'string' ? value.trim() : ''
  return text.length > 250 || /[\u0000-\u001f\u007f]/.test(text) ? null : text
}

export function recentWindow(today: string) {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(today)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  if (month < 1 || month > 12) return null
  const first = (offset: number) =>
    new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 10)
  return { from: first(-1), before: first(1) }
}

export function mappedEmployee(profileId: string, profiles: RecentProfile[]) {
  const own = profiles.filter(profile => profile.id === profileId)
  const employee = own.length === 1 ? own[0].employee_id : null
  if (!validEmployeeId(employee)) return null
  return profiles.filter(profile => profile.employee_id === employee).length === 1 ? employee : null
}

export function recentProjects(
  rows: RecentReport[],
  employeeId: number,
  profileId: string,
  today: string
): RecentProject[] {
  const period = recentWindow(today)
  if (!period || !validEmployeeId(employeeId)) return []
  const owner = profileId.toLowerCase()
  const used: (RecentProject & { key: string; date: string })[] = []
  for (const row of rows) {
    const date = typeof row.report_date === 'string' ? row.report_date.slice(0, 10) : ''
    const customer = clean(row.customer)
    const project = clean(row.project)
    if (row.employee_id !== employeeId || !Number.isFinite(row.seconds) || row.seconds <= 0 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < period.from || date >= period.before ||
        (row.source !== 'hrs' && row.source !== 'hrs_manual') ||
        (row.source === 'hrs' && row.synced_by != null && String(row.synced_by).toLowerCase() !== owner) ||
        !customer || project === null) continue
    const name = project || customer
    const key = [fold(customer), fold(name)]
    if (key.some(part => !part || PLACEHOLDER.test(part))) continue
    used.push({ key: JSON.stringify(key), date, customer, project: name })
  }
  used.sort((a, b) =>
    order(b.date, a.date) || order(a.key, b.key) || order(a.customer, b.customer) || order(a.project, b.project))
  const seen = new Set<string>()
  return used
    .filter(item => !seen.has(item.key) && seen.add(item.key))
    .map(({ customer, project }) => ({ customer, project }))
}
