import { expect, test } from '@playwright/test'
import type { registerMailIpc } from '../../electron/ipc/mail'
import type * as tokens from '../../electron/microsoft/token'
import type { MailAnswer, MailMark, MailState, MailStep } from '../../src/mail/contract'
import { KEY, inventedAi } from '../ai/invented-ai.mjs'
import { PEOPLE, TOKEN, inventedGraph } from '../mail/invented-graph.mjs'
import { ORIGIN, mainProcess, page, type World } from './main-process'

// The mail from the press of the button to the list: an invented mailbox, invented engines, and the calls that the page makes.
let graph: Awaited<ReturnType<typeof inventedGraph>>, ai: Awaited<ReturnType<typeof inventedAi>>
test.beforeEach(async () => { [graph, ai] = await Promise.all([inventedGraph({ empty: true }), inventedAi()]) })
test.afterEach(() => { graph.close(); ai.close() })

const DAY = 24 * 3_600_000, { me, omer, noa, yael, rami, team } = PEOPLE
/** What stands in the store is the text turned around, so that nobody can read it by accident. */
const turned = (bytes: Uint8Array) => Buffer.from(bytes.map(byte => byte ^ 1)), SEALS = { encryptStringAsync: async (text: string) => turned(Buffer.from(text)), decryptStringAsync: async (sealed: Buffer) => ({ result: turned(sealed).toString(), shouldReEncrypt: false }) }
/** The system does not protect anything, or the person does not let the app have the key. */
const NO = async () => { throw new Error('Error while decrypting the ciphertext provided to safeStorage.') }, NOTHING = { account: '', read: '', from: '', threads: 0, left: 0, tasks: [] }
const kept = (stores: World['stores']): string => stores.mail?.sealed ? turned(Buffer.from(String(stores.mail.sealed), 'base64')).toString() : ''
type Sign = Parameters<typeof registerMailIpc>[1]

/** The app as its page sees it. The same `stores` are a new start of the same computer. It runs beside an invented HRS and not as in a test with a window, where nothing is kept. */
async function app({ stores = {}, sign, engine = 'claude', electron = {}, ...more }: Partial<World> & { sign?: Sign; engine?: string } = {}, also: string[] = []) {
  const opened: string[] = [], main = mainProcess(['ipc/ai', 'ipc/mail', 'mail/empty', 'mail/kept', 'microsoft/token', ...also], {
    stores, fetch, env: { HRS_WEB_ORIGIN: 'http://127.0.0.1:9', HRS_AI_ORIGIN: ai.origin, HRS_GRAPH_ORIGIN: graph.origin },
    electron: { app: { isPackaged: false, getPath: () => '/nonexistent-invented', on() {} }, safeStorage: SEALS, shell: { openExternal: async (address: string) => { opened.push(address) } }, ...electron }, ...more
  })
  main.exports.registerAiIpc(() => main.sender, null); main.exports.registerMailIpc(() => main.sender, sign)
  if (engine === 'local') await main.invoke('ai:use', engine); else if (engine) await main.invoke('ai:connect', engine, KEY)
  main.news.length = 0; ai.heard.length = 0
  const state = (): Promise<MailState> => main.invoke('mail:state')
  return {
    ...main, stores, opened, state, read: async (how?: object): Promise<MailAnswer> => { const answer = await main.invoke('mail:read', how); await main.exports.saved(); return answer }, stop: () => main.invoke('mail:stop'), mark: (id: string, mark: MailMark) => main.invoke('mail:mark', id, mark),
    steps: () => main.news.filter(([name]) => name === 'mail:step').map(([, step]) => step as MailStep), todos: async () => (await state()).tasks.map(({ todo, state, mark }) => [todo, ...(state === 'open' ? [] : [state]), ...(mark ? [mark] : [])].join(', ')),
    id: async (todo: string) => (await state()).tasks.find(one => one.todo === todo)!.id
  }
}
/** The requests with mails that an engine got, as the threads of each. */
const asked = () => ai.heard.map(({ body }) => JSON.stringify(body ?? '')).filter(text => /<thread n=/.test(text)).map(text => [...text.matchAll(/<thread n=\\"\d+\\" subject=\\"(.*?)\\">/g)].map(([, subject]) => subject))
/** So many mails, each a question of its own, the newest first. */
const many = (n: number, more = '') => Array.from({ length: n }, (_, i) => graph.write(`Question ${i + 1}`, [{ from: omer, ago: 1 + i / 10, says: `Dana, please send me number ${i + 1}.${more}` }]))
/** A mail of about 3000 letters. */
const LONG = ' The numbers of the report changed since the last load, and we look at them together before Sunday.'.repeat(30)
/** A key with a small plan, between the app and the invented engine. no: the error for a request with mails, by its letters and by how many are on their way together with it, and 0 for one that is taken. A minute has 1000 ms. seconds: what it says how long to wait. */
function small(no: (letters: number, now: number) => number, seconds = 0) {
  const said: number[] = []
  let now = 0
  return { said, engine: 'groq', fetch: (async (address, init) => {
    if (!String(address).startsWith(ai.origin) || !String(init?.body).includes('<thread n=')) return fetch(address, init)
    const status = no(String(init?.body).length, now += 1)
    said.push(status || 200)
    try { return status ? new Response(JSON.stringify({ error: { message: 'Invented.', type: 'tokens', code: 'rate_limit_exceeded' } }), { status, headers: { 'retry-after': String(seconds) } }) : await fetch(address, init) } finally { now -= 1 }
  }) as typeof fetch }
}
const number = (subject: string) => [{ quote: 'please send me', todo: 'Send Omer ' + subject, kind: 'do' }]
/** The time goes on: all that is known and all that is in the mailbox is so many days older. */
function passes(days: number, stores: World['stores']) {
  const older = (at: string) => { const then = new Date(Date.parse(at) - days * DAY).toISOString(); return at.includes('.') ? then : then.replace(/\.\d+Z/, 'Z') }
  for (const one of graph.box) one.at = older(one.at)
  stores.mail.sealed = turned(Buffer.from(kept(stores).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, older))).toString('base64')
}

/** HRS greets the one who is signed in, and sends everybody else to its sign-in. Every other address outside this computer is an error. */
const hrs = (here: { user: string; session?: number }): Partial<World> => ({
  fetch: (async (url: string | URL, init?: RequestInit) => {
    const to = String(url)
    if (to.startsWith('http://127.0.0.1:')) return fetch(to, init)
    if (to === ORIGIN + '/admin/') return here.user ? page(200, `<div id="user-tools">Welcome, <strong>${here.user}</strong></div>`) : page(302)
    if (to.startsWith(ORIGIN)) return page(404)
    throw new Error('Unexpected request')
  }) as typeof fetch,
  electron: { app: { isPackaged: false, getPath: () => '/nonexistent-invented', on() {} }, safeStorage: SEALS, session: { fromPartition: () => ({ cookies: { get: async () => [{ name: 'sessionid', value: 'x' + (here.session ?? '') }], remove: async () => {} } }) } }
})

