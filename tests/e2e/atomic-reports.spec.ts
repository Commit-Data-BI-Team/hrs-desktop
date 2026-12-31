import { expect, test } from '@playwright/test'
import { moveUnconfirmed, stageDay, verifyDay, outstandingDates } from '../../src/dayRecovery'
import { reportAccountMatch, visibleAccount } from '../../src/reportProfile'
import { planPersonalWrites, routeNewFallback } from '../../src/personalReportInventory'
import { earlyReports, routesFromTeam } from '../../src/reportRouting'
import { completeReportPages } from '../../src/reportPages'
import { assertValidDay, needsDayDetails, resolveDayRows, withTimes } from '../../src/dayIntegrity'
import { writeDay } from '../../electron/hrs/dayWriter'

test('a report is copied again once its shared task counts on its day, and only then', () => {
  const [a, b, c] = ['2026-12-14|101|03:00|a', '2026-12-16|101|03:00|b', '2026-12-16|102|01:00|c']
  const routes = { [a]: 'page', [b]: 'page', [c]: 'local' }, from = (days: Record<string, string | null>) => (id: string) => days[id]
  const first = earlyReports(routes, [], from({ page: '2026-12-20', local: null }))
  expect(first).toEqual({ early: [a, b, c], due: [] })
  // Somebody moved the first day, and the other task was shared.
  expect(earlyReports(routes, first.early, from({ page: '2026-12-15', local: '2026-12-16' }))).toEqual({ early: [a], due: [b, c] })
  // The task got another number when it was shared.
  expect(earlyReports({ ...routes, [c]: 'shared' }, first.early, from({ page: '2026-12-20', shared: '2026-12-10' }))).toEqual({ early: [a, b], due: [c] })
  // While the team does not name a task nothing is decided about its reports.
  expect(earlyReports(routes, first.early, from({}))).toEqual({ early: [a, b, c], due: [] })
  // What always counted, and a report that is gone, are of no interest.
  expect(earlyReports({ [b]: 'page' }, [a], from({ page: '2026-12-15' }))).toEqual({ early: [], due: [] })
})

test('report pairing never relies on a name or a guessed employee number', () => {
  const email = 'owner@example.test'
  expect(reportAccountMatch('OWNER@example.test',email)).toBe('match')
  expect(reportAccountMatch('owner',email)).toBe('match')
  expect(reportAccountMatch('owner@other.test',email)).toBe('unknown')
  expect(reportAccountMatch('someone@other.test',email)).toBe('mismatch')
  expect(reportAccountMatch('someone@example.test',email)).toBe('mismatch')
  for (const unknown of [null,'','Full Name','person.alternate']) {
    expect(reportAccountMatch(unknown,email)).toBe('unknown')
  }
})

test('the connected account is hidden only from somebody who is surely another person', () => {
  const email = 'owner@example.test', profile = { role: 'manager' }
  expect(visibleAccount('someone@example.test', email, profile)).toEqual({ email: null, profile: null, otherAccount: true })
  for (const login of ['OWNER@example.test', 'owner', 'person.alternate', null]) {
    expect(visibleAccount(login, email, profile), String(login)).toEqual({ email, profile })
  }
  expect(visibleAccount('someone@example.test', null, null)).toEqual({ email: null, profile: null })
})

const day = '2026-02-03'
const fallback = {id:'hrs|7|'+day+'|11|data|data|01:00|review|09:00|10:00|0',
  employee_id:7,task_id:11,seconds:3600,report_date:day,customer:'Data',project:'Data',
  source:'hrs',comment:'review',attribution_fallback:true,from_time:'09:00',to_time:'10:00'}
const original = {...fallback,id:fallback.id.replace('data|data','acme|dev'),customer:'Acme',project:'Dev',
  synced_by:'owner',shared_fictive_task_id:'historical-task',task_name:'Verified'}

