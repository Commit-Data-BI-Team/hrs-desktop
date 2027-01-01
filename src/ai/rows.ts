import dayjs from 'dayjs'
import type { EditRequest, ExactEdit } from '../reportEditDraft'
import { len, mins } from '../smartBatch'
import { aliasKey } from '../smartCustomerAliases'
import { customerRoutes, type Route } from '../smartLog'
import { DEFAULT_WORK_NOTE, plainText } from '../smartNote'
import { shift } from '../smartPlan'
import { LIST_MAX, oneMore, type ListRow } from '../smartRequest'
import type { VMeeting, VReport } from '../smartV2Types'
import type { Guess, Step, StepEdit, StepRow, Table } from './contract'
import { byNumber, type Facts } from './facts'
import { asksRandom, hoursOfEdit, namesHours, oddEdit, saidOfEach, timesOf, timesOfRows, type Times, untilLast, withoutDays } from './hours'
import { slip } from './names'

// From the step of an engine to what the app shows. Every value is checked here, and nothing is corrected silently: a mistake
// goes back to the engine once, in words. What is only doubtful the second time is shown to the person as a guess.

const words = (text: string) => plainText(text).normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
const isDay = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && dayjs(date).format('YYYY-MM-DD') === date
/** Reports are written for the last year and planned for some months. Everything else is a wrong year. */
const plausible = (date: string, today: string) => isDay(date) && date > shift(today, -400) && date < shift(today, 200)

const customerOf = (row: StepRow, { customers }: Facts) => customers.get(aliasKey(row.customer))
/** An older comment or a title is taken over with everything that the text of the facts cuts. */
const wholeOf = (comment: string, { whole }: Facts) => whole.get(comment.trim()) ?? whole.get(`${comment.trim()}…`) ?? comment.trim()

/** The same word, also with another ending or with a Hebrew letter such as ב or ה before it. */
function alike(a: string, b: string) {
  const bare = (word: string) => word.length > 3 ? word.replace(/^[ובכלמהש](?=\p{Script=Hebrew}{3})/u, '') : word
  return [[a, b], [bare(a), b], [a, bare(b)], [bare(a), bare(b)]].some(([x, y]) => {
    const short = Math.min(x.length, y.length), long = Math.max(x.length, y.length)
    let same = 0
    while (same < short && x[same] === y[same]) same++
    return same >= Math.min(short, Math.max(/\p{Script=Hebrew}/u.test(x) ? 3 : 4, short - 2)) && same >= long / 2
  })
}
/** "ומרגנית" says "מרגנית", too. */
const within = (heard: string, word: string) => heard === word || (heard.endsWith(word) && /^[ושבכלמה]{1,3}$/.test(heard.slice(0, -word.length)))
/** The words of a comment that nobody said: not the person, no meeting and no older report. */
function ownWords(comment: string, known: Set<string>) {
  return words(comment).filter(word => (word.length > 3 || /\p{N}/u.test(word)) && !known.has(word) && (/\p{N}/u.test(word) || ![...known].some(other => alike(word, other) || slip(word, other))))
}

type Heard = {
  /** Everything the person wrote in this conversation. */
  said: string
  /** The engine was told about its mistakes before. */
  again: boolean
  /** What of it is about the reports of this step. Before that it was about others, which are done. */
  lately?: string
  /** What of that came since the last step that is done. */
  now?: string
  /** What was looked up in this conversation. */
  tables?: Table[]
  /** The times that were named for the reports of the steps before. */
  earlier?: { from: string; to: string }[]
}
/** What is known about the words in a message. It is the same for all the rows of a step. */
function listener(facts: Facts, said: string, rows: StepRow[]) {
  const heard = new Set(words(said))
  const known = new Set([...heard, ...words([DEFAULT_WORK_NOTE, ...[...facts.meetings.values()].map(meeting => meeting.subject),
    ...[...facts.reports.values(), ...facts.draft].map(report => report.comment)].join(' '))])
  const names = new Map<string, Set<string>>(), served = new Set(rows.map(row => byNumber(facts.tasks, 't', row.task)?.customerName ?? customerOf(row, facts)))
  return {
    missing: (text: string) => words(text).filter(word => !heard.has(word) && ![...heard].some(other => within(other, word))),
    own: (comment: string) => ownWords(comment, known),
    /** The customers that are named in these words. */
    named(text: string) {
      const found = names.get(text) ?? new Set(customerRoutes(text, facts.routes).map(route => route.customerName))
      names.set(text, found)
      return found
    },
    /** There is a row for this customer. */
    served: (name: string) => served.has(name)
  }
}

