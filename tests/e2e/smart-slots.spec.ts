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
  // Twelve hours are more than the day has. The third one lies over the others instead of behind them in the evening.
  const three = placeSlots([row(D[0],240),row(D[0],240),row(D[0],240)],days('free'),seeded(3))
  expect(three.every(r=>r.suggested && !r.noSlot)).toBe(true)
  three.forEach(r=>valid([r]))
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

test('unavailable or invalid days flag noSlot and invent nothing',()=>{
  flagged([row(D[0],60)],days('occupied'))
  flagged([row(D[0],60)],{[D[0]]:{occupied:[{from:'12:00',to:'11:00'}]}})
  flagged([row(D[0],0)],days('free'))
  // More than eighteen hours do not end at six in any way.
  flagged([row(D[0],1095)],days('free'))
})

test('what the app chooses ends at six, however full the day is and whoever it is for',()=>{
  const other = [{taskId:202,from:'09:00',to:'18:00'}], own = [{taskId:101,from:'09:00',to:'18:00'}], open = [{from:'09:00',to:'18:00'}]
  const split = [{taskId:101,from:'09:00',to:'12:00'},{taskId:202,from:'12:00',to:'15:30'},{taskId:101,from:'15:30',to:'18:00'}], late = [{taskId:101,from:'09:00',to:'17:15'},{taskId:202,from:'17:15',to:'21:00'}]
  for (const occupied of [other,own,open,split,late]) for (const minutes of [60,180,190,475]) for (const tasks of [TASK_OF,{}]) for (const random of [()=>0,()=>0.999,seeded(5)]) {
    const [r] = placeSlots([row(D[0],minutes)],{[D[0]]:{occupied}},random,tasks)
    expect(r, JSON.stringify([occupied,minutes])).toMatchObject({suggested:true})
    valid([r])
  }
  // The same for several reports, which stand one behind the other as long as the day is long enough for them.
  for (const occupied of [other,own,open,split,late]) for (const turn of [undefined,0]) {
    const out = placeSlots([180,120,120].map((minutes,i)=>({...row(D[0],minutes),routeId:['r1','r2','zz'][i],turn})),{[D[0]]:{occupied}},seeded(9),TASK_OF)
    expect(out.every(r=>r.suggested), JSON.stringify([occupied,turn])).toBe(true)
    turn === undefined ? out.forEach(r=>valid([r])) : valid(out)
  }
})

test('several reports on a full day keep their order, and lie over as little as possible',()=>{
  const turns = (minutes:number[],occupied:object[],turn:number[] = [])=>placeSlots(minutes.map((d,i)=>({...row(D[0],d),routeId:i ? 'r2' : 'r1',turn:turn[i] ?? 0})),{[D[0]]:{occupied}} as Record<string,SmartDay>,()=>0,TASK_OF).map(r=>`${r.from}-${r.to}`)
  const at = (from:string,to:string,taskId = 303)=>({taskId,from,to})
  expect(turns([180,120],[at('09:00','18:00')])).toEqual(['09:00-12:00','12:00-14:00'])
  // Three free hours for four: one hour is over the report before them.
  expect(turns([120,120],[at('09:00','15:00')])).toEqual(['14:00-16:00','16:00-18:00'])
  // The free hours in the morning and in the evening are used, too.
  expect(turns([60,60,60],[at('10:00','17:00')])).toEqual(['09:00-10:00','10:00-11:00','17:00-18:00'])
  // The second half of the day stays the second half.
  expect(turns([270],[at('09:00','18:00')],[270])).toEqual(['13:30-18:00'])
  expect(turns([270,270],[at('09:00','12:00')],[0,270])).toEqual(['09:00-13:30','13:30-18:00'])
  // Its own task is left alone while there is any other place.
  expect(turns([180],[at('09:00','12:00',101),at('12:00','18:00')])).toEqual(['12:00-15:00'])
})

test('its own task is overlapped only when nothing else is left, and never at the very same time',()=>{
  const place = (minutes:number,occupied:object[],random = ()=>0)=>{ const [r] = placeSlots([row(D[0],minutes)],{[D[0]]:{occupied}} as Record<string,SmartDay>,random,TASK_OF); return r.noSlot ? 'none' : `${r.from}-${r.to}` }
  // Two free hours for three: one hour is over its own task.
  expect(place(180,[{taskId:101,from:'09:00',to:'16:00'}])).toBe('15:00-18:00')
  // Rather all three hours over another task than one minute over its own.
  for (const random of [()=>0,()=>0.999]) expect(place(180,[{taskId:101,from:'09:00',to:'13:00'},{taskId:202,from:'13:00',to:'16:00'},{taskId:101,from:'17:00',to:'18:00'}],random)).toMatch(/^1[34]:/)
  // The same task from nine to six is there already.
  expect(place(540,[{taskId:101,from:'09:00',to:'18:00'}])).toBe('none')
  for (const random of [()=>0,()=>0.3,()=>0.6,()=>0.999]) expect(place(180,[{taskId:101,from:'09:00',to:'12:00'},{taskId:101,from:'12:00',to:'15:00'},{taskId:101,from:'15:00',to:'18:00'}],random)).not.toMatch(/^(09|12|15):00/)
})

test('more than nine hours end at six and begin earlier',()=>{
  const first = (minutes:number,day:SmartDay)=>{ const [r] = placeSlots([row(D[0],minutes)],{[D[0]]:day},()=>0.5,TASK_OF); return `${r.from}-${r.to}` }
  expect(first(600,'free')).toBe('08:00-18:00')
  expect(first(605,'free')).toBe('07:45-17:50')
  expect(first(720,{occupied:[{taskId:202,from:'10:00',to:'19:00'}]})).toBe('06:00-18:00')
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

test('a full day may overlap a different known HRS task, and its own reports stand beside each other',()=>{
  const [a,b] = placeSlots([row(D[0],240),via(row(D[0],240),'r1b')],full(202),seeded(3),TASK_OF)
  for (const r of [a,b]) {
    expect(r.suggested).toBe(true)
    expect(mins(r.from)).toBeGreaterThanOrEqual(540)
    expect(mins(r.to)).toBeLessThanOrEqual(1080)
    expect(mins(r.to)-mins(r.from)).toBe(240)
  }
  // Two routes of HRS task 101 still never overlap each other.
  expect(mins(a.to) <= mins(b.from) || mins(b.to) <= mins(a.from)).toBe(true)
})

test('an explicit row of another task can be overlapped only when nothing is free',()=>{
  const fixed = via(row(D[0],540,'09:00','18:00'),'r2')
  const out = placeSlots([row(D[0],60),fixed],days('free'),()=>0,TASK_OF)
  expect(out[0]).toMatchObject({from:'09:00',to:'10:00',suggested:true})
  expect(out[1]).toEqual(fixed)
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
