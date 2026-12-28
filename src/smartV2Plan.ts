// Smart Log 2.0 planner: turns one user turn (plus optional validated model ops) into draft rows or a question.
// Returns null to hand the turn to the legacy planner. Never saves; dates and minutes are resolved locally.
// NOTE: written from the shared-contract API summary only, without reading the project files, and not compiled or run.
// Assumes parseSmartTime leaves date/from/to null when absent, suggestDraft is synchronous, and
// hints.planError marks rejected model output.
import dayjs from 'dayjs'
import { clock as hours } from './clock'
import { namesCustomer, suggestDraft } from './smartLog'
import { leaveRequest } from './smartAbsence'
import { MODEL_LIMIT, type SmartOp } from './smartLogContract'
import { A_WEEK, datedLine, EN_MONTHS, HE_MONTHS, planReports, TAKEN_BACK } from './smartPlan'
import type { PlanRow } from './smartPlan'
import { parseSmartTime } from './smartTime'
import { datesFor, excludeDates } from './smartV2Dates'
import { fillSubject, readFill, readSeries, seriesDates } from './smartSeries'
import { DEFAULT_WORK_NOTE, workComment } from './smartNote'
import { allocate, durationOf } from './smartV2Math'
import { routeFor } from './smartV2Resolve'
import { itsDays, withoutPeriod } from './smartDayLists'
import { entries } from './smartWeekdays'
import type { VContext, VDay, VResult } from './smartV2Types'
import { withoutPeriods } from './smartWork'

type Hints = Parameters<typeof planReports>[4]
type Choice = { label: string; answer: string }
// src = clause for the legacy row template, when = clause that carries the dates (local evidence ops only)
type Op = SmartOp & { src?: string; when?: string; pick?: ReturnType<typeof routeFor> }

const MAX = 124
const HELP = 'What should I log? Tell me the customer, the days and the hours.'
const PART = 'Part of your text may be missing here. Compare the list with your text before you log.'
const FAIL = 'Smart Log could not plan that safely. Please rephrase it or enter it manually.'
const DAYS = 'I could not tell which hours go to which days. Write the days first, then the customer and the hours.'
const BLANK: SmartOp = { action: 'add', customer: '', task: '', note: '', day: '', until: '', exclude: '', period: 'single', scope: '', amount: '', start: '', end: '', target: '', toCustomer: '' }

