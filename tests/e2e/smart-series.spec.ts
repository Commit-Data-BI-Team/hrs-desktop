import { expect, test } from '@playwright/test'
import { smartCatalog } from '../../src/smartLog'
import { cutNote } from '../../src/smartNote'
import { planV2 } from '../../src/smartV2Plan'
import type { VContext } from '../../src/smartV2Types'

const routes=smartCatalog([
  {taskId:11,customerName:'מועדון NOYA',projectName:'אתר חדש נויה',taskName:'שעות מומחה'},
  {taskId:12,customerName:'Acme Labs',projectName:'Project Alpha',taskName:'Design sync'},
  {taskId:21,customerName:'Galit Care',projectName:'Portal',taskName:'Architecture'},
  {taskId:22,customerName:'Galit Care',projectName:'Portal',taskName:'Discovery'}
],[],[],{})
const today='2026-12-23', off=(d:string,free:string[])=>new Date(d+'T00:00:00Z').getUTCDay()>4||free.includes(d)
const ctx=(free:string[]=[]):VContext=>({today,selected:today,routes,meetings:[],history:[],
  days:async dates=>Object.fromEntries(dates.map(d=>[d,{date:d,target:off(d,free)?0:540,logged:0,holiday:free.includes(d),entries:[]}]))})
const note='הדרכה של דנה ונועה, תשובות ל-3 פניות, קריאת מדריכים מה-1 לחודש, סיכום עם Acme'
const plan=async(text:string,hints?:any,free?:string[])=>{
  const got=await planV2(text,hints,ctx(free))
  if(!got||!('rows' in got))throw Error(text+' -> '+JSON.stringify(got))
  return {...got,days:got.rows.map(r=>Number(r.date.slice(8)))}
}
const question=async(text:string)=>{const got=await planV2(text,undefined,ctx());return got&&'question' in got?got:null}

test('"from the 13th, every two days, at random hours" is a run of days with the whole note',async()=>{
  const text='Galit מה13 לחודש כל יומיים בשעות רנדומליות - הערה: '+note
  // How long was worked is never made up: the hours are placed at random, the amount is asked.
  const asked=await question(text)
  expect(asked?.question).toBe('How long should I log on each of the 5 days?')
  expect(asked?.choices?.map(c=>c.answer)).toEqual(['1 hour','2 hours','3 hours','4 hours'])
  // What the local model really answered for this sentence never changes the plan.
  const model={customer:'Galit',project:'',task:'',note:'',intent:'create',v2:[{action:'add',customer:'Galit',task:'',note:'',day:'',until:'',exclude:'',
    period:'month',scope:'ambiguous',amount:'13',start:'כל יומיים',end:'שעות רנדומליות',target:'הערה',toCustomer:'דנה ונועה'}]}
  for(const hints of [undefined,model]){
    const got=await plan('Galit מה13 לחודש כל יומיים בשעות רנדומליות 2 hours - הערה: '+note,hints)
    expect(got.days).toEqual([13,15,17,21,23])
    for(const row of got.rows)expect(row).toMatchObject({from:'',to:'',durationMinutes:120,comment:note,routeId:'',customerName:'Galit Care'})
    expect(got.rows[0].candidateIds).toHaveLength(2)
  }
})

test('starts, ends, steps and hours are read in Hebrew and English; days off are skipped',async()=>{
  const every=[13,14,15,16,17,20,21,22,23]
  const cases:[string,number[],number,string][]=[
    ['Acme מה-13 לחודש 9-12',every,180,'09:00'],['Acme מ-13/12 שעתיים',every,120,''],['Acme מ13.12 שעתיים',every,120,''],
    ['Acme since 13/12 2h',every,120,''],['Acme מה-13 לחודש כל 3 ימים 4 שעות',[13,16,22],240,''],['Acme מה-13 לחודש כל שלושה ימים 9-12',[13,16,22],180,'09:00'],
    ['Acme from the 13th every other day 2h',[13,15,17,21,23],120,''],['Acme מה-13 לחודש יום כן יום לא ארבע שעות',[13,15,17,21,23],240,''],
    ['Acme מה-13 עד ה-20 לחודש כל יומיים שעה וחצי',[13,15,17],90,''],['Acme מ-13/12 כל יומיים עד 21/12 שעתיים',[13,15,17,21],120,''],
    ['Acme every 3 days from december 1st to december 15th 2 hours',[1,7,10,13],120,''],['Acme מה-13 לחודש כל יומיים עד סוף החודש שעתיים',[13,15,17,21,23,27,29,31],120,''],
    ['Acme מה-13 לחודש כל יומיים שעתיים חוץ מה-17 לחודש',[13,15,21,23],120,''],['Acme מה-13 לחודש כל יומיים סה"כ 10 שעות',[13,15,17,21,23],120,''],
    ['Acme מ-1/12 עד 8/12 שעתיים בשעות אקראיות',[1,2,3,6,7,8],120,''],['Acme אתמול בשעות רנדומליות שעתיים',[22],120,''],['Acme מה-13 לחודש כל יומיים',[13,15,17,21,23],540,'09:00']]
  for(const [text,days,minutes,from] of cases){
    const got=await plan(text)
    expect(got.days,text).toEqual(days)
    for(const row of got.rows)expect(row,text).toMatchObject({durationMinutes:minutes,from,comment:'שוטף',routeId:routes.find(r=>r.taskId===12)!.id})
  }
  const holiday=await plan('Acme מה-13 לחודש כל יומיים שעתיים',undefined,['2026-12-15'])
  expect(holiday.days).toEqual([13,17,21,23])
  expect(holiday.message).toContain('Skipped')
  expect((await plan('Acme מה-20 לחודש 2 שעות סקירת ארכיטקטורה')).rows[0].comment).toBe('סקירת ארכיטקטורה')
})

