import dayjs from 'dayjs'
import { answerAlone } from '../ai/alone'
import type { AiProblem, EngineId, Query } from '../ai/contract'
import { tellsHours } from '../ai/plain'
import { patient } from '../ai/say'
import { lookingText, problemText, readingText } from '../ai/words'
import { monthEnd, monthTitle } from '../monthModel'
import type { Route } from '../smartLog'
import { aboutText } from './about'
import { dig, type DigSource } from './dig'
import { excelOf } from './file'
import type { ExcelFile, Page, Shown } from './page'
import { plainPage } from './plain'
import { alone as toldAlone, fileOf, FIRST, NO_DIG, think, type Talking } from './think'
import { excelQuery, namesFile, toExcel } from './toExcel'

// The questions on the screen of Botti. They only read: what turns out to be a report is left to Smart Log.

/** What questions are answered from, each part under its name: every month, the calendar, the tasks of the mail. undefined: it is not there right now. */
export type Seen = Readonly<Record<string, unknown>>
/** A conversation, with what its tables were made from. */
type Talk = Talking & { seen: Seen }
export type Asking = {
  /** What stands in the field. */
  text: string
  busy: boolean
  /** What happened for this question until now: "Reading November…". The last one is still going on. */
  steps: string[]
  shown: Shown | null
  /** The pages before it, newest first. */
  before: Shown[]
  /** The engine asks back. The next text is the answer to it. of: what the person has said about this until now. */
  ask: { of: string[]; question: string; choices: string[] } | null
  /** Why there is no answer, or none of an engine. */
  without: string
  /** These words tell of work that was done. Smart Log reads them. */
  report: string
  talk: Talk | null
}
/** Where the file of an answer is. id: with it the app finds it again. gone: it was there, and now it is not. */
export type Kept = { state: 'saving' | 'failed' } | { state: 'saved' | 'gone'; id: string; name: string }
const NOTHING: Asking = { text: '', busy: false, steps: [], shown: null, before: [], ask: null, without: '', report: '', talk: null }
const KEPT = 8

export type AskSource = {
  engine: EngineId | null
  /** The tasks and customers that a question can name. */
  routes: Route[]
  /** The data. doing: for what takes longer and is not said by the question itself, such as reading the comments. */
  look: (doing: (words: string) => void) => DigSource
  /** The question is gone before its answer: whatever still waits for it does not have to. */
  leave?: () => void
  /** As it is at the moment of the call. */
  seen: () => Seen
  /** The month in the header, YYYY-MM. */
  month: string
  /** The customers with reports, most hours first. */
  customers: string[]
}

const ASKS = /\?|^(?:כמה|מה|מי|איך|למה|מתי|איפה|אילו|איזה|איזו|האם|תרא[הי]|how|what|who|when|where|why|which|show|compare)(?!\p{L})/iu
/** What was typed while the engine waits for an answer is one, unless it looks like a question of its own. */
const answers = ({ choices }: NonNullable<Asking['ask']>, text: string) => choices.includes(text) || (!ASKS.test(text))

