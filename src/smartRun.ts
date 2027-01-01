import { checked, differs, following, heldOn, joinDays, len, niceDate, review, savedCount, settled, type Batch, type Item, type RowStat } from './smartBatch'
import type { Route, SmartFill } from './smartLog'
import { DEFAULT_WORK_NOTE } from './smartNote'
import { REPORT_SAVED, saveProblem, unconfirmedText } from './reportEditRow'
import type { SmartDay } from './smartSlots'
import type { SmartStore } from './smartStore'

// The save itself. It belongs to the app and not to a panel: once started it runs to its end on another tab or in a
// hidden window, with the tasks that were reviewed, and leaves its result in the store. Going on never depends on a
// timer or an animation frame, because a hidden window slows both down.

/**
 * due = the lengths of the reports that the day holds just before this one, as reviewed and saved by the list itself.
 * overlap = it lies over a report of its own task, because the day had no free place for hours that nobody named.
 */
export type SmartRowFill = SmartFill & { meeting?: string; due?: number[]; overlap?: boolean }
/** wait = nothing was sent, because the app is busy with something that ends by itself. The same report may be asked again. */
export type SaveAnswer = { saved: boolean; warning?: string; /** All is well, and this comes later. */ later?: string; wait?: boolean }
export type SmartApi = {
  inspect: (dates: string[]) => Promise<Record<string, SmartDay>>
  /** One report with every check of the app. It refuses when `account` is no longer the signed-in one. */
  save: (fill: SmartRowFill, account: number) => Promise<SaveAnswer>
  /** Resolves once the app has taken over everything that the last report changed. */
  settle: () => Promise<void>
  /** A number that changes only when another HRS account signs in. */
  account: () => number
  /** Why it changed. */
  why: () => string
}

const PATIENCE = 60_000
const PAUSE = 250
// HRS gave no clear answer: the report may exist, so it is never offered again and never counted as saved.
const UNSURE = /HRS_PENDING_VERIFICATION|may already be saved/
const words = (value: unknown) => (typeof value === 'string' ? value : value instanceof Error ? value.message : '')
// Internal markers and codes never reach the screen.
const tidy = (raw: string) => raw.replace(/Error invoking remote method '[^']*':\s*(?:Error:\s*)?|\s*\((?:HTTP )?[1-5]\d\d\)/g, '')
  .replace(/\[HRS-PM:[^\]]*\]|HRS_[A-Z_]+:?|\b[A-Z]+(?:_[A-Z]+)+:/g, ' ').replace(/\s+/g, ' ').trim()

async function send(api: SmartApi, fill: SmartRowFill, account: number): Promise<{ stat: RowStat; raw: string; later?: string }> {
  const until = Date.now() + PATIENCE
  try {
    for (;;) {
      const answer = await api.save(fill, account), raw = words(answer?.warning)
      if (answer?.saved === true) return { stat: raw ? 'saved, warning' : 'saved', raw, later: answer.later }
      if (answer?.wait !== true || Date.now() > until) return { stat: UNSURE.test(raw) ? 'check HRS' : 'not saved', raw }
      await new Promise(done => setTimeout(done, PAUSE))
      await api.settle()
    }
  } catch (cause) {
    return { stat: 'check HRS', raw: words(cause) }
  }
}

/** Asks HRS about the days of a new list, then proposes missing times and ticks what can be logged. */
export async function checkDays(store: SmartStore, api: SmartApi, routes: Route[]) {
  const asked = store.get().batch
  if (!asked || asked.days || asked.phase !== 'edit') return
  const answer = await api.inspect(Array.from(new Set(asked.items.map(it => it.date)))).catch(() => null)
  const now = store.get().batch
  // Another list, or none, took its place meanwhile.
  if (now && now.items === asked.items && !now.days) store.set({ batch: checked(now, answer, routes) })
}

/** Saves the one draft on screen. A second call while one is running, or after an unclear answer, does nothing. */
export async function saveDraft(store: SmartStore, api: SmartApi, fill: SmartRowFill) {
  const now = store.get()
  if (now.busy || now.unsure || !now.draft) return
  const account = api.account()
  store.set({ busy: 'save', error: '', undo: null })
  const { stat, raw, later } = await send(api, { ...fill, comment: fill.comment.trim() || DEFAULT_WORK_NOTE }, account)
  if (api.account() !== account) return left(store, api, [[fill.date, stat]])
  // Nothing is left to repeat, also when only Supabase, Jira or Slack failed.
  if (stat === 'saved' || stat === 'saved, warning') store.clear({ saved: later || REPORT_SAVED, error: tidy(raw), waiting: store.get().waiting })
  else {
    const refused = stat === 'check HRS' ? unconfirmedText('report', fill.date) : raw ? saveProblem('report', tidy(raw)) : 'The report was not saved. Check the details and try again.'
    store.set({ busy: '', unsure: stat === 'check HRS', error: refused, refused })
  }
}

