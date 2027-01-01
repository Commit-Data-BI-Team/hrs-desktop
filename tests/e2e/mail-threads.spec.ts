import { expect, test } from '@playwright/test'
import type * as graphs from '../../electron/mail/graph'
import type { Me, Message } from '../../electron/mail/graph'
import { answered, chosen, counted, isOutlook, parted, shares, threadOf } from '../../electron/mail/threads'
import { asThreads, type Thread } from '../../src/ai/mail'
import { PEOPLE, TOKEN, inventedGraph } from '../mail/invented-graph.mjs'
import { mainProcess } from './main-process'

// Which mails matter, what is new in each of them, and who answered whom.
const { newest, conversations } = mainProcess(['mail/graph'], { fetch }).exports as typeof graphs
const ME: Me = { name: 'Dana Levi', first: 'Dana', addresses: ['dana.levi@acme.example.com'], sent: 'sent', away: ['deleted'] }
const plain = ({ emailAddress: { name, address } }: typeof PEOPLE.me) => ({ name, address }), me = plain(PEOPLE.me), omer = plain(PEOPLE.omer), noa = plain(PEOPLE.noa), yael = plain(PEOPLE.yael)
let n = 0
const mail = (from: typeof me, to: Array<typeof me>, more: Partial<Message> = {}): Message => ({
  key: 'key ' + ++n, thread: 'one', subject: 'Offer', at: new Date(Date.UTC(2026, 11, 20, 8, n)).toISOString(), from, sender: from, to, copy: [], answerTo: [], folder: from === me ? 'sent' : 'inbox', kind: '', file: false, web: '', begins: '', text: '', whole: 'Hello', ...more
})
/** The mailbox of Dana as the app reads it. */
async function box(change = (_graph: Awaited<ReturnType<typeof inventedGraph>>) => {}) {
  const graph = await inventedGraph()
  try {
    change(graph)
    const to = { token: TOKEN, account: '', renew: async () => '', signal: new AbortController().signal, root: graph.origin }, { me, mail } = await newest(to, new Date(graph.now - 14 * 24 * 3_600_000).toISOString()), all = new Map<string, Message[]>()
    const ids = chosen(mail, me).map(({ id }) => id)
    await conversations(to, ids, some => some.forEach(({ id, mail }) => all.set(id, mail)))
    return { me, mail, ids: ids.map(id => id.slice(7)), thread: (subject: string): Thread | null => threadOf(all.get('thread ' + subject) ?? [], me) }
  } finally { graph.close() }
}

