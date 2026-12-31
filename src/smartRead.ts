import dayjs from 'dayjs'
import type { EditRequest } from './reportEditDraft'
import { namesHours, saidAbout } from './ai/hours'
import { bySix, CLOSE, heldBy, type SmartDay, type Span } from './smartSlots'
import { hhmm, mins } from './smartBatch'
import { beforeNote, CUE, detectReportIntent, EDIT, moreNote, NOUN, UNSUPPORTED } from './reportEditDraft'
import { leaveRequest } from './smartAbsence'
import { niceDate } from './niceDates'
import { DAY_WORD, EN, HE, isLeftOut, leavesOut, monthRuns, namesDays, unclearOut, withoutOut, written } from './smartDayLists'
import { leftDays, loneDay, lostAbsence, openLines, openStart, saidRun, theRest, twoWays } from './smartEntries'
import { holdWords, takesBreak, wholeRun } from './smartHold'
import { openLength, writeHours } from './smartHours'
import { LIST_MAX, oneMore, type ListRow } from './smartRequest'
import { customerRoutes, namesCustomer, suggestDraft, type Route } from './smartLog'
import { LINE_LIMIT, SENTENCE_LIMIT, type DraftHints } from './smartLogContract'
import { cutNote, DEFAULT_WORK_NOTE, plainText } from './smartNote'
import { A_WEEK, clearList, clearReport, datedLine, LEFT_OUT, namedYears, onTop, planReports, RISKY, shift, TAKEN_BACK, type PlanRow } from './smartPlan'
import type { Preview, SmartQuestion } from './smartStore'
import { bareReports, planV2 } from './smartV2Plan'
import { heldDays, newWords, plainChange } from './smartRefine'
import { asksMore, changed, crowded, DAYP, goesOn, len, newRow, reviseV2 } from './smartV2Changes'
import { onDay } from './smartV2Context'
import type { VContext, VResult } from './smartV2Types'
import { parseSmartTime } from './smartTime'
import { writeWeekdays } from './smartWeekdays'
import { withoutWork } from './smartWork'
import { readShares, takeShares, type Share } from './smartShares'

// From one sentence to something that can be reviewed: a draft, a list, a question, a change of an existing report, or
// the reason why not. Nothing here saves, and a task is never guessed.

export type Reading =
  | { kind: 'draft'; draft: Preview }
  | { kind: 'rows'; rows: ListRow[]; notice?: string; error?: string }
  | { kind: 'ask'; ask: SmartQuestion }
  | { kind: 'edit'; request: EditRequest }
  /** Understood, and there is nothing to report. */
  | { kind: 'none'; notice: string }
  | { kind: 'error'; error: string }

/**
 * hear = the local model, which may answer nothing. ranked = the same tasks, most used first; it only orders open choices.
 * days = what HRS holds on the days of the list under review.
 */
type Reader = { ctx: VContext; routes: Route[]; ranked: Route[]; hear: (text: string, mode: 'plan' | 'revise') => Promise<DraftHints | undefined>; ai: boolean; days?: Record<string, SmartDay> | null }

export const TAGGED = /\[HRS-PM:/i
/** Why a text is not read at once, or ''. Nothing of it is ever cut off. */
export function tooLong(typed: string): string {
  const text = typed.trim(), n = (length: number) => length.toLocaleString('en-US')
  if (text.length > SENTENCE_LIMIT) return `${n(text.length)} characters. Smart Log reads ${n(SENTENCE_LIMIT)} at once, so log this in two parts.`
  // Every day in a line is weighed against the whole line, and nobody names a hundred of them.
  const line = text.length > 600 && text.split('\n').map(l => cutNote(l).body).find(l => l.length > LINE_LIMIT || l.split(/\d[./]\d/).length > 100)
  return line ? `One line has ${n(line.length)} characters. Put every report on its own line, and a long description after “note:”.` : ''
}
const FAILED = 'This request could not be planned. Edit the text and try again.'
const NOTHING = 'No reports to add were found. Edit the text and try again.'
const UNCHANGED = 'That change could not be applied. The draft is unchanged.'
const no = (error: string): Reading => ({ kind: 'error', error })
const isDay = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && dayjs(date).format('YYYY-MM-DD') === date

// Rows from the 2.0 planner are proposals for the review panel. A broken date rejects
// the whole plan; an unknown task id becomes an open choice (never a guess), with its
// candidates in the order of `known` (most used first).
export function v2Rows(rows: unknown, known: Route[]): PlanRow[] | null {
  if (!Array.isArray(rows)) return null
  const rank = new Map(known.map((r, i) => [r.id, i] as const))
  const out: PlanRow[] = []
  for (const r of rows as PlanRow[]) {
    if (!r || typeof r.date !== 'string' || !isDay(r.date)) return null
    const routeId = typeof r.routeId === 'string' && rank.has(r.routeId) ? r.routeId : ''
    const row: PlanRow = {
      date: r.date, from: typeof r.from === 'string' ? r.from : '', to: typeof r.to === 'string' ? r.to : '',
      comment: (typeof r.comment === 'string' && r.comment.trim()) || DEFAULT_WORK_NOTE, routeId, defaultHours: r.defaultHours === true
    }
    if (typeof r.durationMinutes === 'number' && Number.isInteger(r.durationMinutes) && r.durationMinutes > 0 && r.durationMinutes < 1440) row.durationMinutes = r.durationMinutes
    if (!routeId) {
      const ids = Array.isArray(r.candidateIds) ? Array.from(new Set(r.candidateIds.filter(id => rank.has(id)))) : []
      ids.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0))
      if (typeof r.customerName === 'string' && r.customerName) row.customerName = r.customerName
      if (ids.length) row.candidateIds = ids
      if (typeof r.aliasSource === 'string' && r.aliasSource) row.aliasSource = r.aliasSource
    }
    out.push(row)
  }
  return out
}

