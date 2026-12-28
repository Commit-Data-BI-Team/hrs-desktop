import { detectReportIntent } from './reportEditDraft'
import { aside, AND, behindWork, dayNumber, EN, EXCEPT, HE, hasTime, leavesOut, LETTER, nameAndHours, numbered, onlyName, ownDay, withoutOut, written } from './smartDayLists'
import { niceRange } from './niceDates'
import { namesCustomer, type Route } from './smartLog'
import { workWord } from './smartNames'
import { cutNote, plainText } from './smartNote'
import { anchor, datedLine, dow, EN_MONTHS, HE_MONTHS, shift } from './smartPlan'
import { readFill } from './smartSeries'
import { parseSmartTime } from './smartTime'

// "Sun–Thu Acme 9–17", "ימים א-ה", "ביום שלישי": days by their name, written out as dates before anything else reads the
// sentence. Hours are reported afterwards, so a name means the last such day up to today. A weekday can also be a word
// of the work ("שני דוחות", "prep for Sunday"), so it counts only where the day of a report stands: beside its hours,
// or with nothing but the customer around it. Everything else stays exactly as it was typed.

type Week = { label: string; answer: string }
type Question = { question: string; choices: Week[] }
export type Weekdays = { text: string } | Question
/** days = the weekdays in the text, as typed, that were read as the last such day. */
type Dated = { text: string; days?: number[] } | Question
function whichWeek(today: string, from: number, to: number): Question {
  const sunday = shift(today, -dow(today)), span = (add: number) => niceRange(shift(sunday, from + add), shift(sunday, to + add))
  return { question: 'Which week do you mean?', choices: [
    { label: `This week, ${span(0)}`, answer: 'this week' }, { label: `Last week, ${span(-7)}`, answer: 'last week' }
  ] }
}