test('only what is certain is left out before an engine sees it', async () => {
  const { ids, thread, me: dana, mail: all } = await box()
  expect(ids).toEqual([
    'Migration plan', 'Data weekly 51', 'Important update', 'loading', 'שאלה על הדוח החודשי', 'Budget 2027', 'Summary of the workshop', 'Offer for phase two', 'Invoice 1042', 'נתוני בדיקה', 'Access to the sales report'
  ])
  // That a mail went to very many stands at its end, so it is known when it was read.
  expect(ids.filter(id => !thread(id))).toEqual(['Data weekly 51'])
  // Of a thread that is on the list already the next message is read, whoever wrote it.
  expect(chosen(all, dana, new Set(['thread Kitchen rules'])).map(({ id }) => id)).toContain('thread Kitchen rules')

  const kept = (more: Partial<Message>, from = omer) => chosen([mail(from, [me], more)], ME).length === 1
  for (const address of ['noreply@acme.example.com', 'no-reply@x.example.com', 'do_not_reply@x.example.com', 'notifications@x.example.com', 'jira-alerts@x.example.com', 'news@x.example.com', 'mailer-daemon@x.example.com', 'postmaster@x.example.com', 'bounce+77@x.example.com']) expect([address, kept({}, { name: '', address })]).toEqual([address, false])
  for (const address of ['info@x.example.com', 'support@x.example.com', 'newson@x.example.com', 'norepp@x.example.com', 'omer.robotti@x.example.com', 'sales@x.example.com']) expect([address, kept({}, { name: '', address })]).toEqual([address, true])
  for (const subject of ['Automatic reply: Offer', 'Undeliverable: Offer', 'תשובה אוטומטית: הצעה', 'Out of Office']) expect([subject, kept({ subject })]).toEqual([subject, false])
  expect([kept({ kind: 'invitation' }), kept({ to: [noa], copy: [me] }), kept({ to: [noa] })]).toEqual([false, true, false])
  // To a list: by name in either alphabet, also behind a Hebrew prefix, and no other name.
  const named = (begins: string) => kept({ to: [plain(PEOPLE.team)], begins })
  expect(['Dana, please check', 'תודה לדנה על העזרה', 'דנה, אפשר לבדוק?', 'Dan, please check', 'The data is here', 'לדני יש שאלה'].map(named)).toEqual([true, true, true, false, false, false])
  // Inside an organisation somebody can stand there without a mail address.
  expect(chosen([mail({ name: 'Noa Bar', address: '/o=exchangelabs/cn=noab' }, [{ name: 'Levi Dana', address: '/o=x' }]), mail({ name: 'Noa Bar', address: '/o=exchangelabs/cn=noab' }, [{ name: 'Dana Levi', address: '/o=x' }], { thread: 'two' })], ME).map(({ id }) => id)).toEqual(['two'])
})

test('a long mail to a list is read before it is left out, because her name can stand further down', () => {
  const team = plain(PEOPLE.team), intro = 'Hi all,\nthank you for joining the meeting of this morning. We looked at the loading times of the sales model and at the budget of the next quarter.\n'.repeat(2), asks = '- Dana: please send Omer the sizes of the old tables by Thursday.'
  const inList = (begins: string, from = noa) => chosen([mail(from, [team], { begins })], ME).length === 1, read = (whole: string, ...more: Message[]) => threadOf([mail(noa, [team], { whole }), ...more], ME) !== null
  expect([inList(intro.slice(0, 255)), inList(intro.slice(0, 250)), inList('Please keep the kitchen clean.'), inList(intro.slice(0, 255), { name: '', address: 'noreply@acme.example.com' })]).toEqual([true, true, false, false])
  expect([read(intro + asks), read(intro + '- לדנה: לשלוח לעומר את הגדלים'), read(intro + '- Omer: please send the sizes of the old tables by Thursday.')]).toEqual([true, true, false])
  // Passed on to the list, it names her below. What she wrote or got in the same thread counts as always.
  expect([read('FYI\n\n' + HEADS.Outlook + intro + asks), read(intro, mail(noa, [me])), read(intro, mail(me, [noa]))]).toEqual([true, true, true])
})

const NEWS = 'Ten new charts and what they are good for.\n'.repeat(30)
test('only what surely went to very many is left out, and that is known from the end of it', () => {
  const read = (text: string, from = omer, more: Message[] = [], to = [me]) => threadOf([mail(from, to, { whole: text }), ...more], ME) !== null, foot = '\nYou are receiving this email because you signed up.\nUnsubscribe | View in browser'
  for (const end of [
    foot, '\nUnsubscribe\n© 2026 Data weekly Ltd., 5 Invented Street', '\nData weekly, 5 Invented Street\nUnsubscribe Manage preferences', '\nClick here to opt out.', '\nYou can update your preferences or unsubscribe from this list.',
    '\nThis mail was sent to dana.levi@acme.example.com. To unsubscribe click here', '\nIf you no longer wish to receive these emails you can unsubscribe at any time. Privacy policy', '\nלהסרה מרשימת התפוצה לחצו כאן', '\nלהסרה השיבו "הסר"', '\nלביטול ההרשמה לחץ כאן', '\nקיבלת מייל זה כי נרשמת אצלנו.\nהסר'
  ]) expect([end, read(NEWS + end)]).toEqual([end, false])
  // From inside, to several, with her name in it, or answered: somebody can mean her.
  expect([read(NEWS + foot, noa), read(NEWS + foot, omer, [], [me, noa]), read('Hi Dana,\n' + NEWS + foot), read('לדנה שלום,\n' + NEWS + foot), read(NEWS + foot, omer, [mail(me, [omer])]), read(NEWS + foot, omer, [mail(yael, [me])])]).toEqual(Array(6).fill(true))
})

