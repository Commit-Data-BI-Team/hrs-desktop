import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from '@playwright/test'
import { ENGINES, Problem, models, step, type Access, type Model } from '../../electron/ai/engines'
import * as chatgpt from '../../electron/ai/chatgpt'
import type { AiProblem, AiState, Step } from '../../src/ai/contract'
import { SERVICES, azureOf, opens, type Service } from '../../src/ai/engines'
import { KEY, inventedAi } from '../ai/invented-ai.mjs'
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
/** What a list has to look like, and which way each engine is asked. */
const EXPECTED: Record<Exclude<Service, 'chatgpt'>, { names: string[]; says: Array<[string, AiProblem | 'model', number]> }> = {
  claude: { names: ['Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5'], says: [['credit', 'credit', 1], ['limit', 'limit', 2], ['spent', 'limit', 1], ['busy', 'busy', 2], ['gone', 'model', 1], ['retention', 'model', 1], ['refused', 'refused', 1], ['cut', 'form', 2]] },
  openai: { names: ['GPT-6.3 Astra', 'GPT-6.2 Sol', 'GPT-6.1 Terra', 'GPT-6 Luna'], says: [['credit', 'credit', 1], ['limit', 'limit', 2], ['spent', 'limit', 1], ['busy', 'busy', 2], ['gone', 'model', 1], ['refused', 'refused', 1], ['cut', 'form', 2]] },
  gemini: { names: ['Gemini Helium', 'Gemini 4 Carbon', 'Gemini 4 Neon', 'Gemini 3.8 Flash'], says: [['credit', 'credit', 1], ['limit', 'limit', 2], ['spent', 'limit', 1], ['busy', 'busy', 2], ['gone', 'model', 1], ['refused', 'refused', 1], ['cut', 'form', 2]] },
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
    await it.ask('stop')
    expect(await second).toEqual({ problem: 'stopped' })
    // Whoever turns the engine off wants nothing more to go there.
    ai.meet('hang')
    const third = it.ask<object>('turn', call)
    await expect.poll(() => ai.heard.length).toBe(asked + 4)
    await it.ask('use', null)
    expect(await third).toEqual({ problem: 'stopped' })
  })

  test('an attempt to connect can be stopped, and trouble with the connection is over when the engine answers', async () => {
    const it = app()
    ai.meet('hang')
    const asked = it.ask('connect', 'claude', KEY)
    await expect.poll(() => ai.heard.length).toBe(2)
    await it.ask('stop')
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
      ['turn', { facts: '', turns: [{ from: 'person', text: secret.repeat(9999) }] }], ['turn', { facts: secret.repeat(99999), turns: call.turns }], ['model', '']] as Array<[string, ...unknown[]]>) {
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
    expect(await went).toEqual({ engine: 'chatgpt', model: 'gpt-6.2-sol', modelName: 'GPT-6.2 Sol', kept: ['chatgpt'], who: 'dana@example.invalid', problem: null })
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

  test('an id that OpenAI does not take is not kept for the next attempt', async () => {
    const it = app()
    let { address } = await it.ask<{ address: string }>('signIn')
    expect(await it.ask('signedIn', ai.allow(address).replace(/client_id=[^&]*/, 'client_id=oaiapp_other'))).toMatchObject({ engine: null, problem: 'key' })
    ;({ address } = await it.ask<{ address: string }>('signIn'))
    expect(new URL(address).searchParams.get('client_id')).toBe('dynamic_agent_client')
    expect(await it.ask('signedIn', ai.allow(address))).toMatchObject({ engine: 'chatgpt', problem: null })
  })
})
