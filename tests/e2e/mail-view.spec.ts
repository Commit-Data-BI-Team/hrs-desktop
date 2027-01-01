import { expect, test } from '@playwright/test'
import type { AiProblem, EngineId } from '../../src/ai/contract'
import type { MailMove, MailState, MailStep, MailTask, MicrosoftProblem } from '../../src/mail/contract'
import type { Reading } from '../../src/mail/reading'
import { answerOf, dueOf, duoAfter, groupsOf, logWords, movesOf, nextOf, passes, peopleOf, problemOf, sayOf, slowText, stepText, subjectOf, whenText, withoutText } from '../../src/mail/view'
import { read, show, THURSDAY as TODAY } from './sentences'

// The order and the words of the tasks out of the mail. No window, no clock and no mail: everything here is invented.

const task = (id: string, patch: Partial<MailTask> = {}): MailTask => ({
  id, todo: 'Send the new offer', quote: '', subject: 'Offer', who: 'Dana Levi', people: [], domains: ['contoso.example'],
  asked: '2026-12-20T08:00:00Z', due: '', kind: 'do', state: 'open', answered: '', moves: [], mark: '', ...patch
})
const ids = (tasks: MailTask[]) => tasks.map(({ id }) => id)
const move = (at: string, who = ''): MailMove => ({ at, who: who || 'Ada Example', mine: !who })

test('the most urgent stands first: late, today, this week, then who has waited longest for an answer', () => {
  const tasks = [
    task('answered long ago', { asked: '2026-12-10T08:00:00Z', answered: '2026-12-11T08:00:00Z' }), task('owed for a day', { asked: '2026-12-23T08:00:00Z' }), task('due in two weeks', { due: '2027-01-07', asked: '2026-12-22T08:00:00Z' }),
    task('due on Sunday', { due: '2026-12-27' }), task('owed for a week', { asked: '2026-12-17T08:00:00Z' }), task('due today', { due: TODAY }), task('late by a day', { due: '2026-12-23' }), task('late by a week', { due: '2026-12-17' }),
    task('due tomorrow, answered', { due: '2026-12-25', answered: '2026-12-21T08:00:00Z' })
  ]
  expect(ids(groupsOf(tasks, TODAY).open)).toEqual(['late by a week', 'late by a day', 'due today', 'due tomorrow, answered', 'due on Sunday', 'owed for a week', 'due in two weeks', 'owed for a day', 'answered long ago'])
  expect(ids(groupsOf([...tasks].reverse(), TODAY).open)).toEqual(ids(groupsOf(tasks, TODAY).open))
})

test('every task stands in one group, a hidden one in none, and what was just ticked stays at its place', () => {
  const tasks = [
    task('a'), task('ticked', { mark: 'done', asked: '2026-12-19T08:00:00Z' }), task('hidden', { mark: 'hidden' }), task('w', { state: 'waiting', answered: '2026-12-21T08:00:00Z' }),
    task('w older', { state: 'waiting', answered: '2026-12-15T08:00:00Z' }), task('settled', { state: 'done', moves: [move('2026-12-22T08:00:00Z', 'Omer Cohen')] })
  ]
  const { open, waiting, done } = groupsOf(tasks, TODAY)
  expect([ids(open), ids(waiting), ids(done)]).toEqual([['a'], ['w older', 'w'], ['settled', 'ticked']])
  expect(ids(groupsOf(tasks, TODAY, 'ticked').open)).toEqual(['ticked', 'a'])
  expect(ids(groupsOf(tasks, TODAY, 'ticked').done)).toEqual(['settled'])
  expect(ids(groupsOf(tasks, TODAY, 'hidden').open)).toEqual(['a', 'hidden'])
})

test('the keyboard goes on to the next task, at the end to the one before it', () => {
  expect([nextOf(['a', 'b', 'c'], 'a'), nextOf(['a', 'b', 'c'], 'c'), nextOf(['a'], 'a')]).toEqual(['b', 'b', ''])
})

