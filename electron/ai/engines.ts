import { setTimeout as pause } from 'node:timers/promises'
import type { AiCall, AiModel, AiProblem, Step } from '../../src/ai/contract'
import type { Service } from '../../src/ai/engines'
import { FORM, RULES, asText, readStep } from '../../src/ai/prompt'

// How each engine is asked: one row per engine, one function per way of asking, all from the services' own pages (December 2026).
// No electron here, so the tests call it directly. A key, a text and the words of a service never leave this file.

/** low: it can be told to think only little. */
export type Model = AiModel & { low?: boolean }
/** 'model': the service does not have the model (any more). */
export class Problem extends Error { constructor(readonly word: AiProblem | 'model') { super(word) } }
/** host: only for Azure. root: where the tests keep their invented services, each under its real name. */
export type Access = { key: string; host?: string; signal?: AbortSignal; root?: string }

/** What a service sent. It is read inside a try: another form than expected ends as "form". */
type Json = any // eslint-disable-line @typescript-eslint/no-explicit-any
/** more: what only the second try asks for. */
type Way = { path: string; body: (model: Model, facts: string, text: string) => object; read: (answer: Json) => string; streamed?: true; more?: object }
/** first: the model to begin with, as far as the list of the key has it. check: asked before a list that is open to everybody. */
type Engine = Way & { host: string; head: (key: string) => Record<string, string>; list: string; check?: string; models: (answer: Json) => Model[]; first: string[] }

const no = (word: AiProblem | 'model'): never => { throw new Problem(word) }
const texts = (parts: Json, type: string): string => (parts ?? []).map((part: Json) => part?.type === type ? part.text : '').join('')
const system = (facts: string, form = '') => RULES + form + (facts && '\n\nFACTS\n' + facts)
const LENGTH = 8000

/** Claude. The rules and the facts stay the same during a conversation, so it may keep both for some minutes. */
const messages: Way = {
  path: '/v1/messages',
  body: (model, facts, text) => ({
    model: model.id, max_tokens: LENGTH, messages: [{ role: 'user', content: text }],
    system: [RULES, facts && 'FACTS\n' + facts].filter(Boolean).map(text => ({ type: 'text', text, cache_control: { type: 'ephemeral' } })),
    output_config: { format: { type: 'json_schema', schema: FORM }, ...(model.low ? { effort: 'low' } : {}) }
  }),
  read: answer => answer.stop_reason === 'end_turn' ? texts(answer.content, 'text') : no(answer.stop_reason === 'refusal' ? 'refused' : 'form')
}
/** OpenAI, the plan of ChatGPT, Grok and Azure. */
const responses: Way = {
  path: '/v1/responses',
  body: (model, facts, text) => ({
    model: model.id, instructions: system(facts), input: [{ role: 'user', content: text }], store: false,
    text: { format: { type: 'json_schema', name: 'step', strict: true, schema: FORM } }, ...(model.low ? { reasoning: { effort: 'low' } } : {})
  }),
  read: answer => {
    const parts = (answer.output ?? []).flatMap((item: Json) => item.type === 'message' ? item.content : [])
    if (answer.incomplete_details?.reason === 'content_filter' || parts.some((part: Json) => part.type === 'refusal')) no('refused')
    return answer.status === 'completed' ? texts(parts, 'output_text') : no('form')
  }
}
const interactions: Way = {
  path: '/v1beta/interactions',
  body: (model, facts, text) => ({
    model: model.id, system_instruction: system(facts), input: text, store: false, response_format: { type: 'text', mime_type: 'application/json', schema: FORM },
    generation_config: { max_output_tokens: LENGTH, ...(model.low ? { thinking_level: 'low' } : {}) }
  }),
  read: answer => answer.status === 'completed' ? answer.steps.map((step: Json) => step.type === 'model_output' ? texts(step.content, 'text') : '').join('') : no(answer.status === 'failed' ? 'busy' : 'form')
}
const chat = (path: string, more: (model: Model) => object = ({ low }) => low ? { reasoning_effort: 'low' } : {}, form = ''): Way => ({
  path,
  body: (model, facts, text) => ({
    model: model.id, messages: [{ role: 'system', content: system(facts, form) }, { role: 'user', content: text }],
    response_format: form ? { type: 'json_object' } : { type: 'json_schema', json_schema: { name: 'step', strict: true, schema: FORM } }, ...more(model)
  }),
  read: answer => {
    const { message, finish_reason: end } = answer.choices[0]
    if (end === 'content_filter' || message.refusal) no('refused')
    if (end !== 'stop') no(end === 'length' ? 'form' : 'busy')
    return typeof message.content === 'string' ? message.content : texts(message.content, 'text')
  }
})
/** DeepSeek knows only "some JSON": the form and an example stand in the rules. */
const EXAMPLE: Step = { kind: 'ask', text: 'Which day?', choices: ['Today', 'Yesterday'], table: 0, look: [], rows: [], edits: [] }
const WRITTEN = `\n\nTHE ANSWER is one JSON object of this JSON Schema, without anything around it:\n${JSON.stringify(FORM)}\nExample:\n${JSON.stringify(EXAMPLE)}`

