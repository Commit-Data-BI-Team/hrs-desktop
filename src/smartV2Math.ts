import { clock as hours } from './clock'
import { parseSmartTime } from './smartTime'
import { routeFor } from './smartV2Resolve'
import type { PlanRow } from './smartPlan'
import type { SmartOp } from './smartLogContract'
import type { VContext, VDay, VResult } from './smartV2Types'

type Part = { op: SmartOp; amount: string; from: string; to: string; mins: number | null; pct: number; rest: boolean; full: boolean; route: ReturnType<typeof routeFor> }

const REF = '2026-01-01'
const NUM = '\\d+(?:[.,]\\d+)?'
const H = "(?:h(?:ou)?rs?|h|שעות|שעה|ש['׳])"
const M = "(?:minutes?|mins?|m|דקות|דקה|דק['׳])"
const BARE = new RegExp(`^${NUM}$`)
const HOURS = new RegExp(`^(${NUM})\\s*${H}(?!\\S)(?!.*\\d)`, 'i')
const MINUTES = new RegExp(`^(${NUM})\\s*${M}(?!\\S)(?!.*\\d)`, 'i')
const HOURS_MINUTES = new RegExp(`^(${NUM})\\s*${H}\\s*(?:and\\s+|ו-?\\s*|,\\s*)?(${NUM})\\s*${M}$`, 'i')
// Modest English quantity lexer: number words up to ninety-nine and halves/quarters, only next to a time unit.
const EN_ONES = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const EN_TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const EN_NUM = `(?:(?:${EN_TENS.join('|')})(?:[ -](?:${EN_ONES.slice(0, 9).join('|')}))?|${EN_ONES.join('|')})`
const EN_COUNT = `(?:\\b${EN_NUM}|(?<![\\d.,:])\\d+)`
const EN_UNIT = '(?:hours?|hrs?|minutes?|mins?)'
const EN_FRAC = '(?:three[ -]quarters|(?:(?:a|one)\\s+)?(?:half|quarter))'
const EN_MIXED = new RegExp(`(${EN_COUNT})\\s+and\\s+(${EN_FRAC})\\s+(${EN_UNIT})(?![a-z])`, 'gi')
const EN_TAIL = new RegExp(`(${EN_COUNT}|\\ban?)\\s+(${EN_UNIT})\\s+and\\s+(${EN_FRAC})\\b`, 'gi')
const EN_PART = new RegExp(`\\b(${EN_FRAC})(?:\\s+(?:of\\s+)?an?)?\\s+(hours?|hrs?)(?![a-z])`, 'gi')
const EN_WHOLE = new RegExp(`\\b(${EN_NUM})\\s+(${H}|${M})(?![a-z])`, 'gi')
const EN_SINGLE = new RegExp(`\\ban?\\s+(${EN_UNIT})(?![a-z])`, 'gi')
const EN_BARE = new RegExp(`^${EN_NUM}$`, 'i')
// Explicit sums ("6 hours total") outrank the distribution verbs in TOTAL; SCOPE_OVER adds "over 3 days" spreads and
// SCOPE_GOVERNED marks per-day wording that only names the days being spread over ("across each day").
const SCOPE_SUM = /\b(?:in total|total(?:s|ing)?|altogether|all together|overall|combined)\b|ב?סה["״']?כ|ב?סך(?: ?הכו?ל| של)|בסך|ביחד|במצטבר/gi
const SCOPE_OVER = new RegExp(`\\bover (?:(?:the|these|those|all|next|last|past|coming|\\d+|${EN_NUM}) ){1,3}(?:work(?:ing)? ?)?days\\b`, 'gi')
const SCOPE_GOVERNED = /(?:\b(?:across|over|among|between|throughout)|על פני|בין|לאורך)\s+(?:all\s+)?$/i
const QTY_BEFORE = new RegExp(`${NUM}\\s*(?:${H}|${M})[\\s,]*$`, 'i')
const QTY_AFTER = new RegExp(`^[\\s,:]*(?:of\\s+|של\\s+)?${NUM}\\s*(?:${H}|${M})(?![a-z])`, 'i')
const NUM_BEFORE = new RegExp(`(?:${NUM}|\\b${EN_NUM})\\s*$`, 'i')
const UNIT_AFTER = new RegExp(`^\\s*(?:${H}|${M})(?![a-z])`, 'i')
const TEXT_DUR = new RegExp(`(?<![\\d.,:/])${NUM}\\s*(?:${H}|${M})(?![a-z])`, 'gi')
const PCT = /(\d+(?:[.,]\d+)?)\s*(?:%|percent|אחוז)/i
const REST = /\b(?:rest|remain(?:s|ing|der)?|left ?over)\b|יתר|שאר|נותר|נשאר/i
const FULL = /\b(?:full|whole|entire|all)[ -]day\b|יום מלא|יום שלם|כל היום/i
// Scope evidence in the raw request. Global on purpose: used with replace() and last() only (never .test()).
const TOTAL = /\b(?:in total|total(?:s|ing)?|altogether|overall|combined|split|spread|divided?|distribut\w*|across)\b|סה["״']?כ|סך הכו?ל|בסך|ביחד|לחלק|תחלק|מחולק|חלוקה|לפזר|תפזר|מפוזר|על פני/gi
const DAILY = /\b(?:(?:each|every|per)(?: work(?:ing)?| business)? ?day|daily)\b|(?<=(?:h(?:ou)?rs?|h|minutes?|mins?) )a day\b|כל אחד מהימים|כל יום|יומי(?!ים)|ליום(?!\s*(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|ה?שבת|[א-ו]['׳]))/gi

const num = (s: string): number => parseFloat(s.replace(',', '.'))
const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0)
const toMin = (t: string): number => { const [h, m] = t.split(':'); return +(h || 0) * 60 + +(m || 0) }
const hhmm = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const label = (op: SmartOp): string => op.customer.trim() || op.task.trim() || 'this entry'
const clean = (s: string): string => s.replace(SCOPE_SUM, ' ').replace(SCOPE_OVER, ' ').replace(TOTAL, ' ').replace(DAILY, ' ').replace(/\s+/g, ' ').trim()
const parse = (s: string) => { try { return s.trim() ? parseSmartTime(s, REF) : null } catch { return null } }
const ask = (question: string, choices?: { label: string; answer: string }[]): VResult => (choices ? { question, choices } : { question })
const last = (re: RegExp, s: string, ok?: (at: number, end: number) => boolean): number => { let at = -1; re.lastIndex = 0; for (let m = re.exec(s); m; m = re.exec(s)) if (!ok || ok(m.index, m.index + (m[0] ?? '').length)) at = m.index; return at }
const enNum = (w: string): number => {
  const [a = '', b = ''] = w.toLowerCase().split(/[ -]/)
  if (/^\d/.test(a)) return num(a)
  const t = EN_TENS.indexOf(a)
  return /^an?$/.test(a) ? 1 : t >= 0 ? (t + 2) * 10 + EN_ONES.indexOf(b) + 1 : EN_ONES.indexOf(a) + 1
}
const enFrac = (f: string): number => (/three/i.test(f) ? 0.75 : /quarter/i.test(f) ? 0.25 : 0.5)
/** "an hour and a half" -> "1.5 hour", "two hours" -> "2 hours"; text without an English word quantity is unchanged. */
export const enWords = (s: string): string => s
  .replace(EN_MIXED, (_, n: string, f: string, u: string) => `${enNum(n) + enFrac(f)} ${u}`)
  .replace(EN_TAIL, (_, n: string, u: string, f: string) => `${enNum(n) + enFrac(f)} ${u}`)
  .replace(EN_PART, (_, f: string, u: string) => `${enFrac(f)} ${u}`)
  .replace(EN_WHOLE, (_, n: string, u: string) => `${enNum(n)} ${u}`)
  .replace(EN_SINGLE, (_, u: string) => `1 ${u}`)

const clock = (s: string): string | null => {
  const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/i.exec(s.trim())
  if (!m) return null
  let h = +(m[1] ?? 0)
  const min = +(m[2] ?? 0), ap = (m[3] ?? '').toLowerCase()
  if (ap === 'pm' && h < 12) h += 12
  if (ap === 'am' && h === 12) h = 0
  return h < 24 && min < 60 ? hhmm(h * 60 + min) : null
}

/** A bare number only counts once the request itself gives it a unit, a percent sign or a ratio (60/40). */
const corroborate = (amount: string, said: string): string => {
  const s = amount.trim()
  if (EN_BARE.test(s)) { const w = new RegExp(`\\b${s}\\s+(${H}|${M})(?![a-z])`, 'i').exec(clean(said)); return w ? `${s} ${w[1] ?? ''}` : s }
  if (!BARE.test(s)) return s
  const n = s.replace('.', '\\.')
  const unit = new RegExp(`(?<![\\d.,:/])${n}\\s*(%|percent|אחוז|${H}|${M})(?![a-z])`, 'i').exec(said)
  if (unit) return `${s} ${unit[1] ?? ''}`
  return new RegExp(`(?<![\\d.,])${n}\\s*/\\s*\\d|\\d\\s*/\\s*${n}(?![\\d.,])`).test(said) ? `${s}%` : s
}

/** Stable largest-remainder apportionment in whole minutes; the result always sums to `total`. */
function apportion(total: number, weights: number[]): number[] {
  const all = sum(weights)
  if (total <= 0 || all <= 0) return weights.map(() => 0)
  const raw = weights.map(w => (total * w) / all)
  const out = raw.map(r => Math.floor(r))
  const order = raw.map((r, i) => ({ i, f: r - Math.floor(r) })).sort((a, b) => b.f - a.f || a.i - b.i)
  let left = total - sum(out)
  for (const { i } of order) { if (left-- <= 0) break; out[i] = (out[i] ?? 0) + 1 }
  return out
}

/** Whole minutes for a verbatim duration; null for percentages, remainders, full days or anything unreadable. */
export function durationOf(amount: string): number | null {
  const s = enWords(clean(amount || ''))
  if (!s || PCT.test(s) || REST.test(s) || FULL.test(s)) return null
  const h = HOURS.exec(s), m = MINUTES.exec(s), hm = HOURS_MINUTES.exec(s)
  let out: number | null
  if (hm) out = num(hm[1] ?? '') * 60 + num(hm[2] ?? '')
  else if (BARE.test(s)) out = num(s) <= 24 ? num(s) * 60 : null
  else if (h) out = num(h[1] ?? '') * 60
  else if (m) out = num(m[1] ?? '')
  else { const p = parse(s); out = p && !p.fullDay ? p.durationMinutes : null }
  return out != null && Number.isFinite(out) && Math.round(out) > 0 ? Math.round(out) : null
}

export function allocate(text: string, ops: SmartOp[], days: VDay[], ctx: VContext): VResult {
  const list = ops.filter(o => o.action === 'add' || o.action === 'split' || o.action === 'fill')
  if (!list.length) return ask('What should I log, and for how long?')
  if (!days.length) return ask('Which day should I log this on?')
  const fill = list.some(o => o.action === 'fill')
  const open = days.filter(d => !d.holiday)
  const targeted = open.filter(d => d.target > 0)
  const base = fill || targeted.length ? targeted : open
  if (!base.length) return ask(open.length ? "I can't verify the expected hours for that day, so I can't fill it. How long should I log?" : 'That is a holiday or day off, so there is nothing to log. Which working day did you mean?')
  const work = fill ? base.filter(d => d.target > d.logged) : base
  if (!work.length) return { rows: [], message: 'Those days are already fully logged, so there is nothing to fill.' }
  const off = days.filter(d => !base.includes(d)).map(d => d.date)
  const said = clean(text)

  const parts: Part[] = []
  for (const op of list) {
    const part: Part = { op, amount: clean(corroborate(op.amount, said)), from: '', to: '', mins: null, pct: 0, rest: false, full: false, route: routeFor(op, ctx) }
    const s = op.start.trim(), e = op.end.trim()
    if (s && e) {
      const p = parse(`${s}-${e}`)
      const from = p?.from && p.to ? p.from : clock(s), to = p?.from && p.to ? p.to : clock(e)
      if (!from || !to || toMin(to) <= toMin(from)) return ask(`I couldn't read the time range "${s}-${e}" for ${label(op)}. What are the start and end times?`)
      part.from = hhmm(toMin(from)); part.to = hhmm(toMin(to)); part.mins = toMin(to) - toMin(from)
    } else {
      const at = s || e ? clock(s || e) : ''
      if (at === null) return ask(`I couldn't read the time "${s || e}" for ${label(op)}. What time did you mean?`)
      if (s) part.from = at; else part.to = at
      const a = part.amount, pct = PCT.exec(a)
      if (BARE.test(a)) return ask(`Is ${a} for ${label(op)} hours or a percentage?`, [{ label: `${a} hours`, answer: `${a} hours` }, { label: `${a}%`, answer: `${a}%` }])
      if (pct) part.pct = Math.round(num(pct[1] ?? '') * 100)
      else if (REST.test(a)) part.rest = true
      else if (FULL.test(a) || parse(a)?.fullDay) part.full = true
      else { part.mins = durationOf(a); if (part.mins == null && op.action === 'fill' && !/\d/.test(a)) part.rest = true }
      if (!part.pct && !part.rest && !part.full && part.mins == null) return ask(a ? `I couldn't read "${op.amount.trim()}" as an amount for ${label(op)}. How long should I log?` : `How long should I log for ${label(op)}?`)
    }
    parts.push(part)
  }

  const blank = (p: Part): boolean => !p.op.customer.trim() && !p.op.task.trim()
  const pcts = parts.filter(p => p.pct), rests = parts.filter(p => p.rest)
  // A customer-less duration next to percentages/remainder (or the only duration in the text) is the pool to divide.
  let poolMins: number | null = null, poolLabel = ''
  const pool = pcts.length || rests.length ? parts.find(p => p.mins != null && !p.from && !p.to && blank(p)) : undefined
  if (pool) { poolMins = pool.mins; poolLabel = pool.amount; parts.splice(parts.indexOf(pool), 1) }
  else if (!fill && pcts.length === parts.length) {
    const hits = enWords(clean(said)).match(TEXT_DUR) || []
    if (hits.length > 1) return ask(`Which amount should the percentages divide: ${hits.join(' or ')}? Please restate the request with one total.`)
    if (hits.length) { poolLabel = (hits[0] ?? '').trim(); poolMins = durationOf(poolLabel) }
  }
  const pctSum = sum(pcts.map(p => p.pct))
  if (pctSum > 10000) return ask(`The percentages add up to ${pctSum / 100}%, but they cannot exceed 100%. How should I split the time?`)
  if (pcts.length && pctSum < 10000 && !rests.length && (poolMins != null || pcts.length > 1)) return ask(`The percentages add up to ${pctSum / 100}%. Where should the remaining ${(10000 - pctSum) / 100}% go?`)
  if (rests.length > 1) return ask(`How should I divide the remaining time between ${rests.map(p => label(p.op)).join(' and ')}? Give hours or percentages.`)
  if (parts.some(p => blank(p) && !p.route.routeId && !p.route.candidateIds?.length)) return ask('Which customer or task should this go to?')

  // Total vs per-day: only explicit wording in the request decides; otherwise ask.
  const durs = parts.filter(p => p.mins != null && !(p.from && p.to))
  const qty = [poolLabel, ...durs.map(p => p.amount)].filter(Boolean).join(' + ')
  // Real names and genuine notes are not evidence. A span that is nothing but scope words/amounts, or scope wording
  // attached to a quantity ("6 hours total"), still counts. Explicit sums and per-day wording outrank distribution verbs.
  const spanKnown = (v: string): boolean => parts.some(p => (p.op.customer === v || p.op.task === v) && !!(p.route.routeId || p.route.candidateIds?.length))
  const nameSpans = [...list.map(o => o.task), ...list.map(o => o.customer)].filter(v => v.trim().length > 1 && (!!clean(v) || spanKnown(v)))
  const noteSpans = list.map(o => o.note).filter(v => v.trim().length > 1 && !!enWords(clean(v)).replace(TEXT_DUR, ' ').trim())
  const plain = nameSpans.reduce((x, v) => x.split(v).join(' '.repeat(v.length)), text)
  const inNote = (at: number): boolean => noteSpans.some(v => { for (let i = text.indexOf(v); i >= 0; i = text.indexOf(v, i + 1)) if (at >= i && at < i + v.length) return true; return false })
  const byQty = (at: number, end: number): boolean => { const b = plain.slice(0, at), a = plain.slice(end); return QTY_BEFORE.test(enWords(b)) || QTY_AFTER.test(enWords(a)) || (NUM_BEFORE.test(b) && UNIT_AFTER.test(a)) }
  const evident = (at: number, end: number): boolean => !inNote(at) || byQty(at, end)
  const sumAt = last(SCOPE_SUM, plain, evident), dAt = last(DAILY, plain, (at, end) => evident(at, end) && !SCOPE_GOVERNED.test(plain.slice(0, at)))
  const tAt = sumAt >= 0 || dAt >= 0 ? sumAt : Math.max(last(TOTAL, plain, evident), last(SCOPE_OVER, plain, evident))
  const scope = work.length < 2 ? 'daily' : tAt > dAt ? 'total' : dAt > tAt ? 'daily' : ''
  if (!scope && qty) {
    const opts = [{ label: `${qty} in total`, answer: 'in total' }, { label: `${qty} each day`, answer: 'each day' }]
    return ask(`Should ${qty} be the total across the ${work.length} days, or logged each day?`, list.some(o => o.scope === 'daily') ? opts.reverse() : opts)
  }
  const even = work.map(() => 1)
  const spread = (m: number): number[] => (scope === 'total' ? apportion(m, even) : even.map(() => m))
  const share = parts.map(p => (p.mins != null && !(p.from && p.to) ? spread(p.mins) : null))
  const pools = poolMins != null ? spread(poolMins) : null
  const bounded = fill || !!pools || pcts.length > 0 || rests.length > 0

  const rows: PlanRow[] = []
  for (let di = 0; di < work.length; di++) {
    const d = work[di]
    if (!d) continue
    const cap = pools ? (pools[di] ?? 0) : fill ? d.target - d.logged : (d.target || 540)
    const fixed = parts.map((p, i) => share[i]?.[di] ?? p.mins ?? (p.full ? cap : 0))
    const used = sum(fixed)
    const avail = cap - used - (rests.length && !fill && !pools ? d.logged : 0)
    if (bounded && used > 0 && avail < 0) return ask(`${d.date}: ${hours(used)} is more than the ${hours(Math.max(0, avail + used))} available. What should I change?`)
    // Percentages divide what is left after fixed durations; the trailing weight is the remainder ("the rest").
    const cut = apportion(Math.max(0, avail), [...parts.map(p => p.pct), Math.max(0, 10000 - pctSum)])
    const plan = parts.map((p, i) => ({ p, m: p.pct ? (cut[i] ?? 0) : p.rest ? (cut[parts.length] ?? 0) : (fixed[i] ?? 0) }))
    const dayTotal = sum(plan.map(x => x.m))
    if (dayTotal > 1440) return ask(`${d.date}: that adds up to ${hours(dayTotal)}, which is more than a day. What should I change?`)
    for (const { p, m } of plan) {
      if (m <= 0) continue
      let from = '', to = ''
      const st = p.from ? toMin(p.from) : p.to ? toMin(p.to) - m : null
      if (st != null) {
        if (st < 0 || st + m >= 1440) return ask(`${d.date}: ${hours(m)} for ${label(p.op)} does not fit ${p.from ? `starting at ${p.from}` : `before ${p.to}`}. What times should I use?`)
        from = hhmm(st); to = hhmm(st + m)
      }
      rows.push({ date: d.date, from, to, comment: p.op.note.trim() || 'שוטף', defaultHours: false, durationMinutes: m, ...p.route })
    }
  }
  if (!rows.length) return ask('There is no time left to allocate for that. How long should I log?')
  return off.length ? { rows, message: `Skipped non-working days: ${off.join(', ')}.` } : { rows }
}
