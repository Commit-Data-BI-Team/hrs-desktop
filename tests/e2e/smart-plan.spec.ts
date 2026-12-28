import { expect, test } from '@playwright/test'
import { smartCatalog, suggestDraft } from '../../src/smartLog'
import type { DraftHints, SmartClause } from '../../src/smartLogContract'
import { clearReport, datedLine, planReports } from '../../src/smartPlan'
import type { PlanRow } from '../../src/smartPlan'

const routes=smartCatalog([
  {taskId:11,customerName:'מועדון NOYA',projectName:'אתר חדש נויה',taskName:'שעות מומחה'},
  {taskId:12,customerName:'Acme Labs',projectName:'Project Alpha',taskName:'Design sync'},
  {taskId:13,customerName:'Beta Corp',projectName:'Beta Portal',taskName:'Support'}
],[],[],{})
const [noya,acme,beta]=routes
const today='2026-12-16'
const clause=(x:Partial<SmartClause>&{text:string}):SmartClause=>({customer:'',project:'',task:'',note:'',day:'',until:'',
  period:'single',time:'',start:'',end:'',duration:'',fullDay:false,...x})
const ai=(items:SmartClause[],planError?:string):DraftHints=>({customer:'',project:'',task:'',note:'',items,...(planError?{planError}:{})})
const plan=(text:string,hints?:DraftHints,selected=today)=>planReports(text,today,selected,routes,hints)
const rows=(text:string,hints?:DraftHints,selected=today):PlanRow[]=>{
  const result=plan(text,hints,selected)
  expect(result,text).toHaveProperty('rows')
  return (result as {rows:PlanRow[]}).rows
}
const error=(text:string,hints?:DraftHints):string=>{
  const result=plan(text,hints)
  expect(result,text).toHaveProperty('error')
  return (result as {error:string}).error
}
const mins=(clock:string)=>Number(clock.slice(0,2))*60+Number(clock.slice(3))
const row=(date:string,from:string,to:string,routeId:string,extra:Partial<PlanRow>={}):PlanRow=>({date,from,to,comment:'שוטף',routeId,
  defaultHours:false,durationMinutes:from&&to?mins(to)-mins(from):null,...extra})
const dec=(...days:number[])=>days.map(d=>'2026-12-'+String(d).padStart(2,'0'))
const workdays=dec(1,2,3,6,7,8,9,10,13,14,15)
const fullDays=(routeId:string,dates=workdays)=>dates.map(date=>row(date,'09:00','18:00',routeId,{defaultHours:true}))

test('first of the month to yesterday is 11 Sunday–Thursday reports with default hours',()=>{
  expect(workdays).toHaveLength(11)
  expect(plan('מהראשון לחודש עד אתמול נויה כל יום')).toEqual({rows:fullDays(noya.id)})
  for(const text of ['מתחילת החודש ועד אתמול עבדתי בנויה כל יום','מה-1 לחודש עד אתמול נויה כל יום','מה-1 עד ה-15 לחודש נויה',
    'נויה כל יום מ-1/12 עד 15/12','בכל יום מתחילת החודש עד ל-15/12/2026 בנויה'])
    expect(plan(text),text).toEqual({rows:fullDays(noya.id)})
  for(const text of ['from the start of the month through yesterday Acme daily','since the 1st of the month until yesterday Acme each day',
    'Acme every day from 2026-12-01 to 2026-12-15','from December 1 to December 15 Acme','between 1/12 and 15/12 Acme every workday'])
    expect(plan(text),text).toEqual({rows:fullDays(acme.id)})
})

test('month to date and relative weeks expand on calendar days only',()=>{
  const toDate=[...workdays,'2026-12-16']
  expect(plan('מתחילת החודש נויה כל יום')).toEqual({rows:fullDays(noya.id,toDate)})
  expect(plan('from beginning of month to today Acme 9-17 every day')).toEqual({rows:toDate.map(d=>row(d,'09:00','17:00',acme.id))})
  expect(plan('every day this week Acme 9-17')).toEqual({rows:dec(13,14,15,16,17).map(d=>row(d,'09:00','17:00',acme.id))})
  expect(plan('כל יום בשבוע שעבר נויה')).toEqual({rows:fullDays(noya.id,dec(6,7,8,9,10))})
  expect(plan('all next week Acme')).toEqual({rows:fullDays(acme.id,dec(20,21,22,23,24))})
})

