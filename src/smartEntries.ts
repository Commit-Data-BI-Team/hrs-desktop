import { detectReportIntent } from './reportEditDraft'
import { leaveRequest } from './smartAbsence'
import { AND, dayNumber, dayToDay, EN, hasTime, HE, isLeftOut, leavesOut, LETTER, monthRuns, MOVED, nameAndHours, onlyName, unnumbered, untilEnd, weeksOut, withoutOut, written } from './smartDayLists'
import { holdWords, ITS_END, PER_DAY, SINCE_EN, SINCE_HE } from './smartHold'
import { writeHours } from './smartHours'
import { namesCustomer, suggestDraft, type Route } from './smartLog'
import { cutNote, plainText } from './smartNote'
import { anchor, datedLine, dow, EN_MONTHS, EVERY_DAY, HE_MONTHS, monthDay, namedYears, openRange, planReports, shift } from './smartPlan'
import { parseSmartTime } from './smartTime'
import { WEEK, weekOf, writeWeekdays } from './smartWeekdays'

// "גלים 9-12 מה-13 עד ה-16, אורנים 13-17 מה-20 עד ה-21", "חופש ב-13, גלים 9-12 ב-14": when every report in a line has days of its own, each of them
// is read like a line of its own, before anything else looks at the line. Behind this, a day would belong to whatever stands in front of it.

