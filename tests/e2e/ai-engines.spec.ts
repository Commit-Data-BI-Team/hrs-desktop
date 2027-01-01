import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from '@playwright/test'
import { ENGINES, Problem, models, step, thought, type Access, type Model } from '../../electron/ai/engines'
import { Ant, releaseFor } from '../../electron/ai/ant'
import * as chatgpt from '../../electron/ai/chatgpt'
import { install, settled } from '../../electron/ai/program'
import type { AiCall, AiProblem, AiState, Step } from '../../src/ai/contract'
import { BILLING, SERVICES, azureOf, opens, stays, type Service } from '../../src/ai/engines'
import { KEY, inventedAi } from '../ai/invented-ai.mjs'
import { CODE, PAGE, WHO, inventedAnt, prepare, scriptFor } from '../ai/invented-ant.mjs'
import { phoneTest } from './phone-look'
import { mainProcess, type World } from './main-process'

// The engines against invented services that speak as the pages of the real ones say. Nothing here reaches the internet.
type Invented = Awaited<ReturnType<typeof inventedAi>>
let ai: Invented
test.beforeEach(async () => { ai = await inventedAi() })
test.afterEach(() => { ai.close() })

const report: Partial<Step> = { kind: 'report', rows: [{ date: '2026-12-27', from: '09:00', to: '12:30', minutes: 0, task: 't1', customer: '', comment: 'סטטוס עם הצוות', meeting: '', said: 'סטטוס', guessed: [] }] }
const call = { facts: 'Today is 2026-12-27.\nt1 Acme Labs', turns: [{ from: 'person' as const, text: 'סטטוס\nעד 12:30' }] }
const to = (engine: Service, more: Partial<Access> = {}): Access => ({ key: KEY, host: engine === 'azure' ? 'acme-labs.openai.azure.com' : undefined, root: ai.origin, ...more })
const word = async (work: Promise<unknown>) => { try { await work; return 'ok' } catch (error) { return error instanceof Problem ? error.word : String(error) } }
/** The keychain of the Mac. Denied, it gives nothing and keeps everything, and it can still be written and deleted. */
function keychain() {
  const secrets = new Map<string, string>()
  let denied = false
  return {
    deny: (is: boolean) => { denied = is }, kept: () => [...secrets.keys()].sort(), saved: (name: string) => secrets.get('hrs-desktop-ai' + name),
    keychain: {
      getPassword: async (service: string, user: string) => { if (denied) throw Error('The user denied it.'); return secrets.get(service + user) ?? null },
      setPassword: async (service: string, user: string, value: string) => { secrets.set(service + user, value) }, deletePassword: async (service: string, user: string) => secrets.delete(service + user)
    }
  }
}
/** What a list has to look like, and which way each engine is asked. */
const EXPECTED: Record<Exclude<Service, 'chatgpt'>, { names: string[]; says: Array<[string, AiProblem | 'model', number]> }> = {
  claude: { names: ['Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5'], says: [['credit', 'credit', 1], ['limit', 'limit', 2], ['spent', 'limit', 1], ['busy', 'busy', 2], ['gone', 'model', 1], ['retention', 'model', 1], ['refused', 'refused', 1], ['cut', 'form', 2]] },
  openai: { names: ['GPT-6.3 Astra', 'GPT-6.2 Sol', 'GPT-6.1 Terra', 'GPT-6 Luna'], says: [['credit', 'credit', 1], ['limit', 'limit', 2], ['spent', 'limit', 1], ['busy', 'busy', 2], ['gone', 'model', 1], ['refused', 'refused', 1], ['cut', 'form', 2]] },
  gemini: { names: ['Gemini Helium', 'Gemini 4 Carbon', 'Gemini 4 Neon', 'Gemini 3.8 Flash'], says: [['credit', 'credit', 1], ['limit', 'limit', 2], ['spent', 'limit', 1], ['busy', 'busy', 2], ['gone', 'model', 1], ['off', 'off', 1], ['billing', 'billing', 1], ['refused', 'refused', 1], ['cut', 'form', 2]] },
  grok: { names: ['Grok 4.7', 'Grok 4.5'], says: [['credit', 'credit', 1], ['limit', 'limit', 2], ['busy', 'busy', 2], ['gone', 'model', 1], ['refused', 'refused', 1], ['cut', 'form', 2]] },
  mistral: { names: ['Mistral Large 4.0', 'Mistral Small 2603'], says: [['credit', 'credit', 1], ['limit', 'limit', 2], ['spent', 'limit', 1], ['busy', 'busy', 2], ['gone', 'model', 1], ['cut', 'form', 2]] },
  deepseek: { names: ['DeepSeek-V4.1-Flash', 'DeepSeek-V4-Pro'], says: [['credit', 'credit', 1], ['limit', 'limit', 2], ['busy', 'busy', 2], ['refused', 'refused', 1], ['empty', 'form', 2], ['cut', 'form', 2]] },
  groq: { names: ['Qwen3.8 27B', 'GPT OSS 120B', 'GPT OSS 20B'], says: [['limit', 'limit', 2], ['long', 'limit', 1], ['busy', 'busy', 2], ['form', 'form', 2], ['cut', 'form', 2], ['gone', 'model', 1]] },
  openrouter: { names: ['Gemini Helium', 'GPT-6.2 Sol', 'Claude Haiku 5.5', 'Claude Opus 5.6'], says: [['credit', 'credit', 1], ['limit', 'limit', 2], ['spent', 'limit', 1], ['busy', 'busy', 2], ['refused', 'refused', 1], ['gone', 'model', 1]] },
  azure: { names: [], says: [['limit', 'limit', 2], ['busy', 'busy', 2], ['refused', 'refused', 1], ['gone', 'model', 1]] }
}

for (const [engine, { names, says }] of Object.entries(EXPECTED) as Array<[Service, (typeof EXPECTED)['claude']]>) test(engine + ' is asked the way its page says, and every refusal has one word', async () => {
  let model: Model = { id: 'reader', name: 'reader' }
  if (engine !== 'azure') {
    const all = await models(engine, to(engine))
    expect(all.map(({ name }) => name)).toEqual(names)
    model = all.find(({ id }) => id === ENGINES[engine].first[0])!
    expect(await word(models(engine, to(engine, { key: 'another-key' })))).toBe('key')
  }
  ai.say(report)
  // The invented service refuses what the real one would refuse, so an answer means that the request was right.
  expect(await step(engine, model, call, to(engine))).toMatchObject(report)
  const { body } = ai.heard.at(-1)!, sent = JSON.stringify(body)
  expect(body).toMatchObject({ model: model.id })
  expect(sent).toContain('Today is 2026-12-27.')
  expect(sent).toContain('סטטוס\\nעד 12:30')
  expect(sent).not.toContain(KEY)
  expect(await word(step(engine, model, call, to(engine, { key: 'another-key' })))).toBe('key')
  // How often it is asked says whether there was a second try.
  for (const [problem, expected, asked] of says) {
    const before = ai.heard.length
    ai.meet(problem, problem)
    expect([problem, await word(step(engine, model, call, to(engine))), ai.heard.length - before]).toEqual([problem, expected, asked])
    ai.next.length = 0
    ai.meet(problem)
    if (asked === 2) expect([problem, await word(step(engine, model, call, to(engine)))]).toEqual([problem, 'ok'])
    ai.next.length = 0
  }
})

test('a list without anything useful and an answer in a wrong form are no crash', async () => {
  ai.say({ kind: 'report', rows: [] })
  expect(await word(step('claude', { id: 'claude-opus-5-6', name: '' }, call, to('claude')))).toBe('form')
  ai.say({ kind: 'answer', text: 'Hello' })
  ai.meet('form')
  expect(await word(step('claude', { id: 'claude-opus-5-6', name: '' }, call, to('claude')))).toBe('ok')
  expect(await word(models('groq', to('groq', { root: ai.origin + '/nothing' })))).toBe('model')
  expect(await word(models('claude', to('claude', { root: 'http://127.0.0.1:9' })))).toBe('network')
})

test('only what a model can do is asked of it, and a key that no header can hold is not sent', async () => {
  const [opus, , haiku] = await models('claude', to('claude'))
  expect([opus.low, haiku.low]).toEqual([true, false])
  await step('claude', haiku, call, to('claude'))
  expect(ai.heard.at(-1)!.body.output_config).not.toHaveProperty('effort')
  const before = ai.heard.length
  expect(await word(models('openai', to('openai', { key: 'מפתח' })))).toBe('key')
  expect(ai.heard).toHaveLength(before)
})

test('Groq is asked for a long answer only after a short one was cut off', async () => {
  ai.meet('cut')
  expect(await word(step('groq', { id: 'openai/gpt-oss-120b', name: '', low: true }, call, to('groq')))).toBe('ok')
  expect(ai.heard.map(({ body }) => body.max_completion_tokens)).toEqual([undefined, 8000])
})

