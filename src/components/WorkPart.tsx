import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { colorOf, type Slots } from '../botti/colors'
import type { Lineage, WorkLine, WorkThread } from '../botti/contract'
import { lanes, widthOf, type Beside, type Strand } from '../botti/lanes'
import type { Data } from '../botti/page'
import { around, askText, axisOf, customersOf, daysOf, during, shownFirst, logText, placeText, rangeText, spanText, storyText, told, type Day, type Entry } from '../botti/story'
import { threadPath } from '../botti/threads'
import { clock } from '../clock'
import { dayText, plural } from '../monthModel'
import { isWeb } from '../shell'
import { glide } from './motion'
import { Names } from './Names'
import './WorkPart.css'

type Press = { onOpenDay: (date: string) => void; /** Smart Log with these words. Without it the story does not offer it. */ onLog?: (text: string) => void; /** A question for Botti. */ onAsk?: (text: string) => void }
type ListProps = Press & {
  /** Everything, so that a matter can say what it came out of. */
  all: Lineage
  today: string
  /** The colour of each customer: colorOf(slots, customer). */
  slots: Slots
  /** How the person calls a customer. */
  customerName: (customer: string) => string
}
export type WorkPartProps = Omit<ListProps, 'all'> & { threads: NonNullable<Data['threads']>; onLog: (text: string) => void }

/** Work on a page of Botti, inside a card that has its title: with lines the days one below the other, else the matters in the order of ids. */
export function WorkPart({ threads: { all, ids, lines, days }, ...props }: WorkPartProps) {
  const [from, to] = days ?? [], threads = useMemo(() => [...new Set(ids)].flatMap(id => all.threads.find(thread => thread.id === id) ?? []), [all, ids])
  return lines ? <WorkTimeline {...props} all={all} ids={ids} lines={lines} /> : <WorkThreads {...props} all={all} threads={threads} first={6} from={from} to={to} />
}

/** One story is open at a time. id: whose it is. The others: the line that it stands below, which is that of another matter when this one has none in the list. */
type Opened = { id: string; under: string; date?: string; customer?: string }
/** What scrolls: the content of the window, or the page on a phone. */
const scroller = () => (isWeb ? document.scrollingElement : document.querySelector('.tray-content'))
/** The open story of a list. `press` opens or closes the line under the pointer, which stays where it is; `lead` goes to another line, with the focus. */
function useOpened() {
  const [opened, setOpened] = useState<Opened | null>(null), list = useRef<HTMLDivElement>(null), held = useRef<{ button: HTMLElement; top: number } | null>(null), led = useRef(false)
  useLayoutEffect(() => {
    // A story that closes above the pressed line would pull it away from the pointer.
    if (held.current) scroller()?.scrollBy(0, held.current.button.getBoundingClientRect().top - held.current.top)
    const line = led.current ? list.current?.querySelector('.bw-story')?.closest('li') : null, button = line?.querySelector('button')
    held.current = null
    led.current = false
    line?.scrollIntoView({ block: 'nearest' })
    button?.scrollIntoView({ block: 'nearest' })
    button?.focus({ preventScroll: true })
  })
  return {
    list, opened,
    press: (button: HTMLElement, next: Opened | null) => {
      held.current = { button, top: button.getBoundingClientRect().top }
      glide(() => setOpened(next))
    },
    lead: (next: Opened) => { led.current = true; setOpened(next) }
  }
}

