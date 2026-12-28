import { detectReportIntent } from './reportEditDraft'
import { leaveRequest } from './smartAbsence'
import { ASKED, HE, unnumbered } from './smartDayLists'
import { DAYS, hide, HOURS, LEAVE, spans, type Span } from './smartEntries'
import { NO_WORK, OWN_LENGTH, takesBreak, WITHIN } from './smartHold'
import { writeHours } from './smartHours'
import { suggestDraft, type Route } from './smartLog'
import { index, led, namedCustomers, typedWords, unknownWord, workWord } from './smartNames'
import { cutNote, plainText } from './smartNote'
import { TAKEN_BACK, type PlanRow } from './smartPlan'
import { parseSmartTime } from './smartTime'
import { REMOVE, WHOLE } from './smartV2Changes'
import { REST } from './smartV2Plan'

// "גלים חצי יום אורנים חצי יום", "Acme half a day and the rest Orchid", "גלים ואורנים חצי חצי", "גלים 4 שעות אורנים 5 שעות": one report for every
// share of the day. Each share is written as hours of its own that nobody types, with a comma between two reports, so that everything behind
// this finds the customers, the days and the descriptions as in any other sentence. Then the share takes its place again.

/** What one report takes. part = of the day, rest = what is left of it, late = in its second half. from and to are written for it. */
export type Share = { from: string; to: string; said: string; part?: number; minutes?: number; hours?: [string, string]; rest?: boolean; late?: boolean; away?: boolean }
export type Shared = { text: string; shares: Share[] } | { question: string; choices: { label: string; answer: string }[] } | { error: string }
/** of = "a workshop of half a day". within = "including an hour". bare = "half" without the day. when = "in the morning", the half that a share stands in; then = its second half as "and then".
 *  aside = "please". */
type Amount = Span & Omit<Share, 'from' | 'to'> & { of?: boolean; within?: boolean; bare?: boolean; pair?: boolean; each?: boolean; equal?: boolean; when?: boolean; then?: boolean; aside?: boolean }
/** gap = how many amounts stand before it. who = the customer that is called so. starts = nothing of the work stands before it since the last comma. */
type Name = Span & { gap: number; known: boolean; who?: string; starts: boolean }
type Part = { amount: Amount; name?: Name }