test.describe('a page of Botti', () => {
  const asks: AiCall = { facts: 'NOW\nToday is Thu 17 Dec 2026.', turns: [{ from: 'app', text: '{"table":1,"title":"Hours by customer"}' }, { from: 'person', text: 'לאן הלך דצמבר?' }] }
  const page = { say: 'רוב דצמבר הלך ל-Acme.', views: [{ as: 'chart', title: 'דצמבר', table: 1, layers: [{ mark: 'ring', size: 'Hours', color: 'Customer' }] }] }
  /** Where each service hears how hard to think and how long the answer may be. DeepSeek knows only little and much, and nobody knows which model a deployment of Azure is. */
  const SENT: Record<Service, object> = {
    claude: { output_config: { effort: 'medium' }, max_tokens: 32_000, stream: true }, openai: { reasoning: { effort: 'medium' }, stream: true }, chatgpt: { reasoning: { effort: 'medium' }, stream: true }, azure: { stream: true },
    gemini: { generation_config: { thinking_level: 'medium', max_output_tokens: 32_000 } }, grok: { reasoning: { effort: 'medium' } }, mistral: { reasoning_effort: 'medium' }, deepseek: { response_format: { type: 'json_object' } },
    groq: { reasoning_effort: 'medium' }, openrouter: { reasoning: { effort: 'medium' }, max_tokens: 32_000 }
  }
  /** The key of a service, or the token of a sign-in with ChatGPT. */
  async function access(engine: Service): Promise<Access> {
    if (engine !== 'chatgpt') return to(engine)
    const attempt = chatgpt.begin(1455, 'urn:uuid:00000000-0000-4000-8000-000000000001', { client: '', sub: '', email: '' }, ''), { code, client } = chatgpt.cameBack(attempt, ai.allow(attempt.address))
    return to(engine, { key: (await chatgpt.exchange(attempt, code, client, ai.origin)).tokens.access })
  }
  for (const engine of Object.keys(SERVICES) as Service[]) test(engine + ' gives the next step, and has the form in words when it does not take it', async () => {
    const way = await access(engine), model: Model = engine === 'azure' ? { id: 'reader', name: 'reader' } : (await models(engine, way)).find(({ id }) => id === ENGINES[engine].first[0])!
    /** What came of it, and how often the service was asked. */
    const asked = async (which: Model, ...problems: string[]) => {
      const before = ai.heard.length
      ai.next.length = 0; ai.meet(...problems)
      return [await word(thought(engine, which, asks, way)), ai.heard.length - before]
    }
    ai.thinks(page)
    expect(await thought(engine, model, asks, way)).toMatchObject({ kind: 'page', page })
    const { body } = ai.heard.at(-1)!, sent = JSON.stringify(body)
    expect(body).toMatchObject({ model: model.id, ...SENT[engine] })
    expect(/"(?:effort|reasoning_effort|thinking_level)":/.test(sent)).toBe(engine !== 'deepseek' && engine !== 'azure')
    for (const part of ['You are Botti', 'Today is Thu 17 Dec 2026.', 'Hours by customer', 'לאן הלך דצמבר?']) expect(sent).toContain(part)
    expect(sent).not.toContain(way.key)
    // A wrong answer gets one new try, and hears what was wrong. The first request of a question says nothing about it.
    const last = (at: number) => JSON.stringify(ai.heard.at(at)!.body)
    expect(await asked(model, 'form')).toEqual(['ok', 2])
    expect([last(-2).includes('Your last answer was'), last(-1).includes('Your last answer was')]).toEqual([false, true])
    expect(await asked(model, 'form', 'form')).toEqual(['form', 2])
    expect(await asked(model, 'cut')).toEqual(['ok', 2])
    expect(last(-1)).toContain('Your last answer was not one whole JSON object')

    // The person cancels, and two minutes are the end for all tries together.
    ai.meet('hang')
    const stop = new AbortController(), before = ai.heard.length, stopped = word(thought(engine, model, asks, { ...way, signal: stop.signal }))
    await expect.poll(() => ai.heard.length).toBe(before + 1)
    stop.abort()
    expect(await stopped).toBe('stopped')
    const { timeout } = AbortSignal, times: number[] = []
    AbortSignal.timeout = time => { times.push(time); return timeout.call(AbortSignal, 60) }
    try { expect(await asked(model, 'form', 'hang')).toEqual(['busy', 2]) } finally { AbortSignal.timeout = timeout }
    expect(times).toEqual([120_000])

    if (engine === 'deepseek') return // It never gets a form that it could refuse.
    const small: Model = { ...model, id: model.id + '-small' }, form = '"layers":{"type":"array"'
    expect(await asked(small, 'unformed')).toEqual(['ok', 2])
    const [first, second] = ai.heard.slice(-2).map(({ body }) => JSON.stringify(body))
    expect([first.includes(form), second.includes(form), second.includes(form.replaceAll('"', '\\"'))]).toEqual([true, false, true])
    // From then on it is asked in words at once.
    expect(await asked(small)).toEqual(['ok', 1])
    expect(await asked(small, 'form')).toEqual(['ok', 2])
    expect(await asked(small, 'unformed')).toEqual(['busy', 1])
    // A service that does not say what was wrong may mean the form as well. When words do not help either, it was not the form.
    const other = { ...model, id: model.id + '-other' }
    expect(await asked(other, 'odd', 'odd')).toEqual(['busy', 2])
    expect(await asked(other, 'odd')).toEqual(['ok', 2])
    expect(await asked(other)).toEqual(['ok', 1])
    expect(JSON.stringify(ai.heard.at(-1)!.body)).not.toContain(form)
    expect(await asked(model)).toEqual(['ok', 1])
    expect(JSON.stringify(ai.heard.at(-1)!.body)).toContain(form)
  })

  test('a report is not asked again when its form is refused', async () => {
    ai.meet('unformed')
    expect([await word(step('claude', { id: 'claude-opus-5-6', name: '' }, call, to('claude'))), ai.heard.length]).toEqual(['busy', 1])
  })
})

test('the person can stop a request', async () => {
  ai.meet('hang')
  const stop = new AbortController(), asked = word(step('claude', { id: 'claude-opus-5-6', name: '' }, call, to('claude', { signal: stop.signal })))
  await expect.poll(() => ai.heard.length).toBe(1)
  stop.abort()
  expect(await asked).toBe('stopped')
})

test('an address of Azure is one of its two kinds, with the deployment', () => {
  expect(azureOf(' https://Acme-Labs.openai.azure.com/openai/deployments/reader/chat/completions?api-version=2026-01-01 ')).toEqual({ host: 'acme-labs.openai.azure.com', deployment: 'reader' })
  expect(azureOf('acme.services.ai.azure.com')).toEqual({ host: 'acme.services.ai.azure.com', deployment: '' })
  for (const wrong of ['http://acme.openai.azure.com', 'https://acme.openai.azure.com.example.invalid/deployments/x', 'https://example.invalid/acme.openai.azure.com/deployments/x', 'https://a@b.openai.azure.com', '']) expect(azureOf(wrong).host).toBe('')
})

test('a link of the page opens only the pages of the engines', () => {
  // A browser writes an address its own way, with a "/" behind a bare name.
  for (const { key } of Object.values(SERVICES)) if (key) expect(opens(new URL(key).href)).toBe(true)
  for (const good of ['https://chatgpt.com/settings/usage', 'https://auth.openai.com/api/accounts/authorize?client_id=x']) expect(opens(good)).toBe(true)
  for (const wrong of ['', 'about:blank', 'https://example.invalid/', 'https://auth.openai.com/api/accounts/authorize.example.invalid?x', 'https://platform.claude.com/keys/api-keys/more', 'file:///etc/hosts']) expect(opens(wrong)).toBe(false)
})

/** Which of these addresses web/server/guard.ts lets through, in a process of its own. Behind the guard nothing goes out. */
const through = (env: Record<string, string>, azure: string, addresses: string[]): string[] => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `
  import net from 'node:net'
  let out; net.Socket.prototype.connect = function () { out = true; return this }
  const { reach } = await import(${JSON.stringify(pathToFileURL(path.resolve('web/server/guard.ts')).href)}); reach(${JSON.stringify(azure)})
  console.log(JSON.stringify(${JSON.stringify(addresses)}.filter(one => { const [host, port] = one.split(':'); out = false; new net.Socket().on('error', () => {}).connect({ host, port: Number(port) }); return out })))
`], { env: { PATH: process.env.PATH!, ...env }, encoding: 'utf8' }))
phoneTest('the server of the phone version reaches each engine by its exact name, and one resource of Azure', () => {
  const engines = [...new Set([...Object.values(ENGINES).flatMap(({ host }) => host || []), 'auth.openai.com'])].map(host => host + ':443'), mine = 'acme-labs.openai.azure.com:443'
  const others = ['api.openai.com:80', 'api.openai.com.example.invalid:443', 'example.invalid:443', 'orchid-labs.openai.azure.com:443', '127.0.0.1:11434', '127.0.0.1:9', 'chatgpt.com:443', 'platform.claude.com:443']
  const all = [...engines, mine, ...others], real = { HRS_WEB_MODE: 'real' }
  expect(through(real, 'acme-labs.openai.azure.com', all)).toEqual([...engines, mine])
  for (const azure of ['', 'example.invalid', 'acme-labs.openai.azure.com.example.invalid']) expect(through(real, azure, [mine, 'example.invalid:443'])).toEqual([])
  // Invented engines only beside an invented HRS, and then nothing else.
  expect(through({ ...real, HRS_AI_ORIGIN: 'http://127.0.0.1:9' }, '', ['127.0.0.1:9'])).toEqual([])
  expect(through({ ...real, HRS_AI_ORIGIN: 'http://127.0.0.1:9', HRS_WEB_ORIGIN: 'http://127.0.0.1:8' }, '', ['127.0.0.1:8', '127.0.0.1:9', '127.0.0.1:7', ...engines])).toEqual(['127.0.0.1:8', '127.0.0.1:9'])
  expect(() => through({ ...real, HRS_AI_ORIGIN: 'https://example.invalid' }, '', [])).toThrow()
})

