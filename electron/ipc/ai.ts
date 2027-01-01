import { ipcMain, type WebContents } from 'electron'
import type { AiCall, EngineId, PlanAnswer, Turn } from '../../src/ai/contract'
import { LONGEST, SEES, SERVICES, azureOf, type Service } from '../../src/ai/engines'
import { MOST, sameComment } from '../../src/ai/threads'
import type { ThreadItem } from '../../src/botti/contract'
import { named } from '../../src/plainWords'
import * as account from '../ai/account'
import { Unreadable, readPapers, type Paper } from '../ai/papers'
import { asJpeg } from '../ai/picture'
import { resolveIntegrationAttachments } from '../integration/attachments'
import { validateArray, validateDate, validateExactObject, validatePositiveInt, validateStringLength } from '../utils/validation'

// The engines behind "AI" in Settings. The page never sees a key, and no error says anything of a key or a text.

const services = Object.keys(SERVICES) as Service[]
const one = <T extends string>(value: unknown, all: readonly T[]): T => { if (!all.includes(value as T)) throw new Error('Unknown engine'); return value as T }
/** As it is, also with several lines. */
const text = (value: unknown, most: number) => { if (typeof value !== 'string' || value.length > most) throw new Error('Invalid text'); return value }

/** What goes to an engine. most: the characters of one turn. */
const conversation = (call: unknown, most: number): AiCall => {
  const { facts, turns } = validateExactObject<AiCall>(call, ['facts', 'turns'], 'call')
  const said = validateArray(turns, turn => {
    const { from, text: words } = validateExactObject<Turn>(turn, ['from', 'text'], 'turn')
    if (!['person', 'engine', 'app'].includes(from)) throw new Error('Unknown speaker')
    return { from, text: text(words, most) }
  })
  if (!said.length || said.length > LONGEST.turns) throw new Error('Invalid number of turns')
  return { facts: text(facts, LONGEST.facts), turns: said }
}

/** The same tasks, and above them which documents have something that was not read. What stands there already keeps its direction. */
function withGaps(answer: PlanAnswer, papers: Paper[]): PlanAnswer {
  const names = papers.filter(paper => 'gaps' in paper).map(({ name }) => named(name))
  if (!names.length || !('plan' in answer)) return answer
  const { plan } = answer
  return { plan: { ...plan, note: `Pictures and embedded objects in ${names.join(' and ')} were not read.${plan.note && ` ${named(plan.note)}`}` } }
}

/** back: called when the browser of this computer came back from a sign-in. null: the browser is on a phone. reach: gets the host of an Azure resource before it is asked. */
export function registerAiIpc(tray: () => WebContents | undefined, back: (() => void) | null, reach = (_host: string) => {}) {
  const verify = (sender: WebContents) => { if (sender !== tray() || sender.isDestroyed()) throw Error('Tray only') }
  const on = (name: string, answer: (...args: unknown[]) => unknown) => ipcMain.handle('ai:' + name, (event, ...args) => { verify(event.sender); return answer(...args) })
  account.begin(state => { const page = tray(); if (page && !page.isDestroyed()) page.send('ai:changed', state) }, reach, back !== null)
  const engine = (value: unknown) => one<EngineId>(value, [...services, 'local'])
  on('state', account.state)
  on('connect', (to, key, address) => {
    const service = one(to, services.filter(id => id !== 'chatgpt')), azure = service === 'azure' ? azureOf(text(address, 500)) : undefined
    if (azure && !azure.deployment) throw new Error('Invalid address')
    return account.connect(service, text(key, 4000).trim(), azure)
  })
  on('use', to => account.use(to === null ? null : engine(to)))
  on('models', account.list)
  on('model', id => account.model(validateStringLength(id, 1, 200)))
  on('forget', which => account.forget(engine(which)))
  on('signIn', other => account.signIn(other === true, back))
  on('signedIn', pasted => account.signedIn(text(pasted, 8000)))
  on('signInClaude', join => { if (!back) throw new Error('Only on the computer itself'); return account.signInClaude(back, join === true) })
  on('signInCode', code => account.signInCode(text(code, 4000).replace(/\s+/g, '')))
  on('turn', call => account.turn(conversation(call, LONGEST.text)))
  on('think', call => account.think(conversation(call, LONGEST.tables)))
  on('stop', what => account.stop(one(what, ['turn', 'think', 'connect'])))
  on('threads', comments => {
    const items = validateArray(comments, one => {
      const { n, days, customer, project, task, text: words, issue } = validateExactObject<ThreadItem>(one, ['n', 'days', 'customer', 'project', 'task', 'text', 'issue'], 'comment')
      return { n: validatePositiveInt(n), days: validateArray(days, validateDate), customer: text(customer, 500), project: text(project, 500), task: text(task, 500), text: text(words, MOST.text), ...(issue === undefined ? {} : { issue: text(issue, 100) }) }
    })
    if (!items.length || items.length > MOST.items || items.some(({ days }) => !days.length) || items.reduce((letters, item) => letters + sameComment(item).length, 0) > MOST.letters) throw new Error('Invalid comments')
    return account.groupComments(items)
  })
  on('stopThreads', account.stopThreads)
  // The page has only the ids of the documents. Their words go from here to the engine and to nobody else.
  let asked = 0
  on('plan', async (ids): Promise<PlanAnswer> => {
    const mine = ++asked, { engine } = account.state()
    if (!engine || engine === 'local') return { problem: 'key' }
    let papers: Paper[]
    try {
      const chosen = await resolveIntegrationAttachments(ids).catch(() => { throw new Unreadable('', 'gone') })
      papers = await readPapers(chosen, SEES.includes(engine), asJpeg)
    } catch (error) {
      if (error instanceof Unreadable) return { paper: error.paper, why: error.why }
      throw error
    }
    return mine === asked ? withGaps(await account.readDocuments(papers, engine), papers) : { problem: 'stopped' }
  })
  on('stopPlan', () => { asked += 1; account.stopPlan() })
}
