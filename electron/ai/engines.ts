import { setTimeout as pause } from 'node:timers/promises'
import type { AiCall, AiModel, AiProblem, Plan, Step } from '../../src/ai/contract'
import type { Service } from '../../src/ai/engines'
import * as mails from '../../src/ai/mail'
import * as documents from '../../src/ai/plan'
import * as matters from '../../src/ai/matters'
import type { ThreadItem, ThreadPlan } from '../../src/botti/contract'
import { FORM, RULES, asText, readStep } from '../../src/ai/prompt'
import type { Thought } from '../../src/botti/page'
import * as pages from '../../src/botti/rules'
import type { File, Paper } from './papers'

// How each engine is asked: one row per engine, one function per way of asking, all from the services' own pages (December 2026).
// No electron here, so the tests call it directly. A key, a text and the words of a service never leave this file.

/** low: it can be told to think only little. */
export type Model = AiModel & { low?: boolean }
/** 'model': the service does not have the model (any more). unformed: it did not take the request, and the form of the answer can be why. */
export class Problem extends Error { constructor(readonly word: AiProblem | 'model', readonly unformed = false) { super(word) } }
/** For minutes nothing more came of an answer about documents. */
export class Silent extends Problem { constructor() { super('busy') } }
/** host: only for Azure. signedIn: the key is the token of a sign-in to Claude. root: where the tests keep their invented services, each under its real name. papers: documents are read, which takes longer and can be too much.
    patient: one of many requests that follow each other, so it waits when the service wants a pause. until: one end for all tries together. */
export type Access = { key: string; host?: string; signedIn?: boolean; signal?: AbortSignal; root?: string; papers?: true; patient?: true; until?: AbortSignal }

/** What a service sent. It is read inside a try: another form than expected ends as "form". */
type Json = any // eslint-disable-line @typescript-eslint/no-explicit-any
/** form: null when the rules have it in words. said: words, with files among them. think: how hard, for a model that can be told. Without it each does what it does by itself. long: documents and pages, which take a longer answer. */
type Asked = { rules: string; form: object | null; example: object; facts: string; said: Array<string | File>; think?: 'low' | 'medium'; long: boolean }
/** more: what only the second try asks for. */
type Way = { path: string; body: (model: Model, asked: Asked) => object; read: (answer: Json) => string; more?: (long: boolean) => object }
/** first: the model to begin with, as far as the list of the key has it. check: asked before a list that is open to everybody. */
type Engine = Way & { host: string; head: (key: string, signedIn?: boolean) => Record<string, string>; list: string; check?: string; models: (answer: Json) => Model[]; first: string[] }

const no = (word: AiProblem | 'model'): never => { throw new Problem(word) }
const texts = (parts: Json, type: string): string => (parts ?? []).map((part: Json) => part?.type === type ? part.text : '').join('')
const system = (rules: string, facts: string) => rules + (facts && '\n\nFACTS\n' + facts)
const length = (long: boolean) => long ? 32_000 : 8000
/** Words alone stay a text. With files among them every service wants a list of parts. */
const parts = (said: Asked['said'], words: (text: string) => object, file: (one: File, picture: boolean) => object) =>
  said.length === 1 && typeof said[0] === 'string' ? said[0] : said.map(one => typeof one === 'string' ? words(one) : file(one, one.type !== 'application/pdf'))
const link = ({ type, data }: File) => `data:${type};base64,${data}`

