import { randomUUID } from 'node:crypto'
import { app } from 'electron'
import type { AiAnswer, AiCall, AiModel, AiProblem, AiState, EngineId, Step } from '../../src/ai/contract'
import { opens, type Service } from '../../src/ai/engines'
import { offline, readSecret, writeSecret } from '../utils/secretVault'
import { settingsStore } from '../utils/settingsFile'
import * as chatgpt from './chatgpt'
import { ENGINES, Problem, models, named, step, type Access, type Model } from './engines'

// Which engine is in use, with which model, and the keys. The keys and the tokens are only in the vault of the computer
// (on the phone version in the sealed file of the person), one per engine.

const VAULT = 'hrs-desktop-ai', NOBODY: chatgpt.Known = { client: '', sub: '', email: '' }
/** models: one entry for every engine that is kept. computer: how ChatGPT tells this computer from others. */
const store = settingsStore<{ engine?: EngineId | null; models?: Partial<Record<Service, Model>>; azure?: string; computer?: string; chatgpt?: chatgpt.Known }>('ai', 'AI')
const invented = (address = '') => /^http:\/\/127\.0\.0\.1:\d+$/.test(address)
/** The invented services of the tests: never in a packaged app, never beside a real HRS, never on another computer. */
const root = !app.isPackaged && (offline || invented(process.env.HRS_WEB_ORIGIN)) && invented(process.env.HRS_AI_ORIGIN) ? process.env.HRS_AI_ORIGIN : undefined

/** Whether a link of the page leads to one of the pages that belong to the engines. */
export const mayOpen = (address: string) => opens(root ? address.replace(root, 'https:/') : address)

let problem: AiProblem | null = null, tell = (_state: AiState) => {}, reach = (_host: string) => {}
/** changed: gets the state after every change. reach: gets the host of the Azure resource, the only one that is not known before. */
export function begin(changed: (state: AiState) => void, azure: (host: string) => void) {
  tell = changed; reach = azure
  if (store.get('azure')) reach(store.get('azure')!)
}
const kept = () => store.get('models') ?? {}
export function state(): AiState {
  const engine = store.get('engine') ?? null, model = engine && engine !== 'local' ? kept()[engine] : undefined
  return { engine, model: model?.id ?? '', modelName: model?.name ?? '', kept: Object.keys(kept()) as Service[], who: (engine === 'chatgpt' ? store.get('chatgpt')?.email : engine === 'azure' ? store.get('azure') : '') ?? '', problem }
}
function change(next: { engine?: EngineId | null; models?: Partial<Record<Service, Model>> }, met: AiProblem | null) {
  store.set(next); problem = met
  tell(state())
  return state()
}
/** For the person every way in which a model is missing is the same: this address, or this service, has none for them. */
const word = (error: unknown): AiProblem | 'model' => { if (error instanceof Problem) return error.word; throw error }
const said = (engine: Service, error: unknown): AiProblem => { const is = word(error); return is !== 'model' ? is : engine === 'azure' ? 'network' : 'refused' }

// The tokens of ChatGPT. The refresh token works once, so everything that reads or replaces them waits for the one before.
let last: Promise<unknown> = Promise.resolve()
const inTurn = <T>(work: () => Promise<T>): Promise<T> => { const next = last.then(work); last = next.catch(() => {}); return next }
const tokens = async (): Promise<chatgpt.Tokens | null> => JSON.parse(await readSecret(VAULT, 'chatgpt') ?? 'null')
/** refused: a token that no longer works although its hour is not over. */
const token = (refused?: string) => inTurn(async () => {
  const now = await tokens(), { client } = store.get('chatgpt') ?? NOBODY
  if (!now?.refresh || !client) return ''
  if (now.access !== refused && now.until - Date.now() > 60_000) return now.access
  try {
    const next = await chatgpt.renew(client, now, root)
    await writeSecret(VAULT, 'chatgpt', JSON.stringify(next))
    return next.access
  } catch (error) {
    // The ID token stays. It says which account it was when the person signs in again.
    if (word(error) === 'key') await writeSecret(VAULT, 'chatgpt', JSON.stringify({ ...now, access: '', refresh: '' }))
    throw error
  }
})
/** Asks an engine with its key. */
async function keyed<T>(engine: Service, signal: AbortSignal | undefined, work: (to: Access) => Promise<T>): Promise<T> {
  const key = engine === 'chatgpt' ? await token() : await readSecret(VAULT, engine), to = { key: key ?? '', host: store.get('azure'), signal, root }
  if (!key) throw new Problem('key')
  try { return await work(to) } catch (error) {
    if (engine !== 'chatgpt' || word(error) !== 'key') throw error
    return work({ ...to, key: await token(key) })
  }
}

