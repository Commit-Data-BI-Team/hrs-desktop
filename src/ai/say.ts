import { clock } from '../clock'
import type { EditRequest } from '../reportEditDraft'
import { len } from '../smartBatch'
import type { ListRow } from '../smartRequest'
import type { AiAnswer, AiCall, AiProblem, Answer, Query, Step, Table, Turn } from './contract'
import { lengthOf, writeFacts, type Facts, type Numbers } from './facts'
import { lookUp, type LookSource } from './look'
import { namedIn, namesHours, saidAbout, withoutDays } from './hours'
import { wrongNumbers } from './numbers'
import { editsOf, keepGuesses, rowsOf, wrongRows } from './rows'
import { NEW_TALK, talk, type Talk } from './talk'

// One message to an engine, from the words of the person to something that can be shown.

/** It belongs to one day: "yesterday" means another day tomorrow. */
export type Conversation = Talk & { day: string; numbers: Numbers }

export type Said =
  | { kind: 'rows'; rows: ListRow[]; notice: string; answer: Answer | null }
  /** rows: the reports that move to another day. They are logged there first. */
  | { kind: 'edits'; requests: EditRequest[]; rows: ListRow[]; notice: string }
  | { kind: 'answer'; answer: Answer }
  | { kind: 'ask'; question: string; choices: string[] }

const SENT = { letters: 60_000, turns: 40 }
/** The end of a long conversation, from a message of the person on. What was said before it is in HRS or in the draft by now. */
export function recent(turns: Turn[]) {
  const length = (some: Turn[]) => some.reduce((sum, { text }) => sum + text.length, 0)
  let rest = turns
  while (rest.length > SENT.turns || length(rest) > SENT.letters) {
    const next = rest.findIndex((turn, i) => i > 0 && turn.from === 'person')
    if (next < 0) break
    rest = rest.slice(next)
  }
  return rest
}