/** An engine reads this like any other question. Without one the app knows the answer as well, for the month in the header. */
const STANDS_OUT = /^(?:what(?:['’]?s|\s+is)?\s+(?:stands?\s+out|unusual|odd)|(?:is\s+there\s+)?anything\s+(?:unusual|odd)|מה\s+(?:בולט|בלט|חריג|יוצא\s+דופן)|יש\s+(?:משהו|דברים)\s+(?:חריג(?:ים)?|בולט(?:ים)?|יוצאי?\s+דופן))(\s+(?:this\s+month|החודש|בחודש\s+הזה))?\s*[?.!]*$/iu

/** The time of day in steps of five minutes. The facts stay the same text for so long, and a service can take them out of its cache. */
const clockNow = () => { const now = dayjs(); return now.subtract(now.minute() % 5, 'minute').format('HH:mm') }
const isSame = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
/** What is no longer as it was. A part that is not there right now, or was not there then, tells nothing. */
function changedIn(was: Seen, now: Seen): 'mail' | 'all' | null {
  const parts = Object.keys(now).filter(part => was[part] != null && now[part] != null && !isSame(was[part], now[part]))
  return !parts.length ? null : parts.every(part => part === 'mail') ? 'mail' : 'all'
}
/** What the next question is held against. A part that is just being read again keeps what it was, unless all tables are new. */
const seenIn = (was: Seen, now: Seen, changed: 'mail' | 'all' | null): Seen =>
  changed === 'all' ? now : { ...was, ...Object.fromEntries(Object.entries(now).filter(([, value]) => value != null)) }

/** "Log it" says where the words belong, and nothing about the work. */
const ONLY_LOGS = /^(?:(?:yes|please|כן|בבקשה)[\s,]*)?(?:(?:log|report|save|record|add|enter)(?:\s+(?:it|this|that|them|my|the|a|new|hours|work|report))*|[לת]?(?:דווח|רשום)(?:\s+(?:לי|את|זה|אותו|דיווח|שעות))*|דיווח(?:\s+(?:שעות|חדש))?)?[.!]?$/i

export type AskStore = ReturnType<typeof createAsk>
/** Lives beside the screen, so that another tab or a hidden window loses neither the page nor a question that is on its way. */
export function createAsk() {
  let state = NOTHING, turn = 0, leave: AskSource['leave']
  /** What was said until a page was there: the next question is about the page that stands in front. */
  const talks = new WeakMap<Shown, Talk>(), made = new WeakMap<Shown, Seen>(), files = new WeakMap<ExcelFile, Kept>()
  const listeners = new Set<() => void>()
  const set = (patch: Partial<Asking>) => {
    state = { ...state, ...patch }
    listeners.forEach(tell => tell())
  }
  /** The pages behind this one, each question once. */
  const behind = (shown: Shown | null) => [...(state.shown ? [state.shown] : []), ...state.before]
    .filter(({ question }, i, all) => question !== shown?.question && all.findIndex(one => one.question === question) === i).slice(0, KEPT)
  const show = (shown: Shown, seen: Seen, talk: Talk | null, without = '') => {
    if (talk) talks.set(shown, talk)
    made.set(shown, seen)
    set({ busy: false, steps: [], ask: null, text: '', without, shown, talk, before: behind(shown) })
    // They asked for the file in words, so it is saved with the answer, and never again when the answer comes back. One that only the engine wanted waits for a press.
    if (shown.file && namesFile(shown.question)) void save(shown.file)
  }
  const mark = (file: ExcelFile, kept: Kept | undefined) => { if (kept) files.set(file, kept); else files.delete(file); set({}) }
  /** choose: with the window for saving. A phone saves only what somebody presses for, so there nothing happens by itself. */
  async function save(file: ExcelFile, choose = false) {
    const { saveDownload, saveExport } = window.hrs ?? {}, was = files.get(file), { name, content } = file
    if (!saveDownload) return choose ? saveExport({ defaultPath: name, content, format: 'xlsx', encoding: 'base64' }).then(() => mark(file, undefined), () => mark(file, { state: 'failed' })) : undefined
    if (was?.state === 'saving') return
    mark(file, { state: 'saving' })
    const got = await saveDownload({ name, content, ...(choose && { choose }) }).catch(() => undefined)
    mark(file, got ? { state: 'saved', ...got } : got === null ? was : { state: 'failed' })
  }
  /** What is on its way comes too late from now on. */
  const end = () => {
    turn++
    if (!state.busy) return
    void window.hrs?.ai?.stop('think').catch(() => {})
    leave?.()
  }
  const store = {
    get: () => state,
    subscribe(tell: () => void) {
      listeners.add(tell)
      return () => { listeners.delete(tell) }
    },
    /** undefined: nothing was saved by itself, as on a phone. */
    fileAt: (file: ExcelFile) => files.get(file),
    saveAs: (file: ExcelFile) => save(file, true),
    async openFile(file: ExcelFile, where?: 'folder') {
      const kept = files.get(file)
      if (kept?.state !== 'saved' || await window.hrs.openDownload?.(kept.id, where).catch(() => false)) return
      mark(file, { ...kept, state: 'gone' })
    },
    write(text: string) { set({ text, report: '' }) },
    /** Something was reported or changed since the page in front was made. What was ticked in the mail stands on the page itself. */
    isOld(seen: Seen) { return changedIn((state.shown && made.get(state.shown)) ?? {}, seen) === 'all' },
    async ask(typed: string, { engine, routes, look, month, customers, seen, leave: gone }: AskSource) {
      const text = typed.trim()
      if (!text) return
      const { ask: asked } = state, said = [...(asked && answers(asked, text) ? asked.of : []), text]
      end()
      leave = gone
      const now = turn, current = () => now === turn, reading = engine ? [readingText(engine)] : []
      // The first step takes the place of "Claude is reading…".
      const doing = (words: string) => {
        const { steps } = state
        if (current() && words !== steps[steps.length - 1]) set({ steps: [...(steps === reading ? [] : steps), words] })
      }
      set({ text, busy: true, steps: reading, without: '', report: '' })
      // The day of the data, which is the one in Israel wherever this computer is.
      const data = look(doing), then = seen(), { today } = data
      // A conversation belongs to one day, and so does what it was held against.
      const last = state.talk?.day === today ? state.talk : null, changed = last && changedIn(last.seen, then)
      let without = ''
      /** The page with its file. What cannot be made is said, and the rest of the answer stays. */
      const withFile = async (shown: Shown): Promise<[shown: Shown, problem: string]> => {
        if (!shown.page.file) return [shown, '']
        doing('Making the Excel file…')
        return excelOf(shown.page.file, shown.tables, data, current).then((file): [Shown, string] => [{ ...shown, file }, ''], () => [shown, 'The Excel file could not be made'])
      }
      if (engine) {
        const got = await aboutText(data, { time: clockNow(), month, customers })
          .then(about => think(text, last, { about, source: data, month, changed, current, doing, think: patient(call => window.hrs.ai!.think(call), current) }))
          .catch((): { problem: AiProblem } => ({ problem: 'form' }))
        if (!current()) return
        if ('said' in got) {
          // The question itself reads the new mail. Whatever is saved while it runs is newer than its tables.
          const { said: next } = got, talk = { ...got.talk, seen: seenIn(last?.seen ?? {}, { ...then, mail: seen().mail }, changed) }
          // The page is about the question with what was answered to it, not about "Both" alone.
          if (next.kind === 'page') {
            const [shown, problem] = await withFile({ ...next.shown, question: said.join(' · ') })
            return current() ? show(shown, then, talk, next.poor ? problemText('form', engine) : problem) : undefined
          }
          if (next.kind === 'ask') return set({ busy: false, steps: [], text: '', talk, ask: { of: said, question: next.question, choices: next.choices } })
          // A report belongs to Smart Log, with all that was said about it. The conversation here goes on without it.
          return set({ busy: false, steps: [], ask: null, report: [...(asked?.of ?? []), text].filter((one, i) => !i || !ONLY_LOGS.test(one)).join(' ') })
        }
        without = `No answer: ${problemText(got.problem, engine)}`
      }
      const tableOf = async (query: Query) => (await dig([{ ...query, split: '', groups: [], calc: [] }], data, null))[0]
      const wants = toExcel(text), front = state.shown, aloneText = () => without.replace(/^No answer/, 'Answered without AI')
      if (wants && !wants.rest && front) {
        // An answer without a table of its own says nothing about which one was meant.
        const file = front.page.file ?? fileOf(front.page, front.tables, front.tables.length > 1 ? FIRST : 0)
        if (file) {
          const [shown, problem] = await withFile({ question: text, of: front.of ?? front.question, page: { say: '', views: [], next: [], file }, tables: front.tables })
          return current() ? show(shown, made.get(front) ?? then, state.talk, aloneText() || problem) : undefined
        }
      }
      const excel = wants && (wants.rest || !front) ? excelQuery(wants.rest || monthTitle(month), today, routes) : null
      if (excel) {
        doing(lookingText([excel.look], today))
        const table = await tableOf(excel.look).catch(() => null)
        if (!current()) return
        if (table?.rows.length) {
          const page = (at: number): Page => ({ say: '', views: [], next: [], file: { name: '', sheets: [{ name: '', table: at, as: excel.as }] } })
          const [shown, problem] = await withFile({ question: text, page: page(1), tables: [table] })
          return current() ? show(shown, then, { ...toldAlone(last, text, table, page, today), seen: last && changed ? last.seen : then }, aloneText() || problem) : undefined
        }
        if (table) return show({ question: text, page: plainPage(table, 1, '', text), tables: [table] }, then, null, aloneText())
      }
      const out = STANDS_OUT.exec(text), isOut = !!out && (!out[1] || month === today.slice(0, 7))
      if (isOut) doing('Looking for what stands out…')
      const alone = await (isOut ? dig([{ ...NO_DIG, about: 'findings', from: `${month}-01`, to: monthEnd(month) }], data, null).then(([table]) => ({ table, text: '' }))
        : answerAlone(text, { today, routes, tableOf, doing: queries => doing(lookingText(queries, today)) })).catch(() => null)
      if (!current()) return
      if (alone && 'table' in alone && alone.table) {
        const { table, text: words } = alone
        // The next question can be about this page. While the tables before it are old, they are held against what they were made from.
        const talk = { ...toldAlone(last, text, table, at => plainPage(table, at, words, text), today), seen: last && changed ? last.seen : then }
        return show({ question: text, page: plainPage(table, 1, words, text), tables: [table] }, then, talk, aloneText())
      }
      const report = !alone && tellsHours(text) ? text : ''
      set({ busy: false, steps: [], report, without: without || (report ? '' : 'Not understood without AI') })
    },
    /** Cancel. What stood there before is there again, also a question of the engine. */
    stop() {
      end()
      set({ busy: false, steps: [] })
    },
    /** The person does not answer the engine. What stood there before is there again. */
    leave() { set({ ask: null, without: '', report: '', talk: (state.shown && talks.get(state.shown)) ?? null }) },
    /** An earlier page stands in front again. */
    reopen(shown: Shown) { set({ shown, talk: talks.get(shown) ?? null, ask: null, without: '', before: behind(shown) }) },
    close() { set({ shown: null, ask: null, without: '', report: '', talk: null, before: behind(null) }) },
    /** Another person signed in, or nobody is. */
    forget() {
      end()
      set(NOTHING)
    }
  }
  return store
}
