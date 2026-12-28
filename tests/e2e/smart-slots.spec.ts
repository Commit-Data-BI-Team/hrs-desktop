// Pure unit test: npx playwright test tests/e2e/smart-slots.spec.ts
import { expect, test } from '@playwright/test'
import type { PlanRow } from '../../src/smartPlan'
import { hrsClash, placeSlots } from '../../src/smartSlots'
import type { SmartDay } from '../../src/smartSlots'

type Out = PlanRow&{suggested?:boolean;noSlot?:boolean}
const D = ['2026-12-13','2026-12-14','2026-12-15','2026-12-16']
const mins = (v:string) => +v.slice(0,2)*60 + +v.slice(3)
const row = (date:string,durationMinutes:number|null,from='',to=''):PlanRow =>
  ({date,from,to,comment:'שוטף',routeId:'r1',defaultHours:false,durationMinutes})
const days = (v:SmartDay,dates=D):Record<string,SmartDay> => Object.fromEntries(dates.map(d=>[d,v] as const))
const seeded = (seed:number) => () => (seed = seed*16807%2147483647)/2147483647
// Same-date rows only: suggestions are quarter-hour starts inside 09:00-18:00, exact length, no overlaps.
const valid = (out:Out[]) => {
  for (const r of out.filter(x=>x.suggested)) {
    expect(r.from).toMatch(/^(09|1[0-7]):(00|15|30|45)$/)
    expect(mins(r.to)-mins(r.from)).toBe(r.durationMinutes)
    expect(mins(r.to)).toBeLessThanOrEqual(1080)
  }
  const spans = out.filter(r=>r.from && r.to).map(r=>[mins(r.from),mins(r.to)]).sort((a,b)=>a[0]-b[0])
  spans.forEach((s,i)=>{ if (i) expect(s[0]).toBeGreaterThanOrEqual(spans[i-1][1]) })
}
const flagged = (rows:PlanRow[],d:Record<string,SmartDay>) =>
  expect(placeSlots(rows,d)).toEqual(rows.map(r=>r.from ? r : {...r,noSlot:true}))

test('four 4h days get 16h across distinct slots',()=>{
  for (const random of [undefined,()=>0,()=>0.999,seeded(7)]) {
    const out = placeSlots(D.map(d=>row(d,240)),days('free'),random)
    expect(out.every(r=>r.suggested && !r.noSlot)).toBe(true)
    expect(out.map(r=>r.date)).toEqual(D)
    expect(out.reduce((n,r)=>n+mins(r.to)-mins(r.from),0)).toBe(960)
    expect(new Set(out.map(r=>r.from)).size).toBe(4)
    out.forEach(r=>valid([r]))
  }
})

test('two entries share one day without wasting the gap',()=>{
  for (let seed = 1; seed <= 40; seed++) {
    const out = placeSlots([row(D[0],240),row(D[0],240)],days('free'),seeded(seed))
    expect(out.map(r=>r.suggested)).toEqual([true,true])
    valid(out)
  }
  const three = placeSlots([row(D[0],240),row(D[0],240),row(D[0],240)],days('free'),seeded(3))
  expect(three.filter(r=>r.suggested)).toHaveLength(2)
  expect(three.filter(r=>r.noSlot)).toEqual([{...row(D[0],240),noSlot:true}])
  valid(three)
})

test('explicit rows stay fixed and are placed around, even when later in input',()=>{
  const fixed = row(D[0],120,'10:00','12:00'), input = [row(D[0],360),fixed], before = JSON.stringify(input)
  expect(placeSlots(input,days('free'),seeded(5))).toEqual([{...row(D[0],360,'12:00','18:00'),suggested:true},fixed])
  expect(JSON.stringify(input)).toBe(before)
})

test('occupied entries are avoided and exact remainders kept',()=>{
  const busy:Record<string,SmartDay> = {[D[0]]:{occupied:[{from:'09:00',to:'13:10'}]}}
  expect(placeSlots([row(D[0],190)],busy,()=>0)[0]).toMatchObject({from:'13:15',to:'16:25',suggested:true})
  expect(placeSlots([row(D[0],190)],busy,()=>0.999)[0]).toMatchObject({from:'14:45',to:'17:55',suggested:true})
  expect(placeSlots([row(D[0],75)],days('free'),()=>0.999)[0]).toMatchObject({from:'16:45',to:'18:00',suggested:true})
})

test('blocked, unavailable or invalid days flag noSlot and invent nothing',()=>{
  flagged([row(D[0],60),row(D[0],540,'09:00','18:00')],days('free'))
  flagged([row(D[0],60)],days('occupied'))
  flagged([row(D[0],60)],{[D[0]]:{occupied:[{from:'12:00',to:'11:00'}]}})
  flagged([row(D[0],60)],{[D[0]]:{occupied:[{from:'09:00',to:'17:15'}]}})
  flagged([row(D[0],600)],days('free'))
})