test('loss of project metadata never replaces verified history with generic fallback', () => {
  const days = new Set([day])
  const plan = planPersonalWrites([fallback],[original],'owner',days)
  expect(plan).toEqual({creates:[],updates:[],stale:[],adopt:[],review:0})
  for (const old of [[{...original,seconds:1200}],[original,{...original,id:'other'}]]) {
    const blocked = planPersonalWrites([fallback],old,'owner',days)
    expect(blocked.review).toBeGreaterThan(0)
    expect([...blocked.creates,...blocked.updates,...blocked.stale]).toHaveLength(0)
  }
})

test('a returning task catalog cannot unlink an existing timed mission during an edit', () => {
  const incoming = {...fallback,attribution_fallback:false,task_name:'Base task'}
  const unchanged = planPersonalWrites([incoming],[original],'owner',new Set([day]))
  expect(unchanged).toEqual({creates:[],updates:[],stale:[],adopt:[],review:0})
  const changed = {...incoming,id:incoming.id.replace('|review|','|edited|'),comment:'edited'}
  const updated = planPersonalWrites([changed],[original],'owner',new Set([day]))
  expect(updated.review).toBe(0)
  expect(updated.creates).toMatchObject([{
    id:original.id.replace('|review|','|edited|'),comment:'edited',
    customer:'Acme',project:'Dev',shared_fictive_task_id:'historical-task'
  }])
  expect(updated.stale).toEqual([original.id])
  const duplicate = planPersonalWrites([changed],[original,{...original,id:'different'}],'owner',new Set([day]))
  expect(duplicate.review).toBeGreaterThan(0)
  expect(duplicate.stale).toEqual([])
})

// A second computer of the same person, or the phone, knows no shared task of the reports that were made elsewhere. HRS tells it
// the reports of a day, often without their times.
const SHARED = 'historical-task'
const made = (values: Record<string, unknown> = {}) => {
  const row = {employee_id:7,task_id:11,task_name:'Base task',customer:'Acme',project:'Base',report_date:day,seconds:3600,comment:'standup',
    reporting_from:'OFFICE',from_time:'09:00' as string|null,to_time:'10:00' as string|null,shared_fictive_task_id:null as string|null,source:'hrs',...values}
  return {...row,id:['hrs',7,day,11,row.customer,row.project,row.seconds,row.comment,row.from_time ?? '',row.to_time ?? '',values.i ?? 0].join('|').toLowerCase()}
}
const asSaid = (values: Record<string, unknown> = {}) => ({...made(values),attribution_fallback:false})
const kept = (values: Record<string, unknown> = {}) => ({...made({project:'Portal',task_name:'Launch page',shared_fictive_task_id:SHARED,...values}),synced_by:'owner'})
const noTimes = {from_time:null,to_time:null}
const plan = (rows: ReturnType<typeof asSaid>[], old: ReturnType<typeof kept>[]) => {
  const {creates,updates,stale,review} = planPersonalWrites(rows,old,'owner',new Set([day]))
  const short = (r: any) => [r.task_name,r.shared_fictive_task_id ? 'shared' : 'plain',r.seconds/60,r.from_time ?? '-'].join(' ')
  return {creates:creates.map(short),updates:updates.map(short),stale:stale.length,review}
}
const nothing = {creates:[],updates:[],stale:0,review:0}

test('a day that comes without times from another computer keeps the shared tasks and the times of its reports', () => {
  expect(plan([asSaid(noTimes)],[kept()])).toEqual(nothing)
  expect(plan([asSaid(noTimes),asSaid({...noTimes,i:1})],[kept(),kept({from_time:'14:00',to_time:'15:00',i:1})])).toEqual(nothing)
  // One more report of the same HRS task, another one or an equal one, belongs to the HRS task.
  const mail = {...noTimes,comment:'mail',seconds:1800,i:1}
  expect(plan([asSaid(noTimes),asSaid(mail)],[kept()])).toEqual({...nothing,creates:['Base task plain 30 -']})
  expect(plan([asSaid(noTimes),asSaid({...noTimes,i:1})],[kept()])).toEqual({...nothing,creates:['Base task plain 60 -']})
  // One of two equal reports is gone: it does not matter which, they counted in the same place.
  expect(plan([asSaid(noTimes)],[kept(),kept({from_time:'14:00',to_time:'15:00',i:1})])).toEqual({...nothing,stale:1})
})