type Checked = { committed: boolean; /** HRS has neither what was sent nor what was there before. */ other: boolean }
/** What is known about a report that HRS did not confirm, once its day was checked. */
export const checkedText = (date: string, { committed, other }: Checked) => other
  ? `HRS has something else for ${niceDate(date)}. If this report is missing there, write it again.`
  : committed ? 'HRS saved this report. Do not log it again.' : 'HRS did not save this report. You can log it now.'

/** HRS says now what it has of this day, so the report or the list that waited for it goes on. */
export function settleDay(store: SmartStore, date: string, checked: Checked) {
  const { unsure, draft, batch, waiting, later } = store.get(), { committed, other } = checked
  if (unsure && draft?.dateField === date) {
    if (committed) store.clear({ saved: REPORT_SAVED, waiting })
    else store.set({ unsure: other, error: checkedText(date, checked), refused: '' })
  }
  const at = batch?.phase === 'done' ? batch.items.findIndex((it, i) => it.date === date && batch.stat[i] === 'check HRS') : -1
  if (!batch || at < 0) return
  const stat: Batch['stat'] = other ? batch.stat : { ...batch.stat, [at]: committed ? 'saved' : 'not saved' }
  const saved = savedCount({ ...batch, stat }), all = saved === Object.keys(stat).length
  const said = other ? checkedText(date, checked) : `HRS ${committed ? 'saved' : 'did not save'} the report of ${niceDate(date)}.`
  const note = all ? batch.note.replace(/^.*? Saved \d+ of \d+\./, `${saved === 1 ? '1 report' : `All ${saved} reports`} saved.`) : batch.note.replace(/^.*? Saved \d+/, `${said} Saved ${saved}`)
  store.set({ batch: { ...batch, stat, note }, ...(all ? { sentence: '', refine: '' } : {}), later: joinDays(later, committed ? following([], [batch.items[at]]) : []) })
}

