import { test,expect } from '@playwright/test'
import { _electron as electron } from 'playwright'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import { smartCatalog,suggestDraft } from '../../src/smartLog'
import { groundedHints,instructions,modelRequest,pullModel } from '../../electron/ai/smartLog'

const task={taskId:101,customerName:'אופק',projectName:'Atlas',taskName:'Discovery'}
const mission={id:'virtual',name:'Discovery',customerName:'אופק',jiraIssueKey:'DEV-42',hrsTaskIds:['101'],virtual:true,status:'in_progress' as const}
const today='2026-12-16'
test('whole-day text is timing and cannot leak back through an AI note or a customer alias',()=>{
  const routes=smartCatalog([{...task,customerName:'מועדון NOYA',projectName:'אתר חדש נויה',taskName:'שעות מומחה'}],[],[],{})
  const hints={customer:'נויה',project:'',task:'',note:'כל היום'}
  for(const ai of [undefined,hints,{...hints,note:'נויה כל היום'},{...hints,note:'נויה'}]) {
    expect(suggestDraft('נויה כל היום',today,routes,ai)).toMatchObject({
      from:'09:00',to:'18:00',match:{taskId:101},comment:'שוטף',warnings:[]
    })
  }
  expect(suggestDraft('אתמול נויה כל היום, בדיקת דוחות',today,routes,hints))
    .toMatchObject({date:'2026-12-15',comment:'בדיקת דוחות',from:'09:00',to:'18:00'})
})
test('do not conflate a meeting participant with a customer or accept invented text',()=>{
  const routes=smartCatalog([task,{...task,customerName:'נובה',taskId:102,projectName:'Mercury'}],[],[],{})
  const text='אתמול פגישה עם אופק על מצגת לנובה 14:00-16:00'
  const hints=groundedHints({customer:'אופק',project:'Made up',task:'DEV-42',note:'Do not use'},text)
  expect(hints).toEqual({customer:'אופק',project:'',task:'',note:''})
  const draft=suggestDraft(text,today,routes,hints)
  expect(draft.match).toBeNull()
  expect(draft.choices).toHaveLength(2)
  expect([draft.from,draft.to]).toEqual(['14:00','16:00'])
  expect(suggestDraft('אתמול אופק עד 11 הכנת מצגת',today,routes).from).toBeNull()
  expect(suggestDraft('אתמול אופק עד 11 הכנת מצגת',today,routes).match?.taskId).toBe(101)
  expect(suggestDraft('פגישה עם אופק',today,routes).match).toBeNull()
  expect(suggestDraft('אתמול אופק 9-11 על Discovery, הכנתי מצגת, תיקנתי שקפים',today,routes).comment)
    .toBe('הכנתי מצגת, תיקנתי שקפים')
})
test('only active, visible, unambiguous routes and actual issue keys are eligible',()=>{
  expect(smartCatalog([task,{...task,taskId:12}],[],[],{})).toEqual([])
  expect(smartCatalog([{...task,isActiveTask:false}],[],[],{})).toEqual([])
  expect(smartCatalog([task],[mission],['Atlas'],{})).toEqual([])
  const routes=smartCatalog([task],[mission],[],{})
  expect(routes.map(r=>r.taskValue)).toEqual(['pm-mission:virtual'])
  expect(suggestDraft('DEV-42 9-11 מסמכים',today,routes).match?.issue).toBe('DEV-42')
  expect(suggestDraft('DEV-99 9-11 מסמכים',today,routes).warnings.length).toBeGreaterThan(0)
  expect(smartCatalog([task],[{...mission,hrsTaskIds:['101','102']}],[],{})).toEqual([])
  expect(modelRequest('hi').messages.at(-1)).toEqual({role:'user',content:'hi'})
  expect(modelRequest('hi').format.additionalProperties).toBe(false)
})
test('the model proposes create, edit or clarify and only a typed edit target survives grounding',()=>{
  const {format,messages}=modelRequest('hi')
  expect(format.required).toEqual(['intent','field','change','customer','project','task','note','items'])
  expect(Object.keys(format.properties)).toEqual(format.required)
  expect(format.properties.intent.enum).toEqual(['create','edit','clarify'])
  expect(format.properties.field.enum).toEqual(['start','end','duration','range','comment',''])
  expect(messages[0].content).toBe(instructions)
  // Every bilingual example must itself be a valid, fully grounded reply.
  const raw=[...instructions.matchAll(/^Example: ([^{]+)\n(\{.+\})$/gm)].map(m=>[m[1],JSON.parse(m[2])] as const)
  const shots=new Map(raw.map(([text,reply])=>[text,groundedHints(reply,text)] as const))
  expect(shots.size).toBe(20)
  for (const [text,{items,...reply}] of raw) {
    const hints=shots.get(text)!
    expect(hints.planError).toBeUndefined()
    expect(Object.keys(reply)).toEqual(format.required.slice(0,7))
    for (const item of items) expect(Object.keys(item)).toEqual(format.properties.items.items.required)
    // A create is its items, word for word; an edit or question has none and is unchanged.
    if (reply.intent==='create') expect([items.length>0,hints.items]).toEqual([true,items])
    else expect([items,hints]).toEqual([[],reply])
  }
  const empty={customer:'',project:'',task:'',note:''}
  expect(shots.get('בעצם אתמול סיימתי בארבע')).toEqual({...empty,intent:'edit',field:'end',change:'בארבע'})
  expect(shots.get('טעיתי, זה היה שעתיים ולא שלוש')).toEqual({...empty,intent:'edit',field:'duration',change:'שעתיים'})
  expect(shots.get('actually it was 2 hours not 3')).toEqual({...empty,intent:'edit',field:'duration',change:'2 hours'})
  expect(shots.get('תשנה את ההערה בדיווח של אתמול להכנת מצגת'))
    .toEqual({...empty,intent:'edit',field:'comment',change:'הכנת מצגת',note:'הכנת מצגת'})
  expect(shots.get('מחר דודו כל היום')).toMatchObject({...empty,intent:'create',field:'',change:'',customer:'דודו'})
  expect(shots.get('Update hours report page 2h')).toMatchObject({intent:'create',field:'',change:'',note:'Update hours report page'})
  expect(shots.get('אופק 9-11 עדכנתי מסמך תקן ISO משנה שעברה')).toMatchObject({intent:'create',field:'',change:'',customer:'אופק'})
  expect(shots.get('תתקן את הדיווח של אתמול')).toEqual({...empty,intent:'clarify',field:'',change:''})
  // Invented or misplaced values are never trusted.
  expect(groundedHints({...empty,intent:'edit',field:'duration',change:'4 hours'},'actually it was 2 hours not 3'))
    .toEqual({...empty,intent:'clarify',field:'',change:''})
  expect(groundedHints({...empty,intent:'edit',field:'end',change:''},'בעצם אתמול סיימתי בארבע'))
    .toEqual({...empty,intent:'clarify',field:'',change:''})
  expect(groundedHints({...empty,intent:'create',field:'duration',change:'2h',note:'Update hours report page'},'Update hours report page 2h'))
    .toEqual({...empty,intent:'create',field:'',change:'',note:'Update hours report page'})
  expect(groundedHints({...empty,intent:'edit',change:' בארבע ',customer:'Acme'},'בעצם אתמול סיימתי בארבע'))
    .toEqual({...empty,intent:'edit',field:'',change:'בארבע'})
  expect(()=>groundedHints({...empty,intent:'delete'},'x')).toThrow()
  expect(()=>groundedHints({...empty,intent:'edit',field:'date',change:'x'},'x')).toThrow()
  // A reply in the former four-field shape keeps exactly its four keys.
  expect(Object.keys(groundedHints({...empty,customer:'Acme'},'Acme 9-11'))).toEqual(['customer','project','task','note'])
})
test('a create is planned as grounded clauses and an unreliable plan is refused, never shortened',()=>{
  const {format,options}=modelRequest('hi'), list=format.properties.items
  expect(list.maxItems).toBe(8)
  expect(list.items.required).toEqual(['text','customer','project','task','note','day','until','period','time','start','end','duration','fullDay'])
  expect(list.items.properties.period.enum).toEqual(['single','workdays','week','lastWeek','nextWeek','month','monthToDate','lastMonth'])
  expect(options).toMatchObject({num_predict:1500,num_ctx:6144})
  const plan=(text:string,items:unknown)=>groundedHints({intent:'create',field:'',change:'',items},text)
  // A date range with "every day": omitted keys default, loose spacing and a glued
  // prefix are normalized, invented hours and an unbacked whole day are dropped.
  const text='מהראשון לחודש עד אתמול נויה כל יום'
  expect(instructions).not.toContain(text)
  const range=plan(text,[{text:' מהראשון לחודש  עד אתמול נויה כל יום.',customer:'לנויה',day:'מהראשון לחודש',until:'אתמול',period:'workdays',time:'09:00-18:00',fullDay:true}])
  expect(range).toMatchObject({...{customer:'נויה',project:'',task:'',note:''},intent:'create',field:'',change:''})
  expect(range.items).toEqual([{text,customer:'נויה',project:'',task:'',note:'',day:'מהראשון לחודש',until:'אתמול',period:'workdays',time:'',start:'',end:'',duration:'',fullDay:false}])
  expect(plan(text,[{customer:'נויה',day:'2026-12-01',period:'monthToDate'}]).items).toMatchObject([{text,day:'',period:'monthToDate'}])
  // Two reports on separate lines: the joining ו may be dropped, an end hour is not an end date.
  const both='אתמול נויה 9-12\nואופק 13:30-17 בדיקות'
  const two=plan(both,[{text:'אתמול נויה 9-12',customer:'נויה',day:'אתמול',time:'9-12',start:'9',end:'12',until:'12'},
    {text:'אופק 13:30 - 17 בדיקות',customer:'אופק',note:'בדיקות',day:'אתמול',time:'13:30-17'}])
  expect(two).toMatchObject({customer:'',project:'',task:'',note:'',intent:'create'})
  expect(two.items?.map(i=>[i.text,i.customer,i.note,i.day,i.until,i.time,i.period]))
    .toEqual([['אתמול נויה 9-12','נויה','','אתמול','','9-12','single'],['אופק 13:30-17 בדיקות','אופק','בדיקות','אתמול','','13:30-17','single']])
  const first={text:'אתמול נויה 9-12',customer:'נויה'}, second='ואופק 13:30-17 בדיקות'
  const refused={customer:'',project:'',task:'',note:'',intent:'create',field:'',change:'',planError:expect.any(String)}
  for (const items of [
    [], [first], null, 'אתמול', Array(9).fill(first),            // nothing, a report left out, malformed, too long
    [first,{text:'אופק 14-16'}], [first,first,{text:second}],     // an invented or repeated report
    [first,{text:second,fullDay:'yes'}], [first,{text:''}],       // a broken item, an empty segment
    [first,{text:second,period:'workdays',day:'אתמול'}],          // a range without its last day
    [first,{text:second,day:'אתמול',until:'בדיקות'}]              // two dates that are not a range
  ]) expect(plan(both,items)).toEqual(refused)
})
test('pull refuses external destinations without calling fetch',async()=>{
  await expect(pullModel('https://example.invalid',new AbortController().signal,()=>{})).rejects.toThrow(/Local engine required/)
})
async function fixture() {
  const dir=await mkdtemp(path.join(tmpdir(),'hrs-smart-fixture-'))
  const app=await electron.launch({args:['.','--user-data-dir='+dir],env:{...process.env,HRS_E2E:'1',E2E_USE_FILE:'1'}})
  const page=await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')
  await page.evaluate(()=>window.hrs.setTrayPinned(true))
  const close=async()=>{await app.close();await rm(dir,{recursive:true,force:true})}
  await app.evaluate(({ipcMain})=>{
    const fixture={writes:0,inputs:[] as string[],phase:'missing'}
    Object.assign(globalThis,{smartFixture:fixture})
    const replace=(name:string,f:Function)=>{
      ipcMain.removeHandler(name)
      ipcMain.handle(name,(e,...args)=>f(e,...args))
    }
    const state=()=>({phase:fixture.phase,engineBytes:193525367,notice:fixture.phase!=='paused',completed:123456789,total:2497293931})
    replace('smart-log:status',state)
    replace('smart-log:change',(_e:unknown,action:string)=>{
      fixture.phase=action==='download'?'model':'paused'
      return state()
    })
    replace('smart-log:extract',(_e:unknown,text:string)=>{
      fixture.inputs.push(text)
      return {customer:'Acme',project:'',task:'',note:text.includes('כל היום')?'כל היום':'בדיקות'}
    })
    replace('hrs:logWork',()=>{fixture.writes++;return true})
  })
  await page.reload()
  return {app,page,close}
}
test('first launch notification, real progress fields, cancel, and deferred basic entry',async()=>{
 const {page,app,close}=await fixture()
 try {
   // A preference saved by the former bilingual build must not flip the interface.
   await page.evaluate(()=>localStorage.setItem('hrs.smart-language','he'))
   await page.reload()
   await expect(page.getByRole('region',{name:'Local AI for Smart Log'})).toHaveCSS('direction','ltr')
   await expect(page.getByRole('button',{name:/Switch Smart Log/})).toHaveCount(0)
   await expect(page.getByText(/One-time download/)).toContainText('2.7 GB')
   await page.getByRole('button',{name:'Download',exact:true}).click()
   await expect(page.getByText('Downloading, step 2 of 2')).toBeVisible()
   await expect(page.getByRole('progressbar')).toHaveAttribute('value','123456789')
   await page.getByRole('button',{name:'Cancel download'}).click()
   await page.getByRole('button',{name:'Open Smart Log'}).click()
   const panel=page.getByRole('region',{name:'Smart Log',exact:true})
   await panel.getByLabel('Describe work').fill('אתמול Acme עד 11 בדיקות')
   await panel.getByRole('button',{name:'Preview'}).click()
   await expect(panel.getByLabel('Start')).toHaveValue('')
   await expect(panel.getByLabel('End')).toHaveValue('11:00')
   await expect(panel.getByRole('button',{name:/Fill form/})).toHaveCount(0)
   await expect(panel.getByRole('button',{name:'Log work',exact:true})).toBeDisabled()
   await expect(page.getByRole('button',{name:'Manual report',exact:true})).toHaveAttribute('aria-expanded','false')
   await expect(page.getByRole('button',{name:'Log work',exact:true})).toHaveCount(1)
   await expect(page.getByLabel('Comment', { exact: true })).toHaveCount(0)
   expect(await app.evaluate(()=> (globalThis as any).smartFixture.writes)).toBe(0)
   expect(await app.evaluate(()=> (globalThis as any).smartFixture.inputs)).toEqual([])
   await page.getByRole('tab', { name: 'Settings', exact: true }).click()
   await page.getByRole('button',{name:/^AI /}).click()
   await expect(page.getByRole('button',{name:'Download: the model on this computer'})).toBeVisible()
   await expect(page.getByRole('region',{name:'Local AI for Smart Log'})).toHaveCount(0)
 } finally { await close() }
})

test('a full day previews the default Hebrew comment; only Log work in Smart Log would save it',async()=>{
 const {app,page,close}=await fixture()
 try {
   await app.evaluate(()=>{(globalThis as any).smartFixture.phase='ready'})
   await page.reload()
   await page.getByRole('button',{name:'Open Smart Log'}).click()
   const region=page.getByRole('region',{name:'Smart Log',exact:true})
   await expect(region).toHaveCSS('direction','ltr')
   await region.getByLabel('Describe work').fill('Acme כל היום')
   await expect(region.getByLabel('Describe work')).toHaveCSS('direction','rtl')
   await region.getByRole('button',{name:'Preview'}).click()
   await expect(region.getByLabel('Start')).toHaveValue('09:00')
   await expect(region.getByLabel('Start')).toHaveCSS('direction','ltr')
   await expect(region.getByLabel('Date')).toHaveCSS('direction','ltr')
   await expect(region.getByLabel('End')).toHaveValue('18:00')
   await expect(region.getByLabel('Draft comment')).toHaveValue('שוטף')
   // The preview is edited and saved in Smart Log itself; nothing is handed to the manual form.
   const note=region.getByLabel('Draft comment')
   await expect(note).toHaveCSS('direction','rtl')
   await note.fill('בדיקת דוחות')
   await expect(note).toHaveValue('בדיקת דוחות')
   await expect(note).toHaveCSS('direction','rtl')
   await expect(region.getByRole('button',{name:/Fill form/})).toHaveCount(0)
   await expect(region.getByRole('button',{name:'Log work',exact:true})).toBeEnabled()
   const manual=page.getByRole('button',{name:'Manual report',exact:true})
   await expect(manual).toHaveAttribute('aria-expanded','false')
   await expect(page.getByRole('button',{name:'Log work',exact:true})).toHaveCount(1)
   await expect(page.getByLabel('Comment', { exact: true })).toHaveCount(0)
   // Opened by hand, the manual form holds no Smart Log values and keeps its own RTL comment.
   await manual.click()
   await expect(manual).toHaveAttribute('aria-expanded','true')
   await expect(page.getByLabel('Comment', { exact: true })).toHaveValue('')
   await page.getByLabel('Comment', { exact: true }).fill('בדיקת דוחות')
   await expect(page.getByLabel('Comment', { exact: true })).toHaveCSS('direction','rtl')
   expect(await app.evaluate(()=>(globalThis as any).smartFixture.writes)).toBe(0)
 } finally { await close() }
})

test('a tray preview never posts by Enter or shortcut; Log work is the only explicit action',async()=>{
 const {app,page,close}=await fixture()
 try {
   await app.evaluate(()=>{(globalThis as any).smartFixture.phase='ready'})
   await page.reload()
   await page.getByRole('button',{name:'Open Smart Log'}).click()
   const input=page.getByLabel('Describe work')
   const sentence='אתמול Acme מ-14 עד 16 בדיקות'
   await input.fill(sentence)
   await input.press('Enter')
   const region=page.getByRole('region',{name:'Smart Log',exact:true})
   await expect(region.getByLabel('Draft comment')).toHaveValue('בדיקות')
   await expect(region.getByLabel('Start')).toHaveValue('14:00')
   await expect(region.getByLabel('End')).toHaveValue('16:00')
   await expect(region.getByLabel('Draft comment')).toHaveCSS('direction','rtl')
   await expect(region.locator('select option:checked')).toContainText('Design sync')
   const save=region.getByRole('button',{name:'Log work',exact:true})
   await expect(save).toBeEnabled()
   await expect(region.getByRole('button',{name:/Fill form/})).toHaveCount(0)
   // Enter and the submit shortcuts are never the explicit action, wherever the focus is.
   await input.press('Enter')
   for (const keys of ['Meta+Enter','Control+Enter']) {
     await input.press(keys)
     await region.getByLabel('Draft comment').press(keys)
   }
   await page.evaluate(()=>(document.activeElement as HTMLElement|null)?.blur())
   await page.keyboard.press('Meta+Enter')
   await page.keyboard.press('Control+Enter')
   await expect(save).toBeEnabled()
   await expect(region.getByLabel('Start')).toHaveValue('14:00')
   await expect(region.getByLabel('End')).toHaveValue('16:00')
   await expect(page.getByRole('button',{name:'Manual report',exact:true})).toHaveAttribute('aria-expanded','false')
   await expect(page.getByLabel('Comment', { exact: true })).toHaveCount(0)
   const state=await app.evaluate(()=> (globalThis as any).smartFixture)
   expect(state.writes).toBe(0)
   expect(state.inputs).toEqual([sentence])
 } finally { await close() }
})

test('a report the app reads in full opens its draft even when the model answers "clarify"; an unclear one still asks',async()=>{
 const {app,page,close}=await fixture()
 try {
   await app.evaluate(({ipcMain})=>{
     (globalThis as any).smartFixture.phase='ready'
     ipcMain.removeHandler('smart-log:extract')
     ipcMain.handle('smart-log:extract',()=>({customer:'Acme',project:'',task:'',note:'',intent:'clarify',v2:[
       {action:'clarify',customer:'Acme',task:'',note:'',day:'',until:'',exclude:'',period:'single',scope:'',amount:'',start:'היום',end:'היום',target:'',toCustomer:''}]}))
   })
   await page.reload()
   await page.getByRole('button',{name:'Open Smart Log'}).click()
   const input=page.getByLabel('Describe work'), region=page.getByRole('region',{name:'Smart Log',exact:true})
   const day=await page.evaluate(()=>{const d=new Date(Date.now()-864e5*3),p=(n:number)=>String(n).padStart(2,'0');return {iso:`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`,typed:`${p(d.getDate())}.${p(d.getMonth()+1)}`}})
   await input.fill('Acme קצת עבודה')
   await input.press('Enter')
   await expect(region.getByText(/new report or a change/)).toBeVisible()
   await input.fill('Acme '+day.typed+' כל היום')
   await input.press('Enter')
   await expect(region.getByLabel('Date')).toHaveValue(day.iso)
   await expect(region.getByLabel('Start')).toHaveValue('09:00')
   await expect(region.getByLabel('End')).toHaveValue('18:00')
   await expect(region.getByLabel('Draft comment')).toHaveValue('שוטף')
   await expect(region.getByText(/new report or a change/)).toHaveCount(0)
   expect(await app.evaluate(()=>(globalThis as any).smartFixture.writes)).toBe(0)
 } finally { await close() }
})

test('only the typed fields switch direction; the English UI stays LTR after typing and clearing Hebrew',async()=>{
 const {page,app,close}=await fixture()
 try {
   await page.getByRole('button',{name:'Open Smart Log'}).click()
   const region=page.getByRole('region',{name:'Smart Log',exact:true})
   const input=region.getByLabel('Describe work')
   await expect(input).toHaveCSS('direction','ltr')
   await input.fill('DEV-42 תיקון באג 2h')
   await expect(input).toHaveCSS('direction','rtl')
   await expect(input.locator('..')).toHaveCSS('direction','ltr')
   await expect(region).toHaveCSS('direction','ltr')
   await expect(region.getByRole('button',{name:'Preview'})).toBeVisible()
   await input.clear()
   await expect(input).toHaveCSS('direction','ltr')
   await input.fill('Acme 09:00-11:00 Fixed 3 SQL queries')
   await expect(input).toHaveCSS('direction','ltr')
   await input.press('Enter')
   await expect(region.getByLabel('Draft comment')).toHaveValue('Fixed 3 SQL queries')
   await expect(region.getByLabel('Draft comment')).toHaveCSS('direction','ltr')
   await region.getByLabel('Draft comment').fill('API בדיקת 3 דוחות')
   await expect(region.getByLabel('Draft comment')).toHaveCSS('direction','rtl')
   await expect(region.getByText('Comment',{exact:true})).toHaveCSS('direction','ltr')
   await expect(region.getByLabel('Date')).toHaveCSS('direction','ltr')
   await expect(region.getByLabel('Start')).toHaveCSS('direction','ltr')
   await expect(region).toHaveCSS('direction','ltr')
   await expect(region.getByLabel('Draft comment')).toHaveValue('API בדיקת 3 דוחות')
   await region.getByLabel('Draft comment').clear()
   await expect(region.getByLabel('Draft comment')).toHaveCSS('direction','ltr')
   await region.getByLabel('Draft comment').fill('Fixed 3 SQL queries')
   await expect(region.getByLabel('Draft comment')).toHaveValue('Fixed 3 SQL queries')
   await expect(region.getByLabel('Draft comment')).toHaveCSS('direction','ltr')
   await expect(region.getByRole('button',{name:/Fill form/})).toHaveCount(0)
   await expect(region.getByRole('button',{name:'Log work',exact:true})).toBeEnabled()
   await expect(page.getByRole('button',{name:'Manual report',exact:true})).toHaveAttribute('aria-expanded','false')
   await expect(page.getByLabel('Comment', { exact: true })).toHaveCount(0)
   expect(await app.evaluate(()=>(globalThis as any).smartFixture.writes)).toBe(0)
 } finally {await close()}
})