test('until when', () => {
  const due = (due: string, patch: Partial<MailTask> = {}) => dueOf(task('a', { due, ...patch }), TODAY)
  expect(due('')).toBeNull()
  expect(due(TODAY)).toEqual({ text: 'Until today', late: false })
  expect(due('2026-12-25')).toEqual({ text: 'Until tomorrow', late: false })
  expect(due('2026-12-31')).toEqual({ text: 'Until Thu 31 Dec', late: false })
  expect(due('2027-01-07')).toEqual({ text: 'Until Thu 7 Jan 2027', late: false })
  expect(due('2026-12-21')).toEqual({ text: 'Was due Mon 21 Dec', late: true })
  // Others are late then, not the person. What is settled has no date any more.
  expect(due('2026-12-21', { state: 'waiting' })).toEqual({ text: 'Was due Mon 21 Dec', late: false })
  expect([due('2026-12-21', { state: 'done' }), due('2026-12-21', { mark: 'done' })]).toEqual([null, null])
})

test('did the person answer, or who says that it is finished', () => {
  const said = (patch: Partial<MailTask>) => answerOf(task('a', patch), TODAY)
  expect(said({ kind: 'reply' })).toEqual({ text: 'You have not answered', short: 'Not answered', silent: true })
  expect(said({ answered: '2026-12-15T10:00:00Z' })).toEqual({ text: 'You answered Tue 15 Dec', short: 'Answered Tue 15 Dec', silent: false })
  expect(said({ answered: '2026-12-23T22:30:00Z' })?.text).toBe('You answered today')
  // Until when is the only date of a line.
  expect(said({ answered: '2026-12-15T10:00:00Z', due: '2026-12-27' })?.text).toBe('You answered')
  expect(said({ kind: 'promise', answered: '2026-12-15T10:00:00Z' })).toEqual({ text: 'You said you would', short: 'You promised', silent: false })
  expect(said({ kind: 'promise', state: 'waiting', answered: '2026-12-15T10:00:00Z' })?.text).toBe('You answered Tue 15 Dec')
  // The person asked, and nobody has answered since.
  expect(said({ state: 'waiting' })?.text).toBe('Since Sun 20 Dec')
  expect(said({ state: 'waiting', due: '2026-12-27' })).toBeNull()
  expect(said({ state: 'done' })?.text).toBe('Settled in the thread')
  expect(said({ state: 'done', mark: 'done' })?.text).toBe('You ticked it off')
})

test('days are those of Israel', () => {
  expect([whenText('2026-12-23T21:59:00Z', TODAY), whenText('2026-12-23T22:01:00Z', TODAY), whenText('2026-12-17T10:00:00Z', TODAY)]).toEqual(['yesterday', 'today', 'Thu 17 Dec'])
})

test('a thread as who wrote when: a long one is folded between its beginning and its end', () => {
  const words = (moves: MailMove[], all = false) => {
    const { first, more, last } = movesOf(moves, TODAY, all), one = ({ who, when }: { who: string; when: string }) => `${who} ${when}`
    return [...first.map(one), ...(more ? [`${more} more`] : []), ...last.map(one)]
  }
  const long = [move('2026-12-14T08:00:00Z', 'Omer Cohen'), move('2026-12-14T12:00:00Z'), move('2026-12-15T08:00:00Z', 'Omer Cohen'), move('2026-12-16T08:00:00Z', 'Dana Levi'), move('2026-12-23T08:00:00Z'), move('2026-12-24T07:00:00Z', 'Dana Levi')]
  expect(words(long)).toEqual(['Omer Cohen Mon 14 Dec', '3 more', 'You yesterday', 'Dana Levi today'])
  expect(words(long, true)).toEqual(['Omer Cohen Mon 14 Dec', 'You Mon 14 Dec', 'Omer Cohen Tue 15 Dec', 'Dana Levi Wed 16 Dec', 'You yesterday', 'Dana Levi today'])
  expect(words(long.slice(0, 4))).toHaveLength(4)
})

test('the people of a thread, without the one who asks', () => {
  const many = ['Dana Levi', 'Omer Cohen', 'Noa Bar', 'Omer Katz', 'Michal Shani', 'Tal Ron', 'Gil Alon']
  expect(peopleOf('Dana Levi', many.slice(0, 3))).toEqual({ names: ['Omer Cohen', 'Noa Bar'], more: 0 })
  expect(peopleOf('Dana Levi', many)).toEqual({ names: many.slice(1), more: 0 })
  expect(peopleOf('Noa Levi', many)).toEqual({ names: many.slice(0, 5), more: 2 })
})