/** Claude. The rules and the facts stay the same during a conversation, so it may keep both for some minutes. */
const messages: Way = {
  path: '/v1/messages',
  body: (model, { rules, form, facts, said, think, long }) => ({
    model: model.id, max_tokens: length(long),
    messages: [{ role: 'user', content: parts(said, text => ({ type: 'text', text }), ({ type, data }, picture) => ({ type: picture ? 'image' : 'document', source: { type: 'base64', media_type: type, data } })) }],
    system: [rules, facts && 'FACTS\n' + facts].filter(Boolean).map(text => ({ type: 'text', text, cache_control: { type: 'ephemeral' } })),
    output_config: { ...(form ? { format: { type: 'json_schema', schema: form } } : {}), ...(think ? { effort: think } : {}) }
  }),
  read: answer => answer.stop_reason === 'end_turn' ? texts(answer.content, 'text') : no(answer.stop_reason === 'refusal' ? 'refused' : 'form')
}
/** OpenAI, the plan of ChatGPT, Grok and Azure. */
const responses: Way = {
  path: '/v1/responses',
  body: (model, { rules, form, facts, said, think }) => ({
    model: model.id, instructions: system(rules, facts), store: false,
    input: [{ role: 'user', content: parts(said, text => ({ type: 'input_text', text }), (one, picture) => picture ? { type: 'input_image', image_url: link(one) } : { type: 'input_file', filename: one.name, file_data: link(one) }) }],
    text: { format: form ? { type: 'json_schema', name: 'step', strict: true, schema: form } : { type: 'json_object' } }, ...(think ? { reasoning: { effort: think } } : {})
  }),
  read: answer => {
    const parts = (answer.output ?? []).flatMap((item: Json) => item.type === 'message' ? item.content : [])
    if (answer.incomplete_details?.reason === 'content_filter' || parts.some((part: Json) => part.type === 'refusal')) no('refused')
    return answer.status === 'completed' ? texts(parts, 'output_text') : no('form')
  }
}
const interactions: Way = {
  path: '/v1beta/interactions',
  body: (model, { rules, form, facts, said, think, long }) => ({
    model: model.id, system_instruction: system(rules, facts), store: false, response_format: { type: 'text', mime_type: 'application/json', ...(form ? { schema: form } : {}) },
    input: parts(said, text => ({ type: 'text', text }), ({ type, data }, picture) => ({ type: picture ? 'image' : 'document', data, mime_type: type })),
    generation_config: { max_output_tokens: length(long), ...(think ? { thinking_level: think } : {}) }
  }),
  read: answer => answer.status === 'completed' ? answer.steps.map((step: Json) => step.type === 'model_output' ? texts(step.content, 'text') : '').join('') : no(answer.status === 'failed' ? 'busy' : 'form')
}
/** written: the service knows only "some JSON", so the form stands in the rules. These services get no files. */
const chat = (path: string, more: (think: Asked['think'], long: boolean) => object = think => think ? { reasoning_effort: think } : {}, written = false): Way => ({
  path,
  body: (model, { rules, form, example, facts, said, think, long }) => ({
    model: model.id, messages: [{ role: 'system', content: system(rules + (written && form ? inWords(form, example) : ''), facts) }, { role: 'user', content: said.filter(one => typeof one === 'string').join('\n\n') }],
    response_format: written || !form ? { type: 'json_object' } : { type: 'json_schema', json_schema: { name: 'step', strict: true, schema: form } }, ...more(think, long)
  }),
  read: answer => {
    const { message, finish_reason: end } = answer.choices[0]
    if (end === 'content_filter' || message.refusal) no('refused')
    if (end !== 'stop') no(end === 'length' ? 'form' : 'busy')
    return typeof message.content === 'string' ? message.content : texts(message.content, 'text')
  }
})
const EXAMPLE: Step = { kind: 'ask', text: 'Which day?', choices: ['Today', 'Yesterday'], table: 0, look: [], rows: [], edits: [] }
const inWords = (form: object, example: object) => `\n\nTHE ANSWER is one JSON object of this JSON Schema, without anything around it:\n${JSON.stringify(form)}\nExample:\n${JSON.stringify(example)}`
/** The answer comes in pieces, so that nothing on the way takes a long silence for the end. always: also a short one. */
const streamed = (way: Way, always = false): Way => ({ ...way, body: (model, asked) => ({ ...way.body(model, asked), ...(always || asked.long ? { stream: true } : {}) }) })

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
    ...streamed(messages), host: 'api.anthropic.com', head: (key, signedIn) => ({ ...(signedIn ? { ...bearer(key), 'anthropic-beta': 'oauth-2025-04-20' } : { 'x-api-key': key }), 'anthropic-version': '2026-10-21' }), list: '/v1/models?limit=100',
    models: ({ data }) => data.filter((one: Json) => one.lifecycle === 'active' && one.capabilities?.structured_outputs.supported)
      .map((one: Json) => ({ id: one.id, name: one.display_name.replace(/^Claude /, ''), low: one.capabilities.effort.low.supported })),
    first: ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-fable-5-2']
  },
  openai: {
    ...streamed(responses), host: 'api.openai.com', head: bearer, list: '/v1/models',
    models: ({ data }) => data.filter((one: Json) => gpt(one.id) && !(Date.parse(one.shutdown_date) < Date.now())).sort(newest).map(({ id }: Json) => ({ id, name: named(id), low: true })),
    first: GPT
  },
  // The same service with the plan of the person. The order of the list is the one of ChatGPT.
  chatgpt: {
    ...streamed(responses, true), host: 'api.openai.com', head: bearer, list: '/v1/models',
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
  // It thinks little or much, with nothing in between. Much is what it does by itself.
  deepseek: {
    ...chat('/chat/completions', think => think === 'low' ? { reasoning_effort: think } : {}, true), host: 'api.deepseek.com', head: bearer, list: '/models',
    models: ({ data }) => data.filter((one: Json) => !one.output_modalities || one.output_modalities.includes('text')).map((one: Json) => ({ id: one.id, name: one.name ?? named(one.id), low: one.effort?.supported_levels.includes('low') })),
    first: ['deepseek-flash', 'deepseek-v4-pro']
  },
  // Only these four keep to a form. Without a length a long answer can end too early, and with one it can be more than the free plan has for a minute.
  groq: {
    ...chat('/openai/v1/chat/completions'), more: long => ({ max_completion_tokens: length(long) }), host: 'api.groq.com', head: bearer, list: '/openai/v1/models',
    models: ({ data }) => data.filter((one: Json) => one.active && ENGINES.groq.first.includes(one.id)).sort(newest).map(({ id }: Json) => ({ id, name: named(id), low: true })),
    first: ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'meta-models/muse-spark-open', 'openai/gpt-oss-20b']
  },
  openrouter: {
    // Without a length it asks for credit for the longest answer that is possible.
    ...chat('/api/v1/chat/completions', (think, long) => ({ provider: { data_collection: 'deny', require_parameters: true }, max_tokens: length(long), ...(think ? { reasoning: { effort: think } } : {}) })),
    host: 'openrouter.ai', head: bearer, check: '/api/v1/key', list: '/api/v1/models?supported_parameters=structured_outputs',
    models: ({ data }) => {
      const all = data.filter((one: Json) => !one.id.includes(':') && !one.expiration_date).sort(newest), first = (one: Json) => ENGINES.openrouter.first.includes(one.id) ? 0 : 1
      return MAKERS.flatMap(maker => all.filter((one: Json) => one.id.startsWith(maker + '/')).sort((a: Json, b: Json) => first(a) - first(b)).slice(0, 2)).sort(newest)
        .map((one: Json) => ({ id: one.id, name: one.name.replace(/^[^:]*: /, ''), low: one.reasoning?.supported_efforts?.includes('low') }))
    },
    first: ['anthropic/claude-opus-5.6', 'openai/gpt-6.2-sol', 'google/gemini-helium']
  },
  // Its model is a deployment that the organisation made and named. There is no list of them.
  azure: { ...streamed(responses), path: '/openai/v1/responses', host: '', head: key => ({ 'api-key': key }), list: '', models: () => [], first: [] }
}

