import { labelWords, typedWords, workWord } from '../smartNames'
import { line } from '../smartNote'
import type { WorkRow } from './contract'
import { vocabulary } from './vocabulary'
import { isHebrew, isTrouble, lists, rootsOf, usual, type Kind, type Known } from './workWords'

// What a comment is about. The words are read as everywhere in the app, with prefixes, endings and final letters. Here each of them gets its place:
// the matter itself ("תשלומים", "Orion"), a thing that many matters have ("דוח", "screen"), a part of such a thing ("שאילתה", "chart"), a person, or something
// that only counts when nothing else is there ("בדיקות", "deployed", the name of the project). Words without any subject ("חדש", "today") are left out.

/**
 * id: the same for every form of the word, in both languages when it is a usual one. at, end: where it stands in `bare`. lead: so many of its letters are a prefix.
 * rank: 0 for the subject, 1 for what is said about it ("vendors with two bank accounts"), 2 behind the next comma, dash or bracket.
 * own: out of the name of the customer or the project, or the name of a system. It is no subject by itself, but a part of one: "דוח גבייה" in the project "גבייה".
 */
export type Term = { id: string; kind: Kind; at: number; end: number; lead: number; rank: 0 | 1 | 2; own: boolean }
export type Subject = {
  /** The comment in one line, as the person wrote it. */
  text: string
  /** The same without links, tags, keys and the numbers of a list, letter for letter in the same places. */
  bare: string
  keys: string[]
  terms: Term[]
  /** Where in `bare` the subject ends and its details begin. */
  details: number
  /** The word that says that something goes on or comes back ("המשך", "again"), '' without one. */
  goesOn: string
  /** It says that something came before ("אחרי", "following", "again"). */
  follows: boolean
  /** A meeting that comes again and again. All its words count then, "weekly" and "status", too. */
  rite: boolean
}

// "The customer" is for whom the hours are. "Customer merge" and "כרטיס לקוח" are subjects.
/** What stands beside it is the matter, also when it is a thing by itself: "warehouse module", "מודול הרשאות". */
const MODULE = /^=(?:module|component)$/
/** Not the short form of hours. */
const STAFF: Known = { id: '=hr', kind: 'matter' }
const CLIENT = /^(?:customer|client|לקוח)$/, WHOSE = /^(?:the|our|your|their)$/
/** What somebody says to a piece of work: "client feedback", "הערות של דנה". Who said it is no subject. */
const SAID = /^=(?:feedback|comment|approval)$/
/** "עובד" is an employee, but in "לא עובד" it says what is wrong, and in "עובד על" what everybody does. */
const WORKS = /^[וש]?עובד(?:ת|ים|ות)?$/, NOT = /^(?:ש?לא|אינ[והםן])$/, BROKEN: Known = { id: '=problem', kind: 'weak' }, NOTHING: Known = { id: '', kind: 'idle' }
/** "bug 123", "PR 12" and "CR 12" are each another ticket, and in "CR" nobody sees a subject. "bug 3 times" and "50%" are none. */
const TICKET = /^=(?:problem|bug|task)$/, PULL = /^[pm]r$/, MANY = /(?:s|ים|ות)$/, LETTERS = /^(?:[A-Z]{2,5}|[a-z]{2,3})$/
const AMOUNT = /^\s*(?:%|:|\.\d|\/|שע|דק|פעמים|ימים|שבועות|מתוך|(?:h|hrs?|hours?|min|mins|minutes?|days?|weeks?|times|x|of|percent)(?![a-z]))/i
/** "matching" and "booking": nobody listed them, but they are a part of a subject. */
const NOUN = /^[a-z]{4,}ing$/
const YEAR = /^(?:19|20)\d\d$/
/** The subject stands before it, the details after. Behind a small word or letter stands what is said about the subject. */
const PART = /[,;:|()[\]\n]|[.!?]\s|\s[-–—]+\s/, LEADS = /^[ו]?[בלמ]/

