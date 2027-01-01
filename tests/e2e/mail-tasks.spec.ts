import { expect, test } from '@playwright/test'
import { after, notedOf, shows, stays, type KeptTask } from '../../electron/mail/tasks'
import type { Found, Letter, Person, Thread } from '../../src/ai/mail'

// What becomes of the tasks of a thread when it is read again.
const me = { name: 'Dana Levi', first: 'Dana', addresses: ['dana.levi@acme.example.com'], sent: 'sent', away: [] }
const dana: Person = { name: 'Dana Levi', address: me.addresses[0], me: true }, omer: Person = { name: 'Omer Cohen', address: 'omer.cohen@northwind.example.com' }
/** The message of a day in December. */
const letter = (day: number, from: Person, text = '', more: Partial<Letter> = {}): Letter => ({ key: 'message ' + day, at: `2026-12-${day}T08:00:00Z`, mine: from === dana, from, to: [from === dana ? omer : dana], copy: [], answerTo: [], about: '', text, file: false, web: '', ...more })
const asks = letter(21, omer, 'Please send the offer, and tell me when you can start.')
const found = (todo: string, more: Partial<Found> = {}): Found => ({ thread: 0, message: 0, noted: 0, todo, quote: '', kind: 'do', due: '', state: 'open', ...more })
/** The list after the thread was read by an engine that finds this. later: what came since the first message. again: from the beginning. */
function read(all: Found[], before: KeptTask[] = [], { later = [], again = false, meanwhile = before }: { later?: Letter[]; again?: boolean; meanwhile?: KeptTask[] } = {}) {
  const thread: Thread = { id: 'offer', subject: 'Offer', noted: [], letters: [asks, ...later] }
  return after({ ...thread, noted: notedOf(thread, before, again) }, all, meanwhile, me)
}
const ticked = (one: KeptTask, marked = '2026-12-21T10:00:00.000Z'): KeptTask => ({ ...one, mark: 'done', marked })
const brief = (all: KeptTask[]) => all.map(({ todo, state, mark }) => [todo, state, mark].filter(Boolean).join(', '))

test('a task has the same id whatever an engine calls it, and one message can ask for several', () => {
  const [one] = read([found('Send the offer', { quote: 'Please send the offer', due: '2026-12-24' })])
  expect(one).toEqual({
    id: expect.stringMatching(/^[0-9a-f]{24}$/), thread: 'offer', message: 'message 21', todo: 'Send the offer', quote: 'Please send the offer', kind: 'do', due: '2026-12-24', state: 'open', mark: '', marked: '',
    subject: 'Offer', who: 'Omer Cohen', people: [], domains: ['northwind.example.com'], asked: '2026-12-21T08:00:00Z', answered: '', moves: [{ at: '2026-12-21T08:00:00Z', who: 'Omer Cohen', mine: false }], web: ''
  })
  expect(read([found('Get the offer to Omer')])[0].id).toBe(one.id)
  const two = read([found('Send the offer'), found('Tell Omer the first day')])
  expect([two[0].id === one.id, new Set(two.map(({ id }) => id)).size]).toEqual([true, 2])
  // Another message or another thread is another task.
  expect(read([found('Send the offer', { message: 1 })], [], { later: [letter(22, omer, 'Please')] })[0].id).not.toBe(one.id)
})

test('a tick stays, however the engine words the task the next time', () => {
  const [offer, start] = read([found('Send the offer', { quote: 'Please send the offer' }), found('Tell Omer the first day', { quote: 'when you can start' })]), list = [ticked(offer), start], day = found('Name a day', { quote: 'tell me when you can start' })
  // It says which one it means, it quotes the same place, or it says the same again.
  for (const more of [{ noted: 1 }, { quote: 'send the offer, and tell me' }, { quote: 'Please send' }]) expect(brief(read([found('Get the paper to Omer', more), day], list)), JSON.stringify(more)).toEqual(['Get the paper to Omer, open, done', 'Name a day, open'])
  expect(brief(read([found('send the offer!')], list))).toEqual(['send the offer!, open, done', 'Tell Omer the first day, open'])
  // Without a quote the words have to be nearly the same.
  expect(brief(read([found('Send Omer the offer'), day], list))).toEqual(['Send Omer the offer, open, done', 'Name a day, open'])
  // The same when all of it is read from the beginning. What was not ticked is then found anew, with its old id, or gone.
  const anew = read([day, found('Get the paper to Omer', { noted: 1 })], list, { again: true })
  expect(brief(anew)).toEqual(['Get the paper to Omer, open, done', 'Name a day, open'])
  expect(anew.map(({ id }) => id)).toEqual([offer.id, start.id])
  expect(brief(read([], list, { again: true }))).toEqual(['Send the offer, open, done'])
  // Ticked while the engine was reading.
  expect(brief(read([found('Get it to Omer', { quote: 'Please send the offer' })], [offer, start], { again: true, meanwhile: [ticked(offer), start] }))).toEqual(['Get it to Omer, open, done'])
})

