import { setTimeout as pause } from 'node:timers/promises'
import type { Person } from '../../src/ai/mail'
import { page } from '../ai/mail'
import { MicrosoftError } from '../microsoft/token'

// The mailbox of the signed-in person at Microsoft Graph. It is only read. What may be asked and how fast stands on Microsoft's pages:
//   a list of messages  https://learn.microsoft.com/en-us/graph/api/user-list-messages
//   a folder            https://learn.microsoft.com/en-us/graph/api/resources/mailfolder
//   one message         https://learn.microsoft.com/en-us/graph/api/resources/message
//   many in one         https://learn.microsoft.com/en-us/graph/json-batching
//   how many at once    https://learn.microsoft.com/en-us/graph/throttling-limits (four for one mailbox; of a batch Graph itself sends no more)
//   when to wait        https://learn.microsoft.com/en-us/graph/throttling
// No text of a mail and no address of a person ever stands in an error of this file.

/** account: whose token it is. renew: another token, for the case that this one is no longer accepted. root: where the tests keep their invented mailbox. */
export type Access = { token: string; account: string; renew: () => Promise<string>; signal: AbortSignal; root?: string }
/** Who the person is. sent: the folder with the mail that they sent. away: the folders whose mails are no work for anybody, with all that is in them. */
export type Me = { name: string; first: string; addresses: string[]; sent: string; away: string[] }
/** key: the same for every copy. kind: '' for a mail, else what an invitation or the answer to one is. begins: its first letters.
    text: what Microsoft takes for new in it, '' when it does not say. whole: with the older messages below. Both are '' as long as only a list was read. */
export type Message = {
  key: string; thread: string; subject: string; at: string; from: Person; sender: Person; to: Person[]; copy: Person[]; answerTo: Person[]
  folder: string; kind: '' | 'invitation' | 'answer' | 'notice'; file: boolean; web: string; begins: string; text: string; whole: string
}

const GRAPH = 'https://graph.microsoft.com', VERSION = '/v1.0', WHO = 'internetMessageId,conversationId,subject,from,sender,toRecipients,ccRecipients,replyTo,receivedDateTime,parentFolderId,isDraft'
/** An id that stays when a mail moves to another folder, and the text without its HTML. A page says that lists give HTML all the same, so both are read. */
const PREFER = 'IdType="ImmutableId", outlook.body-content-type="text"'
/** So long, in seconds, it waits for Microsoft in one go. After that the person hears that it is busy. */
const PATIENCE = 60

/** What Microsoft sent. */
type Json = any // eslint-disable-line @typescript-eslint/no-explicit-any
type Answer = { status: number; wait: number; body: Json }
/** Seconds as Microsoft names them, NaN when it names none. */
const seconds = (said: unknown) => said === null || said === undefined || said === '' ? NaN : Number(said)

async function send(to: Access, path: string, body?: object): Promise<Answer> {
  const late = AbortSignal.timeout(60_000)
  let status: number, wait: number, text: string
  try {
    const response = await fetch((to.root ?? GRAPH) + VERSION + path, {
      method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer ' + to.token, prefer: PREFER, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body),
      redirect: 'error', signal: AbortSignal.any([to.signal, late])
    })
    status = response.status; wait = seconds(response.headers.get('retry-after')); text = await response.text()
  } catch { throw new MicrosoftError(to.signal.aborted ? 'stopped' : late.aborted ? 'late' : 'network') }
  // Something between this computer and Microsoft can answer with a page of its own.
  try { return { status, wait, body: JSON.parse(text || '{}') } } catch { if (status === 200) throw new MicrosoftError('network'); return { status, wait, body: {} } }
}
/** Whether the same request can go better a little later. */
const busy = (status: number) => [408, 429, 500, 502, 503, 504].includes(status)
/** What cannot go better: said once, for the whole reading. */
function refused(status: number, body: Json): never {
  // https://learn.microsoft.com/en-us/graph/errors; the code for a mailbox that is not in the cloud: https://learn.microsoft.com/en-us/answers/questions/1161425
  if (/^MailboxNot(?:Enabled|Supported)ForRESTAPI$/.test(body?.error?.code)) throw new MicrosoftError('other', 'This account has no mailbox at Microsoft that can be read.')
  throw new MicrosoftError(status === 403 ? 'permission' : busy(status) ? 'busy' : 'other')
}
const wait = (to: Access, long: number) => pause(long * 1000, undefined, { signal: to.signal }).catch(() => { throw new MicrosoftError('stopped') })
/** The seconds until the next try: as Microsoft says, or 1, 2, 4 and so on. */
const until = (said: number, tries: number) => said >= 0 ? said : 2 ** tries