test('one press reads the mailbox and gives clear tasks', async () => {
  graph.close(); graph = await inventedGraph()
  ai.mails({
    'שאלה על הדוח החודשי': [{ quote: 'מתי הדוח החודשי יתעדכן', todo: 'לענות ליעל כהן מתי הדוח החודשי יתעדכן בנתוני נובמבר', kind: 'reply' }], 'Offer for phase two': [{ message: 2, quote: 'The offer comes later this week', todo: 'Send Omer Cohen the offer for 40 hours', kind: 'promise' }],
    'Invoice 1042': [{ quote: 'Please confirm the hours on invoice 1042', todo: 'Confirm the hours on invoice 1042 to Rami Sela' }], 'Migration plan': [{ message: 4, quote: 'Can you send them by Sunday?', todo: 'Send Omer Cohen the sizes of the old tables', kind: 'do' }],
    'Loading times': [{ quote: 'can you answer his second question', todo: 'Tell Rami Sela why the sales model loads for two hours' }]
  })
  const it = await app(), answer = await it.read()
  expect(answer).toEqual({ state: await it.state() })
  const { tasks, ...rest } = await it.state()
  expect(rest).toEqual({ account: 'dana.levi@acme.example.com', engine: 'claude', read: expect.stringMatching(/^\d{4}-\d\d-\d\dT.*Z$/), from: new Date(graph.now - 14 * DAY).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }), threads: 11, left: 0 })
  // What was asked last stands first.
  expect(tasks.map(({ todo }) => todo)).toEqual(['Send Omer Cohen the sizes of the old tables', 'Tell Rami Sela why the sales model loads for two hours', 'לענות ליעל כהן מתי הדוח החודשי יתעדכן בנתוני נובמבר', 'Send Omer Cohen the offer for 40 hours', 'Confirm the hours on invoice 1042 to Rami Sela'])
  const [plan, loading, report, offer, invoice] = tasks
  expect(report).toEqual({
    id: expect.any(String), todo: 'לענות ליעל כהן מתי הדוח החודשי יתעדכן בנתוני נובמבר', quote: 'מתי הדוח החודשי יתעדכן', subject: 'שאלה על הדוח החודשי', who: 'יעל כהן', people: [], domains: ['contoso.example.com'], asked: expect.any(String), due: '', kind: 'reply', state: 'open', answered: '',
    moves: [{ at: report.asked, who: 'יעל כהן', mine: false }], mark: ''
  })
  // Whether she answered is counted: passed on to a colleague is no answer, and after her own promise she wrote no more.
  expect([plan, loading, offer, invoice].map(({ answered, moves }) => [answered, moves.map(({ mine }) => mine ? 'me' : 'other').join(' ')])).toEqual([['', 'other me other other'], ['', 'other'], ['', 'other me'], ['', 'other me']])
  // The engine got what a human being wrote to her, and nothing that was left out.
  const sent = asked().flat()
  expect(sent.length).toBe(10)
  for (const gone of ['Data weekly 51', 'Your ticket 7781 was updated', 'Steering meeting', 'Kitchen rules', 'Offer for Globex']) expect(sent).not.toContain(gone)
  // First the sign-in, then the mail, then the tasks, and every number goes up to its end.
  const steps = it.steps(), at = steps.map(one => one.at), of = (name: MailStep['at']) => steps.filter(one => one.at === name).map(({ done, of }) => [done, of])
  expect(at.filter((one, i) => one !== at[i - 1])).toEqual(['sign-in', 'mail', 'engine'])
  expect([of('mail')[0], of('mail').at(-1), of('engine')[0], of('engine').at(-1)]).toEqual([[0, 0], [11, 11], [0, 10], [10, 10]])
  for (const name of ['mail', 'engine'] as const) expect(of(name).every(([done], i, all) => !i || done >= all[i - 1][0])).toBe(true)
})

test('the next reading asks only for what is new, and the engine hears what is on the list already', async () => {
  many(3); graph.write('Offer', [{ from: omer, ago: 48, says: 'Please send us the offer. When can you start?' }])
  ai.mails((subject: string) => subject === 'Offer' ? [{ quote: 'Please send us the offer', todo: 'Send Omer the offer', kind: 'do' }, { quote: 'When can you start?', todo: 'Tell Omer the first day' }] : number(subject))
  const it = await app()
  await it.read()
  const before = await it.state(), offer = await it.id('Send Omer the offer')
  // Nothing new: only the lists are looked at, and no engine is asked.
  graph.heard.length = 0; ai.heard.length = 0
  expect(await it.read()).toEqual({ state: { ...before, read: expect.any(String) } })
  expect([graph.heard.length, asked()]).toEqual([8, []])
  expect(it.steps().at(-1)).toEqual({ at: 'mail', done: 0, of: 0 })
  // She answered one of the two questions. Only this thread is read again.
  graph.write('Offer', [{ from: me, to: [omer], ago: 0, says: 'We can start on Monday.' }], 'thread Offer')
  graph.heard.length = 0
  let noted = ''
  ai.mails((_subject: string, text: string) => { noted = /<noted>([\s\S]*)<\/noted>/.exec(text)?.[1].trim() ?? ''; return [{ noted: 2, quote: 'When can you start?', todo: 'Tell Omer the first day', state: 'done' }] })
  await it.read()
  expect([graph.heard.length, asked()]).toEqual([9, [['Offer']]])
  expect(noted).toBe('1. message 1, open: Send Omer the offer\n2. message 1, open: Tell Omer the first day')
  expect(await it.todos()).toEqual(['Send Omer Question 1', 'Send Omer Question 2', 'Send Omer Question 3', 'Send Omer the offer', 'Tell Omer the first day, done'])
  expect((await it.state()).tasks.find(({ id }) => id === offer)).toMatchObject({ moves: [{ mine: false }, { mine: true }], answered: expect.stringMatching(/Z$/) })
})

test('a mail that comes into the inbox later is read as well, whatever its time', async () => {
  // Microsoft took both for junk, and she finds them there days later. One of them belongs to a thread that was read already.
  graph.write('Offer', [{ from: omer, ago: 72, folder: 'junkemail', says: 'Dana, please send us the offer.' }]); graph.write('Report', [{ from: yael, ago: 50, folder: 'junkemail', says: 'Dana, is the report ready?' }, { from: yael, ago: 2, plain: true, says: 'Hello again, Dana.' }])
  ai.mails((subject: string, text: string) => subject === 'Offer' ? [{ quote: 'please send us the offer', todo: 'Send Omer the offer', kind: 'do' }] : /is the report ready/.test(text) ? [{ quote: 'is the report ready', todo: 'Tell Yael when the report is ready' }] : [])
  const it = await app(), next = async () => { ai.heard.length = 0; await it.read(); return [asked(), await it.todos()] }
  expect(await next()).toEqual([[['Report']], []])
  for (const one of graph.box) one.folder = 'folder-inbox'
  expect(await next()).toEqual([[['Report', 'Offer']], ['Tell Yael when the report is ready', 'Send Omer the offer']])
  expect((await next())[0]).toEqual([])
})

test('who answered is right wherever the mail lies, and a request is found in every folder', async () => {
  graph.write('Start date', [{ from: me, to: [omer], ago: 60, says: 'Omer, on which day can we start?' }]); graph.write('Size', [{ from: me, to: [rami], ago: 55, says: 'Rami, how large is the table?' }])
  graph.write('Numbers', [{ from: yael, ago: 50, says: 'Dana, what is the number of open orders?' }])
  const TODO: Record<string, string> = { 'Start date': 'Get the start date from Omer', Size: 'Get the size from Rami', Numbers: 'Tell Yael the number' }
  ai.mails((subject: string, text: string) => { const said = text.match(/<message n=/g)!.length > 1; return subject in TODO ? [{ noted: said ? 1 : 0, quote: /(on which day|how large is|what is the number)/.exec(text)![0], todo: TODO[subject], kind: subject === 'Numbers' ? 'reply' : 'do', state: said ? 'done' : subject === 'Numbers' ? 'open' : 'waiting' }] : [{ quote: 'please send', todo: 'Send ' + subject, kind: 'do' }] })
  const it = await app()
  await it.read()
  expect(await it.todos()).toEqual(['Tell Yael the number', 'Get the size from Rami, waiting', 'Get the start date from Omer, waiting'])
  // One answer was archived and one deleted after she read it. Her own lies in the folder of the project, and a rule moves what one customer writes.
  graph.write('Start date', [{ from: omer, ago: 5, folder: 'archive', says: 'On Sunday.' }], 'thread Start date'); graph.write('Size', [{ from: rami, ago: 5, folder: 'deleteditems', says: '40 GB.' }], 'thread Size')
  graph.write('Numbers', [{ from: me, to: [yael], ago: 4, folder: 'project', says: '1240.' }], 'thread Numbers'); graph.write('Plan', [{ from: rami, ago: 3, folder: 'globex', says: 'Dana, please send me the plan.' }])
  await it.read()
  expect(await it.todos()).toEqual(['Send Plan', 'Tell Yael the number, done', 'Get the size from Rami, done', 'Get the start date from Omer, done'])
  expect((await it.state()).tasks.find(({ todo }) => todo === 'Tell Yael the number')!.answered).toMatch(/Z$/)
})

