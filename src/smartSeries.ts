import { anchor, datedLine, EN_MONTHS, EVERY_DAY, HE_MONTHS, monthDay, monthNamed, openRange, scan, shift } from './smartPlan'
import { parseSmartTime } from './smartTime'
import type { Route } from './smartLog'
import { cutNote } from './smartNote'

// "שונות מה-13 לחודש כל יומיים בשעות רנדומליות, שעתיים, הערה: …": one piece of work on a run of days.
// Reads which days and which words are left; hours, customer, days off and saving belong to the planner.
export type Series = {
  from:string; to:string; step:number; single:boolean; random:boolean
  /** The text without its note, days and repeat words: customer, hours and an unmarked note. */
  work:string; note:string; exclude:string
}
type Choice = {label:string;answer:string}
export type SeriesResult = null|{question:string;choices?:Choice[]}|{series:Series}

const COUNT:Record<string,number> = {שני:2,שלושה:3,ארבעה:4,חמישה:5,שישה:6,שבעה:7,two:2,three:3,four:4,five:5,six:6,seven:7,
  other:2,second:2,'2nd':2,third:3,'3rd':3,fourth:4,'4th':4,fifth:5,'5th':5}
const words = Object.keys(COUNT).join('|')
const L = String.raw`(?<![\p{L}\p{N}])`, R = String.raw`(?![\p{L}\p{N}])`
const STEP = new RegExp(String.raw`${L}(?:(?:ב?כל|מדי|פעם\s+ב|אחת\s+ל)[-־]?\s*(?:(יומיים)|(\d{1,2}|${words})\s+ימים)|(יום\s+כן[\s,]+יום\s+לא)|every\s+(?:(\d{1,2}|${words})\s+days?|(couple\s+of\s+days))|on\s+(alternate\s+days))${R}`,'giu')
const VAGUE = new RegExp(String.raw`${L}(?:(?:ב?כל|מדי)\s+(?:כמה|מספר)\s+ימים|every\s+(?:few|several|some)\s+days)${R}`,'giu')
const RANDOM = new RegExp(String.raw`${L}(?:ב?(?:שעות|זמנים|שעה|זמן)\s+(?:רנדומ\p{L}*|אקראי\p{L}*|משתנ\p{L}*|שונות|שונים|לא\s+קבוע\p{L}*)|באופן\s+(?:רנדומלי|אקראי)|רנדומלית|(?:at\s+|in\s+)?(?:random|varying|varied|irregular|different)\s+(?:hours|times)(?:\s+(?:of|during)\s+the\s+day)?|at\s+random)${R}`,'giu')
const EACH = new RegExp(String.raw`${L}(?:ב?כל\s+(?:פעם|אחד\s+מהימים)|each\s+time)${R}`,'giu')
const EXCL = /(?:\b(?:except(?:\s+for)?|excluding|but\s+not|apart\s+from|other\s+than|without|skip(?:ping)?)\b|חוץ\s+מ|פרט\s+ל|(?:מלבד|למעט|לא\s+כולל|בלי|ללא)(?!\p{L}))\s*((?:[^,.;\n]|,(?=\s*(?:ו?[מהב]{0,2}[-־]?\s?|and\s+)?\d\d\/\d\d\/\d{4}))*)/iu
// Work the planner does another way: copies, gap filling, shares. An open start alone never takes those over.
export const OTHER = /\d\s*(?:%|percent|אחוז)|\b(?:repeat|copy|same|ditto|fill|missing|rest|remain\w*)\b|תחזור|חזור על|העתק|תעתיק|שכפל|אותו\s+ה?דבר|כנ["״]ל|תשלים|להשלים|תמלא|למלא|חסר|היתר|השאר|יתרת|שנשאר/iu
// "הדיווח מה-13 לחודש" is one report, and collecting meetings is an action of its own; beside hours these are words of the work.
const OPEN_OTHER = /\bmeetings\b|פגישות|ישיבות|(?:דיווח|דוח|\breports?\b|\bentr(?:y|ies)\b).{0,30}?(?<!\p{L})(?:מ|from|since)/iu
// "הדיווח של Acme מה-13 לחודש היה 9-12" tells about one report.
const ONE_REPORT = /(?:הדיווח|הדוח|\b(?:the|my)\s+(?:report|entry))(?![\p{L}\p{N}]).*(?<!\p{L})(?:היה|הייתה|צריך\s+להיות|was|is|should\s+be)(?!\p{L})/iu
const MONTH_END = /(?:סוף\s+החודש|(?:the\s+)?end\s+of\s+(?:(?:the|this)\s+)?month)(?![\p{L}\p{N}])/giu
const START:Choice[] = [{label:'From the 1st of this month',answer:'from the start of the month'},{label:'From Sunday this week',answer:'from the start of the week'}]

// "חוץ מה-17 לחודש עם שונות": the days to leave out end where the customer or the hours begin.
function cutExclusion(body:string):{exclude:string;kept:string} {
  const m = EXCL.exec(body)
  if (!m || !m[1].trim()) return {exclude:'',kept:body}
  const stop = m[1].search(/\s(?:עם|אצל|עבור|with|at|for)\s|\s(?:ב?שעות|random)(?!\p{L})/iu), said = stop < 0 ? m[1] : m[1].slice(0,stop)
  // "חוץ מ-20/12/2026 עד 26/12/2026": the hyphen of the "מ-" is no part of the first day.
  return {exclude:said.trim().replace(/^[-־]\s*/,''),kept:body.slice(0,m.index)+' '+body.slice(m.index+m[0].length-m[1].length+said.length)}
}

// "מ-13.12": after from / until a dotted day cannot be an amount.
export const slashDays = (text:string,today:string) =>
  text.replace(/((?:(?:from|since|until|till)\s+|(?<![\p{L}])(?:מה?|עד(?:\s+ה)?)[-־]?\s*))(\d{1,2})\.(\d{1,2})(?![\d.]|\s*(?:שע(?!ה|תיים)|h))/giu,(all:string,lead:string,d:string,mo:string)=>
    anchor(`${d}/${mo}`,today) ? `${lead}${d}/${mo}` : all)

export function readSeries(text:string,today:string,routes:Route[]):SeriesResult {
  const {body,note,more} = cutNote(text)
  if (more || /[\n;]/.test(body.trim()) || OTHER.test(body) || ONE_REPORT.test(body)) return null
  let step = 0, random = false, vague = false
  const [y,m] = today.split('-').map(Number), last = new Date(Date.UTC(y,m,0)).toISOString().slice(0,10)
  const {exclude,kept} = cutExclusion(body)
  let rest = kept
    .replace(STEP,(_:string,two?:string,he?:string,yesNo?:string,en?:string)=>{
      const n = two || yesNo ? 2 : he || en ? COUNT[(he || en || '').toLowerCase()] ?? Number(he || en) : 2
      step = n
      return ' '
    })
    .replace(VAGUE,()=>(vague = true,' ')).replace(RANDOM,()=>(random = true,' ')).replace(EACH,' ')
    .replace(MONTH_END,last)
  rest = slashDays(rest,today)
  const plural = step > 0 || vague, daily = EVERY_DAY.test(rest)
  EVERY_DAY.lastIndex = 0
  if (daily && (plural || random)) rest = rest.replace(EVERY_DAY,' ')
  const ranged = scan(rest,today)
  // Two ranges, or an unreadable one, is not one run of days.
  if (ranged.scopes.length > 1 || ranged.scopes.includes(null)) return null
  let from = ranged.scopes[0]?.from ?? '', to = ranged.scopes[0]?.to ?? '', single = false
  const run = ranged.scopes.length ? null : openRange(rest,today)
  const own = run ? parseSmartTime(run.rest,today) : null, hours = !!own && ((!!own.from && !!own.to) || own.durationMinutes != null)
  if (!plural && !random && (!run || daily || (OPEN_OTHER.test(body) && !hours) || !run.from || run.from >= today)) return null
  // Beside a day of its own "from the 1st" is a word of the work.
  if (!plural && !random && run && !run.to) { const own = run.rest.replace(/\u0000/g,' '); if (datedLine(own,today,routes).line !== own || parseSmartTime(own,today).date) return null }
  if (step > 31 || (plural && !vague && step < 1)) return null
  if (from) rest = ranged.rest
  else if (run) {
    if (!run.from || run.to === null) return {question:'That is not a valid date. From which day to which day do you mean?'}
    from = run.from; to = run.to || (from <= today ? today : ''); rest = run.rest
  } else if (plural || daily) {
    // "השבוע כל יומיים", or a first day typed without "from".
    const period = scan(rest+' כל יום',today), scope = period.scopes[0]
    if (scope) { from = scope.from; to = scope.to; rest = period.rest }
    else {
      const line = datedLine(rest,today,routes), t = parseSmartTime(line.line,today)
      if (line.unread || !t.date) return {question:'From which day should it start?',choices:START}
      from = t.date; to = from <= today ? today : ''; rest = line.line.replace(t.date,' ')
    }
  } else single = true
  if (!single) {
    if (!to) return {question:'Until which day should it repeat?',choices:[{label:'Until the end of the month',answer:'until the end of the month'}]}
    if (from > to) return {question:'The range ends before it starts. Which days do you mean?'}
    if (vague && !step) return {question:'Every how many days?',choices:[2,3,4].map(n=>({label:`Every ${n} days`,answer:`every ${n} days`}))}
  }
  return {series:{from,to,step:step || 1,single,random,work:rest.replace(/\u0000/g,' ').replace(/\s+/g,' ').trim(),note,exclude}}
}

// "תשלים לי ימים חסרים …", "איפה שחסר לי שעות תשים …", "fill my missing days …".
const FILL_HE = String.raw`(?:ת?שלי(?:ם|מי)|להשלים|השל(?:ם|ימי)|תמלאי?|למלא|מלאי?\s+(?:לי|את)|לסגור|תסגרי?|תסגור)`
const FILL_VERB = new RegExp(String.raw`(?:${L}${FILL_HE}${R}.{0,60}?(?:חסר|חוסר|ימים|שעות|תקן|דיווח|החודש|השבוע|את\s+(?:היום|אתמול|שלשום|ה?[-־]?\d))|\b(?:fill|complete|top\s+up)\b.{0,60}?\b(?:missing|gaps?|days|hours|week|month|target)\b)`,'iu')
const FILL_NOUN = new RegExp(String.raw`${L}(?:ב?ה?(?:ימים|שעות)\s+(?:ש|ה)?חסר(?:ים|ות)|ש?חסר(?:ים|ות|ה)?\s+ל(?:י|נו)\s+ה?(?:שעות|ימים|דיווח\p{L}*)|missing\s+(?:work(?:ing)?\s+)?(?:days?|hours|reports?))${R}`,'iu')
// The words of the request itself, so what is left names the customer or the task.
const FILL_WORDS = new RegExp(String.raw`${L}(?:${FILL_HE}|השלמ[הת]|בבקשה|אנא|נא|תשי(?:ם|מי)|לשים|שים|תכניסי?|ל(?:י|נו)|את|מה|איפה|היכן|איזה|כל|רק|עם|על|של|שלי|אצל|שיש|יש|(?:[ובלהמש]{0,2})(?:ימים|יום|שעות|דיווח(?:ים|י)?|תקן|חוסר(?:ים)?|חודש|שבוע|היום)|[שה]?חסר(?:ים|ות|ה)?|(?:שעבר|הקודם|הזה|עד)|כולל|please|fill|complete|top\s+up|in|up|my|the|all|any|of|for|with|to|on|me|and|where|i|am|have|that|are|is|missing|gaps?|days?|hours?|reports?|work(?:ing)?|time|target|including|today|this|last|week|month|so\s+far)${R}`,'giu')
const COPIES = /\d\s*(?:%|percent|אחוז)|\b(?:repeat|copy|same|ditto|rest|remain\w*)\b|תחזור|חזור על|העתק|תעתיק|שכפל|כמו|אותו\s+ה?דבר|כנ["״]ל|היתר|השאר|יתרת|שנשאר/iu

// "עד ה-15", "until the 15th", "ב-13.12", "חוץ מה-17": a request to complete days names days, never hours. They are written out as dates.
const FILL_DAY = new RegExp(String.raw`(?<![\p{L}\d./:-]|(?:${EN_MONTHS})\s+)((?:ו?(?:חוץ\s+)?[מבל]|ו|פרט\s+ל)[-־]?\s?|(?:עד|לפני|אחרי|until|till|through|up\s+to|from|since|before|after)\s+(?:ל[-־]?\s?)?)?(ה[-־]?\s?|the\s+)?(\d{1,2})(?:[./](\d{1,2})(?:[./](20\d\d))?|(st|nd|rd|th))?(\s+[לב]חודש|\s+of\s+(?:the|this)\s+month)?(?![\p{L}\d:%]|[./-]\d|\s*(?:שע|דק|h(?:ou)?rs?\b|h\b|min)|\s+(?:[בל]?(?:${HE_MONTHS})|(?:${EN_MONTHS})|(?:ה?(?:ימים|משימות|פרויקטים|דיווחים|לקוחות|שבועות|חודשים)|[בל]יום|(?:a|per)\s+day|(?:work(?:ing)?\s*)?(?:days?|weeks?|months?|tasks?|projects?|reports?))(?!\p{L})))`,'giu')
const OWN_DAY = /(?<!\p{L})[בהל]?(?:היום|אתמול|שלשום|יום\s+(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת))(?!\p{L})|\b(?:today|yesterday|(?:sun|mon|tues|wednes|thurs|fri|satur)day)\b/iu
/** The first day of the week or the month that the request names. */
const spanStart = (text:string,today:string) => ['lastWeek','week','lastMonth'].map(kind=>scan(text,today,kind).scopes[0]?.from).find(Boolean) ?? monthNamed(text,today)?.from
function writtenDays(text:string,today:string):string {
  const first = spanStart(text,today) ?? '', named = /-01$/.test(first), month = named ? first : today, bare = !OWN_DAY.test(text)
  const slashed = (day:string) => day.split('-').reverse().join('/')
  let end = -1
  return text.replace(new RegExp(String.raw`\bby\s+(?=(?:the\s+|(?:${EN_MONTHS})\s+)?\d)`,'giu'),'until ')
    .replace(new RegExp(String.raw`(?:\bthe\s+)?\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(?=(?:${EN_MONTHS})(?!\p{L}))`,'giu'),'$1 ')
    .replace(new RegExp(String.raw`(?<=(?<!\p{L})(?:לפני|אחרי|before|after)\s+(?:ה[-־]?)?)(?:(?:${EN_MONTHS})\s+\d{1,2}(?:st|nd|rd|th)?|\d{1,2}\s+(?:${EN_MONTHS}|[בל]?(?:${HE_MONTHS})))(?![\p{L}\d])`,'giu'),day=>slashed(anchor(day,today) || day))
    .replace(/(?<!\p{L})ב(?:ין\s+)?[-־]?\s?(ה?[-־]?\s?\d{1,2}(?:[./]\d{1,2})?)\s+(?:ו?ל|עד\s)[-־]?\s?(?=ה?[-־]?\s?\d)/gu,'מ-$1 עד ')
    .replace(FILL_DAY,(all:string,lead = '',the?:string,n = '',mo?:string,year?:string,nth?:string,of?:string,at = 0,whole = '')=>{
      // "עד 9" may be nine hours a day, "היום עד 17" an hour. In "ב-13, 17" both are days.
      const sure = the || nth || of || (/^(?:עד|un|ti|th|up)/iu.test(lead) ? bare && Number(n) > 9 : /^(?:ו?(?:חוץ\s+)?[מב]|from|since)/iu.test(lead)) || (end >= 0 && /^[\s,]*$/.test(whole.slice(end,at)))
      const day = mo ? (lead || the || mo.length > 1) && (anchor(`${n}/${mo}${year ? '/'+year : ''}`,today) ?? `${n}/${mo}`) : sure && (monthDay(n,month,named) ?? `${n}/${month.slice(5,7)}`)
      if (!day) return all
      end = at+all.length
      const [mark,add] = /^(?:לפני|be)/iu.test(lead) ? ['עד ',-1] : /^(?:אחרי|af)/iu.test(lead) ? ['מ-',1] : [lead+(/\p{L}$/u.test(lead) ? '-' : ''),0]
      return mark+slashed(add && day.length > 5 ? shift(day,add) : day)
    })
}

/** A request to complete days below their HRS target. from '' = no days were named. */
export type Fill = {from:string;to:string;random:boolean;today:boolean;days:string;work:string;note:string;exclude:string}
export function readFill(text:string,today:string):Fill|null {
  const {body,note,more} = cutNote(text), t = parseSmartTime(body,today)
  if (more || /[\n;]/.test(body.trim()) || COPIES.test(body) || (t.from && t.to && !t.fullDay)) return null
  // Beside an amount, "להשלים" or "missing hours" alone may be the work itself, so both must be there.
  const verb = FILL_VERB.test(body), noun = FILL_NOUN.test(body)
  if (t.fullDay || t.durationMinutes != null ? !(verb && noun) : !(verb || noun)) return null
  let random = false
  const {exclude,kept} = cutExclusion(writtenDays(body,today))
  let days = kept.replace(RANDOM,()=>(random = true,' ')).replace(EACH,' ')
  const named = /(?<!\p{L})(?<!(?:כל|שאר|סוף)\s)(?:כולל\s+)?היום(?!\p{L})|\btoday\b/iu.test(days)
  // "including today" adds a day to the range, it is not the range.
  days = days.replace(/(?<!\p{L})(?:ו?כולל|גם)\s+היום(?!\p{L})|\b(?:including|and\s+also)\s+today\b/giu,' ')
  const ranged = scan(days,today)
  if (ranged.scopes.length > 1 || ranged.scopes.includes(null)) return null
  // "עד ה-15" with no first day: from the 1st of that month, or from the first day of the week or month it stands beside.
  const last = openRange('from 01/01/2000 '+days,today), start = last?.to && !OWN_DAY.test(last.rest) && !/\d\/\d/.test(last.rest) ? spanStart(last.rest,today) ?? last.to.slice(0,8)+'01' : ''
  const until = last?.to && start && start <= last.to ? {from:start,to:last.to,rest:monthNamed(last.rest,today)?.rest ?? last.rest} : null
  const run = ranged.scopes.length ? null : openRange(days,today) ?? until ?? monthNamed(days,today)
  if (run && (!run.from || run.to === null)) return null
  const from = ranged.scopes[0]?.from ?? run?.from ?? '', to = ranged.scopes[0]?.to ?? (run ? run.to || today : '')
  const work = (from ? run?.rest ?? ranged.rest : days).replace(/\u0000/g,' ').replace(/\s+/g,' ').trim()
  return {from,to,random,today:named,days,work,note,exclude}
}
export const fillSubject = (text:string) => text.replace(FILL_WORDS,' ').replace(/(?<!\p{L})[ובלמה][-־]?(?!\p{L})/gu,' ').replace(/\s+/g,' ').trim()

export const seriesDates = ({from,to,step}:Pick<Series,'from'|'to'|'step'>,max:number):string[] => {
  const out:string[] = []
  for (let d = from; d <= to && out.length <= max; d = shift(d,step)) out.push(d)
  return out
}