test('explicit hours, all-day wording and durations are kept and never defaulted',()=>{
  expect(plan('1/12 עד 15/12 נויה 9-12')).toEqual({rows:workdays.map(d=>row(d,'09:00','12:00',noya.id))})
  expect(plan('מהראשון לחודש עד אתמול נויה כל היום')).toEqual({rows:workdays.map(d=>row(d,'09:00','18:00',noya.id))})
  expect(plan('מהראשון לחודש עד אתמול נויה שעתיים כל יום')).toEqual({rows:workdays.map(d=>row(d,'','',noya.id,{durationMinutes:120}))})
  expect(plan('Acme 2h; Beta 3h from 14:00')).toEqual({rows:[row(today,'','',acme.id,{durationMinutes:120}),row(today,'14:00','17:00',beta.id)]})
  expect(plan('אתמול נויה; היום Acme 9-10')).toEqual({rows:[row('2026-12-15','','',noya.id),row(today,'09:00','10:00',acme.id)]})
})

test('several intervals, records and dates become separate reports that inherit unambiguous dates',()=>{
  expect(plan('9–12 Acme + 13–17 Beta',undefined,'2026-12-14')).toEqual({rows:[
    row('2026-12-14','09:00','12:00',acme.id),row('2026-12-14','13:00','17:00',beta.id)]})
  expect(plan('אתמול 9-12 נויה ו-13-17 Acme')).toEqual({rows:[
    row('2026-12-15','09:00','12:00',noya.id),row('2026-12-15','13:00','17:00',acme.id)]})
  expect(plan('yesterday Acme 9-12 fixed login bug; Beta 13:00-15:30\n2026-12-14 Acme 2h from 10:00, deployment')).toEqual({rows:[
    row('2026-12-14','10:00','12:00',acme.id,{comment:'deployment'}),
    row('2026-12-15','09:00','12:00',acme.id,{comment:'fixed login bug'}),
    row('2026-12-15','13:00','15:30',beta.id)]})
  expect(plan('Acme 9-12 and Beta 13-17 yesterday')).toEqual({rows:[
    row('2026-12-15','09:00','12:00',acme.id),row('2026-12-15','13:00','17:00',beta.id)]})
  expect(plan('אתמול והיום נויה 9-17')).toEqual({rows:[row('2026-12-15','09:00','17:00',noya.id),row(today,'09:00','17:00',noya.id)]})
  expect(plan('Acme 9-12, 13-17')).toEqual({rows:[row(today,'09:00','12:00',acme.id),row(today,'13:00','17:00',acme.id)]})
  const shared=rows('from 1/12 to 5/12 Acme 9-12 and Beta 13-17')
  expect(shared).toHaveLength(6)
  expect(shared.slice(0,2)).toEqual([row('2026-12-01','09:00','12:00',acme.id),row('2026-12-01','13:00','17:00',beta.id)])
})

const slot=(r:PlanRow)=>[r.date,r.from,r.to,r.routeId]

test('a specific day overrides only the repeated entry of its own task',()=>{
  expect(plan('כל יום השבוע נויה; אתמול נויה 9-12')).toEqual({rows:[
    ...fullDays(noya.id,dec(13,14)),row('2026-12-15','09:00','12:00',noya.id),...fullDays(noya.id,dec(16,17))]})
  expect(plan('כל יום השבוע נויה; אתמול Acme 9-12')).toEqual({rows:[
    ...fullDays(noya.id,dec(13,14,15)),row('2026-12-15','09:00','12:00',acme.id),...fullDays(noya.id,dec(16,17))]})
})

test('different tasks keep partly overlapping, contained and identical hours',()=>{
  expect(rows('9-12 Acme + 11-13 Beta')).toEqual([row(today,'09:00','12:00',acme.id),row(today,'11:00','13:00',beta.id)])
  expect(rows('9-17 Acme + 11-13 Beta')).toEqual([row(today,'09:00','17:00',acme.id),row(today,'11:00','13:00',beta.id)])
  expect(rows('9-12 Acme + 9-12 Beta')).toEqual([row(today,'09:00','12:00',acme.id),row(today,'09:00','12:00',beta.id)])
})

test('one task may take several separate blocks in a day',()=>{
  expect(rows('9-12 Acme + 13-16 Acme')).toEqual([row(today,'09:00','12:00',acme.id),row(today,'13:00','16:00',acme.id)])
  expect(rows('9-12 Acme + 12-15 Acme + 15-18 Acme')).toEqual([
    row(today,'09:00','12:00',acme.id),row(today,'12:00','15:00',acme.id),row(today,'15:00','18:00',acme.id)])
  expect(rows('9-12 Acme fixed bug + 13-16 Acme fixed bug').map(slot)).toEqual([
    [today,'09:00','12:00',acme.id],[today,'13:00','16:00',acme.id]])
})