test('junk, drafts and what was deleted give no new tasks', async () => {
  const send = (what: string) => ({ from: omer, says: `Dana, please send me ${what}.` })
  graph.under = { 'folder-deleted': ['folder-old'] }; graph.junk = true
  graph.write('Deleted', [{ ...send('one'), ago: 9, folder: 'deleteditems' }]); graph.write('Deleted folder', [{ ...send('two'), ago: 8, folder: 'old' }]); graph.write('Junk', [{ ...send('three'), ago: 7, folder: 'junkemail' }]); graph.write('Draft', [{ from: me, to: [omer], ago: 6, draft: true, folder: 'drafts', says: 'I will send you four.' }]); graph.write('Chat', [{ ...send('five'), ago: 6, folder: 'conversationhistory' }])
  // In these two something is in the inbox. It asks once more for what was deleted, or it came before that.
  graph.write('Reminder', [{ ...send('six'), ago: 5, folder: 'deleteditems' }, { from: omer, ago: 4, says: 'Dana, any news?' }]); graph.write('Thanks', [{ from: omer, ago: 5, says: 'Dana, the report is good.' }, { ...send('seven'), ago: 4, folder: 'deleteditems' }])
  ai.mails((subject: string, text: string) => /please send me/.test(text) ? [{ message: subject === 'Thanks' ? 2 : 1, quote: 'please send me', todo: 'Send Omer ' + subject, kind: 'do' }] : [])
  const it = await app()
  await it.read()
  expect([asked(), await it.todos()]).toEqual([[['Reminder', 'Thanks']], ['Send Omer Reminder']])
  // Out of the junk it counts, also in a thread that was read with it.
  graph.box.find(({ thread }) => thread === 'thread Junk')!.folder = 'folder-inbox'; graph.box.filter(({ thread }) => thread === 'thread Thanks')[1].folder = 'folder-inbox'
  await it.read()
  expect((await it.todos()).sort()).toEqual(['Send Omer Junk', 'Send Omer Reminder', 'Send Omer Thanks'])
})

test('a tick stays when all of it is read again and the engine finds other words', async () => {
  graph.write('Offer', [{ from: omer, ago: 48, says: 'Please send us the offer. When can you start?' }]); graph.write('Report', [{ from: yael, ago: 24, says: 'Dana, is the report ready?' }])
  ai.mails({ Offer: [{ quote: 'Please send us the offer', todo: 'Send Omer the offer', kind: 'do' }, { quote: 'When can you start?', todo: 'Tell Omer the first day' }], Report: [{ quote: 'is the report ready', todo: 'Tell Yael when the report is ready' }] })
  const it = await app()
  await it.read()
  await it.mark(await it.id('Send Omer the offer'), 'done'); await it.mark(await it.id('Tell Yael when the report is ready'), 'hidden')
  let noted = ''
  ai.mails((subject: string, text: string) => { noted += /<noted>[\s\S]*<\/noted>/.exec(text)?.[0] ?? ''; return subject === 'Offer' ? [{ quote: 'send us the offer', todo: 'Get the offer to him', kind: 'do' }, { quote: 'When can you start?', todo: 'Name a day' }] : [] })
  graph.heard.length = 0
  await it.read({ again: true })
  // All of the two weeks were asked for once more, and the engine heard only of the two that she decided about.
  expect(graph.heard.length).toBe(10)
  expect(noted.match(/ticked off by me|put away by me|open:/g)).toEqual(['put away by me', 'ticked off by me'])
  expect(await it.todos()).toEqual(['Tell Yael when the report is ready, hidden', 'Get the offer to him, done', 'Name a day'])
  // The mark can be taken back.
  await it.mark(await it.id('Get the offer to him'), '')
  expect((await it.state()).tasks.find(({ todo }) => todo === 'Get the offer to him')!.mark).toBe('')
  // Asked for once more after it was ticked off, it is on the list again.
  await it.mark(await it.id('Get the offer to him'), 'done')
  graph.write('Offer', [{ from: omer, at: new Date(Date.now() + 1000).toISOString(), says: 'I cannot open the file. Please send us the offer again.' }], 'thread Offer')
  ai.mails({ Offer: [{ message: 2, quote: 'Please send us the offer again', todo: 'Send Omer the offer again', kind: 'do' }] })
  await it.read()
  expect(await it.todos()).toEqual(['Send Omer the offer again', 'Tell Yael when the report is ready, hidden', 'Get the offer to him, done', 'Name a day'])
})

test('it can be stopped at any time, and the next reading goes on from there', async () => {
  many(25); ai.mails(number)
  const it = await app()
  // While the mail is read.
  graph.delay = 100
  const first = it.read()
  await expect.poll(() => it.steps().some(({ at, done }) => at === 'mail' && done > 0), { intervals: [10] }).toBe(true)
  await it.stop()
  expect(await first).toEqual({ stopped: true })
  // The page knows how many threads are missing. The engine begins while the mail is still read, so the first part can be there already.
  const early = await it.state()
  expect([Boolean(early.read), early.threads + early.left, early.tasks.length]).toEqual([true, 25, early.threads])
  expect(early.left).toBeGreaterThanOrEqual(15)
  graph.delay = 0
  // While the engine reads: one part is there, the others hang.
  ai.meet('ok', 'hang', 'hang')
  const second = it.read()
  await expect.poll(async () => (await it.state()).tasks.length).toBeGreaterThan(early.threads)
  await it.stop()
  expect(await second).toEqual({ stopped: true })
  const { threads, left, tasks } = await it.state()
  expect([threads + left, tasks.length]).toEqual([25, threads])
  expect(left).toBeGreaterThan(0)
  // After the end nothing is said any more.
  const said = it.news.length
  await new Promise(go => setTimeout(go, 50))
  expect(it.news.length).toBe(said)
  ai.next.length = 0; ai.heard.length = 0
  expect(await it.read()).toMatchObject({ state: { threads: 25, left: 0 } })
  expect(asked().flat().length).toBe(left)
  expect((await it.state()).tasks.length).toBe(25)
  // Nothing to stop is no problem.
  await it.stop()
})

test('the engine begins before all of the mail is there, and reads three parts at a time', async ({}, info) => {
  const quick = Number(process.env.MAIL_DELAY ?? 30), slow = Number(process.env.AI_DELAY ?? 300), round = quick / 1000, seconds: Record<string, number> = {}
  graph.close(); graph = await inventedGraph({ empty: true, delay: quick })
  many(60); ai.mails(number)
  for (let i = 0; i < 540; i++) graph.write('Notice ' + i, [{ from: PEOPLE.help, ago: i * .6, says: 'Something has changed.' }])
  let now = 0, most = 0, before = 0
  const it = await app({ fetch: async (address, init) => {
    if (init?.method !== 'POST' || !String(address).startsWith(ai.origin)) return fetch(address, init)
    before ||= graph.asked; most = Math.max(most, now += 1)
    try { await new Promise(go => setTimeout(go, slow)); return await fetch(address, init) } finally { now -= 1 }
  } })
  const timed = async (what: string) => { const began = performance.now(); await it.read(); seconds[what] = (performance.now() - began) / 1000 }
  await timed('all of it')
  expect(await it.state()).toMatchObject({ threads: 60, left: 0, tasks: { length: 60 } })
  expect([asked().length, most, graph.asked]).toEqual([6, 3, 68])
  expect(before).toBeLessThan(40)
  // Six parts in two rounds, of which the first begins while the mail is still read.
  expect(seconds['all of it']).toBeLessThan(round * 17 + slow * 2 / 1000 + 1)
  await timed('nothing new')
  graph.write('Question 60', [{ from: omer, ago: 0, says: 'Dana, did you send me number 60?' }], 'thread Question 60')
  await timed('one thread')
  expect([asked().length, graph.asked]).toEqual([7, 68 + 8 + 9])
  info.annotations.push({ type: 'seconds', description: Object.entries(seconds).map(([what, time]) => `${what} ${time.toFixed(2)}`).join(', ') + ` with ${quick} ms for a request to Microsoft and ${slow} ms for one to the engine` })
})

test('a thread that was deleted in the meantime is not waited for', async () => {
  many(2); ai.mails(number); graph.meetInside(404)
  const it = await app()
  expect(await it.read()).toMatchObject({ state: { threads: 2, left: 0 } })
  expect(await it.todos()).toEqual(['Send Omer Question 2'])
})

test('a mail to a list goes to the engine when it names her, however far down, and otherwise not at all', async () => {
  const intro = 'Hi all,\nthank you for joining the steering meeting of this morning. We looked at the state of the migration, at the loading times of the sales model and at the budget of the next quarter. The customer is happy with the first phase and wants to begin the second one in January. These are the things that we agreed on:\n'
  graph.write('Summary for her', [{ from: noa, to: [team], ago: 4, says: intro + '- Omer: please open the access.\n- Dana: please send Omer the sizes by Thursday.' }])
  graph.write('Summary for others', [{ from: noa, to: [team], ago: 3, says: intro + '- Omer: please open the access.' }])
  ai.mails(() => [{ quote: 'please send Omer the sizes by Thursday', todo: 'Send Omer the sizes', kind: 'do' }])
  const it = await app()
  expect(await it.read()).toMatchObject({ state: { threads: 2, left: 0 } })
  expect([asked(), await it.todos()]).toEqual([[['Summary for her']], ['Send Omer the sizes']])
  // What comes after that is no more hers than the first one was.
  graph.write('Summary for others', [{ from: omer, to: [team], ago: 0, says: 'I will do it today.' }]); graph.write('Summary for her', [{ from: omer, to: [team], ago: 0, says: 'Thursday is fine.' }]); ai.heard.length = 0
  expect(await it.read()).toMatchObject({ state: { threads: 2, left: 0 } })
  expect(asked()).toEqual([['Summary for her']])
})

