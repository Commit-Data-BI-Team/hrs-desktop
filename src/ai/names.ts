import type { Route } from '../smartLog'
import { FILLER, fieldSpots, index, labelWords, legalEnd, LINK, namedCustomers, typedWords, type Typed } from '../smartNames'

// Whom an engine means with a name. It writes names as the person did: in Hebrew or in Latin letters, short, with a prefix.
// A name that fits nobody stays open, so nobody gets the hours of somebody else.

/** One customer, project, task or person. ways: how it is written. beside: names that may stand with it, as the customer of a project. */
export type Known = { key: string; label: string; ways: string[]; beside?: string[] }
/** hits: every name that fits, for "Orchid" both Orchid Bank and Orchid Labs. close: the best names when none does. */
export type Found = { hits: Known[]; close: Known[] }

const plain = (text: string) => labelWords(text).join(' ')
const LIGHT = new Set(labelWords(FILLER))
const formsAt = (t: Typed, i: number) => [...t.one].filter(([, hits]) => hits.some(hit => hit.i === i)).map(([form]) => form)

/** The names that are meant. `routes`, for customers: they are read as in Smart Log, too, with its nicknames. ways[0] is then the name in the routes. */
export function findName(asked: string, known: Known[], routes?: Route[]): Found {
  const same = known.filter(one => one.ways.some(way => plain(way) === plain(asked)))
  if (same.length) return { hits: same, close: [] }
  const t = index(typedWords(asked)), heavy = t.list.flatMap(({ w }, i) => (LIGHT.has(w) ? [] : [i]))
  if (!heavy.length) return { hits: [], close: [] }

  const named = routes && namedCustomers(t, routes, t.list.length), spotsOf = (names: string[]) => names.flatMap(name => fieldSpots(name, t))
  // Every word has to be explained: "Orchid Retail" is not Orchid Bank.
  const inWords = ({ ways, beside = [] }: Known) => {
    const own = [...(named?.spots.filter(spot => spot.who === ways[0]) ?? []), ...spotsOf(ways)], seen = new Set<number>()
    for (const { at } of own.length ? [...own, ...spotsOf(beside)] : []) {
      at.forEach(i => seen.add(i))
      for (let i = at[at.length - 1], end = legalEnd(t.list, i); i <= end; i++) seen.add(i)
    }
    return heavy.every(i => seen.has(i))
  }
  const heard = known.map(one => ({ one, ...likeness(t, heavy, one) })), whole = heard.filter(name => name.whole <= SAME), far = Math.min(SAME, ...heard.map(name => name.far + .05))
  const hits = (whole.length ? whole : heard.filter(name => name.far <= far || inWords(name.one))).map(({ one }) => one)
  if (hits.length) return { hits, close: [] }
  const near = ({ ways: [name] }: Known) => Boolean(named && (named.names.has(name) || named.hunch === name))
  return {
    hits, close: heard.filter(({ one, share }) => share <= .55 || near(one)).sort((a, b) => Number(near(b.one)) - Number(near(a.one)) || a.share - b.share).slice(0, 3).map(({ one }) => one)
  }
}

