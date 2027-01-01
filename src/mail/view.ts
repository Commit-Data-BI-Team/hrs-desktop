import type { AiProblem, EngineId } from '../ai/contract'
import { SERVICES, stays } from '../ai/engines'
import { problemText } from '../ai/words'
import type { DuoState } from '../logOverview'
import { plural } from '../monthModel'
import { failed, plainMessage } from '../plainWords'
import { detectReportIntent } from '../reportEditDraft'
import { dayInIsrael } from '../sharedProjects'
import { APPROVE } from '../shell'
import { leaveRequest } from '../smartAbsence'
import { SOME_DAY } from '../smartDayLists'
import { plainText } from '../smartNote'
import { parseSmartTime } from '../smartTime'
import { farDay } from '../teamView'
import type { MailMove, MailState, MailStep, MailTask, MicrosoftProblem } from './contract'
import type { Reading } from './reading'

// The order and the words of what Botti knows of the mail: no React, no clock and no network. Moments are ISO times in UTC, days are YYYY-MM-DD in Israel.

const NEAR: Record<number, string> = { [-1]: 'yesterday', 0: 'today', 1: 'tomorrow' }
const daysUntil = (date: string, today: string) => Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000)
const dayName = (date: string, today: string) => NEAR[daysUntil(date, today)] ?? farDay(date, today)
/** "today", "yesterday" or "Wed 23 Dec". */
export const whenText = (at: string, today: string) => dayName(dayInIsrael(at), today)

/** 0: the day is over. 1: today. 2: within a week. 3: later, or nobody said until when. */
function rank(due: string, today: string) {
  if (!due) return 3
  const days = daysUntil(due, today)
  return days < 0 ? 0 : days === 0 ? 1 : days < 7 ? 2 : 3
}
const owes = (task: MailTask) => task.state === 'open' && !task.answered
const since = (task: MailTask) => (task.state === 'waiting' && task.answered) || task.asked
const last = (task: MailTask) => task.moves[task.moves.length - 1]?.at ?? task.asked
/** The most urgent first: what is late, what is due today, what is due this week, and then who has waited longest for an answer.
 *  Those who got one know that something is coming, so they stand behind the others. */
const byUrgency = (today: string) => (a: MailTask, b: MailTask) => {
  const first = rank(a.due, today)
  return first - rank(b.due, today) || (first < 3 ? a.due.localeCompare(b.due) : 0) || Number(owes(b)) - Number(owes(a)) || since(a).localeCompare(since(b)) || a.id.localeCompare(b.id)
}
/** The three lists. kept: what was just ticked or hidden. It stays at its place until the next press, so that it can be taken back there. */
export function groupsOf(tasks: MailTask[], today: string, kept = '') {
  const open: MailTask[] = [], waiting: MailTask[] = [], done: MailTask[] = []
  for (const task of tasks) {
    const { state } = task, mark = task.id === kept ? '' : task.mark
    if (mark === 'done' || (!mark && state === 'done')) done.push(task)
    else if (!mark) (state === 'open' ? open : waiting).push(task)
  }
  open.sort(byUrgency(today))
  waiting.sort(byUrgency(today))
  done.sort((a, b) => last(b).localeCompare(last(a)) || a.id.localeCompare(b.id))
  return { open, waiting, done }
}
/** Where the keyboard goes on when `id` leaves its list: the next one, or the one before it at the end. */
export const nextOf = (ids: string[], id: string) => ids[ids.indexOf(id) + 1] ?? ids[ids.indexOf(id) - 1] ?? ''

/** Until when. late: that day is over, and it is still the person who has to do something. */
export function dueOf({ due, state, mark }: MailTask, today: string): { text: string; late: boolean } | null {
  if (!due || state === 'done' || mark === 'done') return null
  const over = due < today
  return { text: `${over ? 'Was due' : 'Until'} ${dayName(due, today)}`, late: over && state === 'open' }
}
/** Did the person answer? Behind a finished task: who says that it is finished. short: for a narrow list. silent: the other side has heard nothing.
 *  A line has one date, and that is until when. Only without it there is room for the day of the answer. */
