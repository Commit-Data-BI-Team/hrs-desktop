import { namedCustomers, index, labelWords, typedWords } from '../smartNames'
import { anchor, dow, EN_MONTHS, HE_MONTHS, shift } from '../smartPlan'
import { plainText } from '../smartNote'
import type { Route } from '../smartLog'
import type { Query } from './contract'
import { findName, type Known } from './names'

// Everyday questions, read without a language model: how much, what, which days, for whom and when. It answers only when it knows
// every word of the question, so that it never answers another one.
type Span = { from: string; to: string }
/** null: no question. lost: a question with words that only an engine can read. */
export type PlainQuestion = { look: Query } | { lost: string } | null

const p2 = (n: number) => String(n).padStart(2, '0')
const month = (y: number, m: number): Span => { const d = new Date(Date.UTC(y, m - 1, 1)), at = `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}`; return { from: at + '-01', to: `${at}-${p2(new Date(Date.UTC(y, m, 0)).getUTCDate())}` } }
const year = (y: number): Span => ({ from: `${y}-01-01`, to: `${y}-12-31` })
const quarter = (y: number, q: number): Span => ({ from: month(y, q * 3 - 2).from, to: month(y, q * 3).to })
const COUNT: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10, שני: 2, שתי: 2, שלושה: 3, שלוש: 3, שלושת: 3, ארבעה: 4, ארבע: 4, ארבעת: 4, חמישה: 5, חמש: 5, חמשת: 5, שישה: 6, שש: 6, ששת: 6, שבעה: 7, שבעת: 7, עשרה: 10, עשרת: 10 }
const N = `\\d{1,3}|${Object.keys(COUNT).join('|')}`, count = (said: string) => COUNT[said] ?? Number(said)
const EN_DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], HE_DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']
const HE_LIST = HE_MONTHS.split('|'), EN_LIST = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
const monthOf = (name: string) => (HE_LIST.includes(name) ? HE_LIST.indexOf(name) : EN_LIST.indexOf(name.slice(0, 3))) + 1

