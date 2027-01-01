import type { AiCall, AiProblem, Table, Turn } from '../ai/contract'
import { line } from '../ai/facts'
import { unknownNumbers } from '../ai/numbers'
import { recent } from '../ai/say'
import { lookingText } from '../ai/words'
import { withTimeout } from '../monthLoader'
import { monthEnd } from '../monthModel'
import { recentMonths } from '../personalInsights'
import { fold } from '../teamView'
import { dig, sortBy, type DigSource, type Sorted } from './dig'
import { wrongSheet, wrongView } from './fit'
import { LOOKS, type Dig, type FileAsk, type Page, type Shown, type ThoughtAnswer, type View } from './page'
import { plainPage } from './plain'
import { toExcel } from './toExcel'

// One question, from the words of the person to a page. The engine looks, sorts and looks again, until it knows enough to put the page
// together. Whatever it says is checked against the tables of the app before anybody sees it.

/** A conversation. It belongs to one day: "yesterday" means another day tomorrow. */
export type Talking = { turns: Turn[]; tables: Table[]; sorted: Sorted | null; day: string; /** No engine was asked yet, so what most questions begin with is still to come. */ bare?: true }
/** poor: nothing of the answer could be used, and this is what the app makes of the last table that was looked up for it. */
export type Said = { kind: 'page'; shown: Shown; poor?: true } | { kind: 'ask'; question: string; choices: string[] } | { kind: 'log'; text: string }
export type Thinking = {
  /** What the engine has to know from the beginning (about.ts). */
  about: string
  think: (call: AiCall) => Promise<ThoughtAnswer>
  source: DigSource
  /** The month that the person looks at, YYYY-MM. */
  month?: string
  /** What is no longer as it was at the last question: only the tasks of the mail, or anything else. */
  changed?: 'mail' | 'all' | null
  /** What is happening right now, for the person. */
  doing: (words: string) => void
  current: () => boolean
}

export const NO_DIG: Dig = { about: 'reports', from: '', to: '', versusFrom: '', versusTo: '', customers: [], projects: [], tasks: [], people: [], words: '', by: '', split: '', groups: [], only: '', list: false, calc: [] }
/** So many tables are there before the first question (firstLooks). */
export const FIRST = 4
/** What most questions begin with. It is there before the engine is asked, so that it can answer many of them at once. */
function firstLooks(today: string, month: string): Dig[] {
  const from = `${month}-01`, end = monthEnd(month), to = end < today ? end : today, months = recentMonths(month)
  return [
    { ...NO_DIG, from, to, by: 'customer' },
    { ...NO_DIG, from: `${months[months.length - 1]}-01`, to, by: 'month' },
    { ...NO_DIG, about: 'days', from, to, only: 'gaps', list: true },
    { ...NO_DIG, about: 'findings', from, to }
  ]
}
const NO_FILE = 'The person asks for an Excel file and the page has none. The app makes it: say in "file" which tables go into it.'
const PATIENCE = 8000
/** What is read, when the engine does not say it itself. */
const READS = { meetings: 'Reading the calendar…', team: 'Reading the team…', caps: 'Reading the hour budgets…', threads: 'Reading the comments…', mail: 'Reading the tasks from the mail…', findings: 'Looking for what stands out…' }
function readsText(look: Dig[], today: string): string {
  const dated = look.flatMap(one => (one.about === 'reports' || one.about === 'days' ? [{ ...one, about: 'reports' as const, by: '' as const }] : [])), other = look[0]?.about as keyof typeof READS | undefined
  return dated.length ? lookingText(dated, today) : other ? READS[other] : 'Sorting…'
}

