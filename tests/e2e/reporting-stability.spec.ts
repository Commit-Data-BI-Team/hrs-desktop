import { test,expect } from '@playwright/test'
import { _electron as electron } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import dayjs from 'dayjs'
import { niceDate } from '../../src/niceDates'
import { openManualReport } from './manual-form'
test.setTimeout(35000)
async function run(scenario:string,cb:(ctx:any)=>Promise<void>) {
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'hrs-no-real-accounts-'))
 const app=await electron.launch({args:['.','--user-data-dir='+dir],env:{...process.env,HRS_E2E:'1',HRS_SPRINT_E2E:'1',E2E_USE_FILE:'1'}})
 try {
 const page=await app.firstWindow()
 const prior=scenario==='edit-twice'||scenario==='quick'
 const date=dayjs().add(scenario.startsWith('future')?1:prior?-1:0,'month').date(12).format('YYYY-MM-DD')
 await app.evaluate(({ipcMain},v)=>{
  const {date,scenario}=v
  const row=(n:number,text:string)=>({taskId:101,taskName:'Design sync',projectInstance:'Website revamp',hours_HHMM:'01:00',comment:text,reporting_from:'OFFICE',from:String(10+n).padStart(2,'0')+':00',to:String(11+n).padStart(2,'0')+':00'})
  const rows=['alpha','bravo','charlie'].map((name,i)=>row(i,name))
  const x:any={day:['quick','future-create','future-missing'].includes(scenario)?[]:rows.slice(0,scenario==='future-one'?1:3),writes:[],jira:[],sb:[],reads:[],prompts:[]}
  Object.assign(globalThis,{fixture:x})
  const mock=(n:string,f:Function)=>{ipcMain.removeHandler(n);ipcMain.handle(n,(_, ...a)=>f(...a))}
  if(scenario.startsWith('future')){
    mock('smart-log:status',()=>({phase:'ready',notice:false}))
    mock('smart-log:extract',(text:string)=>{x.prompts.push(text);return {note:'invented'}})
    // Smart Log reads the holiday calendar before it saves; the fixture stays offline.
    mock('holidays:getIsraeli',()=>[])
  }
  mock('hrs:getReports',(a:string,b:string,fresh:boolean)=>{
   const days=[]
   x.reads.push({a,b,fresh})
   if(scenario==='future-missing' && a===date && b===date)return {days:[]}
   for(let ms=Date.parse(a);ms<=Date.parse(b);ms+=86400000){const k=new Date(ms).toISOString().slice(0,10)
     days.push({date:k,reports:date===k?x.day:[],isHoliday:false,minWorkLog:0})}
   return {days,weekend:'Fri-Sat',totalDays:days.length,totalHours:0,totalHoursNeeded:180,closed_date:b}
  })
  mock('hrs:logWork',(p:any)=>{if(p.date!==date)throw Error('wrong fixture day: '+p.date);x.writes.push(p.workLogs);x.day=p.workLogs.map((l:any)=>({...l,taskName:'Design sync',projectInstance:'Website revamp'}));return true})
  if(scenario==='uncertain'){
    mock('hrs:logWork',(p:any)=>{
      x.writes.push(p.workLogs)
      x.day=p.workLogs.map((l:any)=>({...l,taskName:'Design sync',projectInstance:'Website revamp'}))
      throw Error('HRS_PENDING_VERIFICATION: Lost response')
    })
  }
  mock('hrs:deleteLog',()=>{throw Error('No full-day delete in these scenarios')})
  mock('hrs:getEmployees',()=>({source:'none',hasEmployees:false,employees:[]}))
  mock('meetings:run',()=>({month:date.slice(0,7),count:2,meetings:[
    {subject:'alpha',startTime:date+' 15:00:00',endTime:date+' 16:00:00',participants:'Fixture Test',attendeeEmails:['qa@example.invalid'],attendanceEmails:[],attendanceCount:null},
    {subject:'Review fixture',startTime:date+' 17:00:00',endTime:date+' 18:00:00',participants:'Fixture Test',attendeeEmails:['qa@example.invalid'],attendanceEmails:[],attendanceCount:null}
  ]}))
  mock('supabase:getStatus',()=>({configured:true,hasPublishableKey:true,url:'https://example.invalid',email:'test@example.invalid',profile:{id:'fixture-id',role:'employee',display_name:'Fixture',employee_id:44,email:'test@example.invalid'}}))
  mock('supabase:getWorkReports',()=>[])
  mock('supabase:prepareReportSync',()=> 'snapshot')
  mock('supabase:reserveReportCapacity',()=> { throw Error('unexpected reservation') })
  mock('jira:updateWorklog',(t:any)=>{
    x.jira.push(t)
    if(scenario==='edit-resume' && x.jira.length===1)throw Error('Temporary failure')
    return true
  })
  if(scenario==='slack-failure'){
    x.notifications=0
    mock('slack:getStatus',()=>({configured:true,hasToken:true,accountScope:'fixture',
      mappings:{'Acme Labs':{customerName:'Acme Labs',channelId:'fixture-channel'}}}))
    mock('slack:postCustomerUpdate',()=>({posted:++x.notifications>1,reason:'temporary offline'}))
  }
  mock('supabase:syncWorkReports',(p:any)=>{x.sb.push(p.rows);return {synced:p.rows.length}})
  mock('supabase:getProjectUsage',({customer,project,startDate,endDate}:any)=>({customer,project,startDate,endDate,usedSeconds:0,contributorCount:0,employees:[]}))
  mock('jira:findWorklogsForDate',()=>({worklogs:[],partial:false}))
  mock('jira:getIssueWorklogs',()=>[{id:'old-comment-id',started:date+'T10:00:00',seconds:3600,comment:'alpha',authorId:'test-owner'}])
  if(['regular-cap','meeting-cap','meeting-virtual','edit-cap'].includes(scenario)){
    const id='00000000-0000-4000-8000-000000003334'
    mock('supabase:getSharedFictiveTasks',()=>({available:true,globalHoursAvailable:true,tasks:[{id,shared:true,virtual:true,customerName:'Acme Labs',projectName:'Website revamp',name:'Mapped fixture',jiraIssueKey:'VDA-147',hrsTaskIds:['101'],assignedEmployees:[],plannedHours:null,cappedHours:scenario==='regular-cap'?1:null,projectCappedHours:['meeting-cap','edit-cap'].includes(scenario)?3:null,status:'in_progress',dependencies:[],createdAt:'2025-01-01T00:00:00Z'}]}))
    mock('supabase:getSharedFictiveTaskUsage',()=>[{taskId:id,usedSeconds:3600,contributorCount:1,employees:[{employeeId:44,employeeName:'Fixture',seconds:3600}]}])
    mock('supabase:getProjectUsage',({customer,project,startDate,endDate}:any)=>({customer,project,startDate,endDate,usedSeconds:10800,contributorCount:1,employees:[{employeeId:44,employeeName:'Fixture',seconds:10800}]}))
  }
  mock('jira:deleteWorklog',(t:any)=>{x.jira.push(t);return true})
  mock('jira:addWorklog',(t:any)=>{x.jira.push(t);return {id:'sample'}})
  if(scenario==='wrong-jira'||scenario==='change-length'||scenario==='edit-resume'||scenario==='future-edit'){
   const comment=scenario==='wrong-jira'?'a different old report':'alpha'
   mock('app:getJiraLoggedEntries',()=>({['slot:'+date+'|101|10:00|11:00|01:00']:{issueKey:'TEST-8',worklogId:'old-comment-id',loggedAt:'2026-01-01T00:00:00.000Z'},[date+'|101|01:00|'+comment+'|OFFICE|Website revamp']:{issueKey:'TEST-8',worklogId:'old-comment-id',loggedAt:'2026-01-01T00:00:00.000Z'}}))
  }
 },{scenario,date})
 await page.reload()
 await page.evaluate(()=>{window.confirm=()=>true; return window.hrs.setTrayPinned(true)})
 await expect(page.getByRole('tab', { name: 'Log', exact: true })).toBeVisible()
 if(prior){await page.getByRole('button',{name:'Previous month',exact:true}).click();await expect(page.locator('.tray-month-label')).toHaveText(dayjs(date).format('MMMM YYYY'))}
 const day=page.locator('button.tray-day-button:not(.is-outside)'+(scenario==='quick'?'':'.has-reports')).filter({has:page.locator('.tray-day-number',{hasText:/^12$/})})
 // Not the card over a day: it opens when a closed dialog leaves the pointer over the calendar.
 const modal=page.getByRole('dialog').and(page.locator(':not(.calendar-day-hover-dropdown)'))
 const button=(name:string)=>modal.getByRole('button',{name,exact:true})
 const state=async()=>app.evaluate(()=>(globalThis as any).fixture)
 const save=async(n:number)=>{await button('Save').click();await expect.poll(async()=> (await state()).writes.length).toBe(n);await expect(button('Save')).toHaveCount(0)}
 await cb({page,app,dir,date,modal,button,day,state,save})
 } finally {await app.close();await fs.rm(dir,{force:true,recursive:true})}
}

