import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Step, StepEdit, StepRow } from '../../src/ai/contract'
import { SENTENCES, TASKS, TODAY, asked, judge, judgeSentences, query, read, writeSentences, type Sentence } from '../ai/sentences'

// The everyday messages of tests/ai/sentences.ts. No engine answers here: what has to come out must itself pass every check of
// the app, and what is wrong must be found. With AI_SENTENCES=<folder> the texts for a real engine are written there and its answers judged.
const step = (more: Partial<Step>): Step => ({ kind: 'report', text: '', choices: [], table: 0, look: [], rows: [], edits: [], ...more })
const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
const hebrew = ({ said }: Sentence) => /[א-ת]/.test(said)

/** Every right answer that a message has, made of what is wanted. */
async function right(sentence: Sentence): Promise<Step[]> {
  const { facts, held } = await asked(sentence), task = (id: string) => [...facts.tasks].find(([, route]) => route.id === id)![0]
  const rows = (lines: string[], said: string) => lines.map((line): StepRow => {
    const { date, from, to, minutes, task: id, open, meeting, comment } = read(line)
    return { date, from, to, minutes: from ? 0 : minutes, task: open ? '' : task(id), customer: open ? TASKS[id][0] : '',
      comment: sentence.guess === 'comment' ? 'Something nicer' : comment, meeting, said, guessed: sentence.guess ? [sentence.guess] : [] }
  })
  const edits = Object.entries(sentence.edit ?? {}).map(([name, line]): StepEdit => {
    const [day, place] = name.split('/'), date = `2026-${day}`, report = [...facts.reports].find(([, report]) => report.date === date && report.at === Number(place) - 1)![0]
    const none = { report, remove: !line, date: '', from: '', to: '', minutes: 0, task: '', comment: '' }
    if (!line) return none
    const want = read(line), was = held.filter(report => report.date === date)[Number(place) - 1], same = want.from === was.from && want.to === was.to
    return { ...none, date: want.date === date ? '' : want.date, from: same ? '' : want.from, to: same ? '' : want.to, minutes: want.from ? 0 : want.minutes, task: want.task === was.task ? '' : task(want.task), comment: want.comment === was.comment ? '' : want.comment }
  })
  const words = (more: string) => (hebrew(sentence) ? 'זה מה שיש: ' : 'This is it: ') + more
  /** Nine hours a day, until there is nothing left of the first task, then the next one. */
  const spread = () => {
    let day = Number(sentence.clear![0].slice(3)), free = 540
    return sentence.sums!.flatMap(sum => {
      const [hours, id] = sum.split(' '), lines: string[] = []
      for (let left = Number(hours.split(':')[0]) * 60; left > 0;) {
        const now = Math.min(left, free)
        lines.push(`12-${day} ${Math.floor(now / 60)}:${String(now % 60).padStart(2, '0')} ${id}`)
        left -= now
        free -= now
        if (!free) { day++; free = 540 }
      }
      return lines
    })
  }
  return [
    ...(sentence.report ? [step({ rows: rows(sentence.sums ? spread() : sentence.report, sentence.said), text: sentence.text ?? '' })] : []),
    ...(sentence.change ? [step({ kind: 'change', rows: rows(sentence.change, '') })] : []),
    ...(sentence.edit ? [step({ kind: 'edit', edits })] : []),
    ...(sentence.look ? [step({ kind: 'look', look: [query(sentence.look)] })] : []),
    ...(sentence.answer !== undefined ? [step({ kind: 'answer', text: words(sentence.answer) })] : []),
    ...(sentence.ask !== undefined ? [step({ kind: 'ask', text: words(sentence.ask) })] : [])
  ]
}
/** The same answer with one mistake in it. */
function wrong(answer: Step): Step[] {
  const { rows, edits, look } = answer, last = rows.at(-1), other = (task: string) => task === 't14' ? 't15' : 't14'
  if (last) return [
    { ...answer, rows: [...rows.slice(0, -1), { ...last, date: '2026-12-02' }] }, { ...answer, rows: [...rows.slice(0, -1), { ...last, task: other(last.task), customer: '' }] },
    { ...answer, rows: [...rows.slice(0, -1), { ...last, ...(last.from ? { to: hhmm(Number(last.to.slice(0, 2)) * 60 + Number(last.to.slice(3)) + 25) } : { minutes: last.minutes + 25 }) }] },
    { ...answer, rows: [...rows, { ...last, date: '2026-12-10', meeting: '' }] }, ...(rows.length > 1 ? [{ ...answer, rows: rows.slice(1) }] : [])
  ]
  if (edits.length) return [{ ...answer, edits: edits.map(edit => ({ ...edit, remove: !edit.remove, minutes: 25 })) }, { ...answer, edits: edits.map(edit => ({ ...edit, report: 'r1' })).slice(0, 1) }]
  if (look.length) return [{ ...answer, look: [query({ from: '2026-09-01', to: '2026-09-30' })] }]
  return [{ ...answer, text: '12345', choices: [] }]
}

