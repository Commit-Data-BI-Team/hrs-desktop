import type { Table } from '../ai/contract'
import { clock } from '../clock'
import { weekday } from '../commitments'
import { monthEnd, monthLong, plural, weekdayName } from '../monthModel'
import { named } from '../plainWords'
import { HE_MONTHS } from '../smartPlan'
import type { Cell } from './page'
import { NOBODY } from './seen'
import { shapeOf, type Shape } from './shape'

// One short sentence about a table for the times when no engine says one: how much it is, when it was, and what most of it was for. It
// stands in the language of the question, and each of its numbers stands in the table as well.

/** A sentence in two languages, of which one is said. */
type Say = (english: string, hebrew: string) => string
type Told = Shape & {
  say: Say
  /** A name in the middle of a sentence keeps its own direction. */
  name: (text: string) => string
  /** The times out of the title, in words: "in November", "from 1 to 17 December". */
  times: string[]
  /** The same for a row that is a day, a week or a month. */
  timeOf: (words: string) => string
}

// ---------- when ----------
type Span = { from: string; to: string }
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' '), HEBREW = HE_MONTHS.split('|'), HEBREW_DAYS = 'ראשון שני שלישי רביעי חמישי שישי שבת'.split(' ')
const DATE = `(\\d{1,2})(?: (${MONTHS.join('|')}))?(?: (\\d{4}))?`, TIME = new RegExp(`^(?:[A-Z][a-z]{2} )?${DATE}(?: ?– ?${DATE})?$`), MONTH = /^([A-Z][a-z]{2})[a-z]*(?: (\d{4}))?$/
/** "1–17 Dec 2026", "13 Nov – 31 Dec 2026", "Wed 23 Dec", "November 2026". year: of what is written without one. */
function spanOf(words: string, year: string): Span | null {
  const [, name, own = year] = MONTH.exec(words) ?? [], at = MONTHS.indexOf(name ?? '')
  if (at >= 0) { const month = `${own}-${String(at + 1).padStart(2, '0')}`; return { from: `${month}-01`, to: monthEnd(month) } }
  const [all, day, month, firstYear, lastDay = day, lastMonth = month, lastYear = firstYear ?? year] = TIME.exec(words) ?? []
  if (!all || !lastMonth) return null
  const date = (day: string, month: string, year: string) => `${year}-${String(MONTHS.indexOf(month) + 1).padStart(2, '0')}-${day.padStart(2, '0')}`
  return { from: date(day, month ?? lastMonth, firstYear ?? lastYear), to: date(lastDay, lastMonth, lastYear) }
}
/** The year is said when two of them are meant, or when the question names it. */
function timeWords({ from, to }: Span, say: Say, question: string) {
  const [firstYear, firstMonth, firstDay] = from.split('-'), [lastYear, lastMonth, lastDay] = to.split('-'), isOne = firstYear === lastYear, year = !isOne || question.includes(lastYear) ? ` ${lastYear}` : '', then = isOne ? '' : ` ${firstYear}`
  const [first, last] = [firstMonth, lastMonth].map(month => say(monthLong(`${lastYear}-${month}`), HEBREW[Number(month) - 1])), [start, end] = [Number(firstDay), Number(lastDay)], isSame = isOne && firstMonth === lastMonth
  if (from === to) return say(`on ${weekdayName(weekday(from))} ${end} ${last}${year}`, `ביום ${HEBREW_DAYS[weekday(from)]}, ${end} ב${last}${year}`)
  if (start > 1 || to !== monthEnd(to.slice(0, 7))) return isSame ? say(`from ${start} to ${end} ${last}${year}`, `בין ${start} ל-${end} ב${last}${year}`) : say(`from ${start} ${first}${then} to ${end} ${last}${year}`, `מ-${start} ב${first}${then} עד ${end} ב${last}${year}`)
  if (isSame) return say(`in ${last}${year}`, `ב${last}${year}`)
  return isOne && firstMonth === '01' && lastMonth === '12' ? say(`in ${lastYear}`, `ב-${lastYear}`) : say(`from ${first}${then} to ${last}${year}`, `מ${first}${then} עד ${last}${year}`)
}

