import { expect, test } from '@playwright/test'
import { worldOf } from '../ai/botti-world'
import { monthOf } from './botti-data'
import type { Lineage, WorkRow, WorkStep, WorkThread } from '../../src/botti/contract'
import { dig } from '../../src/botti/dig'
import { LANES, lanes, widthOf, type Beside, type Spot } from '../../src/botti/lanes'
import type { Dig } from '../../src/botti/page'
import { around, askText, axisOf, customersOf, daysOf, during, logText, placeText, rangeText, shownFirst, spanText, stepText, storyText, timeline, told, whyText } from '../../src/botti/story'
import { lineage } from '../../src/botti/threads'
import type { InsightRow } from '../../src/personalInsights'

// Work on a page of Botti without a window: the lane of each matter beside the days, the lines of the days, and what the story of a matter says.

const FROM = '2026-12-01', TODAY = '2026-12-17'
/** 3 is 3 December, 0 is 30 November and -1 the day before. */
const day = (n: number) => (n < 1 ? `2026-11-${30 + n}` : `2026-12-${String(n).padStart(2, '0')}`)
const work = (id: string, days: number[], after: string[] = [], more: Partial<WorkThread> = {}): WorkThread => ({
  id, name: id, customer: 'Acme', project: 'Portal', tasks: [], issueKeys: [], first: day(days[0]), last: day(days[days.length - 1]), days: days.length, minutes: 60 * days.length,
  steps: days.map((n, i) => ({ date: day(n), minutes: 60, text: `${id} ${i + 1}`, rows: [], why: i ? 'words' : 'first', shared: [] })), series: false, after: after.map(id => ({ id, words: [] })), ...more
})

// ---------- lanes ----------
/** The newest day first. On the same day the matter that is named later stands above. */
const list = (threads: WorkThread[], to: number): Spot[] => [...threads].reverse().flatMap(({ id, steps }) => steps.map(({ date }) => ({ date, id })))
  .filter(({ date }) => date >= FROM && date <= day(to)).sort((a, b) => b.date.localeCompare(a.date))
const draw = (threads: WorkThread[], to = 31) => { const spots = list(threads, to); return { spots, rows: lanes(spots, threads) } }
const lanesOf = ({ above, below }: Beside) => [...new Set([...above, ...below].map(({ lane }) => lane))]
/** Each line of the list in signs: o its dot, | a line that goes through, + a line that turns into the dot, . nothing. */
const picture = ({ rows, spots }: { rows: Beside[]; spots: Spot[] }) => rows.map((row, i) => `${Array.from({ length: widthOf(rows) }, (_, lane) =>
  (lane === row.dot ? 'o' : row.joins.some(join => join.lane === lane) ? '+' : lanesOf(row).includes(lane) ? '|' : '.')).join('')} ${spots[i].id || '-'}`)
/** How many lines are crossed by those that turn. */
const crossings = (rows: Beside[]) => rows.reduce((sum, row) => sum + row.joins.reduce((n, { lane }) => n + lanesOf(row).filter(other => other > Math.min(lane, row.dot) && other < Math.max(lane, row.dot)).length, 0), 0)

test('one matter is one line from its last step down to its first', () => {
  const a = { lane: 0, thread: 'a' }
  expect(draw([work('a', [1, 3, 8])]).rows).toEqual([{ dot: 0, above: [], below: [a], joins: [] }, { dot: 0, above: [a], below: [a], joins: [] }, { dot: 0, above: [a], below: [], joins: [] }])
})

test('one step is a dot without a line, on the first lane that is free beside it', () => {
  expect(picture(draw([work('a', [2, 6]), work('early', [1]), work('between', [4])]))).toEqual(['o. a', '|o between', 'o. a', 'o. early'])
})

test('a comment that says nothing has no dot, and the lines beside it go on', () => {
  const threads = [work('a', [1, 3])], spots = [{ date: day(3), id: 'a' }, { date: day(2), id: '' }, { date: day(1), id: 'a' }]
  expect(picture({ spots, rows: lanes(spots, threads) })).toEqual(['o a', '| -', 'o a'])
})

