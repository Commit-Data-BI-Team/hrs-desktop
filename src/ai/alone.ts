import type { Route } from '../smartLog'
import type { Answer, Query, Table } from './contract'
import { plainQuestion } from './plain'

// An everyday question without an engine: the app reads it itself and shows the table.

type Way = { today: string; routes: Route[]; /** Looks it up. Without it nothing is known here. */ tableOf?: (query: Query) => Promise<Table>; doing: (queries: Query[]) => void }
/** null: it is no question. lost: the words that the app cannot read. */
export async function answerAlone(text: string, { today, routes, tableOf, doing }: Way): Promise<Answer | { lost: string } | null> {
  const read = plainQuestion(text, today, routes)
  if (!read || 'lost' in read) return read
  if (!tableOf) return { lost: '' }
  doing([read.look])
  return { question: text, text: '', table: await tableOf(read.look) }
}