test.describe('the own plan of ChatGPT', () => {
  const nobody = { client: '', sub: '', email: '' }, host = 'urn:uuid:00000000-0000-4000-8000-000000000001'
  const sol: Model = { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', low: true }
  const begin = (known = nobody, hint = '') => chatgpt.begin(1455, host, known, hint)
  async function signIn(known = nobody, how: object = {}) {
    const attempt = begin(known), { code, client } = chatgpt.cameBack(attempt, ai.allow(attempt.address, how))
    return chatgpt.exchange(attempt, code, client, ai.origin)
  }

  test('one sign-in registers HRS Desktop, and the next one is the same registration', async () => {
    const first = await signIn()
    expect(first.known).toEqual({ client: expect.stringMatching(/^oaiapp_/), sub: 'user-invented', email: 'dana@example.invalid' })
    expect((await signIn(first.known)).known).toEqual(first.known)
    expect(ai.registered).toHaveLength(1)
    const again = new URL(begin(first.known, first.tokens.id).address).searchParams
    expect([again.get('client_id'), again.get('agent_name_hint'), again.get('id_token_hint'), again.get('login_hint')]).toEqual([first.known.client, null, first.tokens.id, 'dana@example.invalid'])
    // Windows does not open a longer address.
    const long = begin(first.known, 'x'.repeat(1500)).address
    expect([long.length < 2081, new URL(long).searchParams.get('id_token_hint'), new URL(long).searchParams.get('login_hint')]).toEqual([true, null, 'dana@example.invalid'])
  })

  test('the pasted text may be the whole address, a part of it or have spaces, but it belongs to this attempt', async () => {
    const attempt = begin(), back = ai.allow(attempt.address)
    for (const pasted of [back, `  ${back}\n`, back.split('?')[1], '?' + back.split('?')[1], back.replace('http://', ''), back.replace('&state', '\n&state')]) expect(chatgpt.cameBack(attempt, pasted).code).toBeTruthy()
    for (const pasted of ['', 'hello', 'https://example.invalid/?code=1', ai.allow(begin().address), back.replace(/&client_id=[^&]*/, '')]) expect(await word((async () => chatgpt.cameBack(attempt, pasted))())).toBe('form')
    expect(await word((async () => chatgpt.cameBack(attempt, ai.allow(attempt.address, { no: true })))())).toBe('refused')
  })

  test('an ID token counts only with the right signature, for this program and this attempt', async () => {
    for (const claims of [{ iss: 'https://example.invalid' }, { aud: 'oaiapp_other' }, { aud: ['oaiapp_other', 'x'] }, { exp: 1 }, { iat: 9e9 }, { nonce: 'other' }, { sub: '' }]) {
      ai.claims = claims
      expect([claims, await word(signIn())]).toEqual([claims, 'key'])
    }
    // The clock of this computer is four minutes behind.
    ai.claims = { iat: Date.now() / 1000 + 240 }
    expect((await signIn()).known.sub).toBe('user-invented')
    ai.claims = {}
    const attempt = begin(), { code, client } = chatgpt.cameBack(attempt, ai.allow(attempt.address)), real = globalThis.fetch
    // The same token with another signature, and one that says it needs none.
    for (const change of [(token: string) => token.replace(/.{8}$/, 'AAAAAAAA'), (token: string) => Buffer.from('{"alg":"none"}').toString('base64url') + token.slice(token.indexOf('.'), token.lastIndexOf('.') + 1)]) {
      const next = begin(), came = chatgpt.cameBack(next, ai.allow(next.address))
      globalThis.fetch = async (...asked) => { const got = await real(...asked); if (!String(asked[0]).endsWith('/oauth/token')) return got; const all = await got.json(); return Response.json({ ...all, id_token: change(all.id_token) }) }
      try { expect(await word(chatgpt.exchange(next, came.code, came.client, ai.origin))).toBe('key') } finally { globalThis.fetch = real }
    }
    expect(await word(chatgpt.exchange({ ...attempt, proof: 'other' }, code, client, ai.origin))).toBe('key')
  })

  test('without leave to use the plan there is no connection', async () => {
    ai.scope = 'openid profile email'
    expect(await word(signIn())).toBe('refused')
  })

  test('the answer comes as a stream and counts only when it is complete', async () => {
    const { tokens } = await signIn(), access = to('chatgpt', { key: tokens.access })
    expect((await models('chatgpt', access)).map(({ name }) => name)).toEqual(['GPT-6.2 Sol', 'GPT-6.3 Astra'])
    ai.say(report)
    expect(await step('chatgpt', sol, call, access)).toMatchObject(report)
    for (const [problem, expected] of [['limit', 'limit'], ['busy', 'busy'], ['noPlan', 'refused'], ['refused', 'refused'], ['cut', 'form'], ['broken', 'form'], ['failed', 'busy'], ['form', 'form']]) {
      ai.meet(problem, problem)
      expect([problem, await word(step('chatgpt', sol, call, access))]).toEqual([problem, expected])
      ai.next.length = 0
    }
  })

  test('each refresh gives a new pair, an old one ends the sign-in, and a service that is down does not', async () => {
    const { known: { client }, tokens } = await signIn()
    ai.meet('busy')
    expect(await word(chatgpt.renew(client, tokens, ai.origin))).toBe('busy')
    const next = await chatgpt.renew(client, tokens, ai.origin)
    expect(next.access).not.toBe(tokens.access)
    expect(await word(chatgpt.renew(client, tokens, ai.origin))).toBe('key')
    ai.meet('busy')
    expect(await chatgpt.revoke(client, next, ai.origin)).toBe(true)
    expect(ai.revoked).toEqual([next.refresh])
    expect(await word(chatgpt.renew(client, next, ai.origin))).toBe('key')
  })
})

test.describe('the account', () => {
  /** electron/ipc/ai.ts with its own store and vault. The services are the invented ones, reached by their real names. */
  function app(world: Partial<World> = {}) {
    let back = 0, azure = ''
    const main = mainProcess('ipc/ai', { ...world, fetch: (async (url: string, init: RequestInit) => {
      // As in web/server/guard.ts: when the socket opens, only the resource that was named is reached.
      await new Promise(setImmediate)
      if (/azure/.test(url) && new URL(url).host !== azure) throw Error('Not allowed: ' + url)
      return fetch(url.replace('https://', ai.origin + '/'), init)
    }) as typeof fetch })
    main.exports.registerAiIpc(() => main.sender, () => { back++ }, (host: string) => { azure = host })
    const ask = <T = AiState>(name: string, ...args: unknown[]) => main.invoke('ai:' + name, ...args) as Promise<T>
    return { ...main, ask, back: () => back, kept: () => [...main.secrets.keys()] }
  }

  test('a key is kept when the engine takes it, and the page never sees it', async () => {
    const it = app()
    expect(await it.ask('state')).toEqual({ engine: null, model: '', modelName: '', kept: [], who: '', problem: null })
    expect(await it.ask('connect', 'claude', 'another-key')).toMatchObject({ engine: null, kept: [], problem: 'key' })
    expect(it.kept()).toEqual([])
    expect(it.news).toEqual([])
    expect(await it.ask('connect', 'claude', `  ${KEY}\n`)).toEqual({ engine: 'claude', model: 'claude-opus-5-6', modelName: 'Opus 5.6', kept: ['claude'], who: '', problem: null })
    expect(ai.heard.at(-1)!.body).toMatchObject({ model: 'claude-opus-5-6', output_config: { effort: 'low' } })
    expect(it.kept()).toEqual(['hrs-desktop-aiclaude'])
    expect(JSON.stringify([it.news, it.world.stores])).not.toContain(KEY)
    // Without credit the key is right all the same. The engine in use before is still there.
    ai.meet('credit')
    expect(await it.ask('connect', 'openai', KEY)).toMatchObject({ engine: 'openai', modelName: 'GPT-6.2 Sol', kept: ['claude', 'openai'], problem: 'credit' })
    expect(await it.ask('connect', 'gemini', 'another-key')).toMatchObject({ engine: 'openai', kept: ['claude', 'openai'], problem: 'key' })
    expect(await it.ask('state')).toMatchObject({ engine: 'openai', problem: 'credit' })
    expect(await it.ask('use', 'claude')).toMatchObject({ engine: 'claude', modelName: 'Opus 5.6', problem: null })
    expect(await it.ask('use', null)).toMatchObject({ engine: null, kept: ['claude', 'openai'] })
    expect(await it.ask('use', 'local')).toMatchObject({ engine: 'local', model: '' })
    await expect(it.ask('use', 'grok')).rejects.toThrow('Not connected')
    expect(await it.ask('forget', 'openai')).toMatchObject({ engine: 'local', kept: ['claude'] })
    expect(it.kept()).toEqual(['hrs-desktop-aiclaude'])
    expect(it.news.at(-1)).toEqual(['ai:changed', { engine: 'local', model: '', modelName: '', kept: ['claude'], who: '', problem: null }])
  })

  test('what is wrong with the Google project is no fault of the key, and the list of models shows when the API is on again', async () => {
    const it = app()
    for (const [project, after] of [['off', null], ['billing', 'billing']] as const) {
      ai.project = project
      expect(await it.ask('connect', 'gemini', KEY)).toMatchObject({ problem: project })
      ai.project = ''
      expect(await it.ask('connect', 'gemini', KEY)).toMatchObject({ engine: 'gemini', kept: ['gemini'], problem: null })
      ai.project = project
      expect(await it.ask('turn', call)).toEqual({ problem: project })
      await it.ask('models')
      expect(await it.ask('state')).toMatchObject({ engine: 'gemini', kept: ['gemini'], problem: project })
      ai.project = ''
      expect(await it.ask('models')).toHaveLength(4)
      expect(await it.ask('state')).toMatchObject({ problem: after })
      expect(await it.ask('turn', call)).toMatchObject({ step: { text: 'Hello.' } })
      expect(await it.ask('state')).toMatchObject({ problem: null })
      await it.ask('forget', 'gemini')
      expect(it.kept()).toEqual([])
    }
  })

  test('Gemini has a key and no sign-in', async () => {
    const it = app()
    expect(await it.ask('state')).not.toHaveProperty('google')
    for (const name of ['signInGoogle', 'googleFile']) await expect(it.ask(name)).rejects.toThrow()
    expect(await it.ask('connect', 'gemini', KEY)).not.toHaveProperty('signedIn')
    expect(['https://accounts.google.com/o/oauth2/v2/auth?client_id=x', 'https://console.cloud.google.com/auth/clients', SERVICES.gemini.key].map(opens)).toEqual([false, false, true])
  })

  test('the model can be changed, and one that the service took away makes room for the first choice', async () => {
    const it = app()
    await it.ask('connect', 'claude', KEY)
    expect(await it.ask('models')).toEqual([{ id: 'claude-opus-5-6', name: 'Opus 5.6' }, { id: 'claude-sonnet-5-6', name: 'Sonnet 5.6' }, { id: 'claude-haiku-5-5', name: 'Haiku 5.5' }])
    expect(await it.ask('model', 'claude-haiku-5-5')).toMatchObject({ modelName: 'Haiku 5.5' })
    await expect(it.ask('model', 'claude-other')).rejects.toThrow('Unknown model')
    ai.meet('gone')
    expect(await it.ask('turn', call)).toMatchObject({ step: { kind: 'answer' } })
    expect(await it.ask('state')).toMatchObject({ modelName: 'Opus 5.6', problem: null })
  })

  test('an organisation that may not use the newest Claude gets the next one', async () => {
    const it = app()
    ai.meet('retention')
    expect(await it.ask('connect', 'claude', KEY)).toMatchObject({ engine: 'claude', modelName: 'Sonnet 5.6', problem: null })
    // Also when the organisation decides that later.
    await it.ask('models')
    expect(await it.ask('model', 'claude-opus-5-6')).toMatchObject({ modelName: 'Opus 5.6' })
    ai.meet('retention')
    expect(await it.ask('turn', call)).toMatchObject({ step: { kind: 'answer' } })
    expect(await it.ask('state')).toMatchObject({ modelName: 'Sonnet 5.6', problem: null })
  })

  test('the state tells what the last request met, and a new request ends the one before', async () => {
    const it = app()
    expect(await it.ask('turn', call)).toEqual({ problem: 'key' })
    await it.ask('connect', 'claude', KEY)
    ai.meet('limit', 'limit')
    expect(await it.ask('turn', call)).toEqual({ problem: 'limit' })
    expect(await it.ask('state')).toMatchObject({ engine: 'claude', problem: 'limit' })
    ai.meet('hang')
    const asked = ai.heard.length, first = it.ask<object>('turn', call)
    await expect.poll(() => ai.heard.length).toBe(asked + 1)
    expect(await it.ask('turn', call)).toMatchObject({ step: { text: 'Hello.' } })
    expect(await first).toEqual({ problem: 'stopped' })
    expect(await it.ask('state')).toMatchObject({ problem: null })
    ai.meet('hang')
    const second = it.ask<object>('turn', call)
    await expect.poll(() => ai.heard.length).toBe(asked + 3)
    await it.ask('stop', 'turn')
    expect(await second).toEqual({ problem: 'stopped' })
    // Whoever turns the engine off wants nothing more to go there.
    ai.meet('hang')
    const third = it.ask<object>('turn', call)
    await expect.poll(() => ai.heard.length).toBe(asked + 4)
    await it.ask('use', null)
    expect(await third).toEqual({ problem: 'stopped' })
  })

  test('a question to Botti and a report do not end each other, and Cancel ends only its own', async () => {
    const it = app(), hello = { thought: { kind: 'page', page: { say: 'Hello.', views: [], next: [] } } }
    expect(await it.ask('think', call)).toEqual({ problem: 'key' })
    await it.ask('connect', 'claude', KEY)
    // The tables for a page can be longer than anything in a report.
    const long = { facts: '', turns: [{ from: 'app', text: 'x'.repeat(300_000) }, ...call.turns] }
    expect(await it.ask('think', long)).toEqual(hello)
    await expect(it.ask('turn', long)).rejects.toThrow('Invalid text')
    ai.meet('hang')
    const asked = ai.heard.length, first = it.ask<object>('think', call)
    await expect.poll(() => ai.heard.length).toBe(asked + 1)
    expect(await it.ask('turn', call)).toMatchObject({ step: { text: 'Hello.' } })
    expect(await it.ask('think', call)).toEqual(hello)
    expect(await first).toEqual({ problem: 'stopped' })
    const kinds = ['think', 'turn'] as const
    for (const [i, own] of kinds.entries()) {
      ai.meet('hang', 'hang')
      const both = kinds.map(kind => it.ask<object>(kind, call)), ended: string[] = []
      both.forEach((one, at) => void one.then(() => ended.push(kinds[at])))
      await expect.poll(() => ai.heard.length).toBe(asked + 5 + 2 * i)
      await it.ask('stop', own)
      expect(await both[i]).toEqual({ problem: 'stopped' })
      // The other one is still on its way, until its own Cancel.
      expect(ended).toEqual([own])
      await it.ask('stop', kinds[1 - i])
      expect(await both[1 - i]).toEqual({ problem: 'stopped' })
    }
    for (const wrong of [undefined, 'all', null]) await expect(it.ask('stop', wrong), String(wrong)).rejects.toThrow()
    ai.meet('hang')
    const last = it.ask<object>('think', call)
    await expect.poll(() => ai.heard.length).toBe(asked + 8)
    await it.ask('use', null)
    expect(await last).toEqual({ problem: 'stopped' })
  })

  test('an attempt to connect can be stopped, and trouble with the connection is over when the engine answers', async () => {
    const it = app()
    ai.meet('hang')
    const asked = it.ask('connect', 'claude', KEY)
    await expect.poll(() => ai.heard.length).toBe(2)
    await it.ask('stop', 'connect')
    expect(await asked).toMatchObject({ engine: null, kept: [], problem: 'stopped' })
    expect(it.kept()).toEqual([])
    await it.ask('connect', 'claude', KEY)
    ai.meet('busy', 'busy')
    await it.ask('turn', call)
    expect(await it.ask('state')).toMatchObject({ problem: 'busy' })
    await it.ask('models')
    expect(await it.ask('state')).toMatchObject({ problem: null })
    // A list says nothing about a limit. What another engine meets is not what a "Disconnect" met.
    ai.meet('limit', 'limit')
    await it.ask('turn', call); await it.ask('models')
    expect(await it.ask('state')).toMatchObject({ problem: 'limit' })
    expect(await it.ask('forget', 'gemini')).toMatchObject({ engine: 'claude', problem: null })
    expect(await it.ask('state')).toMatchObject({ problem: 'limit' })
  })

  test('the invented services are only for tests: not in a packaged app, not beside the real HRS, not on another computer', async () => {
    let asked = ''
    const host = async (isPackaged: boolean, env: Record<string, string>) => {
      const main = mainProcess('ipc/ai', {
        env: { HRS_AI_ORIGIN: ai.origin, ...env }, electron: { app: { isPackaged, getPath: () => '/app', on() {} } }, fetch: (async (url: string) => { asked = new URL(url).host; throw Error('no network') }) as unknown as typeof fetch
      })
      main.exports.registerAiIpc(() => main.sender, null)
      expect(await main.invoke('ai:connect', 'claude', KEY)).toMatchObject({ problem: 'network' })
      return asked
    }
    const here = new URL(ai.origin).host, there = 'api.anthropic.com'
    expect([await host(false, { HRS_E2E: '1' }), await host(false, { HRS_WEB_ORIGIN: 'http://127.0.0.1:9' })]).toEqual([here, here])
    for (const [packed, env] of [[true, { HRS_E2E: '1' }], [false, {}], [false, { HRS_WEB_ORIGIN: 'https://hrs.example.invalid' }], [false, { HRS_E2E: '1', HRS_AI_ORIGIN: 'http://example.invalid:80' }]] as Array<[boolean, Record<string, string>]>) expect(await host(packed, env)).toBe(there)
  })

  test('nothing of what was sent stands in an error', async () => {
    const it = app(), secret = 'a private sentence'
    for (const [name, ...args] of [['connect', secret, KEY], ['connect', 'azure', secret, 'https://example.invalid'], ['connect', 'chatgpt', secret], ['use', secret], ['forget', secret], ['turn', secret], ['turn', { facts: secret, turns: [] }], ['turn', { facts: '', turns: [{ from: secret, text: '' }] }],
      ['turn', { facts: '', turns: [{ from: 'person', text: secret.repeat(9999) }] }], ['turn', { facts: secret.repeat(99999), turns: call.turns }], ['model', ''],
      ['think', secret], ['think', { facts: secret, turns: [] }], ['think', { facts: '', turns: [{ from: secret, text: '' }] }], ['think', { facts: '', turns: [{ from: 'app', text: secret.repeat(30_000) }] }]] as Array<[string, ...unknown[]]>) {
      const error = await it.ask(name, ...args).then(() => 'no error', String)
      expect(error).toMatch(/^Error: /)
      expect(error).not.toContain(secret)
    }
  })

  test('Azure is one resource with one deployment', async () => {
    const it = app()
    // No list says before that the key is right. Without an answer nothing is kept.
    for (const [problem, ...met] of [['network', 'gone'], ['network', 'lost'], ['busy', 'busy', 'busy'], ['key', 'key']]) {
      ai.meet(...met)
      expect(await it.ask('connect', 'azure', KEY, 'https://acme-labs.openai.azure.com/openai/deployments/other')).toMatchObject({ engine: null, kept: [], who: '', problem })
      expect(it.kept()).toEqual([])
    }
    expect(await it.ask('connect', 'azure', KEY, 'https://acme-labs.openai.azure.com/openai/deployments/reader')).toEqual({ engine: 'azure', model: 'reader', modelName: 'reader', kept: ['azure'], who: 'acme-labs.openai.azure.com', problem: null })
    expect(await it.ask('models')).toEqual([{ id: 'reader', name: 'reader' }])
    expect(ai.heard.at(-1)).toMatchObject({ host: 'acme-labs.openai.azure.com', body: { model: 'reader' } })
    // Another resource while one is still being tried, and then again the one that is kept.
    ai.meet('hang', 'key')
    const asked = ai.heard.length, first = it.ask('connect', 'azure', KEY, 'https://orchid-labs.openai.azure.com/openai/deployments/reader')
    await expect.poll(() => ai.heard.length).toBe(asked + 1)
    expect(await it.ask('connect', 'azure', KEY, 'https://birch-labs.openai.azure.com/openai/deployments/reader')).toMatchObject({ who: 'acme-labs.openai.azure.com', problem: 'key' })
    expect(await first).toMatchObject({ problem: 'stopped' })
    expect(await it.ask('turn', call)).toMatchObject({ step: { text: 'Hello.' } })
  })

  test('"Continue with ChatGPT": the browser comes back to this computer', async () => {
    const it = app(), { address, who } = await it.ask<{ address: string; who: string }>('signIn')
    expect([opens(address), who]).toEqual([true, ''])
    // Asked again it is the same attempt.
    expect((await it.ask<{ address: string }>('signIn')).address).toBe(address)
    const went = it.ask('signedIn', ''), back = ai.allow(address)
    expect((await fetch(back.replace('state=', 'state=x'))).status).toBe(200)
    expect((await fetch(new URL('/other', back))).status).toBe(404)
    expect(await (await fetch(back)).text()).toContain('Signed in.')
    expect(await went).toEqual({ engine: 'chatgpt', model: 'gpt-6.2-sol', modelName: 'GPT-6.2 Sol', kept: ['chatgpt'], signedIn: true, who: 'dana@example.invalid', problem: null })
    expect(it.back()).toBe(2)
    await expect(fetch(back)).rejects.toThrow()
    expect(JSON.stringify([it.news, it.world.stores])).not.toMatch(/access-|refresh-|eyJ/)
    // Two at once after the hour is over: one refresh, because the second one would end the sign-in.
    ai.expire()
    const before = ai.heard.length
    await Promise.all([it.ask('models'), it.ask('turn', call)])
    expect(ai.heard.slice(before).filter(one => one.path.endsWith('/oauth/token'))).toHaveLength(1)
    expect(await it.ask('state')).toMatchObject({ engine: 'chatgpt', problem: null })
    // Signing out ends it at OpenAI too. The registration stays for the next time.
    expect(await it.ask('forget', 'chatgpt')).toMatchObject({ engine: null, kept: [], problem: null })
    expect(ai.revoked).toHaveLength(1)
    expect(it.kept()).toEqual([])
    expect((await it.ask<{ who: string }>('signIn')).who).toBe('dana@example.invalid')
    expect((await it.ask<{ who: string }>('signIn', true)).who).toBe('')
  })

  test('the tokens are too long for the credentials of Windows, so Electron seals them, and they stay after a new start', async () => {
    const turned = (bytes: Uint8Array) => Buffer.from(bytes.map(byte => byte ^ 1)), stores: World['stores'] = {}, windows: Partial<World> = {
      stores, keychain: { setPassword: async () => { throw Error('More than 2560 bytes') } },
      electron: { safeStorage: { isEncryptionAvailable: () => true, encryptString: (text: string) => turned(Buffer.from(text)), decryptString: (sealed: Buffer) => turned(sealed).toString() } }
    }
    const it = app(windows), { address } = await it.ask<{ address: string }>('signIn')
    expect(await it.ask('signedIn', ai.allow(address))).toMatchObject({ engine: 'chatgpt', problem: null })
    ai.expire()
    expect(await it.ask('turn', call)).toMatchObject({ step: { text: 'Hello.' } })
    const again = app(windows)
    expect(await again.ask('turn', call)).toMatchObject({ step: { text: 'Hello.' } })
    expect(Object.keys(stores['os-protected-credentials'])).toHaveLength(1)
    expect(JSON.stringify(stores)).not.toMatch(/access-|refresh-|eyJ/)
    expect(await again.ask('forget', 'chatgpt')).toMatchObject({ engine: null, problem: null })
    expect(stores['os-protected-credentials']).toEqual({})
  })

  test('a sign-in that was refused, that ended or that belongs to somebody else', async () => {
    const it = app()
    let { address } = await it.ask<{ address: string }>('signIn')
    expect(await it.ask('signedIn', 'hello')).toMatchObject({ problem: 'form' })
    expect(await it.ask('signedIn', ai.allow(address, { no: true }))).toMatchObject({ engine: null, problem: 'refused' })
    // After a "no" the page of ChatGPT has to ask again.
    ;({ address } = await it.ask<{ address: string }>('signIn'))
    expect(new URL(address).searchParams.get('prompt')).toBe('consent')
    expect(await it.ask('signedIn', ai.allow(address))).toMatchObject({ engine: 'chatgpt' })
    // The refresh token was withdrawn: the engine stays the chosen one and asks for a new sign-in.
    ai.expire(); ai.next.push('ok')
    const saved = JSON.parse(it.secrets.get('hrs-desktop-aichatgpt')!)
    it.secrets.set('hrs-desktop-aichatgpt', JSON.stringify({ ...saved, refresh: 'refresh-old' }))
    ai.next.length = 0
    expect(await it.ask('turn', call)).toEqual({ problem: 'key' })
    expect(await it.ask('state')).toMatchObject({ engine: 'chatgpt', problem: 'key', who: 'dana@example.invalid' })
    ;({ address } = await it.ask<{ address: string }>('signIn'))
    expect(new URL(address).searchParams.get('id_token_hint')).toBe(saved.id)
    expect(await it.ask('signedIn', ai.allow(address, { account: { sub: 'user-other', email: 'noa@example.invalid' } }))).toMatchObject({ problem: 'key', who: '' })
    ;({ address } = await it.ask<{ address: string }>('signIn'))
    expect(new URL(address).searchParams.get('client_id')).toBe('dynamic_agent_client')
  })

  test('the tokens of an account that is forgotten are not used any more', async () => {
    const it = app()
    let { address } = await it.ask<{ address: string }>('signIn')
    expect(await it.ask('signedIn', ai.allow(address))).toMatchObject({ engine: 'chatgpt', problem: null })
    ;({ address } = await it.ask<{ address: string }>('signIn'))
    expect(await it.ask('signedIn', ai.allow(address, { account: { sub: 'user-other', email: 'noa@example.invalid' } }))).toMatchObject({ problem: 'key', who: '' })
    const before = ai.heard.length, saved = JSON.parse(it.secrets.get('hrs-desktop-aichatgpt')!)
    expect(saved.refresh).toMatch(/^refresh-/)
    for (const until of [saved.until, 0]) {
      it.secrets.set('hrs-desktop-aichatgpt', JSON.stringify({ ...saved, until }))
      expect(await it.ask('turn', call)).toEqual({ problem: 'key' })
    }
    expect(ai.heard).toHaveLength(before)
    expect(await it.ask('state')).toMatchObject({ engine: 'chatgpt', problem: 'key' })
  })

  test('an engine that is chosen while ChatGPT is ended stays in use', async () => {
    const it = app()
    await it.ask('connect', 'mistral', KEY)
    const { address } = await it.ask<{ address: string }>('signIn')
    expect(await it.ask('signedIn', ai.allow(address))).toMatchObject({ engine: 'chatgpt', problem: null })
    const gone = it.ask('forget', 'chatgpt')
    expect(await it.ask('use', 'mistral')).toMatchObject({ engine: 'mistral', kept: ['mistral', 'chatgpt'] })
    expect(await gone).toMatchObject({ engine: 'mistral', modelName: 'Mistral Large 4.0', kept: ['mistral'], problem: null })
    expect([ai.revoked.length, it.kept()]).toEqual([1, ['hrs-desktop-aimistral']])
    expect(await it.ask('turn', call)).toMatchObject({ step: { text: 'Hello.' } })
  })

  test('after "Deny" at the Keychain a key is still kept, and the next request has it again', async () => {
    const mac = keychain(), it = app(mac)
    await it.ask('connect', 'mistral', KEY)
    const connected = await it.ask('state'), before = ai.heard.length
    mac.deny(true)
    expect(await it.ask('turn', call)).toEqual({ problem: 'withheld' })
    expect(await it.ask('state')).toEqual({ ...connected, problem: 'withheld' })
    expect(await it.ask('models')).toEqual([{ id: connected.model, name: connected.modelName }])
    expect(ai.heard).toHaveLength(before)
    // Nobody is asked again and again by something that runs by itself.
    expect(stays('withheld')).toBe(true)
    mac.deny(false)
    expect(await it.ask('models')).toHaveLength(2)
    expect(await it.ask('state')).toEqual(connected)
    mac.deny(true); await it.ask('turn', call); mac.deny(false)
    expect(await it.ask('turn', call)).toMatchObject({ step: { text: 'Hello.' } })
    expect(await it.ask('state')).toEqual(connected)
    // A key that is not there is another thing.
    mac.keychain.deletePassword('hrs-desktop-ai', 'mistral')
    expect(await it.ask('turn', call)).toEqual({ problem: 'key' })
    await it.ask('connect', 'mistral', KEY)
    mac.deny(true)
    expect(await it.ask('forget', 'mistral')).toMatchObject({ engine: null, kept: [], problem: null })
    expect(mac.kept()).toEqual([])
  })

  test('after "Deny" the sign-in with ChatGPT is still there, and Disconnect says that OpenAI was not told', async () => {
    const mac = keychain(), it = app(mac), signIn = async () => { const { address } = await it.ask<{ address: string }>('signIn'); return it.ask('signedIn', ai.allow(address)) }
    const connected = await signIn()
    expect(connected).toMatchObject({ engine: 'chatgpt', signedIn: true, problem: null })
    const saved = mac.saved('chatgpt'), before = ai.heard.length
    for (const expired of [false, true]) {
      if (expired) ai.expire()
      mac.deny(true)
      expect(await it.ask('turn', call)).toEqual({ problem: 'withheld' })
      expect(await it.ask('state')).toEqual({ ...connected, problem: 'withheld' })
      expect([mac.saved('chatgpt'), ai.heard.length]).toEqual([saved, expired ? before + 1 : before])
      mac.deny(false)
      expect(await it.ask('turn', call)).toMatchObject({ step: { text: 'Hello.' } })
      expect(await it.ask('state')).toEqual(connected)
    }
    // The last sign-in is only a hint for the next one, which counts also when its first request is denied.
    mac.deny(true)
    expect(await signIn()).toMatchObject({ engine: 'chatgpt', kept: ['chatgpt'], signedIn: true, who: 'dana@example.invalid', problem: 'withheld' })
    expect(ai.revoked).toEqual([])
    mac.deny(false)
    expect(await it.ask('turn', call)).toMatchObject({ step: { text: 'Hello.' } })
    mac.deny(true)
    expect(await it.ask('forget', 'chatgpt')).toMatchObject({ engine: null, kept: [], problem: 'network' })
    expect([ai.revoked, mac.kept()]).toEqual([[], []])
    mac.deny(false)
    await signIn()
    expect(await it.ask('forget', 'chatgpt')).toMatchObject({ engine: null, kept: [], problem: null })
    expect(ai.revoked).toHaveLength(1)
  })

  test('an id that OpenAI does not take is not kept for the next attempt', async () => {
    const it = app()
    let { address } = await it.ask<{ address: string }>('signIn')
    expect(await it.ask('signedIn', ai.allow(address).replace(/client_id=[^&]*/, 'client_id=oaiapp_other'))).toMatchObject({ engine: null, problem: 'key' })
    ;({ address } = await it.ask<{ address: string }>('signIn'))
    expect(new URL(address).searchParams.get('client_id')).toBe('dynamic_agent_client')
    expect(await it.ask('signedIn', ai.allow(address))).toMatchObject({ engine: 'chatgpt', problem: null })
  })
})

test.describe('the sign-in to Claude', () => {
  // The invented program is a script, and Windows starts only real programs.
  test.skip(process.platform === 'win32')
  const folder = () => mkdtempSync(path.join(test.info().outputPath(), 'claude-'))
  test.beforeEach(() => { mkdirSync(test.info().outputPath(), { recursive: true }) })
  /** electron/ipc/ai.ts with the invented program already in its folder. */
  function app(userData = folder(), world: Partial<World> = {}) {
    const ant = inventedAnt(userData), electron = Object.assign(new EventEmitter(), { isPackaged: true, getPath: () => userData })
    let back = 0, network = true
    const main = mainProcess('ipc/ai', {
      ...world, env: { ANTHROPIC_API_KEY: 'another', ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', anthropic_profile: 'another', INVENTED: 'stays' }, electron: { app: electron },
      fetch: (async (url: string, init: RequestInit) => { if (!network) throw Error('no network'); return fetch(url.replace('https://', ai.origin + '/'), init) }) as typeof fetch
    })
    main.exports.registerAiIpc(() => main.sender, () => { back++ })
    const ask = <T = AiState>(name: string, ...args: unknown[]) => main.invoke('ai:' + name, ...args) as Promise<T>
    const steps = () => main.news.map(([, state]) => (state as AiState).signingIn).filter((step, n, all) => step && JSON.stringify(step) !== JSON.stringify(all[n - 1]))
    return {
      ...main, ant, electron, ask, steps, back: () => back, offline: (is: boolean) => { network = !is }, key: () => main.secrets.get('hrs-desktop-aiclaude'),
      async signIn() { ant.is({ browser: 'yes' }); const state = await ask('signInClaude'); ant.is({ browser: '' }); return state }
    }
  }
  const signedIn = { engine: 'claude', model: 'claude-opus-5-6', modelName: 'Opus 5.6', kept: ['claude'], signedIn: true, who: WHO, problem: null }

  test('the browser comes back, and Claude is asked with the token of the program', async () => {
    const it = app(), went = it.ask('signInClaude')
    await expect.poll(async () => (await it.ask('state')).signingIn).toEqual({ at: 'browser', page: PAGE })
    expect(it.back()).toBe(0)
    it.ant.is({ browser: 'yes' })
    expect(await went).toEqual(signedIn)
    expect(await it.ask('state')).toEqual(signedIn)
    expect(it.back()).toBe(1)
    expect(it.steps()).toEqual([{ at: 'program', percent: 0 }, { at: 'browser', page: '' }, { at: 'browser', page: PAGE }, { at: 'claude' }])
    expect(await it.ask('turn', call)).toMatchObject({ step: { text: 'Hello.' } })
    // The token is asked for once and then held for a moment. Nothing of it is kept or shown.
    expect(it.ant.words()).toEqual(['login', 'status', 'print-credentials'])
    expect(it.key()).toBeUndefined()
    expect(JSON.stringify([it.news, it.world.stores])).not.toContain('token-')
    // Nothing of the environment can take the place of the sign-in.
    for (const { anthropic, others } of it.ant.asked()) expect([anthropic, others]).toEqual([['ANTHROPIC_CONFIG_DIR'], true])
  })

  test('a code that the browser shows does the same, and one that Anthropic does not take ends the attempt', async () => {
    const it = app(), waits = () => expect.poll(async () => (await it.ask('state')).signingIn).toEqual({ at: 'browser', page: PAGE })
    expect(await it.ask('signInCode', CODE)).toBe(false) // nobody waits for it
    let went = it.ask('signInClaude')
    await waits()
    expect(await it.ask('signInCode', 'another-code')).toBe(true)
    expect((await it.ask('state')).signingIn).toEqual({ at: 'claude' })
    expect(await went).toMatchObject({ engine: null, kept: [], problem: 'form' })
    expect(existsSync(it.ant.home)).toBe(false)
    went = it.ask('signInClaude')
    await waits()
    // From the page of another attempt, without its end, and without its beginning. The program would say nothing and wait on.
    for (const wrong of ['invented-code#before', CODE.slice(0, -1), CODE + '#', 'invented-code#', '#invented', ' ']) expect(await it.ask('signInCode', wrong)).toBe(false)
    expect((await it.ask('state')).signingIn).toEqual({ at: 'browser', page: PAGE })
    expect(await it.ask('signInCode', ` ${CODE}\n`)).toBe(true)
    expect(await it.ask('signInCode', CODE)).toBe(false) // it has one
    expect(await went).toEqual(signedIn)
  })

  test('a page that was opened again waits for the same attempt', async () => {
    const it = app(), went = it.ask('signInClaude')
    await expect.poll(async () => (await it.ask('state')).signingIn?.at).toBe('browser')
    const again = it.ask('signInClaude', true)
    it.ant.is({ browser: 'no' })
    expect([await went, await again].map(({ problem }) => problem)).toEqual(['refused', 'refused'])
    expect(it.ant.words()).toEqual(['login'])
    // It was over by then, and nothing new begins.
    expect(await it.ask('signInClaude', true)).toEqual(await it.ask('state'))
    expect(it.ant.words()).toEqual(['login'])
  })

  test('only a missing network is called one', async () => {
    const it = app()
    for (const [browser, problem] of [['offline', 'network'], ['down', 'busy'], ['full', 'program']]) {
      it.ant.is({ browser })
      expect(await it.ask('signInClaude')).toMatchObject({ engine: null, kept: [], problem })
    }
    await it.signIn()
    // The program is there and cannot be started any more.
    ai.ended.push('token-1')
    const file = path.join(path.dirname(it.ant.home), 'program/2.24.0/ant'), script = readFileSync(file)
    writeFileSync(file, '#!/invented/shell\n')
    expect(await it.ask('turn', call)).toEqual({ problem: 'program' })
    expect(await it.ask('state')).toEqual({ ...signedIn, problem: 'program' })
    ai.ended.length = 0
    writeFileSync(file, script)
    await it.ask('models')
    expect(await it.ask('state')).toEqual(signedIn)
    writeFileSync(file, '#!/invented/shell\n')
    expect(await it.ask('signInClaude')).toMatchObject({ problem: 'program' })
  })

  test('a no, a browser that never comes back and an account without a model connect nothing', async () => {
    const it = app()
    for (const [browser, problem] of [['no', 'refused'], ['late', 'stopped']]) {
      it.ant.is({ browser })
      expect(await it.ask('signInClaude')).toEqual({ engine: null, model: '', modelName: '', kept: [], who: '', problem })
    }
    it.ant.is({ browser: 'yes' })
    ai.meet('refused')
    expect(await it.ask('signInClaude')).toMatchObject({ engine: null, kept: [], problem: 'refused' })
    // What was signed in by then is ended at Anthropic too.
    expect(it.ant.words().at(-1)).toBe('logout')
    expect(existsSync(it.ant.home)).toBe(false)
    expect(it.world.stores.ai).not.toHaveProperty('claude')
  })

  for (const [how, end] of [['Cancel', 'stop'], ['the end of the app', 'quit'], ['a key', 'key'], ['"Disconnect"', 'forget'], ['another attempt', 'again']]) test(how + ' ends the process that waits for the browser', async () => {
    const it = app(), went = it.ask('signInClaude')
    await expect.poll(async () => (await it.ask('state')).signingIn).toEqual({ at: 'browser', page: PAGE })
    expect(it.ant.waits()).toBe(true)
    const next = end === 'stop' ? it.ask('stop', 'connect') : end === 'quit' ? it.electron.emit('before-quit') : end === 'key' ? it.ask('connect', 'claude', KEY) : end === 'forget' ? it.ask('forget', 'claude') : it.signIn()
    expect(await went).toMatchObject({ problem: 'stopped' })
    await next
    expect(it.ant.waits()).toBe(false)
    const state = await it.ask('state')
    expect(state.signingIn).toBeUndefined()
    expect([state.engine, state.signedIn]).toEqual(end === 'key' ? ['claude', undefined] : end === 'again' ? ['claude', true] : [null, undefined])
    if (end !== 'again') expect(existsSync(it.ant.home)).toBe(false)
  })

  test('a token that the service does not take is renewed once', async () => {
    const it = app(); await it.signIn()
    ai.ended.push('token-1'); it.ant.is({ expired: true })
    const before = ai.heard.length
    expect(await it.ask('turn', call)).toMatchObject({ step: { text: 'Hello.' } })
    expect(ai.heard).toHaveLength(before + 2)
    expect(await it.ask('state')).toEqual(signedIn)
    // The new one is refused as well: the sign-in has ended, and it stays there to be renewed by the person.
    ai.ended.push('token-2', 'token-3'); it.ant.is({ expired: true })
    expect(await it.ask('turn', call)).toEqual({ problem: 'key' })
    expect(ai.heard).toHaveLength(before + 4)
    expect(await it.ask('state')).toEqual({ ...signedIn, problem: 'key' })
    // So it is when the program has no other token, and when it is not allowed to renew it.
    expect(await it.ask('turn', call)).toEqual({ problem: 'key' })
    expect(ai.heard).toHaveLength(before + 5)
    ai.ended.length = 0; it.ant.is({ expired: true, renews: 'refused' })
    ai.ended.push('token-3')
    expect(await it.ask('turn', call)).toEqual({ problem: 'key' })
    it.ant.is({ expired: false, renews: '' })
    expect(await it.signIn()).toEqual(signedIn)
  })

  test('a sign-in that the end of the app cut off is ended at the next start', async () => {
    const userData = folder(), home = path.join(userData, 'claude/sign-in')
    mkdirSync(path.join(home, 'credentials'), { recursive: true }); writeFileSync(path.join(home, 'credentials/default.json'), '{"token":1}')
    const it = app(userData)
    await expect.poll(() => existsSync(home)).toBe(false)
    expect(it.ant.words()).toEqual(['logout'])
    // One that is in use stays.
    await it.signIn()
    const again = mainProcess('ipc/ai', { stores: it.world.stores, electron: { app: it.electron } })
    again.exports.registerAiIpc(() => again.sender, () => {})
    expect(await again.invoke('ai:state')).toEqual(signedIn)
    expect(existsSync(home)).toBe(true)
  })

  test('without a network the sign-in does not count as ended', async () => {
    const it = app(); await it.signIn()
    it.offline(true); it.ant.is({ expired: true, renews: 'offline' })
    expect(await it.ask('turn', call)).toEqual({ problem: 'network' })
    // The service is there again, but the token could not be renewed.
    it.offline(false); ai.ended.push('token-1')
    expect(await it.ask('turn', call)).toEqual({ problem: 'network' })
    it.ant.is({ renews: '' })
    expect(await it.ask('turn', call)).toMatchObject({ step: { text: 'Hello.' } })
    expect(await it.ask('state')).toEqual(signedIn)
    // A sign-in that worked stays, also when Claude cannot be asked just then.
    ai.meet('busy', 'busy')
    expect(await it.signIn()).toMatchObject({ engine: 'claude', modelName: 'Opus 5.6', signedIn: true, problem: 'busy' })
  })

  test('Disconnect ends it at Anthropic, and says so when that did not work', async () => {
    const it = app(); await it.signIn()
    expect(await it.ask('forget', 'claude')).toEqual({ engine: null, model: '', modelName: '', kept: [], who: '', problem: null })
    expect(it.ant.words().at(-1)).toBe('logout')
    expect(existsSync(it.ant.home)).toBe(false)
    expect(await it.ask('turn', call)).toEqual({ problem: 'key' })
    await it.signIn(); it.ant.is({ renews: 'offline' })
    expect(await it.ask('forget', 'claude')).toMatchObject({ engine: null, kept: [], problem: 'network' })
    expect(existsSync(it.ant.home)).toBe(false)
  })

  for (const how of ['Disconnect', 'Cancel', 'a key for another engine']) test(`an engine that is chosen while Claude is ended after ${how} stays in use`, async () => {
    const it = app(), leaves = () => expect.poll(() => it.ant.words().at(-1)).toBe('logout')
    if (how !== 'a key for another engine') await it.ask('connect', 'mistral', KEY)
    await it.signIn()
    let gone: Promise<AiState>
    if (how === 'Disconnect') { it.ant.is({ slow: true }); gone = it.ask('forget', 'claude') } else {
      // The sign-in before has ended, and a new one is given up while Claude is tried.
      ai.ended.push('token-1')
      expect(await it.ask('turn', call)).toEqual({ problem: 'key' })
      ai.ended.length = 0; ai.meet('hang'); it.ant.is({ browser: 'yes' })
      const before = ai.heard.length
      gone = it.ask('signInClaude')
      await expect.poll(() => ai.heard.slice(before).at(-1)?.path).toBe('/v1/messages')
      it.ant.is({ slow: true })
      if (how === 'Cancel') await it.ask('stop', 'connect')
    }
    const next = how === 'a key for another engine' ? it.ask('connect', 'mistral', KEY) : leaves().then(() => it.ask('use', 'mistral'))
    expect(await next).toMatchObject({ engine: 'mistral', problem: null })
    await leaves()
    expect(existsSync(it.ant.home)).toBe(true)
    it.ant.is({ slow: false })
    expect(await gone).toMatchObject({ engine: 'mistral', kept: ['mistral'], problem: how === 'Disconnect' ? null : 'stopped' })
    expect(await it.ask('state')).toMatchObject({ engine: 'mistral', modelName: 'Mistral Large 4.0', kept: ['mistral'], problem: null })
    expect(existsSync(it.ant.home)).toBe(false)
  })

  test('"Deny" at the Keychain is about a key of Claude and not about its sign-in', async () => {
    const mac = keychain(), it = app(folder(), mac)
    await it.ask('connect', 'claude', KEY)
    mac.deny(true)
    expect(await it.ask('turn', call)).toEqual({ problem: 'withheld' })
    expect(await it.signIn()).toEqual(signedIn)
    expect(mac.kept()).toEqual([])
    expect(await it.ask('turn', call)).toMatchObject({ step: { text: 'Hello.' } })
    expect(await it.ask('connect', 'claude', KEY)).toMatchObject({ engine: 'claude', kept: ['claude'], problem: null })
    expect([mac.kept(), existsSync(it.ant.home)]).toEqual([['hrs-desktop-aiclaude'], false])
    mac.deny(false)
    expect(await it.ask('turn', call)).toMatchObject({ step: { text: 'Hello.' } })
  })

  test('from a key to the sign-in and back nothing of the other stays', async () => {
    const it = app()
    await it.ask('connect', 'claude', KEY)
    expect(await it.ask('state')).not.toHaveProperty('signedIn')
    // An attempt that came to nothing leaves the key as it is.
    it.ant.is({ browser: 'no' })
    expect(await it.ask('signInClaude')).toMatchObject({ engine: 'claude', kept: ['claude'], problem: 'refused' })
    expect(it.key()).toBe(KEY)
    expect(await it.signIn()).toEqual(signedIn)
    expect(it.key()).toBeUndefined()
    expect(await it.ask('connect', 'claude', 'another-key')).toMatchObject({ signedIn: true, problem: 'key' })
    expect(await it.ask('connect', 'claude', KEY)).toEqual({ engine: 'claude', model: 'claude-opus-5-6', modelName: 'Opus 5.6', kept: ['claude'], who: '', problem: null })
    expect([it.key(), existsSync(it.ant.home), it.ant.words().at(-1)]).toEqual([KEY, false, 'logout'])
    expect(await it.ask('turn', call)).toMatchObject({ step: { text: 'Hello.' } })
  })

  test('the name is left out when it cannot be read, no credit keeps the sign-in, and a phone has none', async () => {
    const it = app()
    it.ant.is({ nameless: true }); ai.meet('credit')
    expect(await it.signIn()).toMatchObject({ engine: 'claude', who: '', signedIn: true, problem: 'credit' })
    const phone = mainProcess('ipc/ai')
    phone.exports.registerAiIpc(() => phone.sender, null)
    await expect((async () => phone.invoke('ai:signInClaude'))()).rejects.toThrow('Only on the computer itself')
  })

  test('only the pages of the sign-in and of the bill open', () => {
    expect([PAGE, BILLING].map(opens)).toEqual([true, true])
    expect(['https://platform.claude.com/', 'https://platform.claude.com/oauth/authorize.example', BILLING + '/x', 'https://platform.claude.com.example.invalid/oauth/authorize?x'].map(opens)).toEqual([false, false, false, false])
  })
})

test.describe('the program for the sign-in to Claude', () => {
  test('each computer has its own file', () => {
    const name = (platform: string, arch: string) => { const one = releaseFor(platform, arch); return one && [one.url.replace('https://github.com/anthropics/anthropic-cli/releases/download/v2.24.0/', ''), one.bytes, one.sha256.slice(0, 8), one.file, one.team] }
    expect([name('darwin', 'arm64'), name('darwin', 'x64'), name('win32', 'x64'), name('win32', 'arm64')]).toEqual([
      ['ant_2.24.0_macos_arm64.zip', 11692676, '9785e3d9', 'ant', 'Q6L2SF6YDW'], ['ant_2.24.0_macos_amd64.zip', 12627100, '3b6d8c3c', 'ant', 'Q6L2SF6YDW'],
      ['ant_2.24.0_windows_amd64.zip', 12291921, '5a09a9a1', 'ant.exe', undefined], ['ant_2.24.0_windows_arm64.zip', 11169125, '9ee9f362', 'ant.exe', undefined]
    ])
    expect([releaseFor('linux', 'x64'), releaseFor('win32', 'ia32')]).toEqual([null, null])
  })

  const FILE = process.platform === 'win32' ? 'ant.exe' : 'ant', GITHUB = 'https://github.com/acme/ant.zip'
  /** An archive with one small program in it, and a server that plays both hosts of GitHub. */
  async function shop(script = '#!/bin/sh\nexit 0\n') {
    const dir = test.info().outputPath('shop'), from = path.join(dir, 'from'), archive = path.join(dir, 'ant.zip'), asked: string[] = []
    mkdirSync(from, { recursive: true }); writeFileSync(path.join(from, FILE), script); chmodSync(path.join(from, FILE), 0o755); writeFileSync(path.join(from, 'LICENSE'), 'Invented.')
    execFileSync(process.platform === 'win32' ? 'C:\\Windows\\System32\\tar.exe' : '/usr/bin/tar', ['-acf', archive, '-C', from, FILE, 'LICENSE'])
    const it = { dir, asked, body: readFileSync(archive), location: 'https://release-assets.githubusercontent.com/ant', hasLength: true, origin: '', close: () => { server.close() } }
    const server = createServer((request, response) => {
      asked.push(request.url!)
      if (request.url!.startsWith('/github.com/')) response.writeHead(302, { location: it.location }).end()
      else response.writeHead(200, it.hasLength ? { 'content-length': it.body.length } : { 'transfer-encoding': 'chunked' }).end(it.body)
    })
    await new Promise<void>(go => server.listen(0, '127.0.0.1', go))
    it.origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
    return { ...it, set: (next: Partial<typeof it>) => Object.assign(it, next), release: { url: GITHUB, bytes: it.body.length, sha256: createHash('sha256').update(it.body).digest('hex'), file: FILE } }
  }
  const options = (root: string, percent: number[] = []) => ({ root, signal: AbortSignal.timeout(20_000), onProgress: (done: number, all: number) => { percent.push(done / all) } })

  test('it is there as a whole or not at all', async () => {
    const github = await shop(), { release, origin } = github, root = path.join(github.dir, 'program', '2.24.0'), left = () => readdirSync(path.dirname(root))
    const refused = async (why: RegExp, more = {}) => { await expect(install(root, { ...release, ...more }, options(origin))).rejects.toThrow(why); expect(left()).toEqual([]) }
    try {
      await refused(/instead of the archive/, { bytes: release.bytes - 1 })
      await refused(/instead of the archive/, { bytes: release.bytes + 1 })
      github.set({ hasLength: false })
      await refused(/Oversized archive/, { bytes: release.bytes - 1 })
      await refused(/Wrong archive/, { bytes: release.bytes + 1 })
      await refused(/Wrong archive/, { sha256: '0'.repeat(64) })
      await refused(/Missing executable/, { file: 'other' })
      if (process.platform === 'darwin') await refused(/preparation failed/, { team: 'Q6L2SF6YDW' }) // nobody signed this one
      github.asked.length = 0
      for (const location of ['https://example.invalid/ant', 'http://release-assets.githubusercontent.com/ant', 'https://release-assets.githubusercontent.com.example.invalid/ant']) { github.set({ location }); await refused(/destination/) }
      expect(github.asked).toEqual(Array(3).fill('/github.com/acme/ant.zip'))
      const body = Buffer.from('this is no archive')
      github.set({ location: 'https://release-assets.githubusercontent.com/ant', body })
      await refused(/preparation failed/, { bytes: body.length, sha256: createHash('sha256').update(body).digest('hex') })
    } finally { github.close() }
  })

  test('what Windows does not let go at once is moved a moment later', async () => {
    const error = (code: string) => Object.assign(Error(code), { code }), signal = AbortSignal.timeout(20_000)
    let tries = 0
    await settled(async () => { if (++tries < 4) throw error(['EPERM', 'EACCES', 'EBUSY'][tries - 1]) }, signal, 1)
    expect(tries).toBe(4)
    // It is not for ever, another reason is none to wait for, and who cancels does not wait.
    tries = 0
    await expect(settled(async () => { tries++; throw error('EPERM') }, signal, 1, 5)).rejects.toThrow('EPERM')
    await expect(settled(async () => { tries++; throw error('ENOSPC') }, signal, 1)).rejects.toThrow('ENOSPC')
    await expect(settled(async () => { tries++; throw error('EBUSY') }, AbortSignal.abort(), 1)).rejects.toThrow(/abort/i)
    expect(tries).toBe(7)
  })

  test('a folder with Hebrew letters and spaces is no obstacle', async () => {
    const github = await shop(), root = path.join(github.dir, 'נועה בר', 'program', '2.24.0')
    try {
      await install(root, github.release, options(github.origin))
      expect([readdirSync(root).sort(), readdirSync(path.dirname(root))]).toEqual([['LICENSE', FILE].sort(), ['2.24.0']])
    } finally { github.close() }
  })

  test('it is fetched once, at the first sign-in, and older ones go away', async () => {
    test.skip(process.platform === 'win32', 'the invented program is a script')
    const at = test.info().outputPath('ant'), invented = prepare(at), github = await shop(scriptFor(at)), ant = new Ant(github.dir, github.origin, github.release), steps: object[] = []
    const old = path.join(github.dir, 'claude', 'program', '2.23.0')
    mkdirSync(old, { recursive: true })
    // A virus scanner took the program away and left the rest.
    mkdirSync(ant.root, { recursive: true }); writeFileSync(path.join(ant.root, 'LICENSE'), 'Invented.')
    try {
      // Nobody is signed in, so there is nothing to end and nothing to fetch for it.
      expect(await ant.leave()).toBe(true)
      expect(github.asked).toEqual([])
      const cancelled = new AbortController(); cancelled.abort()
      expect(await word(ant.login(cancelled.signal, () => {}))).toBe('stopped')
      invented.is({ browser: 'yes' })
      await ant.login(AbortSignal.timeout(20_000), step => { steps.push(step) })
      expect(steps).toEqual([{ percent: 0 }, { percent: 100 }, { page: '' }, { page: PAGE }])
      expect(readdirSync(path.dirname(ant.root))).toEqual(['2.24.0'])
      expect([await ant.token(), await ant.who(), await ant.leave()]).toEqual(['token-1', WHO, true])
      expect(github.asked).toHaveLength(2)
      // It is not there, and this computer cannot take it: no program for it, a folder that is none, an archive that does not open, an unknown maker.
      const fails = (dir: string, release: ConstructorParameters<typeof Ant>[2] = github.release) => word(new Ant(path.join(github.dir, dir), github.origin, release).login(AbortSignal.timeout(20_000), () => {}))
      expect(await fails('other', null)).toBe('program')
      expect(await fails('ant.zip')).toBe('program')
      if (process.platform === 'darwin') expect(await fails('other', { ...github.release, team: 'Q6L2SF6YDW' })).toBe('program')
      const body = Buffer.from('this is no archive')
      github.set({ body })
      expect(await fails('other', { ...github.release, bytes: body.length, sha256: createHash('sha256').update(body).digest('hex') })).toBe('program')
      // It cannot be fetched.
      expect(await fails('other')).toBe('network')
      github.set({ location: 'https://example.invalid/' })
      expect(await fails('other')).toBe('network')
    } finally { github.close() }
  })
})