const bearer = (key: string) => ({ authorization: 'Bearer ' + key })
const newest = (a: Json, b: Json) => b.created - a.created
/** "openai/gpt-oss-120b" is GPT OSS 120B, "gpt-6.2-sol" is GPT-6.2 Sol. */
export const named = (id: string) => id.replace(/^.*\//, '').replace(/(\d)-(?=\d+(?:-|$))/g, '$1.').split('-').map(word => /^(?:gpt|oss|\d+b)$/.test(word) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1)).join(' ').replace(/^GPT (?=\d)/, 'GPT-')
/** The plain models from GPT-5.2 on: none for pictures, speech or code alone, and no frozen state with a date. */
const gpt = (id: string) => Number(/^gpt-(\d+(?:\.\d+)?)(?:-(?:astra|sol|terra|luna|mini|nano))?$/.exec(id)?.[1]) >= 5.2
const GPT = ['gpt-6.2-sol', 'gpt-6.3-astra', 'gpt-6.1-terra', 'gpt-6-luna']
/** OpenRouter has the models of very many makers. Of each of these it shows the first choice and the newest. */
const MAKERS = ['anthropic', 'openai', 'google', 'x-ai', 'mistralai', 'deepseek', 'qwen']

export const ENGINES: Record<Service, Engine> = {
  claude: {
    ...messages, host: 'api.anthropic.com', head: key => ({ 'x-api-key': key, 'anthropic-version': '2026-10-21' }), list: '/v1/models?limit=100',
    models: ({ data }) => data.filter((one: Json) => one.lifecycle === 'active' && one.capabilities?.structured_outputs.supported)
      .map((one: Json) => ({ id: one.id, name: one.display_name.replace(/^Claude /, ''), low: one.capabilities.effort.low.supported })),
    first: ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-fable-5-2']
  },
  openai: {
    ...responses, host: 'api.openai.com', head: bearer, list: '/v1/models',
    models: ({ data }) => data.filter((one: Json) => gpt(one.id) && !(Date.parse(one.shutdown_date) < Date.now())).sort(newest).map(({ id }: Json) => ({ id, name: named(id), low: true })),
    first: GPT
  },
  // The same service with the plan of the person. The order of the list is the one of ChatGPT.
  chatgpt: {
    ...responses, body: (...asked) => ({ ...responses.body(...asked), stream: true }), streamed: true, host: 'api.openai.com', head: bearer, list: '/v1/models',
    models: answer => answer.models.filter((one: Json) => one.visibility === 'list').map((one: Json) => ({ id: one.slug, name: one.display_name, low: gpt(one.slug) })),
    first: GPT
  },
  gemini: {
    ...interactions, host: 'generativelanguage.googleapis.com', head: key => ({ 'x-goog-api-key': key, 'api-revision': '2026-05-20' }), list: '/v1beta/models?pageSize=200',
    // Without a number it is the newest: gemini-helium.
    models: answer => answer.models.map((one: Json) => ({ ...one, id: one.name.replace('models/', ''), created: Number(/\d+(?:\.\d+)?/.exec(one.name)?.[0] ?? 99) }))
      .filter((one: Json) => one.created >= 3 && /^gemini-/.test(one.id) && one.supportedGenerationMethods?.includes('generateContent') && !/argon|image|banana|live|tts|audio|transcribe|robotics|omni|embedding|decision|computer|customtools|translate/.test(one.id))
      .sort(newest).map((one: Json) => ({ id: one.id, name: one.displayName, low: Boolean(one.thinking) })),
    first: ['gemini-helium', 'gemini-4-neon', 'gemini-4-hydrogen', 'gemini-4-carbon']
  },
  grok: {
    ...responses, host: 'api.grok.com', head: bearer, list: '/v1/language-models',
    models: answer => answer.models.filter((one: Json) => /^grok-\d/.test(one.id) && !/multi-agent|code/.test(one.id) && one.output_modalities?.includes('text')).sort(newest)
      .map((one: Json) => ({ id: one.id, name: named(one.id), low: one.capabilities?.reasoning_effort?.includes('low') })),
    first: ['grok-4.7', 'grok-4.6', 'grok-4.5', 'grok-4.3']
  },
  mistral: {
    ...chat('/v1/chat/completions'), host: 'api.mistral.ai', head: bearer, list: '/v1/models',
    // One model is in the list under several names. "latest" is the one that stays.
    models: ({ data }) => {
      const seen = new Map<string, Json>()
      for (const one of data) if (/^mi(?:ni)?stral-/.test(one.id) && one.capabilities.completion_chat && !one.deprecation && !one.internal && (!seen.has(one.name) || one.id.endsWith('-latest'))) seen.set(one.name, one)
      return [...seen.values()].sort(newest).map(({ id, name }) => ({ id, name: named(name ?? id), low: /^mistral-large/.test(id) }))
    },
    first: ['mistral-large-latest']
  },
  deepseek: {
    ...chat('/chat/completions', undefined, WRITTEN), host: 'api.deepseek.com', head: bearer, list: '/models',
    models: ({ data }) => data.filter((one: Json) => !one.output_modalities || one.output_modalities.includes('text')).map((one: Json) => ({ id: one.id, name: one.name ?? named(one.id), low: one.effort?.supported_levels.includes('low') })),
    first: ['deepseek-flash', 'deepseek-v4-pro']
  },
  // Only these four keep to a form. Without a length a long answer can end too early, and with one it can be more than the free plan has for a minute.
  groq: {
    ...chat('/openai/v1/chat/completions'), more: { max_completion_tokens: LENGTH }, host: 'api.groq.com', head: bearer, list: '/openai/v1/models',
    models: ({ data }) => data.filter((one: Json) => one.active && ENGINES.groq.first.includes(one.id)).sort(newest).map(({ id }: Json) => ({ id, name: named(id), low: true })),
    first: ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'meta-models/muse-spark-open', 'openai/gpt-oss-20b']
  },
  openrouter: {
    // Without a length it asks for credit for the longest answer that is possible.
    ...chat('/api/v1/chat/completions', ({ low }) => ({ provider: { data_collection: 'deny', require_parameters: true }, max_tokens: LENGTH, ...(low ? { reasoning: { effort: 'low' } } : {}) })),
    host: 'openrouter.ai', head: bearer, check: '/api/v1/key', list: '/api/v1/models?supported_parameters=structured_outputs',
    models: ({ data }) => {
      const all = data.filter((one: Json) => !one.id.includes(':') && !one.expiration_date).sort(newest), first = (one: Json) => ENGINES.openrouter.first.includes(one.id) ? 0 : 1
      return MAKERS.flatMap(maker => all.filter((one: Json) => one.id.startsWith(maker + '/')).sort((a: Json, b: Json) => first(a) - first(b)).slice(0, 2)).sort(newest)
        .map((one: Json) => ({ id: one.id, name: one.name.replace(/^[^:]*: /, ''), low: one.reasoning?.supported_efforts?.includes('low') }))
    },
    first: ['anthropic/claude-opus-5.6', 'openai/gpt-6.2-sol', 'google/gemini-helium']
  },
  // Its model is a deployment that the organisation made and named. There is no list of them.
  azure: { ...responses, path: '/openai/v1/responses', host: '', head: key => ({ 'api-key': key }), list: '', models: () => [], first: [] }
}

