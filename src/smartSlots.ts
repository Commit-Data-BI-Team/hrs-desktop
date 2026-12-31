import type { PlanRow } from './smartPlan'

/** reported: the meetings of the calendar whose report HRS already has, by their key. mission: the shared task of a report, when it is known. */
export type SmartDay = 'free'|'occupied'|'holiday'|'unknown'|'pendingCheck'|{occupied:{taskId?:number;from:string;to:string;minutes?:number;comment?:string;mission?:string}[];absence?:boolean;reported?:string[]}
// A span may carry its numeric HRS task. No task means unknown, which can be any of them.
export type Span = [number,number,(number|undefined)?]
type Slotted<T> = T & {suggested?:boolean;noSlot?:boolean}

/** The hours that the app chooses itself: from 09:00 to 18:00, on every quarter of an hour. A full day changes nothing about that. */
export const OPEN = 540, CLOSE = 1080, STEP = 15
const mins = (v:unknown) => {
  const m = typeof v === 'string' ? /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(v.trim()) : null
  return m ? +m[1]*60 + +m[2] : null
}
const tid = (v:unknown) => typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : undefined
const span = (from:unknown,to:unknown,task?:unknown):Span|null => {
  const a = mins(from), b = mins(to)
  return a !== null && b !== null && a < b ? [a,b,tid(task)] : null
}
const hhmm = (n:number) => String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')
const dur = (r:PlanRow) => typeof r.durationMinutes === 'number' && Number.isInteger(r.durationMinutes) && r.durationMinutes > 0 ? r.durationMinutes : 0
// Only duration-only rows are placed; any explicit start/end makes a row fixed.
const open = (r:PlanRow) => !r.from && !r.to && r.durationMinutes != null
// Every start inside the day. What is longer than nine hours ends at six as well, and begins earlier.
const places = (d:number) => {
  const out:number[] = []
  for (let s = Math.min(OPEN,Math.floor((CLOSE-d)/STEP)*STEP); s >= 0 && s+d <= CLOSE; s += STEP) out.push(s)
  return out
}
const starts = (d:number,busy:Span[]) => places(d).filter(s=>busy.every(([a,b])=>s >= b || s+d <= a))
// Bounded look-ahead (no backtracking): how many remaining durations still pack earliest-first.
const room = (rest:number[],busy:Span[]) => {
  const taken = busy.slice()
  let n = 0
  for (const d of rest) {
    const s = starts(d,taken)[0]
    if (s !== undefined) { taken.push([s,s+d]); n++ }
  }
  return n
}

/** The free starts from `first` on that leave the most room for the lengths that are still to come. */
const roomy = (d:number,first:number,busy:Span[],rest:number[]) => {
  const all = starts(d,busy).filter(s=>s >= first), fit = all.map(s=>room(rest,[...busy,[s,s+d]])), best = Math.max(...fit)
  return all.filter((_,j)=>fit[j] === best)
}

/** These minutes as the last ones before six. null when there are too many of them. */
export const bySix = (minutes:number) => {
  const start = Math.floor((CLOSE-minutes)/STEP)*STEP
  return start < 0 ? null : {from:hhmm(start),to:hhmm(start+minutes)}
}

