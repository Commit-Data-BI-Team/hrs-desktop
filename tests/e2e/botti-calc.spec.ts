import { expect, test } from '@playwright/test'
import { work, type Read, type Reads } from '../../src/botti/calc'
import type { Calc, Cell, Kind } from '../../src/botti/page'

// The columns that an engine makes out of the others, without a table around them.

const read = (kind: Kind, values: Cell[], more: Partial<Read> = {}): Read => ({ kind, values, total: values.reduce<number>((sum, value) => sum + (typeof value === 'number' ? value : 0), 0), adds: true, ...more })
const FIELDS = new Map(Object.entries({
  customer: read('name', ['Acme', 'Globex', 'Contoso'], { total: null }), hours: read('hours', [450, 90, 600]), share: read('percent', [39.5, 7.9, 52.6]),
  // The three share two days.
  days: read('count', [3, 1, 4], { total: 6, adds: false }), cap: read('hours', [600, 0, null]), first: read('day', ['2026-12-01', '2026-12-08', '2026-11-30'], { total: null }), last: read('day', ['2026-12-10', '2026-12-08', null], { total: null }),
  from: read('time', [540, 570, null], { total: null }), to: read('time', [990, 660, null], { total: null }), month: read('month', ['2026-10-01', '2026-11-01', '2026-12-01'], { total: null })
}))
const NAMES = 'Customer, Hours, Share, Days, Cap, First, Last, From, To, Month'
const TABLE: Reads = {
  count: 3, before: [-1, 0, 1],
  field: (table, name) => {
    if (table === 5) return name.toLowerCase() === 'hours' ? read('hours', [60, null, 120], { total: 500 }) : `table 5 has no field "${name}".`
    return (!table && FIELDS.get(name.toLowerCase())) || (table ? `there is no table ${table}.` : `there is no field "${name}". The fields are ${NAMES}.`)
  }
}
const column = (how: string, as: Calc['as'] = 'number', table = TABLE) => { const made = work({ how, as }, table); return typeof made === 'string' ? made : made.values }
const total = (how: string, as: Calc['as'] = 'number') => {
  const made = work({ how, as }, TABLE)
  if (typeof made === 'string') return made
  return typeof made.total === 'function' ? made.total((table, name) => (TABLE.field(table, name) as Read).total) : made.total
}

test('money is for an hour and not for a minute, and a length stays a length', () => {
  expect(column('[Hours] * 250')).toEqual([1875, 375, 2500])
  expect(column('[Hours]', 'hours')).toEqual([450, 90, 600])
  expect(column('[Hours] + 1', 'hours')).toEqual([510, 150, 660])
  expect(column('[Hours] - 7:30', 'hours')).toEqual([0, -360, 150])
  expect(column('[Hours] / 8.5', 'count')).toEqual([.882352941176, .176470588235, 1.17647058824])
  // Times of the day are hours, too, and days are days.
  expect(column('[To] - [From]', 'hours')).toEqual([450, 90, null])
  expect(column('[Last] - [First] + 1', 'count')).toEqual([10, 1, null])
  expect(column('[Share] / 100 * [Hours]', 'hours')).toEqual([177.75, 7.11, 315.6])
})

test('signs in the usual order, brackets, and numbers as people write them', () => {
  expect(column('2 + 3 * 4')).toEqual([14, 14, 14])
  expect(column('(2 + 3) * 4 - 6 / 3')).toEqual([18, 18, 18])
  expect(column('8 - 4 - 2')).toEqual([2, 2, 2])
  expect(column('100 / 10 / 2')).toEqual([5, 5, 5])
  expect(column('-[Days] + -2 * -(1 + 1)')).toEqual([1, 3, 0])
  expect(column('1,250.5 + .5')).toEqual([1251, 1251, 1251])
  expect(column('[Hours] × 2 ÷ 3 − 1')).toEqual([4, 0, 5 + 2 / 3].map(value => Number(value.toPrecision(12))))
  expect(column('0.1 + 0.2')).toEqual([.3, .3, .3])
})