test('a question of a customer is never taken for advertising', () => {
  const long = 'We went through the numbers of the last quarter together with the people of the marketing team, and most of them are right.\n'.repeat(8), passed = '\n\n________________________________\nFrom: Data weekly <hello@dataweekly.example.com>\nSent: Monday, December 21, 2026 10:00\nTo: Omer Cohen\nSubject: Ten new charts\n\n' + NEWS + '\nYou are receiving this email because you signed up.\nUnsubscribe | View in browser'
  for (const asks of [
    'The unsubscribe rate in the marketing dashboard looks wrong since Monday. Can you check it by Thursday?', 'We need a filter for customers who opt out of the campaign. Can you add it to the report this week?', 'Please add the opt-out column to the customers table before the demo on Sunday.',
    'Please unsubscribe us from the weekly report.', 'These fields are missing:\nName\nCity\nOpt out\nUnsubscribe', 'Opened: 40%\nUnsubscribe: 4%\nIs this right?', 'Please send us the invoice of November.\nOmer\n\nNorthwind Ltd. To opt out of marketing mails write to us.',
    'אפשר בבקשה להסיר את הלקוח נורת׳ווינד מרשימת הלקוחות בדוח?', 'אשמח להסרת שני הלחצנים מהדשבורד עד יום חמישי.', 'צריך לתקן את תהליך ההסרה מרשימת התפוצה, הוא נכשל מאתמול. אפשר לטפל?', 'Can we use this for the sales report?' + passed
  ]) for (const before of ['Hi,\n', 'Hi,\n' + long]) {
    const thread = threadOf([mail(omer, [me], { whole: before + asks })], ME)
    expect(thread?.letters[0].text ?? 'left out', asks).toContain(asks.split('\n')[0])
  }
  // A short mail costs next to nothing, so the engine reads it whatever stands under it.
  expect(threadOf([mail(omer, [me], { whole: 'Please send us the invoice.\nOmer\n\nNorthwind Ltd. | Privacy policy | Unsubscribe' })], ME)).not.toBeNull()
  // The same with the words of an answer that comes by itself.
  const kept = (subject: string) => chosen([mail(omer, [me], { subject })], ME).length === 1
  for (const subject of ['Out of office days are missing in the report', 'Undeliverable mails of November', 'Auto reply is switched off since Monday', 'מענה אוטומטי לא עובד מאתמול', 'Delivery status notification table']) expect([subject, kept(subject)]).toEqual([subject, true])
  for (const subject of ['Out of Office Re: Offer', 'Automatic reply: Offer', 'Delivery Status Notification (Failure)', 'Mail delivery failed: returning message to sender', 'מענה אוטומטי: הצעה', 'Undelivered Mail Returned to Sender']) expect([subject, kept(subject)]).toEqual([subject, false])
})

