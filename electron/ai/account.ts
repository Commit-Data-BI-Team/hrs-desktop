import { randomUUID } from 'node:crypto'
import { app } from 'electron'
import type { AiAnswer, AiCall, AiModel, AiProblem, AiState, EngineId, PlanAnswer, SigningIn, Stoppable } from '../../src/ai/contract'
import { opens, type Service } from '../../src/ai/engines'
import type { Heard, Thread } from '../../src/ai/mail'
import type { ThreadAnswer, ThreadItem } from '../../src/botti/contract'
import { unreadText } from '../../src/ai/words'
import type { ThoughtAnswer } from '../../src/botti/page'
import { offline, readSure, writeSecret } from '../utils/secretVault'
import { settingsStore } from '../utils/settingsFile'
import { Ant } from './ant'
import { listen } from './browser'
import * as chatgpt from './chatgpt'
import { ENGINES, Problem, Silent, mail, models, named, plan, step, thought, threads, type Access, type Model } from './engines'
import type { Paper } from './papers'

// Which engine is in use, with which model, and the keys. The keys and the tokens are only in the vault of the computer
// (on the phone version in the sealed file of the person), one per engine. A sign-in to Claude is kept by the program that made it (ant.ts).

const VAULT = 'hrs-desktop-ai', NOBODY: chatgpt.Known = { client: '', sub: '', email: '' }
/** models: one entry for every engine that is kept. computer: how ChatGPT tells this computer from others. claude: it is there when Claude has a sign-in and not a key. */
const store = settingsStore<{ engine?: EngineId | null; models?: Partial<Record<Service, Model>>; azure?: string; computer?: string; chatgpt?: chatgpt.Known; claude?: { who: string } }>('ai', 'AI')
const invented = (address = '') => /^http:\/\/127\.0\.0\.1:\d+$/.test(address)
/** An invented service of the tests: never in a packaged app, never beside a real HRS, never on another computer. */
export const forTests = (address?: string) => !app.isPackaged && (offline || invented(process.env.HRS_WEB_ORIGIN)) && invented(address) ? address : undefined
const root = forTests(process.env.HRS_AI_ORIGIN)

/** Whether a link of the page leads to one of the pages that belong to the engines. */
export const mayOpen = (address: string) => opens(root ? address.replace(root, 'https:/') : address)

let problem: AiProblem | null = null, tell = (_state: AiState) => {}, reach = (_host: string) => {}
let claude: Ant | undefined
const ant = () => claude ??= new Ant(app.getPath('userData'), root)
/** changed: gets the state after every change. reach: gets the host of the Azure resource, the only one that is not known before. here: the browser of this computer can sign in. */
export function begin(changed: (state: AiState) => void, azure: (host: string) => void, here: boolean) {
  tell = changed; reach = azure
  if (store.get('azure')) reach(store.get('azure')!)
  if (!here) return
  app.on('before-quit', () => connecting?.abort())
  // The app ended in the middle of a sign-in.
  if (!store.get('claude')) void ant().leave().catch(() => {})
}
const kept = () => store.get('models') ?? {}
/** It has a sign-in and not a key. */
const signed = (engine: EngineId) => engine === 'chatgpt' || engine === 'claude' && store.has('claude')
/** The sign-in to Claude that is on its way. */
let signing: { step: SigningIn; end: AbortController; went?: Promise<AiState> } | undefined
export function state(): AiState {
  const engine = store.get('engine') ?? null, model = engine && engine !== 'local' ? kept()[engine] : undefined
  return {
    engine, model: model?.id ?? '', modelName: model?.name ?? '', kept: Object.keys(kept()) as Service[], ...(engine && signed(engine) ? { signedIn: true } : {}),
    who: (engine === 'chatgpt' ? store.get('chatgpt')?.email : engine === 'claude' ? store.get('claude')?.who : engine === 'azure' ? store.get('azure') : '') ?? '', problem, ...(signing ? { signingIn: signing.step } : {})
  }
}
function change(next: { engine?: EngineId | null; models?: Partial<Record<Service, Model>> }, met: AiProblem | null) {
  store.set(next); problem = met
  tell(state())
  return state()
}
/** For the person every way in which a model is missing is the same: this address, or this service, has none for them. */
const word = (error: unknown): AiProblem | 'model' => { if (error instanceof Problem) return error.word; throw error }
const said = (engine: Service, error: unknown): AiProblem => { const is = word(error); return is !== 'model' ? is : engine === 'azure' ? 'network' : 'refused' }

