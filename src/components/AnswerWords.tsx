import { Fragment, type ReactNode } from 'react'
import { directionOf, latin, togetherIn, type Direction, type SaidMark, type Together } from '../ai/said'
import './AnswerWords.css'

export { directionOf } from '../ai/said'

// Words of an engine or of the app, in which Hebrew and English names and numbers stand beside each other.

const RUN = /([\u0590-\u08ff](?:[\u0590-\u08ff\s"'׳״.&-]*[\u0590-\u08ff])?)/
/** Names in the direction of their own: a number behind a Hebrew name is not pulled along with it. */
export const Words = ({ children }: { children: string }) => <>{children.split(RUN).map((part, i) => (i % 2 ? <bdi key={i}>{part}</bdi> : part))}</>

type Place = { from: number; to: number }
/** The text of this place, in which some places are shown in a way of their own. */
function between<T extends Place>(text: string, { from, to }: Place, places: T[], show: (place: T) => ReactNode) {
  const parts: ReactNode[] = []
  let done = from
  for (const place of places) { parts.push(text.slice(done, place.from), show(place)); done = place.to }
  return [...parts, text.slice(done, to)]
}
/** Longer than this it has to break after all. */
const isShort = ({ from, to }: Place) => to - from < 24
const whole = (place: Place, more = '') => [more, isShort(place) && 'sa-whole'].filter(Boolean).join(' ') || undefined
/** No line ends at a space inside a date, a length or a range. Every letter stays at its place. */
const firm = (text: string, places: Together[]) => places.reduce((all, { isName, ...place }) => (isName || !isShort(place) ? all : all.slice(0, place.from) + all.slice(place.from, place.to).replace(/ /g, '\u00a0') + all.slice(place.to)), text)

/** The sentence, in a line of this direction. What the eye looks for in it is strong. calm: none of its numbers is. */
export function Said({ text, dir = 'ltr', calm = false }: { text: string; dir?: Direction; calm?: boolean }) {
  const places = togetherIn(text, dir), line = firm(text, places)
  const number = ({ from, to, isStrong }: SaidMark) => {
    const said = line.slice(from, to), Tag = !calm && isStrong ? 'strong' : 'span'
    return <Tag key={from} className={whole({ from, to }, 'sa-number')} dir={latin(said)}>{said}</Tag>
  }
  // From left to right "Sun" may stay in the text before "13 Dec".
  return <>{between(line, { from: 0, to: line.length }, dir === 'ltr' ? places.map(place => ({ ...place, from: place.marks[0].from })) : places, place => {
    const { from, to, isName, marks, digits } = place, [first, ...others] = marks
    if (digits) { const Tag = !calm && marks.some(({ isStrong }) => isStrong) ? 'strong' : 'bdi'; return <Tag key={from} dir={place.dir} className={whole(place)}><bdi dir="ltr">{line.slice(from, digits)}</bdi>{line.slice(digits, to)}</Tag> }
    if (first && !others.length && first.from === from && first.to === to) return number(first)
    return <bdi key={from} dir={place.dir} className={isName ? undefined : whole(place)}>{between(line, place, marks, number)}</bdi>
  })}</>
}
/**
 * A name, a comment or a question in its direction. From left to right nothing in it has to be kept apart: it stays plain text, in which a day
 * and a range are never torn. "October 2026" may be, because it needs much room in a narrow column.
 */
export function Named({ text, dir = directionOf(text) }: { text: string; dir?: Direction }) {
  if (dir === 'rtl') return <Said text={text} dir={dir} calm />
  const places = /\d/.test(text) && /[\s–—]/.test(text) ? togetherIn(text, dir).filter(({ from, to }) => !/^\p{L}+ \d{4}$/u.test(text.slice(from, to))) : [], line = firm(text, places)
  return <>{between(line, { from: 0, to: line.length }, places.filter(place => /[–—]/.test(line.slice(place.from, place.to))), place => <span key={place.from} className={whole(place)}>{line.slice(place.from, place.to)}</span>)}</>
}
/**
 * "Orchid Bank / Mobile app · Screens": each name for itself, and no line begins with what stands between them. What is Latin as a whole is
 * read from left to right, wherever it stands.
 */
export const Joined = ({ children }: { children: string }) => (
  <>{children.split(' · ').map((fact, i, { length }) => {
    const names = fact.split(' / ').map((name, k) => { const dir = directionOf(name); return <Fragment key={k}>{!!k && '\u00a0/ '}<bdi dir={dir}><Named text={name} dir={dir} /></bdi></Fragment> })
    // Of several facts a short one is not torn at the end of a line.
    const isWhole = length > 1 && isShort({ from: 0, to: fact.length })
    return <Fragment key={i}>{!!i && '\u00a0· '}{names.length > 1 && latin(fact) ? <bdi dir="ltr" className={isWhole ? 'sa-whole' : undefined}>{names}</bdi> : isWhole ? <span className="sa-whole">{names}</span> : names}</Fragment>
  })}</>
)
/** The direction of a box in which a name is cut off when it is too long: at its end, not where it begins. */
export const boxOf = (name: string): Direction | undefined => (/ [/·] /.test(name) ? latin(name) : directionOf(name))
