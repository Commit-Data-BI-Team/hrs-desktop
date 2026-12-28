import {test,expect} from '@playwright/test'
import {smartCatalog,suggestDraft} from '../../src/smartLog'
import {planReports} from '../../src/smartPlan'
import {afterSave,resolveDayRows,resizeReport} from '../../src/dayIntegrity'
import {stageDay,verifyDay} from '../../src/dayRecovery'
import {hrsClash} from '../../src/smartSlots'

const today='2026-12-21'
const routes = smartCatalog(['Sick','Vacation','Website'].map((taskName,i)=>({
  taskName,taskId:i+1,customerName:i<2?'Example':'Acme',projectName:i<2?'Absence':'Portal'
})),[],[],{})
const vacation=routes[1]
const row={taskId:2,hours_HHMM:'09:00',comment:'חופש',reporting_from:'OFFICE'}
const slot={...row,from:'09:00',to:'18:00'}
const hourly={...row,from:'',to:''}

test('explicit vacation cannot become Sick via a customer alias or an AI suggestion',()=>{
  const catalog=routes.map(r=>({...r,learnedAliases:['חופש']}))
  const result=planReports('חופש מה3 לחודש עד ה12 לחודש',today,today,catalog)
  if(!result||!('rows' in result))throw Error('Missing vacation preview')
  expect(result.rows.map(r=>r.date)).toEqual(['03','06','07','08','09','10'].map(d=>'2026-12-'+d))
  for(const r of result.rows)expect(r).toMatchObject({routeId:vacation.id,from:'09:00',to:'18:00',comment:'חופש'})
  for(const s of ['חופש היום','מחר חופשה','annual leave','vacation','PTO']) {
    expect(suggestDraft(s,today,catalog,{task:'Sick'}).match?.name).toBe('Vacation')
  }
  for(const s of ['חולה מחר','מחלה','sick leave','חופשת מחלה','יום מחלה']) {
    expect(suggestDraft(s,today,catalog).match?.name).toBe('Sick')
  }
  expect(suggestDraft('Acme 10:00-11:00, vacation planning',today,routes).match?.name).not.toBe('Vacation')
  expect(suggestDraft('חופש',today,[routes[0]]).match).toBeNull()
  const both=suggestDraft('חופש',today,[...routes,{...vacation,id:'other',name:'Annual leave'}])
  expect(both.match).toBeNull()
  expect(both.candidateIds).toEqual([vacation.id,'other'])
})

test('HRS task envelopes carry the only real clock range for a FROM_TO report',()=>{
  const detail={id:1,from:'09:00',to:'18:00',hours_HHMM:'09:00',hours:9,comment:'חופש',reporting_from:'OFFICE'}
  const task={taskId:2,reporting_mode:'FROM_TO',reports:[detail]}
  const resolved=resolveDayRows([row],[{...task,taskId:1},task])
  expect(resolved).toEqual([slot])
  expect(afterSave([], [slot],resolved)).toBe('saved')
  expect(()=>resolveDayRows([row],[{...task,taskId:9}],true)).toThrow()
  expect(()=>resolveDayRows([row],[{...task,reports:[{...detail,taskId:9}]}],true)).toThrow()
  expect(()=>resolveDayRows([row],[{...task,reports:[{...detail,comment:'changed'}]}],true)).toThrow()
  expect(()=>resolveDayRows([row],[{...task,reports:[]}],true)).toThrow()
  const evening={...detail,from:'11:00',to:'20:00'}
  // The hours stand on their task, at a time of their own.
  expect(afterSave([], [slot],resolveDayRows([row],[{...task,reports:[evening]}],true))).toBe('saved')
  expect(()=>resolveDayRows([row],[{...task,reports:[detail,evening]}])).toThrow()
})

test('duration-only verification preserves strict slots and row identity',()=>{
  expect(resolveDayRows([row],[{taskId:2,reporting_mode:'HOURLY'}])).toEqual([hourly])
  expect(resolveDayRows([{...row,from:'00:00',to:'00:00'}],[{taskId:2,reporting_mode:'HOURLY'}])).toEqual([hourly])
  expect(()=>resolveDayRows([{...row,from:'00:00',to:'00:00'}],[],true)).toThrow()
  expect(()=>resolveDayRows([row],[])).toThrow(/did not send the times/)
  expect(()=>resolveDayRows([{...row,from:'09:00'}],[],true)).toThrow()
  expect(()=>resolveDayRows([row],[{taskId:2,reporting_mode:'FROM_TO'}],true)).toThrow()
  expect(()=>resolveDayRows([row],[{...slot,comment:'another'}],true)).toThrow()
  expect(resizeReport(hourly,'01:30','partial')).toEqual({...hourly,hours_HHMM:'01:30',comment:'partial'})
  const other={...slot,taskId:45}
  expect(afterSave([other],[other,slot],[hourly,other])).toBe('saved')
  expect(afterSave([other],[other,slot],[hourly,{...other,from:'08:00',to:'17:00'}])).toBe('saved')
  expect(afterSave([other],[other,slot],[hourly])).toBe('other')
  for(const [changed,became] of [[{taskId:3},'other'],[{hours_HHMM:'08:00'},'other'],[{comment:'different'},'saved'],[{reporting_from:'HOME'},'saved']] as const)
    expect(afterSave([], [slot],[{...hourly,...changed}])).toBe(became)
  // What HRS did not take is not called saved, whatever was to change.
  for(const change of [{comment:'different'},{from:'10:00',to:'19:00'},{hours_HHMM:'08:00',to:'17:00'},{reporting_from:'HOME'}])
    expect(afterSave([other,slot],[other,{...slot,...change}],[slot,other])).toBe('as before')
  expect(afterSave([hourly,other],[{...hourly,comment:'different'},other],[{...hourly,from:'00:00',to:'09:00'},other])).toBe('as before')
  expect(hrsClash({occupied:[hourly]},2,'11:00','12:00')).toBe('same')
  expect(hrsClash({occupied:[hourly]},45,'11:00','12:00')).toBe('')
})

test('ambiguous delivery can be verified by a unique duration without replaying any write',async()=>{
  const data=new Map<string,string>()
  const store={getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>data.set(k,v),removeItem:(k:string)=>data.delete(k)} as Storage
  await stageDay(store,'session',today,'owner',[],[slot],{})
  expect(JSON.stringify([...data.values()])).not.toContain('חופש')
  expect((await verifyDay(store,'session',today,'owner',[hourly]))?.committed).toBe(true)
  await expect(verifyDay(store,'session',today,'owner',[{...hourly,taskId:1}])).rejects.toThrow(/different/)
  // The hours stand on their task, so HRS took the report, whatever times and words it shows.
  for (const own of [{...slot,from:'08:00',to:'17:00'},{...hourly,comment:'other'}]) expect((await verifyDay(store,'session',today,'owner',[own]))?.committed).toBe(true)
  await expect(verifyDay(store,'session',today,'other',[hourly])).rejects.toThrow(/original/)
  // Old installations only recorded the two original fingerprints.
  const key=[...data.keys()][0]
  const legacy=JSON.parse(data.get(key)!)
  delete legacy.hourlyAfter
  delete legacy.lengths
  store.setItem(key,JSON.stringify(legacy))
  expect((await verifyDay(store,'session',today,'owner',[hourly]))?.committed).toBe(true)
  expect(hourly.from).toBe('')
  await expect(verifyDay(store,'session',today,'owner',[{...hourly,taskId:1}])).rejects.toThrow(/different/)
  await expect(verifyDay(store,'session',today,'owner',[{...hourly,comment:'other'}])).rejects.toThrow(/different/)
})
