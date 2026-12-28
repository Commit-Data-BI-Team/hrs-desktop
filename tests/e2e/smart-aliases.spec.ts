import {test,expect} from '@playwright/test'
import {_electron as electron} from 'playwright'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {smartCatalog,suggestDraft} from '../../src/smartLog'
import type {Route} from '../../src/smartLog'
import {planReports} from '../../src/smartPlan'
import {aliasedRoutes,aliasKey,aliasProposal} from '../../src/smartCustomerAliases'

const today='2026-12-16'
const task=(taskId:number,customerName:string,taskName:string)=>
  ({taskId,taskName,customerName,projectName:`${customerName} Core`,isActiveTask:true})
const base=smartCatalog([task(101,'Acme Labs','Support'),task(102,'Northwind','Build'),
  task(104,'Northwind','Review'),task(103,'Globex','Ops')],[],[],{})
const book=[
  {alias:'לילך',customer:'Acme Labs'},{alias:'גינון ונוף',customer:'Acme Labs'},
  {alias:'garden care',customer:'Acme Labs'},{alias:'צפון',customer:'Northwind'},
  {alias:'ישן',customer:'Gone Corp'},
]
const routes=aliasedRoutes(base,book)
const draft=(text:string,rs:Route[]=routes)=>suggestDraft(text,today,rs)
const core=(rs:Route[])=>rs.map(r=>JSON.stringify(
  [r.id,r.taskId,r.name,r.alias,r.customerName,r.projectName,r.issue,r.label,r.taskValue])).sort()
const learned=(taskId:number)=>(routes.find(r=>r.taskId===taskId)?.learnedAliases??[]).map(aliasKey).sort()

test('learned nicknames decorate routes without touching Jira aliases or ids',()=>{
  const before=JSON.stringify(base)
  expect(core(aliasedRoutes(base,book))).toEqual(core(base))
  expect(JSON.stringify(base)).toBe(before)
  expect(learned(101)).toEqual(['לילך','גינון ונוף','garden care'].sort())
  expect(learned(103)).toEqual([])
  expect(routes.flatMap(r=>r.learnedAliases??[]).map(aliasKey)).not.toContain('ישן')
  expect(aliasKey('  Garden   CARE ')).toBe('garden care')
  expect(aliasProposal('לילך')).toBe('לילך')
})

test('every nickname of a single-task customer routes and leaves the comment',()=>{
  for(const text of ['לילך כל היום','בלילך 09:00-12:00','גינון ונוף 09:00-12:00','Garden Care 09:00-12:00']){
    const found=draft(text)
    expect(found.match,text).toMatchObject({taskId:101})
    expect(aliasKey(found.comment),text).not.toMatch(/לילך|גינון|garden/)
  }
})

test('nicknames never guess a task, a participant, a conflict or a stale customer',()=>{
  const many=draft('צפון 09:00-12:00')
  expect(many.match).toBeFalsy()
  expect(many.customerName).toBe('Northwind')
  expect([...(many.candidateIds??[])].sort()).toEqual(
    base.filter(r=>r.customerName==='Northwind').map(r=>r.id).sort())
  const note='ישיבת נוף 09:00-12:00'
  const stale='ישן 09:00-12:00'
  for(const text of ['גינון 09:00-12:00',note,'sync with garden care 09:00-12:00','לילך Globex 09:00-12:00',stale])
    expect(draft(text).match,text).toBeFalsy()
  expect(draft(note).comment).toBe(draft(note,base).comment)
  expect(draft(note).comment).toContain('נוף')
  expect(draft(stale).candidateIds).toEqual(draft(stale,base).candidateIds)
  expect(draft(stale).customerName).toEqual(draft(stale,base).customerName)
})

