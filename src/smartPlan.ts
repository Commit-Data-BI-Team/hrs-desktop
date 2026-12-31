import { detectReportIntent } from './reportEditDraft'
import { namesCustomer, suggestDraft } from './smartLog'
import type { Route } from './smartLog'
import type { DraftHints, SmartClause } from './smartLogContract'
import { cutNote, DEFAULT_WORK_NOTE, plainText, workComment } from './smartNote'
import { parseSmartTime, versionPrefix } from './smartTime'
import { leaveRequest } from './smartAbsence'
import { workWord } from './smartNames'
import { withoutWork } from './smartWork'

/** turn = without a start it goes behind the reports before it, at the earliest these minutes after nine, and over another one only on a day without room. */
export type PlanRow = {date:string;from:string;to:string;comment:string;routeId:string;defaultHours:boolean;durationMinutes?:number|null
  customerName?:string;candidateIds?:string[];aliasSource?:string;turn?:number}
type Plan = null|{error:string}|{rows:PlanRow[]}
type Scope = {from:string;to:string;multi:boolean}
type Seg = {text:string;rec:number;item?:SmartClause}

const DAY = 86400000, MAX_DAYS = 62, MAX_ROWS = 124, GAP = '\u0000'
const MANY = ['Specify one date.','Specify one time interval.']
const HOWTO = 'Use "from … to …" for a range, or put each entry on its own line.'
const UNCLEAR = 'The dates are unclear. Use explicit dates, for example "from 01/12/2026 to 15/12/2026".'
const UNSUPPORTED = 'Only every-workday (Sunday–Thursday) repeats are supported. Enter other days as separate entries.'
export const LEFT_OUT = 'The days to leave out are unclear. Write them with their month, for example "except 15/12/2026".'
const WHICH = 'Say which days to repeat, for example "from 01/12/2026 to 15/12/2026" or "every day this week".'
const EDIT_MANY = 'Several existing reports cannot be changed at once. Edit one report at a time.'

