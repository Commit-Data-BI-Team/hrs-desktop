import type { Route } from './smartLog'

// Whose name was typed. A typed word belongs to the longest name that covers it, and a name typed whole
// outranks one that only shares a word with it. Pure text logic: nothing here picks a task or saves anything.

const FINALS:Record<string,string> = {ך:'כ',ם:'מ',ן:'נ',ף:'פ',ץ:'צ'}
// One spelling, for comparing only: no case, points, gershayim (בע"מ = בעמ) or final letters.
const plain = (s:string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu,'').replace(/[ךםןףץ]/g,c=>FINALS[c])
// Gershayim before the last letter and a geresh between Hebrew letters are part of the word; every other mark ends it.
const WORD = /[\p{L}\p{N}\p{M}]+(?:(?<=[א-ת]\p{M}*)(?:['׳‘’`´](?=[א-ת])|(?:["״“”„]|''|׳׳)(?=[א-ת]\p{M}*(?![\p{L}\p{N}])))[\p{L}\p{N}\p{M}]+)*/gu
const BREAK = /[,;:|\n\u0000]|[.!?]\s/
const set = (s:string) => new Set(s.split(' ').map(plain))

// ---------- common words ----------
// They say what an organisation is, never which one. One idea per group, in every form and both languages.
// KINDS are institutions ("bank X" is not "insurance X"), TRADES lines of business; EVERYDAY words fill any work note as well.
const KINDS = ('bank banks banking בנק בנקים בנקאות|insurance insurances ביטוח ביטוחי ביטוחים|health healthcare בריאות|' +
  'university universities אוניברסיטה אוניברסיטת אוניברסיטאות|college colleges מכללה מכללת מכללות|school schools|' +
  'municipality municipal city עירייה עיריה עיריית עירית עיריות|council councils מועצה מועצת מועצות|hospital hospitals חולים|' +
  'ministry office offices משרד משרדי משרדים|authority authorities רשות רשויות|port ports נמל נמלי|museum museums מוזיאון|' +
  'institute institution institutes מכון מכוני מוסד מוסדות|fund funds קופה קופת קופות|foundation foundations קרן קרנות|' +
  'association associations איגוד איגודים אגודה אגודת עמותה עמותת').split('|')
const TRADES = ('medical medicine רפואה רפואי רפואית רפואיים|industry industries תעשייה תעשיה תעשיות תעשיית|' +
  'holding holdings אחזקה אחזקות החזקות|investment investments השקעה השקעות|capital הון|property properties נכס נכסים נכסי נדל"ן|' +
  'engineering הנדסה הנדסת|consulting ייעוץ יעוץ|trade trading סחר מסחר|logistics לוגיסטיקה|construction בנייה בניה בניין בנין|' +
  'retail קמעונאות|food foods מזון|pharma pharmaceuticals פארמה|energy אנרגיה|transport transportation תחבורה הובלה הובלות|' +
  'travel תיירות נסיעות|israel israeli ישראל ישראלי ישראלית|international global worldwide בינלאומי בינלאומית בינ"ל גלובל|' +
  'regional אזורי אזורית מקומי מקומית|partners שותפים|enterprise enterprises מפעל מפעלי מפעלים|studio studios סטודיו').split('|')
const EVERYDAY = ('service services שירות שירותי שירותים|group groups קבוצה קבוצת קבוצות|company companies חברה חברת חברות|' +
  'system systems מערכת מערכות|technology technologies tech טכנולוגיה טכנולוגיות|software תוכנה תוכנות|solution solutions פתרון פתרונות|' +
  'finance financial פיננסי פיננסים פיננסיים|marketing שיווק|communication communications telecom תקשורת|media מדיה|' +
  'digital דיגיטל דיגיטלי דיגיטלית|data נתונים|information מידע|computers מחשבים מחשוב|development פיתוח|management ניהול|' +
  'store stores shop shops חנות חנויות|security אבטחה|center centre centers מרכז מרכזי מרכזים|network networks רשת רשתות|' +
  'house בית בתי|product products מוצרים מוצרי').split('|')
const IDEAS = new Map([...KINDS,...TRADES,...EVERYDAY].flatMap((line,i)=>line.split(' ').map(w=>[plain(w),i] as const)))
const [HEALTH,HOSPITAL,FUND] = ['בריאות','חולים','קופת'].map(w => IDEAS.get(plain(w)))
const isKind = (idea:number|undefined) => idea !== undefined && idea < KINDS.length
const LEGAL = set('בע"מ בע ltd limited inc incorporated llc llp plc corp corporation gmbh srl pte pty')
const ENDING = set('co ag sa ab as bv nv oy kg lp ושות שות ע"ר חל"צ')
export const LINK = set('and of the a an for with in at on by to de la le של את על עם או')
const JOIN = set('and of the של')
const MUTE = set('task project hours עבור לקוח עבודה פרויקט משימה שעות')

// Filler and bookkeeping words, then everyday work words: neither is ever a nickname.
export const FILLER = 'a an the for on at in to of with and worked working work did done customer client meeting call task project ' +
  'today yesterday tomorrow hour hours hr hrs h half min mins minute minutes m note notes comment ' +
  'עבדתי עבדנו עבודה על עבור בשביל אצל עם של את מול לקוח הלקוח פגישה שיחה משימה פרויקט ' +
  'היום אתמול מחר שעה שעתיים שעות חצי רבע דקה דקות הערה הערות'
export const STATUS = 'fix fixed fixes fixing bug bugs bugfix login deploy deployed review reviewed update updated test tests testing ' +
  'qa debug debugging support maintenance ongoing routine misc ' +
  'שוטף שוטפת שוטפים שוטפות כללי כללית שונות תמיכה תחזוקה תיקון תיקונים תיקנתי באג באגים בדיקה בדיקות ' +
  'הכנה הכנת עדכון עדכונים ישיבה ישיבות'
const QUIET = set(FILLER)
const WORK = set(FILLER+' '+STATUS+' i we my me new more until from till standup onboarding log report reports add please meetings calls sync design planning ' +
  'training migration integration analysis research documentation docs demo setup installation release sprint email emails workshop ' +
  'presentation screen screens form forms page pages table file files export import code server servers backup settings permissions alerts ' +
  'dashboard portal website site app api sql query queries process feature features ticket tickets issue issues error errors performance ' +
  'upgrade weekly daily monthly quarterly team cleanup environment kickoff handover refactor refactoring monitoring build cloud pipeline ' +
  'status estimate proposal architecture requirements spec specs rollout production staging config user users access model models script ' +
  'scripts job jobs chart charts graph metrics kpi budget sales inventory invoices orders warehouse etl bi roadmap backlog audit ' +
  'המשך פיתוח הרצאה קורס כנס ראיון ראיונות אני אנחנו תדווח תרשום תוסיף דווח רשום הוסף בבקשה גם עד מ כל יום פגישת פגישות שיחות שיחת ישיבת אפיון דוח דוחות עיצוב תכנון הדרכה ניתוח ' +
  'סנכרון מצגת הטמעה התקנה מייל מיילים סיכום מסמך מסמכים סקירה גרסה שדרוג חדש חדשה עזרה טיפול קריאה קריאות תקלה תקלות מסך מסכים טופס ' +
  'טפסים טבלה טבלאות קובץ קבצים ייצוא יצוא ייבוא יבוא קוד שרת שרתים גיבוי הגדרה הגדרות הרשאות התראות דשבורד פורטל אתר ממשק ממשקים ' +
  'אפליקציה תהליך תהליכים שגיאה שגיאות ביצועים השקה העברה העברת הסבה הסבת שבועי שבועית חודשי חודשית יומי יומית רבעוני רבעונית צוות ' +
  'הקמה הקמת סביבה סביבת בנייה בניית כתיבה כתיבת ביצוע מעקב ליווי הצגה הצגת טעינה טעינת שליפה שליפת חיבור הרצה הרצת בירור תיאום ' +
  'הכשרה חפיפה תשתית תשתיות מודל מודלים ענן דאטה כרטיס כרטיסים סטטוס איפיון דרישות הצעה הצעת מחיר תוכנית תכנית ארכיטקטורה פרודקשן ' +
  'מעבר המרה המרת מיפוי שאילתה שאילתות סקריפט סקריפטים גרף גרפים מדד מדדים תקציב מכירות מלאי כספים לקוחות ספקים עובדים חשבוניות ' +
  'הזמנות משתמש משתמשים שיפור שיפורים ניקוי טיוב עיבוד חישוב חישובים בעיה בעיות פתיחה פתיחת סגירה סגירת גישה')
// Migration, deployment, מיגרציה, אינטגרציה: such endings are work as well.
const WORKLIKE = /(?:tions?|ments?|ציה|ציות|ציית)$/

// ---------- the typed words ----------
// cut: a comma, a line or a removed time stands before the word, so it was not typed beside the word ahead of it.
// and: joined to it by & or +. big: typed with a capital. key: the letters of a Jira key, which are nobody's name.
export type Word = {w:string; at:number; end:number; cut:boolean; and:boolean; big:boolean; key:boolean}
function read(text:string):Word[] {
  let end = 0, size = 0
  return [...text.matchAll(WORD)].map(m=>{
    const between = text.slice(end,m.index), at = m.index ?? 0, initial = size === 1 && /^\.\s*$/.test(between)
    end = at+m[0].length
    size = m[0].length
    return {w:plain(m[0]),at,end,cut:!initial && BREAK.test(between),and:/[&+/]/.test(between),big:/^\p{Lu}/u.test(m[0]),key:/^-\d/.test(text.slice(end,end+2))}
  }).filter(x=>x.w)
}
// The time reader closes the gap that "9-12" leaves, so the words are laid over the sentence as it was typed.
export function typedWords(text:string,source=text):Word[] {
  const out = read(text)
  if (source === text) return out
  const all = read(source)
  let k = 0
  for (const x of out) {
    let j = k
    while (j < all.length && all[j].w !== x.w) j++
    x.cut ||= j !== k || !all[j] || all[j].cut
    if (j < all.length) k = j+1
  }
  return out
}
export const labelWords = (label:string) => read(label).map(x=>x.w)

// A typed word can carry Hebrew prefixes. 3 = as written, 2 = after one letter, 1 = after several letters or כ.
// Two letters are too few for several prefixes ("ולגל"), unless they are not Hebrew ("ולJ4").
const STACK = /^ו?(?:לכש|כש|מש|ש)?[בכלמ]?ה?$/
function forms(w:string):[string,number][] {
  const out:[string,number][] = [[w,3]]
  for (let n = 1; n <= 4 && w.length-n >= 2 && /[ובלמהשכ]/.test(w[n-1]); n++) {
    const rest = w.slice(n)
    if (n === 1 && w[0] !== 'כ') out.push([rest,2])
    else if ((rest.length > 2 || /^[^א-ת]/.test(rest)) && STACK.test(w.slice(0,n))) out.push([rest,1])
  }
  return out
}
// The common word inside a typed one ("לבנק" -> בנק), or nothing.
const commonIn = (w:string|undefined) => w ? forms(w).map(([f])=>f).find(f=>IDEAS.has(f)) : undefined

// Every reading of every typed word, and of neighbours written as one word. Commas and times split a sentence into parts;
// what stands ahead names the customer before what follows does.
type Hit = {i:number; tier:number}
export type Typed = {list:Word[]; part:number[]; one:Map<string,Hit[]>; many:Map<string,{i:number; n:number}[]>}
const MIN_JOINED = 5
export function index(list:Word[]):Typed {
  const one = new Map<string,Hit[]>(), many = new Map<string,{i:number; n:number}[]>()
  const put = <T,>(box:Map<string,T[]>,key:string,hit:T) => { const row = box.get(key); if (row) row.push(hit); else box.set(key,[hit]) }
  list.forEach((x,i)=>{
    if (!x.w) return
    for (const [form,tier] of forms(x.w)) {
      put(one,form,{i,tier})
      const idea = IDEAS.get(form)
      if (idea !== undefined) put(one,'#'+idea,{i,tier:1})
    }
    let run = x.w
    for (let n = 2; n <= 4 && list[i+n-1]?.w && !list[i+n-1].cut; n++) {
      run += list[i+n-1].w
      if (run.length >= MIN_JOINED) for (const [form] of forms(run)) put(many,form,{i,n})
    }
  })
  let part = 0
  return {list,part:list.map((x,i)=>i && x.cut ? ++part : part),one,many}
}

// ---------- the known names ----------
// cut: the name itself has a comma or a full stop there ("St. Dunmore"), so a typed one does not end it.
type Part = {w:string; idea?:number; role:'name'|'common'|'legal'|'link'|'mute'; cut?:boolean}
// The spellings that stand for a word of a name: as is, without its article (הזורעים is also typed as זורעים or לזורעים), and
// the same common word in another form or language.
const keysOf = ({w,idea,role}:Part) => ([[w,3],...(w[0] === 'ה' && w.length > (role === 'common' ? 3 : 4) ? [[w.slice(1),1]] : []),...(role === 'common' ? [['#'+idea,1]] : [])] as [string,number][])
// all = every word a whole name needs; core = the words that say who it is; joined = the same without spaces.
type Label = {parts:Part[]; keys:[string,number][][]; all:number[]; core:number[]; named:boolean; joined:[string,number][]; field?:boolean}
function shape(parts:Part[]):Label {
  const pick = (...no:Part['role'][]) => parts.flatMap((p,k)=>no.includes(p.role) ? [] : [k])
  const [strict,loose] = [pick('legal','link'),pick()], all = strict.length ? strict : loose
  const own = parts.flatMap((p,k)=>p.role === 'name' && p.w.length > 1 ? [k] : []), named = own.length > 0
  const glue = (ks:number[]) => ks.map(k=>parts[k].w).join('')
  const joined = ([[glue(all),3],[named && own.length < all.length ? glue(own) : '',2]] as [string,number][]).filter(([s])=>s.length >= MIN_JOINED)
  return {parts,keys:parts.map(keysOf),all,core:named ? own : all,named,joined}
}
const names = new Map<string,Label>(), fields = new Map<string,Label>()
const kept = (box:Map<string,Label>,key:string,make:()=>Label) => {
  const old = box.get(key)
  if (old) return old
  if (box.size > 20000) box.clear()
  const made = make()
  box.set(key,made)
  return made
}
const ideaOf = (w:string) => IDEAS.get(w) ?? (w.length > 3 && /^[הלבו]/.test(w) ? IDEAS.get(w.slice(1)) : undefined)
const nameLabel = (text:string) => kept(names,text,()=>{
  const typed = read(text), ws = typed.map(x=>x.w)
  let tail = ws.length
  while (tail > 1 && (LEGAL.has(ws[tail-1]) || ENDING.has(ws[tail-1]))) tail--
  return shape(ws.map((w,k):Part=>{
    const idea = ideaOf(w)
    return {w,idea,cut:typed[k].cut,role:k && (k >= tail || LEGAL.has(w)) ? 'legal' : LINK.has(w) ? 'link' : MUTE.has(w) ? 'mute' : idea === undefined ? 'name' : 'common'}
  }))
})
// In a project or a task every word counts the same. Words of its own customer's name are no evidence for it.
const NOBODY = new Set<string>()
function fieldLabel(text:string,own:Set<string>):Label {
  const base = kept(fields,text,()=>({...shape(labelWords(text).map((w):Part=>({w,role:MUTE.has(w) || LINK.has(w) ? 'link' : 'name'}))),field:true}))
  const mine = (w:string) => own.has(w) || (w.length > 2 && /^[ובלמהש]/.test(w) && own.has(w.slice(1)))
  if (!own.size || !base.parts.some(p=>mine(p.w))) return base
  const left = base.parts.map((p):Part=>mine(p.w) ? {w:p.w,role:'link'} : p)
  return left.every((p,k)=>p.role === 'link' && mine(base.parts[k].w)) ? {...base,parts:[]} : {...shape(left),field:true}
}

// ---------- where a name stands in the sentence ----------
// level 3 = the whole name, 2 = the name without its common words (or a nickname), 1 = part of it, 0 = common words only.
// tier 3 = written as is, 2 = behind one prefix letter, 1 = another spelling, order or language; head = tier of its first word, at `from`.
// full: typed with every one of its words.
export type Mention = {who:string; at:number[]; from:number; level:number; tier:number; head:number; kinds:number[]; full?:boolean; nick?:boolean}
// own: the word as the name has it, prefixes aside. loose: only the same common word in another form or language.
type Step = {i:number; part:number; tier:number; own:boolean; loose:boolean}
const NOWHERE:Mention[] = []
function spots(who:string,label:Label,t:Typed):Mention[] {
  const joined = label.joined.some(([s])=>t.many.has(s) || t.one.has(s))
  if (!joined && !label.keys.some(ks=>ks.some(([key])=>t.one.has(key)))) return NOWHERE
  const {parts,all,core,named,field} = label, seen = new Map<number,Step[]>()
  let out:Mention[] = []
  label.keys.forEach((ks,part)=>{
    for (const [key,max] of ks) for (const h of t.one.get(key) ?? []) {
      const row = seen.get(h.i), step = {i:h.i,part,tier:Math.min(h.tier,max),own:key === parts[part].w,loose:key[0] === '#'}
      if (row) row.push(step); else seen.set(h.i,[step])
    }
  })
  let run:Step[] = []
  const has = (k:number) => run.some(r=>r.part === k)
  const levelOf = (full:boolean,ordered:boolean) => {
    // One short word of a longer name says nothing; a name made of common words needs all of them, and one that is a
    // single common word needs it as written: "במרכז" is hardly the customer "המרכז".
    const strong = named && core.some(k=>has(k) && parts[k].w.length > 2)
    const enough = field ? strong && ordered : strong || (!named && all.every(k=>parts[k].role === 'common'))
    if (all.every(has) && (full || enough) && (named || all.length > 1 || run.some(r=>r.own))) return 3
    if (strong) return !field && core.every(has) ? 2 : 1
    return run.some(r=>!r.loose && parts[r.part].role === 'common' && parts[r.part].w.length > 2) ? 0 : -1
  }
  const isName = (r:Step) => parts[r.part].role === 'name', isLink = (r?:Step) => !!r && parts[r.part].role === 'link'
  const inOrder = () => run.every((r,n)=>!n || r.part > run[n-1].part)
  const close = () => {
    // A link word on the wrong side of the name belongs to the sentence ("הגל על הדוח" is not "על הגל").
    if (!inOrder()) { while (isLink(run[run.length-1])) run.pop(); while (isLink(run[0])) run.shift() }
    // A common word that follows the name out of order, or in another form or language, is part of it only when nothing is
    // typed after it: "ארזים ביטוח 9-12", but "ארזים ביטוח מנהלים" and "Dravon קבוצת מיקוד" open the note.
    for (let r = run[run.length-1]; run.some(isName) && parts[r.part].role === 'common' && (r.loose || r.part < run[run.length-2].part); r = run[run.length-1]) {
      const next = t.list[run[run.length-1].i+1]
      if (!next || next.cut) break
      run.pop()
    }
    if (!run.length) return
    const ordered = inOrder(), full = ordered && parts.every((p,k)=>p.role === 'legal' || has(k))
    const level = levelOf(full,ordered), solid = run.filter(r=>parts[r.part].role !== 'link')
    if (level >= 0) out.push({who,at:(solid.length && !full ? solid : run).map(r=>r.i),from:run[0].i,level,full,tier:ordered ? Math.min(...run.map(r=>r.tier)) : 1,
      head:run[0].tier,kinds:run.flatMap(r=>isKind(parts[r.part].idea) ? [parts[r.part].idea as number] : [])})
    run = []
  }
  for (const i of [...seen.keys()].sort((a,b)=>a-b)) {
    const steps = (seen.get(i) as Step[]).sort((a,b)=>b.tier-a.tier), before = run[run.length-1]?.i
    // "Fenric and Dunmore" is "Fenric & Dunmore", "Bank of Dravon" is "Bank Dravon".
    const next = before === i-1 || (before === i-2 && JOIN.has(t.list[i-1].w) && !t.list[i-1].cut)
    if (!next || (t.list[i].cut && !steps.some(s=>parts[s.part].cut))) close()
    let step = steps.find(s=>!run.some(r=>r.part === s.part))
    if (!step) {
      // The same word again: the name may have begun after its first one ("עבדתי על על הגל").
      step = steps[0]
      const rest = run.slice(run.findIndex(r=>r.part === step!.part)+1)
      close()
      run = rest
    }
    run.push(step)
  }
  close()
  if (out.length > 1) out = out.filter((m,k)=>![out[k-1],out[k+1]].some(n=>n?.at.some(i=>m.at.includes(i)) && (n.level > m.level || (n.level === m.level && n.tier > m.tier))))
  // The same name typed with a space or a hyphen where it has none, or without one where it has.
  if (joined) for (const [text,level] of label.joined) for (const {i,n} of [...(parts.length > 1 ? t.one.get(text) ?? [] : []).map(h=>({i:h.i,n:1})),...(t.many.get(text) ?? [])]) {
    const at = Array.from({length:n},(_,k)=>i+k)
    if (!out.some(m=>m.level >= level && at.every(k=>m.at.includes(k)))) out.push({who,at,from:i,level,tier:1,head:1,kinds:[]})
  }
  return out
}
export const fieldSpots = (text:string,t:Typed,own=NOBODY) => {
  const label = fieldLabel(text,own)
  return label.parts.length ? spots(text,label,t) : NOWHERE
}

// A learned nickname counts only typed whole, as one phrase; a prefix may stand on its first word when that has 3 letters or more,
// also in place of its article (הכחולים, לכחולים). Its legal ending may be left out.
function nickSpots(who:string,alias:string,t:Typed,end:number):Mention[] {
  const parts = labelWords(alias), out:Mention[] = []
  const find = (ws:string[],max:number) => {
    const bare = ws[0][0] === 'ה' && ws[0].length > 4 ? (t.one.get(ws[0].slice(1)) ?? []).filter(h=>h.tier < 3 && /[בכל]/.test(t.list[h.i].w[0])) : []
    for (const {i,tier} of [...(t.one.get(ws[0]) ?? []),...bare.map(h=>({i:h.i,tier:1}))]) {
      if (i+ws.length > end || (tier < 3 && ws[0].length < 3)) continue
      if (ws.every((p,k)=>!k || (t.list[i+k].w === p && !t.list[i+k].cut)))
        out.push({who,at:ws.map((_,k)=>i+k),from:i,level:2,tier:Math.min(tier,max),head:tier,kinds:[],full:true,nick:true})
    }
  }
  if (!parts.length) return out
  find(parts,3)
  let n = parts.length
  while (n > 1 && LEGAL.has(parts[n-1])) n--
  if (!out.length && n < parts.length) find(parts.slice(0,n),1)
  return out
}
// Where a typed legal ending ("אלמוג בע"מ") closes the name that ends at word i.
export const legalEnd = (list:Word[],i:number) => {
  let z = i
  while (list[z+1] && !list[z+1].cut && LEGAL.has(list[z+1].w)) z++
  return z
}

// ---------- who wins ----------
const last = (m:Mention) => m.at[m.at.length-1]
const within = (m:Mention,n:{at:number[]}) => m.at.every(i=>n.at.includes(i))
// "Acme and Nova", "Acme + Nova", "אלמוג ורותמית": a second name in a list, not a word of the note.
const listed = (m:Mention,{list}:Typed) => {
  const x = list[m.from], before = list[m.from-1]?.w
  return x.and || before === 'and' || before === 'ו' || before === 'וגמ' || (m.head < 3 && x.w[0] === 'ו')
}
// "with X" marks a participant, not the customer of the report.
export const led = (m:Mention,{list}:Typed) => ['עמ','with'].includes(list[m.from-1]?.w)
const alone = (m:Mention,{list,part}:Typed) => list.every((x,i)=>part[i] !== part[m.from] || m.at.includes(i) || LINK.has(x.w) || QUIET.has(x.w))
// Hundreds of customers can share one word, so a mention meets the distinct readings of the others, not every customer:
// those that share its first word, or all of them.
function rivals(all:Mention[]) {
  type Row = {n:Mention; who:Set<string>}
  const box = new Map<string,Row>(), byWord = new Map<number,Row[]>()
  for (const n of all) {
    const key = `${n.from} ${n.at} ${n.level} ${n.tier}`, old = box.get(key)
    if (old) { old.who.add(n.who); continue }
    const row = {n,who:new Set([n.who])}
    box.set(key,row)
    for (const i of n.at) { const rows = byWord.get(i); if (rows) rows.push(row); else byWord.set(i,[row]) }
  }
  const rows = [...box.values()].filter(({n})=>n.level > 0)
  const some = (list:Row[],m:Mention,wins:(n:Mention)=>boolean) => list.some(({n,who})=>(who.size > 1 || !who.has(m.who)) && wins(n))
  return {here:(m:Mention,wins:(n:Mention)=>boolean) => some(byWord.get(m.at[0]) ?? [],m,wins),anywhere:(m:Mention,wins:(n:Mention)=>boolean) => some(rows,m,wins)}
}
export function contest(all:Mention[],t:Typed):Mention[] {
  // Words covered by a longer name belong to it; on the same words the whole name wins, then the exact spelling of a whole name.
  // The article is no other spelling, unless a name was typed in full: "הגל" may be "גל" as well as "על הגל".
  const {here} = rivals(all), left = all.filter(m=>!here(m,n=>within(m,n) && (n.at.length > m.at.length
    ? n.level > 1 || (m.level < 2 && n.level >= m.level)
    : (n.level > 1 && n.tier > m.tier && (n.full || t.list[m.from].w[0] !== 'ה')) || (n.tier === m.tier && n.level > m.level))))
  const {anywhere} = rivals(left)
  return left.filter(m=>{
    if (m.level > 1) return true
    const later = (n:Mention) => t.part[n.from] > t.part[m.from]
    // A common word never competes with a name, unless an institution stands alone where the customer goes ("בנק 9-12 …").
    if (!m.level) {
      const first = m.kinds.length > 0 && alone(m,t)
      return !anywhere(m,n=>!(first && later(n)))
    }
    // Part of a name after a whole one is the note. Ahead of it, a part gives way only to two words or more typed with it.
    return listed(m,t) || !anywhere(m,n=>n.level > 1 && !within(n,m) && (m.from > last(n) || (n.at.length > 1 && !later(n))))
  })
}

// A word that is neither known here nor everyday language: the sentence may name somebody new.
export function unknownWord(x:Word|undefined,routes:Route[]) {
  if (!x || x.key || !/^\p{L}{2,}$/u.test(x.w)) return false
  const all = forms(x.w).map(([f])=>f)
  return !WORKLIKE.test(x.w) && !all.some(f=>IDEAS.has(f) || LINK.has(f) || MUTE.has(f) || LEGAL.has(f) || WORK.has(f)) &&
    !routes.some(r=>[r.projectName,r.name].some(s=>nameLabel(s).parts.some(p=>all.includes(p.w))))
}
// Everyday work language (דוח, מצגת, daily) names nobody.
export const workWord = (word:string) => labelWords(word).every(w => WORKLIKE.test(w) || forms(w).some(([f]) => WORK.has(f)))
// "בנק ירקרק", "ירקרק ביטוח", "Orlov Bank": a common word beside a word nobody here knows is somebody else's name.
// In Hebrew an institution comes first: "קבוצת", "שירותי" always take the next word, "עיריית" takes an unknown one, "הבנק" and
// "עירייה" stand by themselves, and two unknown words after "בנק" are a note.
// In English it comes last, or first with "of" or a capital (Bank Orlov, but bank cleanup).
const HEAD = set('קבוצת חברת רשת מרכז בית מפעלי שירותי'), TAIL = set('ביטוח בריאות')
function strange(m:Mention,{list}:Typed,stray:(i:number)=>boolean) {
  const a = m.from, z = last(m), of = list[z+1]?.w === 'of' && !list[z+1].cut, n = of ? z+2 : z+1
  const first = commonIn(list[a].w) ?? '', end = commonIn(list[z].w) ?? '', latin = /^[a-z]/.test(end)
  const bound = !latin && /(?:[^ו]ת|י)$/.test(end), next = list[n] && !list[n].cut ? list[n] : undefined
  const opens = of || (latin ? m.kinds.length > 0 && !!next?.big : (m.kinds.length > 0 || HEAD.has(end)) && !/ה$/.test(end) && !/ה$/.test(list[z].w.slice(0,-end.length)))
  if (opens && next && (bound && HEAD.has(end) ? !LINK.has(next.w) : stray(n) && (bound || !list[n+1] || list[n+1].cut || !stray(n+1)))) return true
  return a > 0 && !list[a].cut && (latin ? /^[a-z]/.test(list[a-1].w) : !isKind(IDEAS.get(first)) || TAIL.has(first)) && stray(a-1)
}
// One everyday word inside a longer note ("פיתוח מערכות") hardly names a customer. It does where a customer goes: at the start,
// alone in its part of the sentence, or after "for" ("תיקון למערכות").
const TO = set('for at עבור אצל לקוח customer client')
const vague = (m:Mention,t:Typed) => m.at.length === 1 && (IDEAS.get(commonIn(t.list[m.from].w) ?? '') ?? 0) >= KINDS.length+TRADES.length &&
  !(m.head === 2 && t.list[m.from].w[0] === 'ל') && !TO.has(t.list[m.from-1]?.w) &&
  !t.list.slice(0,m.from).every(x=>LINK.has(x.w) || QUIET.has(x.w)) && !alone(m,t)

export type Named = {
  names:Set<string>    // customers the words name; several = the user has to choose
  whole:boolean        // every one of them by its whole name, so projects and tasks of others are no evidence
  hunch:string         // the words name nobody, but share a common word with this one customer
  spots:Mention[]
}
const NONE:Named = {names:new Set(),whole:false,hunch:'',spots:[]}

export function namedCustomers(t:Typed,routes:Route[],nickEnd:number):Named {
  const people = new Map<string,{alias:string; nicks:string[]}>()
  for (const r of routes) {
    const p = people.get(r.customerName)
    if (!p) people.set(r.customerName,{alias:r.alias,nicks:r.learnedAliases ?? []})
    else if (r.learnedAliases && r.learnedAliases !== p.nicks) p.nicks = [...new Set([...p.nicks,...r.learnedAliases])]
  }
  const all:Mention[] = []
  for (const [who,{alias,nicks}] of people) {
    all.push(...spots(who,nameLabel(who),t))
    if (alias && alias !== who) all.push(...spots(who,nameLabel(alias),t))
    for (const a of nicks) all.push(...nickSpots(who,a,t,nickEnd))
  }
  if (!all.length) return NONE
  const near = new Set(all.map(m=>m.who)), {list} = t
  // "ביטוח אלמוג" is not "בנק אלמוג": another kind of institution typed with the name means another customer.
  const kindsOf = (who:string) => [who,people.get(who)?.alias ?? ''].flatMap(s=>nameLabel(s).parts.flatMap(p=>isKind(p.idea) ? [p.idea as number] : []))
  const ideaAt = (i:number) => IDEAS.get(commonIn(list[i]?.w) ?? '')
  // "קופת חולים" is a health fund, not a hospital.
  const kindAt = (i:number) => { const idea = ideaAt(i) === HOSPITAL && ideaAt(i-1) === FUND ? HEALTH : ideaAt(i); return isKind(idea) ? idea : undefined }
  const odd = (m:Mention) => {
    if (m.nick || !m.level || m.kinds.length) return false
    const a = m.from, z = last(m), before = list[a].cut ? -1 : list[a-1]?.w === 'of' ? a-2 : a-1
    const after = /^[a-z]/.test(list[z].w) && list[z+1] && !list[z+1].cut && (!list[z+2] || list[z+2].cut) ? z+1 : -1
    const sides = [before,after].filter(i=>kindAt(i) !== undefined), own = kindsOf(m.who)
    return sides.length > 0 && !sides.some(i=>own.includes(kindAt(i) as number)) &&
      (own.length > 0 || (m.level === 1 && all.some(n=>n.who !== m.who && sides.some(i=>n.at.includes(i)))))
  }
  // A project or task typed whole explains the words inside it, when its own customer is named too or they are only common words.
  const titles = new Map<string,Mention>()
  for (const r of routes) for (const text of [r.projectName,r.name]) {
    const {parts} = fieldLabel(text,NOBODY)
    if (parts.length < 2 || !parts.every(p=>t.one.has(p.w))) continue
    const m = fieldSpots(text,t).find(x=>x.level === 3 && x.at.length > 1)
    if (m) titles.set(r.customerName+'\u0000'+text,{...m,who:r.customerName})
  }
  const covers = [...titles.values()], over = (m:Mention) => covers.filter(c=>c.who !== m.who && c.at.length > m.at.length && within(m,c))
  const left = contest(titles.size ? all.filter(m=>!over(m).some(c=>!m.level || all.some(n=>n.who === c.who && n.level > 0))) : all,t)
  if (!left.length) return NONE
  const who = [...new Set(left.map(m=>m.who))], common = left.every(m=>!m.level)
  // A name nobody here has: ask among all that share a word with it. When a single customer does, that is only a hunch.
  const met = new Map<number,boolean>(), stray = (i:number) => met.get(i) ?? (met.set(i,unknownWord(list[i],routes)),met.get(i)!)
  const foreign = left.every(odd) || (common && left.every(m=>strange(m,t,stray)))
  if (foreign && near.size > 1) return {...NONE,names:near}
  if (who.length === 1 && (foreign || (common && left.every(m=>m.tier < 2 || vague(m,t))))) return {...NONE,hunch:who[0]}
  return {names:new Set(who),spots:left,hunch:'',whole:who.every(n=>left.some(m=>m.who === n && m.level > 1 && !over(m).length))}
}
