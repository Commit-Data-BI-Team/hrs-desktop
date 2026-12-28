import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto'
import { createServer } from 'node:http'
import { AUTHORIZE } from '../../src/ai/engines'
import { Problem } from './engines'

// "Continue with ChatGPT": the person's own plan, the way OpenAI describes it for programs that run on the person's computer
// (developers.openai.com/siwc, December 2026). The person signs in in the browser. It comes back to 127.0.0.1, where a small
// listener waits. On a phone nothing listens there: that page stays empty, and its address is pasted.

const HOST = 'auth.openai.com', RESOURCE = 'https://api.openai.com/v1', PLAN = 'chatgpt.tokens.use.direct'
/** HRS Desktop as one ChatGPT account knows it. It stays after signing out, so that the account does not get a second one. */
export type Known = { client: string; sub: string; email: string }
export type Tokens = { access: string; refresh: string; id: string; until: number }
export type Attempt = { address: string; back: string; state: string; nonce: string; proof: string; client: string }
const NEW = 'dynamic_agent_client', random = () => randomBytes(32).toString('base64url')

/** host: the id of this computer. hint: the last ID token, which also says who it was after it has run out. declined: the person said no before. */
export function begin(port: number, host: string, { client, email }: Known, hint = '', declined = false, root?: string): Attempt {
  const back = `http://127.0.0.1:${port}/auth/callback`, state = random(), nonce = random(), proof = random()
  const asked = new URLSearchParams({
    client_id: client || NEW, ...(client ? {} : { agent_name_hint: 'HRS Desktop' }), ext_agent_host_id: host, ...(hint ? { id_token_hint: hint, login_hint: email } : {}), ...(declined ? { prompt: 'consent' } : {}),
    response_type: 'code', redirect_uri: back, scope: 'openid profile email offline_access resource.invoke ' + PLAN, resource: RESOURCE,
    state, nonce, code_challenge_method: 'S256', code_challenge: createHash('sha256').update(proof).digest('base64url')
  })
  // Windows opens no address of more than 2081 signs. Without the token the person chooses the account on the page.
  if (String(asked).length > 1950) asked.delete('id_token_hint')
  return { address: (root ? AUTHORIZE.replace('https:/', root) : AUTHORIZE) + '?' + asked, back, state, nonce, proof, client }
}
/** What came back, as the whole address or only the part behind its question mark. "form": it does not belong to this attempt. */
export function cameBack(attempt: Attempt, pasted: string): { code: string; client: string } {
  const got = new URLSearchParams(pasted.replace(/\s+/g, '').replace(/^[^?]*\?/, '').replace(/#.*$/, '')), client = got.get('client_id') ?? attempt.client, code = got.get('code')
  if (got.get('state') !== attempt.state) throw new Problem('form')
  if (got.has('error')) throw new Problem(got.get('error') === 'access_denied' ? 'refused' : 'busy')
  if (!code || !client || client === NEW || attempt.client && client !== attempt.client) throw new Problem('form')
  return { code, client }
}

type Json = any // eslint-disable-line @typescript-eslint/no-explicit-any
/** An answer, also when it is a refusal. No answer is trouble that passes: the network, or the service. */
async function auth(path: string, root?: string, form?: Record<string, string>): Promise<{ status: number; answer: Json }> {
  let response: Response, text: string
  try {
    response = await fetch((root ? root + '/' : 'https://') + HOST + path, { method: form ? 'POST' : 'GET', body: form && new URLSearchParams(form), redirect: 'error', signal: AbortSignal.timeout(30_000) })
    text = await response.text()
  } catch { throw new Problem('network') }
  if (response.status >= 500 || response.status === 429) throw new Problem('busy')
  try { return { status: response.status, answer: text ? JSON.parse(text) : null } } catch { throw new Problem('busy') }
}
const TOKEN = '/api/accounts/oauth/token'
function tokens(status: number, answer: Json, old?: Tokens): Tokens {
  const { access_token: access, refresh_token: refresh = old?.refresh, id_token: id = old?.id, expires_in: seconds } = answer ?? {}
  if (status !== 200 || ![access, refresh, id].every(one => typeof one === 'string' && one)) throw new Problem('key')
  return { access, refresh, id, until: Date.now() + (Number(seconds) || 3600) * 1000 }
}
/** The clock of a computer can be some minutes behind. */
const BEHIND = 300
/** Who signed in. Nothing in the token counts before its signature and everything that ties it to this attempt is right. */
async function identity(token: string, client: string, nonce: string, root?: string) {
  const { answer } = await auth('/.well-known/jwks.json', root)
  try {
    const [head, body, signature] = token.split('.'), read = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString()), { alg, kid } = read(head), said = read(body)
    const keys = answer.keys.filter((key: Json) => key.kid === kid && key.kty === 'RSA'), now = Date.now() / 1000, to = [said.aud].flat()
    if (alg === 'RS256' && kid && keys.length === 1 && verify('RSA-SHA256', Buffer.from(`${head}.${body}`), createPublicKey({ key: keys[0], format: 'jwk' }), Buffer.from(signature, 'base64url'))
      && said.iss === 'https://' + HOST && to.includes(client) && (to.length === 1 || said.azp === client) && said.exp > now - 5 && said.iat < now + BEHIND && said.nonce === nonce && said.sub && typeof said.sub === 'string')
      return { sub: said.sub as string, email: String(said.email ?? '') }
  } catch { /* the same as a wrong one */ }
  throw new Problem('key')
}
/** "refused": signed in, but without leave to use the plan. */
export async function exchange(attempt: Attempt, code: string, client: string, root?: string): Promise<{ known: Known; tokens: Tokens }> {
  const { status, answer } = await auth(TOKEN, root, { grant_type: 'authorization_code', client_id: client, code, code_verifier: attempt.proof, redirect_uri: attempt.back, resource: RESOURCE })
  const got = tokens(status, answer), who = await identity(got.id, client, attempt.nonce, root)
  if (!String(answer.scope).split(' ').includes(PLAN)) throw new Problem('refused')
  return { known: { client, ...who }, tokens: got }
}
/** Each refresh token works once. "key": this sign-in is over. Any other trouble leaves it as it is. */
export async function renew(client: string, old: Tokens, root?: string): Promise<Tokens> {
  const { status, answer } = await auth(TOKEN, root, { grant_type: 'refresh_token', client_id: client, refresh_token: old.refresh, resource: RESOURCE })
  if (status !== 200 && !/^(?:invalid_grant|invalid_client|invalid_refresh_token|token_expired|refresh_token_(?:expired|invalidated|reused))$/.test(answer?.error?.code ?? answer?.error)) throw new Problem('busy')
  return tokens(status, answer, old)
}
/** Ends the sign-in at OpenAI. Whether that worked: if not, the person can still do it in the settings of ChatGPT. */
export async function revoke(client: string, { refresh }: Tokens, root?: string): Promise<boolean> {
  for (let again = true; ; again = false) {
    try {
      const { answer } = await auth('/.well-known/openid-configuration', root), end = 'https://' + HOST
      if (!String(answer?.revocation_endpoint).startsWith(end + '/')) return false
      return (await auth(answer.revocation_endpoint.slice(end.length), root, { token: refresh, token_type_hint: 'refresh_token', client_id: client })).status === 200
    } catch { if (!again) return false }
  }
}

const page = (said: string) => `<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>HRS Desktop</title><body style="font:17px/1.5 system-ui;display:grid;place-items:center;min-height:90vh;margin:0"><p>${said}</p>`
/** Waits for the browser. done gets the address and says how it went. */
export async function listen(done: (address: string) => Promise<boolean>): Promise<{ port: number; close: () => void }> {
  const server = createServer((request, response) => {
    const address = request.url ?? ''
    if (request.method !== 'GET' || !address.startsWith('/auth/callback?')) { response.writeHead(404).end(); return }
    void done(address).then(good => {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', connection: 'close' })
      response.end(page(good ? 'Signed in. You can go back to HRS Desktop.' : 'This did not work. Go back to HRS Desktop and try again.'))
    })
  })
  await new Promise<void>((go, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', go) })
  const at = server.address()
  return { port: at && typeof at === 'object' ? at.port : 0, close: () => { server.close() } }
}