test('without times nothing is guessed when the shared task of a report is not certain', () => {
  // Another length or another note can be a change of the old report or a new one.
  expect(plan([asSaid({...noTimes,seconds:7200})],[kept()]).review).toBeGreaterThan(0)
  expect(plan([asSaid({...noTimes,comment:'mail'})],[kept()]).review).toBeGreaterThan(0)
  // Of two equal reports one is gone, and they counted in two places.
  expect(plan([asSaid(noTimes)],[kept(),{...made({from_time:'14:00',to_time:'15:00',i:1}),synced_by:'owner'}])).toMatchObject({creates:[],stale:0})
  expect(plan([asSaid(noTimes)],[kept(),{...made({from_time:'14:00',to_time:'15:00',i:1}),synced_by:'owner'}]).review).toBeGreaterThan(0)
  // One of two equal shared reports is gone and another report is new: it can be the old one with another length.
  expect(plan([asSaid(noTimes),asSaid({...noTimes,seconds:7200,i:1})],[kept(),kept({from_time:'14:00',to_time:'15:00',i:1})]).review).toBeGreaterThan(0)
})

test('two reports of one HRS task that begin at the same time are never taken for each other', () => {
  const long = {to_time:'12:00',seconds:10800,comment:'mail',i:1}
  // One more beside a report that is still there as it was. Its own shared task, or none.
  expect(plan([asSaid(),asSaid(long)],[kept()])).toEqual({...nothing,creates:['Base task plain 180 09:00']})
  expect(plan([asSaid(),asSaid({...long,project:'Other',task_name:'Other page',shared_fictive_task_id:'other-task'})],[kept()])).toEqual({...nothing,creates:['Other page shared 180 09:00']})
  // One of the two gets another note: it stays in its shared task, and the other one is left alone.
  expect(plan([asSaid(),asSaid({...long,comment:'mail and calls'})],[kept(),kept(long)])).toEqual({...nothing,creates:['Launch page shared 180 09:00'],stale:1})
  // The first one is at another time now. The second one, which is still there, does not stand in for it.
  const alone = {...made({comment:'mail',to_time:'12:00',seconds:10800,i:1}),synced_by:'owner'}, moved = asSaid({from_time:'11:00',to_time:'12:00'})
  expect(plan([moved,asSaid(long)],[kept(),alone]).review).toBeGreaterThan(0)
  expect(plan([asSaid(),asSaid(long),asSaid({from_time:'14:00',to_time:'15:00',i:2})],[kept(),alone])).toEqual({...nothing,creates:['Base task plain 60 14:00']})
  // Both changed: nobody knows which is which.
  expect(plan([asSaid({comment:'a'}),asSaid({...long,comment:'b'})],[kept(),kept(long)]).review).toBeGreaterThan(0)
})

test('a day with its times gives them to the reports that an older version copied without', () => {
  /** What the team has afterwards. */
  const copied = (rows: ReturnType<typeof asSaid>[], old: ReturnType<typeof kept>[]) => {
    const {creates,updates,stale,review} = planPersonalWrites(rows,old,'owner',new Set([day])), gone = [...stale,...updates.map(r => r.id)]
    return review ? 'review' : [...old.filter(r => !gone.includes(r.id)),...updates,...creates].map(r => r.task_name+' '+(r.from_time ?? '-')).sort()
  }
  const plain = (values: Record<string, unknown> = {}) => ({...made(values),synced_by:'owner'}), later = {from_time:'14:00',to_time:'15:00',i:1}
  expect(copied([asSaid()],[plain(noTimes)])).toEqual(['Base task 09:00'])
  expect(copied([asSaid()],[kept(noTimes)])).toEqual(['Launch page 09:00'])
  expect(copied([{...asSaid({customer:'Data',project:'Data'}),attribution_fallback:true}],[kept(noTimes)])).toEqual(['Launch page 09:00'])
  // Another report of the same HRS task does not stand in the way.
  expect(copied([asSaid(),asSaid({...later,comment:'mail'})],[kept(noTimes)])).toEqual(['Base task 14:00','Launch page 09:00'])
  // Two equal ones in two places: nobody knows which of them was at nine, so both stay without times, and nothing is guessed when one is gone.
  const two = [kept(noTimes),plain({...noTimes,i:1})], unsure = ['Base task -','Launch page -']
  expect(copied([asSaid(),asSaid(later)],two)).toEqual(unsure)
  expect(copied([asSaid(),asSaid(later)],[kept(noTimes)])).toEqual(unsure)
  expect(copied([asSaid(later)],two)).toBe('review')
  // With their times they are told apart.
  expect(copied([asSaid()],[plain(),kept(later)])).toEqual(['Base task 09:00'])
})