// A day or a period, and what it is. What stands before it ("מ", "since") is read afterwards.
function points(today: string, ahead = false): [string, (m: string[]) => Span | null][] {
  const [y, m] = today.split('-').map(Number), sunday = shift(today, -dow(today)), one = (d: string | null | undefined): Span | null => (d ? { from: d, to: d } : null)
  const back = (n: number, unit: string): Span => ({ to: today, from: /^(?:d|ימ)/.test(unit) ? shift(today, 1 - n) : /^(?:w|שב)/.test(unit) ? shift(today, 1 - 7 * n) : (() => { const at = month(y, m - n), last = Number(at.to.slice(8)); return shift(`${at.from.slice(0, 8)}${p2(Math.min(last, Number(today.slice(8))))}`, 1) })() })
  // A question is about what was: a day without its year is the last one that has been, or one that comes soon.
  const day = (typed: string) => {
    const long = new RegExp(`^(?:the\\s+)?(?:(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?[בל]?[-־]?(${HE_MONTHS}|${EN_MONTHS})|(${EN_MONTHS})\\s+(\\d{1,2})(?:st|nd|rd|th)?)(?:,?\\s+(20\\d\\d))?$`, 'iu').exec(typed)
    const said = long ? `${long[1] ?? long[4]}/${monthOf(long[2] ?? long[3])}${long[5] ? '/' + long[5] : ''}` : typed, d = anchor(said, today)
    return one(d && !/\d{4}/.test(said) && d > shift(today, 31) ? anchor(`${d.slice(8)}/${d.slice(5, 7)}/${y - 1}`, today) : d)
  }
  const named = (name: string, said: string) => month(said ? Number(said) : ahead ? (monthOf(name) < m ? y + 1 : y) : monthOf(name) > m ? y - 1 : y, monthOf(name))
  const weekday = (n: number, before: boolean) => one(shift(today, ahead && !before ? (n - dow(today) + 7) % 7 : -(((dow(today) - n + 7) % 7) || (before ? 7 : 0))))
  return [
    [`(?:the\\s+)?day\\s+before\\s+yesterday|שלשום`, () => one(shift(today, -2))], ['yesterday|אתמול', () => one(shift(today, -1))], ['today|היום', () => one(today)], ['(?:the\\s+)?day\\s+after\\s+tomorrow|מחרתיים', () => one(shift(today, 2))], ['tomorrow|מחר', () => one(shift(today, 1))],
    [`(?:(${N})|a)\\s+(day|week)s?\\s+ago|לפני\\s+(?:(${N})\\s+ימים|(יומיים|שבוע(?!יים)))`, s => { const n = s[1] ?? s[3], days = s[4] ? (s[4] === 'שבוע' ? 7 : 2) : s[2] === 'week' ? (n ? 0 : 7) : n ? count(n) : 1; return days ? one(shift(today, -days)) : null }],
    [`(?:the\\s+)?(?:last|past|previous)\\s+(${N})\\s+(days|weeks|months)`, s => back(count(s[1]), s[2])], [`(${N})\\s+ה?(ימים|שבועות|חודשים)\\s+ה?אחרונ(?:ים|ות)`, s => back(count(s[1]), s[2])],
    ['ה?(יומיים|שבועיים|חודשיים)\\s+ה?אחרונ(?:ים|ות)', s => back(2, s[1][0] === 'י' ? 'days' : s[1])],
    ['(?:the\\s+)?(?:last|previous)\\s+week|ה?שבוע\\s+(?:שעבר|הקודם|האחרון)', () => ({ from: shift(sunday, -7), to: shift(sunday, -1) })], ['(?:the\\s+)?next\\s+week|ה?שבוע\\s+הבא', () => ({ from: shift(sunday, 7), to: shift(sunday, 13) })], ['(?:this|the(?:\\s+current)?)\\s+week|השבוע(?:\\s+(?:הזה|הנוכחי))?|שבוע\\s+(?:הזה|הנוכחי)', () => ({ from: sunday, to: shift(sunday, 6) })],
    ['(?:the\\s+)?(?:last|previous)\\s+month|ה?חודש\\s+(?:שעבר|הקודם|האחרון)', () => month(y, m - 1)], ['(?:the\\s+)?next\\s+month|ה?חודש\\s+הבא', () => month(y, m + 1)], ['(?:this|the(?:\\s+current)?)\\s+month|החודש(?:\\s+(?:הזה|הנוכחי))?|חודש\\s+(?:הזה|הנוכחי)', () => month(y, m)], ['two\\s+months\\s+ago|לפני\\s+חודשיים', () => month(y, m - 2)],
    ['(?:the\\s+)?(?:last|previous)\\s+quarter|ה?רבעון\\s+(?:שעבר|הקודם|האחרון)', () => quarter(m < 4 ? y - 1 : y, m < 4 ? 4 : Math.ceil(m / 3) - 1)], ['(?:this|the(?:\\s+current)?)\\s+quarter|הרבעון(?:\\s+(?:הזה|הנוכחי))?|רבעון\\s+(?:הזה|הנוכחי)', () => quarter(y, Math.ceil(m / 3))],
    ['(?:q|quarter\\s+|רבעון\\s+)([1-4])(?:\\s+(?:of\\s+|של\\s+)?(20\\d\\d))?', s => quarter(s[2] ? Number(s[2]) : Number(s[1]) * 3 - 2 > m ? y - 1 : y, Number(s[1]))],
    ['(?:the\\s+)?(?:last|previous)\\s+year|ה?שנה\\s+(?:שעברה|הקודמת|האחרונה)', () => year(y - 1)], ['(?:this|the(?:\\s+current)?)\\s+year|השנה(?:\\s+(?:הזאת|הזו|הנוכחית))?|שנה\\s+(?:הזאת|הזו|הנוכחית)', () => year(y)],
    // "13/12", "13 לחודש", "13 בדצמבר", "Dec 13", "the 13th", "2026-12-13"
    [`(20\\d\\d-\\d{1,2}-\\d{1,2}|\\d{1,2}/\\d{1,2}(?:/\\d{4})?|\\d{1,2}\\s+[לב]חודש|(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:${EN_MONTHS})(?:,?\\s+20\\d\\d)?|(?:${EN_MONTHS})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+20\\d\\d)?|\\d{1,2}\\s+[בל]?[-־]?(?:${HE_MONTHS})(?:\\s+20\\d\\d)?|(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th))`, s => day(s[1])],
    [`(?:חודש\\s+)?(?!may\\s+(?:i|we|be)\\b)(${EN_MONTHS}|${HE_MONTHS})(?:\\s+(?:of\\s+)?(20\\d\\d))?`, s => named(s[1], s[2])], ['(\\d{1,2})/(20\\d\\d)', s => (Number(s[1]) >= 1 && Number(s[1]) <= 12 ? month(Number(s[2]), Number(s[1])) : null)],
    ['(?:שנת\\s+|the\\s+year\\s+)?(20\\d\\d)', s => year(Number(s[1]))],
    [`(last\\s+)?(sun|mon|tue|wed|thu|fri|sat)(?:s|nes|rs|ur)?(?:day)?`, s => weekday(EN_DAYS.indexOf(s[2]), !!s[1])],
    [`(?:יום\\s+)(${HE_DAYS.join('|')}|ששי|[א-ו]['׳])(\\s+(?:שעבר|האחרון))?|(שבת)(\\s+(?:שעברה|האחרונה))?`, s => weekday(s[3] ? 6 : s[1] === 'ששי' ? 5 : s[1].length < 3 ? 'אבגדהו'.indexOf(s[1][0]) : HE_DAYS.indexOf(s[1]), !!(s[2] || s[4]))],
    // "ב-13": in a question a bare number behind it is a day.
    ['(?<=(?:^|\\s)[ובמלה]{1,2}[-־])(\\d{1,2})(?=\\s*(?:$|,)|\\s+(?:ו?עד|על|את|עם|אצל|עבור|לעומת|[לבו]\\p{L}))', s => { const own = day(`${s[1]}/${m}/${y}`); return own && own.from > today && !ahead ? day(`${s[1]}/${m === 1 ? 12 : m - 1}/${m === 1 ? y - 1 : y}`) : own }]
  ]
}
const K = '⟦(\\d+)⟧', LEAD = '(?:(?<![\\p{L}\\p{N}])[ושבלמה]{1,3}[-־]?\\s?)?'