/** The lines of the first look, and how many more each "Earlier" brings. Days stay whole. */
const FIRST = 12, MORE = 48
/** The days one below the other, and beside them the line of each matter. */
function WorkTimeline({ ids, lines, ...props }: ListProps & { ids: string[]; lines: WorkLine[] }) {
  const { all, slots, customerName } = props, { list, opened, press, lead } = useOpened(), [limit, setLimit] = useState(FIRST)
  const byId = useMemo(() => new Map(all.threads.map(thread => [thread.id, thread])), [all])
  const days = useMemo(() => daysOf(lines.map((line, i) => ({ id: byId.has(ids[i]) ? ids[i] : '', line })), all.threads), [ids, lines, all, byId]), entries = useMemo(() => days.flatMap(day => day.lines), [days])
  const drawn = useMemo(() => lanes(entries.map(({ id, line }) => ({ id, date: line.date })), all.threads), [entries, all])
  const colours = useMemo(() => new Map(all.threads.map(({ id, customer }) => [id, colorOf(slots, customer)])), [all, slots])
  const mine = (id: string) => entries.filter(entry => entry.id === id), single = entries.every(({ line }) => line.customer === entries[0].line.customer)
  const openLine = opened ? mine(opened.under).find(({ line }) => line.date === opened.date && line.customer === opened.customer) : undefined, openId = openLine && opened?.id
  const lit = useMemo(() => (openId === undefined ? null : new Set(threadPath(all, openId))), [all, openId])
  /** To the line of a matter that is nearest to the open one. A matter without a line here tells its story in the same place. */
  const go = (id: string) => {
    const here = entries.indexOf(openLine!), next = mine(id).sort((a, b) => Math.abs(entries.indexOf(a) - here) - Math.abs(entries.indexOf(b) - here))[0]
    if (next) setLimit(now => Math.max(now, entries.indexOf(next) + 1))
    lead(next ? { id, under: id, date: next.line.date, customer: next.line.customer } : { ...opened!, id })
  }
  const visible: { day: Day; start: number }[] = []
  let count = 0
  for (const day of days) if (count < limit) { visible.push({ day, start: count }); count += day.lines.length }
  if (!count) return null
  const passing = (strands: Strand[], edge = '') => <span className={`bw-lanes ${edge}`} aria-hidden="true">{strands.map(strand => <Piece key={strand.thread} strand={strand} colours={colours} lit={lit} />)}</span>
  return (
    <div className={`bw-time${lit ? ' is-lit' : ''}${single ? ' is-single' : ''}`} ref={list} style={{ '--lanes': widthOf(drawn.slice(0, count)) } as CSSProperties}>
      <ol>{visible.map(({ day, start }, i) => (
        <li key={day.date} className="bw-day">
          <h4 className={`tu-row tu-muted${!lit || day.lines.some(({ id }) => lit.has(id)) ? '' : ' is-back'}`} data-glide>
            {passing(drawn[start].above, i ? '' : 'is-first')}<span>{dayText(day.date)}</span>{day.lines.length > 1 && <span className="tu-end tu-num">{clock(day.minutes)}</span>}
          </h4>
          <ul>{day.lines.map((entry, j) => {
            const { id, line } = entry, open = entry === openLine, name = byId.get(id)?.name
            return (
              <Step key={`${id} ${j}`} entry={entry} beside={drawn[start + j]} colours={colours} lit={lit} whose={single ? '' : customerName(line.customer)} open={open}
                onPress={button => press(button, open && openId === id ? null : { id, under: id, date: line.date, customer: line.customer })}>
                {open && <Story key={openId} {...props} id={openId!} titled={openId !== id || line.text !== name} {...(openId === id ? { day: line.date, whose: line.customer } : {})} onGo={go} />}
              </Step>
            )
          })}</ul>
        </li>
      ))}</ol>
      {drawn[count - 1].below.length > 0 && <div className="bw-edge" data-glide>{passing(drawn[count - 1].below, 'is-last')}</div>}
      {count < entries.length && <button type="button" className="tu-link bw-earlier" onClick={() => {
        glide(() => setLimit(count + MORE))
        ;[...list.current!.querySelectorAll('.bw-step')].slice(count).map(step => step.querySelector('button')).find(Boolean)?.focus({ preventScroll: true })
      }}>Earlier</button>}
    </div>
  )
}

/** One piece of a line. part: '' from edge to edge, is-above and is-below up to the dot, bw-turn into the dot of another matter, bw-dot the dot itself. */
function Piece({ strand: { lane, thread }, part = '', into, colours, lit }: { strand: Strand; part?: string; into?: number; colours: Map<string, string>; lit: Set<string> | null }) {
  return <i className={`${part}${lit && !lit.has(thread) ? ' is-back' : ''}`} style={{ '--lane': lane, '--bo': colours.get(thread), '--into': into } as CSSProperties} />
}
type StepProps = { entry: Entry; beside: Beside; colours: Map<string, string>; lit: Set<string> | null; whose: string; open: boolean; onPress: (button: HTMLElement) => void; children: ReactNode }
function Step({ entry: { id, line: { text, minutes } }, beside: { dot, above, below, joins }, whose, open, onPress, children, ...look }: StepProps) {
  const has = (strands: Strand[], { thread }: Strand) => strands.some(strand => strand.thread === thread)
  const words = <><bdi className="tu-name">{text}</bdi>{whose && <bdi className="tu-name tu-muted bw-whose">{whose}</bdi>}<span className="tu-end tu-num">{clock(minutes)}</span></>
  return (
    <li className={`bw-step${look.lit && !look.lit.has(id) ? ' is-back' : ''}`} data-glide>
      <span className="bw-lanes" aria-hidden="true">
        {above.filter(strand => has(below, strand) || !has(joins, strand)).map(strand => <Piece key={strand.thread} strand={strand} part={has(below, strand) ? '' : 'is-above'} {...look} />)}
        {below.filter(strand => !has(above, strand)).map(strand => <Piece key={strand.thread} strand={strand} part="is-below" {...look} />)}
        {joins.map(strand => <Piece key={`${strand.thread} turns`} strand={strand} part={`bw-turn ${strand.lane < dot ? 'is-left' : 'is-right'}`} into={dot} {...look} />)}
        {id && <Piece strand={{ lane: dot, thread: id }} part="bw-dot" {...look} />}
      </span>
      {id ? <button type="button" className="tu-open" aria-expanded={open} title={text} onClick={event => onPress(event.currentTarget)}>{words}<i className="tu-chevron is-end" aria-hidden="true" /></button>
        : <div className="tu-row tu-muted bw-silent">{words}</div>}
      {children}
    </li>
  )
}

