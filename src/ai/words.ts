import dayjs from 'dayjs'
import { niceDate } from '../niceDates'
import { named } from '../plainWords'
import type { AiProblem, EngineId, Guess, PaperProblem, Query } from './contract'
import { ROWS } from './engines'

// Everything short that is said about the engines, in one place.

export const ENGINES: Record<EngineId, string> = {
  claude: 'Claude', chatgpt: 'ChatGPT', openai: 'OpenAI', gemini: 'Gemini', grok: 'Grok', mistral: 'Mistral', deepseek: 'DeepSeek',
  groq: 'Groq', openrouter: 'OpenRouter', azure: 'Azure', local: 'Local AI'
}

const PROBLEMS: Record<AiProblem | 'silent', string> = {
  key: 'does not accept the key', credit: 'has no credit left', limit: 'is at its limit', busy: 'is busy', network: 'was not reached',
  refused: 'did not want to answer', form: 'gave no clear answer', file: 'could not read these documents', program: 'cannot use its sign-in on this computer', withheld: 'is locked on this computer',
  off: 'is turned off in the Google project', billing: 'needs billing in the Google project', stopped: 'was stopped',
  silent: 'stopped answering'
}
/** What helps when it is not a key that ended, or when it can be either. */
const AGAIN: Partial<Record<EngineId, string>> = { chatgpt: 'needs a new sign-in', claude: 'has to be connected again' }
/** "Claude is busy" */
export const problemText = (problem: AiProblem | 'silent', engine: EngineId) =>
  `${ENGINES[engine]} ${problem === 'key' && AGAIN[engine] || PROBLEMS[problem]}`

/** What an engine writes, without the marks of a chat, which this page does not know. */
export const cleaned = (text: string) => text.replace(/\*\*|`/g, '').replace(/ +— +/g, ', ').trim()
export const readingText = (engine: EngineId) => `${ENGINES[engine]} is reading…`

/** Why a document cannot be read, and what helps. */
export const paperText = (paper: string, why: PaperProblem, engine: EngineId): string => ({
  old: `${named(paper)} has an old format. Save it as .docx or .pptx.`, locked: `${named(paper)} needs a password. Save it without one.`,
  damaged: `${named(paper)} cannot be opened.`, empty: `${named(paper)} has nothing to read.`, long: `${named(paper)} is too long.`,
  together: 'These documents are too long together. Choose only some of them.',
  unseen: `${ENGINES[engine]} does not read PDF files and pictures, such as ${named(paper)}. Choose Word, Excel, PowerPoint or text files.`,
  kind: `${named(paper)} is not a document.`, picture: `${named(paper)} is a picture that cannot be read. Save it as JPEG or PNG.`, gone: 'Choose the documents again.'
})[why]

/** Above the tasks, when these documents have sheets that were not read to their end. note: what the engine noted, in the direction of its own words. */
export const unreadText = (papers: string[], note: string) =>
  `Only the first ${ROWS.toLocaleString('en-US')} rows of each sheet in ${papers.map(named).join(' and ')} were read.${note && ` ${named(note)}`}`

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