const HEADS: Record<string, string> = {
  'Outlook': '________________________________\nFrom: Omer Cohen <omer.cohen@northwind.example.com>\nSent: Monday, 21 December 2026 10:02\nTo: Dana Levi <dana.levi@acme.example.com>\nSubject: Offer\n\n',
  'Outlook in bold': '*From:* Omer Cohen <omer.cohen@northwind.example.com>\n*Sent:* Monday, December 21, 2026 10:02 AM\n*To:* Dana Levi\n*Cc:* Noa Bar\n*Subject:* Offer\n\n',
  'Outlook in Hebrew': 'מאת: Omer Cohen <omer.cohen@northwind.example.com>\nנשלח: יום שני 21 דצמבר 2026 10:02\nאל: Dana Levi <dana.levi@acme.example.com>\nעותק: Noa Bar\nנושא: הצעה\n\n',
  'an old Outlook': '-----Original Message-----\nFrom: Omer Cohen\nSent: Monday, December 21, 2026 10:02\n\n',
  'an old Outlook in Hebrew': '-----הודעה מקורית-----\nמאת: עומר כהן\nנשלח: יום שני 21 דצמבר 2026\n\n',
  'Gmail': 'On Mon, Dec 21, 2026 at 10:02 AM Omer Cohen <omer.cohen@northwind.example.com> wrote:\n\n',
  'Gmail in two lines': 'On Mon, Dec 21, 2026 at 10:02 AM Omer Cohen <\nomer.cohen@northwind.example.com> wrote:\n\n',
  'Gmail in Hebrew': '\u202bבתאריך יום ב׳, 21 בדצמ׳ 2026 ב-10:02 מאת \u202aOmer Cohen\u202c\u200f <\u202aomer.cohen@northwind.example.com\u202c\u200f>:\u202c\n\n',
  'a Gmail that was passed on': '---------- Forwarded message ---------\nFrom: Omer Cohen <omer.cohen@northwind.example.com>\nDate: Mon, Dec 21, 2026 at 10:02 AM\nSubject: Offer\nTo: Dana Levi\n\n',
  'a Mac': 'On 21 Dec 2026, at 10:02, Omer Cohen <omer.cohen@northwind.example.com> wrote:\n\n',
  'a Mac in Hebrew': '\u200fב-21 בדצמ׳ 2026, בשעה 10:02, \u200fOmer Cohen \u200f<omer.cohen@northwind.example.com> כתב/ה:\n\n'
}
for (const [program, head] of Object.entries(HEADS)) test('the older message below a new one is cut off as ' + program + ' writes it', () => {
  const first = mail(omer, [me], { whole: 'Dana, could you send us the offer for forty hours?\nOmer' }), long = HEADS['an old Outlook'] + 'And one more old line, which is only here because it is quoted.\n'.repeat(400)
  for (const sign of ['', '> ']) {
    const quoted = (first.whole + '\nNorthwind, 12 Harbour Street\n\n' + long).split('\n').map(line => sign + line).join('\n'), next = mail(me, [omer], { whole: 'I will send it tomorrow.\r\nDana\n\n' + head + quoted })
    expect(threadOf([next, first], ME)!.letters.map(({ text }) => text)).toEqual(['Dana, could you send us the offer for forty hours?\nOmer', 'I will send it tomorrow.\nDana'])
    // The person did not get the older one. Then what it said is nowhere else, and its beginning stays.
    const [alone] = threadOf([next], ME)!.letters
    expect(alone.text).toMatch(/^I will send it tomorrow\.\nDana\n\n/)
    expect(alone.text).toContain('could you send us the offer for forty hours?')
    expect(alone.text.length).toBeLessThan(2700)
  }
})

test('an answer between the old lines is read, and usual words are no head of an older message', () => {
  const inside = 'On Mon, Dec 21, 2026 at 10:02 AM Omer Cohen <omer@x.example.com> wrote:\n> Can you start on Monday?\n\nYes.\n\n> And the price?\n\nAs last time.\n\nDana'
  expect(parted(inside).own).toBe('Yes.\n\nAs last time.\n\nDana')
  expect(parted(inside).old).toContain('Can you start on Monday?')
  for (const text of ['From: the first table we take only the names.\nSent by Omer.', 'On 21 December we begin.\nHe wrote: fine.', 'מאת לקוח קיבלנו 3 קבצים', 'ב-21 בדצמבר נתחיל.\nתודה', 'Subject: offer\nTo: all']) expect(parted(text)).toEqual({ own: text, old: '' })
  // One very long line, and very many lines, take no time.
  const began = performance.now()
  for (const text of ['On 1 ' + '1 a '.repeat(100_000), 'On 1 a\n'.repeat(20_000), 'From: a\n'.repeat(20_000), '-----\n\n'.repeat(20_000) + 'x', '>'.repeat(200_000), 'בתאריך 1 מאת\n'.repeat(20_000)]) parted(text)
  expect(performance.now() - began).toBeLessThan(2000)
})