const L = String.raw`(?<![\p{L}\p{N}])`, R = String.raw`(?![\p{L}\p{N}'׳])`
const TO = String.raw`\s*(?:[-–—־]|(?:to|until|till|through|thru)\s|עד\s)\s*`
// Both ends are days, so a run is never a word of the work. Bare letters are days only right after the customer:
// "סעיפים א-ה" are chapters.
const RUN = new RegExp(String.raw`(?:${L}(?:(?:from|on)\s+)?(?:last\s+(?=\S+\s+(?:to|until|till|through)\s))?(${EN})${TO}(${EN})${R}|${L}[מב]?(?:ימים\s+|ימי\s+|יום\s+)?(${HE})${TO}(?:יום\s+)?(${HE})${R}|${L}(?:([מב]?(?:ימים|ימי|יום)\s+)|(?!ב\s?[-־]\s?(?:יום\s+[א-ו]|[א-ו]['׳])))(${LETTER})${TO}(?:יום\s+)?(${LETTER})${R})(?:\s+(הבא|הקרוב|שעבר|הקודם|האחרון)${R})?`, 'giu')
export const WEEK = new RegExp(String.raw`${L}(?:(?:of\s+|in\s+)?(this|last|previous|next)\s+week|ב?ה?שבוע\s+(הזה|שעבר|הקודם|האחרון|הבא)|(השבוע))${R}`, 'iu')
export const weekOf = (said: RegExpExecArray | null) => { const which = said && (said[1] ?? said[2] ?? 'this').toLowerCase(); return !which ? null : /^(?:this|הזה)$/.test(which) ? 0 : /^(?:next|הבא)$/.test(which) ? 7 : -7 }
// "next Tuesday", "יום שלישי שעבר" are read elsewhere; "every Tuesday" and "ימי שלישי" repeat.
const ONE = new RegExp(String.raw`(?<!(?:next|last|this|past|every|each|until|till|since|from|except|skip|not|כל|ימי|עד|בלי|ללא|לא|חוץ|למעט|מלבד)\s+)${L}(?:(on\s+)?(${EN})(?:['’]s)?|(ו?ב?[-־]?יום(?:\s+|[-־])|ו?ב[-־](?=[א-ו]['׳]))(${HE}|${LETTER})|(ו?ב?)(${HE}|[א-ו]['׳](?=\s+\d|\s*,?\s*ו?ב?[-־]?[א-ו]['׳]\s)))${R}(?!\s+(?:הבאה?|הקרובה?|הקודם|הקודמת|שעברה?|האחרון|האחרונה|[לב]חודש|לציון|week)(?![\p{L}\p{N}]))`, 'giu')
const AWAY = new RegExp(String.raw`${L}(?:(last|next)\s+(${EN})|ו?ב?(?:יום\s+(${HE}|${LETTER})|(${HE}|[א-ו]['׳]))\s+(שעבר|הקודם|האחרון|הבא|הקרוב))(?![\p{L}\p{N}])`, 'iu')
const BETWEEN = /^\s*(?:,|&|\+|and|ו[-־]?)?\s*$/iu
// "ימים א, ג ו-ה", "ימים א ג ה": letters after "ימים" are days as well.
const LETTERS = new RegExp(String.raw`(?<!\p{L})ב?ימים?\s+(${LETTER}(?:(?:${AND}|\s+)${LETTER})+)${R}`, 'giu')
// "מיום ראשון עד היום", "since Monday": a run that begins on the last such day.
const NOW = String.raw`(?:today|yesterday|היום|אתמול)`
const SINCE = new RegExp(String.raw`(?:${L}(?:from|since|starting(?:\s+(?:from|on))?)\s+(${EN})|${L}(?:החל\s+)?מ(?:אז\s+)?[-־]?\s?(?:יום\s+)?(${HE}))${R}(?!${TO}(?!${NOW}))`, 'iu')
const TO_NOW = new RegExp(String.raw`^${TO}${NOW}(?![\p{L}\p{N}])`, 'iu')
// "מתחילת השבוע" on a Sunday, "since the start of the month" on the 1st: today, and nothing before it.
const OPENED = new RegExp(String.raw`${L}(?:(?:from|since)\s+the\s+(?:start|beginning)\s+of\s+(?:the|this)\s+(?:week|month)|(?:החל\s+)?מתחילת\s+ה(?:שבוע|חודש))${R}(?!${TO}(?!${NOW}))`, 'iu')
// "Mon/Tue/Wed"
const SLASHED = new RegExp(String.raw`(?<![\p{L}\p{N}/])(?:${EN}|${HE})(?:\s*/\s*(?:${EN}|${HE}))+(?![\p{L}\p{N}/])`, 'giu')
const SHORT = /^(?:Sun|Mon|Tues?|Wed|Thu(?:rs?)?|Fri|Sat)$/, EN_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const BOUND = /(?<![\p{L}\p{N}])(?:for|to|into|before|after|about|of|from|by|until|till|since|with|or|the|a|an|than|not|no|vs|re|per|via|as|but|except|every|each|next|last|this|around|towards?)[\s:]*$/iu
/** sure = "ביום שלישי", "on Tuesday": a day and nothing else. */
type Found = { at: number; end: number; day: number; sure: boolean }

const ITS_DATE = String.raw`\d{1,2}[/.]\d{1,2}(?:[/.](?:20)?\d{2})?(?![\d/.])|\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:${EN_MONTHS})(?![a-z])|\d{1,2}\s+[בל]?(?:${HE_MONTHS})|(?:${EN_MONTHS})\s+\d{1,2}(?:st|nd|rd|th)?(?![\p{L}\p{N}])|\d{1,2}\s+[לב]חודש`
const ITS_NAME = String.raw`(?:(?:on\s+)?(?:${EN})|ו?ב?יום\s+(?:${HE}|[א-ו]['׳]?)|ב?(?:${HE}|[א-ו]['׳]))`
// "every Tuesday 1/12-31/12" is no Tuesday with its date.
const AHEAD = new RegExp(String.raw`(?<![\p{L}\p{N}]|(?:כל|every|each)\s+(?:יום\s+)?|ימי\s+)(${ITS_NAME})(?![\p{L}\p{N}'׳])(\s*,?\s*\(?(?:(?:ב|ה)[-־]?\s*|the\s+)?)(${ITS_DATE})`, 'giu')
const BEHIND = new RegExp(String.raw`(?<![\p{L}\p{N}./])(${ITS_DATE})(\s*,?\s*)\(?(${ITS_NAME})\)?(?![\p{L}\p{N}'׳])`, 'giu')
function withDate(text: string, today: string) {
  const agrees = (name: string, date: string) => { const d = anchor(date.replace(/^(\d{1,2}[/.]\d{1,2})[/.]\d+$/, '$1').replace(/\s+of\s+/i, ' '), today); return !!d && dow(d) === dayNumber(name.replace(/^on\s+/i, '').replace(/^ו?ב?יום\s+/u, '').replace(/^ב/u, '')) }
  return text.replace(AHEAD, (all: string, name: string, gap: string, date: string) => (agrees(name, date) ? ' ' + gap.replace(/^\s*,?\s*/, '') + date : all)).replace(BEHIND, (all: string, date: string, _gap: string, name: string) => (agrees(name, date) ? date + ' ' : all))
}