test('a second press belongs to the reading that runs, unless it wants more', async () => {
  many(2); ai.mails(number)
  let signed = 0
  const sign: Sign = async () => { signed += 1; return { token: TOKEN, account: 'dana.levi@acme.example.com', expires: 0, scopes: [] } }, it = await app({ sign })
  ai.meet('slow')
  const [one, two] = await Promise.all([it.read(), it.read({})])
  expect([signed, one]).toEqual([1, two])
  // To read all of it again is more. The one before ends.
  ai.meet('hang')
  graph.write('Question 3', [{ from: omer, ago: 0, says: 'Dana, please send me number 3.' }])
  const old = it.read()
  await expect.poll(() => asked().at(-1)).toEqual(['Question 3'])
  const anew = it.read({ again: true }), same = it.read()
  expect(await old).toEqual({ stopped: true })
  expect(await anew).toMatchObject({ state: { threads: 3, left: 0 } })
  expect([await same, signed]).toEqual([await anew, 3])
})

test('a token that the mailbox refuses is named when the next one is asked for, and only once', async () => {
  many(1); ai.mails(number)
  const signed: unknown[] = [], tokens = ['invented-newer-token', 'invented-old-token'], sign: Sign = async ({ ask, refused }) => { signed.push([ask, refused]); return { token: tokens.pop() ?? TOKEN, account: 'dana.levi@acme.example.com', expires: 0, scopes: ['Mail.Read'] } }
  const it = await app({ sign })
  // The new one is refused as well: it ends, and does not go on for ever.
  expect(await it.read({ ask: true })).toMatchObject({ microsoft: 'other' })
  expect(signed.splice(0)).toEqual([[true, undefined], [false, 'invented-old-token']])
  tokens.push('invented-old-token')
  expect(await it.read({ ask: true })).toMatchObject({ state: { threads: 1 } })
  expect(signed).toEqual([[true, undefined], [false, 'invented-old-token']])
})

test('a reading that nobody pressed for signs in quietly, also a second time, and a press takes its place', async () => {
  many(1); ai.mails(number)
  // The mailbox does not know the first token any more.
  const signed: unknown[] = [], tokens = ['invented-old-token'], sign: Sign = async ({ ask, quiet }) => { signed.push([ask, quiet]); return { token: tokens.pop() ?? TOKEN, account: 'dana.levi@acme.example.com', expires: 0, scopes: [] } }
  const it = await app({ sign }), next = (n: number) => graph.write(`Question ${n}`, [{ from: omer, ago: 0, says: `Dana, please send me number ${n}.` }])
  await it.read(); signed.length = 0; tokens.push('invented-old-token'); next(4)
  expect(await it.read({ quiet: true })).toMatchObject({ state: { threads: 2 } })
  expect(signed).toEqual([[false, true], [false, true]])
  ai.meet('hang'); next(2)
  const alone = it.read({ quiet: true }), same = it.read({ quiet: true })
  await expect.poll(() => asked().at(-1)).toEqual(['Question 2'])
  const pressed = it.read()
  expect([await alone, await same]).toEqual([{ stopped: true }, { stopped: true }])
  expect(await pressed).toMatchObject({ state: { threads: 3, left: 0 } })
  // The other way round there is nothing more to want.
  ai.meet('slow'); next(3)
  const [first, second] = await Promise.all([it.read(), it.read({ quiet: true })])
  expect(first).toMatchObject({ state: { threads: 4, left: 0 } })
  expect(second).toEqual(first)
  expect(signed.slice(2)).toEqual([[false, true], [false, false], [false, false]])
})

test('what begins by itself goes only to a service for which the person pressed', async () => {
  many(1); ai.mails(number)
  let signed = 0, lost = false
  const sign: Sign = async () => { signed += 1; if (lost) throw new it.exports.MicrosoftError('network'); return { token: TOKEN, account: 'dana.levi@acme.example.com', expires: 0, scopes: [] } }
  const it = await app({ sign }), hosts = () => ai.heard.filter(({ body }) => /<thread n=/.test(JSON.stringify(body ?? ''))).map(({ host }) => host), quiet = async (n: number) => { graph.write(`Question ${n}`, [{ from: omer, ago: 0, says: `Dana, please send me number ${n}.` }]); ai.heard.length = signed = 0; return it.read({ quiet: true }) }
  // Nobody pressed yet.
  expect([await quiet(2), signed]).toEqual([{ state: NOTHING }, 0])
  await it.invoke('ai:connect', 'openai', KEY); await it.invoke('ai:use', 'claude')
  await it.read()
  expect([await quiet(3), signed, hosts()]).toEqual([{ state: await it.state() }, 1, ['api.anthropic.com']])
  // Another one is in use, and the page learns from the answer who read it until now.
  await it.invoke('ai:use', 'openai')
  expect([await quiet(4), signed, hosts()]).toEqual([{ state: expect.objectContaining({ engine: 'claude', threads: 3 }) }, 0, []])
  // The press counts, also when Microsoft could not be reached then.
  lost = true
  expect(await it.read()).toEqual({ microsoft: 'network' })
  lost = false
  expect([await quiet(5), signed, hosts()]).toEqual([{ state: expect.objectContaining({ engine: 'openai', threads: 5 }) }, 1, ['api.openai.com']])
  // It was the press of this person and not of the next one.
  it.exports.emptyMail()
  expect([await quiet(6), signed]).toEqual([{ state: NOTHING }, 0])
})

test('a part that fails does not lose the others', async () => {
  many(35); ai.mails(number)
  const it = await app()
  // One of the first three requests meets the end of the credit. The two others are read to their end, and the fourth is not even sent.
  ai.meet('credit')
  expect(await it.read()).toMatchObject({ ai: 'credit', state: { threads: 20, left: 15 } })
  expect([asked().length, (await it.state()).tasks.length]).toEqual([3, 20])
  expect(await it.read()).toEqual({ state: await it.state() })
  expect(await it.state()).toMatchObject({ threads: 35, left: 0 })
})

test('a plan that is too small for ten long mails gets fewer at a time, and all of them are read', async () => {
  many(60, LONG); ai.mails(number)
  const plan = small(letters => letters > 22_000 ? 413 : 0), it = await app(plan)
  expect(await it.read()).toMatchObject({ state: { threads: 60, left: 0, tasks: { length: 60 } } })
  // The first three are too large. After that it knows the size, and goes on with one at a time.
  expect(plan.said.filter(status => status === 413).length).toBeLessThanOrEqual(4)
  expect(plan.said.length).toBeLessThanOrEqual(4 + 15)
  // The page can say why it takes so long.
  expect(it.steps().at(-1)).toEqual({ at: 'engine', done: 60, of: 60, slow: true })
})

/** A thread that is as long as threads get. */
const story = () => graph.write('Long story', Array.from({ length: 5 }, (_, i) => ({ from: omer, ago: .1 * (5 - i), says: `Dana, this is part ${i + 1}.${LONG}${LONG}` })))

test('one thread that is too large for the plan stays for the next time, and the others are read', async () => {
  many(24, LONG); story(); ai.mails(number)
  const plan = small(letters => letters > 22_000 ? 413 : 0), it = await app(plan)
  for (const requests of [12, 2]) {
    plan.said.length = 0
    expect(await it.read()).toMatchObject({ ai: 'limit', state: { threads: 24, left: 1, tasks: { length: 24 } } })
    expect(plan.said.length).toBeLessThanOrEqual(requests)
  }
})

test('a thread that needs nearly all of a minute gets one for itself', async () => {
  many(8, LONG); story(); ai.mails(number)
  // 30,000 letters a minute, and the thread needs 27,000 with the rules.
  let free = 30_000, at = performance.now()
  const plan = small(letters => {
    free = Math.min(30_000, free + (performance.now() - at) * 30); at = performance.now()
    return letters > 30_000 ? 413 : letters > free ? 429 : (free -= letters, 0)
  }), it = await app(plan)
  expect(await it.read()).toMatchObject({ state: { threads: 9, left: 0, tasks: { length: 9 } } })
})