/** The time that a question names. rest: the question without it. */
function when(text: string, today: string, ahead = false): { rest: string; spans: Span[] } | null {
  const found: Span[] = []
  let bad = false, rest = text
  // "1-15/12", "מה-1 עד ה-15 בנובמבר", "Dec 1-15": the first or the last day borrows the month of the other.
  const to = '\\s*(?:-|–|(?:ו?עד|to|until|till|through)\\s+(?:the\\s+)?(?:ה[-־]?)?)\\s*', named = `\\s+(?:of\\s+)?[בל]?(?:${HE_MONTHS}|${EN_MONTHS}|חודש)(?:\\s+20\\d\\d)?`
  rest = rest.replace(new RegExp(`(?<![\\d/.:])(\\d{1,2})(?:st|nd|rd|th)?${to}(\\d{1,2})(?:st|nd|rd|th)?(/\\d{1,2}(?:/\\d{4})?|${named})(?![\\p{L}\\p{N}/])`, 'giu'), (_, a: string, b: string, tail: string) => `${a}${tail} עד ${b}${tail}`)
    .replace(new RegExp(`(?<!\\p{L})(בין|between)\\s+(?:the\\s+|ה[-־]?\\s?)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:and\\s+(?:the\\s+)?|ו?ל?ה?[-־]?\\s?)(\\d{1,2})(?:st|nd|rd|th)?(/\\d{1,2}(?:/\\d{4})?|${named})(?![\\p{L}\\p{N}/])`, 'giu'), (_, _between: string, a: string, b: string, tail: string) => `${a}${tail} עד ${b}${tail}`)
    .replace(new RegExp(`(?<!\\p{L})(${EN_MONTHS})\\s+(\\d{1,2})(?:st|nd|rd|th)?${to}(\\d{1,2})(?:st|nd|rd|th)?(?![\\p{L}\\p{N}/:])`, 'giu'), (_, name: string, a: string, b: string) => `${name} ${a} עד ${name} ${b}`)
  for (const [src, read] of points(today, ahead)) rest = rest.replace(new RegExp(`(?<![\\p{L}\\p{N}⟦/.])((?:[ושבלמה]{1,3}[-־]?\\s?)?)(?:${src})(?![\\p{L}\\p{N}⟧]|[/.:]\\d)`, 'giu'), (all: string, lead: string, ...got: unknown[]) => {
    const groups = got.slice(0, got.findIndex(x => typeof x === 'number')) as string[], span = read([all, ...groups])
    if (!span) bad = true
    return span ? `${lead}⟦${found.push(span) - 1}⟧` : all
  })
  // "every Sunday" is not the last one.
  if (bad || [...rest.matchAll(new RegExp(`(?<!\\p{L})(?:כל|every|each)\\s+(?:יום\\s+)?${K}`, 'giu'))].some(([, n]) => found[Number(n)].from === found[Number(n)].to)) return null
  const spans: Span[] = [], take = (re: string, make: (a: Span, b: Span) => Span | null) => { rest = rest.replace(new RegExp(re, 'giu'), (all, a: string, b: string) => { const span = make(found[Number(a)], found[Number(b)]); if (!span || span.from > span.to) { bad = true; return all } spans.push(span); return ' ' }) }
  take(`(?:(?:ש?בין|between|from|since|(?:החל\\s+)?ו?מ(?:אז\\s+)?(?:תחילת\\s+)?ה?)[-־]?\\s*)?[בה]?[-־]?${K}\\s*,?\\s*(?:ו?עד(?:\\s+ל?ה?[-־]?|\\s*)|to|until|till|through|up\\s+to|[-–])\\s*(?:ה[-־]?)?${K}`, (a, b) => ({ from: a.from, to: b.to }))
  take(`(?:ש?בין|between)\\s+ה?[-־]?${K}\\s+(?:and\\s+|ו?ל?ו?ה?[-־]?)${K}`, (a, b) => ({ from: a.from, to: b.to }))
  take(`(?:from\\s+|מ(?:אז\\s+)?ה?[-־]?)${K}\\s+ל?ה?[-־]?${K}`, (a, b) => ({ from: a.from, to: b.to }))
  take(`(?<=(?:reports|entries|meetings|hours|דיווחים|פגישות|שעות)\\s+)(?:from\\s+|מה?[-־]?)${K}`, a => (a.from === a.to ? { from: a.from, to: today } : a))
  take(`(?:(?:since|from|starting)\\s+(?:(?:the\\s+)?(?:beginning|start)\\s+of\\s+)?|(?:החל\\s+)?ו?מ(?:אז\\s+)?(?:תחילת\\s+)?ה?[-־]?|(?:the\\s+)?(?:beginning|start)\\s+of\\s+)${K}(?:\\s+(?:onwards?|on|והלאה|ואילך))?`, a => ({ from: a.from, to: today }))
  take(`(?:until|till|by|through|עד)\\s+(?:the\\s+)?(?:end\\s+of\\s+|ל?סוף\\s+)(?:the\\s+|ה[-־]?)?${K}`, a => (a.to >= today ? a : null))
  // "until yesterday" without a beginning says nothing, and "in November and in December" is one stretch of time only when nothing lies between.
  if (new RegExp(`(?:until|till|up\\s+to|by|עד)\\s+ל?ה?[-־]?${K}`, 'iu').test(rest)) return null
  // "on Thursday last week"
  const week = ({ from, to }: Span) => !dow(from) && shift(from, 6) === to, inWeek = (day: Span, whole: Span) => { const d = shift(whole.from, dow(day.from)); return { from: d, to: d } }
  take(`${LEAD}${K}\\s*(?:,|and\\s|&|of\\s|in\\s|\\s)\\s*(?:ו?[בל]?ה?[-־]?)${K}`, (a, b) => (a.from === a.to && week(b) ? inWeek(a, b) : b.from === b.to && week(a) ? inWeek(b, a) : shift(a.to, 1) === b.from ? { from: a.from, to: b.to } : shift(b.to, 1) === a.from ? { from: b.from, to: a.to } : null))
  take(`(?:(?<!כל\\s+)ב?(?:יום|תאריך|ימים)\\s+)?${LEAD}${K}`, a => a)
  return bad ? null : { rest, spans }
}

