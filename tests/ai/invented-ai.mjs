// Invented engines on 127.0.0.1 for the tests of "AI". One server plays every service: the first part of a path is its real name.
// It answers in the form of each service's own page and refuses what the real one would refuse. Nothing here is a real key.
//   in a test:  const ai = await inventedAi(); ai.say(step); ai.thinks(thought); ai.plans(plan); ai.mails({ Offer: [task] }); ai.meet('limit'); ai.heard
//   by hand:    node tests/ai/invented-ai.mjs [port]     then HRS_AI_ORIGIN=http://127.0.0.1:port for the app in its test mode; the key is invented-key
import http from 'node:http'
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { pathToFileURL } from 'node:url'

export const KEY = 'invented-key'
const STEP = { kind: 'answer', text: 'Hello.', choices: [], table: 0, look: [], rows: [], edits: [] }
const THOUGHT = { kind: 'page', doing: '', sort: [], look: [], say: 'Hello.', views: [], next: [], text: '', choices: [] }
const PLAN = { tasks: [{ name: 'Design', description: '', hours: 8, days: 0 }], total: 0, day: 0, note: '' }
const MAIL = { message: 1, noted: 0, quote: '', todo: 'Answer', kind: 'reply', when: '', due: '', state: 'open' }
const can = (...efforts) => ({ structured_outputs: { supported: true }, effort: { supported: efforts.length > 0, ...Object.fromEntries(['low', 'medium', 'high'].map(one => [one, { supported: efforts.includes(one) }])) } })
const gpt = [['gpt-6.3-astra', 9], ['gpt-6.2-sol', 8], ['gpt-6.2-sol-2026-11-02', 8], ['gpt-6.1-terra', 7], ['gpt-6-luna', 6], ['gpt-5.2', 5], ['gpt-4o', 1], ['gpt-image-3', 9], ['gpt-6.2-sol-codex', 8], ['text-embedding-3-small', 1]].map(([id, created]) => ({ id, created, object: 'model', owned_by: 'system', shutdown_date: id === 'gpt-5.2' ? '2026-11-30' : null }))
const LISTS = {
  'api.anthropic.com': { data: [
    { id: 'claude-opus-5-6', display_name: 'Claude Opus 5.6', lifecycle: 'active', capabilities: can('low', 'medium', 'high') }, { id: 'claude-sonnet-5-6', display_name: 'Claude Sonnet 5.6', lifecycle: 'active', capabilities: can('low', 'high') },
    { id: 'claude-haiku-5-5', display_name: 'Claude Haiku 5.5', lifecycle: 'active', capabilities: can() }, { id: 'claude-opus-4-1', display_name: 'Claude Opus 4.1', lifecycle: 'deprecated', capabilities: can('low') },
    { id: 'claude-new', display_name: 'Claude New', lifecycle: 'active', capabilities: null }] },
  'api.openai.com': { object: 'list', data: gpt },
  'generativelanguage.googleapis.com': { models: ['gemini-3.8-flash', 'gemini-4-carbon', 'gemini-4-neon', 'gemini-helium', 'gemini-live-1', 'gemini-2.5-pro', 'gemini-nano-banana-3', 'gemini-embedding-2', 'gemini-4-argon'].map(id => ({ name: 'models/' + id, displayName: id.split('-').map(word => word[0].toUpperCase() + word.slice(1)).join(' '), supportedGenerationMethods: [id.includes('embedding') ? 'embedContent' : 'generateContent'], thinking: true })) },
  'api.grok.com': { models: [
    { id: 'latest', aliases: [], created: 9, output_modalities: ['text'] }, { id: 'grok-4.5', aliases: [], created: 5, output_modalities: ['text'], capabilities: { reasoning_effort: ['low', 'high'] } }, { id: 'grok-4.7', aliases: [], created: 7, output_modalities: ['text'], capabilities: { reasoning_effort: ['low', 'high'] } },
    { id: 'grok-4.20-multi-agent', aliases: [], created: 8, output_modalities: ['text'] }, { id: 'grok-imagine-image', aliases: [], created: 8, output_modalities: ['image'] }] },
  'api.mistral.ai': { object: 'list', data: [['mistral-large-4-0', 'mistral-large-4-0', 9], ['mistral-large-latest', 'mistral-large-4-0', 9], ['mistral-small-latest', 'mistral-small-2603', 5], ['mistral-ocr-latest', 'mistral-ocr', 8, false], ['codestral-latest', 'codestral', 8], ['mistral-tiny', 'mistral-tiny', 1, true, '2026-01-01']].map(([id, name, created, talks = true, deprecation = null]) => ({ id, name, created, deprecation, aliases: [], capabilities: { completion_chat: talks } })) },
  'api.deepseek.com': { object: 'list', data: [{ id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', output_modalities: ['text'], effort: { supported_levels: ['low', 'high', 'max'] } }, { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro', output_modalities: ['text'], effort: { supported_levels: ['low', 'high', 'max'] } }] },
  'api.groq.com': { object: 'list', data: [['openai/gpt-oss-20b', 2], ['openai/gpt-oss-120b', 3], ['llama-3.3-70b-versatile', 1], ['whisper-large-v3', 9], ['qwen/qwen3.8-27b', 4]].map(([id, created]) => ({ id, created, active: true })) },
  'openrouter.ai': { data: [['anthropic/claude-opus-5.6', 'Anthropic: Claude Opus 5.6', 5], ['anthropic/claude-haiku-5.5', 'Anthropic: Claude Haiku 5.5', 7], ['anthropic/claude-sonnet-5.6', 'Anthropic: Claude Sonnet 5.6', 6], ['openai/gpt-6.2-sol', 'OpenAI: GPT-6.2 Sol', 8], ['google/gemini-helium', 'Google: Gemini Helium', 9], ['google/gemini-helium:free', 'Google: Gemini Helium (free)', 9], ['baidu/ernie-5.5', 'Baidu: ERNIE 5.5', 9]].map(([id, name, created]) => ({ id, name, created, expiration_date: null, supported_parameters: ['structured_outputs'], reasoning: { supported_efforts: ['low', 'high'] } })) }
}
/** What each service says when something is wrong: status, body and, where the page has it, how long to wait. Those for a wrong key are copied from the services. unformed: the form of the answer is too much for it. The page of Grok gives no words for that. */
const claude = (type, message, details) => ({ type: 'error', error: { type, message, ...(details ? { details } : {}) }, request_id: 'req_invented' }), error = (code, message = 'Invented.', type = 'invalid_request_error') => ({ error: { message, type, param: null, code } }), mistral = (code, type) => ({ object: 'error', message: 'Invented.', type, param: null, code })
const UNFORMED = { error: { message: "Invalid schema for response_format 'step'.", type: 'invalid_request_error', param: 'text.format.schema', code: 'invalid_json_schema' } }
/** What each of them could say. odd: no, and not a word why. */
const ANY = { odd: [400, { error: { message: 'Invented.' } }] }
const WRONG = {
  'api.anthropic.com': { key: [401, claude('authentication_error', 'invalid x-api-key'), { 'x-should-retry': 'false' }], credit: [400, claude('invalid_request_error', 'Your credit balance is too low to access the Anthropic API.')], limit: [429, claude('rate_limit_error', 'Slow down.')], spent: [429, claude('rate_limit_error', 'You have reached your API usage limits: …', { error_code: 'enforced_spend_limit_reached' })], busy: [529, claude('overloaded_error', 'Overloaded')], gone: [404, claude('not_found_error', 'model: …')], retention: [400, claude('invalid_request_error', 'In order to access this model, your organization or workspace must have data retention enabled.')], paper: [400, claude('invalid_request_error', 'messages.0.content.1.document.source.base64.data: The PDF specified is password protected.')], large: [413, claude('request_too_large', 'Request exceeds the maximum size')], unformed: [400, claude('invalid_request_error', 'Schema is too complex for compilation.')] },
  'api.openai.com': { key: [401, error('invalid_api_key', 'Incorrect API key provided: inven****-key.')], credit: [429, error('credit_balance_exhausted', 'No credit.', 'insufficient_quota')], limit: [429, error('rate_limit_exceeded', 'Slow down.', 'rate_limit_error')], spent: [429, error('project_spend_limit_exceeded', 'Limit.', 'insufficient_quota')], busy: [503, error('server_is_overloaded', 'Overloaded.', 'service_unavailable_error')], gone: [404, error('model_not_found')], paper: [400, error('invalid_file', 'The file could not be processed.')], large: [400, error('context_length_exceeded', 'Your input exceeds the context window of this model.')], unformed: [400, UNFORMED] },
  plan: { key: [401, { detail: 'The token was not accepted.' }], limit: [429, error('subscription_sharing_usage_limit_exceeded')], busy: [503, { detail: 'Direct routing is unavailable.' }], noPlan: [403, error('subscription_sharing_user_not_eligible')], gone: [404, error('model_not_found')], paper: [400, error('unsupported_file')], large: [413, { detail: 'Too large.' }], unformed: [400, UNFORMED] },
  'generativelanguage.googleapis.com': {
    off: [403, { error: { code: 403, message: 'Generative Language API has not been used in project 1 before or it is disabled.', status: 'PERMISSION_DENIED', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'SERVICE_DISABLED', domain: 'googleapis.com' }] } }],
    billing: [403, { error: { code: 403, message: 'This API method requires billing to be enabled.', status: 'PERMISSION_DENIED', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'BILLING_DISABLED', domain: 'googleapis.com' }] } }],
    key: [401, { error: { code: 'authentication', message: 'Invented.' } }], credit: [402, { error: { code: 'payment_required', message: 'Prepay credit balance is depleted.' } }], limit: [429, { error: { code: 'rate_limit_exceeded', message: 'Invented.' } }], spent: [429, { error: { code: 'quota_exceeded', message: 'Invented.' } }], busy: [503, { error: { code: 'service_unavailable', message: 'Invented.' } }], refused: [400, { error: { code: 'prohibited_content', message: 'Invented.' } }], gone: [404, { error: { code: 'model_not_found', message: 'Invented.' } }], paper: [400, { error: { code: 'invalid_request', message: 'The document has no pages.' } }], unformed: [400, { error: { code: 'invalid_request', message: 'The specified schema produces a constraint that has too many states for serving.' } }] },
  'api.grok.com': { key: [400, { code: 'invalid-argument', error: 'Incorrect API key provided. You can obtain an API key from https://console.x.ai.' }], credit: [403, { code: 'permission-denied', error: 'This team has no credits left.' }], limit: [429, { code: 'resource-exhausted', error: 'Slow down.' }], busy: [503, { code: 'unavailable', error: 'Invented.' }], gone: [404, { code: 'not-found', error: 'The model does not exist.' }], unformed: [400, { code: 'invalid-argument', error: 'Invalid schema.' }] },
  'api.mistral.ai': { key: [401, { detail: 'Invalid API Key' }], credit: [402, mistral('2308', 'billing_wallet_depleted')], limit: [429, mistral('1300', 'rate_limited')], spent: [402, mistral('2309', 'billing')], busy: [429, mistral('3505', 'capacity')], gone: [400, mistral('1500', 'invalid_model')], unformed: [400, mistral('3300', 'invalid_request_json_schema')] },
  'api.deepseek.com': { key: [401, error('authentication_error', 'Authentication Fails, Your api key: ****-key is invalid', 'authentication_error')], credit: [402, error('invalid_request_error', 'Insufficient Balance')], limit: [429, error('rate_limit')], busy: [503, error('overloaded')], gone: [404, error('model_not_found')] },
  'api.groq.com': { key: [401, error('invalid_api_key', 'Invalid API Key')], limit: [429, error('rate_limit_exceeded')], busy: [498, error('capacity_exceeded')], form: [400, { error: { message: 'Generated JSON does not match the expected schema. Please adjust your prompt.', type: 'invalid_request_error' } }], long: [413, error('request_too_large')], gone: [404, error('model_not_found')], unformed: [400, { error: { message: 'This model does not support response format `json_schema`.', type: 'invalid_request_error', param: 'response_format' } }] },
  'openrouter.ai': { key: [401, { error: { message: 'User not found.', code: 401 } }], credit: [402, { error: { code: 402, message: 'Insufficient credits', metadata: { limit_source: 'openrouter_credits' } } }], limit: [429, { error: { code: 429, message: 'Rate limit exceeded. Add 10 credits for more.', metadata: { error_type: 'rate_limit_exceeded' } } }], spent: [403, { error: { code: 403, message: 'Budget limit exceeded', metadata: { limit_source: 'openrouter_guardrail_budget' } } }], busy: [200, { choices: [{ message: { role: 'assistant', content: '{"kind"' }, finish_reason: 'error', error: { code: 502, message: 'Provider disconnected', metadata: { error_type: 'provider_unavailable' } } }] }], refused: [403, { error: { code: 403, message: 'Request blocked', metadata: { patterns: ['…'] } } }], gone: [404, { error: { code: 404, message: 'No endpoints found' } }], unformed: [400, { error: { code: 400, message: 'Provider returned error', metadata: { provider_name: 'Invented', raw: '{"message":"Invalid schema"}' } } }] },
  azure: { key: [401, { error: { code: '401', message: 'Access denied due to invalid subscription key or wrong API endpoint.' } }], limit: [429, { error: { code: 'too_many_requests', message: 'Invented.' } }], busy: [500, { error: { code: 'server_error', message: 'Invented.' } }], refused: [400, { error: { code: 'content_filter', message: 'Invented.', innererror: { code: 'ResponsibleAIPolicyViolation' } } }], gone: [404, { error: { code: 'DeploymentNotFound', message: 'Invented.' } }], paper: [400, error('invalid_file')], unformed: [400, UNFORMED] }
}
/** What a strict form has to be: every field required and nothing else allowed, at every level. */
const strict = form => form?.type !== 'object' ? form?.type !== 'array' || strict(form.items) : form.additionalProperties === false && String(Object.keys(form.properties)) === String(form.required) && Object.values(form.properties).every(strict)
/** Google answers a question with a wrong key with a list that has one error in it, and the list of models with the error itself. */
const listed = (yes, value) => yes ? [value] : value
const only = (body, ...names) => Object.keys(body).every(name => names.includes(name))
/** Each service: where it is asked, how its key comes, whether it would take the request, and its answer in one of the ways it can end. */
const texts = { refused: '', cut: '{"kind":"answer","te', form: '{"hello":"world"}', empty: '   ' }
const response = (text, end, id) => ({ id: 'resp_invented', object: 'response', status: end === 'cut' ? 'incomplete' : 'completed', error: null, incomplete_details: end === 'cut' ? { reason: 'max_output_tokens' } : null, model: id, output: [{ type: 'reasoning', summary: [] }, { type: 'message', role: 'assistant', content: [end === 'refused' ? { type: 'refusal', refusal: 'I cannot help with that.' } : { type: 'output_text', text, annotations: [] }] }] })
const completion = (text, end) => ({ object: 'chat.completion', choices: [{ index: 0, finish_reason: end === 'cut' ? 'length' : end === 'refused' ? 'content_filter' : 'stop', message: { role: 'assistant', content: text } }] })
/** What the person says: words, or a list of words and files where each part looks as the page of the service has it. */
const listOf = (value, good) => typeof value === 'string' || Array.isArray(value) && value.length > 0 && value.every(good)
const files = { pdf: 'application/pdf', picture: /^image\/(?:png|jpeg|webp)$/, data: /^[A-Za-z0-9+/]+=*$/ }
const asResponse = part => only(part, 'type', 'text') && part.type === 'input_text' && part.text || only(part, 'type', 'filename', 'file_data') && part.type === 'input_file' && part.filename && /^data:application\/pdf;base64,[A-Za-z0-9+/]+=*$/.test(part.file_data) || only(part, 'type', 'image_url') && part.type === 'input_image' && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(part.image_url)
const asMessage = ({ type, text, source, ...rest }) => !Object.keys(rest).length && (type === 'text' ? Boolean(text) : source.type === 'base64' && files.data.test(source.data) && (type === 'document' ? source.media_type === files.pdf : type === 'image' && files.picture.test(source.media_type)))
const asInteraction = ({ type, text, data, mime_type, ...rest }) => !Object.keys(rest).length && (type === 'text' ? Boolean(text) : files.data.test(data) && (type === 'document' ? mime_type === files.pdf : type === 'image' && files.picture.test(mime_type)))
const asksResponse = body => only(body, 'model', 'instructions', 'input', 'store', 'text', 'reasoning', 'stream') && body.store === false && body.input[0].role === 'user' && listOf(body.input[0].content, asResponse)
  && (body.text.format.type === 'json_schema' ? Boolean(body.text.format.name) : body.text.format.type === 'json_object' && /json/i.test(JSON.stringify(body.input)))
