import type { Behind, Data } from './page'

// The reports that a number is made of. Not every number of a row is made of all of its reports: beside December stands November, beside all
// meetings those that are to be reported. So whoever asks says which row it is, and which field.

/** What a number is made of: these rows of table.data, and of them these fields. Without a field it is all of a row. isAll: it is the sum of the table, which can have more than its rows. */
export type Made = { rows: number[]; fields?: number[]; isAll?: boolean }

type Piece = Pick<Behind, 'from' | 'to' | 'minutes'>
const known = new WeakMap<Behind, Map<string, Behind>>(), minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
/** The part of a report that is in one hour. Asked for twice it is the same one. */
export function pieceOf(report: Behind, { from, to, minutes }: Piece): Behind {
  const all = known.get(report) ?? new Map<string, Behind>(), key = `${from}–${to} ${minutes}`, piece = all.get(key) ?? (minutes === report.minutes ? report : { ...report, from, to, minutes, whole: report })
  known.set(report, all.set(key, piece))
  return piece
}
/** Each report once. What several rows have of one is one part of it, and all of its parts are the report. */
export function joined(reports: Behind[]): Behind[] {
  const all = new Map<Behind, Behind[]>()
  for (const one of new Set(reports)) { const key = one.whole ?? one, own = all.get(key); if (own) own.push(one); else all.set(key, [one]) }
  return [...all].map(([whole, some]) => {
    if (some.length < 2) return some[0]
    const after = ({ from }: Behind) => (minutesOf(from) - minutesOf(whole.from) + 1440) % 1440, parts = [...some].sort((a, b) => after(a) - after(b)), minutes = parts.reduce((sum, one) => sum + one.minutes, 0)
    return some.includes(whole) || Math.abs(minutes - whole.minutes) < .01 ? whole : { ...whole, from: parts[0].from, to: parts[parts.length - 1].to, minutes, whole }
  })
}

/** The reports of a number, each once. A field of its own says more only when none beside it is made of the whole row. */
export function behindIn({ behind, apart }: Data, { rows, fields = [], isAll }: Made): Behind[] {
  const own = fields.map(at => apart?.[at]), some = own.length > 0 && own.every(Boolean) ? own : null
  return joined([...rows.flatMap(row => (some ? some.flatMap(field => field!.of(row)) : behind?.[row] ?? [])), ...(isAll ? (some ?? []).flatMap(field => field!.more ?? []) : [])])
}

/** Every report that a table is made of. A meeting has neither a project nor a task, and it is no report. */
export const reportsIn = ({ data }: { data?: Data }): Behind[] => (data ? behindIn(data, { rows: data.rows.map((_, at) => at), isAll: true }).filter(({ project, task }) => project || task) : [])

/** Reports that were read twice are the same ones. Of two with the same words the first is the first, and the second one the second. */
export function sameReports() {
  const all = new Map<string, Behind[]>(), counts = new Map<string, number>(), found = new Map<Behind, Behind>()
  const first = (from: string | number, report: Behind) => {
    const words = JSON.stringify(report), same = all.get(words) ?? [], at = counts.get(`${from} ${words}`) ?? 0, one = same[at] ??= report
    all.set(words, same)
    counts.set(`${from} ${words}`, at + 1)
    found.set(report, one)
    return one
  }
  /** from: where it was read. */
  return (from: string | number, report: Behind): Behind => {
    const whole = report.whole ?? report, one = found.get(whole) ?? first(from, whole)
    return report.whole ? pieceOf(one, report) : one
  }
}