/** What an error means, and whether a second try can help. */
function fault(status: number, answer: Json, papers = false): [AiProblem | 'model', boolean] {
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
  if (/does not match the expected schema/.test(said)) return ['form', false]
  // Too long, damaged or closed with a password: each service has other words for it.
  if (papers && [400, 413, 415, 422].includes(status)) return ['file', false]
  if (status === 413) return ['limit', false]
  if (status === 429) return [/\b(?:3505|3801)\b/.test(codes) ? 'busy' : 'limit', true]
  return ['busy', status >= 500 || status === 408 || status === 498]
}
/** What is wrong with the Google project behind a key. */
function ofProject(status: number, answer: Json): AiProblem | null {
  const { details, message = '' } = answer?.error ?? {}, reasons = (Array.isArray(details) ? details : []).map((one: Json) => one?.reason)
  if (status !== 400 && status !== 403) return null
  if (reasons.includes('SERVICE_DISABLED') || /has not been used in project/.test(message)) return 'off'
  if (reasons.includes('BILLING_DISABLED') || /enable billing|billing to be enabled/i.test(message)) return 'billing'
  return null
}
/** A streamed answer as if it had come in one piece. It is good only when its last event says so. */
function whole(stream: string): Json {
  let text = '', stop = ''
  for (const block of stream.split(/\r?\n\r?\n/)) {
    const data = block.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5)).join('\n').trim()
    if (!data || data === '[DONE]') continue
    const event = JSON.parse(data)
    if (event.type === 'response.output_text.delta') text += event.delta
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') text += event.delta.text
    if (event.type === 'message_delta') stop = event.delta.stop_reason
    if (event.type === 'message_stop') return { stop_reason: stop, content: [{ type: 'text', text }] }
    if (event.type.startsWith('response.refusal')) no('refused')
    if (event.type === 'error') return { error: event.error ?? event }
    if (event.type === 'response.completed') return { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text }] }] }
    if (event.type === 'response.failed' || event.type === 'response.incomplete') return event.response
  }
  return {}
}
/** So long a long answer may be silent. After five minutes fetch gives up by itself, and calls it a lost connection. */
const SILENCE = 290_000
async function send(engine: Service, path: string, { key, signedIn, host, signal, root, papers, patient, until }: Access, body?: object): Promise<Json> {
  if (!/^[\x21-\x7e]+$/.test(key)) no('key') // fetch would write such a key into its error
  const way = ENGINES[engine]
  for (let again = true; ; again = false) {
    // Documents can take long. An answer that comes in pieces has all the time it wants, as long as there is a next one.
    const silent = new AbortController(), timer = papers && body && 'stream' in body ? setTimeout(() => silent.abort(), SILENCE) : undefined
    const late = timer ? silent.signal : until ?? AbortSignal.timeout(papers ? 300_000 : patient ? 180_000 : 60_000)
    let status: number, wait: number, text: string, answer: Json
    try {
      const response = await fetch((root ? root + '/' : 'https://') + (way.host || host) + path, {
        method: body ? 'POST' : 'GET', headers: { ...way.head(key, signedIn), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body),
        redirect: 'error', signal: signal ? AbortSignal.any([signal, late]) : late
      })
      status = response.status; wait = response.headers.get('x-should-retry') === 'false' ? Infinity : Number(response.headers.get('retry-after') ?? 1)
      text = await new Response(response.body?.pipeThrough(new TransformStream({ transform(piece, to) { timer?.refresh(); to.enqueue(piece) } }))).text()
    } catch { throw signal?.aborted ? new Problem('stopped') : !late.aborted ? new Problem('network') : timer ? new Silent() : new Problem('busy') } finally { clearTimeout(timer) }
    // Google puts the error of a wrong key into a list.
    try { answer = status === 200 && body && 'stream' in body ? whole(text) : [JSON.parse(text)].flat()[0] } catch (error) { if (status === 200) throw error instanceof Problem ? error : new Problem('form') }
    // Some send an error with 200, when it happened while the answer was written.
    const wrong = status === 200 ? answer?.error ?? answer?.choices?.[0]?.error : answer
    if (status === 200 && !wrong) return answer ?? no('form')
    const project = engine === 'gemini' && status !== 200 && ofProject(status, answer)
    if (project) no(project)
    const [word, helps] = status === 200 ? fault(Number(wrong.code) || 500, { error: wrong }) : fault(status, answer, papers)
    if (!again || !helps || !(wait <= (patient ? 60 : 5))) throw new Problem(word, word === 'busy' && [400, 422].includes(status === 200 ? Number(wrong.code) : status))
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
/** An answer in a wrong form gets one new try. why: what the engine hears about it then, for nobody finds a mistake that nobody names. */
async function answered<T>(engine: Service, model: Model, asked: Asked, access: Access, read: (value: unknown, isLast: boolean) => T | null, why?: (value: unknown) => string): Promise<T> {
  const way = ENGINES[engine], body = (said: Asked['said']) => way.body(model, { ...asked, said, think: model.low ? asked.think : undefined })
  let wrong = ''
  for (let again = true; ; again = false) {
    try {
      const answer = await send(engine, way.path, access, again ? body(asked.said) : { ...body(wrong ? [...asked.said, wrong] : asked.said), ...way.more?.(asked.long) })
      return safely(() => {
        const text = way.read(answer)
        // Without a form there can be words around the answer.
        const value: unknown = JSON.parse(asked.form ? text : text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)), got = read(value, !again)
        if (got === null) wrong = why?.(value) ?? ''
        return got ?? no('form')
      })
    } catch (error) {
      if (!again || !(error instanceof Problem) || error.word !== 'form') throw error
      wrong ||= why?.(undefined) ?? ''
    }
  }
}
/** Which comments of the person are about the same matter. The answer is long and the person waits, so it thinks only a little. */
export const threads = (engine: Service, model: Model, items: ThreadItem[], access: Access): Promise<ThreadPlan> =>
  answered(engine, model, { rules: matters.RULES, form: matters.FORM, example: matters.EXAMPLE, facts: '', said: [matters.asComments(items)], think: 'low', long: true }, { ...access, patient: true }, value => matters.readThreads(value, items))
/** The next step of a conversation. */
export const step = (engine: Service, model: Model, { facts, turns }: AiCall, access: Access): Promise<Step> =>
  answered(engine, model, { rules: RULES, form: FORM, example: EXAMPLE, facts, said: [asText(turns)], think: 'low', long: false }, access, readStep)
/** The models that did not take the form of a page, so that they are asked in words from then on. */
const unformed = new Set<string>()
/** The next step to a page of Botti. It is worth more thought than a report, and has two minutes. Its form is large: a service that does not take it gets it in words.
    Not every service says that it was the form, so any request that is refused without a known reason is made once more that way. */
export async function thought(engine: Service, model: Model, { facts, turns }: AiCall, access: Access): Promise<Thought> {
  const { RULES: rules, FORM: form, EXAMPLE: example } = pages, asked: Asked = { rules, form, example, facts, said: [asText(turns)], think: 'medium', long: true }
  const to = { ...access, until: AbortSignal.timeout(120_000) }, which = `${engine} ${model.id}`
  if (!unformed.has(which)) try { return await answered(engine, model, asked, to, pages.readThought, pages.unreadIn) } catch (error) {
    if (!(error instanceof Problem) || !error.unformed) throw error
  }
  // OpenAI writes any JSON only when the message itself speaks of it.
  const answer = await answered(engine, model, { ...asked, rules: rules + inWords(form, example), form: null, said: [asText(turns) + ' It is one JSON object.'] }, to, pages.readThought, pages.unreadIn)
  unformed.add(which)
  return answer
}
/** The tasks in the documents of a project. It may think as long as it wants. */
export function plan(engine: Service, model: Model, papers: Paper[], access: Access): Promise<Plan> {
  const said: Asked['said'] = []
  const say = (text: string) => { const last = said.at(-1); if (typeof last === 'string') said[said.length - 1] = last + '\n\n' + text; else said.push(text) }
  for (const paper of papers) { if ('text' in paper) say(documents.asDocument(paper.name, paper.text)); else { say(`The document "${documents.titled(paper.name)}" is this file:`); said.push(paper) } }
  say(documents.ASKED)
  return answered(engine, model, { rules: documents.RULES, form: documents.FORM, example: documents.EXAMPLE, facts: '', said, long: true }, { ...access, papers: true }, documents.readPlan)
}
/** What the person has to do after these threads of their mail. about: who they are and which day it is. */
export const mail = (engine: Service, model: Model, threads: mails.Thread[], about: string, access: Access): Promise<mails.Heard> =>
  answered(engine, model, { rules: mails.RULES, form: mails.FORM, example: mails.EXAMPLE, facts: about, said: [mails.asThreads(threads)], think: 'low', long: true }, { ...access, patient: true }, value => mails.readFound(value, threads))