test('a computer learns from the team which shared task the own reports belong to', () => {
  const [K,L] = [day+'|09:00',day+'|14:00'], other = {from_time:'14:00',to_time:'15:00',shared_fictive_task_id:'other'}
  const learn = (routes: Record<string,string>, rows: object[], waiting = false) =>
    routesFromTeam(routes,rows as never[],7,() => waiting,(row: {report_date:string; from_time:string|null}) => row.report_date+'|'+row.from_time)
  expect(learn({},[kept(),kept(other),made({from_time:'16:00'})])).toEqual({[K]:SHARED,[L]:'other'})
  // Changed on the other computer: the team has the newer word. A day that waits here has it itself.
  expect(learn({[K]:'old'},[kept()])).toEqual({[K]:SHARED})
  const mine = {[K]:'mine'}
  expect(learn(mine,[kept()],true)).toBe(mine)
  // What the team does not have may still be on its way. Colleagues, imports and reports without times say nothing.
  expect(learn(mine,[made(),{...kept(),employee_id:8},{...kept(),source:'hrs_manual'},kept(noTimes)])).toBe(mine)
})

test('a link is forgotten when the team has the report at other times, and never one that may still be right', () => {
  const at = (date: string, comment: string, slot = '') => date+'|'+comment+(slot && '|slot:'+slot)
  const learn = (routes: Record<string,string>, rows: object[], waiting = (_date: string) => false) => routesFromTeam(routes,rows as never[],7,waiting,
    (row: any) => at(row.report_date,row.comment,row.from_time ? row.from_time+'-'+row.to_time : ''))
  const nine = at(day,'standup','09:00-10:00'), two = at(day,'standup','14:00-15:00')
  const later = {from_time:'14:00',to_time:'15:00',shared_fictive_task_id:'other'}
  // The phone moved the report to two o'clock and into another shared task, or deleted the first of two equal ones.
  for (const known of [{[nine]:SHARED},{[nine]:SHARED,[two]:'other'}]) expect(learn(known,[kept(later)])).toEqual({[two]:'other'})
  // Logged here and not in the team data yet: the day waits. Another day, another report and one without times say nothing about it.
  const links = {[nine]:SHARED}
  expect(learn(links,[kept(later)],date => date === day)).toBe(links)
  for (const rows of [[],[made({report_date:'2026-01-03'})],[made({comment:'mail'})],[{...made(later),employee_id:8}],[made({...later,shared_fictive_task_id:null}),kept(noTimes)]])
    expect(learn(links,rows)).toBe(links)
  // Neither does a month forget the links of another one.
  const old = at('2026-01-03','standup','09:00-10:00')
  expect(learn({[old]:SHARED},[kept(later)])).toEqual({[old]:SHARED,[two]:'other'})
})

const typedStorageMock=(data:Map<string,string>):Storage=>({
  getItem:(k:string)=>data.get(k)??null,
  setItem:(k:string,v:string):void=>{data.set(k,v)},
  removeItem:(k:string):void=>{data.delete(k)},
  clear:():void=>{data.clear()},
  get length(){return data.size},
  key:(i:number)=>[...data.keys()][i]??null,
})

