import { hhmm, mins } from '../smartBatch'
import { plainText } from '../smartNote'
import { EN_MONTHS, HE_MONTHS } from '../smartPlan'
import { CLOSE, fitsIn, OPEN, STEP, type Span } from '../smartSlots'
import { parseClock, SPOKEN_HOUR } from '../smartTime'
import type { VMeeting, VReport } from '../smartV2Types'
import type { Step, StepEdit, StepRow, Table } from './contract'
import { byNumber, type Facts } from './facts'

// The times of a report. An engine likes times such as 17:42-22:42, and nobody works like that. So what the person did not name
// begins on a quarter of an hour and lies between 09:00 and 18:00. Anything else is left open, and the app finds a free time (smartSlots.ts).

export type Times = { from: string; to: string; minutes: number }
/** The times of a report, or only its length. null: neither of them is there. */
export function timesOf({ from, to, minutes }: Pick<StepRow, 'from' | 'to' | 'minutes'>, meeting?: VMeeting): Times | null {
  const end = to === '24:00' ? '23:59' : to
  if (from && end) return mins(from) < mins(end) ? { from, to: end, minutes: mins(end) - mins(from) } : null
  if (from || end) {
    const start = from ? mins(from) : mins(end) - minutes
    return minutes && start >= 0 && start + minutes < 1440 ? { from: hhmm(start), to: hhmm(start + minutes), minutes } : null
  }
  return minutes ? { from: '', to: '', minutes } : meeting ? { from: meeting.from, to: meeting.to, minutes: mins(meeting.to) - mins(meeting.from) } : null
}

const NTH = '(?:st|nd|rd|th)?', THE = String.raw`(?:ה[-־]?\s?|the\s+)?`, TO = String.raw`\s*(?:[-–—,&]|ו?עד|ו[-־]?|to|until|till|and)\s*`, NO_CLOCK = String.raw`(?![\d:]|\s*[ap]\.?m\b)`
const UNIT = String.raw`(?:h(?:ou)?rs?|h|min(?:ute)?s?|(?:full\s+|whole\s+)?days?|weeks?|שעות|שע['׳]?|ש['׳]|דקות|דק['׳]?|ימים|שבועות|%|percent|אחוז\p{L}*)(?!\p{L})`
const DATES = String.raw`\d{4}-\d\d-\d\d|(?<![\d:.])\d{1,2}[./](?:0?[1-9]|1[0-2])(?:[./](?:20)?\d\d)?(?![\d:])`
const DAY = String.raw`${THE}\d{1,2}${NTH}`, MONTH = String.raw`\s+(?:[לב]חודש|(?:of\s+)?(?:${EN_MONTHS})(?![a-z])|[בל]?(?:${HE_MONTHS})(?!\p{L}))`, AS_FAR = String.raw`\s*(?:[-–—]|ו?עד|to|until|till)\s*`
/**
 * Days have numbers, too: 13.12, 13-17 לחודש, Dec 13 to 17, the 13th, מה-13 עד 17. In "8-17 Dec 23" and "8-17, 23 בדצמבר"
 * only the 23rd is one, and in "13-17 Dec 4.5 hours" 13 and 17 are. "פגישה עם משה 8-9", "יום ה 8-17" and "א-ה 8-17" have none.
 */