test('a lane is free again after the first step of its matter', () => {
  expect(picture(draw([work('a', [1, 2]), work('b', [3, 4]), work('c', [5, 6])]))).toEqual(['o c', 'o c', 'o b', 'o b', 'o a', 'o a'])
})

test('a matter that came out of another one turns into the last step before it, and that one may go on', () => {
  const fork = draw([work('a', [1, 4, 8]), work('b', [5, 6], ['a'])])
  expect(picture(fork)).toEqual(['o. a', '|o b', '|o b', 'o+ a', 'o. a'])
  expect(fork.rows[3]).toMatchObject({ joins: [{ lane: 1, thread: 'b' }], below: [{ lane: 0, thread: 'a' }] })
})

test('a chain over three matters, and a branch beside it', () => {
  expect(picture(draw([work('a', [1, 2]), work('b', [3, 4], ['a']), work('c', [5, 6], ['b'])]))).toEqual(['o. c', 'o. c', '+o b', '.o b', 'o+ a', 'o. a'])
  expect(picture(draw([work('a', [1, 2, 3]), work('b', [4, 9], ['a']), work('c', [5, 6], ['a']), work('d', [7, 12], ['c']), work('e', [10, 11], ['b'])])))
    .toEqual(['o.. d', '|o. e', '|o. e', '|+o b', 'o.| d', '+o| c', '.o| c', '.|o b', 'o++ a', 'o.. a', 'o.. a'])
})

test('two matters out of one stand on both sides of it, so that no line is crossed', () => {
  expect(picture(draw([work('a', [1, 3, 9]), work('b', [4, 8], ['a']), work('c', [5, 10], ['a'])]))).toEqual(['o.. c', '|o. a', '||o b', 'o|| c', '||o b', '+o+ a', '.o. a'])
})

test('one matter out of two goes past the first of them down to the second', () => {
  const both = draw([work('a', [1, 2]), work('b', [3, 4]), work('c', [5, 6], ['a', 'b'])])
  expect(picture(both)).toEqual(['o. c', 'o. c', '+o b', '|o b', '+o a', '.o a'])
  expect(both.rows[2].below.map(({ thread }) => thread)).toEqual(['b', 'c'])
})

test('begun on the same day but below its origin in the list: there is nothing to draw', () => {
  const threads = [work('a', [2]), work('b', [2], ['a'])], spots = [{ date: day(2), id: 'a' }, { date: day(2), id: 'b' }]
  expect(picture({ spots, rows: lanes(spots, threads) })).toEqual(['o a', 'o b'])
})

test('a line goes on over the edge when its matter is older, came out of something older, or was picked up later', () => {
  const line = [{ lane: 0, thread: 'a' }]
  expect(draw([work('a', [-3, 2, 4])]).rows[1]).toMatchObject({ above: line, below: line })
  expect(draw([work('old', [-5, -3]), work('a', [3], ['old'])]).rows).toMatchObject([{ dot: 0, above: [], below: line, joins: [] }])
  expect(draw([work('a', [2, 20])], 10).rows).toMatchObject([{ dot: 0, above: line, below: [] }])
})

test('something that comes again and again has dots and no line', () => {
  expect(picture(draw([work('weekly', [1, 8, 15], [], { series: true }), work('a', [2, 10])]))).toEqual(['o. weekly', 'o. a', '|o weekly', 'o. a', 'o. weekly'])
})

test('never more than five lines side by side: the matter with the fewest steps is dots without a line, on a lane that is free or beside them', () => {
  const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => work(id, id === 'c' ? [1 + i, 20 + i] : [1 + i, 10 + i, 20 + i])), drawn = draw(six)
  expect(Math.max(...drawn.rows.map(row => lanesOf(row).length))).toBe(LANES)
  expect(drawn.rows.some(({ above, below }) => [...above, ...below].some(({ thread }) => thread === 'c'))).toBe(false)
  expect(picture(drawn).filter(line => line.endsWith('c'))).toEqual(['|||o. c', 'o..|| c'])
  const full = draw([...['a', 'b', 'd', 'e', 'f'].map(id => work(id, [1, 5, 9])), work('c', [4, 6])])
  expect(picture(full).filter(line => line.endsWith('c'))).toEqual(['|||||o c', '|||||o c'])
})