/**
 * Matters one below the other in the given order, each with its days on the same time axis. What comes again and again stands at the end.
 * first: how many are shown before "Show all". from, to: the days that count. The story of a matter has all of them.
 */
export function WorkThreads({ threads, first = 12, from = '', to = '9999', ...props }: ListProps & { threads: WorkThread[]; first?: number; from?: string; to?: string }) {
  const { slots, customerName } = props, { list, opened, press, lead } = useOpened(), [every, setEvery] = useState(false)
  const work = threads.filter(thread => !thread.series), sorted = [...work, ...threads.filter(thread => thread.series)]
  // "Show all 13" would take the place of the one that it hides.
  const top = shownFirst(sorted, first, thread => during(thread, from, to).minutes), visible = every ? sorted : top, cut = Math.min(work.length, visible.filter(thread => !thread.series).length)
  // Where all of them are of one customer, the project says more than its name again and again.
  const single = threads.length > 1 && new Set(threads.flatMap(customersOf)).size === 1, whose = (thread: WorkThread) => (single ? [...new Set(placeText(thread, customerName).places.map(names => names[names.length - 1]))] : customersOf(thread).map(customerName))
  const go = (id: string) => {
    const there = sorted.some(thread => thread.id === id)
    if (there && !visible.some(thread => thread.id === id)) setEvery(true)
    lead(there ? { id, under: id } : { ...opened!, id })
  }
  if (!threads.length) return null
  // As long as what stands below it: a matter of last summer that is not shown yet would only press the days of this month together.
  const shown = visible.map(thread => during(thread, from, to)), dates = shown.flatMap(({ first, last }) => [first, last]).sort(), axis = axisOf(dates[0], dates[dates.length - 1])
  const matter = (thread: WorkThread, i: number) => {
    const { id, name, customer, series } = thread, { steps, minutes, days, first, last, isWhole } = shown[i], open = opened?.under === id
    return (
      <li key={id} className="bw-matter" data-glide style={{ '--bo': colorOf(slots, customer) } as CSSProperties}>
        <button type="button" className="tu-open" aria-expanded={open} onClick={event => press(event.currentTarget, open && opened.id === id ? null : { id, under: id })}>
          <bdi className="tu-name">{name}</bdi><span className="tu-num">{clock(minutes)}</span><i className="tu-chevron is-end" aria-hidden="true" />
          <span className="tu-name tu-small tu-muted"><Listed>{whose(thread)}</Listed></span><span className="tu-num tu-small tu-muted">{plural(days, 'day')}</span>
          <span className="bw-strip" aria-hidden="true">
            {axis.ticks.map(({ date }) => <i key={date} className="bw-tick" style={{ left: `${axis.at(date)}%` }} />)}
            {!series && (steps.length > 1 || !isWhole) && <i className="bw-span" style={{ left: `${thread.first < first ? 0 : axis.at(first)}%`, right: thread.last > last ? 0 : `calc(${100 - axis.at(last) - 100 / axis.days}% + 1px)` }} />}
            {steps.map(({ date, minutes }) => <i key={date} className="bw-mark" title={`${dayText(date)}, ${clock(minutes)}`} style={{ left: `${axis.at(date)}%` }} />)}
          </span>
        </button>
        {open && <Story key={opened.id} {...props} id={opened.id} titled={opened.id !== id} counted={opened.id === id && isWhole} onGo={go} />}
      </li>
    )
  }
  return (
    <div className="bw-matters" ref={list} style={{ '--day': `${100 / axis.days}%` } as CSSProperties}>
      {[axis, axisOf(dates[0], dates[dates.length - 1], 5)].map(({ ticks, at }, i) => (
        <div key={i} className={`bw-axis tu-small tu-muted${i ? ' is-narrow' : ''}`} aria-hidden="true">{ticks.map(({ date, text }) => text && <span key={date} style={{ left: `${at(date)}%` }}>{text}</span>)}</div>
      ))}
      {cut > 0 && <ul>{visible.slice(0, cut).map(matter)}</ul>}
      {cut > 0 && visible.length > cut && <h4 className="tu-muted" data-glide>Recurring</h4>}
      {visible.length > cut && <ul>{visible.slice(cut).map((thread, i) => matter(thread, cut + i))}</ul>}
      {visible.length < sorted.length && <button type="button" className="tu-link" onClick={() => {
        glide(() => setEvery(true))
        list.current?.querySelectorAll<HTMLElement>('.bw-matter')[first]?.querySelector('button')?.focus({ preventScroll: true })
      }}>Show all {sorted.length}</button>}
    </div>
  )
}

