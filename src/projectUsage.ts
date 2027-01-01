import { useEffect, useMemo, useState } from 'react'
import { CUMULATIVE_USAGE_RANGE, getSharedProjectKey } from './sharedProjects'

// The one source of "hours used so far" for every cap bar: My projects, My month, Team and the sprint board.
// A cap is consumed by everybody over all time, so the hours of one month or one sprint are never compared with it.
export type UsageTarget = { key: string; customer: string; project: string }
export type UsageValues = Record<string, number | null>
export type CapTone = 'ok' | 'warn' | 'over' | 'unknown'
type UsageState = { planId: string; revision: unknown; values: UsageValues }

const TIMEOUT_MS = 12_000
const WORKERS = 3
const TASKS_PER_REQUEST = 300
const NONE: UsageValues = {}
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const isUsage = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0

/** The answer of a request, or null when it fails or takes too long. */
async function inTime(ask: () => Promise<unknown>): Promise<unknown> {
  let timer = 0
  try {
    const timeout = new Promise<null>(resolve => {
      timer = window.setTimeout(() => resolve(null), TIMEOUT_MS)
    })
    return await Promise.race([ask(), timeout])
  } catch {
    return null
  } finally {
    window.clearTimeout(timer)
  }
}

/** Minutes everybody reported on one project; the whole history unless a range is given. Missing, mismatched, failed or late is null. */
export async function loadProjectUsage(
  customer: string,
  project: string,
  range: { start: string; end: string } = CUMULATIVE_USAGE_RANGE
): Promise<number | null> {
  const result = (await inTime(() => window.hrs.getSupabaseProjectUsage(customer, project, range.start, range.end))) as {
    customer?: unknown
    project?: unknown
    usedSeconds?: unknown
  } | null
  if (!result || typeof result.customer !== 'string') return null
  if (getSharedProjectKey(result.customer, text(result.project)) !== getSharedProjectKey(customer, project)) return null
  return isUsage(result.usedSeconds) ? result.usedSeconds / 60 : null
}

/**
 * All-time minutes everybody reported on each shared task, by task id. A task without a valid answer in time is null, never zero.
 * This is the very sum the server checks a task cap against (from the day the task was created, future dates included).
 */
export async function loadTaskUsage(taskIds: string[]): Promise<UsageValues> {
  const ids = Array.from(new Set(taskIds))
  const values: UsageValues = Object.fromEntries(ids.map(id => [id, null]))
  const parts: string[][] = []
  for (let index = 0; index < ids.length; index += TASKS_PER_REQUEST) parts.push(ids.slice(index, index + TASKS_PER_REQUEST))
  await Promise.all(
    parts.map(async part => {
      const { start, end } = CUMULATIVE_USAGE_RANGE
      const rows = await inTime(() => window.hrs.getSharedFictiveTaskUsage(part, start, end))
      for (const row of (Array.isArray(rows) ? rows : []) as { taskId?: unknown; usedSeconds?: unknown }[]) {
        const id = text(row?.taskId)
        if (part.includes(id) && isUsage(row.usedSeconds)) values[id] = row.usedSeconds / 60
      }
    })
  )
  return values
}

/**
 * All-time minutes per target key. A key that is absent is still loading and null is unavailable.
 * Values fetched for another owner, another list or another report revision are never returned.
 */
export function useProjectUsage(owner: string, targets: UsageTarget[], revision: unknown): UsageValues {
  const planId = useMemo(
    () =>
      JSON.stringify([
        owner,
        targets
          .map((target): [string, string, string] => [target.key, target.customer, target.project])
          .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      ]),
    [owner, targets]
  )
  const [state, setState] = useState<UsageState>({ planId: '', revision: undefined, values: NONE })
  useEffect(() => {
    const list = (JSON.parse(planId) as [string, [string, string, string][]])[1]
    if (!list.length) return undefined
    let cancelled = false
    let next = 0
    const worker = async () => {
      while (!cancelled && next < list.length) {
        const [key, customer, project] = list[next++]
        const value = await loadProjectUsage(customer, project)
        if (cancelled) return
        setState(prev => {
          const values = prev.planId === planId && prev.revision === revision ? prev.values : NONE
          return { planId, revision, values: { ...values, [key]: value } }
        })
      }
    }
    for (let index = 0; index < Math.min(WORKERS, list.length); index += 1) void worker()
    return () => {
      cancelled = true
    }
  }, [planId, revision])
  return state.planId === planId && state.revision === revision ? state.values : NONE
}

/** Whole percent of a cap. 100 only once the cap is really reached; null when the usage is unknown. */
export function capPercent(usedMinutes: number | null | undefined, capMinutes: number): number | null {
  if (!isUsage(usedMinutes) || !(capMinutes > 0)) return null
  const raw = (usedMinutes * 100) / capMinutes
  return raw < 100 ? Math.min(99, Math.round(raw)) : Math.round(raw)
}

/** Up to 50% green, 51-75% yellow, above that red: the owner's own scale. */
export function capTone(percent: number | null): CapTone {
  return percent === null ? 'unknown' : percent > 75 ? 'over' : percent > 50 ? 'warn' : 'ok'
}
/** Among the caps stand the goals of the person. A goal is there to be reached, so nothing is wrong when it is full. */
export const isGoal = (kind = '') => /\bgoal\b/i.test(kind)
