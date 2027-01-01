import type { Field, Where } from '../page'
import { isAmount, isTime } from './sheet'

// What a filter kept, as one says it: the note stands below a page that a person reads.

export type Ranked = 'most' | 'least'
export const isRanked = (is: Where['is']): is is Ranked => is === 'most' || is === 'least'
/** The field of a table that is about days: its rows are these days. */
const isRowTime = ({ name, kind }: Field) => isTime({ kind }) && name.toLowerCase() === kind
const MANY = 6
const joined = (all: string[], word: string) => {
  const names = all.length > MANY + 1 ? [...all.slice(0, MANY), `${all.length - MANY} more`] : all
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${word} ${names.at(-1)}`
}
/** A name that an engine gave to a column stays as it is, and one with a date in it is no word of a sentence. */
const isWord = ({ name }: Field, isOwn = false) => !isOwn && !/\d/.test(name)
/** "2 reports", "1 day missing", "a share of 20%" */
function sized({ name, kind }: Field, value: string) {
  if (name === 'Percent' || name === 'Share') return name === 'Share' ? `a share of ${value}` : value
  const words = name.toLowerCase()
  return `${value} ${kind === 'count' && value === '1' ? words.replace(/^people$/, 'person').replace(/^(\w+)s\b/, '$1') : words}`
}

/** values: as the table writes them, '' for an empty one. isSeen: they are days, and each of them has its row. */
export function keptWords(field: Field, is: Exclude<Where['is'], Ranked>, values: string[], { isOwn = false, isSeen = false } = {}): string {
  const { name, kind, of } = field, isNot = is === 'not', either = joined(values.map(value => value || 'empty'), 'or'), all = joined(values, 'and'), isFull = values.every(Boolean)
  if (is === 'has') return `Only with ${either} in ${name}.`
  if (isRowTime(field) && isFull) return is === 'min' ? `Only from ${all}.` : is === 'max' ? `Only until ${all}.` : isNot ? `Without ${all}.` : isSeen ? '' : `Only ${all}.`
  if (is === 'min' || is === 'max') {
    const more = isTime(field) ? ['later', 'earlier'] : ['more', kind === 'count' ? 'fewer' : 'less'], end = more[is === 'min' ? 0 : 1]
    return isAmount(field) && isWord(field, isOwn) ? `Only with ${sized(field, all)} or ${end}.` : `Only where ${name} is ${all} or ${end}.`
  }
  if (of && isFull) return `${isNot ? 'Without' : 'Only'} ${all}.`
  if (isAmount(field) && isWord(field, isOwn) && isFull) return `${isNot ? 'Without those' : 'Only'} with ${sized(field, either)}.`
  return `Only where ${name} is ${isNot ? 'not ' : ''}${either}.`
}
/** "Only the 5 with the most hours." others: so many more have the same value as the last of them. */
export function mostWords(field: Field, is: Ranked, count: number, others: number, value: string, isOwn = false): string {
  const { name, kind } = field, isMost = is === 'most', number = count === 1 ? 'one' : String(count), last = `Only the ${isMost ? 'last' : 'first'} ${number}`
  const word = isWord(field, isOwn) && name !== 'Difference' && (kind === 'hours' || kind === 'count') ? ['most', 'fewest'] : ['highest', 'lowest']
  const kept = isRowTime(field) ? `${last}.` : isTime(field) ? `${last}, by ${name}.` : `Only the ${number} with the ${word[isMost ? 0 : 1]} ${isWord(field, isOwn) ? name.toLowerCase() : name}.`
  return others ? `${kept} ${others} more ${others === 1 ? 'has' : 'have'} ${value}, too.` : kept
}