// What can be read in the words of one report without an engine, only to notice when its row says something else. Whatever is not certain says nothing.
const DAY_WORDS: [RegExp, number][] = [[/(?<!\p{L})(?:today|היום|this\s+morning|הבוקר)(?!\p{L})/giu, 0], [/(?<!\p{L})(?:(?<!before\s)yesterday|[וב]?אתמול)(?!\p{L})/giu, -1], [/(?<!\p{L})(?:day\s+before\s+yesterday|שלשום)(?!\p{L})/giu, -2]]
const MANY_DAYS = /week|month|every|each|all|gap|except|same|like|since|until\s+(?:today|yesterday)|שבוע|חודש|כל|חוץ|למעט|כמו|אותו|ימים|עד\s+(?:היום|אתמול)|ומ?(?:אתמול|היום)/iu
/** The one day in these words, or ''. */
function dayIn(said: string, today: string): string {
  if (MANY_DAYS.test(said)) return ''
  const near = DAY_WORDS.flatMap(([word, back]) => [...said.matchAll(word)].map(() => shift(today, back)))
  const dates = [...said.matchAll(/(?<![\d:.\/-])(\d{1,2})[.\/](\d{1,2})(?:[.\/](?:20)?(\d\d))?(?![\d:.\/-])/g)].filter(m => Number(m[2]) > 0 && Number(m[2]) < 13 && Number(m[1]) > 0 && Number(m[1]) < 32)
    .map(m => `${m[3] ? '20' + m[3] : ''}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`)
  if (near.length + dates.length !== 1) return ''
  return near[0] ?? (dates[0].length > 6 ? dates[0] : [0, -1].map(n => `${Number(today.slice(0, 4)) + n}${dates[0]}`).find(day => day <= shift(today, 45)) ?? '')
}
/** The one pair of hours in these words, as a test for the times of a row. "6 to 8" can be in the evening. */
function clockIn(said: string): ((from: string, to: string) => boolean) | null {
  const pairs = [...said.matchAll(/(?<![\d:.\/-])(\d{1,2})(?::(\d\d))?\s*(?:[-–—]|to|until|till|עד)\s*(\d{1,2})(?::(\d\d))?(?![\d:.\/-]|\s*(?:h|שעות|%))/giu)]
  if (pairs.length !== 1) return null
  const [, h1, m1, h2, m2] = pairs[0], fits = (at: string, h: string, m: string | undefined) => [0, 12].some(more => mins(at) % 1440 === (Number(h) * 60 + more * 60 + Number(m ?? 0)) % 1440)
  return Number(h1) > 24 || Number(h2) > 24 ? null : (from, to) => fits(from, h1, m1) && fits(to, h2, m2)
}
/** These words mean the task of another report. */
const REFERS = /(?<!\p{L})(?:like|same|too|also|again|as\s+well|ditto|[וב]?כמו|ו?גם|ו?שוב|[בו]?אות[והםן]|כנ"ל)(?!\p{L})/iu
/** A word beside the day and the hours, so somebody or something may be named. */
const nameIn = (said: string) => !!aliasKey(said.replace(MANY_DAYS, ' ').replace(/\d+/g, ' ')).split(' ').some(word => word.length > 1 && !IDLE.has(word))
const IDLE = new Set('today yesterday tomorrow היום אתמול שלשום מחר from to until till and then the at on in for hours hour am pm מ עד ואז גם של שעות שעה בבוקר בצהריים בערב morning afternoon evening noon day יום חצי half whole מלא שלם sunday monday tuesday wednesday thursday friday saturday ראשון שני שלישי רביעי חמישי שישי שבת'.split(' '))

/** What the person has to look at in a row: what the engine says it added, and what the app doubts. */
function guessesOf(row: StepRow, task: Route | undefined, times: Times | null, facts: Facts, listen: ReturnType<typeof listener>) {
  const named = listen.named(row.said), [only, ...others] = named, doubt: Guess[] = []
  // A name can be written in a way that only the engine understands. So one that the app knows is a contradiction only when it stands alone and got no row.
  const shared = words(only ?? '').filter(word => words(row.said).some(said => within(said, word))), both = shared.length > 0 && shared.every(word => words(task?.customerName ?? '').some(other => other === word))
  if (task && only && !others.length && !both && !listen.served(only) && !listen.named(row.comment).has(only)) doubt.push('task')
  if (listen.own(row.comment).length) doubt.push('comment')
  // The only task of a customer who was named is no guess.
  const sure = task && named.has(task.customerName) && facts.routes.filter(route => route.customerName === task.customerName).length === 1
  // Nobody said this report, and it is none of the draft that stays: all of it is to be looked at.
  const stays = facts.draft.some(old => old.date === row.date && old.routeId === (task?.id ?? '') &&
    (times?.from ? old.from === times.from && old.to === times.to : old.durationMinutes === times?.minutes || mins(old.to) - mins(old.from) === times?.minutes))
  const unsaid: Guess[] = (row.said.trim() ? listen.missing(row.said).length : !stays) ? ['day', 'task', 'hours'] : []
  if (task && !row.meeting && row.said.trim() && !named.size && !REFERS.test(row.said) && !nameIn(row.said) && !facts.draft.some(old => old.routeId === task.id)) unsaid.push('task')
  const day = dayIn(row.said, facts.today), clock = clockIn(row.said)
  if (day && day !== row.date) unsaid.push('day')
  // "At random hours between 10 and 16" names no report from ten to four.
  if (clock && !asksRandom(row.said) && (times?.from ? !clock(times.from, times.to) : row.from && clockIn(withoutDays(row.said)))) unsaid.push('hours')
  return { named, doubt, all: [...new Set([...row.guessed.filter(what => what !== 'task' || !sure), ...doubt, ...unsaid])] }
}

const list = (mistakes: string[]) => mistakes.length ? ['The app cannot take this step:', ...mistakes.slice(0, 12).map(text => `- ${text}`),
  'Give the whole step again without these mistakes. If something is really open, ask the person.'].join('\n') : ''

/** What is wrong with a report, a change or an edit, in words for the engine, or ''. */
export function wrongRows(step: Step, facts: Facts, { said, again, lately = said, now, tables, earlier }: Heard): string {
  if (step.kind === 'edit') return list(step.edits.flatMap((edit, i) => wrongEdit(edit, i, step.edits, facts, { said, again })))
  if (step.kind !== 'report' && step.kind !== 'change') return ''
  if (step.kind === 'report' && facts.draft.length) return list(['There is a draft on the screen. Answer with "change" and give all its rows as they are after this message, together with new ones.'])
  if (step.kind === 'change' && !facts.draft.length) return list(['There is no draft on the screen. Use "report" for new reports and "edit" for reports that HRS has.'])
  if (step.rows.length > LIST_MAX) return list([`These are ${step.rows.length} reports. The app takes ${LIST_MAX} at once.`])
  const meetings = step.rows.map(row => byNumber(facts.meetings, 'm', row.meeting)), hours = timesOfRows(step, meetings, facts, { said: lately, now, tables, earlier })
  const listen = listener(facts, said, step.rows), mistakes: string[] = [], timed: { i: number; date: string; from: string; to: string }[] = [], used = new Map<VMeeting, number>()
  step.rows.forEach((row, at) => {
    const i = at + 1, bad = (text: string) => mistakes.push(`Row ${i}: ${text}`)
    const task = byNumber(facts.tasks, 't', row.task), meeting = meetings[at], times = hours[at]
    if (!plausible(row.date, facts.today)) bad(`${row.date || 'an empty date'} is no day to report on. Today is ${facts.today}.`)
    if (!times) bad(row.from || row.to || row.minutes ? `the times ${row.from || '?'}-${row.to || '?'} with ${row.minutes} minutes do not fit. The end is after the start on the same day.` : 'it has no hours. Give from and to, or minutes.')
    else if (times.from) {
      // Two rows of the draft can lie over each other already, because the app put them there on a full day.
      const drafted = ({ date, from, to }: Omit<typeof timed[number], 'i'>) => facts.draft.some(old => old.date === date && old.from === from && old.to === to)
      const other = timed.find(o => o.date === row.date && o.from < times.to && times.from < o.to && !(drafted(o) && drafted({ date: row.date, from: times.from, to: times.to })))
      if (other && !again) bad(`${times.from}-${times.to} overlaps row ${other.i} (${other.from}-${other.to}) on ${row.date}. If the person really said so, ask.`)
      timed.push({ i, date: row.date, from: times.from, to: times.to })
    }
    if (row.task && !task) bad(`${row.task} is no task of the facts.`)
    if (row.meeting && !meeting) bad(`${row.meeting} is no meeting of the facts.`)
    if (meeting) {
      if (meeting.date !== row.date) bad(`the meeting ${row.meeting} is on ${meeting.date}.`)
      if (used.has(meeting)) bad(`the meeting ${row.meeting} is row ${used.get(meeting)} already.`)
      used.set(meeting, i)
    }
    // From here on it is told once. After that the person sees it on the row.
    if (again) return
    if (!task && row.customer && !customerOf(row, facts)) bad(`"${row.customer}" is no customer of the facts. Write the name exactly as it is there, or ask who is meant.`)
    if (step.kind === 'report' && !row.said.trim()) bad('"said" is empty. Copy the words of the person that this report comes from.')
    const missing = listen.missing(row.said)
    if (missing.length) bad(`"said" is not in the message: ${missing.slice(0, 5).join(', ')}. Copy the words of the person.`)
    const { named, doubt } = guessesOf(row, task, times, facts, listen)
    if (task && doubt.includes('task')) bad(`the person said "${row.said}", which names ${[...named][0]}. ${row.task} is a task of ${task.customerName}.`)
    if (doubt.includes('comment') && !row.guessed.includes('comment')) bad(`the comment has words that the person did not say: ${listen.own(row.comment).slice(0, 5).join(', ')}. Use their words. Only if they asked you to write it, put "comment" in guessed.`)
  })
  return list(mistakes)
}

function wrongEdit(edit: StepEdit, at: number, all: StepEdit[], facts: Facts, { said, again }: Heard): string[] {
  const report = byNumber(facts.reports, 'r', edit.report), mistakes: string[] = [], bad = (text: string) => mistakes.push(`Edit ${at + 1}: ${text}`)
  if (!report) return [`Edit ${at + 1}: ${edit.report || 'an empty number'} is no report of the facts. Look for it, or ask which one is meant.`]
  if (all.findIndex(other => byNumber(facts.reports, 'r', other.report) === report) < at) bad(`${edit.report} is in this step twice.`)
  if (edit.remove) return mistakes
  if (edit.date && !plausible(edit.date, facts.today)) bad(`${edit.date} is no day to report on. Today is ${facts.today}.`)
  if (edit.task && !byNumber(facts.tasks, 't', edit.task)) bad(`${edit.task} is no task of the facts.`)
  if (edit.from && edit.to && !timesOf(edit)) bad(`the times ${edit.from}-${edit.to} do not fit. The end is after the start on the same day.`)
  if (!again && oddEdit(edit, report, said)) bad(`${edit.from || '?'}-${edit.to || '?'} are no random hours of a workday. They begin on a quarter of an hour, such as 10:15, and lie between 09:00 and 18:00.`)
  if (!edit.from && !edit.to && !edit.minutes && !edit.task && !edit.comment.trim() && (!edit.date || edit.date === report.date)) bad(`nothing changes in ${edit.report}.`)
  return mistakes
}

/** The rows of a report or a change, as every other list of the app has them. */
export function rowsOf(step: Step, facts: Facts, said: string, { lately = said, now, tables, earlier }: Pick<Heard, 'lately' | 'now' | 'tables' | 'earlier'> = {}): ListRow[] {
  const listen = listener(facts, said, step.rows), meetings = step.rows.map(row => byNumber(facts.meetings, 'm', row.meeting)), hours = timesOfRows(step, meetings, facts, { said: lately, now, tables, earlier })
  // Several reports of a day stand one behind the other (newBatch). At random hours each of them is drawn.
  const drawn = asksRandom(lately) ? { turn: undefined } : {}
  return step.rows.map((row, i): ListRow => {
    const meeting = meetings[i], times = hours[i]!
    const task = byNumber(facts.tasks, 't', row.task), customer = task?.customerName ?? customerOf(row, facts)
    const own = facts.routes.filter(route => route.customerName === customer), route = task ?? (own.length === 1 ? own[0] : undefined)
    const guessed = guessesOf(row, task, times, facts, listen).all, open = !route || guessed.includes('task')
    return {
      date: row.date, from: times.from, to: times.to, comment: wholeOf(row.comment, facts) || meeting?.subject.trim() || DEFAULT_WORK_NOTE, routeId: route?.id ?? '', defaultHours: false,
      ...(!times.from ? { durationMinutes: times.minutes, ...drawn } : times.chosen ? { suggested: true, loose: true } : {}),
      ...(oneMore(row.said, row.comment) ? { more: true } : {}),
      // The tasks of this customer are offered above the list as long as it is not certain which one is meant.
      ...(open && customer ? { customerName: customer, candidateIds: own.map(({ id }) => id) } : {}),
      ...(!customer && row.customer.trim() ? { aliasSource: row.customer.trim() } : {}),
      ...(meeting?.key ? { meeting: meeting.key } : {}),
      ...(guessed.length ? { guessed } : {})
    }
  }).sort((a, b) => a.date.localeCompare(b.date) || (a.from || '~').localeCompare(b.from || '~'))
}

/**
 * A change leaves a guess where it was, unless what was guessed is another one now. Times that the app drew are still its own,
 * and on another day it looks for a place again. named: the words of the change say the hours of this row.
 */
export function keepGuesses(was: ListRow[], rows: ListRow[], named: (row: ListRow) => boolean = () => false): ListRow[] {
  const same: Record<Guess, (a: ListRow, b: ListRow) => boolean> = {
    day: () => true, task: (a, b) => a.routeId === b.routeId, comment: (a, b) => a.comment === b.comment,
    hours: (a, b) => a.from === b.from && a.to === b.to && a.durationMinutes === b.durationMinutes
  }
  const at = (a: ListRow, b: ListRow) => a.date === b.date && same.hours(a, b)
  return rows.map(row => {
    const kept = was.filter(old => old.date === row.date).flatMap(old => (old.guessed ?? []).filter(what => same[what](old, row) && old.routeId === row.routeId))
    const guessed = [...new Set([...row.guessed ?? [], ...kept])], here = was.filter(old => row.from && at(old, row))
    // It had this task and these hours on a day where it is no more.
    const gone = here.length || !row.from || named(row) ? [] : was.filter(old => same.hours(old, row) && same.task(old, row) && !rows.some(other => at(old, other)))
    const marks = Object.fromEntries((['suggested', 'loose', 'fixed', 'more'] as const).filter(mark => row[mark] || [...here, ...gone].some(old => old[mark])).map(mark => [mark, true]))
    const next: ListRow = { ...row, ...(guessed.length ? { guessed } : {}), ...marks }
    return gone.some(old => old.suggested) ? { ...next, from: '', to: '', durationMinutes: len(row), suggested: undefined, loose: undefined } : next
  })
}

const optionOf = (route?: Route) => !route ? '' : route.taskValue.startsWith('pm-mission:') ? route.taskValue : `hrs:${route.taskId}`
/**
 * The edits of HRS reports, one request for each day. HRS keeps a report on its day, so one that moves becomes a row of the
 * draft, and the old one is removed once that is saved. asked: everything that the person wrote about this request.
 */
export function editsOf(step: Step, facts: Facts, said: string, asked = said): { rows: ListRow[]; requests: EditRequest[] } {
  const rows: ListRow[] = [], days = new Map<string, ExactEdit[]>()
  const count = (date: string) => [...facts.reports.values()].filter(report => report.date === date).length
  // "Change the meeting with Northwind to 19-20": another customer can stand in the comment of the report.
  const about = saidOfEach(asked, facts, step.edits.flatMap((edit, of) => {
    const { taskId, routeId, date } = byNumber(facts.reports, 'r', edit.report) as VReport, task = byNumber(facts.tasks, 't', edit.task)
    const known = facts.routes.filter(route => route.taskId === taskId), own = known.some(({ id }) => id === routeId)
    const names = [...known.map(route => own && route.id !== routeId ? { customer: route.customerName, task: routeId } : { customer: route.customerName, task: route.id, route }), ...(task ? [{ customer: task.customerName, task: task.id, route: task }] : [])]
    return [date, ...(edit.date && edit.date !== date ? [edit.date] : [])].flatMap(date => (names.length ? names : [{ customer: '', task: '' }]).map(name => ({ of, date, ...name })))
  }), step.edits.map(edit => timesOf(edit)))
  for (const [i, edit] of step.edits.entries()) {
    const report = untilLast(byNumber(facts.reports, 'r', edit.report) as VReport), task = byNumber(facts.tasks, 't', edit.task), comment = wholeOf(edit.comment, facts)
    const was = { at: report.at, of: count(report.date), taskId: report.taskId, minutes: report.durationMinutes ?? 0, comment: report.comment }
    const words = about(i), hours = hoursOfEdit(edit, report, words)
    if (!edit.remove && edit.date && edit.date !== report.date) {
      const minutes = hours.minutes || was.minutes, routeId = task?.id ?? report.routeId
      const from = hours.from || (hours.to && hours.minutes ? '' : report.from), to = hours.to || (hours.from && !hours.minutes ? report.to : '')
      const moved = timesOf({ from, to, minutes }) ?? timesOf({ from, to: '', minutes }) ?? { from: '', to: '', minutes }
      // On the new day a length that does not end by six is placed like any other.
      const times = !hours.from && !hours.to && moved.to > '18:00' && report.to <= '18:00' ? { from: '', to: '', minutes } : moved
      rows.push({ date: edit.date, from: times.from, to: times.to, comment: comment || report.comment || DEFAULT_WORK_NOTE, routeId, defaultHours: false,
        ...(!times.from ? { durationMinutes: times.minutes } : namesHours(times, words, true) ? {} : { loose: true }), ...(!routeId && report.candidateIds ? { candidateIds: report.candidateIds } : {}), moved: { date: report.date, was } })
      continue
    }
    const edited = hours.from || hours.to ? timesOf({ from: hours.from || (hours.minutes ? '' : report.from), to: hours.to || (hours.minutes ? '' : report.to), minutes: hours.minutes }) : null
    const exact: ExactEdit = edit.remove ? { was, remove: true, from: '', to: '', minutes: 0, comment: '', option: '' }
      : { was, ...hours, comment, option: optionOf(task), ...(edited && !namesHours(edited, words) ? { loose: true } : {}) }
    days.set(report.date, [...days.get(report.date) ?? [], exact])
  }
  // What is removed comes last, because the places of the others change with it.
  return { rows, requests: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, exact]) =>
    ({ date, instruction: said, selector: '', exact: exact.sort((a, b) => Number(!!a.remove) - Number(!!b.remove)) })) }
}