test('holiday, unknown and missing days are left untouched',()=>{
  for (const d of [days('holiday'),days('unknown'),{}]) {
    const rows = [row(D[0],120),row(D[1],120,'09:00','11:00')]
    expect(placeSlots(rows,d)).toStrictEqual(rows)
  }
})

// Task-aware rules. routeId -> numeric HRS task; r1 and r1b are two routes of the same HRS task.
const TASK_OF = {r1:101,r1b:101,r2:202}
const via = (r:PlanRow,routeId:string):PlanRow => ({...r,routeId})
const full = (taskId?:number):Record<string,SmartDay> =>
  ({[D[0]]:{occupied:[taskId ? {taskId,from:'09:00',to:'18:00'} : {from:'09:00',to:'18:00'}]}})

test('free time is still preferred when HRS tasks are known',()=>{
  const busy:Record<string,SmartDay> = {[D[0]]:{occupied:[{taskId:202,from:'09:00',to:'13:10'}]}}
  expect(placeSlots([row(D[0],190)],busy,()=>0,TASK_OF)[0]).toMatchObject({from:'13:15',to:'16:25',suggested:true})
})

test('a full day may overlap a different known HRS task, never the same or an unknown one',()=>{
  const [a,b] = placeSlots([row(D[0],240),via(row(D[0],240),'r1b')],full(202),seeded(3),TASK_OF)
  for (const r of [a,b]) {
    expect(r.suggested).toBe(true)
    expect(mins(r.from)).toBeGreaterThanOrEqual(540)
    expect(mins(r.to)).toBeLessThanOrEqual(1080)
    expect(mins(r.to)-mins(r.from)).toBe(240)
  }
  // Two routes of HRS task 101 still never overlap each other.
  expect(mins(a.to) <= mins(b.from) || mins(b.to) <= mins(a.from)).toBe(true)
  expect(placeSlots([row(D[0],60)],full(101),()=>0,TASK_OF)).toEqual([{...row(D[0],60),noSlot:true}])
  expect(placeSlots([row(D[0],60)],full(),()=>0,TASK_OF)).toEqual([{...row(D[0],60),noSlot:true}])
  expect(placeSlots([via(row(D[0],60),'zz')],full(202),()=>0,TASK_OF)).toEqual([{...via(row(D[0],60),'zz'),noSlot:true}])
  expect(placeSlots([row(D[0],60)],full(202),()=>0)).toEqual([{...row(D[0],60),noSlot:true}])
})

test('an explicit row of another task can be overlapped only when nothing is free',()=>{
  const fixed = via(row(D[0],540,'09:00','18:00'),'r2')
  const out = placeSlots([row(D[0],60),fixed],days('free'),()=>0,TASK_OF)
  expect(out[0]).toMatchObject({from:'09:00',to:'10:00',suggested:true})
  expect(out[1]).toEqual(fixed)
  // The same HRS task reached through another route id stays blocked.
  expect(placeSlots([row(D[0],60),via(fixed,'r1b')],days('free'),()=>0,TASK_OF)[0]).toEqual({...row(D[0],60),noSlot:true})
})

test('an unavoidable overlap with another task is kept as small as possible',()=>{
  const busy:Record<string,SmartDay> = {[D[0]]:{occupied:[{taskId:202,from:'09:00',to:'17:30'}]}}
  expect(placeSlots([row(D[0],60)],busy,()=>0,TASK_OF)[0]).toMatchObject({from:'17:00',to:'18:00',suggested:true})
})

test('hrsClash: only the same HRS task collides; unknown or unreadable entries are never free',()=>{
  const day:SmartDay = {occupied:[{taskId:101,from:'09:00',to:'11:00'},{taskId:202,from:'11:00',to:'13:00'},{from:'15:00',to:'16:00'}]}
  expect(hrsClash(day,101,'09:00','11:00')).toBe('same') // duplicate
  expect(hrsClash(day,101,'10:30','12:00')).toBe('same') // partial
  expect(hrsClash(day,101,'09:30','10:00')).toBe('same') // contained
  expect(hrsClash(day,101,'11:00','13:00')).toBe('') // adjacent to its own block, exact range of another task
  expect(hrsClash(day,101,'16:00','17:00')).toBe('') // second block of the same task
  expect(hrsClash(day,303,'09:00','13:00')).toBe('') // contains two other tasks
  expect(hrsClash(day,303,'15:30','16:30')).toBe('unknown') // entry without a task id
  expect(hrsClash(day,undefined,'09:00','10:00')).toBe('unknown') // row without a task id
  expect(hrsClash(day,101,'','10:00')).toBe('unknown')
  expect(hrsClash({occupied:[{taskId:202,from:'',to:'10:00'}]},101,'14:00','15:00')).toBe('unknown')
  for (const d of ['free','occupied','holiday','unknown',undefined] as const) expect(hrsClash(d,101,'09:00','10:00')).toBe('')
})