test('what came out of what is worth a line sooner than a few more steps, and of two that say as much the one with more days gets it', () => {
  const lined = (steps: number) => {
    const days = Array.from({ length: steps }, (_, i) => 1 + 2 * i), drawn = draw([...['a', 'b', 'c', 'd', 'e'].map(id => work(id, days, [], id === 'a' ? { days: 30 } : {})), work('f', [5, 11]), work('g', [12, 13], ['f'])])
    return [[...new Set(drawn.rows.flatMap(({ above, below }) => [...above, ...below].map(({ thread }) => thread)))].sort().join(''), drawn.rows.flatMap(({ joins }) => joins.map(({ thread }) => thread)).join()]
  }
  // Where g turns into f both of them need a lane, so three of the five are left.
  expect(lined(9)).toEqual(['adefg', 'g'])
  // Eleven days of work say more than two days and a link.
  expect(lined(11)).toEqual(['abcde', ''])
})

/** Work that only looks random: the same number gives the same work. */
function invented(seed: number, count: number, days: number) {
  let n = seed
  const next = (below: number) => { n = (n * 1103515245 + 12345) % 2147483648; return Math.floor((n / 2147483648) * below) }
  const threads: WorkThread[] = []
  for (let i = 0; i < count; i++) {
    const start = 1 + next(days - 1), length = next(Math.min(9, days - start) + 1), older = threads.filter(thread => thread.first < day(start))
    threads.push(work(`m${i}`, [...new Set([start, ...(length > 3 ? [start + 2] : []), start + length])], older.length && next(3) ? [older[next(older.length)].id] : []))
  }
  return threads
}

test('each matter keeps one lane, no two lines share one, and no line has a gap', () => {
  const wrong: string[] = []
  for (let seed = 1; seed <= 80; seed++) {
    const { rows } = draw(invented(seed, 12, 28)), laneOf = new Map<string, number>(), says = (strands: Beside['above']) => strands.map(({ lane, thread }) => `${thread}:${lane}`).join()
    rows.forEach(({ above, below }, i) => {
      for (const side of [above, below]) {
        if (new Set(side.map(({ lane }) => lane)).size !== side.length) wrong.push(`${seed}: two lines on one lane in row ${i}`)
        for (const { lane, thread } of side) {
          if ((laneOf.get(thread) ?? lane) !== lane) wrong.push(`${seed}: ${thread} changes its lane in row ${i}`)
          laneOf.set(thread, lane)
        }
      }
      if (i && says(above) !== says(rows[i - 1].below)) wrong.push(`${seed}: a gap above row ${i}`)
    })
  }
  expect(wrong).toEqual([])
})

test('no other way to share the same lanes crosses fewer lines', () => {
  let turns = 0, crossed = 0
  for (let seed = 1; seed <= 90; seed++) {
    const { rows, spots } = draw(invented(seed, 6, 10)), ids = [...new Set(rows.flatMap(({ above, below }) => [...above, ...below].map(({ thread }) => thread)))]
    // A single step that something came out of has a lane as well, but no line of its own that could be followed here.
    if (rows.some((row, i) => row.joins.length && !ids.includes(spots[i].id))) continue
    const meet = new Set(rows.flatMap(({ above, below }) => { const here = [...above, ...below].map(({ thread }) => thread); return here.flatMap(a => here.map(b => `${a} ${b}`)) }))
    let least = Infinity
    const share = (at: number, laneOf: Map<string, number>) => {
      if (at < ids.length) {
        for (let lane = 0; lane < widthOf(rows); lane++) if (!ids.slice(0, at).some(other => laneOf.get(other) === lane && meet.has(`${ids[at]} ${other}`))) share(at + 1, new Map(laneOf).set(ids[at], lane))
        return
      }
      const moved = (side: Beside['above']) => side.map(({ thread }) => ({ thread, lane: laneOf.get(thread)! }))
      least = Math.min(least, crossings(rows.map((row, i) => ({ dot: laneOf.get(spots[i].id) ?? -1, above: moved(row.above), below: moved(row.below), joins: moved(row.joins) }))))
    }
    share(0, new Map())
    expect(crossings(rows), `seed ${seed}`).toBe(least)
    turns += rows.reduce((sum, row) => sum + row.joins.length, 0)
    crossed += least
  }
  // The comparison says something: there were many turns, and some that have to cross a line.
  expect(turns).toBeGreaterThan(60)
  expect(crossed).toBeGreaterThan(0)
})