test('what is missing is asked, and an answer completes the same sentence',async()=>{
  for(const [text,ask,answer,days] of [
    ['Acme כל יומיים שעתיים',/which day should it start/,'from the start of the month',[1,3,7,9,13,15,17,21,23]],
    ['Acme מה-13 לחודש כל כמה ימים שעתיים',/Every how many days/,'every 3 days',[13,16,22]],
    ['Acme מה-27 לחודש כל יומיים שעתיים',/Until which day/,'until the end of the month',[27,29,31]]] as const){
    const asked=await question(text)
    expect(asked?.question,text).toMatch(ask)
    expect(asked?.choices?.map(c=>c.answer),text).toContain(answer)
    expect((await plan(text+' '+answer)).days,text).toEqual(days)
  }
  expect((await question('Acme מה-13 לחודש כל יומיים בשעות רנדומליות 9-12'))?.question).toMatch(/Random times or fixed/)
  expect((await question('מה-13 לחודש כל יומיים שעתיים'))?.question).toMatch(/customer/)
  expect((await question('Acme מ-20/12 עד 10/12 כל יומיים שעתיים'))?.question).toMatch(/ends before/)
})

// December so far: 10 has 4h, 13, 17 and 21 are empty, 14 has 6h, 16 is a holiday, 22 lacks half an hour, today is empty.
const logged:Record<number,number>={10:240,13:0,14:360,17:0,21:0,22:510,23:0}
const gaps=(over:Partial<VContext>={}):VContext=>({...ctx(['2026-12-16']),random:()=>0.5,...over,
  days:async dates=>Object.fromEntries(dates.map(d=>{const n=Number(d.slice(8)),free=off(d,['2026-12-16']),dec=d.startsWith('2026-12')
    return [d,{date:d,target:free?0:540,logged:free?0:dec?logged[n]??540:n===10?300:540,holiday:d==='2026-12-16',entries:[]}]}))})
const fill=async(text:string,over?:Partial<VContext>,hints?:any)=>{
  const got=await planV2(text,hints,gaps(over))
  if(!got||!('rows' in got))throw Error(text+' -> '+JSON.stringify(got))
  return {...got,days:got.rows.map(r=>[Number(r.date.slice(8)),r.durationMinutes??0])}
}
const missing=[[10,300],[13,540],[14,180],[17,540],[21,540],[22,30]]

test('missing days are completed to their HRS target only: no days off, no full days, not today unless it is named',async()=>{
  for(const text of ['תשלים לי ימים חסרים Acme','תשלים ימים חסרים החודש Acme','תמלא לי את כל הימים החסרים ב-Acme','איפה שחסר לי שעות תשים Acme','fill my missing days with Acme','יש לי ימים חסרים תשלים אותם עם Acme']){
    const got=await fill(text)
    expect(got.days,text).toEqual(missing)
    expect(got.message,text).toContain('35:30 on 6 days. Today is not included.')
    for(const row of got.rows)expect(row,text).toMatchObject({from:'',to:'',comment:'שוטף',customerName:'Acme Labs'})
  }
  const cases:[string,number[][]][]=[
    ['תשלים לי ימים חסרים כולל היום Acme',[...missing,[23,540]]],['תשלים שעות חסרות מה-13 לחודש Acme',missing.slice(1)],['השלם ימים חסרים מ-13/12 עד 17/12 Acme',missing.slice(1,4)],
    ['תשלים לי ימים חסרים בשבוע שעבר Acme',missing.slice(1,4)],['תשלים לי את השעות שחסרות אתמול Acme',[[22,30]]],['תשלים לי את היום Acme',[[23,540]]],
    ['תשלים ימים חסרים חוץ מה-17 לחודש עם Acme',missing.filter(([d])=>d!==17)],['להשלים ימים חסרים 4 שעות כל יום Acme',missing.map(([d,n])=>[d,Math.min(n,240)])],
    ['תשלים לי ימים חסרים בנובמבר Acme',[[10,240]]],['complete missing days in november with Acme',[[10,240]]]]
  for(const [text,days] of cases)expect((await fill(text)).days,text).toEqual(days)
  // The month on screen is the one that is completed.
  expect((await fill('תשלים ימים חסרים Acme',{selected:'2026-11-05'})).rows.map(r=>r.date)).toEqual(['2026-11-10'])
})