const L = String.raw`(?<![\p{L}\p{N}_])`, NTH = '(?:st|nd|rd|th)', THE = String.raw`(?:the\s+|ה[-־]?\s?)?`, UNITS = String.raw`\s*(?:%|שע|דק|h(?:ou)?rs?(?![a-z])|h(?![a-z])|min)`
const TO = String.raw`(?:\s*[-–—]\s*|\s+(?:to|until|till|through|ו?עד)\s+(?:ל[-־]?\s?)?|\s+ל[-־]?\s?(?=ה|\d))`
// "Dec" in "9-12 Dec 13" belongs to the 13.
const MARKED = String.raw`(?:${THE}\d{1,2}[./]\d{1,2}(?:[./](?:20)?\d\d)?(?![\d/]|[.:]\d)|\d{4}-\d\d-\d\d(?!\d)|${THE}\d{1,2}\s+(?:[בל]?(?:${HE_MONTHS})|[לב]חודש)(?!\p{L})|(?:${EN_MONTHS})\s+${THE}\d{1,2}${NTH}?(?![\p{L}\p{N}:])|${THE}\d{1,2}${NTH}?\s+(?:of\s+)?(?:${EN_MONTHS})(?![a-z]|\s+\d{1,2}${NTH}?(?![\d:]|\.\d|\s*[-–—])))`
// A number is a day of its own only behind a word that says so: "ב-13", "the 13th". "מ-9 עד 12", "ב-3 שעות" and "ב-10 בלילה" are none.
const NO_DAY = String.raw`(?![\p{L}\p{N}/%]|[.:]\d|${UNITS}|\s*(?:[-–—]|(?:to|until|till|ו?עד)(?!\p{L}))\s*\d|\s+(?:ב(?:בוקר|ערב|לילה|צהריים)|אחה|אחרי?\s+ה?צה|לפנות\s|in\s+the\s+(?:morning|afternoon|evening)|o['’]?clock|[ap]\.?m))`
const BARE = String.raw`(?:(?:(?:ו?[במ]?[-־]?\s?ה[-־]?\s?|ו?ב[-־]?\s?|(?:on|from|since)\s+(?:the\s+)?|the\s+)\d{1,2}${NTH}?|ו?מ[-־]?\s?\d{1,2}(?=\s+(?:ו?עד\s+|ל[-־]?\s?)ה[-־]?\s?\d))${NO_DAY}|\d{1,2}${NTH}(?![\p{L}\p{N}/%]))`
const NAMED = String.raw`(?<!(?:כל|every|each)\s+)(?:(?:on\s+)?(?:(?:last|next|this)\s+)?(?:${EN})|ו?[במ]?[-־]?(?:יום|ימים|ימי)\s+(?:${HE}|${LETTER})|ו?[במ]?[-־]?(?:${HE}|[א-ו]['׳])|[א-ו]['׳]?\s*[-–—]\s*[א-ו]['׳]?)(?![\p{L}\p{N}'’׳]|\s?[-־]\s?\d)(?:\s+(?:הבא|הקרוב|שעבר|הקודם|האחרון)(?!\p{L}))?`
const NEAR = String.raw`(?:(?:the\s+)?day\s+before\s+yesterday|yesterday|today|tomorrow|(?<!כל\s+)ו?מ?(?:אתמול|שלשום|היום|מחרתיים|מחר))(?![\p{L}\p{N}'’])`
const PERIOD = String.raw`(?:(?:this|last|previous|next)\s+(?:week|month)|ב?ה?(?:שבוע|חודש)\s+(?:הזה|שעבר|הקודם|האחרון|הבא)|ב?ה(?:שבוע|חודש))(?!\p{L})`
const ONE = `(?:${MARKED}|${BARE}|${NAMED}|${NEAR}|${PERIOD})`
// "מ-9 עד 17, 20.12": the 17 is the end of the hours, no first day.
/** A day, a list or a run of them: "ב-13 וב-14", "13-16 לחודש", "from Dec 13 to the 16th", "בראשון ובשני", "yesterday". */
export const DAYS = new RegExp(String.raw`(?<![\p{L}\p{N}_./:]|\d\s?[-–—]\s?|\d\s+(?:to|until|till|ו?עד)\s+|\d\s+ל[-־]?\s?|\d\s(?=(?:to|until|till|ו?עד)\s))(?:(?:every|each)\s+(?:work(?:ing)?\s*)?day\s+|ו?(?:כל\s+יום(?:\s+עבודה)?|החל|ב?תאריכים)\s+)?(?:(?:from|between|on|since|starting|until|by)\s+|ו?(?:מ|ב|בין|עד)(?:\s+|[-־]\s?)?(?=[\d ה])|ו(?=\d))?(?:\d{1,2}(?:${TO}|(?:${AND}\d{1,2})*${AND}(?:ב[-־]?\s?)?(?!${EN_MONTHS}))(?=${MARKED}))?${ONE}(?:(?:${TO}|${AND}|\s+)(?:(?:ב[-־]?\s?|on\s+)?${ONE}|(?<=(?:${TO}|${AND}))${THE}\d{1,2}${NTH}?${NO_DAY}))*`, 'giu')
const CLOCK = String.raw`\d{1,2}(?::\d\d)?(?:\s*[ap]\.?m\.?(?![a-z]))?`
const AMOUNT = String.raw`(?:\d+(?:[.,:]\d+)?|an?|one|two|three|four|five|six|seven|eight|half(?:\s+an?)?|שתי|שלוש|ארבע|חמש|שש|שבע|שמונה|חצי|רבע)`
const FULL = String.raw`כל\s+היום|יום\s+(?:עבודה\s+)?(?:מלא|שלם)|חצי\s+יום|(?:full|whole|all|entire|half(?:\s+an?)?)[\s-]+day`
/** The hours of a report, their length, or a whole day. */
export const HOURS = new RegExp(String.raw`(?:${L}|(?<=${L}ו))(?:(?:(?:from|between|at)\s+|(?:ו?מ(?:ה?שעה)?|ב(?:שעה)?|בין)\s*[-־]?\s?)?${CLOCK}(?:\s*[-–—]\s*|\s*(?:to|until|till|and|ו?עד)\s+(?:ל?שעה\s+)?|\s+ל[-־]?\s?)${CLOCK}(?![\p{L}\d:/]|\.\d)|${AMOUNT}\s*(?:hours?|hrs?|h|minutes?|mins?|שעות|שעה|דקות|דק['׳]?)(?:\s+ו(?:חצי|רבע))?(?!\p{L})|שע(?:תיים|ה)(?:\s+ו(?:חצי|רבע))?(?!\p{L})|(?:${FULL})(?!\p{L}))`, 'giu')
export const LEAVE = new RegExp(String.raw`${L}ב?(?:חופש(?:ה|ת)?(?:\s+(?:שנתית?|מחלה))?|מחלה|חולה|vacation|sick(?:ness)?(?:\s+(?:leave|day))?|pto|annual\s+leave|(?:day|time)\s+off)(?!\p{L})`, 'giu')
const SIGN = String.raw`(?:and\s+then|and\s+also|and|then|also|plus|ואז|וגם|ואחר\s+כך|ואחרי\s+זה|ו[-־](?=[\p{L}\d\u0001])|ו(?=[\p{L}\d\u0001]))`
export const CUT = new RegExp(String.raw`\s*[,;]\s*(?:${SIGN}\s*)?|\.\s+(?:${SIGN}\s*)?|\s+[+&]\s+|\s+${SIGN}\s*`, 'giu')

export type Span = { at: number; end: number }
export const spans = (text: string, what: RegExp): Span[] => [...text.matchAll(what)].map(m => ({ at: m.index ?? 0, end: (m.index ?? 0) + m[0].trimEnd().length }))
export const hide = (text: string, all: Span[]) => all.reduce((s, x) => s.slice(0, x.at) + '\u0001'.repeat(x.end - x.at) + s.slice(x.end), text)
const inside = (all: Span[], at: number) => all.some(x => at > x.at && at < x.end)
type Core = { day: Span; hours: Span[] }