// Time identity is per HRS task: different tasks may overlap, and one task may hold several separate blocks.
const smartBatch=async({page,date,state}:any,lines:string[],total:string|RegExp,want:[number,string,string,number][])=>{
 await page.getByRole('button',{name:'Open Smart Log'}).click()
 const region=page.getByRole('region',{name:'Smart Log',exact:true})
 await region.getByLabel('Describe work').fill(lines.map(line=>date+' '+line).join('\n'))
 await region.getByRole('button',{name:'Preview',exact:true}).click()
 await expect(page.locator('.sbp-total')).toHaveText(total)
 const log=page.getByRole('button',{name:'Log 2 reports',exact:true})
 await expect(log).toBeEnabled()
 const onDay=(rows:any[])=>rows.filter(r=>String(r.report_date).slice(0,10)===date)
 // Preview alone writes nothing.
 const idle=await state()
 expect(idle.writes).toEqual([])
 expect(onDay(idle.sb.flat())).toEqual([])
 await log.click()
 await expect(page.locator('.sbp-note').filter({hasText:'All 2 reports saved.'})).toBeVisible({timeout:15000})
 await expect(page.getByRole('button',{name:'Back to text'})).toBeVisible()
 const done=await state()
 // One HRS write per report, each carrying the whole day so far.
 expect(done.writes.map((logs:any[])=>logs.length)).toEqual([1,2])
 expect(done.day.map((r:any)=>[Number(r.taskId),r.from,r.to].join(' ')).sort()).toEqual(want.map(([task,from,to])=>[task,from,to].join(' ')).sort())
 const slot=(r:any)=>[Number(r.task_id),String(r.from_time).slice(0,5),String(r.to_time).slice(0,5),Number(r.seconds)].join(' ')
 await expect.poll(async()=>Array.from(new Set(onDay((await state()).sb.flat()).map(slot))).sort()).toEqual(want.map(w=>w.join(' ')).sort())
 // Background sync may repeat a push; inside any one push every interval keeps its own row id.
 for(const rows of (await state()).sb){expect(rows.every((r:any)=>r.id)).toBe(true);expect(new Set(rows.map((r:any)=>r.id)).size).toBe(rows.length)}
}

for(const existing of [false,true]) test('vacation range selects only Vacation and never repeats the batch · '+(existing?'prior Sick day':'clean month, nested FROM_TO'),async()=>run('leave',async({page,app,state})=>{
 const dates=Array.from({length:10},(_,i)=>dayjs().date(i+3)).filter(d=>d.day()<5).map(d=>d.format('YYYY-MM-DD'))
 await app.evaluate(({ipcMain}:any,first:string)=>{
  const x=(globalThis as any).fixture
  const mock=(name:string,fn:Function)=>{ipcMain.removeHandler(name);ipcMain.handle(name,(_:unknown,...a:any[])=>fn(...a))}
  const tasks=['Sick','Vacation'].map((taskName,i)=>({taskId:701+i,taskName,customerName:'Example',projectName:'Absence',
    projectInstance:'Absence',reporting_mode:first?'HOURLY':'FROM_TO',isActiveTask:true}))
  const saved=new Map<string,any[]>()
  if(first)saved.set(first,[{...tasks[0],comment:'חופש',hours_HHMM:'09:00',reporting_from:'OFFICE'}])
  mock('hrs:getWorkLogs',(date:string)=>tasks.map(task=>({...task,reports:first?[]:
    (saved.get(date)??[]).filter(r=>r.taskId===task.taskId).map(r=>({id:1,from:'09:00',to:'18:00',
      hours_HHMM:'09:00',hours:9,comment:r.comment,reporting_from:r.reporting_from}))})))
  x.preparations=[]
  mock('supabase:prepareReportSync',(arg:any)=>{x.preparations.push(arg.startDate);return 'snapshot'})
  mock('holidays:getIsraeli',()=>[])
  mock('smart-log:status',()=>({phase:'ready',notice:false}))
  mock('smart-log:extract',()=>({customer:'Example',task:'Sick'}))
  mock('hrs:getReports',(from:string,to:string)=>{
   const days=[]
   for(let t=Date.parse(from);t<=Date.parse(to);t+=86400000){
    const date=new Date(t).toISOString().slice(0,10)
    days.push({date,reports:saved.get(date)??[],minWorkLog:9,isHoliday:false})
   }
   return {days,weekend:'Fri-Sat',closed_date:to,totalHours:9,totalHoursNeeded:180,totalDays:days.length}
  })
  mock('hrs:logWork',({date,workLogs}:any)=>{
   if(saved.has(date)||workLogs.length!==1||workLogs[0].taskId!==702)throw Error('Unexpected duplicate or wrong leave type')
   x.writes.push(date)
   saved.set(date,[{taskId:702,taskName:'Vacation',projectInstance:'Absence',comment:workLogs[0].comment,hours_HHMM:'09:00',reporting_from:'OFFICE'}])
   return true
  })
 },existing?dates[0]:'')
 await page.reload()
 await page.evaluate(()=>{window.confirm=()=>true;return window.hrs.setTrayPinned(true)})
 await page.getByRole('button',{name:'Open Smart Log'}).click()
 const prompt=page.getByLabel('Describe work')
 const preview=async()=>{
  await prompt.fill('חופש מה3 לחודש עד ה12 לחודש')
  await page.getByRole('button',{name:'Preview',exact:true}).click()
  await expect(page.locator('.sbp-row')).toHaveCount(dates.length)
  await expect(page.locator('.sbp-row').first()).toContainText('Vacation')
  await expect(page.locator('.sbp-row').first()).not.toContainText('Sick')
 }
 await preview()
 const expected=dates.slice(existing?1:0)
 await expect(page.locator('.sbp-row input[type=checkbox]:checked')).toHaveCount(expected.length)
 if(!existing) expect((await state()).preparations).toEqual([])
 await page.getByRole('button',{name:'Log '+expected.length+' reports'}).click()
 await expect(page.locator('.sbp-note')).toHaveText('All '+expected.length+' reports saved.')
 await page.getByRole('button',{name:'Back to text'}).click()
 await preview()
 await expect(page.locator('.sbp-row input[type=checkbox]:checked')).toHaveCount(0)
 await expect(page.locator('.sbp-go')).toBeDisabled()
 const final=await state()
 expect(final.writes).toEqual(expected)
 expect(final.sb.flat().map((r:any)=>r.report_date)).toEqual(expected)
}))