const stepOf = (turn: Turn | undefined): Partial<Step> => { try { return turn?.from === 'engine' ? JSON.parse(turn.text) ?? {} : {} } catch { return {} } }
/** It has a length or hours of its own. "Yes, add it" and "log it on 3.12" still speak of the question before them. */
const OWN_HOURS = /\d|(?<!\p{L})[ובלכ]{0,2}(?:שעה|שעתיים|שעות|שע['׳]|חצי|כל\s+ה?יום)(?!\p{L})|\b(?:hours?|half|(?:all|whole|full)\s+day)\b/iu
/**
 * What the person wrote about the reports of the last step. now: since the step before it that is done. lately: for a change
 * since the draft began. A step that went back to the engine does not count, and neither does a question of the engine.
 * earlier: the times that they named for the reports of the steps before.
 */
export function heardIn(turns: Turn[]) {
  const before = turns.slice(0, -1), done = before.flatMap((turn, i) => {
    const step = stepOf(turn), { kind } = step, next = before[i + 1]
    return next?.from === 'person' && (['report', 'change', 'edit'].includes(kind ?? '') || (kind === 'answer' && OWN_HOURS.test(withoutDays(next.text)))) ? [{ i, kind, step }] : []
  })
  /** The words behind this step, as far as another one. */
  const since = (step: number, end = before.length) => before.slice((done[step]?.i ?? -1) + 1, end).flatMap(({ from, text }) => from === 'person' ? [text] : []).join('\n')
  /** The step before the draft of this step began. */
  const start = (kind: Step['kind'] | undefined, steps: typeof done) => (kind === 'change' ? steps.map(step => step.kind).lastIndexOf('report') : steps.length) - 1
  const earlier = done.flatMap(({ i, kind, step }, n) => kind === 'answer' ? [] : namedIn([...step.rows ?? [], ...step.edits ?? []], since(start(kind, done.slice(0, n)), i)))
  return { now: since(done.length - 1), lately: since(start(stepOf(turns[turns.length - 1]).kind, done)), earlier }
}

type Ask = (call: AiCall) => Promise<AiAnswer>
/** A phone that slept lost its connection, not the question. It only reads, so it is asked again. */
export const patient = <C, T>(turn: (call: C) => Promise<T>, current: () => boolean) => async (call: C): Promise<T | { problem: AiProblem }> => {
  for (let tries = 0; ; tries++) {
    let slept = document.hidden
    const watch = () => { slept ||= document.hidden }
    document.addEventListener('visibilitychange', watch)
    try {
      return await turn(call)
    } catch {
      if (!slept || tries === 3 || !current()) return { problem: 'network' }
    } finally { document.removeEventListener('visibilitychange', watch) }
    if (document.hidden) await new Promise<void>(done => document.addEventListener('visibilitychange', () => done(), { once: true }))
  }
}

/** A question can be about the draft on the screen. Its hours are numbers of the app as well. */
const draftTable = ({ draft }: Facts): Table[] => draft.length ? [{ title: '', head: ['Day', 'Start', 'End', 'Hours'],
  rows: draft.map(row => [row.date, row.from, row.to, clock(len(row))]), total: ['Total', '', '', lengthOf(draft)], notes: [] }] : []
/** What is wrong with a step, in words for the engine, or ''. person: everything that they wrote in this conversation. again: the engine was told once. */
export const wrongStep = (step: Step, { turns, tables }: Talk, facts: Facts, person: string, again: boolean) =>
  wrongRows(step, facts, { said: person, again, tables, ...heardIn(turns) }) || wrongNumbers(step, { turns, tables: [...tables, ...draftTable(facts)] }, person,
    [...facts.meetings.values()].flatMap(({ from, to }) => [from, to]))

type Way = {
  source: Parameters<typeof writeFacts>[0]
  turn: Ask
  look?: LookSource
  /** The queries that are looked up now. null: the engine is reading. */
  doing: (queries: Query[] | null) => void
  current: () => boolean
}
export async function say(text: string, last: Conversation | null, { source, turn, look, doing, current }: Way): Promise<{ said: Said; talk: Conversation } | { problem: AiProblem }> {
  const before = last?.day === source.ctx.today ? last : null, facts = writeFacts(source, before?.numbers)
  const person = [...(before?.turns ?? []).flatMap(({ from, text }) => from === 'person' ? [text] : []), text].join('\n')
  let again = false
  const heard = await talk(text, before ?? NEW_TALK, {
    facts: facts.text, current,
    turn: ({ facts, turns }) => turn({ facts, turns: recent(turns) }),
    look: async queries => {
      doing(queries)
      const tables = look ? await lookUp(queries, look) : []
      doing(null)
      return tables
    },
    wrong(step, now) {
      const mistake = wrongStep(step, now, facts, person, again)
      again = true
      return mistake
    }
  })
  if ('problem' in heard) return { problem: heard.problem }
  const { step, talk: { turns, tables } } = heard, notice = step.text.trim()
  const answer = { question: text, text: notice, table: tables[step.table - 1] ?? null }
  const done = (said: Said) => ({ said, talk: { turns, tables, day: source.ctx.today, numbers: facts.numbers } })
  if (step.kind === 'answer') return done({ kind: 'answer', answer })
  if (step.kind === 'ask') return done({ kind: 'ask', question: notice, choices: step.choices })
  if (step.kind === 'edit') return done({ kind: 'edits', ...editsOf(step, facts, text, heardIn(turns).now), notice })
  // A question in the same message was answered with a look. A remark about the reports needs none.
  const looked = !!notice && tables.length > (before?.tables.length ?? 0)
  // The engine gives the whole draft again. What is no longer in it is said.
  const gone = step.kind === 'change' ? facts.draft.length - step.rows.length : 0
  const heardNow = heardIn(turns), about = saidAbout(heardNow.now, facts.routes)
  const named = (row: ListRow) => namesHours(row, about(...facts.routes.filter(route => route.id === row.routeId).map(route => route.customerName)), true)
  return done({ kind: 'rows', rows: keepGuesses(facts.draft, rowsOf(step, facts, person, { tables, ...heardNow }), named), notice: [gone > 0 ? `${gone} removed.` : '', looked ? '' : notice].filter(Boolean).join(' '), answer: looked ? answer : null })
}