/** Names one after the other, each in its own direction. */
const Listed = ({ children }: { children: string[] }) => <>{children.map((name, i) => <Fragment key={name}>{i > 0 && ', '}<bdi>{name}</bdi></Fragment>)}</>

/** So many days of a long story are shown at once, the last ones. */
const RECENT = 6
type StoryProps = Press & Pick<ListProps, 'all' | 'today' | 'customerName'> & { id: string; /** The line above does not say its name. */ titled: boolean; /** The line above says all of its hours and days. */ counted?: boolean; /** The day and the customer of the line above. */ day?: string; whose?: string; onGo: (id: string) => void }
/** The story of one matter: what it came out of, its days, and what came out of it. */
function Story({ id, all, today, customerName, titled, counted, day, whose, onOpenDay, onLog, onAsk, onGo }: StoryProps) {
  const [every, setEvery] = useState(false), [copied, setCopied] = useState(''), list = useRef<HTMLOListElement>(null), thread = all.threads.find(thread => thread.id === id)
  useEffect(() => {
    const timer = copied ? setTimeout(() => setCopied(''), 1600) : undefined
    return () => clearTimeout(timer)
  }, [copied])
  if (!thread) return null
  const { before, after } = around(all, id), { places, tasks, keys } = placeText(thread, customerName), { steps } = thread, earlier = every || steps.length <= RECENT + 2 ? 0 : steps.length - RECENT
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(storyText(all, thread, customerName, today))
      setCopied('Copied')
    } catch {
      setCopied('Could not copy')
    }
  }
  const others = (list: WorkThread[], head: string) => list.map(({ id, name, first, last, minutes }, i) => (
    <li key={id} className={`bw-line${i ? ' is-more' : ''}`}>
      <span className="tu-muted">{i ? '' : head}</span>
      <div><button type="button" className="tu-link" onClick={() => onGo(id)}><bdi>{name}</bdi></button><small className="tu-muted">{rangeText(first, last, today)}</small></div>
      <span className="tu-num tu-muted">{clock(minutes)}</span>
    </li>
  ))
  return (
    <div className="bw-story">
      <div>{titled && <strong className="tu-title" dir="auto">{thread.name}</strong>}<p>{counted ? rangeText(thread.first, thread.last, today) : spanText(thread, today)}</p></div>
      <dl>
        <div className="bw-line"><dt className="tu-muted">Project</dt><dd>{places.map(names => <Names key={names.join('\n')} names={names} whole />)}</dd></div>
        {tasks.length > 0 && <div className="bw-line"><dt className="tu-muted">Task</dt><dd><Listed>{tasks}</Listed></dd></div>}
        {keys.length > 0 && <div className="bw-line"><dt className="tu-muted">Jira</dt><dd>{keys.join(', ')}</dd></div>}
      </dl>
      <ol ref={list}>
        {others(before, 'Came out of')}
        {earlier > 0 && <li className="bw-line"><span /><div><button type="button" className="tu-link" onClick={() => {
          glide(() => setEvery(true))
          list.current?.querySelector<HTMLElement>('button.tu-num')?.focus({ preventScroll: true })
        }}>{plural(earlier, 'earlier day')}</button></div></li>}
        {steps.slice(earlier).map(step => {
          const { parts, why } = told(step, thread)
          return (
            <li key={step.date} className={`bw-line${step.date === day ? ' is-this' : ''}`}>
              <button type="button" className="tu-link is-quiet tu-num" title="Open day" onClick={() => onOpenDay(step.date)}>{dayText(step.date)}</button>
              {parts.length > 0 ? <div>
                <p dir="auto">{parts.map(({ text, known }, i) => (known ? <span key={i} className="tu-muted">{text}</span> : text))}</p>
                {why && <small className="tu-muted" dir="auto">{why}</small>}
              </div> : <div className="tu-muted">{why}</div>}
              <span className="tu-num">{clock(step.minutes)}</span>
            </li>
          )
        })}
        {others(after, 'Led to')}
      </ol>
      <div className="bw-do">
        {day && <button type="button" className="tu-link" onClick={() => onOpenDay(day)}>Open day</button>}
        {onLog && <button type="button" className="tu-link" onClick={() => onLog(logText(thread, customerName, whose))}>Log more</button>}
        {onAsk && <button type="button" className="tu-link" onClick={() => onAsk(askText(thread, customerName, today))}>Ask</button>}
        <button type="button" className="tu-link" onClick={() => void copy()}>{copied || 'Copy'}</button>
      </div>
    </div>
  )
}