test('identical segments of one task never lock the day when HRS nests their times',async()=>run('future-create',async({page,app,date,state})=>{
 await app.evaluate(({ipcMain}:any,date:string)=>{
  const x=(globalThis as any).fixture
  const mock=(name:string,fn:Function)=>{ipcMain.removeHandler(name);ipcMain.handle(name,(_:unknown,...a:any[])=>fn(...a))}
  // As recorded from HRS: the month has no clock at all, the day details hold every slot inside its task.
  mock('hrs:getReports',(a:string,b:string)=>{
   const days=[]
   for(let t=Date.parse(a);t<=Date.parse(b);t+=86400000){const k=new Date(t).toISOString().slice(0,10)
    days.push({date:k,isHoliday:false,minWorkLog:0,reports:k===date?x.day.map(({from,to,...r}:any)=>r):[]})}
   return {days,weekend:'Fri-Sat',totalDays:days.length,totalHours:0,totalHoursNeeded:180,closed_date:b}
  })
  mock('hrs:getWorkLogs',(day:string)=>[101,102].map(taskId=>({taskId,reporting_mode:'FROM_TO',
   reports:(day===date?x.day:[]).filter((r:any)=>Number(r.taskId)===taskId).map((r:any,i:number)=>({id:i+1,from:r.from,to:r.to,
    hours_HHMM:r.hours_HHMM,comment:r.comment,reporting_from:r.reporting_from})).reverse()})))
 },date)
 await page.getByRole('button',{name:'Open Smart Log'}).click()
 for(const [i,time] of ['09:00-11:00','14:00-16:00','17:00-19:00'].entries()){
  await page.getByLabel('Describe work').fill(date+' Acme '+time)
  await page.getByRole('button',{name:'Preview',exact:true}).click()
  await page.getByRole('region',{name:'Smart Log',exact:true}).getByRole('button',{name:'Log work',exact:true}).click()
  await expect.poll(async()=>(await state()).writes.length).toBe(i+1)
  await expect(page.getByText('Report saved.').first()).toBeVisible()
 }
 expect((await state()).day.map((r:any)=>r.from+'-'+r.to)).toEqual(['09:00-11:00','14:00-16:00','17:00-19:00'])
}))

test('a range keeps going when only Supabase fails, and lists what still needs attention',async()=>run('future-create',async({page,app,date,state})=>{
 await app.evaluate(({ipcMain}:any)=>{
  ipcMain.removeHandler('supabase:syncWorkReports')
  ipcMain.handle('supabase:syncWorkReports',()=>{throw Error('Fixture sync offline')})
 })
 const last=dayjs(date).add(9,'day'), days=Array.from({length:10},(_,i)=>dayjs(date).add(i,'day')).filter(d=>d.day()<5).map(d=>d.format('YYYY-MM-DD'))
 await app.evaluate(({ipcMain}:any)=>{
  const x=(globalThis as any).fixture, saved=new Map<string,any[]>()
  const mock=(name:string,fn:Function)=>{ipcMain.removeHandler(name);ipcMain.handle(name,(_:unknown,...a:any[])=>fn(...a))}
  mock('hrs:getReports',(a:string,b:string)=>{
   const list=[]
   for(let t=Date.parse(a);t<=Date.parse(b);t+=86400000){const k=new Date(t).toISOString().slice(0,10)
    list.push({date:k,isHoliday:false,minWorkLog:9,reports:saved.get(k)??[]})}
   return {days:list,weekend:'Fri-Sat',totalDays:list.length,totalHours:0,totalHoursNeeded:180,closed_date:b}
  })
  mock('hrs:logWork',(p:any)=>{
   if(x.stop===p.date)throw Error('HRS_PENDING_VERIFICATION: Lost response')
   x.writes.push(p.date)
   saved.set(p.date,p.workLogs.map((l:any)=>({...l,taskName:'Design sync',projectInstance:'Website revamp'})))
   return true
  })
 })
 await page.getByRole('button',{name:'Open Smart Log'}).click()
 await page.getByLabel('Describe work').fill('Acme 9-12 from '+date+' to '+last.format('YYYY-MM-DD'))
 await page.getByRole('button',{name:'Preview',exact:true}).click()
 await expect(page.locator('.sbp-row')).toHaveCount(days.length)
 // HRS itself fails on the last day: that, and only that, stops the range.
 await app.evaluate((_:any,stop:string)=>{(globalThis as any).fixture.stop=stop},days[days.length-1])
 await page.getByRole('button',{name:'Log '+days.length+' reports',exact:true}).click()
 const note=page.locator('.sbp-note')
 await expect(note).toContainText('Confirmed '+(days.length-1)+' of '+days.length,{timeout:20000})
 await expect(note).toContainText('This is checked by itself')
 await expect(note).toContainText('Do not log them again. Needs attention:')
 await expect(note).toContainText('Not in the team data yet.')
 expect((await state()).writes).toEqual(days.slice(0,-1))
 await expect(page.locator('.sbp-tag').filter({hasText:'saved, warning'})).toHaveCount(days.length-1)
}))

test('a day without a year reaches the date field, and an unclear one must be chosen',async()=>run('future-create',async({page,date,state})=>{
 await page.getByRole('button',{name:'Open Smart Log'}).click()
 const region=page.getByRole('region',{name:'Smart Log',exact:true})
 const preview=async(text:string)=>{
  await region.getByLabel('Describe work').fill(text)
  await region.getByRole('button',{name:'Preview',exact:true}).click()
 }
 await preview(dayjs(date).format('D/M')+' Acme 9-12')
 await expect(region.getByLabel('Date')).toHaveValue(date)
 await expect(region.getByLabel('Draft comment')).toHaveValue('שוטף')
 await preview('Acme 9-12 completed 3/4 items')
 await expect(region.getByLabel('Date')).toHaveValue('')
 await expect(region.getByText('The date in the text was not understood')).toBeVisible()
 await expect(region.getByRole('button',{name:'Log work',exact:true})).toBeDisabled()
 await region.getByLabel('Date').fill(date)
 await expect(region.getByRole('button',{name:'Log work',exact:true})).toBeEnabled()
 expect((await state()).writes).toEqual([])
}))

