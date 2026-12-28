import { expect, test } from '@playwright/test'
import { mappedEmployee, recentProjects, recentWindow, type RecentReport } from '../../src/recentProjects'

const ME = '00000000-0000-4000-8000-000000000001'
const OTHER = '00000000-0000-4000-8000-000000000002'
let next = 0
const report = (
  customer: string,
  project: string | null,
  report_date: string,
  extra: Partial<RecentReport> = {}
): RecentReport => ({
  id: `r${++next}`, employee_id: 7, customer, project, report_date, seconds: 3600, source: 'hrs', synced_by: ME, ...extra
})

test('the window is the previous and the current month, across a year', () => {
  expect(recentWindow('2027-01-03')).toEqual({ from: '2026-12-01', before: '2027-02-01' })
  expect(recentWindow('2026-12-31')).toEqual({ from: '2026-11-01', before: '2027-01-01' })
  expect(recentWindow('2026-13-01')).toBeNull()
  const rows = [
    report('Winter', 'Now', '2027-01-31'),
    report('Autumn', 'Prev', '2026-12-01'),
    report('Summer', 'Old', '2026-11-30')
  ]
  expect(recentProjects(rows, 7, ME, '2027-01-03')).toEqual([
    { customer: 'Winter', project: 'Now' },
    { customer: 'Autumn', project: 'Prev' }
  ])
  expect(recentProjects(rows, 7, ME, 'today')).toEqual([])
})

test('only a unique valid employee mapping resolves', () => {
  expect(mappedEmployee(ME, [{ id: ME, employee_id: 7 }, { id: OTHER, employee_id: 8 }])).toBe(7)
  expect(mappedEmployee(ME, [{ id: OTHER, employee_id: 8 }])).toBeNull()
  expect(mappedEmployee(ME, [{ id: ME, employee_id: null }])).toBeNull()
  expect(mappedEmployee(ME, [{ id: ME, employee_id: 0 }])).toBeNull()
  expect(mappedEmployee(ME, [{ id: ME, employee_id: 7 }, { id: OTHER, employee_id: 7 }])).toBeNull()
  expect(mappedEmployee(ME, [{ id: ME, employee_id: 7 }, { id: ME, employee_id: 7 }])).toBeNull()
})

test('recent projects are scoped, deduplicated and most recent first', () => {
  const rows = [
    report('Acme', 'Portal', '2026-12-02'),
    report('ACME ', ' portal', '2026-12-20'),
    report('Beta', null, '2026-12-10'),
    report('Delta', 'Dev', '2026-11-15', { synced_by: null }),
    report('Gamma', 'Ops', '2026-11-01', { source: 'hrs_manual', synced_by: OTHER }),
    report('Old', 'Gone', '2026-10-31'),
    report('Next', 'Year', '2027-01-01'),
    report('Secret', 'Other', '2026-12-05', { employee_id: 8 }),
    report('Foreign', 'Sync', '2026-12-05', { synced_by: OTHER }),
    report('Zero', 'Time', '2026-12-05', { seconds: 0 }),
    report('Shared', 'Task', '2026-12-05', { source: 'shared' }),
    report('No customer', 'X', '2026-12-05'),
    report(' ', 'X', '2026-12-05')
  ]
  const expected = [
    { customer: 'ACME', project: 'portal' },
    { customer: 'Beta', project: 'Beta' },
    { customer: 'Delta', project: 'Dev' },
    { customer: 'Gamma', project: 'Ops' }
  ]
  expect(recentProjects(rows, 7, ME, '2026-12-18')).toEqual(expected)
  expect(recentProjects([...rows].reverse(), 7, ME, '2026-12-18')).toEqual(expected)
  expect(recentProjects(rows, 9, ME, '2026-12-18')).toEqual([])
})