// Date-only arithmetic in UTC: local calendar days, independent of time zone and DST.
const at = (d:string) => Date.parse(d+'T00:00:00Z')
const iso = (ms:number) => new Date(ms).toISOString().slice(0,10)
const valid = (d:string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(at(d)) && iso(at(d)) === d
const real = (y:string,m:string|number,d:string) => {
  const v = `${y}-${String(m).padStart(2,'0')}-${d.padStart(2,'0')}`
  return valid(v) ? v : null
}
// No year typed: this year, unless only a neighbouring year puts the day within
// two months of today ("2 January" typed in December, "31/12" typed in January).
const close = (today:string,v:string|null|undefined) => !!v && Math.abs(at(v)-at(today)) <= 60*DAY
const near = (today:string,m:string|number,d:string) => {
  const y = Number(today.slice(0,4)), own = real(String(y),m,d)
  return close(today,own) ? own : [y-1,y+1].map(n=>real(String(n),m,d)).find(v=>close(today,v)) ?? own
}
export const shift = (d:string,n:number) => iso(at(d)+n*DAY)
export const dow = (d:string) => new Date(at(d)).getUTCDay()
const one = (d:string):Scope => ({from:d,to:d,multi:false})
const span = (from?:string|null,to?:string|null):Scope|null => from && to ? {from,to,multi:true} : null
const hit = (pattern:RegExp,s:string) => s.search(pattern) >= 0
const flat = (s:string) => plainText(s).replace(/[^\S\n]+/g,' ').replace(/ ?\n ?/g,'\n').trim()

// Date anchors. Bare numbers are never dates: "9-12" stays a time range.
const EN_M = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']
const HE_M = ['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר']
const EN = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
export const EN_MONTHS = EN
const HE = HE_M.join('|'), TH = '(?:st|nd|rd|th)'
export const HE_MONTHS = HE
const NAMED = String.raw`\d{1,2}${TH}?\s+(?:of\s+)?(?:${EN})(?![a-z])|(?:${EN})\s+\d{1,2}${TH}?(?![\p{L}\p{N}])|\d{1,2}\s+[בל]?(?:${HE})`
const NUM = String.raw`\d{4}-\d{1,2}-\d{1,2}|\d{1,2}/\d{1,2}(?:/\d{4})?|\d{2}\.\d{2}\.\d{4}`
const REL = String.raw`(?:the\s+)?day\s+before\s+yesterday|today|yesterday|tomorrow|היום|אתמול|מחרתיים|מחר|שלשום`
const EDGE = String.raw`(?:the\s+)?(?:start|beginning|first|1st)\s+of\s+(?:(?:the|this)\s+)?(?:month|week)|(?:תחילת|ראשית)\s+ה(?:חודש|שבוע)|(?:ראשון|אחד)\s+[לב]חודש`
// "מתחילת נובמבר", "from the beginning of November"
const FIRST_OF = String.raw`(?:the\s+)?(?:start|beginning)\s+of\s+(?:${EN})(?![a-z])|(?:תחילת|ראשית)\s+(?:חודש\s+)?(?:${HE})`
const NTH = String.raw`\d{1,2}\s+[לב]חודש|(?:the\s+)?\d{1,2}${TH}(?:\s+of\s+(?:the|this)\s+month)?`
const ANY = [NAMED,NUM,REL,EDGE,FIRST_OF,NTH].join('|')
const L = String.raw`(?<![\p{L}\p{N}_/.:-])`, R = String.raw`(?![\p{L}\p{N}_/]|[.:-]\d)`
const HP = String.raw`(?:ה[-־]?\s*)?`
const FROM = String.raw`(?:(?:from|since|starting(?:\s+from)?)\s+|(?:החל\s+)?ו?מ(?:אז\s+)?[-־]?\s*)`
const TO = String.raw`\s*(?:(?:to|until|till|through|thru|up\s+to)\s+|ו?עד(?:\s+ל[-־]?|\s+)\s*|[-־–—]\s*)`
const rx = (src:string,flags = 'giu') => new RegExp(src,flags)
const RANGE = rx(String.raw`${L}${FROM}?${HP}(${ANY})${TO}${HP}(${ANY})${R}`)
const BETWEEN = rx(String.raw`${L}(?:between|בין)\s+${HP}(${ANY})\s+(?:and\s+|ו?ל[-־]?\s*)${HP}(${ANY})${R}`)
// "מה-1 עד ה-15 לחודש", "1-15/12": the first day borrows the month of the second. In "9-12 Dec 23" the month is the 23rd's.
const SHARED = rx(String.raw`${L}(?<!(?:\d\s*[-–—]|(?<![\p{L}\p{N}])(?:עד|to|until|till|sprint|phase|version|ticket|task|ספרינט|שלב|גרסה|גירסה|משימה|טיקט|פאזה|מספר|#))\s*)${FROM}?${HP}(\d{1,2})${TO}${HP}(\d{1,2}\s+[לב]חודש|\d{1,2}/\d{1,2}(?:/\d{4})?|\d{1,2}${TH}?\s+(?:of\s+)?(?:${EN})(?![a-z]|\s+\d{1,2}${TH}?(?![\d:]|\.\d|\s*[-–—]))|\d{1,2}\s+[בל]?(?:${HE}))${R}`)
const OPEN = rx(String.raw`${L}${FROM}${HP}(${ANY})${R}`)
// "20.12" is a day only when marked ("ב-5.1") or written with two digits each; "2.5 שעות" is an amount.
const UNIT = String.raw`(?!\s*(?:%|h(?:ou)?rs?\b|h\b|m(?:in(?:ute)?s?)?\b|שע(?!ה|תיים)|דק|אחוז))`
const DOTTED = String.raw`\d{2}\.\d{2}(?!\.?\d)${UNIT}`
// "3.12" can also be a number, so unmarked it needs more proof (see yearless).
const SHORT = String.raw`\d{1,2}\.\d{1,2}(?!\.?\d)${UNIT}`
const SINGLE = rx(String.raw`${L}(?:ו[-־]?\s*)?(?:(?:on|at)\s+|בתאריך\s+|ב[-־]?\s*)?${HP}(${NAMED}|\d{1,2}\s+[לב]חודש|\d{1,2}/\d{1,2}(?!/)|${SHORT})${R}|${L}(?:ו[-־]?\s*)?(?:on\s+|בתאריך\s+|ב[-־]?\s*)(\d{1,2}\.\d{1,2}(?!\.?\d)${UNIT})${R}`)
// "ב24 וב25 לחודש": the first day borrows the month of the second, so neither is dropped.
// A bare "11, 20/12" stays an hour next to a date; a comma pairs only marked days.
const PAIR = rx(String.raw`${L}((?:ב[-־]?\s*)?${HP}\d{1,2}(?=\s+(?:and\s|ו))|ב[-־]?\s*${HP}\d{1,2}(?=\s*,))(\s*,\s*|\s+(?:and\s+|ו[-־]?\s*))(?=(?:ב[-־]?\s*)?${HP}\d{1,2}(\s+[לב]חודש|/\d{1,2}(?!/)|\s+[בל]?(?:${HE}))${R})`)
const ALL = String.raw`(?:all\s+(?:of\s+)?|כל\s+)`
const PERIODS = ([
  ['lastWeek',String.raw`ה?שבוע\s+(?:שעבר|הקודם|האחרון)|last\s+week`],
  ['nextWeek',String.raw`ה?שבוע\s+הבא|next\s+week`],
  ['lastMonth',String.raw`ה?חודש\s+(?:שעבר|הקודם|האחרון)|last\s+month`],
  ['week',String.raw`השבוע(?:\s+הזה)?|this\s+week|week`],
  ['month',String.raw`החודש(?:\s+הזה)?|this\s+month|month`]
] as const).map(([kind,src]) => [kind,rx(String.raw`${L}(?:(?:during|in|of|on)\s+|במהלך\s+|ב[-־]?)?(${ALL})?(${src})${R}`)] as const)
const B = String.raw`(?<![\p{L}\p{N}])`, E = String.raw`(?![\p{L}\p{N}])`
const EVERY = rx(String.raw`${B}(?:every\s*day|each\s+day|every\s+(?:single\s+|week|work(?:ing)?\s*|business\s+)day|on\s+a\s+daily\s+basis|ב?כל\s+יום(?:\s+(?:עבודה|חול))?(?!\s+העבודה)|מדי\s+יום(?:\s+ביומו)?|יום[\s-]+יום|ב?כל\s+הימים)${E}`)
// "בימי חול מ-13.12 עד 17.12", "on workdays Dec 13 - 17": next to a range these are its days, as "every day" is. "workdays report" is a note.
const WORKDAYS = rx(String.raw`${B}(?:(?:on\s+|all\s+|(?<=(?:^|\u0000|\d[-–—:]\d{1,2})[\s,]*)|(?=(?:the\s+)?[a-z]+(?:\s+days)?[\s,]*\u0000))(?:all\s+)?(?:the\s+)?(?:week|work(?:ing\s+)?|business\s+)days|(?:ב(?:כל\s+)?|כל\s+|(?<=(?:^|\u0000|\d[-–—:]\d{1,2})[\s,]*)|(?=ימי\s+\p{L}+[\s,]*\u0000))ימי\s+ה?(?:עבודה|חול))(?!\s*\p{L})${E}`)
// "daily standup" is a note; a trailing "daily" next to a range is a repeat.
const DAILY = rx(String.raw`${B}(?:daily|על\s+בסיס\s+יומי|באופן\s+יומי)(?!\s*\p{L})${E}`)
const WD = String.raw`(?:sun|mon|tues?|wednes|thurs?|fri|satur)day`, HWD = 'ראשון|שני|שלישי|רביעי|חמישי|שישי|ששי'
const RECUR = rx(String.raw`${B}(?:every\s+(?:other|second|third|few|\d+|${WD}|week(?:end)?|month|morning|evening)|${WD}s|(?:ב?כל\s+יום|ב?ימי)\s+(?:${HWD})|ב?כל\s+(?:${HWD})(?=\s*(?:$|[\d,;\u0000]|ו?מ[-־\d]|עד\s|ה?חודש|ו(?:${HWD})))|ב?כל\s+(?:שבת|יומיים|שבוע(?:יים)?|חודש|בוקר|ערב))s?${E}`,'iu')
const EXCL = rx(String.raw`${B}(?:${WD}s?|(?:יום|ימי)\s+(?:${HWD})|שבת(?:ות)?|weekends?|סו(?:ף|פי)[\s-]+ה?שבוע|except|excluding|apart\s+from|other\s+than|חוץ|למעט|מלבד|לא\s+כולל)${E}`,'iu')
// Days to leave out by their number or date. A weekday keeps the word about the workdays.
const EXCEPTS = rx(String.raw`${B}(?:except|excluding|apart\s+from|other\s+than|חוץ|למעט|מלבד|לא\s+כולל)${E}(?!.*(?:${WD}|weekend|${HWD}|שבת|סו(?:ף|פי)[\s-]))`,'iu')
const whole = (src:string) => rx(`^(?:${src})$`,'iu')
const EDGE_RE = whole(EDGE), NAMED_RE = whole(NAMED), FIRST_RE = whole(FIRST_OF), NTH_RE = whole(NTH)
const STRIP = /^(?:(?:from|since|starting|until|till|through|thru|up\s+to|to|on|ועד|עד|החל)\s+|[ומבלה][-־]?\s*)/u
const SEP = /\s*[,+&|]\s*|\.\s+|\s+(?:and|then|plus|also|וגם|ואז|גם)\s+|\s+ו[-־]?(?=[\p{L}\p{N}])/giu
const JOIN = /^(?:[\s,;.:+&|·־–—-]|(?<![\p{L}\p{N}])(?:and|then|plus|also|וגם|ואז|גם|ו)(?![\p{L}\p{N}]))*$/iu

// string = resolved day, null = recognized but invalid, undefined = not a date.
function known(v:string,today:string):string|null|undefined {
  const n = v.match(/\d+/)?.[0] ?? ''
  if (EDGE_RE.test(v)) return /week|שבוע/u.test(v) ? shift(today,-dow(today)) : today.slice(0,8)+'01'
  if (NAMED_RE.test(v) || FIRST_RE.test(v)) {
    const m = EN_M.findIndex(x=>v.includes(x)), d = near(today,(m < 0 ? HE_M.findIndex(x=>v.includes(x)) : m)+1,n || '1')
    // In January "the beginning of November" is the one that was, not the one ten months ahead.
    return n || !d || d <= shift(today,62) ? d : Number(d.slice(0,4))-1+d.slice(4)
  }
  if (NTH_RE.test(v)) return real(today.slice(0,4),today.slice(5,7),n)
  const dm = /^(\d{1,2})[/.](\d{1,2})$/.exec(v)
  if (dm) return near(today,dm[2],dm[1])
  const t = parseSmartTime(v,today)
  return t.remainder ? undefined : t.date ?? (t.warnings.length ? null : undefined)
}

// Verbatim anchors such as "מהראשון לחודש", "through yesterday", "ל-15/12".
export function anchor(raw:string,today:string):string|null|undefined {
  for (let v = plainText(raw).trim().toLowerCase().replace(/\s+/g,' ');;) {
    const found = known(v,today), next = v.replace(STRIP,'')
    if (found !== undefined || !next || next === v) return found
    v = next
  }
}

// "ב-31", "מה-20", "the 28th": a day without its month. On the 3rd, the 31st was three days ago, not four weeks ahead. Only a leave is
// planned that long before.
export function thisMonth(n:string,today:string,leave = false):boolean {
  const own = real(today.slice(0,4),today.slice(5,7),n)
  return leave || (own ? own <= shift(today,14) : Number(today.slice(8)) > 14)
}
/** null = that month has no such day. */
export function monthDay(n:string,today:string,leave = false):string|null {
  const month = thisMonth(n,today,leave) ? today : shift(today.slice(0,8)+'01',-1)
  return real(month.slice(0,4),month.slice(5,7),n)
}

// Calendar periods; a week runs Sunday to Saturday.
export function period(kind:string,today:string):Scope|null {
  const [y,m] = today.split('-').map(Number), sun = shift(today,-dow(today))
  const utc = (month:number,day:number) => iso(Date.UTC(y,month,day))
  const spans:[string,string,string][] = [
    ['week',sun,shift(sun,6)],['lastWeek',shift(sun,-7),shift(sun,-1)],['nextWeek',shift(sun,7),shift(sun,13)],
    ['month',utc(m-1,1),utc(m,0)],['monthToDate',utc(m-1,1),today],['lastMonth',utc(m-2,1),utc(m-1,0)]
  ]
  const found = spans.find(x=>x[0] === kind)
  return found ? span(found[1],found[2]) : null
}

// "מה-13 לחודש" … "עד 20/12": an open start with an optional end anywhere in the text.
// from null / to null = typed but not a real day; to '' = no end was typed.
export const EVERY_DAY = EVERY
export function openRange(text:string,today:string):{from:string|null;to:string|null;rest:string}|null {
  let from:string|null|undefined, to:string|null = ''
  let rest = text.replace(OPEN,(m:string,a:string)=>from === undefined ? (from = anchor(a,today) ?? null,GAP) : m)
  if (from === undefined) return null
  rest = rest.replace(rx(String.raw`${L}(?:(?:to|until|till|through|thru|up\s+to)\s+|ו?עד(?:\s+ל[-־]?|\s+)\s*)${HP}(${ANY})${R}`),(_:string,b:string)=>(to = anchor(b,today) ?? null,GAP))
  return {from,to,rest}
}

// "בנובמבר", "חודש 11", "in November": a whole month named without a day, the latest one that has begun.
const MONTH = rx(String.raw`${L}(?:(?:(?:ב|של\s+|ל|את\s+)?(?:חודש\s+)?(${HE}))|ב?חודש\s+(\d{1,2})|(?:in|for|of|during)\s+(january|february|march|april|may|june|july|august|september|october|november|december))(?![\p{L}\p{N}/.])`)
export function monthNamed(text:string,today:string):{from:string;to:string;rest:string}|null {
  let month = 0
  const rest = text.replace(MONTH,(m:string,he?:string,n?:string,en?:string,...tail:unknown[])=>{
    const ix = tail[0] as number
    if (month || (he && /\d\s*$/.test(text.slice(0,ix)))) return m
    month = he ? HE_M.indexOf(he)+1 : n ? Number(n) : EN_M.indexOf(String(en).slice(0,3).toLowerCase())+1
    return GAP
  })
  if (month < 1 || month > 12) return null
  const [y,now] = today.split('-').map(Number), year = month > now ? y-1 : y
  return {from:iso(Date.UTC(year,month-1,1)),to:iso(Date.UTC(year,month,0)),rest}
}

// Explicit range and repeat syntax. A bare "this week" or "last week" stays
// with the single-entry parser unless a repeat cue or the model asks for it.
export function scan(typed:string,today:string,force = '') {
  // Behind "note:" are only words: "note: a call every day", "note: daily".
  const cut = cutNote(typed), at = cut.more ? typed.length : cut.body.length, text = typed.slice(0,at)
  const scopes:(Scope|null)[] = []
  const add = (s:Scope|null) => (scopes.push(s),GAP)
  const range = (_:string,a:string,b:string) => add(span(anchor(a,today),anchor(b,today)))
  let rest = text.replace(SHARED,(_:string,a:string,b:string)=>{
    const to = anchor(b,today)
    return add(span(to && real(to.slice(0,4),to.slice(5,7),a),to))
  }).replace(RANGE,range).replace(BETWEEN,range)
  const cue = hit(EVERY,rest) || hit(DAILY,rest)
  // "since the 1st, every day": an open start runs through today, never forward.
  if (cue && !scopes.length) rest = rest.replace(OPEN,(_:string,a:string)=>{
    const from = anchor(a,today)
    return add(from && from <= today ? span(from,today) : null)
  })
  const forced = force === 'monthToDate' ? 'month' : force
  for (const [kind,pattern] of PERIODS) rest = rest.replace(pattern,(m:string,all:string|undefined,word:string)=>
    kind === forced && !scopes.length ? add(period(force,today))
      : all || (cue && !/^(?:week|month)$/i.test(word)) ? add(period(kind,today)) : m)
  const filter = hit(RECUR,rest) ? 2 : hit(EXCL,rest) ? 1 : 0
  const every = hit(EVERY,rest)
  if (every) rest = rest.replace(EVERY,GAP)
  if (scopes.length) rest = rest.replace(DAILY,GAP).replace(WORKDAYS,GAP)
  return {scopes,rest:rest+typed.slice(at),every,filter}
}

function overfull(text:string,today:string) {
  const s = scan(text,today), t = parseSmartTime(s.rest,today)
  return s.scopes.length + Number(t.date !== null) > 1 || t.warnings.some(w=>MANY.includes(w))
}

// Offline segmentation: one record per line or semicolon, then cut a record
// at a separator only where it would otherwise hold two dates or intervals.
function segments(text:string,today:string,routes:Route[]):Seg[] {
  const names = new Set(routes.flatMap(r=>[r.customerName,r.alias,r.projectName,r.name])
    .flatMap(s=>(s || '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []))
  const out:Seg[] = []
  text.split(/[;\n]+/).forEach((line,rec)=>{
    const record = line.trim()
    const cuts = [...record.matchAll(SEP)].map(m=>[m.index ?? 0,(m.index ?? 0)+m[0].length]).filter(([a,b])=>{
      if (!/ו[-־]?$/u.test(record.slice(a,b))) return true
      // A glued vav separates only before a number, a day or a known work name.
      const w = (/^[\p{L}\p{N}]+/u.exec(record.slice(b))?.[0] ?? '').toLowerCase()
      return /^\d|^(?:גם|אז|אתמול|היום|מחר|שלשום|מחרתיים|ב|מ|בין)$/u.test(w) || names.has(w) || names.has(w.slice(1))
    })
    let start = 0
    cuts.forEach(([a,b],i)=>{
      if (a > start && overfull(record.slice(start,cuts[i+1]?.[0] ?? record.length),today)) {
        out.push({text:record.slice(start,a),rec})
        start = b
      }
    })
    out.push({text:record.slice(start),rec})
  })
  return out.filter(s=>/[\p{L}\p{N}]/u.test(s.text))
}

// Model clauses must partition the input verbatim; anything else is ignored.
function modelSegs(text:string,items:SmartClause[]):Seg[]|null {
  const input = flat(text), out:Seg[] = []
  let pos = 0, rec = 0
  for (const item of items) {
    const part = flat(typeof item?.text === 'string' ? item.text : ''), ix = part ? input.indexOf(part,pos) : -1
    if (ix < 0 || !JOIN.test(input.slice(pos,ix))) return null
    if (out.length && /[;\n]/.test(input.slice(pos,ix))) rec++
    out.push({text:part,rec,item})
    pos = ix+part.length
  }
  return JOIN.test(input.slice(pos)) ? out : null
}

// "9-12 13/12 planning": right behind the hours of the report it is its day. "3/4 of the work" is none.
const AFTER_HOURS = rx(String.raw`(?<![\d./:-])\d{1,2}(?::\d\d)?\s*(?:[-–—]|(?:to|until|till|ו?עד)\s)\s*\d{1,2}(?::\d\d)?\s+$`,'iu')
// Takes every day written without a year out of one entry and reports it.
// put(null) = written like a day but not a real one.
function yearless(text:string,today:string,routes:Route[],put:(d:string|null)=>string) {
  // Nothing but a known customer, work or leave name, as in "Acme 1/12 9-12": the day/month right after it is the date.
  // Hours may stand between them only when the day closes the entry, as in "Acme 9-12 1/12".
  const workOnly = (v:string,last:boolean) => {
    // No name is that long, and in a row of many days this is asked again for each of them.
    if (v.length > 300) return false
    if (leaveRequest(v)) return true
    const p = suggestDraft(v,today,routes)
    // commentSource keeps the customer label; the cleaned note is the default only when nothing else was typed.
    return (!!p.match || !!p.customerName) && p.comment === DEFAULT_WORK_NOTE && !p.date && !p.warnings.length
      && (last || (!p.from && !p.to && p.durationMinutes == null))
  }
  // "כל היום 13.12 נויה": only the hours stand before the day.
  const hoursOnly = (v:string) => {
    const p = parseSmartTime(v,today)
    return !p.date && !p.warnings.length && (!!p.from || p.durationMinutes != null) && !/[\p{L}\p{N}]/u.test(p.remainder)
  }
  const timed = (v:string) => {
    const p = parseSmartTime(v,today)
    return !p.warnings.length && ((!!p.from && !!p.to) || p.durationMinutes != null)
  }
  let end = -1
  return text.replace(PAIR,(_:string,a:string,sep:string,month:string)=>a+month+sep)
    .replace(SINGLE,(m:string,day:string|undefined,marked:string|undefined,ix:number,all:string)=>{
      const a = day ?? marked ?? '', d = anchor(a,today), lead = all.slice(0,ix)
      // "09.30" is a clock, never an invalid day.
      if (!d && a.includes('.')) return m
      // An unmarked "3/4" inside a note is not a date and is never read as one; "20/12 ו-21/12" is two.
      const bare = m.replace(/^ו[-־]?\s*/u,''), joined = end >= 0 && /^\s*(?:,|and\s|ו)[-־]?\s*$/iu.test(all.slice(end,ix)+m.slice(0,m.length-bare.length))
      const last = !/[\p{L}\p{N}]/u.test(cutNote(all.slice(ix+m.length)).body)
      // "3.12" is a day only near today and beside hours of its own; otherwise it may be an amount or a version.
      if (bare === a && /^(?:\d\.\d{1,2}|\d{2}\.\d)$/.test(a) && !(close(today,d) && timed(lead+' '+all.slice(ix+m.length)))) return m
      if (bare === a && /^\d{1,2}[/.]\d{1,2}$/.test(a) && /[\p{L}\p{N}]/u.test(lead) && !(d && (joined || workOnly(lead,last) || (close(today,d) && (hoursOnly(lead) || (AFTER_HOURS.test(lead) && /\d\d/.test(a))))))) return m
      end = ix+m.length
      return put(d ?? null)
    })
}
// Something in a single report still looks like a real day that nothing above could place.
const LEFTOVER = rx(String.raw`(?<![\d/.])(?:\d{1,2}/\d{1,2}(?![\d/])|${DOTTED}|${NAMED}|\d{1,2}\s+[לב]חודש)`)

const BEGINS = rx(String.raw`${L}(?<!חוץ\s+)${FROM}${HP}(${ANY}|${SHORT})${R}`)

/** "Dec 14, 2026", "14th of December 2026", "14 בדצמבר 2026" as one date, and "the 14th of Dec" as "Dec 14": nothing of them is left for the comment. `typed` gets how each date was written. */
export function namedYears(text:string,today:string,typed?:Map<string,string>):string {
  const write = (all:string,name:string,d:string,y:string)=>{
    const month = anchor('1 '+name,today)?.slice(5,7), v = month && real(y,month,d)
    if (!v || Math.abs(at(v)-at(today)) > 366*DAY) return all
    const date = v.split('-').reverse().join('/')
    typed?.set(date,all)
    return date
  }
  return text
    .replace(new RegExp(`(?<![a-z])(${EN})\\.?\\s+(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?(?:\\s*,\\s*|\\s+)(20\\d\\d)(?![\\d/.:-]\\d|\\d)`,'giu'),(all:string,name:string,d:string,y:string)=>write(all,name,d,y))
    .replace(new RegExp(`(?<![\\d/.:])(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:(${EN})(?![a-z])|[בל]?(${HE})(?![א-ת]))(?:\\s*,\\s*|\\s+)(20\\d\\d)(?![\\d/.:-]\\d|\\d)`,'giu'),(all:string,d:string,en:string|undefined,he:string|undefined,y:string)=>write(all,en ?? he!,d,y))
    .replace(new RegExp(`(?<![\\d/.:])(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)\\s+of\\s+(${EN})(?![a-z])`,'giu'),'$2 $1')
}
// "13/12/26", "13.12.26", "6.12.2026": a two-digit year is written out when that day is within a year of today.
export function fullYears(text:string,today:string):string {
  const year = (all:string,d:string,mo:string,y:string,ix:number,whole:string)=>{
    const v = real(y.length > 2 ? y : '20'+y,mo,d)
    return v && Math.abs(at(v)-at(today)) <= 366*DAY && !versionPrefix.test(whole.slice(0,ix)) ? v.split('-').reverse().join('/') : all
  }
  return namedYears(plainText(text),today)
    // "2026/12/23", "Dec. 23"
    .replace(/(?<![\d/.])(20\d\d)\/(\d{1,2})\/(\d{1,2})(?![\d/])/gu,(all:string,y:string,mo:string,d:string)=>real(y,mo,d)?.split('-').reverse().join('/') ?? all)
    .replace(new RegExp(`(?<![a-z])(${EN})\\.(?=\\s*\\d)`,'giu'),'$1')
    // "23,12": a comma for the dot beside it, when it is this month or the last one and nothing else is a date.
    .replace(/(?<![\d,./:-])(\d{1,2}),(1[0-2]|[1-9])(?![\d,./:%-]|\s*(?:שע|דק|h(?:ou)?rs?(?![a-z])|h(?![a-z])|min))/gu,(all:string,d:string,mo:string,ix:number,whole:string)=>{
      const back = (Number(today.slice(5,7))-Number(mo)+12)%12, rest = whole.slice(0,ix)+' '+whole.slice(ix+all.length)
      return Number(d) > Number(mo) && back < 2 && !/\d[/.]\d/.test(rest) && !parseSmartTime(rest,today).date && anchor(`${d}/${mo}`,today) ? `${d}/${mo}` : all
    })
    .replace(/(?<![\d/.])(\d{1,2})([/.])(\d{1,2})\2((?:20)?\d{2})(?![\d/]|\.\d)/gu,(all:string,d:string,_:string,mo:string,y:string,ix:number,whole:string)=>year(all,d,mo,y,ix,whole))
    .replace(/(?<![\d/.:-])(\d{1,2})-(\d{1,2})-((?:20)?\d{2})(?![\d/:-]|\.\d)/gu,(all:string,d:string,mo:string,y:string,ix:number,whole:string)=>year(all,d,mo,y,ix,whole))
}

// "last 3 days", "שבועיים אחרונים", "עד היום": more than one day, which nothing before this could read. "a summary of the last 3 days" is the work.
const A_SPAN = rx(String.raw`${B}(?<!(?:of|about|on|from|for|summary|review)\s+(?:the\s+)?)(?:(?:in|over|during)\s+)?(?:the\s+)?(?:last|past|previous)\s+(?:(?:\d{1,2}|two|three|four|five|six|seven|ten|few|couple\s+of)\s+(?:(?:work(?:ing)?|business)\s+)?(?:days|weeks|months)|(?:week|month))${E}|${B}(?<!(?:של|על|לגבי|סיכום)\s+(?:\S+\s+)?)ב?(?:(?:\d{1,2}|שני|שלושת|שלושה|ארבעת|ארבעה|חמשת|חמישה|כמה)\s+)?ה?(?:ימים|שבועות|חודשים|יומיים|שבועיים|חודשיים)\s+ה?אחרונים${E}|${B}(?:until|till|up\s+to)\s+(?:today|yesterday|now)${E}|${B}עד\s+(?:היום|אתמול|עכשיו)${E}|${B}(?<!(?:of|about|on|from|for|summary|review|plan)\s+(?:the\s+)?|(?:של|על|לגבי|סיכום|תכנון|סקירת|תוכנית)\s+)(?:(?:all|the\s+whole)\s+this\s+week|this\s+week|(?:כל\s+)?השבוע)(?=\s+(?:[01]?\d|2[0-3])(?::[0-5]\d)?\s*[-–—]\s*(?:[01]?\d|2[0-3])(?![\d./]))|(?<=\d\s*[-–—]\s*(?:[01]?\d|2[0-3])(?::[0-5]\d)?\s+)the\s+(?:[5-9]|[12]\d|3[01])(?:st|nd|rd|th)${E}`)
export const A_WEEK = rx(String.raw`${B}(?:last|next|previous)\s+week${E}|${B}ב?ה?שבוע\s+(?:שעבר|הקודם|הבא)${E}`)
// The single-report path reads full dates only. Write the day out for it, or say
// that a day was typed and not understood, so the selected day never replaces it.
const DAY_WORDS = ['yesterday','tomorrow','sunday','monday','tuesday','wednesday','thursday','friday','saturday'], HE_NAMES = ['ראשון','שלישי','רביעי','חמישי','שישי']
function apart(a:string,b:string) {
  const d:number[][] = []
  for (let i = 0; i <= a.length; i++) { d[i] = [i]; for (let j = 1; j <= b.length; j++) d[i][j] = i === 0 ? j : Math.min(d[i-1][j]+1,d[i][j-1]+1,d[i-1][j-1]+(a[i-1] === b[j-1] ? 0 : 1),i > 1 && j > 1 && a[i-1] === b[j-2] && a[i-2] === b[j-1] ? d[i-2][j-2]+1 : 99) }
  return d[a.length][b.length]
}
function misspelt(text:string) {
  const body = cutNote(plainText(text)).body, all = body.toLowerCase().match(/[\p{L}\p{N}'’]+/gu) ?? []
  return all.some((w,i)=>{
    if (/^(?:yest|yday|y['’]day|weds|2day|tmrw)$/.test(w)) return true
    if (/^[a-z]{5,11}$/.test(w)) return DAY_WORDS.some(d=>w !== d && apart(w,d) <= (d.length > 7 ? 2 : 1))
    const h = w.replace(/^[במ](?=.{4})/u,'')
    if (/^[א-ת]{4,7}$/.test(h) && h !== 'שלום' && ['אתמול','שלשום'].some(d=>apart(h,d) === 1)) return true
    return i > 0 && /^ב?יום$/.test(all[i-1]) && /^[א-ת]{4,7}$/.test(w) && HE_NAMES.some(d=>apart(w,d) === 1)
  })
}
export function datedLine(text:string,today:string,routes:Route[]):{line:string;unread:boolean} {
  if (!valid(today)) return {line:text,unread:false}
  const source = fullYears(text,today), t = parseSmartTime(source,today), free = source.replace(A_SPAN,' ')
  if (free !== source && !parseSmartTime(free,today).date) {
    let own = false
    yearless(free,today,routes,d=>{ own = true; return ` ${d} ` })
    if (!own) return {line:free,unread:true}
  }
  // "Acme data model last week 9-17" does not say which day of that week.
  if (t.date && !parseSmartTime(source.replace(A_WEEK,' '),today).date) return {line:source.replace(A_WEEK,' '),unread:true}
  if (t.date || t.warnings.some(w=>w.endsWith('date.'))) return {line:t.date ? source : text,unread:false}
  let found = false
  const line = yearless(source,today,routes,d=>{ found = true; return d ? ` ${d} ` : ' 0000-01-01 ' })
  if (found) return {line,unread:false}
  // "ב-23" beside a whole range of hours: a day of this month, or of the one that just ended.
  let nth = false, lost = false
  const own = source.replace(rx(String.raw`${L}ו?(?:ב|ה|בה)[-־]?\s*(\d{1,2})(?:\s+[בל]?ה?חודש(?!\s+שעבר))?${R}(?!\s*(?:%|שע|דק|h))`),(m:string,n:string,ix:number,all:string)=>{
    const lead = all.slice(0,ix), whole = parseSmartTime(lead+' '+all.slice(ix+m.length),today), l = suggestDraft(lead,today,routes), d = monthDay(n,today,!!leaveRequest(lead+' '+all.slice(ix+m.length)))
    if (nth || !(whole.from && whole.to) || whole.warnings.length || (/[\p{L}\p{N}]/u.test(lead) && l.comment !== DEFAULT_WORK_NOTE)) return m
    // The 31st of a month without one, and a second day behind it that nothing has read, are asked about, and so is "9-12 ב-5 סביבות": a day or an amount.
    if (!d || (Number(n) < 13 && /[\p{L}\p{N}]/u.test(lead) && /^\s+[\p{L}"״']+(?:ים|ות)(?!\p{L})/u.test(all.slice(ix+m.length)) && !namesCustomer(/^\s+\S+/u.exec(all.slice(ix+m.length))?.[0] ?? '',routes)) || /^\s*(?:,|&|and\s|ו[-־]?)\s*(?:ו?[בה][-־]?\s*\d{1,2}(?![\d:./%-])|\d{1,2}(?![\d:./%-]|\s*\p{L}))/iu.test(all.slice(ix+m.length))) { lost = Number(n) > 0 && Number(n) < 32; return m }
    nth = true
    return ` ${d} `
  })
  if (nth) return {line:own,unread:false}
  if (lost) return {line:text,unread:true}
  // Right after a customer, a short "3.12" with no hours to tell a day from an amount and an impossible
  // "31.02" are asked about too; "09.30" stays a clock.
  const vague = [...source.matchAll(rx(String.raw`${L}(?:\d{1,2}/\d{1,2}|${SHORT})${R}`))].some(m=>{
    const lead = suggestDraft(source.slice(0,m.index),today,routes), d = anchor(m[0],today)
    return (!!lead.match || !!lead.customerName) && lead.comment === DEFAULT_WORK_NOTE
      && (d ? close(today,d) : !/^(?:[01]?\d|2[0-3])\.[0-5]\d$/.test(m[0]))
  })
  // "from the 13th" on the 3rd: a run that has not begun is no report of the selected day.
  const begins = [...cutNote(source).body.matchAll(BEGINS)].some(m=>(d=>!!d && d > today && (close(today,d) || !m[1].includes('.')))(anchor(m[1],today)))
  return {line:text,unread:vague || begins || misspelt(text) || [...source.matchAll(LEFTOVER)].some(m=>
    !!anchor(m[0],today) && !(m[0].includes('.') && versionPrefix.test(source.slice(0,m.index))))}
}

// Exclusions, corrections and day patterns that a plain reading would drop.
export const RISKY = /\b(?:except|exclud\w*|but|not|without|skip\w*|only|unless|besides|apart from|other than|instead|actually|every other|alternat\w*|odd|even|week(?:day|end)s?|(?:work|working|business) ?days?|holidays?|change|update|edit|delete|remove|move|replace|cancel)\b|\b(?:sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)(?:\w*day)?s?\s*(?:-|–|to|through|thru)\s*(?:sun|mon|tue|wed|thu|fri|sat)|(?<![א-ת])ו?(?:חוץ|למעט|מלבד|בלי|ללא|לא כולל|רק|אבל|במקום)(?![א-ת])/i
// Shares, totals, repeats and periods: the planner's work, never one plain report.
// Negations, questions and what was cancelled are never a report either.
const PLANNED = /[%?]|percent|n['’]t\b|\b(?:never|how (?:many|much)|did i|total|altogether|overall|combined|each|every|daily(?!\s+(?:stand-?up|sync|scrum|meeting|call))|per day|rest(?!\s+(?:apis?|endpoints?|services?|calls?)\b)|remain\w*|repeat|copy|same|like|fill|missing|weeks?|months?|cancell?ed|called off)\b|אחוז|סה["״”']?כ|ביחד|כל יום|ליום(?!\s)|יומי|(?<![א-ת])(?:ש?לא|אל|אין|כמה|האם|מתי|[ובהל]{0,2}סך|ו?היתר|ו?השאר|[ושל]?כמו|[ושבלמכ]{0,2}אותו|ו?[תל]?חזור|ו?העתק|ו?[תל]?שכפל|בוטלה?|בוטלו)(?![א-ת])|יתרת|שאר היום|שנשאר|כנ["״]ל|תעתיק|תשלים|להשלים|תמלא|למלא|חסר|שבוע|(?<!\d\s?[לב])חודש/iu

// One report whose customer, day and time are all read here, with nothing left to ask. lost = the model could not read it: then the text may
// leave the day to the calendar, and the words of the work are no order.
export function clearReport(text:string,today:string,routes:Route[],lost = false):boolean {
  const line = plainText(text).trim(), { body } = cutNote(line), said = lost ? withoutWork(body,today,routes) : body
  if (!line || /[\n;]/.test(line) || RISKY.test(said) || PLANNED.test(said) || leaveRequest(line)) return false
  const dated = datedLine(line,today,routes)
  if (dated.unread) return false
  const d = suggestDraft(dated.line,today,routes)
  return (!!d.date || lost) && !d.warnings.length && (!!(d.from && d.to) || !!d.durationMinutes) && (!!d.match || !!d.customerName)
    && detectReportIntent(said,today).kind === 'create' && planReports(line,today,today,routes) === null
}

// No work after all, or an entry that corrects another: a row of its hours may be wrong.
export const TAKEN_BACK = /(?<![א-ת])(?:ו?לא\s+(?:עבדתי|עבדנו|הגעתי|הייתי|היה|היתה|הייתה|היו|התקיימ?ה?|קרה)|בוטלה?|בוטלו|ביטלו|בעצם|סליחה|טעות|טעיתי|התכוונתי)(?![א-ת])|\b(?:cancel+ed|called\s+off|(?:did\s+not|didn['’]?t)\s+(?:work|happen|take\s+place)|no\s+work|not\s+worked|sorry|actually|oops|i\s+meant?)\b/i
/** Two reports for the same customer at the same time. */
export const onTop = (rows:PlanRow[]) => rows.some((r,i)=>rows.some((x,j)=>j < i && x.date === r.date &&
  (x.routeId || x.customerName) === (r.routeId || r.customerName) && (x.from && r.from ? x.from < r.to && r.from < x.to : true)))
/** A list of such reports, one to a line, none on top of another: a model can only lose one of them, or mix two up. */
export function clearList(text:string,today:string,routes:Route[]):boolean {
  const lines = plainText(text).split(/[\n;]+/).filter(l=>!!l.trim())
  if (lines.length < 2 || !lines.every(l=>!TAKEN_BACK.test(l) && clearReport(l,today,routes))) return false
  const plan = planReports(text,today,today,routes)
  return !!plan && 'rows' in plan && plan.rows.length === lines.length && !onTop(plan.rows)
}

const HOURS_FIRST = /^\s*(?:(?:from|at)\s+|[מב][-־]?\s*)?\d{1,2}(?::\d{2})?\s*(?:[-–—]|(?:to|until|till|עד)\s)\s*\d/iu
// undefined = the model clause is not grounded in its own text.
function analyze(seg:Seg,today:string,routes:Route[]) {
  const {item} = seg, source = flat(seg.text).toLowerCase()
  const s = scan(seg.text,today,item?.period), scopes = s.scopes
  let rest = s.rest, loose = false, allDay = false
  const grounded = (v:unknown):v is string => typeof v === 'string' && !!v.trim() && source.includes(flat(v).toLowerCase())
  const cut = (v:string) => {
    rest = rest.replace(rx(flat(v).split(/\s+/).map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('\\s+'),'iu'),GAP)
  }
  // The model adds only what explicit syntax did not already settle.
  if (item && !scopes.length && item.period !== 'single') {
    const calendar = period(item.period,today), until = String(item.until ?? '').trim()
    if (/^last/.test(item.period) ? !rx(B+'(?:previous|last|שעבר|הקודם|האחרון)'+E,'iu').test(source) : item.period === 'nextWeek' && !rx(B+'(?:next|הבא)'+E,'iu').test(source)) return undefined
    if (calendar ? !(/week/i.test(item.period) ? /week|שבוע/iu : /month|חודש/iu).test(source)
      : item.period !== 'workdays' || !grounded(item.day) || (!!until && !grounded(item.until))) return undefined
    const from = calendar ? null : anchor(item.day,today)
    scopes.push(calendar ?? span(from,until ? anchor(item.until,today) : from && from <= today ? today : null))
    for (const v of [item.day,item.until]) if (grounded(v)) cut(v)
    loose = true
  }
  const t = parseSmartTime(rest,today)
  if (!scopes.length && t.date === null && !t.warnings.some(w=>w.endsWith('date.'))) {
    rest = yearless(rest,today,routes,d=>(scopes.push(d ? one(d) : null),GAP))
    if (!scopes.length && item?.period === 'single' && grounded(item.day)) {
      const d = anchor(item.day,today)
      if (d !== undefined) { scopes.push(d ? one(d) : null); cut(item.day) }
    }
  }
  if (item?.fullDay === true && !t.from && !t.to && t.durationMinutes === null && !t.warnings.length && grounded(item.time)) {
    cut(item.time)
    allDay = true
  }
  const g = (v:unknown) => grounded(v) ? v : ''
  const hints = item && {customer:g(item.customer),project:g(item.project),task:g(item.task),note:g(item.note)}
  const draft = suggestDraft(rest,today,routes,hints)
  const named = hints ? [hints.customer,hints.project,hints.task].filter(Boolean).join(', ') : ''
  // Model hints alone are no nickname evidence, and their route never overrides the customer the typed text names.
  const hinted = () => {
    const bare = routes.some(r=>r.learnedAliases?.length) ? routes.map(r=>({...r,learnedAliases:[]})) : routes
    const m = suggestDraft(named,today,bare).match
    return !m || (draft.customerName && draft.customerName !== m.customerName) ? null : routes.find(r=>r.id === m.id) ?? null
  }
  const leave = leaveRequest(draft.commentSource)
  const route = draft.match ?? (named && !leave && !draft.warnings.length ? hinted() : null)
  // A verbatim model interval fills in only when explicit syntax found no time at all.
  const a = g(item?.start).trim(), b = g(item?.end).trim(), hm = /^([01]?\d|2[0-3])(:[0-5]\d)?$/
  const edge = (v:string) => '(?<![\\d:/]|\\d\\.)'+v+'(?![\\d:/]|\\.\\d)'
  if (hm.test(a) && hm.test(b) && !allDay && !draft.from && !draft.to && draft.durationMinutes === null && !draft.warnings.length
    && new RegExp(edge(a)+'.*?'+edge(b)).test(source) && (source.match(/\d{1,2}:\d{2}/g) ?? []).every(c=>c === a || c === b)) {
    const r = parseSmartTime(a+'-'+b,today)
    if (r.from && r.to && !r.warnings.length) Object.assign(draft,{from:r.from,to:r.to,durationMinutes:r.durationMinutes})
  }
  // Words around a model-only range are instructions, not a work note.
  // On a route the model picked, its grounded note beats filler and customer residue.
  const want = flat(String(hints?.note ?? '')).toLowerCase().trim(), tidy = want && route && draft.match
    ? workComment(String(draft.comment ?? '').replace(/^(?:(?:then|and|also|plus|please|log|add|worked|on|for|ואז|וגם|ו?אחר\s+כך|בבקשה|תדווח|תרשום|תוסיף|עבדתי|על|עבור)(?![\p{L}\p{N}])[\s,;:-]*)+/iu,''),[route]) : ''
  const raw = loose ? workComment(parseSmartTime(hints?.note ?? '',today).remainder,route ? [route] : [])
    : route && !draft.match ? hints?.note && workComment(parseSmartTime(hints.note,today).remainder,[route])
      || workComment(draft.commentSource,[route],hints?.note) : tidy && flat(tidy).toLowerCase().trim() === want ? tidy : draft.comment
  // With no model note, words ahead of the route it named are commands; its bare duration digits are not a note.
  const at = [item?.customer,item?.project,item?.task].filter(grounded).map(v=>source.indexOf(flat(v).toLowerCase()))
  const said = flat(String(raw ?? '')).toLowerCase().trim(), tm = g(item?.time).trim(), head = source.slice(0,Math.min(...at))
  const cmd = !!at.length && !String(item?.note ?? '').trim(), dur = !draft.from && !draft.to && /^\d+$/.test(tm)
  const comment = said && said.split(/\s+/).every(w=>(dur && w === tm) || (cmd && head.includes(w))) ? 'שוטף' : raw
  const words = /[\p{L}\p{N}]/u.test(draft.commentSource), whom = words && namesCustomer(draft.commentSource,routes)
  return {rec:seg.rec,scopes,every:s.every,filter:s.filter,draft,route,comment,allDay,words,
    // whom = the customer is named here. work = hours and then nothing but words of the work: "13-17 פיתוח".
    whom,work:words && !whom && !leave && HOURS_FIRST.test(seg.text) && draft.commentSource.match(/[\p{L}\p{N}]+/gu)!.every(workWord),
    timed:allDay || !!draft.from || !!draft.to || draft.durationMinutes !== null,
    // Only a clause that names no known customer offers its own time-free words as a nickname to learn.
    aliasSource:!leave && !route && !draft.customerName && /\p{L}/u.test(draft.commentSource) && !namesCustomer(draft.commentSource,routes)
      ? draft.commentSource : ''}
}
type Clause = NonNullable<ReturnType<typeof analyze>>

function build(segs:Seg[],today:string,selected:string,routes:Route[]):Plan|undefined {
  const all = segs.map(seg=>analyze(seg,today,routes))
  const cs = all.filter((c):c is Clause=>!!c)
  if (cs.length !== all.length) return undefined
  if (!cs.length) return null
  const plural = cs.length > 1 || cs.some(c=>c.every || c.filter === 2 || c.scopes.length > 1 || c.scopes.some(x=>!x || x.multi))
  if (!plural) {
    const many = cs[0].draft.warnings.find(w=>MANY.includes(w))
    return many ? {error:many+' '+HOWTO} : null
  }
  const fail = (i:number,message:string) => ({error:(cs.length > 1 ? `Entry ${i+1}: ` : '')+message})
  const repeats = (i:number) => cs[i].filter === 1 && hit(EXCEPTS,segs[i].text) ? LEFT_OUT : UNSUPPORTED
  const own = cs.map(c=>c.scopes[0] ?? (c.draft.date ? one(c.draft.date) : null))
  for (const [i,c] of cs.entries()) {
    const [warning] = c.draft.warnings
    if (c.scopes.includes(null)) return fail(i,UNCLEAR)
    // "Acme 9-12, Orchid Labs 13-17 design last week" does not say which day of that week.
    if (c.draft.date && segs[i].text.search(A_WEEK) >= 0 && !parseSmartTime(segs[i].text.replace(A_WEEK,' '),today).date) return fail(i,UNCLEAR)
    if (c.filter === 2 || (c.filter && (c.every || own[i]?.multi))) return fail(i,repeats(i))
    if (c.scopes.length + Number(c.draft.date !== null) > 1) return fail(i,MANY[0]+' '+HOWTO)
    if (warning) return fail(i,MANY.includes(warning) ? warning+' '+HOWTO : warning)
    if (!own[i] && /(?<![\d\/.])\d{1,2}\/\d{1,2}(?![\d\/])/.test(c.draft.commentSource)) return fail(i,UNCLEAR)
  }
  const dated = own.some(Boolean)
  if (!dated && !valid(selected)) return {error:'Select a day first.'}
  const use:Scope[] = [], lists:Scope[][] = [], rows:(PlanRow&{multi:boolean})[] = []
  for (const [i,c] of cs.entries()) {
    // A date carries forward; a trailing date covers its own record only.
    const scope = own[i] ?? use[i-1] ?? own.find((x,k)=>k > i && !!x && cs[k].rec === c.rec) ?? (dated ? null : one(selected))
    if (!scope) return fail(i,'Add a date to this entry.')
    if (c.every && !scope.multi) return fail(i,WHICH)
    if (c.filter && scope.multi) return fail(i,repeats(i))
    use.push(scope)
    // "13/12, 14/12 גלים 9-12, אורנים 13-17": both days carry forward, not only the last one.
    const row = own[i] && own[i-1] && cs[i-1].rec === c.rec && !cs[i-1].words && !cs[i-1].timed
    lists.push(own[i] ? [...(row ? lists[i-1] : []),scope] : i ? lists[i-1] : [scope])
    // An entry with nothing but a date or an interval shares its neighbour's work.
    const peers = cs.filter(x=>x.rec === c.rec && x.words)
    const src = c.words ? c : peers.filter(x=>cs.indexOf(x) < i).pop() ?? peers[0] ?? c
    // "yesterday and today 9-17": the hours behind the last day are those of every day before it.
    const next = !c.timed && !src.timed && own[i] ? cs.findIndex((x,k)=>k > i && x.rec === c.rec && x.timed) : -1
    const time = c.timed ? c : next > 0 && cs.slice(i+1,next+1).every(x=>!x.words) ? cs[next] : src
    // "לביא 9-12 פגישה, 13-17 פיתוח" is one customer. A task that is only called like the work never takes the hours to another one.
    const near = src.words && !src.whom ? cs.slice(0,cs.indexOf(src)).reverse().find(x=>x.rec === src.rec && x.whom && x.route)?.route : undefined
    const other = near && src.route?.customerName !== near.customerName, same = other && src.work ? near : undefined
    const route = other ? same : src.route
    let from = time.draft.from ?? '', to = time.draft.to ?? '', minutes = time.draft.durationMinutes, defaultHours = false
    if (time.allDay || (scope.multi && !time.timed)) {
      from = '09:00'; to = '18:00'; minutes = 540; defaultHours = !time.allDay
    }
    if (scope.to < scope.from) return fail(i,'The range ends before it starts.')
    if ((at(scope.to)-at(scope.from))/DAY >= MAX_DAYS) return fail(i,`A range can cover at most ${MAX_DAYS} days. Split it into shorter ranges.`)
    const before = rows.length
    for (const {from:first,to:last,multi} of own[i] ? [scope] : lists[i]) for (let d = first; d <= last; d = shift(d,1)) {
      if (multi && dow(d) >= 5) continue
      rows.push({date:d,from,to,comment:other ? workComment(src.draft.commentSource,[near]) : src.comment,routeId:route?.id ?? '',defaultHours,durationMinutes:minutes,multi,
        ...(other && !same ? {candidateIds:[near.id,...(src.route ? [src.route.id] : src.draft.candidateIds ?? [])]}
          : !route && (src.draft.customerName || src.draft.candidateIds?.length) ? {customerName:src.draft.customerName,candidateIds:src.draft.candidateIds} : {}),
        ...(src.aliasSource && !same ? {aliasSource:src.aliasSource} : {})})
    }
    if (rows.length === before) return fail(i,'The range has no Sunday–Thursday workdays.')
    if (rows.length > MAX_ROWS) return {error:'Too many reports for one request. Split it into smaller requests.'}
  }
  type Row = typeof rows[number]
  const clash = (a:Row,b:Row) => a !== b && a.date === b.date && !!a.from && !!a.to && !!b.from && !!b.to && a.from < b.to && b.from < a.to
  // Time conflicts exist only within one HRS task: different tasks keep every row, overlapping or not.
  // A specific day overrides the repeated entry of its own resolved route only. Unresolved rows and other routes,
  // even ones sharing an HRS task, are never dropped: same-task overlaps stay visible and editable in the preview,
  // which validates the task IDs finally selected.
  const kept = rows.filter(a=>!(a.multi && !!a.routeId && rows.some(b=>!b.multi && b.routeId === a.routeId && clash(a,b))))
  return {rows:kept.sort((a,b)=>a.date.localeCompare(b.date) || a.from.localeCompare(b.from)).map(r=>({date:r.date,from:r.from,to:r.to,
    comment:r.comment,routeId:r.routeId,defaultHours:r.defaultHours,durationMinutes:r.durationMinutes,
    ...(r.customerName ? {customerName:r.customerName,candidateIds:r.candidateIds} : {}),...(r.aliasSource ? {aliasSource:r.aliasSource} : {})}))}
}

// null = ordinary single entry or edit: the existing path continues.
// error = stop before any fill. rows = plan for inline approval.
export function planReports(text:string,today:string,selectedDate:string,routes:Route[],hints?:DraftHints):Plan {
  const input = plainText(text).trim()
  if (!input || !valid(today)) return null
  const list = hints?.items, items = Array.isArray(list) ? list : []
  const segs = items.length ? modelSegs(input,items) : null
  const model = segs ? build(segs,today,selectedDate,routes) : undefined
  let plan:Plan = model && 'rows' in model ? model : null
  if (!plan) {
    const local = build(segments(input,today,routes),today,selectedDate,routes) ?? null
    plan = local && 'rows' in local ? local : model && 'error' in model ? model : local
  }
  // A failed model plan may not become one report unless the text is a plain timed entry.
  const failed = String(hints?.planError ?? '').trim()
  if (!plan && failed) {
    const t = parseSmartTime(input,today)
    if (t.warnings.length || !(t.from || t.to || t.durationMinutes)) plan = {error:failed}
  }
  const edit = !items.length && hints?.intent === 'edit' && hints.change?.trim() ? hints : undefined
  if (plan && detectReportIntent(input,today,edit).kind !== 'create')
    return 'rows' in plan && plan.rows.length > 1 && !(edit && plan.rows.length === 2 && new Set(plan.rows.map(r=>r.date)).size === 1) ? {error:EDIT_MANY} : null
  return plan
}