test('another automatic time for the same duration, task and note is not a second report',async()=>run('future-create',async({page,date,state})=>{
 await page.getByRole('button',{name:'Open Smart Log'}).click()
 const preview=async()=>{
  await page.getByLabel('Describe work').fill(date+' Acme 2 hours, maintenance work')
  await page.getByRole('button',{name:'Preview',exact:true}).click()
  await expect(page.locator('.sbp-row')).toHaveCount(1)
 }
 await preview()
 await page.locator('.sbp-go').click()
 await expect(page.locator('.sbp-note')).toHaveText('1 report saved.')
 await page.getByRole('button',{name:'Back to text'}).click()
 await preview()
 await expect(page.locator('.sbp-row input[type=checkbox]')).not.toBeChecked()
 await expect(page.locator('.sbp-go')).toBeDisabled()
 expect((await state()).writes).toHaveLength(1)
}))

test('future date · Smart Log batch saves overlapping reports for different HRS tasks',async()=>run('future-create',async ctx=>smartBatch(ctx,['Acme 12:00–16:00, design review','Northwind 09:00–18:00, triaged crash reports'],'13:00 total',[[101,'12:00','16:00',14400],[102,'09:00','18:00',32400]])))

test('future date · Smart Log batch saves two separate blocks for the same HRS task',async()=>run('future-create',async ctx=>smartBatch(ctx,['Acme 09:00–10:00, design review','Acme 11:00–12:00, design review'],/^\s*0?2:00 total\s*$/,[[101,'09:00','10:00',3600],[101,'11:00','12:00',3600]])))

test('Smart Log 2.0 · unscoped hours ask total or per day; a typed draft change and its undo never save',async()=>run('future-create',async({page,app,state})=>{
 await app.evaluate(({ipcMain}:any)=>{
  const x=(globalThis as any).fixture
  x.asks=[]
  const mock=(n:string,f:Function)=>{ipcMain.removeHandler(n);ipcMain.handle(n,(_:unknown,...a:any[])=>f(...a))}
  const op=(o:object)=>({action:'add',customer:'',task:'',note:'',day:'',until:'',exclude:'',period:'single',scope:'',amount:'',start:'',end:'',target:'',toCustomer:'',...o})
  // The model proposes literal spans of the turn only; dates, minutes and routes stay local.
  mock('smart-log:extract',(text:string,mode?:string)=>{
   x.asks.push({text,mode})
   const span=(s:string)=>text.includes(s)?s:''
   if(mode==='revise')return {v2:[op({action:'change',day:span('Tuesday'),amount:span('4 hours')})]}
   return {v2:[op({customer:span('Acme'),day:span('13/12/2026'),until:span('15/12/2026'),amount:span('6 hours'),scope:/total/i.test(text)?'total':'ambiguous'})]}
  })
  // The shared fixture reports a zero daily target; these days need a real one and stay empty.
  mock('hrs:getReports',(a:string,b:string)=>{
   const days=[]
   for(let ms=Date.parse(a);ms<=Date.parse(b);ms+=86400000)days.push({date:new Date(ms).toISOString().slice(0,10),reports:[],isHoliday:false,minWorkLog:9})
   return {days,weekend:'Fri-Sat',totalDays:days.length,totalHours:0,totalHoursNeeded:180,closed_date:b}
  })
 })
 await page.reload()
 await page.evaluate(()=>{window.confirm=()=>true; return (window as any).hrs.setTrayPinned(true)})
 await expect(page.getByRole('tab', { name: 'Log', exact: true })).toBeVisible()
 await page.getByRole('button',{name:'Open Smart Log'}).click()
 // ASSUMPTION, not in the supplied excerpts: the Smart Log entry is the last textbox once the panel opens and Enter submits it.
 const box=page.getByRole('textbox').last()
 await box.fill('from 13/12/2026 to 15/12/2026 Acme 6 hours')
 await box.press('Enter')
 const ask=page.getByRole('group',{name:'Smart Log question'})
 const rows=page.locator('.sbp-row')
 const total=page.locator('.sbp-total')
 await expect(ask.getByRole('status')).toBeVisible()
 await expect(rows).toHaveCount(0)
 await ask.getByRole('button',{name:/in total/i}).click()
 await expect(total).toContainText('6:00 total')
 await expect(rows).toHaveCount(3)
 await page.getByLabel('Change it').fill('Monday to 3 hours')
 await expect(page.locator('.sbp-go')).toBeDisabled()
 await page.getByRole('button',{name:'Update preview',exact:true}).click()
 await expect(total).toContainText('7:00 total')
 await expect(rows).toHaveCount(3)
 await page.getByRole('button',{name:'Undo last change',exact:true}).click()
 await expect(total).toContainText('6:00 total')
 // A plain change is read here, a wordy one by the model.
 expect((await state()).asks.filter((a:any)=>a.mode==='revise')).toEqual([])
 const wordy='please let the Tuesday one be rather 4 hours long'
 await page.getByLabel('Change it').fill(wordy)
 await page.getByRole('button',{name:'Update preview',exact:true}).click()
 await expect(total).toContainText('8:00 total')
 await page.getByRole('button',{name:'Undo last change',exact:true}).click()
 await expect(total).toContainText('6:00 total')
 await expect(rows).toHaveCount(3)
 const {asks,writes}=await state()
 expect(asks[0]).toEqual({text:'from 13/12/2026 to 15/12/2026 Acme 6 hours',mode:'plan'})
 expect(asks.filter((a:any)=>a.mode==='revise')).toEqual([{text:wordy,mode:'revise'}])
 expect(writes).toHaveLength(0)
}))