const asksChat = body => body.messages[0].role === 'system' && body.messages[1].role === 'user' && (body.response_format.type === 'json_schema' ? body.response_format.json_schema.strict : body.response_format.type === 'json_object')
/** The form of the answer that is asked for: where the service has a place for it, or in the words of the rules. */
const formOf = body => body.output_config?.format?.schema ?? body.text?.format.schema ?? body.response_format?.json_schema?.schema ?? body.response_format?.schema
  ?? JSON.parse(/JSON Schema[^\n]*\n(.+)\nExample:/.exec(body.system?.[0].text ?? body.instructions ?? body.system_instruction ?? body.messages?.[0].content)?.[1] ?? 'null')
/** An answer in small pieces, the letters of one word apart. 'broken' ends before its last event. */
const pieces = text => text.match(/.{1,7}/gs) ?? []
function responseEvents(text, end, id) {
  const events = [{ type: 'response.created' }, ...(end === 'refused' ? [{ type: 'response.refusal.delta', delta: 'I cannot' }] : pieces(text).map(delta => ({ type: 'response.output_text.delta', delta })))]
  if (end === 'failed') return [events[0], { type: 'response.failed', response: { status: 'failed', error: { code: 'server_error', message: 'Invented.' } } }]
  return end === 'broken' ? events : [...events, end === 'cut' ? { type: 'response.incomplete', response: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } } } : { type: 'response.completed', response: response(text, end, id) }]
}
function messageEvents(text, end) {
  const thought = [{ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'x' } }, { type: 'content_block_stop', index: 0 }, { type: 'ping' }]
  const events = [{ type: 'message_start', message: { role: 'assistant', content: [] } }, ...thought, { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }, ...pieces(text).map(text => ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text } })), { type: 'content_block_stop', index: 1 }]
  if (end === 'failed') return [...events.slice(0, 9), { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }]
  return end === 'broken' ? events : [...events, { type: 'message_delta', delta: { stop_reason: end === 'cut' ? 'max_tokens' : end === 'refused' ? 'refusal' : 'end_turn' }, usage: { output_tokens: 9 } }, { type: 'message_stop' }]
}
/** The comments of a request, each with its number and its customer. */
const commentsOf = body => [...JSON.stringify(body).matchAll(/<comments customer=\\"(.*?)\\">(.*?)<\/comments>/g)].flatMap(([, customer, all]) => [...all.matchAll(/\\n(\d+) \| .*? \| .*? \| (.*?)(?=\\n)/g)].map(([, n, text]) => ({ n: Number(n), customer, text })))
const bearer = headers => /^Bearer (.+)$/.exec(headers.authorization ?? '')?.[1]
const SERVICES = {
  'api.anthropic.com': { path: '/v1/messages', list: '/v1/models', key: headers => headers['anthropic-version'] === '2026-10-21' && (headers['x-api-key'] ? !headers.authorization && headers['x-api-key'] : headers['anthropic-beta'] === 'oauth-2025-04-20' && 'signed in: ' + bearer(headers)),
    takes: body => only(body, 'model', 'max_tokens', 'system', 'messages', 'output_config', 'stream') && body.max_tokens > 0 && body.messages[0].role === 'user' && listOf(body.messages[0].content, asMessage) && (!body.output_config.effort || body.model !== 'claude-haiku-5-5'),
    gives: (text, end) => ({ type: 'message', role: 'assistant', stop_reason: end === 'cut' ? 'max_tokens' : end === 'refused' ? 'refusal' : 'end_turn', content: [{ type: 'thinking', thinking: 'Hm {', signature: 'x' }, ...(end === 'refused' ? [] : [{ type: 'text', text }])] }), streams: messageEvents },
  'api.openai.com': { path: '/v1/responses', list: '/v1/models', key: bearer, takes: asksResponse, gives: response, streams: responseEvents },
  'generativelanguage.googleapis.com': { path: '/v1beta/interactions', list: '/v1beta/models', key: headers => headers['api-revision'] === '2026-05-20' && !headers.authorization && headers['x-goog-api-key'],
    takes: body => only(body, 'model', 'system_instruction', 'input', 'store', 'response_format', 'generation_config') && listOf(body.input, asInteraction) && body.store === false && body.response_format.mime_type === 'application/json',
    gives: (text, end) => ({ id: 'invented', status: end === 'cut' ? 'incomplete' : 'completed', steps: [{ type: 'thought', signature: 'x' }, { type: 'model_output', content: [{ type: 'text', text }] }] }) },
  'api.grok.com': { path: '/v1/responses', list: '/v1/language-models', key: bearer, takes: asksResponse, gives: response },
  'api.mistral.ai': { path: '/v1/chat/completions', list: '/v1/models', key: bearer, takes: body => only(body, 'model', 'messages', 'response_format', 'reasoning_effort') && asksChat(body),
    gives: (text, end) => { const all = completion(text, end); all.choices[0].message.content = [{ type: 'thinking', thinking: [{ type: 'text', text: 'Hm {' }] }, { type: 'text', text }]; return all } },
  'api.deepseek.com': { path: '/chat/completions', list: '/models', key: bearer, takes: body => body.response_format.type === 'json_object' && /json/i.test(body.messages[0].content), gives: completion },
  'api.groq.com': { path: '/openai/v1/chat/completions', list: '/openai/v1/models', key: bearer, takes: body => asksChat(body) && /gpt-oss|qwen3\.8|muse-spark/.test(body.model), gives: completion },
  'openrouter.ai': { path: '/api/v1/chat/completions', list: '/api/v1/models', check: '/api/v1/key', key: bearer, takes: body => asksChat(body) && body.provider.data_collection === 'deny' && body.provider.require_parameters && body.max_tokens > 0, gives: completion }
}
const AZURE = { path: '/openai/v1/responses', key: headers => headers['api-key'], takes: body => asksResponse(body) && !body.reasoning, gives: response, streams: responseEvents }