/** Saves the ticked rows one after another and stops at the first one that HRS did not confirm. */
export async function saveBatch(store: SmartStore, api: SmartApi, routes: Route[]) {
  const start = store.get().batch
  if (store.get().busy || !start || start.phase !== 'edit') return
  const { chosen, hint } = review(start, routes)
  // The reviewed task travels with its row. Lists that change later cannot redirect or lose it.
  // On each day the named hours come first: after a stop the others still find a place beside them, and not the other way round.
  const day = (it: Item) => chosen.findIndex((v) => v.it.date === it.date), open = (it: Item) => Number(!!it.loose && !it.fixed)
  const rows = chosen.flatMap(({ i, it, route, twice }) => (route ? [{ i, it, route, twice }] : [])).sort((a, b) => day(a.it) - day(b.it) || open(a.it) - open(b.it))
  if (hint || !rows.length || rows.length !== chosen.length) return
  const account = api.account()
  let stat: Record<number, RowStat> = Object.fromEntries(rows.map(({ i }) => [i, 'not sent']))
  let why = '', gone = false
  // Confirmed in HRS; only Supabase, Jira or Slack still needs attention.
  const later = new Map<string, string[]>()
  // What does not come by itself: somebody has to connect or to ask for something first.
  const todo = new Set<string>()
  // A row that is opened for a look meanwhile stays open.
  const look = () => store.get().batch?.open ?? -1
  const show = () => { if (!gone) store.set({ batch: { ...start, phase: 'run', open: look(), stat, note: '' } }) }
  // Set before anything else can happen: a second click, a reopened panel or another tab finds the save running.
  store.set({ busy: 'save', error: '', notice: '', undo: null, waiting: null, batch: { ...start, phase: 'run', open: -1, stat, note: '' } })
  // The list may have waited for hours. A day that was reported meanwhile is never filled on top of that.
  const asked = Array.from(new Set(rows.map(({ it }) => it.date)))
  const fresh = await api.inspect(asked).catch(() => null)
  const moved = asked.filter((date) => differs(start.days?.[date], fresh?.[date]))
  if (moved.length && api.account() === account) return store.set({
    busy: '', error: `${moved.map(niceDate).join(', ')} changed in HRS after this list was made. Nothing was sent. Rows of ${moved.length === 1 ? 'that day are' : 'those days are'} unticked: check them, then log the rest.`,
    batch: settled({ ...start, days: { ...start.days, ...fresh }, items: start.items.map((it) => (moved.includes(it.date) ? { ...it, on: false } : it)), touched: true }, routes)
  })
  // The list takes its time, and a day can be reported elsewhere before its turn comes.
  const due = Object.fromEntries(asked.map((date) => [date, heldOn(start.days?.[date])]))
  for (const { i, it, route, twice } of rows) {
    await api.settle()
    gone = api.account() !== account
    if (gone) break
    stat = { ...stat, [i]: 'saving…' }
    show()
    const fill: SmartRowFill = { route, date: it.date, from: it.from, to: it.to, comment: it.comment.trim(), suggestedTime: !!it.suggested && !it.more, due: due[it.date], ...(twice ? { overlap: true } : {}) }
    const answer = await send(api, it.meeting ? { ...fill, meeting: it.meeting } : fill, account), raw = tidy(answer.raw)
    stat = { ...stat, [i]: answer.stat }
    due[it.date] = due[it.date]?.concat(len(it))
    for (const part of (answer.later ?? '').replace(/^Saved in HRS\.\s*/, '').split(/(?<=\.) (?=(?:Jira|Supabase) )/)) if (/Settings|administrator/.test(part)) todo.add(part)
    if (answer.stat === 'saved, warning') {
      const reason = raw.replace(/^Saved in HRS\.\s*/, '')
      later.set(reason, [...(later.get(reason) ?? []), `${niceDate(it.date)} ${it.from}`])
    } else if (answer.stat === 'not saved') why = `Stopped at ${niceDate(it.date)} ${it.from}: ${raw || 'HRS did not save this report'}`
    else if (answer.stat === 'check HRS') {
      why = `Stopped at ${niceDate(it.date)}. HRS did not answer, so it is not clear yet whether this report was saved. This is checked by itself`
    }
    gone = api.account() !== account
    show()
    if (why || gone) break
  }
  if (gone) return left(store, api, rows.map(({ i, it }) => [it.date, stat[i]]))
  const end: Batch = { ...start, phase: 'done', open: look(), stat, note: '' }, saved = savedCount(end)
  const inHrs = rows.flatMap(({ i, it }) => (/^saved/.test(stat[i] ?? '') ? [it] : [])), done = inHrs.map((it) => niceDate(it.date))
  const rest = later.size ? ` ${why ? `Already in HRS: ${Array.from(new Set([done[0], done[done.length - 1]])).join(' – ')}. ` : ''}Do not log them again. Needs attention: ${[...later].map(([reason, days]) => `${days.join(', ')}: ${reason}`).join(' · ')}` : ''
  const unsent = rows.some(({ i }) => stat[i] === 'not sent') ? ' The later ones were not sent.' : ''
  const first = [...todo].map((text) => ` ${text}`).join('')
  const note = why ? `${why.replace(/\.+$/, '')}. Saved ${saved} of ${rows.length}.${unsent}${first}${rest}`
    : `${saved === 1 ? '1 report' : `All ${saved} reports`} saved${later.size ? ' in HRS' : ''}.${first}${rest}`
  // The sentence is done once every report is in HRS. After a stop it stays for another try.
  store.set({ busy: '', batch: { ...end, note }, ...(why ? {} : { sentence: '', refine: '' }), later: joinDays(store.get().later, following(end.after, inHrs)) })
}

// Another account is signed in and the old work is gone. Its user learns only which days the running save had reached.
const left = (store: SmartStore, api: SmartApi, rows: (readonly [string, RowStat])[]) => store.set({ error: reached(rows, api.why()) })
export function reached(rows: (readonly [string, RowStat])[], why: string) {
  const part = (title: string, ...stats: RowStat[]) => {
    const days = Array.from(new Set(rows.filter(([, stat]) => stats.includes(stat)).map(([date]) => niceDate(date))))
    return days.length ? ` ${title}: ${days.join(', ')}.` : ''
  }
  return why + part('Saved before', 'saved', 'saved, warning') + part('Check in HRS', 'check HRS', 'saving…') + part('Not saved', 'not saved', 'not sent')
}