test('Smart Log 2.0 · every two days at random hours: one question, five editable rows with the whole note, nothing saved',async()=>run('future-create',async({page,app,state})=>{
 await app.evaluate(({ipcMain}:any)=>{
  const mock=(n:string,f:Function)=>{ipcMain.removeHandler(n);ipcMain.handle(n,(_:unknown,...a:any[])=>f(...a))}
  // The kind of answer the real local model gives here: it misreads the days and the note.
  mock('smart-log:extract',()=>({intent:'create',v2:[{action:'add',customer:'Acme',task:'',note:'',day:'',until:'',exclude:'',period:'month',scope:'ambiguous',amount:'13',start:'כל יומיים',end:'שעות רנדומליות',target:'הערה',toCustomer:''}]}))
  mock('hrs:getReports',(a:string,b:string)=>{
   const days=[]
   for(let ms=Date.parse(a);ms<=Date.parse(b);ms+=86400000)days.push({date:new Date(ms).toISOString().slice(0,10),reports:[],isHoliday:false,minWorkLog:9})
   return {days,weekend:'Fri-Sat',totalDays:days.length,totalHours:0,totalHoursNeeded:180,closed_date:b}
  })
 })
 await page.reload()
 await page.evaluate(()=>(window as any).hrs.setTrayPinned(true))
 await page.getByRole('button',{name:'Open Smart Log'}).click()
 const box=page.getByLabel('Describe work'), note='חפיפה עם Northwind, מענה על 3 שאלות, מעבר על מסמכים'
 await box.fill('Acme מ-13/12/2026 עד 23/12/2026 כל יומיים בשעות רנדומליות - הערה: '+note)
 await box.press('Enter')
 const ask=page.getByRole('group',{name:'Smart Log question'}), rows=page.locator('.sbp-row')
 await expect(ask.getByRole('status')).toHaveText('How long should I log on each of the 5 days?')
 await expect(rows).toHaveCount(0)
 await ask.getByRole('button',{name:'2 hours'}).click()
 await expect(rows).toHaveCount(5)
 await expect(page.locator('.sbp-total')).toContainText('10:00 total')
 await expect(page.getByText(/Suggested times\. Check them\./)).toBeVisible()
 for(const row of await rows.all())await expect(row).toContainText(note)
 const times=(await rows.allInnerTexts()).map(s=>/(\d{2}:\d{2})\D+(\d{2}:\d{2})/.exec(s)?.slice(1) ?? [])
 for(const [from,to] of times){expect(from>='09:00'&&to<='18:00').toBe(true);expect(Number(to.slice(0,2))-Number(from.slice(0,2))).toBe(2)}
 expect(new Set(times.map(t=>t[0])).size).toBeGreaterThan(1)
 expect((await state()).writes).toHaveLength(0)
}))

test('Smart Log 2.0 · missing days: the customer is asked, only the gaps are drafted at varied hours, nothing saved',async()=>run('future-create',async({page,app,state})=>{
 await app.evaluate(({ipcMain}:any)=>{
  const mock=(n:string,f:Function)=>{ipcMain.removeHandler(n);ipcMain.handle(n,(_:unknown,...a:any[])=>f(...a))}
  // As the real local model answers: no customer and no days.
  mock('smart-log:extract',()=>({intent:'create',v2:[{action:'fill',customer:'',task:'',note:'',day:'',until:'',exclude:'',period:'workdays',scope:'ambiguous',amount:'שעות רנדומליות',start:'',end:'',target:'',toCustomer:''}]}))
  mock('hrs:getReports',(a:string,b:string)=>{
   const days=[]
   for(let ms=Date.parse(a);ms<=Date.parse(b);ms+=86400000){
    const date=new Date(ms).toISOString().slice(0,10), gap=['2026-11-15','2026-11-17','2026-11-19'].includes(date)
    days.push({date,isHoliday:false,minWorkLog:9,reports:gap?[]:[{taskId:101,taskName:'Design sync',projectInstance:'Website revamp',hours_HHMM:'09:00',comment:'done',reporting_from:'OFFICE',from:'09:00',to:'18:00'}]})
   }
   return {days,weekend:'Fri-Sat',totalDays:days.length,totalHours:0,totalHoursNeeded:180,closed_date:b}
  })
 })
 await page.reload()
 await page.evaluate(()=>(window as any).hrs.setTrayPinned(true))
 await page.getByRole('button',{name:'Open Smart Log'}).click()
 const box=page.getByLabel('Describe work'), rows=page.locator('.sbp-row'), ask=page.getByRole('group',{name:'Smart Log question'})
 await box.fill('תשלים לי עם שעות רנדומליות בימים שחסרים לי שעות מ-1/11/2026 עד 30/11/2026 - הערה: מענה על שאלות, מסמכים')
 await box.press('Enter')
 await expect(ask.getByRole('status')).toHaveText('Missing: 27:00 on 3 days. Which customer should get them?')
 await ask.getByLabel('Your answer').fill('Acme')
 await ask.getByRole('button',{name:'Answer',exact:true}).click()
 await expect(rows).toHaveCount(3)
 await expect(page.locator('.sbp-total')).toContainText('27:00 total')
 await expect(page.getByText(/Uncheck days you did not work and set the real hours/)).toBeVisible()
 for(const row of await rows.all())await expect(row).toContainText('מענה על שאלות, מסמכים')
 const starts=(await rows.allInnerTexts()).map(s=>/(\d{2}:\d{2})\D+\d{2}:\d{2}/.exec(s)?.[1] ?? '')
 expect(new Set(starts).size).toBe(3)
 for(const from of starts)expect(from>='08:00'&&from<='10:00').toBe(true)
 expect((await state()).writes).toHaveLength(0)
}))

test('future date · calendar above Smart Log and collapsed manual form; explicit creation preserves both slots',async()=>run('future-create',async({page,date,state})=>{
 const smart=page.getByRole('button',{name:'Open Smart Log'})
 const manual=page.getByRole('button',{name:'Manual report',exact:true})
 await expect(manual).toHaveAttribute('aria-expanded','false')
 await expect(page.getByLabel('Comment', { exact: true })).toHaveCount(0)
 expect(await page.locator('.tray-calendar-shell, .sl-toggle').evaluateAll((nodes:any[])=>nodes.map(n=>n.getAttribute('aria-label')||'calendar')))
   .toEqual(['calendar','Open Smart Log','Manual report'])
 await page.getByRole('button',{name:'Next month',exact:true}).click()
 await expect(page.locator('.tray-month-label')).toHaveText(dayjs(date).format('MMMM YYYY'))
 await manual.click()
 await page.getByLabel('Report date',{exact:true}).fill(date)
 await expect(page.locator('.tray-day-button.is-selected .tray-day-number')).toHaveText('12')
 const select=page.getByRole('textbox',{name:'Project',exact:true})
 await select.click()
 await page.getByRole('option',{name:/Website revamp/}).first().click()
 await page.getByLabel('Start',{exact:true}).fill('08:00')
 await page.getByLabel('End',{exact:true}).fill('09:00')
 await page.getByLabel('Comment', { exact: true }).fill('Manual preparation')
 const submit=page.getByRole('button',{name:'Log work',exact:true})
 await expect(submit).toBeEnabled()
 await manual.click()
 await page.keyboard.press('Meta+Enter')
 await page.keyboard.press('Control+Enter')
 await expect(submit).toHaveCount(0)
 expect((await state()).writes).toHaveLength(0)
 await manual.click()
 await submit.click()
 await expect(page.getByLabel('Comment', { exact: true })).toHaveValue('')
 await page.getByRole('button',{name:'Today',exact:true}).click()
 await smart.click()
 await expect(manual).toHaveAttribute('aria-expanded','false')
 const region=page.getByRole('region',{name:'Smart Log',exact:true})
 const other=dayjs(date).add(1,'day').format('YYYY-MM-DD')
 await region.getByLabel('Describe work').fill(other+' Acme 09:00–11:00, prepared slide deck')
 await region.getByRole('button',{name:'Preview',exact:true}).click()
 await expect(region.getByLabel('Date')).toHaveValue(other)
 await expect(region.getByLabel('Draft comment')).toHaveValue('prepared slide deck')
 // The preview is edited in place and saved by Smart Log's own Log work (onSaveRow → saveSmartRow).
 // Nothing is handed to the manual form, and one row needs no confirmation.
 await region.getByLabel('Date').fill(date)
 await region.getByLabel('Draft comment').fill('prepared slides')
 await expect(region.getByLabel('Start')).toHaveValue('09:00')
 await expect(region.getByLabel('End')).toHaveValue('11:00')
 await expect(region.getByRole('button',{name:/Fill form/})).toHaveCount(0)
 await page.evaluate(()=>{const asked:string[]=[];Object.assign(window,{asked,confirm:(text?:string)=>{asked.push(String(text));return true}})})
 expect((await state()).writes).toHaveLength(1)
 await region.getByRole('button',{name:'Log work',exact:true}).click()
 await expect.poll(async()=> (await state()).writes.length).toBe(2)
 expect(await page.evaluate(()=>(window as any).asked)).toEqual([])
 await expect(manual).toHaveAttribute('aria-expanded','false')
 await expect(page.getByLabel('Comment', { exact: true })).toHaveCount(0)
 const result=await state()
 expect(result.day).toMatchObject([{from:'08:00',to:'09:00',comment:'Manual preparation'},{from:'09:00',to:'11:00',comment:'prepared slides'}])
}))

