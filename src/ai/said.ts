import { entryDirection } from '../smartNote'
import type { Table } from './contract'
import { marksOf, type Mark } from './numbers'

// How a sentence stands in its line: from which side it is read, which of its numbers stand out, and what in it is never torn apart.

export type Direction = 'ltr' | 'rtl'
const HEBREW = /[\u0590-\u08ff]/g, LATIN = /[a-z]/gi, LINK = `https?://[^\\s"'<>()]*[^\\s"'<>().,;:!?]`
/** "ב-Acme" and "ו-3" are never English. */
const HEBREW_BEFORE = /(?:^|[^\p{L}\p{Nd}])[והבלמכש]{1,3}-(?=[\p{sc=Latin}\p{Nd}"])/u

/** The direction of these words. null: there are none beside the names of the tables. */
export function sideOf(text: string, ...tables: (Table | null)[]): Direction | null {
  const names = [...new Set(tables.flatMap(table => table?.rows ?? []).flat().flatMap(cell => cell.split(/ [/·] /)))].filter(name => /\p{L}/u.test(name)).sort((a, b) => b.length - a.length)
  const own = names.reduce((rest, name) => rest.split(name).join(' '), text.replace(new RegExp(LINK, 'g'), ' ')), count = (letters: RegExp) => own.match(letters)?.length ?? 0, hebrew = count(HEBREW), latin = count(LATIN)
  if (!hebrew || !latin) return hebrew ? 'rtl' : latin ? 'ltr' : null
  // A Hebrew sentence can hold more Latin letters than Hebrew ones, because the names in it are Latin. English words begin small.
  const words = own.split(/[^\p{L}\p{M}'’"״׳]+/u), many = words.filter(word => /^["']?[\u05d0-\u05ea]/.test(word)).length, isHebrew = many > words.filter(word => /^[a-z'’]+$/.test(word)).length && (many > 1 || /^[^\p{L}]*[\u05d0-\u05ea]/u.test(own))
  return hebrew > latin || isHebrew || HEBREW_BEFORE.test(text) ? 'rtl' : 'ltr'
}
/** The direction of the sentence itself. A Hebrew customer in an English answer does not turn it around. */
export const directionOf = (text: string, ...tables: (Table | null)[]): Direction => sideOf(text, ...tables) ?? entryDirection(text)
/** Numbers, dates, words of the app and Latin names are read from left to right, wherever they stand. What has a Hebrew letter follows its line. */
export const latin = (text: string): 'ltr' | undefined => (text.search(HEBREW) < 0 ? 'ltr' : undefined)

export type SaidMark = Mark & { isStrong: boolean }

/**
 * The numbers of a sentence, and which of them the eye looks for: its lengths, percents and money, or else its counts, but not the times of
 * the day.
 */
export function saidMarks(text: string): SaidMark[] {
  // The number of "NW-42" belongs to its letters.
  const found = marksOf(text).filter(({ from }, i, all) => from !== all[i - 1]?.from && !/[a-z][-_.]?$/i.test(text.slice(0, from)))
  // "31,950 ₪" and "$1,200" are one word.
  const marks = found.map(mark => {
    const isBehind = /[₪$€£]$/.test(text.slice(0, mark.from)), [sign = ''] = (!isBehind && /^\s?[₪$€£]/.exec(text.slice(mark.to))) || [], isMoney = mark.kind === 'number' && (isBehind || !!sign)
    return isMoney ? { ...mark, isMoney, from: mark.from - Number(isBehind), to: mark.to + sign.length } : { ...mark, isMoney }
  })
  // "at 107:30", "at 12:30 of 40:00" and "went from 46:00 in November to 11:00" are no times of the day, and "300 ₪ an hour" is a price and no length.
  const isLength = ({ at, value, from, to }: Mark) => !at || value > 1440 || /^ (?:of|out of|מתוך) /.test(text.slice(to)) || /\bwent from \d+:\d\d (?:[^.]|\.(?=\S))*\bto $/.test(text.slice(0, from)), hasMoney = marks.some(({ isMoney }) => isMoney)
  const isLead = (mark: (typeof marks)[number]) => mark.isMoney || mark.kind === 'percent' || (mark.kind === 'hours' && (!hasMoney || /\d/.test(text.slice(mark.from, mark.to)))) || (mark.kind === 'clock' && isLength(mark)), hasLead = marks.some(isLead)
  return marks.map(({ isMoney, ...mark }) => ({ ...mark, isStrong: hasLead ? isLead({ ...mark, isMoney }) : mark.kind === 'count' }))
}

/** A place in a line that stays together. isName: a Latin name. Otherwise numbers, and those are not broken in two either. digits: "8–10" of "8–10 בדצמבר" ends here, and is read from left to right like every other range. */
export type Together = { from: number; to: number; dir: Direction; isName: boolean; marks: SaidMark[]; digits?: number }

const DAY = '(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)[a-z]*,? ', DAY_BEFORE = new RegExp(`(?:^|[^\\p{L}\\p{Nd}])(${DAY})$`, 'u'), RANGE = new RegExp(`^ ?[–—-] ?(?:${DAY})?$`)
const FAMILY: Record<Mark['kind'], string> = { hours: 'time', clock: 'time', time: 'time', percent: 'percent', part: 'percent', count: 'number', number: 'number', date: 'date', day: 'date', year: 'date' }
/** "14:00–15:00", "29 Oct – 4 Nov", "5–6 days". */
const isRange = (one: Mark, next: Mark, between: string) => RANGE.test(between) && (FAMILY[one.kind] === FAMILY[next.kind] || (one.kind === 'number' && !between.includes(' ')))

// Letters and digits, and what can stand inside a name: "Acme / Web shop", "R&D", "Next.js", "NW-42", "C#", "Phase 2 rollout".
const ANY = '[\\p{sc=Latin}\\p{Nd}\\u0300-\\u036f]+[+#]*', INSIDE = ".'’&+_@/\\\\-", WORD = `(?=[\\p{Nd}#${INSIDE}]*\\p{sc=Latin})${ANY}(?:[${INSIDE}]${ANY})*`, BETWEEN = '(?:[ \\u00a0]| [/&+–-] )', DIGITS = '\\p{Nd}+(?:\\.\\p{Nd}+)*'
const NAMES = new RegExp(`${LINK}|${WORD}(?:${BETWEEN}(?:${WORD}|#?${DIGITS}))*`, 'gu')

/**
 * What stays together in a line of this direction: a date with its day of the week, a range, a number with its sign and unit. From right to
 * left each Latin name stands for itself too. Without that the signs between two of them count as Latin, and a colon or a quote lands on the
 * wrong side.
 */
export function togetherIn(text: string, dir: Direction): Together[] {
  const numbers: Together[] = []
  for (const mark of saidMarks(text)) {
    // "+12%" is one word.
    const from = /(?:^|[\s(])[+\-−]$/.test(text.slice(0, mark.from)) ? mark.from - 1 : mark.from, own = { ...mark, from }, last = numbers[numbers.length - 1]
    if (last && isRange(last.marks[last.marks.length - 1], mark, text.slice(last.to, from))) { last.marks.push(own); last.to = mark.to }
    else numbers.push({ from: from - ((FAMILY[mark.kind] === 'date' && DAY_BEFORE.exec(text.slice(0, from))?.[1].length) || 0), to: mark.to, dir, isName: false, marks: [own] })
  }
  for (const one of numbers) {
    const said = text.slice(one.from, one.to), digits = /^[\d.,:/]+ ?[–—-] ?[\d.,:/]*\d/.exec(said)
    one.dir = latin(said) ?? dir
    if (digits && one.dir === 'rtl') one.digits = one.from + digits[0].length
  }
  if (dir === 'ltr') return numbers
  // A bare number behind a name belongs to it, as in "Office 365". One with a unit is a number of the sentence.
  const isBare = ({ from, to }: Together) => /^\d+(?:\.\d+)*$/.test(text.slice(from, to))
  const rest = numbers.filter(one => !isBare(one)).reduce((rest, { from, to }) => rest.slice(0, from) + '\0'.repeat(to - from) + rest.slice(to), text)
  const isIn = (one: Together, name: { from: number; to: number }) => one.from >= name.from && one.to <= name.to
  const names = [...rest.matchAll(NAMES)].map(({ 0: name, index = 0 }) => ({ from: index, to: index + name.length })).filter(name => numbers.every(one => isIn(one, name) || one.to <= name.from || one.from >= name.to))
    .map((name): Together => ({ ...name, dir: 'ltr', isName: true, marks: numbers.filter(one => isIn(one, name)).flatMap(({ marks }) => marks) }))
  return [...names, ...numbers.filter(one => !names.some(name => isIn(one, name)))].sort((a, b) => a.from - b.from)
}