test('nothing missing is a plain note, not a question',async()=>{
  const full:VContext={...gaps(),days:async dates=>Object.fromEntries(dates.map(d=>[d,{date:d,target:540,logged:540,holiday:false,entries:[]}]))}
  expect(await planV2('תשלים לי ימים חסרים Acme',undefined,full)).toEqual({rows:[],message:'No hours are missing from 1 Dec to 22 Dec.'})
  expect(await planV2('תשלים לי את השעות שחסרות אתמול Acme',undefined,full)).toEqual({rows:[],message:'No hours are missing on 22 Dec.'})
  expect((await fill('תשלים לי ימים חסרים Acme')).message).toBe('Missing from 1 Dec to 22 Dec: 35:30 on 6 days. Today is not included. Uncheck days you did not work and set the real hours.')
})

test('random hours on missing days vary the start of a whole day, keep its amount and keep the typed note',async()=>{
  const note='מענה על שאלות, מעבר על מסמכים עם Acme'
  const op=(o:object)=>({action:'fill',customer:'',task:'',note:'',day:'',until:'',exclude:'',period:'workdays',scope:'ambiguous',amount:'',start:'',end:'',target:'',toCustomer:'',...o})
  // The real model named the customer but no days, which used to complete the selected day only.
  const model={customer:'',project:'',task:'',note:'',intent:'create',v2:[op({customer:'Galit',amount:'שעות רנדומליות'})]}
  for(const hints of [undefined,model]){
    const got=await fill('תשלים לי את הימים שחסרים לי שעות עם Galit בשעות רנדומליות - הערה: '+note,{},hints)
    expect(got.days).toEqual(missing)
    for(const row of got.rows)expect(row).toMatchObject({comment:note,routeId:'',customerName:'Galit Care'})
    const whole=got.rows.filter(r=>r.durationMinutes===540), at=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3))
    expect(new Set(whole.map(r=>r.from)).size).toBe(3)
    for(const r of whole){expect(at(r.to)-at(r.from)).toBe(540);expect(at(r.from)).toBeGreaterThanOrEqual(480);expect(at(r.from)).toBeLessThanOrEqual(600)}
    // Partly reported days are placed later in the time that is really free.
    for(const r of got.rows.filter(r=>r.durationMinutes!==540))expect(r).toMatchObject({from:'',to:''})
  }
  // Shares go through the general engine, on all the missing days as well.
  const shared=await fill('תשלים ימים חסרים 60% Acme והשאר Galit',{},{...model,v2:[op({customer:'Acme',amount:'60%'}),op({customer:'Galit',amount:'השאר'})]})
  expect(shared.days.filter(([d])=>d===13)).toEqual([[13,324],[13,216]])
  expect([...new Set(shared.days.map(([d])=>d))]).toEqual(missing.map(([d])=>d))
})

test('completing missing days asks for what it cannot know and leaves work notes alone',async()=>{
  const ask=async(text:string)=>{const got=await planV2(text,undefined,gaps());return got&&'question' in got?got.question:JSON.stringify(got)}
  expect(await ask('תשלים לי עם שעות רנדומליות בימים שחסרים לי שעות')).toBe('Missing: 35:30 on 6 days. Which customer should get them?')
  expect((await fill('תשלים לי עם שעות רנדומליות בימים שחסרים לי שעות Acme')).days).toEqual(missing)
  expect(await ask('תשלים לי ימים חסרים קוקו')).toMatch(/don't know a customer called "קוקו"/)
  expect(await ask('תשלים ימים חסרים עם Acme ו-Galit')).toMatch(/Several customers/)
  expect(await ask('תשלים שעות חסרות בחודש 12 כולל 1/1 Acme')).not.toBe('null')
  for(const text of ['Acme 13/12 9-12 תיקון שעות חסרות','Acme אתמול שעתיים תיקון שעות חסרות בדוח','Acme אתמול 3 שעות השלמת דוח שעות','Acme אתמול 3 שעות להשלים מידע חסר','Acme yesterday 2h complete month report'])
    expect(await planV2(text,undefined,gaps()),text).toBeNull()
})

test('one day, an edit, a plain range or a note about days never becomes a run',async()=>{
  for(const text of ['Acme 13/12 9-12','הדיווח של Acme מה-13 לחודש היה 9-12','תשנה את הדיווח מה-13 לחודש ל-9-12','Acme מ9 עד 12 אתמול','Acme אתמול 9-12 בדיקות אקראיות',
    'Acme 13/12 שעתיים הערה: מעבר מה-1 לחודש כל יומיים','Acme מ-1/12 עד 15/12 9-12','Acme 13/12 9-12\nGalit 14/12 9-12'])
    expect(await planV2(text,undefined,ctx()),text).toBeNull()
  expect(cutNote('Acme 9-12 - הערה: א, ב')).toEqual({body:'Acme 9-12',note:'א, ב',more:false})
  expect(cutNote('Acme 9-12, note: a\nBeta 13-14')).toMatchObject({note:'a',more:true})
  expect(cutNote('Acme 9-12 תשנה את ההערה')).toMatchObject({note:''})
})