test('a mail without words of its own keeps what it quotes, and a long one its beginning and its end', () => {
  const passed = mail(noa, [me], { subject: 'FW: Loads', whole: HEADS.Outlook + 'Why does it load so long?' })
  expect(threadOf([mail(omer, [me], { whole: 'Why does it load so long?' }), passed], ME)!.letters[1].text).toContain('Why does it load so long?')
  const long = threadOf([mail(omer, [me], { whole: 'First. ' + 'Middle of it. '.repeat(3000) + 'Please answer by Sunday.' })], ME)!.letters[0].text
  expect([long.length < 6100, long.startsWith('First.'), long.includes('…\n[…]\n'), long.endsWith('Please answer by Sunday.')]).toEqual([true, true, true, true])
})

test('what names her stays when the text around it is left out, and so a mail to a list is still for her', () => {
  const asks = '- Dana: please send Omer the sizes by Thursday.', line = '- Words about it.\n', team = plain(PEOPLE.team), text = (whole: string, to = me) => threadOf([mail(noa, [to], { whole })], ME)?.letters[0].text ?? 'left out'
  for (const to of [me, team]) for (const passed of ['', 'FYI\n\n' + HEADS.Outlook]) for (const after of [0, 10, 200, 400]) {
    // Wherever it stands, also on the edge of what is left out.
    for (let before = 0; before < 6000; before += 97) {
      const said = text(passed + line.repeat(400).slice(0, before) + '\n' + asks + '\n' + line.repeat(after), to)
      expect([said.includes(asks), said.length < 9000], `${before} letters before it, ${after} lines after it`).toEqual([true, true])
    }
  }
  // The name is a heading, and all of it is one long line.
  expect(text(line.repeat(300) + 'Dana\n- Send Omer the sizes by Thursday\n- Open the access for Noa\nOmer\n' + line.repeat(300), team)).toContain('[…]\nDana\n- Send Omer the sizes by Thursday\n- Open the access for Noa\nOmer\n[…]')
  expect(text('Words about it. '.repeat(300) + 'Dana, the model loads too long. Can you look at it by Thursday? ' + 'Words about it. '.repeat(300), team)).toContain('Dana, the model loads too long.\nCan you look at it by Thursday?')
  // Of a very long thread the newest messages count, and the one that began it.
  const many = threadOf(Array.from({ length: 40 }, (_, i) => mail(i % 2 ? me : omer, [i % 2 ? omer : me], { whole: `Message ${i}. ` + 'Words about it. '.repeat(100) })), ME)!
  const said = many.letters.map(({ text }) => text)
  expect([said[0].startsWith('Message 0.'), said[0].length < 1100, said[1], said[20], said[39].startsWith('Message 39.')]).toEqual([true, true, '[…]', '[…]', true])
  expect(said.join('').length).toBeLessThan(23_000)
  // Forty messages, but only one of the gaps is told.
  expect(asThreads([many]).match(/\[…\]\n<\/message>/g)?.length).toBe(1)
  expect(asThreads([many])).toContain('<message n="40"')
})

test('links are short, and signs that nobody sees are gone', () => {
  const text = (whole: string) => threadOf([mail(omer, [me], { whole })], ME)!.letters[0].text
  expect(text('See https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Facme.example.com%2Fplan&data=05%7C' + 'x'.repeat(300) + ' and https://acme.example.com/' + 'y'.repeat(200) + '<https://acme.example.com/a>.')).toBe('See https://acme.example.com/plan and acme.example.com.')
  expect(text('\u200fשלום\u00a0 דנה\u200b [cid:image001.png@01D]\r\n\r\n\r\n\r\nתודה')).toBe('שלום דנה\n\nתודה')
})

