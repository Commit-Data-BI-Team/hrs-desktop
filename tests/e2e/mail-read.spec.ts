import { expect, test } from '@playwright/test'
import type * as graphs from '../../electron/mail/graph'
import type { Access, Message } from '../../electron/mail/graph'
import { chosen, threadOf } from '../../electron/mail/threads'
import { PEOPLE, TOKEN, inventedGraph } from '../mail/invented-graph.mjs'
import { mainProcess } from './main-process'

// The mailbox is read from an invented Microsoft Graph: what is asked for, how fast, and what happens when it does not go well.
let graph: Awaited<ReturnType<typeof inventedGraph>>
test.beforeEach(async () => { graph = await inventedGraph() })
test.afterEach(() => { graph.close() })

const main = mainProcess(['mail/graph', 'microsoft/token'], { fetch }), { newest, conversations } = main.exports as typeof graphs
const DAY = 24 * 3_600_000, since = () => new Date(graph.now - 14 * DAY).toISOString()
const to = (more: Partial<Access> = {}): Access => ({ token: TOKEN, account: 'dana.levi@acme.example.com', renew: async () => { throw new Error('not asked') }, signal: new AbortController().signal, root: graph.origin, ...more })
const problem = async (work: Promise<unknown>) => { try { await work; return 'ok' } catch (error) { return (error as { problem?: string }).problem ?? String(error) } }
const whole = async (access: Access, ids: string[]) => { const all: Message[][] = [], lost = await conversations(access, ids, some => all.push(...some.map(({ mail }) => mail))); return { all, lost, of: (id: string) => all.find(([one]) => one.thread === id)! } }

test('the first look asks for who the person is, for a light list of all the mail and for the folders that do not count, side by side', async () => {
  graph.delay = 30
  const { me, mail } = await newest(to(), since())
  expect(me).toEqual({ name: 'Dana Levi', first: 'Dana', addresses: ['dana.levi@acme.example.com', 'danal@acme-labs.example.com', 'dana@acme-old.example.com'], sent: 'folder-sent', away: ['folder-deleted', 'folder-junk', 'folder-chats'] })
  expect([graph.heard.length, graph.most]).toEqual([8, 4])
  // No text is asked for, only what is needed to choose. The two weeks are the filter.
  expect(graph.heard.filter(path => /[,=](?:body|uniqueBody)(?:,|&|$)/.test(decodeURIComponent(path)))).toEqual([])
  expect(mail.every(({ text, whole }) => !text && !whole)).toBe(true)
  expect(mail.filter(({ at }) => at < since())).toEqual([])
  // What is still being written is no mail, and what is older comes with its thread.
  expect(mail.filter(({ thread }) => thread === 'thread Offer for Globex')).toEqual([])
  expect(mail.filter(({ thread }) => thread === 'thread Migration plan').length).toBe(1)
  expect(mail.find(({ thread, kind }) => thread === 'thread Steering meeting' && kind === 'invitation')).toMatchObject({ from: { name: 'Omer Cohen', address: 'omer.cohen@northwind.example.com' }, to: [{ name: 'Dana Levi' }] })
})

test('a folder that was deleted counts with all that is in it, however deep', async () => {
  graph.under = { 'folder-deleted': ['folder-old', 'folder-plans'], 'folder-plans': ['folder-older'], 'folder-junk': [] }
  expect((await newest(to(), since())).me.away.sort()).toEqual(['folder-chats', 'folder-deleted', 'folder-junk', 'folder-old', 'folder-older', 'folder-plans'])
  expect(graph.most).toBeLessThanOrEqual(4)
})

test('Microsoft gives as many at once as it likes, and every page is read once', async () => {
  const { mail: all } = await newest(to(), since())
  graph.page = 4
  const { mail } = await newest(to(), since())
  expect(mail.length).toBeGreaterThan(15)
  expect(mail.map(({ key }) => key).sort()).toEqual(all.map(({ key }) => key).sort())
  expect(graph.most).toBeLessThanOrEqual(4)
  // The next page goes only to the service that the token is for.
  const real = graph.origin
  graph.origin = 'http://127.0.0.1:9'
  expect(await problem(newest(to({ root: real }), since()))).toBe('other')
  graph.origin = real
})