test('future date · Smart Log infers an edit, the chosen row is filled without a second preview, manual time fields',async()=>run('future-edit',async({page,date,modal,button,state,save})=>{
 await page.getByRole('button',{name:'Open Smart Log'}).click()
 await expect(page.getByRole('button',{name:'Edit existing'})).toHaveCount(0)
 await page.getByLabel('Describe work').fill('Change '+date+' to 08:00–09:00')
 await page.getByRole('button',{name:'Preview',exact:true}).click()
 await expect(modal.getByText(/Choose the report to change/)).toBeVisible()
 await expect(button('Save')).toHaveCount(0)
 await button('Edit').first().click()
 await expect(modal.getByLabel('Start',{exact:true})).toHaveValue('08:00')
 await expect(modal.getByLabel('End',{exact:true})).toHaveValue('09:00')
 await expect(modal.getByLabel('Comment',{exact:true})).toHaveValue('alpha')
 await expect(button('Save')).toBeEnabled()
 expect((await state()).writes).toHaveLength(0)
 await save(1)
 const x=await state()
 expect(x.prompts).toHaveLength(1)
 expect(x.jira).toMatchObject([{worklogId:'old-comment-id',seconds:3600,previousStarted:expect.stringContaining(date+'T10:00'),started:expect.stringContaining(date+'T08:00')}])
 await button('Edit').nth(1).click()
 await modal.getByLabel('Start',{exact:true}).fill('13:30')
 await modal.getByLabel('End',{exact:true}).fill('14:30')
 await save(2)
 expect((await state()).day).toMatchObject([{from:'08:00',comment:'alpha'},{from:'13:30',to:'14:30',comment:'bravo'},{from:'12:00',comment:'charlie'}])
}))

test('future date · one matching report opens filled on Enter; no match changes and creates nothing',async()=>run('future-one',async({page,date,modal,button,state,save})=>{
 const ask=async(text:string)=>{
   await page.getByRole('button',{name:'Open Smart Log'}).click()
   await page.getByLabel('Describe work').fill(text)
   await page.getByLabel('Describe work').press('Enter')
 }
 await ask('Change '+date+' to 08:00–09:00')
 await expect(modal.getByLabel('Start',{exact:true})).toHaveValue('08:00')
 await expect(modal.getByLabel('End',{exact:true})).toHaveValue('09:00')
 await expect(modal.getByLabel('Comment',{exact:true})).toHaveValue('alpha')
 await expect(button('Save')).toBeEnabled()
 let x=await state()
 expect(x.prompts).toHaveLength(1)
 expect(x.writes).toHaveLength(0)
 await save(1)
 expect((await state()).day).toMatchObject([{from:'08:00',to:'09:00',comment:'alpha'}])
 await page.keyboard.press('Escape')
 await expect(modal).toHaveCount(0)
 await ask('Change '+dayjs(date).add(1,'day').format('YYYY-MM-DD')+' to 08:00–09:00')
 await expect(modal.getByText(/No matching report on this day/)).toBeVisible()
 await expect(button('Save')).toHaveCount(0)
 await expect(page.getByRole('button',{name:'Log work',exact:true})).toHaveCount(0)
 x=await state()
 expect(x.prompts).toHaveLength(2)
 expect(x.writes).toHaveLength(1)
}))

test('future date · a missing HRS day is not treated as an empty timesheet',async()=>run('future-missing',async({page,date,state})=>{
 await page.getByRole('button',{name:'Open Smart Log'}).click()
 await page.getByLabel('Describe work').fill('Acme '+date+' כל היום')
 await page.getByRole('button',{name:'Preview',exact:true}).click()
 const region=page.getByRole('region',{name:'Smart Log',exact:true})
 await expect(region.getByLabel('Date')).toHaveValue(date)
 await region.getByRole('button',{name:'Log work',exact:true}).click()
 await expect(region.getByRole('alert').filter({hasText:'HRS could not confirm '+niceDate(date)})).toBeVisible()
 await expect(page.getByRole('button',{name:'Manual report',exact:true})).toHaveAttribute('aria-expanded','false')
 await expect(page.getByLabel('Comment', { exact: true })).toHaveCount(0)
 const result=await state()
 expect(result.reads.some((r:any)=>r.a===date&&r.b===date)).toBe(true)
 expect(result.writes).toHaveLength(0)
}))