// ---------- what ----------
/** null: this table is something else. '': nothing can be said about it in one sentence. */
type Line = (told: Told) => string | null
/** Tasks of two projects can have the same name. */
const placeOf = ({ first, has, cell }: Told, row: Cell[]) => (first.of === 'task' && has('Project') ? String(cell(row, 'Project') ?? '') : '')
/** The name of a row, with its project when another one is called the same. */
function nameOf(told: Told, row: Cell[]) {
  const { rows, title, name } = told, words = title(row), place = placeOf(told, row)
  return `${place && rows.some(other => title(other) === words && placeOf(told, other) !== place) ? `${name(place)} · ` : ''}${name(words)}`
}
/** Some of its hours stand with a project because their customer did not load. */
const isNameless = ({ table: { notes } }: Told) => notes.some(note => /^Some customers of .+ did not load/.test(note))
/** From here on it is most of it, and a smaller part than this is only the largest one. */
const MOST = 0.5, PART = 0.2, NEARLY = 0.95, AHEAD = 1.5
const HOURS = 'שעות'
const ending = (text: string) => `${text}.`

const ofBudgets: Line = ({ rows, has, cell, title, name, say }) => {
  // The fullest one is the first. A goal is no limit, so it is only told when there is no cap.
  const limit = ['Cap', 'Hours'].find(has), isGoal = (row: Cell[]) => /\bgoal\b/i.test(String(cell(row, 'Kind'))), row = rows.find(row => !isGoal(row)) ?? rows[0]
  if (!has('Used') || !has('Left') || !limit) return null
  const [cap, used, left] = [limit, 'Used', 'Left'].map(field => cell(row, field))
  if (typeof cap !== 'number' || typeof used !== 'number' || typeof left !== 'number') return ''
  const [all, spent, rest] = [cap, used, Math.abs(left)].map(clock), task = cell(row, 'Task'), who = `${name(title(row))}${task ? ` · ${name(String(task))}` : ''}`, isOver = left < 0
  if (isGoal(row)) return rows.length > 1 ? say(`${who} has ${spent} of its goal of ${all}`, `${who}: ${spent} מתוך יעד של ${all}`) : say(`${spent} of ${all}, ${rest} ${isOver ? 'over the goal' : 'to go'}`, `${spent} מתוך ${all}, ${isOver ? `${rest} מעבר ליעד` : `נשארו ${rest}`}`)
  if (rows.length > 1) return isOver ? say(`${who} is over its limit: ${spent} of ${all}`, `${who} מעבר לתקרה: ${spent} מתוך ${all}`) : say(`${who} is the closest to its limit: ${spent} of ${all}`, `הכי קרוב לתקרה: ${who}, ${spent} מתוך ${all}`)
  return say(`${spent} of ${all} used, ${rest} ${isOver ? 'over' : 'left'}`, `נוצלו ${spent} מתוך ${all}, ${isOver ? `${rest} מעבר לתקרה` : `נשארו ${rest}`}`)
}

