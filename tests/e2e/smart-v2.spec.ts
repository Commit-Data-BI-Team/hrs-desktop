import { test, expect } from '@playwright/test'
import { allocate, durationOf } from '../../src/smartV2Math'
import type { SmartOp } from '../../src/smartLogContract'
import type { Route } from '../../src/smartLog'
import type { PlanRow } from '../../src/smartPlan'
import type { VContext, VDay, VResult } from '../../src/smartV2Types'

// Pure Smart Log 2.0 allocation maths: real functions, no GUI, no network, nothing saved. All fixtures are synthetic.
const route = (id: string, customerName: string, taskId: number): Route => ({
  id, taskId, taskValue: String(taskId), name: 'General', customerName, projectName: `${customerName} Project`,
  issue: '', alias: '', label: `${customerName} / General`, learnedAliases: [],
})
const ACME = route('r-acme', 'Acme', 101)
const BETA = route('r-beta', 'Beta', 202)
const FIT = route('r-fit', 'Total Fitness', 303)

// 2026-12-06 is a Sunday; Sunday-Thursday are standard working days.
const SUN = '2026-12-06', MON = '2026-12-07', TUE = '2026-12-08', WED = '2026-12-09'
const DATES = [SUN, MON, TUE]
const SPAN = 'from Sunday to Tuesday'
const day = (date: string, over: Partial<VDay> = {}): VDay => ({ date, target: 540, logged: 0, holiday: false, entries: [], ...over })
const three = (): VDay[] => DATES.map(d => day(d))

const ctx: VContext = {
  today: '2026-12-17',
  selected: SUN,
  routes: [ACME, BETA, FIT],
  meetings: [],
  history: [],
  days: async dates => { const out: Record<string, VDay> = {}; for (const d of dates) out[d] = day(d); return out },
}

const op = (over: Partial<SmartOp>): SmartOp => ({
  action: 'add', customer: '', task: '', note: '', day: '', until: '', exclude: '', period: 'single', scope: '',
  amount: '', start: '', end: '', target: '', toCustomer: '', ...over,
})
const run = (text: string, ops: Partial<SmartOp>[], days: VDay[] = three()): VResult => allocate(text, ops.map(o => op(o)), days, ctx)

const toMin = (t: string): number => { const [h, m] = t.split(':'); return Number(h || 0) * 60 + Number(m || 0) }
const minutes = (r: PlanRow): number => (typeof r.durationMinutes === 'number' ? r.durationMinutes : toMin(r.to) - toMin(r.from))
const total = (rows: PlanRow[]): number => rows.reduce((t, r) => t + minutes(r), 0)
const perDay = (rows: PlanRow[], dates: string[]): number[] => dates.map(d => total(rows.filter(r => r.date === d)))
const forRoute = (rows: PlanRow[], r: Route): PlanRow[] => rows.filter(x => x.routeId === r.id || (x.customerName ?? '').toLowerCase() === r.customerName.toLowerCase())
const rowsOf = (r: VResult, hint: string): PlanRow[] => { expect('rows' in r, `${hint} -> ${JSON.stringify(r)}`).toBe(true); return 'rows' in r ? r.rows : [] }
const asks = (r: VResult): boolean => 'question' in r && r.question.trim().length > 0