// Words that only carry the question. A word that changes it ("not", "except", "on average", "left") is never one of them.
const QUIET = new Set(labelWords(`how many much long hours hour hrs time days day did do does done have has had am i my me everything work worked working works report reported reporting reports log logged logs spend spent put on for with in at to of the a an total totals altogether overall sum all so far now already until please show tell give want what which when is are there been that customer customers client clients project projects task tasks and or by it s entries entry any were went go goes going into took take takes being anything something
  כמה שעות שעה זמן ימים יום מה מתי האם איזה אילו איזו אלו עבדתי דיווחתי דיווח דיווחים עשיתי רשמתי מילאתי השקעתי נתתי הייתי היו היה היתה הייתה לי שלי אני את על עם של עבור בשביל אצל סך הכל הכול בסך סהכ ביחד יחד עבודה לקוח לקוחות פרויקט פרויקטים פרוייקט משימה משימות כבר עד עכשיו כה הלך הלכו הולך לקח לקחו משהו עובד עובדת מדווח מדווחת בדיוק בבקשה אפשר לדעת לראות רוצה תגיד תגידי תראה תראי הראה הראי תציג תציגי הצג סכם תסכם תסכמי סיכום או גם כל זה אז בו שבו שבהם בהם`))
const quiet = (w: string) => QUIET.has(w) || [1, 2].some(n => w.length - n > 2 && /^[ובלמהשכ]+$/.test(w.slice(0, n)) && QUIET.has(w.slice(n)))

