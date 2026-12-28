import { useCallback, useMemo, useRef, useState, type SetStateAction } from 'react'

type Routes = Record<string, string>
const prefix = 'hrs-report-routes:v2:'
export function readRoutes(key:string):Routes {
  if (!key) return {}
  try {
    const value:unknown = JSON.parse(localStorage.getItem(prefix+key) || '{}')
    return value && typeof value==='object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).filter((row):row is [string,string]=>typeof row[1]==='string'))
      : {}
  } catch { return {} }
}

// Never make an unscoped legacy map the default for every account on this Mac.
/** The last value counts the changes, so an answer that was asked for before one of them can be told from a newer one. */
export function useReportRoutes(owner:string, warn:(message:string)=>void) {
  const [version,bump] = useState(0)
  const [memory] = useState(() => new Map<string,Routes>())
  const changes = useRef(0)
  const current = useMemo(() => memory.get(owner) ?? readRoutes(owner),[memory, owner, version])
  const update = useCallback((value:SetStateAction<Routes>) => {
    if (!owner) return
    const now = memory.get(owner) ?? readRoutes(owner)
    const next = typeof value === 'function' ? value(now) : value
    if (next === now) return
    changes.current++
    memory.set(owner,next)
    try { localStorage.setItem(prefix+owner,JSON.stringify(next)) }
    catch { warn('Task assignments could not be saved locally. Check the report before closing.') }
    bump(n=>n+1)
  },[memory, owner, warn])
  // A copy to the team data that waited or is tried again reads the day when its turn comes. The links of what came meanwhile belong to it.
  const now = useCallback(() => memory.get(owner) ?? readRoutes(owner),[memory, owner])
  return [current,update,changes,now] as const
}

/** Only what was changed between two states of the links. A save takes a while, and a link that came meanwhile stays. */
export const changedRoutes = (was:Routes, next:Routes) => (now:Routes):Routes => {
  const kept = Object.entries(now).filter(([key]) => key in next || !(key in was))
  return Object.fromEntries([...kept, ...Object.entries(next).filter(([key,id]) => was[key] !== id)])
}

type TeamReport = {
  employee_id:number; task_id:number|null; report_date:string; from_time:string|null; to_time:string|null
  shared_fictive_task_id:string|null; source:string
}
/**
 * HRS does not know shared tasks. A person who reports on two computers, or here and on the phone, finds the shared task of
 * a report in the team data, where the other one has put it. Only own reports with times are told apart for certain, and a
 * day in `waiting` has changes of this computer that the team does not have yet.
 */
export function routesFromTeam<T extends TeamReport>(routes:Routes, rows:T[], employee:number|string,
    waiting:(date:string)=>boolean, keyOf:(row:T)=>string) {
  const mine = rows.filter(row => String(row.employee_id) === String(employee) && row.task_id && !waiting(row.report_date))
  const own = mine.flatMap(row => row.source === 'hrs' && row.from_time && row.to_time ? [[keyOf(row),row.shared_fictive_task_id] as const] : [])
  // The same report at other times only: it was moved on the other computer, and with the old link it would count nowhere.
  const base = (key:string) => key.split('|slot:')[0], there = new Set(own.map(([key]) => key)), known = new Set(own.map(([key]) => base(key)))
  // One that the team has without its times can be the report of the link.
  for (const row of mine) if (!row.from_time || !row.to_time) known.delete(base(keyOf(row)))
  const next = {...Object.fromEntries(Object.entries(routes).filter(([key]) => !key.includes('|slot:') || there.has(key) || !known.has(base(key)))),
    ...Object.fromEntries(own.flatMap(([key,task]) => task ? [[key,task]] : []))}
  const keys = Object.keys(next)
  return keys.length === Object.keys(routes).length && keys.every(key => next[key] === routes[key]) ? routes : next
}

/**
 * The links of reports whose shared task does not count on their day: it begins later, or it is not shared yet. The team has
 * them without it. When somebody moves its first day back, or shares it, they count, and the team has to get those in `due` again.
 * `was`: what was early the last time. `startOf`: the first day of a task, null for one that is not shared, undefined for one
 * that is not known right now.
 */
export function earlyReports(routes:Routes, was:string[], startOf:(task:string)=>string|null|undefined) {
  const before = new Set(was), early:string[] = [], due:string[] = []
  for (const [key,task] of Object.entries(routes)) {
    const start = startOf(task)
    if (start === undefined ? before.has(key) : start === null || key.slice(0,10) < start) early.push(key)
    else if (start !== undefined && before.has(key)) due.push(key)
  }
  return {early:early.sort(), due:due.sort()}
}
const earlyPrefix = 'hrs-early-reports-v1:'
export function readEarly(owner:string):string[] {
  try {
    const value:unknown = JSON.parse(localStorage.getItem(earlyPrefix+owner) || '[]')
    return Array.isArray(value) ? value.filter((key):key is string=>typeof key==='string') : []
  } catch { return [] }
}
export function keepEarly(owner:string, keys:string[]) {
  try {
    if (keys.length) localStorage.setItem(earlyPrefix+owner,JSON.stringify(keys))
    else localStorage.removeItem(earlyPrefix+owner)
  } catch { /* Without room they are found again as long as the task begins later. */ }
}

/** Whether a report of anybody on this computer belongs to this task. */
export const everUsed = (missionId:string) => [readUnscoped(), ...Object.keys(localStorage)
  .filter(key => key.startsWith(prefix)).map(key => readRoutes(key.slice(prefix.length)))].some(routes => Object.values(routes).includes(missionId))

export function legacyRoutesForDay(date:string) {
  return Object.fromEntries(Object.entries(readUnscoped()).filter(([k])=>k.startsWith(date+'|')))
}
function readUnscoped():Routes {
  try {
    const value = JSON.parse(localStorage.getItem('hrs-report-mission-map-v1') || '{}')
    return Object.fromEntries(Object.entries(value).filter((row):row is [string,string]=>typeof row[1]==='string'))
  } catch { return {} }
}
