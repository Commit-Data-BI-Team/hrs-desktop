import { expect, test } from '@playwright/test'
import dayjs from 'dayjs'
import {
  CUMULATIVE_USAGE_RANGE,
  aggregateSharedProjects,
  countedIn,
  countsFrom,
  getGlobalProjectCapMinutes,
  getSharedProjectKey,
  mergeProjectUsageContributors,
  notCounted,
  resolveOverallProjectUsage,
  replaceEmployeeEntriesWithLive,
  type SharedProjectSourceEntry
} from '../../src/sharedProjects'

const entries: SharedProjectSourceEntry[] = [
  {
    employee: 'Alice',
    customer: 'Acme',
    rawCustomer: 'Acme',
    project: 'Implementation',
    task: 'Discovery',
    minutes: 60,
    taskId: '101'
  },
  {
    employee: 'Bob',
    customer: 'Acme',
    rawCustomer: 'Acme',
    project: 'Implementation',
    task: 'Build',
    minutes: 120,
    taskId: '202'
  },
  {
    employee: 'Alice',
    customer: 'Acme',
    rawCustomer: 'Acme',
    project: 'Support',
    task: 'Support request',
    minutes: 30,
    taskId: '303'
  }
]

test('cumulative gauge and cap requests span reports from different months', () => {
  const reports = [
    { date: '2026-08-26', seconds: 5 * 3600 },
    { date: '2026-09-03', seconds: 12 * 3600 }
  ]
  const totalSeconds = reports
    .filter(
      report =>
        report.date >= CUMULATIVE_USAGE_RANGE.start &&
        report.date <= CUMULATIVE_USAGE_RANGE.end
    )
    .reduce((total, report) => total + report.seconds, 0)

  expect(totalSeconds).toBe(17 * 3600)
})

test('combines different tasks only when customer and project both match', () => {
  const projects = aggregateSharedProjects(entries)
  const implementation = projects.find(
    project => project.key === getSharedProjectKey('Acme', 'Implementation')
  )
  const support = projects.find(project => project.key === getSharedProjectKey('Acme', 'Support'))

  expect(implementation).toMatchObject({
    customer: 'Acme',
    project: 'Implementation',
    totalMinutes: 180
  })
  expect(implementation?.employees.map(employee => employee.employee).sort()).toEqual([
    'Alice',
    'Bob'
  ])
  expect(implementation?.tasks.map(task => task.task).sort()).toEqual(['Build', 'Discovery'])
  expect(support).toMatchObject({ totalMinutes: 30 })
  expect(support?.employees).toHaveLength(1)
})

test('normalizes customer and project keys without mixing different projects', () => {
  expect(getSharedProjectKey(' ACME ', 'Implementation')).toBe(
    getSharedProjectKey('acme', ' implementation ')
  )
  expect(getSharedProjectKey('Acme', 'Implementation')).not.toBe(
    getSharedProjectKey('Acme', 'Support')
  )
})

test('uses the independent global project cap, never the caps of single tasks', () => {
  const tasks = [
    { customerName: 'Acme', projectName: 'Implementation', cappedHours: 10 },
    { customerName: 'Acme', projectName: 'Implementation', projectCappedHours: 80 },
    { customerName: 'Acme', projectName: 'Support', projectCappedHours: 100 }
  ]
  expect(getGlobalProjectCapMinutes(tasks, 'Acme', 'Implementation')).toBe(80 * 60)
  expect(getGlobalProjectCapMinutes(tasks.slice(0, 1), 'Acme', 'Implementation')).toBe(0)
})

test('keeps peer rows but replaces the signed-in employee with authoritative live HRS rows', () => {
  const shared = [
    { employeeId: '1527', task: 'Stale Omer row' },
    { employeeId: '135', task: 'Eden shared row' }
  ]
  const live = [{ employeeId: '1527', task: 'Current Omer HRS row' }]

  expect(replaceEmployeeEntriesWithLive(shared, '1527', live)).toEqual([
    { employeeId: '135', task: 'Eden shared row' },
    { employeeId: '1527', task: 'Current Omer HRS row' }
  ])
  expect(replaceEmployeeEntriesWithLive(shared, '1527', [])).toEqual([
    { employeeId: '135', task: 'Eden shared row' }
  ])
})

