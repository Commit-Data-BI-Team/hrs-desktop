import { useEffect, useState } from 'react'
import { loadProjectUsage, loadTaskUsage, type UsageValues } from '../projectUsage'
import { capShort } from '../sharedProjects'
import type { Route } from '../smartLog'

/** A cap that a report counts in: of its project, or of its own shared task. */
export type Cap = {
  key: string
  customer: string
  project: string
  /** How the project or the task is called on screen. */
  name: string
  /** The shared task whose cap it is. Missing for the cap of a project. */
  taskId?: string
  minutes: number
  /** This person set it or is a manager. */
  mine: boolean
}
export type Caps = {
  of: (route: Route, date: string) => Cap[]
  /** New reports make the hours used old. */
  revision: unknown
  /** needs: what the reports on screen bring to it. */
  onChange: (cap: Cap, used: number | null, needs?: number) => void
}
export type Planned = { route?: Route; date: string; minutes: number }

/** The minutes that everybody has used of these caps. What did not come is null. */
function useUsed(caps: Cap[], revision: unknown): UsageValues {
  const plan = JSON.stringify(caps.map(cap => [cap.key, cap.customer, cap.project, cap.taskId ?? '']).sort())
  const [state, setState] = useState<{ plan: string; values: UsageValues }>({ plan: '', values: {} })
  useEffect(() => {
    const all = JSON.parse(plan) as string[][], tasks = all.filter(([, , , id]) => id), projects = all.filter(([, , , id]) => !id)
    if (!all.length) return undefined
    let gone = false
    void Promise.all([loadTaskUsage(tasks.map(([, , , id]) => id)), ...projects.map(([, customer, project]) => loadProjectUsage(customer, project))]).then(([byTask, ...used]) => {
      if (!gone) setState({ plan, values: Object.fromEntries([...tasks.map(([key, , , id]) => [key, byTask[id]]), ...projects.map(([key], i) => [key, used[i]])]) })
    })
    return () => { gone = true }
  }, [plan, revision])
  // The same caps keep their numbers until the new ones are there.
  return state.plan === plan ? state.values : {}
}

/** Told before anything is sent: a cap that has less left than the reports on screen need. */
export function CapNotes({ caps, rows, disabled }: { caps: Caps; rows: Planned[]; disabled?: boolean }) {
  const needs = new Map<string, { cap: Cap; minutes: number }>()
  for (const { route, date, minutes } of rows) {
    if (!route || !date || !(minutes > 0)) continue
    for (const cap of caps.of(route, date)) needs.set(cap.key, { cap, minutes: (needs.get(cap.key)?.minutes ?? 0) + minutes })
  }
  const used = useUsed([...needs.values()].map(({ cap }) => cap), caps.revision)
  return <>{[...needs.values()].map(({ cap, minutes }) => {
    const known = used[cap.key], spent = Math.ceil(known ?? 0)
    return typeof known === 'number' && spent + minutes > cap.minutes && <p key={cap.key} className="tu-warn" role="status">
      {capShort(cap.name, spent, cap.minutes, minutes)}{' '}
      {cap.mine ? <button type="button" className="tu-link" disabled={disabled} onClick={() => caps.onChange(cap, spent, minutes)}>Change cap</button>
        : <span className="tu-muted">{cap.taskId ? 'Its creator' : 'Who set it'} or a manager can change it.</span>}
    </p>
  })}</>
}
