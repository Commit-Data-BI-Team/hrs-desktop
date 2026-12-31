import { clock as hours } from './clock'
import { detectReportIntent, moreOrLess, pauses, plainer, previewEdit } from './reportEditDraft'
import type { DraftHints, SmartOp } from './smartLogContract'
import { customerRoutes, namesCustomer, type Route } from './smartLog'
import { cutNote, DEFAULT_WORK_NOTE, plainText, workComment } from './smartNote'
import { onlyName } from './smartDayLists'
import { datedLine, scan, type PlanRow } from './smartPlan'
import { parseSmartTime } from './smartTime'
import { datesFor, excludeDates } from './smartV2Dates'
import { durationOf, enWords } from './smartV2Math'
import { routeFor } from './smartV2Resolve'
import type { VContext, VDay, VResult } from './smartV2Types'

// Conversational changes to a LOCAL draft only: nothing here saves, posts or
// reads live reports. A request applies completely or returns a question.
// Untouched rows keep their object identity; changed rows are new objects.
/** answer = what is added to the request when the choice is picked. */
type Choice = {label:string;answer:string}
type Amt = {min?:number;pct?:number;rest?:boolean;full?:boolean}
type Dest = {name:string;rows:PlanRow[];seed:PlanRow}
class Ask extends Error {
  choices:Choice[]
  constructor(question:string,choices:Choice[] = []) {
    super(question)
    this.choices = choices
  }
}

const BY_AMOUNT = 'Move time by amount, for example "move 1 hour from A to B".'
const ONE_MOVE = 'Move time between two customers at a time, for example "move 1 hour from A to B".'
const NOT_ALL = 'A report is removed as a whole, and none has exactly these hours. To take a part off, say which hours stay, for example "Acme 9-12".'
const WHICH_ONE = 'More than one report matches. Say the hours of the one that goes, for example "remove Acme 9-12". For all of them, say "remove Acme".'
const WHICH_ROW = 'More than one report matches. Name its day, for example "Acme on Monday", or open it in the list and change it there.'
const WHICH_WAY = 'Earlier or later? Say for example "Acme 1 hour later" or "Acme 1 hour earlier". For another length, say "Acme 1 hour".'
const MORE_OR_LESS = 'Is that the new length, or time to add or take off? Say for example "Acme 3 hours", "Acme 30 minutes more" or "Acme 30 minutes less".'
const ONE_CHANGE = 'Change one customer at a time, for example "Acme 1 hour".'
const ONE_GONE = 'Remove one customer at a time, for example "remove Acme".'
const WHOLE_TIME = 'Say the hours as they should be, for example "Acme 9-12". For one more report, say "add 13-14 to Acme".'
const STAYS = 'Say what changes, not what stays, for example "Wednesday 9-12" or "Acme 1 hour".'
const NEW_ROW = 'Which customer is the new row for?'
const GUIDE = 'Say what to change in the draft: a day or customer, then the new hours or note, a row to remove, or time to move.'
const WHICH_DAYS = 'Say it again with the days themselves, for example "Acme 9-12 Tuesday to Thursday".'
export const WHOSE_NOTE = 'Whose comment is that? Name the customer or the day of a report here, for example "add to the comment of Acme: with Dana".'
// These ask for a whole new sentence. Read behind the first one, the answer would fail or do harm: "remove Acme 10-11 Acme 9-10" removes the report.
const ANEW = [MORE_OR_LESS,NOT_ALL,WHICH_ONE,WHICH_ROW,WHICH_DAYS,ONE_MOVE,ONE_CHANGE,ONE_GONE,WHOLE_TIME,STAYS,WHOSE_NOTE]
export const asksAnew = (question:string) => ANEW.includes(question)
/** The same, but not when only the days are missing: a report that is added can name them. */
export const asksMore = (question:string) => question !== WHICH_DAYS && asksAnew(question)
/** The sentence that an answer goes on with. One without a day, a time or a customer has nothing to keep. */
export function goesOn(typed:string,question:string,today:string,routes:Route[]) {
  const t = parseSmartTime(typed,today)
  // The answer names the customer of a new row. "Also 13-15 Acme" can be the new hours of Acme.
  if (question === NEW_ROW) return typed.replace(new RegExp(String.raw`^(\s*(?:${DAYP.source})?[\s,:]*)(?:${MORE_OF})[\s,:]+`,'iu'),'$1add ')
  return asksAnew(question) || (question === GUIDE && typed.search(DAYP) < 0 && !t.from && !t.to && !t.durationMinutes && !namesCustomer(typed,routes)) ? '' : typed
}
const ENW = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday']
const HEW = ['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת']
const NAME = ENW.map(n=>n[0].toUpperCase()+n.slice(1))
const B = String.raw`(?<![\p{L}\p{N}])`, E = String.raw`(?![\p{L}\p{N}])`
const word = (src:string) => new RegExp(B+'(?:'+src+')'+E,'iu')
const ONLY = word(String.raw`only|just|solely|רק|בלבד|אך\s+ורק`)
const EACH = word(String.raw`(?:each|every|per|a)\s+day|daily|[בל]?כל\s+יום|ביום(?!\s+(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|ששי|[א-ו]['׳]))|ליום|יומי`)
const TOTAL = word(String.raw`in\s+total|total|altogether|overall|combined|ב?סך\s+הכו?ל|ב?סה["״]?כ|ביחד`)
const REST = word(String.raw`(?:the\s+)?(?:rest|remaining|remainder|everything)|all|היתר|השאר|שאר|יתרת?|הכו?ל`)
const ALL_DAY = /\ball\s+day\b/iu
const QUAL = word(String.raw`next|last|הבאה?|הקוד(?:ם|מת)|שעברה?`)
const FILL = word(String.raw`the|all|them|days|everything|everyone|הימים|השורות|לכולם|ה?כו?ל|כולם|כולן|of|for|on|rows?|reports?|entr(?:y|ies)|hours?|set|make|change|update|to|finished|ended|started|את|של|כל|עבור|שורות|שורה|דיווחים|דיווח|שעות|תשנה|תעדכן|לשנות|סיימתי|התחלתי`)
const PCT = /\d+(?:\.\d+)?\s*(?:%|percent|אחוז(?:ים)?)/iu
const NOTE = /(?:^|\s)(?:[ובל]?ה?הערה|comment|note)(?=[\s:=])[\s:=]*/iu
const CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const HEDAY = `(?:${HEW.slice(0,6).join('|')}|ששי|[א-ו]['׳])`
export const DAYP = new RegExp(B+String.raw`(?:(?:(?:on|every|each|all|next|last)\s+)*(?:${ENW.join('|')})s?|ו?(?:ב?כל\s+)?[בל]?(?:ימי|יום)\s+${HEDAY}(?:\s+(?:הבא|הקודם|שעבר))?|ו?[בל]?שבת(?:ות)?|(?:on\s+|ו?ב[-־]?)?(?:\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}(?:/\d{2,4})?|\d{2}\.\d{2}\.\d{4})|today|yesterday|tomorrow|ו?[בל]?(?:אתמול|מחרתיים|מחר|שלשום)|(?<!כל\s)ו?ל?היום)`+E,'giu')
const SEP = /[,;\n]+|\s+(?=(?:and\s+then|then|and\s+also|ואז|וגם|ואחר\s+כך)\s)/iu
const LEADIN = /^(?:(?:actually|sorry|oops|correction|please|and|also|but|בעצם|סליחה|טעיתי|בבקשה|אבל|וגם|גם)(?![\p{L}])[\s,:-]*)+/iu
// "can you add …", "אפשר להוסיף …"
export const ASKED = /^(?:(?:(?:can|could|would)\s+you|i\s+(?:need|want|have|forgot)\s+to|אפשר|(?:אני\s+)?(?:רוצה|צרי(?:ך|כה)|שכחתי(?=\s+[לת]\p{L}{2})))\s+(?=\S))+/iu
// "also Orchid 13-15", "log Orchid 13-15", "אחר כך נויה 13-15": a new row when the draft has no such customer.
const AGAIN = /^(?:(?:and|also|then|after\s+that|log|insert|put|new\s+(?:row|report)|report|דיווח\s+חדש|שורה\s+חדשה|ו?גם|ואז|ו?אחר\s+כך|ו?אחרי\s+זה|שי(?:ם|מי)|ת?רש(?:ום|מי)|ת?דווחי?)(?![\p{L}])[\s,:-]*)+/iu
// "also 13-15", "on Sunday also 14-16", "new report Orchid 17-18", but not "also Monday 9-12", "put Orchid 13-15" or "also change Orchid to 13-15".
const MORE_OF = String.raw`(?:(?:and|please|also|ו?גם)\s+)*(?:also|then|after\s+that|log|insert|(?:an?\s+)?new\s+(?:row|report)(?:\s+(?:for|of))?|report|דיווח\s+חדש|שורה\s+חדשה|ו?גם|ואז|ו?אחר\s+כך|ו?אחרי\s+זה|ת?רש(?:ום|מי)|ת?דווחי?)(?!\p{L})`
export const ONE_MORE = new RegExp('^'+MORE_OF,'iu'), RESET = word(String.raw`change|make|set|update|edit|adjust|correct|fix|move|put|should|was|were|is|to(?=\s+\d)|ת?שנה|תשני|לשנות|ת?עדכ(?:ן|ני)|לעדכן|ת?תק(?:ן|ני)|לתקן|ת?שי(?:ם|מי)|צרי(?:ך|כה)|היה|הייתה|ל(?=[-־]?\s*\d)`)
const oneMore = (part:string) => ONE_MORE.test(part) && !RESET.test(part)
const MOVE = /^(?:move|transfer|shift|ו?(?:תעביר[יו]?|להעביר|העבר|תזיז[יו]?|להזיז))(?![\p{L}])\s*(.*?)\s*(?<![\p{L}])(?:from\s+|מ[-־]?)(.+)$/iu
// "swap Acme and Orchid": one after the other, both would go to the same customer.
const SWAP = /(?<!\p{L})(?:(?:swap|switch|exchange|trade)\s(?:(?!\sto\s).)+\s(?:and|with|&)\s|(?:תחלי(?:ף|פי)|להחליף|החלף|תעביר[יו]?|תשנ[הי])\s+(?:בין\s|\S+\s+ו))/iu
export const WHOLE = /^(?:move|switch|change|replace|transfer|ו?(?:תעביר[יו]?|להעביר|העבר|תחלי(?:ף|פי)|להחליף|תשנ[הי]|לשנות))(?![\p{L}])\s*(?:את\s+)?(.+)$/iu
export const REMOVE = /^(?:remove|delete|drop|skip|cancel|clear|without|ו?(?:תמחק[יו]?|למחוק|מחק[יו]?|תוריד[יו]?|להוריד|תסיר[יו]?|להסיר|הסר|תבטל[יו]?|לבטל|בלי))(?![\p{L}])\s*(.*)$/iu
// "remove everything except Acme", "all 9-12 but not on Tuesday", "keep only Acme": what is named behind such a word stays as it is.
const LEFT_OUT = String.raw`except(?:\s+for)?|excluding|besides|(?:other|apart|aside)\s+(?:than|from)|(?<=(?:all|every(?:thing|one|body)|anything)\s+)but(?!\s+not)|חוץ|מלבד|למעט|פרט`
export const SAVE = LEFT_OUT+String.raw`|but\s+not|אבל\s+לא`
const EXCEPT = word(SAVE), SPARED = new RegExp(B+String.raw`(?:${SAVE}|not|לא)(?!\p{L})\s*(?:(?:the|for)\s+|[מל][-־]?\s*)?$`,'iu')
const BUT = word(SAVE+String.raw`|but|(?:(?:that|which|what|who)(?:['’]?s|\s+(?:is|are))?\s+)?not|(?:(?:that|which|what|who)\s+)?(?:is|are)n['’]?t|(?:(?:כל\s+)?מה\s+)?(?:ש(?:הוא|הם|זה)?\s*)?לא`)
// "I do not need Acme", "לא עבדתי ביום שלישי": a reason, it leaves nothing out. "Everything I did not work on" would.
const REASON = new RegExp(B+String.raw`(?:(?:(?:do|did|does|was|were|is|are)\s+)?not|לא)\s+(?:need(?:ed)?|want|work(?:ed)?|relevant|necessary|mine|real|happen|there|done|צרי(?:ך|כה|כים)|נחוצ?ה?|רלוונטי(?:ת|ים)?|עבדתי|עבדנו|הייתי|היינו|הגעתי|היה|הי[יתו]?תה|היו|קרה|התקיימ?ה?|התקיים|שלי|שלנו|רוצה)`+E,'giu')
const KEEPS = word(String.raw`keep|leave(?!\s+out)|ו?(?:תשאיר[יו]?|להשאיר)`), KEEP = new RegExp('^'+KEEPS.source+String.raw`\s*(.*)$`,'iu')
const ADD = /^(?:add|plus|ו?(?:תוסיף|תוסיפי|להוסיף|הוסף|עוד))(?![\p{L}])\s*(.*)$/iu
const ENDV = /(?<![\p{L}])(?:end(?:s|ing)?|finish(?:es|ing)?|stop(?:s|ping)?|until|till|[ולש]?(?:[תמ]?סיי(?:ם|מי|מו|מת)|סיום|עד))(?![\p{L}])/iu
const BEGV = /(?<![\p{L}])(?:start(?:s|ing)?|begin(?:s|ning)?|[ולש]?(?:[תמ]תחיל[יו]?|להתחיל|התחלה))(?![\p{L}])/iu
const DRAFT = /(?<![\p{L}])(?:(?:from|in|off|of)\s+)?(?:(?:the|this|my)\s+)?draft(?![\p{L}])|(?<![\p{L}])(?:את\s+)?(?:מן\s+)?[מב]?ה?טיוט[הא](?![\p{L}])/giu
const LESSER = /[+](?=\s*\d)|(?<![\p{L}])(?:add|more|another|extra|additional|plus|עוד|תוסי(?:ף|פי)|להוסיף|נוספת|נוסף|פלוס|take|cut|reduce|shorten|subtract|remove|minus|less|fewer|off|later|earlier|extend|longer|shorter|פחות|יותר|תקצר[יו]?|לקצר|קצר[יו]?|תפחית[יו]?|להפחית|תוריד[יו]?|להוריד|הורד|הוריד[יו]|מאוחר|מוקדם|קודם|תגדיל[יו]?|להגדיל|הגדל|תקטי(?:ן|ני|נו)|להקטין|הקטן|להאריך|תארי[ךכ][יו]?|תעל[היו]|העלה|תצמצ(?:ם|מי|מו)|לצמצם|תחתוך|תרחיב[יו]?|תמשוך|חסר(?:ה|ות|ים)?|שכחתי|increase|decrease|raise|lower|bump|boost|grow|stretch|lessen|shrink|bring\s+down|lengthen|prolong|missing|forgot|trim|expand(?:s|ed)?|enlarge|widen|inflate|gain(?:s|ed)?|loses|grew|shrank|overran|lacks|dock|slash|gives?|needs?(?!\s+to\s+be)|תנפח[יו]?|תקצץ|לקצץ|תגזום|תן|תני|קיבלה?|איבדה?|חרגה?)(?![\p{L}])/iu
const FRAMING = new RegExp(B+String.raw`(?:was|is|its?|this|that|should|be|were|only|just|instead|rather|actually|i|we|my|at|in|by|on|worked|now|really|not|but|from|until|till|took|move|shift|start(?:s|ed)?|ends?|ended|finish(?:es|ed)?|add|plus|another|more|extra|less|עד|ב?היה|הייתה|היו|זה|רק|במקום|עבדתי|עבדנו|עשיתי|עשינו|הייתי|היינו|בעצם|צריך|צריכה|להיות|אלא|לא|לקח|עוד|פחות|יותר)`+E,'giu')
const EXTRA = new RegExp(B+String.raw`(?:another|extra|additional|plus|and|also|ו?עוד|פלוס|נוספות|נוספת|נוסף|ו?גם)`+E,'giu'), ANOTHER = /^(?:and\s+|also\s+)?(?:another|plus|(?:an\s+)?(?:extra|additional)|ו?עוד|פלוס)(?!\p{L})(?!.*(?<!\p{L})(?:customer|client|change|move|switch|instead|לקוח|תעבירי?|להעביר|במקום)(?!\p{L}))/iu
const GENERIC = new Set(['and','with','for','the','task','project','client','customer','ltd','inc','עבור','לקוח','עבודה','פרויקט','משימה','שעות'])
const SPANS = ['customer','task','note','day','until','exclude','amount','start','end','target','toCustomer'] as const
const BLANK:SmartOp = {action:'change',customer:'',task:'',note:'',day:'',until:'',exclude:'',period:'single',scope:'',amount:'',start:'',end:'',target:'',toCustomer:''}
const EDIT:DraftHints = {customer:'',project:'',task:'',note:'',intent:'edit'}