const ofTwoTimes: Line = told => {
  const { table: { head, rows: words, total }, rows, first, fields, has, cell, amount, times: [now, then], say } = told
  if (!has('Difference')) return null
  // Two times as a whole are a row each, or a column each with a row for each number.
  const isEach = first.name === 'Time', [one, other] = rows, of = ['Hours', 'Reported'].find(has) ?? '', columns = fields.filter(({ kind, name }) => (kind === 'hours') && name !== 'Difference').map(({ name }) => name)
  const row = isEach ? null : first.name ? (total.length ? total : words[0]) : words.find(([name]) => name === 'Hours' || name === 'Reported'), at = head.indexOf('Difference')
  const [a, b] = isEach ? [one, other].map(row => row && cell(row, of)) : [row?.[at - 2], row?.[at - 1]].map(text => { const [, hours, minutes] = /^(\d+):(\d\d)$/.exec(text ?? '') ?? []; return hours ? Number(hours) * 60 + Number(minutes) : null })
  if (typeof a !== 'number' || typeof b !== 'number' || !now || !then) return ''
  const more = (value: number) => say(`${clock(Math.abs(value))} ${value < 0 ? 'less' : 'more'}`, `${clock(Math.abs(value))} ${value < 0 ? 'פחות' : 'יותר'}`)
  const sentence = a === b ? say(`${clock(a)} ${now}, the same as ${then}`, `${clock(a)} ${HOURS} ${now}, בדיוק כמו ${then}`) : say(`${clock(a)} ${now}, ${more(a - b)} than ${then}`, `${clock(a)} ${HOURS} ${now}, ${more(a - b)} מאשר ${then}`)
  // One name can be behind most of it, when all of them are known.
  const moved = first.of && columns.length && !isNameless(told) ? [...rows].sort((a, b) => Math.abs(amount(b, 'Difference')) - Math.abs(amount(a, 'Difference'))) : [], sizes = moved.map(row => Math.abs(amount(row, 'Difference'))), [top] = moved
  return moved.length > 1 && sizes[0] >= sizes[1] * AHEAD && sizes[0] >= sizes.reduce((all, size) => all + size, 0) / 3 ? `${sentence}. ${say(`The largest change is ${nameOf(told, top)}: ${more(amount(top, 'Difference'))}`, `השינוי הגדול ביותר: ${nameOf(told, top)}, ${more(amount(top, 'Difference'))}`)}` : sentence
}

const ofDays: Line = ({ rows, first, has, amount, total, times: [time = ''], say, table: { title } }) => {
  if (!has('Reported')) return null
  const gap = ['Over', 'Missing'].find(has), sum = (name: string) => total(name) ?? rows.reduce((all, row) => all + amount(row, name), 0), days = first.name === 'Day' ? new Set(rows.map(([day]) => day)).size : sum('Days')
  if (!days && !has('Workdays')) return none(title, say, time)
  if (!gap || !has('Target')) return say(`${plural(days, 'day')} off ${time}`, `${days === 1 ? 'יום חופש אחד' : `${days} ימי חופש`} ${time}`)
  if (!title.startsWith('Days ') || title.startsWith('Days by')) {
    // A long day does not fill another one. Without the days that are short what is missing would look like a mistake then, and without a word about the others, too.
    const lost = gap === 'Missing' ? sum(gap) : 0, on = first.name === 'Day' ? new Set(rows.flatMap(row => (amount(row, 'Missing') > 0 ? [row[0]] : []))).size : 0, isPlain = lost === sum('Target') - sum('Reported')
    const made = on && !isPlain ? rows.reduce((all, row) => all + Math.max(0, amount(row, 'Reported') - amount(row, 'Target')), 0) : 0
    const [is, due] = ['Reported', 'Target'].map(name => clock(sum(name)))
    return `${sum('Target') ? say(`${is} of ${due} ${time}`, `${is} מתוך ${due} ${HOURS} ${time}`) : say(`${is} ${time}`, `${is} ${HOURS} ${time}`)}${lost > 0 && (on || isPlain) ? say(`, ${clock(lost)} missing${on ? ` on ${plural(on, 'day')}` : ''}`, `, חסרות ${clock(lost)}${on ? ` ${inDays(on)}` : ''}`) : ''}${lost > 0 && made > 0 ? say(`, other days make up for ${made < lost ? 'some of ' : ''}it`, `, ימים אחרים משלימים ${made < lost ? 'חלק מהן' : 'אותן'}`) : ''}`
  }
  return gap === 'Over' ? say(`${clock(sum(gap))} over the target on ${plural(days, 'day')} ${time}`, `${clock(sum(gap))} ${HOURS} מעבר ליעד ${inDays(days)} ${time}`) : say(`${clock(sum(gap))} missing on ${plural(days, 'day')} ${time}`, `חסרות ${clock(sum(gap))} ${HOURS} ${inDays(days)} ${time}`)
}
/** "in two days" is one word in Hebrew. */
const inDays = (count: number) => (count === 1 ? 'ביום אחד' : count === 2 ? 'ביומיים' : `ב-${count} ימים`)
const inMany = (count: number, one: string, many: string, two: string) => (count === 1 ? `ב${one}` : count === 2 ? `ב${two} ${many}` : `ב-${count} ${many}`)
const inMeetings = (count: number, say: Say) => say(`in ${plural(count, 'meeting')}`, inMany(count, 'פגישה אחת', 'פגישות', 'שתי'))