test('an open task never hides behind the tick of another one', () => {
  // One sentence asks for both, and the engine quotes all of it both times.
  const quote = asks.text, [offer, start] = read([found('Send the offer', { quote }), found('Tell Omer the first day', { quote })])
  for (const again of [false, true]) for (const list of [[ticked(offer), start], [offer, ticked(start)]]) for (const said of ['Send Omer the offer', 'Tell him the day']) {
    const open = list.find(({ mark }) => !mark)!, now = read([found(said, { quote })], list, { again }), mine = (said === 'Send Omer the offer') === (open === offer)
    if (mine) expect(now.map(({ id, mark }) => [id, mark]), said).toEqual(expect.arrayContaining([[offer.id, offer === open ? '' : 'done'], [start.id, start === open ? '' : 'done']]))
    // It speaks only of the one that was ticked off. The open one is read anew with "again", and stays otherwise.
    else expect([now.find(({ todo }) => todo === said)!.mark, now.length], said).toEqual(['done', again ? 1 : 2])
  }
  // Two that are open keep apart, in whatever order they come and without any number.
  expect(read([found('Tell him the day', { quote }), found('Get him the offer', { quote })], [offer, start]).map(({ id, todo }) => [id, todo])).toEqual([[offer.id, 'Get him the offer'], [start.id, 'Tell him the day']])
  // Something new from another place of the message is new, although it sounds nearly the same.
  expect(brief(read([found('Send the plan', { quote: 'when you can start' })], [ticked({ ...offer, quote: 'Please send the offer' })]))).toEqual(['Send the offer, open, done', 'Send the plan, open'])
  // And a new one never gets the id of one that is found after it.
  const three = read([found('Call Rina', { quote: 'tell me' }), found('Tell him the day', { quote })], [offer, start], { again: true })
  expect(new Set(three.map(({ id }) => id)).size).toBe(three.length)
})

test('what was ticked off comes back only when it is asked for once more after that', () => {
  const [offer] = read([found('Send the offer', { quote: 'Please send the offer' })]), later = [letter(23, omer, 'The offer has a mistake. Please send the offer again.')]
  const both = read([found('Send the offer again', { message: 1, noted: 1 })], [ticked(offer)], { later })
  expect(brief(both)).toEqual(['Send the offer, open, done', 'Send the offer again, open'])
  expect(both[1].id).not.toBe(offer.id)
  // It was ticked after that message, so it is done.
  expect(brief(read([found('Send the offer again', { message: 1, noted: 1 })], [ticked(offer, '2026-12-23T09:00:00.000Z')], { later }))).toEqual(['Send the offer again, open, done'])
  // Without a tick it is the same task, and it is asked for in the later message now.
  const [moved, ...more] = read([found('Send the offer', { message: 1 })], [offer], { later })
  expect([moved.id, moved.asked, more.length]).toEqual([offer.id, '2026-12-23T08:00:00Z', 0])
})