test('all rows together, up to this row, and the row before', () => {
  expect(column('[Hours] / total([Hours]) * 100', 'percent')).toEqual([450, 90, 600].map(value => Number((value / 11.4).toPrecision(12))))
  expect(column('sum([Hours])', 'hours')).toEqual([1140, 1140, 1140])
  expect(column('mean([Hours])', 'hours')).toEqual([380, 380, 380])
  expect(column('Average([Cap])', 'hours')).toEqual([300, 300, 300])
  expect(column('median([Hours])', 'hours')).toEqual([450, 450, 450])
  expect(column('median([Cap])', 'hours')).toEqual([300, 300, 300])
  expect(column('max([Hours]) - min([Hours])', 'hours')).toEqual([510, 510, 510])
  expect(column('running([Hours])', 'hours')).toEqual([450, 540, 1140])
  expect(column('running([Cap])', 'hours')).toEqual([600, 600, 600])
  expect(column('before([Hours])', 'hours')).toEqual([null, 450, 90])
  expect(column('[Hours] - before([Hours])', 'hours')).toEqual([null, -360, 510])
  // In a table by two dimensions the row before is the week before of the same customer.
  expect(column('before([Hours])', 'hours', { ...TABLE, before: [-1, -1, 0] })).toEqual([null, null, 450])
  expect(column('running([Hours])', 'hours', { ...TABLE, before: [-1, -1, 0] })).toEqual([450, 90, 1050])
  // What the table has in its sum line counts, and not the sum of its rows.
  expect(column('total([Days])', 'count')).toEqual([6, 6, 6])
  expect(column('total([Days] * 2)', 'count')).toEqual([16, 16, 16])
  expect(column('round([Hours] / 7, 1)')).toEqual([1.1, .2, 1.4])
  expect(column('round([Hours] / 7)')).toEqual([1, 0, 1])
  // With more than one value they compare in the row.
  expect(column('max([Hours] - 8, 0)', 'hours')).toEqual([0, 0, 120])
  expect(column('min([Hours], [Cap])', 'hours')).toEqual([450, 0, null])
})

test('nothing comes out of nothing: what is not known stays unknown, and so does a part of nothing', () => {
  expect(column('[Hours] / [Cap] * 100', 'percent')).toEqual([75, null, null])
  expect(column('[Hours] / 0')).toEqual([null, null, null])
  expect(column('[Cap] * 0')).toEqual([0, 0, null])
  expect(column('mean([Last] * [Cap] / 0)')).toEqual([null, null, null])
})

test('the values of another table of the conversation', () => {
  expect(column('[5:Hours]', 'hours')).toEqual([60, null, 120])
  expect(column('[5: hours ] / [Hours] * 100', 'percent')).toEqual([60 / 4.5, null, 20].map(value => value && Number(value.toPrecision(12))))
  expect(column('total([5:Hours])', 'hours')).toEqual([500, 500, 500])
  expect(column('[5:Share]')).toBe('table 5 has no field "Share".')
  expect(column('[7:Hours]')).toBe('there is no table 7.')
})

test('the sum line: the sum of the rows, the formula over the sums, or nothing', () => {
  for (const how of ['[Hours] * 250', '[Hours] * 250 + 100', '[Hours] / 8', '[Hours] / total([Hours]) * 100', 'max([Hours] - 8, 0)', 'round([Hours] * 1.5)', '[Cap] - [Hours]']) expect(total(how), how).toBe('sum')
  for (const how of ['running([Hours])', '[Hours] - before([Hours])', '[Hours] - mean([Hours])', '[Hours] / max([Hours]) * 100', 'median([Hours])']) expect(total(how), how).toBe(null)
  // 19 hours on six days that the customers share.
  expect(total('[Hours] / [Days]', 'hours')).toBe(190)
  expect(total('[Days] * 8', 'hours')).toBe(6 * 480)
  expect(total('[Hours] / [Cap] * 100', 'percent')).toBe(190)
  expect(total('([Hours] - [5:Hours]) / [Days]', 'hours')).toBe(Number(((1140 - 500) / 6).toPrecision(12)))
})