test('a mail that was made to be slow is read as fast as any other', () => {
  const long = (piece: string) => piece.repeat(100_000 / piece.length), blanks = ' '.repeat(50_000)
  const time = (what: string, more: Partial<Message>) => { const began = performance.now(); threadOf([mail(omer, [me], more)], ME); return [what, performance.now() - began < 500] }
  for (const piece of ['<http:', '<mailto:', '[cid:', 'http://.', 'https://a.safelinks.protection.outlook.com/?url=', 'danad', 'On 1 1 1 1 1\n', 'From: a\nto: b\n', '>\n', '-\n', ' \n']) expect(time(piece, { whole: long(piece) })).toEqual([piece, true])
  expect(time('subject', { subject: 'RE:' + blanks + 'x' })).toEqual(['subject', true])
  // What it is for still works: a link in a link of Outlook, and one that never ends.
  const safe = (address: string) => 'https://eur01.safelinks.protection.outlook.com/?url=' + encodeURIComponent(address), text = (whole: string) => threadOf([mail(omer, [me], { whole })], ME)!.letters[0].text
  expect(text(`See ${safe(safe('https://acme.example.com/plan'))} and Acme<https://acme.example.com/a> <http: [cid:a.png@01D] end`)).toBe('See https://acme.example.com/plan and Acme <http: end')
})

test('a thread is chosen wherever its mails lie, but not for one that was deleted, unless the list has the thread already', () => {
  const filed = mail(omer, [me], { thread: 'filed', folder: 'project' }), gone = mail(omer, [me], { thread: 'gone', folder: 'deleted' }), both = [mail(omer, [me], { thread: 'both' }), mail(omer, [me], { thread: 'both', folder: 'deleted' })]
  const ids = (known: string[] = []) => chosen([filed, gone, ...both], ME, new Set(known)).map(({ id, at, n }) => [id, at, n]).sort()
  // Its answer can be deleted after it was read, so the time counts all of them. The number is of those that are there, so one that comes back is noticed.
  expect(ids()).toEqual([['both', both[1].at, 1], ['filed', filed.at, 1]])
  expect(ids(['gone'])).toEqual([['both', both[1].at, 1], ['filed', filed.at, 1], ['gone', gone.at, 0]])
  expect(threadOf(both, ME)!.letters.map(({ away }) => away)).toEqual([undefined, true])
  // One copy of it is still there.
  expect(threadOf([{ ...filed, folder: 'deleted' }, filed, { ...filed, folder: 'deleted' }], ME)!.letters.map(({ away }) => away)).toEqual([undefined])
})