const DAYS = [
  DATES,
  String.raw`(?<![\d:.]|\d\s*[-–—]\s*)(?:${DAY}(?:\s*(?:[,&]|ו[-־]?|and)\s*${DAY})*${MONTH}|${DAY}${AS_FAR}${DAY}${MONTH}(?!\s+\d{1,2}${NTH}(?![\d:]|[.,]\d|${AS_FAR}\d|\s*[-־]?\s*${UNIT})))`,
  String.raw`(?<!\p{L})(?:${EN_MONTHS})\s+\d{1,2}${NTH}(?:\s*(?:[-–—]|to|until|till|and)\s*\d{1,2}${NTH}${NO_CLOCK})?${NO_CLOCK}`,
  String.raw`\d{1,2}(?:st|nd|rd|th)(?:${TO}${THE}\d{1,2}${NTH}${NO_CLOCK})?(?![\d:])`,
  String.raw`(?<!\p{L})[ומבלשכ]{0,3}ה(?:[-־]\s?)?\d{1,2}(?![\d:])(?:${TO}(?:ה(?:[-־]\s?)?)?\d{1,2}(?![\d:]))?`
], DAY_NUMBERS = new RegExp(DAYS.join('|'), 'giu')
export const withoutDays = (words: string) => words.replace(DAY_NUMBERS, ' ')
/** And so have lengths and names: 5 שעות, 1:30 h, חמש שעות, ABC-1230, 2026. */
const OTHER_NUMBERS = new RegExp([
  ...DAYS,
  String.raw`(?:\d{1,3}(?:[.,]\d+|:\d\d)?(?:\s+ו(?:חצי|רבע))?|${SPOKEN_HOUR})(?:\s+and\s+a\s+half)?\s*[-־]?\s*(?:more\s+)?${UNIT}`,
  String.raw`(?<!\p{L})[וכ]{0,2}שעה\s+אחת(?!\p{L}|\s+עשרה)`,
  String.raw`\b[a-z][a-z\d]*-\d+(?![\d:.]*\d|\s*(?:[-–—]|to|until|till)\s*\d|\s*[ap]\.?m\b)|(?<![\d.:/])20[12]\d(?![\d:]|\s*[-–—])`
].join('|'), 'giu')
const CLOCK = new RegExp(String.raw`(?<![\d.:/a-z_])([01]?\d|2[0-4])(?:([:.]?)([0-5]\d)(?::[0-5]\d(?!\d))?)?(?:\s+ו(חצי|רבע))?(?![\d%/]|[:.]\d|(?!\s*[ap]\.?m\b)[a-z])|(?<!\p{L})[ומבלכ]{0,2}(${SPOKEN_HOUR})(?!\p{L})`, 'giu')
// Before or behind a number that can only be a time of the day. "Search 7, prices 19" is a length, or anything else.
const FROM = /(?:(?<!\p{L})(?:ו?בין(?:\s+ה?שעות)?|ו?מ(?:ה?שעה)?|ו?אחרי|החל\s+מ)|\b(?:between|from|after|since))\s*[-־]?\s*$/iu
const UNTIL = /(?:(?<!\p{L})ו?(?:עד|לפני)|\b(?:before|until|till|to|by))\s*[-־]?\s*$|\d\s*[-–—]\s*$/iu
const AT = /(?:(?<!\p{L})[ובל]{0,2}(?:שעה|סביב|(?:רבע|עשרה|חמישה|עשרים)\s+ל)|\b(?:at|around|past))\s*[-־]?\s*$/iu, QUARTER = /(?:(?<!\p{L})[ובמלכ]{0,2}רבע\s+ל|\bquarter\s+to)\s*[-־]?\s*$/iu
const RANGE = /^\s*(?:[ap]\.?m\.?\s*)?(?:[-–—]\s*\d|(?:to|until|till|עד)\s+\d)/iu, OCLOCK = /^\s*(?:[ap]\.?m\b|o['’]?clock)/iu
/** Between the two hours of "between 18 and 22", "בין 18 ל-22". */
const PAIR = /^\s*(?:[ap]\.?m\.?\s*)?(?:[-–—]|and|to|until|till|ו?עד|[ול])\s*[-־]?\s*$/iu
/** "Between 2 systems", "מ-3 מקורות", "one of the tables": something is counted. */
const COUNTED = /^\s+(?:[א-ת]{2,}(?:ים|ות)|of|(?:[a-z]+\s+)?[a-z]{2,}s)(?!\p{L})/iu
/** Two times side by side: "8-9", "8h-17h", "08:00 to 17:00", "7-4". */
const SIDE = /(?<![\d:./]|\d\s*[-–—]\s*)(\d{1,2})(?:[:.]([0-5]\d)(?::[0-5]\d)?)?\s*(?:h|[ap]\.?m\.?)?\s*(?:[-–—]|to|until|till|ו?עד|ל[-־]?)\s*(\d{1,2})(?:[:.]([0-5]\d))?(?!\d)/giu, DATE_ONLY = new RegExp(DATES, 'g')

const OFF_WORK = String.raw`(?:אחרי|מחוץ)\s+ל?(?:שעות\s+)?ה?עבודה(?!\p{L})|\b(?:after|outside)\s+(?:of\s+)?(?:(?:working|office)\s+hours|work|hours)\b|\bovertime\b`
// "ישיבת בוקר" and "an earlier release" are names of the work, "בוקר טוב" is a greeting.
const he = (words: string) => String.raw`(?<!\p{L})(?:[ובלהמ]{1,3}|(?<!(?<!משמר|עבוד|כוננו|תורנו|שעו|שע|שב|לקרא|לפנו)ת\s))(?:${words})(?!\p{L}|\s+טוב)`
const en = (words: string) => String.raw`(?<!\b(?:good|an?|the|of)\s)\b(?:${words})\b`
const part = (from: number, to: number, ...words: string[]) => ({ from: from * 60, to: to * 60, words: new RegExp(words.join('|'), 'iu') })
const NIGHT = [he('לילה|לילות|אמש|חצות'), String.raw`(?<!\bgood\s)\b(?:nights?|tonight|overnight|midnight)\b`], LATE = [he('מאוחר(?:ת|ות)?|סוף\\s+ה?יום'), en('later?'), String.raw`\blate\s+shift\b|\bend\s+of\s+(?:the\s+|my\s+)?day\b`, OFF_WORK]
/** The parts of the day, in hours. */
const PARTS = [
  part(5, 13, he('בוקר|בקרים'), String.raw`(?<!\bgood\s)\bmornings?\b`),
  part(0, 11, he('מוקד(?:ם|מת|מות)|תחילת\\s+ה?יום'), en('earl(?:y|ier)'), String.raw`\bdawn\b|\b(?:start|beginning)\s+of\s+(?:the\s+|my\s+)?day\b|(?<!\p{L})(?:לפני\s+ה?עבודה|לפנות\s+ה?בוקר)(?!\p{L})|\bbefore\s+(?:work|hours)\b`),
  part(11, 19, he('צו?הרי?ים|אחה["״]?צ'), String.raw`(?<!\bgood\s)\b(?:noon|midday|afternoons?)\b`),
  part(16, 24, he('ערב|ערבים'), String.raw`(?<!\bgood\s)\bevenings?\b|(?<!\p{L})[ובלמ]{0,2}מוצ(?:אי\s+ה?(?:שבת|חג)|["״'׳”]{0,2}ש)(?!\p{L})`),
  part(18, 24, ...NIGHT), part(0, 8, ...NIGHT), part(15, 24, ...LATE), part(0, 5, ...LATE)
]
/** Other hours every day, and it does not matter which. "Variables" and "various" are words of the work. */
const RANDOM = /(?<!\p{L})[ובל]{0,2}(?:רנדומ|אקראי)\p{L}*|(?:שעות|זמנים)\s+(?:שונות|שונים|מגוונ(?:ות|ים)|משתנ(?:ות|ים)|לא\s+(?:עגול|קבוע)\p{L}*)|(?<!\p{L})[לת]גוון\s+(?:את\s+)?ה?(?:שעות|זמנים)|(?<!\p{L})ש?לא\s+(?:יהיו\s+)?(?:ב?אות(?:ן|ם)\s+ה?)(?:שעות|זמנים)|\bnot\s+(?:all\s+)?(?:at\s+)?the\s+same\s+(?:hours|times?)\b|\bvary\s+the\s+start|\b(?:random|irregular)|\b(?:different|uneven|odd|vary(?:ing)?|varied|variable)\s+(?:\w+\s+)?(?:hours|times)|\b(?:hours|times)\s+(?:that\s+)?vary/iu
export const asksRandom = (words: string) => RANDOM.test(words)
/** Hours of another day, which only the facts or a table have: "like yesterday, an hour less", "the same as on Dec 14", "as usual", "copy 10.12 to today". */
const DATE = String.raw`\d(?![\d.,:]*\s*(?:h(?:ou)?rs?|h|min(?:ute)?s?|שע|דק))`
const HE_DAY = String.raw`(?:[בהלמ]{0,2}(?:יום|שבוע|חודש|ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)|[במ]?(?:${HE_MONTHS})|[במ]?אתמול|שלשום)(?!\p{L})`, EN_DAY = String.raw`(?:[a-z]+day|week|month|${EN_MONTHS})(?![a-z])`
const AS_BEFORE = new RegExp(String.raw`\b(?:like|same\s+(?:\w+\s+)?(?:as|on))\s+(?:(?:on|in|the|last|this)\s+){0,2}(?:${DATE}|${EN_DAY})|\bas\s+(?:yesterday|usual)\b|\busual\s+(?:hours|times)\b|` +
  String.raw`\b(?:copy|duplicate|repeat)\b[^\n]{0,40}?(?:\d{1,2}[./]\d{1,2}(?!\d)|\b${EN_DAY})|(?<!\p{L})(?:ל?ה?עתי?ק|ת?עתיק[יו]?|[תל]?שכפל[יו]?)(?!\p{L})[^\n]{0,40}?(?:\d{1,2}[./]\d{1,2}(?!\d)|(?<!\p{L})${HE_DAY})|` +
  String.raw`(?<!\p{L})[ושב]{0,2}כ(?:מו|פי)\s+(?:ש\p{L}+\s+)?(?:[בה]?[-־]?${DATE}|${HE_DAY}|תמיד(?!\p{L}))|(?<!\p{L})כרגיל(?!\p{L})|שעות\s+ה?רגילות`, 'iu')
/** What was done next, or before. */
const NEXT = /(?<!\bthe\s)\b(?:then|next|after(?:wards?|\s+(?:that|it|this))|before\s+(?:that|it|this)|followed\s+by|continued?)\b|\b(?:breaks?|lunch|pause)\b|(?<!\p{L})[ולבמ]{0,2}ה?הפסק(?:ה|ת|ות)(?!\p{L})|(?<!\p{L})ו?(?:עברתי\s+ל\p{L}+|אז|אחר[-\s]?כך|אח["״'׳”]{0,2}כ|(?:מיד|ישר)\s+אחרי|אחרי(?:ו|ה|הם|הן|\s+(?:כן|ז(?:ה|את)))|לאחר\s+מכן|לפני\s+(?:כן|זה)|המשכתי|בהמשך|משם)(?!\p{L})/iu
/** Another time for the same report. */
const MOVED = /(?<!\p{L})(?:ל?הזיזי?|הזז|ת?זיז[יו]?|ל?דחות|ת?דח[היו]|ל?הקדים|הקד(?:ם|ימי)|ת?קדימ[יו]|תקדים|קודם|תאחר|הפסק(?:ה|ת|ות)|קדימה|אחורה|מאוחר\s+יותר|מוקדם\s+יותר|יותר\s+מאוחר|יותר\s+מוקדם)(?!\p{L})|\b(?:move|shift|push|postpone|delay|forward|ahead|breaks?|pause|earlier|sooner|later)\b/iu

/** The numbers in these words that can be a time of the day, in minutes. sure: they cannot be anything else. exact: surely in this half of the day. */
function clocksIn(words: string) {
  const text = words.replace(OTHER_NUMBERS, ' ')
  let end = 0, open = false
  return [...text.matchAll(CLOCK)].map(({ 0: all, 1: h, 2: mark, 3: m, 4: more, 5: spoken, index }) => {
    const lead = spoken ? all.slice(0, all.length - spoken.length) : '', before = text.slice(Math.max(0, index - 24), index) + lead, after = text.slice(index + all.length, index + all.length + 40)
    const quarter = QUARTER.test(before), half = /^\s*([ap])\.?m\b/i.exec(after)?.[1].toLowerCase()
    const at = (spoken ? parseClock(spoken)! : Number(h) * 60 + Number(m ?? (more ? more === 'חצי' ? 30 : 15 : 0))) - (quarter ? 15 : 0)
    const counted = mark !== ':' && COUNTED.test(after), until = !counted && !quarter && (UNTIL.test(before) || (open && PAIR.test(text.slice(end, index) + lead)))
    open = !counted && !until && (FROM.test(before) || RANGE.test(after))
    end = index + all.length
    // "Three tables" and "error 500" are no hours, "at three" and 5:00 are.
    const plain = spoken ? /[במל]$/.test(lead) || /\s/.test(spoken) : !!mark || !!more
    return { at: half === 'p' && at < 720 ? at + 720 : at, exact: !!half || at >= 780, side: until ? 'to' : open ? 'from' : '', sure: !counted && (plain || quarter || until || open || AT.test(before) || OCLOCK.test(after)) }
  })
}
type Clocks = ReturnType<typeof clocksIn>
type Range = { from: string; to: string }
const inDay = ({ from, to }: Range) => mins(from) >= OPEN && mins(to) <= CLOSE
const even = ({ from }: Range) => mins(from) % STEP === 0
const hits = (time: string, at: number) => (mins(time) - at) % 720 === 0
/** These times lie between the hours that were named. Behind a first hour alone they go beyond the day only when it leaves no room before six. */
function between({ from, to, minutes }: Times, clocks: Clocks) {
  const halves = ({ at, exact }: { at: number; exact: boolean }) => exact ? [at] : [at, at + 720]
  return clocks.some((clock, i) => {
    const end = clock.side === 'from' && clocks[i + 1]?.side === 'to' ? clocks[i + 1] : null
    if (clock.side === 'from') return halves(clock).some(a => mins(from) >= a && (end ? halves(end).some(b => b > a && b <= a + 720 && mins(to) <= b) : a + minutes > CLOSE))
    return clock.side === 'to' && clocks[i - 1]?.side !== 'from' && mins(from) >= OPEN && halves(clock).some(b => mins(to) <= b)
  })
}
/** These times stand in the words just like that. Hours that were named are never lost, even where the numbers could be days as well. */
const sideBySide = ({ from, to }: Range, words: string) => [...words.replace(DATE_ONLY, ' ').matchAll(SIDE)].some(([, h, m = '0', until, late = '0']) => hits(from, Number(h) * 60 + Number(m)) && hits(to, Number(until) * 60 + Number(late)))
/** What the words of the person say about these times. theirs: they named them. near: they said between which hours or in which part of the day. */
function heard(times: Times, words: string, clocks = clocksIn(words)): 'theirs' | 'near' | '' {
  if (sideBySide(times, words)) return 'theirs'
  const sure = clocks.filter(clock => clock.sure), then = PARTS.some(({ from, to, words: named }) => mins(times.from) < to && mins(times.to) > from && named.test(words))
  if (!asksRandom(words)) return sure.length || clocks.some(({ at }) => hits(times.from, at) || hits(times.to, at)) ? 'theirs' : then ? 'near' : ''
  if (sure.some(({ at, side }) => (side !== 'to' && hits(times.from, at)) || (side !== 'from' && hits(times.to, at)))) return 'theirs'
  return then || (sure.length && inDay(times)) || between(times, clocks) ? 'near' : ''
}

const flat = (text: string) => plainText(text).replace(/\s+/g, ' ').trim()
const same = (a: Range, b: Range) => a.from === b.from && a.to === b.to
/** One is a part of the other, or longer or shorter than it. */
const partOf = (a: Range, b: Range) => !!b.from && (a.from === b.from || a.to === b.to || (a.from > b.from && a.to < b.to))
/** It goes on where a report ends, or ends where one begins, also with a break. "Acme 16-18, Globex 3 hours" says nothing about Globex. */
function goesOn(a: Range, b: Range, next: boolean, clocks: Clocks) {
  const [gap, at] = a.from >= b.to ? [mins(a.from) - mins(b.to), b.to] : [mins(b.from) - mins(a.to), b.from]
  return next ? gap >= 0 && gap <= 120 && (gap % STEP === 0 || even(a)) : gap === 0 && !clocks.some(clock => hits(at, clock.at))
}
/** The times in the lists that the app looked up: "copy that day", "log them". They have two columns or one. */
const listed = (tables: Table[]) => tables.flatMap(({ rows }) => rows.flatMap(row => row.flatMap((cell, i) => {
  const [, from, to] = /^(\d\d:\d\d)(?:\s*[-–]\s*(\d\d:\d\d))?$/.exec(cell) ?? [], end = to ?? row[i + 1]
  return from && /^\d\d:\d\d$/.test(end ?? '') ? [{ from, to: end }] : []
})))
/** Which of these times the words name. "The same for Dec 4" means them later on. */
export function namedIn(rows: Pick<StepRow, 'from' | 'to' | 'minutes'>[], words: string): Range[] {
  const clocks = clocksIn(words), like = AS_BEFORE.test(words)
  return rows.flatMap(row => {
    const times = timesOf(row)
    // An odd time that no number of theirs says is one of the engine, which the app has replaced.
    const said = times?.from && (even(times) || clocks.some(({ at }) => hits(times.from, at) || hits(times.to, at))) && heard(times, words, clocks) === 'theirs'
    return times?.from && (like || said) ? [{ from: times.from, to: times.to }] : []
  })
}

/**
 * said: what the person wrote about these reports. now: what of it came since the last step that is done. tables: what was
 * looked up for the engine. earlier: the times that were named for the reports before these.
 */
export type Words = { said: string; now?: string; tables?: Table[]; earlier?: Range[] }
/** The times of every row, as the app takes them. */
export function timesOfRows({ kind, rows }: Pick<Step, 'kind' | 'rows'>, meetings: (VMeeting | undefined)[], facts: Facts, { said, now, tables = [], earlier = [] }: Words): (Times | null)[] {
  const lines = said.split('\n').map(flat), latest = now === undefined ? lines.slice(-1) : now.split('\n').map(flat), all = lines.join('\n'), clocks = clocksIn(all), next = NEXT.test(all)
  const reports = [...facts.reports.values()].filter(report => report.from), known = [...facts.draft, ...reports, ...listed(tables), ...earlier], out = rows.map((row, i) => timesOf(row, meetings[i]))
  // The app itself draws nothing beyond the day.
  const named = (times: Range) => !inDay(times) || !even(times) || !!(asksRandom(all) ? sureOf(times) === 'theirs' : sureOf(times))
  const sureOf = (times: Range) => heard({ ...times, minutes: mins(times.to) - mins(times.from) }, all, clocks)
  // A report of the draft that is gone, with one of its task and its length at another time: it was moved, whatever the word for that was.
  // Nobody moves it to 17:42 without saying so.
  const gone = kind !== 'change' || asksRandom(latest.join('\n')) ? [] : facts.draft.filter(old => old.from && !rows.some(({ date }, i) => date === old.date && out[i] && same(old, out[i]!)))
  const moved = rows.map(({ task }, i) => {
    const at = gone.findIndex(old => out[i]?.from && (even(out[i]!) || (mins(out[i]!.from) - mins(old.from)) % STEP === 0) && mins(old.to) - mins(old.from) === out[i]!.minutes && old.routeId === (byNumber(facts.tasks, 't', task)?.id ?? ''))
    return at >= 0 && gone.splice(at, 1).length > 0
  })
  // first: a report that goes on behind this one belongs to what was named as well.
  const first = rows.map(() => false), about = rows.map((row, i): 'theirs' | 'near' | '' => {
    const times = out[i]
    if (!times?.from) return 'theirs'
    // What stays in the draft, and "like yesterday".
    if (meetings[i] || known.some(other => same(other, times))) {
      first[i] = named(times)
      return 'theirs'
    }
    // In a change, what was said before is in the draft.
    const own = flat(row.said), others = rows.map(other => flat(other.said)).filter(other => other && !other.includes(own) && !own.includes(other))
    const words = others.reduce((text, other) => text.split(other).join(' '), (kind === 'change' ? [own, ...latest] : lines).join('\n'))
    // A longer, a shorter or a divided report keeps the start that was named or set in the draft. So does "the same for Dec 4, an hour less".
    const theirs = moved[i] || earlier.some(old => old.from === times.from || old.to === times.to) || AS_BEFORE.test(words) || (kind === 'change' && MOVED.test(words)) || facts.draft.some(old => old.date === row.date && partOf(times, old) && (!old.suggested || named(old))) ? 'theirs' : heard(times, words)
    first[i] = !!theirs
    return theirs
  })
  // "Yesterday 19-21 Globex, same today", "8-17, on Tuesday only 6 hours", and "from 19:00 Northwind 2 hours, then Globex".
  for (let more = true; more;) {
    more = false
    rows.forEach(({ date }, i) => {
      if (about[i]) return
      const lead = rows.findIndex((row, j) => about[j] && out[j]?.from && (same(out[i]!, out[j]!) || (first[j] && (row.date === date ? goesOn(out[i]!, out[j]!, next, clocks) : out[i]!.from === out[j]!.from || out[i]!.to === out[j]!.to))))
      if (lead < 0 && !(next && reports.some(report => report.date === date && goesOn(out[i]!, report, next, clocks)))) return
      about[i] = lead < 0 ? 'theirs' : about[lead]
      first[i] = lead < 0 || first[lead]
      more = true
    })
  }
  const span = ({ from, to }: Range): Span => [mins(from), mins(to)]
  for (const date of new Set(rows.map(row => row.date))) {
    const mine = rows.map((_, i) => i).filter(i => rows[i].date === date && about[i] !== 'theirs').sort((a, b) => mins(out[a]!.from) - mins(out[b]!.from)), open = mine.filter(i => !about[i])
    if (!mine.length) continue
    const fixed = [...reports.filter(report => report.date === date), ...out.filter((times, i): times is Times => !!times?.from && rows[i].date === date && !open.includes(i))]
    const taken = fixed.map(span), behind = [...fixed, ...mine.map(i => out[i]!), ...[...facts.meetings.values()].filter(meeting => meeting.date === date)].map(({ to }) => to)
    const good = (i: number) => (even(out[i]!) || behind.includes(out[i]!.from)) &&
      (inDay(out[i]!) || !fitsIn([out[i]!.minutes], [...taken, ...open.filter(j => j !== i).map(j => span(out[j]!))]))
    // One that is moved can stand in the way of the others, so they are placed together.
    const away = !open.every(good) && fitsIn(open.map(i => out[i]!.minutes), taken)
    // The others go back to the quarter of an hour. What follows another report still does.
    let back = 0
    for (const i of mine) {
      const { from, to, minutes } = out[i]!, start = mins(from)
      if (away && !about[i]) {
        out[i] = { from: '', to: '', minutes }
        continue
      }
      back = even(out[i]!) ? 0 : behind.includes(from) ? back : start % STEP
      out[i] = { from: hhmm(start - back), to: hhmm(mins(to) - back), minutes }
    }
  }
  return out
}

/** Whether an edit has random hours that nobody works at. There the engine chooses, because the report has its times already. */
export function oddEdit(edit: StepEdit, report: VReport, said: string): boolean {
  const words = said.split('\n').pop()!, times = timesOf({ from: edit.from || (edit.to && edit.minutes ? '' : report.from), to: edit.to, minutes: edit.minutes || report.durationMinutes || 0 })
  if (!(edit.from || edit.to) || !times?.from || !asksRandom(words)) return false
  const about = heard(times, words)
  return about !== 'theirs' && !(even(times) && (about || inDay(times)))
}
