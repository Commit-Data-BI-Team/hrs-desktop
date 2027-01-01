import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Table } from '../ai/contract'
import { latin, sideOf, type Direction } from '../ai/said'
import { cleaned } from '../ai/words'
import type { Made } from '../botti/behind'
import { blocksOf, copyOf, emptyText, isLong } from '../botti/compose'
import { gridsOf } from '../botti/grid'
import type { Data, Dimension, View } from '../botti/page'
import { exactOf, figureOf, firstOf, leadsTo, numbersOf, reportsOf, sectionsOf, threadsOf, type Exact, type Line, type Section, type Shower } from '../botti/read'
import { loose, UNKNOWN } from '../botti/values'
import { AnswerTable, FIRST } from './AnswerTable'
import { boxOf, directionOf, Joined, Named, Said } from './AnswerWords'
import { BottiChart } from './BottiChart'
import type { BottiPageProps } from './BottiPage'
import { Reports, useOpening, type Opening } from './BottiReports'
import { keepFocus } from './focus'
import { glide } from './motion'
import './BottiViews.css'

// The cards of a page: words, figures, charts, lines and exact numbers. What they say comes out of src/botti/read.ts.

type Of<As extends View['as']> = Extract<View, { as: As }>
export type Ways = Pick<BottiPageProps, 'tint' | 'today' | 'busy' | 'onAsk' | 'onOpenDay' | 'onLog' | 'threads' | 'mail'>
type Props<V extends View> = Ways & {
  view: V
  /** Its place on the page. */
  at: number
  table: Table | undefined
  /** All those of the page. */
  tables: Table[]
  /** The side at which the page begins. */
  side: Direction
  /** What the table says about itself, as far as it belongs here. */
  notes: string[]
  /** Two halves share what is open, and it stands below both. Without this the reports stand open in the card itself. */
  shared?: Opening
}

/** A few words in their own direction. They stand at the edge where the page begins, like everything else. */
export function Short({ as: Tag = 'p', className, table, children }: { as?: 'p' | 'h3'; className: string; table?: Table; children: string }) {
  const dir = directionOf(children, table ?? null)
  return <Tag className={`bv-short ${className}`} dir={dir}><Said text={children} dir={dir} calm /></Tag>
}

type CardProps = {
  view: View
  table?: Table
  notes?: string[]
  /** What the table calls itself, where the engine gave no title. */
  instead?: string
  /** What can be done with the whole card. */
  end?: ReactNode
  open?: Opening
  children: ReactNode
}
function Card({ view, table, notes = [], instead = '', end, open, children }: CardProps) {
  const title = cleaned(view.title), said = [view.note, ...notes].map(cleaned).filter(Boolean)
  return (
    <section className="tu-card bv" aria-label={title || table?.title || undefined} onKeyDown={open?.onKeyDown}>
      {(title || instead || end) && <div className="bv-head">{title ? <Short as="h3" className="tu-title" table={table}>{title}</Short> : <Short className="tu-small tu-muted" table={table}>{instead}</Short>}{end}</div>}
      {children}
      {!!said.length && <div className="bv-notes">{said.map(text => <Short key={text} className="tu-small tu-muted" table={table}>{text}</Short>)}</div>}
    </section>
  )
}
const Empty = ({ table }: { table: Table | undefined }) => { const text = emptyText(table); return text ? <Short className="tu-muted">{text}</Short> : null }
/** The reports behind what was pressed, below it in the same card. */
const Below = ({ open, today, onOpenDay }: { open: Opening } & Pick<Ways, 'today' | 'onOpenDay'>) =>
  (open.last ? <div className="bv-below"><Reports key={open.last.id} {...open.last} today={today} onOpenDay={onOpenDay} onClose={() => open.close(open.last!.id)} /></div> : null)
const useGrids = (table: Table | undefined, today: string) => useMemo(() => gridsOf(table, today), [table, today])

// ---------- words ----------