// ---------- the same name in Hebrew and in Latin letters ----------
const SAME = .15
/** By their sound: `far` is the most that one asked word differs, `share` how much of all of them does, from 0 to 1, and `whole` how much the name as one word does. */
function likeness(t: Typed, heavy: number[], one: Known) {
  const asked = heavy.map(i => formsAt(t, i)), said = heavy.map(i => t.list[i].w).join('')
  let out = { far: Infinity, share: 1, whole: Infinity }
  for (const way of one.ways) {
    const words = index(typedWords([way, ...(one.beside ?? [])].join(' , '))), own = labelWords(way).length
    const left = words.list.map((_, i) => formsAt(words, i))
    let far = 0, share = 0, mine = false
    for (const forms of asked) {
      const each = left.map((other, i) => ({ i, ...closest(forms, other) })).sort((a, b) => a.far - b.far)[0]
      far = Math.max(far, each?.far ?? Infinity)
      share += Math.min(1, each?.share ?? 1)
      if (each && each.far <= SAME) { left[each.i] = []; mine ||= each.i < own && !each.common }
    }
    // Two words may be one word in the other spelling. Hebrew is shorter, but not three times.
    const name = plain(way).replace(/ /g, ''), whole = Math.max(name.length, said.length) > 3 * Math.min(name.length, said.length) ? Infinity : apart(said, name)
    out = { far: Math.min(out.far, mine ? far : Infinity), share: Math.min(out.share, share / asked.length), whole: Math.min(out.whole, whole) }
  }
  return out
}
function closest(forms: string[], other: string[]) {
  if (!other.length) return { far: Infinity, share: 1, common: false }
  // "בנק" and "bank" are one idea, but it names nobody.
  if (forms.some(form => form[0] === '#' && other.includes(form))) return { far: 0, share: 0, common: true }
  const word = other.find(form => form[0] !== '#') ?? ''
  return forms.filter(form => form[0] !== '#').map(form => {
    const far = apart(form, word)
    return { far, share: far / Math.max(1, sounds(form).filter(({ s }) => !isVowel(s)).length), common: false }
  }).sort((a, b) => a.far - b.far)[0]
}

