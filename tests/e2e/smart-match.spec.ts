import {test,expect} from '@playwright/test'
import {_electron as electron} from 'playwright'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {namesCustomer,smartCatalog,suggestDraft,type Route} from '../../src/smartLog'
import {aliasedRoutes,aliasProposal} from '../../src/smartCustomerAliases'
import {planReports} from '../../src/smartPlan'
import {planV2} from '../../src/smartV2Plan'
import {reviseV2} from '../../src/smartV2Changes'
import {routeFor} from '../../src/smartV2Resolve'
import type {SmartOp} from '../../src/smartLogContract'
import type {VContext,VDay} from '../../src/smartV2Types'

// Which customer a sentence names. Every name here is invented; the groups share words on purpose.
const today='2026-12-16'
type Row=[customer:string,project:string,task:string,jiraAlias?:string]
const people:Row[]=[
  // One kind of institution, several names.
  ['בנק אלמוג','אתר','פיתוח'],['בנק הזורעים','אתר שיווקי','תמיכה'],['בנק ארזים','ליבה','הסבה'],['Bank Dravon','Core','Upgrade'],
  ['שירותי בריאות תמר','פורטל תורים','פיתוח','Tamar Care'],['שירותי בריאות תמר','דוחות','אפיון','Tamar Care'],['מרווה שירותי בריאות','אפליקציה','בדיקות'],
  ['Tarnwick Health Services','Scheduling','Rota'],
  // One name inside another, and one name with several businesses.
  ['רותמית','סליקה','ניתוח'],['רותמית הנדסה','תכנון','שרטוט'],['דוכיפת ביטוח','תביעות','מיגרציה'],['דוכיפת השקעות','מסחר','ממשקים'],
  ['המוסד לביטוח ארזים','קצבאות','הדרכה'],['קבוצת נחליאלי','מלאי','דשבורד'],['נחליאלי ים','ספנות','מעקב'],
  ['Dravon Group','Billing','Invoices'],['Dravon Insurance','Claims','Triage'],
  // One place, several bodies.
  ['עיריית גבעת דולב','גבייה','הטמעה'],['אוניברסיטת גבעת דולב','מחקר','ניסוי'],
  ['נמל רמת אגוז','מכס','ייבוא'],['עיריית רמת אגוז','חינוך','רישום'],['מועצת רמת אגוז','רישוי','טפסים'],
  // Legal endings, signs, spelling, Jira display names, common words only.
  ['Mirvale University','Campus','Enrolment'],['Zolvane Ltd','Portal','Hardening'],['Quarnel Systems Inc.','Sensors','Firmware'],
  ['Fenric & Dunmore','Catalogue','Indexing'],['Orlop Rocket Works','Telemetry','Flight data','ORW'],['סנאית לוגיסטיקה בע"מ','מחסן','ליקוט'],
  ['גבט"ל תוכנה','רישיונות','חידוש'],['רובו-סלע','מכונות','כיול'],['BlueHarrow','Gates','Boarding'],['מערכות מידע','שרתים','גיבוי'],
  // Several projects and tasks of one customer.
  ['Lorvane','Mobile','Design'],['Lorvane','Mobile Banking','Design review'],['Lorvane','Warehouse','Design'],['Lorvane','Warehouse','Data load'],
]
const catalog=(rows:Row[])=>smartCatalog(rows.map(([customerName,projectName,taskName],i)=>({taskId:i+1,customerName,projectName,taskName})),[],[],
  Object.fromEntries(rows.flatMap(([name,,,alias])=>alias ? [[name,alias]] : [])))
const routes=aliasedRoutes(catalog(people),[{alias:'הכחולים',customer:'BlueHarrow'},{alias:'שדות',customer:'בנק הזורעים'}])
const draft=(text:string,list=routes)=>suggestDraft(text,today,list)
const uniq=(names:string[])=>[...new Set(names)].sort()

// The customer a sentence is charged to, or the customers it leaves to choose from.
const ask=(...names:string[])=>'? '+uniq(names).join(' | '), ANYONE='? anyone'
const among=(names:string[],list:Route[])=>uniq(names).length===uniq(list.map(r=>r.customerName)).length ? ANYONE : ask(...names)
const says=(text:string,list=routes)=>{
  const d=draft(text,list)
  return d.match?.customerName ?? d.customerName ?? among(d.choices.map(r=>r.customerName),list)
}
type Say=[text:string,result:string]
const check=(rows:Say[],read:(text:string)=>string=says)=>
  expect(Object.fromEntries(rows.map(([text])=>[text,read(text)]))).toEqual(Object.fromEntries(rows))