test('a minute that is used up is waited for, with one request at a time', async () => {
  many(55); ai.mails(number)
  // Two requests a minute, and it does not say for how long it has to rest.
  let minute = 0, took = 0, most = 0
  const plan = small((_letters, now) => {
    if (performance.now() - minute > 1000) { minute = performance.now(); took = 0 }
    if (plan.said.length > 6) most = Math.max(most, now)
    return took < 2 ? (took += 1, 0) : 429
  }), it = await app(plan)
  expect(await it.read()).toMatchObject({ state: { threads: 55, left: 0, tasks: { length: 55 } } })
  expect([plan.said.filter(status => status === 200).length, most]).toEqual([6, 1])
  // It does not knock all the time.
  expect(plan.said.length).toBeLessThanOrEqual(6 + 30)
})

test('a minute that was used up before the reading began makes it neither incomplete nor slow for all of the rest', async () => {
  many(80); ai.mails(number)
  // Something else used the minute. Not even one thread is taken until it is over.
  let refused = 0
  const plan = small(() => refused < 9 ? (refused += 1, 429) : 0), it = await app(plan)
  expect(await it.read()).toMatchObject({ state: { threads: 80, left: 0, tasks: { length: 80 } } })
  expect(plan.said.filter(status => status === 200).length).toBeLessThanOrEqual(16)
})

test('a day that is used up ends the reading, what was read is there, and Cancel ends the waiting at once', async () => {
  many(35); ai.mails(number)
  let left = 2
  const plan = small(() => left-- > 0 ? 0 : 429), it = await app(plan)
  expect(await it.read()).toMatchObject({ ai: 'limit', state: { threads: 20, left: 15, tasks: { length: 20 } } })
  expect(plan.said.length).toBeLessThanOrEqual(2 + 20)
  // When it takes nothing at all, nobody waits for it.
  plan.said.length = 0
  const began = performance.now()
  expect(await it.read()).toMatchObject({ ai: 'limit', state: { threads: 20, left: 15 } })
  expect([plan.said.length <= 16, performance.now() - began < 1000]).toEqual([true, true])
  // It takes one more part, and then the person has waited long enough.
  left = 1; it.news.length = 0
  const third = it.read()
  await expect.poll(async () => (await it.state()).left, { intervals: [10] }).toBe(5)
  await expect.poll(() => plan.said.length, { intervals: [10] }).toBeGreaterThan(20)
  const pressed = performance.now()
  await it.stop()
  expect([await third, performance.now() - pressed < 100, (await it.state()).tasks.length]).toEqual([{ stopped: true }, true, 30])
  expect(it.steps().at(-1)).toMatchObject({ at: 'engine', slow: true })
})

test('Cancel ends the waiting also when the service said how long it takes', async () => {
  many(35); ai.mails(number)
  const plan = small(() => 429, 30), it = await app(plan), reading = it.read()
  await expect.poll(() => plan.said.length, { intervals: [10] }).toBe(3)
  const pressed = performance.now()
  await it.stop()
  expect([await reading, performance.now() - pressed < 100, plan.said.length]).toEqual([{ stopped: true }, true, 3])
})

test('a mail that the engine does not want to read is found out, and those beside it are read', async () => {
  many(25)
  // One in each of two parts.
  ai.mails((subject: string) => ['Question 4', 'Question 14'].includes(subject) ? 'refused' : number(subject))
  const it = await app(), all = Array.from({ length: 25 }, (_, i) => 'Send Omer Question ' + (i + 1))
  expect(await it.read()).toMatchObject({ ai: 'refused', state: { threads: 25, left: 0 } })
  expect(await it.todos()).toEqual(all.filter(todo => !/ 1?4$/.test(todo)))
  expect(asked().length).toBe(3 + 20)
  // It would say the same the next time, so it is asked again only when something new is in the thread.
  ai.heard.length = 0
  expect(await it.read()).toEqual({ state: await it.state() })
  expect(asked()).toEqual([])
  ai.mails(number); graph.write('Question 4', [{ from: omer, ago: 0, says: 'Dana, please send me number 4 again.' }], 'thread Question 4')
  await it.read()
  expect([asked(), (await it.todos()).includes('Send Omer Question 4')]).toEqual([[['Question 4']], true])
  // An answer that is no answer is the same.
  ai.meet('form', 'form')
  expect(await it.read({ again: true })).toEqual({ state: await it.state() })
  expect((await it.state()).tasks.length).toBe(25)
})

test('an engine that reads no mail at all is left alone soon, and nothing counts as read', async () => {
  many(60); ai.mails(() => 'refused')
  const it = await app()
  expect(await it.read()).toMatchObject({ ai: 'refused', state: { threads: 0, left: 60, tasks: [] } })
  expect(asked().length).toBeLessThanOrEqual(6 + 12)
  // The next engine gets all of them.
  ai.mails(number)
  await it.invoke('ai:connect', 'openai', KEY)
  expect(await it.read()).toMatchObject({ state: { threads: 60, left: 0 } })
})

test('a thread that the engine passes over is asked for once more, and then the list stays as it is', async () => {
  many(3)
  const missed = new Set(['Question 2'])
  ai.mails((subject: string) => missed.delete(subject) ? null : number(subject))
  const it = await app()
  expect(await it.read()).toMatchObject({ state: { threads: 3, left: 0 } })
  expect([asked(), (await it.state()).tasks.length]).toEqual([[['Question 1', 'Question 2', 'Question 3'], ['Question 2']], 3])
  ai.mails((subject: string) => subject === 'Question 2' ? null : []); ai.heard.length = 0
  await it.read({ again: true })
  expect([asked().length, await it.todos()]).toEqual([2, ['Send Omer Question 2']])
})

test('without an engine that can read mails nobody signs in', async () => {
  many(1)
  let signed = 0
  const sign: Sign = async () => { signed += 1; throw new Error('not asked') }
  for (const engine of ['', 'local']) {
    const it = await app({ engine, sign })
    expect(await it.read()).toEqual({ ai: 'key', state: NOTHING })
    expect([signed, it.steps(), graph.heard]).toEqual([0, [], []])
  }
  // Another engine while the mail is read: what was asked of the old one ends, and so does the reading.
  const it = await app()
  ai.meet('hang')
  const reading = it.read()
  await expect.poll(() => asked().length).toBe(1)
  await it.invoke('ai:use', null)
  expect(await reading).toEqual({ state: await it.state() })
  expect(await it.state()).toMatchObject({ threads: 0, left: 1 })
})

test('the mails go to the engine that was in use at the press and to no other one', async () => {
  many(12); ai.mails(number)
  const signIn = { asked: 0, go: () => {} }, sign: Sign = async () => { signIn.asked += 1; await new Promise<void>(go => { signIn.go = go }); return { token: TOKEN, account: 'dana.levi@acme.example.com', expires: 0, scopes: [] } }
  const it = await app({ sign }), hosts = () => ai.heard.filter(({ body }) => /<thread n=/.test(JSON.stringify(body ?? ''))).map(({ host }) => host)
  await it.invoke('ai:connect', 'openai', KEY); await it.invoke('ai:use', 'claude')
  ai.heard.length = 0; graph.delay = 60
  // She takes another one while Microsoft still waits for her, and once more while the mailbox is read.
  for (const until of ['sign-in', 'mail'] as const) {
    signIn.asked = 0; it.news.length = 0
    const reading = it.read()
    await expect.poll(() => signIn.asked).toBe(1)
    if (until === 'mail') { signIn.go(); await expect.poll(() => it.steps().some(({ at }) => at === 'mail')).toBe(true) }
    await it.invoke('ai:use', 'openai'); signIn.go()
    // Nobody stopped it, so the page may ask for the new one.
    expect(await reading, until).toEqual({ state: await it.state() })
    expect([hosts(), (await it.state()).tasks], until).toEqual([[], []])
    await it.invoke('ai:use', 'claude')
  }
  // The page can say who read it last, also after a new start, so that the next one is not taken without a word.
  const all = async () => { const reading = it.read(); await expect.poll(() => signIn.asked).toBeGreaterThan(0); signIn.go(); return reading }
  signIn.asked = 0; await all()
  expect([new Set(hosts()), (await it.state()).engine]).toEqual([new Set(['api.anthropic.com']), 'claude'])
  await it.invoke('ai:use', 'openai')
  expect([(await it.state()).engine, (await (await app({ stores: structuredClone(it.stores) })).state()).engine]).toEqual(['claude', 'claude'])
  graph.write('Question 13', [{ from: omer, ago: 0, says: 'Dana, please send me number 13.' }]); ai.heard.length = 0
  signIn.asked = 0; await all()
  expect([hosts(), (await it.state()).engine]).toEqual([['api.openai.com'], 'openai'])
  // A press for one of them does not belong to a reading for the other one.
  graph.write('Question 14', [{ from: omer, ago: 0, says: 'Dana, please send me number 14.' }]); ai.heard.length = signIn.asked = 0
  const one = it.read()
  await expect.poll(() => signIn.asked).toBe(1)
  await it.invoke('ai:use', 'claude')
  const { go } = signIn, two = it.read()
  go()
  await expect.poll(() => signIn.asked).toBe(2)
  signIn.go()
  expect([await one, await two]).toEqual([{ state: expect.objectContaining({ engine: 'openai' }) }, { state: expect.objectContaining({ engine: 'claude', threads: 14, left: 0 }) }])
  expect(hosts()).toEqual(['api.anthropic.com'])
})

