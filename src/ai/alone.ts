import type { Route } from '../smartLog'
import type { Answer, Query } from './contract'
import { lookUp, type LookSource } from './look'
import { plainQuestion } from './plain'

// An everyday question without an engine: the app reads it itself and shows the table.

type Way = { today: string; routes: Route[]; look?: LookSource; doing: (queries: Query[]) => void }
/** null: it is no question. lost: the words that the app cannot read. */
export async function answerAlone(text: string, { today, routes, look, doing }: Way): Promise<Answer | { lost: string } | null> {
  const read = plainQuestion(text, today, routes)
  if (!read || 'lost' in read) return read
  if (!look) return { lost: '' }
  doing([read.look])
  const [table] = await lookUp([read.look], look)
  return { question: text, text: '', table }
}