test('consecutive previous-month edits',async()=>run('edit-twice',async({modal,button,day,save,state})=>{
 await day.click({button:'right'})
 for(const [i,txt] of ['alpha-1','bravo-2'].entries()) {
   await button('Edit').nth(i).click()
   await modal.getByLabel('Comment',{exact:true}).fill(txt)
   await save(i+1)
 }
 expect((await state()).day.map((r:any)=>r.comment)).toEqual(['alpha-1','bravo-2','charlie'])
}))
test('sibling deletion during edit',async()=>run('sibling',async({modal,button,day,save,state})=>{
 await day.click({button:'right'})
 await button('Edit').nth(1).click()
 await modal.getByLabel('Comment',{exact:true}).fill('draft meant for bravo')
 // What is being written is not lost to the deletion of another report: that one waits until the form is closed.
 await expect(button('Delete').first()).toBeDisabled()
 await save(1)
 expect((await state()).day.map((r:any)=>r.comment)).toEqual(['alpha','draft meant for bravo','charlie'])
 await button('Delete').first().click()
 await expect.poll(async()=> (await state()).writes.length).toBe(2)
 await expect(modal.getByText('alpha',{exact:true})).toHaveCount(0)
 expect((await state()).day.map((r:any)=>r.comment)).toEqual(['draft meant for bravo','charlie'])
}))
test('edit of duration with its time range',async()=>run('change-length',async({modal,button,day,save,state})=>{
 await day.click({button:'right'});await button('Edit').first().click()
 await modal.getByLabel('End',{exact:true}).fill('12:00')
 await expect(modal.getByText(/overlaps/)).toBeVisible()
 await expect(button('Save')).toBeDisabled()
 expect((await state()).writes).toHaveLength(0)
 await modal.getByLabel('End',{exact:true}).fill('10:30'); await save(1)
 const x=await state()
 expect(x.writes[0][0]).toMatchObject({from:'10:00',to:'10:30',hours_HHMM:'00:30'})
 expect(x.jira).toMatchObject([{worklogId:'old-comment-id',seconds:1800}])
}))
test('Jira target when slot reused',async()=>run('wrong-jira',async({page,modal,button,day,state})=>{
 // An old link of the same hours never deletes a worklog. HRS alone changes, and only after a yes to that question.
 const answer=(yes:boolean)=>page.evaluate((yes:boolean)=>{window.confirm=(text?:string)=>{(window as any).asked=text;return yes||!/leave Jira as it is/.test(text||'')}},yes)
 await answer(false)
 await day.click({button:'right'});await button('Delete').first().click()
 await expect(modal.getByRole('status')).toContainText('Nothing was deleted')
 expect(await page.evaluate(()=>(window as any).asked)).toContain('(TEST-8)')
 const before=await state()
 expect(before.writes).toHaveLength(0)
 expect(before.jira).toHaveLength(0)
 await answer(true)
 await button('Delete').first().click()
 await expect(modal.getByRole('status')).toContainText('Deleted from HRS')
 const x=await state()
 expect(x.writes).toHaveLength(1)
 expect(x.jira).toHaveLength(0)
}))
test('backdated Quick Log payload',async()=>run('quick',async({day,page,state})=>{
 await day.click()
 await openManualReport(page)
 const pick=page.getByRole('textbox',{name:'Project',exact:true})
 for(const [idx,txt] of ['fixture-one','fixture-two','fixture-three'].entries()){
   if(!(await pick.inputValue()).includes('Website revamp')){await pick.click();await page.getByRole('option',{name:/Website revamp/}).first().click()}
   await page.getByLabel('Start',{exact:true}).fill(String(10+idx)+':00')
   await page.getByLabel('End',{exact:true}).fill(String(11+idx)+':00')
   await page.getByLabel('Comment', { exact: true }).fill(txt)
   await page.getByRole('button',{name:'Log work',exact:true}).click()
   await expect.poll(async()=> (await state()).writes.length).toBe(idx+1)
   await expect(page.getByLabel('Comment', { exact: true })).toHaveValue('')
 }
 expect((await state()).day.map((r:any)=>r.comment)).toEqual(['fixture-one','fixture-two','fixture-three'])
}))
test('time disagreement when inferring logged meetings, and cache after disconnect',async()=>run('meetings',async({day,page,date})=>{
 await page.evaluate(async()=>window.hrs.setPreferences({meetingsUsername:'fixture',meetingsPassword:'test-placeholder'}))
 await page.reload();await page.evaluate(()=>window.hrs.setTrayPinned(true))
 await page.getByRole('button',{name:'Sync Meetings',exact:true}).click()
 await expect(day).toHaveClass(/has-meetings/)
 await day.hover()
 await expect(page.locator('.calendar-day-hover-meetings > li').first()).toBeVisible()
 await expect(page.locator('.calendar-day-hover-meetings')).not.toContainText('Logged')
 await page.getByRole('tab', { name: 'Settings', exact: true }).click()
 const calendar=page.getByRole('button',{name:/^Calendar/})
 await calendar.click()
 await page.getByRole('button',{name:'Disconnect: calendar'}).click()
 await expect(calendar).toContainText('Meetings to report')
 const size=await page.evaluate(async (key:string)=>(await window.hrs.getPreferences()).meetingsCache[key]?.meetings.length,date.slice(0,7))
 await page.reload();await page.evaluate(()=>window.hrs.setTrayPinned(true))
 await day.hover()
 await expect(day).not.toHaveClass(/has-meetings/)
 expect(size).toBeUndefined()
}))
test('calendar serialization limits, one valid field affected by a large calendar',async()=>run('cache',async({page,date})=>{
 const summary=await page.evaluate(async (date:string)=>{
  const sample={subject:'fixture',startTime:date+' 10:00:00',endTime:date+' 11:00:00',participants:'fixture',attendanceCount:null,attendeeEmails:[],attendanceEmails:[]}
  const key=date.slice(0,7)
  const pack=(rows:any[])=>({[key]:{updatedAt:new Date().toISOString(),meetings:rows}})
  const result=await window.hrs.setPreferences({meetingsCacheOwner:'',meetingsCache:pack(Array.from({length:401},()=>sample)),heatmapEnabled:false})
  let rejected=false
  try{await window.hrs.setPreferences({heatmapEnabled:true,meetingsCacheOwner:'',meetingsCache:pack([{...sample,participants:'x'.repeat(4100)}])})}
  catch{rejected=true}
  return {stored:result.meetingsCache[key].meetings.length,rejected,otherSetting:(await window.hrs.getPreferences()).heatmapEnabled}
 },date)
 expect(summary).toEqual({stored:401,rejected:false,otherSetting:true})
}))
test('Cmd+Enter stale comment vs visible button',async()=>run('hotkey',async({day,page,state})=>{
 await day.click()
 await openManualReport(page)
 await page.getByRole('textbox',{name:'Project',exact:true}).click()
 await page.getByRole('option',{name:/Website revamp/}).first().click()
 await page.getByLabel('Start',{exact:true}).fill('14:00')
 await page.getByLabel('End',{exact:true}).fill('15:00')
 await page.getByLabel('Comment', { exact: true }).fill('old draft')
 await page.getByLabel('End',{exact:true}).fill('16:00')
 await page.getByLabel('Comment', { exact: true }).fill('final draft')
 await expect(page.getByRole('button',{name:'Log work',exact:true})).toBeEnabled()
 await page.keyboard.press('Meta+Enter')
 await expect.poll(async()=> (await state()).writes.length + await page.getByText(/Add a short, informative comment/).count()).toBeGreaterThan(0)
 expect((await state()).writes.at(-1)?.at(-1)?.comment).toBe('final draft')
}))
for(const mode of ['meeting-cap','meeting-virtual'])test(''+mode,async()=>run(mode,async({day,page,modal,state})=>{
 await page.getByRole('button',{name:'Sync Meetings',exact:true}).click()
 await expect(day).toHaveClass(/has-meetings/);await day.hover()
 await page.getByRole('button',{name:'Log',exact:true}).last().click()
 await expect(page.getByRole('dialog',{name:'Log meeting',exact:true})).toBeVisible()
 const hit = await page.getByRole('dialog',{name:'Log meeting',exact:true}).getByRole('textbox',{name:'Project',exact:true}).evaluate((e:HTMLElement)=>{const b=e.getBoundingClientRect();return Boolean(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2)?.closest('.calendar-day-hover-dropdown'))})
 expect(hit).toBe(false)
 await page.mouse.move(3,3)
 await expect(page.locator('.calendar-day-hover-dropdown:visible')).toHaveCount(0,{timeout:2500})
 await modal.getByRole('textbox',{name:'Project',exact:true}).click({timeout:3000})
 await page.getByRole('option',{name:/Website revamp/}).first().click()
 const task=modal.getByRole('textbox',{name:'Task',exact:true})
 await task.click()
 await page.getByRole('option',{name:mode==='meeting-cap'?/Design sync/:/Mapped fixture/}).first().click({timeout:3000})

 if(mode==='meeting-virtual'){
   await expect(modal.getByText('Log to Jira, always for this task',{exact:true})).toBeVisible()
   await expect(modal.getByRole('switch',{name:'Log meeting to Jira',exact:true})).toBeChecked()
   await expect(modal.getByRole('switch',{name:'Log meeting to Jira',exact:true})).toBeDisabled()
   await expect(modal.getByText(/Goes to VDA-147/)).toBeVisible()
 }
 await modal.getByRole('button',{name:'Log meeting',exact:true}).click()
 if(mode==='meeting-cap'){
   await expect(modal.getByText(/is capped at/)).toBeVisible()
   expect((await state()).writes).toHaveLength(0)
   return
 }
 await expect(modal).toHaveCount(0)
 const x=await state()
 expect(x.jira).toHaveLength(1)
 expect(x.sb.at(-1).at(-1).shared_fictive_task_id).toBe('00000000-0000-4000-8000-000000003334')
}))
test('edit-cap',async()=>run('edit-cap',async({button,day,save,state,modal})=>{
 await day.click({button:'right'});await button('Edit').last().click()
 await modal.getByLabel('End',{exact:true}).fill('14:00')
 await button('Save').click()
 await expect(modal.getByText(/is capped at/)).toBeVisible()
 expect((await state()).writes).toHaveLength(0)
}))
test('a cap refuses while its hours are known, and not when nobody can tell them',async()=>run('regular-cap',async({day,page,app,state})=>{
 await day.click()
 await openManualReport(page)
 await page.getByRole('textbox',{name:'Project',exact:true}).click()
 await page.getByRole('option',{name:/Website revamp/}).first().click()
 await expect(page.getByRole('textbox',{name:'Task',exact:true})).toHaveValue(/Mapped fixture/)
 await page.getByLabel('Start',{exact:true}).fill('14:00')
 await page.getByLabel('End',{exact:true}).fill('15:00')
 await page.getByLabel('Comment', { exact: true }).fill('one hour after full usage')
 await expect(page.locator('.manual-cap')).toContainText('100%')
 await page.getByRole('button',{name:'Log work',exact:true}).click()
 await expect(page.getByText(/is capped at/).first()).toBeVisible()
 expect((await state()).writes.length).toBe(0)
 await app.evaluate(({ipcMain}:{ipcMain:import('electron').IpcMain})=>{ipcMain.removeHandler('supabase:getSharedFictiveTaskUsage');ipcMain.handle('supabase:getSharedFictiveTaskUsage',()=>[])})
 await page.getByRole('button',{name:'Log work',exact:true}).click()
 await expect.poll(async()=>(await state()).writes.length).toBe(1)
}))
test('a lost answer is looked up by itself, without a second HRS submission',async()=>run('uncertain',async({page,day,state})=>{
  await day.click()
  await openManualReport(page)
  await page.getByRole('textbox',{name:'Project',exact:true}).click()
  await page.getByRole('option',{name:/Website revamp/}).first().click()
  await page.getByLabel('Start',{exact:true}).fill('14:00')
  await page.getByLabel('End',{exact:true}).fill('15:00')
  await page.getByLabel('Comment', { exact: true }).fill('Check receipt before retrying')
  await page.getByRole('button',{name:'Log work',exact:true}).click()
  await expect(page.getByText('HRS saved this report. Do not log it again.')).toBeVisible()
  await expect.poll(async()=>(await state()).sb.some((rows:any[])=>rows.length===4 && rows.at(-1).comment==='Check receipt before retrying')).toBe(true)
  const result=await state()
  expect(result.writes).toHaveLength(1)
  expect(result.jira).toHaveLength(0)
}))

