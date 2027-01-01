import { line } from './facts'
import { LOOKS, type AiAnswer, type AiProblem, type Query, type Step, type Table, type Turn } from './contract'

export type Talk = {
  turns: Turn[]
  /** Every table of the conversation, so that an answer can name one. */
  tables: Table[]
}
export const NEW_TALK: Talk = { turns: [], tables: [] }
export type Heard = { talk: Talk; step: Exclude<Step, { kind: 'look' }> } | { talk: Talk; problem: AiProblem }

type Way = {
  facts: string
  turn: (call: { facts: string; turns: Turn[] }) => Promise<AiAnswer>
  /** Computes the tables. It never throws: what did not load is in the notes. */
  look: (queries: Query[]) => Promise<Table[]>
  /** What is wrong with a step, in words for the engine, or ''. It gets one chance to repair it. */
  wrong: (step: Step, talk: Talk) => string
  /** Is anybody still waiting? */
  current: () => boolean
}

/** One message of the person, until there is something to show. Tables are looked up on the way. */
export async function talk(said: string, before: Talk, { facts, turn, look, wrong, current }: Way): Promise<Heard> {
  let turns: Turn[] = [...before.turns, { from: 'person', text: said }], tables = before.tables, repaired = false
  const now = () => ({ turns, tables })
  for (let looks = 0; ;) {
    const got = await turn({ facts, turns })
    if (!current()) return { talk: before, problem: 'stopped' }
    if ('problem' in got) return { talk: before, problem: got.problem }
    const { step } = got
    turns = [...turns, { from: 'engine', text: JSON.stringify(step) }]
    if (step.kind === 'look') {
      if (looks++ === LOOKS) return { talk: before, problem: 'form' }
      const found = await look(step.look)
      if (!current()) return { talk: before, problem: 'stopped' }
      const first = tables.length + 1
      tables = [...tables, ...found]
      turns = [...turns, { from: 'app', text: line(JSON.stringify(found.map(({ data: _data, ...table }, i) => ({ table: first + i, ...table })))) + (looks === LOOKS ? '\nThis was the last look. Answer now.' : '') }]
      continue
    }
    const mistake = wrong(step, now())
    if (!mistake) return { talk: now(), step }
    if (repaired) return { talk: before, problem: 'form' }
    repaired = true
    turns = [...turns, { from: 'app', text: mistake }]
  }
}