const BANKS=ask('בנק אלמוג','בנק הזורעים','בנק ארזים'), DRAVON=ask('Bank Dravon','Dravon Group','Dravon Insurance')
const HILL=['אוניברסיטת גבעת דולב','עיריית גבעת דולב'], NUT=['נמל רמת אגוז','עיריית רמת אגוז','מועצת רמת אגוז']

// ---------- sentences that were right before and stay exactly the same ----------
const unchanged:Say[]=[
  ['אלמוג 9-12','בנק אלמוג'],['לאלמוג 9-12','בנק אלמוג'],['הזורעים 9-12','בנק הזורעים'],['מהזורעים 9-12','בנק הזורעים'],
  ['תמר 9-12','שירותי בריאות תמר'],['מרווה 9-12','מרווה שירותי בריאות'],['Tamar Care 2h','שירותי בריאות תמר'],['ORW 2h','Orlop Rocket Works'],
  ['Orlop 2h','Orlop Rocket Works'],['Tarnwick Health Services 2h','Tarnwick Health Services'],['Mirvale 2h','Mirvale University'],
  ['Zolvane 2h','Zolvane Ltd'],['ל-Zolvane 9-12','Zolvane Ltd'],['בZolvane 9-12','Zolvane Ltd'],['Quarnel Systems 2h','Quarnel Systems Inc.'],
  ['Fenric & Dunmore 2h','Fenric & Dunmore'],['Dunmore 2h','Fenric & Dunmore'],['סנאית לוגיסטיקה 9-12','סנאית לוגיסטיקה בע"מ'],
  ['סנאית לוגיסטיקה בע״מ 9-12','סנאית לוגיסטיקה בע"מ'],['גבט״ל תוכנה 9-12','גבט"ל תוכנה'],['רובו סלע 9-12','רובו-סלע'],['blueharrow 2h','BlueHarrow'],
  ['עבדתי על Quarnel Systems 9-12','Quarnel Systems Inc.'],['הכחולים 9-12','BlueHarrow'],['שדות 9-12','בנק הזורעים'],
  // One customer alone has the word, and nothing else was typed in its place.
  ['bank 2h','Bank Dravon'],['insurance 2h','Dravon Insurance'],['לוגיסטיקה 9-12','סנאית לוגיסטיקה בע"מ'],['מערכות 9-12','מערכות מידע'],
  // Really ambiguous: everybody it can mean stays on offer.
  ['בנק 9-12',BANKS],['בנק 9-12 דוח חודשי',BANKS],['שירותי בריאות 9-12',ask('שירותי בריאות תמר','מרווה שירותי בריאות')],
  ['דוכיפת 9-12',ask('דוכיפת ביטוח','דוכיפת השקעות')],['ארזים 9-12',ask('בנק ארזים','המוסד לביטוח ארזים')],['Dravon 2h',DRAVON],
  ['רמת אגוז 9-12',ask(...NUT)],['גבעת דולב 9-12',ask(...HILL)],['אלמוג והזורעים 9-12',ask('בנק אלמוג','בנק הזורעים')],
  ['Zolvane and Mirvale 2h',ask('Zolvane Ltd','Mirvale University')],['meeting with Zolvane 2h',ask('Zolvane Ltd')],
  ['בנק ירקרק 9-12',BANKS],['בנק דולב 9-12',ask('בנק אלמוג','בנק הזורעים','בנק ארזים',...HILL)],['זנזיבר 9-12',ANYONE],
]
test('short names, Jira names, nicknames and ambiguous words give what they always gave',()=>check(unchanged))

// ---------- sentences that offered, or picked, the wrong customers ----------
const whole:Say[]=[
  ['בנק אלמוג 9-12','בנק אלמוג'],['בנק הזורעים 9-12','בנק הזורעים'],['בנק ארזים 9-12','בנק ארזים'],['Bank Dravon 2h','Bank Dravon'],
  ['שירותי בריאות תמר 9-12','שירותי בריאות תמר'],['מרווה שירותי בריאות 9-12','מרווה שירותי בריאות'],['דוכיפת ביטוח 9-12','דוכיפת ביטוח'],
  ['דוכיפת השקעות 9-12','דוכיפת השקעות'],['המוסד לביטוח ארזים 9-12','המוסד לביטוח ארזים'],['Dravon Group 2h','Dravon Group'],
  ['Dravon Insurance 2h','Dravon Insurance'],['עיריית גבעת דולב 9-12','עיריית גבעת דולב'],['אוניברסיטת גבעת דולב 9-12','אוניברסיטת גבעת דולב'],
  ['נמל רמת אגוז 9-12','נמל רמת אגוז'],['עיריית רמת אגוז 9-12','עיריית רמת אגוז'],['קבוצת נחליאלי 9-12','קבוצת נחליאלי'],['נחליאלי ים 9-12','נחליאלי ים'],
  ['לבנק אלמוג 9-12','בנק אלמוג'],['מבנק הזורעים 9-12','בנק הזורעים'],['לקוח: בנק אלמוג 9-12','בנק אלמוג'],['work for בנק אלמוג 2h','בנק אלמוג'],
]
test('a customer typed by its whole name is the only one offered',()=>{
  check(whole)
  for (const [text,name] of whole) expect(uniq(draft(text).choices.map(r=>r.customerName)),text).toEqual([name])
})