test('a lost HRS receipt keeps separate slots; no automatic replay or cross-user recovery', async()=>{
  const data=new Map<string,string>()
  const store=typedStorageMock(data)
  const row={taskId:11,hours_HHMM:'01:00',comment:'private text',reporting_from:'OFFICE'}
  const rows=[{...row,from:'09:00',to:'10:00'},{...row,from:'11:00',to:'12:00'}]
  const routes={'11|09:00|10:00':'A','11|11:00|12:00':'B'}
  await stageDay(store,'session',day,'profile',[],rows,routes)
  expect(JSON.stringify([...data.values()])).not.toContain('private text')
  expect(outstandingDates(store,'other')).toEqual([])
  await expect(verifyDay(store,'session',day,'other',rows)).rejects.toThrow(/original/)
  await expect(verifyDay(store,'session',day,'profile',rows.slice(1))).rejects.toThrow(/different/)
  expect((await verifyDay(store,'session',day,'profile',[]))?.routes).toEqual({})
  const receipt=await verifyDay(store,'session',day,'profile',rows.reverse())
  expect(receipt?.routes).toEqual(routes)
  receipt?.clear()
  expect(outstandingDates(store,'session')).toEqual([])
})

test('a day whose save ended during a new sign-in is not left locked under the new one', async()=>{
  const store=typedStorageMock(new Map())
  const row={taskId:11,hours_HHMM:'01:00',comment:'a',reporting_from:'OFFICE',from:'09:00',to:'10:00'}
  // The answer of the save comes when the receipt has moved on already.
  const saved=await stageDay(store,'before',day,'profile',[],[row],{})
  moveUnconfirmed(store,'before','now')
  expect(outstandingDates(store,'now')).toEqual([day])
  saved()
  expect(outstandingDates(store,'now')).toEqual([])
  // So does the answer of its Check, and what was staged since then stays.
  await stageDay(store,'before',day,'profile',[],[row],{})
  const checked=await verifyDay(store,'before',day,'profile',[row])
  moveUnconfirmed(store,'before','now')
  checked?.clear()
  expect(outstandingDates(store,'now')).toEqual([])
  await stageDay(store,'now',day,'profile',[row],[],{})
  checked?.clear()
  expect(outstandingDates(store,'now')).toEqual([day])
})

test('a day that is neither as before nor as it was sent is right only when a person says so', async()=>{
  const store=typedStorageMock(new Map())
  const row={taskId:11,hours_HHMM:'01:00',comment:'entered on the website',reporting_from:'OFFICE',from:'09:00',to:'10:00'}
  const routes={'11|09:00|10:00':'A'}
  await stageDay(store,'session',day,'profile',[],[{...row,comment:'sent',hours_HHMM:'02:00',to:'11:00'}],routes)
  await expect(verifyDay(store,'session',day,'profile',[row])).rejects.toThrow(/different/)
  // A copy that nobody watches never gets this far, and another account does not either.
  await expect(verifyDay(store,'session',day,'other',[row],true)).rejects.toThrow(/original/)
  // Without a team account HRS alone answers.
  for (const profile of ['profile',undefined]) {
    const seen=await verifyDay(store,'session',day,profile,[row],true)
    expect(seen).toMatchObject({committed:false,other:true,routes})
    expect((await verifyDay(store,'session',day,profile,[],true))).toMatchObject({committed:false,other:false,routes:{}})
  }
  expect(outstandingDates(store,'session')).toEqual([day])
  ;(await verifyDay(store,'session',day,undefined,[row],true))?.clear()
  expect(outstandingDates(store,'session')).toEqual([])
})

test('a save that HRS wrote in its own way counts by the hours of its tasks', async () => {
  const store=typedStorageMock(new Map())
  const row={taskId:11,hours_HHMM:'09:00',comment:'sent',reporting_from:'OFFICE',from:'09:00',to:'18:00'}
  const seen=async(rows:(typeof row)[])=>{ const {committed,other}=(await verifyDay(store,'session',day,'profile',rows,true))!; return [committed,other] }
  await stageDay(store,'session',day,'profile',[],[row],{})
  expect(await seen([{...row,comment:'Sent',from:'00:00',to:'09:00'}])).toEqual([true,false])
  expect(await seen([])).toEqual([false,false])
  expect(await seen([{...row,hours_HHMM:'08:00',to:'17:00'}])).toEqual([false,true])
})