function Copy({ text }: { text: string }) {
  const [said, setSaid] = useState(''), timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = async () => {
    // Without https a browser has no clipboard.
    setSaid(await Promise.resolve(text).then(words => navigator.clipboard.writeText(words)).then(() => 'Copied', () => 'Could not copy'))
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setSaid(''), 1600)
  }
  return <button type="button" className="tu-link is-quiet bv-copy" onClick={copy}><span role="status">{said || 'Copy'}</span></button>
}
/** A summary, a letter, something to watch out for. All of it follows the direction of its words. */
function TextView({ view: { title, text, tone, note }, tables, side }: Props<Of<'text'>>) {
  const blocks = useMemo(() => blocksOf(text), [text]), head = cleaned(title), copy = isLong(text) && <Copy text={copyOf(text)} />
  const dir = useMemo(() => sideOf(`${head} ${text}`, ...tables) ?? sideOf(`${head} ${text}`) ?? side, [head, text, tables, side]), said = (words: string) => <Said text={words} dir={dir} calm />
  const dot = tone && <span className={`tu-dot tu-${tone === 'good' ? 'ok' : tone}`} aria-hidden="true" />
  return (
    <section className="tu-card bv bv-text" dir={dir} aria-label={head || undefined}>
      {head && <div className="bv-head"><h3 className="tu-title">{dot}{said(head)}</h3>{copy}</div>}
      {!!blocks.length && <div className="bv-words">
        {!head && copy}
        {blocks.map((block, i) => {
          if (block.kind === 'list') {
            const points = block.items.map((item, k) => <li key={k}>{said(item)}</li>), { start } = block
            return start === undefined ? <ul key={i}>{points}</ul> : <ol key={i} start={start} style={{ counterReset: `bv ${start - 1}` }}>{points}</ol>
          }
          return block.kind === 'head' ? <h4 key={i}>{said(block.text)}</h4> : <p key={i}>{!i && !head && dot}{said(block.text)}</p>
        })}
      </div>}
      {note && <p className="tu-small tu-muted">{said(cleaned(note))}</p>}
    </section>
  )
}

// ---------- figures ----------

/** How much room a number needs, counted in digits. What stands between them takes half of one. */
const roomOf = (value: string) => value.length - (value.match(/[.,:\s]/g)?.length ?? 0) / 2
function NumbersView({ view, at, table, notes, shared, today, onOpenDay }: Props<Of<'numbers'>>) {
  const grids = useGrids(table, today), found = useMemo(() => view.figures.map(figure => figureOf(figure, grids, today)), [view, grids, today]), own = useOpening(false, [table]), open = shared ?? own
  // One figure that is called like its card is called so once.
  const isOne = found.length === 1, card = isOne && loose(view.title) === loose(found[0].name) ? { ...view, title: '' } : view
  return (
    <Card view={card} table={table} notes={notes} open={shared ? undefined : own}>
      <div className={`bv-figures${isOne ? ' is-one' : ''}`} style={{ '--columns': found.length === 4 ? 2 : found.length, '--digits': Math.max(0, ...found.map(({ value }) => roomOf(value))) } as CSSProperties}>
        {found.map(({ name, value, of, part, tone, made }, i) => {
          const id = `${at} ${i}`, said = (
            <>
              <span className="tu-small tu-muted"><bdi dir={directionOf(name)}><Named text={name} /></bdi>{!!reportsOf(table?.data, made).length && <i className="tu-chevron" aria-hidden="true" />}</span>
              <span className="bv-value" dir="ltr"><strong>{value}</strong>{of && <> <small className="tu-small tu-muted">of {of}</small></>}</span>
              {part !== null && <span className={`tu-bar${tone && ` is-${tone}`}`}><i style={{ width: `${part}%` }} /></span>}
            </>
          )
          return table && reportsOf(table.data, made).length ? <button key={i} type="button" className="bv-figure" aria-expanded={open.isOpen(id)} onClick={() => open.press({ id, title: name, made, table })}>{said}</button> : <div key={i} className="bv-figure">{said}</div>
        })}
      </div>
      {!shared && <Below open={own} today={today} onOpenDay={onOpenDay} />}
    </Card>
  )
}