test('of two names that contain one another the longer wins only when it was typed',()=>check([
  ['רותמית 9-12','רותמית'],['רותמית הנדסה 9-12','רותמית הנדסה'],['לרותמית הנדסה 9-12','רותמית הנדסה'],
  // The time or a comma stands between them: the second word is the note.
  ['רותמית 9-12 הנדסה','רותמית'],['רותמית, הנדסה 9-12','רותמית'],
  // Without its common word it is still the whole name; the other customer only shares a word.
  ['נחליאלי 9-12','קבוצת נחליאלי'],
]))

test('common words in the note never compete with a customer that was named',()=>check([
  ['בנק אלמוג 9-12 שירותי ענן','בנק אלמוג'],['רותמית 9-12 שירותי ענן','רותמית'],['תיקון שירותי ענן לרותמית 9-12','רותמית'],
  ['Zolvane 2h bank report','Zolvane Ltd'],['Zolvane 2h health check','Zolvane Ltd'],['bank report, Zolvane 2h','Zolvane Ltd'],
  ['אלמוג 9-12 דוח ביטוח רבעוני','בנק אלמוג'],['פיתוח מערכות לבנק אלמוג 9-12','בנק אלמוג'],['בנק ארזים ביטוח מנהלים 9-12','בנק ארזים'],
  // Nor do they decide between customers that were named equally well.
  ['דוכיפת health check 9-12',ask('דוכיפת ביטוח','דוכיפת השקעות')],['Dravon קבוצת מיקוד 9-12',DRAVON],['ארזים ביטוח מנהלים 9-12',ask('בנק ארזים','המוסד לביטוח ארזים')],
]))

test('Hebrew prefixes, legal endings, spaces, hyphens and either language reach the same customer',()=>check([
  ['ולרותמית 9-12','רותמית'],['כשברותמית 9-12','רותמית'],['ושלתמר 9-12','שירותי בריאות תמר'],['לזורעים 9-12','בנק הזורעים'],['בנק זורעים 9-12','בנק הזורעים'],
  ['ולבנק 9-12',BANKS],['ולביטוח 9-12',ask('דוכיפת ביטוח','המוסד לביטוח ארזים')],['לכחולים 9-12','BlueHarrow'],
  ['בנק אלמוג בע"מ 9-12','בנק אלמוג'],["בנק אלמוג בע''מ 9-12",'בנק אלמוג'],['Bank Dravon Ltd. 2h','Bank Dravon'],['גבטל 9-12','גבט"ל תוכנה'],
  ['בנקאלמוג 9-12','בנק אלמוג'],['בנק-אלמוג 9-12','בנק אלמוג'],['בנק־אלמוג 9-12','בנק אלמוג'],['רובוסלע 9-12','רובו-סלע'],
  ['Blue Harrow 2h','BlueHarrow'],['Blue-Harrow 2h','BlueHarrow'],['בנק Dravon 9-12','Bank Dravon'],['קבוצת Dravon 9-12','Dravon Group'],['Bank of Dravon 2h','Bank Dravon'],
]))

test('a labelled note never changes the customer, and still names one when nothing else was written',()=>{
  check([
    ['בנק אלמוג 9-12 הערה: פגישה עם בנק הזורעים','בנק אלמוג'],['בנק אלמוג 9-12 הערה: תיקון לרותמית','בנק אלמוג'],
    ['רותמית 9-12 note: sync with Dravon Group','רותמית'],['בנק 9-12 הערה: פגישה עם רותמית',BANKS],['Zolvane 2h comment: Mirvale campus','Zolvane Ltd'],
    // An unknown customer stays unknown, whoever the note mentions.
    ['זנזיבר 9-12 הערה: תיקון לרותמית',ANYONE],
    ['9-12 הערה: תיקון לרותמית','רותמית'],['הערה: פגישה עם רותמית 9-12',ask('רותמית')],
  ])
  expect(draft('בנק אלמוג 9-12 הערה: פגישה עם בנק הזורעים, ואז סיכום').comment).toBe('פגישה עם בנק הזורעים, ואז סיכום')
})