test('what Microsoft meets has its word, and says nothing of a mail', async () => {
  many(2); ai.mails(number)
  let scopes: string[] = []
  const it = await app({ sign: async () => ({ token: TOKEN, account: 'dana.levi@acme.example.com', expires: 0, scopes }) })
  // Every request meets the same, whichever of them comes first.
  for (const [meets, expected] of [[403, { microsoft: 'permission' }], [400, { microsoft: 'other' }], ['page', { microsoft: 'network' }]] as const) {
    graph.meet(...Array(8).fill(meets))
    expect(await it.read()).toEqual(expected)
    graph.next.length = 0
  }
  // She gave the permission already, so asking her again would not help.
  scopes = ['Calendars.Read', 'Mail.Read']; graph.meet(...Array(8).fill(403))
  expect(await it.read({ ask: true })).toEqual({ microsoft: 'admin' })
  graph.next.length = 0
  graph.code = 'MailboxNotEnabledForRESTAPI'; graph.meet(...Array(4).fill(404))
  expect(await it.read()).toEqual({ microsoft: 'other', why: 'This account has no mailbox at Microsoft that can be read.' })
  expect(await it.state()).toMatchObject({ read: '', tasks: [] })
  // The sign-in has words of its own. What is no problem of Microsoft is not told to the page.
  let fails: unknown
  const other = await app({ sign: async () => { throw fails } }), { MicrosoftError } = other.exports as typeof tokens
  for (const [error, expected] of [[new MicrosoftError('password'), { microsoft: 'password' }], [new MicrosoftError('duo', 'Nobody answered.'), { microsoft: 'duo', why: 'Nobody answered.' }], [new MicrosoftError('stopped'), { stopped: true }], [new Error('Secret subject'), { microsoft: 'other' }]] as const) {
    fails = error
    expect(await other.read()).toEqual(expected)
  }
})

test('when Microsoft fails in the middle, what was read is not lost', async () => {
  many(45); ai.mails(number)
  const it = await app()
  graph.meetInside(...Array(40).fill(0), 403)
  expect(await it.read()).toEqual({ microsoft: 'admin' })
  expect(await it.state()).toMatchObject({ read: expect.stringMatching(/Z$/), threads: 40, left: 5 })
  graph.inside.length = 0; graph.heard.length = 0; ai.heard.length = 0
  expect(await it.read()).toMatchObject({ state: { threads: 45, left: 0 } })
  expect([graph.heard.length, asked().flat().length, (await it.state()).tasks.length]).toEqual([8 + 5, 5, 45])
})

test('a token that is no longer good is replaced, and the page knows that it signs in once more', async () => {
  many(1); ai.mails(number)
  const given = ['old', TOKEN], hows: object[] = [], sign: Sign = async ({ need, ask, signal }) => { hows.push({ need, ask, signal: signal instanceof AbortSignal }); return { token: given.shift()!, account: 'dana.levi@acme.example.com', expires: 0, scopes: [] } }
  const it = await app({ sign })
  expect(await it.read({ ask: true })).toMatchObject({ state: { threads: 1 } })
  // One Accept is enough: the window does not open a second time.
  expect(hows).toEqual([true, false].map(ask => ({ need: 'Mail.Read', ask, signal: true })))
  expect(it.steps().map(({ at }) => at).filter(at => at !== 'mail' && at !== 'engine')).toEqual(['permission', 'sign-in'])
})

test('what stays on the computer is sealed, and has no text of a mail', async () => {
  const text = 'Dana, please send us the offer.\nOur bank asks for the number 4711 of the contract, and nobody else may know it.'
  graph.write('Offer for Northwind', [{ from: omer, ago: 30, says: text }, { from: me, to: [omer], ago: 29, says: 'I look for the contract in the safe.' }]); graph.write('Lunch', [{ from: noa, ago: 5, says: 'Shall we eat the soup today?' }], 'thread 2')
  ai.mails({ 'Offer for Northwind': [{ quote: 'please send us the offer', todo: 'Send Omer Cohen the offer', kind: 'do' }] })
  const it = await app()
  await it.read(); await it.mark(await it.id('Send Omer Cohen the offer'), 'hidden')
  const all = JSON.stringify(it.stores), inside = kept(it.stores)
  for (const word of ['Offer for', 'Omer', 'please send', 'northwind', 'conversation', 'dana.levi@acme']) expect(all, word).not.toContain(word)
  expect(Object.keys(it.stores.mail)).toEqual(['sealed', 'of'])
  // Also behind the seal there is only what the list needs.
  expect(inside).toContain('please send us the offer')
  for (const word of ['4711', 'bank', 'safe', 'soup', 'Lunch', TOKEN]) expect(inside, word).not.toContain(word)
  // A new start has it all again.
  const next = await app({ stores: it.stores })
  expect(await next.state()).toEqual(await it.state())
  graph.heard.length = 0
  await next.read()
  expect(graph.heard.length).toBe(8)
  // Something that cannot be opened is the same as nothing.
  for (const sealed of ['AAAA', turned(Buffer.from('{"tasks":')).toString('base64')]) expect(await (await app({ stores: { mail: { sealed } } })).state()).toMatchObject({ read: '', tasks: [] })
})

test('where the system does not seal, nothing stays', async () => {
  many(1); ai.mails(number)
  const none = { safeStorage: { encryptStringAsync: NO, decryptStringAsync: NO } }, it = await app({ electron: none })
  await it.read()
  expect([(await it.state()).tasks.length, it.stores.mail]).toEqual([1, {}])
  expect(await (await app({ stores: it.stores, electron: none })).state()).toEqual(NOTHING)
})

test('without the key for the list nothing takes its place, and with the key every tick is there again', async () => {
  many(2); ai.mails(number)
  const it = await app(), { stores } = it
  await it.read(); await it.mark(await it.id('Send Omer Question 2'), 'done')
  // The person presses "Deny" when macOS asks. It does not ask again before the next start.
  const start = () => app({ stores, electron: { safeStorage: { encryptStringAsync: NO, decryptStringAsync: NO } } }), written = structuredClone(stores.mail), LOCKED = { ...NOTHING, locked: true }
  const denied = await start()
  graph.heard.length = 0
  expect(await denied.state()).toEqual(LOCKED)
  for (const how of [undefined, { quiet: true }, { ask: true }]) expect(await denied.read(how)).toEqual({ state: LOCKED })
  expect([graph.heard.length, asked().length, stores.mail]).toEqual([0, 0, written])
  // The person wants to read it all the same. That list is for this run, and the other one stays where it is.
  await denied.read({ again: true }); await denied.mark(await denied.id('Send Omer Question 1'), 'hidden')
  expect([await denied.todos(), (await denied.state()).locked, stores.mail]).toEqual([['Send Omer Question 1, hidden', 'Send Omer Question 2'], undefined, written])
  const next = await app({ stores })
  expect([await next.todos(), (await next.state()).locked]).toEqual([['Send Omer Question 1', 'Send Omer Question 2, done'], undefined])
  // For somebody else it goes away without its key.
  const other = await start()
  await other.state(); other.exports.emptyMail()
  expect([await other.state(), stores.mail]).toEqual([NOTHING, {}])
})

