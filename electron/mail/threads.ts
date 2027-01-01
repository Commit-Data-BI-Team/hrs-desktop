import { GAP, lettersOf, short, type Letter, type Person, type Thread } from '../../src/ai/mail'
import { apart } from '../../src/ai/names'
import type { MailTask } from '../../src/mail/contract'
import type { Me, Message } from './graph'

// Which mails matter, what is new in each of them, and who answered whom. Pure rules: no clock, no network, no engine.

const plain = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** Inside an organisation an old mail can name somebody without a mail address. Then the name decides. */
const isMe = ({ name, address }: Person, me: Me) => address.includes('@') ? me.addresses.includes(address) : plain(name) !== '' && plain(name) === plain(me.name)
/** Also what somebody else sent in the person's name, or the person in the name of a shared mailbox. */
const isMine = (one: Message, me: Me) => me.sent !== '' && one.folder === me.sent || isMe(one.from, me) || isMe(one.sender, me)
const same = (a: Person, b: Person) => a.address !== '' && a.address === b.address || plain(a.name) !== '' && plain(a.name) === plain(b.name)

/** Senders that are programs. What is doubtful, such as "info" or "support", may be a person and stays in. */
const ROBOTS = new Set(['alert', 'alerts', 'automated', 'automatic', 'automailer', 'autoreply', 'bounce', 'bounces', 'daemon', 'digest', 'mailerdaemon', 'news', 'newsletter', 'newsletters', 'notification', 'notifications', 'notifier', 'notify', 'postmaster', 'robot', 'unattended', 'updates'])
/** What a mail server or an absent person answers by itself. A subject that goes on after these words speaks about something: "Out of office days are missing". */
const BY_ITSELF = /^\s*(?:automatic reply|auto(?:matic)?[ -]?reply|out of (?:the )?office|undeliverable|undelivered mail returned to sender|delivery status notification|mail delivery failed|תשובה אוטומטית|מענה אוטומטי|לא ניתן למסירה)\s*(?:[:(]|re:|$)/i
const automatic = ({ from, subject }: Message) => { const [name] = from.address.split('@'); return /(?:no|not|dont)(?:reply|response|respond)/.test(name.replace(/[^a-z]/g, '')) || name.split(/[^a-z]+/).some(part => ROBOTS.has(part)) || BY_ITSELF.test(subject) }
/** Signs at the end of what is sent to very many: that it can be stopped, where to press for it, what else can be chosen, whose rights it has, and why it came. One of them can be what a mail is about:
    "The unsubscribe rate looks wrong", "להסרה של שדה מהדוח". Or it stands under every mail of a company. */
const TO_MANY = [
  /unsubscribe|opt[ -]?out\b|הסר[הת]?(?!\p{L})|ביטול ה?(?:הרשמה|מנוי)/iu, /click here|לח[ץצ]\p{L}? כאן|השיבו? ["״“']/iu,
  /(?:manage|update|change) (?:your )?(?:e-?mail |subscription )?(?:preferences|subscriptions?)|view (?:it |this (?:e-?mail|message|newsletter) )?in (?:your |a |the )?(?:web )?browser|לצפיי?ה בדפדפן/i,
  /©|all rights reserved|כל הזכויות שמורות/i, /you(?:'re| are)? (?:receiving|getting|received|get|got) this [^\n]{0,30}because|no longer (?:wish|want) to (?:receive|get)|this (?:e-?mail|message|newsletter) (?:was|is) sent to|קיבלת [^\n]{0,20}(?:זה|זו) (?:כי|מכיוון|משום|מאחר)/i
]
/** The end of a mail, in letters. A mail that is not even that long costs next to nothing, so it is never left out. */
const FOOT = 1000, LONG = 600
/** Whether a text speaks to the person by name, in Hebrew or in Latin letters, also behind a prefix as in "מדנה". No name has thirty letters. */
const names = (text: string, me: Me) => me.first.length > 1 && (text.match(/\p{L}{2,}/gu) ?? []).some(word => word.length < 30 && [word, ...(/^[ולבמשה][א-ת]{2}/.test(word) ? [word.slice(1)] : [])].some(one => apart(one.toLowerCase(), me.first.toLowerCase()) <= .15))

/** Whether the person has to know of a message: it is theirs, or a human being wrote it to them or names them. text: what there is of it. */
const concerns = (one: Message, text: string, me: Me) => !one.kind && (isMine(one, me) || !automatic(one) && ([...one.to, ...one.copy].some(to => isMe(to, me)) || names(`${one.subject} ${text}`, me)))
/** A list has the first 255 letters of a mail. With nearly as many there can be more below. */
const FULL = 240

/** The threads that matter, the newest first, out of a list without texts. Left out is only what is certain: programs, invitations, and mails that neither go to the person nor name them. What a long one says further down is known when it was read, so `threadOf` decides there.
    What was deleted or is junk is no reason to read a thread. known: threads of which the list of the tasks has something already, and there it can be the answer.
    at: of the newest one. n: how many of its mails are there, without those, so that one that comes back is noticed. */
export function chosen(mail: Message[], me: Me, known: ReadonlySet<string> = new Set()): Array<{ id: string; at: string; n: number }> {
  const threads = new Map<string, { at: string; n: number; matters: boolean }>()
  for (const one of mail) {
    const { at = '', n = 0, matters = known.has(one.thread) } = threads.get(one.thread) ?? {}, here = !me.away.includes(one.folder)
    threads.set(one.thread, {
      at: at > one.at ? at : one.at, n: n + Number(here),
      matters: matters || here && (concerns(one, one.begins, me) || !one.kind && !automatic(one) && one.begins.length >= FULL)
    })
  }
  return [...threads].filter(([, { matters }]) => matters).map(([id, { at, n }]) => ({ id, at, n })).sort((a, b) => b.at.localeCompare(a.at))
}

/** A link says where it leads, without the long rest. Outlook hides the real address in one of its own. times: so many of those were around this one. */
function link(address: string, times = 0): string {
  try {
    const url = new URL(address), real = times < 5 && /\.safelinks\.protection\.outlook\.com$/i.test(url.hostname) && url.searchParams.get('url')
    return real ? link(real, times + 1) : address.length > 60 ? url.hostname : address
  } catch { return '' }
}
/** Without signs that nobody sees, places of pictures and addresses behind words. An address ends before the next one begins, so nobody looks for its end through the whole mail. */
const clean = (text: string) => text.replace(/\r\n?/g, '\n').replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').replace(/\[cid:[^[\]\n]*\]|<(?:https?|mailto|tel):[^<>\n]*>/gi, '')
  .replace(/\bhttps?:\/\/[^\s<>"')\]]*[^\s<>"')\].,;:!?]/gi, address => link(address)).replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim()

const LINE = /^[-_=*\s]*(?:original message|forwarded message|begin forwarded message|הודעה מקורית|הודעה שהועברה|הודעה מועברת|תחילת ההודעה שהועברה)[-_=*:\s]*$/i
const FROM = /^\*?(?:from|מאת)\*?\s*:/i, OTHERS = /(?:^|\n|\s)\*?(?:sent|date|to|cc|subject|נשלח|תאריך|אל|עותק|העתק|נושא)\*?\s*:/gi
/** "On Mon, Dec 21, 2026 at 10:02 AM Omer Cohen <…> wrote:", "בתאריך יום ב׳, 21 בדצמ׳ 2026 ב-10:02 מאת …:", "ב-21 בדצמ׳ 2026, בשעה 10:02, … כתב/ה:". A program can break it into three lines. */
const WROTE = [/^on\s[\s\S]*\d[\s\S]*\bwrote\s*:$/i, /^בתאריך\s[\s\S]*\d[\s\S]*(?:מאת[\s\S]*|כתב(?:\/ה|ה)?\s*):$/, /^ב[-־–\s]*\d[\s\S]*כתב(?:\/ה|ה)?\s*:$/]
const SIGN = /^\s*>/
/** How many lines the head of an older message has here. 0: none begins here. */
function head(lines: string[], i: number): number {
  const some = (n: number) => lines.slice(i, i + n).join('\n').trim()
  if (!lines[i] || lines[i].length > 300) return 0
  if (LINE.test(lines[i])) return 1
  if (FROM.test(lines[i])) return (some(6).match(OTHERS) ?? []).length > 1 ? 1 : 0
  return [1, 2, 3].find(n => some(n).length < 500 && WROTE.some(form => form.test(some(n)))) ?? 0
}
/** The words of a message, and the older messages below them, in English and in Hebrew, as Outlook, Gmail and Apple write them. */
export function parted(text: string): { own: string; old: string } {
  const lines = text.split('\n'), begins = lines.findIndex((_, i) => head(lines, i) > 0), at = begins < 0 ? lines.length : begins
  // Where every old line has its sign, an answer can stand between them or below. Without the sign all the rest is old.
  const rest = lines.slice(at), first = rest.findIndex(line => SIGN.test(line)), signed = first >= 0 && first < 9
  const own = [...lines.slice(0, at), ...(signed ? rest.slice(first) : [])].filter(line => !SIGN.test(line)), old = signed ? [...rest.slice(0, first), ...rest.filter(line => SIGN.test(line))] : rest
  while (own.length && /^[-_=\s]*$/.test(own[own.length - 1])) own.pop()
  return { own: own.join('\n').replace(/\n{3,}/g, '\n\n').trim(), old: (begins < 0 ? lines.filter(line => SIGN.test(line)) : old).join('\n').trim() }
}
/** Whether the older message that somebody quotes is in the thread by itself. before: the letters of the messages before this one. */
function isThere(old: string, before: string[]): boolean {
  const lines = old.split('\n').map(line => line.replace(/^[\s>]+/, '')), skip = head(lines, 0) || 1, first = lines.findIndex((line, i) => i >= skip && line !== '' && !/^\*?[\p{L} ]{2,12}\*?\s*:/u.test(line))
  const { own } = parted(first < 0 ? '' : lines.slice(first).join('\n')), long = own.split('\n').map(lettersOf).filter(line => line.length >= 12).slice(0, 4), said = long.length ? long : [lettersOf(own)]
  // A signature or a warning about strangers can be in one copy and not in the other, so half of its first lines are enough.
  return said[0].length < 4 ? before.length > 0 : said.filter(line => before.some(one => one.includes(line.slice(0, 60)))).length * 2 >= said.length
}

/** Letters of one message, of what it quotes, of a thread, of the message that began a long one, and of what is kept of a part that is left out. */
const MOST = { letter: 6000, old: 2500, thread: 20_000, first: 1000, named: 1500 }
/** What is asked often stands at the end, so a long text loses its middle, and what others wrote before loses its end. Of that part stays what names the person, with the three lines or sentences after it: a name can be a heading. */
function cut(text: string, most: number, me: Me, end = Math.floor(most / 3)): string {
  if (text.length <= most) return text
  // A little more on both sides, so that what stands on the edge is whole.
  const rest = text.slice(most - end - 300, text.length - end + 300).split(/\n|(?<=[.!?]) /), hits = rest.map(said => names(said, me)), named = rest.filter((_said, i) => hits.slice(Math.max(0, i - 3), i + 1).includes(true)).join('\n')
  return [short(text, most - end), GAP, ...(named ? [short(named, MOST.named), GAP] : []), ...(end ? [text.slice(-end).replace(/^\S*\s/, '')] : [])].join('\n')
}
const ABOUT = { '': '', invitation: 'an invitation to a meeting', answer: 'an answer to an invitation', notice: 'a notice about a meeting' }
const domain = ({ address }: Person) => address.split('@')[1] ?? ''
/** "RE:", "FW:" and the same in Hebrew. */
const bare = (subject: string) => subject.replace(/^(?:\s*(?:re|fwd?|השב|תשובה|בתשובה|הועבר|העברה)\s*(?:\[\d+\]\s*)?:)+/i, '').replace(/\s+/g, ' ').trim()

/** Whether a mail surely went to very many: a long one from outside to the person alone, without their name, and with two of the signs under its own words. The rest is for the engine, which knows that advertising is no task. */
const wentToMany = ({ from, to, copy }: Message, own: string, me: Me) => own.length > LONG && to.length + copy.length < 2 && !me.addresses.some(address => domain({ name: '', address }) === domain(from))
  && TO_MANY.filter(sign => sign.test(own.slice(-FOOT))).length > 1 && !names(own.replace(/[^\s@]{1,100}@\S{1,200}/g, ' '), me)
/** away: it was deleted or is junk. No engine is told. */
export type ReadLetter = Letter & { away?: true }
/** A thread as it goes to an engine: every message once, from the oldest to the newest, each with what is new in it. null: nobody wrote to the person or named them, or only to very many at once. */
export function threadOf(mail: Message[], me: Me): (Thread & { letters: ReadLetter[] }) | null {
  const once = new Map<string, Message>(), isGone = (one?: Message) => !one || me.away.includes(one.folder)
  // Of two copies the one that was not deleted counts.
  for (const one of [...mail].sort((a, b) => a.at.localeCompare(b.at))) if (isGone(once.get(one.key)) && !(once.has(one.key) && isGone(one))) once.set(one.key, one)
  const all = [...once.values()], known = (who: Person): Person => isMe(who, me) ? { ...who, me: true } : who, before: string[] = [], many: boolean[] = []
  const letters = all.map((one): ReadLetter => {
    const whole = one.kind ? '' : clean(one.whole), said = one.kind ? '' : clean(one.text) || whole, { own, old } = parted(said)
    // What a message quotes is in the thread already. When it is not, the person was added later or got something passed on, and then nothing else tells what it is about.
    const quoted = old || parted(whole).old || (whole.startsWith(said) ? whole.slice(said.length).trim() : ''), needs = quoted !== '' && (!own || !isThere(quoted, before))
    before.push(lettersOf(whole || said)); many.push(wentToMany(one, own, me))
    return {
      key: one.key, at: one.at, mine: isMine(one, me), from: known(one.from), to: one.to.map(known), copy: one.copy.map(known), answerTo: one.answerTo, about: ABOUT[one.kind], file: one.file, web: isOutlook(one.web) ? one.web : '', ...(isGone(one) ? { away: true } : {}),
      text: [cut(own, MOST.letter, me), needs ? cut(quoted, MOST.old, me, 0) : ''].filter(Boolean).join('\n\n')
    }
  })
  // An answer that the mailbox of the person gave by itself is no word of theirs.
  if (!all.some((one, i) => !automatic(one) && (letters[i].mine || !many[i]) && concerns(one, letters[i].text, me))) return null
  // The newest messages keep their words. In a very long thread only the first of the others does.
  let left = MOST.thread
  for (let i = letters.length - 1; i >= 0; i--) {
    letters[i].text = left > 0 ? cut(letters[i].text, Math.max(left, MOST.first), me) : i ? GAP : cut(letters[i].text, MOST.first, me)
    left -= letters[i].text.length
  }
  return { id: all[0].thread, subject: bare(all[0].subject), letters, noted: [] }
}

/** The letters of these threads, with what stands around each mail. */
export const sizeOf = (threads: Thread[]) => threads.reduce((sum, { letters }) => letters.reduce((sum, { text }) => sum + text.length + 100, sum), 0)
/** Threads for one request: few enough that each is read with care, and enough that the rules are not sent for every single one. */
export const SHARE = { threads: 10, letters: 40_000 }
export function shares(threads: Thread[], letters = SHARE.letters): Thread[][] {
  const all: Thread[][] = []
  let size = Infinity
  for (const thread of threads) {
    const long = sizeOf([thread])
    if (size + long > letters || all[all.length - 1].length >= SHARE.threads) { all.push([]); size = 0 }
    all[all.length - 1].push(thread); size += long
  }
  return all
}

/** When the person last wrote to the one who asks, after it was asked. A mail to somebody else, such as a forward, is no answer, and neither is what the calendar sends: "Accept" on an invitation says nothing to a question. */
export function answered({ letters }: Thread, at: number): string {
  const asks = letters[at], who = asks.mine ? asks.to.filter(one => !one.me) : [asks.from, ...asks.answerTo]
  return letters.slice(at + 1).reverse().find(one => one.mine && !one.about && [...one.to, ...one.copy].some(to => who.some(other => same(to, other))))?.at ?? ''
}
/** What the thread itself says about a task whose message is this one. web: the newest mail of somebody else, which is the one to answer. */
export function counted(thread: Thread, at: number, me: Me): Pick<MailTask, 'subject' | 'who' | 'people' | 'domains' | 'asked' | 'answered' | 'moves'> & { web: string } {
  const { letters, subject } = thread, asks = letters[at], called = ({ name, address }: Person) => name || address
  // What the person promised or asked for concerns the one they wrote to.
  const to = [...asks.to, ...asks.copy].filter(one => !one.me), before = letters.slice(0, at).reverse().find(one => !one.mine)?.from
  const who = !asks.mine ? asks.from : before && to.some(one => same(one, before)) ? before : to[0] ?? asks.from
  const others: Person[] = []
  for (const one of letters.flatMap(({ from, to, copy }) => [from, ...to, ...copy])) if (!one.me && called(one) && !others.some(other => same(one, other))) others.push(one)
  const home = new Set(me.addresses.map(address => domain({ name: '', address }))), domains = [...new Set(others.map(domain).filter(Boolean))]
  return {
    subject, who: called(who), people: others.filter(one => !same(one, who)).map(called),
    // Those of other organisations first: they say which customer it is about.
    domains: [...domains.filter(one => !home.has(one)), ...domains.filter(one => home.has(one))],
    // Who accepted an invitation wrote nothing.
    asked: asks.at, answered: answered(thread, at), moves: letters.filter(({ about }) => about !== ABOUT.answer).map(({ at, from, mine }) => ({ at, who: called(from), mine })),
    web: ([...letters].reverse().find(({ mine, about, web }) => !mine && !about && web) ?? letters[letters.length - 1]).web
  }
}

/** Outlook on the web. Its address is moving to cloud.microsoft: https://mc.merill.net/message/MC1188995 */
const OUTLOOK = ['outlook.office.com', 'outlook.office365.com', 'outlook.cloud.microsoft', 'outlook.live.com', 'outlook.office365.us']
export function isOutlook(address: string): boolean {
  try { const { protocol, host, username, password } = new URL(address); return protocol === 'https:' && !username && !password && OUTLOOK.includes(host) } catch { return false }
}