test('same-task overlaps reach the preview unchanged for inline editing',()=>{
  expect(rows('9-12 Acme + 11-13 Acme')).toEqual([row(today,'09:00','12:00',acme.id),row(today,'11:00','13:00',acme.id)])
  expect(rows('9-12 Acme + 9-12 Acme')).toEqual([row(today,'09:00','12:00',acme.id),row(today,'09:00','12:00',acme.id)])
})

test('a day with two customers keeps both tasks: 13 hours on 2026-12-02',()=>{
  const catalog=smartCatalog([
    {taskId:1,customerName:'קבוצת אלמוג',projectName:'Portal | Phase 1',taskName:'Blueprint - Site map / First draft'},
    {taskId:11,customerName:'מועדון NOYA',projectName:'אתר חדש נויה',taskName:'שעות מומחה'}
  ],[],[],{})
  const galit=catalog.find(r=>Number(r.taskId)===1)!,sport=catalog.find(r=>Number(r.taskId)===11)!
  const text='אלמוג 2/12 4 שעות blueprint מ12:00 עד 16:00\nנויה 2/12 כל היום'
  const model=ai([clause({text:'אלמוג 2/12 4 שעות blueprint מ12:00 עד 16:00',customer:'אלמוג',task:'blueprint',day:'2/12'}),
    clause({text:'נויה 2/12 כל היום',customer:'נויה',day:'2/12',time:'כל היום',fullDay:true})])
  for(const hints of [undefined,model]){
    const result=planReports(text,today,today,catalog,hints)
    expect(result,text).toHaveProperty('rows')
    const got=(result as {rows:PlanRow[]}).rows
    expect(got.map(slot)).toEqual([['2026-12-02','09:00','18:00',sport.id],['2026-12-02','12:00','16:00',galit.id]])
    expect(new Set(got.map(r=>r.routeId)).size).toBe(2)
    expect(got.reduce((sum,r)=>sum+mins(r.to)-mins(r.from),0)).toBe(13*60)
  }
})

test('a day/month right after known work is the date; a fraction inside a note never is',()=>{
  expect(rows('Acme 1/12 9-12\nBeta 1/12 10-11').map(slot)).toEqual([
    ['2026-12-01','09:00','12:00',acme.id],['2026-12-01','10:00','11:00',beta.id]])
  expect(plan('Acme 9-12 completed 3/4 items')).toBeNull()
  expect(error('Acme 9-12 completed 3/4 items + Beta 13-14')).toMatch(/unclear/)
  const noted=rows('Acme 1/12 9-12 completed 3/4 items\nBeta 1/12 13-14')
  expect(noted.map(slot)).toEqual([['2026-12-01','09:00','12:00',acme.id],['2026-12-01','13:00','14:00',beta.id]])
  expect(noted[0].comment).toContain('3/4')
})

// The single-report path: what SmartQuickLog drafts when no multi-row plan applies.
const single=(text:string,on=today)=>{
  expect(planReports(text,on,on,routes),text).toBeNull()
  const dated=datedLine(text,on,routes)
  return {...suggestDraft(dated.line,on,routes),unread:dated.unread}
}

test('a single report keeps a day typed without a year',()=>{
  for(const day of ['20/12','20.12','ב20/12','ב-20.12','בתאריך 20/12','ב20 לחודש','20 בדצמבר','ב-20 לדצמבר','20 December','20/12/2026','2026-12-20'])
    for(const text of [day+' Acme 9-12','Acme '+day+' 9-12','Acme 9-12 '+day])
      expect(single(text),text).toMatchObject({date:'2026-12-20',from:'09:00',to:'12:00',comment:'שוטף',unread:false,warnings:[],match:{id:acme.id}})
  // "9-12 Dec" is a range of days, so a month name that follows hours goes first.
  expect(single('Dec 20 Acme 9-12')).toMatchObject({date:'2026-12-20',from:'09:00',to:'12:00',match:{id:acme.id}})
  expect(single('ב20 לחודש Acme 4 שעות')).toMatchObject({date:'2026-12-20',from:null,durationMinutes:240,warnings:[]})
  expect(single('Acme 1/12 9-12 completed 3/4 items')).toMatchObject({date:'2026-12-01',comment:'completed 3/4 items',unread:false})
})