test('a list that no key opens any more is as if there were none', async () => {
  many(1); ai.mails(number)
  const it = await app(), { stores } = it
  await it.read()
  // Another computer, or a key that was deleted. What is sealed from now on can be opened.
  const { sealed } = stores.mail, next = await app({ stores, electron: { safeStorage: { ...SEALS, decryptStringAsync: async (one: Buffer) => one.toString('base64') === sealed ? NO() : SEALS.decryptStringAsync(one) } } })
  expect([await next.state(), stores.mail.sealed]).toEqual([NOTHING, sealed])
  await next.read()
  expect([await next.todos(), await (await app({ stores })).todos()]).toEqual(Array(2).fill(['Send Omer Question 1']))
})

test('a test with a window reads the mail and never asks the real Keychain', async () => {
  many(1); ai.mails(number)
  let asks = 0
  const count = async () => { asks += 1; throw new Error('not in a test') }, env = { HRS_E2E: '1', HRS_AI_ORIGIN: ai.origin, HRS_GRAPH_ORIGIN: graph.origin }
  const it = await app({ env, electron: { safeStorage: { encryptStringAsync: count, decryptStringAsync: count, isEncryptionAvailable: count } }, stores: { mail: { sealed: 'AAAA' } } })
  await it.read(); await it.mark(await it.id('Send Omer Question 1'), 'done')
  expect([await it.todos(), it.stores.mail, asks]).toEqual([['Send Omer Question 1, done'], { sealed: 'AAAA' }, 0])
})

test('while the system asks the person for the key, the rest of the app goes on', async () => {
  many(1); ai.mails(number)
  const before = await app()
  await before.read()
  /** macOS shows its question until somebody answers it. */
  const slow = () => { let answer = () => {}; const asks = { times: 0, answer: () => answer() }, answered = new Promise<void>(go => { answer = go }); return { asks, safeStorage: { ...SEALS, decryptStringAsync: async (sealed: Buffer) => { asks.times += 1; await answered; return SEALS.decryptStringAsync(sealed) } } } }
  const { asks, safeStorage } = slow(), it = await app({ stores: structuredClone(before.stores), electron: { safeStorage } })
  let told = 0
  const states = [it.state(), it.state()].map(one => one.then(got => { told += 1; return got }))
  expect([(await it.invoke('ai:state')).engine, told, asks.times]).toEqual(['claude', 0, 1])
  asks.answer()
  expect(await Promise.all(states)).toEqual(Array(2).fill(await before.state()))
  // Somebody else signs in before it is answered. Then the answer brings nothing back.
  const other = slow(), next = await app({ stores: structuredClone(before.stores), electron: { safeStorage: other.safeStorage } }), late = next.state()
  await expect.poll(() => other.asks.times).toBe(1)
  next.exports.emptyMail(); other.asks.answer()
  expect([await late, next.stores.mail]).toEqual([NOTHING, {}])
})

test('what is being sealed while somebody else signs in is not written any more', async () => {
  many(1); ai.mails(number)
  let go: (() => void) | undefined, hold = false
  const it = await app({ electron: { safeStorage: { ...SEALS, encryptStringAsync: async (text: string) => { if (hold) await new Promise<void>(done => { go = done }); return SEALS.encryptStringAsync(text) } } } })
  await it.read(); hold = true
  const marked = it.mark(await it.id('Send Omer Question 1'), 'done')
  await expect.poll(() => Boolean(go)).toBe(true)
  it.exports.emptyMail(); go!()
  await marked
  expect([await it.state(), it.stores.mail]).toEqual([NOTHING, {}])
})

test('a tick that cannot be written says so, and the next one is written', async () => {
  many(1); ai.mails(number)
  let full = false
  const it = await app({ stores: { mail: new Proxy({}, { set(to, key, value) { if (full) throw new Error('ENOSPC: no space left on device'); return Reflect.set(to, key, value) } }) } })
  await it.read(); full = true
  const id = await it.id('Send Omer Question 1')
  await expect(it.mark(id, 'done')).rejects.toThrow('ENOSPC')
  full = false
  await it.mark(id, 'hidden')
  expect(kept(it.stores)).toContain('"mark":"hidden"')
})

test('another account at Microsoft begins with an empty list', async () => {
  many(1); ai.mails(number)
  let account = 'dana.levi@acme.example.com', seals = true
  const it = await app({ sign: async () => ({ token: TOKEN, account, expires: 0, scopes: [] }), electron: { safeStorage: { ...SEALS, encryptStringAsync: (text: string) => seals ? SEALS.encryptStringAsync(text) : NO() } } })
  await it.read(); await it.mark(await it.id('Send Omer Question 1'), 'done')
  account = 'Dana.Levi@acme.example.com'
  await it.read()
  expect(await it.todos()).toEqual(['Send Omer Question 1, done'])
  account = 'noa.bar@acme.example.com'; graph.box.length = 0
  await it.read()
  expect(await it.state()).toMatchObject({ account, threads: 0, tasks: [] })
  expect(kept(it.stores)).not.toContain('Question')
  // The one before goes away also when the system does not seal the new one.
  many(1); await it.read()
  expect(kept(it.stores)).toContain('Question')
  account = 'dana.levi@acme.example.com'; seals = false
  await it.read()
  expect(it.stores.mail).toEqual({})
})

test('another person at HRS or at Microsoft finds nothing of the one before', async () => {
  many(1); ai.mails(number)
  const start = async (stores: World['stores'] = {}, user = 'dana.levi@acme.example.com') => { const it = await app({ stores, ...hrs({ user }) }, ['ipc/hrs', 'ipc/preferences']); it.exports.registerHrsIpc(async () => true); it.exports.registerPreferencesIpc(); await it.read(); expect((await it.state()).tasks.length).toBe(1); return it }
  // The same person saves the password, for the first time and again.
  const it = await start()
  await it.invoke('hrs:setCredentials', 'dana.levi@acme.example.com', 'invented'); await it.invoke('hrs:setCredentials', 'dana.levi', 'invented')
  expect((await it.state()).tasks.length).toBe(1)
  await it.invoke('app:setPreferences', { meetingsUsername: 'dana.levi@acme.example.com' })
  // Whoever HRS greeted is still told, as a mark: what the page remembers of a person goes by it.
  const none = { ...NOTHING, of: expect.stringMatching(/^[0-9a-f]{16}$/) }
  expect(await it.state()).toEqual(none)
  await it.read(); await it.invoke('app:setPreferences', { heatmapEnabled: false })
  expect((await it.state()).tasks.length).toBe(1)
  for (const leave of [() => it.invoke('hrs:clearCredentials'), () => it.invoke('hrs:setCredentials', 'noa.bar@acme.example.com', 'invented'), () => it.invoke('app:setPreferences', { meetingsUsername: 'noa.bar@acme.example.com' })]) {
    await it.read()
    expect(kept(it.stores)).toContain('Question 1')
    await leave()
    expect([await it.state(), it.stores.mail]).toEqual([none, {}])
  }
  // A reading that still runs ends, and brings nothing back.
  const before = asked().length
  ai.meet('hang')
  const reading = it.read()
  await expect.poll(() => asked().length).toBe(before + 1)
  await it.invoke('hrs:clearCredentials')
  expect(await reading).toEqual({ stopped: true })
  expect([await it.state(), it.stores.mail]).toEqual([none, {}])
})