/** For whom, on what or by whom, and when: the largest part, as far as there is one. */
function largest(told: Told, row: Cell[], part: number, all: number) {
  const { first, title, say, timeOf } = told, words = title(row), share = part / all, size = clock(part)
  if (first.kind === 'weekday') return say(`, the most on ${words}s: ${size}`, `, הכי הרבה ב${words === 'Saturday' ? 'שבת' : `ימי ${HEBREW_DAYS[Number.isInteger(row[0]) ? Number(row[0]) : WEEKDAYS.indexOf(words)] ?? ''}`}: ${size}`)
  if (first.kind === 'day' || first.kind === 'week' || first.kind === 'month') {
    const time = timeOf(words), isWeek = first.kind === 'week'
    return time && say(`, the most ${isWeek ? 'in the week ' : ''}${time}: ${size}`, `, הכי הרבה ${isWeek ? 'בשבוע ' : ''}${time}: ${size}`)
  }
  if (!first.of || first.kind !== 'name' || NOWHERE.includes(words) || (first.of !== 'task' && isNameless(told))) return ''
  const who = nameOf(told, row), whose = first.of === 'person' ? say(`by ${who}`, `של ${who}`) : say(`for ${who}`, `עבור ${who}`)
  if (share < PART) return say(`, the most ${whose}: ${size}`, `, הכי הרבה ${whose}: ${size}`)
  return share >= 1 ? say(`, all of it ${whose}`, `, כולן ${whose}`) : share >= NEARLY ? say(`, nearly all of it ${whose}`, `, כמעט כולן ${whose}`) : share > MOST ? say(`, most of it ${whose}`, `, רובן ${whose}`) : say(`, ${size} of it ${whose}`, `, ${size} מהן ${whose}`)
}
const WEEKDAYS = Array.from({ length: 7 }, (_, i) => weekdayName(i)), NOWHERE = [NOBODY, 'No task', 'No names', 'Unknown', 'Other', 'All']

/** Of all hours, what is not for customers, and of all meetings, what still has no report. */
const APART: Record<string, [english: string, hebrew: string]> = { Internal: ['internal', 'פנימיות'], 'To report': ['not reported yet', 'עוד לא דווחו'] }