/** Which hours go to which days: "13/12 Acme 9-12, Orchid 13-17; 14/12 …" or "Acme 9-12 13/12, Orchid 13-17 14/12". Null when that is not clear. */
function pairs(days: Span[], hours: Span[]): Core[] | null {
  const between = (a: number, b: number) => hours.filter(h => h.at >= a && h.at < b), out: Core[] = []
  let free = between(0, days[0].at)
  if (free.length > 1) return null
  for (const [i, day] of days.entries()) {
    const next = days[i + 1], after = between(day.end, next?.at ?? Infinity)
    // The day behind this one has no hours behind itself, so the last ones in front of it are its own.
    const lends = !!next && !between(next.end, days[i + 2]?.at ?? Infinity).length
    if (free.length) {
      out.push({ day, hours: free })
      if (after.length > 1) return null
      free = next ? after : []
      if (!next && after.length) return null
    } else {
      const own = lends ? after.slice(0, -1) : after
      if (!own.length) return null
      out.push({ day, hours: own })
      free = lends ? after.slice(-1) : []
    }
  }
  return free.length ? null : out
}

/** The reports of one line, or null when they do not have days of their own. */
function parts(body: string, today: string, routes: Route[]): string[] | null {
  const out = leavesOut(body, today), days = spans(body, DAYS).filter(d => !out(d.at)), whole = divide(body, days, out, today, routes)
  if (whole) return whole
  // "גלים 9-12 ב-13, ב-20 אורנים 13-17": the comma stands between two reports. In "ב-13, 14 לחודש, אורנים 13-17" both days are of the first one.
  for (const [i, day] of days.entries()) {
    if (new RegExp(CUT.source, 'iu').test(/^\D*/.exec(body.slice(day.end))![0])) continue
    const said = body.slice(day.at, day.end), comma = said.match(/\s*,\s*/g)?.length === 1 ? /\s*,\s*/.exec(said)! : null, at = day.at + (comma?.index ?? 0)
    const two = comma && divide(body, [...days.slice(0, i), { at: day.at, end: at }, { at: at + comma[0].length, end: day.end }, ...days.slice(i + 1)], out, today, routes)
    if (two) return two
  }
  return null
}

function divide(body: string, days: Span[], out: (at: number) => boolean, today: string, routes: Route[]): string[] | null {
  if (days.length < 2) return null
  const masked = hide(body, days), timed = spans(masked, HOURS), signs = [...masked.matchAll(CUT)].map(m => ({ at: m.index ?? 0, end: (m.index ?? 0) + m[0].length, strong: /[,;.]/.test(m[0]) })).filter(s => !inside(timed, s.at) && !out(s.at) && !out(s.end))
  // An absence needs no hours.
  const alone = spans(masked, LEAVE).filter(l => !timed.some(h => !signs.some(s => s.at >= Math.min(l.end, h.end) && s.end <= Math.max(l.at, h.at))))
  const cores = pairs(days, [...timed, ...alone].sort((a, b) => a.at - b.at))
  if (!cores) return null
  const begins = (at: number, core: Core) => at === core.day.at || core.hours.some(h => h.at === at) || [1, 2, 3, 4].some(n => {
    const name = new RegExp(String.raw`^\S+(?:\s+\S+){${n - 1}}`, 'u').exec(masked.slice(at))?.[0]
    return !!name && !/[\u0001\d]/.test(name) && namesCustomer(name, routes) && onlyName(name, today, routes)
  })
  const found = [{ core: cores[0], at: 0, end: body.length }]
  for (const [i, core] of cores.slice(1).entries()) {
    const before = cores[i], from = Math.max(before.day.end, ...before.hours.map(h => h.end)), to = Math.min(core.day.at, ...core.hours.map(h => h.at))
    const all = signs.filter(s => s.at >= from && s.end <= to), and = /^ו[-־]?/u.exec(body.slice(core.day.at))?.[0].length ?? 0
    // Without a comma or an "and" the next report begins with its day, its hours or its customer, but in "9-12 prep for tomorrow" the day is a word of the work.
    const bare = () => [...masked.slice(from, to).matchAll(/(?<=\s)(?=\S)|$/g)].map(m => from + (m.index ?? 0)).find(at => begins(at, core) && onlyName(masked.slice(from, at), today, routes))
    const cut = all.filter(s => begins(s.end, core)).pop() ?? (and && to === core.day.at ? { at: to, end: to + and } : null) ?? all.filter(s => s.strong).pop() ?? all.find(s => s.at === from)
    const at = cut ? cut.at : bare()
    if (at === undefined) return null
    found[i].end = at
    found.push({ core, at: cut ? cut.end : at, end: body.length })
  }
  return found.map(({ core, at, end }, i) => {
    const said = (x: Span) => body.slice(x.at, x.end), words = (p: (typeof found)[number]) => hide(masked, p.core.hours).slice(p.at, p.end).replace(/\u0001/g, ' ')
    const off = (p: (typeof found)[number]) => p.core.hours.some(h => alone.includes(h))
    if (/[\p{L}\p{N}]/u.test(words(found[i])) || core.hours.length > 1 || off(found[i])) return body.slice(at, end)
    // "גלים ב-13 9-12 תכנון, ב-20 13-17": nothing but a day and hours goes on with the words of the one beside it.
    const like = [...found.slice(0, i).reverse(), ...found.slice(i + 1)].find(p => p.core.hours.length === 1 && !off(p) && /[\p{L}\p{N}]/u.test(words(p)))
    if (!like) return body.slice(at, end)
    const [a, b] = [[like.core.day, core.day], [like.core.hours[0], core.hours[0]]].sort((x, y) => x[0].at - y[0].at)
    return body.slice(like.at, a[0].at) + said(a[1]) + body.slice(a[0].end, b[0].at) + said(b[1]) + body.slice(b[0].end, like.end)
  })
}