/** The threads of a request, each with its number, its subject and its text. */
const threadsOf = body => [...JSON.stringify(body).matchAll(/<thread n=\\"(\d+)\\" subject=\\"(.*?)\\">(.*?)<\/thread>/g)].map(([, n, subject, text]) => ({ n: Number(n), subject: JSON.parse(`"${subject}"`), text: JSON.parse(`"${text}"`) }))
/** What it finds in them. What it was not told about has no task. 'refused' for one of them ends the whole answer. */
function mailed(found, body) {
  const all = threadsOf(body).map(({ n, subject, text }) => ({ n, tasks: typeof found === 'function' ? found(subject, text) : found[subject] ?? [] }))
  if (all.some(({ tasks }) => tasks === 'refused')) return 'refused'
  return { tasks: all.flatMap(({ n, tasks }) => (tasks ?? []).map(task => ({ thread: n, ...MAIL, ...task }))), nothing: all.filter(({ tasks }) => tasks?.length === 0).map(({ n }) => n) }
}

export async function inventedAi(port = 0) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }), kid = 'invented-1', random = () => randomBytes(12).toString('base64url')
  const ai = { heard: [], next: [], step: STEP, thought: THOUGHT, plan: PLAN, mail: {}, origin: '', account: { sub: 'user-invented', email: 'dana@example.invalid' }, scope: null, registered: [], revoked: [], claims: {}, ended: [], project: '', close: () => server.close() }
  const codes = new Map(), access = new Map(), refresh = new Map()
  /** The step of every answer from now on. */
  ai.say = step => { ai.step = { ...STEP, ...step } }
  /** Its next step to a page of Botti from now on. */
  ai.thinks = thought => { ai.thought = { ...THOUGHT, ...thought } }
  /** What it finds in documents from now on. */
  ai.plans = plan => { ai.plan = { ...PLAN, ...plan } }
  /** What it finds in the threads of a mailbox from now on, by their subject, or by a function of subject and text. null for a thread: it says nothing of it. 'refused': it does not want to read it. */
  ai.mails = found => { ai.mail = found }
  /** How it puts comments together from now on: the threads, or a function that makes them of the comments. */
  ai.groups = threads => { ai.threads = threads }
  /** What the next requests meet, one after the other, for example 'limit', 'refused' or 'cut'. 'hang' gets no answer, 'lost' loses the connection, 'slow' takes a moment, 'ok' is one that works.
      Of a stream: 'long' comes in pieces with 0.3 seconds between them, 'silent' begins and then nothing more comes. */
  ai.meet = (...problems) => { ai.next.push(...problems) }
  /** The person says yes or no on the page of ChatGPT. Gives the address where the browser ends. */
  ai.allow = (address, { no = false, account = ai.account } = {}) => {
    const asked = new URL(address).searchParams, back = new URL(asked.get('redirect_uri')), fresh = asked.get('client_id') === 'dynamic_agent_client', client = fresh ? 'oaiapp_' + random() : asked.get('client_id')
    const right = asked.get('response_type') === 'code' && /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/.test(back.href) && asked.get('scope') === 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct' && asked.get('resource') === 'https://api.openai.com/v1'
      && asked.get('code_challenge_method') === 'S256' && asked.get('code_challenge') && asked.get('state') && asked.get('nonce') && /^urn:uuid:[0-9a-f-]{36}$/.test(asked.get('ext_agent_host_id') ?? '') && fresh === asked.has('agent_name_hint') && (fresh || ai.registered.includes(client))
    if (!right) throw new Error('OpenAI would refuse this address')
    if (no) { back.search = new URLSearchParams({ error: 'access_denied', state: asked.get('state') }); return back.href }
    if (fresh) ai.registered.push(client)
    const code = random(); codes.set(code, { asked, client, account })
    back.search = new URLSearchParams({ code, scope: ai.scope ?? asked.get('scope'), state: asked.get('state'), ...(fresh ? { client_id: client } : {}) })
    return back.href
  }
  const grant = (client, account, nonce, scope) => {
    const part = value => Buffer.from(JSON.stringify(value)).toString('base64url'), now = Math.floor(Date.now() / 1000)
    const said = part({ alg: 'RS256', kid }) + '.' + part({ iss: 'https://auth.openai.com', aud: client, sub: account.sub, email: account.email, exp: now + 3600, iat: now, nonce, ...ai.claims }), one = 'access-' + random(), two = 'refresh-' + random()
    access.set(one, client); refresh.set(two, { client, account, scope })
    return { access_token: one, refresh_token: two, id_token: said + '.' + sign('RSA-SHA256', Buffer.from(said), privateKey).toString('base64url'), token_type: 'Bearer', expires_in: ai.seconds ?? 3600, scope: ai.scope ?? scope }
  }
  /** ai.ended: the tokens of a sign-in to Claude (invented-ant.mjs) that do not count any more. */
  const signedIn = key => /^signed in: token-\d+$/.test(key) && !ai.ended.includes(key.slice(11))
  /** The hour of every access token is over at once. */
  ai.expire = () => access.clear()
  /** ai.project: what is wrong with the Google project of every key, 'off' or 'billing'. */
  const server = http.createServer(async (req, res) => {
    const parts = []; for await (const part of req) parts.push(part)
    const url = new URL(req.url, 'http://127.0.0.1'), [, host, rest] = /^\/([^/]*)(.*)$/.exec(url.pathname), sent = Buffer.concat(parts).toString()
    const send = (status, value, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(typeof value === 'string' ? value : JSON.stringify(value)) }
    if (host === 'invented') { // for tests in another process
      if (rest === '/say') ai.say(JSON.parse(sent)); if (rest === '/thinks') ai.thinks(JSON.parse(sent)); if (rest === '/plans') ai.plans(JSON.parse(sent)); if (rest === '/groups') ai.groups(JSON.parse(sent)); if (rest === '/mails') ai.mails(JSON.parse(sent)); if (rest === '/meet') ai.meet(...JSON.parse(sent))
      return send(200, rest === '/heard' ? ai.heard : {})
    }
    if (host === 'auth.openai.com') {
      const form = new URLSearchParams(sent)
      ai.heard.push({ host, path: rest, body: Object.fromEntries(form) })
      if (rest === '/api/accounts/authorize') {
        const yes = ai.allow('http://x' + req.url), no = ai.allow('http://x' + req.url, { no: true })
        return send(200, `<!doctype html><meta name="viewport" content="width=device-width"><title>Invented ChatGPT</title><body style="font:18px system-ui;padding:40px"><h1>Invented ChatGPT</h1><p>HRS Desktop wants to use your plan.</p><p><a href="${yes.replaceAll('&', '&amp;')}">Allow</a> &nbsp; <a href="${no.replaceAll('&', '&amp;')}">Cancel</a></p>`, { 'content-type': 'text/html; charset=utf-8' })
      }
      if (rest === '/.well-known/jwks.json') return send(200, { keys: [{ ...publicKey.export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' }] })
      if (rest === '/.well-known/openid-configuration') return send(200, { issuer: 'https://auth.openai.com', revocation_endpoint: 'https://auth.openai.com/api/accounts/oauth/revoke' })
      if (rest === '/api/accounts/oauth/revoke') { const token = form.get('token'); if (ai.next[0] === 'busy') { ai.next.shift(); return send(503, '') } ai.revoked.push(token); refresh.delete(token); access.clear(); return send(200, '') }
      if (rest === '/api/accounts/oauth/token' && form.get('resource') === 'https://api.openai.com/v1') {
        if (ai.next[0] === 'busy') { ai.next.shift(); return send(503, 'Bad gateway') }
        if (form.get('grant_type') === 'authorization_code') {
          const { asked, client, account } = codes.get(form.get('code')) ?? {}; codes.delete(form.get('code'))
          const right = asked && form.get('client_id') === client && form.get('redirect_uri') === asked.get('redirect_uri') && createHash('sha256').update(form.get('code_verifier')).digest('base64url') === asked.get('code_challenge')
          return right ? send(200, grant(client, account, asked.get('nonce'), asked.get('scope'))) : send(400, { error: 'invalid_grant' })
        }
        const old = refresh.get(form.get('refresh_token')); refresh.delete(form.get('refresh_token'))
        return old && form.get('client_id') === old.client && !form.has('scope') ? send(200, grant(old.client, old.account, undefined, old.scope)) : send(400, { error: { code: 'refresh_token_reused', message: 'Invented.' } })
      }
      return send(404, {})
    }
    const azure = /^[a-z0-9-]+\.(?:openai|services\.ai)\.azure\.com$/.test(host), service = azure ? AZURE : SERVICES[host], body = sent ? JSON.parse(sent) : undefined
    if (!service) return send(404, {})
    const key = service.key(req.headers), plan = access.has(key) || /^access-/.test(key), wrong = WRONG[plan ? 'plan' : azure ? 'azure' : host]
    ai.heard.push({ host, path: rest, query: url.search, body })
    if (host.startsWith('generativelanguage') && ai.project) return send(...wrong[ai.project])
    if (plan ? !access.has(key) : key !== KEY && !signedIn(key) && !(rest === service.list && service.check)) return send(...(host.startsWith('generativelanguage')
      ? [400, listed(req.method === 'POST', { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID' }] } })] : wrong.key))
    if (req.method === 'GET' && rest === service.check) return send(200, { data: { label: 'invented', limit: null } })
    if (req.method === 'GET' && rest === service.list) return send(200, plan ? { models: [{ slug: 'gpt-6.2-sol', display_name: 'GPT-6.2 Sol', visibility: 'list' }, { slug: 'gpt-6.3-astra', display_name: 'GPT-6.3 Astra', visibility: 'list' }, { slug: 'gpt-hidden', display_name: 'Hidden', visibility: 'hide' }] } : LISTS[host])
    if (req.method !== 'POST' || rest !== service.path) return send(404, {})
    let end = ai.next.shift() ?? 'ok'
    if (end === 'hang') return
    if (end === 'lost') return res.destroy()
    if (end === 'slow') await new Promise(go => setTimeout(go, 1500))
    if (wrong[end] ?? ANY[end]) { const [status, value, headers] = wrong[end] ?? ANY[end]; return send(status, value, { 'retry-after': '0', ...headers }) }
    const form = formOf(body)
    if (!(plan ? asksResponse(body) && body.stream === true : service.takes(body)) || !form || !strict(form)) return send(400, error('invalid_request', 'This is not how the page describes it.'))
    const { nothing, tasks, threads, views } = form.properties, about = nothing ? mailed(ai.mail, body) : threads ? { threads: typeof ai.threads === 'function' ? ai.threads(commentsOf(body)) : ai.threads ?? [] } : tasks ? ai.plan : views ? ai.thought : ai.step
    if (about === 'refused') end = about
    const said = texts[end] ?? JSON.stringify(about)
    // Claude has no JSON without a form. It can then write words around it.
    const text = body.output_config && !body.output_config.format ? 'Here it is:\n```json\n' + said + '\n```' : said
    if (!plan && !body.stream) return send(200, service.gives(text, end, body.model))
    const events = (plan ? responseEvents(text, end, body.model) : service.streams(text, end, body.model)).map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
    if (end !== 'long' && end !== 'silent') return send(200, events.join(''), { 'content-type': 'text/event-stream' })
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const many = Math.ceil(events.length / 6); events.length; await new Promise(go => setTimeout(go, 300))) { res.write(events.splice(0, many).join('')); if (end === 'silent') return }
    res.end()
  })
  await new Promise((go, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', go) })
  ai.origin = 'http://127.0.0.1:' + server.address().port
  return ai
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) console.log('HRS_AI_ORIGIN=' + (await inventedAi(Number(process.argv[2] ?? 0))).origin)