test('whether the person answered is counted, and only when it went to the one who asked', async () => {
  const { thread, me: dana } = await box(), of = (subject: string, asks: number) => { const one = thread(subject)!; return { one, at: answered(one, asks), ...counted(one, asks, dana) } }
  const access = of('Access to the sales report', 0)
  expect(access.at).toBe(access.one.letters[1].at)
  expect(of('שאלה על הדוח החודשי', 0).at).toBe('')
  // Passed on is not answered.
  const invoice = of('Invoice 1042', 0)
  expect([invoice.at, invoice.who, invoice.people, invoice.domains, invoice.subject]).toEqual(['', 'Rami Sela', ['Noa Bar'], ['globex.example.com', 'acme.example.com'], 'Invoice 1042'])
  expect(invoice.moves.map(({ who, mine }) => [who, mine])).toEqual([['Rami Sela', false], ['Dana Levi', true]])
  const plan = of('Migration plan', 3)
  expect([plan.at, plan.moves.length, plan.one.letters.map(({ mine }) => mine)]).toEqual(['', 4, [false, true, false, false]])
  expect(answered(plan.one, 0)).toBe(plan.one.letters[1].at)
  // A promise is for the one it was given to.
  const promise = of('נתוני בדיקה', 0)
  expect([promise.who, promise.people, promise.at]).toEqual(['יעל כהן', [], ''])
  expect(of('Offer for phase two', 1)).toMatchObject({ who: 'Omer Cohen', people: ['Noa Bar'], at: '' })
  // Somebody was added later. What she is asked stands in the mail that is below.
  expect(thread('loading')!.letters[0].text).toContain('2. Why does the sales model load for two hours since Monday?')

  const asks = (more: Partial<Message>, answer: Partial<Message>, to = [omer]) => answered(threadOf([mail(omer, [me], more), mail(me, to, answer)], ME)!, 0) !== ''
  expect([asks({}, {}), asks({}, {}, [noa]), asks({}, { copy: [omer] }, [noa]), asks({ answerTo: [yael] }, {}, [yael]), asks({}, {}, [{ name: 'Cohen, Omer', address: 'omer@private.example.com' }]), asks({}, {}, [{ name: 'omer cohen', address: 'omer@private.example.com' }])]).toEqual([true, false, true, true, false, true])
  // A press on "Accept" sends a message as well, and it says nothing to what was asked. Nobody wrote it, so it is not told as one.
  expect([asks({}, { kind: 'answer', whole: '' }), asks({}, { kind: 'invitation', whole: '' })]).toEqual([false, false])
  const meeting = threadOf([mail(omer, [me], { kind: 'invitation' }), mail(omer, [me]), mail(me, [omer], { kind: 'answer' }), mail(noa, [omer], { copy: [me], kind: 'answer' })], ME)!
  expect([counted(meeting, 1, ME).answered, counted(meeting, 1, ME).moves.map(({ who }) => who)]).toEqual(['', ['Omer Cohen', 'Omer Cohen']])
})

test('the same mail in two folders is one, and what others sent for the person is hers', () => {
  const first = mail(omer, [me], { key: 'same', folder: 'inbox' }), again = { ...first, folder: 'archive' }, assistant = mail(me, [omer], { sender: noa, folder: 'inbox' }), shared = mail({ name: 'Acme support', address: 'support@acme.example.com' }, [omer], { sender: me, folder: 'other' })
  expect(threadOf([again, assistant, first, shared], ME)!.letters.map(({ mine }) => mine)).toEqual([false, true, true])
  expect(threadOf([mail(omer, [me], { subject: 'RE: FW: השב: Re[2]: Offer  for\nMonday' })], ME)!.subject).toBe('Offer for Monday')
})

test('threads go in shares that are read with care, and only Outlook is opened', () => {
  const thread = (letters: number) => ({ id: '', subject: '', noted: [], letters: [{ text: 'x'.repeat(letters) }] }) as unknown as Thread, sizes = (all: Thread[]) => shares(all).map(one => one.length)
  expect(sizes(Array.from({ length: 23 }, () => thread(500)))).toEqual([10, 10, 3])
  expect(sizes([thread(19_000), thread(19_000), thread(19_000), thread(90_000), thread(10)])).toEqual([2, 1, 1, 1])
  expect(sizes([])).toEqual([])
  expect(['https://outlook.office365.com/owa/?ItemID=1', 'https://outlook.office.com/mail/1', 'https://outlook.cloud.microsoft/mail/1', 'https://outlook.live.com/mail/0'].every(isOutlook)).toBe(true)
  for (const address of ['http://outlook.office365.com/', 'https://outlook.office365.com.example.com/', 'https://outlook.office365.com:444/', 'https://a:b@outlook.office365.com/', 'https://example.com/?outlook.office365.com', 'javascript:alert(1)', 'file:///etc', '']) expect([address, isOutlook(address)]).toEqual([address, false])
})