test('the same work gives the same lanes, and a long list takes no time', () => {
  const threads = invented(7, 120, 28), first = draw(threads), start = performance.now(), again = draw(threads)
  expect(performance.now() - start).toBeLessThan(150)
  expect(again).toEqual(first)
})

// ---------- the list ----------
const step = (n: number, hours: number, text: string, why: WorkStep['why'] = 'first', shared: string[] = [], rows: number[] = []): WorkStep => ({ date: day(n), minutes: hours * 60, text, why, shared, rows })
const matter = (id: string, name: string, steps: WorkStep[], more: Partial<WorkThread> = {}): WorkThread => ({
  ...work(id, [1]), name, first: steps[0].date, last: steps[steps.length - 1].date, days: steps.length, minutes: steps.reduce((sum, { minutes }) => sum + minutes, 0), steps, ...more
})
const api = matter('api', 'Payments API', [step(-10, 6, 'Endpoints for the payments API'), step(-4, 4, 'NW-31 error codes', 'key', ['NW-31'])], { issueKeys: ['NW-31'] })
const screen = matter('screen', 'Payments screen', [step(1, 5, 'Draft of the payments screen', 'first', [], [0]), step(2, 6.5, 'המשך', 'goes-on', [], [3]), step(8, 3, 'NW-42 saved cards', 'key', ['NW-42'], [5]), step(9, 2, 'NW-42 saved cards', 'key', ['NW-42'], [6])],
  { tasks: ['Payments'], issueKeys: ['NW-42'], after: [{ id: 'api', words: ['payments'] }] })
const refunds = matter('refunds', 'Refunds', [step(9, 4, 'Refunds on the payments screen', 'first', [], [7])], { after: [{ id: 'screen', words: ['payments', 'screen'] }] })
const orders = matter('orders', 'ממשק הזמנות', [step(2, 1.5, 'בניית ממשק ההזמנות', 'first', [], [2])], { customer: 'גלים', project: 'ממשקים', tasks: ['ממשק הזמנות'] })
const status = matter('status', 'Weekly status', [step(1, 1, 'Weekly status', 'first', [], [1]), step(8, 1, 'Weekly status', 'words', ['weekly', 'status'], [4])], { customer: 'Contoso', series: true })
const all: Lineage = { threads: [api, screen, refunds, orders, status], of: [1, 4, 3, 1, 4, 1, 1, 2, -1, -1, -1] }
const row = (n: number, from: string, customer: string, hours: number, comment?: string): WorkRow => ({ date: day(n), from, to: '', customer, project: 'Portal', minutes: hours * 60, task: 'Support', comment })
const rows = [row(1, '10:00', 'Acme', 5), row(1, '09:00', 'Contoso', 1), row(2, '15:30', 'גלים', 1.5), row(2, '09:00', 'Acme', 6.5), row(8, '09:00', 'Contoso', 1), row(8, '10:00', 'Acme', 3), row(9, '09:00', 'Acme', 2), row(9, '11:00', 'Acme', 4),
  row(9, '15:00', 'Northwind', 1, 'שוטף'), row(9, '16:00', 'Northwind', 0.5, 'שוטף'), row(9, '17:00', 'Globex', 1)]
