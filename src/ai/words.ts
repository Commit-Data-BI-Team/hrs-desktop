import dayjs from 'dayjs'
import { niceDate } from '../niceDates'
import type { AiProblem, EngineId, Guess, Query } from './contract'

// Everything short that is said about the engines, in one place.

export const ENGINES: Record<EngineId, string> = {
  claude: 'Claude', chatgpt: 'ChatGPT', openai: 'OpenAI', gemini: 'Gemini', grok: 'Grok', mistral: 'Mistral', deepseek: 'DeepSeek',
  groq: 'Groq', openrouter: 'OpenRouter', azure: 'Azure', local: 'Local AI'
}

const PROBLEMS: Record<AiProblem, string> = {
  key: 'does not accept the key', credit: 'has no credit left', limit: 'is at its limit', busy: 'is busy', network: 'was not reached',
  refused: 'did not want to answer', form: 'gave no clear answer', stopped: 'was stopped'
}
/** "Claude is busy" */
export const problemText = (problem: AiProblem, engine: EngineId) =>
  `${ENGINES[engine]} ${problem === 'key' && engine === 'chatgpt' ? 'needs a new sign-in' : PROBLEMS[problem]}`

export const readingText = (engine: EngineId) => `${ENGINES[engine]} is reading…`

/** A question that is answered only with an engine. Hebrew words keep their direction in the English line. */
export const notRead = (words: string) => `Not understood${words ? `: \u2068${words}\u2069` : ''}`

const month = (date: string, today: string) => dayjs(date).format(date.slice(0, 4) === today.slice(0, 4) ? 'MMMM' : 'MMMM YYYY')
/** What the app looks up for a question: "Reading November…" */
export function lookingText(queries: Query[], today: string) {
  if (queries.every(query => query.about === 'caps')) return 'Reading the hour budgets…'
  if (queries.every(query => query.about === 'team')) return 'Reading the team…'
  const dates = queries.flatMap(({ from, to, versusFrom, versusTo }) => [from, to, versusFrom, versusTo]).filter(Boolean).sort()
  const first = dates[0], last = dates[dates.length - 1]
  return !first ? 'Reading your reports…' : first === last ? `Reading ${niceDate(first)}…`
    : `Reading ${[...new Set([month(first, today), month(last, today)])].join(' – ')}…`
}

/** The person asks to take something away. */
export const REMOVES = /\b(?:delet|remov|eras|cancel|drop|clear|discard|wipe|scrap|trash|get rid|take (?:it |that |them |this )?(?:off|out|away))|מחק|מחיק|מחוק|הסר|הסיר|תסיר|בטל|הוריד|תוריד|תוציא|הוצא|תעיף|העף|זרוק|תזרוק|נקה|תנק/iu
const CHECKS: Guess[] = ['day', 'task', 'hours', 'comment']
/** "Check task": what the engine added itself to a report. */
export const toCheck = (guessed: Guess[] = []) => guessed.length ? `Check ${CHECKS.filter(what => guessed.includes(what)).join(', ')}` : ''
