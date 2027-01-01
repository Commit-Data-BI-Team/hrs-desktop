import { isTied, leans, neat, wordsIn } from './neatName'
import { wrongIn } from './onlyWrong'
import { isBare, isNoun, sayingOf, type Line, type Open } from './placing'
import type { Subject, Term } from './subject'
import { isHebrew, isTrouble, type Kind } from './workWords'

// What a thread is called: the telling part of its comments, in the words of the person. Nothing is made up.

const TELLS: Record<Kind, number> = { matter: 3, thing: 1, part: .7, person: .5, weak: .2 }, MOST = 60
/** "monthly", "חודשי": they belong to the name of what they stand beside. */
const BEHIND = /^\s+ה?(?:חדש|חודשי|שבועי|יומי|רבעוני|שנתי|ראשי|פנימי|חיצוני)(?:[הת]|ים|ות)?(?![\p{L}\p{M}])/u, AHEAD = /(?<![\p{L}\p{M}])(?:monthly|weekly|daily|quarterly|annual|yearly|main|internal|external|open|pending|missing|waiting)\s+$/iu
const GOES = /^(?:המשך|המשכתי|continued?|continuing|cont\.?|follow[- ]?up)[\s:,–—-]+(?=\S)/iu, LINK = /https?:\/\/[^\s)\]}>"]+/gu, LINK_OR_TAG = new RegExp(`${LINK.source}|(?<!\\S)#(?!\\d)\\S+`, 'gu')

