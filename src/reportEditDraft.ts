import { DEFAULT_WORK_NOTE, cutNote, plainText, workComment } from './smartNote'
import type { DraftHints } from './smartLogContract'
import { DOT_ALONE, openLength, writeHours } from './smartHours'
import { parseSmartTime } from './smartTime'
import { HOURS_ONLY, type EditOption } from './reportEditRow'
import { namesCustomer, type Route } from './smartLog'

// hours is set only for a report that HRS keeps without a start and end.
export type EditFields = {from:string; to:string; comment:string; hours?:string}
/** A report of the day in exact values. was = the report as it was read, of = how many the day had then. '' and 0: it stays as it is. */
export type ExactEdit = {
  was:{at:number; of:number; taskId:number; minutes:number; comment:string}
  remove?:boolean
  from:string; to:string; minutes:number; comment:string
  /** The value of its new task in the form. */
  option:string
  /** Nobody named these hours. */
  loose?:boolean
}
// A Smart Log sentence classified as a change to an existing report. exact = what an engine read in it: one or several reports of this day.
export type EditRequest = {date:string; instruction:string; selector:string; note?:string; exact?:ExactEdit[]}

const words = (value:string) => plainText(value).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
// One Hebrew prefix letter may be glued to the first word of a name.
const sameWord = (typed:string, name:string, first:boolean) =>
  typed===name || (first && typed.length>2 && /^[בלמהשו]/u.test(typed) && typed.slice(1)===name)
// The selector is the customer or project as typed. It must appear as whole
// words in one label of the row. An empty selector leaves every row eligible.
export function selectorMatches(selector:string, labels:Array<string|null|undefined>) {
  if (!selector.trim()) return true
  const wanted = words(selector)
  return wanted.length>0 && labels.some(label=>{
    const have = words(label ?? '')
    return have.some((_,start)=>wanted.every((word,i)=>sameWord(word,have[start+i],i===0)))
  })
}

const editLead = /^(?:(?:change|adjust|edit|update|correct)(?:\s+(?:the\s+)?(?:report|entry|hours|time))?(?:\s+to)?|(?:ת?שנה|לעדכן|ת?עדכן|ת?תקן|לשנות|ערוך)(?:\s+(?:את\s+)?(?:ה?דיווח|ה?שעות|ה?שעה))?)(?=[\s,:]|$)[\s,:]*/iu
export function editInstruction(input:string) {
  const value = plainText(input).trim().replace(editLead,'')
  // A date can sit between the command and the range ("change yesterday
  // to 10–12"). Keep "to" in actual ranges like "09:00 to 11:00".
  return value.replace(/^(?:את\s+)?(?:ה?הערה|comment|note)(?:\s+(?:to|ל[-־]?))?\s*[:=]?\s*/iu,'comment: ')
    .replace(/(^|\s)ל[-־]?\s*(?=\d)/gu,'$1')
    .replace(/(^|\s)to\s+(?=\d{1,2}(?::\d{2})?\s*(?:[-–—]|to\s+)\s*\d|\d+\s*(?:hours?|h|minutes?|m)\b)/giu,'$1')
    .replace(/^של\s+(?=אתמול|היום|מחר|שלשום)/u,'')
}

export function isEditRequest(input:string) {
  const value = plainText(input).trim()
  return editLead.test(value) && /(?:\d{1,2}\s*[:–—-]|\d+\s*(?:h\b|שעות)|דיווח|שעות|הערה|\b(?:report|entry|hours|comment)\b)/iu.test(value)
}

const minutes = (v:string) => Number(v.slice(0,2))*60 + Number(v.slice(3,5))
function clock(n:number) {
  if (!Number.isInteger(n) || n < 0 || n >= 1440) throw Error('Select a time on the same day.')
  return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')
}

/** The end of a report. In here midnight is 24:00, the last minute of the day. */
const endClock = (n:number) => n === 1440 ? '24:00' : clock(n)
/** HRS writes the midnight at which a report ends as 00:00, and there it stays. One that did not end then gets 23:59, as everywhere in the app. */
function untilMidnight<T extends EditFields>(base:EditFields, read:(base:EditFields)=>T):T {
  const held = base.to === '00:00' && base.from > '00:00', got = read(held ? {...base,to:'24:00'} : base)
  return got.to === '24:00' ? {...got,to:held ? '00:00' : '23:59'} : got
}
/** "21:00-24:00", "until 00:00": midnight as an end. The reader of times knows no such hour. */
const MIDNIGHT = /((?:\d\s*[-–—]|\d\s+(?:to|until|till)|(?<!\p{L})(?:until|till|עד))\s*[-־]?\s*)(?:24:00|00:00)(?![\d:])/giu

/** "it was at 14:00" for 9:00–12:00: a start behind the old end moves the report, and its length stays. */
const slid = (from:string, base:EditFields) => {
  const end = minutes(from)+minutes(base.to)-minutes(base.from)
  return end <= 1440 ? endClock(end) : base.to
}
// Words people use for a plain change, written the way the readers below know them. Only in front of the text, and never
// inside a comment. In a list the name of a row may stand before them.
const SOME = String.raw`(?:\d[\d.,:]*\s*(?:hours?|hrs?|h|minutes?|mins?|m|שעות|דקות|דק['׳]?)|(?:an?|one|two|three)\s+hours?|half\s+an\s+hour|(?:חצי|רבע)\s+שעה|שעה(?:\s+ו(?:חצי|רבע))?|שעתיים)`
const DID = String.raw`(?:(?:i|we|it)\s+)?(?:start(?:ed|s)?|began|came|arrived|finish(?:ed|es)?|end(?:ed|s)?|left|stopped)|ו?(?:התחלתי|התחלנו|הגעתי|נכנסתי|סיימתי|סיימנו|יצאתי|עזבתי|זה\s+(?:התחיל|נגמר|הסתיים))`
const END = String.raw`(?=\s*(?:[,;]|$))`
// "started an hour late", "סיימתי חצי שעה מוקדם", "started half an hour after", "started and finished an hour late"
const SHIFTED = new RegExp(String.raw`^((?:\S+\s+){0,3}?)(?:((?:${DID})(?:\s+(?:and\s+)?(?:${DID}))?)\s+)?(${SOME})\s+(late|early|after|before|באיחור|מאוחר|מוקדם|אחרי|לפני(?:\s+הזמן)?)${END}`,'iu')
// "add about 30 minutes", "תוסיף בבקשה חצי שעה"; "חסרה שעה", "I forgot half an hour"; "I was there until 14:00"
const FILLED = new RegExp(String.raw`^((?:add|תוסי(?:ף|פי)|הוסף|הוסיפי|להוסיף))\s+(?:(?:me|about|around|please|in|time:?|לי|בבקשה|בערך|שם)\s+)+(?=${SOME})`,'iu')
const MISSING = new RegExp(String.raw`^(?:(?:(?:i\s+)?(?:am\s+|['’]m\s+)?(?:missing|forgot)|חסר(?:ה|ות|ים)?|שכחתי)\s+(?:(?:לי|עוד|another|also)\s+)*(${SOME})|(${SOME})\s+(?:missing|חסר(?:ה|ות|ים)?))${END}`,'iu')
const THERE = /^(?:(?:i|we)\s+(?:was|were)\s+(?:there|here)|(?:i\s+)?stayed|ו?(?:הייתי|היינו)\s+(?:שם|פה)|נשארתי)\s+(?=(?:from|until|till|to|עד|מ)[\s\d-])/iu
// "עשיתי שעה יותר", "it took half an hour longer", "I worked one more hour": the words around more or less; "קצר יותר בשעה" is an hour less.
const AROUND = String.raw`(?:(?:(?:i|we|it)\s+)?(?:(?:have|has|had)\s+)?(?:worked|did|spent|took|was|were|is|needs?|lasted|should\s+be|give)|ו?(?:עשיתי|עשינו|עבדתי|עבדנו|הייתי|היינו|היה|היו|הייתה|לקחה?|נמשך|נמשכה|ארכה|ארך|יש|תן|תני)(?:\s+(?:לי|שם))?)`
// "needs an hour", "give an hour to Orchid": without a word for more this may be the new length as well as an hour more.
const TOOK = new RegExp(String.raw`^(?!(?:\p{L}+\s+)?(?:needs?|give|תן|תני)(?:\s+(?:לי|שם))?\s+${SOME}(?!\s+(?:more|less|longer|shorter|extra|נוספת|נוספות|נוסף|יותר|פחות))${END})${AROUND}\s+(?=(?:(?:another|an?\s+extra|עוד|פחות|יותר)\s+(?:${SOME}|hours?)|(?:${SOME}|\S+\s+(?:more|extra|additional|fewer|less)\s+(?:hours?|minutes?|mins?))(?:\s+(?:more|less|longer|shorter|extra|נוספת|נוספות|נוסף|יותר|פחות))?|(?:missing|חסר)\S*\s+${SOME})(?:\s+than\s+(?:that|this))?${END})|\s+than\s+(?:that|this)${END}`,'giu')
const TALLER = new RegExp(String.raw`^(?:${AROUND}\s+)?(?:יותר\s+(ארוך|קצר)ה?|(ארוך|קצר)ה?\s+יותר)\s+ב[-־]?\s*(${SOME})${END}`,'iu')
// "take 30 minutes off"
const OFF = new RegExp(String.raw`^(?:take|knock)\s+(${SOME})\s+off${END}`,'iu')
// "wrong customer, should be Orchid"
const MISTAKEN = String.raw`^(?:(?:the\s+)?wrong\s+(?:customer|client|project|task)|(?:ה?לקוח|ה?פרויקט|ה?משימה)\s+(?:הזה\s+|הזאת\s+)?לא\s+נכו(?:ן|נה)|טעות\s+ב(?:לקוח|פרויקט|משימה))`
const WRONG = new RegExp(MISTAKEN+String.raw`\s*[,;:.–—-]\s*(?=\S)`,'iu'), ONLY_WRONG = new RegExp(MISTAKEN+String.raw`[\s.!]*$`,'iu')
// "4 hours instead of 3", "10-12 ולא 9-12". "version 12 instead of 11" are words of the work.
const NOT_HOURS = new RegExp(String.raw`^(.*?)\s+(?:instead\s+of|rather\s+than|not|במקום|ולא|לא)\s+\d[\d.:,]*(?:\s*[-–—]\s*\d[\d.:]*)?(?:\s*(?:hours?|hrs?|h|שעות))?${END}`,'iu')
const TIMEY = /^(?:hours?|hrs?|h|minutes?|mins?|m|[ap]m|from|to|until|till|at|make|it|change|only|was|should|must|be|actually|please|start(?:ed|s)?|finish(?:ed|es)?|end(?:ed|s)?|שעות|שעה|שעתיים|דקות|ו?חצי|ו?רבע|[מבל]|עד|רק|זה|היה|צרי(?:ך|כה)|אמור|להיות|בעצם|בבקשה|ת?שנה|התחלתי|סיימתי)$/iu
export function plainer(text:string, listed = false) {
  const said = (word:string, en:string, he:string) => /[a-z]/i.test(word) ? en : he
  return text
    .replace(SHIFTED,(all:string,lead:string,did:string|undefined,by:string,way:string) =>
      (lead && !listed) || (!did && /^(?:after|before|אחרי|לפני)$/iu.test(way)) ? all :
        lead+(did ? did+' ' : '')+by+' '+(/^(?:late|after|באיחור|מאוחר|אחרי)$/iu.test(way) ? said(way,'later','מאוחר יותר') : said(way,'earlier','קודם')))
    .replace(TOOK,'').replace(TALLER,(_:string,a?:string,b?:string,by='')=>((a ?? b) === 'ארוך' ? 'תוסיף ' : 'תוריד ')+by)
    .replace(WRONG,'').replace(OFF,'subtract $1').replace(FILLED,'$1 ').replace(MISSING,(_:string,a?:string,b?:string)=>said(a ?? b ?? '','add ','תוסיף ')+(a ?? b)).replace(THERE,'')
    .replace(NOT_HOURS,(all:string,head:string)=>/\d/.test(head) && (listed || head.split(/[\s\d.,:–—-]+/u).every(w=>!w || TIMEY.test(w))) ? head : all)
}
// "תכתוב שיחה עם דנה", "write in the comment: call with Dana": the words of the comment. "תכתוב 10-12" is a time, "write tests" is work.
const WRITTEN = /^(?:(?:please|בבקשה)\s+)*(?:(?:write|put\s+down)(?:\s+in\s+(?:the\s+)?(?:comment|note)\s*:?|\s*:)|(?:ת?כת(?:וב|בי)|ת?רש(?:ום|מי))(?:\s+(?:ב?הערה|בתיאור))?\s*:?)\s+(\S.*)$/iu
// "10-12, write in the comment: …", "תכתוב את ההערה: …": the mark of the comment says it already.
const WRITING = /(?:^|[\s,;]+)(?:(?:please|and|also|בבקשה|ו?גם)\s+)*(?:(?:write|put|set)(?:\s+(?:down|in|a|the|my|new))*|ו?(?:ת?כת(?:וב|בי)|ת?רש(?:ום|מי)|ת?שי(?:ם|מי))(?:\s+(?:לי|את))*)\s*$/iu
// "התחלתי ב-10 שיחה עם רון": the work begins behind the hour.
const THEN = /^((?:i\s+)?(?:started|finished|ended)\s+at\s+\d{1,2}(?::\d\d)?(?:\s*[ap]m)?|ו?(?:התחלתי|סיימתי)\s+ב[-־]?\s*\d{1,2}(?::\d\d)?)\s+(?=\p{L})(?!(?:and|to|until|till|with|for|the|in|at|or|on|ב|ל|עד|של)(?:\s|[-־])|ו\p{L}|סיימתי|התחלתי|ב(?:בוקר|ערב|לילה|צו?הריי?ם)|אח|instead|not|במקום|לא\s|early|late|earlier|later)/iu
// "add to the note: with Ron" is more for the comment that is there.
const MORE_NOTE = /(?:^ו?|\s*[,;]\s*|\s+(?:and|ו?גם)\s+|\s+ו(?=תוסי|הוס|להוס))(?:(?:please|also|and|בבקשה|גם)\s+)*(?:(?:add|append)\s+(?:this\s+)?to\s+(?:(?:the|my)\s+)?(?:note|comment|description)|(?:תוסי(?:ף|פי)|הוסף|הוסיפי|להוסיף)\s+ל(?:הערה|תיאור))\s*(?:[:,–—-]\s*)?(\S.*)$/iu
export function moreNote(typed:string):{head:string; words:string; add:(comment:string,words?:string)=>string}|null {
  const text = plainText(typed).trim(), more = MORE_NOTE.exec(text)
  return more ? {head:text.slice(0,more.index),words:more[1],add:(comment,words = more[1]) => comment.trim() && comment !== DEFAULT_WORK_NOTE ? comment+', '+words : words} : null
}
/** "of Acme: with Dana", "של גלים עם דנה": whose comment it is, and the words for it. of = what `mine` finds under that name, false = the
 *  name of somebody else or nothing to add, null = "of" something that is no name. Nobody is named: null. */
