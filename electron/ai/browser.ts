import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { Problem } from './engines'

// What a sign-in in the browser of this computer needs (chatgpt.ts): the way out with a proof, the way back to 127.0.0.1, and the
// questions to the service that gives the tokens.

export const random = () => randomBytes(32).toString('base64url')
/** PKCE: only who began an attempt can end it. */
export const challenge = (proof: string) => ({ code_challenge_method: 'S256', code_challenge: createHash('sha256').update(proof).digest('base64url') })
/** What came back, as the whole address or only the part behind its question mark. "form": it does not belong to this attempt. */
export function returned(state: string, address: string): URLSearchParams {
  const got = new URLSearchParams(address.replace(/\s+/g, '').replace(/^[^?]*\?/, '').replace(/#.*$/, ''))
  if (!state || got.get('state') !== state) throw new Problem('form')
  if (got.has('error')) throw new Problem(got.get('error') === 'access_denied' ? 'refused' : 'busy')
  return got
}

type Json = any // eslint-disable-line @typescript-eslint/no-explicit-any
/** An answer, also when it is a refusal. No answer is trouble that passes: the network, or the service. */
export async function question(host: string, path: string, root?: string, form?: Record<string, string>): Promise<{ status: number; answer: Json }> {
  let response: Response, text: string
  try {
    response = await fetch((root ? root + '/' : 'https://') + host + path, { method: form ? 'POST' : 'GET', body: form && new URLSearchParams(form), redirect: 'error', signal: AbortSignal.timeout(30_000) })
    text = await response.text()
  } catch { throw new Problem('network') }
  if (response.status >= 500 || response.status === 429) throw new Problem('busy')
  try { return { status: response.status, answer: text ? JSON.parse(text) : null } } catch { throw new Problem('busy') }
}

const page = (said: string) => `<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>HRS Desktop</title><body style="font:17px/1.5 system-ui;display:grid;place-items:center;min-height:90vh;margin:0"><p>${said}</p>`
/** Waits for the browser. path: where it comes back. done gets the address and says how it went. */
export async function listen(path: string, done: (address: string) => Promise<boolean>): Promise<{ port: number; close: () => void }> {
  const server = createServer((request, response) => {
    const address = request.url ?? ''
    if (request.method !== 'GET' || !address.startsWith(path + '?')) { response.writeHead(404).end(); return }
    void done(address).then(good => {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', connection: 'close' })
      response.end(page(good ? 'Signed in. You can go back to HRS Desktop.' : 'This did not work. Go back to HRS Desktop and try again.'))
    })
  })
  await new Promise<void>((go, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', go) })
  const at = server.address()
  return { port: at && typeof at === 'object' ? at.port : 0, close: () => { server.close() } }
}
