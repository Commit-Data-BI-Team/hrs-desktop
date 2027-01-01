import { expect, test } from '@playwright/test'
import type { Table } from '../../src/ai/contract'
import { shiftDay } from '../../src/capForecast'
import { wrongView } from '../../src/botti/fit'
import type { Cell, Field, Layer, Mark, View } from '../../src/botti/page'
import { dataOf, frameOf, givenOf, rolesOf } from '../../src/botti/plot/cast'
import { stepsOf } from '../../src/botti/plot/cells'
import { boxOf, lineAround } from '../../src/botti/plot/clear'
import { layOut } from '../../src/botti/plot/layout'
import { measured, refsOf } from '../../src/botti/plot/measure'
import { mirrored, turnedOver } from '../../src/botti/plot/mirror'
import { partsOf, turnsOf } from '../../src/botti/plot/parts'
import { belongs, canGlide, spotAt, stepFrom, type Look, type Plot, type Word } from '../../src/botti/plot/plot'
import { squares } from '../../src/botti/plot/shapes'
import { lanesOf } from '../../src/botti/plot/spans'
import { roomOf } from '../../src/botti/letters'
import { scaleFor } from '../../src/botti/scale'
import { amountFrom, amountOf, isAmount, isTime, namesOf, valueText } from '../../src/botti/values'
import { chart, field, hoursBy, layer, SCENES, table, tint, type ChartView, type Scene } from './botti-chart-scenes'
import { TODAY } from './botti-data'

// The geometry of every chart that an engine can ask for, without a window: what is measured, in which order, and that no word stands in
// the way of another one, whatever the data is.

const DESK: Look = { text: 12, small: 11, mono: false, touch: false }, PHONE: Look = { text: 13, small: 12, mono: false, touch: true }, MONO: Look = { ...DESK, mono: true }
/** A card, half a card, the same with letters that are all as wide as each other, and two phones. */
const PLACES: [wide: number, look: Look][] = [[374, DESK], [164, DESK], [374, MONO], [164, MONO], [358, PHONE], [288, PHONE], [136, PHONE]]
const draw = ({ table, view }: Scene, wide = 374, look = DESK, all = false, isRtl = false) => layOut(givenOf(view, table, tint, TODAY), { wide, look, all, isRtl })
const sum = (values: number[]) => values.reduce((all, value) => all + value, 0)
const hours = field('Hours', 'hours'), customer = field('Customer', 'name', { of: 'customer' }), week = field('Week', 'week')
const texts = (plot: Plot, start: string) => plot.words.filter(({ key }) => key.startsWith(start)).map(({ text }) => text)
/** The frame of a chart with two axes. */
const framed = ({ table, view }: Scene) => { const given = givenOf(view, table, tint, TODAY), { layers } = rolesOf(view.layers, given.data); return { given, frame: frameOf(given, { roles: layers, rows: given.data.rows.map((_, i) => i) }) } }