test('what a reading does right now', () => {
  const at = (at: MailStep['at'], done = 0, of = 0, duo: Parameters<typeof stepText>[1] = null) => { const { text, count, waits } = stepText({ at, done, of }, duo); return [text + count, waits] }
  expect(at('sign-in')).toEqual(['Signing in to Microsoft…', false])
  expect(at('permission')).toEqual(['Waiting for your OK at Microsoft…', true])
  expect(at('mail')).toEqual(['Reading mail…', false])
  expect(at('mail', 40, 120)).toEqual(['Reading mail, 40 of 120 threads', false])
  expect(at('engine', 12, 30)).toEqual(['Finding tasks in your mail, 12 of 30', false])
  expect(at('sign-in', 0, 0, 'push')).toEqual(['Approve the sign-in on your phone.', true])
  expect(at('sign-in', 0, 0, 'call')).toEqual(['Answer the phone call.', true])
  expect(at('sign-in', 0, 0, 'passcode')).toEqual(['Signing in to Microsoft…', false])
  // With a small plan it goes on by itself, but slowly, and then it says why.
  const step: MailStep = { at: 'engine', done: 12, of: 30 }
  expect([slowText({ ...step, slow: true }, 'groq'), slowText(step, 'groq'), slowText({ ...step, slow: true }, null)]).toEqual(['Your plan at Groq allows only a little per minute, so this takes some minutes.', '', ''])
})

test('the lines of the sign-in say where Duo stands', () => {
  expect(duoAfter('DUO push request confirmed.', 'choose')).toBe('push')
  expect(duoAfter("Waiting for DUO approval on user's phone…", 'choose')).toBe('push')
  expect(duoAfter('Waiting for DUO phone call approval…', 'choose')).toBe('call')
  expect(duoAfter('DUO passcode accepted.', 'choose')).toBe('passcode')
  expect(duoAfter('Opening the sign-in page', 'push')).toBe('push')
  expect(duoAfter('Waiting for Graph access token after DUO approval…', 'push')).toBeNull()
})

const NEVER = { read: '', left: 0 }, BEFORE = { read: '2026-12-24T05:00:00Z', left: 0 }, HALF = { ...BEFORE, left: 7 }
const MICROSOFT: MicrosoftProblem[] = ['user', 'password', 'duo', 'chrome', 'permission', 'admin', 'declined', 'busy', 'late', 'network', 'other'], AI: AiProblem[] = ['key', 'credit', 'limit', 'busy', 'network', 'refused', 'form', 'file', 'program', 'off', 'billing']
test('every problem says what did not happen, why, and the one thing to do', () => {
  for (const problem of [...MICROSOFT.map(microsoft => ({ microsoft, why: '' })), ...AI.map(ai => ({ ai, engine: 'claude' as const }))]) for (const there of [NEVER, BEFORE, HALF]) {
    const { what, why, press } = problemOf(problem, there)
    expect(what).toMatch(/^[A-Z7].*[a-z]$/)
    expect(why).toMatch('microsoft' in problem && problem.microsoft === 'other' ? /^$/ : /^[A-Z].*[^.]\.$/)
    expect(press).toMatch(/^[A-Z]/)
  }
  const late = { microsoft: 'late' as const, why: '' }
  expect([NEVER, BEFORE, HALF, { ...HALF, left: 1 }].map(there => problemOf(late, there).what)).toEqual(['Your mail was not read', 'New mail was not read', '7 mail threads were not read', '1 mail thread was not read'])
  expect(problemOf({ microsoft: 'permission', why: '' }, NEVER)).toMatchObject({ what: 'Reading your mail needs your permission', help: 'ask' })
  expect(problemOf({ ai: 'key', engine: 'claude' }, HALF)).toMatchObject({ what: '7 mail threads were not read', help: 'engine' })
  expect(problemOf({ ai: 'off', engine: 'gemini' }, BEFORE)).toEqual({ what: 'New mail was not read', why: 'Gemini is turned off in the Google project.', help: 'engine', press: 'Open Settings' })
  expect(problemOf({ microsoft: 'other', why: 'The mailbox is full' }, NEVER).why).toBe('The mailbox is full.')
  // Two things keep it busy, and only the program knows which one it is.
  expect(problemOf({ microsoft: 'busy', why: '' }, NEVER).why).toBe('Microsoft is busy right now.')
  expect(problemOf({ microsoft: 'busy', why: 'Another Microsoft sign-in is still running.' }, NEVER).why).toBe('Another Microsoft sign-in is still running.')
  // Nobody was asked for an approval by a reading that began by itself.
  expect(problemOf({ microsoft: 'duo', why: '' }, BEFORE).why).toBe('The sign-in was not approved in Duo.')
  expect(problemOf({ microsoft: 'duo', why: '' }, BEFORE, true)).toEqual({ what: 'New mail waits for your Microsoft sign-in', why: '', help: 'read', press: 'Read my mail' })
})