export function whose<T>(said:string, mine:(name:string)=>T|null, other:(name:string)=>boolean):{of:T|false|null; words?:string}|null {
  const [,sure,rest = ''] = /^(?:(of|של)\s+|(?:for|on)\s+|[בל][-־]?(?=\S))(\S.*)$/iu.exec(said) ?? [], mark = /\s*:\s*|\s+[-–—]\s+/u.exec(rest)
  const all = rest.split(' '), end = all.findIndex(w=>w.endsWith(','))+1 || all.length
  // Without a mark: "of Orchid Labs with Dana", the longest name first.
  for (let n = mark ? 1 : end; n > 0; n--) {
    const name = mark ? rest.slice(0,mark.index) : all.slice(0,n).join(' ').replace(/,$/u,''), words = mark ? rest.slice(mark.index+mark[0].length) : all.slice(n).join(' ')
    if (!mark && !/[\p{L}\p{N}]/u.test(name.replace(ROW_WORDS,' '))) break
    const of = mine(name) ?? ((mark || sure) && other(name) ? false : null)
    if (of !== null && (words || sure)) return {of:words ? of : false,words}
  }
  return sure ? {of:null} : null
}
/** What says only that it is about a report. */
export const ROW_WORDS = /['’]s(?!\p{L})|(?<!\p{L})(?:on|the|my|this|reports?|entry|row|customer|ב|ו|של|ה?דיווח|ה?שורה|ה?לקוח|הזה|הזאת)(?!\p{L})/giu

const OTHER_DAY = (date:string) => 'This edit is for '+date+'. Select the report on the intended day. A report keeps its date: to move it, log it again on the right day and then delete this one.'
const LENGTH_ONLY = 'HRS keeps only the hours of this report, not a start and end. Say its length, for example 2h.'

// The employee, date and linked ticket belong to the selected row. A model can
// only suggest a comment grounded in the instruction.
function editFields(input:string, date:string, today:string, base:EditFields, noteHint?:string):EditFields {
  const text = editInstruction(input)
  if (!text || /[\r\n]|\[HRS-PM:|\b[A-Z][A-Z0-9_]+-\d+\b/i.test(input)) {
    throw Error('Describe a time or comment change for this report only.')
  }
  const parsed = parseSmartTime(text,today)
  if (parsed.warnings.length) throw Error(parsed.warnings[0])
  if (parsed.date && parsed.date !== date) throw Error(OTHER_DAY(date))
  const {remainder,durationMinutes} = parsed
  const note = () => {
    if (/\d{1,2}:\d{2}/.test(remainder)) throw Error('Specify a time range, for example 09:00–12:00.')
    if (!/[^\s,.:]/u.test(parsed.from || parsed.to || durationMinutes ? unframed(remainder) : remainder.replace(FRAME,' '))) return base.comment
    const value = workComment(remainder,[],noteHint)
    return value === DEFAULT_WORK_NOTE && !remainder.includes(DEFAULT_WORK_NOTE) ? base.comment : value
  }
  if (base.hours !== undefined) {
    if (parsed.from || parsed.to) throw Error(LENGTH_ONLY)
    return {...base,hours:durationMinutes ? clock(durationMinutes) : base.hours,comment:note()}
  }
  // "עד 3", "from 2": one small clock is the afternoon, unless "03:00" or the morning was written.
  if (!!parsed.from !== !!parsed.to && !/(?<!\d)0\d/.test(input)) {
    if (parsed.from && minutes(parsed.from) < 360) parsed.from = clock(minutes(parsed.from)+720)
    if (parsed.to && minutes(parsed.to) < 480 && (durationMinutes || minutes(parsed.to) <= minutes(base.from))) parsed.to = clock(minutes(parsed.to)+720)
  }
  const from = parsed.from ?? (parsed.to && durationMinutes ? clock(minutes(parsed.to)-durationMinutes) : base.from)
  let to = parsed.to ?? (durationMinutes ? endClock(minutes(from)+durationMinutes) : base.to)
  if (parsed.from && !parsed.to && !durationMinutes && minutes(from) >= minutes(to)) to = slid(from,base)
  if (minutes(from) >= minutes(to)) throw Error('End must be after start on the same day.')
  return {from,to,comment:note()}
}

const NO_CHANGE = 'No changes detected. Specify a new time or comment.'
const same = (a:EditFields, b:EditFields) => a.from===b.from && a.to===b.to && a.hours===b.hours && a.comment===b.comment
function changedFields(input:string, date:string, today:string, base:EditFields, noteHint?:string):EditFields {
  const next = editFields(input,date,today,base,noteHint)
  if (same(next,base)) throw Error(NO_CHANGE)
  return next
}
export const previewEdit = (input:string, date:string, today:string, base:EditFields, noteHint?:string):EditFields =>
  untilMidnight(base,base=>changedFields(input,date,today,base,noteHint))

export type ReportIntent = {kind:'create'}|{kind:'clarify',message:string}|{kind:'edit',date:string|null,instruction:string,selector:string}

const VERB = 'ת?שנה|תשני|לשנות|[תל]?עדכ[ןנ]י?|[תל]?תק[ןנ]י?|[תל]?ערו[ךכ]י?|[תל]קצרי?|להאריך|change|adjust|edit|update|correct|shorten|extend'
const DATE = String.raw`אתמול|שלשום|(?<!כל\s)היום|מחר|yesterday|today|tomorrow|\d{4}-\d{2}-\d{2}|\d{1,2}[/.]\d{1,2}[/.]\d{2,4}|\d{1,2}\/\d{1,2}`
export const EDIT = new RegExp(String.raw`(?:^|\s)(?:${VERB})(?=[\s,:]|$)`,'iu')
const NEGATED = new RegExp(String.raw`(?:^|\s)(?:אל|לא|don['’]?t|do not|never)\s+(?:${VERB})(?=[\s,:]|$)`,'iu')
const DATES = new RegExp(String.raw`(?<![\p{L}\d])(?:${DATE})(?![\p{L}\d])`,'giu')
const LEAD = new RegExp(String.raw`^(?:(?:(?:on|of|for|in|של|מ)\s+|ב|מ(?=\S+\s+ל))?(?:the\s+)?(?:ה?דיווח|report|entry|${DATE})(?:['’]s)?(?=[\s,:]|$)[\s,:]*)+`,'iu')
export const UNSUPPORTED = /(?:^|\s)(?:ת?מחק[יו]?|למחוק|ת?בטל[יו]?|לבטל|ת?עביר[יו]?|להעביר|ת?זיז[יו]?|להזיז|delete|remove|cancel|move)(?=[\s,:]|$)/iu
export const NOUN = /דיווח|הערה|שרשמתי|שדיווחתי|\b(?:report|entry|comment|note)\b/iu
const WRITE = /(?:^|\s)(?:ת?כתו?ב[יו]?|ת?רשו?ם|ת?רשמ[יו]|write|set|put)(?=[\s,:]|$)/iu
export const CUE = /(?:^|\s)(?:טעיתי|בעצם|actually|my mistake|correction)(?=[\s,:]|$)/iu
const COMMENT = /(?:^|\s)(?:[ובל]?ה?הערה|comment|note)(?=[\s:=])[\s:=]*(.+)$/isu
const NEG = /(?:^|[,\s]+)(?:ו?לא|and not|not|instead of|rather than|במקום)\s+[^,.;]*?(?=\s+(?:אלא|but)\s|[,.;]|$)/giu
const CMD = new RegExp(String.raw`^(?:${VERB})(?=[\s,:]|$)[\s,:]*`,'iu')
const POLITE = /^(?:(?:please|pls|בבקשה|אנא|נא)[\s,]+)+/iu
// "מאתמול" / "להיום" / "שמאתמול" / "מ-12/01/2027": a prefix glued to a day.
const GLUED = /(?<![\p{L}\d])[ושמלבד]{1,2}[-־]?(?=(?:אתמול|שלשום|היום|מחר|מחרתיים)(?![\p{L}\d])|\d{4}-\d{2}-\d{2}|\d{1,2}[/.]\d{1,2}[/.]\d{2,4})/gu
const OF = new RegExp(String.raw`(?<![\p{L}\d])(?:של|of|from|for)\s+(?=(?:${DATE})(?![\p{L}\d]))`,'giu')
const FILL = /(?<![\p{L}\d])(?:את|ה?דיווח|ה?שעות|ה?שעה|בבקשה|תודה|the|my|report|entry|hours|time|of|on|to|please|thanks)(?![\p{L}\d])|['’]s\b/giu
const WHO = /^(?:ב[-־]?|של\s+|אצל\s+|עבור\s+)(?!בוקר|ערב|לילה|צהריים|טעות|סוף)([\p{L}\d][^\s,;:]*(?:\s+[^\s,;:]+)?)$/u
const TO = /(?:^|\s)(?:to\s+|ל[-־]?\s*)(?=\d{1,3}(?::\d{2}|\s*(?:[-–—]|to\s|עד\s|h\b|hours?\b|hrs?\b|m\b|min|שעות|דקות))|שע|חצי|רבע|כל היום|half|an?\s+hour)/iu
const HOURS = ['אחת','שתיים','שלוש','ארבע','חמש','שש','שבע','שמונה','תשע','עשר','אחת עשרה','שתים עשרה']

// "בארבע" / "at 4" / "16:00" -> HH:MM. A bare small hour is read as afternoon
// (end before 9, start before 6) unless the text marks morning or uses 0H.
function clockOf(s:string, end:boolean):string|null {
  const d = /(\d{1,2})(?:[:.](\d{2}))?\s*([ap]m\b)?/i.exec(s)
  let h = d ? Number(d[1]) : -1, m = Number(d?.[2] ?? 0)
  if (!d) {
    const w = s.replace(/שתיים עשרה/u,'שתים עשרה')
    HOURS.forEach((x,i) => { if (w.includes(x)) h = i+1 })
    m = /\sוחצי/u.test(s) ? 30 : /\sורבע/u.test(s) ? 15 : 0
  }
  const pm = /^p/i.test(d?.[3] ?? '') || /אחה"צ|אחר הצהריים|בערב|afternoon|evening/iu.test(s)
  const am = (!!d?.[3] && !pm) || /בבוקר|morning|(?:^|\D)0\d/iu.test(s)
  if (h > 0 && h < 12 && (pm || (!am && h < (end ? 9 : 6)))) h += 12
  return h < 0 || h > 23 || m > 59 ? null : String(h).padStart(2,'0')+':'+String(m).padStart(2,'0')
}

// Emit only a time string that parseSmartTime reads back as exactly these
// fields with no leftover words, so previewEdit keeps the existing comment.
function timeText(today:string, from:string|null, to:string|null, dur:number|null):string|null {
  if (from && to) dur = null
  const head = from && to ? from+'-'+to : from ? 'at '+from : to ? 'עד '+to : ''
  const durs = dur ? [dur%60 ? '' : dur/60+'h', dur===90 ? 'שעה וחצי' : '', dur+'m', dur+' minutes'] : ['']
  for (const d of durs) {
    const s = [head,d].filter(Boolean).join(' ')
    if (!s || (dur && !d)) continue
    const p = parseSmartTime(s,today)
    if (!p.warnings.length && !p.remainder.trim() && p.from===from && p.to===to && (!!(from && to) || (p.durationMinutes||null)===(dur||null))) return s
  }
  return null
}

// The local model decides by meaning; explicit wording is the offline fallback
// and also rescues clear commands the model misread. A failed edit never
// becomes a new report: it asks instead. A sentence that opens with the edit
// verb and leaves no unexplained words overrides the model; one that leaves an
// unexplained object ("Update hours report page 2h") is a work note.
export function detectReportIntent(text:string, today:string, hints?:DraftHints):ReportIntent {
  const v = plainText(text).trim().replace(/[?!.\s]+$/u,'').replace(POLITE,'')
  const clarify = (message:string):ReportIntent => ({kind:'clarify',message})
  const intent = hints?.intent, edit = EDIT.test(v), noun = NOUN.test(v), lead = CMD.test(v)
  if (NEGATED.test(v)) return clarify('Nothing was changed. Say what to change, for example "change yesterday to 10:00–14:00".')
  if (noun && UNSUPPORTED.test(v)) return clarify('To move a report to another customer or to delete it, open its day in the calendar and press Edit or Delete.')
  if (LONGER.test(v)) return clarify('To make a report longer or shorter, say its new hours (for example 10:00–14:00 or 4h), or open its day in the calendar, press Edit and write “add 30 minutes”.')
  const time = (src:string, field:string):string|null => {
    if (!src.trim()) return null
    const p = parseSmartTime(src,today)
    if (p.warnings.length) return null
    const point = (field==='start' || field==='end') && !(p.from && p.to) && !p.durationMinutes
    const c = point ? clockOf(src.replace(DATES,' '),field==='end') : null
    return c ? timeText(today,field==='end' ? null : c,field==='end' ? c : null,null) : timeText(today,p.from,p.to,p.durationMinutes)
  }
  const change = plainText(hints?.change ?? '').trim()
  let instruction:string|null = intent==='edit' && change
    ? (hints?.field==='comment' ? 'comment: '+change : time(change,hints?.field ?? '')) : null
  const cm = COMMENT.exec(v)
  const head = editInstruction((cm ? v.slice(0,cm.index) : v).replace(GLUED,'')).replace(OF,'').replace(NEG,'').replace(/(^|\s)ל[-־]?(?=שע|חצי|רבע|כל היום)/gu,'$1')
  const field = /(?:^|\s)(?:סיימתי|נגמר|הסתיים|finished|ended)\s/iu.test(head) ? 'end' : /(?:^|\s)(?:התחלתי|started)\s/iu.test(head) ? 'start' : ''
  const t = time(head,field)
  const rest = (cm?.[1] ?? '').replace(LEAD,'')
  const comment = (edit ? rest.replace(/^(?:to\s+|ל[-־]?(?=\S))/iu,'') : rest).trim()
  // Words the command does not explain. One marked name ("בנויה") selects the
  // customer or project; anything else makes a leading verb ambiguous.
  const left = parseSmartTime(head,today).remainder.replace(CMD,'').replace(FILL,' ').replace(/[\s,]+/gu,' ').trim()
  const who = lead ? WHO.exec(left) : null
  const clean = lead && (!left || !!who)
  const firm = clean && !!t && (noun || TO.test(v))
  const loose = intent!=='create' && (isEditRequest(v) || (edit && noun)) && (lead ? clean || TO.test(v) : !/^\d/.test(v))
  if (!instruction) {
    if (cm) {
      if (comment && (intent==='edit' || edit || (!t && WRITE.test(v)))) instruction = t ? t+' '+comment : 'comment: '+comment
    } else if (t && (intent==='edit' || firm || loose || (intent!=='create' && CUE.test(v)))) instruction = t
  }
  // "ל-9-12" read by the model as "end at 12": the full range the text states wins over one matching side of it.
  const sides = !cm && t ? /^(\d\d:\d\d)-(\d\d:\d\d)$/.exec(t) : null
  if (sides && (instruction === 'at '+sides[1] || instruction === 'עד '+sides[2])) instruction = t
  // Glued day prefixes are normalized everywhere except inside the literal
  // comment text. A date that is written but not resolved to exactly one
  // valid day never falls back to the selected day.
  const body = instruction && instruction.startsWith('comment: ') ? instruction.slice(9) : comment
  const cut = body ? v.lastIndexOf(body) : -1
  const nv = cut < 0 ? v.replace(GLUED,'') : v.slice(0,cut).replace(GLUED,'')+v.slice(cut)
  const days = new Set((nv.match(DATES) ?? []).map(d => d.toLowerCase())), day = parseSmartTime(nv,today)
  const bad = days.size > 1 ? 'Which day should change? Mention one date; moving a report to another day is not supported.'
    : (days.size && !day.date) || day.warnings.some(w => w.endsWith('date.')) ? 'Check the date: mention one valid day, for example yesterday or 2026-12-31.' : ''
  if (!instruction) {
    if (intent==='edit' || loose) {
      return clarify(bad || 'Say what to change: the new hours (for example 10:00–14:00 or 2h) or the new comment. For another customer or task, open the day in the calendar and press Edit.')
    }
    return intent==='clarify' ? clarify('Is this a new report or a change to an existing one? Add the date and the hours or comment.') : {kind:'create'}
  }
  if (bad) return clarify(bad)
  // "את" or "הדיווח של אתמול" proposed as a customer names no report.
  const names = (s?:string) => s && /[\p{L}\d]/u.test(s.replace(OF,'').replace(DATES,' ').replace(FILL,' ')) ? s : ''
  const selector = (names(hints?.project) || names(hints?.customer) || who?.[1] || '').trim()
  return {kind:'edit', date:day.date, instruction, selector:instruction.includes(selector) ? '' : selector}
}

// ---- The free text line of the edit form -----------------------------------
// It also understands another customer or task: "move to Acme", "task: Design",
// "תעביר לבנק הדגמה". A name counts only when it is one of the offered choices.
const POLITELY = /^(?:(?:please|pls|actually|sorry|oops|(?:can|could|would)\s+you|i\s+(?:need|want|have|forgot)\s+to|i['’]d\s+like\s+to|(?:need|want|forgot)\s+to|בבקשה|אנא|נא|בעצם|סליחה|טעיתי|טעות|אופס|(?:(?:אני\s+)?(?:רוצה|צרי(?:ך|כה)|שכחתי)|אפשר|(?:אתה?\s+)?יכולה?)(?=\s+(?:[לת]\p{L}{2})))[\s,]+)+/iu
const MOVE = /^(?:move|transfer|reassign|assign|switch|ת?עביר[יו]?|להעביר|העבר|העבירי|ת?זיז[יו]?|להזיז|הזז|ת?שייך|תשייכי|לשייך|ת?חליף|תחליפי|להחליף|החלף|החליפי)(?=[\s,:]|$)\s*/iu
const ALTER = new RegExp(String.raw`^(?:${VERB}|set|שני)(?=[\s,:]|$)\s*`,'iu')
const THING = /^(?:(?:the|this|that|my|it|את|זה|הזה|אותו|אותה|(?:ה?דיווח|ה?שעות|ה?שורה|report|entry|hours|row)(?:['’]s)?)(?=[\s,:]|$)\s*)+/iu
const LEVEL = /^(?:(?:the|a|an|another|different|other|new|correct|right)\s+)*(?:(customer|client|ה?לקוח)|(project|ה?פרויקט)|(task|ה?משימה))(?:\s+(?:אחרת?|חדשה?|ה?נכו(?:ן|נה)|is|was|should\s+be|הוא|היא|זה|היה|צריך\s+להיות|צריכה\s+להיות))*(?=[\s:=]|$)\s*/iu
// "its for X", "זה היה ל-X", "should be X"
const WAS = /^(?:(?:it['’]?s|it|this|that|was|is|should\s+be|actually|זה|היה|הייתה|צריך\s+להיות|בעצם)(?=[\s,:]|$)[\s,:]*)+/iu
const PREP = /^(?:(?:to|into|under|onto|for|אל|עבור|של)\s+|ל[-־]?\s*(?=\S))/iu
const FROM_TO = /^(?:from\s+|מ[-־]?\s*)(?:.+?)(?:\s+to\s+|\s+ל[-־]?\s*)(?=\S)/iu

// Commands about the time of this report: "start at 8:30", "finish at 13:00", "add half an hour", "להאריך בשעה",
// "30 minutes less", "move it an hour later". A length without "to" is added or taken off, it is not the new total.
const FROM = String.raw`start(?:s|ed)?(?:\s+time)?|beg[ia]n|(?:שעת\s+)?ה?התחלה|להתחיל|תתחילי?|התחלתי|התחלנו|מתחילה?|התחילה?|התחל|הגעתי|הגענו|נכנסתי|נכנסנו|came|arrived`
const UNTIL = String.raw`end(?:s|ed)?(?:\s+time)?|finish(?:es|ed)?|(?:שעת\s+)?ה?סיום|לסיים|תסיי[םמ]י?|סיימתי|סיימנו|מסיי(?:ם|מת)|מסתיי(?:ם|מת)|סיים|נגמרה?|הסתיימ?ה?ם?|finishing|ending|left|stop(?:s|ped)?|יצאתי|יצאנו|עזבתי|עזבנו|הפסקתי|הפסקנו`
const MORE = String.raw`add|extend|lengthen|prolong|increase|raise|bump(?:\s+up)?|plus|another|להוסיף|תוסי[ףפ]י?|הוסיפי|הוסף|להאריך|תארי[ךכ]י?|הארי[ךכ]י?|להגדיל|תגדילי?|הגדל|הגדילי|להעלות|תעל[הי]|עוד`
const LESS = String.raw`shorten|cut(?:\s+down)?|bring\s+down|reduce|decrease|lower|shrink|trim|remove|subtract|deduct|take\s+off|knock\s+off|minus|לקצר|תקצרי?|קצרי?|להוריד|תורידי?|הורידי|הורד|להפחית|תפחיתי?|להקטין|תקטי(?:ן|ני)|הקטן|הקטיני|לצמצם|תצמצ(?:ם|מי)|לקזז|תקזזי?|לנכות|תנכ[הי]|להחסיר|תחסירי?`
const SHIFT = String.raw`move|shift|להזיז|תזיזי?|הזיזי|הזז`
const DELAY = String.raw`push|postpone|delay|לדחות|תדחי|תדחה|דחי|דחה`
const ADVANCE = String.raw`bring\s+forward|להקדים|תקדי[םמ]י?|הקדימי|הקדם`
const THIS = String.raw`it|i|this|the|my|report|entry|hours|את|זה|ה?דיווח|ה?שעות`
const LENGTH = String.raw`(?:\d|half|an?\s+hour|חצי|רבע|שעה|שעתיים)`
const TIMED = String.raw`(?:${FROM}|${UNTIL}|${MORE}|${LESS}|${SHIFT}|${DELAY}|${ADVANCE})\s+(?:(?:at|by|to|it)\s+|[לב][-־]?\s*)*${LENGTH}`
const WAYS:[RegExp,'length'|'both',1|-1][] = [
  [/\s+(?:later|קדימה|מאוחר\s+יותר)$/iu,'both',1], [/\s+(?:earlier|אחורה|מוקדם\s+יותר|קודם)$/iu,'both',-1],
  [/\s+(?:more|longer|extra|נוספת|נוספות|נוסף|יותר)$/iu,'length',1], [/\s+(?:less|shorter|פחות)$/iu,'length',-1]
]
// A length as it is written, and the words that make it more or less of what is there.
const SPAN = String.raw`(?:(?:\d+(?:\.\d+)?|one|two|three|half\s+an|(?:a\s+)?quarter\s+of\s+an|an?)\s*(?:hours?|hrs?|h|minutes?|mins?|m)|(?:חצי|רבע)\s+שעה|שעה(?!\s+(?:\d|${HOURS.join('|')}))|שעתיים|(?:\d+(?:\.\d+)?|שתי|שלוש|ארבע|חמש|עשר|עשרים|שלושים|ארבעים|חמישים)\s*(?:שעות|דקות|דק['׳]?))`
const MOREORLESS = 'more|longer|extra|additional|less|fewer|shorter|later|earlier|נוספת|נוספות|נוסף|יותר|פחות|מאוחר|מוקדם|קודם'
const BY = String.raw`(?:by\s+|ב[-־]?\s*)`
const RELATIVE = new RegExp(String.raw`(?:^|\s)(?:${BY}|(?:${MOREORLESS})\s+${BY}?)${SPAN}(?=[\s,.]|$)|(?:^|\s)(?:${SPAN}\s+(?:${MOREORLESS})|\+\s*${SPAN})(?=[\s,.]|$)`,'iu')
// "started and finished 30 minutes later": both ends move, not only the one beside the amount.
const BOTH_ENDS = new RegExp(String.raw`(?<!\S)(?:both\s+(?:the\s+)?)?(?:(?:${FROM})\s+(?:and\s+(?:the\s+)?|ו)(?:${UNTIL})|(?:${UNTIL})\s+(?:and\s+(?:the\s+)?|ו)(?:${FROM}))\s+(?=${BY}?${SPAN}\s+(?:later|earlier|מאוחר|מוקדם|קודם)(?!\p{L}))`,'giu')
const COMMANDED = new RegExp(String.raw`(?:^|\s)(?:ו[-־]?)?(?:${MORE}|${LESS}|${SHIFT}|${DELAY}|${ADVANCE})\s+(?:(?:${THIS}|${MORE}|back|forward|up|only|just|רק|לי|לזה|אחורה|קדימה)\s+|${BY})*(?:${SPAN}|hour)(?=[\s,.]|$)`,'iu')
const LACKING = new RegExp(String.raw`(?:^|\s)(?:missing|forgot|חסר(?:ה|ות|ים)?|שכחתי)\s+(?:(?:לי|עוד|another|also)\s+)*${SOME}(?=[\s,.]|$)|(?:^|\s)\S+\s+(?:more|extra|additional|less|fewer)\s+(?:hours?|minutes?|mins?)(?=[\s,.]|$)`,'iu')
/** An amount that is added to or taken from what is there, wherever it stands: "עוד שעה", "by 30 minutes", "one more hour", "חסרה שעה". */
export const moreOrLess = (text:string) => COMMANDED.test(text) || RELATIVE.test(text) || LACKING.test(text)
// "הייתה הפסקה של חצי שעה", "break 12:00-12:30": the time of a break is not the time of the report. "10-12 after the break"
// and "הפסקתי ב-12" say the time of the work.
const PAUSE = String.raw`(?<!\p{L})[ובלהמש]{0,3}(?:הפסק(?:ה|ות|ת)|מנוחה|עצירה|ארוחת\s+צהרי{1,2}ם(?!\s+עם))(?!\p{L})|(?<![a-z])(?:breaks?(?!\s+(?:down|up|out|into))|paused?|lunch(?!\s+(?:with|meeting)))(?![a-z])`
const PAUSED = new RegExp(PAUSE+String.raw`|(?<!\p{L})(?:הפסקתי|הפסקנו|עצרתי|עצרנו|נחתי|נחנו)(?!\p{L})|(?<![a-z])stopped\s+(?:at\s+[\d:]+\s+)?for(?![a-z])`,'iu')
const ASIDE = new RegExp(PAUSE+String.raw`|(?<!\p{L})(?:there|had|have|took|with|including|an?|we|short|long|coffee|קפה|צהרי{1,2}ם|אוכל|לקחתי|לקחנו|עשיתי|עשינו|יצאתי|יצאנו|היה|היתה|עם|כולל|קצרה|ארוכה|של|לי|לנו|[בלמ])(?!\p{L})`,'giu')
/** alone = the break is all that the text says beside its time. */
export function pauses(text:string, today:string, alone = false) {
  const {from,to,durationMinutes,remainder,warnings} = parseSmartTime(text.replace(/\bhalf[\s-]+(?:an[\s-]+)?hour\b/giu,'30 minutes').replace(AN_HOUR,'1 hour').replace(/(\d)-(?=min|hour)/giu,'$1 '),today)
  const bare = !/[\p{L}\p{N}]/u.test(remainder.replace(ASIDE,' ').replace(FRAME,' '))
  if ((!from && !to) || (durationMinutes && !(from && to))) return (!!durationMinutes || warnings.length > 0) && PAUSED.test(text) && (bare || !alone)
  return (from && to ? PAUSED : new RegExp(PAUSE,'iu')).test(text) && bare
}
// A Smart Log sentence such as "extend yesterday's report by 30 minutes".
const LONGER = new RegExp(String.raw`(?:^|\s)(?:extend|lengthen|prolong|shorten|להאריך|תארי[ךכ]י?|הארי[ךכ]י?|לקצר|תקצרי?|קצרי?)\s(?:.*\s)?${BY}${SPAN}(?=[\s,.]|$)`,'iu')
// Words that only frame a time: "it was 2h", "make it 10:00–12:00", "רק שעתיים".
const FRAME = new RegExp(String.raw`(?<![^\s,.])(?:^(?:keep|leave|תשאיר[יו]?|להשאיר)|${FROM}|${UNTIL}|${MORE}|${LESS}|${SHIFT}|${DELAY}|${ADVANCE}|${VERB}|${THIS}|that|those|they|was|were|is|are|be|times?|duration|length|(?:in\s+)?total|real(?=\s+hours(?!\p{L}))|(?:new|correct|right)(?=\s+(?:hours|times?)(?!\p{L}))|make|set|let|should|only|just|took|lasted|at|from|to|for|and|actually|sorry|oops|instead|rather|worked|mistake|היה|הייתה|היו|יהיה|הן|הם|ה?זמן|ה?משך|ה?אורך|סה["״]כ|סך\s+הכו?ל|(?<=שעות\s+)ה?(?:חדשות|נכונות|אמיתיות)|צרי(?:ך|כה)|להיות|רק|לקח|ארך|בעצם|סליחה|טעיתי|טעות|אופס|במקום|הייתי|היינו|עבדתי|עבדנו|אמור|תרש(?:ום|מי)|תעשי?|תעשה|ת?שי(?:ם|מי))(?![^\s,.:])`,'giu')
// What else may stand beside a time and says nothing about the work: "I was there 3 hours", "please 10-12 on that day". "Not", "over" and "before" would change the time.
const SMALL = /(?<![^\s,.])(?:in\s+(?:fact|the\s+end)|on|of|in|with|there(?!\s+(?:is|are|was|were|be)(?!\p{L}))|here|we|did|had|have|has|been|would|must|please|thanks|ok(?:ay)?|yes|so|well|then|about|around|approx(?:imately)?|roughly|exactly|almost|nearly|really|maybe|probably|think|guess|meant|day|בערך|בדיוק|כמעט|אולי|ממש|בסוף|בסך\s+הכו?ל|בסה["״]כ|למעשה|בפועל|נראה|חושב(?:ת)?|התכוונתי|ש?זה|ש?היה|ש?הייתה|שם|פה|כאן|לי|לנו|של|על|עשיתי|עשינו|בבקשה|תודה|אוקיי?|כן|אז|ב?יום)(?![^\s,.:])/giu
// "Make it an hour", "an hour at Acme": the time reader knows this hour only as a figure. "Start an hour" says no length.
const AN_HOUR = /(?<!\p{L})(?:an?|one)\s+hour(?!\p{L}|\s+and\s+a\s+half)/iu, BOUND = new RegExp(String.raw`(?<!\p{L})(?:${FROM}|${UNTIL})(?!\p{L})`,'iu')
// Words that make more or less of the report, or move it: "take an hour off Acme" is not "Acme, an hour".
const RESCALES = new RegExp(String.raw`(?<!\p{L})(?:${MORE}|${LESS}|${SHIFT}|${DELAY}|${ADVANCE})(?!\p{L})`,'iu')
// What is left beside a time without its small words, "ב-Acme" as the name alone.
const unframed = (words:string) => words.replace(SMALL,' ').replace(FRAME,' ').replace(/(?<!\p{L})[בל][-־](?=\p{L})/gu,' ').trim()
/** Whether the words say nothing besides a time, or only name the customer of the report. */
const framed = (words:string, mine:(name:string,said:string)=>boolean) => { const left = unframed(words); return !/[\p{L}\p{N}]/u.test(left) || (mine(left,words) && !RESCALES.test(words)) }
const HOUR = new RegExp(String.raw`^(?:\d{1,2}(?:[:.]\d{2})?\s*(?:[ap]m)?|(?:${[...HOURS].reverse().join('|')}|שתיים עשרה)(?:\s+ו(?:חצי|רבע))?)(?:\s+(?:בבוקר|בצהריים|בערב|אחה["״]צ|אחר\s+הצהריים))?$`,'iu')
const NO_TIME = 'That leaves no hours in this report.'
// "move an hour from Acme to Orchid", "תעביר שעה לאורנים", "an hour of it was Orchid", "שעה מזה לאורנים": only a part of this report goes to another one, and one report cannot hold both.
const PARTLY = new RegExp(MOVE.source+String.raw`(?:(?:only|just|about|רק|בערך|את)\s+)*(?:${SPAN}|half|חצי|\d+(?:\.\d+)?\s*%)(?:\s+אחת)?\s+(?:(?:from|of|to|into)\s+|[מל][-־]?)(?=\p{L})(?!(?:אחור|פני)(?!\p{L}))|^(?:(?:the|about|only|just|last|first|רק|בערך)\s+)*(?:${SPAN}|hour|half|חצי|\d+(?:\.\d+)?\s*%)\s+(?:of\s+(?:it|this|that|the\s+(?:report|time|hours?))|מזה|מתוכ[והןם]|מתוך\s+זה|מה(?:דיווח|זמן|שעות))\s+\S`,'iu')
// "remove 10-11", "תוסיף 13-14" and "cut at 12:00" are about a piece of the report: such a clock is never its new hours. "shorten to 9-11" and "extend 9-14" say them.
const PIECE = new RegExp(String.raw`^(?:${MORE}|${LESS})\s+(?:(?:${THIS}|only|just|רק|at|from)\s+|[במ][-־]?\s*)*\d`,'iu')
const RESIZE = /^(?:extend|lengthen|prolong|increase|raise|shorten|reduce|decrease|lower|shrink|trim|להאריך|תארי[ךכ]י?|הארי[ךכ]י?|להגדיל|תגדילי?|הגדל|הגדילי|לקצר|תקצרי?|קצרי?|להקטין|תקטי(?:ן|ני)|הקטן|הקטיני|לצמצם|תצמצ(?:ם|מי))(?!\p{L})/iu
const ONE_REPORT = 'This changes one report only. To give part of its time to another customer, make this report shorter and log that part as a new report.'
// Words of a change, not of the work: "תכתוב שיחה עם דנה", "start 8 finish 11", "instead of 3.5", "two hours"; and what is left of a command: "add", "חסרה", "תוסיף אחת", "keep the comment", "all but the last hour". Also "9 12", "until lunch", "only half a day", "cancel an hour".
const ORDER = /^(?:until|till|עד)\s+\S+$|^(?:תוסי[ףפ]י?|תכת(?:וב|בי))(?=[\s:,]|$)|^(?:start|finish|end|between|בין|התחלתי|סיימתי|עד\s+ה?שעה)\s+[בל]?[-־]?\d|^[+-]?\d[\d.,:h]*(?:\s+(?:וחצי|ורבע)\s+שעות)?$|^(?:one|two|three|four|five|six)(?:\s+and\s+a\s+half)?\s+hours?$|(?:^|\s)(?:instead\s+of|במקום)\s+\d|^(?:take|knock|shave)\s(?:.*\s)?(?:hours?|hrs?|minutes?|mins?|\d+[hm])\s+off(?!\p{L})|^(?:(?:\d[\d.,:;h–—-]*|no|not|instead|rather|add|another|extra|missing|forgot|write|put|make|me|in|about|time|please|one|it|there|is|are|was|were|without|except|delete|cancel|undo|ok(?:ay)?|yes|save|close|nothing|never\s+mind|of|from|until|till|to|(?:half(?:\s+an?|\s+the)?[\s-]+)day|morning|noon|midnight|afternoon|evening|night|skip|also|לא|יש|היו|במקום|אלא|בלי|ללא|חוץ|גם|ו?עוד|ת?מחקי?|למחוק|ת?בטלי?|לבטל|אוקיי?|כן|שמו?רי?|לשמור|סגור|לסגור|עד|חצי\s+יום|[בה]?(?:בוקר|צהרי{1,2}ם|ערב|לילה)|אחה["״]צ|אחרי?\s+הצהרי{1,2}ם|את|חסר(?:ה|ות|ים)?|שכחתי|שי(?:ם|מי)|תעשי?|תעשה|לי|שם|אחת|בבקשה|אחרי|לפני|התחלתי|סיימתי|הייתי|keep|leave|only|just|gives?|needs?|an?|half|the|first|last|hours?|comment|note|everything|all|but|and|at|תן|תני|חצי|תשאירי?|להשאיר|רק|ה?הערה|ה?שע(?:ה|ות)|ה?ראשונ(?:ה|ות)|ה?אחרונ(?:ה|ות)|הכו?ל)(?=[\s:,]|$)[\s:,]*)+$/iu
// "9.10-17.00", "עד 17.10": hours with a dot that could be days as well. "גרסה 2.10-2.12" and "1.2-1.4 migration" are text.
const DOTTED = /^(?:(?:from|until|till|to|at|by|עד|[מבל])[-־\s]*)?\d{1,2}[.:]\d{2}(?:\s*(?:[-–—]|to|until|till|עד)\s*\d{1,2}(?:[.:]\d{2})?)?$|^\d{1,2}[.:](?:\d{2}\s*(?:[-–—]|to|until|till|עד)\s*\d{1,2}[.:](?:00|1[3-9]|[2-5]\d)|(?:00|1[3-9]|[2-5]\d)\s*(?:[-–—]|to|until|till|עד)\s*\d{1,2}[.:]\d{2})(?!\d)/iu
const UNCLEAR = 'That is not clear. Say for example “add 30 minutes”, “finish at 13:00” or “10:00–12:00”, and write a new text after “comment:”.'
// "delete this report", "undo", "תבטל": buttons do that, and these words are never the new comment.
const BUTTONS = /^(?:delete|remove|erase|discard|cancel|undo|revert|ת?מחקי?|למחוק|ת?בטלי?|לבטל|ביטול|ת?סירי?|הסר|הסירי|להסיר)(?![^\s,.!])/iu
const PRESS = 'This text only changes the report. To leave it as it is, press Cancel. To delete it, press Cancel and then Delete.'
// "until noon", "עד הצהריים", "0900-1230" are clocks too when the text says nothing else.
const NOON = /(?<!\p{L})(?:12\s+)?noon(?!\p{L})|(?<=(?<!\p{L})עד\s+)הצהרי{1,2}ם(?!\p{L})/giu, RUN_ON = /(?<![\d.,:/])([01]?\d|2[0-3])([0-5][05])(?![\d.,:/])/gu
// "replace design with review", "תחליף עיצוב בבדיקה", "move Acme to Orchid": what goes and what comes. moves = only a customer can go: "לשנות עיצוב לוגו" is work.
const INSTEAD = /^(?:(move|transfer|reassign|ת?עביר[יו]?|להעביר|העבר|העבירי|לשנות|להחליף)|change|replace|swap|switch|ת?שנה|תשני|שני|תחליף|תחליפי|החלף|החליפי)\s+(?:(?:the|my|את)\s+)*(?:(?:words?|ה?מיל(?:ה|ים))\s+)?(.+)$/iu
const FIELD = /^(?:it|this|that|all|everything|customer|client|project|task|comment|note|description|hours?|times?|start|end|day|date|report|entry|row|זה|הכו?ל|ה?(?:לקוח|פרויקט|משימה|הערה|תיאור|שעות|שעה|זמן|התחלה|סיום|יום|תאריך|דיווח|שורה))$/iu
function insteadOf(text:string, today:string, there:(was:string,moves:boolean)=>boolean) {
  const [,moves,said = ''] = INSTEAD.exec(text) ?? [], bare = (part:string) => part.replace(/^[\s"“”'״]+|[\s"“”'״.]+$/gu,'')
  // From the longest: "תחליף עיצוב לוגו בבדיקה".
  for (const m of said && !there(bare(said),false) ? [...said.matchAll(/^swap/iu.test(text) ? /\s+(?:with|for)\s+(?=\S)/giu : /\s+(?:(?:with|by|to)\s+|[בל][-־]?)(?=\S)/giu)].reverse() : []) {
    const was = bare(said.slice(0,m.index)), now = bare(said.slice(m.index+m[0].length))
    if (was && !FIELD.test(was) && /\p{L}/u.test(parseSmartTime(now,today).remainder) && there(was,!!moves)) return {was,now,moves:!!moves}
  }
  return null
}
const BREAK = 'It is not clear what this break changes. To take it off, write “30 minutes less” or the new hours, for example “10:00–12:00”. For a new text, begin with “comment:”.'

// A day as people write it: "24.12", "24/12", "ליום חמישי", "Thu", "yesterday", "24 December", "the 24th". Not "sat": "I sat 3 hours".
const WEEK = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'], SHAVUA = ['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת']
const MONTHS = ['jan(?:uary)?|ינואר','feb(?:ruary)?|פברואר','mar(?:ch)?|מר[ץס]','apr(?:il)?|אפריל','may|מאי','june?|יוני','july?|יולי','aug(?:ust)?|אוגוסט','sep(?:t(?:ember)?)?|ספטמבר','oct(?:ober)?|אוקטובר','nov(?:ember)?|נובמבר','dec(?:ember)?|דצמבר']
  .map(name=>new RegExp(String.raw`(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+|ב)?(?:${name})(?![\p{L}])`,'giu'))
const SOMEDAY = new RegExp(String.raw`(?<![\p{L}\p{N}.:/])(?:(?:on|for|of)\s+)?(?:(?:this|that|the)\s+(?=[a-z\d]))?(?:(?:the\s+)?(?:date|day)(?:\s+(?:is|was|to|of|on))?\s*[:=]?\s*|(?:את\s+)?ב?ה?תאריך(?:\s+(?:הוא|היה|של))?\s*[:=]?\s*)?[ולבמשה]{0,2}[-־]?\s?(?:(\d{1,2})([/.])(\d{1,2})(?:[/.](\d{2}|\d{4}))?(?![\p{L}\d:/%]|\.\d|\s*(?:hours?|hrs?|h|minutes?|mins?|m|שעה|שעות|דק\p{L}*)(?!\p{L}|\s+\d))|(\d{1,2})(?:st|nd|rd|th)(?!\p{L})|((?:(?:next|last)\s+)?(${WEEK.map(day=>day === 'saturday' ? day : day.slice(0,3)+'(?:'+day.slice(3)+')?').join('|')}|tues|thurs?)(?![a-z])|(?:יום\s+(?:ל[-־]?)?(${SHAVUA.join('|')}|ששי|[א-ו]['׳])|(שבת))(?:\s+(?:ה?בא|ה?קודם|שעבר|ה?אחרון))?(?!\p{L})|(?:${DATE}|מחרתיים|(?:the\s+)?day\s+(?:before\s+yesterday|after\s+tomorrow)|(?:next|last)\s+week|ה?שבוע\s+(?:ה?בא|ה?קודם|שעבר))(?![\p{L}\d])))`,'giu')
// The words around a day that is meant as the date of the report. "תאריך עד 14:00" is "make it longer".
const DAYISH = /(?<!\p{L})(?:date|day|on|of|wrong|right|not|an?other|different|please|transfer|switch|ב?ה?תאריך|[לב]?ה?יום|אחר|הוא|ו?לא|נכון|ו?ה?שעות|בבקשה|ת?עביר[יו]?|להעביר|העבר|העבירי|[בלמ])(?!\p{L})/giu
const REDATE = /(?<!\p{L})(?:date|(?:wrong|an?other|different)\s+day|ה?תאריך|ל?יום\s+אחר|ה?יום\s+לא\s+נכון)(?!\p{L})/iu
/** The part without the date the report has. Another day, and "change the date", is refused: it is no comment, task or hour. "release for 24.12" is the comment. */
function keepsDay(part:string, date:string, today:string, mine:(name:string,said:string)=>boolean):string {
  const [year,month,day] = date.split('-').map(Number), at = Date.parse(date)
  let own = false, other = false
  const rest = MONTHS.reduce((text,name,i)=>text.replace(name,`$1/${i+1}`),part).replace(SOMEDAY,(said:string,d?:string,mark?:string,m?:string,y?:string,nth?:string,named?:string,en?:string,he?:string,sat?:string)=>{
    if (d && (Number(d) < 1 || Number(d) > 31 || Number(m) < 1 || Number(m) > 12)) return said
    // "3.5" is a number, unless it is a day of these weeks.
    if (d && mark === '.' && !y && Math.min(...[-1,0,1].map(n=>Math.abs(Date.UTC(year+n,Number(m)-1,Number(d))-at))) > 62*86400000) return said
    const name = en ? WEEK.findIndex(day=>day.startsWith(en.slice(0,3).toLowerCase())) : he || sat ? SHAVUA.indexOf((he ?? sat)!.replace('ששי','שישי').replace(/^([א-ו])['׳]$/u,(_,l:string)=>SHAVUA['אבגדהו'.indexOf(l)])) : -1
    const same = d ? Number(d) === day && Number(m) === month && (!y || Number(y)%100 === year%100) : nth ? Number(nth) === day :
      name >= 0 && !/next|last|בא|קודם|שעבר|אחרון/iu.test(named!) ? name === new Date(at).getUTCDay() : parseSmartTime(named!,today).date === date
    if (same) own = true
    else other = true
    return ' '
  }).replace(AN_HOUR,'1 hour')
  const time = parseSmartTime(rest,today), timed = !!(time.from || time.to || time.durationMinutes || time.fullDay)
  if (!(own || other || (REDATE.test(rest) && !timed)) || !framed(time.remainder.replace(DAYISH,' '),mine)) return part
  if (other || !own) throw Error(OTHER_DAY(date))
  return timed ? plainer(rest.replace(/(?<!\p{L})ו(?=ה?שעות(?!\p{L}))/gu,'').replace(/\s+/gu,' ').trim()) : ''
}

// The minutes when the text is a length and nothing else, also in words the time reader does not know.
function lengthIn(text:string, today:string) {
  const parsed = parseSmartTime(text.replace(/\b(?:an?|one)\s+hour\s+and\s+a\s+half\b/iu,'90 minutes').replace(/\bhalf\s+(?:an\s+)?hour\b/iu,'30 minutes')
    .replace(/\b(?:a\s+)?quarter\s+of\s+an\s+hour\b/iu,'15 minutes').replace(/\b(?:an?|one)\s+hour\b/iu,'1 hour').replace(/(\d)\s*דק['׳]?$/u,'$1 דקות'),today)
  return parsed.warnings.length || parsed.from || parsed.to || parsed.date || parsed.remainder.trim() ? null : parsed.durationMinutes
}

// The new times, or null when the words are something else.
function timeCommand(text:string, now:EditFields, today:string):EditFields|null {
  let rest = text.trim().replace(POLITELY,'').replace(/[\s.!?]+$/u,'')
  const cut = (words:string) => {
    const hit = new RegExp(`^(?:${words})(?=[\\s,:]|$)[\\s,:]*`,'iu').exec(rest)
    if (hit) rest = rest.slice(hit[0].length)
    return !!hit
  }
  // How far the start and the end move.
  const moved = (from:number, to:number):EditFields => {
    if (now.hours !== undefined) {
      if (from || !to) throw Error(LENGTH_ONLY)
      if (minutes(now.hours)+to <= 0) throw Error(NO_TIME)
      return {...now,hours:clock(minutes(now.hours)+to)}
    }
    return {...now,from:clock(minutes(now.from)+from),to:endClock(minutes(now.to)+to)}
  }
  // The direction may stand anywhere: "30 minutes later", "longer by an hour", "one more hour".
  let way:[RegExp,'length'|'both',1|-1]|undefined
  const length = () => {
    const said = rest.replace(/^(more|longer|less|shorter|later|earlier)\s+by\s+(.+)$/iu,'$2 $1')
      .replace(/^(\S+)\s+(?:(less|fewer)|more|extra|additional)\s+(hours?|hrs?|minutes?|mins?)$/iu,(_,n:string,less:string,unit:string)=>n+' '+unit+(less ? ' less' : ' more'))
    way = WAYS.find(([end]) => end.test(said))
    return lengthIn((way ? said.replace(way[0],'') : said).replace(/^(?:by\s+|ב[-־]?\s*(?=\S))/iu,''),today)
  }

  const whole = rest
  cut(`${VERB}|set|make|move|שני|הזז|תזיז`)
  while (cut(THIS+'|to')) { /* "the report to", "את" */ }
  const side = cut(FROM) ? 'from' : cut(UNTIL) ? 'to' : ''
  if (side) {
    const by = length()
    if (by && way) return side==='from' ? moved(way[2]*by,0) : moved(0,way[2]*by)
    const point = rest.replace(/^(?:(?:to|at|is|was|(?:should\s+)?be|היה|הייתה|יהיה|[בל]?ה?שעה)\s+|=\s*|[לב][-־]?\s*(?=\S))+/iu,'')
    const at = HOUR.test(point) ? clockOf(point,side==='to') : null
    if (at && now.hours !== undefined) throw Error(LENGTH_ONLY)
    return at ? {...now,[side]:at} : null
  }
  rest = whole
  cut('make|set|let')
  const plus = /^(?:\+\s*|פלוס\s+)(?=\S)/u.exec(rest), minus = /^(?:[-−]\s*|מינוס\s+)(?=\S)/u.exec(rest)
  if (plus || minus) rest = rest.slice((plus ?? minus)![0].length)
  const grow = plus || cut(MORE) ? 1 : minus || cut(LESS) ? -1 : 0
  const slide = grow ? 0 : cut(DELAY) ? 1 : cut(ADVANCE) ? -1 : 0
  const shift = !grow && !slide && cut(SHIFT)
  while (cut(grow || slide ? THIS+'|'+MORE+'|only|just|רק|לי|לזה|(?:by\\s+|ב)(?:another|עוד)' : THIS)) { /* "it", "the report", "add another", "תקצר בעוד" */ }
  if (/^hour\b/iu.test(rest)) rest = 'an '+rest
  const goal = grow ? /^(to\s+|until\s+|till\s+|עד\s+|ל[-־]?\s*(?=\S))(.+)$/iu.exec(rest) : null
  if (goal) {
    const total = lengthIn(goal[2],today)
    if (total) return moved(0,total-(now.hours !== undefined ? minutes(now.hours) : minutes(now.to)-minutes(now.from)))
    const at = HOUR.test(goal[2]) && !/^ל/u.test(goal[1]) ? clockOf(goal[2],true) : null
    if (at && now.hours !== undefined) throw Error(LENGTH_ONLY)
    return at ? {...now,to:at} : null
  }
  const start = shift || slide ? /^(?:to\s+(?:start\s+at\s+)?|ל[-־]?\s*(?=\S))(.+)$/iu.exec(rest) : null
  const day = /^(\d{1,2})\.(\d{1,2})$/u.exec(start?.[1] ?? '')
  if (start && HOUR.test(start[1]) && now.hours === undefined && !(day && Number(day[1]) <= 31 && Number(day[2]) >= 1 && Number(day[2]) <= 12)) {
    const at = clockOf(start[1],false)
    if (at) return moved(minutes(at)-minutes(now.from),minutes(at)-minutes(now.from))
  }
  const by = length()
  if (!by) return null
  if (grow) return moved(0,grow*by)
  if (slide) return moved(slide*by,slide*by)
  if (!way) return null
  return way[1]==='both' ? moved(way[2]*by,way[2]*by) : shift ? null : moved(0,way[2]*by)
}

const NEXT = String.raw`(?:${VERB}|move|transfer|reassign|switch|ת?עביר[יו]?|להעביר|העבר|set|comment|note|customer|client|project|task|ה?הערה|ה?לקוח|ה?פרויקט|ה?משימה|\d|${TIMED})`
// In parentheses, so that splitting keeps what stood between two parts.
const PARTS = new RegExp(String.raw`(\s*[,;]\s*|\s+(?:and|וגם)\s+(?=${NEXT})|\s+ו[-־]?(?=${NEXT}))`,'iu')

type Level = 'customer'|'project'|'task'|''
// How plainly the words ask for another customer or task:
// 'said'  "move to X", "customer: X" - X must be found, it is never a comment.
// 'named' "change to X", "for X" - X counts only when it is typed exactly as it is called.
// 'bare'  just a name - only a customer's own name; "design" alone stays a comment, also when a task is called so.
type Wanted = {name:string; level:Level; how:'said'|'named'|'bare'; about?:boolean}
function wantedName(text:string):Wanted|null {
  let rest = text.trim().replace(POLITELY,'')
  const cut = (pattern:RegExp) => {
    const hit = pattern.exec(rest)
    if (hit) rest = rest.slice(hit[0].length)
    return hit
  }
  const levelOf = (hit:RegExpExecArray|null):Level => !hit ? '' : hit[1] ? 'customer' : hit[2] ? 'project' : 'task'
  const move = !!cut(MOVE), alter = !move && !!cut(ALTER)
  const about = !move && !alter && !!cut(WAS)
  cut(THING)
  let level = levelOf(cut(LEVEL))
  const to = !!cut(/^[:=]\s*/u) || ((move || alter || !!level) && !!cut(FROM_TO)) || !!cut(PREP)
  if (to) { level = levelOf(cut(LEVEL)) || level; cut(/^[:=]\s*/u) }
  const name = rest.replace(/[\s.!?]+$/u,'').trim()
  if (!name || (alter && !to && !level)) return null
  return {name,level,how:to && (move || level) ? 'said' : to || level ? 'named' : 'bare',...(about ? {about} : {})}
}

type Choice = Pick<EditOption,'value'|'customer'|'project'|'task'|'customerNames'>
// Every typed word must belong to the choice. full = how many of its names were typed completely.
function fit(typed:string[], choice:Choice, level:Level) {
  const names = {customer:choice.customerNames,project:[choice.project],task:[choice.task.replace(/ · Shared$/u,'')]}
  const groups = (level ? [names[level]] : Object.values(names)).map(group=>group.map(words))
  const within = (parts:string[]) => typed.length>0 && typed.every((word,i)=>parts.some(part=>sameWord(word,part,i===0)))
  if (!within(groups.flat(2))) return null
  const full = groups.map(group=>group.filter(name=>name.length>0 &&
    name.every(part=>typed.some((word,i)=>sameWord(word,part,i===0)))))
  return {full:full.filter(group=>group.length>0).length,exact:within(full.flat(2)),customer:!level && full[0].length>0}
}
// Whether the words name this customer and nothing else: by its whole name, or by a part of it such as "Orchid" for Orchid Labs.
export function nameFits(said:string, choice:Choice):''|'part'|'whole' {
  const hit = fit(words(said.trim().replace(PREP,'')),{...choice,project:'',task:''},'customer') ?? fit(words(said),{...choice,project:'',task:''},'customer')
  return hit ? hit.exact ? 'whole' : 'part' : ''
}
// "Acme 4 hours", "Orchid, note: call" about a report of that customer: the name says which report is meant. It is no other customer or
// task of that name, unless another customer is called exactly so.
export function namesOwn(said:string, own:Choice, choices:Choice[]) {
  const how = nameFits(said,own)
  return how === 'whole' || (how === 'part' && !choices.some(c=>c.customer !== own.customer && nameFits(said,c) === 'whole'))
}
function choose({name,level,how}:Wanted, choices:Choice[], current:string) {
  const typed = words(name)
  const found = choices.flatMap(choice=>{
    const hit = fit(typed,choice,level)
    return hit && (how==='said' || (hit.exact && (how==='named' || hit.customer))) ? [{choice,full:hit.full}] : []
  })
  const best = Math.max(...found.map(hit=>hit.full))
  let hits = found.filter(hit=>hit.full===best).map(hit=>hit.choice)
  // A task or project name alone means the one of this customer.
  const here = choices.find(choice=>choice.value===current)?.customer
  if (hits.length>1 && hits.some(choice=>choice.customer===here)) hits = hits.filter(choice=>choice.customer===here)
  return hits.length>1 ? hits.filter(choice=>choice.value!==current) : hits
}

// "comment: …" is the comment to the end, word for word, also when it holds a time or a name. So is
// "change the comment to …", up to a last part that is plainly something else: "…, 10:00–12:00", "… and move to Acme".
export const RENOTE = new RegExp(String.raw`(?:^|[,;]\s*|\s(?:and|וגם)\s+|\sו)(?:(?:${VERB}|set|write|put|add|replace|שני|תוסי[ףפ]י?|להוסיף|הוסיפי|הוסף|תכת(?:וב|בי)|לכתוב|תרש(?:ום|מי)|לרשום)\s+(?:(?:the|my|a|an|new|את)\s+)*(?:ה?הערה|ה?תיאור|comment|note|description)(?:\s+חדשה)?\s*(?:[:=]\s*|(?:to|be|with)\s*[:=]?\s+|ל[-־]?\s*[:=]?\s*|\s)|(?:the\s+|ה)?(?:הערה|תיאור|comment|note|description)\s+(?:(?:should\s+(?:be|say)|is|to|צריכה\s+להיות|תהיה|היא)\s*[:=]?\s*|(?=\S)))(\S.*)$`,'iu')
/** What a change says before the words of the comment, in each of the ways to write one. */
export function beforeNote(typed:string, today:string) {
  const text = moreNote(typed)?.head ?? cutNote(plainText(typed).trim()).body, renote = RENOTE.exec(text), wrote = WRITTEN.exec(text)
  return renote ? text.slice(0,renote.index) : wrote && parseSmartTime(wrote[1],today).remainder.trim() ? '' : text
}
// "change the comment", "שנה את הלקוח": what it should become is missing.
const NOTHING = new RegExp(String.raw`^(?:${VERB}|set|move|שני)(?:\s+(?:the|my|this|it|את|זה|to|ל))*(?:\s+(?:ה?הערה|ה?תיאור|comment|note|description|customer|client|project|task|time|hours|start|end|report|entry|ה?לקוח|ה?פרויקט|ה?משימה|ה?שעות|ה?שעה|ה?התחלה|ה?סיום|ה?דיווח))?(?:\s+(?:to|ל))?[\s.:=]*$`,'iu')
// exact: the comment was said word for word.
export type EditReading = EditFields & {option:string|null; search:string; message:string; exact:boolean}
type EditContext = {date:string; today:string; base:EditFields; choices:Choice[]; current:string; noteHint?:string}
const TAKEN = /(?:^|[\s,;]+)(?:ו?לא|(?:and\s+)?not|instead\s+of|rather\s+than|במקום)\s+([^,;]+?)(?:\s+(?:but|אלא)(?=\s)|(?=\s*[,;]|$))/iu
export function readEdit(input:string, context:EditContext):EditReading {
  const got = untilMidnight(context.base,base=>readWords(input,{...context,base}))
  if (!got.option && !got.search && same(got,context.base)) throw Error(NO_CHANGE)
  return got
}
function readWords(input:string, {date,today,base,choices,current,noteHint}:EditContext):EditReading {
  if (/[\r\n]|\[HRS-PM:/i.test(input)) throw Error('Describe a time or comment change for this report only.')
  // The small words may be part of another name: "it was 3 hours at Think Labs" is not about Orchid Labs.
  const mine = (name:string, said:string) => {
    const report = choices.find(c=>c.value===current), all = words(said), left = words(name), has = (list:string[], part:string) => list.some(w=>sameWord(w,part,true))
    return !!report && namesOwn(name,report,choices) && !choices.some(c=>c.customer !== report.customer && [c.customer,...c.customerNames].map(words).some(parts=>parts.length > 0 &&
      parts.every(part=>has(all,part)) && !(nameFits(name,report) === 'whole' && parts.every(part=>has(left,part)))))
  }
  const undated = (part:string) => parseSmartTime(part,today).date===date ? part.replace(GLUED,'').replace(OF,'').replace(DATES,' ').replace(/^(\S*)\s+['’]s\s/u,'$1 ') : part
  const isCommand = (part:string) => {
    const time = parseSmartTime(part,today), named = wantedName(time.remainder)
    if (!time.remainder.trim() || lengthIn(part,today) || COMMANDED.test(part)) return true
    // "…, change hours to 10-12"
    const told = parseSmartTime(editInstruction(part),today)
    if ((told.from || told.to || told.durationMinutes) && !told.remainder.trim()) return true
    if (named?.how==='said' && choose(named,choices,current).length) return true
    try { return !!timeCommand(undated(part),base,today) || ((MOVE.test(part) || ALTER.test(part)) && keepsDay(part,date,today,mine) !== part) } catch { return true }
  }
  // Everything up to the words of the comment, which are never touched.
  const spoken = plainText(input).trim(), mark = cutNote(spoken).body.length, renamed = RENOTE.exec(spoken), extra = moreNote(spoken)
  const limit = Math.min(mark,renamed ? renamed.index : mark), more = extra && extra.head.length <= limit ? extra : null
  let head = more ? more.head : spoken.slice(0,limit)
  // It is read as 23:59, and then it is midnight again.
  const midnight = head.search(MIDNIGHT) >= 0
  if (midnight) head = head.replace(MIDNIGHT,'$123:59')
  // The report on screen by its name or its day. "of Orchid" beside a report of Acme is about another one.
  const sameDay = (name:string) => { try { return keepsDay(name,date,today,mine) === '' } catch (error) { if (/^(?:of|של)\s/iu.test(more!.words)) throw error; return false } }
  const his = more && whose(more.words,name=>mine(name,name) || !/[\p{L}\p{N}]/u.test(name.replace(ROW_WORDS,' ')) || sameDay(name) || null,name=>choices.some(c=>nameFits(name,c)))
  if (his?.of === false) throw Error('This changes only the comment of this report. To add to it, leave out the name: “add to the comment: …”.')
  const tail = more ? 'comment: '+more.add(base.comment,his?.words) : spoken.slice(limit)
  const said = spoken.replace(POLITELY,'').trim()
  if (BUTTONS.test(said) && framed(said.replace(BUTTONS,' ').replace(/(?<!\p{L})(?:last|latest|changes|whole|entire|all|everything|ה?אחרו(?:ן|נה)|ה?שינוי(?:ים)?|הכו?ל|כולו)(?!\p{L})/giu,' '),mine)) throw Error(PRESS)
  if (ONLY_WRONG.test(head)) throw Error(UNCLEAR)
  // "לביא" begins with its own ל, "לאופק" with "to".
  const nameIn = (left:string, among:Choice[]):Wanted|null => {
    const named = wantedName(left), all = left.trim()
    return named && /^ל\S/u.test(all) && !choose(named,among,current).length && choices.some(c=>fit(words(all),{...c,project:'',task:''},'customer')) ? {name:all,level:'',how:'bare'} : named
  }
  // "not Acme, Orchid Labs", "Orchid Labs instead of Acme": the customer the report has now is taken back.
  const own = choices.find(c=>c.value===current), known = choices.map(c=>({id:c.value,taskId:0,taskValue:'',name:c.task,projectName:c.project,customerName:c.customer,issue:'',alias:'',label:c.task}) as Route)
  const back = head.replace(TAKEN,(all:string,said:string)=>own && [said,said.replace(/^[לב][-־]?/u,'')].some(n=>words(n).length && fit(words(n),{...own,project:'',task:''},'customer')) ? ' ' : all).replace(/^[\s,;]+|[\s,;]+$/g,'')
  if (back !== head.trim() && back.split(/[,;]/).some(part=>{ const name = nameIn(parseSmartTime(part,today).remainder,choices); return !!name && (choose(name,choices,current).length > 0 || namesCustomer(name.name,known)) })) head = back
  head = head.replace(/^(\s*)replace\s+((?:(?:the|my)\s+)?(?:hours?|times?|customer|client|project|task))\s+(?:with|by)\s+/iu,'$1change $2 to ')
  // A word of the comment, or the customer the report has now.
  const isHis = (name:string) => !!own && !!fit(words(name),{...own,project:'',task:''},'customer')
  const written = (was:string) => new RegExp(String.raw`(?<![\p{L}\p{N}])${was.replace(/[.*+?^${}()|[\]\\/]/g,'\\$&')}(?![\p{L}\p{N}])`,'giu')
  const noted = (was:string,moves:boolean) => !tail && !moves && written(was).test(base.comment), plain = wantedName(head)
  const other = plain && plain.how !== 'bare' && (choose(plain,choices,current).length || namesCustomer(plain.name,known)) ? null : insteadOf(head.trim().replace(POLITELY,''),today,(was,moves)=>isHis(was) || noted(was,moves))
  if (other) {
    const time = parseSmartTime(other.now,today), note = noted(other.was,other.moves)
    if (note && (isHis(other.was) || time.from || time.to || time.durationMinutes)) throw Error(UNCLEAR)
    head = note ? 'comment: '+base.comment.replace(written(other.was),()=>other.now) : 'move to '+other.now
  }
  const wrote = tail ? null : WRITTEN.exec(head)
  if (wrote && editInstruction(wrote[1]).trim()) head = parseSmartTime(writeHours(wrote[1]),today).remainder.trim() ? 'comment: '+wrote[1] : wrote[1]
  else head = plainer(head.replace(THEN,'$1, ').replace(/^ב[-־]?\s*(\d{1,2})$/u,'ב-$1:00'))
  input = more && head.trim() ? head+', '+tail : head+tail
  if (NOTHING.test(plainText(input).trim().replace(POLITELY,''))) throw Error(UNCLEAR)
  if (/^(?:remove|delete|clear|erase|drop|no|without|ת?מחקי?|למחוק|תורידי?|להוריד|בלי|ללא)\s+(?:(?:the|my|any|את)\s+)*(?:ה?הערה|comment|note|description)[\s.!]*$/iu.test(plainText(input).trim().replace(POLITELY,''))) throw Error(UNCLEAR)
  const whole = plainText(input).trim(), marked = cutNote(whole), asked = marked.note ? null : RENOTE.exec(whole)
  // "10:00–12:00, comment:" - the new text is missing.
  if (!marked.note && marked.body !== whole) throw Error(UNCLEAR)
  // "add to the comment: with Ron" keeps what is there; it is never the whole new comment.
  if (marked.note && /(?:^|\s)(?:add|append|attach)\s+(?:this\s+|it\s+)?to\s*(?:the|my)?\s*$/iu.test(marked.body)) throw Error(UNCLEAR)
  let {note,body} = marked
  if (note) body = body.replace(WRITING,'')
  if (asked) {
    const said = asked[1].split(PARTS)
    const after:string[] = []
    while (said.length > 1 && isCommand(said[said.length-1])) after.unshift(...said.splice(-2))
    note = said.join('').replace(/^[-–—]\s+/u,'').replace(/[\s.]+$/u,'')
    body = whole.slice(0,asked.index)+after.join('')
  }
  const open = openLength(body,'',[(minutes(base.to)-minutes(base.from))/60])
  if (open) throw Error(`“\u2068${open.said}\u2069” is not one length. Write one, for example “\u2068${open.one}\u2069”, or the times, for example “9-13”. If it belongs to the comment, write it after “comment:”.`)
  body = writeHours(body).replace(BOTH_ENDS,'').replace(/(?<!\p{L})בין\s+(\d{1,2}(?::\d\d)?)\s+ל[-־]?\s*(\d{1,2}(?::\d\d)?)(?![\d:])/gu,'$1-$2')
  if (pauses(body,today)) throw Error(BREAK)
  // "Unit 1230" is a name.
  const numbered = /\d{3}/.test([own?.project,own?.task,...choices.flatMap(c=>[c.customer,...c.customerNames])].join(' '))
  const inFigures = (part:string) => {
    // "only until 12.30"
    const clocked = (numbered ? part : part.replace(RUN_ON,'$1:$2')).replace(DOT_ALONE,'$1$2:$3').replace(/(?<!\p{L})מהצהרי{1,2}ם(?!\p{L})/gu,'מ-12').replace(NOON,'12')
    if (clocked !== part && framed(parseSmartTime(clocked,today).remainder,mine)) return writeHours(clocked)
    const next = part.replace(AN_HOUR,'1 hour')
    return next !== part && !BOUND.test(part) && !RESCALES.test(part) && !RELATIVE.test(part) && framed(parseSmartTime(next,today).remainder,mine) ? next : part
  }
  // "start at 9.10" says a clock.
  const dated = body.split(PARTS).map((part,i)=>i%2 || timeCommand(undated(part),base,today) ? part : inFigures(keepsDay(part,date,today,mine))).join('')
  if (dated !== body && !note && !/[\p{L}\p{N}]/u.test(dated)) throw Error(NO_CHANGE)
  body = dated
  // What is left for the time and comment reader, with the words between two kept parts as they were typed.
  const parts = body.split(PARTS)
  let rest = '', last = -2, read = false
  const keep = (i:number, text:string) => {
    if (!text.trim()) return
    rest += (rest && (last===i-2 ? parts[i-1] : ', '))+text
    last = i
  }
  let wanted:Wanted|null = null, hits:Choice[] = [], now = base, given = false, sized = false
  for (let i=0; i<parts.length; i+=2) {
    const part = parts[i], time = parseSmartTime(part,today), plain = part.trim().replace(POLITELY,'')
    if (time.from && time.to && !time.remainder.trim() && now.hours === undefined && time.from < time.to && (!time.date || time.date === date) &&
      parts.slice(i+2).some((later,k)=>k%2 === 0 && COMMANDED.test(later))) { now = {...now,from:time.from,to:time.to}; read = true; continue }
    const told = timeCommand(undated(part),now,today)
    if (told) { now = told; read = true; continue }
    if (PARTLY.test(plain)) throw Error(ONE_REPORT)
    if ((time.from || time.to) && PIECE.test(plain) && !(time.from && time.to && RESIZE.test(plain))) throw Error(UNCLEAR)
    // More or less of something, but not plainly: it must never be read as the new total.
    if (!(time.from && time.to) && (COMMANDED.test(plain) || RELATIVE.test(plain))) throw Error(UNCLEAR)
    // One clock beside an end word is the end, however it is said; never the new start.
    if (time.from && !time.to && !time.durationMinutes && new RegExp(String.raw`(?:^|[\s,])(?:${UNTIL})(?=[\s,.]|$)`,'iu').test(plain)) throw Error(UNCLEAR)
    const length = time.durationMinutes ? null : lengthIn(editInstruction(part),today)
    sized ||= !(time.from && time.to) && !!(time.durationMinutes || length)
    if (length) { keep(i,length+'m'); read = true; continue }
    // "move to Acme, task: Design": the second name chooses among the tasks of the first.
    let named:Wanted|null = !wanted || hits.length>1 ? nameIn(time.remainder,wanted ? hits : choices) : null
    const timed = !!(time.from || time.to || time.durationMinutes)
    // "it was 3 hours at Acme" names it as well. The name alone asks for a change, as it always did.
    const called = timed ? unframed(time.remainder) : ''
    const alone = named && !named.level && (timed || ((note || parts.length > 1) && !named.about && !ALTER.test(plain))) ? named.name : ''
    const among = !!own && !wanted && !MOVE.test(plain) && !!called && mine(called,time.remainder)
    // "take an hour off Acme", "extend Acme 2 hours": never the new length. "Extend Acme to 5 hours" and "shorten Acme to 9-11" say it.
    if (among && (RESCALES.test(plain) || RESCALES.test(time.remainder)) && !(RESIZE.test(plain) && ((time.from && time.to) || /(?:^|\s)(?:to\s+|ל[-־]?\s*)\d/iu.test(plain)))) throw Error(UNCLEAR)
    if (own && !wanted && !MOVE.test(plain) && (among || (alone && namesOwn(alone,own,choices)))) {
      const said = timed ? timeText(today,time.from,time.to,time.durationMinutes) : null
      if (time.warnings.length) throw Error(time.warnings[0])
      if (time.date && time.date !== date) throw Error(OTHER_DAY(date))
      if (timed && !said) throw Error('Specify a time range, for example 09:00–12:00.')
      if (said) keep(i,said)
      // "Acme, kickoff" stays the comment as it was typed.
      else if (!note && !parts.some((other,k)=>k !== i && k%2 === 0 && isCommand(other))) keep(i,part)
      read = true
      continue
    }
    let found:Choice[] = named ? choose(named,wanted ? hits : choices,current) : []
    // "Orchid", "for לביא": part of the name of another customer and nothing else. It is neither taken nor made the comment.
    if (named && named.how!=='said' && !found.length) {
      const said:string = named.name, near:string[] = [...new Set(choices.filter(c=>c.value!==current && fit(words(said),{...c,project:'',task:''},'customer')).map(c=>c.customer))]
      // "לביא": the name people say for this one customer, read as in Smart Log.
      if (near.length === 1 && namesCustomer(said,known)) {
        named = {name:near[0],level:'customer',how:'said'}
        found = choose(named,choices,current)
      }
      else if (near.length) throw Error('Did you mean '+near.join(' / ')+'? Write “customer: '+near[0]+'”, or “comment: …” for a new comment.')
    }
    if (!named || (named.how!=='said' && (!found.length || (found.length===1 && found[0].value===current)))) {
      const words = editInstruction(part)
      // Only a command loses its verb: "2h, update the docs" keeps "update the docs" as the comment.
      keep(i,i && !/^comment: /u.test(words) && parseSmartTime(words,today).remainder.trim() ? part : words)
      continue
    }
    if (base.hours !== undefined) throw Error(HOURS_ONLY)
    if (time.warnings.length) throw Error(time.warnings[0])
    if (time.date && time.date !== date) throw Error(OTHER_DAY(date))
    wanted = named
    hits = found
    given ||= MOVE.test(plain) && FROM_TO.test(plain.replace(MOVE,'').replace(THING,''))
    if (time.from || time.to || time.durationMinutes) {
      const said = timeText(today,time.from,time.to,time.durationMinutes)
      if (!said) throw Error('Specify a time range, for example 09:00–12:00.')
      keep(i,said)
    }
  }
  // "move from Acme to Orchid, an hour" moves the hour, it is not the new length of all of it.
  if (given && sized) throw Error(ONE_REPORT)
  const exact = !!note
  // "לא Acme", "Orchid Labs instead of Acme": the customer that is taken back.
  const taken = [...new Set(choices.map(c=>c.customer))].map(n=>n.replace(/[^\p{L}\p{N}\s]/gu,'.')).join('|'), undone = new RegExp(`(?:^|\\s)(?:לא|not|instead\\s+of|במקום)\\s+[לב]?[-־]?(?:${taken})(?![\\p{L}\\p{N}])`,'iu')
  const work = (fields:EditFields) => { if (!exact && fields.comment !== base.comment && (ORDER.test(fields.comment) || DOTTED.test(fields.comment) || undone.test(fields.comment))) throw Error(UNCLEAR); return fields }
  const ended = (fields:EditFields) => midnight && fields.to === '23:59' ? {...fields,to:'24:00'} : fields
  if (!wanted && !read && !exact) return {...ended(work(changedFields(body,date,today,base,noteHint))),option:null,search:'',message:'',exact}
  // "add a comment: …", "עם הערה: …": these words belong to the mark.
  if (exact) rest = rest.replace(/(?:^|[\s,]+)(?:(?:and|with|add|write|put|replace|change|set|a|the|new|also|עם|להוסיף|תוסי[ףפ]י?|הוסף|חדשה|ו)(?=[\s,]|$)[\s,]*)+$/iu,'')
  const left = rest ? editFields(rest,date,today,now,noteHint) : now
  if (exact && left.comment !== now.comment) throw Error(UNCLEAR)
  const fields = {...ended(work(left)),...(exact ? {comment:note} : {})}
  if (fields.hours===undefined && fields.from !== base.from && fields.to === base.to && minutes(fields.from) >= minutes(fields.to)) fields.to = slid(fields.from,base)
  if (fields.hours===undefined && minutes(fields.from) >= minutes(fields.to)) throw Error('End must be after start on the same day.')
  if (!wanted) {
    if (same(fields,base)) throw Error(NO_CHANGE)
    return {...fields,option:null,search:'',message:'',exact}
  }
  const name = '\u2068'+wanted.name+'\u2069'
  if (hits.length===1) return {...fields,exact,option:hits[0].value,search:'',message:hits[0].value===current ? 'This report is already on '+name+'.' : ''}
  return {...fields,exact,option:null,search:wanted.name,message:hits.length ?
    `${hits.length} tasks match “${name}”. Choose one in “Customer and task”.` :
    `No task matches “${name}”. Choose it in “Customer and task”.`}
}