test('two customers named in full both stay, and only they',()=>check([
  ['בנק אלמוג ובנק הזורעים 9-12',ask('בנק אלמוג','בנק הזורעים')],['בנק אלמוג ורותמית 9-12',ask('בנק אלמוג','רותמית')],
  ['רותמית ותמר 9-12',ask('רותמית','שירותי בריאות תמר')],['בנק אלמוג + רותמית 9-12',ask('בנק אלמוג','רותמית')],
  ['בנק אלמוג, נחליאלי ים 9-12',ask('בנק אלמוג','נחליאלי ים')],['בנק אלמוג 9-12 פגישה עם בנק הזורעים',ask('בנק אלמוג','בנק הזורעים')],
  ['דוח מכירות לבנק אלמוג מול רותמית 9-12',ask('בנק אלמוג','רותמית')],['שדות ורותמית 9-12',ask('בנק הזורעים','רותמית')],
  // An institution alone where the customer goes, and a name in the rest of the sentence.
  ['בנק 9-12 תיקון ממשק לרותמית',ask('בנק אלמוג','בנק הזורעים','בנק ארזים','רותמית')],
]))

// ---------- one customer per common word ----------
const few=catalog([['בנק אלמוג','אתר','פיתוח'],['דוכיפת ביטוח','תביעות','מיגרציה'],['עיריית גבעת דולב','גבייה','הטמעה'],['אגף מערכות מידע','שרתים','גיבוי'],
  ['גבט"ל תוכנה','רישיונות','חידוש'],['Dravon Group','Billing','Invoices'],['Port of Quarnel','Gates','Boarding'],['סנאית השקעות','מסחר','ממשקים'],['רותמית','סליקה','ניתוח']])
test('one word is enough for the only customer that has it',()=>check([
  ['בנק 9-12','בנק אלמוג'],['הבנק 9-12 תיקון','בנק אלמוג'],['בנק העברת נתונים 9-12','בנק אלמוג'],['ביטוח 9-12 צילום תעודות','דוכיפת ביטוח'],['השקעות דוח חודשי 9-12','סנאית השקעות'],
  // The word after it is work, not a name.
  ['בנק מיגרציה 9-12','בנק אלמוג'],['בנק דוחות 9-12','בנק אלמוג'],['עיריית בדיקות 9-12','עיריית גבעת דולב'],['תיקון תקלה בנק 9-12','בנק אלמוג'],
  ['עיריית 9-12','עיריית גבעת דולב'],['מערכות מידע צילום תעודות 9-12','אגף מערכות מידע'],['מערכות תיקון 9-12','אגף מערכות מידע'],['תיקון למערכות 9-12','אגף מערכות מידע'],
  ['תוכנה 9-12','גבט"ל תוכנה'],['group call 2h','Dravon Group'],['port cleanup 2h','Port of Quarnel'],
],text=>says(text,few)))

test('it is not enough beside a name nobody here has, or inside an everyday phrase',()=>{
  const rows:[string,string][]=[['Bank Orlov 2h','Bank Dravon'],['בנק ירקרק 9-12','בנק אלמוג'],['ירקרק ביטוח 9-12','דוכיפת ביטוח'],['ביטוח אלמוג 9-12','דוכיפת ביטוח'],['עיריית ירקרק 9-12','עיריית גבעת דולב'],
    ['אוניברסיטת גבעת דולב 9-12','עיריית גבעת דולב'],['Orlov Group 2h','Dravon Group'],['Port of Orlov 2h','Port of Quarnel'],['קבוצת מיקוד 9-12','קבוצת נחליאלי'],['פיתוח מערכות 9-12','אגף מערכות מידע']]
  for (const [text,only] of rows) {
    const list=text.startsWith('Bank') ? catalog([['Bank Dravon','Core','Upgrade'],['רותמית','סליקה','ניתוח']])
      : text.startsWith('קבוצת') ? catalog([['קבוצת נחליאלי','מלאי','דשבורד'],['רותמית','סליקה','ניתוח']]) : few
    const d=draft(text,list), both=text==='ביטוח אלמוג 9-12'
    expect([text,d.match,d.customerName],text).toEqual([text,null,undefined])
    if (both) { expect(says(text,list)).toBe(ask('בנק אלמוג','דוכיפת ביטוח')); continue }
    // Everything stays on offer, the likeliest customer first, and the name can be learned.
    expect(d.choices,text).toHaveLength(list.length)
    expect(d.choices[0].customerName,text).toBe(only)
    expect(namesCustomer(d.commentSource,list),text).toBe(false)
  }
  expect(aliasProposal(draft('בנק ירקרק 9-12',few).commentSource)).toBe('בנק ירקרק')
  expect(says('בנק ירקרק 9-12',aliasedRoutes(few,[{alias:'בנק ירקרק',customer:'רותמית'}]))).toBe('רותמית')
})