test('a short dotted day, a two-digit year and a day after the hours are read; an amount or a version is not',()=>{
  for(const [text,date] of [['Acme 3.12 כל היום','2026-12-03'],['3.12 Acme 9-12','2026-12-03'],['Acme 3.12 4 שעות','2026-12-03'],['Acme 13.12 שעתיים','2026-12-13'],
    ['Acme 13.12.26 כל היום','2026-12-13'],['Acme 13/12/26 9-12','2026-12-13'],['כל היום 13.12 Acme','2026-12-13'],['תדווח Acme 13.12 4 שעות','2026-12-13'],['Log Acme 13/12 9-12','2026-12-13']])
    expect(single(text),text).toMatchObject({date,comment:'שוטף',unread:false,warnings:[],match:{id:acme.id}})
  for(const text of ['Acme python 3.12 9-12','Acme גרסה 3.12 9-12','Acme 1.5','Acme 09.30 4 שעות'])
    expect(single(text),text).toMatchObject({date:null,unread:false})
  // A day or an amount, and days that do not exist: ask, never use the selected day.
  for(const text of ['Acme 3.12','Acme 31.02 כל היום','Acme 13/13 כל היום']) expect(single(text),text).toMatchObject({date:null,unread:true})
  expect(single('Acme 13/12 9-12 log parser').comment).toBe('log parser')
})

test('one report with a known customer, a day and hours is clear by itself; anything else is left to the model',()=>{
  for(const text of ['Acme 13.12 כל היום','Acme 13/12 כל היום, הכנת דוח','תדווח Acme ב13 לחודש 9-12','Acme מ9 עד 12 אתמול','Acme yesterday 2h'])
    expect(clearReport(text,today,routes),text).toBe(true)
  for(const text of ['Acme 9-12','Acme 13/12','קוקו 13.12 כל היום','תשנה את Acme אתמול ל-9-12','אתמול לא עבדתי על Acme 9-12','כמה שעות Acme 13/12 9-12',
    "I didn't work on Acme yesterday 9-12",'Acme אתמול 9-12 חוץ מהפסקה','Acme 13/12 60% והשאר Beta','Acme 13/12 9-12 ו-Beta 13-15','Acme מ-13/12 עד 15/12 9-12','Acme 31/02 9-12'])
    expect(clearReport(text,today,routes),text).toBe(false)
})

test('the nearest year is used around new year only',()=>{
  for(const [on,text,date] of [['2026-12-23','2 לינואר','2027-01-02'],['2026-12-23','2/1','2027-01-02'],['2027-01-03','31/12','2026-12-31'],
    ['2027-01-03','20 בפברואר','2027-02-20'],['2026-12-23','10/6','2026-06-10'],['2026-12-23','1/3','2026-03-01'],['2028-01-10','29/2','2028-02-29']])
    expect(single(text+' Acme 9-12',on),on+' '+text).toMatchObject({date,warnings:[]})
  const across=planReports('Acme מ-28/12 עד 3/1 9-12','2026-12-23','2026-12-23',routes)
  expect(across&&'rows' in across&&across.rows.map(r=>r.date)).toEqual(['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-03'])
})

test('two days or an impossible day are refused, and an unclear one is reported, never replaced',()=>{
  for(const text of ['Acme ב24 וב25 לחודש 9-12','Acme ב24, 25 לחודש 9-12','Acme 24/12 ו-25/12 9-12','24/12, 25/12 Acme 9-12','Acme 24 ו-25 בדצמבר 9-12'])
    expect(error(text),text).toMatch(/one date/)
  for(const text of ['31/4 Acme 9-12','31 באפריל Acme 9-12']) expect(error(text),text).toMatch(/unclear/)
  for(const text of ['Acme 9-12 completed 3/4 items','Acme 9-12 review of 20.12 export'])
    expect(single(text),text).toMatchObject({date:null,unread:true})
  // Amounts, versions and clocks are not days.
  for(const text of ['Acme 2.5 שעות','10.50 שעות Acme','Acme 9-12 גרסה 12.04','Acme 9-12 API v12.04','Acme 9-12','Acme 9-12 fixed 12 bugs'])
    expect(single(text),text).toMatchObject({date:null,unread:false})
})