export function answerOf({ kind, state, mark, asked, answered, due }: MailTask, today: string): { text: string; short: string; silent: boolean } | null {
  const said = (text: string, short = text) => ({ text, short, silent: false }), when = due ? '' : ` ${whenText(answered, today)}`
  if (mark === 'done') return said('You ticked it off')
  if (state === 'done') return said('Settled in the thread')
  if (state === 'open' && kind === 'promise') return said('You said you would', 'You promised')
  if (answered) return said(`You answered${when}`, `Answered${when}`)
  if (state === 'open') return { text: 'You have not answered', short: 'Not answered', silent: true }
  return due ? null : said(`Since ${whenText(asked, today)}`)
}

export type Move = { who: string; mine: boolean; when: string }
const MOVES = 4, LAST_MOVES = 2
/** Who wrote when, oldest first. A long thread shows how it began and how it ended, and says how many came between. */
export function movesOf(moves: MailMove[], today: string, all = false): { first: Move[]; more: number; last: Move[] } {
  const told = moves.map(({ at, who, mine }): Move => ({ who: mine ? 'You' : who, mine, when: whenText(at, today) })), long = !all && told.length > MOVES
  return long ? { first: told.slice(0, 1), more: told.length - 1 - LAST_MOVES, last: told.slice(-LAST_MOVES) } : { first: told, more: 0, last: [] }
}
const PEOPLE = 5
/** Who else is in the thread. One name more than fits takes the room of "and 1 more", so it is told as well. */
export function peopleOf(who: string, people: string[]) {
  const others = people.filter(name => name !== who)
  return others.length > PEOPLE + 1 ? { names: others.slice(0, PEOPLE), more: others.length - PEOPLE } : { names: others, more: 0 }
}

const leftText = (left: number) => `${plural(left, 'mail thread')} ${left === 1 ? 'was' : 'were'} not read`

/** What a reading does right now. The count stands apart, because it changes all the time and nobody wants to hear it. waits: for the person. */
export function stepText({ at, done, of }: MailStep, duo: DuoState): { text: string; count: string; waits: boolean } {
  const doing = (text: string, count = '') => ({ text: count ? text : `${text}…`, count, waits: false })
  if (duo === 'push') return { text: APPROVE, count: '', waits: true }
  if (duo === 'call') return { text: 'Answer the phone call.', count: '', waits: true }
  if (at === 'permission') return { text: 'Waiting for your OK at Microsoft…', count: '', waits: true }
  if (at === 'sign-in') return doing('Signing in to Microsoft')
  return at === 'mail' ? doing('Reading mail', of ? `, ${done} of ${of} threads` : '') : doing('Finding tasks in your mail', of ? `, ${done} of ${of}` : '')
}
/** Why it takes so long, when it does. */
export const slowText = ({ slow }: MailStep, engine: EngineId | null) => (slow && toOf(engine) ? `Your plan at ${toOf(engine)} allows only a little per minute, so this takes some minutes.` : '')
/** What a line of the sign-in says about Duo. It is the sign-in of the calendar, so these are the lines that App.tsx knows. */
export function duoAfter(line: string, now: DuoState): DuoState {
  if (/duo passcode accepted/i.test(line)) return 'passcode'
  if (/duo phone call request confirmed|waiting for duo phone call approval/i.test(line)) return 'call'
  if (/duo push request confirmed|waiting for duo approval (?:on|in)\b|open duo mobile manually/i.test(line)) return 'push'
  return /after duo (?:approval|redirect)|access token|token request/i.test(line) ? null : now
}