test('a receipt survives a reordered reread when different tasks share a start', async()=>{
  const data=new Map<string,string>()
  const store=typedStorageMock(data)
  const row={taskId:11,hours_HHMM:'01:00',comment:'same note',reporting_from:'OFFICE',from:'09:00',to:'10:00'}
  const rows=[row,{...row,taskId:12},{...row,taskId:13,hours_HHMM:'00:30',to:'09:30'}]
  const routes={'11|09:00|10:00':'A','12|09:00|10:00':'B','13|09:00|09:30':'C'}
  await stageDay(store,'session',day,'profile',[],rows,routes)
  for (const reread of [[...rows].reverse(),[rows[1],rows[2],rows[0]]])
    expect((await verifyDay(store,'session',day,'profile',reread))?.routes).toEqual(routes)
  await expect(verifyDay(store,'session',day,'profile',[rows[0],{...rows[1],taskId:14},rows[2]]))
    .rejects.toThrow(/different/)
})

test('a missing time is resolved per task and never guessed', () => {
  const a={taskId:11,hours_HHMM:'01:00',comment:'a'}, b={taskId:12,hours_HHMM:'01:00',comment:'b'}
  const nine={from:'09:00',to:'10:00'}, eleven={from:'11:00',to:'12:00'}
  // Another task already holds 09:00–10:00: the second task still takes its own detail.
  expect(resolveDayRows([{...a,...nine},b],[{...b,...nine}])).toEqual([{...a,...nine},{...b,...nine}])
  // The same task's known slot is not reused for its second block.
  expect(resolveDayRows([{...a,...nine},a],[{...a,...nine},{...a,...eleven}]))
    .toEqual([{...a,...nine},{...a,...eleven}])
  expect(()=>resolveDayRows([{...a,...nine},b],[{...a,...nine}])).toThrow(/did not send the times of this report/)
  expect(()=>resolveDayRows([{...a,...nine},b],[{...b,...nine},{...b,...eleven}])).toThrow(/did not send the times of this report/)
})

test('identical reports of one task are paired with exactly as many slots', () => {
  const row={taskId:7,hours_HHMM:'02:00',comment:'שוטף',reporting_from:'OFFICE'}
  const slot=(from:string,to:string)=>({id:1,from,to,hours_HHMM:'02:00',comment:'שוטף',reporting_from:'OFFICE'})
  const task=(...reports:object[])=>[{taskId:7,reporting_mode:'FROM_TO',reports}]
  const nine=slot('09:00','11:00'), two=slot('14:00','16:00'), five=slot('17:00','19:00')
  const times=(rows:{from:string;to:string}[])=>rows.map(r=>r.from+'-'+r.to)
  // The order of the HRS reply does not matter.
  expect(times(resolveDayRows([row,row],task(two,nine),true))).toEqual(['09:00-11:00','14:00-16:00'])
  expect(times(resolveDayRows([row,row,row],task(five,nine,two)))).toEqual(['09:00-11:00','14:00-16:00','17:00-19:00'])
  // HRS holds the same report twice: both are at that time, and the day can be repaired.
  expect(times(resolveDayRows([row,row],task(nine,nine),true))).toEqual(['09:00-11:00','09:00-11:00'])
  expect(times(resolveDayRows([row,{...row,comment:'other'}],task({...nine,comment:'other'},nine)))).toEqual(['09:00-11:00','09:00-11:00'])
  // A missing or surplus slot is still never guessed.
  for (const reports of [[nine],[nine,two,five],[nine,nine,two]])
    expect(()=>resolveDayRows([row,row],task(...reports),true)).toThrow(/did not send the times of this report/)
  // Rows that differ in anything HRS shows are not interchangeable.
  expect(()=>resolveDayRows([row,{...row,comment:'other'}],task({...nine,comment:null},{...two,comment:null}))).toThrow(/did not send the times of this report/)
  expect(()=>resolveDayRows([row,{...row,projectInstance:'other'}],task(nine,two))).toThrow(/did not send the times of this report/)
})