const DAYS = String.raw`(?:(?:ב?ימים\s+)?(?:${EN}|${HE}|${LETTER})(?:(?:${AND}|${TO})(?:${EN}|${HE}|${LETTER}))+)`
const BEHIND_WORK = new RegExp(String.raw`${L}(${DAYS})${R}(?=\s*[.!]?\s*$|\s*,?\s+(?:[01]?\d|2[0-3])(?::[0-5]\d)?\s*[-–—]\s*(?:[01]?\d|2[0-3])(?![\d./]))`, 'iu')
// "שלב ראשון ושני", "סעיפים א-ה", "prep for Sunday and Monday": the names belong to the word in front of them.
const BELONGS = /(?<![\p{L}\p{N}])(?:[בלמהו]{0,2}(?:שלב(?:ים)?|סעיפ(?:ים)?|סעיף|פרק(?:ים)?|חלק(?:ים)?|נספח(?:ים)?|ספרינט(?:ים)?|גרס(?:ה|אות)|סבב(?:ים)?|רבעון|כית(?:ה|ות)|קבוצ(?:ה|ות)|קומ(?:ה|ות)|טופס|טפסים|דרג(?:ה|ות)|סדר(?:ה|ות)|קו(?:וים)?|אזור(?:ים)?|ימי|של|על|לגבי|עבור|לקראת|עם|כל|חוץ|למעט|מלבד|בלי|ללא)|for|of|about|with|on|every|each|except|without|besides|not|excluding)\s+(?:the\s+)?$/iu

// "all days this week", "daily this week", "כל ימי השבוע", "ימי עבודה השבוע": the week itself.
const ALL_WEEK = /(?<![\p{L}\p{N}])(?:(?:on\s+)?(?:all\s+(?:the\s+)?(?:(?:work|week|business\s+|working\s+)?days)|(?:work|week|business\s+|working\s+)days|daily)\s+(?:of\s+)?(?=(?:this|last)\s+week(?![\p{L}\p{N}]))|ב?(?:כל\s+)?ימי\s+(?:ה?עבודה\s+|ה?חול\s+)?(?:של\s+)?(?=ה?שבוע(?![\p{L}\p{N}])))/giu
const allWeek = (body: string) => body.replace(ALL_WEEK, words => (/[א-ת]/.test(words) ? 'כל יום ' : 'every day '))
const LETTERS_FIRST = new RegExp(String.raw`^\s*([א-ו]['׳](?:${AND}[א-ו]['׳])*)\s+(?=\p{L})`, 'u')

