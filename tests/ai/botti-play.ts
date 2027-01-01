import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AiCall } from '../../src/ai/contract'
import { asText } from '../../src/ai/prompt'
import { aboutText } from '../../src/botti/about'
import type { DigSource } from '../../src/botti/dig'
import { findings } from '../../src/botti/findings'
import { createBotti } from '../../src/botti/kept'
import { extrasOf, mattersOf } from '../../src/botti/known'
import { EXAMPLE, FORM, RULES, readThought } from '../../src/botti/rules'
import { think, type Said, type Talking } from '../../src/botti/think'
import type { MonthEntries } from '../../src/monthLoader'
import { recentMonths } from '../../src/personalInsights'
import { TODAY, worldOf } from './botti-world'

// Somebody plays the engine of Botti: a language model that reads exactly what an engine would get, and writes its steps into a folder.
//   node tests/ai/play.mjs <folder>
// question.txt has one question in each line. The first run prints the rules, the facts and the question, and every other one what the app
// answers to the last step. A step goes into answers/<number>.json. After the last page it prints DONE, and shown.json has what a person would see.

const [folder] = process.argv.slice(2), at = (...parts: string[]) => join(folder, ...parts)
const questions = readFileSync(at('question.txt'), 'utf8').split('\n').map(line => line.trim()).filter(Boolean), world = worldOf({ manager: existsSync(at('manager')), bare: existsSync(at('bare')) })
// Matters and findings are made from the months as the screen makes them.
const month = TODAY.slice(0, 7), known = recentMonths(month).reverse(), { place, grouping } = createBotti()
const entries: MonthEntries = Object.fromEntries(await Promise.all(known.map(async key => [key, { state: 'ready' as const, data: await world.month(key), seen: null, made: null, at: 0 }])))
const DOMAINS: Record<string, string> = { 'acme.example': 'Acme', 'galim.example': 'גלים', 'contoso.example': 'Contoso', 'globex.example': 'Globex', 'orchid.example': 'Orchid', 'northwind.example': 'Northwind' }
const source: DigSource = {
  ...world, customerOf: domains => domains.map(domain => DOMAINS[domain]).find(Boolean) ?? '', threads: (from, to) => mattersOf(from, to, world, entries, known, grouping.get),
  findings: async () => findings({ entries, month, today: TODAY, ...await extrasOf(entries, month, world, place) })
}
mkdirSync(at('answers'), { recursive: true })
/** Nothing is written for this call yet. */
class Waiting { constructor(readonly call: AiCall, readonly number: number, readonly wrong = '') {} }
const told: { number: number; kind: string; doing?: string; wrong?: string }[] = []

let calls = 0, talk: Talking | null = null
const said: Said[] = []
const step = (call: AiCall) => {
  const number = ++calls, file = at('answers', `${number}.json`), last = call.turns[call.turns.length - 1]
  if (last.from === 'app' && last.text.endsWith('Give the page again.')) told.push({ number, kind: 'again', wrong: last.text })
  if (!existsSync(file)) throw new Waiting(call, number)
  let value: unknown
  try { value = JSON.parse(readFileSync(file, 'utf8').replace(/^\s*```(?:json)?|```\s*$/g, '')) } catch (error) { throw new Waiting(call, number, `answers/${number}.json is no JSON: ${error instanceof Error ? error.message : error}`) }
  const thought = readThought(value)
  if (!thought) throw new Waiting(call, number, `answers/${number}.json does not have the form of a step. It is in form.json.`)
  told.push({ number, kind: thought.kind, ...(thought.kind === 'look' ? { doing: thought.doing } : {}) })
  return thought
}
const about = await aboutText(source, { time: '15:00', month, customers: ['Contoso', 'Acme', 'Globex', 'גלים', 'Office', 'Northwind', 'Orchid'] })
writeFileSync(at('form.json'), JSON.stringify(FORM, null, 1))
writeFileSync(at('example.json'), JSON.stringify(EXAMPLE))
try {
  for (const question of questions) {
    const got = await think(question, talk, { about, source, month, current: () => true, doing: () => {}, think: async call => ({ thought: step(call) }) })
    if ('problem' in got) { said.push({ kind: 'log', text: `problem: ${got.problem}` }); break }
    said.push(got.said)
    talk = got.talk
  }
  writeFileSync(at('shown.json'), JSON.stringify({ questions, said, told, calls, turns: talk?.turns ?? [] }))
  console.log(`DONE after ${calls} steps.`)
} catch (error) {
  if (!(error instanceof Waiting)) throw error
  const { call, number, wrong } = error, since = call.turns.map(({ from }) => from).lastIndexOf('engine') + 1
  if (wrong) console.log(`${wrong}\nWrite answers/${number}.json again.`)
  else console.log(`${number === 1 ? `${RULES}\n\n${call.facts}\n\n` : ''}${asText(call.turns.slice(number === 1 ? 0 : since))}\n\n(The step goes into ${at('answers', `${number}.json`)})`)
}
if (process.argv.includes('--files')) console.log(readdirSync(folder).join(' '))