const HELLO: AiCall = { facts: '', turns: [{ from: 'person', text: 'Hello' }] }
const sorted = (engine: Service, all: Model[]) => [...ENGINES[engine].first.flatMap(id => all.filter(one => one.id === id)), ...all.filter(one => !ENGINES[engine].first.includes(one.id))]
/** One tiny real request. A list can have models that this key may not use, so three of them get a chance.
    met: what is wrong although the key is right. A key that was not accepted is thrown. */
async function choose(engine: Service, all: Model[], to: Access): Promise<{ model: Model; met: AiProblem | null }> {
  for (const model of sorted(engine, all).slice(0, 3)) {
    try { await step(engine, model, HELLO, to); return { model, met: null } } catch (error) {
      const met = word(error)
      if (met === 'key' || met === 'refused' || met === 'stopped') throw error
      if (met !== 'model') return { model, met }
    }
  }
  throw new Problem('model')
}
const keep = (engine: Service, model: Model, met: AiProblem | null) => change({ engine, models: { ...kept(), [engine]: model } }, met)
/** What did not work is only for the one who asked. The engine in use stays as it is. */
const failed = (problem: AiProblem): AiState => ({ ...state(), problem })

let connecting: AbortController | undefined
/** azure: its host and the name of the deployment. */
export async function connect(engine: Service, key: string, azure?: { host: string; deployment: string }): Promise<AiState> {
  connecting?.abort()
  const mine = connecting = new AbortController(), to = { key, host: azure?.host, signal: mine.signal, root }
  if (azure) reach(azure.host)
  try {
    const { model, met } = await choose(engine, azure ? [{ id: azure.deployment, name: azure.deployment }] : await models(engine, to), to)
    // Elsewhere the list has taken the key by now. At Azure nobody has seen it as long as there is no answer.
    if (azure && (met === 'network' || met === 'busy')) throw new Problem(met)
    await writeSecret(VAULT, engine, key)
    if (azure) store.set('azure', azure.host)
    return keep(engine, model, met)
  } catch (error) { return failed(said(engine, error)) } finally { if (connecting === mine) reach(store.get('azure') ?? '') }
}
export function use(engine: EngineId | null): AiState {
  if (engine && engine !== 'local' && !kept()[engine]) throw new Error('Not connected')
  if (engine !== store.get('engine')) running?.abort()
  return change({ engine }, null)
}
export async function forget(engine: EngineId): Promise<AiState> {
  const mine = store.get('engine') === engine
  if (mine) running?.abort()
  let ended = true
  if (engine !== 'local') {
    await inTurn(async () => {
      const now = engine === 'chatgpt' ? await tokens() : null
      if (now?.refresh) ended = await chatgpt.revoke(store.get('chatgpt')!.client, now, root)
      await writeSecret(VAULT, engine, null)
    })
    if (engine === 'azure') { store.delete('azure'); reach('') }
  }
  const { [engine as Service]: _gone, ...rest } = kept()
  change({ models: rest, ...(mine ? { engine: null } : {}) }, mine ? null : problem)
  return { ...state(), problem: ended ? null : 'network' }
}

const lists: Partial<Record<Service, Model[]>> = {}
const used = () => { const engine = store.get('engine'), model = engine && engine !== 'local' && kept()[engine]; return model ? { engine: engine as Service, model } : null }
/** What the last request met. Nothing of it counts when the person has changed the engine meanwhile. */
const met = (engine: Service, now: AiProblem | null) => { if (store.get('engine') === engine && problem !== now) change({}, now) }
export async function list(): Promise<AiModel[]> {
  const now = used()
  if (!now) return []
  if (now.engine === 'azure') return [now.model]
  try {
    lists[now.engine] = await keyed(now.engine, undefined, to => models(now.engine, to))
    if (problem === 'network' || problem === 'busy') met(now.engine, null)
  } catch (error) { met(now.engine, said(now.engine, error)) }
  const all = lists[now.engine] ?? []
  return (all.some(({ id }) => id === now.model.id) ? all : [now.model, ...all]).map(({ id, name }) => ({ id, name }))
}
export function model(id: string): AiState {
  const engine = used()?.engine, model = engine && lists[engine]?.find(one => one.id === id)
  if (!engine || !model) throw new Error('Unknown model')
  return change({ models: { ...kept(), [engine]: model } }, problem)
}