/** Links and tags are no words of a name, and neither is a bracket that has nothing else. */
const gone = (part: string) => '\0'.repeat(part.length), linkless = (text: string, marks = LINK_OR_TAG) => (/:\/\/|#/.test(text) ? text.replace(marks, gone).replace(/[([{][^()[\]{}]*\0[\s\0]*[)\]}]/g, gone) : text)
/** The end of a clause is a better end than the 60th letter: "that were sent twice because the label". */
const CLAUSE = /(?<![\p{L}\p{N}])(?:because|that|which|who|when|while|since|so|but|if|where|until|after|before|although|כי|אשר|כאשר|מכיוון|אבל|אך|אחרי|לפני)(?![\p{L}\p{N}])|[([{]/giu
const clipped = (text: string) => {
  if (text.length <= MOST) return text
  const short = text.slice(0, MOST + 1).replace(/\s+\S*$/, '').slice(0, MOST), end = [...text.matchAll(CLAUSE)].map(({ index }) => index).filter(at => at >= MOST / 2 && at <= short.length + 1).pop() ?? short.length
  return neat(short.slice(0, end), undefined, text.slice(end))
}
/** A bracket behind a word that ends with a key only says where to look: "(see NW-12)", "(blocked by NW-12)". */
const SEE = /(?<=[\p{L}\p{N}]\s*)[([{][^()[\]{}]*\s[)\]}]/gu
/** A part of a comment. A key at its beginning or end is left out, and one in the middle is not. */
const partOf = ({ text, bare }: Subject, from = 0, to = bare.length) => {
  const all = linkless(text), only = (all === text ? bare : bare.replace(/\S/g, (sign, at: number) => (all[at] === '\0' ? ' ' : sign))).replace(SEE, part => ' '.repeat(part.length))
  return neat(all.slice(from, to), only.slice(from, to), all.slice(to))
}
/** After what, by whose wish or where it was done. That is never the subject. */
const ASIDE = new RegExp('^(?:after|before|following|during|while|since|until|because of|due to|thanks to|according to|based on|per|as (?:agreed|discussed|requested|asked|planned|decided|promised)|(?:by|on|at the) request of|' +
  'in (?:parallel|addition|the meantime|between)|(?:at|from) (?:home|the (?:office|customer|client))|on the (?:phone|way)|by (?:phone|mail)|' +
  'אחרי|לפני|לאחר|בזמן|במהלך|לפי|על פי|ע"פ|על סמך|על בסיס|בהתאם|כפי ש\\p{L}*|בעקבות|בגלל|עקב|לבקשת|לקראת|מאז|כחלק|במקביל|בהמשך)(?![\\p{L}\\p{N}])', 'iu')
/** A break, or the place before a word behind which the subject stands. */
const TURN = /[,;:|()[\]]|[.!?]\s|\s[-–—]+\s|(?<![\p{L}\p{N}])(?=(?:on|about|regarding|re|על|בנושא|לגבי|בעניין)\s)/giu
/** Where the subject begins in a comment that begins with what it is tied to: "with Dana on the login page", "after the demo: login page", "according to the spec, login page". */
function behindTie({ bare, terms }: Subject, start: number) {
  const rest = bare.slice(start), isLoose = isTied(rest), isAside = ASIDE.test(rest) && (isLoose || isHebrew(rest[0])), nouns = terms.filter(term => term.at >= start && isNoun(term))
  if (!isAside && !isLoose) return
  // Before "on" stand only people: "training on the dashboard" is a whole.
  const turns = [...rest.matchAll(TURN)].filter(({ index }) => index).map(({ 0: sign, index }) => ({ sign, at: start + index + sign.length }))
    .filter(({ sign, at: end }, i, all) => sign || !/^(?:on|על)\s/i.test(bare.slice(end)) || !terms.some(({ kind, at }) => kind !== 'person' && at < end && at >= (all[i - 1]?.at ?? start)))
  // What stands aside can have a noun of its own, and then the subject is the first one behind a break.
  const behind = ([turn]: typeof turns) => turn && nouns.find(({ at }) => at >= turn.at), noun = (isAside ? behind(turns.filter(({ sign }) => /[:|\s]/.test(sign))) ?? behind(turns) : undefined) ?? nouns[0]
  return noun && turns.filter(({ at }) => at <= noun.at).pop()?.at
}
/** Where the name of a comment begins: behind "המשך" and behind what only ties it to something. 0 is with all the marks before it. */
const beginOf = (said: Subject) => {
  const { bare, terms } = said, first = Math.max(0, bare.search(/[\p{L}\p{N}]/u)), goes = bare.slice(first).match(GOES)?.[0].length ?? 0, start = first + goes, behind = behindTie(said, start)
  if (behind !== undefined) return behind
  // "ודוח מכירות", "בהמשך לדוח מכירות": the letter ties the word to what stood before it.
  const [one, two] = wordsIn(bare.slice(start)), tied = terms.find(({ at, lead }) => lead > 0 && at === start + (one && two && leans(one.w) ? two.at : 0))
  return tied && (tied.at > start || bare[start] === 'ו') ? tied.at + tied.lead : goes && start
}
const whole = ({ said }: Line) => partOf(said, beginOf(said))

/** by: the comment that gave the name, when something hung loose there and was left out. */
type Name = { name: string; by?: Line }
const madeOf = (name: string, by: Line, to?: number): Name => ({ name, by: by.said.bare.slice(0, to).replace(/^[^\p{L}\p{N}]+|[\s,;:|·–—־-]+$/gu, '').length > name.length ? by : undefined })
function naming(t: Open): Name {
  const lines = t.lines.map(({ line }) => line), all = () => lines.map(whole).filter(Boolean), task = lines.find(({ row }) => row.missionId && row.task)?.row.task?.trim() ?? ''
  if (t.rite) { const texts = all(), often = (text: string) => texts.filter(other => other.toLowerCase() === text.toLowerCase()).length; return { name: clipped([...texts].sort((a, b) => often(b) - often(a) || a.length - b.length)[0] ?? '') } }
  // In a ticket a comment that only says what is wrong names it when no other one says what it is about.
  const isTicket = t.own.size > 0 || t.issues.size > 0, subject = lines.filter(line => !isBare(line)), told = isTicket ? subject.filter(({ said }) => wrongIn(said) < 0) : subject
  if (!told.length) {
    const short = ({ said }: Line) => { const text = linkless(said.text), end = wrongIn(said); return end < 0 ? neat(text) : neat(text.slice(0, end), undefined, text.slice(end)) }
    const by = task ? undefined : (isTicket ? subject[0] ?? lines.find(line => line.said.keys.length && short(line)) : undefined) ?? lines.find(({ weak }) => weak.length), name = by && clipped(isTicket ? short(by) : whole(by))
    return by && name ? madeOf(name, by) : { name: clipped(neat(task) || [...t.own][0] || all()[0] || lines[0].row.task || '') }
  }

  // One comment alone is its own name, up to its details when it has any. So is the one that names an issue beside its key.
  const first = told[0], isMore = first.said.terms.filter(({ rank }) => rank < 2).length > 1, begin = beginOf(first.said), to = isMore && first.said.details > begin ? first.said.details : undefined
  const alone = clipped(partOf(first.said, begin, to) || whole(first))
  const itself = told.length < subject.length ? { name: alone, by: first } : madeOf(alone, first, to)
  if (told.every(line => sayingOf(line) === sayingOf(first)) || (first.said.keys.length && isMore)) return itself

  // Otherwise the words that come again, where they stand best.
  const daysOf = ({ id }: Term) => (t.words.get(id) ?? t.done.get(id))?.days ?? 0, share = (term: Term) => daysOf(term) / t.told, again = (term: Term) => Math.max(0, daysOf(term) - 1) / (t.told - 1 || 1)
  const isCommon = (term: Term) => term.own || share(term) >= .6, isNaming = (term: Term) => isNoun(term) || isTrouble(term), isHit = (term: Term) => (isNaming(term) || term.own) && again(term) > 0 && share(term) >= .5
  const isBeside = ({ said }: Line, a?: Term, b?: Term) => Boolean(a && b && !said.bare.slice(a.end, b.at).trim())
  // "מסך תשלומים" is a good name for "תשלומים", but not when there is a "דוח תשלומים", too.
  const heads = new Set(told.flatMap(line => { const { terms } = line.said, at = terms.findIndex(isHit), head = terms[at - 1]; return head && isNaming(head) && isBeside(line, head, terms[at]) ? [head.id] : [] }))
  let best = { worth: 0, text: '', isThin: true }
  for (const line of told) {
    const { said } = line, terms = said.terms.filter(({ rank }) => rank < 2), hits = terms.filter(isHit)
    if (!hits.some(isNoun)) continue
    let from = terms.indexOf(hits[0]), to = terms.indexOf(hits[hits.length - 1])
    while (isBeside(line, terms[from - 1], terms[from]) && ((isNaming(terms[from - 1]) && heads.size < 2) || isCommon(terms[from - 1]))) from--
    while (isBeside(line, terms[to], terms[to + 1]) && !isNoun(terms[to + 1]) && isCommon(terms[to + 1])) to++
    // "מיפוי מקורות" says more than "מיפוי", and "משתמשי" is only the half of "משתמשי BI".
    const last = said.bare.slice(terms[to].at, terms[to].end)
    if (/^[א-ת]/.test(last) && (from === to || /[א-ת]{3}י$/.test(last)) && isBeside(line, terms[to], terms[to + 1]) && isNoun(terms[to + 1]) && !terms[to + 1].lead) to++
    const { at, lead } = terms[from], end = terms[to].end, ahead = said.bare.slice(0, at).match(AHEAD)?.[0].length ?? 0, behind = said.bare.slice(end).match(BEHIND)?.[0].length ?? 0
    // "במסך התשלומים" is about "מסך התשלומים". Two words with an article keep both of them.
    const cut = ahead || (/^\S+\s+ה/.test(said.bare.slice(at, end)) && said.bare[at] === 'ה' && terms[from + 1]?.lead) ? 0 : lead
    const text = partOf(said, at - ahead + cut, end + behind), worth = hits.reduce((sum, term) => sum + TELLS[term.kind] * again(term), 0) - .1 * Math.max(0, text.split(' ').length - hits.length)
    // A later comment has to say it clearly better than an earlier one.
    if (text.length <= MOST && worth > best.worth * 1.25) best = { worth, text, isThin: terms.slice(from, to + 1).filter(isNaming).length < 2 && (t.told < 3 || (hits[0].kind !== 'matter' && share(hits[0]) < .9)) }
  }
  return best.text && !best.isThin ? { name: best.text, by: told.length < subject.length ? first : undefined } : task ? { name: clipped(neat(task)) } : alone ? itself : { name: best.text }
}
export const nameOf = (t: Open) => naming(t).name

/** What tells a thread apart from another one with the same name: "NW-13 login page", "login page as part of NW-12", or all that was written in one of its comments, there also a "#124". */
function longerOf(t: Open, { name, by }: Name): string[] {
  const low = name.toLowerCase(), lines = t.lines.map(({ line }) => line).filter(({ said }) => linkless(said.text).toLowerCase().includes(low)), own = lines.filter(line => line === by)
  const keyed = (line: Line) => {
    const text = linkless(line.said.text), at = text.toLowerCase().indexOf(low)
    const keys = line.said.keys.flatMap(key => { const found = text.match(new RegExp(key.replace('-', '[-‐-―־−]'), 'i')); return found ? [{ isOwn: t.own.has(key), key: found[0], from: found.index!, to: found.index! + found[0].length }] : [] })
    /** With the bracket that ends there. */
    const upTo = (end: number) => { const to = end + (text.slice(end).match(/^\s*[)\]}]/)?.[0].length ?? 0); return neat(text.slice(0, to), undefined, text.slice(to)) }
    return [...keys.filter(({ isOwn, from }) => isOwn && from < at).map(({ key }) => `${key} ${name}`), ...keys.filter(({ isOwn, from }) => (isOwn || line === by) && from > at).map(({ to }) => upTo(to))]
  }
  // "דנה על דוח מכירות" comes last.
  const all = ({ said }: Line, marks?: RegExp) => neat(linkless(said.text, marks)), isClear = ({ said }: Line) => !isTied(said.bare)
  return [
    ...own.flatMap(keyed), ...own.filter(isClear).map(line => all(line)), ...lines.flatMap(keyed), ...[...t.own].filter(key => !low.includes(key.toLowerCase())).map(key => `${key} ${name}`),
    ...[...lines.filter(isClear), ...lines].map(line => all(line, LINK))
  ].map(clipped)
}
/** The names of all threads. When what hung loose was all that told two of them apart, the later one gets a longer name. given: the names that an engine found. */
export function namesOf(all: Open[], given: (t: Open) => string): Map<Open, string> {
  const names = new Map(all.map(t => { const own = neat(given(t)); return [t, own ? { name: own } : naming(t)] })), same = new Map<string, Open[]>()
  names.forEach(({ name }, t) => same.set(name.toLowerCase(), [...(same.get(name.toLowerCase()) ?? []), t]))
  for (const group of [...same.values()]) for (let i = group.length - 1; i >= 0 && group.length > 1 && group.some(t => names.get(t)!.by); i--) {
    const longer = longerOf(group[i], names.get(group[i])!).find(name => name && !same.has(name.toLowerCase()))
    if (longer) { names.set(group[i], { name: longer }); same.set(longer.toLowerCase(), [group[i]]); group.splice(i, 1) }
  }
  return new Map([...names].map(([t, { name }]) => [t, name]))
}
