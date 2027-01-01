import type { Why, WorkRow } from './contract'
import { reader, type Subject, type Term } from './subject'
import { isTrouble, type Kind } from './workWords'

// Every report finds its thread. They are read one after the other, oldest first, and each one is placed by what was known on its day. So a newer report never
// moves an older one, and the same reports give the same threads in whatever order they come.

/**
 * What a shared word is worth, in bits: how unlikely it is that two comments have it by chance. A word starts with the chance of its kind and becomes
 * lighter with every thread of the customer that has it, so what this person writes every day says little.
 */
const CHANCE: Record<Kind, number> = { matter: .01, thing: .1, part: .15, person: .2, weak: .25 }, BEFORE = 8
/** What the shared words have to be worth after so many days without a report. Later than that it is a new matter that came out of the old one. */
const NEED: [days: number, bits: number][] = [[3, 1], [14, 1.8], [35, 3.2], [70, 5.5]]
/** What is said about the subject, and the details behind a comma or a dash, are less than the subject: when it is shared, and even more when it is new. */
const SHARED = [1, .8, .6], ADDED = [1, .6, .3]
/** So many days the same task keeps together what only "goes on", what shares nothing but the shared task, and what only says what was done. Of that, so many days after the last comment that had a subject. */
const GOES_ON = 45, SAME_TASK = 42, DOING = 4, UNTOLD = 28

/** A report with its subject. tell: the words that say what it is about. weak: those that only count when nothing else is there. place: its task. sort: orders what has the same time. */
export type Line = { row: WorkRow; i: number; sort: string; day: number; said: Subject; tell: Term[]; weak: Term[]; key: string; issue: string; place: string }
/** A word in a thread. ranks: whether it stood in the subject, was said about it or was a detail. own: the name of a system. counted: more than a detail once, so elsewhere it is less telling. */
type Use = { kind: Kind; days: number; at: number; day: number; ranks: Set<Term['rank']>; counted: boolean; own: boolean }
/** A thread while it grows. */
export type Open = {
  book: Book
  customer: string
  projects: Set<string>
  lines: { line: Line; why: Why; shared: string[] }[]
  /** A meeting that comes again and again. */
  rite: boolean
  /** The keys that it is known by, and whether they stand in its comments. */
  own: Set<string>
  typed: boolean
  issues: Set<string>
  missions: Set<string>
  places: Set<string>
  /** What it is about, and what was done. */
  words: Map<string, Use>
  done: Map<string, Use>
  /** Its comments, each as the words in it. */
  says: Set<string>
  /** On how many days a comment had a subject, and the last one of them. */
  told: number
  toldDay: number
  /** The last day on which a comment said what it is about, if only with a key. */
  namedDay: number
  /** Its place among all of them, in the order in which they began. */
  nth: number
  last: number
  /** The higher, the later its last report. */
  turn: number
  after: { from: Open; words: string[] }[]
  traced: boolean
  /** Its place in the plan of an engine, or -1. */
  plan: number
}
/** The threads of one customer, those that have a word, and how many of them count for it. */
type Book = { open: Open[]; having: Map<string, Open[]>; count: Map<string, number> }
type Found = { to: Open; why: Why; shared: string[] }
/** all: in the order in which they began. of: the thread of each row. */
export type Placed = { all: Open[]; of: (Open | undefined)[] }
/** For each customer the words that are the name of a system. */
export type Names = Map<string, Set<string>>

export const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
export const dayOf = (date: string) => Math.round(Date.parse(date) / 86_400_000)
export const isMatter = ({ kind }: { kind: Kind }) => kind === 'matter', isNoun = ({ kind }: { kind: Kind }) => kind === 'matter' || kind === 'thing' || kind === 'part'
/** The same words in any order are the same comment. */
export const sayingOf = ({ said }: Line) => said.terms.map(({ id }) => id).sort().join(' ')
/** The words as they stand in the comment. */
export const typedIn = ({ said }: Line, terms: Term[]) => terms.map(({ at, end }) => said.bare.slice(at, end))
/** It says what was done, and at most with whom and with which part of something. "שיחה עם דנה" does not say what was done. */
export const isBare = ({ said, tell, weak }: Line) => tell.every(({ kind }) => kind === 'part' || kind === 'person') && (weak.length > 0 || said.goesOn !== '' || !tell.length || tell.some(({ kind }) => kind === 'part'))
/** "המשך" and nothing else. "המשך בדיקות" also says what was done. */
const onlyGoesOn = ({ said, tell, weak }: Line) => said.goesOn !== '' && !tell.length && weak.every(({ own }) => own)
export const sharedWith = ({ tell }: Line, t: Open) => tell.filter(({ id }) => t.words.has(id))
/** "=bug" of "=bug 123", which is one of many, and '' of everything else. */
const numbered = (id: string) => /^(.+) \d+$/.exec(id)?.[1] ?? ''
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