const nameOf = (customer: string) => (customer === 'Contoso' ? 'Contoso Ltd' : customer)
const linesOf = (from = FROM, to = TODAY, some = rows) => timeline(some, all, some.flatMap(({ date }, i) => (from <= date && date <= to ? [i] : [])))
const said = (from = FROM, to = TODAY) => daysOf(linesOf(from, to), all.threads).map(({ date, minutes, lines }) => `${date.slice(8)} ${minutes / 60}: ${lines.map(({ line }) => line.text).join(' < ')}`)

test('the newest day stands first, and in a day what began last', () => {
  expect(said()).toEqual(['09 8.5: Support < שוטף < Refunds on the payments screen < NW-42 saved cards', '08 4: NW-42 saved cards < Weekly status', '02 8: בניית ממשק ההזמנות < Payments screen', '01 6: Draft of the payments screen < Weekly status'])
  expect(said(day(2), day(8))).toEqual(['08 4: NW-42 saved cards < Weekly status', '02 8: בניית ממשק ההזמנות < Payments screen'])
  expect(linesOf(day(2), day(2))).toEqual([
    { id: 'orders', rows: [2], line: { date: day(2), start: '15:30', text: 'בניית ממשק ההזמנות', customer: 'גלים', minutes: 90 } }, { id: 'screen', rows: [3], line: { date: day(2), start: '09:00', text: 'Payments screen', customer: 'Acme', minutes: 390 } }
  ])
})

test('the lines of a table that is sorted in another way stand in time order again', () => {
  const lines = linesOf(), mixed = [...lines].sort((a, b) => a.line.minutes - b.line.minutes)
  expect(mixed).not.toEqual(lines)
  expect(daysOf(mixed, all.threads).flatMap(day => day.lines)).toEqual(lines)
})

test('reports that say nothing stay in the list, one line for each customer, so that the hours of the day add up', () => {
  const lines = linesOf(day(9), day(9)), minutes = (list: { minutes: number }[]) => list.reduce((sum, { minutes }) => sum + minutes, 0)
  expect(lines.filter(({ id }) => !id).map(({ line: { customer, minutes, start, text } }) => [customer, minutes, start, text])).toEqual([['Globex', 60, '17:00', 'Support'], ['Northwind', 90, '15:00', 'שוטף']])
  expect(minutes(lines.map(({ line }) => line))).toBe(minutes(rows.filter(({ date }) => date === day(9))))
})

/** One Jira issue on the tasks of two customers, and on one day for both of them. */
const SHARED = [row(8, '09:00', 'Acme', 3, 'NW-42 login page'), row(8, '13:00', 'Office', 2, 'NW-42 planning with the team'), row(8, '16:00', 'Office', 1, 'NW-42 login page, review'), row(9, '09:00', 'Office', 4, 'המשך NW-42')]
test('an issue of two customers has a line for each of them, with the hours and the words of that one', () => {
  const both = lineage(SHARED), said = (places: number[]) => timeline(SHARED, both, places).map(({ rows, line: { customer, minutes, start, text } }) => [rows, customer, minutes / 60, start, text])
  expect(both.threads.map(({ customer, name }) => [customer, name])).toEqual([['Office', 'login page']])
  expect(said([0, 1, 2, 3])).toEqual([[[3], 'Office', 4, '09:00', 'המשך NW-42'], [[1, 2], 'Office', 3, '13:00', 'NW-42 planning with the team · NW-42 login page, review'], [[0], 'Acme', 3, '09:00', 'NW-42 login page']])
  // Also of one customer a line only says what was done in the reports that are asked for.
  expect(said([2])).toEqual([[[2], 'Office', 1, '16:00', 'NW-42 login page, review']])
})