// ---------- names of small words, initials, digits and signs ----------
const odd=catalog(['על הגל','גל','ד.נ.א','Orlo (NL)','J4','St. Dunmore','Fenric, Tarn & Co','מרכז השקד','המרכז','Dala Dala','On Track','צ\'ופרית'].map((name,i):Row=>[name,'P'+i,'T'+i]))
test('unusual names are found where they always were',()=>check([
  ['גל 9-12','גל'],['הגל 9-12',ask('גל','על הגל')],['ד.נ.א 9-12 תיקון','ד.נ.א'],['עבור ד.נ.א 9-12','ד.נ.א'],['Orlo (NL) 2h','Orlo (NL)'],['J4 2h fixing login','J4'],['לJ4 2h','J4'],
  ['St. Dunmore 2h','St. Dunmore'],['Fenric, Tarn & Co 2h','Fenric, Tarn & Co'],['Dala Dala 2h','Dala Dala'],['worked on On Track 2h','On Track'],['צ׳ופרית 9-12','צ\'ופרית'],
  ['מרכז השקד 9-12, פגישה במרכז','מרכז השקד'],
],text=>says(text,odd)))
test('unusual names win like any other when they are typed in full',()=>{
  check([
    ['עבדתי על על הגל 9-12','על הגל'],['מעל הגל 9-12','על הגל'],['המרכז 9-12','המרכז'],['ולJ4 2h','J4'],['J4 9-12 הערה: פגישה עם ד.נ.א','J4'],
    ['J7 9-12 הערה: פגישה עם ד.נ.א',ANYONE],['במרכז 9-12 תיקון',ask('המרכז','מרכז השקד')],['ד.נ.א ועל הגל 9-12',ask('ד.נ.א','על הגל')],
  ],text=>says(text,odd))
  for (const name of ['Orlo (NL)','ול-Orlo (NL)','ול-J4','מעל הגל','ד.נ.א']) expect(draft(`${name} 2h תיקון מסך`,odd).comment,name).toBe('תיקון מסך')
  // A name that begins with the article has the same common word as the others.
  const banks=catalog([['בנק אלמוג','אתר','פיתוח'],['הבנק הנחליאלי','ליבה','תמיכה'],['רותמית','סליקה','ניתוח']])
  check([
    ['בנק 9-12',ask('בנק אלמוג','הבנק הנחליאלי')],['לבנק 9-12',ask('בנק אלמוג','הבנק הנחליאלי')],['הבנק 9-12',ask('בנק אלמוג','הבנק הנחליאלי')],
    ['הבנק הנחליאלי 9-12','הבנק הנחליאלי'],['בנק אלמוג 9-12','בנק אלמוג'],['הנחליאלי 9-12','הבנק הנחליאלי'],
  ],text=>says(text,banks))
})

// ---------- nicknames ----------
test('a learned nickname typed whole wins over customers that only share its word',()=>{
  const list=aliasedRoutes(catalog([['ירקרק הצפון','א','פיתוח'],['Dravon Group','ב','תמיכה'],['בנק אלמוג','ג','הסבה'],['בנק ארזים','ד','הדרכה']]),
    [{alias:'ירקרק',customer:'Dravon Group'},{alias:'בנק הצפון',customer:'בנק ארזים'},{alias:'חרמון בע"מ',customer:'בנק אלמוג'}])
  check([
    ['ירקרק 9-12','Dravon Group'],['לירקרק 9-12','Dravon Group'],['ירקרק הצפון 9-12','ירקרק הצפון'],['בנק הצפון 9-12','בנק ארזים'],
    ['חרמון בע"מ 9-12','בנק אלמוג'],['חרמון 9-12','בנק אלמוג'],['ירקרק ובנק אלמוג 9-12',ask('Dravon Group','בנק אלמוג')],
    ['בנק אלמוג 9-12 הערה: סיכום עם ירקרק','בנק אלמוג'],
  ],text=>says(text,list))
})

// ---------- projects and tasks of the customer ----------
test('inside the customer a project typed whole wins over a partial one, and so does a task',()=>{
  const where=(text:string)=>{ const {match,customerName,candidateIds}=draft(text); return match ? `${match.projectName} / ${match.name}` : `${customerName} ${candidateIds?.length}` }
  check([
    ['Lorvane Mobile 2h','Mobile / Design'],['Lorvane Mobile Banking 2h','Mobile Banking / Design review'],['Lorvane design review 2h','Mobile Banking / Design review'],
    ['Lorvane Mobile design 2h','Mobile / Design'],['תמר פורטל תורים 9-12','פורטל תורים / פיתוח'],['שירותי בריאות תמר דוחות 9-12','דוחות / אפיון'],
    // Partial or equal evidence is as before.
    ['Lorvane Banking 2h','Mobile Banking / Design review'],['Lorvane Warehouse design 2h','Warehouse / Design'],['Lorvane data 2h','Warehouse / Data load'],
    ['Lorvane Warehouse 2h','Lorvane 2'],['Lorvane design 2h','Lorvane 2'],['Lorvane 2h','Lorvane 4'],
    // The best project and the best task are not one route: both readings stay.
    ['Lorvane Mobile Design review 2h','Lorvane 2'],
    // A customer named in full is charged to its own task, whatever other customers call theirs.
    ['בנק אלמוג 9-12 פורטל תורים','אתר / פיתוח'],['BlueHarrow 9-12 בדיקות','Gates / Boarding'],
  ],where)
  expect(draft('בנק אלמוג 9-12 פורטל תורים').comment).toBe('פורטל תורים')
})