// ---------- keys ----------
const LINKED = /https?:\/\/\S+/giu, TAG = /(?<!\S)#(?!\d)[\p{L}\p{N}_-]+/gu
const KEY = /(?<![\p{L}\p{N}_])[ובלמהשכ]{0,2}([a-z][a-z0-9_]{1,20})[-‐‑‒–—־−](\d{1,7})(?![\p{L}\p{N}_])/giu
/** "UTF-8", "COVID-19" and "Q4-2026" only look like the key of an issue. In small letters "phase-2" and "report-3" do, too. */
const NO_KEY = /^(?:utf|sha|iso|aes|tls|ssl|mp|gpt|covid|step|phase|stage|part|version|ver|sprint|week|day|level|top|room|floor|page|line|item|round|day|office|windows|win|http|rfc|web|pre|post|no|nr|fy|cy|[a-z]\d|jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)$/i
/** "db-2" is a server, while "DB-2" and "db-1204" can be an issue. */
const HOST = /^(?:db|srv|node|web|app|vm|host|prod|dev|test|stage|staging|env|api|pc|sql|wifi|usb)$/
const keyOf = (name: string, number: string) => (NO_KEY.test(name) || (HOST.test(name) && number.length < 3) || (name !== name.toUpperCase() && (/\d/.test(name) || workWord(name))) ? '' : `${name}-${Number(number)}`.toUpperCase())
// "log in", "stand-up" and "go live" are one word.
const APART = /\b(?:(?:follow|stand|set|sign|log|go|roll|kick|back|clean|wrap|hand)[- ](?:up|in|live|out|off|over)|(?:app|play)[- ]store|(?:front|back)[- ]end)\b/gi, ONE_ON_ONE = /(?<![\d:.])1\s?[:x]\s?1(?![\d:.])|\bone on one\b|אחד על אחד/i
/** Nobody ordered anything there. */
const NO_ORDER = /\bin order (?:to|that)\b|\bout of order\b/gi
/** "release 3.2", "לגרסה 2.4.1": each of them is another subject. "v2" and "version 2" only say how far it is, as "phase 2" does. */
const VERSION = /(?<![\p{L}\p{N}])(?:v|ver|version|release|[ובלמהש]{0,2}גרס[הת])\.?\s?(\d+(?:\.\d+)+)(?![\p{L}\p{N}])/iu
const LIKE_BEFORE = /כמו אתמול|(?:same|as) (?:as )?(?:yesterday|before)/iu
const blank = (text: string) => ' '.repeat(text.length)
/** "1. login page 2. search": the numbers of a list say nothing, and no page is a second one. */
const unnumbered = (text: string) => (/^\s*\d{1,2}[.)]\s/.test(text) ? text.replace(/(?<!\S)\d{1,2}(?=[.)]\s)/g, blank) : text)
/** The keys in a comment, also in a link to an issue. bare: the comment without them, without links and tags, letter for letter in the same places. */
export function keysIn(text: string): { keys: string[]; bare: string } {
  const keys: string[] = [], take = (all: string, name: string, number: string) => { const key = keyOf(name, number); if (key && !keys.includes(key)) keys.push(key); return key ? blank(all) : all }
  const bare = text.replace(LINKED, link => { (link.match(/\/browse\/([a-z0-9_]+-\d+)/i)?.[1] ?? '').replace(KEY, take); return blank(link) }).replace(TAG, blank).replace(KEY, take)
  return { keys, bare }
}

/**
 * Reads the comments of one person, one after the other, oldest first: a word that was written before is known again behind a prefix, with another ending,
 * with a slip or in the other alphabet, and who was met once stays a person.
 */
