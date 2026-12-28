import { expect, test } from '@playwright/test'
import { FORM, readStep } from '../../src/ai/prompt'
import { NEW_TALK, talk } from '../../src/ai/talk'
import { LOOKS, type AiAnswer, type Step, type Table, type Turn } from '../../src/ai/contract'

// The conversation with an engine, without an engine: what is asked, what is looked up on the way, and when it ends.
const step = (more: Partial<Step>): Step => ({ kind: 'answer', text: '', choices: [], table: 0, look: [], rows: [], edits: [], ...more })
const query = { about: 'reports' as const, from: '2026-12-01', to: '2026-12-31', versusFrom: '', versusTo: '', customers: [], projects: [], tasks: [], people: [], words: '', by: 'customer' as const, only: '' as const, list: false }
const table = (title: string): Table => ({ title, head: ['Customer', 'Hours'], rows: [['Acme', '37:30']], total: ['', '37:30'], notes: [] })
function engine(...answers: AiAnswer[]) {
  const heard: Turn[][] = []
  return { heard, turn: async ({ turns }: { turns: Turn[] }) => { heard.push(turns); return answers.shift() ?? { problem: 'busy' as const } } }
}
const way = { facts: '', look: async () => [table('December')], wrong: () => '', current: () => true }

test('a question is looked up first, and the tables are counted over the whole conversation', async () => {
  const one = engine({ step: step({ kind: 'look', look: [query] }) }, { step: step({ text: 'Acme: 37:30', table: 1 }) })
  const first = await talk('How much for Acme?', NEW_TALK, { ...way, turn: one.turn })
  expect(first).toMatchObject({ step: { kind: 'answer', table: 1 }, talk: { tables: [{ title: 'December' }] } })
  expect(one.heard.map(turns => turns.map(turn => turn.from))).toEqual([['person'], ['person', 'engine', 'app']])
  const two = engine({ step: step({ kind: 'look', look: [query] }) }, { step: step({ text: 'The same', table: 2 }) })
  const next = await talk('And in November?', first.talk, { ...way, turn: two.turn })
  expect(JSON.parse(next.talk.turns.at(-2)!.text)[0]).toMatchObject({ table: 2, title: 'December' })
  expect(two.heard[0].map(turn => turn.text)[0]).toBe('How much for Acme?')
})

test('no mail address and no mark of a shared task leaves with a table', async () => {
  const one = engine({ step: step({ kind: 'look', look: [query] }) }, { step: step({ text: 'Done' }) })
  const found = { ...table('December'), rows: [['Mail to dana@example.invalid about 12 [HRS-PM:0a1b2c]', '37:30']] }
  await talk('What did I write?', NEW_TALK, { ...way, look: async () => [found], turn: one.turn })
  const told = one.heard[1].at(-1)!.text
  expect(told).not.toMatch(/@|HRS-PM/)
  expect(JSON.parse(told)[0].rows).toEqual([[expect.stringMatching(/^Mail to about 12\s*$/), '37:30']])
})

test('what cannot be used gets one chance, and a conversation that failed leaves nothing behind', async () => {
  const wrong = (got: Step) => got.text === '99:00' ? '"99:00" is in no table.' : ''
  const good = engine({ step: step({ text: '99:00' }) }, { step: step({ text: '37:30' }) })
  expect(await talk('How much?', NEW_TALK, { ...way, turn: good.turn, wrong })).toMatchObject({ step: { text: '37:30' } })
  expect(good.heard[1].at(-1)).toEqual({ from: 'app', text: '"99:00" is in no table.' })
  const bad = engine({ step: step({ text: '99:00' }) }, { step: step({ text: '99:00' }) })
  expect(await talk('How much?', NEW_TALK, { ...way, turn: bad.turn, wrong })).toEqual({ talk: NEW_TALK, problem: 'form' })
  expect(await talk('How much?', NEW_TALK, { ...way, turn: engine().turn })).toEqual({ talk: NEW_TALK, problem: 'busy' })
})

test('it looks a few times at most, and stops when nobody waits any more', async () => {
  const endless = engine(...Array.from({ length: 20 }, () => ({ step: step({ kind: 'look', look: [query] }) })))
  expect(await talk('Everything?', NEW_TALK, { ...way, turn: endless.turn })).toEqual({ talk: NEW_TALK, problem: 'form' })
  expect(endless.heard).toHaveLength(LOOKS + 1)
  expect(endless.heard.at(-1)!.at(-1)!.text).toContain('last look')
  expect(await talk('How much?', NEW_TALK, { ...way, turn: engine({ step: step({ text: 'late' }) }).turn, current: () => false })).toEqual({ talk: NEW_TALK, problem: 'stopped' })
})

test('only the agreed form is a step', () => {
  expect(readStep(step({ text: 'Hello' }))).toMatchObject({ kind: 'answer' })
  expect(readStep(step({}))).toBeNull()
  expect(readStep(step({ kind: 'report' }))).toBeNull()
  expect(readStep({ ...step({ text: 'x' }), kind: 'delete' })).toBeNull()
  const row = { date: '2026-12-13', from: '09:00', to: '13:30', minutes: 0, task: 't1', customer: '', comment: '', meeting: '', said: 'Acme', guessed: [] }
  expect(readStep(step({ kind: 'report', rows: [row] }))).toMatchObject({ rows: [{ task: 't1' }] })
  expect(readStep(step({ kind: 'report', rows: [{ ...row, date: '13.12' }] }))).toBeNull()
  // Every object names all of its fields as required and allows no other: the strict form of every service.
  const strict = (form: any): boolean => form.type !== 'object' ? !form.items || strict(form.items) : form.additionalProperties === false && Object.keys(form.properties).join() === form.required.join() && Object.values(form.properties).every(strict)
  expect(strict(FORM)).toBe(true)
  // Google refuses an empty word in a list of allowed ones, and Claude can end a list after one item whose last field is a long text.
  const every = (node: any): any[] => [node, ...Object.values(node.properties ?? {}).flatMap(every), ...(node.items ? every(node.items) : [])]
  expect(every(FORM).flatMap(node => node.enum ?? []).filter(word => !word)).toEqual([])
  for (const { items } of every(FORM)) if (items?.properties) expect(Object.keys(items.properties).at(-1)).toMatch(/^(?:list|guessed|task)$/)
  expect(readStep({ ...step({ kind: 'look' }), look: [{ ...query, by: 'none', only: 'none' }] })?.look).toEqual([{ ...query, by: '', only: '' }])
})