test('equal reports at different places of work are told apart when HRS names the place of each', () => {
  const at = [['08:00', '09:00'], ['10:00', '11:00'], ['14:00', '15:00']], all = ['', 'OFFICE', 'HOME']
  const read = (reports: string[], slots: (string | null)[]) => resolveDayRows(
    reports.map(reporting_from => ({ taskId: 7, hours_HHMM: '01:00', comment: 'plan', reporting_from })),
    [{ taskId: 7, reporting_mode: 'FROM_TO', reports: slots.map((reporting_from, i) => ({ id: i + 1, from: at[i][0], to: at[i][1], comment: 'plan', reporting_from })) }]
  ).map(row => row.from + row.reporting_from).sort()
  for (const day of all.flatMap(a => all.flatMap(b => [[a, b], ...all.map(c => [a, b, c])]))) {
    const there = day.map((place, i) => at[i][0] + place)
    expect(read(day, day)).toEqual(there)
    expect(read([...day].reverse(), day)).toEqual(there)
  }
  // One slot more or less, another place, or slots without their places: nothing is guessed.
  for (const slots of [['', 'OFFICE', 'OFFICE'], ['', 'OFFICE', 'HOME'], ['', '', 'OFFICE'], ['OFFICE'], ['OFFICE', 'HOME'], [null, null]])
    expect(() => read(['', 'OFFICE'], slots)).toThrow(/did not send the times of this report/)
  expect(() => read([''], ['', 'OFFICE'])).toThrow(/did not send the times of this report/)
})

test('the day to look at has the times HRS says, equal reports in time order, and none where it is not clear', () => {
  const said = (rows: { from?: string; to?: string }[]) => rows.map(r => r.from + '-' + r.to)
  const r = (taskId: number, comment = 'plan', hours_HHMM = '01:00') => ({ taskId, comment, hours_HHMM })
  const slots = (taskId: number, ...times: [string, string, string?][]) => ({ taskId, reports: times.map(([from, to, comment = 'plan'], i) => ({ id: i + 1, from, to, comment })) })
  const rows = [r(101), r(102, 'call'), r(101), r(103, 'review', '02:00')]
  // One of the three tasks does not fit: only its report stays without a time.
  expect(said(withTimes(rows, [slots(101, ['14:00', '15:00'], ['09:00', '10:00']), slots(102, ['10:00', '11:00', 'call']), slots(103, ['12:00', '13:00', 'review']), null])))
    .toEqual(['09:00-10:00', '10:00-11:00', '14:00-15:00', '-'])
  expect(said(withTimes(rows, []))).toEqual(['-', '-', '-', '-'])
  // Two slots and three equal reports: which one is missing cannot be known.
  expect(said(withTimes([r(101), r(101), r(101)], [slots(101, ['09:00', '10:00'], ['14:00', '15:00'])]))).toEqual(['-', '-', '-'])
  expect(said(withTimes([{ ...r(101), from: '09:00:00', to: '10:00:00' }, { ...r(102), from: '00:00', to: '00:00' }], []))).toEqual(['09:00-10:00', '-'])
})