test('rejects ambiguous mixed aggregate sources instead of estimating their union', () => {
  const row = { employeeId: 1, employeeName: 'Reporter', seconds: 3600 }
  expect(() => mergeProjectUsageContributors([row], [[row]])).toThrow(/report-level union/)
})

test('groups by employee ID even across a rename and disambiguates equal names', () => {
  const report = { ...entries[0], employee: 'Same', employeeId: 1 }
  const reports = [{...report, employee:'Old'},report,{...report,employeeId:2}]
  const summary = aggregateSharedProjects(reports)[0].employees
  expect(summary).toHaveLength(2)
  expect(summary[0]).toMatchObject({ employeeId: '1', employee:'Same #1', totalMinutes:120 })
  expect(summary[1]).toMatchObject({ employeeId: '2', employee:'Same #2', totalMinutes:60 })
})

test('adds an employee across all shared tasks in the same overall project', () => {
  const employees = mergeProjectUsageContributors([], [
    [{ employeeId: 1527, employeeName: 'Chen Aharon', seconds: 3600 }],
    [{ employeeId: 1527, employeeName: 'Chen Aharon', seconds: 5400 }]
  ])

  expect(employees).toEqual([
    { employeeId: 1527, employeeName: 'Chen Aharon', seconds: 9000 }
  ])
})

test('overall gauge prefers the complete Supabase project usage over a partial task reconstruction', () => {
  const usage = resolveOverallProjectUsage(
    {
      usedSeconds: 53.5 * 60 * 60,
      employees: [
        { employeeId: 1, employeeName: 'Omer', seconds: 29 * 60 * 60 },
        { employeeId: 2, employeeName: 'Rotem', seconds: 18 * 60 * 60 },
        { employeeId: 3, employeeName: 'Maya', seconds: 6.5 * 60 * 60 }
      ]
    },
    {
      ready: true,
      usedSeconds: 35.5 * 60 * 60,
      employees: [
        { employeeId: 1, employeeName: 'Omer', seconds: 20 * 60 * 60 },
        { employeeId: 2, employeeName: 'Rotem', seconds: 9 * 60 * 60 },
        { employeeId: 3, employeeName: 'Maya', seconds: 6.5 * 60 * 60 }
      ]
    }
  )

  expect(usage?.usedSeconds).toBe(53.5 * 60 * 60)
  expect(usage?.employees.map(employee => employee.seconds)).toEqual([
    29 * 60 * 60,
    18 * 60 * 60,
    6.5 * 60 * 60
  ])
})

test('hours count in a shared task from the day in Israel on which it was made', () => {
  const made = (createdAt: string | null) => ({ shared: true, createdAt })
  // Half past ten in the evening in London is already the next day in Israel, in winter and in summer.
  expect(countsFrom(made('2026-12-23T21:59:00+00:00'))).toBe('2026-12-23')
  expect(countsFrom(made('2026-12-23T22:30:00+00:00'))).toBe('2026-12-24')
  expect(countsFrom(made('2026-07-31T21:30:00Z'))).toBe('2026-08-01')
  expect(countsFrom(made('2026-12-31T23:00:00Z'))).toBe('2027-01-01')
  const task = made('2026-12-23T22:30:00Z')
  expect(countedIn(task, '2026-12-23')).toBeNull()
  expect(countedIn(task, '2026-12-24')).toBe(task)
  expect(notCounted(countsFrom(task), '2026-12-23')).toBe('not counted in the shared task, it starts ' + dayjs('2026-12-24').format(dayjs().year() === 2026 ? 'D MMM' : 'D MMM YYYY'))
  expect(notCounted(countsFrom(task), '2026-12-24')).toBe('')
  // A task of this computer has no such day, and an unreadable one stops nothing: the server has the last word.
  const local = { shared: false, createdAt: '2026-12-24T08:00:00Z' }
  expect(countedIn(local, '2026-12-01')).toBe(local)
  for (const createdAt of ['', 'soon', null]) expect(countedIn(made(createdAt), '2026-12-01')).not.toBeNull()
  expect(countedIn(null, '2026-12-01')).toBeNull()
})