/** What the vault keeps. "withheld": the computer did not hand it over, for example after "Deny" at the Keychain. It is still there, and the next request asks for it again. */
const fromVault = (name: string) => readSure(VAULT, name).catch(() => { throw new Problem('withheld') })

// The tokens of ChatGPT. The refresh token works once, and one renewal is enough for all who ask, so everything that reads or replaces them waits for the one before.
let last: Promise<unknown> = Promise.resolve()
const ofChatGpt = {
  inTurn: <R>(work: () => Promise<R>): Promise<R> => { const next = last.then(work); last = next.catch(() => {}); return next },
  read: async (): Promise<chatgpt.Tokens | null> => JSON.parse(await fromVault('chatgpt') ?? 'null'),
  write: (next: chatgpt.Tokens) => writeSecret(VAULT, 'chatgpt', JSON.stringify(next)),
  /** refused: a token that no longer works although its hour is not over. */
  token: (refused?: string) => ofChatGpt.inTurn(async () => {
    const now = await ofChatGpt.read(), { client } = store.get('chatgpt') ?? NOBODY
    if (!now?.refresh || !client) return ''
    if (now.access !== refused && now.until - Date.now() > 60_000) return now.access
    try {
      const next = await chatgpt.renew(client, now, root)
      await ofChatGpt.write(next)
      return next.access
    } catch (error) {
      // The ID token stays. It says which account it was when the person signs in again.
      if (word(error) === 'key') await ofChatGpt.write({ ...now, access: '', refresh: '' })
      throw error
    }
  })
}
/** What an engine is asked with. refused: what it has just not taken. Cancel does not wait until a token is renewed. */
async function access(engine: Service, signal?: AbortSignal, refused?: string): Promise<Access> {
  const signedIn = signed(engine), read = engine === 'chatgpt' ? ofChatGpt.token(refused) : signedIn ? ant().token(refused) : fromVault(engine)
  const stopped = new Promise<never>((_done, stop) => { const end = () => stop(new Problem('stopped')); if (signal?.aborted) end(); signal?.addEventListener('abort', end, { once: true }) })
  const key = await Promise.race([read, stopped])
  if (!key) throw new Problem('key')
  return { key, signedIn, host: store.get('azure'), signal, root }
}
/** Asks an engine with its key. The token of a sign-in can have ended before its time, so it gets one new try. */
async function keyed<T>(engine: Service, signal: AbortSignal | undefined, work: (to: Access) => Promise<T>): Promise<T> {
  const to = await access(engine, signal)
  try { return await work(to) } catch (error) {
    if (!signed(engine) || word(error) !== 'key') throw error
    return work(await access(engine, signal, to.key))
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
const failed = (problem: AiProblem | null): AiState => ({ ...state(), problem })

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
    if (engine === 'claude') await attempt
    await writeSecret(VAULT, engine, key)
    await leave(engine)
    if (azure) store.set('azure', azure.host)
    return keep(engine, model, met)
  } catch (error) { return failed(said(engine, error)) } finally { if (connecting === mine) reach(store.get('azure') ?? '') }
}
export function use(engine: EngineId | null): AiState {
  if (engine && engine !== 'local' && !kept()[engine]) throw new Error('Not connected')
  if (engine !== store.get('engine')) endAll()
  return change({ engine }, null)
}
export async function forget(engine: EngineId): Promise<AiState> {
  if (signing && engine === 'claude') { signing.end.abort(); await attempt }
  return remove(engine)
}
async function remove(engine: EngineId): Promise<AiState> {
  if (store.get('engine') === engine) endAll()
  let ended = await leave(engine)
  if (engine !== 'local') {
    await ofChatGpt.inTurn(async () => {
      // undefined: the computer did not hand it over, so OpenAI cannot be told.
      const now = engine === 'chatgpt' ? await ofChatGpt.read().catch(() => undefined) : null
      if (now === undefined) ended = false
      else if (now?.refresh) ended = await chatgpt.revoke(store.get('chatgpt')!.client, now, root)
      await writeSecret(VAULT, engine, null)
    })
    if (engine === 'azure') { store.delete('azure'); reach('') }
  }
  // The person can have chosen another engine while this one was ended.
  const { [engine as Service]: _gone, ...rest } = kept(), mine = store.get('engine') === engine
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
    // An API that is turned off gives no list either. One without billing can.
    if (problem === 'network' || problem === 'busy' || problem === 'program' || problem === 'withheld' || problem === 'off') met(now.engine, null)
  } catch (error) { met(now.engine, said(now.engine, error)) }
  const all = lists[now.engine] ?? []
  return (all.some(({ id }) => id === now.model.id) ? all : [now.model, ...all]).map(({ id, name }) => ({ id, name }))
}
export function model(id: string): AiState {
  const engine = used()?.engine, model = engine && lists[engine]?.find(one => one.id === id)
  if (!engine || !model) throw new Error('Unknown model')
  return change({ models: { ...kept(), [engine]: model } }, problem)
}