// ---------- lines ----------

const Dot = ({ colour }: { colour: string | null }) => (colour ? <i className="bo-dot" style={{ background: colour }} aria-hidden="true" /> : null)
const NONE: Partial<Record<Dimension, string>> = { customer: 'No customer', project: 'No project', task: 'No task' }
/** The words of the app, such as "open" and "waiting", begin like every other heading. Names stay as they are. */
const headed = ({ name, field }: Section) => (field?.of ? (name === UNKNOWN && NONE[field.of]) || name : name.slice(0, 1).toUpperCase() + name.slice(1))
type Act = { /** null: it leads to another screen. */ isOpen: boolean | null; on: () => void }
/** What a press on a row does. What stands out is asked about. A single report, and a day without any, lead to their day. */
function actOf(id: string, { name, day, from, made }: Pick<Line, 'name' | 'day' | 'from' | 'made'>, table: Table, open: Opening, { busy, onAsk, onOpenDay }: Pick<Ways, 'busy' | 'onAsk' | 'onOpenDay'>): Act | null {
  const reports = reportsOf(table.data, made), question = from.length === 1 && table.data?.asks?.[from[0]]
  if (question) return { isOpen: null, on: () => { if (!busy) onAsk(question) } }
  if (day && reports.length < 2 && !reports[0]?.person) return { isOpen: null, on: () => onOpenDay(day) }
  return reports.length ? { isOpen: open.isOpen(id), on: () => open.press({ id, title: name, made, table }) } : null
}
/** Matters and tasks out of the mail are shown by the screen, with everything that can be done with them. undefined: this table has none of them. */
const showerOf = ({ threads, mail }: Ways, data?: Data): Shower | undefined => (data?.mail?.length && mail ? 'mail' : !data?.threads?.ids.length || !threads ? undefined : data.threads.lines ? 'days' : 'matters')
/** They get the rows that a view shows, in its order, one list below the heading of each group. Matters have a time axis, so they run from left to right on a Hebrew page, too. */
function givenTo(shower: Shower, { mail: tasks, threads: given }: Data, { threads, mail }: Ways, groups: { name: string; rows: number[] }[]) {
  const list = (rows: number[]) => (shower === 'mail' ? mail!(rows.flatMap(row => tasks![row] ?? [])) : threads!(threadsOf(given!, rows)))
  const dir = shower === 'mail' ? undefined : 'ltr'
  return groups.map(({ name, rows }) => (name ? <div key={name} dir={dir}><h4 className="tu-row"><span className="tu-name" dir={boxOf(name)}><Joined>{name}</Joined></span></h4>{list(rows)}</div> : <div key="" className="bv-given" dir={dir}>{list(rows)}</div>))
}