test('a chosen thread comes whole, with the text of each message and what it quotes', async () => {
  const { mail, me } = await newest(to(), since()), ids = chosen(mail, me).map(({ id }) => id)
  graph.heard.length = 0
  const { all, lost, of } = await whole(to(), ids)
  expect([all.length, lost]).toEqual([ids.length, []])
  expect(graph.heard.length).toBe(ids.length)
  // Also what is older than two weeks or was put into another folder.
  const plan = of('thread Migration plan')
  expect(plan.length).toBe(4)
  expect(plan.find(({ at }) => at < since())).toBeTruthy()
  const answer = of('thread Offer for phase two').find(({ from }) => from.name === 'Dana Levi')!
  expect(answer.text).toBe('Hi Omer,\r\nWe can start on 4 January. The offer comes later this week.\r\nDana')
  expect(answer.whole).toContain('please send us an offer for 40 hours')
  expect(answer.web).toMatch(/^https:\/\/outlook\.office365\.com\//)
  // Twenty in one batch, and never two batches beside each other.
  for (let i = 0; i < 45; i++) graph.write('More ' + i, [{ from: PEOPLE.omer, ago: 5, says: 'Question ' + i }])
  graph.delay = 5; graph.most = 0; graph.page = 2
  const more = Array.from({ length: 45 }, (_, i) => 'thread More ' + i)
  expect((await whole(to(), [...more, 'thread Migration plan'])).all.map(one => one.length).sort()).toEqual([...Array(45).fill(1), 4])
  expect(graph.most).toBe(4)
})

test('a thread that Microsoft cannot take apart is asked for again with its whole texts', async () => {
  graph.box.filter(({ thread }) => thread === 'thread Offer for phase two')[1].hard = true
  for (const status of [500, 400]) {
    graph.hard = status; graph.heard.length = 0
    const { of } = await whole(to(), ['thread Offer for phase two', 'thread Invoice 1042']), offer = of('thread Offer for phase two')
    expect(offer.map(({ text }) => text)).toEqual(['', ''])
    expect(graph.heard.length).toBe(3)
    const [asks, answers] = threadOf(offer, { name: 'Dana Levi', first: 'Dana', addresses: ['dana.levi@acme.example.com'], sent: 'folder-sent', away: [] })!.letters
    expect([asks.text, answers.text]).toEqual(['Hi Dana,\nWhen can phase two start? And please send us an offer for 40 hours.\nOmer', 'Hi Omer,\nWe can start on 4 January. The offer comes later this week.\nDana'])
  }
})

test('a thread that is gone in the meantime comes with no messages, so that nobody waits for it', async () => {
  const told: Array<[string, number]> = []
  graph.meetInside(404)
  expect(await conversations(to(), ['thread Budget 2027', 'thread Invoice 1042', 'thread never written'], some => { told.push(...some.map(({ id, mail }): [string, number] => [id, mail.length])) })).toEqual([])
  expect(told.sort()).toEqual([['thread Budget 2027', 0], ['thread Invoice 1042', 2], ['thread never written', 0]])
})

test('texts in HTML are read, too', async () => {
  graph.html = true
  const { of } = await whole(to(), ['thread שאלה על הדוח החודשי'])
  expect(of('thread שאלה על הדוח החודשי')[0].text.replace(/\n+/g, '\n')).toBe('היי דנה,\nמתי הדוח החודשי יתעדכן בנתונים של נובמבר?\nאנחנו צריכים אותו עד יום חמישי.\nתודה, יעל')
})

test('of a very long mail only the beginning is read, and one that opens into too much does not end the reading', async () => {
  graph.write('Long', [{ from: PEOPLE.omer, ago: 3, says: 'Dana, hello. ' + 'word '.repeat(60_000) }])
  // 100 KB of rows that go down and across, so that they open into millions of cells.
  graph.write('Table', [{ from: PEOPLE.rami, ago: 2, html: '<html><body><p>Hello</p><table>' + '<tr><td colspan=100 rowspan=100>'.repeat(3000) + '</table></body></html>' }])
  graph.write('After', [{ from: PEOPLE.omer, ago: 1, says: 'Dana, one more question.' }])
  const { of, all } = await whole(to(), ['thread Long', 'thread Table', 'thread After'])
  expect([of('thread Long')[0].text.length, of('thread Long')[0].whole.length]).toEqual([100_000, 100_000])
  expect([all.length, of('thread Table')[0].text, of('thread After')[0].text]).toEqual([3, '', 'Dana, one more question.'])
})

test('it waits when Microsoft says so, and not for ever', async () => {
  graph.meet([429, 1])
  const began = Date.now()
  await newest(to(), since())
  expect(Date.now() - began).toBeGreaterThan(950)
  // Inside a batch only those that were refused are asked again.
  graph.heard.length = 0; graph.meetInside([429, 0], [503, 0])
  const { all } = await whole(to(), ['thread Budget 2027', 'thread Invoice 1042', 'thread Offer for phase two'])
  expect([all.length, graph.heard.length]).toEqual([3, 5])
  // A minute and a half is too long to look at.
  graph.meet([429, 90])
  expect(await problem(newest(to(), since()))).toBe('busy')
  graph.next.length = 0; graph.meetInside([503, 90])
  expect(await problem(whole(to(), ['thread Budget 2027']))).toBe('busy')
})

test('a token that is no longer good is replaced once for all the requests of the moment', async () => {
  let renewed = 0
  const access = to({ token: 'old-token', renew: async () => { renewed += 1; await new Promise(go => setTimeout(go, 30)); return TOKEN } })
  expect((await newest(access, since())).me.name).toBe('Dana Levi')
  expect([renewed, access.token]).toEqual([1, TOKEN])
  const again = to({ token: 'old-token', renew: async () => { renewed += 1; return TOKEN } })
  expect((await whole(again, ['thread Budget 2027'])).all.length).toBe(1)
  expect(renewed).toBe(2)
  expect(await problem(newest(to({ token: 'old-token', renew: async () => 'old-token-2' }), since()))).toBe('other')
  // Inside a batch, too: each time is a sign-in, so a second refusal ends the reading.
  const inside = to({ renew: async () => { renewed += 1; return TOKEN } })
  graph.meetInside(401)
  expect((await whole(inside, ['thread Budget 2027', 'thread Invoice 1042'])).all.length).toBe(2)
  expect(renewed).toBe(3)
  graph.meetInside(401, 401)
  expect(await problem(whole(inside, ['thread Budget 2027']))).toBe('other')
  expect(renewed).toBe(4)
})

test('every way in which it cannot go on has its own word, and none of them says anything of a mail', async () => {
  const fails = async (work: () => Promise<unknown>) => { try { await work(); return null } catch (error) { return error as Error & { problem: string } } }
  graph.scopes.delete('User.Read')
  // The profile is not worth a permission of its own: the account is known, and the name stands on what was sent.
  expect((await newest(to({ account: 'Dana.Levi@acme.example.com' }), since())).me).toEqual({ name: 'Dana Levi', first: 'Dana', addresses: ['dana.levi@acme.example.com'], sent: 'folder-sent', away: expect.any(Array) })
  graph.scopes.delete('Mail.Read')
  expect((await fails(() => newest(to(), since())))!.problem).toBe('permission')
  graph.scopes = new Set(['Mail.Read', 'User.Read']); graph.code = 'MailboxNotEnabledForRESTAPI'
  graph.meet(404, 404, 404, 404)
  expect(await fails(() => newest(to(), since()))).toMatchObject({ problem: 'other', message: 'This account has no mailbox at Microsoft that can be read.' })
  graph.next.length = 0; graph.meet('page', 'page', 'page', 'page', 'page', 'page', 'page', 'page')
  expect((await fails(() => newest(to(), since())))!.problem).toBe('network')
  // A connection that is lost once is tried again.
  graph.next.length = 0; graph.meet('lost')
  expect(await problem(newest(to(), since()))).toBe('ok')
  graph.meet(...Array(8).fill('lost'))
  const lost = (await fails(() => newest(to(), since())))!
  expect([lost.problem, lost.message]).toEqual(['network', ''])
  graph.next.length = 0
  const stop = new AbortController()
  graph.meet('hang')
  const reading = fails(() => newest(to({ signal: stop.signal }), since()))
  await expect.poll(() => graph.heard.at(-1)).toBeTruthy()
  stop.abort()
  expect((await reading)!.problem).toBe('stopped')
})

test('six hundred messages with sixty threads that matter are read in the time that sixty-eight requests need', async ({}, info) => {
  const delay = Number(process.env.MAIL_DELAY ?? 30), people = [PEOPLE.omer, PEOPLE.yael, PEOPLE.rami, PEOPLE.noa]
  graph.close(); graph = await inventedGraph({ empty: true, delay })
  for (let i = 0; i < 60; i++) graph.write('Question ' + i, [0, 1, 2, 3].map(n => ({ from: n % 2 ? PEOPLE.me : people[i % 4], to: [n % 2 ? people[i % 4] : PEOPLE.me], ago: 300 - i * 4 - n, says: `Message ${n} about number ${i}. `.repeat(20) })))
  for (let i = 0; i < 360; i++) graph.write('Notice ' + i, [{ from: PEOPLE.help, ago: i * .9, says: 'Something has changed. '.repeat(20) }])
  const began = performance.now(), { mail, me } = await newest(to(), since()), { all } = await whole(to(), chosen(mail, me).map(({ id }) => id)), threads = all.map(one => threadOf(one, me)), seconds = (performance.now() - began) / 1000
  expect([mail.length, threads.length, threads.every(one => one!.letters.length === 4)]).toEqual([600, 60, true])
  // One for each thread and eight before them, never more than four at once: seventeen rounds.
  expect([graph.asked, graph.most]).toEqual([68, 4])
  info.annotations.push({ type: 'seconds', description: `${seconds.toFixed(2)} with ${delay} ms for a request` })
  expect(seconds).toBeLessThan(delay * 17 / 1000 + 1)
})