test('nothing is lost because the engine did not speak of it, and an answer settles a question', () => {
  const list = read([found('Send the offer'), found('Tell Omer the first day', { kind: 'reply' }), found('Get the answer of Omer', { kind: 'reply', state: 'waiting' })]), later = [letter(22, dana, 'We can start on 4 January.')]
  const now = read([], list, { later })
  expect(brief(now)).toEqual(['Send the offer, open', 'Tell Omer the first day, done', 'Get the answer of Omer, waiting'])
  expect(now.map(({ answered, moves }) => [answered, moves.length])).toEqual(Array(3).fill(['2026-12-22T08:00:00Z', 2]))
  // A mail to somebody else is no answer.
  expect(brief(read([], list, { later: [letter(22, dana, 'Noa, when can we start?', { to: [{ name: 'Noa Bar', address: 'noa.bar@acme.example.com' }] })] }))[1]).toBe('Tell Omer the first day, open')
  // Nor is "Accept" on the invitation in the same thread, for nobody wrote anything.
  const accepts = read([], list, { later: [letter(22, omer, '', { about: 'an invitation to a meeting' }), letter(23, dana, '', { about: 'an answer to an invitation' })] })[1]
  expect([brief([accepts]), accepts.answered, accepts.moves.map(({ at }) => at.slice(8, 10))]).toEqual([['Tell Omer the first day, open'], '', ['21', '22']])
  // The message that asked is gone. The task is still there, as it was.
  const [offer] = list, thread: Thread = { id: 'offer', subject: 'Offer', noted: [], letters: later }
  expect(after({ ...thread, noted: notedOf(thread, [offer], false) }, [], [offer], me)).toEqual([offer])
})

test('the thread settles a task and opens it again, and what is settled from the start is none', () => {
  const list = read([found('Send the offer', { due: '2026-12-24', quote: 'Please send the offer' })]), later = [letter(22, dana, 'Here is the offer.')]
  const settled = read([found('Send the offer', { noted: 1, state: 'done' })], list, { later })
  // Words and days that it leaves out this time are not lost.
  expect(settled).toMatchObject([{ id: list[0].id, state: 'done', due: '2026-12-24', quote: 'Please send the offer', answered: '2026-12-22T08:00:00Z' }])
  expect(brief(read([found('Send the offer with the new price', { noted: 1, message: 2 })], settled, { later: [...later, letter(23, omer, 'The price is wrong.')] }))).toEqual(['Send the offer with the new price, open'])
  expect(read([found('Send the offer', { state: 'done' })])).toEqual([])
})

test('an engine hears what is on the list, and from the beginning only what the person decided', () => {
  const list = read([found('Send the offer'), found('Tell Omer the first day')]), thread: Thread = { id: 'offer', subject: 'Offer', noted: [], letters: [asks, letter(22, omer)] }, all = [list[0], ticked(list[1]), { ...list[0], id: 'x', thread: 'other' }]
  expect(notedOf(thread, all, false)).toEqual([{ id: list[0].id, message: 0, todo: 'Send the offer', state: 'open', mark: '', marked: '' }, { id: list[1].id, message: 0, todo: 'Tell Omer the first day', state: 'open', mark: 'done', marked: '2026-12-21T10:00:00.000Z' }])
  expect(notedOf(thread, all, true).map(({ id }) => id)).toEqual([list[1].id])
  // Its message was deleted. The last one before that time stands for it.
  expect(notedOf({ ...thread, letters: [letter(20, omer), letter(22, omer)] }, [list[0]], false)[0].message).toBe(0)
  expect(notedOf({ ...thread, letters: [letter(22, omer)] }, [list[0]], false)[0].message).toBe(0)
})

test('an open task stays when its thread is no longer one of the two weeks, a ticked one for thirty days', () => {
  const now = Date.parse('2026-12-31T08:00:00Z'), [open] = read([found('Send the offer')]), waiting = { ...open, state: 'waiting' as const }, settled = { ...open, state: 'done' as const }
  const fresh = ticked(open, '2026-12-02T08:00:00.000Z'), old = ticked(open, '2026-12-01T07:00:00.000Z'), last = ticked(open, '2025-12-30T07:00:00.000Z')
  // It is not seen after a month, but a thread can go on after that, and then the app has to know that it was ticked.
  expect([open, waiting, settled, fresh, old, last].map(one => stays(one, false, now))).toEqual([true, true, false, true, true, false])
  // As long as the thread is here, the app has to know that it was ticked, or the next message would bring it back.
  expect([open, waiting, settled, fresh, old].map(one => stays(one, true, now))).toEqual([true, true, true, true, true])
  expect([open, settled, fresh, old].map(one => shows(one, now))).toEqual([true, true, true, false])
})