test('a customer mentioned only in the title of the project that was typed is not a second customer',()=>{
  const list=catalog([['בנק אלמוג','הסבת רותמית','פיתוח'],['בנק אלמוג','ליבה','תמיכה'],['רותמית','סליקה','ניתוח'],['BlueHarrow','Gates','Boarding']])
  expect(draft('בנק אלמוג הסבת רותמית 9-12',list).match).toMatchObject({customerName:'בנק אלמוג',projectName:'הסבת רותמית'})
  expect(says('בנק אלמוג ורותמית 9-12',list)).toBe(ask('בנק אלמוג','רותמית'))
})

test('a Jira key still decides, also beside a name nobody here has',()=>{
  const mission=(id:string,task:string,key:string,customerName:string)=>({id,hrsTaskIds:[task],name:'Mission '+id,customerName,virtual:true,jiraIssueKey:key,status:'in_progress' as const})
  const list=smartCatalog([{taskId:1,customerName:'Bank Dravon',projectName:'Core',taskName:'Base'},{taskId:2,customerName:'Zolvane Ltd',projectName:'Portal',taskName:'Base'}],
    [mission('a','1','DEV-7','Bank Dravon'),mission('b','2','DEV-42','Zolvane Ltd')],[],{})
  expect(draft('Bank Dravon DEV-7 2h',list).match?.issue).toBe('DEV-7')
  expect(draft('Bank Orlov DEV-7 2h',list).match?.issue).toBe('DEV-7')
  for (const text of ['Bank Orlov DEV-42 2h','Bank Dravon DEV-42 2h']) {
    expect(draft(text,list).match,text).toBeNull()
    expect(draft(text,list).choices.map(r=>r.issue),text).toEqual(['DEV-42'])
  }
})

// ---------- the note ----------
test('the name is left out of the note in every spelling, and the time is read past בע"מ',()=>{
  for (const name of ['בנק אלמוג','לבנק אלמוג','ולאלמוג','בנקאלמוג','בנק-אלמוג','בנק אלמוג בע"מ','Zolvane Limited','Blue Harrow','גבטל','בנק Dravon','Fenric and Dunmore','לכחולים','סנאית בע"מ']) {
    expect(draft(`${name} 9-12`),name).toMatchObject({comment:'שוטף',from:'09:00',to:'12:00'})
    expect(draft(`${name} 9-12 תיקון מסך`),name).toMatchObject({comment:'תיקון מסך',from:'09:00',to:'12:00'})
  }
  expect(draft('זנזיבר בע"מ 9-12').commentSource).toBe('זנזיבר בע"מ')
  // The words of the note are kept, also when they are common words or name somebody.
  expect(draft('בנק אלמוג 9-12 שירותי ענן').comment).toBe('שירותי ענן')
  expect(draft('9-12 הערה: תיקון לרותמית').comment).toBe('תיקון לרותמית')
})

// ---------- every route gives the same customer ----------
const op=(over:Partial<SmartOp>):SmartOp=>({action:'add',customer:'',task:'',note:'',day:'',until:'',exclude:'',period:'single',scope:'',amount:'',start:'',end:'',target:'',toCustomer:'',...over})
const context=(list=routes):VContext=>({today,selected:today,routes:list,meetings:[],history:[],
  days:async dates=>Object.fromEntries(dates.map((date):[string,VDay]=>[date,{date,target:540,logged:0,holiday:false,entries:[]}]))})