test('reload offers the unsent draft without sending it', async()=>run('draft', async({page,state})=>{
  await openManualReport(page)
  const comment = page.getByLabel('Comment', { exact: true })
  await comment.fill('Unsent private fixture')
  await expect.poll(()=>page.evaluate(async()=>window.hrs.trayDraft(await window.hrs.getSessionKey()))).toContain('Unsent private fixture')
  await page.reload()
  await page.getByRole('button',{name:'Restore draft'}).click()
  await expect(comment).toHaveValue('Unsent private fixture')
  expect((await state()).writes).toHaveLength(0)
}))

test('Slack retry never resubmits hours', async()=>run('slack-failure', async({page,state,day})=>{
  await day.click()
  await openManualReport(page)
  await page.getByRole('textbox',{name:'Project',exact:true}).click()
  await page.getByRole('option',{name:/Website revamp/}).first().click()
  await page.getByLabel('Start',{exact:true}).fill('14:00')
  await page.getByLabel('End',{exact:true}).fill('15:00')
  await page.getByLabel('Comment', { exact: true }).fill('Only once')
  await page.getByRole('button',{name:'Log work',exact:true}).click()
  await page.getByRole('button',{name:/Send to Slack again/}).click()
  await expect(page.getByText('Slack delivery confirmed. No hours were added.')).toBeVisible()
  const result=await state()
  expect(result.writes).toHaveLength(1)
  expect(result.notifications).toBe(2)
}))

test('an edit rejected by Jira can resume without another HRS write', async()=>run('edit-resume', async({page,state,day,modal,button,save})=>{
  await day.click({button:'right'})
  await button('Edit').first().click()
  await modal.getByLabel('Comment',{exact:true}).fill('Approved fixture edit')
  await save(1)
  await page.keyboard.press('Escape')
  await page.getByRole('tab', { name: 'Settings', exact: true }).click()
  const retry=page.getByRole('button',{name:/^Send again: .* not changed in Jira yet$/})
  await retry.click()
  await expect(page.getByText('Sent',{exact:true})).toBeVisible()
  await expect(retry).toHaveCount(0)
  const result=await state()
  expect(result.writes).toHaveLength(1)
  expect(result.jira.map((t:any)=>t.worklogId)).toEqual(['old-comment-id','old-comment-id'])
}))

test('sprint expanded view instruction',async()=>run('sprint',async({page,app})=>{
 await app.evaluate(({ipcMain}:{ipcMain:import('electron').IpcMain})=>{ipcMain.removeHandler('supabase:getStatus');ipcMain.handle('supabase:getStatus',()=>({configured:true,hasPublishableKey:true,url:'https://fixture.invalid',email:'fixture@example.test',profile:{id:'fixture',role:'manager',employee_id:1,email:'fixture@example.test',display_name:'Fixture'}}))})
 await page.reload()
 await page.getByRole('tab', { name: 'Sprint', exact: true }).click()
 await expect(page.getByText(/expand the board to edit Jira cards/i)).toHaveCount(0)
 expect(await page.getByRole('button',{name:'Expand',exact:true}).count()).toBe(0)

}))