/** Stands in the place of a table that is no longer true, so that the others keep their numbers. */
const GONE: Table = { title: '', head: [], rows: [], total: [], notes: [] }
const isMail = ({ data }: Table) => Boolean(data?.mail || data?.keys?.some(({ of }) => of === 'mail'))
/** The conversation without its old tables. No row of them stands in it any more, so nobody can take a number from there. */
function without({ turns, tables, ...talk }: Talking, isOld: (table: Table) => boolean): Talking {
  const old = tables.map(isOld), isGone = (row: string) => old[Number(/^\{"table":(\d+),/.exec(row)?.[1] ?? 0) - 1]
  return {
    ...talk, tables: tables.map((table, i) => (old[i] ? GONE : table)),
    turns: turns.map(turn => (turn.from === 'app' ? { ...turn, text: turn.text.split('\n').filter(row => !isGone(row)).join('\n') || 'These tables are gone.' } : turn))
  }
}
const CHANGED = 'The data has changed since this conversation began. A table whose rows do not stand in it any more is gone: look it up again when you need it.'

/** As short as it can be: what is empty is left out. */
const short = (value: unknown): unknown => Array.isArray(value) ? value.map(short) : value instanceof Object
  ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, short(item)]).filter(([, item]) => item !== '' && item !== 0 && item !== false && !(Array.isArray(item) && !item.length))) : value
/** What an engine puts into categories. Then each row has its number in front, so that nobody has to count them. */
const SORTED = ['customer', 'project', 'task', 'person', 'hour', 'thread', 'mail'], isNumbered = ({ data }: Table) => data?.keys?.length === 1 && SORTED.includes(data.keys[0].of)
function numbered({ data, ...table }: Table) {
  const { head, rows, total } = table
  return !isNumbered({ data, ...table }) ? table : { ...table, head: ['No.', ...head], rows: rows.map((row, i) => [String((data?.skipped ?? 0) + i + 1), ...row]), total: total.length ? ['', ...total] : [] }
}
/** An engine can name a row by the number in front of it. For everybody else it has its name. */
function named(page: Page, tables: Table[]): Page {
  const views = page.views.map(view => {
    const table = view.as === 'numbers' ? tables[view.table - 1] : undefined
    if (view.as !== 'numbers' || !table || !isNumbered(table)) return view
    const nameOf = (row: string) => (/^\d+$/.test(row) && !table.rows.some(([name]) => name === row) && table.rows[Number(row) - 1 - (table.data?.skipped ?? 0)]?.[0]) || row
    return { ...view, figures: view.figures.map(figure => ({ ...figure, row: nameOf(figure.row) })) }
  })
  return { ...page, views }
}
/** Tables for the engine: as they are read, with the fields that a view can name. */
export const printed = (tables: Table[], first: number) =>
  tables.map((table, i) => line(JSON.stringify({ table: first + i, ...numbered(table), ...(table.data ? { fields: Object.fromEntries(table.data.fields.map(({ name, kind }) => [name, kind])) } : {}) }))).join('\n')

/** Every word on a page that could hold a number. A next question may name any. */
const wordsOf = (view: View) => [
  view.title, view.note, ...(view.as === 'text' ? [view.text] : view.as === 'numbers' ? view.figures.map(({ name }) => name)
    : view.as === 'chart' ? view.lines.flatMap(({ at, text }) => (/\d/.test(at) ? [at, text] : [text])) : [])
]
const HEBREW = /[א-ת]/, wordsIn = (text: string) => text.match(/\p{L}+/gu) ?? []
/** A word with a capital is a name, except the first one. */
const isHebrew = (text: string) => { const words = wordsIn(text), own = words.filter(word => HEBREW.test(word)).length; return own > 0 && own >= words.filter((word, i) => !HEBREW.test(word) && (!i || word === word.toLowerCase())).length }
/**
 * In which language to answer. The tables are full of names in both, so a small model that reads Hebrew names answers an English question
 * in Hebrew. A name alone says nothing about it, nor does "only Acme": then the question before counts. said: what the person said.
 */