/** The request of Smart Log, the one of Botti, the one that reads documents, the one that puts comments together, and those that read the mail. None of them ends one of another kind. */
const running = { turn: new Set<AbortController>(), think: new Set<AbortController>(), plan: new Set<AbortController>(), threads: new Set<AbortController>(), mail: new Set<AbortController>() }
type Kind = keyof typeof running
const end = (...kinds: Kind[]) => { for (const kind of kinds) for (const one of running[kind]) one.abort() }
const endAll = () => end('turn', 'think', 'plan', 'threads', 'mail')
/** Cancel in Smart Log (turn), in Botti (think) or in Settings (connect). Whatever the others have asked goes on. */
export function stop(what: Stoppable) { if (what === 'connect') connecting?.abort(); else end(what) }
export function stopPlan() { end('plan') }
export function stopThreads() { end('threads') }
async function ask<T>({ engine, model }: { engine: Service; model: Model }, signal: AbortSignal, work: (engine: Service, model: Model, to: Access) => Promise<T>): Promise<T> {
  try { return await keyed(engine, signal, to => work(engine, model, to)) } catch (error) {
    if (word(error) !== 'model' || engine === 'azure') throw error
    // The service has taken this model away. The first choice of today takes its place, and the row "AI" shows it.
    return keyed(engine, signal, async to => {
      const [next] = sorted(engine, (await models(engine, to)).filter(({ id }) => id !== model.id))
      if (!next) throw error
      const got = await work(engine, next, to)
      if (used()?.engine === engine) change({ models: { ...kept(), [engine]: next } }, null)
      return got
    })
  }
}
/** One at a time of each kind: a new one ends the one before. Only the mail is read in several parts side by side, which have the same `signal`. */
async function one<T>(kind: Kind, work: (engine: Service, model: Model, to: Access) => Promise<T>, signal?: AbortSignal): Promise<{ got: T } | { problem: AiProblem }> {
  if (kind !== 'mail') end(kind)
  const mine = new AbortController(), now = used()
  if (!now) return { problem: 'key' }
  running[kind].add(mine)
  try {
    const got = await ask(now, signal ? AbortSignal.any([mine.signal, signal]) : mine.signal, work)
    met(now.engine, null)
    return { got }
  } catch (error) {
    const why = said(now.engine, error)
    // Documents that it cannot read say nothing about the engine, and neither does an answer that stopped in the middle.
    if (why !== 'stopped' && why !== 'file' && !(error instanceof Silent)) met(now.engine, why)
    return { problem: why }
  } finally { running[kind].delete(mine) }
}
export async function turn(call: AiCall): Promise<AiAnswer> {
  const answer = await one('turn', (engine, model, to) => step(engine, model, call, to))
  return 'got' in answer ? { step: answer.got } : answer
}
export async function think(call: AiCall): Promise<ThoughtAnswer> {
  const answer = await one('think', (engine, model, to) => thought(engine, model, call, to))
  return 'got' in answer ? { thought: answer.got } : answer
}
export async function groupComments(items: ThreadItem[]): Promise<ThreadAnswer> {
  const answer = await one('threads', (engine, model, to) => threads(engine, model, items, to))
  return 'got' in answer ? { plan: answer.got } : answer
}
/** chosen: the engine in use when the person chose the documents. They go to no other one. */
export async function readDocuments(papers: Paper[], chosen: EngineId): Promise<PlanAnswer> {
  if (store.get('engine') !== chosen) return { problem: 'stopped' }
  let silent = false
  const answer = await one('plan', (engine, model, to) => plan(engine, model, papers, to).catch(error => { silent = error instanceof Silent; throw error }))
  if ('problem' in answer) return silent ? { problem: 'silent' } : answer
  const { got } = answer, cut = papers.filter(paper => 'cut' in paper).map(({ name }) => name)
  return { plan: cut.length ? { ...got, note: unreadText(cut, got.note) } : got }
}
/** A part of the threads. The other parts go on when it fails. chosen: the engine in use when the person pressed. They go to no other one. */
export const readMail = async (threads: Thread[], about: string, chosen: EngineId, signal: AbortSignal): Promise<{ got: Heard } | { problem: AiProblem }> =>
  store.get('engine') === chosen ? one('mail', (engine, model, to) => mail(engine, model, threads, about, to), signal) : { problem: 'stopped' }

