import { detectReportIntent } from './reportEditDraft'
import { leaveRequest } from './smartAbsence'
import { writeHours } from './smartHours'
import { namesCustomer, suggestDraft, type Route } from './smartLog'
import { cutNote, DEFAULT_WORK_NOTE, plainText } from './smartNote'
import { anchor, datedLine, dow, EN_MONTHS, EVERY_DAY, fullYears, HE_MONTHS, monthDay, monthNamed, openRange, period, scan, shift, thisMonth } from './smartPlan'
import { readFill, slashDays } from './smartSeries'
import { parseSmartTime, versionPrefix } from './smartTime'

// Several days in one sentence, written out as dates before anything else reads it: days that share one entry
// ("13 ו-17 לחודש"), days a range leaves out ("חוץ מ-3/12, 7/12 9-17"), and a whole week or month beside the hours of a day.

export const EN = String.raw`sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?`
export const HE_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'], HE = HE_DAYS.join('|') + '|ששי', LETTER = String.raw`[א-ו]['׳]?`
export const written = (date: string) => date.split('-').reverse().join('/')

const COMMAND = /^(?:(?:please|בבקשה|אנא|נא)\s+)?(?:log|report|add|ת?דווחי?|ת?רשום|ת?רשמי|תוסי(?:ף|פי)|הוסיפי|הוסף|תכניסי?|הכנס)(?:\s+(?:לי|את))?(?=\s|$)/iu

export const hasTime = (text: string, today: string) => {
  const t = parseSmartTime(text, today)
  return !t.date && !t.warnings.length && (!!t.from || t.durationMinutes != null) && !/[\p{L}\p{N}]/u.test(t.remainder)
}

/** Only the customer, a leave or the words of the request itself, with nothing of the work. */
export function onlyName(part: string, today: string, routes: Route[]) {
  const v = part.trim().replace(COMMAND, '').trim()
  if (!/[\p{L}\p{N}]/u.test(v) || leaveRequest(v)) return true
  const p = suggestDraft(v, today, routes)
  return (!!p.match || !!p.customerName) && p.comment === DEFAULT_WORK_NOTE && !p.date && !p.warnings.length && !p.from && !p.to && p.durationMinutes == null
}

const words = (part: string) => [...part.matchAll(/\S+/g)].map(m => [m.index ?? 0, (m.index ?? 0) + m[0].length] as const)
/** "Acme 9-11", "9-11 Acme": the customer and the hours in any order, and nothing else. */
export function nameAndHours(part: string, today: string, routes: Route[]) {
  const all = words(part)
  return all.some(([at], i) => all.slice(i, i + 5).some(([, end]) => hasTime(part.slice(at, end), today) && onlyName(part.slice(0, at) + ' ' + part.slice(end), today, routes)))
}

export const DAY_WORD = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:(?:on\s+)?(?:${EN})|yesterday|today|tomorrow|ו?(?:אתמול|שלשום|היום|מחר)|ו?ב?(?:יום\s+)?(?:${HE})|ו?ב?יום\s+[א-ו]['׳]?)(?![\p{L}\p{N}'׳])|(?<![\d/.])\d{1,2}[/.]\d{1,2}(?:[/.]\d{2,4})?(?![\d/.])`, 'giu')
// The words of a request and those around its hours are neither a customer nor the work.
export const ASKED = /(?<![\p{L}\p{N}])(?:אני|אנחנו|רוצ(?:ה|ים)|צריכ(?:ה|ים)|צריך|מבקשת?|אפשר|לדווח|לרשום|להוסיף|להכניס|לשים|ת?דווחי?|ת?רש(?:ום|מי)|(?:תו|הו)סי(?:ף|פי)|תכניסי?|הכנס|ת?שי(?:ם|מי)|בבקשה|אנא|נא|ל(?:י|נו)|את|עבדתי|עבדנו|היי(?:תי|נו)|עבודה|דיווח(?:ים)?|שעות|שעה|שעתיים|דקות|יום|ימים|היום|מלא|עם|של|על|אצל|עבור|גם|רק|וגם|ואז|אז|i|we|i['’]?ve|have|been|was|were|wants?|need|would|like|to|can|you|could|please|log|report|add|enter|put|record|work(?:ed|ing)?|hours?|hrs?|min(?:ute)?s?|days?|daily|full|all|[ap]m|my|me|the|a|for|with|of|at|on|in|and|then|also|only|just)(?![\p{L}\p{N}])/giu
/** The hours or the length in a part of the sentence, whatever its days are: "13-24 לחודש גלים 9-17", "Acme 9-17 Dec 13-24". */
export function timeIn(said: string, today: string) {
  const part = said.replace(DAY_WORD, ' '), all = parseSmartTime(part, today), pieces = /\d/.test(part) && !all.from && all.durationMinutes === null ? words(part) : []
  for (const piece of [...pieces.map(([at]) => part.slice(at)), ...pieces.map(([, end]) => part.slice(0, end)).reverse()]) { const t = parseSmartTime(piece, today); if (t.from || t.durationMinutes !== null) return t }
  return all
}
/** They already stand in front of what follows. */
export const hoursAhead = (lead: string, today: string) => { const t = timeIn(lead.split(/[,;]/).pop()!, today); return !!t.from || t.durationMinutes !== null }
/** … and behind them words of the work: what follows can be one of them. */
export function behindWork(lead: string, today: string, routes: Route[]) {
  const words = (/\d([^\d,;]*)$/u.exec(lead)?.[1] ?? '').replace(ASKED, ' ')
  return /\p{L}{2,}/u.test(words) && hoursAhead(lead, today) && !onlyName(words, today, routes)
}
export const hoursFirst = (part: string, today: string) => words(part).slice(0, 5).some(([, end]) => hasTime(part.slice(0, end), today))
export const hoursLast = (part: string, today: string) => words(part).slice(-5).some(([at]) => hasTime(part.slice(at), today))

const L = String.raw`(?<![\p{L}\p{N}])`, NTH = '(?:st|nd|rd|th)', THE = String.raw`(?:the\s+|ה[-־]?\s*)?`
const MONTH = String.raw`\s+[לב]חודש|\s+[בל]?(?:${HE_MONTHS})|\s+(?:of\s+)?(?:${EN_MONTHS})(?![a-z])`
const FULL = String.raw`\d{1,2}/\d{1,2}(?:/\d{4})?|\d{2}\.\d{2}(?:\.\d{4})?`
const NUMBER = String.raw`(?:ו?ב[-־]?\s*|on\s+)?${THE}(?:${FULL}|(?:${EN_MONTHS})\s+\d{1,2}${NTH}?|\d{1,2}${NTH}?(?:${MONTH})?)`
export const AND = String.raw`(?:\s*,\s*(?:and\s+|וגם\s+|ו[-־]?\s*)?|\s*&\s*|\s+(?:and\s+|וגם\s+|ו[-־]?\s*))`
// "אתמול והיום", "yesterday and today"
const NEAR = String.raw`(?:(?:the\s+)?day\s+before\s+yesterday|yesterday|today|tomorrow|אתמול|שלשום|היום|מחר)`
const LIST = new RegExp(String.raw`(?<![\p{L}\p{N}_:/.-])(?:${NUMBER}|${NEAR})(?:${AND}(?:${NUMBER}|${NEAR}))+(?![\p{L}\p{N}_/]|[.:-]\d|\s*[-–—]\s*\d|\s*(?:שע|דק|h(?:ou)?rs?\b|h\b|min|%)|\s+(?:to|till|until|עד)\s+\d)`, 'giu')
const ITEM = String.raw`(${FULL})|(?:(${EN_MONTHS})\s+)?(\d{1,2})(${NTH})?(${MONTH})?(?![\d/])`
// "מה13 עד ה17": with the article these are days, never hours.
const THE_DAYS = new RegExp(String.raw`(?<![\p{L}\p{N}-])(?:(?:ו?מ[-־]?\s?ה[-־]?\s?|ה[-־]?)(\d{1,2})\s+ו?עד\s+(?:ה[-־]?\s?)?|ב[-־]?\s?(\d{1,2})\s+עד\s+ה[-־]?\s?)(\d{1,2})(?![\d/%-]|[.:]\d|\p{L}|${MONTH}|\s*(?:שע|דק))`, 'gu')
// "Dec 13-17", "between Dec 13 and 17"
const MONTH_FIRST = new RegExp(String.raw`${L}(?<!\d${NTH}?(?:\s+(?:of\s+)?|-))(?:(?:between|from)\s+)?(${EN_MONTHS})\s+(\d{1,2})${NTH}?(?:\s*[-–—]\s*|\s+(?:and|to|until|till|through)\s+)(?:the\s+)?(\d{1,2})${NTH}?(?![\p{L}\p{N}:/.]|\s*[-–—]|${MONTH}|\s*(?:%|שע|דק|h(?:ou)?rs?\b|h\b|m(?:in(?:ute)?s?)?\b))`, 'giu')
// "the 13th to the 17th of November": the month belongs to both days.
const OF_BOTH = new RegExp(String.raw`${L}(?:from\s+)?(?:the\s+)?(\d{1,2})(${NTH})?\s*(?:[-–—]|\s(?:to|until|till|through)\s)\s*(?:the\s+)?(\d{1,2})(${NTH})?\s+(of\s+)?(${EN_MONTHS})(\s+20\d\d)?(?![\p{L}\p{N}])`, 'giu')
// "בין ה-13 ל-17 בחודש", "between the 13th and the 17th"
const BETWEEN = new RegExp(String.raw`${L}(?:בין\s+ה?[-־]?\s*(\d{1,2})\s+[לו][-־]?\s?ה?[-־]?\s*(\d{1,2})(${MONTH})|between\s+the\s+(\d{1,2}${NTH})\s+and\s+(?:the\s+)?(\d{1,2}${NTH})(${MONTH})?)(?![\p{L}\p{N}])`, 'giu')
export const EXCEPT = /(?:except|excluding|besides|without|not|(?:did\s+not|didn['’]t)\s+work(?:\s+on)?|skip|חוץ|פרט|למעט|מלבד|בלי|ללא|לא(?:\s+(?:כולל(?:\s+את)?|עבדתי))?)\s*$/iu
const NOT_THESE = new RegExp(String.raw`(?:until|till|to|from|at|between|עד|בין|מ[-־]?|שעה)\s*$|${EXCEPT.source}`, 'iu')
// "13.12 - 17.12", "בין 13/12 ו-17/12": beside hours of their own the first and the last day of a run.
const D_M = String.raw`(?:ה[-־]?\s*)?(\d{1,2}[./]\d{1,2})(?!\d|[./]\d)`
const FIRST_LAST = new RegExp(String.raw`(?<![\p{L}\p{N}./:-])(?:(?:from\s+|ו?מ[-־]?\s?)?${D_M}(?:\s*[-–—]\s*|\s+(?:to|until|till|through|ו?עד)\s+(?:ל[-־]?\s*)?)|(?:between|בין)\s+${D_M}\s+(?:and\s+|ו?עד\s+|ו?ל?[-־]?\s*))(?:${D_M}|(today|yesterday|היום|אתמול|שלשום))(?!\p{L}|:\d|\s*(?:%|שע(?!ה|תיים)|דק|h))`, 'giu')

/** The days of a list, or null when one of them is no day. A bare number borrows the month beside it, "ה-13" and "ב-13" have none. */
function listed(list: string, today: string, leave: boolean): (string | null)[] {
  const items = [...list.matchAll(new RegExp(`${ITEM}|(${NEAR})`, 'giu'))], ending = items[items.length - 1]?.[4]
  // "ב-13 וב-17": the last one of a rising row says which month they all are of.
  const own = (i: number) => { let k = i; while (Number(items[k + 1]?.[3]) > Number(items[k][3])) k++; return monthDay(items[i][3], thisMonth(items[k][3], today, leave) ? today : shift(today.slice(0, 8) + '01', -1), true) }
  let last = ''
  return items.map((item, i) => {
    const [, full, , day, th, , near] = item, after = items.slice(i).find(x => x[5])?.[5], before = items.slice(0, i + 1).reverse().find(x => x[2])?.[2]
    const date = (full || near ? anchor(full || near, today) : after && /חודש/u.test(after) ? own(i) : after ? anchor(day + after.replace(/\s+of\s+/i, ' '), today) : before ? anchor(before + ' ' + day, today)
      : (th && ending) || A_DAY.test(list) ? own(i) : null) ?? null
    // "the 31st and the 1st" on the 29th goes on in the next month; "ב-28 וב-3" may be both.
    const next = date && date < last && !(full || near || after || before) ? [last, shift(last.slice(0, 8) + '28', 4)].map(month => monthDay(day, month, true)).find(d => d && d > last) : null
    return (last = next && date && apart(next, last) < apart(last, date) ? (last >= today && apart(next, last) < 5 ? next : '') : date ?? '') || null
  })
}
const apart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5
// "ב-28 וב-30", "ב-28, 29 ו-30", "the 28 and 30": what stands before the first number says that they are days.
const A_DAY = new RegExp(String.raw`^(?:ו?ב?ה[-־]?|ו?ב[-־]?|(?:on\s+)?the|on)\s*\d`, 'iu')

// The days a range leaves out: dates, "the 3rd", weekdays, and runs of them. The end of a run names its month or has an
// article, so "3/12 9-17" keeps its hours.
const TO = String.raw`(?:\s*[-–—]\s*|\s+(?:to|until|till|through|ו?עד)\s+)`
const DATED = String.raw`(?:${THE}(?:${FULL}|(?:${EN_MONTHS})\s+\d{1,2}${NTH}?|\d{1,2}(?:${NTH}(?:${MONTH})?|${MONTH}))|ה[-־]?\s*\d{1,2})`
const NAMED = String.raw`(?:on\s+)?(?:${EN})s?|(?:ו?[במ][-־]?)?(?:יום|ימים|ימי)\s+(?:${HE}|${LETTER})`
// "חוץ מ-14/12 ומ-15/12"
const AND_FROM = String.raw`${AND}(?:מ[-־]?\s*)?`
// Another day right behind the list that no comma or "and" ties to it: "except Monday or Tuesday", "חוץ משני עד רביעי".
const STILL = new RegExp(String.raw`^\s*(?:(?:or|או)\s+(?:מ[-־]?\s*)?|(?:[-–—]|to|until|till|through|ו?עד)\s*(?=\D))(?:יום\s+)?(?:${EN}|${HE}|${LETTER}|\d)(?![\p{L}])`, 'iu')
const OUT_DAY = String.raw`(?:${NUMBER}${TO}${DATED}|${NUMBER}|${NEAR}|${NAMED})`
const LEAVE_OUT = String.raw`${L}(?:except(?:\s+(?:for|on))?|excluding|but\s+not|apart\s+from|other\s+than|besides|without|skip(?:ping)?|not|(?:i\s+)?(?:did\s+not|didn['’]t)\s+work(?:\s+on)?|ו?(?:חוץ\s+(?:מ|(?=\d))|פרט\s+ל|למעט|לא\s+כולל(?:\s+את)?|מלבד|בלי|ללא|(?:אבל\s+)?לא(?:\s+עבדתי)?))\s*[-־]?\s*(?:(?:on\s+)?(?:the\s+)?(?:following\s+)?(?:dates|days|date|day)\s*:?\s+|[בה]{0,2}(?:תאריכים|תאריך|ימים|יום(?=\s+ה[-־]?\s?\d))\s*:?\s+)?`
const OUT = new RegExp(String.raw`(?:,\s*)?(?:${L}and\s+)?${LEAVE_OUT}((?:${OUT_DAY}|[א-ו]['׳]|ב?(?:${HE_DAYS.filter(day => day !== 'שני').join('|')}|ששי|שני(?=\s*(?:$|[,;\d]|ו))))(?:${AND_FROM}(?:${OUT_DAY}|ב?(?:${HE})|${LETTER}))*)(?:\s+of\s+(?:the|this)\s+month)?(?![\p{L}\p{N}_/'׳]|[.:-]\d|\s*(?:שע|דק|h(?:ou)?rs?\b|h\b|min|%))`, 'iu')
const WORKED_ON = /עבדתי\s+ב[-־]?\s*\d/u
const PIECE = new RegExp(String.raw`^(?:${AND_FROM})?(?:(${NUMBER})${TO}(${DATED})|(${NUMBER}|${NEAR})|(${NAMED}|ב?(?:${HE})|${LETTER}))`, 'iu')
// A list has workdays only and never ticks a holiday, so leaving those out needs no words.
const FREE = String.raw`(?:(?:on\s+)?fri(?:day)?s?\s*(?:,|&|and\s|\s)\s*(?:on\s+)?sat(?:urday)?s?|(?:ב?ימי\s+|ב?יום\s+|ב)?שישי(?:\s*,\s*|\s+)(?:ו?(?:ב?יום\s+|ב)?|ומ)שבת|(?:the\s+|on\s+)?(?:(?:public\s+)?holidays?|weekends?)|(?:ימי\s+)?ה?חג(?:ים)?|סו(?:ף|פי)[\s-]+ה?שבוע|סופ["״]?ש(?:ים)?)`
const FREE_DAYS = new RegExp(String.raw`(?:,\s*)?(?:${L}and\s+)?${LEAVE_OUT}${FREE}(?:${AND}מ?${FREE})*(?![\p{L}\p{N}])`, 'giu')

/** Days to leave out begin here: "except the 6th", ", not from the 6th to the 8th", "בלי סופי שבוע". */
export const OUT_NEXT = new RegExp(String.raw`^[\s,]*(?:and\s+)?${LEAVE_OUT}(?:(?:from|between|מ?בין|ו?מ[-־]?)\s*)?(?:${OUT_DAY}|${FREE})`, 'iu')

// "except Mon-Wed", "חוץ מיום שני עד יום רביעי": a run of weekdays, day by day.
const OUT_RUN = new RegExp(String.raw`(${EXCEPT.source.replace('\\s*$', '')}\s*[-־]?\s*(?:מ[-־]?\s*)?)(?:on\s+)?(?:ימים\s+|ימי\s+|יום\s+)?(${EN}|${HE}|${LETTER})${TO}(?:יום\s+)?(${EN}|${HE}|${LETTER})(?![\p{L}\p{N}'׳])`, 'giu')
const EN_WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
export function dayNumber(name: string): number {
  const word = name.toLowerCase().replace(/['׳]/gu, '').replace('ששי', 'שישי'), en = EN_WEEK.findIndex(day => day.startsWith(word.slice(0, 3)))
  return /^[a-z]/.test(word) ? en : HE_DAYS.indexOf(word) >= 0 ? HE_DAYS.indexOf(word) : 'אבגדהו'.indexOf(word)
}
const dayByDay = (text: string) => text.replace(OUT_RUN, (all: string, lead: string, a: string, b: string) => {
  const from = dayNumber(a), to = dayNumber(b)
  if (from < 0 || from >= to) return all
  return lead + Array.from({ length: to - from + 1 }, (_, i) => (/[א-ת]/.test(a) ? 'יום ' + HE_DAYS[from + i] : EN_WEEK[from + i])).join(', ')
})

// "except last week", "בלי השבוע": every day of that week. In "without last week report" and "השבוע הראשון" it is something else.
const OUT_WEEK = new RegExp(String.raw`(${LEAVE_OUT}(?:${OUT_DAY}${AND_FROM})*)(?:(this|last|previous|next)\s+week|ב?ה?שבוע\s+(הזה|שעבר|הקודם|הבא)|ב?השבוע(?!\s+ה\p{L}))(?![\p{L}\p{N}'’])`, 'giu')
// "except the first week", "חוץ משבועיים", "except 3 days": which days these are is not said. "the days 7/12, 9/12" are.
const COUNT = String.raw`(?:\d{1,2}|one|two|three|four|five|some|few|שני|שתי|שלושה|שלוש|ארבעה|ארבע|חמישה|חמש|כמה)`
const OUT_SOME = new RegExp(String.raw`${LEAVE_OUT}(?:(?:the\s+)?(?:beginning|start|middle|end)\s+of\s+(?:the|this)\s+month|(?:(?:the|an?|first|second|third|fourth|fifth|last|this|next|previous|past|whole|entire|all|of|other|${COUNT})\s+)*(?:weeks?|months?|${COUNT}\s+days?)(?:\s+(?:before|after|of\s+(?:(?:the|this|last)\s+month|(?:${EN_MONTHS})(?:\s+\d{1,2}${NTH}?)?)))?|(?:תחילת|אמצע|סוף)\s+ה?חודש|(?:(?:כל|חצי|${COUNT})\s+)?ב?ה?(?:שבוע(?:ות|יים)?|חודש(?:יים)?|יומיים|(?<=${COUNT}\s)ימים)(?:\s+(?:אחד|שלם|ה?(?:ראשו(?:ן|נים)|שני|שלישי|רביעי|חמישי|אחרו(?:ן|נים))|שעבר|הקודם|הבא|הזה|של\s+(?:ה?חודש|${HE_MONTHS})))*)(?![\p{L}\p{N}'’])`, 'giu')
const outEnds = (after: string, routes: Route[]) => /^\s*(?:$|[,;.!?)\d]|(?:and|from|at|between)\s|ו(?=\p{L})|[מב][-־]?\s?\d)/iu.test(after) || namesCustomer(after.trim().split(/\s+/).slice(0, 3).join(' '), routes)
export const unclearOut = (text: string, routes: Route[]) => text.split('\n').some(line => {
  const { body } = cutNote(line)
  return [...body.matchAll(OUT_SOME)].some(m => outEnds(body.slice((m.index ?? 0) + m[0].length), routes))
})
export function weeksOut(typed: string, today: string, routes: Route[]): string {
  const text = plainText(typed).split('\n').map(line => {
    const { body } = cutNote(line)
    if (!line.startsWith(body) || body.search(OUT_WEEK) < 0 || detectReportIntent(body, today).kind !== 'create') return line
    const dated = (said: string): string => said.replace(OUT_WEEK, (all: string, lead: string, en: string | undefined, he: string | undefined, at: number) => {
      const after = said.slice(at + all.length), rest = said.slice(0, at) + ' ' + after, which = en ?? he ?? 'this', t = timeIn(rest, today)
      const span = period(/^(?:this|הזה)$/iu.test(which) ? 'week' : /^(?:next|הבא)$/iu.test(which) ? 'nextWeek' : 'lastWeek', today), month = monthNamed(rest, today), days = scan(rest, today), fill = !!readFill(rest, today)
      // "design, not this week" and "לא עבדתי השבוע" have no run of days that the week could be left out of.
      if (!fill && !(days.scopes.length || days.every || month || [PERIOD, UNTIL, END_OF].some(run => run.test(rest)) || openRange(slashDays(rest, today), today)?.from)) return all
      // In "last month except last week" it can be the last week of that month.
      if (!span || !(fill || t.from || t.durationMinutes !== null || t.fullDay || leaveRequest(rest.replace(PERIOD, ' '))) || (month && month.to < span.from) || /(?:last|previous)\s+month|חודש\s+(?:שעבר|הקודם)/iu.test(rest)) return all
      return en && /^(?:without|skip)/iu.test(lead) && !outEnds(after, routes) ? all : `${lead}${written(span.from)} - ${written(span.to)}`
    })
    // "except last week and this week": one behind the other.
    let said = body
    while (dated(said) !== said) said = dated(said)
    return said + line.slice(body.length)
  }).join('\n')
  return text === plainText(typed) ? typed : text
}

// "ללא ה-6.12", "לא ב-5.1": right behind such a word a number with a dot is a day, unless a unit follows.
const OUT_DOTS = new RegExp(String.raw`${LEAVE_OUT}(?:(?:${AND_FROM}|${TO}|\s+ו?ל?[-־]?\s*)?(?:from\s+|between\s+|מ?בין\s+|מ[-־]?\s*|ב[-־]?\s*|on\s+)?${THE}\d{1,2}[./]\d{1,2}(?![\d/]|[.:]\d|\s*(?:%|שע|דק|h(?:ou)?rs?\b|h\b|min)))+`, 'giu')
const slashed = (text: string, today: string) => text.replace(OUT_DOTS, all => all.replace(/(\d{1,2})\.(\d{1,2})/g, (day: string, d: string, m: string) => (anchor(`${d}/${m}`, today) ? `${d}/${m}` : day)))
// "except from the 7th to the 9th", "לא עבדתי בין ה-7 ל-9": a run as well. Only for the search, so every letter keeps its place.
const OUT_SPAN = new RegExp(String.raw`(${LEAVE_OUT}|${AND})(?:(?:from\s+|מ[-־]?\s*)?(${NUMBER})(\s+ל[-־]?\s*|${TO})|(?:between|מ?בין)\s+(${NUMBER})(\s+(?:and\s+|ו?ל?[-־]?\s*)|${TO}))(?=(\d{1,2}(?![\d./]))|${NUMBER})`, 'giu')
const asRuns = (text: string) => text.replace(OUT_SPAN, (all: string, lead: string, a?: string, to?: string, b?: string, and?: string, bare?: string, at = 0) => {
  const day = (a ?? b)!, sign = (to ?? and)!, open = all.length - lead.length - day.length - sign.length
  // "between 9 and 12" can be hours, and in "3/12 9-17" they are. "between 9 and 12 of the month" are days.
  if (!/^\d{1,2}\s+(?:of\s+(?:the|this)\s+month|[לב]חודש)/iu.test(text.slice(at + all.length)) && (!/[/.]|\p{L}/u.test(day) || (bare && (sign.length < 2 || (!and && !/^\s+ל/.test(sign) && !/ה|[a-z]{3}\s+\d|\d(?:st|nd|rd|th)/iu.test(day)))))) return all
  return lead + ' '.repeat(open) + day + (bare ? '-ה' : '-').padStart(sign.length)
})
export const withoutOut = (text: string, today: string, mark = ' ') => {
  const said = slashed(text, today).replace(FREE_DAYS, mark)
  return [...asRuns(said).matchAll(new RegExp(OUT, 'giu'))].reverse().reduce((left, m) => left.slice(0, m.index) + mark + left.slice((m.index ?? 0) + m[0].length), said)
}
// "except from the 20th", "לא עבדתי עד ה-5", "חוץ מה-20 והלאה": open, so such days are never written down, only never logged.
const OUT_OPEN = new RegExp(String.raw`${LEAVE_OUT}(?:(from|since|after|מאז|מ[-־]?|אחרי)|(until|till|through|up\s+to|before|עד|לפני))?\s*(${NUMBER}|${NEAR})(\s+(?:והלאה|ואילך|onwards?))?(?![\p{L}\p{N}/]|[.:-]\d)`, 'giu')
const openOut = (text: string) => [...text.matchAll(OUT_OPEN)].filter(m => (m[1] || m[2] || m[4]) && /[/.]|\p{L}/u.test(m[3]))
/** Is a place in the text among the days to leave out? "חוץ מה-7 ומה-9" begins nothing, and no work belongs to them. */
export function leavesOut(text: string, today: string) {
  const said = asRuns(slashed(text, today)), lists = [...said.matchAll(new RegExp(OUT, 'giu')), ...openOut(said)].map(m => [m.index ?? 0, (m.index ?? 0) + m[0].length])
  return (at?: number) => lists.some(([from, to]) => at === undefined || (at >= from && at < to))
}
/** Is a date one of those days? */
export function isLeftOut(text: string, today: string) {
  const out: ((date: string) => boolean)[] = []
  const day = (words: string, on = false) => {
    const [, full, month, n, th, tail] = new RegExp(ITEM, 'i').exec(words) ?? [], its = on || /חודש/u.test(tail ?? '')
    const date = its ? null : full || month || tail ? anchor(full || (month ? `${month} ${n}` : n + tail.replace(/\s+of\s+/i, ' ')), today) : n ? null : anchor(words, today)
    return date || (n && (th || its || /ה|the\s/iu.test(words)) ? n.padStart(2, '0') : '')
  }
  const said = asRuns(slashed(text, today))
  for (const [, , before, one] of openOut(said)) { const a = day(one); if (a) out.push(date => (before ? date.slice(-a.length) <= a : date.slice(-a.length) >= a)) }
  for (const m of said.matchAll(new RegExp(OUT, 'giu'))) for (let list = m[1]; list;) {
    const [all, from, to, one, name] = PIECE.exec(list) ?? []
    if (!all) break
    list = list.slice(all.length)
    const b = name ? '' : day(to ?? one, WORKED_ON.test(m[0]) && /^ו?ב[-־]?\s*\d+$/u.test(to ?? one)), a = !to || name ? b : day(from) || (b ? b.slice(0, -2) + (/\d+/.exec(from)?.[0] ?? '').padStart(2, '0') : ''), its = name ? dayNumber(name.replace(/^on\s+/iu, '').replace(new RegExp(`^ו?[במ][-־]?(?=יום|ימי|${HE})`, 'u'), '').replace(/^(?:ימים|ימי|יום)\s+/u, '').replace(/days$/iu, 'day')) : -1
    // "from Dec 5 to the 7th": the last day is of that month.
    const last = a.length > b.length ? a.slice(0, 8) + b : b
    out.push(date => name ? dow(date) === its : !!a && !!b && date.slice(-a.length) >= a && date.slice(-last.length) <= last)
  }
  return (date: string) => out.some(is => is(date))
}
// They go to the end, one by one, so they never swallow the hours behind them.
function leftOut(typed: string, today: string): string {
  // "מ-13.12", "מתחילת השבוע": open, up to today.
  const begun = (part: string) => { const r = openRange(slashDays(part, today), today); return r?.from && r.from < today ? r : null }
  const kept = withoutOut(typed, today), text = scan(kept, today).scopes.length || begun(kept) ? slashed(typed, today).replace(FREE_DAYS, ' ') : typed.replace(FREE_DAYS, days => days.replace(/(שישי)\s+(?=(?:ב?יום\s+|ב)?שבת)/gu, '$1 ו')), m = OUT.exec(asRuns(text))
  if (!m) return text
  const after = text.slice(m.index + m[0].length), rest = (text.slice(0, m.index) + ' ' + after).trim(), range = scan(rest, today)
  if (STILL.test(after)) return text
  const open = range.scopes.length ? null : begun(rest)
  if (!range.scopes.length && !range.every && !open?.from && !/(?:week|month|שבוע|חודש)/iu.test(rest)) return text
  const inside = open?.from ? run(open.from, open.to || today) : range.scopes.flatMap(s => (s ? run(s.from, s.to) : []))
  // Without a month it is a day of the range itself.
  const day = (words: string, last: boolean): string | null => {
    if (new RegExp(`^${NEAR}$`, 'iu').test(words)) return anchor(words, today) ?? null
    // Without the "u" flag: with it the engine of Safari does not find the number in "ה7".
    const [, full, month, n, th, tail] = new RegExp(ITEM, 'i').exec(words) ?? []
    if (full) return anchor(full, today) ?? null
    if (month || (tail && !/חודש/u.test(tail))) return anchor(month ? month + ' ' + n : n + tail.replace(/\s+of\s+/i, ' '), today) ?? null
    // "except 2 meetings" is no day. "לא עבדתי ב-6 אפיון" is one, "לא עבדתי ב-6 פרויקטים" can be both.
    const on = WORKED_ON.test(m[0]) && !/^\s+ה?\p{L}+(?:ים|ות)(?!\p{L})/u.test(after)
    if (last && !th && !tail && !on && !/(?:the\s|ה)/iu.test(words) && !/^\s*(?:$|[,;.\d]|from\b|at\b|מ|ב)/iu.test(after)) return null
    const fits = inside.filter(d => Number(d.slice(8)) === Number(n))
    return fits.length === 1 ? fits[0] : tail ? monthDay(n, today) : null
  }
  const names: string[] = [], dates: string[] = []
  for (let list = m[1]; list;) {
    const [all, from, to, one, name] = PIECE.exec(list) ?? []
    if (!all) return text
    list = list.slice(all.length)
    if (name) { names.push(name.replace(/^on\s+/iu, '').replace(new RegExp(`^ו?[במ][-־]?(?=יום|ימי|${HE})`, 'u'), '').replace(/^(?:ימים|ימי|יום)\s+/u, '').replace(/days$/iu, 'day')); continue }
    const end = day(to ?? one, !list), start = !to ? end : /[/.]|\p{L}{2}/u.test(from) ? day(from, false) : end && end.slice(0, 8) + (/\d+/.exec(from)?.[0] ?? '').padStart(2, '0')
    const days = start && end ? run(start, end) : []
    if (!days.length || days.length > 31) return text
    dates.push(...days)
  }
  const hebrew = /[א-ת]/.test(m[0]), out = [...names.map(name => (/[א-ת]/.test(name) ? 'יום ' : '') + name), ...Array.from(new Set(dates)).sort().map(written)]
  // "Acme Dec 13-17 except Dec 15, Orchid Labs Dec 20-24 except Dec 22": one behind the other.
  return leftOut(rest, today) + (hebrew ? ' חוץ מ' + (names.length ? '' : '-') + out.join(' ו-') : ' except ' + out.join(' and '))
}
/** Every day from the first to the last, at most two months. */
function run(from: string, to: string): string[] {
  const days: string[] = []
  for (let d = from; d <= to && days.length < 63; d = shift(d, 1)) days.push(d)
  return days
}

// "לביא השבוע 9-17": beside the hours, or right after the customer, a week or month means its workdays. In "the plan for
// this week" it is a word of the work. "השבוע עד אתמול" ends earlier.
const PERIOD = new RegExp(String.raw`(?<!(?:סוף|תחילת|אמצע|מתחילת|every|each)\s+)${L}(?:(?:in|during|במהלך)\s+)?(?:(?:all|whole|entire)\s+(?:of\s+)?|כל\s+(?:ימי\s+(?:ה?עבודה\s+(?:של\s+|ב)?)?)?)?(?:(this|last|previous)\s+(week|month)|the\s+(?:whole|entire|full)\s+(week|month)|ב?ה?(שבוע|חודש)\s+(הזה|שעבר|הקודם|האחרון)|ה(שבוע|חודש))(?![\p{L}\p{N}]|['’]s)(?:\s+(?:until|till|up\s+to|to|through|ו?עד)\s+(today|yesterday|היום|אתמול)(?![\p{L}\p{N}]))?`, 'iu')
const DAY_NAME = new RegExp(String.raw`${L}(?:(?:${EN})|[ומב]{0,2}(?:יום|ימים|ימי)\s+(?:${HE}|${LETTER})|[ומב]{0,2}(?:${HE}))(?![\p{L}\p{N}])`, 'iu')
const OF_WORK = /(?<!\p{L})(?:של|of|for|סיכו?ם|דו["״]?ח|תכנון|summary|recap|report|planning)\s+(?:the\s+)?$/iu
function wholePeriod(text: string, today: string, routes: Route[]): string {
  const m = PERIOD.exec(text)
  // "Sun–Thu … this week": the weekdays say which days, the week only which week.
  if (!m || DAY_NAME.test(withoutOut(text, today))) return text
  const lead = text.slice(0, m.index), rest = text.slice(m.index + m[0].length), other = scan(withoutOut(lead + ' ' + rest, today), today), t = parseSmartTime(other.rest, today)
  // "השבוע לביא 9-12, מרגנית 13-17": every customer has hours of its own, from and to or a length for each day.
  const count = (what: string) => (text.match(new RegExp(what, 'giu')) ?? []).length
  const several = t.warnings.length > 0 && t.warnings.every(w => /one time interval/.test(w)) && count(LENGTH) === count(String.raw`${LENGTH}\s+(?:כל\s+יום|each\s+day)`)
  if (other.scopes.length || other.filter === 2 || t.date || (t.warnings.length && !several) || !(several || t.from && t.to || t.durationMinutes !== null)) return text
  const before = lead.replace(CADENCE, ' ').replace(EVERY_DAY, ' ').trim().split(/\s+/), beside = before.some((_, i) => i >= before.length - 5 && hasTime(before.slice(i).join(' '), today))
  // "9-17 design this month except the 6th": with days to leave out right behind it, it is the range of the report. In "summary of last month …" it is not.
  const ranged = leavesOut(text, today)(m.index + m[0].length + /^[\s,]*/.exec(rest)![0].length) && !OF_WORK.test(lead)
  if (!beside && !ranged && !onlyName(scan(lead, today).rest, today, routes) && !nameAndHours(lead, today, routes)) return text
  const month = /month|חודש/iu.test(m[2] ?? m[3] ?? m[4] ?? m[6]), past = /^(?:last|previous|שעבר|הקודם|האחרון)$/iu.test(m[1] ?? m[5] ?? '')
  const span = period(past ? (month ? 'lastMonth' : 'lastWeek') : month ? 'month' : 'week', today), to = m[7] ? anchor(m[7], today) : span?.to
  if (!span || !to || to < span.from) return text
  return lead + (/[א-ת]/.test(m[0]) ? `מ-${written(span.from)} עד ${written(to)}` : `from ${written(span.from)} to ${written(to)}`) + rest
}

/** One entry of several without "סיכום החודש": behind words of the work a week or a month says nothing of its days. */
export function withoutPeriod(entry: string, today: string, routes: Route[]): string {
  const m = PERIOD.exec(entry)
  return m && behindWork(entry.slice(0, m.index).replace(CADENCE, ' '), today, routes) ? entry.slice(0, m.index) + ' ' + entry.slice(m.index + m[0].length) : entry
}
/** Has it days of its own? Those that it leaves out and only an end ("עד 31/12") are none. */
export function itsDays(entry: string, today: string, routes: Route[]): boolean {
  const text = slashDays(withoutOut(withoutPeriod(entry, today, routes), today).replace(UNTIL, ' '), today)
  return PERIOD.test(text) || !!openRange(text, today)?.from || scan(text, today).scopes.length > 0 || !!parseSmartTime(datedLine(text, today, routes).line, today).date
}

/** Has it days of its own, also several one by one: "13/12, 14/12"? */
export const namesDays = (entry: string, today: string, routes: Route[]) => itsDays(entry, today, routes) || entry.search(LIST) >= 0

// "8 שעות ביום", "8 hours a day" in a range: every day has them.
const LENGTH = String.raw`(?:\dh|(?:hours?|hrs?)|שע(?:ות|תיים|ה)(?:\s+ו(?:חצי|רבע))?)(?!\p{L})`
const PER_DAY = new RegExp(String.raw`(${LENGTH})\s+(?:(ביום(?!\s+(?:${HE}|${LETTER}(?![-־\s]*\d))(?!\p{L})))|(?:a|per)\s+day)(?![\p{L}\p{N}])`, 'iu')
function perDay(text: string, today: string): string {
  // "מתחילת השבוע 4 שעות ביום": an open start is read elsewhere, with its hours.
  if (!PER_DAY.test(text) || (!scan(text, today).scopes.length && openRange(text, today)?.from)) return text
  const list = text.search(LIST) >= 0 || (text.match(new RegExp(DAY_NAME.source, 'giu')) ?? []).length > 1
  if (!(scan(text, today).scopes.length || PERIOD.test(text) || list || /(?:week|month|שבוע|חודש)/iu.test(text))) return text
  // "20.12, 22.12 גלים 8 שעות ביום, אורנים 4 שעות ביום": every customer gets its hours on each day of a list anyway.
  const all = new RegExp(PER_DAY.source, 'giu')
  if (list && !scan(text, today).scopes.length) return (text.match(all) ?? []).length > 1 ? text.replace(all, '$1') : text
  return text.replace(all, (_: string, hours: string, hebrew?: string) => hours + (hebrew ? ' כל יום' : ' each day'))
}

const EACH_DAY = new RegExp(String.raw`(${LENGTH})\s+(?:(ביום|ליום|ב?כל\s+יום)(?!\s+(?:${HE}|${LETTER}(?![-־\s]*\d))(?!\p{L}))|(?:a|per|each|every)\s+day)(?![\p{L}\p{N}])`, 'giu')
/** "Acme 8 hours a day on Monday and Wednesday": beside several days these words stand in the way of reading them, so they are set aside meanwhile. */
export function aside(typed: string, today: string): { text: string; back: (text: string) => string } {
  let hebrew = false
  const text = typed.split('\n').map(line => {
    const { body } = cutNote(line), said = [...body.matchAll(EACH_DAY)]
    const count = (day: string) => (body.match(new RegExp(day, 'giu')) ?? []).length, names = count(DAY_NAME.source), several = body.search(LIST) >= 0 || names > 1 || count(DATE) > 1
    if (!line.startsWith(body) || !said.length || scan(body, today).scopes.length) return line
    if (!several) {
      const plain = body.replace(EACH_DAY, '$1'), dated = datedLine(plain, today, []), whole = plain + line.slice(body.length)
      if (PERIOD.test(plain) || UNTIL.test(plain) || openRange(slashDays(plain, today), today)?.from) return line
      // "Acme 8 hours a day on Dec 20": beside one single day they say nothing.
      if (names || parseSmartTime(dated.line, today).date) return whole
      // Without any day the text has to say which ones.
      return dated.unread || dated.line !== plain || /[\n;]/.test(typed) || /week|month|שבוע|חודש/iu.test(plain) ? line : body.replace(EACH_DAY, (_: string, hours: string, he?: string) => hours + (he ? ' כל יום' : ' each day')) + line.slice(body.length)
    }
    if (said.length > 1) return line
    return body.replace(EACH_DAY, (_: string, hours: string, he?: string) => { hebrew = hebrew || !!he; return hours + '\u0002' }) + line.slice(body.length)
  }).join('\n')
  return { text, back: got => got.replace(/\u0002/g, hebrew ? ' כל יום' : ' a day') }
}

// "28 לחודש", "the 28th": a day of this month.
const OF_MONTH = new RegExp(String.raw`(?<!\d|(?:${EN_MONTHS})\s+)(?:(\d{1,2})\s+[לב]חודש|(?:the\s+)?(\d{1,2})${NTH}(?:\s+of\s+(?:the|this)\s+month)?(?!\s+(?:of\s+)?(?:${EN_MONTHS})(?![a-z])))(?![\p{L}\p{N}])`, 'giu')
const OF_LAST = new RegExp(String.raw`(?<![\d/.:]|\d[-–—]\s?)((?:\d{1,2}${AND}(?:ב[-־]?\s*)?(?:ה[-־]?\s*)?)+)(\d{1,2})\s+[לב]חודש(?![\p{L}\p{N}])`, 'gu')
const OF_LAST_TH = new RegExp(String.raw`${L}(?:(?:the\s+)?\d{1,2}${NTH}(?:${AND}|${TO})(?:on\s+)?)+(?:the\s+)?(\d{1,2})${NTH}(?!\s+(?:of\s+)?(?:${EN_MONTHS})(?![a-z]))(?![\p{L}\p{N}])`, 'giu')
// "28 לחודש שעבר", "5 ו-7 לחודש הבא", "the 5th and the 7th of next month"
const OTHER_MONTH = new RegExp(String.raw`(?<!\d)((?:(?<![/.:]|\d[-–—]\s?)(?:\d{1,2}${AND}(?:ב[-־]?\s*)?(?:ה[-־]?\s*)?)+)?\d{1,2})\s+[לב]חודש\s+(?:שעבר|הקודם|(הבא))(?![\p{L}\p{N}])|(?<![\p{L}\d])((?:(?:the\s+)?\d{1,2}${NTH}${AND}(?:on\s+)?)*(?:the\s+)?\d{1,2}${NTH})\s+of\s+(?:last|(next))\s+month(?![\p{L}\p{N}])`, 'giu')
// "ה-13", "on the 13th" beside the customer or the hours; "מה-13" and "מה-13 עד היום" begin a run.
const NEXT = new RegExp(String.raw`^(?:\s*(?:$|,(?!\s*ו?(?:(?:ה[-־]?|the\s)\s?\d|\d{1,2}(?![\d:./-]|\s*(?:שע|דק|h|min)))))|\s+(?:\d|(?:from|at)\s|[מב][-־]?\s?\d|ו?עד\s+(?:היום|אתמול)))`, 'iu')
const SINGLE = new RegExp(String.raw`(?<![\p{L}\p{N}-])(?:(מ[-־]?\s?ה[-־]?\s?)(\d{1,2})|(?:ב?ה[-־]\s?)(\d{1,2})|(?:on\s+)?the\s+(\d{1,2})${NTH})(?![\p{L}\d:./%-])`, 'giu')
const TO_NOW = new RegExp(`^${TO}(?:today|yesterday|היום|אתמול)(?![\\p{L}\\p{N}])`, 'iu')
// "גלים כל יומיים מה-1 עד היום", "מה-13 כל יומיים": how often stands beside the first day.
const CADENCE = /(?<![\p{L}\p{N}])(?:(?:כל|מדי)\s+(?:יום|יומיים|(?:\d{1,2}|שלושה|ארבעה|חמישה)\s+ימים)|every\s+(?:day|other\s+day|(?:\d{1,2}|two|three|four|five)\s+days))(?![\p{L}\p{N}])/giu
// "1. 20.12 גלים 9-17", "2) 21.12 …": the numbers of a pasted list are no part of its reports. "1.12", "1 בדצמבר", "1. 12" and "1.5 שעות"
// are none, and neither are numbers that do not count up line by line.
const DATE = String.raw`\d{1,2}[./](?:1[0-2]|0?[1-9])(?:[./](?:20)?\d\d)?(?![\d./])`, NO_MONTH = String.raw`(?!\s*(?:[בל]?(?:${HE_MONTHS})|[לב]חודש|(?:of\s+)?(?:${EN_MONTHS})(?![a-z])))`
const ITEM_NO = new RegExp(String.raw`^\s*\(?(\d{1,2})(?:\s*[.):]\s+|\)\s*)${NO_MONTH}(?!(?:1[0-2]|0?[1-9])\s+(?!שע|דק|h|min|[לב]חודש|[בל]?(?:${HE_MONTHS})|(?:${EN_MONTHS})(?![a-z]))\p{L}(?!.*\d[./]\d))`, 'iu')
const BARE_NO = new RegExp(String.raw`^\s*(\d{1,2})(?:\.(?=\p{L}|${DATE})|\s*[-–—]\s+(?=\p{L}|${DATE}|\d{1,2}(?::\d\d)?\s?[-–—]\s?\d)|\s+(?=${DATE}))${NO_MONTH}`, 'iu')
export function unnumbered(typed: string): string {
  const lines = plainText(typed).split(/(?<=[\n;])/), full = lines.filter(line => line.trim()), sure = full.some(line => ITEM_NO.test(line)), items = lines.map(line => (sure ? ITEM_NO : BARE_NO).exec(line))
  const found = items.filter((m): m is RegExpExecArray => !!m), first = Number(found[0]?.[1])
  // Only a heading may stand above the first one. Without a dot or a bracket every line has to have its number.
  if (!found.length || !(full[0].startsWith(found[0][0]) || (sure && /:\s*$/.test(full[0])))) return typed
  if (found.some((m, i) => Number(m[1]) !== first + i) || (first !== 1 && !(sure && found.every(m => new RegExp(DATE, 'u').test(m.input.slice(m[0].length)))))) return typed
  return found.length < 2 && !(sure && first === 1 && full.length === 1) || (!sure && found.length < full.length) ? typed : lines.map((line, i) => line.slice(items[i]?.[0].length ?? 0)).join('')
}

// "מ-20.12 עד סוף החודש", "every day until the end of December", "מתחילת החודש עד ה-10", "until Dec 31": the last day as a date,
// before anything else reads the sentence. The end of a month is that of the month the run begins in. Without a first day it
// begins on the selected one, and what repeats never before today.
export const END_OF = new RegExp(String.raw`${L}(?:(?:(ו?עד(?:\s+ל[-־]?)?\s*)|ו?ל(?:בין\s+)?[-־]?)(?:סוף\s+(?:ה?(?:חודש\s+)?(${HE_MONTHS})|ה?(חודש|שבוע|שנה)(?:\s+(?:הזה|הנוכחית?|הזאת|הזו))?)|סופו)|(?:(until|till|through|up\s+to)|to|and)\s+(?:the\s+)?end\s+of\s+(?:(${EN_MONTHS})|(?:(?:the|this)\s+)?(month|week|year)))(?![\p{L}\p{N}]|\s+(?:הבאה?|הקודמת?|שעברה?)(?!\p{L}))`, 'iu')
export const LAST_DAY = String.raw`(?:((?:ה[-־]?\s?)?\d{1,2}\s+[לב]חודש|(?:ה[-־]?\s?\d{1,2}|(?:the\s+)?\d{1,2}${NTH})(?!${MONTH}))|(?:the\s+)?((?:ה[-־]?\s?)?(?:\d{1,2}[./]\d{1,2}(?:[./](?:20)?\d\d)?|(?:${EN_MONTHS})\s+\d{1,2}${NTH}?|\d{1,2}${NTH}?(?:${MONTH})))|(tomorrow|מחר))(?![\p{L}\p{N}/%]|[.:-]\d|\s*[-–—]\s*\d|\s+(?:ב(?:בוקר|ערב|לילה|צהריים)|אח|morning|noon|evening|night|at\s))`
const UNTIL = new RegExp(String.raw`${L}(?:ו?עד(?:\s+ל[-־]?)?\s*|(?:until|till|through|up\s+to)\s+)${LAST_DAY}`, 'iu')
const WHOLE = new RegExp(String.raw`${L}(?:ב?כל\s+(?:חודש\s+)?(${HE_MONTHS})|(?:during\s+|in\s+)?(?:all|the\s+(?:whole|entire))\s+(?:of\s+)?(${EN_MONTHS}))(?![\p{L}\p{N}]|\s*\d{1,2}(?:${NTH}|\s*(?:,|$)))`, 'iu')
// "מה-20", "from the 20th"; right in front of the end also "מ-20" and "since Sunday".
const BEGIN = new RegExp(String.raw`${L}(ו?מ(?:אז\s+)?[-־]?\s?|(?:from|since|starting(?:\s+(?:from|on))?)\s+)(?:(?:ה[-־]?\s?|the\s+)(\d{1,2})${NTH}?(?:\s+[לב]חודש)?|(\d{1,2})(?=\s*,?\s*$)|(?:יום\s+)?(${EN}|${HE})(?=\s*,?\s*$))(?!${MONTH}|[\p{L}\p{N}./:%-])`, 'iu')
const BOTH_ENDS = new RegExp(String.raw`${L}(?:between|בין)\s+(?=(?:the\s+|ה[-־]?\s?)?(?:\d|(?:${EN_MONTHS})\s+\d))`, 'iu'), PERIOD_START = /^\S*\s*(?:the\s+)?\S{0,2}(?:start|beginning|first|1st|תחילת|ראשית|ראשון)(?!\p{L})/iu
const FROM = new RegExp(String.raw`${L}(?:from|since|starting|between|ו?מ|בין)`, 'giu')
// A first day that is no hour of "מ-9 עד 17".
export const STARTS = new RegExp(String.raw`${L}(?:from|since|starting(?:\s+(?:from|on))?|between|ו?מ(?:אז\s+|יום\s+)?[-־]?|בין)\s*(?:the\s+|ה[-־]?\s?)?(?:\d(?!\d?(?::\d\d)?\s*(?:to|until|till|ו?עד|[-–—])\s*\d{1,2}(?::\d\d)?(?![\d./]))|(?:${EN_MONTHS}|${EN})(?![a-z])|(?:${HE})(?!\p{L}))`, 'iu')
const DAILY = /(?<!\p{L})(?:daily|על\s+בסיס\s+יומי|באופן\s+יומי)\s*$/iu, MORE = /(?<!\p{L})(?:עוד|another)(?!\p{L})/giu
const HOURS = /(?<![\d./:]|\d-)\d{1,2}(?::\d{2})?(?:\s*[-–—]\s*|\s+(?:to|until|till|עד)\s+)\d{1,2}(?::\d{2})?(?![\d./:-])/giu
export const SOME_DAY = new RegExp(String.raw`week|month|year|שבוע|חודש|שנה|(?<!\p{L})(?:[בה]?(?:יום|ימים)|days?)(?!\p{L})|${DAY_WORD.source}|(?<!\p{L})[בל]?(?:${EN_MONTHS}|${HE_MONTHS})(?!\p{L})`, 'iu')
const PERIOD_BEGINS = new RegExp(String.raw`(?<!\p{L})(?:(?:from|since)\s+(?:the\s+)?(?:start|beginning)\s+of\s+(?:(?:the|this)\s+)?(?:week|month|year|${EN_MONTHS})|ו?מ(?:אז\s+)?תחילת\s+(?:ה(?:שבוע|חודש|שנה)|${HE_MONTHS}))(?!\p{L})`, 'iu')
export function untilEnd(typed: string, today: string, selected: string, routes: Route[]): string {
  // Only the customer and the hours, besides how often and the days to leave out.
  const near = (part: string) => [writeHours(withoutOut(part, today).replace(PER_DAY, '$1')).replace(CADENCE, ' ').replace(EVERY_DAY, ' ').replace(MORE, ' ')].some(p => onlyName(p, today, routes) || hasTime(p, today) || nameAndHours(p, today, routes))
  const eachNear = (part: string) => near(part) || part.split(/[,;]|\s+and\s+|\s+ו(?=\p{L})/u).every(near)
  const noDay = (part: string) => [part.replace(HOURS, ' ')].every(p => !/\d/.test(p) && !SOME_DAY.test(p))
  const ownDay = (said: string) => { const part = withoutOut(said, today); return parseSmartTime(part, today).date || datedLine(part, today, routes).line !== part }
  let except = false, but = false
  // first = false: behind another end, so "until Dec 31" alone does not say when it begins.
  const write = (body: string, first = true): string => {
    const all = WHOLE.exec(body), whole = all && body.replace(all[0], all[1] ? `מתחילת ${all[1]} עד סוף ${all[1]}` : `from the start of ${all[2]} until the end of ${all[2]}`), read = whole && write(whole)
    if (read) return read === whole ? body : read
    const end = END_OF.exec(body), m = end ?? UNTIL.exec(body)
    if (!m) return body
    const [, he, heMonth, heUnit, en, enMonth, enUnit] = end ?? [], [, nth, full, tomorrow] = end ? [] : m, month = heMonth ?? enMonth, unit = heUnit ?? enUnit ?? '', hebrew = /[א-ת]/.test(m[0])
    const lead = body.slice(0, m.index).replace(DAILY, hebrew ? 'כל יום ' : 'every day '), rest = body.slice(m.index + m[0].length), leave = !!leaveRequest(lead + ' ' + rest)
    // "מתחילת החודש עד ה-24 גלים 9-17 תכנון עד סוף החודש": what is no end itself can stand behind one.
    const week = /^(?:שבוע|week)$/i.test(unit), further = write(rest, false), stays = () => write(body.slice(0, m.index)) + m[0] + further
    const last = (from: string): string => {
      const next = shift(from.slice(0, 8) + '28', 4).slice(0, 8)
      if (nth) return monthDay(nth.replace(/\D/g, ''), Number(nth.replace(/\D/g, '')) < Number(from.slice(8)) ? next + '01' : from, true) ?? ''
      if (!end) return anchor(fullYears(full ?? tomorrow, today).replace('.', '/'), today) ?? ''
      const first = (month && anchor(`1 ${month}`, from)) || from
      return week ? shift(from, 6 - dow(from)) : /^(?:שנה|year)$/i.test(unit) ? from.slice(0, 4) + '-12-31' : shift(shift(first.slice(0, 8) + '28', 4).slice(0, 8) + '01', -1)
    }
    const range = (from: string) => (hebrew ? `מ-${written(from)} עד ${written(last(from))}` : `from ${written(from)} to ${written(last(from))}`)
    // Which week a run that began in an earlier one ends in is not said.
    const begins = (day: string | null | undefined): day is string => !!day && !(week && day < shift(today, -dow(today))) && !!last(day)
    // "ללא ה-15 עד ה-17" is the end of what is left out.
    if (leavesOut(body, today)(m.index)) return stays()
    // The first day, marked and anywhere: "מ-20.12 9-17 עד סוף החודש", "בין ה-20 לסוף החודש". Beside a day of its own it is a word of the work.
    const since = (part: string, behind = false) => {
      const out = leavesOut(part, today)
      for (const { index: at = 0 } of [...part.matchAll(FROM)].reverse()) {
        if (out(at)) continue
        const before = part.slice(0, at), text = slashDays(part.slice(at).replace(BOTH_ENDS, hebrew ? 'מ' : 'from ').replace(BEGIN, (_: string, mark: string, nth?: string, n?: string, name?: string) => {
          // Both ends still ahead: the month that has ended, as for "מה-13 עד ה-24".
          const ended = !!end && !week && !month && !leave && Number(nth ?? n) > Number(today.slice(8)) && !thisMonth(shift(shift(today.slice(0, 8) + '28', 4).slice(0, 8) + '01', -1).slice(8), today)
          const day = name ? shift(today, -((dow(today) - dayNumber(name) + 7) % 7)) : monthDay(nth ?? n ?? '', ended ? shift(today.slice(0, 8) + '01', -1) : today, leave || ended)
          return day ? mark + written(day) : _
        }), today), run = openRange(text, today)
        if (!run?.from || !run.rest.startsWith('\u0000')) continue
        const after = run.rest.slice(1), start = text.slice(0, text.length - after.length)
        // "עד סוף החודש גלים 9-17 המשך מאתמול": behind the end the start needs the hours or the customer in front of it.
        if (behind && !eachNear(before)) return null
        // "מה-13 עד ה-24 … תכנון עד סוף החודש": that run has an end already.
        if (!begins(run.from) || run.to || new RegExp(`^(?:${TILL}|\\s+and\\s+)${ANY_DAY}`, 'iu').test(after) || ownDay(before + ' ' + after)) return null
        // "מ-20.12 עד 24.12", "מה-20 עד ה-24" are read further on, only "מתחילת החודש עד ה-10" is not.
        if (!end && /\d/.test(start)) return null
        // "העברת הדמו מ-20.12 לסוף החודש" moves something, "ייצוא נתונים מתחילת החודש עד סופו" is about that month.
        return (he || en || !end) && !(end && PERIOD_START.test(start)) || except || eachNear(before) ? before + range(run.from) + after : null
      }
      return null
    }
    const marked = since(lead), behind = !marked && near(lead) && !END_OF.test(rest) ? since(rest, true) : null
    if (marked) return marked + further
    // "גלים 9-12 עד סוף החודש, אורנים 13-17 מ-28.12": every customer has a first day of its own.
    if (behind) return namesCustomer(lead, routes) && namesCustomer(rest, routes) ? stays() : lead + behind
    // "until Dec 31 Acme 9-12, Orchid Labs 13-17": hours of every customer.
    const t = parseSmartTime(writeHours(withoutOut(lead + ' ' + rest, today)), today), several = t.warnings.length > 0 && t.warnings.every(w => /one time interval/.test(w))
    // "גלים החודש עד ה-15 9-17": that month up to its 15th. "שבוע שעבר … עד סוף החודש" has its days already.
    const line = perDay(monthRuns(lead + ' ' + rest, today, routes), today), ranged = wholePeriod(line, today, routes), own = ranged === line ? null : scan(withoutOut(ranged, today), today).scopes[0]
    if (ranged !== line) {
      const front = lead.replace(PERIOD, ' '), to = own && !week && front !== lead ? last(own.from) : ''
      return own && to >= own.from && to <= own.to && ((but && /\s$/.test(lead.replace(HOURS, ' ').trimEnd().replace(PERIOD, ' '))) || eachNear(front) || hoursLast(front, today)) ? ranged.replace(written(own.to), written(to)) : stays()
    }
    if (STARTS.test(withoutOut(lead, today)) || PERIOD_BEGINS.test(lead) || (end ? !he && !en : (t.warnings.length > 0 && !several) || !t.from !== !t.to) || !/[\p{L}\p{N}]/u.test(lead + rest)) return stays()
    // "היום עד סוף החודש", "20.12 9-17 עד סוף החודש"
    const parts = words(lead)
    for (const [i, [from]] of parts.entries()) for (const [, to] of parts.slice(i, i + 4)) {
      // "20.12 עד 24.12" is read further on, "20.12 גלים 9-17 עד 24.12" is not.
      const day = end || !/\d/.test(lead.slice(from, to)) || lead.slice(to).trim() ? anchor(lead.slice(from, to).replace(/[,:]+$/, ''), today) : null
      const others = lead.slice(0, from) + ' ' + lead.slice(to)
      if (begins(day) && last(day) >= day && (near(others) || (but && noDay(others)))) return lead.slice(0, from) + range(day) + ' ' + lead.slice(to) + further
    }
    // Behind words of the work it is one of them, unless something repeats. "אפיון גלים 9-17 עד סוף החודש" is behind the hours.
    const repeats = [CADENCE, EVERY_DAY, PER_DAY].some(often => (lead + rest).search(often) >= 0), chosen = /^\d{4}-\d\d-\d\d$/.test(selected) ? selected : today, from = repeats && chosen < today ? today : chosen
    // On the 3rd "עד ה-28" is over, and "עד מחר" or a sentence without hours has to say nothing else ("חצי יום").
    // Hours that are not clear yet, those of two customers or beside "פגישה של שעה", are read or asked about further on.
    const ahead = end || (last(from) > from && (!nth || leave || monthDay(nth.replace(/\D/g, ''), today) === last(from))), timed = !!t.from || t.durationMinutes !== null || t.fullDay || t.warnings.length > 0
    return first && ahead && (repeats || except || eachNear(lead) || hoursLast(lead, today)) && ((timed && !tomorrow) || near(rest)) ? lead + range(from) + further : stays()
  }
  const text = plainText(typed).split('\n').map(line => {
    const { body } = cutNote(line)
    if (!line.startsWith(body) || [END_OF, UNTIL, WHOLE].every(what => body.search(what) < 0) || detectReportIntent(body, today).kind !== 'create' || readFill(body, today)) return line
    // "אפיון כל דצמבר חוץ מה-15": days to leave out, and nothing else that could be a day, mean a run, also behind words of the work.
    // In "planning until the end of the month without Monday demo" they belong to the word behind them.
    const said = withoutOut(monthRuns(body, today, routes), today, '\u0001')
    but = /\u0001\s*(?:$|[^\p{L}\s]|(?:from|at)\s|[מב][-־]?\s?\d)/iu.test(said)
    except = but && noDay(said.replace([WHOLE, END_OF, UNTIL].find(what => said.search(what) >= 0) ?? '', ' ').replace(PERIOD_BEGINS, ' '))
    return write(body) + line.slice(body.length)
  }).join('\n')
  return text === plainText(typed) ? typed : text
}

const SPACED = /(?<![\d/.])\d{1,2}\/\d{1,2}(?=\s+(\d{1,2}\/\d{1,2})(?![\d/]))/g
// "ה-13 ה-15 וה-17"
const SPACED_NTH = /(?<![\p{L}\p{N}-])ב?ה[-־]\s?\d{1,2}(?=\s+ב?ה[-־]\s?\d{1,2}(?![\p{L}\d:./%-]))/gu

// "6.12, 10.12 ו-13.12", "6.12 7.12 8.12", "6/12+7/12": days in a row. With a dot a day also looks like an amount or a version, so every
// one has to be a real day near today, and "3.1" counts only beside hours of its own. They are written with a slash, for the list below.
const DOT_DAY = String.raw`(?:ו?(?:ב[-־]?\s*)?|on\s+)${THE}\d{1,2}[./]\d{1,2}(?:[./]20\d\d)?(?![\d/]|[.:]\d)`
const DOT_ROW = new RegExp(String.raw`(?<![\p{L}\p{N}_:/.-])(?:(?:ב?תאריכים|(?:on\s+)?dates)\s*:?\s*)?(?:${DOT_DAY}|${NEAR}(?=${AND}))(?:(?:${AND}|\s*\+\s*|\s+)${DOT_DAY}|${AND}${NEAR}(?!\p{L}))+(?!\s*(?:%|שע|דק|h(?:ou)?rs?\b|h\b|min)|\s*[-–—]\s*\d|\s+(?:to|till|until|ו?עד)\s)`, 'giu')
const DOTS = new RegExp(String.raw`\d{1,2}[./]\d{1,2}(?:[./]20\d\d)?|${NEAR}`, 'giu')
const PARTS = /(?<![\p{L}\p{N}])(?:[בלמהו]{0,2}(?:שלב|סעי[פף]|פרק|חלק|נספח|ספרינט|גרס|גירס|סבב|טיקט|משימ|שאל|קריא|תקל|באג)\p{L}*|versions?|releases?|sections?|chapters?|parts?|steps?|phases?|sprints?|tickets?|tasks?|items?|bugs?|issues?|python|node|v)[\s:#-]*$/iu
function dottedRow(text: string, today: string, routes: Route[]): string {
  // A correction ("only 6.12, 7.12") is read without routes and finds its days itself.
  return !routes.length ? text : text.replace(DOT_ROW, (all: string, at: number) => {
    const days = (all.match(DOTS) ?? []).map(day => day.replace(/\./g, '/')), dates = days.map(day => anchor(day, today)), lead = text.slice(0, at)
    const first = [...dates].sort()[0], near = !!first && dates.every(d => !!d && d >= shift(today, -60) && d <= shift(today, 60) && d <= shift(first, 31))
    // "python 3.11, 3.12" counts on behind the dot, days do not.
    if (!near || !/\d\.\d|\+/.test(all) || new Set(days.map(day => parseInt(day) || day)).size < 2 || NOT_THESE.test(lead)) return all
    const full = days.every(day => !/^\d+\/\d(?!\d)/.test(day)), t = parseSmartTime(lead + ' ' + text.slice(at + all.length), today)
    const sure = suggestDraft(lead, today, routes).comment !== DEFAULT_WORK_NOTE ? full && !PARTS.test(lead) : full || !!(t.from && t.to) || t.fullDay || !!leaveRequest(text)
    return sure ? days.join(', ') : all
  })
}

// "1-3 לחודש 9-17", "1-5.12", "Dec 1-5", "7-9 ו-13 לחודש": the month says that these numbers are days, so they are written out before anything
// takes them for hours. A dot, a list, and a month that may belong to the work ("1-3 December report") need the hours of the report as well.
const OF_IT = String.raw`\s+(?:[לב]חודש(?:\s+(?:הזה|הבא|שעבר|הקודם))?(?!\s+(?:${HE_MONTHS}))|of\s+(?:the|this|next|last)\s+month)(?!\p{L})`
const NAMED_MONTH = String.raw`\s+(?:(?:[לב]חודש\s+)?[בל]?(?:${HE_MONTHS})(?!\p{L})|(?:of\s+)?(?:${EN_MONTHS})(?![a-z]|\s+\d{1,2}${NTH}?(?![\d:]|\.\d|\s*(?:[-–—]|h(?:ou)?rs?\b|h\b|min))))`
const N = String.raw`${THE}\d{1,2}${NTH}?`, MARKED = String.raw`(?:${THE}\d{1,2}[./]\d{1,2}(?:[./]20\d\d)?|${N}(?:${OF_IT}|${NAMED_MONTH})|(?:${EN_MONTHS})\s+${N})`, ANY_DAY = `(?:${MARKED}|${N})`
const TILL = String.raw`(?:\s*[-–—־]\s*|\s+(?:(?:to|until|till|through|ו?עד)\s+|ל(?=[-־\d]))[-־]?\s*)`, NEXT_DAY = String.raw`${AND}(?:ב[-־]?\s*|on\s+|(?:מ[-־]?\s*|from\s+)(?=${THE}\d|(?:${EN_MONTHS})\s))?`
const MONTH_RUNS = new RegExp(String.raw`(?<![\p{L}\p{N}_:/.-]|\d\s*[-–—]\s*)((?:from|between|on|(?:on\s+)?dates:?)\s+|ב?תאריכים:?\s+|(?:ו?מ|ב|בין)[-־]?\s*)?((?:${ANY_DAY}(?:${TILL}${ANY_DAY})?${NEXT_DAY})*(?:${ANY_DAY}${TILL}${MARKED}|(?:${EN_MONTHS})\s+${N}${TILL}${N}(?:${NEXT_DAY}${N})*|${MARKED}))(?![\p{L}\p{N}_/]|[.:-]\d|\s*[-–—]\s*\d|\s*(?:%|שע(?!ה|תיים)|דק|h(?:ou)?rs?\b|h\b|min))`, 'giu')
const ITS_END = new RegExp(String.raw`(?<![\p{L}\p{N}_:/.-])((?:from|since)\s+|ו?מ[-־]?\s?)?(${MARKED})${TILL}(ה[-־]?\s?|the\s+)?(\d{1,2})(${NTH})?(\s+[לב]חודש|\s+of\s+(?:the|this)\s+month)?(?![\p{L}\p{N}_/]|[.:-]\d|\s*(?:%|שע(?!ה|תיים)|דק|h(?:ou)?rs?\b|h\b|min)|\s+(?:[לב]חודש|of\s|[בל]?(?:${HE_MONTHS})|(?:${EN_MONTHS})))`, 'giu')
const OF_THIS = /[לב]חודש|\smonth/i
// "9-17 Dec 13 - Dec 17": both ends have their month, so the numbers in front of them are the hours.
const HOURS_FIRST = new RegExp(String.raw`(?<![\p{L}\p{N}./:-])(\d{1,2}(?::\d{2})?(?:\s*[-–—]\s*|\s+(?:to|until|till)\s+)\d{1,2}(?::\d{2})?)\s+(?=(?:from\s+)?(?:${EN_MONTHS})\s+\d{1,2}${NTH}?(?:\s*[-–—]\s*|\s+(?:to|until|till|through)\s+)(?:${EN_MONTHS})\s+\d)`, 'giu')
const ITS_MONTH = new RegExp(String.raw`(?<!\d|\d[./:-])(\d{1,2}\s+)[לב]חודש\s+[בל]?(?=(?:${HE_MONTHS})(?!\p{L}))`, 'gu')
// "גלים מה-13 ל-17 9-17", "מה-13 עד ה-17: גלים 9-17": "ה" says that it is a day, so the number behind it is one too, unless the words in front of it move something.
export const MOVED = /(?<!\p{L})(?:[ולה]{0,2}(?:העבר|הזז|הזיז|דחי|דחה|דחו|הקדמ|הקדים|הסט|שינו|שינה|מעבר|החלפ|החליף|עדכו)|mov(?:e|ing)|postpon|reschedul|shift)\p{L}*/iu
const DAY_TO = /(?<![\p{L}\p{N}])(ו?מה[-־]?\s?\d{1,2})\s+(?:(ו?עד\s+)(?=ה?[-־]?\s?\d{1,2}:\s)|ל[-־]?\s?)(?:ה[-־]?\s?)?(\d{1,2})(?![\p{L}\p{N}./-]|:\d|\s*(?:%|שע|דק))(?::(?=\s))?/gu
// "גלים 9-17 בין ה-13.12 ל-17.12, אורנים …", "מ-13.12 ל-17.12": a run, beside the customer or the hours. "העברת הדמו מ-13.12 ל-17.12" is work.
const RUN_TO = /(?<![\p{L}\p{N}])(ו?)(?:מ[-־]?\s?|בין\s+)(?:ה[-־]?\s?)?(\d{1,2}[./]\d{1,2})\s+ל[-־]?\s?(?:ה[-־]?\s?)?(\d{1,2}[./]\d{1,2})(?![\d./]|\s*(?:%|שע|דק))/gu
export function dayToDay(typed: string, today: string, routes: Route[]): string {
  return typed.split('\n').map(line => {
    const { body } = cutNote(line)
    const runs = (text: string) => text.replace(RUN_TO, (all: string, and: string, from: string, to: string, at: number, whole: string) => {
      const lead = whole.slice(0, at).replace(RUN_TO, ' ').split(/[,;]|\s+ו(?=[\p{L}\d])/u).pop() ?? '', near = [lead, whole.slice(0, at).replace(RUN_TO, ' ')].some(p => !p.trim() || onlyName(p, today, routes) || hasTime(p, today) || nameAndHours(p, today, routes))
      return !EXCEPT.test(whole.slice(0, at)) && near ? `${and ? ', ' : ''}מ-${from} עד ${to}` : all
    })
    return !line.startsWith(body) ? line : runs(body.replace(HOURS_FIRST, '$1, ')).replace(DAY_TO, (all: string, from: string, till: string | undefined, to: string, at: number, whole: string) => {
      const lead = withoutOut(whole.slice(0, at), today).split(/[,;]/).pop() ?? '', timed = [whole.slice(at + all.length).split(/[,;]/)[0], whole.slice(at + all.length)].some(rest => { const t = parseSmartTime(`${lead} ${rest}`, today); return (t.from && t.to) || t.durationMinutes != null || t.fullDay || t.warnings.some(w => /one time interval/.test(w)) })
      return !EXCEPT.test(whole.slice(0, at)) && !MOVED.test(lead) && timed ? `${from} ${till ?? 'עד '}ה-${to}` : all
    }) + line.slice(body.length)
  }).join('\n')
}
export function monthRuns(typed: string, today: string, routes: Route[]): string {
  const before = shift(today.slice(0, 8) + '01', -1), coming = shift(today.slice(0, 8) + '28', 4)
  const write = (body: string) => body.replace(MONTH_RUNS, (all: string, mark: string | undefined, list: string, at: number) => {
    const lead = body.slice(0, at), tail = body.slice(at + all.length), leave = !!leaveRequest(lead + ' ' + tail), fill = !!readFill(lead + ' ' + tail, today)
    // "13.12 - 17.12 גלים 9-17, 20.12 - 24.12 אורנים 13-17": behind hours and a comma the first run is not beside the second one.
    // "22.12 9-17 נתוני 1-5.12", "כל יום שלישי 1-31 לחודש": beside another day these are words of the work, or say which days of a run.
    const out = EXCEPT.test(lead), its = leavesOut(body, today), beside = withoutOut(`${/^\d{1,2}\s*[-–—]\s*\d{1,2}\s*[,;]/.test(list) ? '' : lead.split(/[,;]/).pop()} ${tail.split(/[,;]/)[0]}`, today)
    if (PARTS.test(lead) || (NOT_THESE.test(lead) && !out) || (!out && ((its(at) && its(at + all.length - 1)) || DAY_NAME.test(beside) || parseSmartTime(beside, today).date || datedLine(beside, today, routes).line !== beside))) return all
    const read = (day: string) => {
      const n = (/\d{1,2}/.exec(day) ?? [''])[0], of = new RegExp(OF_IT, 'iu').exec(day)?.[0] ?? '', name = new RegExp(`${EN_MONTHS}|${HE_MONTHS}`, 'iu').exec(day)?.[0]
      const its = /הבא|next/iu.test(of) ? coming : /שעבר|הקודם|last/iu.test(of) || !thisMonth(n, today, leave) ? before : today
      return { n, month: /\d[./](\d.*)/.exec(day)?.[1].replace('.', '/') ?? (name ? anchor('1 ' + name, today) ?? '' : of && its).slice(5, 7), dot: /\d\.\d/.test(day), word: !!(name || of), of: !!of, tied: !!of || /\sof\s|\s[בל]/iu.test(day) }
    }
    const signs = [...list.matchAll(new RegExp(NEXT_DAY, 'giu'))], days = list.replace(/(?:the\s+|ה[-־]?\s*)(?=\d)/giu, '').split(new RegExp(NEXT_DAY, 'iu')).map(piece => piece.split(new RegExp(TILL, 'iu')).map(read))
    // "בין 1 ו-3 לחודש"
    if (/^(?:between|בין)/iu.test(mark ?? '') && days.length === 2 && !days[0][1] && !days[1][1]) days.splice(0, 2, [days[0][0], days[1][0]])
    // "החודש … חוץ מ-20-24 לחודש" on 3 January: days of that range, which is known later. With an article they are no hours.
    if (out && days.flat().some(day => day.of) && days.flat().every(day => day.of || !day.month) && !/הבא|שעבר|הקודם|next|last/iu.test(list)) {
      const he = /[א-ת]/.test(list)
      return (/^ו?מ/u.test(mark ?? '') ? mark : '') + days.map(ends => ends.map(day => (he ? 'ה-' + day.n : `the ${day.n}th`)).join(he ? ' עד ' : ' to ')).join(', ') + (he ? ' לחודש' : ' of the month')
    }
    // "from 13/12/2026 to 15/12/2026", "Dec 13 to Dec 24" are clear as they stand, unless something else is about days.
    if (days.length === 1 && days[0].length > 1 && days[0].every(day => day.month && !day.dot && !day.of) && !SOME_DAY.test(withoutOut(lead + ' ' + tail, today))) return all
    for (let i = 0; i < days.length; i++) {
      const used = days.slice(i), start = i ? (signs[i - 1].index ?? 0) + signs[i - 1][0].length : 0, rest = `${lead} ${list.slice(0, start)} ${tail}`, t = parseSmartTime(writeHours(withoutOut(rest, today)), today)
      const timed = leave || fill || (t.from && t.to) || t.durationMinutes !== null || t.fullDay || (t.warnings.length > 0 && t.warnings.every(w => /one time interval/.test(w)))
      const months = used.map((ends, k) => [...ends].reverse().concat(used.slice(k + 1).flat(), used[0]).find(day => day.month))
      const dates = used.map((ends, k) => {
        const own = months[k], to = ends[ends.length - 1], last = own ? anchor(`${to.n}/${to.month || own.month}`, today) : null, turn = Number(ends[0].n) > Number(to.n)
        // "28-3.1" began in the month before.
        return ends.length < 2 ? [last] : [ends[0].month ? anchor(`${ends[0].n}/${ends[0].month}`, today) : last && (!turn || (Number(ends[0].n) > 19 && !own?.of)) ? monthDay(ends[0].n, turn ? shift(last.slice(0, 8) + '01', -1) : last, true) : null, last]
      })
      // "3-5.2" behind words of the work is a number of its own.
      const flat = dates.flat(), short = used.flat().some(day => day.dot && !/^\d\d/.test(day.month)) && suggestDraft(lead, today, routes).comment !== DEFAULT_WORK_NOTE, dots = used.flat().some(day => day.dot), one = used.length === 1 ? months[0] : null
      if (!used.some(ends => ends[1]) || flat.some((d, k) => !d || (k > 0 && d <= flat[k - 1]!)) || dates.some(d => d[1] && apart(d[0]!, d[1]) > 31)) continue
      // "9-12, 20 לחודש 13-17" may be hours and a day.
      if (used.some((ends, k) => ends[1] && !ends.some(day => day.month) && !(months[k]?.word && (Number(ends[0].n) < 7 || /^\s*(?:and|ו|&)/iu.test(signs[i + k]?.[0] ?? ''))))) continue
      if (dots && !leave && (short || flat.some(d => apart(d!, today) > 60))) continue
      // "Dec 7-9 and 2 meetings", "December 9-17"
      if (used.length > 1 && !used[used.length - 1].some(day => day.month) && counts(tail, routes)) continue
      if (!timed && !(one && !dots && (one.tied || (Number(used[0][1].n) < 8 && onlyName(rest, today, routes))))) continue
      // "from 13/12/2026 to 15/12/2026": nothing is left to write out, unless other days beside it have to be told apart.
      if (one && !/^(?:between|בין)/iu.test(mark ?? '') && flat.every(d => all.includes(written(d!))) && !scan(rest, today).scopes.length) return all
      // One run stays a run. In a list every workday is written by itself, so that nobody behind this can drop one.
      const each = ([from, to]: (string | null | undefined)[]) => { const span = to ? run(from!, to) : [from!], work = span.filter(d => dow(d) < 5); return to && work.length ? work : span }
      // "… 9-17 ומ-20/12 עד 24/12 …": the "ו" parts two reports.
      return `${i ? all.slice(0, all.length - list.length + start) : /^ו/.test(mark ?? '') ? ',' : ''} ${one ? flat.map(d => written(d!)).join(' - ') : dates.flatMap(each).map(written).join(', ')} `
    }
    return all
  })
  const text = plainText(typed).split('\n').map(line => {
    const { body } = cutNote(line)
    // "ב-15 לחודש דצמבר" is 15 December, not the 15th of this month.
    return !line.startsWith(body) || detectReportIntent(body, today).kind !== 'create' ? line : write(body.replace(ITS_MONTH, '$1ב')) + line.slice(body.length)
  }).join('\n')
  return text === plainText(typed) ? typed : text
}

/** Days and runs that only a look at the whole line can tell from hours and amounts. */
function dayRuns(typed: string, today: string, routes: Route[]): string {
  const leave = !!leaveRequest(typed), before = Number(shift(today.slice(0, 8) + '01', -1).slice(5, 7)), after = Number(shift(today.slice(0, 8) + '28', 4).slice(5, 7))
  // "מה-13 עד היום" on the 3rd began in the month before.
  const ahead = (n: string, after: string) => TO_NOW.test(after) && !leave && (monthDay(n, today, true) ?? '9') > today
  let text = typed.replace(OTHER_MONTH, (_: string, days: string | undefined, next: string | undefined, nth: string | undefined, coming: string | undefined) =>
    (days ?? nth ?? '').replace(new RegExp(`(?:the\\s+)?(\\d{1,2})(?:${NTH})?`, 'giu'), `$1/${next || coming ? after : before}`))
    // "מ-20.12 עד ה-24": an end without its month has the month of its start, or the one behind it.
    .replace(ITS_END, (all: string, from: string | undefined, start: string, the: string | undefined, n: string, nth: string | undefined, of: string | undefined, at: number, whole: string) => {
      const lead = whole.slice(0, at), day = /\d+/.exec(start)?.[0] ?? '', first = OF_THIS.test(start) ? monthDay(day, Number(n) > Number(day) && !thisMonth(n, today, leave) ? shift(today.slice(0, 8) + '01', -1) : today, leave || (Number(n) > Number(day) && !thisMonth(n, today, leave))) : anchor(start.replace(/the\s+/i, '').replace(/\s+of\s+/i, ' '), today)
      if (!first || EXCEPT.test(lead) || (of && (monthDay(n, today, true) ?? '9') <= today)) return all
      if (!from && !(onlyName(lead, today, routes) || hasTime(lead, today) || nameAndHours(lead, today, routes))) return all
      const last = [first, shift(first.slice(0, 8) + '28', 4)].map(month => monthDay(n, month, true)).find(day => day && day >= first)
      // "מ-20.12 עד 14": an hour, unless the hours stand beside it.
      const t = parseSmartTime(withoutOut(`${lead.split(/[,;]/).pop()} ${whole.slice(at + all.length).split(/[,;]/)[0]}`, today), today)
      return !last || (!the && !nth && !(t.from && t.to && last.slice(0, 7) === first.slice(0, 7))) ? all : /[א-ת]/.test(whole) ? `מ-${written(first)} עד ${written(last)}` : `from ${written(first)} to ${written(last)}`
    })
    // "28 ו-30 לחודש": every day of the list has the month behind the last one.
    .replace(OF_LAST, (all: string, days: string, last: string, at: number, whole: string) => {
      const lead = whole.slice(0, at).replace(/ו?[בה]{1,2}[-־]?\s*$/u, '')
      return thisMonth(last, today, leave) || leavesOut(whole, today)(at) || !(onlyName(lead, today, routes) || hasTime(lead, today) || nameAndHours(lead, today, routes)) ? all : (days + last).replace(/\d+/g, `$&/${before}`)
    })
    .replace(OF_LAST_TH, (all: string, last: string, at: number, whole: string) => (thisMonth(last, today, leave) || leavesOut(whole, today)(at) ? all : all.replace(new RegExp(`(?:the\\s+)?(\\d{1,2})${NTH}`, 'giu'), `$1/${before}`)))
    .replace(OF_MONTH, (all: string, he: string | undefined, en: string | undefined, at: number, whole: string) =>
      ((thisMonth(he ?? en ?? '', today, leave) && !ahead(he ?? en ?? '', whole.slice(at + all.length))) || leavesOut(whole, today)(at) ? all : `${he ?? en}/${before}`))
  text = text.replace(OF_BOTH, (all: string, a: string, nth: string | undefined, b: string, nth2: string | undefined, of: string | undefined, month: string, year = '') =>
    (nth || nth2 || of) && Number(a) < Number(b) ? `from ${a} ${month}${year} to ${b} ${month}${year}` : all)
  text = text.replace(THE_DAYS, (all: string, since: string | undefined, on: string | undefined, b: string, at: number, whole: string) => {
    // "ללא ה-15 עד ה-17": days of the range they are left out of, see leftOut.
    if (EXCEPT.test(whole.slice(0, at)) || leavesOut(whole, today)(at)) return all
    // "מה-28 עד ה-3" on the 5th began in the month before; with both ends still ahead it may be either month.
    const a = since ?? on ?? '', to = monthDay(b, today, leave), turn = Number(a) > Number(b), from = to && monthDay(a, turn ? shift(to.slice(0, 8) + '01', -1) : to, true)
    const own = !from || (turn ? thisMonth(a, today, leave) || !thisMonth(b, today, leave) : thisMonth(b, today, leave))
    return own ? (on ? `מה-${on} עד ה-${b}` : all) + ' לחודש' : `מ-${written(from)} עד ${written(to)}`
  }).replace(MONTH_FIRST, (all: string, month: string, a: string, b: string, at: number, whole: string) => {
    if (Number(a) >= Number(b) || (/\sand\s/i.test(all) && !/^between/i.test(all))) return all
    // "in November 9-17", "November 9-17": with no other hours beside them these may be the hours.
    const lead = whole.slice(0, at), alone = !hasTime(lead, today) && !hasTime(whole.slice(at + all.length), today)
    if (alone && (/(?<![a-z])(?:in|of|all|every|each|whole|entire|during|throughout)\s*$/i.test(lead) || (Number(a) >= 7 && Number(a) <= 10 && Number(b) >= 14 && Number(b) <= 20))) return all
    return `${EXCEPT.test(lead) ? '' : 'from '}${month} ${a} to ${month} ${b}`
  }).replace(BETWEEN, (_: string, a?: string, b?: string, month?: string, c?: string, d?: string, of = '') =>
    a ? `מ-${a} עד ${b}${month}` : of ? `from ${parseInt(c!)}${of.replace(/\s+of\s+/i, ' ')} to ${parseInt(d!)}${of.replace(/\s+of\s+/i, ' ')}` : `from the ${c} to the ${d}`)
  // "13/12 15/12 17/12"
  text = text.replace(SPACED_NTH, '$&,').replace(SPACED, (day: string, next: string) => { const a = anchor(day, today), b = anchor(next, today); return a && b && apart(a, b) < 32 ? day + ',' : day })
  text = text.replace(FIRST_LAST, (all: string, a: string | undefined, b: string | undefined, last: string | undefined, near: string | undefined, at: number) => {
    if (EXCEPT.test(text.slice(0, at)) || leavesOut(text, today)(at)) return all
    // The days to leave out ("ללא ה-15.12", "בלי יום שלישי") are no days of the report.
    const from = anchor(a ?? b ?? '', today), to = anchor(last ?? near ?? '', today), others = withoutOut(text.slice(0, at) + ' ' + text.slice(at + all.length), today), t = parseSmartTime(others, today)
    if (t.date || datedLine(others, today, routes).line !== others) return all
    // "13.12-15.12 גלים 9-12, אורנים 13-17": hours of every customer.
    const several = t.warnings.length > 0 && t.warnings.every(w => /one time interval/.test(w))
    return from && to && from < to && apart(from, to) < 62 && apart(to, today) < 184 && !versionPrefix.test(text.slice(0, at)) && ((t.from && t.to) || t.durationMinutes != null || several)
      ? ` ${written(from)} - ${written(to)} ` : all
  })
  return text.replace(SINGLE, (all: string, since?: string, n?: string, he?: string, en?: string, at = 0) => {
    const number = n ?? he ?? en ?? '', last = ahead(number, text.slice(at + all.length)), own = !last && thisMonth(number, today, leave), day = monthDay(number, last ? shift(today.slice(0, 8) + '01', -1) : today, last || leave)
    const lead = text.slice(0, at).replace(CADENCE, ' '), after = text.slice(at + all.length).replace(CADENCE, ' ')
    if (!day || !(onlyName(lead, today, routes) || hasTime(lead, today) || nameAndHours(lead, today, routes))) return all
    if (!NEXT.test(after) && !hoursFirst(after, today) && !(hasTime(lead, today) && onlyName(after, today, routes))) return all
    return !since ? written(day) : own ? `${all} לחודש` : `מ-${written(day)}`
  })
}

/** Lists of days, days left out and whole periods of one entry, as dates. */
export function numbered(body: string, today: string, routes: Route[]): string {
  const text = leftOut(wholePeriod(perDay(dayRuns(dayByDay(dottedRow(fullYears(body, today), today, routes)), today, routes), today), today, routes), today), found = [...text.matchAll(LIST)]
  if (found.length !== 1) return text
  const [m] = found, lead = text.slice(0, m.index), rest = lead + ' ' + text.slice((m.index ?? 0) + m[0].length)
  const dates = listed(m[0], today, !!leaveRequest(rest))
  if (dates.some(d => !d) || new Set(dates).size < 2 || NOT_THESE.test(lead)) return text
  // "לביא אתמול והיום מרגנית 9-17": every customer has a day of its own.
  const after = text.slice((m.index ?? 0) + m[0].length)
  if (namesCustomer(lead, routes) && namesCustomer(after, routes) && onlyName(lead, today, routes) && nameAndHours(after, today, routes)) return text
  // "version 3, 20 לחודש", "הגרסאות ה-2 וה-3": bare numbers count only right after the customer or the hours, and "ב-2 ו-3 סביבות" counts something.
  const bare = !new RegExp(`${MONTH}|${NTH}|/|\\.|${EN_MONTHS}|${NEAR}`, 'iu').test(m[0])
  // A correction ("רק ב-28 וב-30") is read without routes and finds its days itself.
  if (bare && !routes.length && !/^(?:\D*ה[-־]?\s*\d+)+$/u.test(m[0])) return text
  if (bare && (/(?:[\s,&]|ו[-־]?)\d{1,2}$/u.test(m[0]) || /(?<!\d)\d$/.test(m[0])) && counts(after, routes)) return text
  if ((bare || /^\d{1,2}\s*(?:,|&|\s(?:and|ו))/iu.test(m[0])) && !onlyName(lead, today, routes) && !hasTime(lead, today) && !nameAndHours(lead, today, routes) && !hoursLast(lead, today) && !hoursFirst(after, today)
    // "גלים 9-12, אורנים 13-17 ב-28 וב-30": behind the last customer.
    && !(A_DAY.test(m[0]) && (suggestDraft(lead, today, routes).comment === DEFAULT_WORK_NOTE || nameAndHours(lead.split(/[,;]|\s+(?:and\s|ו(?=\p{L}))/u).pop() ?? '', today, routes)))) return text
  const other = scan(rest, today)
  if (other.scopes.length || other.every || other.filter || parseSmartTime(rest, today).date || detectReportIntent(text, today).kind !== 'create') return text
  return Array.from(new Set(dates as string[])).sort().map(written).join(', ') + ' ' + rest.trim()
}

// "2 סביבות", "3 slides": the number counts what follows.
function counts(after: string, routes: Route[]) {
  const next = /^\s+([\p{L}"״']+)/u.exec(after)?.[1] ?? ''
  return /(?:ים|ות|s)$/iu.test(next) && !namesCustomer(next, routes)
}

// "ה-28 גלים 9-12, ה-30 אורנים 13-17": every entry can have a day of its own without a month: first, beside the customer or last.
const OWN_DAY = new RegExp(String.raw`${L}(?:ו?ב?ה[-־]?\s?|ו?ב[-־]?\s?|(?:on\s+)?the\s+|on\s+)(\d{1,2})${NTH}?(?![\p{L}\p{N}./%-]|:\d|${MONTH}|\s*(?:%|שע|דק|h(?:ou)?rs?\b|min)|${AND}(?:ו?ב?ה?[-־]?\s?|(?:on\s+)?the\s+|on\s+)\d|\s+(?:to|till|until|ו?עד)\s|\s*[-–—]\s*\d)`, 'iu')
const DAY_AHEAD = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:ו?ב?ה[-־]?|ו?ב[-־]?|(?:on\s+)?the|on)\s?\d{1,2}${NTH}?\s*(?:,|&|and|ו)?\s*$`, 'iu')
export function ownDay(entry: string, today: string, routes: Route[]): string {
  const m = OWN_DAY.exec(entry)
  // The second day of "3 שעות ב-13 וב-14" does not stand alone.
  if (!m || DAY_AHEAD.test(entry.slice(0, m.index))) return entry
  const lead = entry.slice(0, m.index), after = entry.slice(m.index + m[0].length).replace(/^\s*:/, ' '), rest = lead + ' ' + after, t = parseSmartTime(rest, today), n = Number(m[1])
  // Without hours only a number that is no hour itself: "ב-31", "חופש ב-13", "ה-13 3 שעות", but not "ב-13 3 שעות".
  const leave = !!leaveRequest(rest), day = monthDay(m[1], today, leave), timed = (t.from && t.to) || (!t.from && !t.to && (n > 24 || (t.durationMinutes === null ? leave : /ה|the|\d(?:st|nd|rd|th)/iu.test(m[0]))))
  if (!day || !timed || t.warnings.length || t.date || scan(rest, today).scopes.length || NOT_THESE.test(lead)) return entry
  // "ב-2 פגישות" counts them, "ב-28 ישיבות צוות" is that day.
  const hebrew = /[א-ת]/.test(m[0]), some = !(n > 12 && hebrew) && counts(after, routes), said = /[\p{L}\p{N}]/u
  return (!said.test(lead) && !some) || (onlyName(lead, today, routes) && (NEXT.test(after) || hoursFirst(after, today)))
    // "גלים תכנון 9-12 ב-13", "Acme 9-12 on the 13th planning", but not "Acme 9-12 on the 2nd release".
    || hoursFirst(after, today) || (hoursLast(lead, today) ? !said.test(after) || (!some && (n > 12 || hebrew)) : !said.test(after) && nameAndHours(lead, today, routes)) ? `${lead}${written(day)} ${after}` : entry
}