const A_DAY = new RegExp(L + NAMED, 'iu'), NONE = '1970-01-01', ITS_NAME = new RegExp(`${L}(?<!(?:יום|ימי|כל)\\s+)(?:${HE})(?!\\p{L})`, 'u')
/** The days of a report that is read by itself, with hours of its own and nothing left to ask, or null. */
function itsDates(part: string, today: string, routes: Route[], week: number | null = 0): string[] | null {
  const said = withoutOut(part, today), held = holdWords(untilEnd(said, today, NONE, routes), today, routes)
  const days = writeWeekdays(writeHours(monthRuns(held.text, today, routes)), today, routes, week)
  if ('question' in days) return null
  const plan = planReports(days.text, today, NONE, routes)
  if (plan) return 'rows' in plan && plan.rows.length > 0 && plan.rows.every(row => row.date !== NONE && (!!(row.from && row.to) || !!row.durationMinutes)) ? plan.rows.map(row => row.date) : null
  const { line, unread } = datedLine(days.text, today, routes), d = suggestDraft(line, today, routes)
  return !unread && !!d.date && !d.warnings.length && (!!(d.from && d.to) || d.durationMinutes !== null || !!leaveRequest(said)) ? [d.date] : null
}

const RUN_OF_DAYS = new RegExp(`\\d${NTH}?${TO}|${PERIOD}|(?:${EN}|${HE}|${LETTER})${TO}`, 'iu')
/** One report without the days that the line leaves out, all its days written out. Days that it names one by one stay. */
function without(part: string, dates: string[], out: (date: string) => boolean, today: string): string | null {
  const said = withoutOut(part, today), days = spans(said, DAYS)
  if (days.length !== 1) return null
  const left = Array.from(new Set(dates)).sort().filter(date => !RUN_OF_DAYS.test(said.slice(days[0].at, days[0].end)) || !out(date))
  return left.length ? left.map(written).join(', ') + ' ' + (said.slice(0, days[0].at).replace(/(?<!\p{L})ו?ב?כל\s+$/u, '') + ' ' + said.slice(days[0].end).replace(/^\s*:/, ' ')).replace(/\s+/g, ' ').trim() : null
}

/** Every report that has days of its own on a line of its own. A text without such reports stays as it was typed. */
function ownLines(typed: string, today: string, routes: Route[]): string {
  if (!routes.length) return typed
  const text = plainText(typed).split('\n').map(line => {
    const { body } = cutNote(line)
    if (!line.startsWith(body) || detectReportIntent(body, today).kind !== 'create') return line
    const each = parts(body, today, routes), left = leavesOut(body, today)()
    // "גלים 9-12 השבוע, אורנים 13-17 ביום שלישי": the one whole week that the line names is the week of a weekday beside it, too.
    // "Thursday of last week Acme, Sunday Orchid" names only the week of that Thursday.
    const weeks = new Set(each?.map(part => { const own = withoutOut(part, today); return A_DAY.test(own) ? null : weekOf(WEEK.exec(own)) }).filter(week => week !== null)), [week] = weeks
    if (each && weeks.size === 1) each.forEach((part, i) => { const got = WEEK.test(part) ? null : writeWeekdays(part, today, routes, week); if (got && 'text' in got) each[i] = got.text })
    // "גלים 9-12 ראשון תכנון, אורנים 13-17 שני דוחות": beside another weekday it is one as well, and no "two".
    if (each && each.filter(part => ITS_NAME.test(part)).length > 1) each.forEach((part, i) => { if (!itsDates(part, today, routes)) each[i] = part.replace(ITS_NAME, 'ביום $&') })
    // The days are written out when some are left out: then a weekday is the last such day, and not one that is still to come.
    const dates = each?.map(part => itsDates(part, today, routes, left ? null : 0))
    if (!each || !dates || dates.some(d => !d)) return line
    // A day that one of them leaves out is left out of every run.
    // And a whole day of absence is none of a run of work: "שבוע שעבר גלים 9-17, ביום שלישי חופש".
    const away = each.map(part => part.search(LEAVE) >= 0 && !spans(part, HOURS).length), free = away.flatMap((is, i) => (is ? dates[i]! : [])), out = isLeftOut(body, today)
    const all = left || (free.length && away.includes(false)) ? each.map((part, i) => (away[i] && !left ? part : without(part, dates[i]!, date => (left && out(date)) || (!away[i] && free.includes(date)), today))) : each
    return all.some(part => part === null) ? line : all.join('\n') + line.slice(body.length)
  }).join('\n')
  return text === plainText(typed) ? typed : text
}

