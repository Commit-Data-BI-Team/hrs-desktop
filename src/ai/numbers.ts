import { shiftDay } from '../capForecast'
import { weekday } from '../commitments'
import { plainText } from '../smartNote'
import type { Step, Table } from './contract'
import type { Talk } from './talk'

// An engine only repeats the numbers of the app. Each number of its sentence is looked for in the tables and in what the person wrote,
// in figures or in words and in every way to write the same length: "37:30", "37.5 hours", "37 וחצי". Hours, percents and dates are strict.

type Kind =
  | 'hours' // a length for sure, in minutes
  | 'clock' // 9:00, a length or a time
  | 'time' // a time of the day
  | 'percent'
  | 'part' // "half", "a third", as percent
  | 'count' // of days, reports or people
  | 'number' // nothing says what it is
  | 'date' | 'day' | 'year'
type Num = {
  kind: Kind
  value: number
  /** What is counted, when the word behind it says so. */
  of?: Thing
  month?: number
  year?: number
  /** A word before it says that a time or a day of the month can be meant: "until 18:00", "ב-16". */
  at?: boolean
  /** "the two", "top 3": some of what is there. */
  some?: boolean
  /** "almost half", "more than half", "less than a third" */
  about?: 'near' | 'over' | 'under'
}
/** A number and its place in the text, with its unit. */
export type Mark = Num & { from: number; to: number }
type Read = { value: number; next: number }
type Token = { w: string; at: number; end: number; gap: boolean }

