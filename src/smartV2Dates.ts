import { anchor, datedLine, dow, period, scan, shift } from './smartPlan'
import type { SmartOp } from './smartLogContract'
import type { VContext } from './smartV2Types'

const MAX = 62, BAD = 'That is not a valid date range. Which dates do you mean?'
const ms = (d:string) => Date.parse(d+'T00:00:00Z')
const ok = (d:string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(ms(d)) && new Date(ms(d)).toISOString().slice(0,10) === d
const CUE = String.raw`\b(?:except(?:\s+for)?|excluding|apart\s+from|other\s+than|but\s+not)\b|חוץ\s+מ|למעט|מלבד|לא\s+כולל`
const CUT = new RegExp(String.raw`(?:${CUE})(?:[^,;\n.]|\.(?=\d))*`,'giu')
const PER:[string,RegExp][] = [
  ['lastWeek',/\b(?:last|previous|prev)\s+week\b|שבוע\s+(?:שעבר|ה?קודם)/iu],
  ['nextWeek',/\bnext\s+week\b|שבוע\s+הבא/iu],
  ['lastMonth',/\b(?:last|previous|prev)\s+month\b|חודש\s+(?:שעבר|ה?קודם)/iu],
  ['monthToDate',/\bmonth\s+to\s+date\b|\bso\s+far\s+this\s+month\b|\bthis\s+month\s+so\s+far\b|מתחילת\s+החודש/iu],
  ['month',/\b(?:this|all|whole|entire)\s+month\b|החודש(?!\s+(?:הבא|שעבר|הקודם))/iu],
  ['week',/\b(?:this|all|whole|entire)\s+week\b|השבוע(?!\s+(?:הבא|שעבר|הקודם))/iu]
]
// A bare period word counts only when the model proposed that same period.
const LOOSE:Record<string,RegExp> = {week:/\bweek\b|שבוע(?!יים)/iu,month:/\bmonth\b|חודש(?!יים)/iu,workdays:/\bwork(?:ing)?\s?days?\b|\bbusiness\s+days\b|ימי\s+ה?(?:עבודה|חול)/iu}
const REL:[RegExp,number][] = [
  [/\bday\s+before\s+yesterday\b|שלשום/iu,-2],[/\byesterday\b|אתמול/iu,-1],[/\bday\s+after\s+tomorrow\b|מחרתיים/iu,2],
  [/\btomorrow\b|מחר(?!\p{L})/iu,1],[/\btoday\b|(?<!(?:כל|שאר|סוף|יתר|יתרת|במהלך)\s+)היום(?!\p{L})/iu,0]
]
const NUM = String.raw`(?<![\d/.])\d{1,2}\/\d{1,2}(?:\/\d{2,4})?(?![\d/])(?!\s*(?:h|hrs?|hours?)\b|\s*שע)|(?<![\d/.])\d{1,2}\.\d{1,2}\.\d{2,4}(?!\d)|(?<![\d/.-])\d{4}-\d{1,2}-\d{1,2}(?![\d-])`
const WTOK = String.raw`\b(?:(?:next|last|this)\s+)?(?:sun|mon|tues|wednes|thurs|fri|satur)day\b|יום\s+(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|ששי)(?!\p{L})(?:\s+(?:הבא|שעבר|הקרוב))?`
const EN = ['sun','mon','tues?','wed(?:nes)?','thu(?:rs?)?','fri','sat(?:ur)?'], HE = ['ראשון','שני','שלישי','רביעי','חמישי','שישי|ששי','שבת']
const WDAY = EN.map((en,i)=>new RegExp(String.raw`\b${en}(?:day)?s?\b|(?<!\p{L})[ומבלהש]{0,2}(?:(?:יום|ימי)\s+)?ה?(?:${HE[i]})(?!\p{L})`+(i < 6 ? String.raw`|יום\s+${'אבגדהו'[i]}['׳]?(?!\p{L})` : ''),'iu'))
const WEEKEND = /\bweekends?\b|סו(?:ף|פי)[\s-]+ה?שבוע|סופ["״]?ש/iu

// Single dates resolve through smartPlan's anchor, the same resolver the legacy ranges use.
const pin = (raw:string,today:string) => {
  const d = anchor(raw,today)
  if (!d) throw new Error(d === null ? `"${raw}" is not a valid calendar date.` : `I could not resolve "${raw}" to a date. Which date do you mean?`)
  return d
}
function points(src:string,today:string,weekdays:boolean):string[] {
  const out = new Set<string>()
  let rest = src
  for (const [re,n] of REL) rest = rest.replace(re,()=>(out.add(shift(today,n)),' '))
  for (const m of rest.match(new RegExp(weekdays ? `${NUM}|${WTOK}` : NUM,'giu')) ?? []) out.add(pin(m,today))
  return Array.from(out)
}

// Removes only what the phrase names: weekdays, dates or a date range. Nothing is guessed.
export function excludeDates(dates:string[],exclude:string,ctx:VContext):string[] {
  const s = exclude.replace(/\s+/g,' ').trim()
  if (!s) return dates
  const found = scan(s,ctx.today), days = new Set<number>(), off = new Set<string>()
  for (const x of found.scopes) {
    if (!x || x.from > x.to) throw new Error(BAD)
    for (let d = x.from, n = 0; d <= x.to && n < 366; d = shift(d,1), n++) off.add(d)
  }
  WDAY.forEach((re,i)=>{ if (re.test(found.rest)) days.add(i) })
  if (WEEKEND.test(found.rest)) [5,6].forEach(i=>days.add(i))
  for (const d of points(found.rest,ctx.today,false)) off.add(d)
  if (!days.size && !off.size) { const d = anchor(s.replace(new RegExp(CUE,'giu'),' '),ctx.today); if (d) off.add(d) }
  if (!days.size && !off.size) throw new Error(`I could not tell which days to exclude from "${s}". Name the weekdays or dates.`)
  return dates.filter(d=>!days.has(dow(d)) && !off.has(d))
}

// Order: explicit range, the op's own day, a period the text names, a day in the text, the selected day.
// The exclusion clause is cut out first so an exception day can never become a target.
export function datesFor(text:string,op:SmartOp|undefined,ctx:VContext):string[] {
  const today = ctx.today, own = op?.exclude.trim() ?? '', want = op?.period ?? '', cut:string[] = []
  if (!ok(today) || !ok(ctx.selected)) throw new Error('The selected day is not a valid date.')
  const body = (own ? text.split(own).join(' ') : text).replace(CUT,m=>(cut.push(m),' ')).replace(/\s+/g,' ').trim()
  const found = scan(body,today)
  if (found.filter === 2) throw new Error('Repeating patterns such as "every Tuesday" are not supported here. Give a range and the days to leave out.')
  let spans = found.scopes.map(x=>{ if (!x) throw new Error(BAD); return {from:x.from,to:x.to} })
  if (!spans.length) {
    if (/\bnext\s+month\b|חודש\s+הבא/iu.test(body)) throw new Error('Next month is not supported as a period. Give the exact dates.')
    const said = op?.day.trim() ?? '', day = said && !own.includes(said) && !PER.some(([,re])=>re.test(said)) ? said : ''
    let first = day ? points(day,today,true) : []
    if (day && !first.length) { const d = anchor(day,today); if (d === null) throw new Error(`"${day}" is not a valid calendar date.`); if (d) first = [d] }
    const until = op?.until.trim() ?? '', end = until ? anchor(until,today) : ''
    if (end === null) throw new Error(`"${until}" is not a valid calendar date.`)
    const kinds = PER.filter(([,re])=>re.test(body)).map(([k])=>k).filter((k,_,a)=>k !== 'month' || !a.includes('monthToDate'))
    const loose = !kinds.length && LOOSE[want]?.test(body) ? (want === 'month' ? 'month' : 'week') : ''
    if (first.length === 1 && end) spans = first.map(from=>({from,to:end}))
    else if (first.length && (want === 'single' || !(kinds.length || loose))) spans = first.map(d=>({from:d,to:d}))
    else if (kinds.length || loose) {
      if (kinds.length > 1 && !kinds.includes(want)) throw new Error('More than one period is mentioned. Which one do you mean?')
      const p = period(kinds.includes(want) ? want : kinds[0] ?? loose,today)
      if (!p) throw new Error(BAD)
      spans = [{from:p.from,to:p.to}]
    } else {
      // Days without a year are read by the same rules as a single report.
      const typed = datedLine(body,today,ctx.routes)
      if (typed.line.includes('0000-01-01')) throw new Error('That is not a valid calendar date. Which date do you mean?')
      const single = points(typed.line,today,true)
      if (!single.length && typed.unread) throw new Error('I could not tell which day you mean. Use a full date, for example 20/12/2026.')
      if (!single.length && day) throw new Error(`I could not resolve "${day}" to a date. Which date do you mean?`)
      spans = (single.length ? single : [ctx.selected]).map(d=>({from:d,to:d}))
    }
  }
  const out = new Set<string>()
  for (const {from,to} of spans) {
    if (!ok(from) || !ok(to) || from > to) throw new Error(BAD)
    const n = Math.round((ms(to)-ms(from))/864e5)+1
    if (n+out.size > MAX) throw new Error(`That covers more than ${MAX} days. Narrow the range.`)
    // A multi-day span keeps Sun-Thu only; a single explicit day is kept as given.
    const run = Array.from({length:n},(_,i)=>shift(from,i)), work = run.filter(d=>dow(d) < 5)
    for (const d of n > 1 && work.length ? work : run) out.add(d)
  }
  const all = Array.from(out).sort(), left = excludeDates(all,own || (all.length > 1 ? cut.join(' ') : ''),ctx)
  if (!left.length) throw new Error('No days are left after the exclusions. Which days do you mean?')
  return left
}