// Each letter stands for the sounds it can have, and `skip` is what it costs to leave it out: Hebrew hardly writes an a or an e,
// and א and ע often only carry another vowel. A vowel at the end of a word is heard in both.
type Sound = { s: string; skip: number }
const HEBREW: Record<string, Sound> = Object.fromEntries(([
  ['א', 'aeiou', .05], ['ב', 'bv', 1], ['ג', 'gj', 1], ['ד', 'd', 1], ['ה', 'h', .5], ['ו', 'vou', .4], ['ז', 'zj', 1], ['ח', 'hx', 1], ['ט', 't', 1],
  ['י', 'yie', .25], ['כ', 'kx', 1], ['ל', 'l', 1], ['מ', 'm', 1], ['נ', 'n', 1], ['ס', 's', 1], ['ע', 'aeiou', .05], ['פ', 'pf', 1], ['צ', 'czC', 1],
  ['ק', 'k', 1], ['ר', 'r', 1], ['ש', 'Ss', 1], ['ת', 't', 1], ['וו', 'v', 1], ['יי', 'yiea', .25]
] as [string, string, number][]).map(([letter, s, skip]) => [letter, { s, skip }]))
const LATIN: [string, string, number?][] = [
  ['sch', 'S'], ['tch', 'C'], ['sh', 'S'], ['ch', 'Cxk'], ['kh', 'xk'], ['ph', 'f'], ['th', 't'], ['ck', 'k'], ['tz', 'c'], ['ts', 'c'], ['gh', 'g'], ['yi', 'yi', .25],
  ['oo', 'ou', .25], ['ee', 'ie', .25], ['ou', 'ou', .25], ['ie', 'ie', .02], ['oe', 'oei', .02], ['ae', 'ae', .02], ['ea(?=.)', 'eai', .02],
  ['c', 'k'], ['q', 'k'], ['j', 'jy'], ['g', 'gj'], ['w', 'v'], ['z', 'zc'], ['y', 'yi', .25], ['a', 'a', .02], ['e', 'e', .02], ['i', 'i', .25], ['o', 'o', .25], ['u', 'u', .25]
]
const LETTERS = new RegExp(`וו|יי|${LATIN.map(([letters]) => letters).join('|')}|.`, 'gu')
const isVowel = (s: string) => /^[aeiou]/.test(s)
const heardAs = new Map<string, Sound[]>()
function sounds(word: string): Sound[] {
  const old = heardAs.get(word)
  if (old) return old
  const letters = word.replace(/x/g, 'ks').replace(/qu/g, 'kv').replace(/c(?=[eiy])/g, 's').replace(/([a-z])\1+/g, (same, letter) => (/[oe]/.test(letter) ? same : letter)).match(LETTERS) ?? []
  const out = letters.map((part, i): Sound => {
    const last = i === letters.length - 1, at = { ...(HEBREW[part] ?? latin(part)) }
    if (last && part === 'ה') return { s: 'haeo', skip: .5 }
    // Sarah, Leah: this h is not heard.
    if (last && part === 'h' && i > 0) return { s: 'h', skip: .02 }
    const heard = /^[א-ת]/.test(part) ? last && /[וי]/.test(part) : (last && part !== 'e') || !i
    return heard && at.skip < .5 ? { ...at, skip: .5 } : at
  })
  if (heardAs.size > 20000) heardAs.clear()
  heardAs.set(word, out)
  return out
}
const latin = (part: string): Sound => {
  const found = LATIN.find(([letters]) => new RegExp(`^(?:${letters.replace(/\(.*/, '')})$`).test(part))
  return found ? { s: found[1], skip: found[2] ?? 1 } : { s: part, skip: 1 }
}
const compared = new Map<string, number>()
/** How far two words are apart by their sound: 0 is the same, and each consonant that differs counts one. The same words stand in many names. */
export function apart(a: string, b: string) {
  const key = `${a} ${b}`, old = compared.get(key)
  if (old !== undefined) return old
  const mixed = /[א-ת]/.test(a) !== /[א-ת]/.test(b), x = sounds(a), y = sounds(b)
  // In one alphabet every vowel is written: Dana is not Dena.
  const skip = (sound: Sound) => (mixed ? sound.skip : Math.max(.25, sound.skip))
  let row = [0]
  for (const sound of y) row.push(row[row.length - 1] + skip(sound))
  for (const one of x) {
    const next = [row[0] + skip(one)]
    y.forEach((two, i) => next.push(Math.min(
      row[i] + ([...one.s].some(sound => two.s.includes(sound)) ? 0 : isVowel(one.s) && isVowel(two.s) ? .4 : 1),
      row[i + 1] + skip(one), next[i] + skip(two)
    )))
    row = next
  }
  if (compared.size > 20000) compared.clear()
  compared.set(key, row[y.length])
  return row[y.length]
}
/** One letter too many, too few, another one, or two of them swapped: the slip that the engine corrects. */
export function slip(a: string, b: string) {
  const short = Math.min(a.length, b.length), long = Math.max(a.length, b.length)
  let from = 0, end = 0
  while (from < short && a[from] === b[from]) from++
  while (end < short - from && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return long - from - end < 2 || (a.length === b.length && long - from - end === 2 && a[from] === b[from + 1] && a[from + 1] === b[from])
}

// ---------- words in a comment ----------
// "הפגישות" holds "פגישה", and "planning" holds "plan": prefixes, light endings and doubled letters do not count.
const ENDING = /(?:ות|ימ|[התי])$|(?:ings?|ments?|ed|es|s|e)$/
const root = (word: string) => { const cut = word.replace(ENDING, '').replace(/([a-z])\1$|([יו])\2/g, '$1$2'); return cut.length > 2 ? cut : word }
/** The forms of a word without its endings. Two words are the same when they share one. */
export const roots = (t: Typed, i: number) => formsAt(t, i).filter(form => form[0] !== '#' && (form.length > 2 || form === t.list[i].w)).map(root)
/** Tells whether a text has every one of these words. */
export function hasWords(asked: string) {
  const t = index(typedWords(asked)), wanted = t.list.flatMap(({ w }, i) => (LINK.has(w) ? [] : [roots(t, i)]))
  return (text: string) => {
    const words = index(typedWords(text)), there = new Set(words.list.flatMap((_, i) => roots(words, i)))
    return wanted.every(forms => forms.some(form => there.has(form)))
  }
}
/** The parts of "export | ייצוא". */
export const either = (asked: string) => asked.split('|').map(part => part.trim()).filter(Boolean)
/** The same for words of which one is enough. */
export function hasEither(asked: string) {
  const each = either(asked).map(hasWords)
  return (text: string) => !each.length || each.some(has => has(text))
}