async function ask(to: Access, path: string, body?: object): Promise<Json> {
  for (let tries = 0, waited = 0, renewed = false, lost = false; ; tries++) {
    const used = to.token
    let answer: Answer
    try { answer = await send(to, path, body) } catch (error) {
      // A connection that was lost once is often there again.
      if (lost || !(error instanceof MicrosoftError) || error.problem !== 'network') throw error
      lost = true; await wait(to, 1); continue
    }
    if (answer.status === 200) return answer.body
    // Several requests can hear it at the same time. One new token is enough for them.
    if (answer.status === 401 && !renewed) { renewed = true; if (to.token === used) await renew(to); continue }
    // Not every mailbox has every folder of Outlook.
    if (answer.status === 404 && path.startsWith('/me/mailFolders/') && /^Error(?:Item|Folder)NotFound$/.test(answer.body?.error?.code)) return {}
    const long = until(answer.wait, tries)
    if (!busy(answer.status) || waited + long > PATIENCE) refused(answer.status, answer.body)
    waited += long
    await wait(to, long)
  }
}
const renewing = new WeakMap<Access, Promise<string>>()
async function renew(to: Access) {
  const next = renewing.get(to) ?? to.renew()
  renewing.set(to, next)
  try { to.token = await next } finally { renewing.delete(to) }
}
/** The path of the next page. The token goes with it, so it has to be a page of the same service. */
function further(to: Access, link: unknown): string {
  if (!link) return ''
  const start = (to.root ?? GRAPH) + VERSION + '/'
  if (typeof link !== 'string' || !link.startsWith(start)) throw new MicrosoftError('other')
  return link.slice(start.length - 1)
}

const person = (one: Json): Person => ({ name: String(one?.emailAddress?.name ?? '').replace(/^['"\s]+|(?<!['"\s])['"\s]+$/g, ''), address: String(one?.emailAddress?.address ?? '').toLowerCase() })
const people = (all: Json): Person[] => (all ?? []).map(person).filter(({ name, address }: Person) => name || address)
/** Of a very long text only the beginning, where the new words are: one that was made to be slow to read must not hold the app. */
const MOST = 100_000
function words(body: Json): string {
  const said = String(body?.content ?? '')
  if (body?.contentType !== 'html') return said.slice(0, MOST)
  // A page that opens into more than anybody writes stays without words. The other mails are read all the same.
  try { return page(said.replace(/^[\s\S]*?(?=<body)/i, '').slice(0, MOST)) } catch { return '' }
}
/** https://learn.microsoft.com/en-us/graph/api/resources/eventmessage */
const kindOf = (type: unknown): Message['kind'] => { const event = /eventMessage(Request|Response)?$/.exec(String(type ?? '')); return !event ? '' : event[1] === 'Request' ? 'invitation' : event[1] === 'Response' ? 'answer' : 'notice' }
const message = (one: Json): Message => ({
  key: one.internetMessageId || one.id, thread: one.conversationId, subject: one.subject ?? '', at: one.receivedDateTime, from: person(one.from ?? one.sender), sender: person(one.sender),
  to: people(one.toRecipients), copy: people(one.ccRecipients), answerTo: people(one.replyTo), folder: one.parentFolderId ?? '', kind: kindOf(one['@odata.type']), file: one.hasAttachments === true, web: one.webLink ?? '',
  begins: one.bodyPreview ?? '', text: words(one.uniqueBody), whole: words(one.body)
})
/** What is still being written is no mail yet. */
const messages = (all: Json): Message[] => (all ?? []).filter((one: Json) => one?.id && one.conversationId && one.receivedDateTime && one.isDraft !== true).map(message)