// ---------- the words ----------
const UNITS = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = ['twenty thirty forty fifty sixty seventy eighty ninety', 'עשרים שלושים ארבעים חמישים שישים שבעים שמונים תשעים']
const HEBREW = ['אפס', 'אחד אחת', 'שניים שתיים שני שתי', 'שלושה שלוש שלושת', 'ארבעה ארבע ארבעת', 'חמישה חמש חמשת', 'שישה שש ששת', 'שבעה שבע שבעת', 'שמונה שמונת', 'תשעה תשע תשעת', 'עשרה עשר עשרת']
const WORDS = new Map<string, number>([
  ...UNITS.map((word, i) => [word, i] as const), ...TENS.flatMap(words => words.split(' ').map((word, i) => [word, 20 + 10 * i] as const)),
  ...HEBREW.flatMap((words, i) => words.split(' ').map(word => [word, i] as const)), ['מאה', 100], ['מאתיים', 200], ['אלף', 1000], ['אלפיים', 2000]
])
const PARTS: Record<string, number> = { half: 50, חצי: 50, מחצית: 50, quarter: 25, רבע: 25, third: 100 / 3, שליש: 100 / 3, fifth: 20, חמישית: 20, tenth: 10, עשירית: 10, '½': 50, '¼': 25, '¾': 75, '⅓': 100 / 3, '⅔': 200 / 3 }
const MONTHS = ['january ינואר', 'february פברואר', 'march מרץ מארס', 'april אפריל', 'may מאי', 'june יוני', 'july יולי', 'august אוגוסט', 'september sept ספטמבר', 'october אוקטובר', 'november נובמבר', 'december דצמבר']
const MONTH = new Map(MONTHS.flatMap((words, i) => words.split(' ').flatMap(word => (/^[a-z]/.test(word) ? [word, word.slice(0, 3)] : [word]).map(form => [form, i + 1] as const))))
const HOUR = /^(?:h|hrs?|hours?|ה?שעות|שעה|שע)$/, MINUTE = /^(?:m|mins?|minutes?|ה?דקות|דקה|דק)$/, PERCENT = /^(?:%|percent|percentage|אחוז(?:ים|י)?)$/
/** row: of whatever is listed, as in "Three: …". */
type Thing = 'day' | 'report' | 'meeting' | 'person' | 'customer' | 'project' | 'task' | 'row'
const THINGS: [Thing, RegExp][] = [
  ['day', /^(?:(?:work)?days?|ה?ימים|ימי|יום)$/], ['meeting', /^(?:meetings?|to report|ה?פגישות|פגישה)$/], ['report', /^(?:reports?|entries|ה?דיווחים|דיווח)$/], ['person', /^(?:people|persons?|colleagues?|employees?|ה?אנשים|ה?עובדים)$/],
  ['customer', /^(?:customers?|clients?|ה?לקוחות|לקוח)$/], ['project', /^(?:projects?|ה?פרויקטים|פרויקט)$/], ['task', /^(?:tasks?|ה?משימות|משימה)$/]
]
const thingOf = (word: string) => THINGS.find(([, words]) => words.test(word))?.[0]
/** The same for the head of a column or the name of a row: "Days missing". */
const thingIn = (head = '') => thingOf(head.toLowerCase().replace(/^days .*/, 'days'))
// "in the last two weeks" is no result.
const LONG = /^(?:weeks?|months?|years?|ה?שבועות|ה?חודשים|ה?שנים)$/
const BESIDE = /^(?:more|fewer|less|extra|additional|full|whole|total|billable|working|work|reported|logged|missing|open|other|different|single|separate)$/
const JOINT = /^(?:,|-|and|or|to|through|until|the|ו|וב|ול|וה|ב|ל|ה|מ|עד)$/
const AT = /^(?:from|to|at|until|till|between|by|since|through|on|ו?[בלמה]|עד|בין|ו?ב?שעה)$/
const NEAR = /^(?:almost|nearly|about|around|roughly|close|כמעט|בערך|כ)$/, OVER = /^(?:over|above|more|מעל|יותר)$/, UNDER = /^(?:under|below|less|מתחת|פחות)$/
// Marks of the writing direction are no part of a number and no gap in it.
const TOKEN = /\d{4}-\d\d-\d\d|\d{1,3}(?:,\d{3})+(?!\d)(?::\d\d|\.\d+)?|\d+:\d\d|\d+(?:[./]\d+)+|\d+|[½¼¾⅓⅔]|\b[ap]\.\s?m\b\.?|\p{L}[\p{L}\p{M}'’׳"״]*|[^\s\p{L}\p{N}\p{M}\p{Cf}]/giu

function tokens(text: string): Token[] {
  let end = 0
  return [...text.matchAll(TOKEN)].map(({ 0: found, index: at = 0 }) => {
    const gap = /\s/.test(text.slice(end, at)), w = found.normalize('NFKC').toLowerCase().replace(/[\u0591-\u05bd\u05bf-\u05c7]|['’׳"״]+$/g, '').replace(/^[–—−‑־]$/, '-')
    end = at + found.length
    return { w: /^[½¼¾⅓⅔]$/.test(found) ? found : /^\d/.test(w) ? w.replace(/,/g, '') : w.replace(/^([ap])\.\s?m\.?$/, '$1m'), at, end, gap }
  })
}
const monthOf = (word = '') => MONTH.get(word) ?? MONTH.get(word.replace(/^[ובלמהש]{1,2}/, ''))
const valueOf = (word: string, first: boolean) => WORDS.get(word) ?? WORDS.get(word.replace(first ? /^ו?[בלמכ]?(?=[א-ת]{2})/ : /^ו/, ''))

/** A number in figures or in words: 43, forty-three, ארבעים ושלוש, מאתיים שלושים ותשע. */
function cardinal(t: Token[], i: number): Read | null {
  if (/^\d+(?:\.\d+)?$/.test(t[i]?.w ?? '')) return { value: Number(t[i].w), next: i + 1 }
  let sum = 0, part = 0, next = i
  for (let k = i; t[k]; k = next) {
    const first = k === i
    if (!first && /^(?:and|-)$/.test(t[k].w) && t[k + 1]) k += 1
    // "שנים" are years, unless it is twelve.
    const { w } = t[k], teen = /^עשרה?$/.test(t[k + 1]?.w ?? ''), value = /^ו?ש[נת]ים$/.test(w) ? (teen ? 2 : undefined) : valueOf(w, first)
    if (w === 'hundred' && part < 10 || w === 'מאות' && part > 0 && part < 10) part = (part || 1) * 100
    else if (w === 'thousand' || (w === 'אלפים' && part > 0)) [sum, part] = [sum + (part || 1) * 1000, 0]
    else if (!first && /^עשרה?$/.test(w) && part % 100 > 0 && part % 100 < 10) part += 10
    else if (value === undefined || !(first || (value > 0 && part > 10 && part % (value < 10 ? 10 : value < 100 ? 100 : 1000) === 0) || (sum && !part))) break
    else part += value
    next = k + 1
  }
  if (next === i) return null
  // "ביום שני" is Monday, and "השני" is the second one.
  if (next === i + 1 && /ש[נת]י$/.test(t[i].w) && (/^[ובה]?(?:יום|ימי)$/.test(t[i - 1]?.w ?? '') || !/(?:ים|ות)$|^ה/.test(t[next]?.w ?? ''))) return null
  return { value: sum + part, next }
}
/** A length of the calendar, or one that has a name: "half a year", "חצי שנה". */
const SPAN = /^(?:years?|months?|weeks?|quarters?|שנה|חודש|שבוע|רבעון)$/, THE_SPAN = /^(?:השנה|החודש|השבוע|הרבעון)$/, ORDER = /^ה?(?:ראשו(?:ן|נה)|שני(?:ה|יה)?|שלישית?|רביעית?|אחרו(?:ן|נה)|קודמת?|נוכחית?|באה?)$/
/** What stands beside a part says that it is a time and no share: "half a year", "בחצי השנה האחרונה", "במחצית השנייה של 2026", "שנה וחצי". But "חצי השנה הלכה על Acme" is a share. */
function isTime(t: Token[], i: number, next: number): boolean {
  const word = (k: number) => t[k]?.w ?? '', k = /^(?:an?|-)$/.test(word(next)) ? next + 1 : next, at = /^ו?[בל]/.test(word(i)) && word(i).replace(/^ו?[בל]/, '') in PARTS
  const back = /^an?$/.test(word(i - 1)) ? i - 1 : i, joint = word(back - 1) === 'and' ? back - 1 : back
  if (/^(?:and$|ו)/.test(word(joint)) && [SPAN, THE_SPAN].some(span => span.test(word(joint - 1).replace(/^ב(?=ש|ח)/, '')))) return true
  return SPAN.test(word(k)) || ORDER.test(word(k)) || (THE_SPAN.test(word(k)) && (at || ORDER.test(word(k + 1)))) || (at && (/^(?:19|20)\d\d$/.test(word(k)) || monthOf(word(k)) !== undefined))
}
/** "half", "a third", "two thirds", "שלושת רבעי". joined: only what belongs to a number before it, "and a half", "וחצי". */
function fraction(t: Token[], i: number, joined = false): Read | null {
  const word = (k: number) => t[k]?.w ?? '', partOf = (w: string) => PARTS[w] ?? PARTS[w.replace(/s$|ים$|י$/, '')], bare = joined ? /^ו/ : /^ו?[בלמכ]?(?=[א-ת]{3})/
  let k = i
  if (joined && !/^(?:and|[½¼¾⅓⅔]|ו.*)$/.test(word(k))) return null
  if (word(k) === 'and') k += 1
  const first = word(k) in PARTS ? word(k) : word(k).replace(bare, ''), many = /^(?:two|שני)$/.test(first) ? 2 : /^(?:three|שלושה|שלושת)$/.test(first) ? 3 : 0
  if (many && /^(?:thirds|quarters|שליש(?:ים)?|רבעים?|רבעי)$/.test(word(k + 1))) return { value: many * partOf(word(k + 1)), next: k + 2 }
  const one = /^(?:a|an|one)$/.test(first), w = one ? word(k + 1) : first, value = PARTS[w]
  if (value === undefined || (joined && k > i && !one)) return null
  // "the third", "last quarter" and "the first half" are none.
  if (!joined && !one && /^(?:third|quarter|fifth|tenth)$/.test(w) && word(k + 1) !== 'of') return null
  if (!joined && /^(?:the|first|second|third|fourth|last|this|next|other|previous)$/.test(word(i - 1))) return null
  const next = k + (one ? 2 : 1)
  return !joined && isTime(t, i, next) ? null : { value, next }
}
const beside = (t: Token[], k: number) => { while (BESIDE.test(t[k]?.w ?? '') && t[k + 1]) k += 1; return k }

function lengthAt(t: Token[], i: number): (Read & { kind: Kind }) | null {
  const word = (k: number) => t[k]?.w ?? '', clock = /^(\d+):(\d\d)$/.exec(word(i))
  if (clock) {
    const value = Number(clock[1]) * 60 + Number(clock[2]), late = /^(?:pm|בערב|בלילה)$/.test(word(i + 1)) && value < 720, isClock = (k: number) => /^\d+:\d\d$/.test(word(k))
    if (HOUR.test(word(i + 1))) return { kind: 'hours', value, next: i + 2 }
    if (late || /^(?:am|pm|בבוקר|בצהריים|בערב)$/.test(word(i + 1))) return { kind: 'time', value: late ? value + 720 : value, next: i + 2 }
    return { kind: (word(i + 1) === '-' && isClock(i + 2)) || (word(i - 1) === '-' && isClock(i - 2)) ? 'time' : 'clock', value, next: i + 1 }
  }
  const part = fraction(t, i)
  if (part) {
    let k = part.next
    while (/^(?:of|an|a)$/.test(word(k))) k += 1
    if (/^(?:hour|שעה)$/.test(word(k))) return { kind: 'hours', value: part.value * .6, next: k + 1 }
    return /^(?:day|יום)$/.test(word(k)) ? { kind: 'hours', value: part.value * 5.4, next: k + 1 } : null
  }
  let hours = 0, k = i
  if (/^ו?שעה$/.test(word(i)) && !/^(?:כל|לפי)$/.test(word(i - 1)) && !/^\d/.test(word(i + 1))) [hours, k] = [1, i + 1]
  else if (/^ו?[בלמכ]?שעתיים$/.test(word(i))) [hours, k] = [2, i + 1]
  else if (word(i) === 'an' && word(i + 1) === 'hour') [hours, k] = [1, i + 2]
  else {
    const number = cardinal(t, i), more = number && fraction(t, number.next, true)
    if (!number) return null
    hours = number.value + (more ? more.value / 100 : 0)
    k = beside(t, (more ?? number).next)
    if (MINUTE.test(word(k))) return { kind: 'hours', value: hours, next: k + 1 }
    // "ב-16 שעה ורבע" is an hour and a quarter on the 16th.
    if (!HOUR.test(word(k)) || (word(k) === 'שעה' && hours > 1)) return null
    k += 1
  }
  const more = fraction(t, k, true)
  if (more) return { kind: 'hours', value: hours * 60 + more.value * .6, next: more.next }
  let m = k
  while (/^(?:,|\.|and|ו|-)$/.test(word(m)) && m < k + 2) m += 1
  const rest = cardinal(t, m)
  return rest && rest.value < 60 && (MINUTE.test(word(rest.next)) || (!t[m].gap && m === k)) ? { kind: 'hours', value: hours * 60 + rest.value, next: rest.next + (MINUTE.test(word(rest.next)) ? 1 : 0) } : { kind: 'hours', value: hours * 60, next: k }
}

/** Days of a month with its name on either side: "13, 14 and 16 December", "ב-7 וב-15 בדצמבר", "Dec 13", and "the 16th" alone. */
function datesAt(t: Token[], i: number): { marks: Num[]; next: number } | null {
  const word = (k: number) => t[k]?.w ?? '', isDay = (k: number) => /^\d{1,2}$/.test(word(k)) && Number(word(k)) >= 1 && Number(word(k)) <= 31, isYear = (k: number) => /^(?:19|20)\d\d$/.test(word(k))
  const ending = (k: number) => /^(?:st|nd|rd|th)$/.test(word(k)) && !t[k].gap
  const whole = /^(\d{4})-(\d\d)-(\d\d)$/.exec(word(i)) ?? /^(\d+)[./](\d+)[./](\d+)$/.exec(word(i))
  if (whole) {
    const [year, month, day] = whole[1].length === 4 ? [whole[1], whole[2], whole[3]] : [whole[3], whole[2], whole[1]]
    return { marks: [{ kind: 'date', value: Number(day), month: Number(month), year: year.length === 4 ? Number(year) : 2000 + Number(year) }], next: i + 1 }
  }
  const short = /^(\d+)[./](\d{4})$/.exec(word(i))
  if (short) return { marks: [{ kind: 'year', value: Number(short[2]) }], next: i + 1 }
  const list = (k: number) => {
    const days: number[] = []
    let next = k, ordinal = false
    while (isDay(k)) {
      days.push(Number(word(k)))
      k += 1
      if (ending(k)) { k += 1; ordinal = true }
      next = k
      while (JOINT.test(word(k)) && k < next + 3) k += 1
    }
    return { days, next, ordinal }
  }
  const yearAt = (k: number) => { const at = word(k) === ',' ? k + 1 : k; return isYear(at) ? { year: Number(word(at)), next: at + 1 } : { year: undefined, next: k } }
  const dated = (days: number[], month: number, k: number) => { const { year, next } = yearAt(k); return { marks: days.map(value => ({ kind: 'date' as const, value, month, year })), next } }
  const first = monthOf(word(i))
  if (first) {
    if (isYear(i + 1)) return { marks: [{ kind: 'year', value: Number(word(i + 1)) }], next: i + 2 }
    const { days, next } = list(i + 1), k = beside(t, next)
    // "In December 22 hours" is a length.
    return days.length && !thingOf(word(k)) && ![HOUR, MINUTE, PERCENT].some(unit => unit.test(word(k))) ? dated(days, first, next) : null
  }
  const { days, next, ordinal } = list(i), month = monthOf(word(/^(?:of|ב|ל)$/.test(word(next)) ? next + 1 : next))
  if (days.length && month) return dated(days, month, /^(?:of|ב|ל)$/.test(word(next)) ? next + 2 : next + 1)
  if (ordinal) return /est$|^(?:place|week|month|half|quarter|most)$/.test(word(next)) ? { marks: [], next } : { marks: days.map(value => ({ kind: 'day' as const, value })), next }
  return null
}

/** Every number of a text, with what it says about itself. */
export function marksOf(text: string): Mark[] {
  const t = tokens(text), marks: Mark[] = []
  const word = (k: number) => t[k]?.w ?? ''
  // "ב-7 וב-15", "between 9 and 12", "on the 16": what stands before the numbers of a list counts for each of them.
  const isAt = (k: number): boolean => AT.test(word(k)) || ((/^\d/.test(word(k)) || (JOINT.test(word(k)) && (word(k) !== '-' || (!t[k].gap && !t[k + 1].gap)))) && isAt(k - 1))
  for (let i = 0; i < t.length;) {
    let next = i + 1
    const add = (...found: Num[]) => found.forEach(mark => marks.push({ ...mark, from: t[i].at, to: t[next - 1].end }))
    const dates = datesAt(t, i), length = dates ? null : lengthAt(t, i), part = dates || length ? null : fraction(t, i), number = dates || length || part ? null : cardinal(t, i)
    if (dates) { next = dates.next; add(...dates.marks) }
    else if (length) { next = length.next; add({ kind: length.kind, value: length.value, at: isAt(i - 1) }) }
    else if (part) {
      const before = (words: RegExp) => words.test(word(i - 1)) || words.test(word(i - 2))
      next = part.next
      add({ kind: 'part', value: part.value, about: before(UNDER) ? 'under' : before(OVER) ? 'over' : before(NEAR) || /^ו?כ/.test(word(i)) ? 'near' : undefined })
    }
    else if (/^(?:twice|פעמיים|יומיים)$/.test(word(i))) add({ kind: 'count', value: 2 })
    else if (/^\d+[./]\d+$/.test(word(i)) && !number) { const [value, month] = word(i).split(/[./]/).map(Number); add({ kind: 'date', value, month }) }
    else if (number) {
      const more = fraction(t, number.next, true), value = number.value + (more ? more.value / 100 : 0), one = value === 1 && !/^\d/.test(word(i))
      next = (more ?? number).next
      const k = beside(t, next), chosen = /^ה(?!י[הוא]|ו?[אמן]$)[א-ת]/.test(word(number.next)), of = thingOf(word(k)) ?? (chosen || word(i - 1) === 'top' || /^:$|est$/.test(word(k)) ? 'row' : undefined), kind = PERCENT.test(word(k)) ? 'percent' : of ? 'count' : /^(?:19|20)\d\d$/.test(word(i)) ? 'year' : 'number'
      if (kind === 'percent' || kind === 'count') next = of === 'row' ? k : k + 1
      if ((kind === 'percent' || !one) && !LONG.test(word(k))) add({
        kind, value, of, at: /^ו?[בלמ][א-ת]/.test(word(i)) || isAt(i - 1) || /^(?:am|pm|בבוקר|בצהריים|בערב|בלילה)$/.test(word(k)),
        some: chosen || /^(?:the|top|these|those|all|first|last|other|כל)$/.test(word(i - 1))
      })
    }
    i = next
  }
  return marks
}

// ---------- what is known ----------
function known(step: Step, { turns, tables }: Talk, asked: string, clocks: string[]) {
  const hours: number[] = [], times = new Set<number>(), percents: number[] = [], dates: Num[] = [], years = new Set<number>()
  // Seven reports are not seven days. '': a note or the person says it without a word, so it can be anything.
  const counts = new Map<Thing | '', Set<number>>(), count = (value: number, of: Thing | '' = '') => counts.set(of, (counts.get(of) ?? new Set()).add(value))
  let most = 0
  const learn = (text: string, person = false, of: Thing | '' = '') => {
    for (const mark of marksOf(text)) {
      const { kind, value } = mark
      if (kind === 'hours' || kind === 'clock') hours.push(value)
      if (kind === 'time' || kind === 'clock') times.add(value)
      if (kind === 'percent' || kind === 'part') percents.push(value)
      if (kind === 'count' || kind === 'number') count(value, mark.of ?? of)
      if (kind === 'date' || kind === 'day') dates.push(mark)
      if (kind === 'year' || mark.year) years.add(mark.year ?? value)
      // A person writes "40" for 40 hours, and "ב-15" for a day.
      if (person && kind === 'number') { hours.push(value * 60); times.add(value * 60); dates.push(mark); if (value % 1) dates.push({ kind: 'date', value: Math.floor(value), month: Math.round((value % 1) * 100) }) }
    }
  }
  const learnTable = ({ title, head, rows, total, notes }: Table) => {
    const more = Number(/^and (\d+) more/.exec(notes[0] ?? '')?.[1] ?? 0)
    for (const text of [title, ...head, ...notes]) learn(text)
    // Beside two times the first cell of a row says what is counted.
    for (const row of [...rows, total]) row.forEach((cell, i) => learn(cell, false, thingIn(head[i]) ?? thingIn(row[0]) ?? 'row'))
    most = Math.max(most, rows.length + more)
    // How many rows there are, and how many different days, customers or people stand in them.
    if (head.length) count(rows.length + more, 'row')
    head.forEach((name, i) => count(new Set(rows.map(row => row[i])).size + (i ? 0 : more), thingIn(name) ?? 'row'))
    if (head.length && !rows.length) { hours.push(0); count(0) }
  }
  tables.forEach(learnTable)
  for (const text of [asked, ...turns.flatMap(turn => (turn.from === 'person' ? [turn.text] : []))]) learn(text, true)

  // Beside reports: what stands in them.
  const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3)), sums = new Map<string, number>()
  for (const at of clocks) times.add(minutesOf(at))
  const own = [...step.rows, ...step.edits], days = own.map(({ date }) => date).filter(date => !Number.isNaN(weekday(date))).sort()
  for (const { date, from, to, minutes } of own) {
    const length = from && to ? minutesOf(to) - minutesOf(from) : minutes
    if (from) times.add(minutesOf(from))
    if (to) times.add(minutesOf(to))
    if (length) { hours.push(length); sums.set(date, (sums.get(date) ?? 0) + length) }
    if (date) dates.push({ kind: 'date', value: Number(date.slice(8)), month: Number(date.slice(5, 7)), year: Number(date.slice(0, 4)) })
  }
  if (own.length) hours.push(...sums.values(), [...sums.values()].reduce((all, length) => all + length, 0))
  if (own.length) { count(own.length, 'report'); count(new Set(days).size, 'day') }
  // The days between the first and the last one, as in "from the 13th to the 17th". A wrong year is no reason to count for long.
  for (let day = days[0], left = 400; day < days[days.length - 1] && left; day = shiftDay(day, 1), left -= 1) dates.push({ kind: 'date', value: Number(day.slice(8)), month: Number(day.slice(5, 7)), year: Number(day.slice(0, 4)) })

  const isLength = (minutes: number) => hours.some(length => Math.abs(length - minutes) < .5)
  const isCount = ({ value, of, some }: Num) =>
    value === 1 || (of ? [counts.get(of), counts.get('')] : [...counts.values()]).some(found => found?.has(value)) || Boolean(some && value <= most && !/day|report|meeting/.test(of ?? ''))
  const isTime = (minutes: number) => times.has(minutes) || (minutes < 720 && times.has(minutes + 720))
  return (mark: Num) => {
    const { kind, value, month, year, at, about } = mark
    switch (kind) {
      case 'hours': return isLength(value)
      case 'clock': return isLength(value) || times.has(value)
      case 'time': return times.has(value)
      case 'percent': return percents.some(percent => Math.abs(percent - value) < .5)
      case 'part': return percents.some(percent => percent - value <= (about === 'over' ? 15 : about === 'near' ? 5 : 1) && value - percent <= (about === 'under' ? 15 : about === 'near' ? 5 : about ? 0 : 1))
      case 'count': return isCount(mark)
      case 'year': return years.has(value) || isLength(value * 60)
      case 'day': return dates.some(date => date.value === value)
      case 'date': return dates.some(date => date.value === value && (!date.month || date.month === month) && (!year || date.year === year || (!date.year && years.has(year))))
      case 'number': return isCount(mark) || isLength(value * 60) || Boolean(at && (isTime(value * 60) || dates.some(date => date.value === value))) ||
        Boolean(value % 1 && dates.some(date => date.month && Math.abs(date.value + date.month / 100 - value) < .001))
    }
  }
}

const NO_STEP: Step = { kind: 'answer', text: '', choices: [], table: 0, look: [], rows: [], edits: [] }
/** The numbers of a text that stand in no table and that the person did not say, as they are written there. */
export function unknownNumbers(texts: string[], tables: Table[], said: string[]): string[] {
  const isKnown = known(NO_STEP, { turns: [], tables }, said.join('\n'), [])
  return [...new Set(texts.flatMap(text => marksOf(text).filter(mark => !isKnown(mark)).map(({ from, to }) => plainText(text.slice(from, to)))))]
}

/** What is wrong with the numbers of a step, in words for the engine, or ''. clocks: when the meetings are that the facts name. An answer takes its numbers from a table. */
export function wrongNumbers(step: Step, talk: Talk, asked: string, clocks: string[] = []): string {
  if (step.kind === 'look') return ''
  // A question may name any number. What stands before it is said, as in an answer.
  const text = step.kind === 'ask' ? step.text.replace(/[^.!?\n]*\?/g, '') : step.text
  const isKnown = known(step, talk, asked, step.kind === 'answer' ? [] : clocks), wrong = [...new Set(marksOf(text).filter(mark => !isKnown(mark)).map(({ from, to }) => `"${plainText(text.slice(from, to))}"`))]
  return [
    ...(step.kind === 'answer' && step.table && !talk.tables[step.table - 1] ? [`There is no table ${step.table}.`] : []),
    ...(wrong.length ? [`Not in the tables: ${wrong.slice(0, 5).join(', ')}. ${step.kind === 'answer' ? 'Write every number as it stands in a table, or look again.' : 'Correct it, or leave "text" empty.'}`] : [])
  ].join(' ')
}