function ItemsView({ view, at, table, notes, shared, ...ways }: Props<Of<'items'>>) {
  const { today, tint, onOpenDay, onLog } = ways, grids = useGrids(table, today), shower = showerOf(ways, table?.data), sections = useMemo(() => sectionsOf(view, grids, today, shower), [view, grids, today, shower]), own = useOpening(true, [table]), open = shared ?? own
  const [all, setAll] = useState(false), most = view.top || FIRST, count = sections.reduce((sum, { lines }) => sum + lines.length, 0), cut = firstOf(sections, most), shown = all ? sections : cut
  const more = cut !== sections && <button type="button" className="tu-link" aria-expanded={all} onClick={() => glide(() => setAll(now => !now))}>{all ? 'Show fewer' : `Show all ${count}`}</button>
  const card = { view, table, notes, instead: table?.title }
  if (!table || !count) return <Card {...card}><Empty table={table} /></Card>
  // They have a "Show all" of their own, unless the engine wanted only the first ones.
  if (shower) return <Card {...card}><div className="bv-items">{givenTo(shower, table.data!, ways, (view.top ? shown : sections).map(section => ({ name: headed(section), rows: section.lines.flatMap(({ from }) => from) })))}{!!view.top && more}</div></Card>

  const idOf = (line: Line) => `${at} ${line.key}`, act = (line: Line) => actOf(idOf(line), line, table, open, ways), lines = sections.flatMap(({ lines }) => lines)
  let place = 0
  return (
    <Card {...card} open={shared ? undefined : own}>
      <div className={`bv-items${lines.some(act) ? ' has-end' : ''}${lines.some(({ bar }) => bar !== null) ? ' has-bars' : ''}`}>
        {shown.map(section => {
          const group = section.field && tint(section.field, section.name)
          return (
            <div key={section.name}>
              {section.name && <h4 className="tu-row"><Dot colour={group} /><span className="tu-name" dir={boxOf(section.name)}><Joined>{headed(section)}</Joined></span>{section.sum && <span className="tu-num tu-end" dir={latin(section.sum)}>{section.sum}</span>}</h4>}
              <ul>
                {section.lines.map(line => {
                  const own = line.field && tint(line.field, line.raw || line.name), press = act(line), said = (
                    <>
                      <span className="bv-name">{line.bar === null && <Dot colour={own} />}<span dir={latin(line.name)} title={line.name}><Joined>{line.name}</Joined></span></span>
                      <span className="tu-num" dir={latin(line.value)}>{line.value}</span>
                      {press && <i className="tu-chevron" aria-hidden="true" />}
                      {line.more && <span className="tu-small tu-muted bv-more"><Joined>{line.more}</Joined></span>}
                      {line.bar !== null && <span className={`tu-bar${line.tone && ` is-${line.tone}`}`}><i style={{ width: `${line.bar}%`, background: line.tone ? undefined : own ?? group ?? undefined }} /></span>}
                    </>
                  )
                  return (
                    <li key={line.key} className={`tu-item${place++ < most ? '' : ' is-more'}${line.log && ' has-log'}`}>
                      {press ? <button type="button" className="bv-line" aria-expanded={press.isOpen ?? undefined} onClick={press.on}>{said}</button> : <div className="bv-line">{said}</div>}
                      {line.log && <button type="button" className="tu-link tu-small bv-log" aria-label={`Log ${line.name}`} onClick={() => onLog(line.log)}>Log</button>}
                      {!shared && open.isOpen(idOf(line)) && <div className="tu-inside"><Reports table={table} made={line.made} today={today} onOpenDay={onOpenDay} /></div>}
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
        {more}
      </div>
    </Card>
  )
}

// ---------- exact numbers ----------

function Exactly({ exact: { table: shown, from, made, days, ends, isDated, own, goals }, at, top, open, isShared, table, ...ways }: { exact: Exact; at: number; top: number; open: Opening; isShared: boolean; table: Table } & Ways) {
  const { today, onOpenDay } = ways
  const press = (row: number) => {
    const act = actOf(`${at} ${from[row].join()}`, { name: shown.rows[row][0], day: days[row], from: from[row], made: made[row] }, table, open, ways)
    return act && { ...act, below: act.isOpen && !isShared ? <Reports table={table} made={made[row]} today={today} onOpenDay={onOpenDay} /> : null }
  }
  return <AnswerTable table={shown} headed page={{ ends, isDated, own, goals, first: top || FIRST, press }} />
}
function TableView({ view, at, table, notes, shared, ...ways }: Props<Of<'table'>>) {
  const { today } = ways, grids = useGrids(table, today), own = useOpening(true, [table]), card = { view, table, notes, instead: table?.title }
  const exact = useMemo(() => table && exactOf(table, grids, view), [table, grids, view])
  if (!table || !exact?.table.rows.length) return <Card {...card}><Empty table={table} /></Card>
  const shower = showerOf(ways, table.data)
  return <Card {...card} open={shared ? undefined : own}>{shower ? givenTo(shower, table.data!, ways, [{ name: '', rows: exact.from.flat() }]) : <Exactly {...ways} exact={exact} at={at} top={view.top} open={shared ?? own} isShared={!!shared} table={table} />}</Card>
}

// ---------- a chart ----------

/** Every chart can also be read: the same numbers stand in its place. */
function ChartView({ view, at, table, notes, shared, side, ...ways }: Props<Of<'chart'>>) {
  const { today, tint, onOpenDay } = ways, grids = useGrids(table, today), marks = useOpening(false, [table]), rows = useOpening(true, [table]), [isRead, setRead] = useState(false), own = isRead ? rows : marks, open = shared ?? own
  const [round, setRound] = useState(0), box = useRef<HTMLDivElement>(null), held = useRef({ id: '', place: -1 }), card = { view, table, notes, instead: table?.title }
  /** The chart holds on to what was pressed. When its reports are closed down here, or those of another part take their place, it begins again without it. */
  useEffect(() => {
    if (!held.current.id || open.isOpen(held.current.id)) return
    held.current.id = ''
    setRound(now => now + 1)
  })
  const data = table?.data, leads = useCallback((made: Made) => leadsTo(data, grids, made) !== null, [data, grids])
  // It measures its room before its marks are there. Then the keyboard goes on where it was.
  useEffect(() => {
    const frame = round ? requestAnimationFrame(() => keepFocus(box.current?.querySelectorAll('button')[held.current.place])) : 0
    return () => cancelAnimationFrame(frame)
  }, [round])
  if (!table || !(table.data?.rows ?? table.rows).length) return <Card {...card}><Empty table={table} /></Card>
  const turn = () => glide(() => { held.current.id = ''; if (open.last?.id.startsWith(`${at} `)) open.clear(); setRound(0); setRead(now => !now) })
  const pick = (picked: { made: Made; title: string } | null) => {
    const way = picked && leadsTo(table.data, grids, picked.made), id = picked && way === 'reports' ? `${at} ${picked.made.rows.join()} ${picked.made.fields?.join()}` : ''
    held.current = { id, place: [...(box.current?.querySelectorAll('button') ?? [])].indexOf(document.activeElement as HTMLButtonElement) }
    if (!picked || id) return open.press(picked && { id, table, ...picked })
    // There is nothing to open here, so the chart lets go of this mark, and of the one before it. What is open for the other half stays.
    if (open.last?.id.startsWith(`${at} `)) open.press(null)
    setRound(now => now + 1)
    if (way && way !== 'reports') onOpenDay(way.day)
  }
  return (
    <Card {...card} open={shared ? undefined : own} end={<button type="button" className="tu-link is-quiet" onClick={turn}>{isRead ? 'Chart' : 'Numbers'}</button>}>
      {isRead ? <Exactly {...ways} exact={numbersOf(view, table, grids)} at={at} top={view.top} open={open} isShared={!!shared} table={table} />
        : <div ref={box} className={round ? 'bv-still' : undefined}><BottiChart key={round} isRtl={side === 'rtl'} view={view} table={table} tint={tint} today={today} onPick={table.data?.behind && pick} leads={leads} /></div>}
      {!isRead && !shared && <Below open={marks} today={today} onOpenDay={onOpenDay} />}
    </Card>
  )
}

export function BottiView({ view, ...props }: Props<View>) {
  switch (view.as) {
    case 'text': return <TextView {...props} view={view} />
    case 'numbers': return <NumbersView {...props} view={view} />
    case 'chart': return <ChartView {...props} view={view} />
    case 'items': return <ItemsView {...props} view={view} />
    case 'table': return <TableView {...props} view={view} />
  }
}
/** The numbers of a view that could not be drawn. */
export const BottiNumbers = ({ view: { title, note, width }, ...props }: Props<View>) => <TableView {...props} view={{ as: 'table', title, note, width, table: 0, fields: [], sort: '', top: 0 }} />