const ofHours: Line = told => {
  const { first, second, rows, main, has, cell, amount, total, title, name, times: [time], say } = told
  if (main?.kind !== 'hours' || !time) return ''
  const all = total(main.name), isList = first.name === 'Day' && (has('Comment') || has('Meeting')), [row] = rows
  if (!all) return ''
  const sum = say(clock(all), `${clock(all)} ${HOURS}`), count = isList ? Number(/^\d+/.exec(told.table.total[0])?.[0] ?? rows.length) : 0
  if (isList) return `${sum} ${has('Meeting') ? inMeetings(count, say) : say(`in ${plural(count, 'report')}`, inMany(count, 'דיווח אחד', 'דיווחים', 'שני'))} ${time}`
  const meetings = has('Meetings') ? total('Meetings') : null, begin = `${sum}${meetings ? ` ${inMeetings(meetings, say)}` : ''}`
  // Without any dimension the rows are what is for customers and what is not.
  const apart = first.of === 'kind' || first.name === 'State' ? rows.filter(row => APART[title(row)] && amount(row, main.name)) : null
  if (apart) return `${begin} ${time}${apart.map(row => say(`, ${clock(amount(row, main.name))} of it ${APART[title(row)][0]}`, `, ${clock(amount(row, main.name))} מהן ${APART[title(row)][1]}`)).join('')}`
  if (rows.length < 2) {
    const share = cell(row, 'Of all hours'), whose = first.kind !== 'name' || !first.of ? '' : first.of === 'person' ? say(` by ${name(title(row))}`, ` של ${name(title(row))}`) : say(` for ${name(title(row))}`, ` עבור ${name(title(row))}`)
    return `${begin}${whose} ${time}${typeof share === 'number' && share >= 1 ? say(`, ${Math.round(share)}% of all hours`, `, ${Math.round(share)}% מכל השעות`) : ''}`
  }
  // By two dimensions there are several rows of each.
  const groups = new Map<string, { row: Cell[]; minutes: number }>()
  rows.forEach((row, i) => { const key = second ? `${row[0]}\u0000${placeOf(told, row)}` : String(i), group = groups.get(key) ?? { row, minutes: 0 }; group.minutes += amount(row, main.name); groups.set(key, group) })
  const [top, next] = [...groups.values()].sort((a, b) => b.minutes - a.minutes)
  return `${begin} ${time}${next && top.minutes > next.minutes ? largest(told, top.row, top.minutes, all) : ''}`
}

/** What there is none of. A table that did not load has no columns either, and about that nothing is said. */
const NONE: Record<string, string> = {
  Hours: 'שעות', Reports: 'דיווחים', Meetings: 'פגישות', 'Meetings to report': 'פגישות שלא דווחו', Days: 'ימים', 'Days without a report': 'ימים בלי דיווח', 'Days with too few hours': 'ימים עם מעט מדי שעות',
  'Days that miss hours': 'ימים שחסרות בהם שעות', 'Days over the target': 'ימים מעבר ליעד', 'Days off': 'ימי חופש'
}
function none(title: string, say: Say, time = '') {
  const [what] = /^[^,]+?(?= by | for | with "|,|$)/.exec(title) ?? [''], hebrew = NONE[what]
  return hebrew && time ? say(`No ${what[0].toLowerCase()}${what.slice(1)} ${time}`, `אין ${hebrew} ${time}`) : ''
}

const LINES: Line[] = [ofBudgets, ofTwoTimes, ofDays, ofHours]
/** What the app says about a table by itself, or ''. question: the words of the person, for the language. */
export function sentenceOf(table: Table, question = ''): string {
  const isHebrew = /[א-ת]/.test(question), say: Say = (english, hebrew) => (isHebrew ? hebrew : english), at = table.title.lastIndexOf(', '), shape = shapeOf(table)
  const spans = (at < 0 ? '' : table.title.slice(at + 2)).split(' and ').map(words => spanOf(words, '')), year = spans[0]?.to.slice(0, 4) ?? '', times = spans.flatMap(span => (span ? [timeWords(span, say, question)] : []))
  if (!shape) { const text = table.head.length ? none(table.title, say, times[0]) : ''; return text && ending(text) }
  if (shape.threads || shape.mail || shape.first.name === 'Finding') return ''
  const told: Told = {
    ...shape, say, times, name: text => (/[\u0590-\u08ff]/.test(text) !== isHebrew ? named(text) : text),
    timeOf: words => { const span = year ? spanOf(words, year) : null; return span ? timeWords(span, say, question) : '' }
  }
  for (const line of LINES) { const text = line(told); if (text !== null) return text && ending(text.replace(/ {2,}/g, ' ').trim()) }
  return ''
}