export function tongue(said: string[], tables: Table[] = []): string {
  const isName = (text: string) => tables.some(({ rows }) => rows.some(row => row.some(cell => fold(cell) === fold(text))))
  const last = [...said].reverse().find(text => (HEBREW.test(text) || wordsIn(text).length > 2) && !isName(text)) ?? said.at(-1) ?? ''
  return isHebrew(last)
    ? 'The question is in Hebrew, and so is every word that you write, except names and a text that is asked for in another language.'
    : 'The question is not in Hebrew. Write every word in the language of the question, also titles, "next" and the names of categories, except names and a text that is asked for in another language.'
}
const goneText = (number: number) => `Table ${number} is gone, because the data has changed. Look it up again.`
const notFound = (numbers: string[]) => `Not in the tables: ${numbers.slice(0, 6).map(number => `"${number}"`).join(', ')}.`
/** What is wrong with a page, in words for the engine, or ''. */
export function wrongPage({ say, views, file }: Page, tables: Table[], said: string[]): string {
  const wrong = views.flatMap((view, i) => {
    const why = view.as !== 'text' && tables[view.table - 1] === GONE ? goneText(view.table) : wrongView(view, tables)
    return why ? [`View ${i + 1}: ${why}`] : []
  })
  const sheets = (file?.sheets ?? []).flatMap((sheet, i) => {
    const why = tables[sheet.table - 1] === GONE ? goneText(sheet.table) : wrongSheet(sheet, tables)
    return why ? [`Sheet ${i + 1} of the file: ${why}`] : []
  })
  const numbers = unknownNumbers([say, ...views.flatMap(wordsOf), ...(file ? [file.name, ...file.sheets.map(({ name }) => name)] : [])], tables, said)
  return [...wrong, ...sheets, ...(numbers.length ? [`${notFound(numbers)} Write every number as it stands in a table, or look it up.`] : [])].join('\n')
}
/** A question may name any number. What is told before it is held against the tables like an answer. */
const wrongAsk = (text: string, tables: Table[], said: string[]) => unknownNumbers([text.replace(/[^.!?\n]*\?/g, '')], tables, said)
/** Without the sentences that have an unknown number. */
const sure = (text: string, tables: Table[], said: string[], isFree = (_sentence: string) => false) => text.split('\n')
  .map(row => row.split(/(?<=[.!?])\s+/).filter(sentence => isFree(sentence) || !unknownNumbers([sentence], tables, said).length).join(' ')).filter((row, i, all) => row || all[i - 1]).join('\n').trim()

/** What a person can choose is no statement. But an amount beside its name is one, so without a table it goes: "Everything, 412:30". */
const offered = (choice: string, tables: Table[], said: string[]) =>
  unknownNumbers([choice], tables, said).length ? choice.replace(/^(.*?\p{L}{2}.*?)(?:[,;]\s*|:\s+|\s[–—-]\s|\s*\().*\d.*$/u, '$1').trim() : choice

/** Factors that everybody knows, between hours, days, weeks, months and percents, or for the mean of two or three. */
const FACTORS = [0, 1, 2, 3, 7, 12, 24, 60, 100, 1000]
/** The numbers in a formula that nobody named. What comes of them would look like an amount that the app knows. */
export function unnamed(how: string, tables: Table[], said: string[]): string[] {
  const numbers = how.replace(/\[[^\]]*\]/g, ' ').match(/\d[\d,]*(?::\d\d|\.\d+)?|\.\d+/g) ?? []
  return numbers.filter(text => {
    const value = Number(text.replace(/,/g, '')), percent = (part: number) => `${Math.round(part * 10_000) / 100}%`, isNew = (way: string, from: Table[]) => unknownNumbers([way], from, said).length > 0
    if (Number.isNaN(value)) return isNew(text, tables)
    // 0.15 and 1.15 can be the 15% that the person named. The share of some customer is no reason for them.
    return !FACTORS.includes(value) && isNew(String(value), tables) && isNew(percent(value), []) && isNew(percent(Math.abs(value - 1)), [])
  })
}

/** The name of what is computed stands above a column and the name of a group in its rows, and from then on their numbers would be known. "Mean of 6 months" can stand there. */
const claimed = (name: string, tables: Table[], said: string[]) => unknownNumbers([name], tables, said).filter(text => /%|:\d\d|\d{3}/.test(text) && !/^(?:19|20)\d\d$/.test(text))