const TOTAL = /\b(?:in total|total|altogether|overall|combined|all together)\b|בסך[\s-]?הכו?ל|סך[\s-]?הכו?ל|סה["״']כ|בסך/i
// A line that only adds up the others.
const SUM = /^[\s*•–-]*(?:(?:grand\s+)?total|sum|סה["״'”]{0,2}כ|סך[\s-]?הכו?ל)(?!\p{L})(?!.*\d[./]\d)/iu
const DAILY = /\b(?:each day|every day|per day|daily|each)\b|(?<!half )\ba day\b|כל יום|כל אחד|יומית?(?![א-ת])|[בל]יום(?!\s+(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת|ה|[א-ו]['׳]?(?:\s|$)))/i
const EXCL = /(?:\b(?:except(?: for)?|excluding|but not|apart from|other than|besides|without|skip(?:ping)?)\b|חוץ מ|מלבד|פרט ל|למעט|לא כולל|בלי|ללא)\s*([^,.;\n]*)/i
const PCT = /\d+(?:\.\d+)?\s*(?:%|percent\b|אחוז(?:ים)?)/i
// "היתרים", "השארת הודעה" and "the REST API" are work, not what is left of the day.
export const REST = /\b(?:the rest(?!\s+(?:apis?|endpoints?|services?|calls?)\b)|rest of(?: (?:the|my) (?:work(?:ing)? ?)?day)?|remainder|remaining|what(?:ever)?(?:'s| is) left)\b(?: of the day)?|(?<=(?<![א-ת])[ובלמש]{0,2})(?:היתר|השאר|שאר היום|יתרת היום|מה שנשאר)(?![א-ת])/i
const FULL = /\b(?:full|whole|all|entire) day\b|יום מלא|יום שלם|כל היום/i
// "9-17 hours a day" are the times, never 17 hours; "3-4 hours" was refused before.
const DUR = /(?<!\d|\d[.,:]|\d\s*(?:[-–—]|to|until|till|עד)\s*)\d+(?:[.,:]\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?|שעות|שעה|ש['׳]|דקות|דק['׳]?)(?![a-z\d])|\b(?:an?|one|two|three|half an?) hours?\b|שעתיים|רבע שעה|(?:חצי )?שעה(?: וחצי)?/i
// Spelled-out hour counts ("four hours", "ארבע שעות"): durationOf reads them, DUR alone does not.
const SPELLED = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?:\s+and\s+a\s+half)?\s+hours?\b|(?<![א-ת]{2})(?:אחת[\s-]עשרה|שתיי?ם[\s-]עשרה|שתי(?:י?ם)?|שלוש|ארבע|חמש|שש|שבע|שמונה|תשע|עשר)\s+שעות(?:\s+וחצי)?/i
const AMT = new RegExp(`${PCT.source}|${REST.source}|${SPELLED.source}|${DUR.source}`, 'gi')
const CLOCK = /(?<![\d/.:])\d{1,2}(?::\d{2})?\s*(?:-|–|עד|to|until)\s*\d{1,2}(?::\d{2})?(?![\d/.:])/i
const DATE = /(?:מ-?\s*|from\s+)?\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?/
// "8 שעות ביום מה-13 עד ה-17": the days of the report, with the month that the reader wrote behind them.
const RUN = /(?:החל\s+)?מה[-־]?\s?\d{1,2}\s+ו?עד\s+ה[-־]?\s?\d{1,2}(?:\s+לחודש)?(?![\d:./])|(?:from\s+)?the\s+\d{1,2}(?:st|nd|rd|th)\s+(?:to|until|till|through)\s+the\s+\d{1,2}(?:st|nd|rd|th)|between\s+(?:[a-z]{3,9}\s+)?\d{1,2}(?:st|nd|rd|th)?\s+and\s+(?:[a-z]{3,9}\s+)?\d{1,2}(?:st|nd|rd|th)?/i
// A run in full, however it is written: "13 Dec to 17 Dec", "מה-14 לחודש עד היום", "Dec 27 from 27/12/2026 to 31/12/2026".
const A_DAY = String.raw`(?:\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?(?!\d)|(?:the\s+)?\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:${EN_MONTHS})(?![a-z])|(?:${EN_MONTHS})\s+(?:the\s+)?\d{1,2}(?:st|nd|rd|th)?(?![\d:])|ה?[-־]?\s?\d{1,2}\s+(?:[לב]חודש|[לב]?(?:${HE_MONTHS}))(?!\p{L}))`
const A_PERIOD = /(?<![\p{L}\p{N}])(?:ו?ב?ה(?:שבוע|חודש)(?:\s+(?:הזה|הנוכחי|הבא))?|(?:של\s+)?ו?[בל]?(?:שבוע|חודש)\s+(?:שעבר|הבא|הקודם)|(?:(?:in|for|of|during)\s+)?(?:this|last|next|previous)\s+(?:week|month))(?![\p{L}\p{N}'’])/giu
const THIS_PERIOD = /(?<![\p{L}\p{N}])(?:(?:כל|במהלך|לאורך)\s+)?ב?ה(?:שבוע|חודש)(?:\s+(?:הזה|הנוכחי))?(?![\p{L}\p{N}'’])|(?<![\p{L}\p{N}])(?:(?:all|during|for|in|the\s+(?:whole|entire)|every\s+day|of)\s+)*(?:this|the\s+current)\s+(?:week|month)(?![\p{L}\p{N}'’])/giu
const WHOLE_RUN = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:(?:${EN_MONTHS})\s+\d{1,2}(?:st|nd|rd|th)?\s+(?=from\s+\d))?(?:(?:from|between)\s+|(?:ו?החל\s+)?(?:מ|בין)[-־]?\s?)?${A_DAY}(?:\s*[-–—]\s*|\s+(?:to|until|till|through|and|ו?עד)\s+(?:ל[-־]?\s?)?|\s+ל[-־]?\s?)(?:${A_DAY}|today|yesterday|היום|אתמול)(?![\p{L}\p{N}])`, 'giu')
const FILL = /\b(?:fill|complete|top up)\b.{0,40}\b(?:missing|gaps?|days?|hours|week|month|target)\b|\bmissing (?:days?|hours)\b|(?:להשלים|השלם|תשלים|למלא|תמלא|מלא את).{0,40}(?:חסר|ימים|שעות|שבוע|חודש|תקן)|ימים חסרים|שעות חסרות/i
const COPY = /\b(?:repeat|copy|duplicate|same as|like)\b.{0,40}\b(?:last|previous|yesterday)\b|(?:חזור|העתק|להעתיק|תעתיק|שכפל|כמו).{0,40}(?:שעבר|הקודם|קודם|אתמול)/i
const WEEK = /\b(?:last|previous) (?:work ?)?week\b|שבוע שעבר|השבוע הקודם|שבוע קודם/i
const YDAY = /\byesterday\b|אתמול/i
const TODAY = /\btoday\b|היום/i
const MEET = /\bmeetings\b|פגישות|ישיבות/i
const SAME = /\b(?:the same|same|ditto|likewise)\b|אותו (?:ה)?דבר|כנ["״]ל/i
const AGAIN = /\b(?:again|usual|like|also|too)\b|(?<![א-ת])(?:שוב|כרגיל|כמו|ו?גם)(?![א-ת])/i
const EDIT = /^\s*(?:please\s+|בבקשה\s+)?(?:change|update|edit|delete|remove|move|correct|שנה|תשנה|לשנות|עדכן|תעדכן|לעדכן|מחק|תמחק|למחוק|הזז|תזיז|להזיז|הסר|תסיר|להסיר|תקן|תתקן|לתקן)(?=\s)/i
const SEP = /[,;\n]+|\s+and\s+|\s+ו(?=[א-ת])/gi

const mk = (action: SmartOp['action'], over: Partial<Op> = {}): Op => ({ ...BLANK, ...over, action })
const ask = (question: string, choices: Choice[] = []) => Object.assign(new Error(question), { choices })
const asQuestion = (e: unknown): VResult => {
  const question = e instanceof Error && e.name === 'Error' && e.message ? e.message : FAIL
  const choices = question === FAIL ? undefined : (e as { choices?: Choice[] }).choices
  return choices?.length ? { question, choices } : { question }
}
const mins = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}
// Stands for the selected day, to tell whether a text names a day itself.
const NONE = '1970-01-01'
const rowMins = (r: PlanRow) => r.durationMinutes ?? (r.from && r.to ? mins(r.to) - mins(r.from) : 0)
const addDays = (d: string, n: number) => {
  const [y, m, x] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, x + n)).toISOString().slice(0, 10)
}
const weekStart = (d: string) => addDays(d, -new Date(`${d}T00:00:00Z`).getUTCDay())
const seq = (d: string, n: number) => Array.from({ length: n }, (_, i) => addDays(d, i))
const norm = (s: string) => s.toLowerCase().replace(/["'׳״.,]/g, '').replace(/\s+/g, ' ').trim()
const scrub = (s: string) =>
  [TOTAL, DAILY, EXCL, DUR, RUN, DATE]
    .reduce((a, r) => a.replace(new RegExp(r.source, 'gi'), ' '), s)
    .replace(/\s+/g, ' ')
    // The end of the run was read as its day: "מה-13 עד", "מאז", "from to".
    .replace(/(?:^|\s)(?:החל\s+)?מה[-־]?\s?\d{1,2}(?:\s+לחודש)?\s+ו?עד(?!\p{L}|\s*(?:ה[-־]?\s?)?\d)/giu, ' ')
    .replace(/^(?:\s*(?:מ-|עד(?=\s|$)|(?:from|to|until)\b|[,.;:–-]))+\s*/i, '')
    .replace(/(?:^|\s)(?:(?:החל\s+)?מה?[-־]?\s?\d{1,2}\s+ו?עד|from\s+the\s+\d{1,2}(?:st|nd|rd|th)?\s+(?:to|until|till|through)|(?:החל\s+)?מתחילת\s+ה(?:שבוע|חודש)(?:\s+ו?עד)?|(?:from|since)\s+the\s+(?:start|beginning)\s+of\s+the\s+(?:week|month)(?:\s+(?:to|until|till))?|(?:from|since)\s+(?:to|until|till|through)|מ[-־]?\s*ו?עד|מאז|since|ו?עד|until|till|משבוע שעבר)(?=[\s,.;:–-]*$)/i, '')
    .replace(/(?:^|\s)(?:from\s+)?(?:the\s+)?\d{1,2}(?:st|nd|rd|th)\s+(?:to|until|till|through)\s+(?:the\s+)?\d{1,2}(?:st|nd|rd|th)(?![\p{L}\p{N}])/iu, ' ').replace(/^[\s,.;:–-]+/, '').replace(/\s+(?=,)/g, '').replace(/,(?:\s*,)+/g, ',')
    .replace(/[\s,.;:–-]+$/, '')
const ranged = (o: SmartOp) => o.period !== 'single' || !!o.until
const dated = (o: SmartOp) => ranged(o) || !!o.day
/** The local rows hold every day of the model's rows and more, none twice, each with hours and a known customer: the model left entries out.
 *  An unknown customer is an open choice in the list, so it may stay when the model saw it too. cut = the model gave all it can. */
const whole = (all: PlanRow[], some: PlanRow[], cut = false) => {
  const on = (rows: PlanRow[], date: string) => rows.filter(r => r.date === date).length
  const timed = (r: PlanRow) => !!((r.from && r.to) || r.durationMinutes) && !r.defaultHours, known = (r: PlanRow) => !!(r.routeId || r.candidateIds?.length)
  return all.length > some.length && some.every(r => on(all, r.date) >= on(some, r.date)) &&
    all.every(r => cut || (timed(r) && (known(r) || some.some(x => !known(x) && x.date === r.date && x.from === r.from && x.to === r.to)))) &&
    new Set(all.map(r => [r.date, r.from, r.to, r.durationMinutes, r.routeId || r.customerName, r.comment].join('|'))).size === all.length &&
    !all.some(r => timed(r) && on(all, r.date) > on(some, r.date) && TAKEN_BACK.test(r.comment))
}
// model ops that the legacy planner cannot express
const hard = (o: SmartOp) =>
  o.action !== 'add' || !!o.exclude || PCT.test(o.amount) || REST.test(o.amount) ||
  (ranged(o) && !(o.start && o.end) && !FULL.test(o.amount) && durationOf(o.amount) != null)

const given = (o: SmartOp) => !!o.amount.trim() || (!!o.start.trim() && !!o.end.trim())
// The name of a report begins its part of the text: ", Orchid", "and 21.12 Orchid", never "call with Orchid".
const heads = (o: SmartOp, text: string, first = String.raw`(?:^|[,;]|(?<![\p{L}\p{N}])(?:and|then|also|plus|later|afterwards|ו?גם|ואז|ו?אחר\s+כך|ואחרי\s+זה|ו(?=\S)))`) => {
  const [day, name] = [o.day, o.customer].map(s => s.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return new RegExp(String.raw`${first}[\s,]*((?:(?:on\s+|ב[-־]?)?${day}[\s,:–-]*)?(?:(?:for|at)\s+|[בל][-־]?)?${name})(?![\p{L}\p{N}])`, 'imu').exec(text)?.[1]
}
/** Reports of the model without hours, beside one that has them. Nobody said how long, so the day is never filled with them. "…, call with Ron"
 *  is a piece of the comment and is left out. open = the words that are a report of their own, as in "…, Orchid": their hours are missing. */
export function bareReports(text: string, ops: SmartOp[], routes: VContext['routes']): { ops: SmartOp[]; open: string } {
  const timed = ops.filter(o => o.action === 'add' && given(o)), low = (s: string) => s.trim().toLowerCase()
  // A line of a list keeps its row, and the hours are filled in there.
  const bare = timed.length ? ops.filter(o => o.action === 'add' && ![o.amount, o.start, o.end].some(low) && (low(o.customer) || !low(o.day)) && !leaveRequest(o.customer) && !(text.includes('\n') && heads(o, text, '^'))) : []
  const others = bare.filter(o => low(o.customer) && !timed.some(t => low(t.customer) === low(o.customer) && (!low(o.day) || low(t.day) === low(o.day))))
  const said = others.map(o => (low(o.day) || namesCustomer(o.customer, routes)) && heads(o, text)), first = said[0] ? 0 : said.findIndex((s, i) => s && low(others[i].day))
  return { ops: ops.filter(o => !bare.includes(o)), open: said[first] || '' }
}

export async function planV2(text: string, hints: Hints, ctx: VContext): Promise<VResult | null> {
  const src = text.trim()
  if (!src || EDIT.test(src)) return null // posted edits stay on the legacy path
  const h = hints as unknown as { v2?: SmartOp[]; planError?: unknown } | undefined
  const model: Op[] = h && !h.planError && Array.isArray(h.v2) ? h.v2.filter(o => !!o && typeof o.action === 'string') : []
  const clar = model.some(o => o.action === 'clarify')

  const time = (s: string) => parseSmartTime(s, ctx.today)
  const draft = (s: string) => {
    try { return suggestDraft(s, ctx.today, ctx.routes) } catch { return null }
  }
  // One entry of several: "31/12" and "Dec 31" are its day, no words of the work.
  const entry = (c: string) => {
    const { line } = datedLine(c.replace(EXCL, ' '), ctx.today, ctx.routes)
    return draft(time(line).date ? line : c)
  }
  const probe = (s: string, selected = ctx.selected) => {
    try { return datesFor(s, undefined, { ...ctx, selected }) } catch { return null }
  }
  const known = (s: string) => {
    const m = draft(s)?.match
    return m ? m.alias || m.customerName : ''
  }
  const noData = (d: string) => ask(`HRS data for ${d} is not loaded, so I can't plan it safely. Open that period and try again.`)
  const top = (): Choice[] => {
    const n = new Map<string, number>()
    for (const r of ctx.history) {
      const c = r.customerName || ctx.routes.find(x => x.id === r.routeId)?.customerName
      if (c) n.set(c, (n.get(c) ?? 0) + 1)
    }
    return [...n].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c]) => ({ label: c, answer: c }))
  }
  // Where a new report gets its days from: "3 שעות סיכום החודש" is one report, not a month of them, unless it says "each day".
  const daysIn = (s: string) => {
    if (!DAILY.test(s)) return withoutPeriods(s, ctx.today, ctx.routes)
    // "8 hours a day from Dec 13 to Dec 17 plan of this week": beside days of its own the week belongs to the words, unless it is one more of them.
    const own = s.replace(A_PERIOD, (all: string, at: number) => /(?:[,&+]|(?<!\p{L})(?:and|also|ו?גם))\s*$|^\s*$/iu.test(s.slice(0, at)) || /^ו/u.test(all) ? all : ' ')
    return own !== s && (probe(own, NONE) ?? [NONE]).join() !== NONE ? own : s
  }
  const stated = (s: string) => {
    const t = time(s)
    return !!(t.date || t.from || t.to || t.fullDay || t.durationMinutes != null || t.warnings.length || SPELLED.test(s))
  }
  const durSpan = (s: string, m: number | null) => {
    const hit = DUR.exec(s)?.[0] ?? ''
    return [hit, m ? `${m} minutes` : '', m ? `${m / 60}h` : ''].find(a => a && durationOf(a) != null && (m == null || durationOf(a) === m)) ?? ''
  }

  // ---- local evidence (works with the model off or rejected) ----
  const unit = (c: string) => {
    const t = time(c)
    const full = !!t.fullDay || FULL.test(c)
    const clock = !!(t.from && t.to) && (CLOCK.test(c) || !DUR.test(c))
    const span = clock || full ? '' : durSpan(c, t.durationMinutes)
    const dur = !clock && !full && (t.durationMinutes != null || !!span)
    return { clock, span, dur, adv: (dur || EXCL.test(c)) && (probe(daysIn(c))?.length ?? 0) > 1 }
  }
  const clauseOp = (c: string): Op => {
    const u = unit(c)
    const d = entry(c)
    const ex = EXCL.exec(c)
    if (u.dur && !u.span) throw ask(`I couldn't read the duration in "${c}". How many hours was it?`)
    // The words of the work are read without the run of days: taken out piece by piece, "to" and "Dec" would stay behind.
    // "8 hours a day this week": neither is the week that gave the days.
    const said = u.adv && withoutPeriods(c, ctx.today, ctx.routes) === c && (probe(c.replace(THIS_PERIOD, ' '), NONE)?.length ?? 0) < 2 ? c.replace(THIS_PERIOD, ' ') : c
    const words = u.span ? scrub(entry(said.replace(WHOLE_RUN, ' '))?.comment ?? '') : '', who = d?.match?.customerName ?? d?.customerName
    const own = d?.match ? ctx.routes.filter(r => r.id === d.match?.id) : ctx.routes.filter(r => r.customerName === who)
    const note = words && own.length ? workComment(words, own) : words
    return mk('add', {
      amount: u.span,
      when: daysIn(c),
      src: ex ? c.replace(ex[0], ' ') : c,
      exclude: (ex?.[1] ?? '').trim(),
      customer: d?.match?.alias || d?.match?.customerName || d?.customerName || '',
      note: note === DEFAULT_WORK_NOTE ? '' : note,
      pick: d?.match ? { routeId: d.match.id, customerName: d.match.customerName } : undefined,
    })
  }
  const split = (): Op[] | null => {
    const ms = [...src.matchAll(AMT)]
    if (!ms.length) return null
    // a spelled-out share that cannot be read is asked about, never dropped into the remainder
    const bad = ms.find(m => SPELLED.test(m[0]) && !DUR.test(m[0]) && durationOf(m[0]) == null)
    if (bad) throw ask(`I couldn't read the duration in "${bad[0]}". How many hours was it?`)
    // "the rest of the day" / "שאר היום" is an amount; it must not reach the date reader as "today"
    const days = src.replace(new RegExp(REST.source, 'gi'), ' ')
    const at = ms.map(m => m.index ?? 0)
    const before = ms.map((_, i) => src.slice(i ? at[i - 1] + ms[i - 1][0].length : 0, at[i]))
    const after = ms.map((m, i) => src.slice(at[i] + m[0].length, at[i + 1] ?? src.length))
    // "Acme 9-12, … 13-15, the rest …": the typed hours of one of them would be lost.
    if (CLOCK.test(src) && REST.test(src) && (ms.length === 1 || new Set([...before, ...after].map(known).filter(Boolean)).size > 1))
      throw ask('I could not work out the rest beside typed hours. Please give every customer its own hours, for example 9-12 and 12-17.')
    if (new Set([...before, ...after].map(known).filter(Boolean)).size > ms.length) throw ask('How long was each customer? For example "Acme 3 hours and the rest Globex".')
    const hits = (a: string[]) => a.filter(p => draft(p)?.match).length
    const [hb, ha] = [hits(before), hits(after)]
    const names = ha > hb || (ha === hb && !time(before[0]).remainder.trim()) ? after : before
    const ops = ms.map((m, i) => mk('add', { amount: m[0], when: days, customer: known(names[i]) || draft(names[i])?.customerName || scrub(names[i]) }))
    if (ops.some(o => !o.customer)) throw ask('Which customer goes with each share of the time?', top())
    return ops
  }
  const local = (parts: string[], adv: boolean, clock: boolean, bare: boolean): Op[] | null => {
    const ex = (EXCL.exec(src)?.[1] ?? '').trim()
    if (bare && COPY.test(src)) return [mk('copy', { customer: known(src), exclude: ex, when: src })]
    if (bare && FILL.test(src)) return [mk('fill', { customer: known(src), when: src })]
    if (bare && MEET.test(src)) return [mk('meetings', { customer: known(src), when: src })]
    const same = SAME.exec(src)
    if (same) {
      let cut = 0
      let end = 0
      for (const m of src.slice(0, same.index).matchAll(SEP)) {
        cut = m.index ?? 0
        end = cut + m[0].length
      }
      const base = src.slice(0, cut).trim()
      const tail = src.slice(end).replace(SAME, ' ')
      const t = time(tail)
      const hasDay = !!t.date || (probe(tail)?.length ?? 0) > 1 || (!base && !tail.trim())
      if (!t.from && t.durationMinutes == null && hasDay) return base ? [clauseOp(base), mk('same', { when: tail })] : [mk('same', { when: tail })]
    }
    if (!clock && (PCT.test(src) || REST.test(src))) return split()
    return adv ? parts.map(clauseOp) : null
  }
  // "גלים מ-13/12 עד 24/12 9-12 חוץ מ-15/12, אורנים 13-17 ב-31/12": each has days of its own and is read like a line of its own.
  const datesOf = (c: string) => {
    try { return datesFor(c.replace(EXCL, ' '), undefined, { ...ctx, selected: NONE }).join() } catch { return '' }
  }
  const apart = (l: string) => {
    const each = EXCL.test(l) ? entries(l, ctx.today, true) : [], own = each.filter(c => itsDays(c, ctx.today, ctx.routes))
    // "…, Acme 17-18 סיכום החודש" beside them would get the whole month.
    if (own.length < 2 || !each.every(c => datesOf(c) === (own.includes(c) ? datesOf(withoutPeriod(c, ctx.today, ctx.routes)) : NONE))) return [l]
    // A day that is left out is left out of every run, wherever that is said.
    const out = each.map(c => EXCL.exec(c)?.[0]).find(Boolean)
    return each.map(c => (EXCL.test(c) ? c : `${c} ${out}`))
  }
  // "גלים 8 שעות ביום תכנון ואפיון, אורנים …": behind the hours, a piece without hours of its own is a word of the same report.
  const pieces = (l: string) => {
    const out: string[] = [], timed = (s: string) => [DUR, SPELLED, CLOCK, FULL].some(r => r.test(s))
    let from = 0
    for (const m of l.matchAll(SEP)) {
      const at = m.index ?? 0
      const next = l.slice(at + m[0].length).split(SEP)[0]
      if (timed(l.slice(from, at)) && !timed(next) && !namesCustomer(next, ctx.routes)) continue
      out.push(l.slice(from, at))
      from = at + m[0].length
    }
    return [...out, l.slice(from)]
  }
  const scan = () => {
    const lines = src.split(/[\n;]+/), each = lines.flatMap(apart)
    const parts = each
      .flatMap(l => ((l.match(new RegExp(DUR.source, 'gi')) ?? []).length > 1 ? pieces(l) : [l]))
      .map(p => p.trim())
      .filter(Boolean)
    const us = parts.map(unit)
    const all = unit(src)
    const range = us.some(u => u.adv)
    // Typed hours are a report: "9-12 סיכום ישיבות" on several days asks for no imported meetings.
    const bare = !all.clock && !all.dur && !(MEET.test(src) && CLOCK.test(src))
    let loc: Op[] | null = null
    let err: unknown = null
    try { loc = local(parts, range, all.clock, bare) } catch (e) { err = e }
    const strong = (bare && (COPY.test(src) || FILL.test(src) || MEET.test(src))) || !!loc?.some(o => o.action === 'same')
    // How many entries the text states: lines with hours of their own, or the clock ranges or shares when several stand in a line. A sum is none.
    const count = (r: RegExp) => (src.replace(/\d{1,4}-\d{1,2}-\d{1,4}/g, ' ').match(new RegExp(r.source, 'gi')) ?? []).length
    const said = Math.max(us.filter((u, i) => (u.clock || u.dur) && !TOTAL.test(parts[i]) && !SUM.test(parts[i])).length, count(CLOCK), count(PCT))
    return { us, all, range, loc, err, strong, said, own: each.length > lines.length }
  }
  let s: ReturnType<typeof scan>
  try { s = scan() } catch { return null }

  // ---- engine ----
  const template = async (c: string, date: string): Promise<PlanRow[] | null> => {
    // The days are known here: "last week" beside one of the customers says nothing more.
    const p = await Promise.resolve().then(() => planReports(c.replace(A_WEEK, ' '), ctx.today, date, ctx.routes)).catch(() => null)
    const got = p && 'rows' in p ? p.rows ?? [] : []
    const first = got.filter(r => r.date === got[0].date), slotOf = (r: PlanRow) => [r.from, r.to, r.routeId || r.customerName].join()
    // An entry that is only on another day would be lost, and those of the first day would be on all of them.
    if (got.some(r => !first.some(f => slotOf(f) === slotOf(r)))) throw ask(DAYS)
    if (first.length && first.every(r => r.from && r.to)) return first
    const d = entry(c)
    return d?.from && d.to
      ? [{ date, from: d.from, to: d.to, comment: d.comment, routeId: d.match?.id ?? '', defaultHours: false, durationMinutes: mins(d.to) - mins(d.from), customerName: d.customerName ?? d.match?.customerName, candidateIds: d.match ? undefined : d.choices.map(r => r.id) }]
      : null
  }
  const slot = (op: Op, t: ReturnType<typeof parseSmartTime>): PlanRow[] => {
    if (!t.from || !t.to || mins(t.to) <= mins(t.from)) throw ask(`I couldn't read the time "${op.start}-${op.end}". Use a format like 9:00-12:30.`)
    return [{ date: '', from: t.from, to: t.to, comment: op.note, defaultHours: false, durationMinutes: mins(t.to) - mins(t.from), ...routeFor(op, ctx) }]
  }
  const load = async (dates: string[], notes: Set<string>): Promise<VDay[]> => {
    if (!dates.length) throw ask('No days match that request. Which days should I use?')
    if (dates.length > MAX) throw ask(`That covers ${dates.length} days; the limit is ${MAX} rows. Please narrow the range.`)
    const map = await ctx.days(dates)
    const miss = dates.find(d => !map[d])
    if (miss) throw noData(miss)
    const days = dates.map(d => map[d])
    if (days.length === 1) return days // one explicitly named day is kept even when it is a day off
    const work = days.filter(d => !d.holiday && d.target > 0)
    if (!work.length) throw ask('Those days are all weekends or holidays. Which working days should I use?')
    const off = days.length - work.length
    if (off) notes.add(`Skipped ${off} ${off === 1 ? 'day' : 'days'} off.`)
    return work
  }
  const clone = async (pairs: [string, string][], op: Op | null, notes: Set<string>): Promise<PlanRow[]> => {
    const map = await ctx.days([...new Set(pairs.flat())])
    const pick = op?.customer ? routeFor(op, ctx) : null
    const ids = pick ? [pick.routeId, ...(pick.candidateIds ?? [])].filter(Boolean) : null
    if (ids && !ids.length) throw ask(`I couldn't match "${op?.customer}" to one of your customers. Which customer did you mean?`, top())
    const out: PlanRow[] = []
    let skipped = 0 // day off, or the same task already sits in that exact slot
    let bad = 0 // source rows without a verified task or a valid time range
    for (const [a, b] of pairs) {
      const from = map[a]
      const to = map[b]
      if (!from || !to) throw noData(from ? b : a)
      for (const e of from.entries.filter(x => !x.routeId || !ids || ids.includes(x.routeId))) {
        const dup = (x: PlanRow) => x.routeId === e.routeId && x.from === e.from && x.to === e.to
        if (!e.routeId || !(mins(e.to) > mins(e.from))) bad++
        else if (to.holiday || to.target <= 0 || to.entries.some(dup) || out.some(x => x.date === b && dup(x))) skipped++
        else out.push({ ...e, date: b })
      }
    }
    const why = [skipped ? `${skipped} on a day off or already logged for the same task and time` : '', bad ? `${bad} without a verified task or valid times` : ''].filter(Boolean).join(', ')
    if (!out.length) throw ask(why ? `Nothing to copy. Not copied: ${why}.` : 'Nothing to copy: I found no matching reports on the source days.')
    if (why) notes.add(`Not copied: ${why}.`)
    return out
  }
  const copy = async (op: Op, notes: Set<string>): Promise<PlanRow[]> => {
    const w = op.when ?? src
    let pairs: [string, string][]
    if (op.period === 'lastWeek' || WEEK.test(w)) {
      const from = addDays(weekStart(ctx.today), -7)
      let to = weekStart(ctx.selected)
      if (to <= from) to = weekStart(ctx.today)
      pairs = seq(from, 7).map((d, i): [string, string] => [d, addDays(to, i)])
    } else {
      const own = YDAY.test(w) ? [addDays(ctx.today, -1)] : dated(op) || time(w).date ? datesFor(w, dated(op) ? op : undefined, ctx) : []
      const to = TODAY.test(w) || own[0] === ctx.selected ? ctx.today : ctx.selected
      if (own.length !== 1 || own[0] === to) throw ask('Which day or week should I copy, and onto which day?')
      pairs = [[own[0], to]]
    }
    if (op.exclude) {
      const keep = new Set(excludeDates(pairs.map(p => p[1]), op.exclude, ctx))
      pairs = pairs.filter(p => keep.has(p[1]))
    }
    if (pairs.length) notes.add(`Copied from ${pairs[0][0]}${pairs.length > 1 ? ` to ${pairs[pairs.length - 1][0]}` : ''} with the original times.`)
    return clone(pairs, op, notes)
  }
  const again = async (to: string[], notes: Set<string>): Promise<PlanRow[]> => {
    if (!to.length) throw ask('Which day should get the same entries?')
    const back = seq(addDays(to[0], -14), 14).reverse()
    const map = await ctx.days(back)
    const from = back.find(d => map[d]?.entries.length)
    if (!from) throw ask('The same as what? I found no recent reports to copy. Name the customer and the hours.', top())
    notes.add(`Copied your reports from ${from}.`)
    return clone(to.map((d): [string, string] => [from, d]), null, notes)
  }
  const meet = (raw: Op): PlanRow[] => {
    const w = raw.when ?? src
    const low = (x: string) => x.toLowerCase().replace(/\s+/g, ' ').trim()
    // Where the meetings go, in the user's own words ("assign ... to <task>", "למשימת <task>"): a destination, never a subject filter.
    const goalText = (/(?:\b(?:assign|move|put|map|attach|link)\b[^,.;\n]*\bto\s+(?:the\s+)?(?:task\s+)?|\btask\s+|משימ[הת]\s+)([^,.;\n]+?)[\s.!?]*$/i.exec(w)?.[1] ?? '').replace(/\s+task$/i, '').trim()
    const isCustomer = ctx.routes.some(r => [r.customerName, r.alias, ...(r.learnedAliases ?? [])].some(k => low(k) === low(goalText)))
    const destTask = goalText && !isCustomer && !time(goalText).date && (probe(goalText)?.length ?? 0) < 2 ? goalText : ''
    const heard = destTask ? w.slice(0, w.lastIndexOf(destTask)) : w
    const allWord = /^(?:all|every|any|כל|הכל|הכול|כולם)(?:\s+(?:the\s+)?(?:meetings?|ה?פגישות))?$/i
    const gone = (x: string) => allWord.test(low(x)) || (!!destTask && !!low(x) && (low(destTask).includes(low(x)) || low(x).includes(low(destTask))))
    // "all" is not a customer, and the destination is neither the customer nor a subject filter
    const op: Op = { ...raw, customer: allWord.test(low(raw.customer)) || (!!destTask && low(raw.customer) === low(destTask)) ? '' : raw.customer, task: destTask || raw.task, target: gone(raw.target) ? '' : raw.target }
    // Only the days the user named; with no dates that is the selected day. "All <customer> meetings" with no date in the text
    // sweeps the selected month instead, and only for a customer matched by real name or alias (checked below).
    const sweep = /\b(?:all|every)\b[^,.;\n]*\bmeetings?\b|כל ה?פגישות/i.test(w) && !time(w).date && (probe(w)?.length ?? 0) < 2
    const only = new Set(datesFor(w, !sweep && dated(op) ? op : undefined, ctx))
    const monthOf = sweep ? String([...only][0] ?? '').slice(0, 7) : ''
    const esc = (k: string) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // whole-word match (one Hebrew prefix letter allowed), so a short alias cannot hit inside another word
    const word = (hay: string, k: string) =>
      k.length > 1 && new RegExp(`(?<![\\p{L}\\p{N}])${k.length > 2 ? '[ובלמהשכ]?' : ''}${esc(k)}(?![\\p{L}\\p{N}])`, 'u').test(low(hay))
    const names = (r: VContext['routes'][number]) => [r.customerName, r.alias, ...(r.learnedAliases ?? [])].map(low)
    const few = (list: string[]) => list.slice(0, 4).map(c => ({ label: c, answer: c }))
    let who = op.customer
    if (!who) {
      // the model named no customer: use one the user typed as a whole word, and never guess between several
      const typed = [...new Set(ctx.routes.filter(r => names(r).some(k => word(heard, k))).map(r => r.customerName))]
      if (typed.length > 1) throw ask('Which customer do you want the meetings for?', few(typed))
      who = typed[0] ?? known(heard)
    }
    const pick = who ? routeFor({ ...op, customer: who }, ctx) : null
    const ids = pick ? [pick.routeId, ...(pick.candidateIds ?? [])].filter(Boolean) : []
    const owners = [...new Set(ctx.routes.filter(r => ids.includes(r.id)).map(r => r.customerName))]
    if (pick && !pick.routeId && owners.length > 1) throw ask(`"${who}" matches several customers. Whose meetings did you mean?`, few(owners))
    // a whole month is only ever swept for a customer the user named by its real name or alias
    if (monthOf && (!who || (!ids.length && !ctx.routes.some(r => names(r).includes(low(who)))))) throw ask(who ? `I don't know a customer called "${who}", so I won't collect a whole month of meetings for it. Which customer did you mean?` : 'Which customer do you want all the meetings for?')
    const keys = [who, pick?.customerName ?? '', ...ctx.routes.filter(r => ids.includes(r.id)).flatMap(r => names(r))].map(low).filter(k => k.length > 1)
    const want = low(op.target)
    const hm = /^\d{2}:\d{2}$/
    const list = ctx.meetings.filter(m => {
      if (m.logged || !hm.test(m.from) || !hm.test(m.to) || mins(m.to) <= mins(m.from) || !(monthOf ? m.date.slice(0, 7) === monthOf : only.has(m.date))) return false
      const owner = norm(m.customer ?? '')
      if (want && !word(m.subject, want)) return false
      return !keys.length || keys.some(k => (owner ? owner === norm(k) : word(m.subject, k)))
    })
    if (!list.length) throw ask(`I found no unlogged imported meetings${who ? ` for "${who}"` : ''} ${monthOf ? `in ${monthOf}` : `on ${only.size > 1 ? 'those days' : [...only][0] ?? 'that day'}`}. Check the customer, or name the days (for example "this week").`)
    return list.map(m => ({
      date: m.date,
      from: m.from,
      to: m.to,
      comment: m.subject,
      defaultHours: false,
      durationMinutes: mins(m.to) - mins(m.from),
      ...(pick ?? routeFor({ ...BLANK, customer: m.customer ?? '', task: op.task }, ctx)),
    }))
  }
  // Scope is decided only from the user's own words, read from the comma clause that carries this amount; the model never decides it.
  const scopeOf = (op: Op, amount: string, n: number): 'total' | 'daily' => {
    const said = (p: string) => TOTAL.test(p) || DAILY.test(p)
    const parts = src.split(/[,;\n]+/)
    const mine = parts.filter(p => p.includes(op.amount || amount) && p.includes(op.customer))
    const own = mine.length === 1 ? mine[0] : op.src ?? src
    // another amount states its own scope, so that wording must not leak onto this one
    const tied = parts.some(p => p !== own && said(p) && new RegExp(DUR.source, 'i').test(p))
    const w = said(own) || tied ? own : src
    const tot = TOTAL.test(w)
    const each = DAILY.test(w)
    if (tot !== each) return tot ? 'total' : 'daily'
    if (tot || tied) throw ask(`I can't tell whether ${amount}${op.customer ? ` for ${op.customer}` : ''} is the total across those ${n} days or the amount per day. Please put "in total" or "each day" right next to each amount, with a comma between entries.`)
    throw ask(`Is ${amount} the total across those ${n} days, or ${amount} each day?`, [
      { label: `${amount} in total`, answer: 'in total' },
      { label: `${amount} each day`, answer: 'each day' },
    ])
  }
  const build = async (ops: Op[]): Promise<VResult> => {
    const rows: PlanRow[] = []
    const notes = new Set<string>()
    const groups = new Map<string, { days: VDay[]; ops: Op[]; max: number | null }>()
    const solo = s.us.length === 1 && ops.length === 1
    let carry: string[] | null = null
    let last: { op: Op; dates: string[] } | null = null
    const datesOf = (op: Op): string[] => {
      // "שבוע שעבר לביא 4 שעות ביום, מרגנית 5 שעות ביום": a clause that names no day shares the days before it.
      if (op.when != null) {
        const said = datesFor(op.when, undefined, carry ? { ...ctx, selected: NONE } : ctx)
        return carry && said.join() === NONE ? carry : said
      }
      // A run of days in one line of a list ("6.12-10.12 ...") is not the day of another line.
      const mine = ops.length > 1 && op.day ? src.split(/[\n;,]+/).filter(p => p.includes(op.day) && p.includes(op.customer)) : []
      const line = mine.length === 1 ? mine[0] : src, days = /^(?:add|split)$/.test(op.action) ? daysIn(line) : line
      const own = dated(op) ? datesFor(days, op, ctx) : carry ?? datesFor(days, undefined, ctx)
      if (!solo) return own
      const all = probe(src) ?? []
      const alt = op.exclude ? excludeDates(all, op.exclude, ctx) : all
      return alt.length > own.length ? alt : own // the model dropped part of a range the text states
    }
    if (clar) notes.add('Part of the request was unclear, so please check the draft.')
    // "גלים 4 שעות ביום ואורנים 4 שעות ביום מ-13/12 עד 17/12": days that only the last one names are the days of all.
    const own = ops.length > 1 && ops.every(o => o.when != null && o.action === 'add') ? ops.map(o => probe(o.when!, NONE) ?? []) : []
    if (own.length && own.slice(0, -1).every(d => d.join() === NONE) && own[own.length - 1].join() !== NONE) carry = own[own.length - 1]
    for (let op of ops) {
      if (op.action === 'copy') { rows.push(...(await copy(op, notes))); continue }
      if (op.action === 'meetings') { rows.push(...meet(op)); continue }
      if (op.action === 'same') {
        // "today like last Monday": the day it names is the one to copy, never one to fill.
        const old = !last && op.target.trim() ? (probe(op.target, NONE) ?? []).filter(d => d !== NONE) : []
        if (old.length) {
          const to = op.day ? datesFor(op.day, undefined, ctx) : [ctx.selected]
          if (old.length > 1 || to.length > 1 || old[0] === to[0]) throw ask('Which day or week should I copy, and onto which day?')
          notes.add(`Copied your reports from ${old[0]}.`)
          rows.push(...(await clone([[old[0], to[0]]], op, notes)))
          continue
        }
        const to = datesOf(op)
        if (!last) { rows.push(...(await again(to, notes))); continue }
        if (to.join() === last.dates.join()) throw ask('Which day should get the same entry?')
        op = { ...last.op, day: op.day, until: op.until, period: op.period, exclude: op.exclude, when: op.when, customer: op.customer || last.op.customer, task: op.task || last.op.task }
      }
      if (!/^(add|split|fill)$/.test(op.action)) throw ask(HELP, top())
      let dates = datesOf(op)
      if (op.action === 'fill') {
        if (dates.length === 1 && dates[0] === ctx.selected && !op.day && !op.until && !time(op.when ?? src).date) {
          // No days named: the finished days of this month, never just the selected one.
          const month = ctx.today.slice(0, 7)
          dates = seq(`${month}-01`, 31).filter(d => d.startsWith(month) && d < ctx.today)
        }
        const past = dates.filter(d => d <= ctx.today)
        if (past.length) dates = past
        if (!op.customer) {
          if (ops.some(o => o !== op && /^(add|split)$/.test(o.action))) { carry = dates; continue }
          throw ask('Which customer should the missing hours go to?', top())
        }
      }
      carry = dates
      last = { op, dates }
      let days = await load(dates, notes)
      const slotT = op.start && op.end ? time(`${op.start}-${op.end}`) : null
      // scope words inside the amount span ("6 total hours") are read by scopeOf, not by the duration parser
      const amount = (op.amount || (solo && !slotT && !op.src ? s.all.span : '') || '').replace(TOTAL, ' ').replace(DAILY, ' ').replace(/\s+/g, ' ').trim()
      const full = FULL.test(amount)
      const share = PCT.test(amount) || REST.test(amount)
      const dur = share || full ? null : durationOf(amount)
      if (amount && !share && !full && dur == null) throw ask(`I couldn't read "${amount}" as an amount of time. How long was it?`)
      if (op.action !== 'fill' && !share && dur == null) {
        const tpl = slotT ? slot(op, slotT) : op.src ? await template(op.src, dates[0]) : null
        if (tpl) {
          for (const d of days) rows.push(...tpl.map(r => ({ ...r, date: d.date })))
          continue
        }
        if (!op.customer) throw ask('Which customer and hours should I log?', top())
        // Hours that are typed and that nothing has read are no request to fill the days.
        const unread = op.src ?? (ops.some(o => o.start && o.end) ? '' : src)
        if (CLOCK.test(unread) || (!op.src && !ops.some(given) && [DUR, SPELLED].some(r => src.replace(op.note, ' ').search(r) >= 0))) throw ask(DAYS)
        if (!op.src && !leaveRequest(op.customer) && ops.some(o => o !== op && given(o))) throw ask(`How long should I log for ${op.customer}?`)
        op = { ...op, action: 'fill' } // no hours given: fill each day up to its HRS target
      }
      if (!share && dur == null) {
        days = days.filter(d => d.target > d.logged)
        if (!days.length) throw ask('Those days already meet their HRS target (or are days off), so there is nothing to add.')
      }
      const scope = dur == null || slotT ? 'daily' : days.length < 2 ? 'total' : scopeOf(op, amount, days.length)
      const key = days.map(d => d.date).join()
      const g = groups.get(key) ?? { days, ops: [], max: null }
      g.ops.push({ ...op, amount: full ? '' : amount, scope })
      g.max = g.ops.length === 1 && dur != null && !slotT ? (scope === 'daily' ? dur * days.length : dur) : null
      groups.set(key, g)
    }
    // "9-12 Acme, the rest Orchid": what has a clock is no longer free.
    const taken = [...rows]
    for (const g of groups.values()) {
      const res = allocate(src, g.ops, g.days.map(d => ({ ...d, logged: d.logged + taken.filter(r => r.date === d.date).reduce((n, r) => n + rowMins(r), 0) })), ctx)
      if (!('rows' in res)) return res
      if (g.max != null && res.rows.reduce((a, r) => a + rowMins(r), 0) > g.max) throw ask('I could not split that amount safely. Please give the hours per day.')
      const pick = g.ops.length === 1 ? g.ops[0].pick : undefined
      rows.push(...res.rows.map(r => (pick && !r.routeId ? { ...r, ...pick } : r)))
      if (res.message) notes.add(res.message)
    }
    if (!rows.length) throw ask(`That did not produce any entries. ${HELP}`)
    if (rows.length > MAX) throw ask(`That would create ${rows.length} rows; the limit is ${MAX}. Please narrow the range.`)
    rows.sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from))
    const message = [...notes].join(' ')
    return message ? { rows, message } : { rows }
  }

  // ---- complete the days below their HRS target ----
  // The amount is only what HRS says is missing. null = not such a request, or one with shares, which the general engine divides.
  const fillGaps = async (): Promise<VResult | null> => {
    const want = readFill(src, ctx.today)
    if (!want) return null
    const t = time(want.work)
    if (t.from && t.to && !t.fullDay) return null
    const amount = t.durationMinutes != null && !t.fullDay ? t.durationMinutes : (SPELLED.exec(want.work) ? durationOf(SPELLED.exec(want.work)?.[0] ?? '') : null)
    if (amount != null && TOTAL.test(want.work)) return null
    // Whose time it is, in the text or, when the exclusion ran to the end of the line, inside it.
    const read = (s: string) => {
      const own = fillSubject(time(s.replace(new RegExp(SPELLED.source, 'gi'), ' ')).remainder)
      const d = own ? suggestDraft(own, ctx.today, ctx.routes) : null
      return { own, d, known: !!d && (!!d.match || !!d.customerName) }
    }
    let who = read(want.work)
    if (!who.known && want.exclude) { const other = read(want.exclude); if (other.known) who = other }
    const { own, d } = who
    if (!who.known && own && namesCustomer(own, ctx.routes)) throw ask(`Several customers fit "${own}". Name one, or give each a share, for example "60% A and the rest B".`)
    let dates: string[]
    const month = ctx.selected < ctx.today ? ctx.selected.slice(0, 7) : ctx.today.slice(0, 7)
    if (want.from) dates = seriesDates({ from: want.from, to: want.to, step: 1 }, MAX)
    else {
      dates = datesFor(want.days, undefined, { ...ctx, selected: NONE })
      if (dates.join() === NONE) dates = seq(`${month}-01`, 31).filter(x => x.startsWith(month)) // no days named: the month on screen
    }
    const one = dates.length === 1
    // Today is still being worked, so it is completed only when it is named.
    const late = !one && !want.today && dates.includes(ctx.today)
    dates = dates.filter(x => x < ctx.today || (x === ctx.today && !late))
    if (!dates.length) throw ask('Those days have not passed yet. Which past days should I complete?')
    if (want.exclude) dates = excludeDates(dates, want.exclude, ctx)
    if (!dates.length) return { rows: [], message: 'No days are left to complete.' }
    const [first, last] = [dates[0], dates[dates.length - 1]].map(x => dayjs(x).format('D MMM'))
    const span = one ? `on ${first}` : `from ${first} to ${last}`
    const days = (await load(dates, new Set())).filter(x => !x.holiday && x.target > x.logged)
    if (!days.length) return { rows: [], message: `No hours are missing ${span}.` }
    const gap = days.reduce((n, x) => n + x.target - x.logged, 0)
    const size = `${hours(gap)} on ${days.length} ${days.length === 1 ? 'day' : 'days'}`
    if (!d || !who.known) throw ask(own ? `I don't know a customer called "${own}". Missing: ${size}. Which customer should get them?` : `Missing: ${size}. Which customer should get them?`, top())
    const pick = d.match ? { routeId: d.match.id, customerName: d.match.customerName } : { routeId: '', customerName: d.customerName, candidateIds: d.candidateIds }
    const random = ctx.random ?? Math.random
    const starts = new Map<number, number>()
    const rows = days.map((x): PlanRow => {
      const n = Math.min(amount ?? Infinity, x.target - x.logged)
      let from = '', to = ''
      // A whole missing day leaves no room to move inside 09:00-18:00, so random hours vary its start instead.
      if (want.random && !x.entries.length && !x.logged && n > 420 && n <= 600) {
        const all = Array.from({ length: 9 }, (_, i) => 480 + i * 15), least = Math.min(...all.map(s => starts.get(s) ?? 0))
        const pool = all.filter(s => (starts.get(s) ?? 0) === least), s = pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))]
        starts.set(s, (starts.get(s) ?? 0) + 1)
        ;[from, to] = [s, s + n].map(m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)
      }
      return { date: x.date, from, to, comment: want.note || DEFAULT_WORK_NOTE, defaultHours: false, durationMinutes: n, ...pick }
    })
    return { rows, message: [`Missing ${span}: ${size}.`, late ? 'Today is not included.' : '',
      'Uncheck days you did not work and set the real hours.'].filter(Boolean).join(' ') }
  }

  // ---- one piece of work on a run of days ("from the 13th, every 2 days, at random hours") ----
  // Read locally, so it works the same with the model off. The amount is never made up: random hours choose
  // when in the day, the user says how long.
  const series = async (): Promise<VResult | null> => {
    const found = readSeries(src, ctx.today, ctx.routes)
    if (!found || 'question' in found) return found
    const run = found.series
    const notes = new Set<string>()
    let dates = run.single ? datesFor(run.work, undefined, ctx) : seriesDates(run, MAX)
    if (run.exclude) dates = excludeDates(dates, run.exclude, ctx)
    const days = await load(dates, notes)
    const work = [TOTAL, DAILY].reduce((a, r) => a.replace(new RegExp(r.source, 'gi'), ' '), run.work).replace(/\s+/g, ' ').trim()
    const d = suggestDraft(run.single ? datedLine(work, ctx.today, ctx.routes).line : work, ctx.today, ctx.routes)
    if (d.warnings.length) throw ask(d.warnings[0])
    const spelled = d.from || d.to || d.durationMinutes != null ? '' : SPELLED.exec(work)?.[0] ?? ''
    const clock = !!(d.from && d.to)
    const each = clock ? null : d.durationMinutes ?? (spelled ? durationOf(spelled) : null)
    if (clock && !d.fullDay && run.random) throw ask('Random times or fixed hours? Give an amount for each day (for example 2 hours), or leave out the random times.')
    if (!clock && (d.from || d.to) && each == null) throw ask('What are the start and end times?')
    if (!clock && each == null && run.random) {
      throw ask(days.length > 1 ? `How long should I log on each of the ${days.length} days?` : 'How long should I log?',
        [1, 2, 3, 4].map(n => ({ label: n === 1 ? '1 hour' : `${n} hours`, answer: n === 1 ? '1 hour' : `${n} hours` })))
    }
    const rest = (spelled ? d.commentSource.replace(spelled, ' ') : d.commentSource).trim()
    if (!d.match && !d.customerName && !/\p{L}/u.test(rest)) throw ask('Which customer should I log?', top())
    const total = each != null && TOTAL.test(run.work)
    const share = (i: number) => (each == null ? null : !total ? each : Math.floor(each / days.length) + (i < each % days.length ? 1 : 0))
    const pick = d.match ? { routeId: d.match.id, customerName: d.match.customerName }
      : d.customerName ? { routeId: '', customerName: d.customerName, candidateIds: d.candidateIds }
        : { routeId: '', aliasSource: rest }
    const comment = run.note || (spelled && d.comment === spelled ? '' : d.comment.replace(spelled, ' ').replace(/\s+/g, ' ').trim()) || DEFAULT_WORK_NOTE
    const [from, to] = clock ? [d.from as string, d.to as string] : each == null ? ['09:00', '18:00'] : ['', '']
    if (!run.single && run.to === ctx.today && days.length > 1) notes.add(`${days[0].date} to ${days[days.length - 1].date}${run.step > 1 ? `, every ${run.step} days` : ', every workday'}.`)
    return {
      rows: days.map((x, i) => ({ date: x.date, from, to, comment, defaultHours: !clock && each == null, durationMinutes: from ? mins(to) - mins(from) : share(i), ...pick })),
      message: [...notes].join(' '),
    }
  }
  const filled = await fillGaps().catch(asQuestion)
  if (filled) return filled
  const says = (hints as { intent?: string } | undefined)?.intent
  if (says !== 'edit' || !/דיווח|דוח|\breport/i.test(src)) {
    const done = await series().catch(asQuestion)
    if (done) return done
  }

  // ---- routing between legacy and V2 ----
  const run = (ops: Op[]) => build(ops).catch(asQuestion)
  const edits = model.filter(o => /^(change|remove|transfer)$/.test(o.action))
  // "the same" as an older report, or as the entry before it without a day of its own, needs a word for it in the text.
  const alike = SAME.test(src) || COPY.test(src) || AGAIN.test(src)
  // A week or a month that only the model saw, in a text that names no day, is none.
  const madeUp = (o: Op) => { try { return /^(?:add|split)$/.test(o.action) && ranged(o) && !o.day && !o.until && datesFor(daysIn(src), o, { ...ctx, selected: NONE }).join() === NONE } catch { return false } }
  let plan = model.filter(o => !edits.includes(o) && o.action !== 'clarify' && !(s.all.clock && /^(copy|fill|meetings)$/.test(o.action)) &&
    !(o.action === 'same' && !alike && (o === model[0] || !dated(o)))).map((o): Op => madeUp(o) ? { ...o, period: 'single' } : o)
  const marks = (src.match(AMT) ?? []).length
  // A slash date is never a clock, and one unreadable amount beside an exclusion is not an amount: the model misread
  // the sentence, so a clear local reading wins before anything is dispatched.
  const amt = plan.length === 1 ? plan[0].amount.trim() : ''
  const vague = src.search(EXCL) >= 0 && (/^(?:כל|all)$/iu.test(amt) || (!!amt && !PCT.test(amt) && !REST.test(amt) && !FULL.test(amt) && durationOf(amt) == null))
  if (s.loc && !edits.length && (vague || plan.some(o => /\d\s*\/\s*\d/.test(`${o.start} ${o.end}`)))) plan = ([] as Op[]).concat(s.loc)
  // Distrust the model when the text clearly states one action, or when it expanded one ranged duration into several ops.
  // "the rest of the day" / "שאר היום" is an amount, not the date "today": such an op stays on the day the text names,
  // and when the model lost the remainder, its one unreadable amount gets the user's own wording back.
  const restHit = REST.exec(src)
  if (restHit && plan.length) {
    const dayText = src.replace(new RegExp(REST.source, 'gi'), ' ')
    const now = (d: string) => /\btoday\b|(?<![א-ת])היום(?![א-ת])/i.test(d) || (!!d && d === String(ctx.today))
    const lead = plan.find(o => !!o.day && !now(o.day))
    const odd = (o: Op) => /^(add|split)$/.test(o.action) && !(o.start && o.end) && !PCT.test(o.amount) && !REST.test(o.amount) && !FULL.test(o.amount) && durationOf(o.amount) == null
    const lost = !plan.some(o => REST.test(o.amount)) && plan.filter(odd).length === 1
    plan = plan.map(o => {
      const p: Op = !now(dayText) && now(o.day) ? { ...o, day: lead?.day ?? '', until: lead?.until ?? '', period: lead?.period ?? 'single' } : o
      return { ...p, amount: lost && odd(o) ? restHit[0] : p.amount, ...(p.day || p.when ? {} : { when: dayText }) }
    })
  }
  // filler wording the model put in a fill op's amount ("missing hours") is not an amount; the local fill op carries none
  plan = plan.map(o => (o.action === 'fill' && !!o.amount && !PCT.test(o.amount) && !REST.test(o.amount) && !FULL.test(o.amount) && durationOf(o.amount) == null ? { ...o, amount: '' } : o))
  // A locally matched "<entry> ... and <day> the same" pair is exact; a model proposal for it is never better and can duplicate the target day.
  const samePair = (s.loc?.length ?? 0) > 1 && !!s.loc?.some(o => o.action === 'same')
  // Customers with days of their own beside days left out are read here: a plan has one range and would give it to each of them.
  if (samePair || (s.own && !edits.length) || (s.strong && !plan.some(hard)) || (s.range && s.us.length === 1 && marks < 2 && plan.length > 1)) plan = []
  // Legacy repeats one stated amount on every day it finds, so a multi-day total must never be handed to it.
  const viaLegacy = async (): Promise<VResult | null> => {
    if (edits.length || s.all.clock || marks > 1 || !TOTAL.test(src)) return null
    const old = await Promise.resolve().then(() => planReports(src, ctx.today, ctx.selected, ctx.routes, hints)).catch(() => null)
    const n = old && 'rows' in old ? new Set((old.rows ?? []).map(r => r.date)).size : 0
    return n > 1 ? { question: `I found ${n} days but could not safely spread that total over them. Please name the days, for example "6 hours in total, Sunday to Tuesday".` } : null
  }
  if (!plan.length) {
    if (s.err) return asQuestion(s.err)
    if (s.loc) return run(s.loc)
    if (clar && !edits.length && !s.all.clock && !s.all.dur) {
      const d = draft(src)
      if (!d?.match && !d?.choices.length) return asQuestion(ask(HELP, top()))
    }
    return viaLegacy()
  }
  if (edits.length) return { question: 'I can draft new entries or change existing reports, but not both in one message. Which should I do first?' }
  // Malformed proposal: a copy / fill / meetings action the text never asked for, a dropped exception, or ops next to a clarify.
  const stray = (o: Op) => (o.action === 'copy' && !COPY.test(src)) || (o.action === 'fill' && !FILL.test(src)) || (o.action === 'meetings' && !MEET.test(src))
  const exPhrase = (EXCL.exec(src)?.[1] ?? '').trim()
  const lostEx = !!exPhrase && (s.range || plan.some(ranged)) && !plan.some(o => !!o.exclude || (!!o.note && (o.note.includes(exPhrase) || exPhrase.includes(o.note))))
  if (clar || lostEx || plan.some(stray)) {
    if (s.err) return asQuestion(s.err)
    if (s.loc) return run(s.loc) // the user's own words are clear enough
    if (plan.length > 1) return { question: 'I could not safely match every part of that. Please send one entry per message, or restate it.' }
    plan = [{ ...plan[0], action: stray(plan[0]) ? 'add' : plan[0].action, exclude: plan[0].exclude || (lostEx ? exPhrase : '') }]
  }
  // The model gives a few entries at most, and may leave one out of a shorter list: more are written than it gave.
  const less = s.said > plan.length, cut = plan.length >= MODEL_LIMIT.entries
  const told = (v: VResult): VResult => less && 'rows' in v ? { ...v, message: [v.message, PART].filter(Boolean).join(' ') } : v
  if (plan.some(hard) || s.range) return told(await run(plan))
  if (plan.length < 2 && !ranged(plan[0])) return viaLegacy() // ordinary single entry
  const rules = async (text: string): Promise<PlanRow[]> => {
    const old = await Promise.resolve().then(() => planReports(text, ctx.today, ctx.selected, ctx.routes, hints)).catch(() => null)
    return old && 'rows' in old ? old.rows ?? [] : []
  }
  // A heading or a sum is no report, but the rules stop at it: without it they may read every entry.
  const unsaid = async (v: VResult): Promise<VResult> => {
    const lines = src.split('\n'), entries = lines.filter(l => !SUM.test(l) && stated(l))
    const all = less && 'rows' in v && entries.length < lines.length ? await rules(entries.join('\n')) : []
    return 'rows' in v && whole(all, v.rows, cut) ? { rows: all, message: PART } : told(v)
  }
  if (!s.all.clock && TOTAL.test(src)) return unsaid(await run(plan)) // a stated total never goes to legacy, which repeats it per day
  // Classic multi entry or explicit range: keep legacy unless it cannot produce the same days.
  const v = await build(plan).catch(() => null)
  if (!v || !('rows' in v) || new Set(v.rows.map(r => `${r.date} ${r.from} ${r.to}`)).size < v.rows.length) return null
  const had = await rules(src)
  const sig = (r: PlanRow[]) => r.map(x => x.date).sort().join()
  return had.length && (sig(had) === sig(v.rows) || (less && whole(had, v.rows, cut))) ? null : unsaid(v)
}