/** All the mail of a time, in whatever folder it lies: a rule can have moved it, and an answer can be archived or deleted before it is read here. */
async function list(to: Access, since: string, before = ''): Promise<Message[]> {
  const found: Message[] = [], filter = `receivedDateTime ge ${since}` + (before && ` and receivedDateTime lt ${before}`)
  // What stands in $orderby has to come first in $filter. A page has up to 1000 of them, and without their texts it is a light one.
  for (let path = `/me/messages?$filter=${encodeURIComponent(filter)}&$orderby=${encodeURIComponent('receivedDateTime desc')}&$top=1000&$select=id,${WHO},bodyPreview`; path && found.length < 10_000;) {
    const page = await ask(to, path)
    found.push(...messages(page.value)); path = further(to, page['@odata.nextLink'])
  }
  return found
}
/** Deleted mails and junk, and what Outlook keeps for itself: old chats and its own notes. */
const AWAY = ['deleteditems', 'junkemail', 'conversationhistory', 'syncissues']
/** The ids of a folder and of all that are in it. A folder that was deleted lies as a whole in the deleted items. */
async function folders(to: Access, one: Json): Promise<string[]> {
  const found: string[] = one?.id ? [one.id] : []
  for (let path = one?.childFolderCount ? `/me/mailFolders/${encodeURIComponent(one.id)}/childFolders?includeHiddenFolders=true&$top=100&$select=id,childFolderCount` : ''; path;) {
    const page = await ask(to, path)
    for (const child of page.value ?? []) found.push(...await folders(to, child))
    path = further(to, page['@odata.nextLink'])
  }
  return found
}
/** Runs four at a time, in the order in which they come. */
function queue() {
  const waiting: Array<() => void> = []
  let free = 4
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (free) free -= 1; else await new Promise<void>(go => { waiting.push(go) })
    try { return await work() } finally { const next = waiting.shift(); if (next) next(); else free += 1 }
  }
}
/** "Dana Levi", or "Levi, Dana" as some organisations write it. */
const firstOf = (name: string) => (name.split(',')[1] ?? name).trim().split(' ')[0]
/** Who the person is, and all that came and went since then, without the texts. The list of the mail is long, so two requests share it, and the small ones run beside them. */
export async function newest(access: Access, since: string, now = Date.now()): Promise<{ me: Me; mail: Message[] }> {
  // When one of them fails, the others are not worth waiting for.
  const mine = new AbortController(), to = { ...access, signal: AbortSignal.any([access.signal, mine.signal]) }, middle = new Date((Date.parse(since) + now) / 2).toISOString()
  const run = queue(), folder = (name: string) => run(async () => { const one = await ask(to, `/me/mailFolders/${name}?$select=id,childFolderCount`); return name === 'sentitems' ? [one.id].filter(Boolean) : folders(to, one) })
  // A token that reads the mail need not read the profile. The account it belongs to is known all the same.
  const profile = () => ask(to, '/me?$select=displayName,givenName,mail,userPrincipalName,proxyAddresses').catch(error => { if (error instanceof MicrosoftError && error.problem === 'permission') return {}; throw error })
  try {
    const [late, early, who, [sent = ''], ...away] = await Promise.all([run(() => list(to, middle)), run(() => list(to, since, middle)), run(profile), folder('sentitems'), ...AWAY.map(folder)]), mail = [...late, ...early]
    // "SMTP:dana@example.com" is the main address, "smtp:…" another one. The rest are no mail addresses. https://learn.microsoft.com/en-us/graph/api/resources/user
    const addresses: string[] = [access.account, who.mail, who.userPrincipalName, ...(who.proxyAddresses ?? []).map((one: string) => /^smtp:\s*(.+)$/i.exec(one)?.[1])].filter(Boolean).map(one => one.toLowerCase())
    const name: string = who.displayName || (mail.find(one => one.folder === sent)?.from.name ?? '')
    access.token = to.token
    return { me: { name, first: who.givenName || firstOf(name), addresses: [...new Set(addresses)], sent, away: away.flat() }, mail }
  } catch (error) { mine.abort(); throw error }
}

