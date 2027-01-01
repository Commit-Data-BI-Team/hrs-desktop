import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { useAi } from '../ai/useAi'
import type { LookSource } from '../ai/look'
import type { AskSource, Seen } from '../botti/ask'
import { colorOf, slotsOf, type Slots } from '../botti/colors'
import type { WorkRow } from '../botti/contract'
import type { DigSource } from '../botti/dig'
import { findings } from '../botti/findings'
import { isRead, type Grouping, type Kept } from '../botti/kept'
import { mattersOf, type Extras } from '../botti/known'
import type { Data, Tint } from '../botti/page'
import { customersOf, pastRoutes, rowsOf } from '../botti/reports'
import type { MailApi, MailState, MailTask } from '../mail/contract'
import { readingOf } from '../mail/reading'
import type { MonthEntries } from '../monthLoader'
import { monthLong } from '../monthModel'
import { recentMonths } from '../personalInsights'
import { Said } from './AnswerWords'
import { BottiAsk, Earlier } from './BottiAsk'
import { useFirst } from './BottiFirst'
import { MailReading } from './MailReading'
import { MailTasks } from './MailTasks'
import { WorkPart } from './WorkPart'
import './Botti.css'

export type BottiProps = {
  /** The month in the header, YYYY-MM. */
  month: string
  today: string
  /** The months of one account. */
  scopeKey: string
  months: { subscribe: (tell: () => void) => () => void; of: (scopeKey: string) => MonthEntries; retry: () => void }
  /** Besides the months themselves, what has to be read once more when one of them did not load. */
  onRetry: () => void
  kept: Kept
  /** What a question is answered from, as far as this screen does not know it itself. */
  source: () => Pick<AskSource, 'routes'> & { look: LookSource }
  /** What answers are made from besides the months and the mail, so that an answer from before a change is not taken for one of now. */
  seen: () => Seen
  /** The mail of this person. null: there is none here, or the Microsoft sign-in is the one of somebody else. */
  mail: MailApi | null
  /** What the first sentence speaks of besides the months: the caps, the goals, the calendar. Always as many, and each stays the same while nothing changes. */
  around: readonly unknown[]
  customerName: (customer: string) => string
  /** The customer behind one of these mail domains, or ''. */
  customerOf: (domains: string[]) => string
  /** Work for this customer is work for the own company. */
  isInternal: (customer: string) => boolean
  onOpenDay: (date: string) => void
  /** Smart Log with these words in its field. */
  onLog: (text: string, taken?: () => void) => void
  /** Settings, where an engine is connected. */
  onConnect: () => void
  /** Settings, where the Microsoft sign-in is. */
  onAccess: () => void
}
// The colours of the customers stay while another tab is open, so that an answer that is still there keeps its own.
let painted: { scope: string; slots: Slots } = { scope: '', slots: {} }