test('in the table of the days the customer and the project are those of the reports', async () => {
  const reports = SHARED.map((one): InsightRow => ({ ...one, comment: one.comment ?? '', task: 'Work', taskId: 7, project: one.customer === 'Acme' ? 'Portal' : 'Planning', category: one.customer === 'Acme' ? 'client' : 'internal' })), inDays = (from: string, to: string) => reports.filter(({ date }) => from <= date && date <= to)
  const source = { ...worldOf(), routes: [], month: async (month: string) => ({ ...monthOf(month), rows: inDays(`${month}-01`, `${month}-31`) }), threads: async (from: string, to: string) => ({ rows: inDays(from, to), all: lineage(inDays(from, to)) }) }
  const days = async (more: Partial<Dig> = {}) => {
    const { data } = (await dig([{ about: 'threads', by: 'day', from: FROM, to: TODAY, versusFrom: '', versusTo: '', customers: [], projects: [], tasks: [], people: [], words: '', split: '', groups: [], only: '', list: false, calc: [], ...more }], source, null))[0]
    return data!.rows.map(row => ['Customer', 'Project', 'Hours'].map(name => row[data!.fields.findIndex(field => field.name === name)]))
  }
  const acme = ['Acme', 'Acme / Portal', 180], office = [['Office', 'Office / Planning', 180], ['Office', 'Office / Planning', 240]]
  expect(await days()).toEqual([acme, ...office])
  expect([await days({ customers: ['Acme'] }), await days({ customers: ['Office'] })]).toEqual([[acme], office])
})

test('what came out of a matter on the same day stands above it, whatever the times say', () => {
  const late = rows.map((report, i) => (i === 7 ? { ...report, from: '08:00' } : report))
  expect(linesOf(day(9), day(9), late).map(({ id }) => id)).toEqual(['', '', 'refunds', 'screen'])
})

test('of a long matter only the days that are asked for', () => {
  expect(during(screen, day(2), day(8))).toMatchObject({ first: day(2), last: day(8), minutes: 570, days: 2, isWhole: false })
  expect(during(screen, FROM, TODAY)).toEqual({ steps: screen.steps, first: screen.first, last: screen.last, minutes: screen.minutes, days: 4, isWhole: true })
})

// ---------- the story ----------
test('a comment that only says that it goes on is told by the name of its matter', () => {
  expect(screen.steps.map(step => stepText(step, screen))).toEqual(['Draft of the payments screen', 'Payments screen', 'NW-42 saved cards', 'NW-42 saved cards'])
  expect(stepText(step(1, 1, 'המשך'), orders)).toBe('ממשק הזמנות')
})

test('why a day belongs to its matter', () => {
  expect([step(1, 1, ''), step(1, 1, '', 'key', ['NW-42']), step(1, 1, '', 'words', ['a', 'b', 'c', 'd']), step(1, 1, '', 'goes-on'), step(1, 1, '', 'task'), step(1, 1, '', 'ai')].map(whyText)).toEqual(['', 'NW-42', 'a, b, c', 'goes on', 'same task', 'by AI'])
})

test('in the text of a day the words that connect it step back, also with a prefix, and only what the text does not say stands below it', () => {
  const say = (step: WorkStep, thread = screen) => { const { parts, why } = told(step, thread); return [parts.map(({ text, known }) => (known ? `(${text})` : text)).join(''), why] }
  expect(say(step(1, 1, 'Payments screen, form and checks', 'words', ['payments', 'screen']))).toEqual(['(Payments) (screen), form and checks', ''])
  expect(say(step(1, 1, 'NW-42 saved cards', 'key', ['NW-42']))).toEqual(['(NW-42) saved cards', ''])
  expect(say(step(1, 1, 'תקלה בממשק ההזמנות', 'words', ['ממשק', 'הזמנות']))).toEqual(['תקלה (בממשק) (ההזמנות)', ''])
  // Nothing else is left to read.
  expect(say(step(1, 1, 'Weekly status', 'words', ['weekly', 'status']))).toEqual(['Weekly status', ''])
  expect(say(step(1, 1, 'Saved cards', 'key', ['NW-42']))).toEqual(['Saved cards', 'NW-42'])
  expect(say(step(1, 1, 'Tests', 'task'))).toEqual(['Tests', 'same task'])
  expect(say(step(1, 1, 'Draft of the payments screen'))).toEqual(['Draft of the payments screen', ''])
  expect([step(1, 1, 'המשך', 'key', ['NW-42']), step(1, 1, 'המשך מאתמול', 'goes-on'), step(1, 1, '', 'task')].map(step => say(step))).toEqual([['', 'goes on'], ['', 'goes on'], ['', 'goes on']])
})