/** What an error means, and whether a second try can help. */
function fault(status: number, answer: Json): [AiProblem | 'model', boolean] {
  const error = answer?.error instanceof Object ? answer.error : answer ?? {}, { code, type, details, metadata } = error
  const codes = [code, type, details?.error_code, metadata?.error_type, metadata?.limit_source, ...(Array.isArray(details) ? details.map((one: Json) => one?.reason) : [])].join(' ')
  const said = [error.message, answer?.error].join(' ')
  if (/content_filter|content_policy|content_blocked|prohibited_content|blocklist|safety|recitation|spii|\blanguage\b|refusal|invalid_prompt|not_eligible|route_not_supported|chatpass_v2/.test(codes) || metadata?.patterns || metadata?.reasons) return ['refused', false]
  // A limit that somebody set, or the one of the day. 2300, 2309 to 2313: Mistral.
  if (/spend_limit|usage_limit|budget|key_limit|quota_exceeded|\b(?:2300|2309|231[0-3])\b/.test(codes) || /API usage limits/.test(said)) return ['limit', false]
  if (status === 402 || /credit_balance_exhausted|insufficient_quota|failed_precondition/.test(codes) || (status === 400 || status === 403) && /credit/i.test(said)) return ['credit', false]
  if (status === 401 || status === 403 || status === 400 && /api key/i.test(said)) return ['key', false]
  // Claude has models for organisations only that let it keep the data for a while.
  if (status === 404 || /model_not_found|invalid_model/.test(codes) || /data retention/i.test(said)) return ['model', false]
  if (status === 413) return ['limit', false]
  if (status === 429) return [/\b(?:3505|3801)\b/.test(codes) ? 'busy' : 'limit', true]
  if (/does not match the expected schema/.test(said)) return ['form', false]
  return ['busy', status >= 500 || status === 408 || status === 498]
}
/** A streamed answer as if it had come in one piece. It is good only when its last event says so. */
function whole(stream: string): Json {
  let text = ''
  for (const block of stream.split(/\r?\n\r?\n/)) {
    const data = block.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5)).join('\n').trim()
    if (!data || data === '[DONE]') continue
    const event = JSON.parse(data)
    if (event.type === 'response.output_text.delta') text += event.delta
    if (event.type.startsWith('response.refusal')) no('refused')
    if (event.type === 'error') return { error: event.error ?? event }
    if (event.type === 'response.completed') return { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] }
    if (event.type === 'response.failed' || event.type === 'response.incomplete') return event.response
  }
  return {}
}
async function send(engine: Service, path: string, { key, host, signal, root }: Access, body?: object): Promise<Json> {
  if (!/^[\x21-\x7e]+$/.test(key)) no('key') // fetch would write such a key into its error
  const way = ENGINES[engine]
  for (let again = true; ; again = false) {
    const late = AbortSignal.timeout(60_000)
    let status: number, wait: number, text: string, answer: Json
    try {
      const response = await fetch((root ? root + '/' : 'https://') + (way.host || host) + path, {
        method: body ? 'POST' : 'GET', headers: { ...way.head(key), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body),
        redirect: 'error', signal: signal ? AbortSignal.any([signal, late]) : late
      })
      status = response.status; wait = response.headers.get('x-should-retry') === 'false' ? Infinity : Number(response.headers.get('retry-after') ?? 1)
      text = await response.text()
    } catch { throw new Problem(signal?.aborted ? 'stopped' : late.aborted ? 'busy' : 'network') }
    // Google puts the error of a wrong key into a list.
    try { answer = status === 200 && body && way.streamed ? whole(text) : [JSON.parse(text)].flat()[0] } catch (error) { if (status === 200) throw error instanceof Problem ? error : new Problem('form') }
    // Some send an error with 200, when it happened while the answer was written.
    const wrong = status === 200 ? answer?.error ?? answer?.choices?.[0]?.error : answer
    if (status === 200 && !wrong) return answer ?? no('form')
    const [word, helps] = status === 200 ? fault(Number(wrong.code) || 500, { error: wrong }) : fault(status, answer)
    if (!again || !helps || !(wait <= 5)) no(word)
    await pause(wait * 1000, undefined, { signal }).catch(() => no('stopped'))
  }
}
const safely = <T>(read: () => T): T => { try { return read() } catch (error) { throw error instanceof Problem ? error : new Problem('form') } }

/** The models of this key that can do the work, at most twelve. */
export async function models(engine: Service, access: Access): Promise<Model[]> {
  const { check, list, models } = ENGINES[engine]
  if (check) await send(engine, check, access)
  const answer = await send(engine, list, access)
  return safely(() => models(answer).slice(0, 12))
}
/** The next step of a conversation. An answer in a wrong form gets one new try. */
export async function step(engine: Service, model: Model, { facts, turns }: AiCall, access: Access): Promise<Step> {
  const way = ENGINES[engine], body = way.body(model, facts, asText(turns))
  for (let again = true; ; again = false) {
    try {
      const answer = await send(engine, way.path, access, again ? body : { ...body, ...way.more })
      return safely(() => readStep(JSON.parse(way.read(answer))) ?? no('form'))
    } catch (error) { if (!again || !(error instanceof Problem) || error.word !== 'form') throw error }
  }
}