const mins = (v:string) => Number(v.slice(0,2))*60+Number(v.slice(3,5))
const hhmm = (n:number) => String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')
const timed = (r:PlanRow) => CLOCK.test(r.from) && CLOCK.test(r.to)
export const len = (r:PlanRow) => timed(r) ? mins(r.to)-mins(r.from) : Math.round(r.durationMinutes || 0)
const sum = (rows:PlanRow[]) => rows.reduce((n,r)=>n+len(r),0)
const fit = (r:PlanRow,lo:number,hi:number):PlanRow => ({...r,from:hhmm(lo),to:hhmm(hi),durationMinutes:hi-lo,defaultHours:false})
const share = (total:number,n:number,i:number) => Math.floor(total/n)+(i < total%n ? 1 : 0)
const dow = (d:string) => new Date(d+'T00:00:00Z').getUTCDay()
const list = (d:string[]) => d.slice(0,6).join(', ')+(d.length > 6 ? '…' : '')
const toks = (s:string):string[] => s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
const flat = (s:string) => plainText(s).toLowerCase().replace(/\s+/g,' ').trim()
const clean = (s:string) => plainText(s).replace(/\s+/g,' ').trim()
const eq = (t:string,p:string) => t === p || (p.length >= 2 && /^[ובלמהש]/u.test(t) && t.slice(1) === p)
const strip = (s:string) => [ONLY,EACH,TOTAL,FILL].reduce((v,re)=>v.replace(new RegExp(re.source,'giu'),' '),s)
  .replace(/[()[\]"“”]/g,' ').replace(/\s+/g,' ').replace(/^[\s:–—-]+|[\s:–—-]+$/g,'')
const none = (sel:string,dates:string[]|null) => sel
  ? `No draft row matches "${sel}"${dates ? ' on '+list(dates) : ''}. To add it, say "add" with its hours.` : 'No draft rows match that.'
const alike = (a:PlanRow[],b:PlanRow[]) => a.length === b.length && a.every((r,i)=>r === b[i] || JSON.stringify(r) === JSON.stringify(b[i]))

// 100+ = the whole label was typed; otherwise the number of its meaningful words that were typed.
function rate(S:string[],label:string) {
  const L = toks(label)
  if (!L.length || !S.length) return 0
  if (L.every(p=>S.some(t=>eq(t,p)))) return 100+L.length
  return L.filter(p=>p.length >= 2 && !GENERIC.has(p) && S.some(t=>eq(t,p))).length
}

// [customer labels, task labels] of a draft row; names come from the catalog or the row itself.
function labels(r:PlanRow,ctx:Pick<VContext,'routes'>):[string[],string[]] {
  const x = r.routeId ? ctx.routes.find(o=>o.id === r.routeId) : undefined
  const pick = (v:(string|undefined)[]) => v.filter((s):s is string=>!!s)
  return [pick([x?.customerName,x?.alias,...(x?.learnedAliases ?? []),r.customerName,r.aliasSource]),pick([x?.name,x?.projectName,x?.issue])]
}
const who = (r:PlanRow,ctx:VContext) => labels(r,ctx)[0][0] ?? ''

// Draft rows of the one customer a selector names. Several equally good customers ask;
// a full customer name anywhere in the text (for example a picked choice) settles it.
function match(sel:string,text:string,rows:PlanRow[],ctx:VContext,task = ''):PlanRow[] {
  const S = toks(sel)
  const score = (r:PlanRow,kind:number,q:string[]) => Math.max(0,...labels(r,ctx)[kind].map(l=>rate(q,l)))
  // A customer the catalog recognises is never a row of another one that only shares a word with it.
  const named = new Set(customerRoutes(sel,ctx.routes).map(r=>r.customerName)), known = (r:PlanRow) => ctx.routes.some(x=>x.customerName === who(r,ctx))
  if (named.size) rows = rows.filter(r=>named.has(who(r,ctx)) || (!known(r) && score(r,0,S) >= 100))
  for (const kind of [0,1]) {
    const top = Math.max(0,...rows.map(r=>score(r,kind,S)))
    if (!top) continue
    let hit = rows.filter(r=>score(r,kind,S) === top)
    const names = [...new Set(hit.map(r=>who(r,ctx)))]
    let name = names[0]
    if (names.length > 1) {
      const T = toks(text), typed = names.filter(n=>toks(n).length > 0 && toks(n).every(p=>T.includes(p)))
      const most = Math.max(0,...typed.map(n=>toks(n).length)), best = typed.filter(n=>toks(n).length === most)
      if (best.length !== 1) throw new Ask(`Which customer is "${sel.trim()}"?`,names.filter(Boolean).map(n=>({label:n,answer:`(${n})`})))
      name = best[0]
    }
    hit = (kind ? hit : rows).filter(r=>who(r,ctx) === name)
    const own = labels(hit[0],ctx)[0].flatMap(toks)
    for (const q of [S.filter(t=>!own.some(p=>eq(t,p))),toks(task)]) {
      const best = Math.max(0,...hit.map(r=>score(r,1,q)))
      if (best) hit = hit.filter(r=>score(r,1,q) === best)
    }
    return hit
  }
  return []
}

// Without a selector a change needs one row per day; a customer named in full narrows it.
function lone(rows:PlanRow[],text:string,ctx:VContext):PlanRow[] {
  const twice = (v:PlanRow[]) => v.some((r,i)=>v.findIndex(x=>x.date === r.date) !== i)
  if (!twice(rows)) return rows
  const names = [...new Set(rows.map(r=>who(r,ctx)).filter(Boolean))], T = toks(text)
  const typed = names.filter(n=>toks(n).every(p=>T.includes(p)))
  const hit = typed.length === 1 ? rows.filter(r=>who(r,ctx) === typed[0]) : []
  if (hit.length && !twice(hit)) return hit
  throw new Ask(names.length > 1 ? 'Which customer should change?' : 'Several rows share a day. Name the task to change.',
    names.length > 1 ? names.map(n=>({label:n,answer:`(${n})`})) : [])
}

export function weekday(phrase:string):number {
  const w = toks(phrase)
  for (let i = 0; i < w.length; i++) {
    const en = ENW.indexOf(w[i].replace(/s$/,''))
    if (en >= 0) return en
    if (/^[ובל]{0,2}שבת(?:ות)?$/u.test(w[i])) return 6
    const marked = i > 0 && /^[ובל]{0,2}(?:יום|ימי)$/u.test(w[i-1])
    const he = HEW.indexOf(w[i] === 'ששי' ? 'שישי' : w[i])
    if (he >= 0 && he < 6 && (marked || w.length === 1)) return he
    if (marked && /^[א-ו]$/u.test(w[i])) return 'אבגדהו'.indexOf(w[i])
  }
  return -1
}
const plural = (w:number,text:string) => new RegExp(String.raw`(?:every|each|all)\s+${ENW[w]}|${ENW[w]}s(?![a-z])|ימי\s+${HEW[w]}|כל\s+(?:יום\s+)?${HEW[w]}`+(w === 6 ? '|שבתות' : ''),'iu').test(text)
// "Wednesday" and "23.12" of the same week, "yesterday" and its date.
function sameDay(a:string,b:string,today:string) {
  const [x,y] = [a,b].map(d=>weekday(d) >= 0 ? '' : parseSmartTime(datedLine(d,today,[]).line,today).date ?? ''), number = (d:string,date:string) => date ? dow(date) : weekday(d)
  return x && y ? x === y : number(a,x) >= 0 && number(a,x) === number(b,y)
}
const dayLike = (s:string) => !!s.trim() && (!/[\p{L}\p{N}]/u.test(s.replace(DAYP,' ')) || (toks(s).length === 1 && weekday(s) >= 0))

// null = the request names no day. A weekday filters the draft's own dates (Sunday = 0);
// a date outside the draft never falls back to another day.
function scope(op:SmartOp,text:string,ctx:VContext,have:string[],add:boolean):string[]|null {
  const day = op.day.trim(), ranged = !!op.until.trim() || op.period !== 'single', skip = !!op.exclude.trim()
  const cut = (d:string[]) => skip ? excludeDates(d,op.exclude,ctx) : d
  if (!day && !ranged && !skip) return null
  const w = !day || ranged || QUAL.test(day) ? -1 : weekday(day)
  let dates = !day && !ranged ? cut(have) : w < 0 ? [] : have.filter(d=>dow(d) === w)
  if (w >= 0 && dates.length) {
    if (dates.length > 1 && !plural(w,text)) {
      const named = dates.filter(d=>text.includes(d))
      if (!named.length) throw new Ask(`The draft has ${dates.length} ${NAME[w]}s. Which one?`,
        [...dates.map(d=>({label:d,answer:d})),{label:`All ${NAME[w]}s`,answer:`(all ${ENW[w]}s)`}])
      dates = named
    }
    dates = cut(dates)
  } else if (w >= 0 && !add) throw new Ask(`The draft has no ${NAME[w]} rows. It covers ${list(have)}.`)
  else if (day || ranged) {
    const p = day && !ranged ? parseSmartTime(day,ctx.today) : null
    // "21/12/2026 - 23/12/2026 9-12": the first day of a run stands for all of it.
    const run = p?.date && scan(text,ctx.today).scopes.some(s=>s?.from === p.date && s.to > s.from)
    dates = p && p.date && !run && !p.warnings.length && !/[\p{L}\p{N}]/u.test(p.remainder) ? cut([p.date]) : datesFor(text,op,ctx)
  }
  if (add) return dates
  const hit = dates.filter(d=>have.includes(d))
  if (!hit.length) throw new Ask(dates.length ? `The draft has no rows on ${list(dates)}. It covers ${list(have)}.` : 'No draft day is left after that exclusion.')
  return hit
}

// A bare small hour is read as afternoon, like the existing edit path (end before 9, start before 6).
function clock(s:string,end:boolean,today:string):string {
  const v = s.trim()
  if (!v) return ''
  const d = /^(\d{1,2})(?::(\d{2}))?$/.exec(v)
  if (d) {
    let h = Number(d[1])
    const m = Number(d[2] ?? 0)
    if (!v.startsWith('0') && h > 0 && h < (end ? 9 : 6)) h += 12
    if (h < 24 && m < 60) return hhmm(h*60+m)
  } else for (const t of [v,(end ? 'until ' : 'at ')+v]) {
    const p = parseSmartTime(t,today), c = end ? p.to ?? p.from : p.from ?? p.to
    if (!p.warnings.length && c) return c
  }
  throw new Ask(`Check the ${end ? 'end' : 'start'} time "${v}". Use 24-hour time such as 16:00.`)
}

function amt(s:string,today:string):Amt {
  const v = s.trim()
  if (!v) return {}
  const pc = PCT.exec(v)
  if (pc) {
    const n = parseFloat(pc[0])
    if (n > 0 && n <= 100) return {pct:n}
  } else if (/^\d{4,5}m$/.test(v) && Number(v.slice(0,-1)) >= 1440) return {min:Number(v.slice(0,-1))}
  else if (/^(?:a\s+)?half$|^ה?חצי$/iu.test(v)) return {pct:50}
  else if (/^\d+(?:\.\d+)?$/.test(v)) {
    const n = Number(v)*60
    if (Number.isInteger(n) && n > 0 && n < 1440) return {min:n}
  } else {
    const p = parseSmartTime(v,today)
    if (!p.warnings.length && p.fullDay) return {full:true}
    if (!p.warnings.length && p.durationMinutes && p.durationMinutes > 0) return {min:p.durationMinutes}
    const d = durationOf(v)
    if (d != null && Number.isInteger(d) && d > 0 && d <= 1439) return {min:d}
    if (REST.test(v)) return {rest:true}
  }
  throw new Ask(`How much time is "${v}"? Use hours, minutes or a percentage.`)
}

// Several days with one duration: per day or in total is never guessed.
function spread(op:SmartOp,text:string,n:number):'each'|'total' {
  const each = EACH.test(text), total = TOTAL.test(text)
  if (n < 2 || (each && !total)) return 'each'
  if (total && !each) return 'total'
  // "6 hours" was read as 360 minutes.
  const said = op.amount.trim(), minutes = /^(\d+)m$/.exec(said)
  throw new Ask(`Is ${minutes ? hours(Number(minutes[1])) : said} for each of the ${n} days, or in total?`,
    [{label:'Each day',answer:'(each day)'},{label:'In total',answer:'(in total)'}])
}

function quota(a:Amt,day:VDay|undefined,date:string,used:number):number {
  if (!day || day.target <= 0) throw new Ask(`${date} has no standard hours${day?.holiday ? ' (holiday)' : ''}. Give the hours explicitly.`)
  const n = a.full ? day.target : a.pct != null ? Math.round(day.target*a.pct/100) : day.target-day.logged-used
  if (n <= 0 || n >= 1440) throw new Ask(`No time is left on ${date}. Give the hours explicitly.`)
  return n
}

// Timed rows go through the same checks as a report edit; duration-only rows stay duration-only
// unless a clock time is given.
function retime(r:PlanRow,instr:string,today:string):PlanRow {
  if (timed(r)) {
    try {
      const e = previewEdit(instr,r.date,today,{from:r.from,to:r.to,comment:r.comment})
      return fit(r,mins(e.from),mins(e.to))
    } catch (e) {
      const m = e instanceof Error ? e.message : ''
      if (m.startsWith('No changes detected')) return r
      throw new Ask(`${r.date}: ${m || 'that time is not valid.'}`)
    }
  }
  const p = parseSmartTime(instr,today), d = p.durationMinutes ?? len(r)
  if (p.warnings.length) throw new Ask(`${r.date}: ${p.warnings[0]}`)
  if (!p.from && !p.to) return d === len(r) ? r : {...r,durationMinutes:d,defaultHours:false}
  const lo = p.from ? mins(p.from) : mins(p.to ?? '')-d, hi = p.to ? mins(p.to) : lo+d
  if (lo < 0 || hi <= lo || hi >= 1440) throw new Ask(`${r.date}: the hours must start and end on the same day.`)
  return fit(r,lo,hi)
}

// One known route is reused; several tasks of the customer stay an open choice for review.
function seed(rows:PlanRow[],name:string,note:string):PlanRow {
  const ids = [...new Set(rows.map(r=>r.routeId))]
  return ids.length === 1 ? {...rows[0],comment:note || rows[0].comment,defaultHours:false}
    : {date:'',from:'',to:'',comment:note || DEFAULT_WORK_NOTE,routeId:'',defaultHours:false,customerName:name,candidateIds:ids.filter(Boolean)}
}

// A destination already in the draft keeps its association; otherwise the shared resolver decides.
const ROW = /(?<!\p{L})(?:another|new|more|extra|rows?|reports?|entry|entries|the|an?|also|שורה|דיווח|נוספת|נוסף|חדשה|חדש|גם|עוד)(?!\p{L})/giu
function dest(sel:string,op:SmartOp,text:string,next:PlanRow[],ctx:VContext):Dest {
  // "add Orchid Labs 13-17 meeting with Dana": the words beside the customer are the comment.
  const words = (name:string) => {
    const own = ctx.routes.filter(r=>r.customerName === name), said = own.length ? workComment(sel.replace(ROW,' '),own) : ''
    return said === DEFAULT_WORK_NOTE ? '' : said
  }
  const rows = match(sel,text,next,ctx,op.task), note = clean(op.note)
  if (rows.length) return {name:who(rows[0],ctx),rows:rows.slice(),seed:seed(rows,who(rows[0],ctx),note || (op.action === 'add' ? words(who(rows[0],ctx)) : ''))}
  const p = routeFor({...op,customer:sel,target:'',toCustomer:''},ctx), name = p.customerName || ctx.routes.find(r=>r.id === p.routeId)?.customerName || sel
  return {name,rows:[],seed:{date:'',from:'',to:'',comment:note || (op.action === 'add' ? words(name) : '') || DEFAULT_WORK_NOTE,defaultHours:false,...p}}
}

async function setRows(next:PlanRow[],op:SmartOp,sel:string,dates:string[]|null,text:string,ctx:VContext):Promise<PlanRow[]> {
  const pool = dates ? next.filter(r=>dates.includes(r.date)) : next
  const rows = sel ? match(sel,text,pool,ctx,op.task) : lone(pool,text,ctx)
  if (!rows.length) throw new Ask(none(sel,dates))
  const from = clock(op.start,false,ctx.today), to = clock(op.end,true,ctx.today), a = amt(op.amount,ctx.today), note = clean(op.note)
  const sized = !!op.amount.trim(), names = labels(rows[0],ctx).map(l=>l.flatMap(toks))
  const beside = sel && !note ? sel.split(/\s+/).filter(w=>!toks(w).every(t=>/^(?:[ובלמהש]|\d+)$/u.test(t) || names[0].some(p=>eq(t,p)))).join(' ') : ''
  if (/\p{L}{2}/u.test(beside.replace(FRAMING,' ')) && !toks(beside).every(t=>names[1].some(p=>eq(t,p)))) throw new Ask(namesCustomer(beside,ctx.routes) ? ONE_CHANGE : PIECE.test(beside+' ') || TOO.test(beside) ? WHOLE_TIME : rows.length > 1 && ONE_OF.test(beside) ? WHICH_ROW : `Is "${beside}" the new comment? Then write "note: ${beside}".`)
  // "the last Acme report note: call"
  if (note && rows.length > 1 && ONE_OF.test(sel.split(/\s+/).filter(w=>!toks(w).some(t=>names.flat().some(p=>eq(t,p)))).join(' '))) throw new Ask(WHICH_ROW)
  if (from || to || sized) {
    const twice = rows.find((r,i)=>rows.findIndex(x=>x.date === r.date) !== i)
    if (twice) throw new Ask(`Several rows match on ${twice.date}. Name the task or customer to change.`)
  }
  const mode = a.min != null ? spread(op,text,rows.length) : 'each'
  const info:Record<string,VDay> = a.full || a.pct != null || a.rest ? await ctx.days([...new Set(rows.map(r=>r.date))]) : {}
  const done = rows.map((r,i)=>{
    const n = !sized ? 0 : a.min != null ? (mode === 'total' ? share(a.min,rows.length,i) : a.min)
      : quota(a,info[r.date],r.date,sum(next.filter(x=>x.date === r.date && x !== r)))
    if (sized && n <= 0) throw new Ask('That amount is too small to split across the days.')
    if (from && to && n && mins(to)-mins(from) !== n) throw new Ask('The duration does not match the time range. Give one of them.')
    const instr = from && to ? `${from}-${to}` : [from ? 'at '+from : to ? 'עד '+to : '',n ? n+'m' : ''].filter(Boolean).join(' ')
    const t = instr ? retime(r,instr,ctx.today) : r
    return note && note !== t.comment ? {...t,comment:note} : t
  })
  return next.map(r=>{
    const i = rows.indexOf(r)
    return i < 0 ? r : done[i]
  })
}

// "Sunday only X": the day keeps its exact total and start, on one row of that customer.
function onlyRows(next:PlanRow[],op:SmartOp,sel:string,dates:string[]|null,text:string,ctx:VContext):PlanRow[] {
  const to = dest(sel,op,text,next,ctx)
  if (!to.rows.length && !to.seed.routeId && !to.seed.candidateIds?.length) throw new Ask(none(sel,dates))
  let out = next
  for (const d of dates ?? [...new Set(next.map(r=>r.date))]) {
    const all = out.filter(r=>r.date === d), mine = all.filter(r=>to.rows.includes(r))
    if (!all.length || mine.length === all.length) continue
    if (mine.length > 1) throw new Ask(`${to.name} has several rows on ${d}. Name the task that takes the whole day.`)
    const total = sum(all), fixed = all.every(timed), lo = fixed ? Math.min(...all.map(r=>mins(r.from))) : 0
    if (lo+total >= 1440) throw new Ask(`${d} adds up to ${hours(total)}. Give the hours ${to.name} should get that day.`)
    const row:PlanRow = {...(mine[0] ?? to.seed),date:d,from:fixed ? hhmm(lo) : '',to:fixed ? hhmm(lo+total) : '',
      durationMinutes:total,defaultHours:all.every(r=>r.defaultHours)}
    out = out.flatMap(r=>r.date !== d ? [r] : r === all[0] ? [row] : [])
  }
  return out
}

// Takes n minutes from row a and hands exactly that slot to the destination: an adjacent
// destination row grows over it, otherwise the freed slot becomes a destination row.
function give(out:PlanRow[],a:PlanRow,n:number,to:Dest,end = '',note = ''):PlanRow[] {
  const mates = out.filter(r=>r.date === a.date && r !== a && to.rows.includes(r))
  const T = timed(a), lo = T ? mins(a.from) : 0, hi = T ? mins(a.to) : 0, left = len(a)-n
  // A report that goes as a whole keeps its own comment, beside a row with another one.
  const said = note || (!left && a.comment !== DEFAULT_WORK_NOTE ? a.comment : '')
  const base:PlanRow = {...(mates.length ? seed(mates,to.name,'') : to.seed),date:a.date,...(said ? {comment:said} : {})}
  const before = T ? mates.find(r=>timed(r) && r.to === a.from) : undefined
  const after = T ? mates.find(r=>timed(r) && r.from === a.to) : undefined
  const head = !!before && !after
  // "the first two hours": the rows beside it decide which end goes, but never against the words.
  if (T && left && end && head !== (end === 'first')) throw new Ask(BY_AMOUNT)
  const next = T ? (head ? before : after) : mates.find(r=>!timed(r)), b = said && next?.comment !== said ? undefined : next
  const keep:PlanRow|null = !left ? null : T ? fit(a,head ? lo+n : lo,head ? hi : hi-n) : {...a,durationMinutes:left,defaultHours:false}
  const nb:PlanRow = !T ? {...(b ?? base),from:'',to:'',durationMinutes:(b ? len(b) : 0)+n,defaultHours:false}
    : b ? fit(b,head ? mins(b.from) : hi-n,head ? lo+n : mins(b.to)) : fit(base,hi-n,hi)
  to.rows.push(nb)
  return out.flatMap(r=>r === b ? [nb] : r !== a ? [r] : [...(keep ? [keep] : []),...(b ? [] : [nb])])
}

function moveRows(next:PlanRow[],op:SmartOp,from:string,toSel:string,dates:string[]|null,text:string,ctx:VContext):PlanRow[] {
  const src = match(from,text,dates ? next.filter(r=>dates.includes(r.date)) : next,ctx)
  if (!src.length) throw new Ask(none(from,dates))
  if (!op.amount.trim() && picks(from,src,text,ctx)) throw new Ask(WHICH_ROW)
  const to = dest(toSel,op,text,next,ctx), name = who(src[0],ctx), a = amt(op.amount,ctx.today)
  if (to.rows.some(r=>src.includes(r))) throw new Ask('The time would move to the same customer. Name a different destination.')
  const days = [...new Set(src.map(r=>r.date))], mode = a.min != null ? spread(op,text,days.length) : 'each'
  const cue = clause(text,op).replace(DAYP,' '), end = FIRST.test(cue) ? 'first' : LAST.test(cue) ? 'last' : ''
  let out = next
  days.forEach((d,i)=>{
    const rows = src.filter(r=>r.date === d), have = sum(rows)
    const n = a.min != null ? (mode === 'total' ? share(a.min,days.length,i) : a.min) : a.pct != null ? Math.round(have*a.pct/100) : have
    if (n <= 0 || n > have) throw new Ask(`${name} has ${hours(have)} on ${d}, so ${hours(Math.max(n,0))} cannot move.`)
    if (rows.length > 1 && n < have) throw new Ask(`${name} has several rows on ${d}. Name the task the time comes from.`)
    for (const r of rows) out = give(out,r,n < have ? n : len(r),to,end,clean(op.note))
  })
  const day = (v:PlanRow[],d:string) => sum(v.filter(r=>r.date === d))
  if (days.some(d=>day(out,d) !== day(next,d))) throw new Ask('The day totals could not be kept exactly, so nothing was changed. Give exact times instead.')
  return out
}

// "Acme and Orchid": the rows of every name, and nothing else may be said there.
function rowsOf(names:string,next:PlanRow[],text:string,ctx:VContext):PlanRow[] {
  return names.split(/\s+(?:and|or|&|\+)\s+|\s+(?=ו[-־]?\p{L})/iu).flatMap(name=>{
    const hit = match(name,text,next,ctx), own = hit.flatMap(r=>labels(r,ctx).flat().flatMap(toks))
    if (!hit.length) throw new Ask(none(name,null))
    if (toks(name).some(t=>!/^[ובלמהש]$/u.test(t) && !own.some(p=>eq(t,p)))) throw new Ask(ONE_GONE)
    return hit
  })
}

// What a change may say beside the names, the days and the hours. "Last", "second", "morning" or "call with Ron" is about one of several reports.
const PLAIN = new RegExp(B+String.raw`(?:(?:is|are|was|were)\s+wrong|i|we|you|he|she|let|us|me|my|our|want|need(?:ed)?|have|has|had|to|can|could|would|like|should|must|be|been|(?:do|did|is|are|was|were)n['’]?t|do(?:es)?|did|done|not?|there|please|just|only|also|too|as\s+well|now|again|anymore|ok(?:ay)?|yes|so|then|and|but|really|actually|exactly|about|around|sorry|oops|instead|rather|meant?|think|thought|guess|believe|probably|maybe|perhaps|use[ds]?|ran|runs?|place|renamed?|(?:remove|delete)d?|drop(?:ped)?|skip|cancel(?:l?ed)?|clear|erase|wipe|scratch|undo|forget|leave|exclude|ignore|take|took|taken|get|rid|throw|go|away|out|off|(?:move|transfer|shift|switch|change|replace|update|assign)(?:e?d)?|set|make|made|put|give|fix(?:ed)?|correct(?:ed)?|adjust|correction|fill|belongs?|go(?:es)?|start(?:s|ed|ing)?|beg[iau]n(?:s|ning)?|end(?:s|ed|ing)?|finish(?:es|ed|ing)?|stop(?:s|ped)?|last(?:s|ed)|spent|from|until|till|between|into|over|per|[ap]m|o['’]?clock|hour|minutes?|mins?|hrs?|the|an?|all|every|each|any|whole|entire|everything|anything|its?|them|they|these|those|this|that|is|are|was|were|ones|reports?|rows?|entr(?:y|ies)|lines?|items?|records?|data|hours?|times?|days?|daily|work(?:ed)?|of|for|on|in|at|by|with|draft|list|completely|entirely|totally|altogether|mistake|mine|customer|client|project|task|אני|אנחנו|רוצה|רוצים|צרי(?:ך|כה|כים)|אפשר|בבקשה|אנא|נא|רק|גם|עכשיו|שוב|כן|אז|אבל|בעצם|סליחה|טעיתי|במקום|אלא|בדיוק|ו?(?:תמחק[יו]?|למחוק|מחק[יו]?|תוריד[יו]?|להוריד|הורד|תסיר[יו]?|להסיר|הסר|תבטל[יו]?|לבטל|בטל|תוציא[יו]?|להוציא|תעי(?:ף|פי|פו)|להעיף|תנק[היו]|לנקות|תזר(?:וק|קי|קו)|לזרוק|תעביר[יו]?|להעביר|העבר|תזיז[יו]?|להזיז|תחלי(?:ף|פי|פו)|להחליף|תשנ[היו]|לשנות|שנ[הי]|תעדכ(?:ן|ני|נו)|לעדכן|תתק(?:ן|ני|נו)|לתקן|תיקון|תקבע[יו]?|לקבוע|תעש[היו]|תן|תני|תשי(?:ם|מי|מו)|שי(?:ם|מי|מו))|לי|לנו|את|כולם|כולן|כולו|כולה|כל|של|מן|על|עם|עד|בין|ש?יש|ש?קשור(?:ה|ים|ות)?|ש?(?:זה|זו|היה|היו|הי[יתו]?תה)|הם|הן|להיות|אמור|שייכ(?:ת|ים|ות)|שייך|חושב(?:ת)?|חשבתי|נראה|כנראה|אולי|ו?לא|עבדתי|עבדנו|עשיתי|עשינו|הייתי|היינו|[תמ]?תחיל[יו]?|התחל(?:תי|נו)|התחילה?|להתחיל|[תמ]?סיי(?:ם|מי|מו|מת)|סיימ(?:תי|נו)|הסתיי(?:ם|מה)|נגמרה?|לקחה?|נמשכה?|נמשך|בלי|[ובלמהש]{0,3}(?:כו?ל|מה|דיווח(?:ים)?|שור(?:ה|ות)|שעה|שעות|דקות|זמן|עבודה|יום|ימים|טיוטה|רשימה|לקוח|פרויקט|משימה|טעות)|לגמרי|לחלוטין)`+E,'giu')
const ONE_OF = word(String.raw`first|second|third|last|latest|earliest|earlier|later|other|one|morning|afternoon|evening|longe(?:r|st)|shorte(?:r|st)|wrong|duplicate|[ובלמהש]{0,3}(?:ראשונה?|שניי?ה?|שלישית?|אחרון|אחרונה|אח[דתר]|אחרת|בוקר|צהריים|ערב|ארוכה?|קצרה?|מוקדמת?|מאוחרת?|כפולה?)`)
const SOME = new RegExp(ONE_OF.source+'|'+word(String.raw`both|all|everything|each|every|of|after|before|until|till|since|אחרי|לפני|עד|מאז|[ובלמהש]{0,3}(?:שניהם|שתיהן|כולם)`).source,'giu')
const COUNT = ['both|two|2|שני|שתי|שניהם|שתיהן','three|3|שלוש(?:ה|ת)?','four|4|ארבע(?:ה|ת)?']
// "I was on vacation on Sunday": why the day goes, and nothing about one of its reports.
const AWAY = new RegExp(B+String.raw`(?:(?:i|we)\s+(?:was|were|am|are|took|had)\s+(?:(?:on|at|an?)\s+)*(?:vacation|holidays?|sick(?:\s+leave)?|leave|ill|off)|(?:אני|אנחנו|הייתי|היינו|לקחתי|לקחנו)\s+(?:ב?יום\s+)?ב?(?:חופשה?|מילואים|מחלה|חולה))`+E,'giu')
const LAST_OF_DAY = new RegExp(B+String.raw`the\s+last\s+(?:${ENW.join('|')})\s+(?:report|row|entry|line|one)`+E,'iu')
/** "the last report of Acme", "the Acme call with Ron": one of these reports, and which one is not known here. Never change them all.
    also = words that belong to something else, as the customer that gets the time. */
function picks(said:string,rows:PlanRow[],text:string,ctx:Pick<VContext,'routes'>,also:string[] = []) {
  if (rows.length < 2) return false
  if (LAST_OF_DAY.test(text)) return true
  const own = rows.map(r=>labels(r,ctx).flat().flatMap(toks)), plain = said.replace(/\s(?:because|cause|כי|בגלל)\s.*$/isu,' ').replace(DAYP,' ').replace(AWAY,' ').replace(PLAIN,' ')
  const count = new RegExp(B+'(?:'+(COUNT[rows.length-2] ?? rows.length)+')'+E,'giu')
  return toks(plain.replace(count,' ')).some(t=>/\p{L}{2}|\d/u.test(t) && !also.some(p=>eq(t,p)) && !own.every(names=>names.some(p=>eq(t,p))))
}

function dropRows(next:PlanRow[],sel:string,op:SmartOp,dates:string[]|null,text:string,ctx:VContext,spared = ''):PlanRow[] {
  const from = clock(op.start,false,ctx.today), to = clock(op.end,true,ctx.today)
  if (!sel && !dates && !from && !to && !spared) throw new Ask('Which rows should go? Name a day or a customer.')
  const pool = dates ? next.filter(r=>dates.includes(r.date)) : next, found = sel ? match(sel,text,pool,ctx,op.task) : pool
  if (!found.length) throw new Ask(none(sel,dates))
  if (spared) {
    const stay = rowsOf(spared,next,text,ctx)
    if (!sel && !found.some(r=>stay.includes(r))) throw new Ask(none(spared,dates))
    return next.filter(r=>!found.includes(r) || stay.includes(r))
  }
  // "remove Acme 9-12" is the row with these hours, also typed as "1-5"; "remove 10-11 from Acme" is a part of one.
  const at = (row:string,said:string) => !said || (!!row && (mins(row)-mins(said))%720 === 0), gone = found.filter(r=>at(r.from,from) && at(r.to,to))
  if (!gone.length) throw new Ask(NOT_ALL)
  if (picks(sel,gone,text,ctx)) throw new Ask(WHICH_ONE)
  if (gone.length === next.length) throw new Ask('That would remove every row. Discard the draft instead.')
  return next.filter(r=>!gone.includes(r))
}

/** Whose is the new report? The customers of the list are one click away. */
export const newRow = (rows:PlanRow[],ctx:VContext) => ({question:NEW_ROW,choices:[...new Set(rows.map(r=>who(r,ctx)))].filter(Boolean).slice(0,5).map(n=>({label:n,answer:`(${n})`}))})
async function addRows(next:PlanRow[],op:SmartOp,text:string,ctx:VContext,have:string[]):Promise<PlanRow[]> {
  // "add another row 13-17" and "add an hour to the last report" name nobody.
  const sel = [op.customer,op.toCustomer,op.target].map(s=>s.trim()).find(s=>/[\p{L}\p{N}]/u.test(s.replace(ROW,' ').replace(SOME,' ')) || namesCustomer(s,ctx.routes)) ?? ''
  if (!sel) throw new Ask(NEW_ROW,newRow(next,ctx).choices)
  const named = have.filter(d=>text.includes(d))
  const dates = scope(op,text,ctx,have,true) ?? (named.length ? named : have.length === 1 || EACH.test(text) ? have : null)
  if (!dates) throw new Ask('Which day gets the new row?',have.slice(0,7).map(d=>({label:d,answer:d})))
  if (!dates.length || dates.length > 62) throw new Ask('Check the days for the new row.')
  const from = clock(op.start,false,ctx.today), end = clock(op.end,true,ctx.today), a = amt(op.amount,ctx.today), sized = !!op.amount.trim()
  if (!sized && !(from && end)) throw new Ask(`How long is the new ${sel} row? Give hours or a start and end.`)
  const to = dest(sel,op,text,next,ctx), mode = a.min != null ? spread(op,text,dates.length) : 'each'
  const info:Record<string,VDay> = a.full || a.pct != null || a.rest ? await ctx.days(dates) : {}
  let out = next
  dates.forEach((d,i)=>{
    const n = !sized ? 0 : a.min != null ? (mode === 'total' ? share(a.min,dates.length,i) : a.min) : quota(a,info[d],d,sum(out.filter(r=>r.date === d)))
    if (sized && n <= 0) throw new Ask(`That leaves no time for ${d}.`)
    const lo = from ? mins(from) : end ? mins(end)-n : -1, hi = end ? mins(end) : from ? mins(from)+n : -1
    if (from && end && n && hi-lo !== n) throw new Ask('The duration does not match the time range. Give one of them.')
    if ((from || end) && (lo < 0 || hi <= lo || hi >= 1440)) throw new Ask(`${d}: the hours must start and end on the same day.`)
    const row:PlanRow = lo < 0 ? {...to.seed,date:d,from:'',to:'',durationMinutes:n,defaultHours:false} : fit({...to.seed,date:d},lo,hi)
    const at = out.reduce((k,r,j)=>r.date <= d ? j+1 : k,0)
    out = [...out.slice(0,at),row,...out.slice(at)]
  })
  return out
}

// The clause a proposal came from, to read cues such as "only" next to it.
function clause(text:string,op:SmartOp) {
  const key = [op.day,op.target,op.customer].map(s=>s.trim()).find(Boolean) ?? ''
  const at = key ? text.toLowerCase().indexOf(key.toLowerCase()) : -1
  if (at < 0) return text
  const start = Math.max(text.lastIndexOf(',',at),text.lastIndexOf(';',at),text.lastIndexOf('\n',at))+1
  const end = text.slice(at).search(/[,;\n]/)
  return text.slice(start,end < 0 ? text.length : at+end)
}

// "after Tuesday", "until Wednesday", "from Wednesday on": other days than the one that is named. "Monday until Wednesday" names them all.
const AROUND = new RegExp(B+String.raw`(?:before|after|until|till|since|(?<!(?:this|the)\s+)past|up\s+to|ש?(?:לפני|אחרי|עד|מאז))\s*(?:the\s+)?$`,'iu'), SPAN = /^(?:until|till|up\s+to|עד)$/iu
const FROM_DAY = /(?<!\p{L})(?:from|starting|beginning)\s*$/iu, ONWARD = /^\s*(?:onwards?(?!\p{L})|(?:and|or)\s+(?:later|after|before|earlier|on(?:wards?)?)(?!\p{L})|ו?הלאה|ואילך|והילך)/iu
export const edge = (front:string,rest:string) => AROUND.test(front) || ONWARD.test(rest) || (FROM_DAY.test(front) && /^\s*on(?!\p{L}|\s+\p{L})/iu.test(rest))
function around(op:SmartOp,text:string,today:string) {
  if (!op.day.trim() || op.until.trim() || op.period !== 'single') return false
  const said = (op.note.trim() ? text.replace(op.note.trim(),' ') : text).replace(/(?<!\p{L})ו?מ(?=(?:יום|ימי)\s)/gu,'from '), days = [...said.matchAll(DAYP)]
  return days.some((m,i)=>{
    const front = said.slice(0,m.index), rest = said.slice(m.index+m[0].length), last = days[i-1]
    return sameDay(m[0],op.day,today) && !(last && SPAN.test(said.slice(last.index+last[0].length,m.index).trim())) && edge(front,rest)
  })
}

// "Only Acme that day" names its rows and nothing else. "Acme needs only a note" and "Acme only in the morning" say something about them.
const BESIDE = /^(?:please|thanks?|and|day|that|same|did|today|nothing|else|each|both|customer|client|i|we|it|was|is|at|worked|בבקשה|תודה|באותו|יום|ביום|היום|הזה|אותו|ותו|ה?לקוח|ה?דיווח|עבדתי|עבדנו|הייתי|היינו|היה|זה)$/iu
export function onlyNamed(said:string,rows:PlanRow[],ctx:Pick<VContext,'routes'>) {
  const own = [...customerRoutes(said,ctx.routes).flatMap(r=>[r.customerName,r.alias,r.projectName,r.name]),...rows.flatMap(r=>labels(r,ctx).flat())].flatMap(toks)
  return toks(strip(said.replace(DAYP,' '))).every(w=>BESIDE.test(w) || own.some(p=>eq(w,p) || eq(w.replace(/^ו/u,''),p)))
}

async function apply(next:PlanRow[],raw:SmartOp,text:string,ctx:VContext,own:boolean):Promise<PlanRow[]> {
  if (raw.action === 'clarify') throw new Ask(GUIDE)
  if (!['add','fill','change','remove','transfer'].includes(raw.action)) {
    throw new Ask('Only the draft rows can change here: hours, a note, removing a row, moving time or adding a row. Start a new request for anything else.')
  }
  const base:SmartOp = dayLike(raw.target) ? {...raw,day:raw.day.trim() ? raw.day : raw.target,target:''} : raw
  // One day typed in the clause is the day of the command, also when the model left it out; a given day or range stays.
  const said = own ? [] : [...new Set([...clause(text,base).matchAll(DAYP)].map(m=>m[0].trim()))]
  const op:SmartOp = !base.day.trim() && !base.until.trim() && said.length === 1 ? {...base,day:said[0]} : base
  if (around(op,text,ctx.today)) throw new Ask(WHICH_DAYS)
  const target = op.target.trim(), customer = op.customer.trim(), amount = op.amount.trim()
  const have = [...new Set(next.map(r=>r.date))].sort()
  const edges = !!(op.start.trim() || op.end.trim()), fields = edges || !!amount || !!op.note.trim()
  const solo = ONLY.test(clause(text,op))
  if ((op.action === 'add' || op.action === 'fill') && !(solo && !fields)) {
    return addRows(next,op.action === 'fill' && !amount && !edges ? {...op,amount:'rest'} : op,text,ctx,have)
  }
  // Days that stay are taken out of the days, names out of the rows.
  const spared = op.action === 'remove' && !dayLike(op.exclude.replace(/(?<!\p{L})and(?!\p{L})/giu,' ')) ? op.exclude.trim() : ''
  const dates = scope(spared ? {...op,exclude:''} : op,text,ctx,have,false)
  if (op.action === 'remove' && op.exclude.trim() && !spared && dates?.length === have.length) throw new Ask(`The draft has no rows on ${op.exclude.trim()}. It covers ${list(have)}.`)
  if (op.action === 'remove') return dropRows(next,target || customer,op,dates,text,ctx,spared)
  const same = toks(target).join(' ') === toks(customer).join(' ')
  const t = target ? match(target,text,dates ? next.filter(r=>dates.includes(r.date)) : next,ctx) : []
  const c = customer && target && !same ? match(customer,text,next,ctx) : []
  if (target && customer && !same && !t.length) throw new Ask(none(target,dates))
  const sel = target || customer
  const other = op.toCustomer.trim() || (target && customer && !same && !(c.length && who(c[0],ctx) === who(t[0],ctx)) ? customer : '')
  if (op.action === 'transfer' || other) {
    // "move 13:00-14:00 from A to B" says which hour, and only an amount can move.
    const at = parseSmartTime(amount,ctx.today)
    if (edges || ((at.from || at.to) && !at.fullDay)) throw new Ask(BY_AMOUNT)
    // "move an hour to B": in a draft with one other customer the time can only come from there.
    const givers = !sel && other ? [...new Set(next.map(r=>who(r,ctx)))].filter(n=>n && !match(other,text,next,ctx).some(r=>who(r,ctx) === n)) : []
    if (givers.length === 1) return moveRows(next,op,givers[0],other,dates,text,ctx)
    if (!sel || !other) throw new Ask('Say which customer the time moves from and which one gets it.')
    return moveRows(next,op,sel,other,dates,text,ctx)
  }
  const full = !!amount && !!parseSmartTime(amount,ctx.today).fullDay
  if (sel && !edges && (amount ? full && solo : !op.note.trim())) {
    const its = match(sel,text,next,ctx,op.task)
    if (solo ? its.length && !onlyNamed(clause(text,op).replace(amount,' ').replace(FRAMING,' '),its,ctx) : !dates) throw new Ask(GUIDE)
    return onlyRows(next,op,sel,dates,text,ctx)
  }
  if (!fields) throw new Ask(GUIDE)
  return setRows(next,op,sel,dates,text,ctx)
}

// Model proposals count only when every span is literally in this turn's text.
function model(hints:DraftHints|undefined,input:string):SmartOp[]|null {
  const v2 = hints?.v2
  if (!Array.isArray(v2) || !v2.length) return null
  const src = flat(input), ops:SmartOp[] = []
  for (const raw of v2) {
    if (!raw || typeof raw !== 'object') return null
    const op:SmartOp = {...BLANK,...raw,period:raw.period || 'single'}
    for (const k of SPANS) {
      const v = typeof op[k] === 'string' ? op[k] : ''
      if (v.trim() && !src.includes(flat(v))) return null
      op[k] = v
    }
    ops.push(op)
  }
  return ops
}

// "move an hour from A to B", also with the amount behind or between the names, as "to B from A" or without the verb: how much, who
// gives and who gets. An empty giver was not named. null = no amount of time that changes hands.
const GIVE = /^(?:move|transfer|shift|ו?(?:תעביר[יו]?|להעביר|העבר|תזיז[יו]?|להזיז))(?![\p{L}])\s*(?:(?:me|us|please|לי|לנו|בבקשה)(?![\p{L}])\s*)*/iu
const HALF = word(String.raw`(?:a\s+)?half(?!\s+(?:of\s+)?(?:an?\s+)?hour)|ה?חצי(?!\s+ה?שעה)`)
const LOOSE = new RegExp(B+String.raw`(?:only|just|about|around|רק|בערך|אחת)`+E,'giu')
const SIZE = word(String.raw`\d+(?:[.:]\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?|m|שעות|דקות|דק['׳]?)|(?:חצי\s+|רבע\s+)?שעה|שעתיים`)
// "move a quarter of A to B", "one of the two hours", and, when no amount was read, "the last hour of A" or "everything but A":
// it was said how much moves, and it was not understood.
const FIRST = word(String.raw`first|ה?ראשונ(?:ה|ות|ים)|הראשון`), LAST = word(String.raw`last|ה?אחרונ(?:ה|ות|ים)|האחרון`)
const PART = word(String.raw`quarters?|thirds?|half|parts?|some|few|couple|bit|most|(?:one|two|three|four|five|six)\s+(?:of|more|hours?)|[ובלמהש]{0,2}(?:רבע|שליש(?:ים)?|חצי|מחצית|חלק|קצת|מעט|כמה|רוב|שעתיים|(?:אחת|שתיי?ם|שתי|שלוש|ארבע|חמש|שש)\s+[מה]?ה?שעות)`)
const SPOT = word(FIRST.source+'|'+LAST.source+String.raw`|hour|minutes?|another|more|extra|morning|afternoon|evening|(?:all|everything)\s+but|except|excluding|besides|[ובלמהש]{0,2}(?:שעה|דקות|עוד|יותר|נוספ(?:ת|ות)|בוקר|צהריים|ערב|חוץ|מלבד|למעט|פרט)`)
const beside = (names:string,routes:Route[]) => {
  const own = customerRoutes(names,routes).flatMap(r=>toks([r.customerName,r.alias,r.projectName,r.name].join(' ')))
  return toks(names).filter(w=>!own.includes(w)).join(' ')
}
/** Such words or numbers beside the names of customers. "Studio 54" and "First Bank" are names. */
function unread(names:string,today:string,routes:Route[],sized = false) {
  const t = parseSmartTime(names,today), rest = beside(names,routes)
  return !!(t.from || t.to || t.durationMinutes) || /(?<!\p{L})\d/u.test(rest) || PART.test(rest) || (!sized && SPOT.test(rest))
}
/** "the last hour of Acme", "half of it", "after 15:00": a part of a report. It is removed only as a whole, and "the hours of Acme" are the whole. */
const HOUR = word(String.raw`hour|minutes?|[ובלמהש]{0,2}(?:שעה|דקות)`), HOURS = word(String.raw`hours|[ובלמה]{0,2}שעות`)
function partly(names:string,today:string,routes:Route[],timed = false) {
  // "all 3 Acme reports" counts them.
  const rest = beside(parseSmartTime(names,today).remainder,routes).replace(/\d+(?=\s+\S*(?:reports|rows|entries|lines|דיווחים|שורות))/giu,'')
  return PART.test(rest) || HOUR.test(rest) || (!timed && /(?<!\p{L})\d/u.test(rest) && namesCustomer(names,routes)) || (HOURS.test(rest) && (FIRST.test(rest) || LAST.test(rest))) || /(?<!\p{L})(?:after|before|past|אחרי|לפני)\s+\d/iu.test(names)
}
/** "to A and an hour to B": more than one customer where a move knows only one. "Black and White" is one name. */
function several(names:string,routes:Route[]) {
  const said = names.split(/\s+(?:and|to|&|\+)\s+|\s+[ול][-־]?(?=\p{L})/iu).map(p=>[...new Set(customerRoutes(p,routes).map(r=>r.customerName))]).filter(v=>v.length)
  return said.some((a,i)=>said.slice(i+1).some(b=>!a.some(n=>b.includes(n))))
}
const OTHERS = new RegExp(REST.source+'|'+word(String.raw`others?|anything|whatever`).source,'giu')
type Grade = (s:string) => number
const grader = (rows:PlanRow[],ctx:Pick<VContext,'routes'>):Grade => s => Math.max(0,...rows.flatMap(r=>labels(r,ctx)[0].map(l=>rate(toks(s),l))))
function handed(c:string,today:string,grade:Grade,routes:Route[]):{amount:string;customer:string;toCustomer:string}|null {
  const verb = GIVE.exec(c), said = enWords(c.slice(verb?.[0].length ?? 0)), time = parseSmartTime(said,today)
  const part = PCT.exec(said) ?? (time.durationMinutes ? null : HALF.exec(said))
  if (time.from || time.to || (!part && !time.durationMinutes)) return null
  const rest = ' '+(part ? said.replace(part[0],' ') : time.remainder).replace(/\s+/g,' ').trim(), known = (s:string) => grade(s) > 0 || namesCustomer(s,routes)
  const marks = [...rest.matchAll(/\s(?:(from\s+|מ[-־]?)|(?:to|into)\s+|ל[-־]?)(?=[\p{L}\d])/giu)].map(m=>({from:!!m[1],at:m.index ?? 0,end:(m.index ?? 0)+m[0].length}))
  const cuts = marks.flatMap((a,i)=>[...marks.slice(i+1).filter(b=>b.from !== a.from && !rest.slice(0,a.at).replace(LOOSE,'').trim()).map(b=>{
    const names = [rest.slice(a.end,b.at).trim(),rest.slice(b.end).trim()]
    return a.from ? names : names.reverse()
  }),...(verb && !a.from && !marks.some(b=>b.from && b.at > a.at && !known(rest.slice(a.end,b.at)) && known(rest.slice(b.end))) ? [[rest.slice(0,a.at).replace(LOOSE,'').trim(),rest.slice(a.end).trim()]] : [])])
    .filter(([a,b])=>b && (a ? grade(a) > 0 : known(b)))
  const best = cuts.find(([a,b])=>grade(a) >= 100 && known(b)) ?? cuts.find(([,b])=>known(b)) ?? (verb ? cuts[0] : undefined)
  return best ? {amount:part ? part[0] : time.durationMinutes+'m',customer:best[0],toCustomer:best[1]} : null
}
// "move Orchid by an hour": later or earlier was not said, and it is never the new length. "move Orchid to 3 hours" is.
function slides(c:string,today:string) {
  const time = parseSmartTime(c,today)
  return GIVE.test(c) && !MOVE.test(c) && (!!time.durationMinutes || moreOrLess(c)) && !time.from && !time.to && !/(?:^|\s)(?:to\s+|ל[-־]?\s*)\d/iu.test(c)
}
/** Time that goes from one customer to another changes two rows; it is no correction of one. */
export const changesHands = (text:string,rows:PlanRow[],today:string,routes:Route[]) => !!handed(text,today,grader(rows,{routes}),routes)

// The model has no words for more and less: an amount beside one ("באורנים שעה יותר") is not the new length, and no report to remove.
// The rules read such a sentence, or ask. "remove Wednesday and set Acme to 3 hours" has its amount in the other part.
const LESS = word(String.raw`less|fewer|shorter|reduce|decrease|lower|cut|trim|subtract|deduct|minus|remove|off|פחות|קצר[יו]?|תקצר[יו]?|לקצר|תפחית[יו]?|להפחית|תוריד[יו]?|להוריד|הורד|תקטי(?:ן|ני|נו)|להקטין|הקטן|לקזז|תקזז[יו]?|לנכות|תנכ[היו]|להחסיר|תחסיר[יו]?`)
const ADDED = word(String.raw`add|plus|also|log|new\s+(?:report|row|one)|תוסי(?:ף|פי)|להוסיף|הוסף|ו?עוד|ו?גם`), ONCE_MORE = word(String.raw`too(?!\s+(?:long|short|much|many|late|early))|again|שוב`)
// What happened to the report, not how long it is: "I did not log an hour", and right behind or before the amount "an hour late",
// "an hour too long", "ran over an hour". "3 hours after lunch" says when.
const LAPSE = word(String.raw`missed|lost|drop(?:ped)?|knock(?:ed)?|shaved?|(?:did\s+not|didn['’]?t|never)\s+\p{L}+|ב?איחור|איחר(?:תי|נו|ה)?|הקד(?:מתי|מנו|ים|ימה)|התאר(?:ך|כה)|התקצרה?|מדי|מיותר(?:ת|ות|ים)?|תגרע[יו]?|לגרוע|ת?י?קח[יו]?|לקחת|[תה]וסיפ[יו]|הוסף|לא\s+(?:כתבתי|רשמתי|דיווחתי)`)
const BEHIND = /^\s*(?:(?:late|early|short|on\s+top|too\s+(?:long|short|much|many|late|early))(?!\p{L})|(?:up|down|למעלה|למטה)\s*$|(?:after|before|over|אחרי|לפני)\s*(?:$|(?:than|from|the\s+end|הסוף|הזמן)(?!\p{L})))/iu, AHEAD = /(?<!\p{L})(?:up|down|over|back|forward|late|early)\s*$/iu
// Words around a length: "in the evening I did 3 hours". One or two others right before the amount ("pad Orchid an hour", "Orchid jumped an hour",
// "אורנים קיבל שעה") may mean more or less, so the amount alone is not the new length.
const LENGTHY = new RegExp(B+String.raw`(?:me|us|our|the|there|ones?|an?|all|of|for|with|to|are|been|had|have|has|did|done|takes?|taken|lasted|lasts?|spent|used|ran|came|cost|required?|set|make|made|put|changed?|updated?|fix|correct(?:ion)?|adjust|round|keep|leave|let|log(?:ged)?|report(?:ed)?|record|write|mark|book|bill|charge|count|enter|track|edit|say|please|must|would|about|around|approx(?:imately)?|roughly|exactly|nearly|almost|maybe|probably|sorry|ok(?:ay)?|yes|no|so|and|also|then|well|today|yesterday|morning|noon|afternoon|evening|night|after|before|lunch|total|overall|hours?|time|duration|length|think|finally|eventually|אני|אנחנו|לי|לנו|הכו?ל|את|של|על|עם|עבור|היתה|יהיה|אמור|לקחה|ארכה?|ארך|נמשכה?|נמשך|תפסה?|השקעתי|השקענו|ישבתי|ישבנו|תשנ[היו]|לשנות|שנ[הי]|תעדכ(?:ן|ני)|לעדכן|תתק(?:ן|ני)|לתקן|תקבע[יו]?|ת?שי(?:ם|מי)|תעש[הי]|ת?רש(?:ום|מי)|ת?כת(?:וב|בי)|תדווח[יו]?|תעגל[יו]?|תשאיר[יו]?|בערך|בדיוק|כמעט|אולי|ב?סוף|סה["״]כ|בסך|סך|כן|אז|ואז|גם|סליחה|טעות|טעיתי|תיקון|בבקשה|היום|אתמול|שלשום|בבוקר|בצהריים|בערב|בלילה|אחרי|לפני|ה?צהריים|משך|אורך|זמן|שעות)`+E,'giu')
// "the Orchid meeting was about 3 hours": the word that makes it a length, whatever else is there.
const LASTED = /(?:^|\s)(?:to|for|was|were|is|are|be|been|being|did|had|took|lasted|spent|worked|ran|cost|ש?היה|היא|הוא|הי[יתו]?תה|היו|להיות|יהיה|לקחה?|ארכה?|ארך|נמשכה?|נמשך|יצאה?|עבדתי|עבדנו|עשיתי|עשינו|הייתי|היינו|השקעתי|השקענו)(?:\s+(?:me|us|for|only|just|about|around|roughly|exactly|nearly|almost|really|actually|like|maybe|רק|לי|לנו|בערך|בדיוק|כמעט|אולי|איזה))*\s*$|(?:^|\s)ל[-־]?\s*$/iu
const others = (op:SmartOp,said:string,routes:Route[]) => beside([op.note,op.target,op.customer,op.task].map(flat).filter(Boolean).reduce((t,said)=>t.replace(said,' '),said).replace(DAYP,' '),routes)
  .replace(FRAMING,' ').replace(LENGTHY,' ').match(/\p{L}{2,}/gu) ?? []
function foreign(op:SmartOp,front:string,routes:Route[]) {
  if (LASTED.test(front)) return false
  const words = others(op,front,routes)
  return words.length === 1 || words.length === 2
}
// The model gives a number alone. "Make it 3" and "until 5" are time, "2 tickets", "with 4 people" and "in room 5" are not.
const NUMBER = /^\d{1,2}(?:[.,]\d+)?$/, EDGE = String.raw`start(?:s|ed|ing)?|began|begin|end(?:s|ed|ing)?|finish(?:es|ed|ing)?|stop(?:s|ped)?|left|came|arrived|התחל(?:תי|נו|ה)|ה?התחלה|סיי?מ(?:תי|נו)|ה?סיום|ה?סוף|יצא(?:תי|נו)|הגע(?:תי|נו)|נכנס(?:תי|נו)`
const TIMELY = String.raw`(?<!\p{L})(?:(?:${EDGE}|until|till?|to|from|at|by|around|about|since|before|after|late|early|ו?עד|אחרי|לפני|[במ]?ה?שעה)(?:[\s,:]+(?:was|is|at|around|about|only|היה|הייתה|היא|הוא|רק))*[\s,:]+|ו?[במל][-־]?\s*)|[-–—]\s*`
function counts(n:string,op:SmartOp,body:string,near:string[],routes:Route[]) {
  if (op.amount.trim()) return near.some(p=>/(?<!\p{L})(?:were|are|היינו|היו)\s*$/iu.test(p.slice(0,p.indexOf(n))) || others({...op,note:''},flat(p).replace(n,' ').replace(new RegExp(ADDED.source,'giu'),' '),routes).length > 0)
  const at = new RegExp(`(?:${TIMELY})${n}(?![\\d.,]*\\d)`,'iu').exec(body)
  if (!at) return !new RegExp(String.raw`(?<![\d.,])${n}\s*(?:[ap]\.?m|o['’]?clock|(?:was|is|היה|הייתה)\s+(?:the\s+|my\s+)?(?:end|start|ה?סוף|ה?התחלה))`,'iu').test(body)
  return stray(op,body.slice(at.index+at[0].length),routes)
}
/** A word right behind the time that belongs to nothing: "30 minutes travel", "until 4 people". */
function stray(op:SmartOp,rest:string,routes:Route[]) {
  const next = /^\s+(\p{L}[\p{L}'’]*)/u.exec(rest.replace(DAYP,'. '))?.[1] ?? ''
  return !new RegExp(String.raw`^(?:${EDGE}|[ap]m|o['’]?clock|because|due|since|as|when|while|if|or|each|every|per|(?:al)?together|long|straight|max|tops|net|work|enough|thank|כי|בגלל|כש\p{L}*|אחה|ביחד|יחד|נטו|מקסימום|כל|בלבד|עבודה|מספיק(?:ות)?)$`,'iu').test(next) && others(op,flat(next),routes).length > 0
}
/** "add a break of half an hour to Orchid" adds no work, although it names a customer. "add Acme 1h lunch workshop" and "add Acme 12-13 lunch" are reports. */
function rests(c:string,today:string,routes:Route[]) {
  const own = customerRoutes(c,routes).flatMap(r=>toks([r.customerName,r.alias].join(' '))), time = parseSmartTime(c,today)
  return !time.from && !time.to && pauses(c.replace(new RegExp(ADDED.source,'giu'),' ').split(/\s+/).filter(w=>!toks(w).some(t=>own.some(p=>eq(t,p)))).join(' '),today,true)
}
// "Acme without 10-11", "add 13-14 to Acme", "Acme 13-14 too": such words right beside a clock make it a piece of the time, never the new hours.
const PIECE = /(?<!\p{L})(?:without|except(?:\s+for)?|excluding|not|minus|plus|add|another|also|remove|delete|skip|subtract|deduct|(?:take|knock)\s+off|cut|בלי|ללא|חוץ|למעט|מלבד|לא|פחות|מינוס|פלוס|עוד|גם|תוסי(?:ף|פי)|להוסיף|הוסף|תוריד[יו]?|להוריד|הורד|תמחק[יו]?|למחוק|תפחית[יו]?|להפחית|תקזז[יו]?|לקזז|תחסיר[יו]?|להחסיר)\s+(?:(?:the|from|at|hours|את|ה?שעות)\s+|[במ][-־]?\s*)*$/iu
const TOO = /^\s*(?:too|also|as\s+well|in\s+addition|גם(?:\s+כן)?|בנוסף)(?!\p{L})/iu
function piece(op:SmartOp,parts:string[]) {
  const start = flat(op.start), end = flat(op.end), first = start || end, name = flat(op.target || op.customer)
  for (const part of first ? parts.map(flat) : []) for (let i = part.indexOf(first); i >= 0; i = part.indexOf(first,i+1)) {
    const tail = part.slice(i+first.length), to = start && end ? tail.indexOf(end) : 0
    // "was 13-16, not 13-17": the other clock.
    if (to < 0 || to > 9) continue
    const [before,...after] = name ? part.slice(0,i).split(name) : [part.slice(0,i)]
    return PIECE.test(after.length ? before.replace(/(?:(?:to|from|for|of|in|on)\s+|[לבמ][-־]?\s?)$/iu,'')+' '+after.join(' ').trimStart() : before) || TOO.test(tail.slice(to+(start && end ? end.length : 0)))
  }
  return false
}
// The commands of one sentence.
const CLAUSES = /[,;\n]+|\s+(?:and|then)\s+|\s+ו(?=תשנ|תעש|תשי|תוסי|תורי|תקצ|תגד|תקט|תמח|תעב|לשנ|להו|לקצ|למח)/iu
// "no lunch on Sunday", "Monday was shorter", "delete the comment of Sunday", "Sunday is fine": the report itself stays.
const NOT_GONE = word(String.raw`comment|note|description|lunch|break|shorter|longer|earlier|later|fine|ok(?:ay)?|good|right|correct|ו?ה?הער(?:ה|ות)|ו?ה?תיאור|ו?ה?הפסקה|ו?ה?צהריים|קצר(?:ה)?|אר(?:וך|וכה)|בסדר|נכון|נכונה|טוב|ל(?:חצי|רבע|שעה|שעתיים)`)
/** What the text says about a row that the model wants to remove. "remove Acme and Orchid 14-16" is about two. */
const removal = (op:SmartOp,body:string,routes:Route[]) => {
  const name = op.action === 'remove' ? flat(op.target || op.customer || op.day) : ''
  return name ? body.split(CLAUSES).find(p=>flat(p).includes(name) && !several(p,routes)) ?? '' : ''
}
/** The model forgets the hours in "remove Acme 9-12" or "remove 9-12 on Tuesday": without them every row of Acme, or of that day, would go. */
function withHours(op:SmartOp,body:string,{today,routes}:VContext):SmartOp {
  const said = removal(op,body,routes), time = parseSmartTime(said.replace(DAYP,' '),today)
  if ((!time.from && !time.to) || time.fullDay || op.start.trim() || op.end.trim()) return op
  // "remove Sunday 9-13 and 14-17" and "remove Acme 9-12 and 14-16" are about two reports.
  const two = body.split(CLAUSES).map(p=>p === said ? '' : REMOVE.exec(p.trim())?.[1] ?? p).some(p=>/\d/.test(p) && !/\p{L}{2}/u.test(p))
  return two ? {...op,action:'clarify'} : {...op,start:time.from ?? '',end:time.to ?? ''}
}
function misread(op:SmartOp,body:string,{today,routes}:VContext,about:(op:SmartOp)=>PlanRow[]) {
  // "Acme" with another customer beside it is a move as well.
  const amount = op.amount.trim(), at = !!(op.start.trim() || op.end.trim()), swap = op.action === 'change' && !amount && !at && op.target.trim() && flat(op.customer) !== flat(op.target)
  const to = op.toCustomer.trim() || (swap ? op.customer.trim() : ''), gives = op.action === 'transfer' || !!to
  if ((amount || op.start.trim() || op.end.trim()) && (op.action === 'add' && op.customer.trim() && ADDED.test(body) ? rests(body,today,routes) : pauses(body,today))) return true
  // "Tuesday to Thursday" are days of the draft, which only the rules know: a range of the model needs dates.
  if (op.until.trim() && [op.day,op.until].some(d=>weekday(d) >= 0)) return true
  const all = body.split(CLAUSES), own = all.filter(p=>flat(p).includes(flat(amount || to))), near = own.length ? own : [body]
  const alone = op.start.trim() && op.end.trim() ? '' : op.start.trim() || op.end.trim()
  if (NUMBER.test(amount || alone) && counts(amount || alone,op,body,near,routes)) return true
  // Of "remove everything except Acme" or "all 9-12 except Tuesday" the model may give the one that stays.
  const named = [op.target,op.customer,op.day].map(flat).filter(Boolean), gone = op.action === 'remove'
  const says = (p:string,re:RegExp) => { const at = re.exec(p)?.index ?? -1; return at >= 0 && (gone && !named.length || named.some(n=>flat(gone ? p : p.slice(at)).includes(n))) }
  if (body.split(/[,;\n]+/).some(p=>says(gone && !REST.test(p) ? p.replace(REASON,' ') : p,gone ? BUT : EXCEPT)) || (gone && all.some(p=>says(p,KEEPS)))) return true
  if (ONLY.test(body) && KEEPS.test(body) && !amount && !op.start.trim() && !op.end.trim()) return true
  // New hours, another customer, or gone: not for every report when the text means one of them.
  if (gone ? !at && !op.exclude.trim() : gives ? !amount : op.action === 'change' && (!!amount || at)) {
    const name = flat(op.target || op.customer || op.day), part = gone ? removal(op,body,routes) : all.find(p=>flat(p).includes(name || flat(amount || to || op.start || op.end))) || ''
    // Without its own hours and note. What it still has of these is about one report, too: "change the Acme 14-16 to 10-12".
    const said = [op.note,op.amount,op.start,op.end].map(flat).filter(Boolean).reduce((t,v)=>{ const i = t.search(new RegExp(B+v.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+E,'u')); return i < 0 ? t : t.slice(0,i)+' '+t.slice(i+v.length) },flat(part.replace(DAYP,' ')))
    const getter = to ? [...toks(to),...customerRoutes(to,routes).flatMap(r=>toks([r.customerName,r.alias,r.projectName,r.name].join(' ')))] : []
    if (picks(said,about(op),part,{routes},getter)) return true
  } else if (op.action === 'change' && op.note.trim()) {
    const name = flat(op.target || op.customer), part = (name && all.find(p=>flat(p).includes(name))) || '', rows = part ? about(op) : []
    if (rows.length > 1 && ONE_OF.test(toks(flat(part).replace(flat(op.note),' ')).filter(t=>!rows.every(r=>labels(r,{routes}).flat().flatMap(toks).some(p=>eq(t,p)))).join(' '))) return true
  }
  // All of a customer goes only when nothing says how much: "move a quarter of A to B".
  if (gives) return !amount && near.some(p=>{
    // "Acme 9-12 was Studio 54": the hours that its report has already only say which one.
    const t = parseSmartTime(p.replace(DAYP,' '),today), its = swap && t.from && t.to ? about(op) : []
    return !(its.length > 0 && its.every(r=>r.from === t.from && r.to === t.to)) && unread(p.replace(DAYP,' '),today,routes)
  })
  if (op.action === 'change' && (amount || (op.start.trim() && op.end.trim())) && body.split(SEP).some(p=>oneMore(p.trim()) && flat(p).includes(flat(amount || op.start)))) return true
  if (!amount && op.action === 'change') return piece(op,all)
  if (!amount) {
    if (op.action !== 'remove') return false
    const said = removal(op,body,routes), plain = said.replace(DAYP,' '), time = parseSmartTime(plain,today)
    return SIZE.test(enWords(plain)) || NOT_GONE.test(said) || partly(plain,today,routes,at) || (!at && !time.fullDay && !!(time.from || time.to))
  }
  return op.action === 'remove' || near.some(p=>{
    if (slides(p,today)) return true
    const name = flat(op.target || op.customer), [front,...tail] = flat(p).split(flat(amount)), rest = tail.join(' ')
    // "cut Orchid down to 3 hours", "תעלה באורנים ל-5 שעות": behind "to" the amount is the new length.
    const minus = /(?:^|\s)(?:[-−]|not\s*|never\s*|לא\s*)$/u.test(front), by = moreOrLess(p) || minus || (LESSER.test(p) && !(tail.length === 1 && /(?:^|\s)(?:to\s+|ל[-־]?\s*)$/iu.test(front)))
    // "an hour of Orchid was a break"
    const aside = LAPSE.test(p) || AHEAD.test(front) || BEHIND.test(rest) || (!!name && rest.replace(/^\s*(?:(?:out\s+)?of|from|מתוך|מ[-־]?)\s*(?:the\s+)?/u,'\n').startsWith('\n'+name))
    if (op.action === 'change') return by || aside || foreign(op,front,routes) || stray(op,rest,routes)
    // "Orchid 3 hours" and nothing else is the length of the row that is there, no second one.
    // "Acme was an hour later", "shorten Acme to 2 hours".
    return LESS.test(p) || minus || (!ADDED.test(p) && !ONCE_MORE.test(p) && (aside || /(?<!\p{L})(?:later|earlier|מאוחר|מוקדם)(?!\p{L})/u.test(p) || (!!name && /(?:^|\s)(?:to\s+|ל[-־]?\s*)$/u.test(front)) || (foreign(op,front,routes) && about(op).length > 0) || (!by && !!name && !op.start.trim() && !op.end.trim() && !/\p{L}{2}|\d/u.test(strip((front+' '+rest).replace(name,' ').replace(DAYP,' ').replace(FRAMING,' '))) && about(op).length > 0)))
  })
}

const hoursOf = (op:SmartOp) => (op.action === 'change' || op.action === 'add') && !!op.start.trim() && !!op.end.trim()
// "9-12, actually 9-13": the second hours take the place of the first.
const BACK = /^(?:actually|sorry|oops|correction|but|only|בעצם|סליחה|טעיתי|אבל|רק)(?!\p{L})/iu
const TO_IT = /(?:\d\s?h|hours?|hrs?|min(?:ute)?s?|\dm|שעה|שעתיים|שעות|דקות|דק['׳]?|חצי|רבע)\s+(?:to\s+|ל[-־]?\s?(?=\p{L}))/iu
// A clause with a verb of its own is no more of the "add" before it: "…, change Orchid to 18-19".
const ANEW_VERB = word(String.raw`change|set|make|update|move|shift|should|was|were|is|be|only|instead|now|תשנה|תשני|לשנות|תעדכן|תעדכני|לעדכן|תעביר|תעבירי|להעביר|תזיז|תזיזי|להזיז|היה|היו|צריך|רק|עכשיו`)
const HELD = 'heldnote'
// Model-unavailable fallback: one simple command per clause, nothing guessed.
function local(typed:string,today:string,grade:Grade,routes:Route[],there:(op:SmartOp)=>PlanRow[]):SmartOp[] {
  const out:SmartOp[] = []
  // "add Orchid 13-15, note: call with Ron, Dana": the words behind the mark are the comment of the last command, to the end.
  const {body,note,more:lines} = cutNote(typed), held = !!note && !lines
  const input = held ? body+' note: '+HELD : typed
  const more:string[][] = [], every:SmartOp[] = [], next = new Map<SmartOp,SmartOp>()
  let carry:string[] = [], alone = false, on:string[] = [], back = false
  const names = (rows:PlanRow[]) => [...new Set(rows.map(r=>labels(r,{routes})[0][0] ?? ''))]
  const same = (a:SmartOp,b:SmartOp) => {
    const x = there(a), y = there(b), of = (op:SmartOp) => customerRoutes(op.customer,routes).map(r=>r.customerName).join() || flat(op.customer)
    return x.length ? a.action === 'change' && x.length === y.length && x.every(r=>y.includes(r)) : !y.length && !!b.customer && a.day === b.day && of(a) === of(b)
  }
  // "מיום שלישי עד יום חמישי" is "יום שלישי עד יום חמישי".
  for (const typed of input.replace(/(חוץ\s+מ|מלבד\s+מ)[-־]?(?=יום\s)/gu,'$1 ').replace(/(?<!\p{L})מ(?=יום\s+\p{L}+['׳]?\s+עד\s)/gu,'').split(SEP)) {
    const days:string[] = [], at = [...typed.matchAll(DAYP)], end = at[at.length-1]
    const gaps = at.slice(1).map((m,i)=>typed.slice(at[i].index+at[i][0].length,m.index).trim()), days2 = at.map(m=>weekday(m[0]))
    const both = gaps.every(g=>/^(?:and(?:\s+on)?|or|&|\+|ו?את|ו[-־]?|או)?$/iu.test(g)), range = gaps.length === 1 && days2[0] >= 0 && days2[1] > days2[0] && /^(?:[-–—]|to|until|till|through|עד)$/iu.test(gaps[0])
    if (at.length > 1 && !both && !range && days2.some(d=>d >= 0)) throw new Ask(GUIDE)
    // "all 9-12 except Tuesday", "remove Acme but not on Tuesday": these days are left out of the change.
    const front = typed.slice(0,at[0]?.index), kept = at.length ? front.replace(SPARED,' ') : front, tail = end && /[\p{L}\p{N}]/u.test(typed.slice(end.index+end[0].length).replace(/\([^)]*\)/g,' '))
    const off = kept !== front && (!tail || !/(?<!(?:but|אבל)\s+)(?<!\p{L})(?:not|לא)(?:\s+(?:the|for))?\s*$/iu.test(front)), lead = off ? kept : front
    // "all except Tuesday 9-12" is about the others. "all 9-12 except Tuesday 9-14" and "not Tuesday 9-12" say more than one thing.
    if (off && tail && (!/\p{L}/u.test(kept) || /[\p{L}\p{N}]/u.test(strip(kept)))) throw new Ask(STAYS)
    const part = at.length > 1 && (both || range) ? lead+' '+typed.slice(end.index+end[0].length) : off ? lead+typed.slice(at[0].index) : typed
    const typedPart = part.replace(/\((?:each day|in total|all \p{L}+)\)/giu,' ').replace(DAYP,m=>(days.push(m.trim()),' '))
      .replace(/[()]/g,' ').replace(/\s+/g,' ').trim().replace(ASKED,'')
    const also = AGAIN.test(typedPart)
    let c = plainer(typedPart,true).replace(LEADIN,'').replace(AGAIN,'')
      .replace(/\bhalf\s+(?:an\s+)?hour\b/iu,'30 minutes').replace(/\b(?:an?|one)\s+hour\b/iu,'1 hour')
    const iso = days.find(d=>/\d{4}-\d\d-\d\d/.test(d))
    const spared = off ? (iso ? [iso] : range ? ENW.slice(days2[0],days2[1]+1) : at.map(m=>m[0].trim())) : []
    let said = off ? carry : iso ? [iso] : range ? ENW.slice(days2[0],days2[1]+1) : both ? [...new Set([...carry,...at.map(m=>m[0].trim())])] : [days[0]]
    const day = said[0] ?? ''
    carry = []
    back ||= BACK.test(typedPart)
    if (!/[\p{L}\p{N}]/u.test(c)) {
      // A clause with only a day belongs to the command before it, or to the next one.
      const last = out[out.length-1], of = last ? [last.day,...more[more.length-1]].filter(Boolean) : said.filter(Boolean)
      if (off && of.length) {
        // "Monday to Wednesday 9-12, not Tuesday" passes over that day. "Thursday 9-12, not Wednesday" only says which day is meant.
        const left = of.filter(d=>!spared.some(s=>sameDay(d,s,today)))
        if (!left.length || (left.length === of.length && word(LEFT_OUT).test(typed))) throw new Ask(STAYS)
        // "Orchid was on Wednesday, not Tuesday" is about the date of a report.
        if (last?.action === 'change' && !last.start && !last.end && !last.amount && !last.note) throw new Ask(GUIDE)
        if (last) { last.day = left[0]; more[more.length-1] = left.slice(1) }
        else carry = left
      } else if (off && last) {
        if (last.exclude && !dayLike(last.exclude.replace(/ and /g,' '))) throw new Ask(STAYS)
        last.exclude = [last.exclude,...spared].filter(Boolean).join(' and ')
      }
      // "not Tuesday", "חוץ מיום שלישי": nothing but a day that is taken out.
      else if (off) { alone ||= !last && EXCEPT.test(typed); out.push({...BLANK,action:'remove',day:spared[0]}); more.push(spared.slice(1)) }
      else if (day && last && !last.day) { const of = next.get(last) ?? last; of.day = day; more[out.indexOf(of)] = said.slice(1) }
      else carry = said
      continue
    }
    const op:SmartOp = {...BLANK,day,exclude:spared.join(' and ')}
    const time = parseSmartTime(c,today), pct = PCT.exec(c)?.[0] ?? ''
    // What stays are customers or days. "everything except Acme on Tuesday" can mean two things.
    const stays = (gone:string,names:string,behind:boolean) => {
      const named = /\p{L}{2}|\d/u.test(names)
      if (time.from || time.to || (at.length ? named === behind : !named)) throw new Ask(ONE_GONE)
      out.push({...op,action:'remove',customer:gone,...(named ? {exclude:names} : {day:'',exclude:said.join(' and ')})})
      more.push(named ? said.slice(1) : [])
    }
    // "סה"כ 40 שעות" for five days: a total can be more than one day has.
    const sumOf = !time.from && !time.to && !time.durationMinutes && TOTAL.test(c) ? /(?<![\d.])(\d{2,3})(?:\.(\d))?\s*(?:hours?|hrs?|h|שעות)(?![\p{L}])/iu.exec(c) : null
    if (sumOf) { out.push({...op,amount:Math.round(Number(sumOf[1]+'.'+(sumOf[2] ?? '0'))*60)+'m',customer:strip(c.replace(sumOf[0],' '))}); more.push(said.slice(1)); continue }
    const free = !time.from && !time.to && !time.durationMinutes && !time.fullDay && !pct
    let m:RegExpExecArray|null
    // "there was a break of half an hour" does not say that it comes off. "add Acme 1h lunch talk" is a report.
    if ((ADD.test(c) || also) && customerRoutes(c,routes).length ? rests(c,today,routes) : pauses(c,today)) throw new Ask(MORE_OR_LESS)
    if (time.from && time.to) c = c.replace(/^another(?=\s)/iu,'add')
    // "keep only 3 hours of Acme" is the new length. "keep only Acme 9-12" may be the row with these hours.
    if (KEEP.test(c) && ONLY.test(c) && (time.from || time.to)) throw new Ask(ONE_GONE)
    if (time.durationMinutes && !time.from && !time.to && !NOTE.test(c)) c = KEEP.exec(c)?.[1] || c
    // More or less of what is there is no new total, and "remove an hour from Acme" removes no row.
    if (time.durationMinutes && !time.from && !time.to && !MOVE.test(c) && !ADD.test(c) && LESSER.test(c)) {
      // "another 2 hours Orchid": a customer the draft does not have yet gets a row of its own.
      const plain = c.replace(EXTRA,' ').replace(/\s+/g,' ').trim(), who = strip(parseSmartTime(plain.slice(0,NOTE.exec(plain)?.index),today).remainder)
      if (!ANOTHER.test(c) || !/\p{L}/u.test(who) || grade(who) || !namesCustomer(who,routes) || !onlyName(who,today,routes)) throw new Ask(MORE_OR_LESS)
      c = 'add '+plain
    }
    const plain = c.slice(0,NOTE.exec(c)?.index), except = REMOVE.test(c) ? null : EXCEPT.exec(plain), staying = except ? plain.slice(except.index+except[0].length) : ''
    if (staying && (grade(staying) > 0 || namesCustomer(staying,routes))) {
      // "remove everything, except Acme"
      const last = out[out.length-1]
      if (last?.action !== 'remove' || last.exclude || day || /[\p{L}\p{N}]/u.test(plain.slice(0,except?.index))) throw new Ask(STAYS)
      last.exclude = strip(staying)
      continue
    }
    // "move Acme to מרגנית", "תעביר את Acme למרגנית": all of one customer of the draft goes to the other.
    const all = free && !NOTE.test(c) ? WHOLE.exec(c)?.[1] : '', pairs = all ? [...all.matchAll(/\s+(?:to\s+|into\s+|ל[-־]?)(?=\S)/giu)].map(x=>[all.slice(0,x.index).trim(),all.slice((x.index ?? 0)+x[0].length).trim()]) : []
    const pair = pairs.find(([a,b])=>grade(a) > 0 && /\p{L}/u.test(b) && (grade(b) > 0 || namesCustomer(b,routes)))
    const given = NOTE.test(c) ? null : handed(c,today,grade,routes)
    if (!given && slides(c,today)) throw new Ask(handed(c.slice(0,NOTE.exec(c)?.index),today,grade,routes) ? GUIDE : WHICH_WAY)
    if (pair && /^בין\s/u.test(all ?? '') && grade(pair[1]) > 0) throw new Ask(GUIDE)
    if (given) Object.assign(op,{action:'transfer',...given})
    else if (pair) Object.assign(op,{action:'transfer',customer:pair[0],toCustomer:pair[1]})
    else if ((m = MOVE.exec(c))) {
      // "from A to B": prefer the cut that leaves a customer of the draft on the left.
      const tail = m[2], cuts = [...tail.matchAll(/\s+(?:to\s+|ל[-־]?)(?=\S)/giu)]
      const left = (x:RegExpMatchArray) => tail.slice(0,x.index ?? 0)
      const cut = cuts.find(x=>grade(left(x)) >= 100) ?? cuts.find(x=>grade(left(x)) > 0) ?? cuts[0]
      if (!cut) throw new Ask('Say which customer the time moves from and which one gets it.')
      Object.assign(op,{action:'transfer',amount:m[1].trim(),customer:left(cut).trim(),toCustomer:tail.slice((cut.index ?? 0)+cut[0].length).trim()})
    } else if ((m = REMOVE.exec(c))) {
      // "תוריד שעה מאורנים ותוסיף שעה לגלים" and "remove the last hour of Acme" take time off, they remove no report.
      if (SIZE.test(enWords(m[1]))) throw new Ask(MORE_OR_LESS)
      const but = BUT.exec(m[1]), names = but ? strip(m[1].slice(but.index+but[0].length).replace(DRAFT,' ').replace(KEEPS,' ')) : ''
      // "remove Acme because it was not mine" leaves nothing out.
      if (but && (!/^(?:(?:is|are)n['’]?t|not|ש?לא)$/iu.test(but[0]) || (/\p{L}{2}|\d/u.test(names) ? grade(names) > 0 || namesCustomer(names,routes) : at.length))) {
        stays(strip(m[1].slice(0,but.index).replace(DRAFT,' ').replace(OTHERS,' ')),names,!!end && BUT.test(typed.slice(0,end.index)))
        continue
      }
      if (several(m[1],routes)) throw new Ask(ONE_GONE)
      if (partly(m[1],today,routes)) throw new Ask(/\d/.test(m[1]) ? NOT_ALL : MORE_OR_LESS)
      Object.assign(op,{action:'remove',start:time.from ?? '',end:time.to ?? '',customer:strip((time.from || time.to ? parseSmartTime(m[1],today).remainder : m[1]).replace(DRAFT,' '))})
    }
    // "no Tuesday": nothing but a day that is taken out.
    else if (day && /^(?:not|no|except(?:\s+for)?|excluding|but\s+not|אבל\s+לא|לא|חוץ(?:\s+מ)?|למעט|מלבד)[-־\s]*$/iu.test(c)) op.action = 'remove'
    else if ((m = ADD.exec(c))) {
      const p = parseSmartTime(m[1],today), mark = NOTE.exec(p.remainder)
      if (p.warnings.length) throw new Ask(p.warnings[0])
      const head = mark ? p.remainder.slice(0,mark.index) : p.remainder
      const amount = pct || ((p.from && p.to) || !p.durationMinutes ? (free && REST.test(head) ? 'rest' : '') : p.durationMinutes+'m')
      Object.assign(op,{action:'add',start:p.from ?? '',end:p.to ?? '',amount,
        customer:strip(head.replace(PCT,' ').replace(new RegExp(REST.source,'giu'),' ')),
        note:mark ? p.remainder.slice(mark.index+mark[0].length).trim() : ''})
    } else if (free && ONLY.test(c) && (m = KEEP.exec(c))) { stays('',strip(m[1]),/\p{L}/u.test(typed.slice(0,end?.index))); continue }
    else if (free && ONLY.test(c)) op.customer = strip(c)
    else {
      const mark = NOTE.exec(c), head = mark ? c.slice(0,mark.index) : c
      if (pct) Object.assign(op,{amount:pct,customer:strip(head.replace(PCT,' '))})
      else {
        // The existing edit reader supplies the time or comment; the draft rows are found here.
        const it = detectReportIntent(c,today,EDIT)
        if (it.kind !== 'edit') throw new Ask(GUIDE)
        const noted = it.instruction.startsWith('comment: '), p = parseSmartTime(noted ? '' : it.instruction,today)
        // One small clock as it was typed, so that "עד 3" is the afternoon.
        const typedClock = (t:string|null,limit:string) => t && !(p.from && p.to) && t < limit && !/(?<!\d)0\d/.test(c) ? t.replace(/^0/,'') : t ?? ''
        Object.assign(op,{start:typedClock(p.from,'06:00'),end:typedClock(p.to,'07:00'),amount:(p.from && p.to) || !p.durationMinutes ? '' : p.durationMinutes+'m',
          note:noted ? it.instruction.slice(9).trim() : p.remainder.trim(),customer:strip(parseSmartTime(head,today).remainder).replace(/^(?:it|this|that|זה|אותו)$/iu,'')})
        // One clock beside an end verb is the end; with a start verb too it is unclear, and it is never guessed.
        if (op.start && !op.end && ENDV.test(c)) {
          if (BEGV.test(c)) throw new Ask('Is that time the new start or the new end? Say "start at …" or "end at …".')
          Object.assign(op,{start:'',end:op.start})
        }
        const last = out[out.length-1]
        // "move from A to B, an hour"
        if (last?.action === 'transfer' && !last.amount && op.amount && !day && !op.customer && !op.note && !op.start && !op.end) { last.amount = op.amount; continue }
        if (!day && !op.customer && last && (last.action === 'change' || last.action === 'add') && !EACH.test(c) && !REST.test(c)) {
          if (op.note && !op.start && !op.end && !op.amount && !last.note) { last.note = op.note; continue }
          if (!op.note && !op.amount && !last.amount && !(op.start && last.start) && !(op.end && last.end)) { Object.assign(last,{start:last.start || op.start,end:last.end || op.end}); continue }
        }
        if (also && op.customer && (op.amount || (op.start && op.end)) && !grade(op.customer)) op.action = 'add'
        // "וגם 13-15", "on Sunday also 14-16", "new report Orchid 17-18": one more report, and the hours that are there stay. "Also Orchid 13-16"
        // beside 13-17 are its new hours, and "also Monday 9-12" stays the same change for that day.
        // "add an hour to Acme, 2 hours to Orchid", "add 18-19 to Acme, 19-20 to Orchid": both are added. "…, Orchid 14-17" beside 13-17 is its new time.
        else if (last?.action === 'add' && op.customer && !ANEW_VERB.test(c) && (op.amount ? TO_IT.test(c) : op.start && op.end && !there(op).some(r=>!timed(r) || (r.from < op.end && op.start < r.to))) && (grade(op.customer) || namesCustomer(op.customer,routes))) op.action = 'add'
        else if (oneMore(typedPart) && (op.amount || (op.start && op.end)) && (op.customer || !at.length || !oneMore(front.trim()) || front.trim().replace(ONE_MORE,'').trim() || !there(op).length)) {
          const rows = there(op), known = names(rows), customer = op.customer || (day && known.length === 1 ? known[0] : '')
          const near = customer ? rows.filter(r=>!timed(r) || (r.from < op.end && op.start < r.to)) : []
          if (/new|חדש/iu.test(ONE_MORE.exec(typedPart)?.[0] ?? '') || (op.amount ? !!day && !rows.length : !near.length)) Object.assign(op,{action:'add',customer})
          else if (op.amount ? last?.action !== 'change' || !op.customer : near.some(r=>!timed(r) || (r.from < op.start && r.to < op.end) || (r.from > op.start && r.to > op.end))) throw new Ask(op.amount ? MORE_OR_LESS : WHOLE_TIME)
        }
      }
    }
    if (op.action === 'transfer') {
      if (several(op.customer,routes) || several(op.toCustomer,routes)) throw new Ask(ONE_MOVE)
      if ((!op.customer || grade(op.customer) > 0) && unread(op.customer+' '+op.toCustomer,today,routes,!!given)) throw new Ask(BY_AMOUNT)
    }
    // "add an hour to Acme and Orchid", "… and take an hour from Orchid". In "prepare and deploy for Orchid" the second name is about the work.
    if (op.action === 'add' && several(op.customer,routes) && (LESSER.test(op.customer) || onlyNamed(op.customer.replace(FRAMING,' '),[],{routes}))) throw new Ask(ONE_CHANGE)
    // As in a new sentence, a day counts for what stands behind it: "Sunday Acme 9-11, Orchid 13-16". One at the end counts for the hours before it, too.
    const whole = EACH.test(typed) || REST.test(c.replace(ALL_DAY,' ')), last = out[out.length-1], behind = end ? typed.slice(end.index+end[0].length) : ''
    const closes = !!day && !off && !back && op.action !== 'remove' && /[\p{L}\p{N}]/u.test(front.replace(LEADIN,'').replace(AGAIN,'')) && !/[\p{L}\p{N}]/u.test(behind.slice(0,NOTE.exec(behind)?.index))
    const goes = !!last && !whole && !op.customer && !ADD.test(c) && (!day || (closes && !last.day)) && (last.action === 'change' || last.action === 'add')
    // A customer whose only reports are on other days is still found there.
    const lies = (o:SmartOp,days:string[]) => o.action === 'add' || !o.customer || days.some(day=>there({...o,day}).length) || !there(o).length
    if (whole) every.push(op)
    else if (!day && !spared.length && on.length) { if (lies(op,on)) { op.day = on[0]; said = on } }
    else if (closes) for (let k = out.length-1; k >= 0 && !out[k].day && !out[k].exclude && !every.includes(out[k]) && (out[k].action === 'change' || out[k].action === 'add'); k--) if (lies(out[k],said)) { out[k].day = day; more[k] = said.slice(1) }
    if (day && !off) on = op.action === 'remove' && !op.customer ? [] : said
    // "Sunday 4 hours, 13-17" says it twice, "9-12, 2 hours" says two things.
    if (goes && op.action === 'change' && (op.amount || last.amount) && [last,op].every(o=>hoursOf(o) || /^\d+m$/.test(o.amount))) {
      const size = (o:SmartOp) => hoursOf(o) ? mins(o.end)-mins(o.start) : parseInt(o.amount)
      if (!back && size(op) !== size(last)) throw new Ask(WHOLE_TIME)
      if (back || hoursOf(op)) Object.assign(last,{start:op.start,end:op.end,amount:op.amount})
      back = false
      continue
    }
    // "9-12, 13-15", "Acme 9-12, Orchid 13-17, Acme 18-19": all of these hours were said, so each is a report. "9-12, actually 9-13" corrects the first.
    const first = !hoursOf(op) || ADD.test(c) ? undefined : goes && hoursOf(last) ? last : out.find(o=>hoursOf(o) && same(o,op)), again = back || RESET.test(typedPart)
    back = false
    if (first && again) { Object.assign(first,{start:op.start,end:op.end,note:op.note || first.note}); continue }
    if (first) {
      if (out.some(o=>hoursOf(o) && o.start < op.end && op.start < o.end && (o === first || same(o,first)))) throw new Ask(WHOLE_TIME)
      op.action = 'add'
      next.set(op,next.get(first) ?? first)
    }
    out.push(op)
    more.push(said.slice(1))
  }
  // "9-12 Monday, Tuesday": what is left over belongs to the last command.
  if (carry.length && more.length) more[out.indexOf(next.get(out[out.length-1]) ?? out[out.length-1])].push(...carry)
  // One more report goes to the days and the customer of the first, and never to a report that the same sentence removes.
  const days = (op:SmartOp) => [op.day,...more[out.indexOf(op)]], rowsAt = (op:SmartOp) => days(op).flatMap(day=>there({...op,day})), gone = out.filter(o=>o.action === 'remove').flatMap(rowsAt)
  next.forEach((first,op)=>{
    const rows = rowsAt(first).filter(r=>!gone.includes(r)), dates = rows.length ? [...new Set(rows.map(r=>r.date))] : days(first), known = names(rows)
    Object.assign(op,{day:dates[0],exclude:'',customer:op.customer || first.customer || (known.length === 1 ? known[0] : '')})
    more[out.indexOf(op)] = dates.slice(1)
  })
  // "except Tuesday, all 9-12"
  if (alone && out.length > 1) throw new Ask(STAYS)
  if (held && !out.some(op=>op.note.includes(HELD))) throw new Ask(GUIDE)
  return out.flatMap((op,i)=>[op,...more[i].map(day=>({...op,day}))]).map(op=>({...op,note:op.note.replace(HELD,()=>note)}))
}

// Every changed or new row must be a valid same-day row before the draft is replaced.
function check(rows:PlanRow[],old:PlanRow[]) {
  for (const r of rows) {
    if (old.includes(r)) continue
    const ok = timed(r) ? r.from < r.to : r.from === '' && r.to === '' && Number.isInteger(r.durationMinutes) && len(r) > 0 && len(r) < 1440
    if (!ok || !/^\d{4}-\d{2}-\d{2}$/.test(r.date) || /\[HRS-PM:|[\r\n]/i.test(r.comment)) {
      throw new Ask(`That gives an invalid row on ${r.date}. Use a start and end on the same day.`)
    }
    const over = (a:PlanRow,b:PlanRow) => a !== b && a.date === b.date && !!a.routeId && a.routeId === b.routeId && timed(a) && timed(b) && a.from < b.to && b.from < a.to
    // On a full day the app itself lays reports of one task over each other, and a change goes on from there.
    const hit = rows.find(o=>over(o,r) && !(o as {loose?:boolean}).loose && !(r as {loose?:boolean}).loose)
    if (hit) throw new Ask(`${r.date}: ${r.from}–${r.to} overlaps ${hit.from}–${hit.to} of the same task. Give different hours.`)
  }
}

/** The changed draft with a line about it, or the reason why it cannot stand. */
export function changed(next:PlanRow[],rows:PlanRow[],partly = false):VResult {
  try { check(next,rows) } catch (e) { return {question:e instanceof Error ? e.message : GUIDE} }
  return {rows:next,message:`Draft updated: ${rows.length} → ${next.length} rows, ${hours(sum(rows))} → ${hours(sum(next))}.`+
    (partly ? ' Part of the request already matched the draft.' : '')+' Review every row before logging.'}
}

/** "only Acme 9-17" beside Orchid 13-17: these hours would count twice, and nobody said that Orchid goes. */
export function crowded(next:PlanRow[],rows:PlanRow[],said:string,ctx:VContext):VResult|null {
  const old = (r:PlanRow) => rows.some(o=>alike([o],[r])), meet = (a:PlanRow,b:PlanRow) => timed(a) && timed(b) && a.date === b.date && a.from < b.to && b.from < a.to
  const left = ONLY.test(said) ? next.filter(o=>old(o) && next.some(r=>!old(r) && who(r,ctx) !== who(o,ctx) && meet(r,o) && !rows.some(x=>who(x,ctx) === who(r,ctx) && meet(x,o)))) : []
  if (!left.length) return null
  // "only Acme all day" leaves no room for anybody else.
  if (parseSmartTime(said.replace(DAYP,' '),ctx.today).fullDay) return changed(next.filter(r=>!left.includes(r)),rows)
  const names = [...new Set(left.map(r=>who(r,ctx)))], known = names.every(Boolean), all = names.join(' and ')
  return {question:`There are ${known ? `hours of \u2068${all}\u2069` : 'other hours'} in that time too. Remove them, or say it without “only” to keep both.`,
    choices:known ? [{label:'Remove '+all,answer:left.map(r=>`, remove ${who(r,ctx)} on ${r.date}`).join('')}] : []}
}

export async function reviseV2(text:string,hints:DraftHints|undefined,ctx:VContext,rows:PlanRow[]):Promise<VResult> {
  const input = plainText(text).replace(/[^\S\n]+/g,' ').trim()
  try {
    if (!rows.length) throw new Ask('There is no draft to change yet. Describe the hours to log first.')
    if (!input) throw new Ask(GUIDE)
    if (/\[HRS-PM:/i.test(input)) throw new Ask('Internal tags cannot be part of a draft change. Describe the change in plain words.')
    const grade = grader(rows,ctx)
    const {body,note:marked} = cutNote(input)
    const proposed = model(hints,input)?.map(op=>withHours(op,body,ctx))
    // "... to A and an hour to B" with only the first of the two moves: a customer of the text is in no answer.
    const called = (s:string) => customerRoutes(s,ctx.routes).map(r=>r.customerName), single = proposed?.length === 1 && proposed[0].toCustomer.trim() ? proposed[0] : null
    // The rows that the draft already has for the customer of an answer, on its day when it names one.
    const about = (op:SmartOp) => {
      try {
        const days = scope(op,body,ctx,[...new Set(rows.map(r=>r.date))].sort(),false), pool = days ? rows.filter(r=>days.includes(r.date)) : rows, name = op.target.trim() || op.customer.trim()
        return name || !['remove','change'].includes(op.action) ? match(name,body,pool,ctx,op.task) : pool
      } catch { return [] }
    }
    // The customer has a row in the draft already, on the day of the answer when it names one.
    const there = (op:SmartOp) => {
      try {
        const days = scope(op,body,ctx,[...new Set(rows.map(r=>r.date))].sort(),false), on = days ? rows.filter(r=>days.includes(r.date)) : rows
        if (op.customer.trim()) return match(op.customer,body,on,ctx)
        // "9-12, 13-15 Acme": the customer that the sentence names.
        try { return lone(on,body,ctx) } catch { return on }
      } catch { return [] }
    }
    // "remove Acme, except on Tuesday": what stays is in no answer. "Thursday, not Wednesday" is in the one that has Thursday.
    const told = (proposed ?? []).reduce((t,o)=>o.note.trim() ? t.replace(o.note.trim(),' ') : t,body), spared = [...told.matchAll(DAYP)].filter(m=>SPARED.test(told.slice(0,m.index))).map(m=>m[0])
    const kept = (o:SmartOp) => !!o.exclude.trim() || (spared.length > 0 && !!o.day.trim() && !o.until.trim() && o.period === 'single' && !spared.some(d=>sameDay(d,o.day,ctx.today)))
    const whose = (o:SmartOp) => flat([o.day,o.target || o.customer].join(' '))
    const parts = told.split(/\s(?:and|&|\+)\s|\sו(?=\p{L})/iu), adds = () => { try { return local(input,ctx.today,grade,ctx.routes,there).every(o=>o.action === 'add') } catch { return false } }
    // "Acme 2 hours slides", and the answer has only the comment. The hours of the row that it changes only say which one.
    // "2 hours" is no comment, "the comment is 2 hours with Dana" is one.
    const noted = proposed?.some(o=>SIZE.test(enWords(o.note))) && !/(?<!\p{L})(?:comment|note|description|ל?ה?הערה|ל?ה?תיאור)(?!\p{L})/iu.test(body)
    const rest = (proposed ?? []).reduce((t,o)=>o.action === 'remove' ? t.replace(removal(o,body,ctx.routes) || t,' ') : t,noted ? body : told).replace(DAYP,' '), said = parseSmartTime(rest,ctx.today)
    const which = (r:PlanRow) => said.from || said.to ? r.from === (said.from ?? r.from) && r.to === (said.to ?? r.to) : r.durationMinutes === said.durationMinutes
    const lost = (!!(said.from || said.to || said.durationMinutes) || SIZE.test(enWords(rest))) && !proposed?.some(o=>{ if ([o.amount,o.start,o.end].some(v=>v.trim())) return true; const its = there({...o,customer:o.target}); return its.length > 0 && its.every(which) })
    const own = !proposed || lost || proposed.some(o=>o.action === 'clarify' || misread(o,body,ctx,about)) || ((spared.length > 0 || EXCEPT.test(told)) && !proposed.some(kept)) ||
      // "note: demo" is in no answer.
      (!!marked && !proposed.some(o=>o.note.trim() || o.action === 'remove')) ||
      // Two commands with hours for the same report, or a day in only one of them: the rules know what stands behind what.
      proposed.some((o,i)=>hoursOf(o) && proposed.slice(0,i).some(p=>hoursOf(p) && (!whose(o) || !whose(p) || (o.action === 'change' && whose(o) === whose(p))))) ||
      (!EACH.test(body) && !REST.test(body) && proposed.some(o=>o.day.trim() && (o.action !== 'remove' || o.target.trim() || o.customer.trim())) && proposed.some(o=>!o.day.trim() && !o.until.trim() && !o.exclude.trim() && o.period === 'single')) ||
      (!!single && called(body).some(n=>!called([single.customer,single.target,single.toCustomer].join(', ')).includes(n))) ||
      // "add an hour to Acme and Orchid", and the answer knows only Acme. "add 18-19 to Acme, 19-20 to Orchid", and it gives Orchid a new time.
      (proposed.length === 1 && parts.length > 1 && parts.flatMap(called).some(n=>!called([proposed[0].customer,proposed[0].target,proposed[0].toCustomer,proposed[0].exclude].join(', ')).includes(n))) ||
      (proposed.some((o,i)=>o.action === 'change' && proposed[i-1]?.action === 'add') && adds()) ||
      proposed.some(o=>{
        const gets = o.toCustomer.trim() || (o.action === 'change' ? o.customer.trim() : '')
        return !!gets && !o.amount.trim() && there({...o,customer:gets}).length > 0 && (SWAP.test(body) || proposed.some(p=>p !== o && called(p.target).length > 0 && called(p.target).join() === called(gets).join() && called(p.toCustomer || p.customer).join() === called(o.target).join()))
      }) ||
      (changesHands(body,rows,ctx.today,ctx.routes) && (proposed.length < 2 || !proposed.some(o=>o.amount.trim() && (o.action === 'transfer' || o.toCustomer.trim()))))
    // What is left out goes first, so a total is shared by the days that stay.
    const ops = [...(own ? local(input,ctx.today,grade,ctx.routes,there) : proposed)].sort((a,b)=>Number(b.action === 'remove')-Number(a.action === 'remove'))
    if (!ops.length) throw new Ask(GUIDE)
    let next = rows, idle = 0
    for (const op of ops) {
      const after = await apply(next,op,own ? body : input,ctx,own)
      if (alike(after,next)) idle++
      else next = after
    }
    if (idle === ops.length) throw new Ask('The draft already matches that. Say what should be different.')
    return changed(next,rows,idle > 0)
  } catch (e) {
    const choices = (e as {choices?:Choice[]}).choices
    return {question:e instanceof Error && e.message ? e.message : GUIDE,...(Array.isArray(choices) && choices.length ? {choices} : {})}
  }
}
