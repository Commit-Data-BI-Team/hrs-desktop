import { apart } from '../ai/names'
import { everyWord, formsOf, isHebrew, type Kind, type Known } from './workWords'

// The same word, written another way.

const BONES: Record<string, string> = { ב: 'b', ג: 'g', ד: 'd', ז: 'z', ט: 't', כ: 'k', ל: 'l', מ: 'm', נ: 'n', ס: 's', פ: 'p', צ: 'c', ק: 'k', ר: 'r', ש: 's', ת: 't', sh: 's', ch: 'c', th: 't', ph: 'p', ck: 'k', ts: 'c', tz: 'c', v: 'b', f: 'p', q: 'k', j: 'g', x: 'ks', c: 'k', w: '', y: '', h: '' }
/** The consonants that are heard: "איירפלו" and "airflow" are both r-p-l. */
const bones = (word: string) => word.replace(/c(?=[eiy])/g, 's').replace(/sh|ch|th|ph|ck|ts|tz|./gu, part => BONES[part] ?? (/[aeiou\u05d0-\u05ea]/.test(part) ? '' : part)).replace(/(.)\1+/g, '$1')
/** Two words that differ by one letter share one of these. */
const drops = (word: string) => [word, ...Array.from(word, (_, i) => word.slice(0, i) + word.slice(i + 1))]
type Book = Map<string, [word: string, is: Known][]>
/** One and many of it, "כפילות" and "כפילויות", too. */
const both = (word: string) => [...new Set([word, word.replace(/(?:ימ|ות|s)$/, ''), word.replace(/ויות$/, 'ות')])].filter(({ length }) => length > (isHebrew(word) ? 3 : 4))
const put = (book: Book, word: string, is: Known) => { for (const form of both(word)) for (const part of drops(form)) { const list = book.get(part); if (!list) book.set(part, [[form, is]]); else if (!list.some(([other]) => other === form)) list.push([form, is]) } }
/**
 * What the fingers do and what makes no other real word: two letters in the wrong order, or one twice or only once. A letter that is missing makes "compete" of "complete"
 * and "מכונות" of "מכוניות", so it only counts in a long word. Another letter never does: "contest" and "content", "הלוואה" and "השוואה".
 */
const isSlip = (a: string, b: string) => {
  const [long, short] = a.length < b.length ? [b, a] : [a, b]
  let at = 0
  while (at < short.length && long[at] === short[at]) at++
  if (!at || long.length - short.length > 1) return false
  if (long.length === short.length) return long[at] === short[at + 1] && long[at + 1] === short[at] && long.slice(at + 2) === short.slice(at + 2)
  return long.slice(at + 1) === short.slice(at) && (long[at] === long[at - 1] || long.length > 8)
}
/** least: so long both of them are. Of two words that nobody listed each can be a real one, as "trial" and "trail". */
const slipIn = (book: Book, word: string, least: number) => {
  for (const form of both(word)) for (const part of drops(form)) for (const [other, is] of book.get(part) ?? []) if (Math.min(form.length, other.length) >= least && isSlip(form, other)) return is
}
type Heard = { word: string; is: Known }
/** With few consonants the vowels have to fit, too: "שנתי" is not "sanity". least: behind a letter that may be a prefix it takes more of them, for "ביטול" is no "title". */
const alike = (root: string, form: string, least: number, others: Heard[] = []) => {
  const size = bones(root).length
  return root.length > 3 && size >= least ? others.find(({ word }) => size > 3 || apart(form, word) <= .25)?.is : undefined
}
let made: { slips: Book; loans: Map<string, Heard[]> } | undefined
/** The listed words, for slips and for English words in Hebrew letters. Made when the first unknown word comes. */
function books() {
  if (made) return made
  const slips: Book = new Map(), loans = new Map<string, Heard[]>()
  for (const [word, is] of everyWord()) {
    put(slips, word, is)
    if (!isHebrew(word) && word.length > 3) loans.set(bones(word), [...(loans.get(bones(word)) ?? []), { word, is }])
  }
  return made = { slips, loans }
}

/** The words of one person that nobody listed, in the order in which they come. One that was written before is known again behind a prefix, with another ending, with a slip or in the other alphabet. */
export function vocabulary() {
  const spelled = new Map<string, Known>(), within = new Map<string, Known>(), slips: Book = new Map(), heard = new Map<string, Heard>()
  return {
    known: (root: string) => spelled.get(root),
    /** roots: of the word as it is and without what may be a prefix. kind: what it is when it is new. */
    learn(word: string, roots: string[], kind: Kind): Known {
      const [root, ...bare] = roots, forms = formsOf(word), sound = (root: string, hebrew: boolean) => `${hebrew ? 'א' : 'a'}${bones(root)}`
      const slipped = () => forms.map(form => slipIn(slips, form, 6) ?? slipIn(books().slips, form, 5)).find(Boolean)
      const loan = () => {
        for (const [i, form] of forms.entries()) {
          const root = roots[i] ?? form, mine = heard.get(sound(root, !isHebrew(root))), is = alike(root, form, i ? 3 : 2, mine ? [mine] : isHebrew(root) ? books().loans.get(bones(root)) : [])
          if (is) return { ...is, lead: word.length - form.length }
        }
      }
      const at = roots.findIndex(form => spelled.has(form)), is = spelled.get(roots[at]) ?? within.get(root) ?? slipped() ?? loan() ?? { id: root, kind }
      if (!spelled.has(root)) {
        spelled.set(root, is)
        forms.forEach(form => put(slips, form, is))
        if (!heard.has(sound(root, isHebrew(root)))) heard.set(sound(root, isHebrew(root)), { word, is })
      }
      for (const form of bare) if (!within.has(form)) within.set(form, is)
      return at > 0 ? { ...is, lead: word.length - forms[at].length } : is
    }
  }
}