test('ordinary single entries and single edits stay on the existing path',()=>{
  for(const text of ['נויה כל היום','נויה כל יום העבודה','נויה','נויה עד 14:00','Acme 9-12 fixed bug','Acme at 9',
    'אתמול עבדתי בשונות מ־9 עד 12 על Discovery, הכנת מסמך','Yesterday Acme Labs from 09:30 to 11:30, Fixed 3 SQL queries',
    'NOYA 2h from 14:00, Reviewed QA metrics','נויה שעתיים וחצי משעה 10, פיתוח וניטור','Acme 9-10 daily standup',
    'Acme 9-10 build and deploy, tests','last week Acme 9-12','שנה את הדיווח של אתמול ל-10:00 עד 11:00','Change yesterday to 10:00-11:00'])
    expect(plan(text),text).toBeNull()
  expect(plan('Acme 9-12 fixed bug',ai([clause({text:'Acme 9-12 fixed bug',customer:'Acme',time:'9-12'})]))).toBeNull()
})

test('an unhandled plural, range or filter stops with a clear error instead of one report',()=>{
  expect(error('נויה כל יום')).toMatch(/which days/i)
  for(const text of ['Acme every Monday 9-12','כל יום שני נויה 9-12','from 2026-12-01 to 2026-12-15 Acme except Fridays'])
    expect(error(text),text).toMatch(/Sunday–Thursday/)
  expect(error('Acme 9-11 13-15')).toMatch(/^Specify one time interval\./)
  expect(error('yesterday today Acme 9-12')).toMatch(/^Specify one date\./)
  expect(error('9-12 Acme; 1-5pm Beta')).toBe('Entry 2: Use a valid 24-hour time.')
  expect(error('Acme 9-12; yesterday Beta 13-17')).toBe('Entry 1: Add a date to this entry.')
  expect(error('31/02/2026 עד 05/03/2026 נויה')).toMatch(/dates are unclear/)
  expect(error('from today to yesterday Acme')).toMatch(/ends before it starts/)
  expect(error('from 2026-10-14 to 2026-12-15 Acme')).toMatch(/at most 62 days/)
  expect(rows('from 2026-10-15 to 2026-12-15 Acme').length).toBeGreaterThan(40)
  expect(error('Change all reports from 2026-12-01 to 2026-12-03 to 9-17')).toMatch(/cannot be changed at once/)
})

test('grounded model clauses drive segmentation, ranges and assignment',()=>{
  const text='Acme 9-12 fixed login Beta 13-17 review'
  expect(error(text)).toMatch(/^Specify one time interval\./)
  expect(plan(text,ai([clause({text:'Acme 9-12 fixed login',customer:'Acme',note:'fixed login',time:'9-12',start:'9',end:'12'}),
    clause({text:'Beta 13-17 review',customer:'Beta',note:'review',time:'13-17',start:'13',end:'17'})]))).toEqual({rows:[
    row(today,'09:00','12:00',acme.id,{comment:'fixed login'}),row(today,'13:00','17:00',beta.id,{comment:'review'})]})
  const range='Acme all the days starting December 1st and ending yesterday'
  expect(plan(range)).toBeNull()
  expect(plan(range,ai([clause({text:range,customer:'Acme',day:'December 1st',until:'yesterday',period:'workdays'})])))
    .toEqual({rows:fullDays(acme.id)})
  expect(plan('Acme the entire day yesterday; Beta 2026-12-14 9-11',ai([
    clause({text:'Acme the entire day yesterday',customer:'Acme',day:'yesterday',time:'the entire day',fullDay:true}),
    clause({text:'Beta 2026-12-14 9-11',customer:'Beta',day:'2026-12-14',time:'9-11'})]))).toEqual({rows:[
    row('2026-12-14','09:00','11:00',beta.id),row('2026-12-15','09:00','18:00',acme.id)]})
})

test('a wrong, ungrounded or failed model never yields a single or invented report',()=>{
  const key='מהראשון לחודש עד אתמול נויה כל יום'
  expect(plan(key,ai([clause({text:key,customer:'נויה',day:'אתמול'})]))).toEqual({rows:fullDays(noya.id)})
  expect(plan(key,ai([clause({text:'something else entirely',period:'week'})]))).toEqual({rows:fullDays(noya.id)})
  expect(plan(key,ai([],'The request could not be planned.'))).toEqual({rows:fullDays(noya.id)})
  expect(plan('Acme 9-12 fixed bug',ai([clause({text:'Acme all week',period:'week'})]))).toBeNull()
  expect(plan('Acme 9-12 fixed bug',ai([clause({text:'Acme 9-12 fixed bug',period:'week'})]))).toBeNull()
  expect(plan('Acme 9-12 fixed bug',ai([],'The request could not be planned.'))).toBeNull()
  expect(error('Acme all the days starting December 1st and ending yesterday',ai([],'The request could not be planned.')))
    .toBe('The request could not be planned.')
})