// Two reports of one task at the same time look like the same hours twice, so a minute of that weighs more than all the others together.
const OWN = 1e5
const over = (s:number,d:number,task:number|undefined,busy:Span[]) => busy.reduce((n,[a,b,t])=>{
  const both = Math.min(b,s+d)-Math.max(a,s)
  if (both <= 0) return n
  return t !== undefined && t === task && a === s && b === s+d ? Infinity : n+both*(task === undefined || t === undefined || t === task ? OWN : 1)
},0)
/** Which of these starts lie over other reports as little as possible, and over one of the same task only when nothing else is left. */
const least = (all:number[],d:number,task:number|undefined,busy:Span[]) => {
  const cost = all.map(s=>over(s,d,task,busy)), low = Math.min(...cost)
  return low < Infinity ? all.filter((_,j)=>cost[j] === low) : []
}
/** Where a report of this length stands on a day that has no free place for it. */
export const overOthers = (minutes:number,taken:Span[],task?:number):number|undefined => least(places(minutes),minutes,task,taken)[0]
/** Another start for a report that lies over one of its own task, when the day has a better place. Its task can be known later than its time. near: the one that is closest to its present start. */
export function better([from,to,task]:Span,taken:Span[],near = false):number|undefined {
  const d = to-from, now = over(from,d,task,taken), all = now < OWN ? [] : least(places(d),d,task,taken)
  const start = near ? all.reduce<number|undefined>((a,b)=>a !== undefined && Math.abs(a-from) <= Math.abs(b-from) ? a : b,undefined) : all[0]
  return start !== undefined && over(start,d,task,taken) < now ? start : undefined
}
/** Whether a report lies over one of its own task although the day has a place for it where it does not. */
export const inTheWay = ([from,to,task]:Span,taken:Span[]) => over(from,to-from,task,taken) >= OWN && places(to-from).some(s=>over(s,to-from,task,taken) < OWN)
/** What a day holds already, as far as its times are known. */
export const heldBy = (day:SmartDay|undefined):Span[] => day && typeof day === 'object' ? day.occupied.flatMap(o=>{
  const s = span(o?.from,o?.to,o?.taskId)
  return s ? [s] : []
}) : []

/** Why a range cannot be logged for an HRS task on a day with itemised entries. 'same' is a real overlap with the same task
 *  (duplicates included). 'unknown' means an overlapped entry has no task, or times cannot be read, so nothing proves the range free.
 *  Different known tasks may overlap freely. Days without itemised entries are not judged here.
 *  loose: nobody named this range, so on a full day it may lie over its own task. Only the very same range is a clash then. */
export function hrsClash(day:SmartDay|undefined, task:unknown, from:unknown, to:unknown, loose = false):''|'same'|'unknown' {
  if (!day || typeof day !== 'object') return ''
  const me = span(from,to,task)
  if (!me || !Array.isArray(day.occupied)) return 'unknown'
  let found:''|'unknown' = ''
  for (const o of day.occupied) {
    if (o?.from === '' && o.to === '' && tid(o.taskId) && me[2]) {
      if (o.taskId === me[2] && !loose) return 'same'
      continue
    }
    const s = span(o?.from,o?.to,o?.taskId)
    if (!s) found = 'unknown'
    else if (s[0] < me[1] && me[0] < s[1] && !(loose && (s[0] !== me[0] || s[1] !== me[1]))) {
      if (me[2] !== undefined && s[2] === me[2]) return 'same'
      if (me[2] === undefined || s[2] === undefined) found = 'unknown'
    }
  }
  return found
}

/** Starts one behind the other in the order of the rows, around what the day already has. null when they do not all fit that way. */
function inTurn(rows:PlanRow[],taken:Span[]):number[]|null {
  const busy = taken.slice(), out:number[] = []
  let last = OPEN
  for (const r of rows) {
    const d = dur(r), first = OPEN+(r.turn ?? 0)
    const free = [first,...busy.map(x=>x[1])].filter(s=>s >= first && s+d <= CLOSE && busy.every(([a,b])=>s >= b || s+d <= a)).sort((a,b)=>a-b)
    const s = free.find(s=>s >= last) ?? free[0]
    if (!d || s === undefined) return null
    last = s+d
    busy.push([s,last])
    out.push(s)
  }
  return out
}

/** Whether each of them finds a free time, in whatever order. */
const apart = (rows:PlanRow[],taken:Span[]) => {
  const busy = taken.slice(), queue = rows.slice().sort((a,b)=>dur(b)-dur(a))
  return queue.every((r,n)=>{
    const d = dur(r), [s] = roomy(d,OPEN+(r.turn ?? 0),busy,queue.slice(n+1).map(dur))
    if (s !== undefined) busy.push([s,s+d])
    return d > 0 && s !== undefined
  })
}

/** The same on a day without room for all of them: still one behind the other, over what is there as little as possible. null when they are longer than the day. */
function inTurnOver(rows:PlanRow[],tasks:(number|undefined)[],taken:Span[]):number[]|null {
  // For every start of the last row: the best way to get there.
  let ways:{end:number;cost:number;at:number[]}[] = [{end:0,cost:0,at:[]}]
  rows.forEach((r,i)=>{
    const d = dur(r), before = ways
    ways = (d ? places(d) : []).filter(s=>s >= OPEN+(r.turn ?? 0)).flatMap(s=>{
      const cost = over(s,d,tasks[i],taken), best = before.reduce<typeof before[0]|null>((a,b)=>b.end <= s && (!a || b.cost < a.cost) ? b : a,null)
      return best && cost < Infinity ? [{end:s+d,cost:best.cost+cost,at:[...best.at,s]}] : []
    })
  })
  return ways.reduce<typeof ways[0]|null>((a,b)=>!a || b.cost < a.cost ? b : a,null)?.at ?? null
}

