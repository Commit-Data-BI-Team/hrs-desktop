// Reads a sentence of Smart Log without a window and without the model, and shows what would be prepared. All names are invented.
import { expect, test } from '@playwright/test'
import type { Route } from '../../src/smartLog'
import { readSentence } from '../../src/smartRead'
import { buildSmartContext } from '../../src/smartV2Context'

const route = (taskId: number, customerName: string, projectName: string, name: string): Route =>
  ({ id: 'r' + taskId, taskId, taskValue: String(taskId), name, projectName, customerName, issue: '', alias: '', label: name })
// גלים and Acme Labs have one task, אורנים and Orchid Labs have several.
const routes = [route(101, 'גלים', 'הגירה', 'בדיקות'), route(102, 'אורנים', 'פורטל', 'פיתוח'), route(103, 'אורנים', 'פורטל', 'הטמעה'), route(104, 'Acme Labs', 'Website', 'Support'),
  route(105, 'Orchid Labs', 'Prototype', 'Review'), route(106, 'Orchid Labs', 'Prototype', 'Tests'), route(107, 'Home Office', 'Absence', 'Vacation')]
type Row = { date: string; from: string; to: string; comment: string; routeId?: string; customerName?: string; durationMinutes?: number | null }
type Draft = Row & { dateField: string; dateUnread?: boolean; warnings: string[] }
type Got = { kind: string; rows?: Row[]; draft?: Draft; ask?: { question: string; base: string; choices?: { answer: string }[] }; error?: string; notice?: string }
const hhmm = (minutes: number) => String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0')
/** 9 hours on every workday are the target; `gaps` are the days that have fewer, with the minutes they have. */
function reader(today: string, selected: string, gaps: Record<string, number>, plan?: object[]) {
  const days = Array.from({ length: 460 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10), minWorkLog = new Date(date).getUTCDay() > 4 ? 0 : 9, minutes = date >= today ? 0 : gaps[date] ?? minWorkLog * 60
    return { date, isHoliday: false, minWorkLog, reports: minutes ? [{ taskId: 101, hours_HHMM: hhmm(minutes), from: '09:00', to: hhmm(540 + minutes), comment: 'x' }] : [] }
  })
  const heard = plan && { customer: '', project: '', task: '', note: '', intent: 'create', v2: plan }
  return { routes, ranked: routes, hear: async () => heard as never, ai: !!plan, ctx: buildSmartContext({
    today, selected, routes, open: () => ({ live: async () => true, timed: async (_: string, list: Row[]) => list }), holidays: async () => new Set<string>(),
    read: async (a: string, b: string) => ({ days: days.filter(d => d.date >= a && d.date <= b) }), dateKey: (d: { date: string }) => d.date,
    target: (d: { minWorkLog: number }) => d.minWorkLog * 60, mission: () => null, clean: () => '', range: (report: Row) => ({ from: report.from, to: report.to }), own: days.filter(d => d.date.slice(0, 7) === selected.slice(0, 7)),
    closed: () => new Set<string>(), meetings: () => []
  } as never) } as never
}
export const read = async (text: string, today: string, selected = today, gaps = {}, plan?: object[]) => await readSentence(text, reader(today, selected, gaps, plan), () => true) as never as Got

const NAMES: Record<string, string> = { r101: 'גלים', r104: 'Acme', r107: 'Vacation' }
const clock = (time: string) => String(Number(time.slice(0, 2))) + (time.endsWith(':00') ? '' : time.slice(2))
/** The app writes the year of a day when it is not the present one. These sentences are of 2026, whenever they are read. */
export const yearless = (text: string) => text.replace(/(\d (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)) 2026/g, '$1')
const short = (date: string) => Number(date.slice(8)) + '.' + Number(date.slice(5, 7))
/** "28.12 29.12, 9-12 Acme, design": the days of equal reports together, then hours, customer and comment. */
export function show(got: Got): string[] {
  if (got.kind === 'ask') return ['? ' + yearless(got.ask!.question)]
  if (got.kind === 'draft' && (got.draft!.warnings.length || got.draft!.dateUnread)) return ['! ' + (yearless(got.draft!.warnings.join(' ')) || 'date unread')]
  const rows = got.draft ? [{ ...got.draft, date: got.draft.dateField }] : got.rows
  if (!rows) return [`${got.kind}: ${got.error ?? got.notice}`]
  const same = new Map<string, string[]>()
  for (const row of rows) {
    const hours = row.from ? `${clock(row.from)}-${clock(row.to)}` : row.durationMinutes ? row.durationMinutes + 'm' : 'no hours'
    const key = [`${hours} ${NAMES[row.routeId ?? ''] ?? (row.customerName ? row.customerName.split(' ')[0] + '?' : '?')}`, row.comment].join(', ')
    same.set(key, [...(same.get(key) ?? []), short(row.date)])
  }
  return [...same].map(([key, days]) => days.join(' ') + ', ' + key)
}
export const [TUESDAY, THURSDAY, SUNDAY] = ['2026-12-29', '2026-12-24', '2026-12-27']
export type Case = [text: string, ...want: string[]]
/** One test for every sentence, read on `today`; `selected` is the day chosen in the calendar. */
export const check = (today: string, cases: Case[], selected = today) => {
  for (const [text, ...want] of cases) test(`${today.slice(5)}${selected === today ? '' : ' on ' + selected.slice(5)} "${text.replace(/\n/g, ' // ')}"`, async () => { expect(show(await read(text, today, selected))).toEqual(want) })
}