// "Continue with ChatGPT". One attempt at a time, for ten minutes. Asked again, it gives the same address, so that a page that was
// loaded again and a second tab in the browser both still belong to it.
type Waiting = { at: chatgpt.Attempt; went: Promise<AiState>; end: (went: AiState | Promise<AiState>) => void }
let waiting: Waiting | undefined, declined = false
/** other: another account than the last one. back: called when the browser of this computer came back. null on a phone, where its address is pasted. */
export const signIn = (other: boolean, back: (() => void) | null) => ofChatGpt.inTurn(async (): Promise<{ address: string; who: string }> => {
  const known = other ? NOBODY : store.get('chatgpt') ?? NOBODY
  if (waiting && !other) return { address: waiting.at.address, who: known.email }
  waiting?.end(failed('stopped'))
  if (!store.get('computer')) store.set('computer', 'urn:uuid:' + randomUUID())
  const door = back && await listen(chatgpt.BACK, (address): Promise<boolean> => cameBack(mine, address).then(() => true, () => false).finally(back)), hint = other ? '' : (await ofChatGpt.read().catch(() => null))?.id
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
    await ofChatGpt.inTurn(() => ofChatGpt.write(tokens))
    store.set('chatgpt', known); declined = false
    mine.end(first('chatgpt'))
  } catch (error) {
    const why = said('chatgpt', error)
    if (why === 'refused') declined = true
    if (why === 'key' && !mine.at.client) store.set('chatgpt', NOBODY) // An id that OpenAI did not take is not kept.
    if (why !== 'form') mine.end(failed(why))
    throw error
  }
}
/** The first request with a sign-in. It counts already, so it is kept also when the service is busy just now. */
async function first(engine: 'chatgpt' | 'claude', signal?: AbortSignal): Promise<AiState> {
  try {
    const { model, met } = await keyed(engine, signal, async to => choose(engine, await models(engine, to), to))
    return keep(engine, model, met)
  } catch (error) {
    const why = said(engine, error), [id] = ENGINES[engine].first
    if (why !== 'key' && why !== 'refused' && why !== 'stopped') return keep(engine, { id, name: named(id).replace(/^Claude /, ''), low: true }, why)
    await remove(engine)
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

// The sign-in to Claude. One attempt at a time: a new one, a key for an engine, Cancel and the end of the app all end the one before.
let attempt: Promise<unknown> = Promise.resolve()
/** Ends the sign-in at Anthropic and forgets it here. Whether it is over there, too. */
async function leave(engine: EngineId): Promise<boolean> {
  if (engine !== 'claude' || !store.has('claude')) return true
  store.delete('claude')
  return ant().leave()
}
/** back: called when the browser has come back. join: waits for the attempt that is on its way, for a page that was opened again. */
export async function signInClaude(back: () => void, join: boolean): Promise<AiState> {
  if (join) return signing?.went ?? state()
  connecting?.abort()
  const end = connecting = new AbortController(), { signal } = end, mine: NonNullable<typeof signing> = signing = { step: { at: 'program', percent: 0 }, end }
  const step = (next: SigningIn) => { if (signing === mine && JSON.stringify(mine.step) !== JSON.stringify(next)) { mine.step = next; tell(state()) } }
  tell(state())
  const signIn = async (): Promise<AiProblem | null> => {
    try {
      await ant().login(signal, at => step('page' in at ? { at: 'browser', ...at } : { at: 'program', ...at }))
      step({ at: 'claude' }); back()
      const who = await ant().who()
      if (signal.aborted) { await ant().leave(); return 'stopped' }
      store.set('claude', { who })
      await writeSecret(VAULT, 'claude', null)
      return (await first('claude', signal)).problem
    } catch (error) { return said('claude', error) } finally { if (signing === mine) { signing = undefined; tell(state()) } }
  }
  const went = mine.went = attempt.then(signIn).then(failed)
  attempt = went.catch(() => {})
  return went
}
/** Whether the code can be right. A wrong one leaves the attempt as it is. */
export function signInCode(code: string): boolean {
  if (!signing || !ant().code(code)) return false
  signing.step = { at: 'claude' }
  tell(state())
  return true
}