export function reader() {
  const { talk: talks, shown, period, rite: rites, beside: besides, goes, follows, routine, with: withs, from, about, aboutIt, where, whom } = lists(), { known: spelled, learn } = vocabulary()
  const people = new Set<string>(), looks = new Map<string, Known | string[]>(), owners = new Map<string, Set<string>>()
  const look = (word: string) => { const is = looks.get(word) ?? usual(word); looks.set(word, is); return is }
  const namesOf = ({ customer, project }: Pick<WorkRow, 'customer' | 'project'>) => {
    const key = `${customer}\n${project}`, old = owners.get(key) ?? new Set(labelWords(`${customer} ${project}`).map(word => rootsOf(word)[0] ?? word))
    owners.set(key, old)
    return old
  }

  return (row: Pick<WorkRow, 'comment' | 'customer' | 'project' | 'meeting'>): Subject => {
    const text = line(row.comment ?? ''), { keys, bare: words } = keysIn(text), bare = unnumbered(words)
    const joined = bare.replace(/(?<![א-ת])דו["״]חות/gu, 'דוחות ').replace(APART, two => `${two.replace(/[- ]/, '')} `).replace(NO_ORDER, blank), oneOnOne = ONE_ON_ONE.exec(joined), version = VERSION.exec(joined)
    const list = typedWords(joined), names = namesOf(row), forms = list.map(({ w }) => rootsOf(w))
    const has = (box: Map<string, string>, i: number) => forms[i].map(form => box.get(form)).find(Boolean), some = (box: Map<string, string>) => list.some((_, i) => has(box, i))
    const talk = Boolean(row.meeting) || Boolean(oneOnOne) || some(talks)
    let part = 0
    const parts = list.map(({ at }, i) => (i && PART.test(joined.slice(list[i - 1].end, at)) ? ++part : part)), partOf = new Map(list.map(({ at }, i) => [at, parts[i]]))
    // A word that was joined ends where it ends in the comment.
    const place = ({ at, end }: { at: number; end: number }) => ({ at, end: end + (joined === bare ? 0 : bare.slice(end).match(/^[\p{L}\p{M}]+/u)?.[0].length ?? 0), rank: 0 as const, lead: 0, own: false })

    const isNamed = (i: number) => forms[i].some(form => names.has(form))
    const isCut = (i: number) => list[i].cut || (i > 0 && parts[i] !== parts[i - 1])
    /** Somewhere behind it stands what it was about. */
    const hasTopic = (i: number) => list.some(({ w }, j) => j > i && (isCut(j) || about.has(w))), isWorking = (i: number) => about.has(list[i + 1]?.w) || (withs.has(list[i + 1]?.w) && hasTopic(i + 1))
    const isStaff = (i: number) => joined.slice(list[i].at, list[i].end) === 'HR' && !/\d\s*$/.test(joined.slice(0, list[i].at))
    const wordAt = (i: number) => (isStaff(i) ? STAFF : !WORKS.test(list[i].w) ? look(list[i].w) : NOT.test(list[i - 1]?.w ?? '') ? BROKEN : isWorking(i) ? NOTHING : look(list[i].w))
    /** What a word is that somebody listed. */
    const listed = (i: number) => { const known = list[i] && wordAt(i); return known && !Array.isArray(known) ? known : undefined }
    const tells = (i: number) => { const known = listed(i); return Boolean(list[i]) && !isNamed(i) && (!known || (known.kind !== 'idle' && !SAID.test(known.id))) }
    const isDone = (i: number) => { const known = listed(i); return (known?.kind === 'weak' && !isTrouble(known)) || Boolean(list[i] && has(goes, i)) }

    // Whom one met stands behind "עם" and "with", up to what it was about. In "בדיקות עם דנה" and "with Dana on the login" only a new word is somebody, and in "ממשק עם Kestrel" it is not.
    let met: 'all' | 'new' | '' = ''
    const isFirst = (i: number) => list.slice(0, i).every((_, j) => listed(j)?.kind === 'idle') && hasTopic(i + 1)
    // "בדיקות על מכשירים", "הצגה להנהלה": where it was done and for whom is no subject, as long as this person never wrote of it before.
    let behind: { small: Set<string>; letter: RegExp; is: boolean } | undefined
    const terms = list.flatMap((word, i): Term[] => {
      const { w } = word, cut = isCut(i)
      if (cut || about.has(w)) met = ''
      if (cut) behind = undefined
      if (behind?.small.has(w)) { behind.is = true; return [] }
      if (version && word.at >= version.index && word.at < version.index + version[0].length) return word.at === version.index ? [{ id: `v${version[1]}`, kind: 'matter', ...place({ at: version.index, end: version.index + version[0].length }) }] : []
      if (from.has(w) && SAID.test(listed(i - 1)?.id ?? '')) { met = 'new'; return [] }
      if (withs.has(w)) { met = talk || some(shown) ? 'all' : w !== 'מול' && (isDone(i - 1) || isFirst(i)) ? 'new' : ''; return [] }
      if (/^\d{4,}$/.test(w) && !YEAR.test(w)) return [{ id: w, kind: 'matter', ...place(word) }]
      const itself = wordAt(i), known = (!Array.isArray(itself) && itself.kind === 'weak' && spelled(itself.id)) || itself // "matched", after "matching"
      const partner = isHebrew(w) ? i - 1 : i + 1
      if (CLIENT.test(w) && !met && parts[partner] === parts[i] && tells(partner) && !WHOSE.test(list[i - 1]?.w ?? '')) return [{ id: '=customers', kind: 'matter', ...place(word) }]
      if (behind && Array.isArray(known) && !isNamed(i) && !met && !known.some(root => spelled(root)) && (behind.is ||= behind.letter.test(w))) { const { id } = learn(w, known, 'part'); return [{ id, kind: 'part', ...place(word) }] }
      if (Array.isArray(known) && isNamed(i)) return [{ id: forms[i][0], kind: 'weak', ...place(word), own: true }]
      // "הגדלת דיסק": a word that opens its part and leans on the next one is what was done with it.
      const leans = /[^ו]ת$/.test(w) && isHebrew(w) && (!i || parts[i - 1] !== parts[i]) && parts[i + 1] === parts[i]
      const { id, kind, lead = 0, own = false }: Known = Array.isArray(known) ? learn(w, known, leans || NOUN.test(w) ? 'thing' : 'matter') : known
      if (kind === 'idle') return []
      behind = id === '=test' ? { small: where, letter: /^ב[א-ת]{3,}/, is: false } : id === '=deploy' || id === '=present' ? { small: whom, letter: /^[לב][א-ת]{3,}/, is: false } : undefined
      const isName = isNamed(i)
      if (met === 'new' && !Array.isArray(known)) met = ''
      if (met && !isName && kind !== 'weak') { if (Array.isArray(known)) people.add(id); return [{ id, kind: 'person', ...place(word) }] }
      return [{ id, kind: isName ? 'weak' : people.has(id) ? 'person' : kind, ...place(word), lead, own: own || isName }]
    })
    terms.forEach(({ id, at, end }, i) => {
      const beside = MODULE.test(id) ? terms[isHebrew(joined.slice(at, end)) ? i + 1 : i - 1] : undefined
      if (beside?.kind === 'thing' && !beside.own && !joined.slice(Math.min(end, beside.end), Math.max(at, beside.at)).trim()) terms[terms.indexOf(beside)] = { ...beside, kind: 'matter' }
    })
    if (list.some(({ w }) => routine.has(w)) && !terms.some(({ kind }) => kind === 'matter')) terms.forEach((term, i) => { terms[i] = { ...term, kind: 'weak', own: true } })
    // "דוח 17" is another report than "דוח 23". "Phase 2" and "50%" only say how far it is.
    list.forEach((word, i) => {
      if (!/^\d{1,7}$/.test(word.w) || YEAR.test(word.w) || AMOUNT.test(joined.slice(word.end))) return
      const last = i && !word.cut ? list[i - 1] : undefined, at = last ? terms.findIndex(term => term.at === last.at) : -1, before = terms[at]
      const isLetters = last && before && Array.isArray(wordAt(i - 1)) && LETTERS.test(joined.slice(last.at, last.end)) && !NO_KEY.test(last.w)
      const isTicket = last && before && (PULL.test(last.w) || (TICKET.test(before.id) && !MANY.test(last.w))), isHash = joined[word.at - 1] === '#'
      if (!isLetters && !isTicket && !isHash && before?.kind !== 'thing' && before?.kind !== 'matter') return
      const number = String(Number(word.w)), old = terms.findIndex(term => term.at === word.at)
      if (old >= 0) terms.splice(old, 1)
      if (isLetters) terms[at] = { id: `${last.w} ${number}`, kind: 'matter', ...place({ at: last.at, end: word.end }) }
      else {
        const isOf = before && (isTicket || !isHash || before.kind === 'thing')
        if (isOf) terms.push({ id: `${before.id} ${number}`, kind: 'matter', ...place(word) })
        // "bug #123" is also "#123".
        if (isHash) terms.push({ id: `# ${number}`, kind: 'matter', ...place({ at: isOf && last ? last.at : word.at - 1, end: word.end }) })
      }
    })

    const beside = (...ids: string[]) => list.some((_, i) => ids.includes(has(besides, i) ?? ''))
    const again = some(period) && (talk || terms.every(({ kind }) => kind === 'weak') || beside('=status', '=team', '=planning', '=review', '=sync', '=demo'))
    const rite = Boolean(oneOnOne) || some(rites) || again || (talk && beside('=team', '=status')) || (beside('=sprint') && beside('=planning', '=review', '=demo'))
    // The words of a meeting that comes again all count. Otherwise "status" and "team" are only better than nothing.
    const said = list.flatMap((word, i): Term[] => {
      const id = (rite ? has(period, i) ?? has(rites, i) : undefined) ?? has(besides, i)
      return id && (rite || !terms.some(({ at }) => at === word.at)) ? [{ id, kind: rite ? 'thing' : 'weak', ...place(word), own: false }] : []
    })
    // "the sales team", "צוות מכירות": for whom it was.
    if (!rite) terms.forEach((term, i) => { const team = said.find(({ id, at, end }) => id === '=team' && (isHebrew(joined.slice(at).replace(LEADS, '')) ? !joined.slice(end, term.at).trim() && end < term.at : !joined.slice(term.end, at).trim() && term.end < at)); if (team && term.kind !== 'weak') terms[i] = { ...term, kind: 'person' } })
    const kept = rite ? terms.filter(({ at, kind }) => kind !== 'weak' && !said.some(term => term.at === at)).map(term => (term.kind === 'person' ? { ...term, kind: 'matter' as const } : term)) : terms
    if (oneOnOne) said.push({ id: '=1:1', kind: 'thing', at: oneOnOne.index, end: oneOnOne.index + oneOnOne[0].length, rank: 0, lead: 0, own: false })
    const sorted = [...kept, ...said].sort((a, b) => a.at - b.at || a.end - b.end), head = partOf.get((sorted.find(({ kind }) => kind !== 'weak' && kind !== 'person') ?? sorted.find(({ kind }) => kind !== 'weak'))?.at ?? 0) ?? 0
    // Only behind a matter: in "תקלה בטעינת לקוחות" all of it is the subject. A new word with a ל is nearly always "to" or "for" something.
    const named = sorted.find(({ kind, own }) => kind === 'matter' || own), leads = ({ w, at }: { w: string; at: number }) => LEADS.test(joined.slice(at, at + (sorted.find(term => term.at === at)?.lead ?? 0))) || (/^ו?ל[א-ת]{3,}/.test(w) && Array.isArray(look(w)))
    const on = list.find((_, i) => has(goes, i))
    const turn = named && !rite ? list.find((word, i) => word.at > named.at && parts[i] === head && (aboutIt.has(word.w) || leads(word)))?.at ?? Infinity : Infinity
    return {
      text, bare, keys, terms: sorted.map(term => ({ ...term, rank: (partOf.get(term.at) ?? head) > head ? 2 : term.at >= turn ? 1 : 0 })), rite, details: list.find((_, i) => parts[i] > head)?.at ?? bare.length,
      goesOn: on ? bare.slice(on.at, on.end) : LIKE_BEFORE.exec(joined)?.[0] ?? '', follows: list.some(({ w }) => follows.has(w))
    }
  }
}