const L = String.raw`(?<![\p{L}\p{N}_])`, E = String.raw`(?![\p{L}\p{N}_])`
const PARTS: [number, string][] = [
  [2 / 3, String.raw`שני\s+שליש(?:ים|י)?|two[\s-]thirds|⅔|2/3`], [3 / 4, String.raw`(?:שלושה?|שלושת|3)\s+רבע(?:ים|י)|three[\s-]quarters|¾|3/4|0?[.,]75`],
  [1 / 2, String.raw`חצי{1,2}|מחצית|half|½|1/2|0?[.,]5`], [1 / 3, String.raw`שליש|(?:one[\s-])?third|⅓|1/3`], [1 / 4, String.raw`רבע|(?:one[\s-])?quarter|¼|1/4|0?[.,]25`]
]
// "חצי יום ראשון" is half of that Sunday.
const WEEKDAY = String.raw`(?:(?:${HE})(?!\p{L})|[א-ו]['׳])`
const OF_DAY = String.raw`(?:[\s־-]*(?:מ?ה?|מתוך\s+ה?|של\s+ה?)י{0,2}ו[םמ](?:\s+ה?עבודה(?!\s+(?:מה|על|עם)))?(?!\s+(?:${WEEKDAY}|ו(?:אתמול|שלשום)))|[\s-]*(?:of\s+)?(?:(?:an?|the|my|our)\s*)?(?:(?:work(?:ing)?|full)[\s-]?)?days?|(?=\s+ב?יום\s+${WEEKDAY}))`
const LEAD = String.raw`(?:ו?(?:(?<of>של|באורך|of|lasting)|במשך|למשך|בערך|רק|עוד|for|about|around|roughly|only|just|another)\s+)*(?:(?:an?|the)\s+)?(?:ו?[בלכ]?[-־]?)`
const PAIR = new RegExp(String.raw`${L}(?:ב|ל)?(?:חצי{1,2}[\s־–/-]*ו?[-־]?\s*חצי{1,2}(?!\s+היום)${OF_DAY}?|half[\s/-]*(?:and\s+)?half|50\s*[:–-]\s*50|(?<one>\d\d)\s?/\s?(?<two>\d\d)|fifty[\s-]+fifty|פיפטי[\s-]+פיפטי)${E}`, 'giu')
const HALVES = new RegExp(String.raw`${L}(?:(?:in|for|on)\s+)?(?:the\s+)?(?:ו?[בל]?ה?(?:חצי{1,2}|מחצית)\s+ה?(?:ראשונ?ה?|ראשון|(?<second>שניי?ה?)|אחר(?:ת|ון)?|נותרת?|נוספת?)(?:\s+(?:של\s+|ב|מ)ה?יום)?|(?:first|(?<last>second|last)|other|remaining)\s+half(?:\s+of\s+(?:the|my)\s+day)?(?!\s+of(?!\p{L})))${E}`, 'giu')
const EACH = new RegExp(String.raw`${L}(?:for\s+)?(?:ל?כל\s+(?:אחד|אחת|לקוח)(?:\s+מה[םן])?|each(?:\s+(?:one|customer|client|of\s+them))?|apiece|per\s+(?:customer|client))(?!\s+(?:work(?:ing)?\s*)?(?:day|week|month|יום))${E}`, 'giu')
const EQUAL = new RegExp(String.raw`${L}(?:שווה\s+בשווה|ב(?:אופן|חלוקה|צורה|חלקים)\s+שוו(?:ה|ים)|בשווה|equally|evenly|in\s+equal\s+(?:parts|shares))${E}`, 'giu')
const SPLIT = new RegExp(String.raw`${L}(?:ו?ש?(?:חילקתי|חילקנו|חולק|התחלק|נחלק)|[תל]?חלקי?|(?:(?:i|we)\s+)?(?:split|divided?))\s+(?:(?:את\s+)?(?:ה?יום(?:\s+ה?עבודה)?|הזמן)(?:\s+שלי)?\s+|(?:the|my|our)\s+(?:work(?:ing)?\s*)?day\s+)?(?=(?:.*\s)?(?:בין|between|among)\s)`, 'giu')
const LEFT = new RegExp(String.raw`(?:${L}(?:ו?(?:את\s+)?(?:כל\s+)?[ובלמש]{0,2}|(?:(?:for|in|on|with|during|all)\s+)+))?(?:${REST.source}|(?<=(?:[,;\n]|(?<!\p{L})and)\s*)rest(?!\s+(?:apis?|endpoints?|services?|calls?)(?!\p{L}))(?!\p{L})|${L}[ובלמש]{0,2}(?:שאר\s+הזמן|יתר\s+ה(?:יום|זמן)))(?!\s+(?:of\s+)?(?:the\s+|this\s+|my\s+)?(?:week|month|days)(?!\p{L}))`, 'giu')
const LENGTHS = new RegExp(String.raw`(?:${L}(?:ו?(?<of>של|בת|בן|באורך|of|lasting)\s+|ו[-־]?\s?))?(?:${L}[\p{L}\d]+\s+ו(?=(?:חצי|רבע)\s+שעות))?${HOURS.source}(?:\s*(?:ו[-־]?\s?|and\s+)\d{1,2}\s*(?:דקות|דק['׳]?|min(?:ute)?s?|m)${E})?`, 'giu')
const DECIMAL = new RegExp(String.raw`(?:${L}(?:ו?(?<of>של|בת|בן|באורך|of|lasting)\s+|ו[-־]?\s?))?(?<![\p{N}.,:/])\d{1,2}[.,]\d{1,2}\s*(?:שעות|h(?:ou)?rs?|h)${E}`, 'giu')
const NO_CALL = String.raw`(?!\s+(?:meeting|stand|daily|sync|call|session|shift|coffee|brief))`
const WHEN = new RegExp(String.raw`${L}(?:ו?בבוקר|(?<=(?:^|[,;\n\u0001])\s*)בוקר|ו?(?:לפני|עד)\s+ה?צו?הריי?ם|ו?לפנה["״]?צ|in\s+the\s+morning|mornings?${NO_CALL}|(?:until|till|before)\s+(?:noon|midday)|(?<late>ו?ל?אחרי?\s+ה?צו?הריי?ם|ו?אחה["״“”'׳]{0,2}צ|in\s+the\s+afternoon|afternoons?${NO_CALL}|after\s+(?:noon|midday)))${E}`, 'giu')
const QUOTED = /(?<![\p{L}\p{N}])["“„״](?=\S)[^"“”„״\n]*["”“״](?![\p{L}\p{N}])/gu
// A start or an end of its own, a percentage and "a day and a half" are read elsewhere.
const OTHER = /%|^(?!\s*(?:אפשר|תוכלי?|can|could|would|will)(?!\p{L}))[^?]*\?|percent|אחוז|(?<!(?:חצי|רבע|שליש)\s+)יו(?:ם|מיים)\s+ו(?:חצי|רבע)(?!\s+(?:ה?יום|מה))|(?<!(?:half|quarter|third)\s+(?:an?\s+|the\s+)?)days?\s+and\s+(?:an?\s+)?(?:half|quarter)(?!\s+(?:an?\s+|the\s+)?day)/iu
const EXCEPT = /(?<!\p{L})(?:except(?:\s+for)?|excluding|besides|without|minus|חוץ|מלבד|למעט|בלי|ללא|פחות)\s+(?:an?\s+)?$/iu
const POINT = new RegExp(String.raw`${L}(?:from|since|at|until|till|ו?(?:מ|עד)(?:\s*ה?שעה)?)[\s־-]*\d{1,2}(?::\d\d)?(?![\d./:])`, 'iu')
// "כל השבוע שעבר"
const ALL_OF = /(?<!\p{L})(?:ב?כל|all|(?:the\s+)?whole)\s+$/iu
const NEXT_DAY = new RegExp(String.raw`^[\s־-]*(?:מה?)?י{0,2}ו[םמ](?!\p{L})(?!\s+${WEEKDAY})`, 'iu')
const UNTIL = new RegExp(String.raw`${L}(?:until|till|ו?עד(?:\s+ה?שעה)?)[\s־-]*(?<end>\d{1,2}(?::\d\d)?(?:\s*[ap]m)?)(?![\p{L}\d./:])`, 'giu')
const HALF = /(?<![\p{N}./])1\/2(?![\p{N}./])/gu
// "please", and "both" with nothing but a day behind it.
const ASIDE = new RegExp(String.raw`${L}(?:בבקשה|please|(?:both|שניהם)(?=\s*(?:\u0001|$)))${E}`, 'giu')
// "each day" behind an amount whose days are named.
const RATE = new RegExp(String.raw`^\s+(?:(?:an?|per|each|every)\s+day|daily|[לב]יום|ב?כל\s+יום)(?!\p{L})(?!\s+${WEEKDAY})`, 'iu')
// "half of the tests", "חצי שעה"
const NO_PART = String.raw`(?!\s*(?:שע|דק|an?\s+hour|hour|hr|h${E}|min)|\s+(?:of(?!\p{L})|מתוך(?!\p{L})|מה\p{L}))`
// What is held for half a day is work, though it is no everyday word of it. A number is nobody.
const NO_NAME = /^(?:[ובהל]?(?:סדנ[התא]\p{L}*|גיבוש|השתלמות|סמינר\p{L}*|וובינר\p{L}*|סיור|ביקור|אירוע\p{L}*)|webinar|seminar|offsite|event|conference|course|class|one|two|three|four|five|six|seven|eight|nine|ten|אחת|שתי|שלוש|ארבע|חמש|שש|שבע|שמונה|תשע|עשר|than|through)$/iu
const SIZE = new RegExp(String.raw`${L}(?:חצי|רבע|שליש|half|quarter|third|rest)\s+\p{L}`, 'iu')
const AND_FIRST = /^ו[-־]?(?=\p{L}{3})/u
const BETWEEN = new RegExp(String.raw`${L}(?:[ול]?בין|between|among|[בלמו]|לקוח|הלקוח|customer|client|both|שניהם|split|divided?)${E}`, 'giu')
const EDGES = /^[\s,;:)–—-]+|[\s,;:(–—-]+$/gu
const STRONG = /\s*[,;\n]\s*|\.\s+|\s+[+&–—-]\s+/gu, WEAK = /\s+(?:and\s+|ו[-־]?(?=[\p{L}\u0000]))/giu

// "ואחר כך" and "and then" part two reports like a comma.
const LATER = String.raw`ו?(?:אחר\s+כך|אחרי\s+זה|לאחר\s+מכן|משם)|ואז|(?:and\s+)?(?:then|after(?:wards|\s+that))`, THEN = new RegExp(`${L}(?:${LATER}|וגם|(?:and\\s+)?(?:also|plus))${E}`, 'giu')
/** The words of the work: those of a request, an "and" and all signs are none. */
const work = (words: string) => words.replace(/(?<!\p{L})ו[-־]?(?=\p{L}{2})/gu, ' ').replace(ASKED, ' ').replace(BETWEEN, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const sized = (a: Amount) => !!(a.part || a.minutes), inOrder = (a: Span, b: Span) => a.at - b.at
const blank = (text: string, { at, end }: Span, by = ' ') => text.slice(0, at) + by.repeat(end - at) + text.slice(end)
/** Without the words at its end that are no work: "design for" → "design". */
const bare = (text: string) => { for (let lead: RegExpExecArray | null; (lead = /(?:^|\s+)[\p{L}\p{N}'’]+[-־]?\s*$/u.exec(text)) && !work(lead[0]);) text = text.slice(0, lead.index); return text }

type Found = { all: Amount[]; days: Span[]; said: string }
/** The shares, lengths and hours of a text, in the order they stand. said = the text without them, its days and its quotes. named = customers like "Half Moon". */
function amounts(body: string, today: string, named: RegExp[]): Found {
  let text = hide(body, spans(body, QUOTED))
  const kept = named.flatMap(name => spans(body, name))
  const all: Amount[] = []
  const take = (what: RegExp, read: (m: RegExpMatchArray) => Partial<Amount> | null) => {
    for (const m of [...text.matchAll(what)]) {
      const got = read(m), said = m[0].trim(), at = m.index! + m[0].indexOf(said), span = { at, end: at + said.length }, front = text.slice(0, at), within = WITHIN.test(front) || EXCEPT.test(front)
      if (!said || !got || kept.some(k => k.at < span.end && span.at < k.end)) continue
      all.push({ ...got, ...span, said, within, of: !!m.groups?.of || within || OWN_LENGTH.test(front) })
      text = blank(text, span, '\u0001')
    }
  }
  const part = (bare: boolean) => PARTS.forEach(([size, words]) => take(new RegExp(String.raw`${L}${LEAD}(?:${words})${bare ? NO_PART : OF_DAY}${E}(?:\s+(?:בלבד|only)${E})?`, 'giu'), () => ({ part: size, bare })))
  const length = ([said]: string[]) => {
    const t = parseSmartTime(writeHours(said.replace(/(?<![a-z])an?(?=\s+hour(?!\s+and))/iu, '1')), today)
    return t.from && t.to ? { hours: [t.from, t.to] as [string, string] } : t.durationMinutes ? { minutes: t.durationMinutes } : null
  }
  // "שעה וחצי ביום שלישי" is no half of that day, "4.5 שעות" no day in May.
  take(LENGTHS, m => (/ו(?:חצי|רבע)$/.test(m[0]) && !/\d[./]\d+\s+שעה/.test(m[0]) && !NEXT_DAY.test(text.slice(m.index! + m[0].length)) ? length(m) : null))
  take(DECIMAL, length)
  take(PAIR, ({ groups: { one = 50, two = 50 } = {} }) => (Number(one) + Number(two) === 100 ? { part: Number(one) / 100, pair: true } : null))
  take(HALVES, m => ({ part: 1 / 2, late: !!(m.groups?.second || m.groups?.last), bare: !/יום|day/i.test(m[0]) }))
  part(false)
  // "1/2 Orchid 1/2 Acme" is not twice the first of February.
  if (text.match(HALF)?.length === 2 && text.search(HOURS) < 0) take(HALF, () => ({ part: 1 / 2, bare: true }))
  // "שני שליש" is no Monday.
  take(new RegExp(String.raw`${L}${LEAD}שני\s+שליש(?:ים)?${E}`, 'giu'), () => ({ part: 2 / 3, bare: true }))
  take(EACH, () => ({ each: true }))
  take(EQUAL, () => ({ equal: true }))
  take(SPLIT, () => ({ equal: true }))
  take(LEFT, () => ({ rest: true }))
  // "אורנים אתמול, היום Acme": two days, and the comma between them can part two reports.
  const day = ({ at, end }: Span) => spans(text.slice(at, end), DAYS).some(d => !d.at && d.end === end - at), days = spans(text, DAYS).flatMap(d => {
    const each = [...text.slice(d.at, d.end).matchAll(/[^\s,][^,]*/g)].map(m => ({ at: d.at + m.index!, end: d.at + m.index! + m[0].trimEnd().length }))
    return each.length > 1 && each.every(day) ? each : [{ ...d, at: d.at - (ALL_OF.exec(text.slice(0, d.at))?.[0].length ?? 0) }]
  })
  text = hide(text, days)
  take(LENGTHS, length)
  part(true)
  // "4 hours each day from Dec 13 to Dec 17": the days are named.
  if (days.length) for (const a of all) { const tail = sized(a) && RATE.exec(text.slice(a.end)); if (tail) { a.end += tail[0].length; a.said = body.slice(a.at, a.end); text = blank(text, a, '\u0001') } }
  take(WHEN, m => ({ when: true, part: 1 / 2, late: !!m.groups?.late }))
  // "גלים עד הצהריים ואז אורנים", "גלים עד 13:00 והשאר אורנים"
  const later = new RegExp(`${L}(?:${LATER})${E}`, 'giu')
  if (all.length === 1 && all[0].when && !all[0].late && text.match(later)?.length === 1) take(later, () => ({ when: true, then: true, part: 1 / 2, late: true }))
  if (all.some(a => a.rest)) take(UNTIL, m => length(['9:00-' + m.groups!.end]))
  take(ASIDE, () => ({ aside: true }))
  // "חצי חצי" and "70/30" are two of them.
  return { all: all.sort((a, b) => a.at - b.at).flatMap(a => (a.pair ? [{ ...a, end: a.at + 1 }, { ...a, at: a.at + 1, part: 1 - a.part! }] : [a])), days, said: text.replace(/\u0001/g, '\u0000').replace(THEN, words => ';'.padEnd(words.length)) }
}

/** Who is named between two amounts. A name that nobody here knows counts where a name goes. */
function namesIn(text: string, at: number, gap: number, today: string, routes: Route[]): Name[] {
  const words = typedWords(text), out: Name[] = [], used = new Set<number>(), raw = (i: number, k = i) => text.slice(words[i].at, words[k].end)
  const put = (from: number, to: number, known: boolean, starts: boolean, who?: string) => { out.push({ at: at + words[from].at, end: at + words[to].end + (/^['׳’](?!\p{L})/u.test(text.slice(words[to].end)) ? 1 : 0), gap, known, who, starts }); for (let i = from; i <= to; i++) used.add(i) }
  const look = (from: number, to: number) => {
    const part = words.slice(from, to), list = index(part)
    for (const m of namedCustomers(list, routes, part.length).spots) if (m.level > 0 && !led(m, list) && m.at.every(i => !used.has(from + i))) put(from + m.at[0], from + m.at[m.at.length - 1], true, true, m.who)
  }
  // Behind a comma or an "and" another name can begin. Part of a name is one only as long as no whole one stands beside it.
  const parts = (i: number) => words[i].cut || words[i].and || (i > 0 && (/^ו./u.test(raw(i)) || /^(?:and|וגם|ו|או|or)$/iu.test(raw(i - 1))))
  look(0, words.length)
  for (let i = 0, z = 1; i < words.length; i = z++) { while (z < words.length && !parts(z)) z++; look(i, z) }
  const odd = (i: number) => !!words[i] && !used.has(i) && !!work(raw(i)) && !workWord(raw(i)) && !NO_NAME.test(raw(i))
  for (let i = 0; i < words.length; i++) {
    if (!odd(i)) continue
    let z = i, first = i
    while (odd(z + 1) && !parts(z + 1)) z++
    while (first > 0 && !parts(first) && !used.has(first - 1) && !work(raw(first - 1))) first--
    const starts = !first || parts(first), beside = (!parts(i) && used.has(i - 1)) || (used.has(z + 1) && !parts(z + 1)), some = words.slice(i, z + 1).some(word => unknownWord(word, routes))
    const task = !some && !beside ? suggestDraft(raw(i, z), today, routes) : null
    if (task?.match || task?.customerName) put(i, z, true, true)
    // "הקמת מחסן גלים 4 שעות": behind words of the work it is the last one.
    else if (some && z - i < 3 && !/^(?:עם|with)$/iu.test(i ? raw(i - 1) : '')) put(starts ? i : z, z, false, starts)
    i = z
  }
  return out.sort((a, b) => a.at - b.at)
}

/** The first name goes with the first amount, and so on. When there are more or fewer names: a known one is never left over for an unknown one. */
function align(all: Amount[], names: Name[], sides: [number, number][], front: boolean, near: (i: number, name: Name) => boolean) {
  type Best = [score: number, picks: (Name | undefined)[]]
  const seen = new Map<number, Best>()
  const best = (i: number, j: number): Best => {
    if (i === all.length) return [names.slice(j).filter(name => name.known).length * -6, []]
    const key = i * 1000 + j, old = seen.get(key)
    if (old) return old
    const [none, rest] = best(i + 1, j)
    let top: Best = [none - 4, [undefined, ...rest]], lost = 0
    for (let k = j; k < names.length; k++) {
      const name = names[k], side = sides[i].indexOf(name.gap), beside = side >= 0 && near(i, name)
      if (side >= 0 && (name.starts || beside)) {
        const [more, picks] = best(i + 1, k + 1), score = more - lost + (name.known ? 10 : name.starts ? 5 : 3) + (beside ? 2 : 0) + (name.gap === i || name.gap === i + 1 ? 1 : 0) + (side === (front ? 0 : 1) ? 3 : 0)
        if (score > top[0]) top = [score, [name, ...picks]]
      }
      if (name.known) lost += 6
    }
    seen.set(key, top)
    return top
  }
  return best(0, 0)[1]
}

/** aside = words that are no text: the half of the day that a share stands in, and "the rest" once its length is typed. */
type Block = { parts: Part[]; aside: Amount[]; days: Span[]; said: string }
/** names = whose the amounts are cannot be said. ask = the one amount that several of them have. sure = they are certainly names. */
type Unclear = { names: string[]; ask?: string; sure?: boolean }
function readBlock(body: string, found: Found, today: string, routes: Route[], halves: boolean): Block | Unclear | null {
  const { days } = found, marks = found.all.filter(a => a.each || a.equal), when = found.all.filter(a => a.when), aside = found.all.filter(a => a.aside || a.each || a.equal)
  let said = found.said, all = found.all.filter(a => (sized(a) || a.hours || a.rest) && (halves || !a.when))
  const gapOf = (a: Span, b: Span) => (a.at < b.at ? said.slice(a.end, b.at) : said.slice(b.end, a.at)), tied = (a: Span, b: Span) => { const gap = gapOf(a, b); return !work(gap) && !/[\u0000,;\n]/.test(gap) }
  // Its words are words of the text again.
  const drop = (gone: Amount[]) => { gone.forEach(a => { said = said.slice(0, a.at) + body.slice(a.at, a.end) + said.slice(a.end) }); all = all.filter(a => !gone.includes(a)) }
  const equal = marks.find(a => a.equal)
  if (equal && !all.some(a => sized(a) || a.hours)) all = [...all, { ...equal, part: 1 }].sort(inOrder)
  while (all.length) {
    const gaps = Array.from({ length: all.length + 1 }, (_, i) => [i ? all[i - 1].end : 0, all[i]?.at ?? body.length] as const), empty = gaps.map(([a, b]) => !work(said.slice(a, b)))
    const names = gaps.flatMap(([a, b], gap) => namesIn(said.slice(a, b), a, gap, today, routes))
      // Right behind an amount and before a comma it describes that report.
      .filter(n => n.known || !n.gap || !all[n.gap] || empty[0] || /[,;\n]/.test(said.slice(all[n.gap - 1].end, n.at)) || !/[,;\n]/.test(said.slice(n.end, all[n.gap].at)))
    const sides = all.map((_, i): [number, number] => { let l = i, r = i + 1; while (l > 0 && empty[l]) l--; while (r < all.length && empty[r]) r++; return [l, r] })
    const near = (i: number, name: Name) => !work(gapOf(all[i], name))
    // "גלים ואורנים", "Acme, Orchid and Nova", "בין גלים לאורנים": names with nothing but a sign or an "and" between them.
    const joined = (a: Name, b: Name) => body.slice(a.end, b.at).trim() || (/^ו./u.test(body.slice(b.at, b.end)) ? 'ו' : /(?<!\p{L})(?:בין|between|among)(?!\p{L})/iu.test(body.slice(0, a.at)) ? 'ל' : '')
    // "גלים חצי יום שקופיות ואורנים שעתיים": what stands right behind an amount that has its name is a description.
    const about = (n: Name) => !n.known && n.gap > 0 && !empty[0] && !/[,;\n]/.test(said.slice(all[n.gap - 1].end, n.at))
    const next = (a?: Name, b?: Name) => !!a && !!b && a.gap === b.gap && a.starts && b.starts && !about(a) && !about(b) && (/^(?:,\s*)?(?:[,&+/ול]|and|וגם)$/iu.test(joined(a, b)) || (a.known && b.known && !joined(a, b)))
    const list = (name: Name) => { let i = names.indexOf(name), z = i; while (next(names[i - 1], names[i])) i--; while (next(names[z], names[z + 1])) z++; return names.slice(i, z + 1) }
    const unclear = (whose: Name[], ask?: string): Unclear => ({ ask, names: whose.map(({ at, end }) => body.slice(at, end).replace(at ? AND_FIRST : /^$/, '')), sure: whose.every(n => n.known) || whose.some(n => n.known) && whose.slice(1).some((n, i) => !/^,$/.test(joined(whose[i], n))) })
    if (marks.length) {
      const mark = marks.shift()!, whose = (i: number) => sides[i].map((gap, side) => (side ? names.find(n => n.gap === gap) : names.filter(n => n.gap === gap).pop())).flatMap(n => (n && near(i, n) ? [list(n)] : [])).sort((a, b) => b.length - a.length)[0] ?? []
      // "גלים חצי יום, חצי יום בין אורנים לדפנה שווה בשווה": the second half is the divided one.
      const far = (i: number) => (work(gapOf(all[i], mark)) ? 2 : 0) + ([i, i + 1].includes(whose(i)[0].gap) ? 0 : 1)
      const [i] = all.map((_, i) => i).filter(i => sized(all[i]) && !all[i].pair && !all[i].each && whose(i).length > 1).sort((a, b) => far(a) - far(b))
      if (i !== undefined) {
        const one = all[i], n = whose(i).length, by = mark.equal ? n : 1
        all = all.flatMap(a => (a === one ? Array.from({ length: n }, () => ({ ...a, each: true, part: a.part && a.part / by, minutes: a.minutes && a.minutes / by })) : [a]))
      } else if (mark.equal && all.some(a => a.equal && !a.each)) return names.filter(n => n.known).length > 1 ? unclear(names) : null
      continue
    }
    // "חצי" is a share only beside another one: "חצי גלים חצי אורנים", but "half of the tests" and "quarter review".
    const parts = all.filter(a => a.part)
    if (parts.length && parts.every(a => a.bare && !a.each) && (parts.length < 2 || parts.every(a => a.part === 1 / 4))) { drop(parts); continue }
    // "גלים חצי יום והשאר אורנים 2 שעות": the answer to how long the rest is.
    // "Acme half a day 9-13", "Acme 4 hours, 9-13": the length and the hours of one report. The hours count.
    const clock = (a?: Amount) => (a?.hours ? a.hours.map(t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))).reduce((from, to) => to - from) : 0)
    const by = (a: Span, b: Span, signs = '') => new RegExp(`^[\\s()${signs}]*$`, 'u').test(gapOf(a, b))
    const twice = all.find((a, i) => sized(a) && !a.each && !a.of && !a.within && [i - 1, i + 1].some(k => {
      const who = names.filter(n => n.known && n.gap === Math.max(i, k))
      return clock(all[k]) && (who.length ? who.length === 1 && names.length < all.length && by(a, who[0]) && by(all[k], who[0])
        : by(a, all[k], ':–—-') || (k > i && by(a, all[k], ',:–—-') && /^\s*(?:$|[,;\n)])/.test(said.slice(all[k].end))) || (a.minutes === clock(all[k]) && !/[,;\n]/.test(gapOf(a, all[k]))))
    }))
    if (twice) { all = all.filter(a => a !== twice); aside.push(twice); continue }
    const told = all.find((a, i) => a.rest && all[i + 1]?.minutes && !said.slice(a.end, all[i + 1].at).includes(',') && names.filter(n => n.gap === i + 1).length === 1 && !names.some(n => n.gap === i + 2))
    if (told) { all = all.filter(a => a !== told); aside.push(told); continue }
    const picks = align(all, names, sides, !empty[0], near), own = all.some(a => a.hours)
    // "Orchid 9-17 including 2 hours of Acme" is no report more.
    if (all.some((a, i) => a.within && picks[i]?.known)) return null
    // "גלים 9-17 סדנה של חצי יום": beside hours it is what the work is called, and so is "including an hour of training". A name nobody knows
    // counts when it does not stand right behind the hours, and no name at all when the day is another one.
    const text = all.filter((a, i) => {
      const name = picks[i], last = all[i - 1], gap = said.slice(last?.end ?? 0, name?.at ?? a.at)
      if (!sized(a) || name?.known || !own) return !name?.known && sized(a) && a.of
      return a.of || (name?.starts && near(i, name) ? !!last?.hours && !/[,;\n\u0000]|\sand\s/iu.test(gap) && !AND_FIRST.test(body.slice(name.at)) : !gap.includes('\u0000') && (!!a.part || !!last?.hours))
    })
    // "and the rest tomorrow" is nobody's.
    const none = all.filter((a, i) => a.rest && !picks[i] && !work(said.slice(a.end, all[i + 1]?.at)))
    if (text.length + none.length && text.length + none.length < all.length) { drop([...text, ...none]); continue }
    // "Orchid in the morning and then home"
    if (halves && picks.filter(name => name && (name.known || !all.some(a => a.then))).length < 2) return null
    // "גלים חצי יום בבוקר, אורנים אחה״צ": a half of its own for the one who has nothing else.
    const free = when.filter(w => !all.includes(w) && !all.some(a => tied(a, w))), spare = free.find(w => names.some(n => n.starts && !picks.includes(n) && tied(w, n)))
    if (spare) { all = [...all, spare].sort(inOrder); continue }
    for (const [i, name] of picks.entries()) {
      const whose = name ? list(name) : [], taken = whose.filter(n => picks.includes(n)).length
      if (all[i].pair && !name) return unclear(names)
      if (whose.length > taken && !all[i].hours) return unclear(whose, taken === 1 && !all[i].pair ? all[i].said : undefined)
    }
    // "Orchid half a day, Acme": what Acme gets is not said.
    const left = names.filter(n => n.who && !picks.some(p => p === n || p?.who === n.who) && !work(/[^,;\n\u0000]*$/.exec(said.slice(0, n.at))![0]))
    if (left.length) return unclear([...left, ...picks.filter(name => !!name)])
    aside.push(...when.filter(w => !all.includes(w)))
    return { parts: all.map((amount, i) => ({ amount, name: picks[i] })), aside, days, said: aside.reduce((text, w) => blank(text, w), said) }
  }
  return null
}

/** The reports of a text, each with hours of its own. between = what stood between two of them, share = one of them is no plain length. */
function writeBlock(body: string, { parts, aside, days, said }: Block, shares: Share[]): { text: string; between: string[]; share: boolean } | null {
  // Reports whose names or amounts stand together, "גלים ואורנים חצי חצי", are written one after the other.
  const groups: (Span & { parts: Part[] })[] = [], clean = aside.reduce((text, w) => blank(text, w), body), dayless = days.reduce((text, d) => blank(text, d), clean)
  for (const part of parts) {
    const at = Math.min(part.amount.at, part.name?.at ?? Infinity), end = Math.max(part.amount.end, part.name?.end ?? 0), last = groups[groups.length - 1]
    if (last && at < last.end) { last.parts.push(part); last.end = Math.max(last.end, end) } else groups.push({ at, end, parts: [part] })
  }
  const ahead = days.some(d => d.end <= groups[0].at), behind = !!work(said.slice(0, groups[0].at)), silent = !work(said.slice(groups[groups.length - 1].end))
  const cuts = groups.slice(1).map((next, i): [number, number] => {
    const from = groups[i].end, gap = said.slice(from, next.at), own = next.parts[0], tie = (m: RegExpMatchArray): [number, number] => [from + m.index!, from + m.index! + m[0].length]
    const strong = [...gap.matchAll(STRONG)], last = strong[strong.length - 1], weak = [...gap.matchAll(WEAK)], any = last ?? weak[weak.length - 1]
    if (behind && strong.length) return tie(strong[0])
    const alone = strong.filter(m => !work(gap.slice(m.index! + m[0].length))), named = own.name && own.name.at < own.amount.at
    // "Orchid 2 hours and design for Acme half a day"
    if (!last && named && weak[0]?.index === 0) return tie(weak[0])
    if (alone.length || (last && named)) return tie((ahead ? alone[0] : alone[alone.length - 1]) ?? last)
    // An amount without a name goes on with the customer before it: its words stand behind it, or else behind the last comma or "and".
    if (!own.name && any && work(gap.slice(any.index! + any[0].length)) && !work(said.slice(next.end, groups[i + 2]?.at ?? said.length))) return tie(any)
    // "גלים חצי יום הדרכה חצי יום": the last one has nothing behind it, so the words stand in front.
    let at = behind || (!own.name && silent) ? from : from + bare(said.slice(from, next.at)).length
    // "אתמול גלים 4 שעות היום אורנים 5 שעות": when the first day stands ahead of its report, so do the others.
    const day = ahead && days.find(d => d.at >= from && d.end <= at && !work(said.slice(d.end, at)))
    if (day) at = day.at
    const sign = /\s*[,;\n+&–—-]\s*$/u.exec(said.slice(from, at))
    return [sign ? from + sign.index : at, at]
  })
  let share = false
  const hours = (amount: Amount, late?: boolean) => {
    const m = String(shares.length + 1).padStart(2, '0'), { said, part, minutes, hours, rest } = amount
    share ||= !!(part || rest || amount.each)
    shares.push({ from: `08:${m}`, to: `18:${m}`, said, part, minutes, hours, rest, late: amount.late || late })
    return `08:${m}-18:${m}`
  }
  const start = (i: number) => (i ? cuts[i - 1][1] : 0), stop = (i: number) => cuts[i]?.[0] ?? body.length
  // "ב-13, 14 ו-15 לחודש" keeps its comma.
  const daysIn = (a: number, b: number) => days.filter(d => d.at >= a && d.end <= b).map((d, i, all) => { const gap = all[i + 1] ? body.slice(d.end, all[i + 1].at) : ''; return body.slice(d.at, d.end) + (work(gap) ? ' ' : gap) }).join('')
  // What is no word of the work is left out: "can you log", "for", a sign.
  const words = (a: number, b: number) => (a < b && work(dayless.slice(a, b)) ? dayless.slice(a, b).replace(EDGES, '') : ''), plain = (a: number, b: number) => (words(a, b) ? clean.slice(a, b).replace(EDGES, '') : daysIn(a, b))
  // "גלים חצי יום אורנים חצי יום אתמול, Acme כל היום שלשום": a day that stands behind its reports is the day of all before it.
  const dated = groups.map((_, i) => daysIn(start(i), stop(i))), late = !ahead && dated.filter(Boolean).length > 1
  const texts = groups.map((group, i): { text: string; apart?: boolean } => {
    const from = start(i), to = stop(i), { amount, name } = group.parts[0]
    const called = (n: Name, first: boolean) => body.slice(n.at, n.end).replace(first || n.known ? /^$/ : AND_FIRST, '')
    if (group.parts.length > 1) {
      const holes = group.parts.flatMap(p => [p.amount, ...(p.name ? [p.name] : [])]).sort(inOrder), about = [words(from, group.at), ...holes.map((h, k) => words(h.end, holes[k + 1]?.at ?? to))].filter(Boolean).join(' ')
      return { text: `${daysIn(from, group.at)} ${group.parts.map((p, k) => `${p.name ? called(p.name, !k) : ''} ${hours(p.amount)}${about && (p.name?.known ? ' ' : ', ') + about}`).join(', ')} ${daysIn(group.at, to)}` }
    }
    // Half a day of absence stays what it is, on a line of its own.
    if (!name?.known && (leaveRequest(work(said.slice(from, to))) || body.slice(from, to).search(LEAVE) >= 0)) {
      shares.push({ from: '-', to: '-', said: amount.said, part: amount.part, minutes: amount.minutes, away: true })
      return { text: `${daysIn(from, to)} ${dayless.slice(from, to).replace(i ? /^\s*(?:and\s+|ו(?=\p{L}{3}))/iu : /^$/, '')}`, apart: true }
    }
    const time = hours(amount, aside.find(w => w.at >= from && w.end <= to)?.late), first = !!name && name.at < amount.at, after = plain(amount.end, to)
    // "ופיתוח באורנים", "and design for Orchid": the "and" is no word of the second report. It stays when it can be a part of the word.
    const front = plain(from, first ? name.at : amount.at).replace(i ? /^(?:and(?!\p{L})\s*|ו(?=(\p{L}{2,})))/iu : /^$/, (and, word?: string) => (word && work(word) && !workWord(word) ? and : ''))
    // Work without a name goes on with the customer before it when the hours come first.
    if (!name) return { text: groups.slice(0, i).some(g => g.parts.some(p => p.name)) ? `${time} ${front} ${after}` : `${front} ${time} ${after}` }
    const who = called(name, !i), gap = first ? plain(name.end, amount.at) : plain(amount.end, name.at), rest = first ? after : plain(name.end, to)
    // A comma keeps the description apart from a name that is still to be learned.
    if (!name.known) { const about = [first ? words(name.end, amount.at) : '', words(first ? amount.end : name.end, to)].filter(Boolean).join(' '); return { text: `${front} ${first ? '' : gap} ${who} ${time} ${daysIn(name.end, to)}${about && ', ' + about}` } }
    // Right behind the name the hours are found without doubt. "…, design and testing for Orchid half a day": the "and" would part it once more.
    if (first) {
      // The days that stand right beside the hours stay there.
      const beside = days.filter(d => d.at >= name.end && d.end <= to && !work(d.end <= amount.at ? dayless.slice(d.end, amount.at) : dayless.slice(amount.end, d.at)))
      const l = beside.find(d => d.end <= amount.at)?.at ?? amount.at, r = beside.reverse().find(d => d.at >= amount.end)?.end ?? amount.end
      return { text: `${i && /\sand\s/i.test(front) ? '' : front} ${who} ${time} ${daysIn(l, amount.at)} ${daysIn(amount.end, r)} ${i && /\sand\s/i.test(front) ? bare(front) : ''} ${plain(name.end, l)} ${plain(r, to)}` }
    }
    return { text: words(amount.end, name.at) ? `${front} ${time} ${gap} ${who} ${rest}` : `${front} ${who} ${time} ${gap} ${rest}` }
  })
  if (texts.every(t => t.apart)) return null
  return { text: texts.map(({ text, apart }, i) => (i ? (apart || texts[i - 1].apart || /\n/.test(body.slice(...cuts[i - 1])) ? '\n' : ', ') : '') + (late && !dated[i] ? `${text} ${dated.slice(i).find(Boolean) ?? ''}` : text).replace(/\s+/g, ' ').replace(/ ,/g, ',').replace(/^[\s,;]+|[\s,;?]+$/g, '')).join(''), between: cuts.map(([from, to]) => body.slice(from, to) + (/^\s*(?:ו|and(?!\p{L}))/iu.exec(body.slice(to))?.[0] ?? '')), share }
}

/** Hours in words become numbers, days stay as they are: "1-3 לחודש". */
const inNumbers = (text: string) => { let at = 0; return [...spans(text, DAYS), { at: text.length, end: text.length }].map(d => { const said = writeHours(text.slice(at, d.at)) + text.slice(d.at, d.end); at = d.end; return said }).join('') }

/** null = nothing of the kind is in the text, and it is read as before. */
export function readShares(typed: string, today: string, routes: Route[]): Shared | null {
  // A final letter ends a word: "חצי יוםאורנים".
  const text = inNumbers(unnumbered(plainText(typed)).replace(/(?<=[א-ת][ךםןףץ])(?=[א-ת])/g, ' ').replace(/(?<!\p{L})הבוקר(?!\p{L})/gu, 'היום בבוקר').replace(/(?<![a-z])this\s+(morning|afternoon)(?![a-z])/giu, 'today in the $1'))
  if (/(?<!\p{L})חצי\s+יום\s+ראשון(?!\p{L})[^\n]*(?<!\p{L})ו?חצי\s+יום\s+שני(?!\p{L})/u.test(text)) return { error: '"חצי יום ראשון" can mean two things. Write "חצי ראשון" and "חצי שני" for one day, or "ביום ראשון" and "ביום שני".' }
  // A note goes to the end of its line, so what follows is read by itself.
  const blocks: { body: string; note: string }[] = [{ body: '', note: '' }]
  for (const line of text.split('\n')) {
    const { body } = cutNote(line), last = blocks[blocks.length - 1]
    last.body += (last.body && body ? '\n' : '') + body
    if (body.length < line.length) { last.note = line.slice(body.length); blocks.push({ body: '', note: '' }) }
  }
  // "חצי חינם" is a customer.
  const named = [...new Set(routes.flatMap(r => [r.customerName, r.alias, ...(r.learnedAliases ?? [])]))].flatMap(name => (SIZE.test(name) ? [new RegExp(name.trim().split(/\s+/).slice(0, 2).map(word => word.replace(/[^\p{L}\p{N}]/gu, '.')).join('\\s+'), 'giu')] : []))
  const found = blocks.map(b => amounts(b.body, today, named)), all = found.flatMap(f => f.all), has = (is: (a: Amount) => unknown) => all.some(is), clocks = all.filter(a => a.hours).length
  const halves = !has(a => !a.when && (sized(a) || a.hours || a.rest)) && has(a => a.late) && has(a => a.when && !a.late), some = halves || has(a => !a.when && (a.part || a.each || a.equal))
  // The written hours are minutes of one hour.
  if (all.length > 59) return null
  const rest = all.findIndex(a => a.rest), told = rest >= 0 && all.slice(rest).some(a => a.minutes), mixed = !some && !told && rest >= 0 && clocks > 0 && has(a => a.minutes)
  // "גלים והשאר אורנים": how long the first one took is not said.
  const alone = rest >= 0 && all.every(a => a.when || a.rest)
  // "9-12, 13-15 and the rest" is asked about.
  if (!some && !alone && (rest < 0 || !clocks ? !has(a => a.minutes) : clocks > 1)) return null
  // "change Orchid to half a day" is no new report.
  if (blocks.some(({ body }) => body.trim() && ([OTHER, TAKEN_BACK, REMOVE, WHOLE].some(what => what.test(body.trim())) || takesBreak(body, today) || detectReportIntent(body, today).kind !== 'create'))) return null
  if (alone) {
    const named = blocks.flatMap(({ body }) => namesIn(body, 0, 0, today, routes).filter(n => n.known).map(n => ({ who: n.who, said: body.slice(n.at, n.end).replace(AND_FIRST, '') }))), other = named.find(n => n.who !== named[0].who)
    return other ? { error: `Write how long each one took, for example "${/[א-ת]/.test(all[rest].said) ? `${named[0].said} 3 שעות והשאר ${other.said}` : `${named[0].said} 3 hours and the rest ${other.said}`}".` } : null
  }
  const out: Share[] = [], lines: string[] = [], hebrew = /[א-ת]/.test(text) && !has(a => /[a-z]/i.test(a.said))
  let share = false, lengths = false
  for (const [i, { body, note }] of blocks.entries()) {
    const got = readBlock(body, found[i], today, routes, halves)
    if (got && 'names' in got) {
      if (got.ask && (some || (got.sure && all.length === 1))) return { question: `Is "${got.ask}" for each of them, or divided between them?`, choices: [{ label: 'Each', answer: hebrew ? 'לכל אחד' : 'each' }, { label: 'Divided', answer: hebrew ? 'שווה בשווה' : 'equally' }] }
      return some ? { error: `Write the share beside each customer, for example "${(got.names.length > 1 ? got.names : hebrew ? ['לקוח א', 'לקוח ב'] : ['Acme', 'Globex']).slice(0, 2).map(name => `${name} ${hebrew ? 'חצי יום' : 'half a day'}`).join(', ')}".` } : null
    }
    if (got && POINT.test(got.said.replace(/\u0000/g, ' '))) return null
    const known = !!got && got.parts.every(({ name }) => name?.known)
    // "9-17 Acme, 2 hours support, the rest reports" are parts of these hours.
    if (got && mixed && !known) return null
    const written = got && writeBlock(body, got, out)
    share ||= !!written?.share || (told && !!written)
    // Lengths with only a comma between them are found by everything else as well.
    lengths ||= !!written && !NO_WORK.test(body) && got!.parts.every(({ amount, name }) => name && (name.known || amount.hours || !clocks)) && written.between.some(sign => !sign.trim() || (known && (clocks || /[^\s,;]/.test(sign))))
    lines.push((written?.text ?? body) + note)
  }
  return (share || lengths) && out.length && out.length < 60 ? { text: lines.filter(line => line.trim()).join('\n'), shares: out } : null
}

/** The rows as they were typed: every share in minutes of its day, with no start of its own. day = what HRS expects on that day and what it has.
 *  full = nothing is left of a day. null = a share got lost on the way. */
export function takeShares(rows: PlanRow[], shares: Share[], day: (date: string) => { target: number; logged: number }): PlanRow[] | 'full' | null {
  const at = rows.map(row => shares.findIndex(s => s.from === row.from && s.to === row.to)), minutes: number[] = []
  if (shares.some((share, i) => !share.away && !at.includes(i))) return null
  const long = ([from, to]: [string, string]) => [from, to].map(t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))).reduce((a, b) => b - a)
  for (const date of new Set(rows.map(row => row.date))) {
    const own = rows.flatMap((row, i) => (row.date === date ? [i] : [])), { target, logged } = day(date)
    // Thirds of a day of 8:20 are whole minutes, and together the whole day.
    let sum = 0, given = 0
    for (const i of own) {
      const { part, hours, minutes: typed } = shares[at[i]] ?? {}, { from, to, durationMinutes } = rows[i]
      sum += part ? part * target : typed ?? (hours ? long(hours) : at[i] < 0 ? (from && to ? long([from, to]) : durationMinutes ?? 0) : 0)
      minutes[i] = Math.round(sum) - given
      given += minutes[i]
    }
    // Half a day of absence has no hours yet, but the rest of the day is without it.
    const away = own.some(i => at[i] < 0 && !minutes[i]) ? shares.reduce((sum, share) => sum + (share.away ? Math.round((share.part ?? 0) * target) || (share.minutes ?? 0) : 0), 0) : 0
    for (const i of own) if (shares[at[i]]?.rest) { minutes[i] = target - logged - given - away; if (minutes[i] <= 0) return 'full' }
  }
  return rows.map((row, i) => {
    const share = shares[at[i]], m = minutes[i]
    // The second half of a day of nine hours begins at half past one, an afternoon of two hours at one.
    return !share ? row : share.hours ? { ...row, from: share.hours[0], to: share.hours[1], durationMinutes: m } : { ...row, from: '', to: '', durationMinutes: m, turn: share.late ? Math.max(0, Math.min(Math.max(240, m), 540 - m)) : 0 }
  })
}
