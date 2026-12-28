import { ipcMain, type WebContents } from 'electron'
import type { AiCall, EngineId, Turn } from '../../src/ai/contract'
import { LONGEST, SERVICES, azureOf, type Service } from '../../src/ai/engines'
import * as account from '../ai/account'
import { validateArray, validateExactObject, validateStringLength } from '../utils/validation'

// The engines behind "AI" in Settings. The page never sees a key, and no error says anything of a key or a text.

const services = Object.keys(SERVICES) as Service[]
const one = <T extends string>(value: unknown, all: readonly T[]): T => { if (!all.includes(value as T)) throw new Error('Unknown engine'); return value as T }
/** As it is, also with several lines. */
const text = (value: unknown, most: number) => { if (typeof value !== 'string' || value.length > most) throw new Error('Invalid text'); return value }

/** back: called when the browser of this computer came back from a sign-in. null: the browser is on a phone. reach: gets the host of an Azure resource before it is asked. */
export function registerAiIpc(tray: () => WebContents | undefined, back: (() => void) | null, reach = (_host: string) => {}) {
  const verify = (sender: WebContents) => { if (sender !== tray() || sender.isDestroyed()) throw Error('Tray only') }
  const on = (name: string, answer: (...args: unknown[]) => unknown) => ipcMain.handle('ai:' + name, (event, ...args) => { verify(event.sender); return answer(...args) })
  account.begin(state => { const page = tray(); if (page && !page.isDestroyed()) page.send('ai:changed', state) }, reach)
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
  on('turn', call => {
    const { facts, turns } = validateExactObject<AiCall>(call, ['facts', 'turns'], 'call')
    const said = validateArray(turns, turn => {
      const { from, text: words } = validateExactObject<Turn>(turn, ['from', 'text'], 'turn')
      if (!['person', 'engine', 'app'].includes(from)) throw new Error('Unknown speaker')
      return { from, text: text(words, LONGEST.text) }
    })
    if (!said.length || said.length > LONGEST.turns) throw new Error('Invalid number of turns')
    return account.turn({ facts: text(facts, LONGEST.facts), turns: said })
  })
  on('stop', account.stop)
}