test('a number of all rows together stands in each of them, and is not added up again', () => {
  const all = { 'total([Hours])': 1140, 'total([5:Hours])': 500, 'total([Hours]) / 2 + 1': 630, 'total([Hours]) / total([Days])': 190, 'total([Hours] * 2)': 2280 }
  for (const [how, sum] of Object.entries(all)) { expect(column(how, 'hours'), how).toEqual([sum, sum, sum]); expect(total(how, 'hours'), how).toBe(sum) }
  // With something of each row beside it, it would be counted once for each of them.
  for (const how of ['total([Hours]) - [Hours]', 'round([Hours] + total([Hours]) / 3)', '-(total([5:Hours]) - [Hours]) * 2', '[5:Hours] - total([Hours])']) expect(total(how), how).toBe(null)
  // A part of it is a part, and what is inside of it belongs to no row. A number that somebody typed belongs to each.
  for (const how of ['[Hours] * 2 / total([Hours]) + 1', '[Hours] / total([Hours] + total([Hours]))', 'max([Hours], total([Hours]) / 3)', '40']) expect(total(how), how).toBe('sum')
})

test('over two tables one sum is set against the other, because the other one can have more than these rows', () => {
  // Its sum is 500, although beside these rows stand only 180 minutes of it.
  const all = { '[5:Hours]': 500, '[Hours] - [5:Hours]': 640, '-[5:Hours] * 2': -1000, '3 * ([Hours] - [5:Hours]) / 2': 960, '[5:Hours] / total([Hours])': 500 / 1140 * 60 }
  for (const [how, sum] of Object.entries(all)) expect(total(how, 'hours'), how).toBeCloseTo(sum)
  // Two times as much of everything is not two times as much here, so only the rows can be added up.
  for (const how of ['max([Hours] - [5:Hours], 0)', '[5:Hours] + 1', '[Hours] * [5:Hours]', 'round([5:Hours])']) expect(total(how), how).toBe('sum')
  const usesOf = (how: string) => { const made = work({ how, as: 'number' }, TABLE); return typeof made === 'string' ? made : made.uses.map(({ table, name }) => `${table}:${name}`) }
  expect(usesOf('[Hours] / total([Days]) * max([5:hours], 1)')).toEqual(['0:Hours', '5:hours'])
})

test('a mistake is named so that it can be corrected', () => {
  expect(column('[Hors] * 250')).toBe(`there is no field "Hors". The fields are ${NAMES}.`)
  expect(column('[Customer] * 2')).toBe('"Customer" is no number.')
  expect(column('')).toBe('the formula is empty.')
  expect(column('  ')).toBe('the formula is empty.')
  expect(column('[Hours] *')).toBe('a number or a field is missing at the end.')
  expect(column('* 3')).toBe('a number or a field is missing before "*".')
  expect(column('([Hours] + 1')).toBe('")" is missing.')
  expect(column('[Hours] + 1)')).toBe('")" cannot stand there.')
  expect(column('[Hours] 250')).toBe('"250" cannot stand there.')
  expect(column('[Hours')).toBe('"]" is missing.')
  expect(column('Hours * 250')).toBe('"Hours" is not known. There are total, mean, median, max, min, running, before, round, and fields stand in brackets.')
  expect(column('total [Hours]')).toBe('"(" is missing after total.')
  expect(column('before([Hours], 2)')).toBe('before takes one value.')
  expect(column('round([Hours], 1, 2)')).toBe('round takes a value and the digits.')
  expect(column('[Hours] % 2')).toBe('"%" cannot stand in a formula.')
  expect(column('[Hours] > 2')).toBe('">" cannot stand in a formula.')
})

test('nothing that is written in a formula is run', () => {
  const page = globalThis as { broken?: boolean }
  for (const how of ['(() => { globalThis.broken = true })()', 'constructor', 'constructor(1)', 'toString([Hours])', '__proto__(2)', 'total.constructor("globalThis.broken = true")()', '[__proto__]', '`${globalThis.broken = true}`', 'toString()', '[Hours]; globalThis.broken = true']) expect(typeof column(how), how).toBe('string')
  expect(page.broken).toBeUndefined()
  // A very long one ends, too.
  expect(column(`${'('.repeat(200)}1${')'.repeat(200)}`)).toEqual([1, 1, 1])
})