test('the lines behind a chart are clean, few, and inside of it', () => {
  expect(scaleFor(hours, 0, 47 * 60)).toEqual({ from: 0, to: 47 * 60, lines: [1200, 2400] })
  expect(scaleFor(hours, 0, 9 * 60)).toEqual({ from: 0, to: 540, lines: [180, 360, 540] })
  expect(scaleFor(field('Share', 'percent'), 0, 100)).toEqual({ from: 0, to: 100, lines: [50, 100] })
  // Below zero as far as it goes, and a line that is far above zero does not begin there.
  expect(scaleFor(hours, -10.5 * 60, 7 * 60)).toEqual({ from: -630, to: 420, lines: [-480, -240, 240] })
  expect(scaleFor(hours, 31 * 60, 44 * 60, 3, false)).toMatchObject({ from: 1800, lines: [1800, 2100, 2400] })
  expect(scaleFor(field('First', 'time'), 510, 630)).toEqual({ from: 480, to: 630, lines: [480, 540, 600] })
  for (const kind of ['hours', 'percent', 'count', 'number', 'time'] as const) for (const high of [0, 0.4, 1, 7, 59, 61, 430, 9999, 1.2e6]) for (const low of [0, -3, -high * 2, high * 0.9]) for (const zero of [true, false]) {
    const { from, to, lines } = scaleFor(field('Some', kind), Math.min(low, high), high, 3, zero)
    expect(to).toBeGreaterThan(from)
    expect(from).toBeLessThanOrEqual(Math.min(low, high))
    expect(to).toBeGreaterThanOrEqual(high)
    expect(lines.length).toBeLessThanOrEqual(4)
    expect(lines.every((line, i) => line >= from && line <= to && (!i || line > lines[i - 1]))).toBe(true)
  }
})
test('what lies on each other has no gap and no overlap, and shares make a hundred', () => {
  for (const stack of ['stack', 'share'] as const) {
    const { frame, given } = framed({ table: hoursBy(['week', 'customer'], '2026-10-01'), view: chart('', layer('bar', { x: 'Week', y: 'Hours', color: 'Customer', stack })) }), { pieces: [pieces], high } = measured([frame])
    for (const own of pieces) own.forEach(({ from, to }, i) => { expect(from).toBeCloseTo(i ? own[i - 1].to : 0); expect(to).toBeGreaterThanOrEqual(from) })
    if (stack === 'share') expect(high).toBeCloseTo(100)
    else expect(sum(pieces.map(own => own[own.length - 1].to))).toBe(sum(given.data.rows.map(row => Number(row[2]))))
  }
  // More and less grow away from zero, each on its own side.
  const both = framed({ table: table('', [week, customer, hours], [['2026-12-06', 'Acme', 60], ['2026-12-06', 'Contoso', -120], ['2026-12-06', 'Globex', 30], ['2026-12-06', 'גלים', -60]]), view: chart('', layer('bar', { x: 'Week', y: 'Hours', color: 'Customer' })) })
  expect(measured([both.frame])).toMatchObject({ low: -180, high: 90 })
})
test('a time stays in its order until it is ranked, and names stand as they are sorted', () => {
  const by = (fields: Partial<Layer>, more: Partial<ChartView>, from = hoursBy(['weekday'], '2026-10-01')) => framed({ table: from, view: chart('', layer('bar', fields), more) }).frame.places.map(({ text }) => text)
  expect(by({ x: 'Hours', y: 'Weekday' }, {})).toEqual(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'])
  expect(by({ x: 'Hours', y: 'Weekday' }, { sort: 'name' })).toEqual(by({ x: 'Weekday', y: 'Hours' }, { sort: 'most' }))
  const some = table('', [customer, hours], [['Contoso', 120], ['Acme', 60], ['גלים', 300], ['Globex', 180]])
  expect(by({ x: 'Hours', y: 'Customer' }, {}, some)).toEqual(['Contoso', 'Acme', 'גלים', 'Globex'])
  expect(by({ x: 'Hours', y: 'Customer' }, { sort: 'most' }, some)).toEqual(['גלים', 'Globex', 'Contoso', 'Acme'])
  expect(by({ x: 'Hours', y: 'Customer' }, { sort: 'least' }, some)).toEqual(['Acme', 'Contoso', 'Globex', 'גלים'])
  expect(by({ x: 'Hours', y: 'Customer' }, { sort: 'name' }, some)[0]).toBe('Acme')
  // The weeks in which nothing happened are there as well.
  expect(by({ x: 'Week', y: 'Hours' }, {}, table('', [week, hours], [['2026-12-13', 60], ['2026-11-29', 60]]))).toEqual(['29 Nov – 5 Dec', '6–12 Dec', '13–19 Dec'])
})
test('the many small ones become one that knows all of its rows', () => {
  const names = Array.from({ length: 14 }, (_, i) => `Task ${i + 1}`), many = table('', [field('Task', 'name'), hours], names.map((name, i) => [name, 60 * (14 - i)])), given = givenOf(chart('', layer('pie', { size: 'Hours', color: 'Task' })), many, tint, TODAY)
  const parts = partsOf(given, many.data!.rows.map((_, i) => i), 0, 1)
  expect(parts.map(({ text }) => text)).toEqual(['Task 1', 'Task 2', 'Task 3', 'Task 4', 'Task 5', 'Other (9)'])
  expect(sum(parts.map(({ value }) => value))).toBe(60 * 105)
  expect(parts.flatMap(({ rows }) => rows).sort((a, b) => a - b)).toEqual(many.data!.rows.map((_, i) => i))
  expect(new Set(parts.map(({ color }) => color)).size).toBe(6)
  // What matters keeps its name although it is small, and one that would be alone in it stays itself.
  const top = (more: Partial<ChartView>) => framed({ table: many, view: chart('', layer('bar', { x: 'Hours', y: 'Task' }), more) }).frame.places.map(({ text }) => text)
  expect(top({ top: 3, near: ['task 12'] })).toEqual(['Task 1', 'Task 2', 'Task 12', 'Other (11)'])
  expect(top({ top: 13 })).toHaveLength(14)
  // Averages cannot be added up, so the others are only left out.
  const average = table('', [field('Task', 'name'), field('Hours per day', 'hours')], names.map((name, i) => [name, 60 + i]))
  expect(framed({ table: average, view: chart('', layer('bar', { x: 'Hours per day', y: 'Task' }), { top: 3 }) }).frame).toMatchObject({ left: { length: 11 }, places: [{ text: 'Task 1' }, { text: 'Task 2' }, { text: 'Task 3' }] })
})
test('the parts of a pie are one turn, and the fields of a treemap fill their box', () => {
  for (const values of [[5, 3, 2], [1], [0, 4, 0], [1e6, 1, 1, 1], Array.from({ length: 40 }, (_, i) => i)]) {
    const turns = turnsOf(values)
    expect(turns[0][0]).toBe(0)
    expect(turns[turns.length - 1][1]).toBeCloseTo(1)
    turns.forEach(([from, to], i) => { if (i) expect(from).toBeCloseTo(turns[i - 1][1]); expect(to - from).toBeCloseTo(values[i] / sum(values)) })
    const sizes = values.filter(Boolean).sort((a, b) => b - a), box = { x: 10, y: 20, wide: 374, high: 200 }, boxes = squares(sizes, box)
    boxes.forEach(({ x, y, wide, high }, i) => {
      expect((wide * high) / (box.wide * box.high)).toBeCloseTo(sizes[i] / sum(sizes))
      expect(x >= box.x - 0.01 && y >= box.y - 0.01 && x + wide <= box.x + box.wide + 0.01 && y + high <= box.y + box.high + 0.01).toBe(true)
      for (const other of boxes.slice(i + 1)) expect(Math.min(x + wide, other.x + other.wide) - Math.max(x, other.x) > 0.01 && Math.min(y + high, other.y + other.high) - Math.max(y, other.y) > 0.01).toBe(false)
    })
  }
})
test('squares are weaker and stronger, and one huge value does not make all others alike', () => {
  const even = stepsOf([0, 10, 20, 30, 40, 50]), huge = stepsOf([10, 20, 30, 40, 50, 60, 70, 80, 90, 9000])
  expect([0, 10, 20, 30, 40, 50].map(even.of)).toEqual([0, 1, 2, 3, 4, 5])
  expect(huge.over).toBe(true)
  expect(new Set([10, 50, 90, 9000].map(huge.of)).size).toBeGreaterThan(2)
  expect(huge.of(9000)).toBe(5)
})
test('what happens at the same time has lanes of its own', () => {
  const lanes = lanesOf([{ from: 0, to: 5 }, { from: 5, to: 9 }, { from: 3, to: 7 }, { from: 8, to: 9 }])
  expect(lanes.map(({ from, lane }) => [from, lane])).toEqual([[0, 0], [3, 1], [5, 0], [8, 1]])
})

// ---------- words and places ----------

const edgesOf = (word: Word, look: Look) => { const { x, y, wide, high } = boxOf(word, look); return { left: x, right: x + wide, top: y, bottom: y + high } }
/** The straight parts of a hairline. */
const strokesOf = (d: string) => [...d.matchAll(/M([\d.-]+) ([\d.-]+)([HV])([\d.-]+)/g)].map(([, x, y, way, to]) => ({ left: Number(x), right: way === 'H' ? Number(to) : Number(x), top: Number(y), bottom: way === 'V' ? Number(to) : Number(y) }))
/** How far an outline goes, by the points that it passes. */
function limitsOf(d: string) {
  const xs: number[] = [], ys: number[] = []
  let x = 0, y = 0
  for (const [, way, text] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
    const all = (text.match(/-?[\d.]+/g) ?? []).map(Number), size = { M: 2, L: 2, C: 6, A: 7, a: 7 }[way] ?? 1
    for (let i = 0; i + size <= all.length; i += size) {
      const [px, py] = all.slice(i + size - 2, i + size), [one] = all.slice(i, i + 1)
      if (way === 'H') x = one; else if (way === 'V') y = one; else if (way === 'h') x += one; else if (way === 'v') y += one; else if (way === 'a') { x += px; y += py } else { x = px; y = py }
      xs.push(x); ys.push(y)
    }
  }
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }
}
/** Marks that run out of their chart, into its title or into the next one, by more than half a dot. */
const strays = ({ rules, sheets, high }: Plot, wide: number) => [...rules, ...sheets.flatMap(({ shapes }) => shapes)].filter(({ d }) => d).flatMap(({ key, d, shift }) => {
  const { left, right, top, bottom } = limitsOf(d), [dx, dy] = (shift?.match(/-?[\d.]+/g) ?? [0, 0]).map(Number)
  return left + dx < -6 || right + dx > wide + 6 || top < -6 || bottom + dy > high + 6 ? [`${key} goes from ${Math.round(left + dx)} to ${Math.round(right + dx)} and from ${Math.round(top)} to ${Math.round(bottom + dy)} of ${Math.round(high)}`] : []
})
/** What is wrong with a chart, in words. */
function faultsOf(plot: Plot, wide: number, look: Look, count: number): string[] {
  const boxes = plot.words.map(word => ({ word, ...edgesOf(word, look) })), said = JSON.stringify([plot.words, plot.spots.map(({ said, title, tip }) => [said, title, tip]), plot.keys, plot.empty]), outlines = [...plot.rules, ...plot.sheets.flatMap(({ shapes }) => shapes), ...plot.spots.flatMap(({ over = [], under = '' }) => [...over, { d: under }])].map(({ d }) => d).join('')
  return [
    ...(/NaN|undefined|Infinity|null/.test(outlines) ? ['an outline without a place'] : []), ...(/NaN|undefined|Infinity|\[object/.test(said) ? ['a word that is none'] : []),
    ...boxes.filter(({ left, right }) => left < -1.5 || right > wide + 1.5).map(({ word, left, right }) => `"${word.text}" is outside (${Math.round(left)} to ${Math.round(right)})`),
    ...boxes.flatMap((a, i) => boxes.slice(i + 1).filter(b => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1).map(b => `"${a.word.text}" touches "${b.word.text}"`)),
    // Two words in one line with hardly more than a space between them are read as one, and "1 Dec" with a "6" behind it already before.
    ...boxes.flatMap(a => boxes.filter(b => a !== b && Math.abs(a.word.y - b.word.y) < 2 && b.left > a.right - 1 && b.left - a.right < (/^\d+ [A-Z][a-z]+$/.test(a.word.text) && /^\d+$/.test(b.word.text) ? 10 : 3.9)).map(b => `"${a.word.text}" and "${b.word.text}" are read as one`)),
    ...(boxes.some(({ bottom }) => bottom > plot.high + 3) ? ['a word below the chart'] : []), ...strays(plot, wide),
    ...plot.rules.filter(({ shift, d }) => !shift && d).flatMap(({ key, d }) => strokesOf(d).flatMap(stroke => boxes.filter(({ left, right, top, bottom }) => stroke.left < right - 1 && stroke.right > left + 1 && stroke.top < bottom && stroke.bottom > top).map(({ word }) => `the line ${key} runs through "${word.text}"`))),
    ...(plot.spots.some(({ rows }) => rows.some(row => !(row >= 0 && row < count)) || new Set(rows).size !== rows.length) ? ['rows that are not there'] : []),
    ...(plot.spots.some(({ said }) => !said) ? ['a mark without words'] : []), ...(new Set(plot.spots.map(({ key }) => key)).size !== plot.spots.length ? ['two marks with one key'] : []),
    ...(new Set(plot.words.map(({ key }) => key)).size !== plot.words.length ? ['two words with one key'] : []), ...plot.sheets.filter(({ shapes }) => new Set(shapes.map(({ key }) => key)).size !== shapes.length).map(({ key }) => `two shapes with one key in ${key}`),
    ...(!plot.empty && !(plot.high > 0) ? ['no height'] : []), ...(plot.empty && plot.words.length ? ['words in an empty chart'] : [])
  ]
}
test('a hairline is interrupted where a word stands on it', () => {
  const word = (more: Partial<Word>): Word => ({ key: '', text: '40:00', x: 100, y: 50, side: 'middle', look: 'small', ...more }), { x, wide } = boxOf(word({}), DESK)
  expect(lineAround([], DESK, [0, 50.5], [300, 50.5])).toBe('M0 50.5H300')
  expect(lineAround([word({}), word({ y: 80 })], DESK, [0, 50.5], [300, 50.5])).toBe(`M0 50.5H${x - 3}M${x + wide + 3} 50.5H300`)
  expect(lineAround([word({ x: 40 })], DESK, [40.5, 0], [40.5, 120])).toBe('M40.5 0V41.5M40.5 58.5V120')
  expect(lineAround([word({ x: 2 })], DESK, [0, 50.5], [10, 50.5])).toBe('')
})
test('no scene has a word that touches another one or leaves its card, at any width', () => {
  const faults = Object.entries(SCENES).flatMap(([name, scene]) => PLACES.flatMap(([wide, look]) => [false, true].flatMap(all => faultsOf(draw(scene, wide, look, all), wide, look, scene.table.rows.length).map(fault => `${name} at ${wide}${all ? ', opened' : ''}: ${fault}`))))
  expect(faults).toEqual([])
})
test('names that are longer than a square have the room of two', () => {
  const { words } = draw(SCENES.gridNames), names = words.filter(({ key }) => key.startsWith('under '))
  expect(names.map(({ text }) => text)).toEqual(['Acme', 'Contoso', 'Globex', 'גלים', 'Office', 'Northwind'])
  expect(new Set(names.map(({ y }) => y)).size).toBe(2)
  const cutOf = (words: Word[]) => words.flatMap(({ text, wide }) => (wide === undefined ? [] : [text]))
  expect(cutOf(names)).toEqual([])
  // In half a card the names of the lines stand above their squares, and then all of the names are there in full.
  const half = draw(SCENES.gridNames, 164), lines = half.words.filter(({ key }) => key.startsWith('name '))
  expect(cutOf(half.words)).toEqual([])
  // What does not fit is cut where its room ends, and what fits has no such end.
  const { words: long } = draw(SCENES.long), cut = long.filter(({ wide }) => wide !== undefined)
  expect(cut.every(({ text, wide = 0 }) => wide < roomOf(text, 12))).toBe(true)
  expect([cut.length > 0, cut.some(({ text }) => text === 'Migration')]).toEqual([true, false])
  expect([lines.map(({ x }) => x), half.sheets[0].shapes.every(({ d }) => Number(/^M([\d.]+)/.exec(d)![1]) < 164)]).toEqual([[0, 0, 0, 0, 0], true])
})
test('in half a card the words at the side of a chart stand above it, so that the chart has the room', () => {
  const half = draw(SCENES.weeks, 164), whole = draw(SCENES.weeks)
  expect([half.keys.map(({ text, look }) => [text, look]), texts(half, 'right'), whole.keys, texts(whole, 'right')]).toEqual([[['Mean 39:38', 'dash']], [], [], ['Mean', '39:38']])
  // The last value of a single line stands above its end.
  const line = draw(SCENES.line, 164)
  expect([texts(line, 'right'), texts(line, 'tag')]).toEqual([[], ['47:00', '39:30']])
})
test('the number at the end of a line that falls stands below it, however steep it is', () => {
  const scene: Scene = { table: table('Months', [field('Month', 'month'), field('Hours', 'hours')], [['2026-10-01', 10290], ['2026-11-01', 11850], ['2026-12-01', 6390]]), view: chart('', layer('line', { x: 'Month', y: 'Hours' })) }
  for (const grow of [0, 40, 80]) {
    const { words, spots } = layOut(givenOf(scene.view, scene.table, tint, TODAY), { wide: 164, look: DESK, all: false, grow }), [peak, last] = words.filter(({ key }) => key.startsWith('tag')), end = spots[2].over!.find(({ key }) => key.startsWith('dot'))!
    expect([peak.text, last.text]).toEqual(['197:30', '106:30'])
    expect(last.y - limitsOf(end.d).bottom, `${grow}`).toBeGreaterThan(2)
  }
})
test('an upright chart fills a higher card with the same marks, and every other chart stays as it is', () => {
  let upright = 0
  for (const [name, { table, view }] of Object.entries(SCENES)) for (const [wide, look] of PLACES) {
    const [own, grown] = [0, 80].map(grow => layOut(givenOf(view, table, tint, TODAY), { wide, look, all: false, grow }))
    if (!own.isUpright) { expect(JSON.stringify(grown), `${name} at ${wide}`).toBe(JSON.stringify(own)); continue }
    upright++
    expect(Math.abs(grown.high - own.high - 80), `${name} at ${wide}: ${own.high} and ${grown.high}`).toBeLessThanOrEqual(16)
    expect(faultsOf(grown, wide, look, table.rows.length), `${name} at ${wide}`).toEqual([])
    expect(grown.spots.map(({ key, said }) => [key, said])).toEqual(own.spots.map(({ key, said }) => [key, said]))
    // With more room more lines have their name at their end, never fewer, so the names above the chart take no more of it.
    expect(grown.keys.length).toBeLessThanOrEqual(own.keys.length)
  }
  expect(upright).toBeGreaterThan(60)
})
test('the same marks in the same order glide to other amounts, and a chart that is really another one comes again', () => {
  const plot = draw(SCENES.ranking), { table: { title, data }, view } = SCENES.ranking, again = (change: (hours: number, i: number) => number) => draw({ view, table: table(title, data!.fields, data!.rows.map(([name, hours], i) => [name, change(Number(hours), i)])) })
  expect({
    amounts: canGlide(plot, again(hours => hours / 2 + 60)), order: canGlide(plot, again((_, i) => i * 60 + 60)), width: canGlide(plot, draw(SCENES.ranking, 288, PHONE)),
    names: canGlide(plot, draw(SCENES.tasks)), side: canGlide(plot, draw(SCENES.ranking, 374, DESK, false, true)), opened: canGlide(draw(SCENES.many), draw(SCENES.many, 374, DESK, true)), closed: canGlide(draw(SCENES.many, 374, DESK, true), draw(SCENES.many))
  }).toEqual({ amounts: true, order: false, width: true, names: false, side: false, opened: true, closed: true })
})
test('what somebody opened can be closed again, and a chart says when it leaves something out', () => {
  for (const [name, scene] of Object.entries(SCENES)) for (const [wide, look] of PLACES) expect(draw(scene, wide, look, true).more, `${name} at ${wide}`).toBe(draw(scene, wide, look).more)
  // More than a year of weeks: the last ones, and then all of them.
  const days = Array.from({ length: 70 }, (_, week) => [shiftDay('2026-12-13', -7 * week), 300 + week]), long: Scene = { table: table('Weeks', [field('Day', 'day'), hours], days), view: chart('', layer('cell', { x: 'Day', color: 'Hours' })) }
  expect([draw(long).more, draw(long).spots.some(({ title }) => title.includes('2025')), draw(long, 374, DESK, true).spots.filter(({ rows }) => rows.length).length]).toEqual([70, false, 70])
})
test('no chart is higher than a page before somebody opens it', () => {
  for (const [name, scene] of Object.entries(SCENES)) for (const [wide, look] of PLACES) expect(draw(scene, wide, look).high, `${name} at ${wide}`).toBeLessThan(scene.view.facet ? (wide < 200 ? 600 : 480) : 400)
  const { more, spots } = draw(SCENES.many)
  expect([more, spots.length]).toEqual([40, 11])
  expect(draw(SCENES.many, 374, DESK, true).spots).toHaveLength(40)
})
test('every row of the table is behind a mark', () => {
  for (const [name, scene] of Object.entries(SCENES)) {
    // Who asks for the five longest days does not ask for the others.
    if (['longest', 'longestUp', 'longestParts', 'facetLongest'].includes(name)) continue
    const { data } = scene.table, plot = draw(scene, 374, DESK, true), found = new Set(plot.spots.flatMap(({ rows }) => rows)), amounts = data!.fields.flatMap(({ kind }, at) => (kind === 'hours' || kind === 'number' ? [at] : []))
    if (plot.empty) continue
    // A row without any amount, or with a zero in a pie, has nothing to draw.
    expect(data!.rows.flatMap((row, i) => (found.has(i) || amounts.every(at => !row[at]) ? [] : [i])), name).toEqual([])
  }
})

// ---------- days as names, and what happened when ----------

test('days that are ranked stand under each other with all of their name, and nobody asks for the others', () => {
  const names = (scene: Scene, wide = 374, look = DESK, all = false) => texts(draw(scene, wide, look, all), 'name'), longest = ['Mon 21 Sep', 'Mon 12 Oct', 'Tue 20 Oct', 'Tue 3 Nov', 'Wed 25 Nov']
  for (const [wide, look] of PLACES) for (const all of [false, true]) {
    const plot = draw(SCENES.longest, wide, look, all)
    expect([texts(plot, 'name'), texts(plot, 'number'), plot.more, plot.sheets[0].how], `${wide}`).toEqual([longest, Array(5).fill('11:00'), undefined, 'across'])
  }
  // However the axes are turned, and with colours in them.
  expect(names(SCENES.longestUp)).toEqual(['Sun 11 Oct', 'Thu 22 Oct', 'Mon 2 Nov', 'Tue 24 Nov', 'Wed 14 Oct'])
  expect(names(SCENES.longestParts)).toEqual(names(SCENES.longestUp))
  expect(names({ ...SCENES.longest, view: { ...SCENES.longest.view, sort: 'least', top: 3 } })).toEqual(['Thu 24 Sep', 'Thu 15 Oct', 'Sun 25 Oct'])
  // All of them without a number, and what matters although it is not among the first.
  const many = draw({ ...SCENES.longestUp, view: chart('', layer('bar', { x: 'Hours', y: 'Day' }), { sort: 'most' }) })
  expect([texts(many, 'name')[0], texts(many, 'name').length, many.more]).toEqual(['Sun 11 Oct', 11, new Set(SCENES.longestUp.table.data!.rows.map(([day]) => day)).size])
  expect(names({ ...SCENES.longest, view: { ...SCENES.longest.view, near: ['Tue 8 Dec'] } })).toEqual([...longest, 'Tue 8 Dec'])
  // The mean is that of all days, and not of the longest ones.
  const all = hoursBy(['day'], '2026-10-01').data!.rows.map(([, minutes]) => Number(minutes))
  expect(texts(draw(SCENES.longestParts), 'ref')).toEqual([`Mean ${valueText(hours, sum(all) / all.length, TODAY)}`])
  // Each customer has longest days of its own.
  const own = draw(SCENES.facetLongest), rows = SCENES.facetLongest.table.data!.rows
  for (const [i, customer] of ['Acme', 'Contoso', 'גלים', 'Globex'].entries()) expect(own.words.filter(({ key }) => key.startsWith(`${i} number`)).map(({ text }) => amountFrom(hours, text))).toEqual(rows.filter(row => row[1] === customer).map(row => Number(row[2])).sort((a, b) => b - a).slice(0, 3))
})
test('every other time goes on in its order', () => {
  const months = hoursBy(['month', 'customer'], '2026-07-01'), under = (more: Partial<ChartView>, fields: Partial<Layer> = {}) => { const plot = draw({ table: months, view: chart('', layer('bar', { x: 'Month', y: 'Hours', ...fields }), more) }); return [plot.sheets[0].how, ...texts(plot, 'under')] }, inOrder = ['up', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  for (const more of [{ sort: 'most' }, { sort: 'most', top: 6 }, { top: 3 }, { sort: 'name', top: 3 }] as const) expect(under(more)).toEqual(inOrder)
  // With colours in the months such a number means the colours, and a line needs every month.
  expect(under({ sort: 'most', top: 3 }, { color: 'Customer' })).toEqual(inOrder)
  expect(texts(draw({ table: months, view: chart('', layer('line', { x: 'Month', y: 'Hours' }), { sort: 'most', top: 3 }) }), 'under')).toEqual(inOrder.slice(1))
  // Small charts are compared, so all of them have the same days in the same order.
  const weekdays = draw({ ...SCENES.facetBars, view: { ...SCENES.facetBars.view, sort: 'most' } })
  for (const i of [0, 1, 2, 3]) expect(weekdays.words.filter(({ key }) => key.startsWith(`${i} name`)).map(({ text }) => text)).toEqual(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'])
  // A few days of three months are a list of these days, and a month of them stands better beside each other.
  for (const [wide, look] of PLACES) expect(draw(SCENES.longestInOrder, wide, look, true).words.filter(({ key }) => key.startsWith('name')).map(({ text }) => text)).toEqual(SCENES.longestInOrder.table.data!.rows.map(([day]) => valueText(field('Day', 'day'), day, TODAY)))
  expect(draw({ table: hoursBy(['day']), view: chart('', layer('bar', { x: 'Hours', y: 'Day' })) }).sheets[0].how).toBe('up')
})
/** How large the dots of a chart are, by the row that they show. */
const radii = (plot: Plot) => new Map(plot.spots.filter(({ rows, place }) => place[0] && rows.length === 1).map(({ rows, box }) => [rows[0], box.wide / 2]))
test('a name and a day with an amount are lines of dots: what happened when', () => {
  const plot = draw(SCENES.story), rows = SCENES.story.table.data!.rows, works = [...new Set(rows.map(row => String(row[6])))], dots = plot.spots.filter(({ place }) => place[0])
  // A line for each piece of work, in the order in which they began, and every report is a dot in it.
  expect([texts(plot, 'name'), dots.length, plot.more]).toEqual([works, rows.length, undefined])
  expect([...dots].sort((a, b) => a.box.x + a.box.wide / 2 - b.box.x - b.box.wide / 2).map(({ rows: [row] }) => row)).toEqual(rows.map((_, i) => i))
  expect(new Set(dots.map(({ rows: [row], box }) => `${rows[row][6]} ${Math.round(box.y + box.high / 2)}`)).size).toBe(works.length)
  // Four times the hours are four times the area.
  const size = radii(plot), of = (minutes: number) => size.get(rows.findIndex(row => row[9] === minutes))!
  expect(of(600) ** 2 / of(150) ** 2).toBeCloseTo(4)
  expect(texts(plot, 'size')).toEqual(['0:30', '10:30'])
  expect(dots.find(({ rows: [row] }) => rows[row][0] === '2026-08-11')).toMatchObject({ title: 'Files, first half · Tue 11 Aug', said: 'Files, first half · Tue 11 Aug, 9:00', tip: { value: '9:00', name: 'Files, first half · Tue 11 Aug' } })
  // What matters keeps the colour. At a name a pointer finds all of its line.
  const marks = plot.sheets.find(({ key }) => key === 'dots')!.shapes.filter(({ fill, key }) => fill && !key.startsWith('size') && !key.endsWith('ground'))
  expect(new Set(marks.filter(({ fill }) => fill === 'var(--tu-accent)').map(({ at }) => at))).toEqual(new Set(['Files, first half', 'Files, second half']))
  const line = plot.spots.find(({ title }) => title === 'Alerts')!
  expect(plot.spots[spotAt(plot.spots, 20, line.box.y + 9)]).toBe(line)
  expect(line).toMatchObject({ rows: rows.flatMap((row, i) => (row[6] === 'Alerts' ? [i] : [])), tip: { value: '49:00', more: [['Day', '13 Jul – 16 Dec']] } })
  const [first] = dots.filter(({ at }) => at === 'Alerts')
  expect(plot.spots[spotAt(plot.spots, first.box.x + first.box.wide / 2 + 30, line.box.y + 9)]).toBe(first)
  // The right arrow goes to the next day of this work.
  expect(plot.spots[stepFrom(plot.spots, plot.spots.indexOf(first), 'ArrowRight')!].title).toBe('Alerts · Mon 28 Sep')
})
test('lines of dots are sorted, cut and joined as other names are', () => {
  const { table, view } = SCENES.story, lines = (more: Partial<ChartView>) => { const plot = draw({ table, view: { ...view, near: [], ...more } }); return [...texts(plot, 'name'), ...(plot.more ? [plot.more] : [])] }
  expect(lines({ sort: 'most' }).slice(0, 3)).toEqual(['Alerts', 'Rights for the team', 'Network rules'])
  expect(lines({ sort: 'most', top: 3 })).toEqual(['Alerts', 'Rights for the team', 'Network rules', 'Other (6)', 9])
  // Without a sort the largest ones, in the order in which they began.
  expect(lines({ top: 3 })).toEqual(['Rights for the team', 'Alerts', 'Network rules', 'Other (6)', 9])
  expect(lines({ top: 2, near: ['restore test'] })).toEqual(['Alerts', 'Restore test', 'Other (7)', 9])
  // The number of a line is written once, and a day that the view names stands across all of them.
  const big = draw(SCENES.storyBig)
  expect([texts(big, 'sum'), texts(big, 'ref')]).toEqual([['49:00', '41:00', '30:30', '19:30', '18:30', '62:00'], ['Go-live']])
  expect(sum(texts(big, 'sum').map(text => amountFrom(hours, text)!))).toBe(sum(table.data!.rows.map(row => Number(row[9]))))
  // A week of today and tomorrow has a line for today.
  const ahead = { table: { ...table, data: { ...table.data!, rows: table.data!.rows.map((row, i) => (i === 32 ? ['2027-01-20', ...row.slice(1)] : row)) } }, view }
  expect([texts(draw(ahead), 'today'), texts(draw(SCENES.story), 'today')]).toEqual([['Today'], []])
})
test('names on both sides are a grid of dots, and a time is across', () => {
  const grid = draw(SCENES.dotGrid), names = SCENES.dotNames, { words, spots } = draw(names)
  expect([texts(grid, 'under'), texts(grid, 'name')]).toEqual([['Sun', 'Mon', 'Tue', 'Wed', 'Thu'], ['Acme', 'Contoso', 'גלים', 'Globex', 'Office', 'Orchid', 'Northwind']])
  // Where nothing was is a point that says so.
  expect(grid.spots.filter(({ place, rows }) => place[0] && !rows.length).map(({ tip }) => tip.value)).toEqual(expect.arrayContaining(['0:00']))
  expect(grid.spots.filter(({ place }) => place[0])).toHaveLength(35)
  expect([texts(draw(names), 'name'), words.filter(({ key }) => key.startsWith('under')).length, spots.filter(({ place }) => place[0]).length]).toEqual([['Building features', 'Meetings', 'תקלות ותמיכה', 'Planning', 'Documentation'], 6, 30])
  // Without an amount every row is a dot, and they are all alike.
  const plain = draw({ table: SCENES.story.table, view: chart('', layer('dot', { x: 'Day', y: 'Work' })) })
  expect([new Set(radii(plain).values()).size, texts(plain, 'size'), plain.spots[1].tip.value]).toEqual([1, [], ''])
  // Strokes are as long as their amounts.
  const strokes = draw(SCENES.matterDays), high = (minutes: number) => strokes.spots.find(({ rows, place }) => place[0] && rows.length === 1 && SCENES.matterDays.table.data!.rows[rows[0]][2] === minutes)!.box.high
  expect((high(240) - 4) / (high(120) - 4)).toBeCloseTo(2)
})
test('a plan has as many lines as are asked for, what matters is among them, and a day can be marked in it', () => {
  const { table, view } = SCENES.plan, plan = (more: Partial<ChartView>) => draw({ table, view: { ...view, ...more } })
  expect([texts(plan({ top: 2 }), 'name'), plan({ top: 2 }).more]).toEqual([['ממשק הזמנות', 'Payments screen'], 6])
  expect(texts(plan({ top: 2, near: ['slow query'] }), 'name')).toEqual(['ממשק הזמנות', 'Slow query'])
  expect(texts(plan({ lines: [{ at: '2026-11-15', text: 'Go-live' }, { at: '2031-01-01', text: 'Never' }] }), 'ref')).toEqual(['Go-live'])
  expect(texts(draw({ ...SCENES.shifts, view: { ...SCENES.shifts.view, lines: [{ at: '12:00', text: 'Lunch' }] } }), 'ref')).toEqual(['Lunch'])
})

test('a calendar that is put together from weeks and days of the week knows its days', () => {
  const plot = draw(SCENES.dated), squares = plot.sheets.find(({ key }) => key === 'cells')!.shapes, day = plot.spots.find(({ title }) => title === 'Tue 15 Dec')!
  // The number of the day and its hours are in the square. The day that matters has a ring, and none is paler than its hours.
  expect(plot.words.filter(({ key }) => key.includes('2026-12-15')).map(({ text }) => text)).toEqual(['15', '5:00'])
  expect([squares.filter(({ key }) => key.startsWith('near')).map(({ key }) => key), squares.filter(({ back }) => back)]).toEqual([[`near ${day.key}`], []])
  // A day of the week that matters is all of its squares, and the others step back.
  const { table, view } = SCENES.dated, tuesdays = draw({ table, view: { ...view, near: ['Tuesday'] } }).sheets.find(({ key }) => key === 'cells')!.shapes.filter(({ key }) => key.startsWith('2026'))
  expect(tuesdays.filter(({ back }) => !back).map(({ key }) => key)).toEqual(['2026-12-01', '2026-12-08', '2026-12-15'])
  expect(day.tip.more).toEqual([['Missing', '4:00'], ['State', 'Short']])
})
test('the words about a mark say what is new, and nothing twice', () => {
  const more = (scene: Scene, at: (spot: Plot['spots'][number]) => boolean) => draw(scene).spots.find(at)!.tip.more.map(([name]) => name)
  // Its week, its month and its day of the week are in the name of a day, and its share is the same for all of these.
  expect(more(SCENES.longest, () => true)).toEqual(['Reports'])
  expect(more(SCENES.story, ({ place }) => place[0] > 0)).toEqual([])
  // A week does not say on which day it was. The name of a small chart says whose it is.
  const { table, view } = SCENES.longest, days = { table: { ...table, data: { ...table.data!, fields: table.data!.fields.filter(({ kind }) => kind !== 'day'), rows: table.data!.rows.map(([, ...row]) => row) } }, view: { ...view, layers: [layer('bar', { x: 'Hours', y: 'Week' })], top: 0 } }
  expect(more(days, ({ rows }) => rows.length === 1).slice(0, 1)).toEqual(['Weekday'])
  expect(more(SCENES.facetStory, ({ place }) => place[0] % 1000 > 0)).not.toContain('Customer')
  // Of several rows only what adds up, also when each of them has the same.
  expect(more(SCENES.dotColours, ({ place, rows }) => place[0] > 0 && rows.length === 1)).toEqual(['Share', 'Reports', 'Days'])
  expect(draw(SCENES.days).spots.flatMap(({ rows, tip }) => (rows.length === 1 ? tip.more.map(([name]) => name) : []))).not.toContain('Days')
})

// ---------- small charts ----------

test('small charts have one scale, the same names in the same lines, and no chart is alone', () => {
  const words = (plot: Plot, chart: number, start: string) => plot.words.filter(({ key }) => key.startsWith(`${chart} ${start}`)).map(({ text }) => text), titles = (plot: Plot) => plot.words.filter(({ key }) => key.endsWith(' title')).map(({ text }) => text)
  const facets = draw(SCENES.facets), scales = [0, 1, 2, 3].map(i => words(facets, i, 'scale'))
  expect(titles(facets)).toEqual(['Acme', 'Contoso', 'גלים', 'Globex', 'Office', 'Other (2)'])
  expect(new Set(scales.map(String)).size).toBe(1)
  expect(facets.more).toBe(7)
  const opened = draw(SCENES.facets, 374, DESK, true)
  expect([titles(opened).length, opened.more]).toEqual([7, 7])
  // Four customers stay four, also on a narrow phone, where the days have short names.
  for (const [wide, look] of PLACES.filter(([wide]) => wide > 200)) expect(titles(draw(SCENES.facetBars, wide, look))).toEqual(['Acme', 'Contoso', 'גלים', 'Globex'])
  expect(words(draw(SCENES.facetBars, 288, PHONE), 0, 'name')).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu'])
  // Who is not there in a month has an empty line in it, at the same height as in the others.
  const grids = draw(SCENES.facetGrids), rows = [0, 1, 2, 3].map(i => words(grids, i, 'name'))
  expect(new Set(rows.map(String)).size).toBe(1)
  expect(texts(grids, 'step')).toEqual(['0:00', '19:30'])
  // The same day is at the same place in all of them.
  const plans = draw(SCENES.facetPlans), december = plans.words.filter(({ text }) => text === 'Dec').map(({ x }) => Math.round(x))
  expect([december.length, new Set(december).size, plans.more]).toEqual([4, 1, undefined])
  // A line at zero for everything that belongs to somebody else would say nothing.
  expect(draw(SCENES.facetLines).sheets.find(({ key, shapes }) => key.startsWith('1 ') && shapes.length)!.shapes.map(({ of }) => of)).toEqual(expect.not.arrayContaining(['Web shop']))
})
test('what is near is among the small charts, and of a time the last ones', () => {
  const months = table('', [field('Month', 'month'), customer, hours], Array.from({ length: 24 }, (_, i) => [`2026-${String(1 + Math.floor(i / 2)).padStart(2, '0')}-01`, i % 2 ? 'Acme' : 'Globex', 60 * (i + 1)])), view = chart('', layer('ring', { size: 'Hours', color: 'Customer' }), { facet: 'Month', near: ['February'] })
  const titles = draw({ table: months, view }).words.filter(({ key }) => key.endsWith(' title')).map(({ text }) => text)
  expect(titles).toHaveLength(6)
  expect([titles[0], titles[5]]).toEqual(['February', 'December'])
})

test('small charts say each colour once, and none that their own name says already', () => {
  // A customer who is only in the last month has its name as well, and a press on a name means all of its rows.
  const months = table('', [field('Month', 'month'), field('Kind', 'name'), hours], [['2026-11-01', 'Meetings', 300], ['2026-11-01', 'Planning', 60], ['2026-12-01', 'Planning', 240], ['2026-12-01', 'Support', 120]])
  const rings = draw({ table: months, view: chart('', layer('ring', { size: 'Hours', color: 'Kind' }), { facet: 'Month' }) })
  expect(rings.keys.map(({ text, rows }) => [text, rows])).toEqual([['Meetings', [0]], ['Planning', [1, 2]], ['Support', [3]]])
  // The same name is painted alike in all of them, although it comes first in one and last in another.
  const tiles = draw({ table: months, view: chart('', layer('tile', { size: 'Hours', color: 'Kind' }), { facet: 'Month' }) }), planning = tiles.sheets.flatMap(({ shapes }) => shapes).filter(({ key }) => key.endsWith('Planning')).map(({ fill }) => fill)
  expect([planning.length, new Set(planning).size]).toEqual([2, 1])
  const own = draw({ table: SCENES.facets.table, view: chart('', layer('bar', { x: 'Week', y: 'Hours', color: 'Customer' }), { facet: 'Customer', sort: 'most' }) })
  expect(own.keys).toEqual([])
  expect(own.sheets.filter(({ how }) => how === 'up').map(({ shapes }) => shapes[0].fill)).toEqual(['var(--bo-1)', 'var(--bo-2)', 'var(--bo-4)', 'var(--bo-3)', 'var(--bo-rest)', 'var(--bo-rest)'])
  // A pie for each customer that is all of that customer: one pie of all of them says more.
  expect(draw({ ...SCENES.pie, view: { ...SCENES.pie.view, facet: 'Customer' } }).spots.map(({ title }) => title)).toEqual(draw(SCENES.pie).spots.map(({ title }) => title))
})

test('small charts stay inside of the scale that they share, and what crosses them has a name', () => {
  const own = chart('', layer('area', { x: 'Week', y: 'Hours', color: 'Customer', stack: 'side' }), { facet: 'Customer' }), five = chart('', layer('bar', { x: 'Week', y: 'Hours', color: 'Weekday', stack: 'side' }), { facet: 'Customer' }), half = chart('', layer('bar', { x: 'Day', y: 'Hours' }), { facet: 'Customer' })
  // The others together are higher than each of them, five beside each other lie on each other, and half a year of days is told by week.
  for (const scene of [{ table: SCENES.facets.table, view: own }, { table: hoursBy(['week', 'weekday', 'customer'], '2026-10-01'), view: five }, { table: SCENES.facetCalendars.table, view: half }]) for (const [wide, look] of PLACES) expect(strays(draw(scene, wide, look), wide)).toEqual([])
  const week = draw({ table: SCENES.facetCalendars.table, view: half }).spots.find(({ rows }) => rows.length > 1)!
  expect(week.title).toMatch(/^\d+(?: [A-Z][a-z]{2})?–\d+ [A-Z][a-z]{2} · /)
  // The mean of each one is another one, so its number is left out of the name. What is agreed is the same for all.
  expect(draw(SCENES.facetMean).keys.map(({ text, look }) => [text, look])).toEqual([['Mean', 'dash'], ['Agreed 20:00', 'dots']])
  expect(draw({ table: SCENES.months.table, view: chart('', layer('span', { x: 'Month', x2: 'Month', y: 'Month' }), { facet: 'Customer' }) }).keys.map(({ text }) => text)).toEqual(['Today'])
  // Minus hours cannot be small pies. The bars in their place have one scale as well.
  const minus = table('', [field('Month', 'month'), customer, hours], [['2026-11-01', 'Acme', -600], ['2026-11-01', 'Globex', 300], ['2026-12-01', 'Acme', 60], ['2026-12-01', 'Globex', -60]]), bars = draw({ table: minus, view: chart('', layer('pie', { size: 'Hours', color: 'Customer' }), { facet: 'Month' }) })
  const [more, most, small, least] = bars.spots.map(({ box }) => box.wide)
  expect([most / small > 8, more / small > 4, Math.round(small - least)]).toEqual([true, true, 0])
  // A line for each customer is all that a chart for each customer would show.
  const twice = (more: Partial<ChartView>) => { const { high, spots } = draw({ ...SCENES.rhythm, view: { ...SCENES.rhythm.view, ...more } }); return [high, spots.length] }
  expect(twice({ facet: 'Customer' })).toEqual(twice({}))
  // Names under a grid need more room than a time does.
  const across = (scene: Scene) => new Set(draw(scene).words.filter(({ key }) => key.endsWith(' title')).map(({ x }) => x)).size
  expect([across(SCENES.facetNames), across(SCENES.facetGrids)]).toEqual([1, 2])
})

// ---------- what an engine writes ----------

test('what is near is found as it stands in the text of the table', () => {
  const near = (scene: Scene, names: string[]) => draw({ ...scene, view: { ...scene.view, near: names } }).spots.length && framed({ ...scene, view: { ...scene.view, near: names } }).frame
  const weeks = near(SCENES.weeks, ['1-7 nov', '29 Nov — 5 Dec', 'Nobody'])
  expect(weeks && weeks.places.filter(({ near }) => near).map(({ cell }) => cell)).toEqual(['2026-11-01', '2026-11-29'])
  const days = near(SCENES.missing, ['Wed 28 Oct']), weekdays = near(SCENES.weekdays, ['thu']), months = near(SCENES.months, ['November 2026']), colours = near(SCENES.stacked, ['acme'])
  expect(days && days.places.map(({ near }) => near)).toEqual([false, false, false, true, false])
  expect(weekdays && weekdays.places.map(({ near }) => near)).toEqual([false, false, false, false, true])
  expect(months && months.places.filter(({ near }) => near).map(({ text }) => text)).toEqual(['November'])
  expect(colours && colours.cuts[0].series.filter(({ near }) => near).map(({ text }) => text)).toEqual(['Acme'])
  // A name that fits nothing takes nothing away from the others.
  expect(draw({ ...SCENES.weeks, view: { ...SCENES.weeks.view, near: ['Nobody'] } }).sheets).toEqual(draw(SCENES.weeks).sheets)
})
test('a line across a chart stands where people mean it', () => {
  expect(['9:00', '9', '9h', '9 hours', '9 שעות'].map(text => amountFrom(hours, text))).toEqual([540, 540, 540, 540, 540])
  expect(['25%', '1,200 ₪', '40', 'soon'].map(text => amountFrom(field('Amount', 'number', { unit: '₪' }), text))).toEqual([null, 1200, 40, null])
  const said = (at: string, scene = SCENES.weeks) => { const plot = draw({ ...scene, view: { ...scene.view, lines: [{ at, text: 'Here' }] } }); return [...texts(plot, 'right ref'), ...texts(plot, 'ref '), ...plot.keys.filter(({ look }) => look === 'dash').map(({ text }) => text)] }
  expect(said('40')).toEqual(['Here', '40:00'])
  expect(said('mean')[0]).toBe('Here')
  expect(said('ממוצע')).toEqual(said('average'))
  expect(said('2026-11-04')).toEqual(['Here'])
  expect(said('whenever')).toEqual([])
  expect(said('100%', SCENES.percent)).toEqual(['Here 100%'])
})
test('a chart that would be a bad one becomes the nearest good one', () => {
  const form = (scene: Scene, wide = 374) => { const { sheets, empty } = draw(scene, wide); return empty ?? sheets.map(({ how }) => how)[0] }, byMonth = table('', [field('Month', 'month'), hours], Array.from({ length: 12 }, (_, i) => [`2026-${String(i + 1).padStart(2, '0')}-01`, 60 * (i + 3)]))
  expect(form(SCENES.pieces)).toBe('turn')
  expect(form(SCENES.minusPie)).toBe('across')
  // A year of months is no pie, many days do not stand under each other, and columns with long names lie down.
  expect(form({ table: byMonth, view: chart('', layer('pie', { size: 'Hours', color: 'Month' })) })).toBe('up')
  expect(form({ table: hoursBy(['day']), view: chart('', layer('bar', { x: 'Hours', y: 'Day' })) })).toBe('up')
  expect(form({ ...SCENES.long, view: chart('', layer('bar', { x: 'Task', y: 'Hours' })) })).toBe('across')
  expect(form({ ...SCENES.ranking, view: chart('', layer('line', { x: 'Customer', y: 'Hours' })) }, 288)).not.toBe('along')
  expect(form(SCENES.onePoint)).toBeUndefined()
  expect(texts(draw(SCENES.onePoint), 'value')).toEqual(['31:30'])
  expect([SCENES.noRows, SCENES.zero, SCENES.noneKnown].map(scene => form(scene))).toEqual(['Nothing to show.', 'Everything here is zero.', 'Nothing is known here.'])
  // Thirty colours are five and the others, on each other instead of beside each other.
  expect(draw(SCENES.colours).keys.map(({ text }) => text)).toEqual(['Task 1', 'Task 3', 'Task 2', 'Task 5', 'Task 4', 'Other (25)'])
  // Half a year of days is drawn as its weeks.
  expect(texts(draw(SCENES.halfYear), 'told')).toEqual(['By week'])
})
test('what would say nothing is not drawn', () => {
  const plot = (table: Table, layers: Layer | Layer[], more: Partial<ChartView> = {}) => draw({ table, view: chart('', layers, more) }), widths = (plot: Plot) => plot.spots.map(({ box }) => Math.round(box.wide))
  // A hundred percent of itself is everybody.
  expect(new Set(widths(plot(SCENES.ranking.table, layer('bar', { x: 'Hours', y: 'Customer', stack: 'share' })))).size).toBeGreaterThan(4)
  // Lines that have one point each are bars.
  expect(plot(SCENES.plan.table, layer('line', { x: 'Last', y: 'Hours', color: 'Matter' })).sheets[0].how).toBe('up')
  // Of many dots in one line only those that the table has, and no number that would be the one of the first.
  const { table: rhythm } = SCENES.grid, dots = plot(rhythm, layer('dot', { x: 'Hours', y: 'Customer', color: 'Weekday' }))
  expect(dots.sheets.flatMap(({ shapes }) => shapes).filter(({ fill }) => fill)).toHaveLength(rhythm.rows.length)
  expect([texts(dots, 'number'), texts(dots, 'scale')]).toEqual([[], ['0:00', '25:00', '50:00', '75:00']])
  // One in each line has its number.
  const alone = plot(SCENES.dots.table, layer('tick', { x: 'Hours', y: 'Task', color: 'Customer' }))
  expect([texts(alone, 'number'), texts(alone, 'scale')]).toEqual([SCENES.dots.table.rows.map(([, , hours]) => hours), []])
  expect(texts(plot(SCENES.sides.table, [layer('dot', { x: 'December', y: 'Customer' }), layer('dot', { x: 'November', y: 'Customer' })]), 'number')).toHaveLength(4)
  // Months that follow each other stand in one line, also after a short one.
  const months = table('', [field('Month', 'month'), field('Project', 'name'), hours], ['06', '07', '09', '10', '11', '12'].map(month => [`2026-${month}-01`, 'Web shop', 60]))
  expect(new Set(plot(months, layer('span', { x: 'Month', x2: 'Month', y: 'Project' })).spots.map(({ box }) => box.y)).size).toBe(1)
  // One report and two of them are two strengths.
  const few = plot(table('', [week, customer, field('Reports', 'count')], [['2026-12-06', 'Acme', 1], ['2026-12-13', 'Acme', 2], ['2026-12-13', 'Globex', 1]]), layer('cell', { x: 'Week', y: 'Customer', color: 'Reports' }))
  expect(few.sheets[0].shapes.length - few.spots.length).toBe(3)
  // The one that matters is named, however small it is.
  const sizes = table('', [field('Task', 'name'), hours], [['Migration', 6000], ['Web shop', 5000], ['Refunds', 4000], ['Backup', 60]])
  expect(plot(sizes, layer('tile', { size: 'Hours', color: 'Task' }), { near: ['Backup'] }).keys.map(({ text }) => text)).toEqual(['Backup'])
  expect(scaleFor(field('Share', 'percent'), 0, 2).lines).toEqual([1, 2])
  expect(scaleFor(hours, 0, 45).lines).toEqual([15, 30, 45])
  // Of areas in front of each other nobody sees the third one. Two of them are fine.
  const areas = (layers: Partial<Layer>, from: Table) => plot(from, layer('area', { x: 'Month', y: 'Hours', stack: 'side', ...layers })).sheets.filter(({ key }) => key.endsWith('area')).length
  expect([areas({ color: 'Customer' }, SCENES.months.table), areas({ color: 'Customer' }, hoursBy(['month', 'customer'], '2026-07-01', TODAY, row => row.customer === 'Acme' || row.customer === 'Globex'))]).toEqual([0, 1])
  // The last number would stand in the line that says the same.
  const flat = table('', [week, hours], ['2026-11-15', '2026-11-22', '2026-11-29', '2026-12-06', '2026-12-13'].map((week, i) => [week, 60 * [30, 50, 35, 45, 38][i]]))
  expect([texts(plot(flat, layer('bar', { x: 'Week', y: 'Hours' })), 'tag'), texts(plot(flat, layer('bar', { x: 'Week', y: 'Hours' }), { lines: [{ at: 'mean', text: '' }] }), 'tag')]).toEqual([['50:00', '38:00'], ['50:00']])
})
test('what cannot be added up is shown one by one, however many there are', () => {
  const { sheets, keys, spots } = draw(SCENES.averages), bars = draw(SCENES.averageBars)
  // Five have a colour, first of all the one that matters. The others are there without one, and have one name together.
  expect(keys.map(({ text }) => text)).toEqual(['Search', 'Web shop', 'Reports', 'Cloud move', 'ממשקים', 'Other (4)'])
  expect(sheets.flatMap(({ shapes }) => shapes).filter(({ wide = 0, fill, back }) => wide === (back ? 2 : 2.5) && !fill)).toHaveLength(9)
  expect(spots.find(({ of, title }) => of && title.startsWith('Backup'))!.tip.parts.map(({ text }) => text)).toEqual(['Search', 'Web shop', 'Reports', 'Cloud move', 'ממשקים', 'Support', 'Training', 'Internal', 'Backup'])
  const { of } = keys[5]
  expect(sheets.flatMap(({ shapes }) => shapes).filter(shape => !shape.fill && belongs(shape, { at: '', of }))).toHaveLength(4)
  // Nine bars beside each other are dots in one line.
  expect(bars.sheets.map(({ how }) => how)).toEqual(['fade'])
  const many = table('', [week, customer, field('Hours per day', 'hours')], Array.from({ length: 60 }, (_, i) => [['2026-12-06', '2026-12-13'][i % 2], `Name ${i >> 1}`, 60 + i])), one = draw({ table: many, view: chart('', layer('line', { x: 'Week', y: 'Hours per day', color: 'Customer' })) }).spots.find(({ title }) => title.startsWith('Name 3 '))!
  expect([one.tip.parts.length, one.tip.parts[7].text, one.tip.parts[8].text]).toEqual([9, 'Name 3', '22 more'])
})
test('many times are one name among the colours, from the first to the last of them', () => {
  const { keys, sheets: [{ shapes }] } = draw(SCENES.manyTimes)
  expect(keys).toMatchObject([{ text: 'Wed 1 Jul', to: 'Thu 17 Dec', of: '', rows: [] }])
  expect([keys[0].steps![0], keys[0].steps![6], new Set(keys[0].steps).size]).toEqual([shapes.find(({ of }) => of === '2026-07-01')!.fill, 'var(--tu-accent)', 7])
  // What matters has its own name beside it, and up to a week of them have all of their names.
  expect(draw(SCENES.weekTicks).keys.map(({ text, to = '', look }) => [text, to, look])).toEqual([['27 Sep – 3 Oct', '13–19 Dec', 'dot'], ['1–7 Nov', '', 'tick']])
  expect(draw(SCENES.weekdayNear).keys.map(({ text }) => text)).toEqual(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'])
})
test('small charts that would show one mark each are one chart', () => {
  const heads = (scene: Scene) => texts(draw(scene), '').length && draw(scene).words.filter(({ look }) => look === 'bold').map(({ text }) => text)
  expect(heads(SCENES.facetOnce)).toEqual([])
  expect(draw(SCENES.facetOnce).spots.filter(({ of }) => of).map(({ title }) => title)).toContain('Payments screen · Mon 12 Oct')
  // One month of four customers is a chart of these customers.
  const month = draw(SCENES.facetMonth)
  expect([heads(SCENES.facetMonth), texts(month, 'name')]).toEqual([[], ['Acme', 'Contoso', 'Globex', 'גלים', 'Northwind', 'Office']])
  expect(month.keys.map(({ text }) => text)).toContain('Building features')
})
test('small charts have the same places in the same order, or each has its own', () => {
  const lines = ({ words, spots }: Plot, start: string) => { const all = words.filter(({ key }) => new RegExp(`^\\d+ ${start}`).test(key)); return { all, of: (i: number) => all.filter(({ key }) => key.startsWith(`${i} `)).map(({ text }) => text), spots } }
  const same = lines(draw(SCENES.facetSame), 'name'), own = lines(draw(SCENES.facetTasks), 'name')
  expect(same.of(0)).toHaveLength(9)
  for (const i of [1, 2, 3]) expect(same.of(i)).toEqual(same.of(0))
  // The tasks of a customer are not those of another one, and what stands above them is their sum.
  const drawn = draw(SCENES.facetTasks), rows = SCENES.facetTasks.table.data!.rows, heads = drawn.words.filter(({ key }) => /^\d+ title$/.test(key)).map(({ text }) => text)
  heads.forEach((head, i) => {
    expect(new Set(own.of(i))).toEqual(new Set(rows.filter(row => row[1] === head).map(row => row[0])))
    expect(sum(drawn.words.filter(({ key }) => key.startsWith(`${i} number`)).map(({ text }) => amountFrom(hours, text)!))).toBe(sum(rows.filter(row => row[1] === head).map(row => Number(row[2]))))
  })
  expect(heads).toHaveLength(4)
})
test('what matters inside of one small chart lets the others step back', () => {
  const { sheets, keys } = draw(SCENES.facetPies), whose = (start: string) => sheets.filter(({ key }) => key === `${start} parts`).flatMap(({ shapes }) => shapes.map(({ back }) => back))
  expect(keys.filter(({ back }) => !back).map(({ text }) => text)).toEqual(['Migration'])
  expect([whose('0').filter(back => !back).length, whose('1').filter(back => !back).length, whose('2').every(Boolean), whose('3').every(Boolean)]).toEqual([1, 1, true, true])
  // Averages are bars, two charts in a row, and not a high tower of them.
  const { words, high } = draw(SCENES.facetAverages)
  expect([new Set(words.filter(({ key }) => key.endsWith(' title')).map(({ x }) => x)).size, high < 430]).toEqual([2, true])
})
test('a day that has its hours written in it has them beside its number', () => {
  const { words } = draw(SCENES.weekHours), inside = words.filter(({ key }) => key.startsWith('in '))
  expect(inside.map(({ text }) => text)).toEqual(['25', '26', '2:00', '27', '28', '9:00', '29', '1:30'])
  expect(new Set(inside.filter(({ side }) => side === 'end').map(({ x }) => Math.round((x + 4 + 7) % 75.6))).size).toBe(1)
  expect(inside.filter(({ isOn }) => isOn).map(({ text }) => text)).toEqual(['28', '9:00'])
})
test('a long name in a tile stands in several lines, and an hour in two', () => {
  const long = texts(draw(SCENES.longTiles), 'name'), tiles = texts(draw(SCENES.hourTiles), 'name')
  expect(long.slice(0, 3).join(' ')).toMatch(/^Rebuild the regional/)
  expect(tiles.filter(text => text.endsWith('–')).length).toBeGreaterThan(0)
  expect(tiles.every(text => /^\d\d:\d\d(?:–(?:\d\d:\d\d)?)?$/.test(text))).toBe(true)
  // A week that needs two lines breaks between its days, and none of them leaves its month.
  const weeks = [374, 288, 164].flatMap(wide => texts(draw({ table: hoursBy(['week'], '2026-10-01'), view: chart('', layer('tile', { size: 'Hours', color: 'Week' })) }, wide), 'name'))
  expect([weeks.some(text => text.endsWith('–')), weeks.filter(text => /(?:^|\s)\d+$|^[A-Z][a-z]{2}$/.test(text))]).toEqual([true, []])
})
test('differences have their plus wherever they are written', () => {
  const { table, view } = SCENES.differences, line = draw({ table, view: { ...view, layers: [layer('line', { x: 'Week', y: 'Difference' })], lines: [{ at: 'mean', text: '' }] } })
  expect([texts(line, 'right 0.0'), texts(line, 'right ref')]).toEqual([['+7:00'], ['Mean', '+0:12']])
})
test('when something matters every other colour steps back, also the strongest of a time', () => {
  const { sheets: [{ shapes }] } = draw(SCENES.weekdayNear)
  expect([...new Set(shapes.filter(({ at }) => at !== '2026-11-01').map(({ back, fill }) => `${back} ${fill === 'var(--bo-rest)'}`))]).toEqual(['true false'])
  expect(shapes.filter(({ at, back }) => at === '2026-11-01' && !back)).toHaveLength(5)
  // Of one colour only the one that matters keeps it.
  expect(new Set(draw(SCENES.near).sheets[0].shapes.map(({ fill, back }) => `${fill} ${back}`))).toEqual(new Set(['var(--bo-rest) false', 'var(--tu-accent) false']))
})
test('what matters is never grey, never as dark as the others, and stands where it can be compared', () => {
  const colours = ({ keys }: Plot) => keys.map(({ text, color, back }) => [text, color, !!back]), near = (scene: Scene, ...names: string[]): Scene => ({ ...scene, view: { ...scene.view, near: names } })
  // A customer without a colour of its own has the accent, and lies at the bottom of every column.
  const grey = draw(SCENES.nearGrey), columns = grey.sheets[0].shapes, weeks = [...new Set(columns.map(({ at }) => at))]
  expect(colours(grey)[0]).toEqual(['Office', 'var(--tu-accent)', false])
  expect(colours(grey).slice(1).every(([, color, back]) => back && color !== 'var(--tu-accent)')).toBe(true)
  for (const week of weeks) { const own = columns.filter(({ at }) => at === week); expect([own[0].fill, own.filter(({ back }) => !back).length]).toEqual(['var(--tu-accent)', 1]) }
  // One of its own keeps it, only lighter where a theme has it dark. Beside a second one that matters both are as they always are.
  expect(colours(draw(SCENES.nearLast))[0]).toEqual(['Northwind', 'var(--bc-5, var(--bo-5))', false])
  expect(colours(draw(near(SCENES.nearLast, 'Northwind', 'Acme'))).slice(0, 2)).toEqual([['Acme', 'var(--bo-1)', false], ['Northwind', 'var(--bo-5)', false]])
  // Of names without a colour it has the first one.
  expect(colours(draw(SCENES.facetPies)).find(([, , back]) => !back)?.slice(0, 2)).toEqual(['Migration', 'var(--bc-1, var(--bo-1))'])
  expect(colours(draw(near(SCENES.facetPies)))[0].slice(1)).toEqual(['var(--bo-1)', false])
  // A small chart that matters as well. The days of a week keep their order.
  const small = draw(SCENES.nearFacet).sheets.flatMap(({ shapes }) => shapes).filter(({ back, fill }) => fill && fill !== 'none' && !back)
  expect([...new Set(small.map(({ fill }) => fill))]).toEqual(['var(--tu-accent)'])
  const days = draw(near(SCENES.weekdayNear, 'Thursday')).keys.map(({ text }) => text)
  expect(days).toEqual(draw(near(SCENES.weekdayNear)).keys.map(({ text }) => text))
})
test('names beside lines of dots stay there when all of them are shown', () => {
  for (const name of ['story', 'storyBig', 'matters', 'daysOfWork']) for (const wide of [374, 330, 304, 288, 164, 128]) {
    const isAbove = (all: boolean) => { const { words, spots } = draw(SCENES[name], wide, wide > 340 ? DESK : PHONE, all), [first] = words.filter(({ key }) => key.startsWith('name ')), dot = spots.find(({ at, place }) => at === first.at && place[0] > 0)!; return dot.box.y + dot.box.high / 2 - first.y > 6 }
    expect(isAbove(true), `${name} at ${wide}`).toBe(isAbove(false))
  }
  // As wide as these words are in a window. Even the narrowest phones have them beside the lines.
  for (const [text, size, wide] of [['Rights for the team', 13, 115.6], ['Rights for the team', 11, 100.3], ['בדיקות אחרי המעבר', 13, 114.4], ['16:00–17:00', 12, 74.6], ['Rebuild the regional sales dashboard', 12, 208.6], ['138:00', 13, 44.4]] as const) expect(Math.abs(roomOf(text, size) / wide - 1), text).toBeLessThan(0.025)
})
test('an engine hears what is wrong with a view, and only what cannot be drawn is wrong', () => {
  const weeks = table('Hours by week', [week, customer, hours, field('Share', 'percent')], [['2026-12-06', 'Acme', 600, 60], ['2026-12-13', 'גלים', 400, 40]]), minus = table('', [customer, field('Difference', 'hours')], [['Acme', -60], ['Globex', 90]]), tables = [weeks, minus, table('', [customer, hours], []), table('', [customer, hours], [['Acme', null]])]
  const say = (layers: Layer | Layer[], number = 1, more: Partial<ChartView> = {}) => wrongView({ ...chart('', layers, more), table: number }, tables)
  expect(say(layer('bar', { x: 'Weeks', y: 'Hours' }))).toBe('Table 1 has no field "Weeks". Its fields are Week, Customer, Hours, Share.')
  expect(say(layer('bar', { x: 'Week', y: 'Acme' }))).toContain('"Acme" is one of the values of Customer: put Customer on color')
  expect(say(layer('bar', { x: 'Week', y: 'Hours' }), 9)).toBe('There is no table 9. There are tables 1 to 4.')
  expect(say(layer('pie', { size: 'Difference', color: 'Customer' }), 2)).toContain('A pie needs a size field with amounts that are not negative')
  expect(say(layer('ring', { size: 'Hours' }))).toContain('A ring needs a color field')
  expect(say(layer('span', { x: 'Customer', x2: 'Hours', y: 'Customer' }))).toContain('A span goes from x to x2')
  expect(say(layer('flow', { x: 'Customer', y: 'Customer', size: 'Hours' }))).toContain('A flow goes from the names in x')
  expect(say(layer('bar', { x: 'Week', y: 'Customer' }))).toBe('A bar needs an amount on x or on y. Table 1 has Hours, Share.')
  // A dot has room for a name on both sides, and its amount is its size.
  expect(say(layer('dot', { x: 'Week', y: 'Customer', size: 'Hours' }))).toBe('')
  expect(say(layer('tick', { x: 'Week', y: 'Customer' }))).toBe('')
  expect(say(layer('dot', { x: 'Customer', y: 'Customer' }))).toContain('needs an amount on x or on y')
  expect(say([layer('bar', { x: 'Week', y: 'Hours' }), layer('line', { x: 'Week', y: 'Share' })])).toBe('One chart has one scale. Hours is a length of time and Share is a percent: put it into a view of its own.')
  expect(say([layer('bar', { x: 'Week', y: 'Hours' }), layer('line', { x: 'Customer', y: 'Hours' })])).toContain('The layers of a chart share their axes')
  expect(say(layer('bar', { x: 'Hours', y: 'Customer' }), 3)).toContain('has no rows')
  expect(say(layer('bar', { x: 'Hours', y: 'Customer' }), 4)).toContain('does not know any Hours')
  // Names are compared loosely, and what is only poor or not understood is drawn without it.
  expect(say(layer('bar', { x: ' week', y: 'HOURS', color: 'customer', label: 'Nothing' }), 1, { near: ['Nobody'], lines: [{ at: 'soon', text: '' }], facet: '' })).toBe('')
  for (const [name, { table, view }] of Object.entries(SCENES)) expect([name, wrongView(view, [table])]).toEqual([name, expect.stringMatching(name === 'noRows' ? /no rows/ : name === 'zero' ? /is zero/ : name === 'noneKnown' ? /does not know/ : name === 'minusPie' ? /not negative/ : /^$/)])
})
test('the other views know the names that stand in the words of a table', () => {
  // A table by two dimensions is read with a column for each customer.
  const grid: Table = { title: 'Hours', head: ['Week', 'Acme', 'גלים', 'Total'], rows: [['6–12 Dec', '10:00', '5:00', '15:00'], ['13–19 Dec', '4:00', '—', '4:00']], total: ['Total', '14:00', '5:00', '19:00'], notes: [], data: { fields: [week, customer, hours], rows: [['2026-12-06', 'Acme', 600], ['2026-12-06', 'גלים', 300], ['2026-12-13', 'Acme', 240]] } }
  const view = (more: object) => wrongView({ title: '', note: '', width: 'full', table: 1, ...more } as View, [grid])
  expect(view({ as: 'table', fields: ['week', 'Acme', 'Hours'], sort: '', top: 0 })).toBe('')
  expect(view({ as: 'table', fields: [], sort: '', top: 0 })).toBe('')
  expect(view({ as: 'table', fields: ['Globex'], sort: '', top: 0 })).toBe('Table 1 has no field "Globex". Its fields are Week, Acme, גלים, Total, Customer, Hours.')
  expect(view({ as: 'numbers', figures: [{ name: '', row: 'total', field: 'Hours', of: '' }, { name: '', row: '6-12 dec', field: 'Acme', of: 'total' }, { name: '', row: 'גלים', field: 'Hours', of: '' }] })).toBe('')
  expect(view({ as: 'numbers', figures: [{ name: '', row: 'Globex', field: 'Hours', of: '' }] })).toBe('Table 1 has no row "Globex". Its rows are 6–12 Dec, 13–19 Dec, and total.')
  expect(view({ as: 'items', name: 'Customer', more: ['Comments'], value: 'Hours', bar: '', group: 'Weeks', sort: '', top: 0 })).toContain('has no field "Weeks"')
  expect(view({ as: 'text', text: 'A line', tone: '' })).toBe('')
  // Two projects of one name: their hours add up, their caps do not.
  const twins: Table = { title: '', head: ['Customer', 'Used', 'Cap'], rows: [['Contoso', '10:00', '20:00'], ['Contoso', '5:00', '30:00'], ['Acme', '1:00', '8:00']], total: ['Total', '16:00', ''], notes: [],
    data: { fields: [{ name: 'Customer', kind: 'customer' }, { name: 'Used', kind: 'hours' }, { name: 'Cap', kind: 'hours', adds: false }], rows: [['Contoso', 600, 1200], ['Contoso', 300, 1800], ['Acme', 60, 480]] } }
  const figure = (row: string, field: string) => wrongView({ title: '', note: '', width: 'full', table: 1, as: 'numbers', figures: [{ name: '', row, field, of: '' }] } as View, [twins])
  expect(figure('Contoso', 'Cap')).toBe('"Contoso" is 2 rows of table 1, and their Cap does not add up. Look it up with a filter that leaves one of them, or show them all as a table.')
  expect([figure('Contoso', 'Used'), figure('Acme', 'Cap'), figure('total', 'Cap')]).toEqual(['', '', ''])
  // Without its data a table is as good as its words.
  const plain: Table = { title: '', head: ['Customer', 'Hours', 'Share'], rows: [['Acme', '62:30', '48%'], ['גלים', '20:00', '15%']], total: ['Total', '130:00', '100%'], notes: [] }
  expect(dataOf(plain)).toEqual({ fields: [{ name: 'Customer', kind: 'name' }, { name: 'Hours', kind: 'hours' }, { name: 'Share', kind: 'percent' }], rows: [['Acme', 3750, 48], ['גלים', 1200, 15]] })
  expect(wrongView(chart('', layer('bar', { x: 'Hours', y: 'Customer' }), { lines: [{ at: '9:00', text: '' }] }), [plain])).toBe('')
})

// ---------- what a chart says is true ----------

const task = field('Task', 'name', { of: 'task' }), daysOf = field('Days', 'count', { adds: false }), comment = field('Comment', 'name')
/** The rows that are behind a mark. */
const behind = ({ spots }: Plot) => new Set(spots.flatMap(({ rows }) => rows))
/** Every way in which these rows can be told as one number of this field, worked out from the table alone. */
function toldOf({ data, adds }: ReturnType<typeof givenOf>, rows: number[], at: number): string[] {
  const field = data.fields[at], values = rows.flatMap(row => amountOf(data.rows[row][at] ?? null) ?? []), most = Math.max(...values), least = Math.min(...values), write = (value: number, before = '') => [false, true].map(signed => `${before}${valueText(field, value, TODAY, signed)}`)
  if (!values.length) return ['—']
  return adds[at] ? write(sum(values)) : most === least ? write(most) : [...(most > 0 ? write(most, 'up to ') : []), ...(least < 0 ? write(least, 'down to ') : [])]
}
/** What a chart says that its table does not, in words: a number that is not that of its rows, rows that are gone without a word, a mean that changes with what is shown, and less than nothing as nothing. */
function liesOf({ table, view }: Scene, wide: number, look: Look): string[] {
  const given = givenOf(view, table, tint, TODAY), { fields, rows } = given.data, numbers = fields.flatMap(({ kind }, at) => (isAmount(fields[at]) || kind === 'time' ? [at] : [])), few = draw({ table, view }, wide, look), every = draw({ table, view }, wide, look, true)
  // Who asks for the five longest days does not ask for the others.
  const isAsked = view.top > 0 && ['most', 'least'].includes(view.sort) && view.layers.some(({ x, y, color, size, label }) => [x, y, color, size, label, view.facet].some(name => isTime(fields.find(field => field.name === name)))), gone = (plot: Plot) => (plot.empty ? 0 : rows.length - behind(plot).size)
  const wrong = [few, every].flatMap(plot => plot.spots.flatMap(({ rows, part, tip: { value: all, parts, more } }) => {
    // Of one part of a place it is the number of that part. From here to there is no number, and a share is one of what is drawn.
    const value = part ? parts.find(({ key }) => key === part)!.value.split(' · ')[0] : all, known = [`${rows.length}`, `+${rows.length}`, ...numbers.flatMap(at => toldOf(given, rows, at))]
    return [
      ...(!rows.length || !value || /–|[A-Z]/.test(value) || known.includes(value) ? [] : [`"${value}" is none of ${known.join(', ')}`]),
      ...more.flatMap(([name, value]) => { const at = numbers.find(at => fields[at].name === name && isAmount(fields[at]) && name !== 'Share'); return at === undefined || toldOf(given, rows, at).includes(value) ? [] : [`${name} "${value}" is not ${toldOf(given, rows, at)[0]}`] })
    ]
  }))
  const lineIn = (plot: Plot) => [...plot.words, ...plot.keys].filter(({ key }) => key.startsWith('ref')).map(({ text }) => text.replace(/^(Mean|Median|Target) ?/, '')).filter(Boolean).join(' '), [asked, whole] = [lineIn(few), lineIn(every)]
  // A name among the colours opens what the chart shows, unless the chart says that there is more.
  const beyond = [few, every].flatMap(plot => { const there = behind(plot); return plot.more || plot.empty ? [] : plot.keys.flatMap(({ text, rows }) => (rows.some(row => !there.has(row)) ? [`the name ${text} opens more than is shown`] : [])) })
  return [
    ...beyond.slice(0, 2), ...wrong.slice(0, 2), ...(!isAsked && !few.more && gone(few) ? [`${gone(few)} of ${rows.length} rows are gone without a word`] : []), ...(!isAsked && gone(every) ? [`${gone(every)} of ${rows.length} rows are gone when all are shown`] : []),
    // Each small chart has a mean of its own, and the others are another one.
    ...(asked !== whole && asked && whole && !(view.facet && few.more) ? [`the line stands at ${asked}, and at ${whole} when all are shown`] : [])
  ]
}
const NINE = table('Hours by task', [task, hours], [2400, 1500, 900, 600, 420, 300, 240, 180, 60].map((minutes, i) => [`Task ${i + 1}`, minutes]))
test('the mean and the median are those of all names, however many of them have a line of their own', () => {
  for (const at of ['mean', 'median']) for (const [axes, wide] of [[{ x: 'Hours', y: 'Task' }, 374], [{ x: 'Task', y: 'Hours' }, 374], [{ x: 'Hours', y: 'Task' }, 164]] as const) {
    const lineIn = (top: number, all = false) => { const { words, keys } = draw({ table: NINE, view: chart('', layer('bar', axes), { sort: 'most', top, lines: [{ at, text: '' }] }) }, wide, DESK, all); return [...words, ...keys].filter(({ key }) => key.includes('ref')).map(({ text }) => text).join(' ') }
    expect([lineIn(0), lineIn(3), lineIn(3, true)], `${at} at ${wide}`).toEqual(Array(3).fill(at === 'mean' ? 'Mean 12:13' : 'Median 7:00'))
  }
  // In small charts it is the mean of what each of them has, and not of the names that only another one has.
  const both = table('Hours', [task, customer, hours], Array.from({ length: 12 }, (_, i) => [`Task ${1 + (i % 6)}`, i < 6 ? 'Acme' : 'Contoso', i === 11 ? null : 60 * (12 - i)])), given = givenOf(chart('', layer('bar', { x: 'Hours', y: 'Task' }), { lines: [{ at: 'mean', text: '' }] }), both, tint, TODAY), { layers } = rolesOf(given.view.layers, given.data)
  const meanOf = (rows: number[], top: number) => { const some = { ...given, view: { ...given.view, top } }, whole = frameOf(some, { roles: layers, rows: both.data!.rows.map((_, i) => i) }); return refsOf(some, frameOf(some, { roles: layers, rows, whole }), hours)[0].value }
  for (const top of [0, 2, 4]) expect([meanOf([0, 1, 2, 3], top), meanOf([6, 7, 8, 9, 10, 11], top)], `${top}`).toEqual([630, 240])
})
test('small charts say when they leave lines out, and all of them are there when somebody asks', () => {
  const work = (customers: string[]): Scene => ({ table: table('Work', [comment, customer, hours], customers.flatMap((name, c) => Array.from({ length: 15 }, (_, i) => [`${name}, step ${i + 1}`, name, 60 * (40 - i) - c]))), view: chart('', layer('bar', { x: 'Hours', y: 'Comment' }), { facet: 'Customer', sort: 'most' }) })
  for (const customers of [['Acme', 'Contoso'], ['Acme', 'Contoso', 'Globex', 'גלים', 'Orchid', 'Northwind', 'Office']]) for (const [wide, look] of PLACES) {
    const scene = work(customers), few = draw(scene, wide, look), every = draw(scene, wide, look, true)
    expect([few.more, every.more, behind(every).size], `${customers.length} at ${wide}`).toEqual([true, true, customers.length * 15])
  }
  // A name that only one of them has stands in that one alone, also when there are only two of them.
  const { spots } = draw(work(['Acme', 'Contoso']), 374, DESK, true)
  expect(spots.filter(({ rows }) => !rows.length)).toEqual([])
  // When only whole small charts are left out, it is said how many there are.
  expect(draw(SCENES.facets).more).toBe(7)
})
test('a dot is what is painted with one colour, and what cannot be added up has a dot for each row', () => {
  const NAMES = ['Acme', 'Contoso', 'Globex'], reports = field('Reports', 'count'), weeks = table('Weeks', [week, customer, hours, reports], Array.from({ length: 12 }, (_, i) => [shiftDay('2026-11-22', 7 * Math.floor(i / 3)), NAMES[i % 3], 60 * (i + 3), i + 1]))
  const some = draw({ table: weeks, view: chart('', layer('dot', { x: 'Hours', y: 'Reports', color: 'Customer', label: 'Week' })) })
  expect([some.spots.length, new Set(some.sheets[0].shapes.map(({ fill }) => fill)).size, some.keys.map(({ text, rows }) => [text, rows.length])]).toEqual([12, 3, [['Globex', 4], ['Contoso', 4], ['Acme', 4]]])
  expect(some.spots[0].title).toBe('22–28 Nov · Acme')
  const months = table('Months', [customer, field('Month', 'month'), hours, daysOf], [['Acme', '2026-11-01', 6000, 9], ['Acme', '2026-12-01', 4000, 7], ['Contoso', '2026-11-01', 3000, 8], ['Globex', '2026-12-01', 500, 2]])
  const { spots, keys } = draw({ table: months, view: chart('', layer('dot', { x: 'Hours', y: 'Days', color: 'Customer' })) })
  expect(keys.map(({ text }) => text).sort()).toEqual(['Acme', 'Contoso', 'Globex'])
  expect(spots.map(({ said }) => said).sort()).toEqual(['December · Acme, Hours 66:40, Days 7', 'November · Acme, Hours 100:00, Days 9', 'November · Contoso, Hours 50:00, Days 8', 'December · Globex, Hours 8:20, Days 2'].sort())
  // Reports add up, so they are one dot for each customer.
  expect(draw({ table: weeks, view: chart('', layer('dot', { x: 'Hours', y: 'Reports', color: 'Customer' })) }).spots.map(({ said }) => said)).toContain('Acme, Hours 30:00, Reports 22')
})
test('the parts of one week that go below zero are bars, each with its own number', () => {
  const minutes = [1580, 140, 20, -280, -640, -640, -790], NAMES = ['Acme', 'Contoso', 'Globex', 'גלים', 'Orchid', 'Northwind', 'Office'], parts = table('Difference', [week, customer, field('Difference', 'hours')], minutes.map((value, i) => ['2026-12-06', NAMES[i], value]))
  for (const layers of [{ x: 'Week', y: 'Difference', color: 'Customer', stack: 'stack' as const }, { x: 'Difference', y: 'Week', color: 'Customer' }, { x: 'Difference', color: 'Customer' }]) for (const wide of [374, 164]) {
    const plot = draw({ table: parts, view: chart('', layer('bar', layers)) }, wide)
    expect(new Set(plot.spots.filter(({ rows }) => rows.length === 1).map(({ tip }) => tip.value))).toEqual(new Set(['+26:20', '+2:20', '+0:20', '−4:40', '−10:40', '−13:10']))
    expect(plot.words.some(({ text }) => text.includes('%'))).toBe(false)
  }
})
test('a flow is of what can be added up', () => {
  const both = table('Days', [customer, field('Kind', 'name'), daysOf], [['Acme', 'Building', 20], ['Acme', 'Support', 12], ['Contoso', 'Building', 38], ['Contoso', 'Support', 30]]), plot = draw({ table: both, view: chart('', layer('flow', { x: 'Customer', y: 'Kind', size: 'Days' })) })
  expect(plot.sheets.some(({ key }) => key === 'bands')).toBe(false)
  expect(plot.spots.filter(({ rows }) => rows.length === 1).length).toBeGreaterThanOrEqual(4)
  expect(JSON.stringify(plot.spots)).not.toContain('%')
})
test('columns say as well that there are more of what cannot be added up', () => {
  const nine = table('Days', [customer, daysOf], Array.from({ length: 9 }, (_, i) => [`C${i}`, 20 - i])), of = (axes: Partial<Layer>, all = false) => draw({ table: nine, view: chart('', layer('bar', axes), { sort: 'most', top: 3 }) }, 374, DESK, all)
  expect([of({ x: 'Days', y: 'Customer' }).more, of({ x: 'Customer', y: 'Days' }).more, of({ x: 'Customer', y: 'Days' }, true).more]).toEqual([9, 9, 9])
  expect(behind(of({ x: 'Customer', y: 'Days' }, true)).size).toBe(9)
})
test('squares are of what is not below zero, and a loss is a bar to the other side', () => {
  const grid = table('Difference', [week, customer, field('Difference', 'hours')], [['2026-12-06', 'Acme', 600], ['2026-12-06', 'Contoso', -1800], ['2026-12-13', 'Acme', -300], ['2026-12-13', 'Contoso', 0]])
  for (const axes of [{ x: 'Week', y: 'Customer' }, { x: 'Customer', y: 'Week' }]) {
    const { sheets, words } = draw({ table: grid, view: chart('', layer('cell', { ...axes, color: 'Difference' })) })
    expect([sheets.some(({ key }) => key === 'cells'), words.some(({ text }) => text.startsWith('−'))]).toEqual([false, true])
  }
  const days = table('Difference', [field('Day', 'day'), field('Difference', 'hours')], [['2026-12-06', 60], ['2026-12-07', -90]])
  expect(draw({ table: days, view: chart('', layer('cell', { x: 'Day', color: 'Difference' })) }).sheets.some(({ key }) => key === 'cells')).toBe(false)
})
test('every number of a chart is that of its rows, and none of them is gone without a word', () => {
  expect(Object.entries(SCENES).flatMap(([name, scene]) => PLACES.flatMap(([wide, look]) => liesOf(scene, wide, look).map(lie => `${name} at ${wide}: ${lie}`)))).toEqual([])
})

// ---------- pointing ----------

test('a pointer finds the mark that it means, and the arrow keys go from one to the next', () => {
  const { spots } = draw(SCENES.stacked), at = (x: number, y: number) => spots[spotAt(spots, x, y)], some = spots.find(({ of }) => of)!
  expect(at(some.box.x + some.box.wide / 2, some.box.y + some.box.high / 2)).toBe(some)
  expect(at(some.box.x + some.box.wide / 2, 2)).toMatchObject({ at: some.at, of: '' })
  expect(spotAt(spots, 5000, 5000)).toBe(-1)
  const { spots: line } = draw(SCENES.weeks), last = line.length - 1
  expect([stepFrom(line, 0, 'ArrowRight'), stepFrom(line, 3, 'ArrowLeft'), stepFrom(line, 0, 'ArrowDown'), stepFrom(line, last, 'ArrowRight'), stepFrom(line, 4, 'Home'), stepFrom(line, 4, 'End'), stepFrom(line, 4, 'a')]).toEqual([1, 2, 1, last, 0, last, null])
  // Down in a calendar is the next day, to the right the same day a week later.
  const { spots: days } = draw(SCENES.calendar), from = days.findIndex(({ title }) => title === 'Mon 2 Nov')
  expect(['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].map(key => days[stepFrom(days, from, key)!].title)).toEqual(['Tue 3 Nov', 'Mon 9 Nov', 'Sun 1 Nov', 'Mon 26 Oct'])
  // The thinnest part of a pie can still be hit.
  const pie = draw({ table: table('', [customer, hours], [['Acme', 60000], ['Globex', 60]]), view: chart('', layer('pie', { size: 'Hours', color: 'Customer' })) }), thin = pie.spots[1].anchor!
  expect(pie.spots[spotAt(pie.spots, thin.x + thin.wide / 2, thin.y + thin.high / 2 + 8)].title).toBe('Globex')
})

// ---------- pages from right to left ----------

/** Whether two charts are one: the same words, and no number that is another one by more than what is lost when it is written. */
function isSame(one: Plot, other: Plot) {
  const [a, b] = [one, other].map(plot => JSON.stringify({ ...plot, isMirrored: !!plot.isMirrored })), number = /-?\d+(?:\.\d+)?(?:e-?\d+)?/g, [as, bs] = [a, b].map(text => (text.match(number) ?? []).map(Number))
  return a.replace(number, '#') === b.replace(number, '#') && as.length === bs.length && as.every((value, i) => Math.abs(value - bs[i]) < 0.03)
}
/** All that is said and shown, without its place. */
const contentOf = ({ rules, sheets, words, spots, keys, high, more, empty }: Plot) => ({
  high, more, empty, keys, rules: rules.map(({ key, stroke, wide }) => [key, stroke, wide]), sheets: sheets.map(({ key, how, shapes }) => [key, how, shapes.map(({ key, fill, stroke, at, of, back }) => [key, fill, stroke, at, of, back])]),
  words: words.map(({ key, text, more, y, look, color }) => [key, text, more, y, look, color]), spots: spots.map(({ key, rows, title, said, tip, box: { y, wide, high } }) => [key, rows, title, said, tip, y, wide, high])
})
test('in a page from right to left a chart is seen from the other side, and all that it says stays', () => {
  const faults: string[] = [], timed: string[] = []
  for (const [name, scene] of Object.entries(SCENES)) for (const [wide, look] of PLACES) for (const all of [false, true]) {
    const one = draw(scene, wide, look, all), other = draw(scene, wide, look, all, true)
    if (one.isTimed) { timed.push(name); if (!isSame(one, other) || other.isMirrored) faults.push(`${name} at ${wide} has a time in it, and is another one`); continue }
    expect(contentOf(other), `${name} at ${wide}`).toEqual(contentOf(one))
    faults.push(...faultsOf(other, wide, look, scene.table.rows.length).map(fault => `${name} at ${wide}: ${fault}`))
    if (!other.isMirrored || !isSame(mirrored(other, wide), one)) faults.push(`${name} at ${wide} is not the same when it is turned twice`)
    // What a pointer finds is where it is seen.
    for (let x = 0.4; x < wide; x += 23.3) for (let y = 0.4; y < one.high; y += 13.7) if (spotAt(one.spots, x, y) !== spotAt(other.spots, wide - x, y)) faults.push(`${name} at ${wide}: another mark is at ${x} ${y}`)
  }
  expect(faults.slice(0, 12)).toEqual([])
  // Time goes from left to right everywhere, and what has none does not stay behind.
  expect([...new Set(timed)].sort()).toEqual([...['lossGrid', 'lostRows', 'weeks', 'stacked', 'days', 'months', 'near', 'lines', 'sixLines', 'line', 'calendar', 'month', 'rhythm', 'grid', 'plan', 'shifts', 'story', 'storyBig', 'matters', 'matterDays', 'punch', 'dotGrid', 'dotColours', 'daysOfWork', 'dotWeeks', 'dated', 'facetStory', 'facets', 'facetNear', 'facetLines', 'facetCalendars', 'facetGrids', 'facetPlans', 'gaps', 'halfYear', 'differences', 'target', 'progress', 'mornings', 'dayByHour', 'shareArea', 'missing', 'colours', 'averages', 'averageBars', 'weekdayNear', 'nearGrey', 'nearLast', 'nearFacet', 'facetMean', 'area', 'weekHours', 'monthHours', 'facetOnce']].sort())
})
/** The marks to which no key leads, from the first one on. */
function unreached(spots: Plot['spots'], isMirrored = false) {
  const seen = new Set([0]), walk = [0]
  for (let i = walk.pop(); i !== undefined; i = walk.pop()) for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']) { const next = stepFrom(spots, i, key, isMirrored)!; if (!seen.has(next)) { seen.add(next); walk.push(next) } }
  return spots.filter((_, i) => !seen.has(i)).map(({ title }) => title)
}
test('the arrow keys lead to every mark, and an arrow stays in its line as long as there is one', () => {
  for (const from of ['2026-12-01', '2026-11-01', '2026-10-01']) for (const by of ['day', 'weekday', 'week'] as const) for (const isUp of [true, false]) {
    const data = hoursBy([by, 'customer'], from), name = data.data!.fields[0].name, { spots } = draw({ table: data, view: chart('', layer('bar', { ...(isUp ? { x: name, y: 'Hours' } : { x: 'Hours', y: name }), color: 'Customer' })) }, 374, DESK, true)
    expect([from, by, isUp, unreached(spots)]).toEqual([from, by, isUp, []])
    // In a bar to the right there is a further piece at the right, in a column below.
    const [line, on] = isUp ? [1, 0] : [0, 1], strays = spots.filter((spot, i) => spots.some(({ place }) => place[on] === spot.place[on] && place[line] > spot.place[line]) && spots[stepFrom(spots, i, isUp ? 'ArrowDown' : 'ArrowRight')!].place[on] !== spot.place[on])
    expect(strays.map(({ title }) => title)).toEqual([])
  }
  expect(Object.entries(SCENES).flatMap(([name, scene]) => [false, true].flatMap(isRtl => { const { spots, isMirrored } = draw(scene, 374, DESK, true, isRtl); return spots.length ? unreached(spots, isMirrored).map(title => `${name}: ${title}`) : [] }))).toEqual([])
})
test('from right to left names stand at the right, bars grow to the left, and the left arrow goes to the left', () => {
  const { words, spots, sheets: [bars], isMirrored } = draw(SCENES.ranking, 374, DESK, false, true), names = words.filter(({ key }) => key.startsWith('name ')), numbers = words.filter(({ key }) => key.startsWith('number ')), { left, right } = limitsOf(bars.shapes[0].d)
  expect([new Set(names.map(({ x, side }) => `${x} ${side}`)), new Set(numbers.map(({ x, side }) => `${x} ${side}`))]).toEqual([new Set(['374 end']), new Set(['0 undefined'])])
  expect(new Set(spots.map(({ box }) => Math.round(box.x + box.wide)))).toEqual(new Set([Math.round(right)]))
  // They grow from where they begin, and the longest one ends beside its number.
  expect([Math.round(bars.from[0]) === Math.round(right), bars.how, left < 60]).toEqual([true, 'across', true])
  const step = (some: Plot['spots'], from: number, key: string) => some[stepFrom(some, from, key, isMirrored)!]
  expect(['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp'].map(key => step(spots, 2, key))).toEqual([spots[3], spots[3], spots[1], spots[1]])
  const { spots: columns } = draw(SCENES.pale, 374, DESK, false, true), all = columns.filter(({ of }) => !of)
  expect([all[0].box.x > all[1].box.x, step(all, 1, 'ArrowLeft') === all[2], step(all, 1, 'ArrowRight') === all[0], step(all, 1, 'ArrowDown') === all[2]]).toEqual([true, true, true, true])
  // A ring stands at the right, its names begin beside it, and its first part goes to the left.
  const ring = draw(SCENES.ring, 374, DESK, false, true), name = ring.words.find(({ key }) => key.startsWith('name '))!
  expect([ring.sheets[0].from[0] > 280, name.side, name.x < 250, ring.spots[0].anchor!.x < ring.sheets[0].from[0]]).toEqual([true, 'end', true, true])
})
test('every step of an outline can be turned over', () => {
  expect(turnedOver('M10 5L20 6H30h4V9v2C1 2 3 4 5 6a4 4 0 0 1 2 3A5 5 0 1 0 7 8Z', 100)).toBe('M90 5L80 6H70h-4V9v2C99 2 97 4 95 6a4 4 0 0 0 -2 3A5 5 0 1 1 93 8Z')
  expect(turnedOver('M1.4210854715202004e-14 -3V2M12.341 0h0')).toBe('M0 -3V2M-12.34 0h0')
})

// ---------- anything at all ----------

test('a mean stands at the same place before and after all is shown, also when some of the weeks are empty', () => {
  const weeks = table('Weeks', [week, hours], [['2026-10-04', 6 * 60], ['2026-10-11', 6 * 60], ['2026-11-15', 2 * 60], ['2026-12-06', 25 * 60]]), view = chart('', layer('bar', { x: 'Hours', y: 'Week' }), { lines: [{ at: 'mean', text: '' }] }), meanIn = (all: boolean) => draw({ table: weeks, view }, 136, DESK, all).words.find(({ key }) => key === 'ref 0')?.text
  expect(draw({ table: weeks, view }, 136).more).toBe(10)
  // 39 hours in ten weeks, of which six had none.
  expect([meanIn(false), meanIn(true)]).toEqual(['Mean 3:54', 'Mean 3:54'])
})
test('a mean of what a week has in all is not drawn across its single dots', () => {
  const two = table('Two', [week, customer, hours], [['2026-12-06', 'Acme', 10 * 60], ['2026-12-06', 'Contoso', 4 * 60], ['2026-12-13', 'Acme', 8 * 60], ['2026-12-13', 'Contoso', 2 * 60]]), linesOf = (mark: Mark) => { const { words, keys } = draw({ table: two, view: chart('', layer(mark, { x: 'Week', y: 'Hours', color: 'Customer' }), { lines: [{ at: 'mean', text: '' }] }) }); return [...words, ...keys].map(({ text }) => text).filter(text => text.startsWith('Mean')) }
  expect([linesOf('dot'), linesOf('line')]).toEqual([[], []])
  // On columns that lie on each other it is the mean of what is drawn.
  expect(linesOf('bar')).toHaveLength(1)
})
test('two things at the same moment do not lie on each other', () => {
  const moments = table('Moments', [field('Start', 'time'), field('End', 'time'), field('Name', 'name')], [[600, 600, 'Acme'], [600, 600, 'Acme'], [660, 720, 'Acme']]), { spots } = draw({ table: moments, view: chart('', layer('span', { x: 'Start', x2: 'End', y: 'Name' })) })
  expect(new Set(spots.map(({ box: { x, y } }) => `${Math.round(x)} ${Math.round(y)}`)).size).toBe(3)
})
/** The same dice every time. */
function dice(seed: number) { let now = seed; return (below: number) => { now = (now + 0x6d2b79f5) | 0; let one = Math.imul(now ^ (now >>> 15), now | 1); one ^= one + Math.imul(one ^ (one >>> 7), one | 61); return Math.floor((((one ^ (one >>> 14)) >>> 0) / 4294967296) * below) } }
test('whatever an engine asks for, there is a chart or a line of words', () => {
  const roll = dice(Number(process.env.BOTTI_DICE ?? 20261231)), pick = <T>(all: readonly T[]) => all[roll(all.length)], KINDS: Field['kind'][] = ['name', 'name', 'text', 'day', 'week', 'month', 'weekday', 'hour', 'time', 'hours', 'hours', 'percent', 'count', 'number'], MARKS: Mark[] = ['bar', 'line', 'area', 'dot', 'tick', 'pie', 'ring', 'tile', 'cell', 'span', 'flow']
  const NAMES = ['Acme', 'גלים', 'Contoso', 'A', 'The regional sales dashboard with new filters for all of finance', 'אפיון, פיתוח ובדיקות של מסך הזיכויים בחנות', 'Globex', 'Support', '40', 'Dana Levi'], day = (step: number) => new Date(Date.UTC(2026, 6, 1) + step * 864e5).toISOString().slice(0, 10)
  const cell = (kind: Field['kind'], size: number): Cell => roll(12) === 0 ? null : kind === 'name' || kind === 'text' ? `${pick(NAMES)}${size > 10 ? ` ${roll(size)}` : ''}` : kind === 'day' ? day(roll(size * 3 + 1)) : kind === 'week' ? day(4 + 7 * roll(size)) : kind === 'month' ? `2026-${String(1 + roll(12)).padStart(2, '0')}-01` : kind === 'weekday' ? roll(7) : kind === 'hour' ? roll(24) : kind === 'time' ? roll(1440) : roll(6) === 0 ? 0 : (roll(9) === 0 ? -1 : 1) * roll(kind === 'percent' ? 130 : pick([90, 900, 90000]))
  const faults: string[] = []
  for (let i = 0; i < Number(process.env.BOTTI_CHARTS ?? 1200); i++) {
    const fields = Array.from({ length: 2 + roll(5) }, (_, at): Field => field(`F${at}`, pick(KINDS), { ...(roll(3) ? {} : { of: pick(['customer', 'task', 'project'] as const) }), ...(roll(3) ? {} : { adds: false }) })), size = pick([0, 1, 2, 5, 12, 40, 180]), data = table('Any', fields, Array.from({ length: size }, () => fields.map(({ kind }) => cell(kind, size)))), some = () => (roll(3) ? pick(fields).name : '')
    const view = chart('Any', Array.from({ length: 1 + (roll(4) ? 0 : roll(3)) }, () => layer(pick(MARKS), { x: some(), y: some(), x2: roll(4) ? '' : some(), color: some(), size: some(), label: roll(2) ? some() : '', stack: pick(['', 'stack', 'share', 'side'] as const) })), {
      facet: roll(5) ? '' : some(), sort: pick(['', 'most', 'least', 'name'] as const), top: roll(3) ? 0 : roll(9), near: roll(3) ? [] : [pick(NAMES), valueText(fields[0], data.data!.rows[0]?.[0] ?? null, TODAY)], lines: roll(4) ? [] : [{ at: pick(['mean', 'median', '9:00', '40', '25%', day(20), 'x']), text: pick(['', 'Target']) }]
    })
    const [wide, look] = pick(PLACES), told = JSON.stringify([fields.map(({ kind }) => kind), size, view.layers.map(layer => Object.fromEntries(Object.entries(layer).filter(([, value]) => value))), view.facet, view.sort, view.top, view.near.length, view.lines, wide])
    try {
      const plot = draw({ table: data, view }, wide, look, roll(4) === 0), turned = i % 5 || plot.isTimed ? null : mirrored(plot, wide)
      faults.push(...[...faultsOf(plot, wide, look, size), ...(turned ? faultsOf(turned, wide, look, size).map(fault => `${fault} from right to left`) : []), ...(!turned || isSame(mirrored(turned, wide), plot) ? [] : ['turned twice it is another one']), ...liesOf({ table: data, view }, wide, look)].map(fault => `${fault}: ${told}`))
    } catch (error) { faults.push(`${error}: ${told}`) }
    if (faults.length > 12) break
    expect(typeof wrongView(view, [data])).toBe('string')
  }
  expect(faults).toEqual([])
})
test('a chart that suits its table says nothing that the table does not', () => {
  const roll = dice(Number(process.env.BOTTI_DICE ?? 7)), pick = <T>(all: readonly T[]) => all[roll(all.length)], faults: string[] = []
  const fields = [customer, task, week, field('Weekday', 'weekday'), field('Day', 'day'), field('Kind', 'name'), hours, daysOf, field('Share', 'percent', { adds: false }), field('Reports', 'count'), field('First', 'time')], names = fields.map(({ name }) => name), [AMOUNTS, OTHER] = [['Hours', 'Hours', 'Days', 'Share', 'Reports'], names.slice(0, 6)]
  for (let i = 0; i < Number(process.env.BOTTI_CHARTS ?? 700) && faults.length < 9; i++) {
    const below = roll(3) === 0, some = 2 + roll(9), gap = roll(3) === 0, known = <T>(cell: T) => (gap && roll(9) === 0 ? null : cell), size = pick([3, 8, 20, 60, 140])
    const rows = Array.from({ length: size }, (_, row): Cell[] => [`Customer ${roll(some)}`, roll(4) ? `Task ${row}` : `Task ${roll(5)}`, known(shiftDay('2026-10-04', 7 * roll(some))), roll(7), known(shiftDay('2026-11-01', roll(40))), pick(['Building', 'Support', 'תקלות']), known((below && roll(3) === 0 ? -1 : 1) * 15 * roll(90)), known(roll(12)), known(roll(100)), roll(20), 480 + 15 * roll(12)])
    const [name, other] = [pick(OTHER), pick(OTHER)], amount = pick(AMOUNTS), up = roll(2) > 0, along = up ? { x: name, y: amount } : { x: amount, y: name }, form = roll(10)
    const layers = [form < 4 ? layer(pick(['bar', 'bar', 'line', 'area', 'dot', 'tick']), { ...along, color: roll(2) ? other : '', stack: pick(['', 'stack', 'share', 'side']) }) : form < 5 ? layer('cell', { x: name, y: other, color: amount }) : form < 6 ? layer('flow', { x: name, y: other, size: amount }) : form < 7 ? layer(pick(['pie', 'ring', 'tile']), { size: amount, color: name, x: roll(2) ? other : '' })
      : form < 8 ? layer('dot', { x: 'Hours', y: pick(['Reports', 'Days', 'Share']), color: name, label: roll(2) ? other : '', size: roll(2) ? amount : '' }) : form < 9 ? layer(pick(['dot', 'tick']), { x: name, y: other, size: amount }) : layer('bar', { x: amount, color: name })]
    const scene = { table: table('Any', fields, rows), view: chart('', layers, { facet: roll(3) ? '' : pick(OTHER), sort: pick(['', 'most', 'least', 'name']), top: roll(2) ? 0 : 1 + roll(6), lines: roll(2) ? [] : [{ at: pick(['mean', 'median']), text: '' }], near: roll(4) ? [] : ['Customer 1', 'Support'] }) }, [wide, look] = pick(PLACES)
    const { layers: [{ mark, x, y, color, stack, size: large, label }], facet, sort, top, lines } = scene.view
    faults.push(...[...faultsOf(draw(scene, wide, look), wide, look, size), ...liesOf(scene, wide, look)].map(fault => `${fault}: ${JSON.stringify({ mark, x, y, color, stack, large, label, facet, sort, top, lines: lines.length, size, below, wide })}`))
  }
  expect(faults).toEqual([])
})
test('two hundred marks are laid out faster than anybody can see', () => {
  const start = performance.now()
  for (let i = 0; i < 20; i++) { const { spots } = draw(SCENES.calendar); spotAt(spots, 200, 40) }
  expect((performance.now() - start) / 20).toBeLessThan(60)
})
test('a value can be named in all the ways in which a table writes it', () => {
  expect(namesOf(field('Day', 'day'), '2026-12-15', TODAY)).toEqual(expect.arrayContaining(['2026-12-15', 'tue15dec', 'tue15dec2026']))
  expect(namesOf(field('Month', 'month'), '2026-11-01', TODAY)).toEqual(expect.arrayContaining(['november', 'november2026', 'nov']))
})