const IDLE = /^(?:אני\s+)?לא\s+עבדתי(?:\s+(?:בכלל|כלל))?$|^i?\s*(?:didn['’]?t|did\s+not)\s+work(?:\s+at\s+all)?$/iu
const QUESTION = /^(?:כמה\s+(?:שעות|זמן|ימים)|מתי|האם|מה\s+(?:דיווחתי|עשיתי)|how\s+(?:many|much|long)|when|did\s+i|have\s+i|what\s+did)(?![\p{L}\p{N}])(?=.*(?:\?\s*$|דיווחתי|עבדתי|יש\s+לי|חסר|נשאר|reported|worked|missing|left))/iu
/** A sentence that is no report and no change of one: what to tell instead of offering a draft of it. */
function noReport(typed: string, today: string): string {
  const text = plainText(typed).trim()
  if (QUESTION.test(text)) return 'This question was not understood.'
  return IDLE.test(parseSmartTime(text, today).remainder.replace(/[.!\s]+$/, '').trim())
    ? 'You did not work, so there is nothing to log. For an absence write, for example, "vacation yesterday".' : ''
}

const quoted = (words: string) => (/[א-ת]/.test(words) ? `"\u2067${words}\u2069"` : `"${words}"`)
const mark = (text: string) => quoted(/[א-ת]/.test(text) ? 'הערה:' : 'note:')
const WEEKDAY = new RegExp(`(?<!\\p{L})(?:${EN}|[בהלש]?יום\\s+(?:${HE}|[א-ו]))(?!\\p{L})`, 'iu')
/** A length or a day that stopped a report can be a word of the comment: how to keep it there. */
function wayOut(error: string, text: string, comment: string) {
  if (comment === DEFAULT_WORK_NOTE) return error
  if (/^(?:Entry \d+: )?(?:Duration does not match|Check the duration|Specify one time)/.test(error)) return `${error} If a time belongs to the comment, write it after ${mark(text)}.`
  if (/^(?:Entry \d+: )?The dates are unclear/.test(error) && text.search(A_WEEK) >= 0) return `${error} If a week belongs to the comment, write it after ${mark(text)}.`
  if (/^(?:Entry \d+: )?Specify one date/.test(error)) return `${error} If a day belongs to the comment, write it after ${mark(text)}.`
  return /^(?:Entry \d+: )?Check the calendar date/.test(error) && WEEKDAY.test(text) ? `${error} Write the day first, or after ${mark(text)} if it belongs to the comment.` : error
}

/** "9-12 ללא ה-15.12", or a run that was not understood: hours are never proposed for a day that the text leaves out. */
function logsLeftOut(got: Reading | null, typed: string, today: string, routes: Route[]) {
  const lines = typed.split('\n').map(line => cutNote(line).body), text = lines.join('\n'), out = isLeftOut(text, today)
  const all = got?.kind === 'rows' ? got.rows : got?.kind === 'draft' && got.draft.from && got.draft.to ? [{ ...got.draft, date: got.draft.dateField }] : []
  // Without a customer it can be an absence, and nothing is logged before one is chosen.
  const rows = all.filter(row => out(row.date) && (row.routeId || row.customerName || row.candidateIds?.length))
  // "Acme this week except Monday", and another line that has that Monday.
  if (!rows.length || leaveRequest(text) || lines.some(line => namesCustomer(line, routes) && !leavesOut(line, today)())) return false
  const named = withoutOut(text, today).split(/[\n,;]/).map(part => {
    const days = writeWeekdays(part, today, routes, 0)
    // The last day of a run is not named by itself, and another customer's day is not this one's.
    return { date: wholeRun(part, today, routes) ? null : parseSmartTime(datedLine('text' in days ? days.text : part, today, routes).line, today).date, whose: customerRoutes(part, routes) }
  })
  return rows.some(row => {
    const customer = routes.find(r => r.id === row.routeId)?.customerName ?? row.customerName
    return !named.some(day => day.date === row.date && (!customer || !day.whose.length || day.whose.some(r => r.customerName === customer)))
  })
}
/** What has an hour of its own inside the work. */
const MEETS = /(?<!\p{L})(?:ה|ב|ל|ו)?(?:פגיש|ישיב|שיח|דמו)\p{L}*(?:\s+\p{L}+){0,2}\s+$/u
/** "Acme 9-17 design since Dec 14", "design on the 14th": no day is typed for the report, but its words can be meant as one. */
function whichDays(read: Reading | null, notes: string, held: string, { ctx: { today, selected }, routes }: Reader): Omit<SmartQuestion, 'mode' | 'base'> | string | null {
  const only = { label: selected === today ? 'Only today' : `Only ${niceDate(selected)}`, answer: written(selected) }
  const all = read?.kind === 'rows' ? read.rows : read?.kind === 'draft' && !read.draft.date ? [{ ...read.draft, date: read.draft.dateField }] : []
  // Also when the app would ask for the date: one date is no answer to a run of days.
  const runs = all.flatMap(row => ((row.from && row.to) || row.durationMinutes) && !notes.includes(row.comment) ? saidRun(row.comment, today) ?? [] : []), run = runs[0]
  if (run && all.every(row => row.date === selected || !row.date)) return runs.length > 1 ? run.said : { question: `Does ${quoted(run.said)} mean every workday from ${niceDate(run.from)} to ${niceDate(run.to)}, or is it part of the comment?`, choices: [{ label: `${niceDate(run.from)} to ${niceDate(run.to)}`, answer: `from ${written(run.from)} to ${written(run.to)}` }, only] }
  if (read?.kind === 'draft' && read.draft.dateUnread) return null
  const typed = held.split('\n').map(line => cutNote(line).body).some(body => body.search(DAY_WORD) >= 0 || !!parseSmartTime(body, today).date || datedLine(body, today, routes).line !== body)
  if (typed || !all.length || all.some(row => row.date !== selected || !((row.from && row.to) || row.durationMinutes))) return null
  for (const { comment, from, to } of all) {
    if (notes.includes(comment)) continue
    // "design without the 20th" says which day it is not.
    const said = withoutOut(comment, today), rest = theRest(said, today, routes), start = openStart(said, selected, today), found = start ? null : loneDay(said, selected, today)
    if (rest) return rest
    if (start) return { question: `Does ${quoted(start.said)} mean every workday from ${niceDate(start.from)}, or is it part of the comment?`, choices: [{ label: `Every workday from ${niceDate(start.from)}`, answer: 'every workday' }, only] }
    // "גלים 9-12 פגישה ב-10 עם דנה": inside the hours of the report it is the hour of that meeting. At the end of the text a day is typed, too.
    const hour = /^ו?ב[-־]?\s?(\d{1,2})$/u.exec(found?.said ?? '')?.[1].padStart(2, '0') + ':00', at = found ? said.indexOf(found.said) : 0
    const one = found && from && to && from <= hour && hour < to && MEETS.test(said.slice(0, at)) && /^\s+\p{L}/u.test(said.slice(at + found.said.length)) ? null : found
    // Several days behind several reports: an answer could not say whose they are.
    if (one && (!one.dates.length || (one.dates.length > 1 && all.length > 1))) return one.said
    if (one) return { question: `${one.dates.length > 1 ? 'Are' : 'Is'} ${quoted(one.said)} the ${one.dates.length > 1 ? 'days' : 'day'} of the report, or part of the comment?`, choices: [{ label: one.dates.map(niceDate).join(', '), answer: one.dates.map(written).join(', ') }, only] }
  }
  return null
}
const slots = (rows: PlanRow[]) => rows.map(row => [row.date, row.from || row.durationMinutes, row.to].join(' ')).sort().join()
/** Every line names its own days and hours: is it read here in full, and does the plan of a model say something else? It has one range for the whole text. */
function onOtherDays(got: Reading | null, own: Reading | null): boolean {
  return own?.kind === 'rows' && own.rows.every(row => row.date && ((row.from && row.to) || row.durationMinutes) && (row.routeId || row.customerName || row.candidateIds?.length)) &&
    !onTop(own.rows) && !(got?.kind === 'rows' && slots(got.rows) === slots(own.rows))
}
/** Reads a sentence for the day in `ctx.selected`, which counts only when the text names no day itself. */
export async function readSentence(typed: string, reader: Reader, current: () => boolean): Promise<Reading | null> {
  const both = typed.split('\n').map(line => twoWays(cutNote(line).body, reader.ctx.today)).find(Boolean)
  if (both) return no(`${quoted(both.said)} can mean two things. ${both.write}`)
  const split = openHours(typed, line => cutNote(line).body, reader.routes) ? null : readShares(typed, reader.ctx.today, reader.routes)
  if (split && !('text' in split)) return 'error' in split ? no(split.error) : { kind: 'ask', ask: { mode: 'plan', base: typed, ...split } }
  const shared = split && await readParts(typed, split.text, split.shares, reader, current), got = shared || !current() ? shared : await readWhole(typed, reader, current)
  if (got?.kind !== 'rows' || !oneMore(typed, '')) return got
  const about = wordsFor(typed, reader.routes)
  return { ...got, rows: got.rows.map(row => oneMore(about(row), row.comment) ? { ...row, more: true } : row) }
}
/** What the text says about each report. Its comments say nothing about the hours. */
function wordsFor(typed: string, routes: Route[]) {
  const about = saidAbout(typed.split('\n').map(line => cutNote(line).body).join('\n'), routes)
  return (row: PlanRow) => about(...[routes.find(route => route.id === row.routeId)?.customerName ?? row.customerName].flatMap(name => name ? [name] : []))
}
async function readWhole(typed: string, reader: Reader, current: () => boolean): Promise<Reading | null> {
  const { today, selected } = reader.ctx, dated = openLines(typed, today, selected, reader.routes), held = holdWords(dated, today, reader.routes)
  const logs = (got: Reading | null) => logsLeftOut(got, held.text, today, reader.routes)
  let got = await readHeld(held.text, reader, current)
  if (reader.ai) {
    const lines = held.text.split('\n').map(line => cutNote(line).body).filter(line => line.trim()), alone = () => readHeld(held.text, { ...reader, hear: async () => undefined, ai: false }, current)
    // The model may name one of the days to leave out and forget the others: then the text is read without it.
    if (logs(got)) got = await alone()
    else if (lines.length > 1 && lines.every(line => !TAKEN_BACK.test(line) && detectReportIntent(line, today).kind === 'create' && namesDays(line, today, reader.routes))) { const own = await alone(); if (onOtherDays(got, own)) got = own }
  }
  // "except the first week": several days, and which of them to leave out is not said.
  if (got?.kind === 'rows' && got.rows.some(row => row.date !== got.rows[0].date) && unclearOut(dated, reader.routes)) return no(LEFT_OUT)
  if (logs(got)) return no('A day that the text leaves out would be logged. Name the days to log, for example "from 01/12/2026 to 15/12/2026".')
  const read = held.back(got), notes = typed.split('\n').map(line => cutNote(line).note).join('\n')
  const which = whichDays(read, notes, held.text, reader)
  if (which && typeof which !== 'string') return { kind: 'ask', ask: { mode: 'plan', base: typed, ...which } }
  // Only what is ready to be logged: a report without its day or hours is asked about on the screen.
  const ready = (read?.kind === 'rows' ? read.rows : read?.kind === 'draft' && read.draft.date && !read.draft.dateUnread ? [read.draft] : []).filter(row => !notes.includes(row.comment) && ((row.from && row.to) || row.durationMinutes))
  const absence = ready.map(row => lostAbsence(row.comment)).find(Boolean), left = which ?? ready.map(row => leftDays(row.comment, today) ?? theRest(row.comment, today, reader.routes)).find(Boolean)
  if (absence) return no(`Write ${quoted(absence)} on a line of its own, or after ${mark(typed)} if it belongs to the comment.`)
  if (left) return no(`${quoted(left)} was not read as a day. Write all the days together, for example "20.12, 22.12", or write it after ${mark(typed)} if it belongs to the comment.`)
  // "planning until December 31, 2026": a date that stays in the comment stays as it was typed.
  const dates = new Map<string, string>(), asTyped = <T extends { comment: string }>(row: T): T => ({ ...row, comment: [...dates].reduce((said, [date, words]) => typed.includes(date) ? said : said.split(date).join(words), row.comment) })
  for (const line of typed.split('\n')) namedYears(cutNote(line).body, today, dates)
  return !dates.size ? read : read?.kind === 'rows' ? { ...read, rows: read.rows.map(asTyped) } : read?.kind === 'draft' ? { ...read, draft: asTyped(read.draft) } : read
}

/** Shares of a day, "גלים חצי יום אורנים חצי יום": read with hours of their own, the same for every model, and then given their part of what HRS expects. */
async function readParts(typed: string, text: string, shares: Share[], reader: Reader, current: () => boolean): Promise<Reading | null> {
  const { ctx, routes } = reader, said = (words: string) => shares.reduce((s, x) => s.split(`${x.from}-${x.to}`).join(x.said), words).replace(/\s+,/g, ',')
  const got = await readWhole(text, { ...reader, hear: async () => undefined, ai: false }, current)
  if (!got || got.kind === 'none' || got.kind === 'edit') return null
  if (got.kind === 'error') return no(said(got.error))
  if (got.kind === 'ask') return { kind: 'ask', ask: { ...got.ask, base: typed, question: said(got.ask.question) } }
  const draft = got.kind === 'draft' ? got.draft : null
  // Its day or something else still has to be put right: the draft asks for it, and its hours are not those of the text.
  if (draft && (draft.warnings.length || draft.dateUnread)) return { kind: 'draft', draft: { ...draft, from: '', to: '', durationMinutes: null, comment: said(draft.comment) } }
  const rows = draft ? [lengthRow(draft, draft.dateField, routes)] : got.kind === 'rows' ? got.rows : [], days = shares.some(s => s.part || s.rest) ? await ctx.days(Array.from(new Set(rows.map(row => row.date)))).catch(() => null) : {}
  if (!days && shares.some(s => s.rest)) return no(FAILED)
  const taken = takeShares(rows, shares, date => ({ target: days?.[date]?.target || ctx.reported?.(date)?.target || 540, logged: days?.[date]?.logged ?? 0 }))
  if (taken === 'full') return { kind: 'ask', ask: { mode: 'plan', base: typed, question: 'There is no time left to allocate for that. How long should I log?' } }
  return taken && { ...(got.kind === 'rows' ? got : {}), kind: 'rows', rows: taken.map(row => ({ ...row, comment: said(row.comment), ...(row.aliasSource ? { aliasSource: said(row.aliasSource) } : {}) })) }
}

/** "3-4 hours" is not one length, in a new sentence and in a change. said = the line without its comment. */
function openHours(typed: string, said: (line: string) => string, routes: Route[], now?: number[]) {
  const names = routes.map(r => `${r.projectName} ${r.name}`).join('\n').toLowerCase(), open = typed.split('\n').map(line => openLength(said(line), names, now)).find(Boolean)
  return open ? no(`${quoted(open.said)} is not one length. Write one, for example ${quoted(open.one)}, or the times, for example "9-13". If it belongs to the comment, write it after ${mark(typed)}.`) : null
}

async function readHeld(typed: string, { ctx, routes, ranked, hear, ai }: Reader, current: () => boolean): Promise<Reading | null> {
  const today = ctx.today, other = noReport(typed, today)
  if (other) return { kind: 'none', notice: other }
  if (takesBreak(typed, today)) return no(`A break is not taken off the hours. Log the time before and after it, for example "9-12, 12:30-17", or write it after ${mark(typed)} to log all of it.`)
  const open = openHours(typed, line => cutNote(line).body, routes)
  if (open) return open
  const days = writeWeekdays(writeHours(monthRuns(typed, today, routes)), today, routes)
  if ('question' in days) return { kind: 'ask', ask: { mode: 'plan', base: typed, ...days } }
  const text = days.text
  // An explicit, single leave request belongs to the user's actual absence
  // catalogue. A model hint or previous nickname must not turn vacation into sick leave.
  const leave = !/[\n;]|\b(?:except|excluding|instead)\b|למעט|חוץ|במקום/i.test(text) && leaveRequest(cutNote(text).body)
  let hints = leave ? undefined : await hear(text, 'plan')
  if (!current()) return null
  // One report the app reads in full by itself: a model that asked, failed, or saw a change, an older report or other days in it, misread it.
  // A model that sees several reports keeps its say, unless the app reads each of them too.
  if (hints) {
    const bare = bareReports(text, hints.v2 ?? [], routes)
    if (bare.open) return no(`${quoted(bare.open)} has no hours. Write them beside it, for example ${quoted(bare.open + (/[א-ת]/.test(bare.open) ? ' 2 שעות' : ' 2 hours'))}. If it belongs to the comment, write it after ${mark(typed)}.`)
    if (hints.v2) hints = { ...hints, v2: bare.ops }
    const lost = hints.planError != null || hints.intent !== 'create' || !!hints.v2?.some(o => o.action !== 'add')
    if ((hints.v2?.length ?? 0) < 2 && clearReport(text, today, routes, lost)) hints = { ...hints, intent: 'create', field: undefined, change: undefined, planError: undefined, v2: undefined }
    else if (hints.planError == null && (clearList(text, today, routes) ||
      (hints.intent === 'edit' && detectReportIntent(text.replace(/\s+/g, ' '), today).kind === 'create' && basicPlan(text, ctx, routes)))) hints = undefined
  }
  // "מאז 14.12 גלים 9-17, אורנים 13-17": a date that no report has taken is asked about, as in a sentence with one report.
  const dateLeft = (rows: PlanRow[]) => {
    const left = rows.length > 1 && rows.every(r => r.date === ctx.selected) ? rows.find(r => datedLine(r.comment, today, routes).unread) : undefined
    return left && no(`The date in ${quoted(left.comment)} was not understood. Write each day beside its hours, for example "20.12 9-12", or after ${mark(text)} if it belongs to the comment.`)
  }
  // Smart Log 2.0 plans first, from the same single read. It only proposes rows or asks a question. A failure never
  // falls back to guessing rows the old way; only a deliberate null reaches the paths below.
  let v2: VResult | null = null
  try { v2 = leave ? null : await planV2(text, hints, ctx) } catch { return no(FAILED) }
  if (v2) {
    if ('question' in v2) return { kind: 'ask', ask: { mode: 'plan', base: text, question: v2.question || 'Please add the missing detail.', choices: v2.choices } }
    // More rows than the limit is never a reviewable plan: reject it, never trim it.
    const rows = Array.isArray(v2.rows) && v2.rows.length > LIST_MAX ? null : v2Rows(v2.rows, ranked)
    return !rows ? no(FAILED) : dateLeft(rows) || (rows.length ? { kind: 'rows', rows, notice: v2.message } : v2.message ? { kind: 'none', notice: v2.message } : no(NOTHING))
  }
  if (hints?.planError != null) return basicPlan(text, ctx, routes) ?? no(hints.planError || FAILED)
  // The same single read serves the planner, also without hints. Any non-null plan wins.
  const planned = planReports(text, today, ctx.selected, routes, hints)
  if (planned) return 'error' in planned ? no(planned.error ? wayOut(planned.error, text, suggestDraft(text.replace(/\s*\n\s*/g, ' '), today, routes).comment) : FAILED) : dateLeft(planned.rows) || (planned.rows.length ? { kind: 'rows', rows: planned.rows } : no(NOTHING))
  return oneReport(text, ctx, routes, hints, ai && !hints && !leave)
}

// The model could not plan this. Only a complete, locally verified multi-row plan may stand in; anything else keeps
// the model's error and never falls through to the single-report path.
function basicPlan(text: string, ctx: VContext, routes: Route[]): Reading | null {
  const said = text.split('\n').map(line => withoutWork(cutNote(line).body, ctx.today, routes)).join('\n')
  const basic = RISKY.test(said) ? null : planReports(text, ctx.today, ctx.selected, routes, undefined)
  if (!basic || 'error' in basic || basic.rows.length < 2) return null
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/
  const has = (id: unknown) => routes.some(r => r.id === id)
  // An unresolved customer needs its catalog candidates. A row is either
  // fully timed or duration-only; anything partial keeps the model's error.
  const open = (r: PlanRow) => r.routeId === '' && Array.isArray(r.candidateIds) && r.candidateIds.length > 0 && r.candidateIds.every(has)
  const timed = (r: PlanRow) => typeof r.from === 'string' && typeof r.to === 'string' && clock.test(r.from) && clock.test(r.to) && r.from < r.to
  const loose = (r: PlanRow) => r.from === '' && r.to === '' && typeof r.durationMinutes === 'number' &&
    Number.isInteger(r.durationMinutes) && r.durationMinutes > 0 && r.durationMinutes < 1440
  if (!basic.rows.every(r => (has(r.routeId) || open(r)) && (timed(r) || loose(r)))) return null
  return { kind: 'rows', rows: basic.rows, error: 'Basic preview · AI could not verify the split. ' +
    (basic.rows.some(open) ? 'Choose each task and check' : 'Check') + ' every row' + (basic.rows.some(loose) ? ' and proposed time.' : '.') }
}

/** A draft as a row of a list. */
function lengthRow(draft: ReturnType<typeof suggestDraft>, date: string, routes: Route[]): PlanRow {
  const row: PlanRow = { date, from: draft.from ?? '', to: draft.to ?? '', comment: draft.comment.trim() || DEFAULT_WORK_NOTE, routeId: draft.match?.id ?? '', defaultHours: false }
  if (draft.match) return row
  const ids = draft.candidateIds?.filter(id => routes.some(r => r.id === id))
  if (draft.customerName) row.customerName = draft.customerName
  if (ids?.length) row.candidateIds = ids
  if (!draft.customerName && !draft.candidateIds?.length && !namesCustomer(draft.commentSource, routes)) row.aliasSource = draft.commentSource
  return row
}

function oneReport(text: string, ctx: VContext, routes: Route[], hints: DraftHints | undefined, fallback: boolean): Reading {
  const { today, selected } = ctx
  // The single path keeps its one-line contract.
  const line = text.replace(/\s*[\r\n]+\s*/g, ' ')
  // An edit is handed to the verified rows of its day and never falls back to creating a report.
  let intent = detectReportIntent(line, today, hints)
  if (intent.kind !== 'create' && hints?.intent !== 'edit' && !CUE.test(line)) {
    const at = Math.min(...[EDIT, NOUN, UNSUPPORTED].map(r => r.exec(line)?.index ?? Infinity)), front = Number.isFinite(at) ? line.slice(0, at) : ''
    const t = parseSmartTime(front, today), b = parseSmartTime(line.slice(front.length), today)
    if (front && namesCustomer(front, routes) && ((t.from && t.to) || t.durationMinutes || t.fullDay) && !b.from && !b.to && !b.durationMinutes && !b.fullDay) intent = { kind: 'create' }
  }
  const dated = datedLine(line, today, routes)
  if (intent.kind === 'clarify') return no(intent.message)
  if (intent.kind === 'edit') {
    // A day typed without a year is never replaced by the selected day.
    const body = intent.instruction.startsWith('comment: ') ? intent.instruction.slice(9) : ''
    const command = body ? line.replace(body, ' ') : line, own = datedLine(command, today, routes)
    if (!intent.date && (own.unread || own.line !== command)) return no('Check the date: mention one valid day, for example yesterday or 2026-12-31.')
    return { kind: 'edit', request: { date: intent.date || selected, instruction: intent.instruction, selector: intent.selector, note: hints?.note } }
  }
  const result = suggestDraft(dated.line, today, routes, hints)
  // Duration only: one plan row, so the guarded slot picker proposes editable times.
  const span = result.durationMinutes, day = result.date ?? selected
  if (!dated.unread && !result.warnings.length && !result.from && !result.to && !result.fullDay && typeof span === 'number' &&
      Number.isInteger(span) && span > 0 && span < 1440 && isDay(day)) {
    return { kind: 'rows', rows: [{ ...lengthRow(result, day, routes), from: '', to: '', durationMinutes: span }] }
  }
  return { kind: 'draft', draft: {
    ...result, warnings: result.warnings.map(w => wayOut(w, text, result.comment)), routeId: result.match?.id ?? '', dateField: result.date ?? (result.warnings.length || dated.unread ? '' : selected),
    dateUnread: dated.unread, fallback, edited: false, noteHint: hints?.note
  } }
}

/** "add on 23.12 Orchid 13-15", "add Acme 9-12 every day last week", "add Acme 9-12 prep for tomorrow": one more report has the days that a new sentence with
 *  these words has. null = the change is read that way anyway, or the words name no day, or one of the list. */
async function added(typed: string, text: string, rows: PlanRow[], reader: Reader, current: () => boolean): Promise<ReturnType<typeof plainChange>> {
  const { ctx, ranked } = reader, words = newWords(typed, rows, ctx.today, ranked), have = Array.from(new Set(rows.map(r => r.date))), one = have.length === 1
  if (!words) return null
  const on = async (selected: string) => {
    const got = await readSentence(words, { ...reader, ctx: onDay(ctx, selected), hear: async () => undefined, ai: false }, current)
    const d = got?.kind === 'draft' && got.draft.from && got.draft.to && !got.draft.warnings.length && !got.draft.dateUnread ? got.draft : null
    return v2Rows(d ? [{ ...d, date: d.dateField }] : got?.kind === 'rows' ? got.rows : [], ranked) ?? []
  }
  // In a list of several days the words must name the day: then it is the same whatever day is selected.
  const day = one ? have[0] : ctx.selected, more = await on(day), other = more.some(r => !have.includes(r.date))
  if (!more.length || !(one ? other || cutNote(words).body.search(DAYP) >= 0 : other && JSON.stringify(more) === JSON.stringify(await on(shift(day, -1))))) return null
  const plain = await reviseV2(text, undefined, ctx, rows), times = (list: PlanRow[]) => list.map(r => [r.date, r.from, r.to, len(r)].join()).sort().join(' ')
  const whose = newRow(rows, ctx), nobody = more.some(r => !r.routeId && !r.customerName && !r.candidateIds)
  if ('question' in plain ? asksMore(plain.question) || (nobody && plain.question === whose.question) : times(plain.rows) === times([...rows, ...more])) return null
  return nobody && more.every(r => r.comment === DEFAULT_WORK_NOTE) ? whose : [...rows, ...more].sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * The hours that a change leaves to the app. "Add an hour", "make it 4 hours": what would go on after six ends there and
 * begins earlier. When something is there already, it keeps only its length, and the list finds the best place for it.
 */
function inTheDay(next: PlanRow[], rows: ListRow[], typed: string, { ctx, days, routes }: Reader): ListRow[] {
  const six = hhmm(CLOSE), about = wordsFor(typed, routes), task = (row: PlanRow) => routes.find(route => route.id === row.routeId)?.taskId
  return next.map(row => {
    // Its report before the change. Two of them can begin or end at the same time, so the one that is most like it.
    const like = (o: ListRow) => 3 * Number(o.routeId === row.routeId) + 2 * (Number(o.date === row.date) + Number(o.from === row.from) + Number(o.to === row.to))
    const old = rows.filter(o => o.from && (o.from === row.from || o.to === row.to)).sort((a, b) => like(b) - like(a))[0] as ListRow | undefined
    const { suggested, loose, fixed } = old ?? {}, words = about(row), more = old ? !!old.more : oneMore(words, row.comment), stays = old?.from === row.from && old.to === row.to
    if (!row.from) return more ? { ...row, more } : row
    if (!stays && namesHours(row, words, !!old && old.date !== row.date)) return row
    // The report of a meeting begins when the meeting began, however long it took.
    if (old?.meeting && old.from === row.from) return row
    const marks = { ...(suggested ? { suggested } : {}), ...(loose ? { loose } : {}), ...(fixed && stays ? { fixed } : {}), ...(more ? { more } : {}) }
    const others = next.filter(o => o !== row && o.date === row.date && o.from), day = days?.[row.date], mine = task(row)
    const taken: Span[] = [...heldBy(day), ...others.map((o): Span => [mins(o.from), mins(o.to), task(o)])]
    const under = ({ from, to }: { from: string; to: string }) => taken.filter(([start, end]) => start < mins(to) && mins(from) < end)
    // A meeting of the calendar has its own hours, and what was in the evening before stays there.
    const meets = ctx.meetings.some(o => o.date === row.date && o.from === row.from && o.to === row.to)
    const late = row.to > six && !(old && old.to > six) && !meets && !others.some(o => o.to > six && o.to === row.from), spot = late ? bySix(len(row)) : null
    // A report that somebody gave its hours stays near them, also over other customers. Any other one goes where the day is free.
    const fits = spot && (!days || day) && under(spot).every(([, , other]) => old && !suggested && mine && other && other !== mine)
    if (late ? fits : !suggested || (stays && old?.date === row.date) || (day && !under(row).length)) return { ...row, ...marks, ...(spot ? { ...spot, loose: true } : {}) }
    return { ...row, from: '', to: '', durationMinutes: len(row), ...(more ? { more } : {}) }
  })
}

/** Changes the rows under review in plain words. An unclear or failed change leaves them untouched. */
export async function reviseRows(typed: string, rows: ListRow[], reader: Reader, current: () => boolean): Promise<Reading | null> {
  const { ctx, ranked, hear } = reader
  const open = openHours(typed, line => beforeNote(line, ctx.today), ranked, rows.map(row => len(row) / 60))
  if (open) return open
  const text = writeHours(heldDays(typed, rows, ranked))
  const plain = await added(typed, text, rows, reader, current) ?? plainChange(text, rows, ctx.today, ranked), alike = Array.isArray(plain) && JSON.stringify(plain) === JSON.stringify(rows)
  // "Acme 9-11, Orchid 13-16 and add to the comment of Orchid: with Dana": first the hours, then the words.
  const more = plain ? null : moreNote(text), first = more?.head ? await reviseRows(more.head, rows, reader, current) : null
  const then = more && first?.kind === 'rows' ? plainChange(text.slice(more.head.length), first.rows, ctx.today, ranked) : null
  if (first?.kind === 'rows' && Array.isArray(then)) return { ...first, rows: then }
  const hints = plain && !alike ? undefined : await hear(text, 'revise')
  if (!current()) return null
  const read = plain && !alike ? (Array.isArray(plain) ? changed(plain, rows) : plain) : await reviseV2(text, hints, ctx, rows).catch(() => null)
  if (!read) return no(UNCHANGED)
  const result = 'question' in read ? read : crowded(read.rows, rows, cutNote(text).body, ctx) ?? read
  if ('question' in result) return { kind: 'ask', ask: {
    mode: 'revise', base: goesOn(typed, result.question, ctx.today, ranked), question: result.question || 'Please describe the change in more detail.', choices: result.choices
  } }
  const next = v2Rows(result.rows, ranked)
  if (!next) return no(UNCHANGED)
  return next.length ? { kind: 'rows', rows: inTheDay(next, rows, text, reader), notice: result.message }
    : no((result.message ? result.message + ' ' : '') + 'Nothing would be left to log, so the draft is unchanged. Edit the text above to start over.')
}
