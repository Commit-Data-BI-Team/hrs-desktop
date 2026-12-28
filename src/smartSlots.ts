import type { PlanRow } from './smartPlan'

/** reported: the meetings of the calendar whose report HRS already has, by their key. */
export type SmartDay = 'free'|'occupied'|'holiday'|'unknown'|'pendingCheck'|{occupied:{taskId?:number;from:string;to:string;minutes?:number;comment?:string}[];absence?:boolean;reported?:string[]}
// A span may carry its numeric HRS task. No task means unknown, which never shares time.
export type Span = [number,number,(number|undefined)?]
type Slotted<T> = T & {suggested?:boolean;noSlot?:boolean}

/** The hours that the app chooses itself: from 09:00 to 18:00, on every quarter of an hour. */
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
const starts = (d:number,busy:Span[]) => {
  const out:number[] = []
  for (let s = OPEN; s+d <= CLOSE; s += STEP) if (busy.every(([a,b])=>s >= b || s+d <= a)) out.push(s)
  return out
}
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

/** Reports of these lengths all find a free time on this day. */
export const fitsIn = (lengths:number[],taken:Span[]) => room([...lengths].sort((a,b)=>b-a),taken) === lengths.length

const over = (s:number,d:number,busy:Span[]) => busy.reduce((n,[a,b])=>n+Math.max(0,Math.min(b,s+d)-Math.max(a,s)),0)

/** Why a range cannot be logged for an HRS task on a day with itemised entries. 'same' is a real overlap with the same task
 *  (duplicates included). 'unknown' means an overlapped entry has no task, or times cannot be read, so nothing proves the range free.
 *  Different known tasks may overlap freely. Days without itemised entries are not judged here. */
export function hrsClash(day:SmartDay|undefined, task:unknown, from:unknown, to:unknown):''|'same'|'unknown' {
  if (!day || typeof day !== 'object') return ''
  const me = span(from,to,task)
  if (!me || !Array.isArray(day.occupied)) return 'unknown'
  let found:''|'unknown' = ''
  for (const o of day.occupied) {
    if (o?.from === '' && o.to === '' && tid(o.taskId) && me[2]) {
      if (o.taskId === me[2]) return 'same'
      continue
    }
    const s = span(o?.from,o?.to,o?.taskId)
    if (!s) found = 'unknown'
    else if (s[0] < me[1] && me[0] < s[1]) {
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

/** Proposes exact times for duration-only rows. Pure: dates stay plain strings, input is never mutated, indices are kept.
 *  `tasks` maps a row's routeId to its numeric HRS task; a row without a known task never overlaps anything. */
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
    const turn = clear && todo.every(i=>rows[i].turn !== undefined) ? inTurn(todo.map(i=>rows[i]),taken) : null
    if (turn) {
      todo.forEach((i,k)=>{ out[i] = {...out[i],from:hhmm(turn[k]),to:hhmm(turn[k]+dur(rows[i])),suggested:true} })
      continue
    }
    const queue = clear ? todo.filter(i=>dur(rows[i])).sort((a,b)=>dur(rows[b])-dur(rows[a])) : []
    for (const i of todo) if (!queue.includes(i)) out[i] = {...out[i],noSlot:true}
    for (let n = 0; n < queue.length; n++) {
      const i = queue[n], d = dur(rows[i]), t = task(rows[i]), rest = queue.slice(n+1).map(j=>dur(rows[j]))
      // Keep starts that leave the most room for the day's other rows, then prefer starts not yet used on other days.
      const roomy = (busy:Span[]) => {
        const all = starts(d,busy).filter(s=>s >= OPEN+(rows[i].turn ?? 0)), fit = all.map(s=>room(rest,[...busy,[s,s+d]])), best = Math.max(...fit)
        return all.filter((_,j)=>fit[j] === best)
      }
      let pool = roomy(taken)
      // Nothing free across tasks: a known task may overlap other known tasks, as little as possible; never its own or an unknown one.
      if (!pool.length && t !== undefined && rows[i].turn === undefined) {
        const soft = roomy(taken.filter(x=>x[2] === undefined || x[2] === t)), cost = soft.map(s=>over(s,d,taken)), low = Math.min(...cost)
        pool = soft.filter((_,j)=>cost[j] === low)
      }
      const least = Math.min(...pool.map(s=>uses(s)))
      pool = pool.filter(s=>uses(s) === least)
      if (!pool.length) { out[i] = {...out[i],noSlot:true}; continue }
      const k = rows[i].turn === undefined ? Math.floor(random()*pool.length) : 0, s = pool[k >= 0 && k < pool.length ? k : 0]
      used.set(s,uses(s)+1)
      taken.push([s,s+d,t])
      out[i] = {...out[i],from:hhmm(s),to:hhmm(s+d),suggested:true}
    }
  }
  return out
}