/** "Login page does not respond", "הדוח לא נטען": a word behind a "not" says what is wrong, whatever word it is. It is no subject, unless it is listed as one: "cannot log in". */
const NOT = /(?:(?<![a-z])(?:not|never|cannot|(?:do|does|did|is|wo|ca)nt)|[a-z]n['’]t|(?<![א-ת])(?:ש?לא|אינ[והםן]|אי|בלתי))[\s-]+$/i
const plainly = (said: Subject): Subject => ({ ...said, terms: said.terms.map(term => (term.id[0] !== '=' && NOT.test(said.bare.slice(0, term.at)) ? { ...term, kind: 'weak' } : term)) })
const split = (said: Subject) => {
  const terms = said.terms.filter(({ id }, i, all) => all.findIndex(term => term.id === id) === i)
  return { said, tell: terms.filter(({ kind }) => kind !== 'weak'), weak: terms.filter(({ kind }) => kind === 'weak') }
}
export function linesOf(rows: WorkRow[]): Line[] {
  const read = reader(), text = (row: WorkRow) => [row.from || '~', row.customer, row.project, row.missionId, row.taskId, row.task, row.comment, row.issueKey, row.minutes, row.to].join('\n')
  return rows.map((row, i) => ({ row, i, sort: text(row) })).sort((a, b) => compare(a.row.date, b.row.date) || compare(a.sort, b.sort)).map(({ row, i, sort }) => {
    const said = plainly(read(row))
    return {
      row, i, sort, ...split(said), day: dayOf(row.date), key: said.keys[0] ?? '', issue: row.issueKey?.trim().toUpperCase() ?? '',
      place: row.missionId ? `m ${row.missionId}` : `t ${row.project}\n${row.taskId ?? row.task ?? ''}`
    }
  })
}
/** The same reports when these words are only the name of a system. */
export const withNames = (lines: Line[], names: Names) => lines.map(line => {
  const own = names.get(line.row.customer)
  return own && line.tell.some(({ id }) => own.has(id)) ? { ...line, ...split({ ...line.said, terms: line.said.terms.map((term): Term => (own.has(term.id) ? { ...term, kind: 'weak', own: true } : term)) }) } : line
})
/** Oldest first. What has no time comes last on its day, and there first what has a subject, so that "המשך" finds it. */
const inOrder = (lines: Line[]) => [...lines].sort((a, b) => a.day - b.day || compare(a.row.from || '~', b.row.from || '~') || Number(isBare(a)) - Number(isBare(b)) || compare(a.sort, b.sort))

/**
 * Under what a key is kept. An issue is one matter for all customers. But two of them can both count their change requests from 1: when Jira does not know the key,
 * and what they write beside it has no word in common, "CR-3 login page" and "CR-3 invoices" are two matters.
 */
function keeping(lines: Line[]) {
  const issues = new Set(lines.map(({ issue }) => issue)), sides = new Map<string, { customers: string[]; words: string[] }[]>()
  for (const { row: { customer }, said, tell } of lines) for (const key of said.keys) {
    const words = tell.filter(isMatter).map(({ id }) => id), all = sides.get(key) ?? [], isSame = (side: typeof all[0]) => side.customers.includes(customer) || words.some(id => side.words.includes(id))
    const same = all.filter(isSame)
    if (words.length && !issues.has(key)) sides.set(key, [...all.filter(side => !isSame(side)), { customers: [...new Set([...same.flatMap(side => side.customers), customer])], words: [...new Set([...same.flatMap(side => side.words), ...words])] }])
  }
  return ({ row: { customer } }: Line, key: string) => {
    const all = sides.get(key) ?? []
    return all.length > 1 ? `${key}\n${all.find(({ customers }) => customers.includes(customer))?.customers[0] ?? customer}` : key
  }
}

/** planned: the place of a report in the plan of an engine, or -1. */
export function placed(lines: Line[], planned: (row: WorkRow) => number = () => -1): Placed {
  const all: Open[] = [], of: Open[] = [], byKey = new Map<string, Open>(), byPlan = new Map<number, Open>(), books = new Map<string, Book>()
  const keyAt = keeping(lines), placesOf = new Map<string, Map<number, number>>()
  // One issue of a customer is one matter, also when an engine tears it in two or never saw all of it. It stands where most of its reports do, or else where the first one does.
  const issueOf = (line: Line) => (line.key || line.issue ? `${line.row.customer}\n${keyAt(line, line.key || line.issue)}` : '')
  for (const line of inOrder(lines)) {
    const plan = planned(line.row), issue = issueOf(line), places = placesOf.get(issue) ?? new Map<number, number>()
    if (issue && plan >= 0) placesOf.set(issue, places.set(plan, (places.get(plan) ?? 0) + 1))
  }
  const planOf = new Map([...placesOf].map(([issue, places]) => [issue, [...places].reduce((best, one) => (one[1] > best[1] ? one : best))[0]]))
  let turn = 0
  // Work and the meetings that come again are counted apart: "status" says much in one and nothing in the other.
  const bookOf = (customer: string, rite: boolean) => { const key = `${customer}\n${rite}`, book: Book = books.get(key) ?? { open: [], having: new Map(), count: new Map() }; books.set(key, book); return book }

  const start = ({ row, said, day }: Line, plan: number): Open => {
    const book = bookOf(row.customer, said.rite), t: Open = {
      book, customer: row.customer, projects: new Set(), lines: [], rite: said.rite, own: new Set(), typed: false, issues: new Set(), missions: new Set(), places: new Set(),
      words: new Map(), done: new Map(), says: new Set(), told: 0, toldDay: -Infinity, namedDay: -Infinity, nth: all.length, last: day, turn: 0, after: [], traced: false, plan
    }
    all.push(t)
    book.open.push(t)
    if (plan >= 0) byPlan.set(plan, t)
    return t
  }
  const add = (t: Open, line: Line, why: Why, shared: string[]) => {
    const { row, day, tell, weak, key, issue } = line, { count, having } = t.book, isFirst = !t.lines.length
    t.lines.push({ line, why: isFirst ? 'first' : why, shared: isFirst ? [] : shared })
    of[line.i] = t
    if (!isBare(line) && t.toldDay !== day) { t.told++; t.toldDay = day }
    if (!isBare(line) || key || issue) t.namedDay = day
    const note = (words: Map<string, Use>, { id, kind, rank, own }: Term) => {
      const old = words.get(id), now = old ?? { kind, days: 1, at: t.told, day, ranks: new Set(), counted: false, own }
      now.ranks.add(rank)
      if (!old) { words.set(id, now); if (words === t.words) having.set(id, [...(having.get(id) ?? []), t]) }
      else if (old.day !== day) { old.days++; old.at = t.told; old.day = day }
      if ((words === t.words || own) && !now.counted && rank < 2) { now.counted = true; if (!t.after.some(({ from }) => from.words.get(id)?.counted)) count.set(id, (count.get(id) ?? 0) + 1) }
    }
    tell.forEach(term => note(t.words, term))
    weak.forEach(term => note(t.done, term))
    t.says.add(sayingOf(line))
    if (key) { t.typed = true; t.own.add(key); const at = keyAt(line, key); if (!byKey.has(at)) byKey.set(at, t) }
    if (issue) { t.issues.add(issue); if (!t.typed && !byKey.has(issue)) { t.own.add(issue); byKey.set(issue, t) } }
    if (row.missionId) t.missions.add(row.missionId)
    t.places.add(line.place)
    t.projects.add(row.project)
    t.last = day
    t.turn = turn++
  }

  const wordIn = (t: Open, id: string) => t.words.get(id) ?? t.done.get(id)
  const bits = (t: Open, { id, kind }: { id: string; kind: Kind }) => -Math.log2(((t.book.count.get(id) ?? 0) - Number(wordIn(t, id)?.counted ?? false) + BEFORE * CHANCE[kind]) / (t.book.open.length - 1 + BEFORE))
  /** How much a word belongs to a thread: on what share of its days it stands there, or how lately. */
  const hold = (t: Open, { days, at }: Use) => Math.min(1, Math.max(days / t.told, .5 ** (t.told - at)))
  /** The threads with one of its words. */
  const alike = ({ tell }: Line, { having }: Book) => [...new Set(tell.flatMap(({ id }) => having.get(id) ?? []))]
  /** Another key, another issue or another shared task is another matter, however much the words are alike. */
  const isOther = ({ key, issue, row }: Line, t: Open) => (key ? t.own.size > 0 && !t.own.has(key) : issue !== '' && t.own.size > 0 && !t.own.has(issue) && !t.issues.has(issue)) || Boolean(row.missionId && t.missions.size && !t.missions.has(row.missionId))

  /** How well the subject of a comment fits a thread. Above 0 it is the same matter. */
  /**
   * What both have does not say what it is, and what says it differs: "Jira integration" and "Slack integration", "bug 123" and "bug 456",
   * "Kestrel invoices" and "Kestrel budget", where nobody listed Kestrel.
   */
  const isElse = ({ tell }: Line, t: Open, shared: Term[]) => {
    const words = [...t.words], differ = (one: (term: Term) => boolean, other: (id: string, use: Use) => boolean) => { const all = tell.filter(one); return all.length > 0 && !all.some(({ id }) => t.words.has(id)) && words.some(([id, use]) => other(id, use)) }
    const isSubject = (id: string, { kind }: { kind: Kind }) => kind === 'matter' && id[0] === '=' && !numbered(id)
    return tell.some(({ id }) => { const of = numbered(id); return of !== '' && differ(term => numbered(term.id) === of, other => numbered(other) === of) })
      || (!shared.some(isMatter) && differ(({ own }) => own, (_, { own }) => own))
      || (!shared.some(term => isSubject(term.id, term)) && differ(term => !term.rank && isSubject(term.id, term), (id, use) => use.ranks.has(0) && isSubject(id, use) && hold(t, use) >= .5))
  }
  const fit = (line: Line, t: Open) => {
    const shared = sharedWith(line, t), { tell, weak, said } = line, gap = line.day - t.last
    const need = t.rite ? (gap <= 100 ? 1 : Infinity) : NEED.find(([days]) => gap <= days)?.[1] ?? Infinity
    if (!shared.length || need === Infinity || isOther(line, t) || isElse(line, t, shared)) return
    // The name of the project alone is no subject, but beside one it counts: "דוח גבייה" in the project "גבייה".
    const own = weak.filter(term => term.own), beside = own.filter(({ id }) => t.done.has(id))
    // In "טעינת טבלאות - הזמנות" the orders are a detail. In "דוח - מכירות" they are the subject, for "דוח" alone is none.
    const head = [...tell, ...own].filter(({ rank }) => !rank), matter = (head.length < 2 ? tell : head).find(isMatter)
    const core = [...t.words].filter(([, use]) => hold(t, use) >= .5).map(([id, use]) => ({ id, ...use })), isShared = ({ id }: { id: string }) => t.words.has(id) && tell.some(term => term.id === id)
    // "דוח מכירות" and "דוח מלאי" are both a report and nothing else. "SAP invoices" and "SAP permissions" are both in one system.
    if (matter && core.some(isMatter) && !shared.some(isMatter)) return
    if (shared.every(term => term.own) && tell.some(term => isNoun(term) && !isShared(term)) && core.some(word => isNoun(word) && !isShared(word))) return
    const isHere = t.places.has(line.place), isNear = isHere && gap <= 10
    const got = sum([...shared, ...beside].map(term => bits(t, term) * hold(t, wordIn(t, term.id)!) * SHARED[term.rank]))
    const added = sum(tell.filter(term => !isShared(term)).map(term => bits(t, term) * ADDED[term.rank]))
    const missing = isNear && !matter ? 0 : sum(core.filter(word => !isShared(word)).map(word => bits(t, word) * ADDED[Math.min(...word.ranks)] * word.days / t.told))
    const value = got - added * (isNear ? .5 : 1) - missing * (isNear ? .25 : .5) - need - (isHere ? 0 : t.projects.has(line.row.project) ? 1 : 6)
      + (said.goesOn ? 2 : 0) // it says that it goes on
      + (weak.some(({ id }) => t.done.has(id)) ? (shared.every(term => term.own) ? 2 : .5) : 0) // the same is done, which with a system is all there is: "Postgres upgrade"
      + (matter && t.words.has(matter.id) ? .5 : 0) + (tell.every(term => term.rank || isShared(term)) ? 1 : 0) // the matter, and the whole subject, are known
      + (t.says.has(sayingOf(line)) ? 1.5 : 0) // it is the same comment
    return value > 0 ? { t, value, shared } : undefined
  }
  const byWords = (line: Line): Found | undefined => {
    const best = alike(line, bookOf(line.row.customer, line.said.rite)).flatMap(t => fit(line, t) ?? []).sort((a, b) => b.value - a.value || b.t.turn - a.t.turn)[0]
    return best && { to: best.t, why: 'words', shared: typedIn(line, best.shared) }
  }
  /** The other threads of the customer where a comment without a subject can belong, the latest first. */
  const lately = (line: Line, fits: (t: Open) => boolean) => bookOf(line.row.customer, false).open.filter(t => !isOther(line, t) && fits(t)).sort((a, b) => b.turn - a.turn)
  const isTold = (t: Open) => t.told > 0, isNamed = (t: Open) => isTold(t) || t.own.size > 0, isWork = (t: Open) => t.own.size > 0 || [...t.words.values()].some(isNoun)
  /** "המשך": the last matter of the same task, else of the same customer. */
  const goesOn = (line: Line): Found | undefined => {
    if (!line.said.goesOn || line.said.rite) return
    const pick = (list: Open[]) => list.find(t => line.day - t.last <= 14 && (line.weak.some(({ id }) => t.done.has(id)) || sharedWith(line, t).length))
      // Without times "המשך" stands beside what else was done on its day. Then it means the days before.
      ?? (line.row.from ? undefined : list.find(t => t.last < line.day && line.day - t.last <= 7)) ?? list[0]
    const to = pick(lately(line, t => t.places.has(line.place) && line.day - t.last <= GOES_ON)) ?? pick(lately(line, t => isNamed(t) && line.day - t.last <= 14))
    if (!to || onlyGoesOn(line)) return to && { to, why: 'goes-on', shared: [] }
    return { to, why: 'words', shared: [line.said.goesOn, ...typedIn(line, [...sharedWith(line, to), ...line.weak.filter(({ id }) => to.done.has(id))])] }
  }
  /** "בדיקות", "תיקון שאילתה": a step of the matter that is under way on the same task. Where it is a habit it stays by itself. */
  const byDoing = (line: Line): Found | undefined => {
    if (!line.weak.length && !line.tell.length) return
    const { day, tell, weak } = line, here = lately(line, t => t.places.has(line.place)), before = here.filter(t => !isNamed(t) && weak.some(({ id }) => t.done.has(id)))
    // One word more, or "תקלות", makes it something that people have for itself, so the second time is enough.
    const isUsual = tell.length + weak.length > 1 || weak.some(isTrouble), habit = before.find(t => (day - t.last <= 35 && t.lines.length > 2) || (day - t.last <= 70 && isUsual && t.says.has(sayingOf(line))))
    // "תיעוד ממשק" names something, though it is only the project.
    const under = weak.some(({ own }) => own) ? [] : here.filter(t => isWork(t) && day - t.last <= DOING && day - t.namedDay <= UNTOLD), matter = under.find(t => sharedWith(line, t).length) ?? under[0]
    const same = habit ?? (matter ? undefined : before.find(t => day - t.last <= 14))
    return same ? { to: same, why: 'words', shared: typedIn(line, weak.filter(({ id }) => same.done.has(id))) } : matter && { to: matter, why: sharedWith(line, matter).length ? 'words' : 'task', shared: typedIn(line, sharedWith(line, matter)) }
  }
  const byMission = (line: Line): Found | undefined => {
    const { missionId } = line.row, to = missionId && !line.said.rite ? lately(line, t => t.missions.has(missionId) && (!line.key || !t.typed))[0] : undefined
    if (!to || (line.tell.length && line.day - to.last > SAME_TASK)) return
    const shared = typedIn(line, sharedWith(line, to))
    return { to, why: shared.length ? 'words' : onlyGoesOn(line) ? 'goes-on' : 'task', shared }
  }

  /**
   * What a new matter came out of: older ones that share its subject, though it is another key, another project or a long time later. Two at most.
   * A matter can say late what it is about: "NW-102 fix", and days later "NW-102 login page". It never came out of one that began after it, so nothing goes round in a circle.
   */
  const trace = (line: Line, t: Open) => {
    if (t.rite || t.plan >= 0) return
    const found = alike(line, t.book).filter(from => from !== t && isTold(from) && from.lines[0].line.day < line.day && line.day - from.last <= 240).flatMap(from => {
      // In "Permissions for sales" the sales are not what the work was about, so a report about sales did not come out of it.
      const shared = sharedWith(line, from).filter(({ id, kind }) => { const there = from.words.get(id)!; return kind !== 'person' && there.kind !== 'person' && (there.ranks.has(0) || there.ranks.has(2)) })
      const worth = sum(shared.map(term => bits(from, term) * hold(from, from.words.get(term.id)!))), gap = line.day - from.last, isHere = from.projects.has(line.row.project)
      const isSameTask = Boolean(line.row.missionId && from.missions.has(line.row.missionId)), others = line.tell.some(isMatter) && [...from.words.values()].some(isMatter)
      // "תקלה בטעינת ספקים" shares words with "תקלה בטעינת לקוחות", but each has a subject of its own.
      const fits = shared.some(isMatter) ? worth >= 3 && (isHere || shared.length > 1) : isHere && worth > 0 && (isSameTask || (line.said.follows && gap <= 60) || (!others && shared.length > 1 && worth >= 4 && gap <= 21))
      return fits && !isElse(line, from, shared) ? [{ from, shared, value: worth - gap / 40 }] : []
    }).sort((a, b) => b.value - a.value || b.from.turn - a.from.turn)
    const isOlder = ({ from }: { from: Open }) => from.nth < t.nth, older = found.filter(isOlder), second = older.find(({ shared }) => shared.some(term => isMatter(term) && !older[0].shared.some(({ id }) => id === term.id)))
    // "Regional view of the sales dashboard" goes back to "Sales dashboard", not to "Sales dashboard slow query", which only took these words from there, too.
    const source = (from: Open, shared: Term[]): Open => {
      const before = line.weak.some(({ id }) => from.done.has(id)) ? undefined : from.after.find(one => shared.every(({ id }) => one.from.words.has(id)))
      return before ? source(before.from, shared) : from
    }
    const keyed = line.said.keys.slice(1).flatMap(key => { const from = byKey.get(keyAt(line, key)); return from && from !== t ? [{ from, words: [key] }] : [] })
    t.after = [...keyed.filter(isOlder), ...[older[0], second].flatMap(one => (one ? [{ from: source(one.from, one.shared), words: typedIn(line, one.shared) }] : []))]
      .filter(({ from }, i, list) => list.findIndex(other => other.from === from) === i).slice(0, 2)
    // What began later came out of this one, unless it is known to come out of another.
    for (const one of [...keyed, ...found.map(({ from, shared }) => ({ from, words: typedIn(line, shared) }))]) if (!isOlder(one) && one.from.plan < 0 && !one.from.after.length) one.from.after = [{ from: t, words: one.words }]
  }

  for (const line of inOrder(lines)) {
    const plan = planOf.get(issueOf(line)) ?? planned(line.row), key = byKey.get(keyAt(line, line.key || line.issue))
    // An engine does not get what says nothing but a key, so a matter of its plan can have begun before.
    if (plan >= 0 && !byPlan.has(plan) && key && key.plan < 0) { key.plan = plan; byPlan.set(plan, key) }
    const inPlan = byPlan.get(plan), isPlanned = plan >= 0 && (!inPlan || inPlan.customer === line.row.customer || inPlan === key)
    const found: Found | undefined = key && (!isPlanned || inPlan === key) ? { to: key, why: 'key', shared: [line.key || line.issue] }
      : isPlanned ? inPlan && { to: inPlan, why: 'ai', shared: typedIn(line, sharedWith(line, inPlan)) }
        // A key that was never written before is a matter of its own: "NW-7 fix" is no step of what was under way.
        : isBare(line) ? byMission(line) ?? (line.key || line.issue ? undefined : goesOn(line) ?? byDoing(line) ?? byWords(line)) : byWords(line) ?? byMission(line)
    const isSilent = !line.tell.length && !line.weak.length && !line.key && !line.issue && !line.row.missionId
    if (!found && isSilent && !isPlanned) continue
    const t = found?.to ?? start(line, isPlanned ? plan : -1)
    if (!t.traced && (!isBare(line) || line.said.keys.length > 1)) { t.traced = true; trace(line, t) }
    add(t, line, found?.why ?? 'first', found?.shared ?? [])
  }
  return { all, of }
}