const resolved=(over:Partial<SmartOp>)=>{
  const r=routeFor(op(over),context()), by=(id:string)=>routes.find(x=>x.id===id)?.customerName ?? ''
  const names=uniq((r.routeId ? [r.routeId] : r.candidateIds ?? []).map(by))
  return names.length===1 ? names[0] : names.length ? ask(...names) : ANYONE
}
test('the resolver of Smart Log 2.0 and a plan of several lines agree with a single sentence',()=>{
  const names=[...unchanged,...whole].flatMap(([text,name])=>/^[^,:]+ (?:9-12|2h)$/.test(text) && !/ with | and |עבדתי| for /.test(text) ? [[text.replace(/ (?:9-12|2h)$/,''),name] as Say] : [])
  expect(names.length).toBeGreaterThan(50)
  check(names,customer=>resolved({customer}))
  // One line per customer that can be charged; the rows keep their order.
  const single=names.filter(([,name])=>name[0]!=='?')
  for (let i=0;i<single.length;i+=8) {
    const part=single.slice(i,i+8), plan=planReports(part.map(([name],k)=>`${name} ${8+k}:00-${9+k}:00`).join('\n'),today,today,routes)
    const rows=plan && 'rows' in plan ? plan.rows : []
    expect(rows.map(r=>routes.find(x=>x.id===r.routeId)?.customerName ?? r.customerName)).toEqual(part.map(([,name])=>name))
  }
})

test('the resolver keeps customer and task apart, and both readings of a name cut in two',()=>{
  expect(resolved({customer:'רותמית',task:'סליקה'})).toBe('רותמית')
  expect(resolved({customer:'בנק ארזים',task:'ביטוח'})).toBe('בנק ארזים')
  expect(resolved({customer:'רותמית',task:'הנדסה'})).toBe(ask('רותמית','רותמית הנדסה'))
  const pick=(customer:string,task:string)=>routes.find(r=>r.id===routeFor(op({customer,task}),context()).routeId)?.projectName
  expect([pick('Lorvane','Mobile'),pick('Lorvane','Mobile Banking'),pick('תמר','פורטל תורים'),pick('Lorvane','Data load'),pick('Lorvane','design')])
    .toEqual(['Mobile','Mobile Banking','פורטל תורים','Warehouse',undefined])
  expect(routeFor(op({customer:'Bank Orlov'}),context())).toEqual({routeId:'',aliasSource:'Bank Orlov'})
})

test('one sentence with two full names becomes a report for each',async()=>{
  const who=(rows:{routeId:string}[])=>rows.map(r=>routes.find(x=>x.id===r.routeId)?.customerName)
  for (const text of ['בנק אלמוג 9-12 ובנק הזורעים 13-15','בנק אלמוג 9-12, בנק הזורעים 13-15','בנק אלמוג בע"מ 9-12\nבנק הזורעים 13-15 הערה: פגישה עם בנק ארזים']) {
    const plan=planReports(text,today,today,routes)
    expect(who(plan && 'rows' in plan ? plan.rows : []),text).toEqual(['בנק אלמוג','בנק הזורעים'])
  }
  const split=await planV2('60% בנק אלמוג והשאר רותמית',undefined,context())
  expect(who(split && 'rows' in split ? split.rows : [])).toEqual(['בנק אלמוג','רותמית'])
})

test('hints of the local model never glue customer and task into the name of another customer',()=>{
  const clause=(text:string,x:Record<string,string>)=>({customer:'',project:'',task:'',note:'',day:'',until:'',period:'single' as const,
    time:'',start:'',end:'',duration:'',fullDay:false,...x,text})
  const first=(text:string,x:Record<string,string>)=>{
    const plan=planReports(text+'\nבנק הזורעים 14-16',today,today,catalog([...people,['רותמית','דוחות','אפיון']]),{customer:'',project:'',task:'',note:'',
      items:[clause(text,x),clause('בנק הזורעים 14-16',{customer:'בנק הזורעים'})]})
    return plan && 'rows' in plan ? plan.rows[0] : undefined
  }
  // The customer has two tasks and "הנדסה" is none of them: it asks for that customer and keeps the word as the note.
  expect(first('רותמית 9-12 הנדסה',{customer:'רותמית',task:'הנדסה'})).toMatchObject({routeId:'',customerName:'רותמית',comment:'הנדסה'})
  expect(first('רותמית 9-12 אפיון',{customer:'רותמית',task:'אפיון'})?.routeId).toMatch(/אפיון/)
  expect(first('רותמית הנדסה 9-12',{customer:'רותמית הנדסה'})?.routeId).toMatch(/שרטוט/)
})

test('a change of the draft reaches only the customer that was named',async()=>{
  const id=(name:string)=>routes.find(r=>r.customerName===name)!.id
  const rows=['בנק אלמוג','רותמית','Dravon Group'].map((name,i)=>({date:today,from:`${9+3*i}:00`.padStart(5,'0'),to:`${12+3*i}:00`,
    comment:'שוטף',routeId:id(name),defaultHours:false,durationMinutes:180}))
  const left=async(text:string)=>{
    const got=await reviseV2(text,undefined,context(),rows)
    return got && 'rows' in got ? got.rows.map(r=>routes.find(x=>x.id===r.routeId)?.customerName) : got && 'question' in got ? got.question : ''
  }
  // None of these customers has a row, although each shares a word with one that has.
  for (const name of ['בנק הזורעים','רותמית הנדסה','Dravon Insurance']) expect(await left('remove '+name),name).toContain('No draft row matches')
  for (const name of ['בנק אלמוג','אלמוג','הבנק']) expect(await left('תוריד את '+name),name).toEqual(['רותמית','Dravon Group'])
  expect(await left('remove Dravon')).toEqual(['בנק אלמוג','רותמית'])
})