test('what only the person can change is not tried again by itself', () => {
  expect(MICROSOFT.filter(microsoft => passes({ microsoft, why: '' }))).toEqual(['chrome', 'busy', 'late', 'network', 'other'])
  expect(AI.filter(ai => !passes({ ai, engine: 'claude' }))).toEqual(['key', 'credit', 'off', 'billing'])
  // The one press is there for the same ones.
  for (const ai of AI) expect([ai, problemOf({ ai, engine: 'gemini' }, NEVER).help]).toEqual([ai, passes({ ai, engine: 'gemini' }) ? 'read' : 'engine'])
})

test('the mail speaks only when there is something to do or to say', () => {
  const state = (there: Partial<MailState>): MailState => ({ read: '', from: '', threads: 0, left: 0, account: '', tasks: [], ...there }), step: MailStep = { at: 'mail', done: 0, of: 0 }
  const now = (patch: Partial<Reading>): Reading => ({ state: state(NEVER), step: null, quiet: false, stopping: false, duo: null, chosen: null, problem: null, agreed: null, asked: false, later: false, marks: {}, kept: '', wrong: null, ...patch })
  const late: Reading['problem'] = { microsoft: 'late', why: '' }
  const said = (patch: Partial<Reading>, engine: EngineId = 'claude') => { const say = sayOf(now(patch), engine); return say?.as === 'why' ? say.what : say?.as ?? '' }
  // Only a question that waits brings it up.
  expect([said({ state: null }), said({}), said({ asked: true }), said({ later: true, asked: true })]).toEqual(['', '', 'before', 'before'])
  // A reading is seen wherever the person is, but not when it began by itself.
  expect([said({ step }), said({ step, asked: true }), said({ step, quiet: true, state: state(BEFORE) })]).toEqual(['doing', 'doing', ''])
  // Everything is there, or some of it is left.
  expect([said({ state: state(BEFORE) }), said({ state: state(BEFORE), asked: true }), said({ state: state(HALF), later: true })]).toEqual(['', '', ''])
  // It did not work.
  expect([said({ problem: late }), said({ problem: late, asked: true }), said({ problem: late, state: state(BEFORE), asked: true })]).toEqual(['', 'Your mail was not read', 'New mail was not read'])
  expect(said({ wrong: { id: '', text: 'Your mail could not be opened.' }, state: null })).toBe('')
  expect([NEVER, BEFORE, HALF].map(withoutText)).toEqual(['Go on without mail', 'Go on without new mail', 'Go on without the rest'])
  // There are tasks from before, and the computer gives no key for them. That is not the same as never having read the mail.
  const locked = state({ locked: true })
  expect([said({ state: locked }), said({ state: locked, asked: true }), said({ state: locked, asked: true, problem: late })]).toEqual(['', 'The tasks from your mail are locked', 'Your mail was not read'])
  expect(sayOf(now({ state: locked, asked: true }), 'gemini')).toMatchObject({ why: expect.stringMatching(/ sends your mail to Google\.$/) })
})

test('a service that did not read the mail until now gets nothing before a press', () => {
  const BEFORE: MailState = { read: '2026-12-24T08:00:00Z', from: '2026-12-10', threads: 9, left: 0, engine: 'claude', account: '', tasks: [] }
  const now = (patch: Partial<Reading>): Reading => ({ state: BEFORE, step: null, quiet: false, stopping: false, duo: null, chosen: null, problem: null, agreed: null, asked: true, later: false, marks: {}, kept: '', wrong: null, ...patch })
  const asks = { as: 'before', was: 'claude' }, late: Reading['problem'] = { microsoft: 'late', why: '' }
  // Mail that was left is no reason to go on without a press.
  expect([sayOf(now({}), 'gemini'), sayOf(now({ state: { ...BEFORE, left: 7 } }), 'gemini'), sayOf(now({ agreed: 'claude' }), 'gemini')]).toEqual([asks, asks, asks])
  // The same one, or one for which the person pressed.
  expect([sayOf(now({}), 'claude'), sayOf(now({ agreed: 'gemini' }), 'gemini')]).toEqual([null, null])
  expect(sayOf(now({ agreed: 'gemini', problem: late }), 'gemini')).toMatchObject({ as: 'why', what: 'New mail was not read' })
})