test('plans keep a nickname hint for unknown customer rows only',()=>{
  const rows=(text:string,list:Route[]=routes)=>{
    const plan=planReports(text,today,today,list)
    return plan&&'rows' in plan ? plan.rows : []
  }
  const known=rows('לילך 09:00-12:00\ngarden care 13:00-15:00')
  expect(known).toHaveLength(2)
  expect(known.filter(row=>row.aliasSource)).toEqual([])
  const mixed=rows('זנזיבר 09:00-12:00\nלילך 13:00-15:00')
  expect(mixed).toHaveLength(2)
  expect(mixed.flatMap(row=>row.aliasSource ? [row.aliasSource.trim()] : [])).toEqual(['זנזיבר'])
})

test('never learns a nickname from a note, a link, a time or a status word',()=>{
  for(const text of ['comment: fixed login','הערה: שוטף','fixed login','שוטף','dana@acme.io',
    'https://acme.io/board','09:00-12:00','כל היום','Blue Horizon quarterly forecast deck'])
    expect(aliasProposal(text),text).toBe('')
  for(const [text,name] of [['לילך','לילך'],['גינון ונוף','גינון ונוף'],['Blue Horizon','Blue Horizon'],
    ['לילך, הכנת מסמך','לילך'],['לילך כל היום','לילך'],['לילך comment: fixed login','לילך']] as const)
    expect(aliasKey(aliasProposal(text)),text).toBe(aliasKey(name))
})

test('reuses an automatically learned customer nickname after a reload without posting hours',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'hrs-smart-alias-'))
  const app=await electron.launch({args:['.','--user-data-dir='+dir],
    env:{...process.env,HRS_E2E:'1',HRS_SPRINT_E2E:'1',E2E_USE_FILE:'1'}})
  try{
    const page=await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const front=async()=>{
      await page.evaluate(()=>window.hrs.setTrayPinned(true))
      await (await app.browserWindow(page)).evaluate(win=>{win.show();win.focus()})
    }
    await front()
    await app.evaluate(({ipcMain})=>{
      const fixture={writes:0}
      Object.assign(globalThis,{aliasFixture:fixture})
      ipcMain.removeHandler('hrs:logWork')
      ipcMain.handle('hrs:logWork',()=>{fixture.writes++;return true})
    })
    await page.reload()
    await front()
    const region=page.getByRole('region',{name:'Smart Log',exact:true})
    const select=region.locator('.sl-entry select').filter({has:page.locator('option',{hasText:'Acme'})}).first()
    const comment=page.getByLabel('Draft comment')
    const absent=async()=>{
      await expect(page.getByRole('button',{name:/^(Remember|Forget)$/})).toHaveCount(0)
      await expect(page.getByLabel('Customer nickname')).toHaveCount(0)
    }
    const saved=()=>page.evaluate(()=>Object.keys(localStorage).filter(key=>{
      const item=localStorage.getItem(key)??''
      return item.includes('לילך')&&!item.includes('כל היום')
    }).length)
    const preview=async()=>{
      await page.getByRole('button',{name:'Open Smart Log'}).click()
      await region.getByLabel('Describe work').fill('לילך כל היום')
      await region.getByRole('button',{name:'Preview'}).click()
    }
    await preview()
    await expect(select).toHaveValue('')
    const value=await select.locator('option',{hasText:'Acme'}).first().getAttribute('value')??''
    expect(value).not.toBe('')
    await select.selectOption(value)
    await absent()
    await expect.poll(saved).toBeGreaterThan(0)
    await page.reload()
    await front()
    expect(await saved()).toBeGreaterThan(0)
    await preview()
    await expect(select).toHaveValue(value)
    await expect(comment).toHaveValue(/שוטף/)
    await expect(comment).not.toHaveValue(/לילך/)
    await absent()
    expect(await app.evaluate(()=>
      (globalThis as unknown as {aliasFixture:{writes:number}}).aliasFixture.writes)).toBe(0)
  }finally{
    await app.close()
    await rm(dir,{recursive:true,force:true})
  }
})