const ASKS = /^(?:אז\s+|ו?תגידי?\s+(?:לי\s+)?|אפשר\s+לדעת\s+|please\s+|so\s+|and\s+)?(?:ו?(?:כמה|מתי|האם|אילו|איזה|איזו|אלו|[בעל]{0,2}(?:אילו|איזה|איזו)|על\s+(?:מה|מי|אילו|איזה)|מה\s+(?:דיווחתי|עשיתי|עבדתי|רשמתי|היה|היו|חסר|יש|לא|ה?סך))|ל?מי|מה\s+הפגישות|how\s+(?:many|much|long|do\s+i)|whats?|which|when|whom?|on\s+which|did\s+i|have\s+i|am\s+i|do\s+i)(?![\p{L}\p{N}])/iu
/** Hours of the clock, or how long it took. */
const WORKED = /(?<![\d/.:])\d{1,2}(?::\d\d)?\s*(?:[-–]|to|until|עד)\s*\d{1,2}(?::\d\d)?(?![\d/.:])|(?<![\d/.:])\d+(?:\.\d+)?\s*(?:h|hrs?|hours?|שעות)(?!\p{L})|half\s+a\s+day|חצי\s+יום|שעתיים/iu
/** It names hours, as a report does. */
export const tellsHours = (text: string) => WORKED.test(text)
/** Meetings one has and hours one needs are still to come. */
const AHEAD = /(?<!\p{L})(?:do\s+i\s+have|do\s+i\s+(?:still\s+)?need|should\s+i)(?!\p{L}).*(?:meetings?|work|report)|meetings?\s+do\s+i\s+have|פגיש(?:ה|ות)\s+יש\s+לי|יש\s+לי\s+פגיש(?:ה|ות)|(?<!\p{L})(?:אני\s+)?(?:צריך|צריכה|חייב|חייבת|אמור|אמורה|תקן)(?!\p{L})/iu
/** "Summary of a meeting with Acme, an hour" is a report. */
const ONE_HOUR = /(?<!\p{L})(?:שעה|an\s+hour)(?!\p{L})/iu
const TELL = /^(?:please\s+|בבקשה\s+)?(?:show|list|sum(?:\s+up)?|summari[sz]e|compare|break\s+down|give\s+me|total|missing\s+(?:days|hours)|hours\s+(?:this|last|by|per)|הרא[הי]|תרא[הי]|הצג|תציגי?|סכם|תסכמי?|(?:בואי?\s+)?(?:[תל]?ה|[תנ])שוו[הית]?|[תל]?פלחי?|פילוח|סיכום|פירוט|סך\s+ה\p{L}*|סה["״]?כ|ימים\s+(?:חסרים|ריקים)|שעות\s+(?:החודש|השבוע|השנה|חסרות|נוספות|לפי|בחודש|בשבוע))(?![\p{L}\p{N}])/iu
const BY: [Query['by'], string, string][] = [['customer', 'customers?|clients?', 'לקוח(?:ות)?'], ['project', 'projects?', 'פרוי{1,2}קט(?:ים)?'], ['task', 'tasks?', 'משימ(?:ה|ות)'], ['week', 'weeks?|weekly', 'שבוע(?:ות)?'], ['month', 'months?|monthly', 'חודש(?:ים)?'], ['weekday', 'weekdays?', 'יום\\s+בשבוע'], ['day', 'days?|daily', 'י(?:ום|מים)']]
const L = '(?<![\\p{L}\\p{N}])', R = '(?![\\p{L}\\p{N}])'

// Whom the words mean that are left when all others are read: the same name in the other letters, or with a slip.
const FIELDS = [['customers', 'customerName'], ['projects', 'projectName'], ['tasks', 'name']] as const
// These change what is asked. They sound like a name now and then.
const NO_NAME = /^(?:\p{L}{1,2}|not|without|except|but|average|mean|median|usual(?:ly)?|normal(?:ly)?|other|another|than|what|may|might|can|could|should|would|will|shall|must|any|some|enough|home|office|ב?ממוצע|בערך|רגיל|בלי|ללא|חוץ|למעט|מלבד|אבל|אחר(?:ת|ים|ות)?|כמעט|רק|חופש(?:ה|י|ות)?|מחלה|מילואים|sick|vacation|holidays?)$/u
function heard(words: string[], routes: Route[]) {
  // Three letters sound like too many names.
  if (words.length > 5 || words.join('').length < 4 || words.some(word => NO_NAME.test(word))) return null
  return FIELDS.find(([, key]) => {
    const known = [...new Map(routes.map((route): [string, Known] => {
      const { customerName, projectName } = route, name = route[key], beside = key === 'customerName' ? [] : key === 'projectName' ? [customerName] : [customerName, projectName]
      return [`${name}|${beside}`, { key: name, label: name, ways: [name], beside }]
    })).values()].filter(one => one.label)
    return findName(words.join(' '), known, key === 'customerName' ? routes : undefined).hits.length > 0
  })?.[0] ?? null
}

export function plainQuestion(typed: string, today: string, routes: Route[]): PlainQuestion {
  const raw = plainText(typed).replace(/\s+/g, ' ').trim(), asks = ASKS.test(raw) || /\?$/.test(raw)
  if (!raw || raw.length > 300 || (!asks && !TELL.test(raw)) || (!ASKS.test(raw) && ONE_HOUR.test(raw))) return null
  // How many working days there are, what a customer has and what day it is: nobody asked what was logged.
  if (asks && /(?<!\p{L})(?:working\s+days?|what\s+day\s+(?:is|was)|does\s+.+\s+have)(?!\p{L})/iu.test(raw)) return { lost: raw }
  // "Acme 9-12 slides?" is a report that somebody is not sure of.
  const report = !ASKS.test(raw) && WORKED.test(raw), lost = (words: string): PlainQuestion => (asks && !report ? { lost: words.trim() } : null)
  const query: Query = { about: 'reports', from: '', to: '', versusFrom: '', versusTo: '', customers: [], projects: [], tasks: [], people: [], words: '', by: '', only: '', list: false }
  let text = raw.toLowerCase().replace(/[?!.]+$/, '').replace(/(?<=[א-ת])["״”](?=[א-ת](?![א-ת]))/g, '').replace(/(?<![\d.,/:])(\d{1,2})\.(\d{1,2})(?:\.((?:20)?\d\d))?(?![\d.]|\s*(?:שע|h))/g, (_, d, m, y) => `${d}/${m}${y ? '/' + (y.length < 3 ? '20' + y : y) : ''}`)
    .replace(/(?<![\d/])(\d{1,2}\/\d{1,2})\/(\d\d)(?!\d)/g, '$1/20$2')
  // Words of a comment stand in quotation marks, unless they are a name.
  const said = /(?<![\p{L}\p{N}])["“”״]([^"“”״]{2,60})["“”״](?![\p{L}\p{N}])/u.exec(text)
  if (said && !namedCustomers(index(typedWords(said[1])), routes, 0).names.size) { query.words = raw.slice(raw.toLowerCase().indexOf(said[1])).slice(0, said[1].length); text = text.replace(said[0], ' ') } else text = text.replace(/["“”״]/g, ' ')

  // "May Technologies" is a customer and not a month.
  const held: string[] = []
  for (const name of [...new Set(routes.flatMap(r => [r.customerName, r.alias, ...(r.learnedAliases ?? []), r.projectName, r.name]))].filter(name => name && when(name.toLowerCase(), today)?.spans.length !== 0).sort((a, b) => b.length - a.length)) {
    const at = text.indexOf(name.toLowerCase())
    if (at >= 0 && !/[\p{L}\p{N}]/u.test(text[at + name.length] ?? '') && !/(?:^|[^\p{L}])(?!(?:[ושבלמה]{0,3}[-־]?)$)[\p{L}\p{N}]+[-־]?$/u.test(text.slice(0, at))) text = `${text.slice(0, at)}⟪${'x'.repeat(held.push(name.toLowerCase()))}⟫${text.slice(at + name.length)}`
  }
  // "compare November and December": the later time is asked for, and the earlier one stands beside it.
  text = text.replace(/^((?:please\s+|בבקשה\s+)?)(?:break\s+down|[תל]?פלחי?|פילוח(?:\s+של)?)\s+/iu, '$1')
  const both = /^(?:please\s+|בבקשה\s+|אפשר\s+)?(?:compare|(?:בואי?\s+)?(?:[תל]?ה|[תנ])שוו[הית]?)\s+(?:(?:בין|את|between)\s+)?(.+)$/iu.exec(text)?.[1] ?? ''
  const pair = [...both.matchAll(/\s+(?:(?:with|to|and|vs\.?|against|עם|לעומת)\s+|(?=[לו]))/giu)].map(({ index: at, 0: gap }) => [both.slice(0, at), both.slice(at + gap.length)])
    .map(sides => sides.map(side => when(side, today))).find(sides => sides.every(side => side?.spans.length === 1))?.sort((a, b) => b!.spans[0].from.localeCompare(a!.spans[0].from))
  if (both && !pair) text = both // "compare Dodo and Dalit"
  const parts = text.replace(/day\s+of\s+the\s+week/giu, 'weekday').split(new RegExp(`${L}(?:ב?השוואה\\s+ל|לעומת|ביחס\\s+ל|מול(?=\\s+[ב-ת]?ה?(?:חודש|שבוע|שנה|רבעון|${HE_MONTHS}))|compared\\s+(?:to|with)|vs\\.?|versus|against)\\s*[-־]?`, 'iu'))
  if (parts.length > 2 && !pair) return lost(raw)
  const ahead = AHEAD.test(raw) && !/(?<!\p{L})(?:הייתי|היו|היה|did|had|was|were)(?!\p{L})/iu.test(raw)
  const [time, other] = pair ?? [when(parts[0], today, ahead), parts[1] === undefined ? null : when(parts[1], today)]
  if (!time || time.spans.length > 1 || (!pair && parts[1] !== undefined && other?.spans.length !== 1)) return lost(raw)
  const span = time.spans[0] ?? month(Number(today.slice(0, 4)), Number(today.slice(5, 7)))
  Object.assign(query, span, other ? { versusFrom: other.spans[0].from, versusTo: other.spans[0].to } : {})
  text = `${time.rest} ${other?.rest ?? ''}`.replace(/⟪(x+)⟫/g, (_, x: string) => held[x.length - 1])
  const has = (src: string) => { const re = new RegExp(`${L}(?:${src})${R}`, 'giu'), was = text; text = text.replace(re, ' '); return was !== text }

  // Which days, and what is missing in them.
  const left = has('(?:is|are|do\\s+i\\s+have|have\\s+i|has|have)?\\s*(?:left|remaining)|remains?|ש?נשאר(?:ה|ו)?|ש?נותר(?:ה|ו)?')
  const caps = has('(?:(?:מה|[הבלמ])[-־]?)?(?:מכסה|מכסת|מכסות|תקציב(?:ים)?)(?:\\s+ה?שעות)?|(?:hours?\\s+)?(?:caps?|quotas?|budgets?)') || (!/תקן|מעל|יותר/u.test(raw) && has('ב?ה?יעד(?:ים)?|goals?'))
  const coming = has('(?:my\\s+|the\\s+)?next\\s+meetings?|ה?פגיש(?:ה|ות)\\s+ה?(?:באה|באות|קרובה|קרובות)(?:\\s+שלי)?'), met = has('(?:עם\\s+מי\\s+)?נפגשתי|(?:whom?\\s+)?(?:did\\s+i\\s+meet|have\\s+i\\s+met)(?:\\s+with)?')
  if (coming) { if (time.spans.length || other) return lost(raw); Object.assign(query, { from: today, to: shift(today, 7) }) }
  const meetings = coming || met || has('meetings?|calls?\\s+in\\s+(?:my|the)\\s+calendar|ה?ב?פגיש(?:ה|ות)'), days = new RegExp(`${L}(?:days?|ימים|יום)${R}`, 'iu').test(text)
  const none = has('(?:have\\s+)?(?:not|never)\\s+(?:yet\\s+)?(?:been\\s+)?(?:reported|logged)|(?:did\\s?n[o\'’]?t|haven[\'’]?t|did\\s+not|have\\s+not)\\s+(?:yet\\s+)?(?:report(?:ed)?|log(?:ged)?|fill(?:ed)?(?:\\s+in)?)|(?:did|have)\\s+i\\s+not\\s+(?:yet\\s+)?(?:report|log)(?:ed|ged)?|unreported|empty|ש?(?:עוד\\s+)?לא\\s+(?:דיווחתי|דיווחה?|דיווחו|דווחו|רשמתי|רשמו?|מילאתי|מילאו?|מולאו)|ריקים')
  const gaps = has('missing|miss(?:ed)?|(?:too\\s+)?short|ש?חסר(?:ים|ות|ה|ו)?|ה?חסר(?:ים|ות)')
  const over = has('overtime|too\\s+(?:many|much)|(?:more|longer)\\s+than\\s+(?:the\\s+)?(?:target|norm|usual)|(?:ב?שעות\\s+)?נוספות|יותר\\s+מ?ד[יא]י?|מעל\\s+(?:ה?תקן|ה?יעד)')
  const due = has('(?:עוד\\s+)?(?:ש?אני\\s+)?(?:צריך|צריכה|אמור|אמורה|חייב|חייבת)(?:\\s+עוד)?(?:\\s+(?:לעבוד|לדווח|להשלים))?|ה?תקן|(?:do|should)\\s+i\\s+(?:still\\s+)?(?:need|have)\\s+to\\s+(?:work|report)|(?:should\\s+i|to)\\s+work|מה\\s+ה?מצב(?:\\s+שלי)?|how\\s+am\\s+i\\s+doing')
  const everybody = has('(?:(?:של\\s+)?[הבל])?צוות(?:\\s+שלי)?|כולם|(?:כל\\s+)?העובדים|(?:my|the|our|whole)\\s+team|team|every(?:body|one)'), silent = none || gaps || over
  const whom = !silent && has('(?:על|אצל|עבור|עם)\\s?מי|למי(?!\\s+יש)|(?:for|with)\\s+whom?|whom?\\s+did\\s+i\\s+work\\s+(?:for|with)'), who = has('ל?מי|who|any(?:body|one)|מישהו')
  if ([none, gaps, over].filter(Boolean).length > 1) return lost(raw)
  if (caps) {
    if (meetings || none || gaps || over || everybody || other || (who && !left)) return lost(raw)
    Object.assign(query, { about: 'caps', only: has('used\\s+up|exceeded|over|full|ש?נגמר(?:ה|ו)?|ש?התמלא(?:ה|ו)?|ש?חרג(?:ה|ו|נו|תי)?|חריגה|מלא(?:ה|ות|ים)?') ? 'over' : '' }, time.spans.length ? {} : { from: '', to: '' })
    has('(?:was|were|been)?\\s*used|ש?נוצל(?:ה|ו)?|ניצלתי|ניצלנו|עומד(?:ת|ים)?|עמדתי|הגעתי|on\\s+track|reach(?:ed)?')
  } else if (everybody || who) {
    if (meetings || due || left || whom || !(silent || everybody || /עבד|דיווח|דווח|רשם|השקיע|שעות|work|report|hours|log/iu.test(raw))) return lost(raw)
    Object.assign(query, { about: 'team', list: query.from === query.to && !silent && /^(?:מה|what)/iu.test(raw), only: over ? 'over' : none ? 'missing' : gaps ? 'gaps' : '' })
    has('ש?(?:עבד|דיווח|רשם|השקיע)(?:ה|ו)?|עש(?:ה|תה|ו)|יש|עובד(?:ת|ים|ות)|מדווח(?:ת|ים|ות)|worked|reported')
  } else if (meetings) { query.about = 'meetings'; query.list = !met && !/^(?:כמה|how\s+(?:many|much|long))/iu.test(raw); if (met) { has('פעמים|times'); if (!/^(?:כמה|how)/iu.test(raw)) query.by = 'person' } if (none || gaps) query.only = 'toReport'; if (over || due || left) return lost(raw) } else if (none || gaps || over) {
    if (due || left) return lost(raw)
    Object.assign(query, { about: 'days', list: true, only: over ? 'over' : none ? 'missing' : 'gaps' })
    if (query.to > today) query.to = today
  } else if (due) { if (other) return lost(raw); query.about = 'days' }

  // "Which day of the week" holds a week, but asks for none.
  if (has('(?:(?:[בל]|על\\s)?(?:איזה|אילו|אלו)|לפי)\\s+י(?:ום|מי)\\s+ב?ה?שבוע|(?:on\\s+)?(?:which|what|by|per)\\s+weekdays?')) query.by = 'weekday'
  if (has('(?:day|week|month)\\s+by\\s+(?=day|week|month)')) text = ` by ${text}`.replace(/\s+/g, ' ')
  for (const [by, en, he] of BY) if (has(`(?:by|per|for\\s+each|for\\s+every|each|every|a)\\s+(?:${en})|ל?פי\\s+(?:כל\\s+)?ה?(?:${he})|[לב]?כל\\s+(?:${he})|פר\\s+(?:${he})|בחלוקה\\s+(?:לפי\\s+|ל)(?:${he})|ב(?:${he})(?=\\s|$)`) && !query.by) query.by = by
  const most = /(?<!\p{L})(?:most|הכי\s+הרבה)(?!\p{L})/iu.test(text)
  for (const [by, en, he] of BY) if (!query.by && (by !== 'day' || most) && has(`(?:on\\s+|for\\s+)?(?:which|what|how\\s+many)\\s+(?:${en})|(?:על\\s+|ל|ב)?(?:אילו|איזה|איזו|אלו|כמה)\\s+(?:${he})`)) query.by = by
  if (whom && !query.by) query.by = 'customer'
  // "How many hours each month?" is not about the one that is open.
  if (query.by === 'month' && !time.spans.length && query.about !== 'caps') Object.assign(query, year(Number(today.slice(0, 4))))
  if (query.about === 'team' && !query.by && !query.list) query.by = 'person'
  if (due && !query.by && query.from < query.to) query.by = shift(query.from, 6) >= query.to ? 'week' : 'month'
  has('יש\\s+לי')
  const each = has('each|apiece|כל\\s+אח[דת]'), more = has('ה?כי\\s+יותר|יותר|more')
  const sum = /^(?:please\s+|בבקשה\s+)?(?:sum|סכם|תסכם|סיכום|תסכמי)/iu.test(raw), what = has('what\\s+did\\s+i\\s+(?:work\\s+on|do|report|log)|what\\s+have\\s+i\\s+(?:worked\\s+on|done|reported|logged)|what\\s+(?:is|was)\\s+(?:already\\s+)?(?:reported|logged)|(?:על\\s+)?מה\\s+(?:כבר\\s+)?(?:מדווח|דווח|רשום|עשיתי|דיווחתי|עבדתי|רשמתי)|מה\\s+היה|מה\\s+היו')
  if ((query.by || what) && has('the\\s+most|most|הכי\\s+הרבה') && !query.by) query.by = 'customer'
  if (has('details?|detailed|פירוט|מפורט|ה?דיווחים|(?:the\\s+|my\\s+)?(?:reports|entries)|list') && query.about === 'reports' && !query.by) query.list = true
  if (query.about === 'reports' && !query.by && !query.list) {
    const single = shift(query.from, 6) >= query.to
    if (sum) query.by = 'customer'
    else if (what || /^(?:please\s+)?(?:show|list|תרא|הרא|הצג|תציג)/iu.test(raw) || /^(?:מתי|האם|when|did|have)/iu.test(raw)) { if (single) query.list = true; else query.by = /^(?:מתי|when)/iu.test(raw) ? 'day' : 'customer' } else if (days && !/hours|time|שעות|זמן/iu.test(raw)) query.by = 'day'
  }

  if (left) has('(?:עוד\\s+)?(?:לעבוד|לדווח|להשלים)|(?:for\\s+me\\s+)?to\\s+(?:work|report|do)')

  // Names: customers first, then whole projects and tasks, the longest first. A word belongs to one of them.
  const t = index(typedWords(text)), used = new Set<number>()
  if (t.list.length) {
    const who = namedCustomers(t, routes, t.list.length)
    query.customers = [...who.names]
    if (who.names.size && !who.spots.length) return lost(raw)
    for (const spot of who.spots) for (const i of spot.at) used.add(i)
    // One word that several customers share names none of them.
    if (who.names.size > 1 && who.spots.some((a, i) => who.spots.some((b, j) => j > i && a.who !== b.who && a.at.some(x => b.at.includes(x))))) return lost(raw)
    for (const [field, key] of [['projectName', 'projects'], ['name', 'tasks']] as const) for (const name of [...new Set(routes.map(r => r[field]))].sort((a, b) => b.length - a.length)) {
      const words = labelWords(name), at = words.map(w => t.one.get(w)?.find(hit => !used.has(hit.i))?.i ?? -1)
      if (!words.length || at.includes(-1) || new Set(at).size < at.length || words.every(quiet) || at.some((i, k) => k > 0 && i !== at[k - 1] + 1)) continue
      query[key].push(name); at.forEach(i => used.add(i))
    }
  }
  const open = t.list.flatMap((x, i) => (used.has(i) || quiet(x.w) ? [] : [i]))
  if (open.length) {
    const words = open.map(i => text.slice(t.list[i].at, t.list[i].end)), field = asks && open.at(-1)! - open[0] === open.length - 1 && heard(words, routes)
    if (!field) return lost(words[0])
    query[field].push(words.join(' '))
  }
  // What is left of a customer is left of its cap. Without one it is what the month still needs.
  const named = query.customers.length + query.projects.length + query.tasks.length
  if (left && !caps) {
    if (query.about !== 'reports' && query.about !== 'days') return lost(raw)
    if (query.by && query.about === 'reports' || query.list || other) return lost(raw)
    if (named) { if (time.spans.length || due) return lost(raw); return { look: { ...query, about: 'caps', from: '', to: '', by: '', list: false } } }
    Object.assign(query, { about: 'days', by: shift(query.from, 6) >= query.to ? 'week' : 'month' })
  }
  if ((each || more || (both && !pair)) && !(query.by || named > 1)) return lost(raw)
  if (query.about === 'reports' && !query.by && !query.list && query.customers.length > 1) query.by = 'customer'
  // A day misses hours whatever the customer.
  if (query.about === 'days' && named) return lost(raw)
  // "What time is it?" asks nothing of the reports.
  if (query.about === 'reports' && !query.by && !query.list && !used.size && !TELL.test(raw) && !/כמה|שעות|דיווח|עבדתי|how\s+(?:many|much|long)|hours|report|work|log|spen[dt]|total/iu.test(raw)) return lost(raw)
  return { look: query }
}