test('a subject without what mail programs put in front of it', () => {
  expect(['RE: FW: Offer', 'Re[2]: Offer', '[EXTERNAL] Re: Offer', 'השב: הצעת מחיר', 'Fwd: [External] Offer', 'Report: May'].map(subjectOf)).toEqual(['Offer', 'Offer', 'Offer', 'הצעת מחיר', 'Offer', 'Report: May'])
})

test('the words for Smart Log are the customer, what it was about and the day', () => {
  const words = (subject: string, customer = 'Acme', patch: Partial<MailTask> = {}) => logWords(task('a', { subject, ...patch }), customer, TODAY)
  expect(words('RE: Offer')).toBe('Acme Offer for Dana today')
  expect(words('RE: Offer', 'Acme', { who: 'dana@example.com' })).toBe('Acme Offer today')
  expect(words('Offer', 'Acme', { who: 'Levi, Dana (Contoso)' })).toBe('Acme Offer for Dana today')
  expect(words('Acme - Access to the test server')).toBe('Acme Access to the test server today')
  expect(words('הצעת מחיר', 'גלים', { who: 'דנה לוי' })).toBe('גלים הצעת מחיר לדנה היום')
  expect(words('Access to the test server', '')).toBe('Access to the test server today')
  expect(words('')).toBe('Acme Send the new offer today')
  // What Smart Log would misread gives way to the task, and a task that it would misread too to a note.
  expect(words('Meeting on Monday at 10:00')).toBe('Acme Send the new offer today')
  expect(words('Meeting on Monday at 10:00', 'Acme', { todo: 'Confirm Monday to Dana' })).toBe('Acme today, note: Meeting on Monday at 10:00')
  expect(words('Delete the old report', 'Acme', { todo: 'Delete the report of November' })).toBe('Acme today')
  // Somebody's sick leave is not the person's own.
  expect(words('Sick leave', '', { who: 'office@example.com' })).toBe('Send the new offer today')
})

// Whatever a mail says, it must not become a day, a length or an order. The customers are those that the reader of the tests knows;
// a question mark behind one says that its task is still to be chosen.
const SUBJECTS = ['Offer', 'Offer for the data platform', 'Meeting on Monday at 10:00', 'NW-42 login fails', 'Question about the 3 hours of support', 'Delete the old report', 'Update of the budget 2027', 'Weekly status, budget and dates',
  'Vacation of the team', 'Sick leave form', 'Change of the report', 'Move to the new server', 'Q1 plan & numbers', 'From 9 to 5', 'Half a day of training', 'Not urgent', 'הצעת מחיר', 'שאלה לגבי הפגישה ביום שלישי', 'חופשה של דנה', 'שינוי הדיווח של נובמבר',
  'תקציב 2027', 'למחוק את הסביבה הישנה', 'חצי יום הדרכה', 'הצעה ל-Data platform', 'לא דחוף']
for (const subject of SUBJECTS) for (const todo of ['', 'Update the report by Thursday']) {
  test(`Smart Log reads "${subject}"${todo && ' with a task that it would misread'} as work of today without hours`, async () => {
    const hebrew = /[א-ת]/.test(subject), line = logWords(task('a', { subject, todo: todo || (hebrew ? 'לשלוח את ההצעה החדשה' : 'Send the new offer'), who: hebrew ? 'דנה לוי' : 'Dana Levi' }), hebrew ? 'גלים' : 'Acme', TODAY)
    const [got, ...more] = show(await read(line, TODAY))
    expect(more, line).toEqual([])
    expect(got, line).toMatch(hebrew ? /^24\.12, no hours גלים\??, / : /^24\.12, no hours Acme\??, /)
  })
}