// "since Dec 14", "מה-14 עד היום", "החל מתחילת החודש": a start, and no other end than today or yesterday.
const NOW = String.raw`\s+(?:to|until|till|through|ו?עד)\s+(?:today|yesterday|now|היום|אתמול|עכשיו)(?![\p{L}\p{N}])`
const OPEN_DAYS = new RegExp(String.raw`${L}(?:(?:ו?החל|starting|beginning)\s+)?(?:${SINCE_EN}|${SINCE_HE})(?![\p{L}\p{N}]|[./:-]\d)(?:${NOW}|(?!(?:\s+(?:[לב]?(?:חודש|${HE_MONTHS})|(?:of\s+)?(?:${EN_MONTHS})|of\s+(?:the|this|last)\s+month))?${ITS_END}|\s+ל[-־]?\s?\d))`, 'giu')
const SAID_NOW = new RegExp(NOW + '$', 'iu'), ANY_END = /(?<!\p{L}|\d\s+)(?:to|until|till|through|ו?עד)\s+(?:ל?סוף|(?:the\s+)?end(?!\p{L})|(?:ה[-־]?\s?|the\s+)?\d{1,2}(?![\d:]|\s*(?:שע|h)))/iu
const A_NAME = new RegExp(`^(?:${EN}|${HE}|[א-ו]['׳]?)$`, 'iu')
/** Its first and its last day, or null when it has not begun or does not name a day. */
function openDays(words: string, today: string): [string, string] | null {
  const end = new RegExp(NOW, 'iu').exec(words)?.[0] ?? '', start = words.slice(0, words.length - end.length).replace(/^(?:ו?החל|starting|beginning)\s+/iu, '')
  const [, bare] = /(?:ה[-־]?\s?|(?:from|since)\s+(?:the\s+)?)(\d{1,2})(?:st|nd|rd|th)?$/iu.exec(start) ?? [], last = /\S+$/.exec(start)?.[0] ?? '', name = A_NAME.test(last) ? dayNumber(last) : -1
  const from = bare ? monthDay(bare, today) : name >= 0 && !/last|שעבר|הקודם/iu.test(start) ? shift(today, -((dow(today) - name + 7) % 7)) : openRange(start.replace(/(\d{1,2})\.(\d{1,2})(?=\.?\D*$|\.\d{2,4})/, '$1/$2').replace(/(\/\d{1,2})\.(?=\d)/, '$1/'), today)?.from, to = /yesterday|אתמול/iu.test(end) ? shift(today, -1) : today
  return from && from <= to ? [from, to] : null
}
const saidDays = ([from, to]: [string, string], hebrew: boolean) => (from === to ? written(from) : hebrew ? `מ-${written(from)} עד ${written(to)}` : `from ${written(from)} to ${written(to)}`)
// "מ-14/12 עד 17/12 8 שעות ביום גלים ו-4 שעות ביום אורנים": the 8 does not belong to the day in front of it.
const RUN_THEN_LENGTH = new RegExp(String.raw`^(\s*(?:(?:from|between)\s+|(?:מ|בין)\s*[-־]?\s?)?${MARKED}${TO}${MARKED})(?=\s+${AMOUNT}\s*(?:hours?|hrs?|שעות|שעה)(?!\p{L}))`, 'iu')
/** Nothing of the work: only the customer, the hours or how often. */
const besideName = (lead: string, today: string, routes: Route[]) => [lead.split(/[,;:]/).pop()!, lead.split(/[,;:]|\s+(?:and\s+|ו[-־]?(?=[\p{L}\d]))/u).pop()!].map(part => part.replace(EVERY_DAY, ' ').replace(/(?<=(?:שעות|שעה|שעתיים|דקות|hours?|hrs?|minutes?)\s+)(?:ל?ביום|ליום|a\s+day|per\s+day|daily)(?!\p{L})/giu, ' ')).some(p => !/[\p{L}\p{N}]/u.test(p) || onlyName(p, today, routes) || hasTime(p, today) || nameAndHours(p, today, routes))
/** "מאז 14.12 גלים 9-17, אורנים 13-17": an open start in front of several reports is written out, so that it counts for each of them, and so is one with "every workday". */
function openStarts(typed: string, today: string, routes: Route[]): string {
  const lines = plainText(typed).split('\n')
  const repeats = lines.some(line => new RegExp(EVERY_DAY.source, 'iu').test(cutNote(line).body))
  const several = repeats || lines.reduce((n, line) => n + spans(cutNote(line).body, HOURS).length, 0) > 1
  if (!routes.length) return typed
  const text = lines.map(line => {
    const { body } = cutNote(line)
    if (!line.startsWith(body) || detectReportIntent(body, today).kind !== 'create') return line
    const out = leavesOut(body, today)
    let one = false
    const said = body.replace(OPEN_DAYS, (all: string, ...m) => {
      const at = m.find(x => typeof x === 'number') as number, lead = body.slice(0, at), tail = body.slice(at + all.length)
      // "כתיבת קוד מה-14 עד היום" names both ends, so these are the days of the report when no other day is named.
      const lone = !DATED.test(lead) && !spans(withoutOut(lead + ' ' + tail, today), DAYS).length, closed = lone && SAID_NOW.test(all)
      // "מאז 14.12 גלים 9-17", "גלים מאז ה-14 9-17": with "מ-14.12" and "since Dec 14" one report is read further on.
      const since = lone && /^ו?מאז/u.test(all) && besideName(lead, today, routes)
      const days = out(at) || ANY_END.test(tail) || !(closed || since || (several && (repeats || PER_DAY.test(body) || besideName(lead, today, routes)))) ? null : openDays(all, today)
      one ||= days?.[0] === days?.[1] && !!days
      return days ? saidDays(days, /[א-ת]/.test(all)) : all
    })
    // On the first of a month "every day since the start of the month" is this one day.
    return (one ? said.replace(new RegExp(EVERY_DAY.source, 'giu'), ' ') : said).replace(RUN_THEN_LENGTH, '$1,') + line.slice(body.length)
  }).join('\n')
  return text === plainText(typed) ? typed : text
}