test('whoever signs in at the window of HRS finds nothing of the one before, and the same person finds all of it', async () => {
  many(1); ai.mails(number)
  const dana = 'dana.levi@acme.example.com', noa = 'noa.bar@acme.example.com', BY_HAND = ['hrs:autoLogin', true], BY_ITSELF = ['hrs:autoLogin', false, true], ASKED_FOR = ['hrs:connectViaAdminLogin']
  // How HRS greets the one before and the one after, how the window opened, whether a password is saved, and whether the app was closed in between.
  for (const [before, after, [name, ...how], saved, anew] of [
    [dana, noa, BY_HAND, true, false], [dana, 'Noa', BY_HAND, true, true], ['דנה', 'נועה', BY_HAND, false, true], [dana, 'Noa', ASKED_FOR, false, false], ['Dana', 'Noa', BY_ITSELF, true, false],
    [dana, dana, BY_HAND, false, true], ['דנה', 'דנה', BY_HAND, true, true], ['dlevi', 'dlevi', ASKED_FOR, false, false], ['דנה', 'דנה', BY_ITSELF, true, true]
  ] as Array<[string, string, [string, ...boolean[]], boolean, boolean]>) {
    const here = { user: before, session: 1 }, what = [before, after, name, saved, anew].join(', ')
    const start = async (stores: World['stores']) => { const it = await app({ stores, ...hrs(here) }, ['ipc/hrs']); it.exports.registerHrsIpc(async () => { here.user = after; here.session += 1; return true }); return it }
    let it = await start({})
    if (saved) await it.invoke('hrs:setCredentials', dana, 'invented')
    // The page asks who is signed in as soon as it is there.
    await it.invoke('hrs:getSessionUser', await it.invoke('hrs:getSessionKey'))
    await it.read()
    // HRS has ended the sign-in by the next day.
    if (anew) { here.user = ''; const { secrets } = it; it = await start(it.stores); for (const [key, value] of secrets) it.secrets.set(key, value) }
    await it.invoke(name, ...how)
    expect([(await it.state()).tasks.length, Object.keys(it.stores.mail).includes('sealed')], what).toEqual(before === after ? [1, true] : [0, false])
    // Who it is stands there as a mark that says no name.
    expect(it.stores.mail, what).toEqual(before === after ? { sealed: expect.any(String), of: expect.stringMatching(/^[0-9a-f]{16}$/) } : {})
    // The same user is saved with a new password, and HRS may still call them something else.
    if (saved && before === after) { await it.invoke('hrs:setCredentials', dana, 'invented anew'); expect((await it.state()).tasks.length, what).toBe(1) }
  }
  // HRS does not say at once who it is. As soon as it does, the mail of the one before is gone.
  const here = { user: dana, session: 1 }, it = await app(hrs(here), ['ipc/hrs']), who = async () => it.invoke('hrs:getSessionUser', await it.invoke('hrs:getSessionKey'))
  it.exports.registerHrsIpc(async () => { here.user = ''; here.session += 1; return true })
  await who(); await it.read()
  const { of } = await it.state()
  expect([await it.invoke('hrs:autoLogin', true), (await it.state()).tasks.length]).toEqual(['other', 1])
  here.user = 'Noa'; here.session += 1
  await who()
  const { of: next, ...rest } = await it.state()
  expect([rest, it.stores.mail, next === of]).toEqual([NOTHING, {}, false])
  here.user = dana; here.session += 1
  await who()
  expect((await it.state()).of).toBe(of)
})

test('the list grows old: what is open stays, what was ticked off goes after thirty days', async () => {
  for (const [subject, from] of [['Open', omer], ['Ticked', yael], ['Settled', rami], ['Waiting', noa]] as const) graph.write(subject, [{ from, ago: 24, says: `Dana, please look at this: ${subject}.` }])
  ai.mails((subject: string) => [{ quote: 'please look at this', todo: 'Look at ' + subject, kind: 'do', ...(subject === 'Waiting' ? { state: 'waiting' } : {}) }])
  const it = await app()
  await it.read(); await it.mark(await it.id('Look at Ticked'), 'done')
  graph.write('Settled', [{ from: rami, ago: 0, says: 'It is done, thank you.' }], 'thread Settled')
  ai.mails({ Settled: [{ noted: 1, quote: 'please look at this', todo: 'Look at Settled', kind: 'do', state: 'done' }] })
  await it.read()
  expect((await it.todos()).sort()).toEqual(['Look at Open', 'Look at Settled, done', 'Look at Ticked, done', 'Look at Waiting, waiting'])
  // Three weeks later. What the thread settled is gone, and the threads are not counted any more.
  passes(21, it.stores)
  const later = await app({ stores: it.stores })
  await later.read()
  expect((await later.todos()).sort()).toEqual(['Look at Open', 'Look at Ticked, done', 'Look at Waiting, waiting'])
  expect(await later.state()).toMatchObject({ threads: 0, left: 0 })
  // A new message in such an old thread is read with what is known of it.
  graph.write('Open', [{ from: omer, ago: 0, says: 'Any news?' }], 'thread Open')
  let noted = ''
  ai.mails((_subject: string, text: string) => { noted = text; return [{ noted: 1, quote: 'please look at this', todo: 'Look at Open', kind: 'do' }] })
  await later.read()
  expect(noted).toContain('1. message 1, open: Look at Open')
  passes(10, it.stores)
  const last = await app({ stores: it.stores })
  // It is no longer shown at once, and forgotten after a year.
  expect((await last.todos()).sort()).toEqual(['Look at Open', 'Look at Waiting, waiting'])
  expect(kept(it.stores)).toContain('Look at Ticked')
  await last.read()
  expect(kept(it.stores)).toContain('Look at Ticked')
  passes(340, it.stores)
  const years = await app({ stores: it.stores })
  await years.read()
  expect(kept(it.stores)).not.toContain('Look at Ticked')
})

test('what was ticked off or put away does not come back when its thread goes on after months', async () => {
  graph.write('Offer', [{ from: omer, ago: 48, says: 'Dana, please send us the offer.' }, { from: omer, ago: 47, says: 'Dana, please book the room.' }])
  let noted = ''
  ai.mails((_subject: string, text: string) => { noted = /<noted>([\s\S]*)<\/noted>/.exec(text)?.[1].trim() ?? ''; return noted ? [] : [{ message: 1, quote: 'please send us the offer', todo: 'Send Omer the offer', kind: 'do' }, { message: 2, quote: 'please book the room', todo: 'Book the room', kind: 'do' }] })
  const it = await app()
  await it.read(); await it.mark(await it.id('Send Omer the offer'), 'done'); await it.mark(await it.id('Book the room'), 'hidden')
  passes(100, it.stores)
  const later = await app({ stores: it.stores })
  await later.read()
  graph.write('Offer', [{ from: omer, ago: 0, says: 'Dana, a happy new year to all of you.' }], 'thread Offer')
  await later.read()
  expect(await later.todos()).toEqual([])
  expect(noted.split('\n').length).toBe(2)
})

test('a task opens its mail in Outlook, and nothing else is opened', async () => {
  many(1); graph.write('Elsewhere', [{ from: yael, ago: 3, web: 'https://outlook.office365.com.evil.example.com/owa/?ItemID=1', says: 'Dana, please answer.' }])
  ai.mails((subject: string) => subject === 'Elsewhere' ? [{ quote: 'please answer', todo: 'Answer Yael' }] : number(subject))
  const it = await app()
  await it.read()
  await it.invoke('mail:open', await it.id('Send Omer Question 1'))
  expect(it.opened).toEqual([expect.stringMatching(/^https:\/\/outlook\.office365\.com\/owa\/\?ItemID=/)])
  await expect(it.invoke('mail:open', await it.id('Answer Yael'))).rejects.toThrow('no address in Outlook')
  for (const id of ['x', 'https://outlook.office365.com/']) await expect(it.invoke('mail:open', id)).rejects.toThrow('no address in Outlook')
  expect(it.opened.length).toBe(1)
  // The address is not shown to the page.
  expect(JSON.stringify(await it.state())).not.toContain('https://')
})

test('only the window of the app may ask, and only in the form of the contract', async () => {
  const it = await app(), wrong = async (work: Promise<unknown>) => work.then(() => 'taken', (error: Error) => error.message)
  for (const [name, ...args] of [['mark', '', 'done'], ['mark', 'x', 'done'], ['mark', 'x', 'gone'], ['mark', 7, ''], ['open', null], ['read', { again: true, folder: 'x' }], ['read', { quiet: true, folder: 'x' }], ['read', 'all']]) expect(await wrong(it.invoke('mail:' + name, ...args)), String(name)).not.toBe('taken')
  expect(graph.heard).toEqual([])
  const handlers = mainProcess(['ipc/mail'], { env: { HRS_E2E: '1' }, electron: { app: { isPackaged: false, on() {} }, shell: {} } })
  handlers.exports.registerMailIpc(() => ({ ...handlers.sender }))
  for (const name of ['state', 'read', 'stop', 'mark', 'open']) expect(await wrong(handlers.invoke('mail:' + name))).toBe('Tray only')
  // A test without an invented mailbox never asks the real Microsoft.
  const offline = mainProcess(['ipc/ai', 'ipc/mail'], { fetch, env: { HRS_E2E: '1', HRS_AI_ORIGIN: ai.origin }, electron: { app: { isPackaged: false, on() {} }, shell: {} } })
  offline.exports.registerAiIpc(() => offline.sender, null); offline.exports.registerMailIpc(() => offline.sender)
  await offline.invoke('ai:connect', 'claude', KEY)
  expect(await offline.invoke('mail:read')).toEqual({ microsoft: 'other' })
})