test('at least sixty messages, in both languages and of every kind', () => {
  expect(new Set(SENTENCES.map(({ name }) => name)).size).toBe(SENTENCES.length)
  expect(SENTENCES.length).toBeGreaterThanOrEqual(60)
  expect(SENTENCES.filter(hebrew).length).toBeGreaterThan(30)
  expect(SENTENCES.filter(sentence => !hebrew(sentence)).length).toBeGreaterThan(30)
  for (const kind of ['report', 'change', 'edit', 'look', 'answer', 'ask'] as const) expect(SENTENCES.filter(sentence => sentence[kind] !== undefined).length, kind).toBeGreaterThan(1)
})

test('what has to come out passes the checks of the app, and the judge finds every mistake', async () => {
  const refused: string[] = [], missed: string[] = []
  for (const sentence of SENTENCES) for (const answer of await right(sentence)) {
    const mistakes = await judge(sentence, JSON.stringify(answer))
    if (mistakes) refused.push(`${sentence.name}: ${sentence.said}\n${mistakes}`)
    for (const mistake of wrong(answer)) if (!await judge(sentence, JSON.stringify(mistake))) missed.push(`${sentence.name}: ${JSON.stringify(mistake)}`)
  }
  expect(refused.join('\n\n')).toBe('')
  expect(missed.join('\n')).toBe('')
  expect(await judge(SENTENCES[0], 'Sorry, I cannot do that.')).toBe('This is not the form.')
  expect(await judge(SENTENCES[0], JSON.stringify(step({ kind: 'ask', text: 'Which one?' })))).toContain('"ask" instead of "report"')
})

test('the exact texts are written for a real engine, and what the app refuses is asked once more', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'hrs-sentences-')), file = (name: string) => join(folder, name), [first, second] = SENTENCES
  try {
    await writeSentences(folder)
    expect(readdirSync(folder)).toHaveLength(SENTENCES.length * 2 + 1)
    const system = readFileSync(file(`${first.name}.system.txt`), 'utf8')
    expect(system).toMatch(/^You are the reader of HRS[^]*\n\nFACTS\nTASKS: number[^]*\nt1 Acme Labs \| Website revamp \| Design sync\n/)
    expect(system).toContain(`Today is ${TODAY} Wed, 14:30.`)
    expect(readFileSync(file(`${first.name}.user.txt`), 'utf8')).toBe(`<person>\n${first.said}\n</person>\nGive the next step.`)
    const [answer] = await right(first), [other] = await right(second)
    writeFileSync(file(`${first.name}.answer.json`), JSON.stringify(answer))
    writeFileSync(file(`${second.name}.answer.json`), JSON.stringify({ ...other, rows: other.rows.map(row => ({ ...row, task: 't99' })) }))
    expect(await judgeSentences(folder)).toEqual([{ name: first.name, mistakes: '' }, { name: second.name, mistakes: expect.stringContaining('t99 is no task') }])
    expect(readFileSync(file(`${second.name}.again.user.txt`), 'utf8')).toMatch(/<\/engine>\n<app>\nThe app cannot take this step:[^]*<\/app>\nGive the next step\.$/)
    writeFileSync(file(`${second.name}.again.answer.json`), JSON.stringify(other))
    expect((await judgeSentences(folder))[1].mistakes).toBe('')
  } finally { rmSync(folder, { recursive: true }) }
})

const FOLDER = process.env.AI_SENTENCES
test('a real engine', async () => {
  test.skip(!FOLDER, 'AI_SENTENCES is the folder for its texts and answers')
  await writeSentences(FOLDER!)
  const judged = await judgeSentences(FOLDER!), bad = judged.filter(({ mistakes }) => mistakes)
  expect(existsSync(join(FOLDER!, 'form.json'))).toBe(true)
  console.log([`${judged.length - bad.length} of ${judged.length} answers are right, ${SENTENCES.length} messages in ${FOLDER}`, ...bad.map(({ name, mistakes }) => `\n${name}: ${SENTENCES.find(sentence => sentence.name === name)!.said}\n${mistakes}`)].join('\n'))
})