test('a second identical segment is confirmed, clears its receipt and leaves the day editable', async () => {
  // The reply shape recorded from HRS: rows without times, the slots nested in their task.
  type Row={taskId:number;hours_HHMM:string;comment:string;reporting_from:string;from:string;to:string}
  let saved:Row[]=[], posts=0
  const read=(readBack=false)=>{
    const rows=saved.map(({taskId,hours_HHMM,comment,reporting_from})=>({taskId,hours_HHMM,comment,reporting_from}))
    const details=[7,8].map(taskId=>({taskId,reporting_mode:'FROM_TO',reports:saved.filter(r=>r.taskId===taskId)
      .map((r,i)=>({id:i+1,from:r.from,to:r.to,hours_HHMM:r.hours_HHMM,comment:r.comment,reporting_from:r.reporting_from}))}))
    return resolveDayRows(rows,rows.some(needsDayDetails)?details:[],readBack)
  }
  const store=typedStorageMock(new Map<string,string>())
  const add=async(row:Row)=>{
    const before=read(), after=[...before,row]
    const clear=await stageDay(store,'session',day,'profile',before,after,{})
    await writeDay(day,after,{before,session:'session'},{currentSession:async()=>'session',read:async(_,readBack)=>read(readBack),
      post:async()=>{posts++;saved=after as Row[]},invalidate:()=>{}})
    expect((await verifyDay(store,'session',day,'profile',read(true)))?.committed).toBe(true)
    clear()
  }
  const row=(from:string,to:string,taskId=7):Row=>({taskId,hours_HHMM:'02:00',comment:'שוטף',reporting_from:'OFFICE',from,to})
  await add(row('09:00','11:00'))
  await add(row('14:00','16:00'))
  await add(row('16:00','18:00',8))
  expect(outstandingDates(store,'session')).toEqual([])
  expect(posts).toBe(3)
  expect(read().map(r=>[r.taskId,r.from,r.to].join(' '))).toEqual(['7 09:00 11:00','7 14:00 16:00','8 16:00 18:00'])
})

test('only the same task collides in time; every row is still validated', () => {
  const row=(taskId:number,from:string,to:string,hours_HHMM='01:00')=>({taskId,from,to,hours_HHMM,comment:'same note'})
  for (const rows of [
    [row(101,'09:00','10:00'),row(202,'09:00','10:00')],
    [row(202,'09:00','10:00'),row(101,'09:00','10:00')],
    [row(101,'09:00','12:00','03:00'),row(202,'10:00','11:00')],
    [row(101,'09:00','10:00'),row(202,'09:30','10:30'),row(101,'10:00','11:00'),row(101,'13:00','14:00')],
  ]) expect(()=>assertValidDay(rows)).not.toThrow()
  for (const rows of [
    [row(101,'09:00','10:00'),row(101,'09:00','10:00')],
    [row(101,'09:00','10:00'),row(202,'08:00','12:00','04:00'),row(101,'09:30','10:30')],
    [row(101,'09:00','12:00','03:00'),row(101,'10:00','11:00')],
  ]) expect(()=>assertValidDay(rows)).toThrow(/overlaps/)
  for (const bad of [row(0,'09:00','10:00'),row(1.5,'09:00','10:00'),row(101,'09:00','09:00','00:00'),
    row(101,'09:00','10:00','02:00'),row(101,'10:00','09:00'),{taskId:101,hours_HHMM:'01:00'}])
    expect(()=>assertValidDay([row(202,'09:00','10:00'),bad])).toThrow(/did not send the times/)
})

test('new fallback can only recover one contemporaneous route, never a Jira task', () => {
  const route = {customer:'Acme',project:'Dev',original_hrs_task_id:11,created_at:'2026-01-01',
    updated_at:'2026-01-04',archived_at:null}
  const resolved = routeNewFallback(fallback,[route,route])
  expect(resolved).toMatchObject({id:original.id,customer:'Acme',project:'Dev'})
  expect(resolved.shared_fictive_task_id).toBeUndefined()
  for (const routes of [[{...route,original_hrs_task_id:12}],[{...route,created_at:'2026-02-04'}],
    [{...route,updated_at:'2026-02-04'}],[{...route,archived_at:'2026-02-02'}],
    [route,{...route,project:'Other'}]]) {
    expect(routeNewFallback(fallback,routes)).toBe(fallback)
  }
})

test('report paging tolerates lower server ceilings and rejects partial or drifting results', async () => {
  const data = Array.from({length:1203},(_,i) => ({id:String(i)}))
  const page = (offset:number) => ({count:data.length,error:null,data:data.slice(offset,offset+173)})
  expect(await completeReportPages(async start => page(start))).toEqual(data)
  for (const change of [{count:null},{count:1234},{data:[]},{data:page(0).data},{error:{message:'offline'}}]) {
    await expect(completeReportPages(async start => start ? {...page(start),...change} : page(start)))
      .rejects.toThrow(/Partial report/)
  }
})