export type MailProblem = { microsoft: MicrosoftProblem; why: string } | { ai: AiProblem; engine: EngineId }
/** What an engine said is over when another one is connected. */
export const problemFor = (problem: MailProblem | null, engine: EngineId | null) => problem && 'ai' in problem && problem.engine !== engine ? null : problem
/** It can be over the next time without anybody doing something about it. A wrong password is not, and trying it again and again locks an account. */
export const passes = (problem: MailProblem) => 'ai' in problem ? !stays(problem.ai) : ['chrome', 'busy', 'late', 'network', 'other'].includes(problem.microsoft)

/** read: try again, or go on. ask: Microsoft asks for the permission. sign-in and engine: their places in Settings. */
export type Help = 'read' | 'ask' | 'sign-in' | 'engine'
/** What did not happen, why ('' when nobody knows), and the one press that helps with its words. */
export type Told = { what: string; why: string; help: Help; press: string }
const AGAIN = 'Try again', SETTINGS = 'Open Settings'
/** Who gets what is sent there. */
const toOf = (engine: EngineId | null) => (engine && engine !== 'local' ? SERVICES[engine].to : '')
/** The computer keeps the key of the list, and asks for it once in every run of the app. Nobody knows who read the mail before, so it says who gets it now. */
const locked = (engine: EngineId): Told => ({
  what: 'The tasks from your mail are locked', why: `This computer did not give HRS the key for them. Quit HRS, open it again and allow it. Reading again sends your mail to ${toOf(engine)}.`, help: 'read', press: 'Read my mail again'
})
/** Somebody who never saved a sign-in gets `user` or `password`, too, and `duo` can be a wrong passcode. */
const MICROSOFT: Record<Exclude<MicrosoftProblem, 'other'>, [why: string, help: Help, press: string, what?: string]> = {
  user: ['Your Microsoft user name is missing or wrong.', 'sign-in', SETTINGS],
  password: ['Your Microsoft password is missing, wrong or expired.', 'sign-in', SETTINGS],
  duo: ['The sign-in was not approved in Duo.', 'read', AGAIN],
  chrome: ['The sign-in needs Google Chrome, and that did not work. Check that it is installed.', 'read', AGAIN],
  permission: ['Microsoft asks for it in its own window.', 'ask', 'Give permission…', 'Reading your mail needs your permission'],
  admin: ['An administrator of your organization has to allow this first. It cannot be done here.', 'read', AGAIN],
  declined: ['You declined at Microsoft.', 'ask', 'Ask again…'],
  busy: ['Microsoft is busy right now.', 'read', AGAIN],
  late: ['Microsoft did not answer in time.', 'read', AGAIN],
  network: ['There is no connection to Microsoft. Check your internet.', 'read', AGAIN]
}
/** read and left: what is there all the same. quiet: the reading began by itself, so nobody was asked for anything. */
export function problemOf(problem: MailProblem, { read, left }: Pick<MailState, 'read' | 'left'>, quiet = false): Told {
  const missing = left ? leftText(left) : `${read ? 'New' : 'Your'} mail was not read`
  if ('microsoft' in problem) {
    // Microsoft wanted the password or an approval in Duo. Both come with a press.
    if (problem.microsoft === 'duo' && quiet) return { what: 'New mail waits for your Microsoft sign-in', why: '', help: 'read', press: 'Read my mail' }
    if (problem.microsoft === 'other') return { what: missing, why: failed('', problem.why).trim(), help: 'read', press: AGAIN }
    const [why, help, press, what = missing] = MICROSOFT[problem.microsoft]
    // Often it is another sign-in that has to end first, and then the program says so.
    return { what, why: problem.microsoft === 'busy' ? plainMessage(problem.why, why) : why, help, press }
  }
  // There are no documents here, so an answer about them is one that could not be used.
  const ai = problem.ai === 'file' ? 'form' : problem.ai, told = { what: missing, why: `${problemText(ai, problem.engine)}.` }
  return stays(ai) ? { ...told, help: 'engine', press: SETTINGS } : { ...told, help: 'read', press: AGAIN }
}