test('1,500 tasks and a long pasted text are read without a wait',()=>{
  const kinds=['בנק','קבוצת','עיריית','שירותי בריאות','Bank'], he=['אל','מור','נוב','רק','תל','גל','דר','פל','זית','כרם']
  const many=catalog(Array.from({length:1500},(_,i):Row=>{
    const c=i>>1, name=`${kinds[c%5]} ${he[c%10]}${he[Math.floor(c/10)%10]}${he[Math.floor(c/100)%10]}`
    return [name,`${['פורטל','דוחות','Data'][i%3]} ${i}`,`${['פיתוח','בדיקות','Support'][i%3]} ${i}`]
  }))
  expect(many).toHaveLength(1500)
  const name=many[700].customerName, took=(work:()=>void)=>{ const start=Date.now(); work(); return Date.now()-start }
  expect(uniq(draft(name+' 9-12',many).choices.map(r=>r.customerName))).toEqual([name])
  // Far above what it takes (a few milliseconds a sentence), so that only a real slowdown fails.
  expect(took(()=>{ for (let i=0;i<20;i++) draft(`${name} 9-12 הערה: פגישה עם ${many[i*40].customerName}`,many) })).toBeLessThan(4000)
  const long=`${name} 9-12 `+'דוח תיקון מסך בנק קבוצת שירותי בריאות פגישה עם הצוות report data, bank group '.repeat(100)
  expect(took(()=>draft(long,many))).toBeLessThan(10000)
})

// ---------- what the tray shows ----------
test('the tray offers only the bank that was typed, every bank for "bank", and saves nothing by itself',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'hrs-smart-match-'))
  const app=await electron.launch({args:['.','--user-data-dir='+dir],env:{...process.env,HRS_E2E:'1',HRS_SPRINT_E2E:'1',E2E_USE_FILE:'1'}})
  try{
    const page=await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const front=async()=>{
      await page.evaluate(()=>window.hrs.setTrayPinned(true))
      await (await app.browserWindow(page)).evaluate(win=>{win.show();win.focus()})
    }
    await front()
    await app.evaluate(({ipcMain},tasks)=>{
      const fixture={writes:0}
      Object.assign(globalThis,{matchFixture:fixture})
      ipcMain.removeHandler('hrs:logWork')
      ipcMain.handle('hrs:logWork',()=>{fixture.writes++;return true})
      ipcMain.removeHandler('hrs:getWorkLogs')
      ipcMain.handle('hrs:getWorkLogs',()=>tasks)
    },people.map(([customerName,projectName,taskName],i)=>({taskId:i+1,customerName,projectName,taskName,isActiveTask:true})))
    await page.reload()
    await front()
    const region=page.getByRole('region',{name:'Smart Log',exact:true}), select=region.locator('.sl-entry select').first()
    const preview=async(text:string)=>{
      await region.getByLabel('Describe work').fill(text)
      await region.getByRole('button',{name:'Preview'}).click()
    }
    // Every other task stays reachable in a group of its own; this is what the text itself offers.
    const offered=()=>select.locator('optgroup[label="Matching the text"] option').allTextContents()
    await page.getByRole('button',{name:'Open Smart Log'}).click()
    await preview('בנק אלמוג 09:00-12:00 הערה: פגישה עם בנק הזורעים')
    await expect(select).not.toHaveValue('')
    expect(await offered()).toHaveLength(1)
    expect((await offered())[0]).toContain('בנק אלמוג')
    await expect(page.getByLabel('Draft comment')).toHaveValue('פגישה עם בנק הזורעים')
    await region.getByLabel('Describe work').fill('בנק 09:00-12:00')
    await region.getByRole('button',{name:'Preview'}).click()
    await expect(select).toHaveValue('')
    expect(await offered()).toHaveLength(3)
    for (const name of ['בנק אלמוג','בנק הזורעים','בנק ארזים']) expect((await offered()).join('\n')).toContain(name)
    expect(await app.evaluate(()=>(globalThis as unknown as {matchFixture:{writes:number}}).matchFixture.writes)).toBe(0)
  }finally{
    await app.close()
    await rm(dir,{recursive:true,force:true})
  }
})