let running: AbortController | undefined
/** Ends the request of a conversation, and the attempt to connect. */
export function stop() { running?.abort(); connecting?.abort() }
async function ask({ engine, model }: { engine: Service; model: Model }, call: AiCall, signal: AbortSignal): Promise<Step> {
  try { return await keyed(engine, signal, to => step(engine, model, call, to)) } catch (error) {
    if (word(error) !== 'model' || engine === 'azure') throw error
    // The service has taken this model away. The first choice of today takes its place, and the row "AI" shows it.
    return keyed(engine, signal, async to => {
      const [next] = sorted(engine, (await models(engine, to)).filter(({ id }) => id !== model.id))
      if (!next) throw error
      const got = await step(engine, next, call, to)
      if (used()?.engine === engine) change({ models: { ...kept(), [engine]: next } }, null)
      return got
    })
  }
}
/** One at a time: a new one ends the one before. */
export async function turn(call: AiCall): Promise<AiAnswer> {
  running?.abort()
  const mine = running = new AbortController(), now = used()
  if (!now) return { problem: 'key' }
  try {
    const got = await ask(now, call, mine.signal)
    met(now.engine, null)
    return { step: got }
  } catch (error) {
    const why = said(now.engine, error)
    if (why !== 'stopped') met(now.engine, why)
    return { problem: why }
  } finally { if (running === mine) running = undefined }
}

// "Continue with ChatGPT". One attempt at a time, for ten minutes. Asked again, it gives the same address, so that a page that was
// loaded again and a second tab in the browser both still belong to it.
type Waiting = { at: chatgpt.Attempt; went: Promise<AiState>; end: (went: AiState | Promise<AiState>) => void }
let waiting: Waiting | undefined, declined = false
/** other: another account than the last one. back: called when the browser of this computer came back. null on a phone, where its address is pasted. */
export const signIn = (other: boolean, back: (() => void) | null) => inTurn(async (): Promise<{ address: string; who: string }> => {
  const known = other ? NOBODY : store.get('chatgpt') ?? NOBODY
  if (waiting && !other) return { address: waiting.at.address, who: known.email }
  waiting?.end(failed('stopped'))
  if (!store.get('computer')) store.set('computer', 'urn:uuid:' + randomUUID())
  const door = back && await chatgpt.listen((address): Promise<boolean> => cameBack(mine, address).then(() => true, () => false).finally(back)), hint = other ? '' : (await tokens())?.id
  let settle: Waiting['end'] = () => {}
  const went = new Promise<AiState>(done => { settle = done }), late = setTimeout(() => mine.end(failed('stopped')), 10 * 60_000)
  const mine: Waiting = {
    at: chatgpt.begin(door?.port ?? 1455, store.get('computer')!, known, hint, declined, root), went,
    end: went => { clearTimeout(late); door?.close(); if (waiting === mine) waiting = undefined; settle(went) }
  }
  waiting = mine
  return { address: mine.at.address, who: known.email }
})
/** Takes what the browser brought. An address that does not belong to this attempt ("form") leaves it open. */
async function cameBack(mine: Waiting, address: string) {
  try {
    const { code, client } = chatgpt.cameBack(mine.at, address), before = store.get('chatgpt') ?? NOBODY
    // From here on HRS Desktop is registered with that account, whatever comes next, and the next attempt uses it.
    if (client !== before.client) store.set('chatgpt', { ...NOBODY, client })
    const { known, tokens } = await chatgpt.exchange(mine.at, code, client, root)
    if (client === before.client && before.sub && before.sub !== known.sub) { store.set('chatgpt', NOBODY); throw new Problem('key') }
    await inTurn(() => writeSecret(VAULT, 'chatgpt', JSON.stringify(tokens)))
    store.set('chatgpt', known); declined = false
    mine.end(first())
  } catch (error) {
    const why = said('chatgpt', error)
    if (why === 'refused') declined = true
    if (why === 'key' && !mine.at.client) store.set('chatgpt', NOBODY) // An id that OpenAI did not take is not kept.
    if (why !== 'form') mine.end(failed(why))
    throw error
  }
}
/** The first request with the plan. The sign-in counts already, so it is kept also when the service is busy just now. */
async function first(): Promise<AiState> {
  try {
    const { model, met } = await keyed('chatgpt', undefined, async to => choose('chatgpt', await models('chatgpt', to), to))
    return keep('chatgpt', model, met)
  } catch (error) {
    const why = said('chatgpt', error), [id] = ENGINES.chatgpt.first
    if (why !== 'key' && why !== 'refused') return keep('chatgpt', { id, name: named(id), low: true }, why)
    await forget('chatgpt')
    return failed(why)
  }
}
/** pasted: the address on which the browser ended. '' waits for the browser of this computer. */
export async function signedIn(pasted: string): Promise<AiState> {
  const mine = waiting
  if (!mine) return failed('stopped')
  if (pasted) try { await cameBack(mine, pasted) } catch (error) { return failed(said('chatgpt', error)) }
  return mine.went
}