/** Proposes exact times for duration-only rows. Pure: dates stay plain strings, input is never mutated, indices are kept.
 *  Free time comes first. A day without any keeps its hours all the same: the row lies over other reports then, never behind them after six.
 *  `tasks` maps a row's routeId to its numeric HRS task. */
export function placeSlots<T extends PlanRow>(rows:T[], days:Record<string,SmartDay>, random:()=>number = Math.random, tasks:Record<string,number> = {}):Array<T & {suggested?:boolean;noSlot?:boolean}> {
  const out = rows.map(r=>({...r})) as Slotted<T>[]
  const task = (r:PlanRow) => tid(tasks[String(r.routeId)])
  const used = new Map<number,number>()
  const uses = (s:number) => used.get(s) ?? 0
  for (const date of new Set(rows.filter(open).map(r=>r.date))) {
    const day = days[date]
    const known:(Span|null)[]|null|undefined = day === 'free' ? [] : day === 'occupied' ? null
      : day && typeof day === 'object' && Array.isArray(day.occupied) ? day.occupied
        .filter(o=>!(o?.from==='' && o.to==='' && tid(o.taskId) && (o.minutes ?? 0)>0))
        .map(o=>span(o?.from,o?.to,o?.taskId)) : undefined
    if (known === undefined) continue // holiday, unknown or missing: leave untouched
    const mine = rows.map((_,i)=>i).filter(i=>rows[i].date === date)
    const todo = mine.filter(i=>open(rows[i]))
    // Fixed rows go first wherever they sit in the input. An unreadable span means the free time is unknown.
    const taken:Span[] = []
    let clear = known !== null
    for (const s of [...(known ?? []),...mine.filter(i=>rows[i].from || rows[i].to).map(i=>span(rows[i].from,rows[i].to,task(rows[i])))]) {
      if (s) taken.push(s); else clear = false
    }
    const own = todo.map(i=>rows[i]), turn = clear && own.every(r=>r.turn !== undefined) ? inTurn(own,taken) ?? (apart(own,taken) ? null : inTurnOver(own,own.map(task),taken)) : null
    if (turn) {
      todo.forEach((i,k)=>{ out[i] = {...out[i],from:hhmm(turn[k]),to:hhmm(turn[k]+dur(rows[i])),suggested:true} })
      continue
    }
    const queue = clear ? todo.filter(i=>dur(rows[i])).sort((a,b)=>dur(rows[b])-dur(rows[a])) : []
    for (const i of todo) if (!queue.includes(i)) out[i] = {...out[i],noSlot:true}
    for (let n = 0; n < queue.length; n++) {
      const i = queue[n], d = dur(rows[i]), t = task(rows[i]), first = OPEN+(rows[i].turn ?? 0), rest = queue.slice(n+1).map(j=>dur(rows[j]))
      let pool = roomy(d,first,taken,rest)
      // Nothing is free: over the reports of other tasks, and over its own or an unknown one only when the day has nothing else.
      if (!pool.length) pool = least(roomy(d,first,taken.filter(x=>x[2] === undefined || x[2] === t),rest),d,t,taken)
      if (!pool.length) pool = least(places(d),d,t,taken)
      // Prefer starts not yet used on other days.
      const rare = Math.min(...pool.map(s=>uses(s)))
      pool = pool.filter(s=>uses(s) === rare)
      if (!pool.length) { out[i] = {...out[i],noSlot:true}; continue }
      const k = rows[i].turn === undefined ? Math.floor(random()*pool.length) : 0, s = pool[k >= 0 && k < pool.length ? k : 0]
      used.set(s,uses(s)+1)
      taken.push([s,s+d,t])
      out[i] = {...out[i],from:hhmm(s),to:hhmm(s+d),suggested:true}
    }
  }
  return out
}