// "notes from the 20th", "נתונים מתחילת החודש", "המשך מאז 14.12": these have a date of their own.
const DATED = /(?:follow(?:ing|ed)?[\s-]*up|continu\p{L}*|carr(?:y|ied)\s+over|leftovers?|summar(?:y|ies)|notes?|minutes|data|reports?|logs?|files?|tickets?|issues?|bugs?|changes|e?-?mails?|invoices?|numbers|results|requests?|meetings?|backlog|release|(?:ה?המשך|המשכתי|ה?השלמ(?:ה|ת|ות)|ה?סיכו?מ?(?:ום|י|ים)?|ה?נתונ(?:ים|י)|ה?דוח(?:ות)?|דו"ח|ה?קבצים|ה?מיילים|ה?פגיש(?:ה|ות|ת)|ה?חשבוניו?ת|ה?לוגים|ה?תקל(?:ה|ות)|ה?באגים|ה?שינויים|ה?תוצאות|ה?פני(?:יה|יות|ות)|ה?קריאות|ה?משימות|ה?בקשות|ה?גרסה))\s*$/iu
const FROM_TO = new RegExp(String.raw`${L}(?:(?:from|between)\s+|(?:מ|בין)\s*[-־]?\s?)(${MARKED})${TO}(${MARKED})`, 'iu')
/** "כתיבת קוד מ-29.11 ל-3.12": days, or what the work is about? It can also be an upgrade from one version to another. */
export function saidRun(comment: string, today: string): { said: string; from: string; to: string } | null {
  const m = FROM_TO.exec(comment), [from, to] = [m?.[1], m?.[2]].map(day => (day ? anchor(day.replace(/^(\D*\d{1,2})\.(\d{1,2})$/, '$1/$2'), today) : null))
  return m && from && to && from < to && to <= today && !DATED.test(comment.slice(0, m.index)) ? { said: m[0].trim(), from, to } : null
}
/** "Acme 9-17 design since Dec 14": every day from then on, or words of the work? Asked only when it would be more than the day of the report. */
export function openStart(comment: string, day: string, today: string): { said: string; from: string } | null {
  for (const m of comment.matchAll(OPEN_DAYS)) {
    const at = m.index ?? 0, days = openDays(m[0], today)
    if (days && days[0] < day && shift(days[0], 1) < today && !DATED.test(comment.slice(0, at)) && !(MOVED.test(comment.slice(0, at)) && /^\s*(?:ל[-־]?\s?[\p{L}\d]|(?:to|until|till|ו?עד)\s)/iu.test(comment.slice(at + m[0].length)))) return { said: m[0].trim(), from: days[0] }
  }
  return null
}

const LONE_DAY = new RegExp(String.raw`(?<![\p{L}\p{N}_./:-])${BARE}(?:${AND}(?:${BARE}|\d{1,2}${NTH}?${NO_DAY}))*`, 'giu')
// "on the 3rd floor", "the 2nd release": a number that counts things.
const COUNTED = /^\s+(?:floor|part(?:y|ies)?|level|line|page|slide|screen|row|column|step|item|stage|phase|sprint|quarter|half|week|month|year|day|time|place|round|attempt|iteration|version|release|draft|edition|build|milestone|test|run|try|copy|class|grade|street|avenue|century)(?!\p{L})/iu
/** "Acme 9-17 design on the 14th", "ב-20 וב-22": the day of the report, or words of the work? Not a day that is still to come. */
export function loneDay(comment: string, day: string, today: string): { said: string; dates: string[] } | null {
  for (const m of comment.matchAll(LONE_DAY)) {
    const at = m.index ?? 0, all = m[0].match(/\d+/g)!, [n] = all, dates = all.map(one => monthDay(one, today)).filter((date): date is string => !!date && date <= today), after = comment.slice(at + m[0].length)
    // Without "on" or "ב-" it can count things: "הספרינט ה-14", "2nd draft".
    const counts = !/^on\s|^ו?ב/iu.test(m[0]) && (Number(n) < 11 || /(?<!\p{L})ה\p{L}+\s*$/u.test(comment.slice(0, at)))
    // "from the 20th" is a start, and those are told apart above.
    // "until the 31st" is an end. Alone beside the hours it has to say more, and behind words of the work it is one of them.
    const until = /^(.*?)\s*((?:until|till|through|ו?עד)\s+)$/isu.exec(comment.slice(0, at))
    if (until && !until[1].trim() && !after.trim()) return { said: until[2] + m[0].trim(), dates: [] }
    if (until) continue
    if (dates.length && (all.length > 1 || dates[0] !== day) && !counts && !/^(?:from|since)\s|^ו?מ/iu.test(m[0]) && !COUNTED.test(after) && !THINGS.test(after)) return { said: m[0].trim(), dates: dates.length < all.length ? [] : [...new Set(dates)] }
  }
  return null
}

/** A day with its year is one date for every step behind this: "Dec 14, 2026". */
const oneDates = (typed: string, today: string) => typed.split('\n').map(line => { const { body } = cutNote(line); return line.startsWith(body) ? namedYears(body, today) + line.slice(body.length) : line }).join('\n')
/** The first steps of the reader: every report on a line of its own, and every run with its end. */
export const openLines = (typed: string, today: string, selected: string, routes: Route[]) => untilEnd(ownLines(openStarts(dayToDay(weeksOut(oneDates(unnumbered(typed), today), today, routes), today, routes), today, routes), today, routes), today, selected, routes)

const JOINED = /^[\s,]*(?:(?:and|also|&)\s+|ו?גם\s+)?/iu, ONE_MORE = new RegExp(String.raw`^[\s,]*(?:(?:and|&)\s+|ו[-־]?\s?)\d{1,2}${NTH}?(?![\p{L}\p{N}%]|[.:/-]\d|${UNITS})`, 'iu'), THINGS = /^\s+[\p{L}"״']+(?:ים|ות|s)(?!\p{L})/iu
const ABSENCE = new RegExp(String.raw`^[\s,.;]*(?:(?:and|also|ו?גם)\s+)?(?:(?:${FULL})\s+(?:of\s+)?)?${LEAVE.source}\s+(?:${DAYS.source})[\s.,;]*$`, 'iu')
/** "גלים 9-17 13.12, חצי יום חופש 14.12": a comment that is nothing but an absence with a day was meant as one more report. */
export const lostAbsence = (comment: string) => (ABSENCE.test(comment) ? comment.replace(/^[\s,.;]+|[\s,;]+$/g, '') : null)
/** Days that nothing has read stand at the front of a comment: "and 22", "ומה-6 עד ה-8 תכנון", or are all of it: "ימים א-ג". Behind "note:" they are typed so. */
// "vacation on Thursday, Acme 9-17 the rest of the week": which days those are is not said. "planning the rest of the week" is work.
const THE_REST = /(?<![\p{L}\p{N}])(?:(?:(?:for|on|during|all)\s+)*(?:the\s+)?(?:rest\s+of\s+(?:(?:the|this|last)\s+)?(?:week|month|days)|(?:other|remaining)\s+days)|ו?[בל]?(?:כל\s+)?(?:שאר|יתר)\s+ה?(?:שבוע|חודש|ימים))(?![\p{L}\p{N}])/iu
export function theRest(comment: string, today: string, routes: Route[]): string | null {
  const said = THE_REST.exec(comment)?.[0], other = said ? comment.replace(said, ' ') : ''
  return said && (!/[\p{L}\p{N}]/u.test(other) || onlyName(other, today, routes)) ? said : null
}
export function leftDays(comment: string, today: string): string | null {
  const front = JOINED.exec(comment)![0], day = [...comment.matchAll(DAYS)][0], end = day ? (day.index ?? 0) + day[0].length : 0, one = ONE_MORE.exec(comment)?.[0]
  if (one && !THINGS.test(comment.slice(one.length))) return one.trim()
  // "20.12 גלים": a day of these weeks, and no amount.
  const date = day && (day.index ?? 0) === front.length && /^\d{2}[./]\d{1,2}$/.test(day[0].trim()) && Number(day[0].slice(0, 2)) > 12 ? anchor(day[0].trim().replace('.', '/'), today) : null
  if (date && date > shift(today, -40) && date < shift(today, 20)) return comment.slice(0, end).trim()
  // "1.5" may be anything, and "this week" says nothing against the days beside it.
  if (!day || (day.index ?? 0) !== front.length || THINGS.test(comment.slice(end)) || (!/[\p{L}&]/u.test(front) && /^(?:\d{1,2}\.\d{1,2}|(?:this|last|next)\s+\p{L}+|ה?(?:שבוע|חודש)(?:\s+\p{L}+)?)$/iu.test(day[0].trim()))) return null
  return /[\p{L}&]/u.test(front) || /^ו(?![א-ת]*(?:יום|ימי))/u.test(day[0]) || !/[\p{L}\p{N}]/u.test(comment.slice(end)) ? comment.slice(0, end).trim() : null
}

// "Acme 9-12 Dec 13-16": the hours of 13–16 December, or 9–12 December from 13 to 16. "1-5 Dec 9-17", "13-17 Dec 9-17" and "9-17 Dec 13-24" are clear.
const TWO_WAYS = new RegExp(String.raw`(?<![\p{L}\p{N}./:-]|\d\s*(?:,|&|and)\s*)(\d{1,2})(?:\s*[-–—]\s*|\s+(?:to|until|till)\s+)(\d{1,2})\s+(${EN_MONTHS})\s+(\d{1,2})\s*[-–—]\s*(\d{1,2})(?![\p{L}\p{N}/:%]|\.\d|\s*(?:h(?:ou)?rs?|h|min|[ap]\.?m)(?![a-z]))`, 'giu')
// "Acme 9-12 December report": the hours of today's work on that report, or four whole days. "9-12 December design" are days.
const OF_MONTH = new RegExp(String.raw`(?<![\p{L}\p{N}./:-])(\d{1,2})\s*[-–—]\s*(\d{1,2})\s+(${EN_MONTHS})(?=\s+(?:reports?|invoic\w+|billing|payroll|salar\w+|budgets?|clos(?:e|ing)|summar\w+|plan(?:s|ning)?|forecasts?|roadmaps?|newsletters?|numbers|figures|data|releases?|targets?|goals?|timesheets?|expenses?|statements?|results?|review)(?!\p{L}))`, 'iu')
const timed = (t: ReturnType<typeof parseSmartTime>) => !!t.from || t.durationMinutes != null || t.fullDay
/** What can be read in two ways, as it was typed, and how to write it so that it cannot. */
export function twoWays(body: string, today: string): { said: string; write: string } | null {
  for (const [said, a, b, month, c, d] of body.matchAll(TWO_WAYS)) {
    const [from, to, first, last] = [a, b, c, d].map(Number)
    if (from > 6 && from < to && to < 21 && first > 0 && first < last && last < 24 && !(from === first && to === last) && !(from > 12 && first > 6 && first < 13)) return { said, write: `Write the days as "from ${month} ${c} to ${month} ${d}" or "from ${month} ${a} to ${month} ${b}".` }
  }
  const m = OF_MONTH.exec(body), from = Number(m?.[1]), to = Number(m?.[2])
  return m && from > 6 && from < to && to < 21 && ![body.slice(0, m.index).split(/[,;]/).pop()!, `${body.slice(0, m.index).split(/[,;]/).pop()} ${body.slice(m.index + m[0].length).split(/[,;]/)[0]}`].some(part => timed(parseSmartTime(part, today))) && !leaveRequest(body)
    ? { said: m[0], write: `Write the days as "from ${m[3]} ${from} to ${m[3]} ${to}", or the hours as "${from}:00-${to}:00".` } : null
}