/** One request inside a batch. plain: only with the whole text, because Microsoft did not give the part that is new. */
type Wish = { thread: string; next?: string; plain?: true; tries: number }
const urlOf = ({ thread, next, plain }: Wish) => next ?? `/me/messages?$filter=${encodeURIComponent(`conversationId eq '${thread.replace(/'/g, "''")}'`)}&$top=50&$select=id,${WHO},hasAttachments,webLink,body${plain ? '' : ',uniqueBody'}`
/** Whole threads with their texts, also what is older or lies in another folder. The whole text comes along, because a message can quote something that the person never got.
    got: hears of them as soon as some are there, and of one that is gone with no messages. Gives those that could not be read.
    A batch has at most twenty requests. Graph runs four of them at once, so a second batch beside it would be too many. */
export async function conversations(to: Access, threads: string[], got: (threads: Array<{ id: string; mail: Message[] }>) => void): Promise<string[]> {
  const read = new Map<string, Message[]>(threads.map(thread => [thread, []])), lost: string[] = []
  let queue: Wish[] = threads.map(thread => ({ thread, tries: 0 })), waited = 0, renewed = false
  while (queue.length) {
    const some = queue.splice(0, 20), again: Wish[] = [], whole: Array<{ id: string; mail: Message[] }> = []
    const { responses = [] } = await ask(to, '/$batch', { requests: some.map((wish, i) => ({ id: String(i), method: 'GET', url: urlOf(wish), headers: { Prefer: PREFER } })) })
    let long = 0, old = false
    some.forEach((wish, i) => {
      const { status = 500, headers = {}, body } = responses.find((one: Json) => one?.id === String(i)) ?? {}, tries = wish.tries + 1
      if (status === 200) {
        const all = [...read.get(wish.thread)!, ...messages(body?.value)], next = further(to, body?.['@odata.nextLink'])
        read.set(wish.thread, all)
        if (next && all.length < 400) again.push({ ...wish, next, tries: 0 }); else whole.push({ id: wish.thread, mail: all })
      } else if ([429, 503, 504].includes(status) && tries < 6) {
        again.push({ ...wish, tries })
        long = Math.max(long, until(seconds(Object.entries(headers).find(([name]) => name.toLowerCase() === 'retry-after')?.[1]), wish.tries))
      } else if (status === 401 && !renewed) { again.push({ ...wish, tries }); old = true }
      else if (status === 401 || status === 403) refused(status, body)
      // For some messages Microsoft cannot say what is new in them ("ErrorItemPropertyRequestFailed"), and then the whole thread fails. The text itself is there.
      else if (status !== 404 && !wish.plain) { read.set(wish.thread, []); again.push({ thread: wish.thread, plain: true, tries: 0 }) }
      else if (status === 404) whole.push({ id: wish.thread, mail: [] })
      else lost.push(wish.thread)
    })
    if (whole.length) got(whole)
    // Once for a reading: each time is a sign-in.
    if (old) { renewed = true; await renew(to) }
    if (long) {
      waited += long
      if (waited > PATIENCE) throw new MicrosoftError('busy')
      await wait(to, long)
    }
    queue = [...again, ...queue]
  }
  return lost
}