/** The page without what is wrong with it: a sentence with an unknown number goes, and a view that cannot be drawn becomes one that can. */
export function mended({ say, views, next, file }: Page, tables: Table[], said: string[]): Page {
  const known = (text: string) => sure(text, tables, said), sheets = (file?.sheets ?? []).filter(sheet => !wrongSheet(sheet, tables)).map(sheet => ({ ...sheet, name: known(sheet.name) }))
  return {
    say: known(say), next, ...(file && sheets.length && { file: { name: known(file.name), sheets } }),
    views: views.flatMap((view): View[] => {
      const whole = { ...view, title: known(view.title), note: known(view.note) }
      if (whole.as === 'text') { const text = known(whole.text); return text || whole.title ? [{ ...whole, text }] : [] }
      if (whole.as === 'numbers') whole.figures = whole.figures.map(figure => ({ ...figure, name: known(figure.name) || (/^(?:total)?$/i.test(figure.row) ? figure.field : figure.row) }))
      if (whole.as === 'chart') whole.lines = whole.lines.filter(({ at, text }) => !unknownNumbers(/\d/.test(at) ? [at, text] : [text], tables, said).length)
      const table = tables[whole.table - 1]
      return !wrongView(whole, tables) ? [whole] : table?.rows.length ? plainPage(table, whole.table, '', said.at(-1)).views.slice(0, 1) : []
    })
  }
}

/** The file of a page when nobody said what goes into it: what its views show, or else the last table. here: where the tables of its question begin. null: there is nothing in it. */
export function fileOf({ views }: Page, tables: Table[], here: number): FileAsk | null {
  const shown = [...new Set(views.flatMap(view => (view.as === 'text' ? [] : [view.table])))], last = tables.map(({ rows }, i) => i >= here && rows.length > 0).lastIndexOf(true) + 1
  const sheets = (shown.length ? shown : [last]).map(table => ({ name: '', table, as: 'table' as const })).filter(sheet => !wrongSheet(sheet, tables))
  return sheets.length ? { name: '', sheets } : null
}

/** A page that the app made by itself. It belongs to the conversation, too: "as a pie" is about it. */
export function alone(last: Talking | null, question: string, table: Table, page: (at: number) => Page, today: string): Talking {
  const talk: Talking = last ?? { turns: [], tables: firstLooks(today, today.slice(0, 7)).map(() => GONE), sorted: null, day: today, bare: true }, at = talk.tables.length + 1
  const turns: Turn[] = [
    { from: 'person', text: question }, { from: 'app', text: printed([table], at) }, { from: 'engine', text: JSON.stringify(short({ kind: 'page', ...page(at) })) }
  ]
  return { ...talk, tables: [...talk.tables, table], turns: [...talk.turns, ...turns] }
}