function line(typed: string, today: string, routes: Route[], every: number | null): Dated {
  const { body } = cutNote(typed), whole = typed.startsWith(body)
  const plain = whole ? allWeek(body) + typed.slice(body.length) : typed, got = daysOf(plain, today, routes, every)
  if ('question' in got || !whole || got.text !== plain) return got
  // "א' לביא 9-12", "א' וג' לביא 9-12": letters in front of the customer are its days.
  const front = LETTERS_FIRST.exec(body), named = (text: string) => [1, 2, 3].some(n => namesCustomer(text.trim().split(/\s+/).slice(0, n).join(' '), routes))
  let moved = front && named(body.slice(front[0].length)) ? (front[1].length > 2 ? 'ימים ' : 'יום ') + body.trimStart() : ''
  // "אפיון דוחות א-ה 9-17", "9-17 data model Sun, Tue and Thu": several days behind the work, right before the hours or at the end.
  const list = moved ? null : BEHIND_WORK.exec(body)
  if (list) {
    const before = body.slice(0, list.index), rest = before + ' ' + body.slice(list.index + list[0].length), t = parseSmartTime(rest, today)
    if (((t.from && t.to) || t.durationMinutes !== null || t.fullDay) && !t.date && !t.warnings.length && namesCustomer(rest, routes) && !BELONGS.test(before)
      && !onlyName(before, today, routes) && !nameAndHours(before, today, routes) && datedLine(rest, today, routes).line === rest && detectReportIntent(rest, today).kind === 'create')
      moved = (/^[א-ו]['׳]?(?!\p{L})/u.test(list[1]) ? 'ימים ' : '') + list[1] + ' ' + rest.trim()
  }
  const again = moved ? daysOf(moved + typed.slice(body.length), today, routes, every) : got
  return 'question' in again || again.text !== moved + typed.slice(body.length) ? again : got
}

// "Monday Acme 9-12 design last week, Orchid Labs 13-17": behind the hours and words of the work the week can be one of them. "… on Monday last week" cannot,
// and "Sunday and Thursday Acme 9-12 design last week" are the days of that week.
const NAMED = String.raw`(?:(?:on\s+)?(?:${EN})|ב?(?:יום\s+)?(?:${HE}|[א-ו]['׳]?))`
const beside = (lead: string, rest: string) => new RegExp(`(?<![\\p{L}\\p{N}])${NAMED}(?:\\s+(?:של|of))?[\\s,]*$`, 'iu').test(lead) || new RegExp(`^[\\s,]*${NAMED}(?![\\p{L}\\p{N}])`, 'iu').test(rest)
function ofTheWork(lead: string, rest: string, today: string, routes: Route[]) {
  if (beside(lead, rest)) return false
  // "גלים השבוע 9-12 חוץ מיום שני, אורנים ביום שני 13-17": that week is the run of the first customer.
  if (leavesOut(lead + rest, today)() && entries(withoutOut(lead + rest, today), today).length > 1) return true
  return (lead.match(ONE) ?? []).length < 2 && lead.search(RUN) < 0 && behindWork(lead, today, routes)
}

function daysOf(typed: string, today: string, routes: Route[], every: number | null): Dated {
  // "every Tue", "this Mon" are asked about like "every Tuesday".
  const head = cutNote(typed).body, plain = withDate(head, today).replace(/(?<=(?<![\p{L}\p{N}])(?:this|every|each)\s+)(?:Sun|Mon|Tues?|Wed|Thu(?:rs?)?|Fri|Sat)(?![\p{L}\p{N}])/gu, name => EN_DAYS[dayNumber(name)])
  if (plain !== head && typed.startsWith(head)) typed = plain + typed.slice(head.length)
  const { body: whole } = cutNote(typed), note = typed.slice(whole.length), sunday = shift(today, -dow(today))
  const opened = OPENED.exec(whole), start = opened && (/week|שבוע/iu.test(opened[0]) ? sunday : today.slice(0, 8) + '01'), body = start === today ? whole.replace(OPENED, () => 'since ' + EN_DAYS[dow(today)]) : whole
  const any = WEEK.exec(body), said = any && ofTheWork(body.slice(0, any.index), body.slice(any.index + any[0].length), today, routes) ? null : any, week = weekOf(said) ?? every
  const spare = (!said ? body : body.slice(0, said.index) + ' ' + body.slice(said.index + said[0].length))
    .replace(SLASHED, (list: string) => list.replace(/\s*\/\s*/g, ', '))
    .replace(LETTERS, (_: string, list: string) => (list.split(new RegExp(`(?:${AND}|\\s+)(?=${LETTER})`, 'iu'))).map(day => 'יום ' + day).join(', '))
  const back = (day: number) => shift(sunday, day + (week ?? (day > dow(today) ? -7 : 0)))

  const nameOnly = (part: string) => onlyName(part, today, routes)
  // Nothing but the customer and the hours.
  const near = (part: string) => nameOnly(part) || hasTime(part, today) || nameAndHours(part, today, routes)

  // "last Tuesday", "יום שלישי שעבר", "last Sunday to last Tuesday"
  const JOIN = String.raw`\s*(?:,|and|to|until|till|through|[-–—]|ו?עד|ו)\s*`
  const far = !said ? [...spare.matchAll(new RegExp(AWAY.source, 'giu'))].filter((m, i, all) => !i || new RegExp(`^${JOIN}$`, 'iu').test(spare.slice((all[i - 1].index ?? 0) + all[i - 1][0].length, m.index) + (/^ו/u.test(m[0]) ? 'ו' : ''))) : []
  const then = far[far.length - 1], behind = then ? spare.slice((then.index ?? 0) + then[0].length) : ''
  if (then && near(spare.slice(0, far[0].index)) && !new RegExp(String.raw`^${JOIN}(?:יום\s+)?(?:${EN}|${HE}|${LETTER}|today|yesterday|היום|אתמול)(?![\p{L}\p{N}])`, 'iu').test(behind)) {
    let others = '', out = '', end = 0
    for (const m of far) {
      const day = dayNumber(m[2] ?? m[3] ?? m[4]), next = /^(?:next|הבא|הקרוב)$/iu.test(m[1] ?? m[5]), gap = spare.slice(end, m.index).replace(/\s+[-–—]\s*$/u, end ? ' - ' : ', ') + (end && /^ו/u.test(m[0]) ? ',' : '')
      others += gap; out += `${gap} ${written(shift(today, next ? (day - dow(today) + 7) % 7 || 7 : -((dow(today) - day + 7) % 7 || 7)))} `
      end = (m.index ?? 0) + m[0].length
    }
    others += ' ' + behind
    if (far.length > 1 || (!parseSmartTime(others, today).date && datedLine(others, today, routes).line === others)) return { text: out + behind + note }
  }

  let open: [number, number] | null = null, runs = 0
  const inRuns: number[] = []
  const text = spare.replace(RUN, (all: string, ...m: (string | undefined)[]) => {
    const [from, to] = [m[0] ?? m[2] ?? m[5], m[1] ?? m[3] ?? m[6]].map(name => dayNumber(String(name)))
    // Days to leave out are days of the run, whichever week it is.
    if (from < 0 || from >= to || EXCEPT.test(spare.slice(0, Number(m[8]))) || (m[5] && !m[4] && !near(spare.slice(0, Number(m[8]))))) return all
    runs++
    // "עד יום חמישי הבא", "… שעבר": the run that ends on the next or on the previous such day, never today.
    const away = m[7] && (/^ה(?:בא|קרוב)$/u.test(m[7]) ? ((to - dow(today) + 7) % 7 || 7) : -((dow(today) - to + 7) % 7 || 7))
    // This week's run is not over yet: it can be this one or the one before.
    if (!away && week === null && dow(today) >= from && dow(today) < to) open = [from, to]
    if (!away) inRuns.push(from, to)
    const end = away ? shift(today, away) : back(to)
    return ` ${written(shift(end, from - to))} - ${written(end)} `
  })
  if (open) return whichWeek(today, open[0], open[1])
  // "ימים א-ה חוץ מיום שלישי": now that the run has dates, the day to leave out can be found in it.
  if (runs) return { text: numbered(text, today, routes) + note, days: week === null ? inRuns : [] }

  const words = (part: string) => [...part.matchAll(/\S+/g)].map(m => [m.index ?? 0, (m.index ?? 0) + m[0].length] as const)
  const hoursFirst = (part: string) => words(part).slice(0, 5).some(([, end]) => hasTime(part.slice(0, end), today))
  const hoursLast = (part: string) => words(part).slice(-5).some(([at]) => hasTime(part.slice(at), today))
  // What stands between the day and its hours, or everything that follows when no hours do.
  const beforeHours = (part: string) => part.slice(0, words(part).find(([at]) => hoursFirst(part.slice(at)))?.[0] ?? part.length)

  const since = SINCE.exec(spare), first = since ? dayNumber(since[1] ?? since[2]) : -1
  if (since && first >= 0 && detectReportIntent(spare, today).kind === 'create') {
    const lead = spare.slice(0, since.index), rest = spare.slice(since.index + since[0].length)
    // "notes from Sunday" are words of the work.
    if (TO_NOW.test(rest) || (near(lead) && (hoursFirst(rest) || nameOnly(beforeHours(rest))))) {
      const from = said ? back(first) : shift(sunday, first - (first > dow(today) ? 7 : 0))
      return { text: from === today ? `${lead}${written(today)}${rest.replace(TO_NOW, ' ')}${note}` : `${lead}${/[א-ת]/.test(since[0]) ? 'מ-' : 'from '}${written(from)}${rest}${note}` }
    }
  }

  const found = [...spare.matchAll(ONE)].map((m): Found => {
    const [all, on, en, day, he, , bare] = m
    // "ימים ראשון ושלישי": the word in front belongs to the days.
    const ahead = /(?<!\p{L})ב?ימים\s+$/u.exec(spare.slice(0, m.index))?.[0].length ?? 0, at = (m.index ?? 0) - ahead + (/^ו/u.test(all) ? 1 : 0)
    return { at, end: (m.index ?? 0) + all.length, day: dayNumber(en ?? he ?? bare), sure: Boolean(on || day || ahead) }
  }).filter(f => f.day >= 0)
  // "ראשון, שלישי וחמישי" is one answer to "when", so it is judged as one.
  const groups: Found[][] = []
  for (const f of found) {
    const last = groups[groups.length - 1], before = last?.[last.length - 1]
    if (before && BETWEEN.test(spare.slice(before.end, f.at))) last.push(f)
    else groups.push([f])
  }
  // "תשנה את הדיווח של יום שלישי ל-9-11", "change Tuesday's report to 9-11": the day of the report that changes.
  const change = groups.length > 0 && detectReportIntent(spare, today).kind !== 'create', fill = groups.length > 0 && !!readFill(spare, today)
  const single = !parseSmartTime(found.reduceRight((text, f) => text.slice(0, f.at) + ' ' + text.slice(f.end), spare), today).warnings.length
  const stands = (group: Found[]) => {
    const lead = spare.slice(0, group[0].at), rest = spare.slice(group[group.length - 1].end)
    if (change) return group.length < 2 && /^\s*\S*\s*$|(?:^|\s)(?:של|את|of|from|the|on)\s+$/iu.test(lead) && (group[0].sure || /day(?:['’]s)?$/iu.test(spare.slice(group[0].at, group[0].end)))
    // "Sun, Tue and Thu" are days; "שלב ראשון ושני" is not, so Hebrew names in a row need the customer or the hours before them.
    const said = spare.slice(group[0].at, group[group.length - 1].end)
    // "תשלים חוסרים בגלים ביום שלישי"
    if (fill && group.some(f => f.sure)) return true
    if ((group.some(f => f.sure) || (group.length > 1 && /[a-z]/i.test(said))) && (nameOnly(lead) || hoursFirst(rest) || hoursLast(lead))) return true
    if (group.length > 1 && near(lead)) return true
    // "גלים 9-12 ראשון תכנון", "גלים תכנון 9-12 בראשון ובשני": right behind the hours. "9-12 שני דוחות" counts them.
    if (/[א-ת]/.test(said) && hoursLast(lead) && !(group.length < 2 && /שני$/u.test(said) && /^\s+[\p{L}"״']+(?:ים|ות)(?!\p{L})/u.test(rest))) return true
    // "Acme design 9-17 Tue", "Acme design Tuesday 9-17": one report, so the day is its own. Not in "a call before Tuesday 9-17".
    if (single && /[a-z]/i.test(said) && !BOUND.test(lead) && ((hoursLast(lead) && !/^[^,;]*[\p{L}\p{N}]/u.test(rest)) || hasTime(rest.split(/[,;]/)[0], today))) return true
    if (!/[\p{L}\p{N}]/u.test(rest)) return near(lead)
    if (new RegExp(String.raw`^ו?ב(?:[-־]|${HE}|[א-ו]['׳])`, 'u').test(said) && hoursFirst(rest)) return true
    if (!nameOnly(lead)) return false
    const gap = beforeHours(rest).replace(/(?<!\p{L})(?:ב?בוקר|ב?צהריים|ב?ערב|ב?לילה|אחה["״]?צ|אחרי\s+ה?צהריים|morning|noon|afternoon|evening)(?!\p{L})/giu, ' '), next = /[\p{L}\p{N}"״']+/u.exec(gap)?.[0]
    const counts = group.length < 2 && !!next && /שני$/u.test(said) && !namesCustomer(next, routes) && (/(?:ים|ות)$/u.test(next) || workWord(next))
    if (!/[\p{L}\p{N}]/u.test(lead) && next && !counts && words(gap).slice(0, 4).some(([, e]) => /[\p{L}\p{N}]/u.test(gap.slice(0, e)) && nameOnly(gap.slice(0, e)))) return true
    // "שני דוחות", "בשני פרויקטים" count things, "שני נויה" is Monday.
    return !next || (nameOnly(gap) && !(group.length < 2 && /שני$/u.test(spare.slice(group[0].at, group[0].end)) && !namesCustomer(next, routes) && (/(?:ים|ות)$/u.test(next) || workWord(next))))
  }
  const own = groups.filter(stands)
  // "Acme 9-17 Tue design", "Acme 9-17 design Mon": the day, or a word of the work? "Tuesday" is asked about, and so is its short form.
  const ownDate = own.length > 0 || !!parseSmartTime(spare, today).date || datedLine(spare, today, routes).line !== spare
  const short = ownDate ? undefined : found.find(f => SHORT.test(spare.slice(f.at, f.end)) && !BOUND.test(spare.slice(0, f.at)) && (f.day < 6 || hoursLast(spare.slice(0, f.at)) || !/[\p{L}\p{N}]/u.test(spare.slice(f.end))))
  if (short) return { text: spare.slice(0, short.at) + EN_DAYS[short.day] + spare.slice(short.end) + note }
  if (own.length !== 1) return { text: typed }
  // Beside a date of its own ("yesterday …") the weekday is a word of the work.
  const [group] = own, rest = spare.slice(0, group[0].at) + ' ' + spare.slice(group[group.length - 1].end)
  const other = datedLine(rest, today, routes)
  if (other.unread || other.line !== rest || parseSmartTime(rest, today).date) return { text: typed }
  const days = Array.from(new Set(group.map(f => written(back(f.day)))))
  // Several days go in front, so all of them share the hours and the words of this entry.
  const dated = days.length > 1 ? days.join(', ') + ' ' + rest.trim() : spare.slice(0, group[0].at).replace(/\s+[-–—]\s*$/u, ', ') + ' ' + days[0] + ' ' + spare.slice(group[0].end)
  // Another weekday in the words of the work ("Tuesday Acme 9-11, prep for Sunday") still needs a look at the date. Hours of a second customer
  // ("ביום חמישי גלים 9-12, אורנים 13-17") do not.
  const unclear = change ? detectReportIntent(dated + note, today).kind !== 'edit' : days.length < 2 && parseSmartTime(dated, today).warnings.some(w => w.endsWith('date.'))
  return unclear ? { text: typed } : { text: dated + note, days: week === null && !change ? group.map(f => f.day) : [] }
}

// "ראשון לביא 9-17, שני מרגנית 9-17": the parts of a line that have hours of their own. length = "4 שעות" counts as well.
const ITS_NAMES = new RegExp(String.raw`(?<![\p{L}\p{N}])${ITS_NAME}(?![\p{L}\p{N}'׳])`, 'giu')
const FULL_DATE = /(?<!\d)(?:\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})(?!\d)/g
const CUT = /(\s*[,;]\s*(?:and\s+|ו(?=[\p{L}\d]))?|\s+(?:and|then|ואז)\s+|\s+ו(?=[\p{L}\d])|\.\s+|\s*\+\s*)/iu
export function entries(body: string, today: string, length = false): string[] {
  const pieces = body.split(CUT), out: { text: string; sign: string }[] = []
  // "ביום ראשון גלים 9-12, ביום שני …", "13/12/2026 - 17/12/2026 גלים 9-12, …": the days are no reason to miss the hours beside them.
  const timed = (text: string) => { const t = parseSmartTime(text.replace(ITS_NAMES, ' ').replace(FULL_DATE, 'day'), today); return (!!t.from && !!t.to) || (length && t.durationMinutes !== null) }
  pieces.forEach((piece, i) => {
    if (i % 2) return
    const last = out[out.length - 1], sign = pieces[i + 1] ?? ''
    if (last && !timed(last.text)) { last.text += last.sign + piece; last.sign = sign } else out.push({ text: piece, sign })
  })
  if (out.length > 1 && !timed(out[out.length - 1].text)) { const end = out.pop()!, last = out[out.length - 1]; last.text += last.sign + end.text }
  return out.map(part => part.text)
}

/** Every line of the text is an entry of its own. every = the week of the weekdays that have none, null = the last such day. */
function allLines(typed: string, today: string, routes: Route[], every: number | null): Dated {
  const out: string[] = [], days: number[] = []
  for (const said of plainText(typed).split('\n')) {
    let one = said, end = 0
    if (routes.length && said.startsWith(cutNote(said).body)) for (const part of entries(cutNote(said).body, today)) {
      const at = one.indexOf(part, end), text = ownDay(part, today, routes)
      one = one.slice(0, at) + text + one.slice(at + part.length)
      end = at + text.length
    }
    const { body } = cutNote(one), parts = one.startsWith(body) ? entries(body, today) : []
    const each = parts.length > 1 ? parts.map(part => line(part, today, routes, every)) : []
    // Each part has a weekday of its own.
    if (each.filter((got, i) => 'question' in got || got.text !== parts[i]).length > 1) {
      const asked = each.find((got): got is Question => 'question' in got)
      if (asked) return asked
      out.push(each.map(got => ('text' in got ? got.text.trim() : '')).join(', ') + one.slice(body.length))
      for (const got of each) if ('text' in got) days.push(...(got.days ?? []))
      continue
    }
    const got = line(one.startsWith(body) ? numbered(body, today, routes) + one.slice(body.length) : one, today, routes, every)
    if ('question' in got) return got
    out.push(got.text)
    days.push(...(got.days ?? []))
  }
  const text = out.join('\n')
  return outOfOrder(days, today) && routes.length ? whichWeek(today, Math.min(...days), Math.max(...days)) : { text: text === plainText(typed) ? typed : text, days }
}

// On a Tuesday "ראשון, שלישי וחמישי" would be this Sunday, this Tuesday and the Thursday before them. "חמישי וראשון" and a list with the newest day
// first are in order.
function outOfOrder(days: number[], today: string) {
  const past = days.map(day => (day > dow(today) ? day - 7 : day)), steps = past.slice(1).map((day, i) => [past[i], day])
  const newestFirst = steps.every(([a, b]) => b <= a) && steps.some(([a, b]) => b < a && a < 0 === b < 0)
  return past.some(day => day < 0) && past.some(day => day >= 0) && steps.some(([a, b]) => b < a) && !newestFirst
}

// The answer to the question stands at the end of the last line. "summary of last week" is no answer.
const AT_END = /(?<!(?<![\p{L}\p{N}])(?:for|of|until|till|since|from|של|על|עד|לקראת))\s+(?:(this|last|previous|next)\s+week|ב?ה?שבוע\s+(הזה|שעבר|הקודם|האחרון|הבא)|(השבוע))[\s.!]*$/iu
function inWeek(typed: string, today: string, routes: Route[], every: number | null): Dated {
  if (every !== null || !routes.length) return allLines(typed, today, routes, every)
  // "Last week: Sunday …, Monday …", also on a line of its own: the week in front counts for every weekday that has none.
  const top = typed.split('\n', 1)[0], said = WEEK.exec(cutNote(top).body), front = said && onlyName(top.slice(0, said.index), today, routes) ? said : null
  if (front) {
    const rest = typed.slice(top.length + 1), below = /[\p{L}\p{N}]/u.test(top.replace(front[0], ' ')) ? null : allLines(rest, today, routes, weekOf(front))
    // Above lines with a date of their own it says nothing more.
    const dated = rest.split('\n').filter(part => part.trim()).every(part => parseSmartTime(part, today).date || datedLine(part, today, routes).line !== part)
    return below && 'text' in below && rest.trim() && (below.text !== rest || dated) ? below : allLines(typed, today, routes, weekOf(front))
  }
  const at = typed.lastIndexOf('\n') + 1, { body } = cutNote(typed.slice(at)), end = AT_END.exec(body)
  if (!end) return allLines(typed, today, routes, null)
  const asked = typed.slice(0, at) + body.slice(0, end.index) + typed.slice(at + body.length)
  if ('question' in allLines(asked, today, routes, null)) return allLines(asked, today, routes, weekOf(end))
  // "Sunday …, Monday … last week": typed so, it counts for both when it stands right behind the hours or the customer.
  const part = entries(body.slice(0, end.index), today).pop()!.replace(ITS_NAMES, ' ')
  return allLines(typed, today, routes, onlyName(part, today, routes) || hasTime(part, today) || nameAndHours(part, today, routes) ? weekOf(end) : null)
}

/** every = the week of the weekdays that have none, for one who only wants to know whether a text can be read. */
export function writeWeekdays(typed: string, today: string, routes: Route[], every: number | null = null): Weekdays {
  const { text, back } = aside(typed, today), got = inWeek(text, today, routes, every)
  return 'question' in got ? got : { text: back(got.text) }
}