test.describe('Smart Log 2.0 allocation maths', () => {
  test('durationOf reads numeric, Hebrew and English word quantities and never invents one', () => {
    const cases: [string, number | null][] = [
      ['6 hours', 360], ['1.5h', 90], ['90 minutes', 90], ['ארבע שעות', 240],
      ['one hour', 60], ['four hours', 240], ['an hour', 60], ['twelve hours', 720],
      ['half an hour', 30], ['an hour and a half', 90], ['two and a half hours', 150], ['a quarter of an hour', 15],
      ['forty five minutes', 45], ['two hours and thirty minutes', 150], ['1 hour 30 minutes', 90],
      ['6 hours total', 360], ['6 total hours', 360], ['six hours in total', 360], ['four hours each day', 240],
      ['6 שעות total', 360], ['6 hours בסך הכל', 360],
      ['', null], ['50%', null], ['50 percent', null], ['the rest', null], ['the rest of the day', null],
      ['היתר', null], ['full day', null], ['several hours', null],
    ]
    for (const [amount, want] of cases) expect(durationOf(amount), `durationOf(${JSON.stringify(amount)})`).toBe(want)
  })

  test('an explicit total over three dates is 360 minutes, never 1080', () => {
    const cases: [string, string][] = [
      [`log 6 hours total for Acme ${SPAN}`, '6 hours'],
      ['log 6 total hours over 3 days for Acme', '6 total hours'],
      [`log a total of 6 hours for Acme ${SPAN}`, '6 hours'],
      [`log six hours in total for Acme ${SPAN}`, 'six hours'],
      [`log 6 hours for Acme ${SPAN}, altogether`, '6 hours'],
    ]
    for (const [text, amount] of cases) {
      const rows = rowsOf(run(text, [{ customer: 'Acme', amount }]), text)
      expect(total(rows), text).toBe(360)
      expect(perDay(rows, DATES), text).toEqual([120, 120, 120])
    }
  })

  test('an explicit per-day amount is logged on each of the three dates', () => {
    const cases: [string, string][] = [
      [`log 6 hours each day for Acme ${SPAN}`, '6 hours'],
      [`log 6 hours per day for Acme ${SPAN}`, '6 hours'],
      [`log 6 hours a day for Acme ${SPAN}`, '6 hours'],
      [`log six hours every day for Acme ${SPAN}`, 'six hours'],
    ]
    for (const [text, amount] of cases) {
      const rows = rowsOf(run(text, [{ customer: 'Acme', amount }]), text)
      expect(total(rows), text).toBe(1080)
      expect(perDay(rows, DATES), text).toEqual([360, 360, 360])
    }
  })

  test('an amount with no scope wording asks, whatever scope the model proposed', () => {
    const text = `log 6 hours for Acme ${SPAN}`
    for (const scope of ['', 'total', 'daily', 'ambiguous'] as const) {
      const res = run(text, [{ customer: 'Acme', amount: '6 hours', scope }])
      expect(asks(res), `scope=${scope} -> ${JSON.stringify(res)}`).toBe(true)
      const answers = 'question' in res ? (res.choices ?? []).map(c => c.answer).sort() : []
      expect(answers, `scope=${scope}`).toEqual(['each day', 'in total'])
    }
    expect(total(rowsOf(run(`${text} in total`, [{ customer: 'Acme', amount: '6 hours' }]), 'answered in total'))).toBe(360)
    expect(total(rowsOf(run(`${text} each day`, [{ customer: 'Acme', amount: '6 hours' }]), 'answered each day'))).toBe(1080)
  })

  test('a single working day needs no scope question', () => {
    const rows = rowsOf(run('log 6 hours for Acme', [{ customer: 'Acme', amount: '6 hours' }], [day(SUN)]), 'single day')
    expect(perDay(rows, [SUN])).toEqual([360])
  })

  test('scope words inside a customer name or a real note are not evidence', () => {
    const named = run(`log 6 hours for Total Fitness ${SPAN}`, [{ customer: 'Total Fitness', amount: '6 hours' }])
    expect(asks(named), JSON.stringify(named)).toBe(true)
    const noted = run(`log 6 hours for Acme ${SPAN}, daily standup prep`, [{ customer: 'Acme', amount: '6 hours', note: 'daily standup prep' }])
    expect(asks(noted), JSON.stringify(noted)).toBe(true)
  })

  test('an explicit total is kept next to such a name and when the model files it under the note', () => {
    const cases: [string, Partial<SmartOp>][] = [
      [`log 6 hours in total for Total Fitness ${SPAN}`, { customer: 'Total Fitness', amount: '6 hours' }],
      [`log 6 hours for Acme ${SPAN} in total`, { customer: 'Acme', amount: '6 hours', note: 'in total' }],
      [`log 6 hours total on the migration for Acme ${SPAN}`, { customer: 'Acme', amount: '6 hours', note: '6 hours total on the migration' }],
    ]
    for (const [text, o] of cases) {
      const rows = rowsOf(run(text, [o]), text)
      expect(total(rows), text).toBe(360)
      expect(perDay(rows, DATES), text).toEqual([120, 120, 120])
    }
  })

  test('a total spread "across each day" is not misread as a per-day amount', () => {
    const cases = [
      `log 6 hours total for Acme, spread across each day ${SPAN}`,
      `split 6 hours across every day ${SPAN} for Acme`,
    ]
    for (const text of cases) expect(total(rowsOf(run(text, [{ customer: 'Acme', amount: '6 hours' }]), text)), text).toBe(360)
  })

  test('a known holiday inside the range receives nothing and the total is not inflated', () => {
    const dates = [SUN, MON, TUE, WED]
    const days = (): VDay[] => [day(SUN), day(MON), day(TUE, { target: 0, holiday: true }), day(WED)]
    const totalText = `log 6 hours total for Acme from Sunday to Wednesday`
    const spread = rowsOf(run(totalText, [{ customer: 'Acme', amount: '6 hours' }], days()), totalText)
    expect(perDay(spread, dates)).toEqual([120, 120, 0, 120])
    expect(spread.filter(r => r.date === TUE)).toHaveLength(0)
    const dailyText = `log 6 hours each day for Acme from Sunday to Wednesday`
    const daily = rowsOf(run(dailyText, [{ customer: 'Acme', amount: '6 hours' }], days()), dailyText)
    expect(perDay(daily, dates)).toEqual([360, 360, 0, 360])
  })

  test('the remainder is what is left of the day and never double counts logged time', () => {
    const text = '3 hours Acme and the rest of the day Beta'
    const ops: Partial<SmartOp>[] = [{ customer: 'Acme', amount: '3 hours' }, { customer: 'Beta', amount: 'the rest of the day' }]
    const empty = rowsOf(run(text, ops, [day(SUN)]), 'empty day')
    expect(total(forRoute(empty, ACME))).toBe(180)
    expect(total(forRoute(empty, BETA))).toBe(360)

    const logged: PlanRow = { date: SUN, from: '09:00', to: '13:00', comment: 'existing', routeId: ACME.id, defaultHours: false }
    const partial = rowsOf(run(text, ops, [day(SUN, { logged: 240, entries: [logged] })]), 'partly logged day')
    expect(total(forRoute(partial, ACME))).toBe(180)
    expect(total(forRoute(partial, BETA))).toBe(120)
    expect(total(partial) + 240).toBe(540)
  })

  test('percentages divide one stated pool, in digits or in words', () => {
    const pct: Partial<SmartOp>[] = [{ action: 'split', customer: 'Acme', amount: '60%' }, { action: 'split', customer: 'Beta', amount: '40%' }]
    for (const text of ['split 5 hours 60% Acme and 40% Beta', 'split five hours: 60% Acme, 40% Beta']) {
      const rows = rowsOf(run(text, pct, [day(SUN)]), text)
      expect(total(forRoute(rows, ACME)), text).toBe(180)
      expect(total(forRoute(rows, BETA)), text).toBe(120)
      expect(total(rows), text).toBe(300)
    }
    const pooled = 'split 8 hours: 25% Acme and the rest Beta'
    const rows = rowsOf(run(pooled, [
      { action: 'split', amount: '8 hours' },
      { action: 'split', customer: 'Acme', amount: '25%' },
      { action: 'split', customer: 'Beta', amount: 'the rest' },
    ], [day(SUN)]), pooled)
    expect(total(forRoute(rows, ACME))).toBe(120)
    expect(total(forRoute(rows, BETA))).toBe(360)
  })

  test('a percentage split of an explicit total stays one total across the days', () => {
    const text = `split 6 hours in total 50% Acme and 50% Beta ${SPAN}`
    const rows = rowsOf(run(text, [{ action: 'split', customer: 'Acme', amount: '50%' }, { action: 'split', customer: 'Beta', amount: '50%' }]), text)
    expect(total(rows)).toBe(360)
    expect(total(forRoute(rows, ACME))).toBe(180)
    expect(total(forRoute(rows, BETA))).toBe(180)
  })

  test('percentages that do not add up ask instead of guessing', () => {
    const over = run('split 5 hours 70% Acme and 40% Beta', [{ action: 'split', customer: 'Acme', amount: '70%' }, { action: 'split', customer: 'Beta', amount: '40%' }], [day(SUN)])
    expect(asks(over), JSON.stringify(over)).toBe(true)
    const under = run('split 5 hours 60% Acme and 30% Beta', [{ action: 'split', customer: 'Acme', amount: '60%' }, { action: 'split', customer: 'Beta', amount: '30%' }], [day(SUN)])
    expect(asks(under), JSON.stringify(under)).toBe(true)
  })

  test('natural Hebrew and mixed-language requests follow the same rules', () => {
    const totals: [string, string][] = [
      ['תרשום 6 שעות סה"כ ל-Acme מראשון עד שלישי', '6 שעות'],
      ['תרשום 6 hours בסך הכל ל-Acme מראשון עד שלישי', '6 hours'],
      [`log 6 שעות total for Acme ${SPAN}`, '6 שעות total'],
    ]
    for (const [text, amount] of totals) {
      const rows = rowsOf(run(text, [{ customer: 'Acme', amount }]), text)
      expect(perDay(rows, DATES), text).toEqual([120, 120, 120])
    }
    const dailyText = 'תרשום ארבע שעות כל יום ל-Acme מראשון עד שלישי'
    const daily = rowsOf(run(dailyText, [{ customer: 'Acme', amount: 'ארבע שעות' }]), dailyText)
    expect(perDay(daily, DATES)).toEqual([240, 240, 240])

    const unclear = run('תרשום 6 שעות ל-Acme מראשון עד שלישי', [{ customer: 'Acme', amount: '6 שעות' }])
    expect(asks(unclear), JSON.stringify(unclear)).toBe(true)

    const restText = 'ארבע שעות ל-Acme והיתר ל-Beta'
    const rest = rowsOf(run(restText, [{ customer: 'Acme', amount: 'ארבע שעות' }, { customer: 'Beta', amount: 'היתר' }], [day(SUN)]), restText)
    expect(total(forRoute(rest, ACME))).toBe(240)
    expect(total(forRoute(rest, BETA))).toBe(300)
  })

  test('English word quantities allocate like their numeric form', () => {
    const text = `log an hour and a half each day for Acme ${SPAN}`
    const rows = rowsOf(run(text, [{ customer: 'Acme', amount: 'an hour and a half' }]), text)
    expect(perDay(rows, DATES)).toEqual([90, 90, 90])
  })
})
