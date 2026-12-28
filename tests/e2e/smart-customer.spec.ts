import { test,expect } from '@playwright/test'
import { smartCatalog,suggestDraft } from '../../src/smartLog'

const today='2026-12-16'
const mission={id:'m1',name:'Research',customerName:'Acme Labs',jiraIssueKey:'DEV-42',hrsTaskIds:['14'],virtual:true,status:'in_progress' as const}
const routes=smartCatalog([
  {taskId:12,customerName:'Acme Labs',projectName:'Acme Design',taskName:'Design sync'},
  {taskId:14,customerName:'Acme Labs',projectName:'Operations',taskName:'Research'},
  {taskId:13,customerName:'Beta Corp',projectName:'Beta Portal',taskName:'Support'}
],[mission],[],{})
const [design,research,beta]=routes
const draft=(text:string,list=routes)=>suggestDraft(text,today,list)

test('a customer word echoed by one of its projects keeps every task of that customer',()=>{
  const d=draft('Acme from December 6 to December 9, 4 hours per day')
  expect(d).toMatchObject({match:null,warnings:[],from:null,to:null,durationMinutes:240,
    customerName:'Acme Labs',candidateIds:[design.id,research.id]})
  expect(d.choices).toEqual([design,research])
})

test('a specific project, a named task or a Jira key still resolves its own route',()=>{
  expect(draft('Acme Design 2h').match?.id).toBe(design.id)
  expect(draft('Acme research 2h').match?.id).toBe(research.id)
  expect(draft('Acme DEV-42 2h').match?.issue).toBe('DEV-42')
  // No named customer, or a customer with one route: unchanged.
  expect(draft('Operations 2h').match?.id).toBe(research.id)
  expect(draft('DEV-42 2h').match?.id).toBe(research.id)
  expect(draft('Beta 2h').match?.taskId).toBe(13)
})

test('two customers, a participant, an unknown key or an unknown client are never guessed',()=>{
  for (const text of ['Acme Beta 2h','meeting with Acme 2h','Acme DEV-99 2h','Globex 2h','מורן שעתיים']) {
    const d=draft(text)
    expect([text,d.match,d.customerName,d.candidateIds]).toEqual([text,null,undefined,undefined])
  }
  expect(draft('Globex 2h').choices).toHaveLength(3)
  expect(draft('Acme DEV-99 2h').warnings).toHaveLength(1)
  // Another customer's project is a conflict: nothing is picked and its route stays on offer.
  const clash=draft('Acme portal 2h')
  expect(clash.match).toBeNull()
  expect(clash.choices).toContainEqual(beta)
})

test('a Hebrew partial name, a prefixed one or a catalog alias reaches every task of its customer',()=>{
  const name='שירותי בריאות שונות'
  const he=smartCatalog([{taskId:31,customerName:name,projectName:'שונות BI',taskName:'פיתוח'},
    {taskId:32,customerName:name,projectName:'דוחות',taskName:'תמיכה'}],[],[],{[name]:'Galit'})
  for (const text of ['שונות 4 שעות','לשונות שעתיים','Galit 2h']) {
    const d=draft(text,he)
    expect(d,text).toMatchObject({match:null,warnings:[],customerName:name,candidateIds:he.map(r=>r.id)})
    expect(d.choices,text).toHaveLength(2)
  }
  expect(draft('שונות BI שעתיים',he).match?.taskId).toBe(31)
  expect(draft('שונות דוחות 3 שעות',he).match?.taskId).toBe(32)
})

test('an English alias of a Dutch customer does not pick the project that repeats it',()=>{
  const name='Havenbedrijf Rotterdam'
  const nl=smartCatalog([{taskId:21,customerName:name,projectName:'Port Portal',taskName:'Beheer'},
    {taskId:22,customerName:name,projectName:'Onderhoud',taskName:'Storingen'}],[],[],{[name]:'Port of Rotterdam'})
  expect(draft('Port of Rotterdam 3 hours',nl)).toMatchObject({match:null,durationMinutes:180,customerName:name,candidateIds:nl.map(r=>r.id)})
  expect(draft('Port of Rotterdam portal 3 hours',nl).match?.taskId).toBe(21)
  expect(draft('Havenbedrijf storingen 2h',nl).match?.taskId).toBe(22)
})