test('a reason that all days of a matter have is not said at each of them', () => {
  const days = (...why: [WorkStep['why'], string[]][]) => { const thread = matter('m', 'Cards', why.map(([why, shared], i) => step(i + 1, 1, `Part ${i}`, why, shared))); return thread.steps.map(step => told(step, thread).why) }
  expect(days(['first', []], ['key', ['NW-42']], ['key', ['NW-42']])).toEqual(['', '', ''])
  expect(days(['first', []], ['ai', []], ['ai', []])).toEqual(['', '', ''])
  expect(days(['first', []], ['key', ['NW-42']], ['key', ['NW-43']], ['task', []])).toEqual(['', 'NW-42', 'NW-43', 'same task'])
  expect(days(['first', []], ['words', ['cards']], ['words', ['cards']])).toEqual(['', 'cards', 'cards'])
})

test('times in words', () => {
  expect([[13, 31], [-10, 8], [16, 16]].map(([a, b]) => rangeText(day(a), day(b), TODAY))).toEqual(['13–31 Dec', '20 Nov – 8 Dec', 'Wed 16 Dec'])
  expect([['2025-12-28', '2026-01-03'], ['2025-12-01', '2025-12-03'], ['2025-12-03', '2025-12-03']].map(([a, b]) => rangeText(a, b, TODAY))).toEqual(['28 Dec 2025 – 3 Jan', '1–3 Dec 2025', 'Wed 3 Dec 2025'])
  expect([screen, refunds].map(thread => spanText(thread, TODAY))).toEqual(['16:30 on 4 days, 1–9 Dec', '4:00 on Wed 9 Dec'])
})

test('where a matter belongs is said once', () => {
  expect(placeText(screen, nameOf)).toEqual({ places: [['Acme', 'Portal']], tasks: ['Payments'], keys: ['NW-42'] })
  expect(placeText(orders, nameOf)).toEqual({ places: [['גלים', 'ממשקים']], tasks: [], keys: [] })
  const shared = { ...screen, places: [{ customer: 'Acme', project: 'Portal' }, { customer: 'Office', project: 'Payments' }] }
  expect([placeText(shared, nameOf), customersOf(shared), customersOf(screen)]).toEqual([{ places: [['Acme', 'Portal'], ['Office', 'Payments']], tasks: [], keys: ['NW-42'] }, ['Acme', 'Office'], ['Acme']])
})

test('all that a matter came out of and all that came out of it, over several matters', () => {
  const ids = (id: string) => { const { before, after } = around(all, id); return [before.map(({ id }) => id), after.map(({ id }) => id)] }
  expect(['api', 'screen', 'refunds', 'status'].map(ids)).toEqual([[[], ['screen', 'refunds']], [['api'], ['refunds']], [['api', 'screen'], []], [[], []]])
})

test('words for Smart Log and a question for Botti', () => {
  expect([screen, orders, { ...screen, name: 'Acme shop' }].map(thread => logText(thread, nameOf))).toEqual(['Acme Payments screen today', 'גלים ממשק הזמנות היום', 'Acme shop today'])
  expect(askText(screen, nameOf, TODAY)).toBe('Summarize Acme Payments screen, 1–9 Dec')
  // An issue on the tasks of two customers: more is logged for the one of the line, and the question is about both.
  const shared = { ...screen, places: [{ customer: 'Acme', project: 'Portal' }, { customer: 'Office', project: 'Internal' }] }
  expect([logText(shared, nameOf), logText(shared, nameOf, 'Office'), askText(shared, nameOf, TODAY)]).toEqual(['Acme Payments screen today', 'Office Payments screen today', 'Summarize Payments screen, 1–9 Dec'])
  expect(storyText({ threads: [shared], of: [] }, shared, nameOf, TODAY).split('\n')[1]).toBe('Acme / Portal, Office / Internal, Payments, NW-42')
})