/** One conversation. Before a question there is the field and a sentence about the month. Everything else comes of what is asked. */
export function Botti({ month, today, scopeKey, months, onRetry, kept, source, seen, mail, around, customerName, customerOf, isInternal, onOpenDay, onLog, onConnect, onAccess }: BottiProps) {
  const { ask, grouping } = kept, entries = useSyncExternalStore(months.subscribe, () => months.of(scopeKey))
  // Only this one of the conversation: whatever is typed must not draw the whole screen again.
  const answered = useSyncExternalStore(ask.subscribe, () => ask.get().shown !== null)
  const [ai] = useAi(), engine = ai?.engine && ai.engine !== 'local' ? ai.engine : null, aiKnown = Boolean(ai)
  const reading = mail && readingOf(mail)
  // What was allowed once happens by itself from then on: when this screen comes, and when the window with it is opened again.
  useEffect(() => {
    // Without an engine there is no card for the mail, so a question does not wait for it either.
    if (aiKnown && !engine) reading?.leave()
    if (!engine || !reading) return
    const refresh = () => { void reading.refresh(engine) }
    refresh()
    return window.hrs.onTrayOpened?.(refresh)
  }, [engine, aiKnown, reading])

  const known = useMemo(() => recentMonths(month).reverse(), [month]), all = useMemo(() => rowsOf(entries, known, today), [entries, known, today])
  // A customer keeps its colour while further months arrive.
  const slots = useMemo(() => (painted = { scope: scopeKey, slots: slotsOf(all, painted.scope === scopeKey ? painted.slots : {}) }).slots, [all, scopeKey])
  const customers = useMemo(() => customersOf(all), [all])
  // The tables have the shown names. A customer that is not in these reports, such as one of a colleague, takes the next colour of the chart.
  const tint = useMemo((): Tint => {
    const colors = new Map(customers.map(customer => [customerName(customer), colorOf(slots, customer)]))
    return ({ of }, name) => (of === 'customer' ? colors.get(name) ?? null : null)
  }, [customers, slots])

  const extras = useRef<Extras>({})
  /** The data for a page. group: which comments belong together. tasks: what the mail asks for. */
  const data = (look: LookSource, group: (rows: WorkRow[]) => Grouping | Promise<Grouping>, tasks: DigSource['mail']): DigSource => ({
    ...look, customerOf, internal: isInternal, threads: (from, to) => mattersOf(from, to, look, entries, known, group), ...(tasks ? { mail: tasks } : {}),
    findings: async () => {
      // While this month is still read it would look as if nothing stood out in it.
      const own = entries[month]?.state === 'ready' ? entries : { ...entries, [month]: { state: 'ready' as const, data: await look.month(month), seen: null, made: null, at: 0 } }
      return findings({ entries: own, month, today, shown: customerName, ...extras.current })
    }
  })
  // A month that has to be read again is not known until then.
  const everything = (): Seen => ({ ...seen(), ...Object.fromEntries(Object.entries(entries).map(([key, entry]) => [key, entry.state === 'ready' && entry.made !== null ? entry.data : undefined])), mail: reading?.get().state?.tasks })
  const now = (): AskSource => {
    const { look, routes, ...rest } = source()
    return {
      ...rest, routes: [...routes, ...pastRoutes(all, routes, customerName)], engine, month, customers, leave: reading?.leave, seen: everything,
      // For a question Botti reads what it needs: the comments, when it is about matters, and the new mail.
      look: doing => {
        // Whoever went on without the mail is not asked once more when the same question looks at it again.
        let post: Promise<MailState> | undefined
        return data(look, async rows => {
          if (!engine || isRead(rows, grouping.get())) return grouping.get()
          doing('Reading your comments…')
          return grouping.read(rows)
        }, mail && reading ? () => (post ??= (async () => (engine && await reading.ready(engine)) || mail.state())()) : undefined)
      }
    }
  }
  const first = useFirst({ kept, scope: scopeKey, month, today, entries, around, source: () => source().look, extras, customerName })
  const question = (text: string) => { void ask.ask(text, now()) }

  /** What a page needs besides its answer. */
  const page = {
    tint, today, onOpenDay, onLog,
    threads: (threads: NonNullable<Data['threads']>) => <WorkPart threads={threads} today={today} slots={slots} customerName={customerName} onOpenDay={onOpenDay} onLog={onLog} onAsk={engine ? question : undefined} />,
    ...(mail ? { mail: (tasks: MailTask[]) => <MailTasks tasks={tasks} mail={mail} today={today} customerOf={customerOf} onLog={onLog} /> } : {})
  }
  const lost = known.filter(key => entries[key]?.state === 'error')
  return (
    <div className="tu bo">
      <BottiAsk store={ask} source={now} ai={ai} page={page} isOld={answered && ask.isOld(everything())} needs={mail && engine && <MailReading mail={mail} engine={engine} onConnect={onConnect} onAccess={onAccess} />} onLog={onLog} onConnect={onConnect} />
      {!answered && <section className="bo-first" aria-label="Right now">
        {lost.length > 0 && <p className="tu-note" role="status">{lost.map(monthLong).join(', ')} did not load. <button type="button" className="tu-link" onClick={() => { onRetry(); months.retry() }}>Try again</button></p>}
        {first ? <p className="sa-text" role="status"><Said text={first} /></p> : first === undefined && !lost.includes(month) && <p className="tu-muted" role="status">{`Reading ${monthLong(month)}…`}</p>}
      </section>}
      <Earlier store={ask} />
    </div>
  )
}