/** The service that read the mail until now, while another one is in use for which the person did not press yet. Nothing goes to that one by itself. */
export const readBefore = ({ state, agreed }: Pick<Reading, 'state' | 'agreed'>, engine: EngineId | null) =>
  engine && state?.read && state.engine && state.engine !== engine && agreed !== engine ? state.engine : undefined
/** doing: a reading and what it asks for. before: the permission, also for a service that did not read the mail until now. why: what kept it from being read, with the ways to go on. */
export type Say = { as: 'doing' } | { as: 'before'; was?: EngineId } | ({ as: 'why' } & Told)
/** What there is to say of the mail below a question: a reading, and what it waits for. null: nothing. */
export function sayOf({ state, step, quiet, asked, problem, agreed }: Reading, engine: EngineId): Say | null {
  if (step) return quiet ? null : { as: 'doing' }
  if (!state || !asked) return null
  const was = readBefore({ state, agreed }, engine)
  if (state.locked && !problem) return { as: 'why', ...locked(engine) }
  if (was) return { as: 'before', was }
  return problem ? { as: 'why', ...problemOf(problem, state, quiet) } : state.read ? null : { as: 'before' }
}
/** How a question goes on after a problem: with what is there. */
export const withoutText = ({ read, left }: Pick<MailState, 'read' | 'left'>) => `Go on without ${left ? 'the rest' : read ? 'new mail' : 'mail'}`

const PUT_IN_FRONT = /^(?:\s*(?:(?:re|fwd?|השב|תשובה|העבר|הועבר|העברה)\s*(?:\[\d+\])?\s*:|\[ext(?:ernal)?\]))+/iu
/** A subject without what mail programs put in front of it. */
export const subjectOf = (subject: string) => plainText(subject).replace(PUT_IN_FRONT, '').trim()

const HEBREW = /[א-ת]/
/** "Dana" of "Dana Levi" and of "Levi, Dana (Contoso)". An address is no name. */
function firstName(who: string) {
  const [name, given] = who.replace(/[([].*$/, '').split(',')
  return who.includes('@') ? '' : (given ?? name).trim().split(/\s+/)[0]
}
/** "Offer" alone says little in a report, "Offer for Dana" says enough. */
function withName(about: string, name: string) {
  if (!about || !name || about.includes(name) || about.split(/\s+/).length > 2) return about
  return HEBREW.test(about) ? `${about} ל${HEBREW.test(name) ? '' : '-'}${name}` : `${about} for ${name}`
}
/** No figures and no days, which Smart Log would take for those of the report. */
const onlyWords = (text: string) => !!text && !/[^\p{L}\p{M}\s'’"״׳.,&/-]/u.test(text) && !SOME_DAY.test(text)
/** A sentence for Smart Log: the customer, what it was about and the day, so that only the hours are missing at its end.
 *  What it was about is the subject, or the task itself when Smart Log would misread the subject: "Delete the old report", "Meeting on Monday at 10:00". */
export function logWords({ subject, todo, who }: MailTask, customer: string, today: string) {
  const line = (about: string, note = '') => [customer, about, HEBREW.test(about || note || customer) ? 'היום' : 'today'].filter(Boolean).join(' ') + note
  const safe = (text: string) => detectReportIntent(text, today).kind === 'create' && parseSmartTime(text, today).durationMinutes === null && !leaveRequest(text)
  let about = subjectOf(subject)
  if (customer && about.toLowerCase().startsWith(customer.toLowerCase())) about = about.slice(customer.length).replace(/^[\s:,|·–—-]+/, '')
  const lines = [withName(about, firstName(who)), todo.replace(/[.\s]+$/, '')].filter(onlyWords).map(text => line(text))
  // Behind "note:" figures and days stay as they are. It comes last, because hours typed at the end would fall into the note.
  if (about) lines.push(line('', `, ${HEBREW.test(about) ? 'הערה' : 'note'}: ${about}`))
  return lines.find(safe) ?? line('')
}