test('the story to copy is in time order with its hours, and days that only go on are told together', () => {
  expect(storyText(all, screen, nameOf, TODAY)).toBe([
    'Payments screen', 'Acme / Portal, Payments, NW-42', '16:30 on 4 days, 1–9 Dec', 'Came out of: Payments API (20–26 Nov)', '',
    '1–2 Dec · 11:30 · Draft of the payments screen', '8–9 Dec · 5:00 · NW-42 saved cards', '', 'Led to: Refunds (Wed 9 Dec)'
  ].join('\n'))
  expect(storyText(all, orders, nameOf, TODAY)).toBe(['ממשק הזמנות', 'גלים / ממשקים', '1:30 on Wed 2 Dec', '', 'Wed 2 Dec · 1:30 · בניית ממשק ההזמנות'].join('\n'))
  const cards = matter('cards', 'Saved cards', [step(1, 2, 'Form for saved cards'), step(2, 3, 'המשך', 'key', ['NW-42'])])
  expect(storyText({ threads: [cards], of: [] }, cards, nameOf, TODAY).split('\n').slice(-1)).toEqual(['1–2 Dec · 5:00 · Form for saved cards'])
})

test('one time axis: the months, or the Sundays of a short time, as far as their names have room', () => {
  const texts = (from: string, to: string, letter?: number) => axisOf(from, to, letter).ticks.map(({ text }) => text)
  expect(texts('2026-10-01', TODAY)).toEqual(['Oct', 'Nov', 'Dec'])
  // Four days of July are too narrow for its name, and one day of December as well.
  expect(texts('2026-07-28', '2026-12-01')).toEqual(['', 'Aug', 'Sep', 'Oct', 'Nov', ''])
  expect(texts(FROM, '2026-12-31')).toEqual(['1 Dec', '6', '13', '20', '27'])
  // Not "18 Nov22".
  expect(texts('2026-11-18', TODAY)).toEqual(['18 Nov', '', '29', '6 Dec', '13'])
  expect(texts('2026-11-20', TODAY)).toEqual(['20 Nov', '', '29', '6 Dec', '13'])
  // The month moves on to the next name that has room. In half a card a letter takes twice as much.
  expect(texts('2026-11-30', '2027-01-10')).toEqual(['30 Nov', '', '13 Dec', '20', '27', '3 Jan', ''])
  expect(texts('2026-11-18', TODAY, 5)).toEqual(['18 Nov', '', '29', '6 Dec', ''])
  expect(texts('2026-10-01', TODAY, 5)).toEqual(['Oct', 'Nov', 'Dec'])
  expect(texts(TODAY, TODAY)).toEqual(['17 Dec'])
  const { days, at } = axisOf(FROM, '2026-12-20')
  expect([days, at(FROM), at('2026-12-11'), at('2026-12-20')]).toEqual([20, 0, 50, 95])
})

test('the list before "Show all" hides nothing recurring that has more hours than something it shows', () => {
  const list = [...[9, 8, 7, 3, 2, 1].map(hours => ({ id: `work ${hours}`, hours })), ...[5, 0.5].map(hours => ({ id: `again ${hours}`, hours, series: true }))] as unknown as (WorkThread & { hours: number })[]
  const shown = (first: number, of = list) => shownFirst(of, first, thread => (thread as typeof list[number]).hours).map(({ id }) => id)
  expect(shown(4)).toEqual(['work 9', 'work 8', 'work 7', 'work 3', 'again 5'])
  // All that is shown has more: it stays behind "Show all".
  expect(shown(3)).toEqual(['work 9', 'work 8', 'work 7'])
  // One alone is not hidden.
  expect(shown(7)).toHaveLength(8)
  expect(shown(6, list.slice(0, 7))).toHaveLength(7)
})