export async function think(question: string, last: Talking | null, { about, think: ask, source, month, changed, doing, current }: Thinking): Promise<{ said: Said; talk: Talking } | { problem: AiProblem }> {
  const { today } = source, before = last?.day === today ? last : null
  let { turns, tables, sorted }: Omit<Talking, 'day'> = !before ? { turns: [], tables: [], sorted: null } : changed ? without(before, changed === 'mail' ? isMail : () => true) : before
  const say = (from: Turn['from'], text: string) => { turns = [...turns, { from, text }] }
  const done = (said: Said) => ({ said, talk: { turns, tables, sorted, day: today } })
  const page = (made: Page, poor?: true) => done({ kind: 'page', shown: { question, page: made, tables }, ...(poor ? { poor } : {}) })

  if (!before || before.bare || changed === 'all') {
    // They take the place of the old ones, so an earlier page that is asked for in another form has its table with the numbers of now.
    const first = await withTimeout(dig(firstLooks(today, month ?? today.slice(0, 7)), source, null), PATIENCE).catch(() => [])
    if (!current()) return { problem: 'stopped' }
    tables = [...first, ...tables.slice(first.length)]
    const words = [changed === 'all' ? CHANGED : '', first.length ? `These tables are here already.\n${printed(first, 1)}` : ''].filter(Boolean).join('\n')
    turns = [...(words ? [{ from: 'app' as const, text: words }] : []), ...(turns[0]?.from === 'app' ? turns.slice(1) : turns)]
  }
  else if (changed && tables.some((table, i) => table !== before.tables[i])) say('app', 'The tasks of the mail have changed. Look them up again when you need them.')
  const start = turns[0]?.from === 'app' ? turns.slice(0, 1) : [], here = tables.length
  /** What the app makes of the last table that was looked up for this question. Another one would be the answer to something else. */
  const plain = () => { const at = tables.map(({ rows }, i) => i >= here && rows.length > 0).lastIndexOf(true); return at < 0 ? null : page(plainPage(tables[at], at + 1, '', question), true) }
  say('person', question)
  for (let looks = 0, told = false; ;) {
    const latest = recent(turns.slice(start.length)), got = await ask({ facts: about, turns: [...start, ...latest, { from: 'app', text: tongue(turns.filter(({ from }) => from === 'person').map(({ text }) => text), tables) }] })
    if (!current()) return { problem: 'stopped' }
    if ('problem' in got) return got
    const { thought } = got, said = turns.filter(({ from }) => from === 'person').map(({ text }) => text)
    say('engine', JSON.stringify(short(thought.kind === 'page' ? { kind: 'page', ...thought.page } : thought)))
    if (thought.kind === 'log') return done({ kind: 'log', text: question })
    if (thought.kind === 'ask') {
      const { text } = thought, choices = [...new Set(thought.choices.map(choice => offered(choice, tables, said)))]
      const wrong = wrongAsk(text, tables, said), left = wrong.length ? sure(text, tables, said, sentence => sentence.endsWith('?')) : text
      if (!wrong.length || told) return left ? done({ kind: 'ask', question: left, choices }) : { problem: 'form' }
      told = true
      say('app', `${notFound(wrong)} Ask again without them.`)
      continue
    }
    if (thought.kind === 'look') {
      if (looks++ === LOOKS) return plain() ?? { problem: 'form' }
      doing(thought.doing || readsText(thought.look, today))
      const notes: string[] = []
      for (const sorting of thought.sort) {
        const unknown = sorting.groups.flatMap(({ name }) => claimed(name, tables, [...said, about]))
        const now = unknown.length ? `"${sorting.name}" is not used, because nobody named ${unknown.join(' and ')}. Name the groups without it.` : sortBy(sorting, tables)
        if (typeof now === 'string') notes.push(now)
        else sorted = now
      }
      if (thought.sort.length && !notes.length && !thought.look.length) notes.push('Sorted. Look again with by group.')
      const look = thought.look.map(one => ({
        ...one, calc: one.calc.filter(({ name, how }) => {
          const unknown = [...unnamed(how, tables, [...said, about]), ...claimed(name, tables, [...said, about])]
          if (unknown.length) notes.push(`"${name}" is left out, because nobody named ${unknown.join(' and ')}. When only the person can know it, ask.`)
          return !unknown.length
        })
      }))
      const found = look.length ? await dig(look, source, sorted, tables) : []
      if (!current()) return { problem: 'stopped' }
      const first = tables.length + 1
      tables = [...tables, ...found]
      say('app', [...notes, printed(found, first), looks === LOOKS ? 'This was the last look. Put the page together now.' : ''].filter(Boolean).join('\n'))
      continue
    }
    const answer = named(thought.page, tables), isFileMissing = !answer.file && Boolean(toExcel(question)?.sure)
    const wrong = [wrongPage(answer, tables, said), isFileMissing ? NO_FILE : ''].filter(Boolean).join('\n')
    if (!wrong) return page(answer)
    if (told) {
      const made = mended(answer, tables, said), file = made.file ?? (answer.file || isFileMissing ? fileOf(made, tables, here) : null), whole = { ...made, ...(file && { file }) }
      return whole.say || whole.views.length || file ? page(whole) : plain() ?? { problem: 'form' }
    }
    told = true
    say('app', `${wrong}\nGive the page again.`)
  }
}
