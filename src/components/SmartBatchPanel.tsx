import { Fragment, useEffect, useRef, useState } from 'react'
import { toCheck } from '../ai/words'
import { clock } from '../clock'
import { commentLength, longComment } from '../dayIntegrity'
import type { Route } from '../smartLog'
import type { AliasBook } from '../smartCustomerAliases'
import { DEFAULT_WORK_NOTE, entryDirection } from '../smartNote'
import {
  change,
  chooseTask,
  custOf,
  DAY_TAG,
  eligible,
  endAt,
  len,
  mins,
  niceDate,
  niceRange,
  pickTask,
  review,
  routeParts,
  routeText,
  startAt,
  sure,
  ticked,
  unsent,
  type Batch,
  type RowView
} from '../smartBatch'
import { notCounted } from '../sharedProjects'
import { CapNotes, type Caps } from './CapNotes'
import { DoneMark } from './motion'
import { When } from './When'
import './SmartBatchPanel.css'

type Props = {
  batch: Batch
  /** Every task, most used first. */
  routes: Route[]
  book?: AliasBook
  /** The list can be read but not changed or logged: the app is busy, or a question or a typed change waits. */
  locked: boolean
  /** "Saving 2 of 5…" */
  progress: string
  /** "Tue 22 Dec will have 9:00 of 9:00", or '' while unknown. */
  dayLine: (date: string, minutes: number) => string
  caps?: Caps
  onChange: (batch: Batch) => void
  onToggle: (row: number) => void
  onLog: () => void
  onBack: () => void
  /** Reviews the rows again that surely did not reach HRS. */
  onRest: () => void
}

const option = (r: Route) => <option key={r.id} value={r.id}>{routeText(r)}</option>
const plural = (n: number) => `${n} ${n === 1 ? 'report' : 'reports'}`

/** Whether a sticky bar is held above the content. `end` is an empty element at the place where the bar belongs. */
function useHeld() {
  const end = useRef<HTMLElement>(null)
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (!end.current) return
    const watch = new IntersectionObserver(([place]) => setHeld(!place.isIntersecting && place.boundingClientRect.top > 0))
    watch.observe(end.current)
    return () => watch.disconnect()
  }, [])
  return { end, held }
}

// Several reports under review. The list itself lives in the store and is saved by smartRun, so this panel can go away
// at any time: it only shows the rows, the shared task question and the result.
export function SmartBatchPanel(props: Props) {
  const { batch, routes, onChange } = props
  const { items, phase, days, open, stat } = batch
  const { groups, view, chosen, minutes, hint } = review(batch, routes)
  const locked = props.locked || phase !== 'edit' || !days
  const total = Object.keys(stat).length, saved = view.filter(v => /^saved/.test(stat[v.i] ?? '')).length
  const rest = unsent(batch).length, clean = phase === 'done' && saved === total && !/Needs attention/.test(batch.note)
  const dates = chosen.map(v => v.it.date).sort(), span = dates.length ? niceRange(dates[0], dates[dates.length - 1]) : ''
  const many = items.length > 1, drawn = many && view.some(v => !v.blocked && v.it.suggested), none = view.filter(v => !v.blocked && v.it.noSlot).length
  const early = chosen.map(v => notCounted(v.route?.starts, v.it.date)).filter(Boolean)
  const message = phase === 'edit' ? hint : phase === 'run' ? props.progress : batch.note
  const line = phase === 'edit' && !hint && chosen.length === 1 ? props.dayLine(chosen[0].it.date, minutes) : ''
  const { end, held } = useHeld()

  return <div className="sbp" aria-busy={phase === 'run'}>
    {(many || phase !== 'edit') && <div className="tu-row">
      <strong className="tu-title">{phase === 'edit' ? `${chosen.length} of ${items.length} selected` : plural(total)}</strong>
      <span className="tu-name tu-muted">{span}</span>
      <span className="sbp-total tu-end tu-num">{clock(minutes)} total</span>
    </div>}
    {phase === 'edit' && (drawn || none > 0) && <p className="tu-muted">
      {drawn && 'Suggested times. Check them. '}
      {none > 0 && `No free slot found for ${plural(none)}. Set the times by hand.`}</p>}
    {phase === 'edit' && Array.from(new Set(early), text => <p key={text} className="tu-muted">{plural(early.filter(x => x === text).length)} {text}.</p>)}
    {phase === 'edit' && props.caps && <CapNotes caps={props.caps} disabled={props.locked} rows={chosen.map(({ route, it }) => ({ route, date: it.date, minutes: len(it) }))}/>}
    {phase === 'edit' && groups.map(g => <label key={g.key} className={`tu-field sl-task sbp-pick${g.value ? '' : ' is-missing'}`}>
      <small>{g.key ? <>Task for <bdi>{g.name || 'this customer'}</bdi></> : 'Customer and task'} · {plural(g.count)}</small>
      <select value={g.value} disabled={locked} onChange={e => onChange(pickTask(batch, g.key, e.target.value, routes))}>
        <option value="">Choose a task</option>
        {g.options.map(option)}
      </select>
    </label>)}
    <ul className="sbp-list" aria-label="Planned reports">{view.map(v => <Row key={v.i} {...props} row={v} open={open === v.i} locked={locked}/>)}</ul>
    {phase === 'run' && <span className="tu-bar" aria-hidden="true"><i style={{ width: `${Math.round(saved / Math.max(1, total) * 100)}%` }}/></span>}
    <div className={`sbp-foot${held ? ' is-held' : ''}`}>
      <button type="button" className="tu-link" disabled={phase === 'run'} onClick={props.onBack}>
        {phase !== 'done' ? 'Back' : batch.kind ? 'Done' : 'Back to text'}</button>
      {phase === 'done' ? rest > 0 && <button type="button" className="tu-go" disabled={props.locked} onClick={props.onRest}>Continue with {rest} left</button>
        : <button type="button" className="tu-go sbp-go" disabled={locked || !!hint} onClick={props.onLog}>
          {chosen.length === 1 ? 'Log work' : `Log ${chosen.length} reports`}</button>}
      {/* What is missing stands under the button, how it ended stands above it. */}
      {(message || line) && <div className={`sbp-note ${phase !== 'done' ? `sl-line ${phase === 'edit' && chosen.some(v => v.bad) ? 'tu-bad' : 'tu-muted'}` : clean ? 'is-end tu-ok' : 'is-end tu-note is-warn'}`} role="status">{clean && <DoneMark/>}{message || line}</div>}
    </div>
    <i ref={end} className="sbp-end" aria-hidden="true"/>
  </div>
}

function Row({ row, open, locked, batch, routes, book, onChange, onToggle }: Props & { row: RowView; open: boolean }) {
  const { it, i, day, blocked, route, over, twice } = row
  const { items, phase, stat } = batch
  const edit = (next: typeof it) => onChange(change(batch, (x, j) => (j === i ? next : x)))
  const mine = eligible(it, routes), customer = route ? '' : custOf(it, mine), date = niceDate(it.date)
  const note = it.comment.trim(), length = Math.round(it.durationMinutes || 0)
  // Each name is cut at its own end, so a long customer never hides the beginning of its own name.
  const nobody = 'No task yet', names = route ? routeParts(route) : [customer || it.aliasSource?.trim() || nobody]
  // A comment that an engine wrote is there to its end before it is logged.
  const own = it.guessed?.includes('comment')
  // A task that is asked once above the list is not asked again in every row.
  const bad = row.asked ? '' : row.bad, check = blocked ? '' : toCheck(it.guessed)
  const tag = stat[i] ?? (phase !== 'edit' ? '' : bad || row.off || check || (it.noSlot && !blocked ? 'no free slot' : !over ? DAY_TAG[day] : twice ? 'overlaps the same task' : 'overlaps other work'))
  const tone = tag === 'saved' ? ' tu-ok' : tag && tag === bad ? ' tu-bad' : tag && ['saved, warning', 'check HRS', 'not saved', check].includes(tag) ? ' tu-warn' : ' tu-muted'
  return <li className={`sbp-row${it.on && !blocked ? '' : ' is-off'}`} data-glide>
    <div className="sbp-sum">
      <input type="checkbox" className="tu-check" aria-label={`Include ${date}`} checked={it.on && !blocked} disabled={locked || blocked}
        onChange={e => edit(ticked(row, e.target.checked))}/>
      <button type="button" className="sbp-toggle" title={`${route ? routeText(route) : names[0]}\n${note || 'no comment'}`} aria-expanded={open}
        onClick={() => onToggle(i)}>
        <span className="tu-row"><b className="tu-num">{date}</b>
          <span className="tu-num">{!it.from && length > 0 ? `${clock(length)} h${blocked ? '' : ', choose the start'}` : `${it.from || '--:--'}–${it.to || '--:--'}`}</span>
          {(it.suggested || it.defaultHours) && <span className="tu-name tu-muted">{it.suggested ? 'suggested' : 'default hours'}</span>}
          {tag && <span className={`sbp-tag tu-end tu-num${tone}`}>{tag}</span>}<i className="tu-chevron is-end" aria-hidden="true"/></span>
        {/* A short word stays whole, the long ones share the line. */}
        <span className="tu-row tu-muted sbp-what">{[...(!route && names[0] === note ? [nobody] : names), ...(own ? [] : [note || 'no comment'])].map((text, k) =>
          <Fragment key={k}>{k > 0 && <><span className="tu-num">·</span>{' '}</>}<bdi className={text.length > 10 && text !== nobody ? 'tu-name' : 'tu-num'}>{text}</bdi></Fragment>)}</span>
        {own && <span className="tu-muted sbp-own" dir="auto">{note}</span>}
      </button>
    </div>
    {open && <div className="sbp-edit">
      <When label="Start" type="time" value={it.from} disabled={locked} onChange={value => edit(startAt(it, value))}/>
      <When label="End" type="time" value={it.to} disabled={locked} onChange={value => edit(endAt(it, value))}/>
      <label className={`tu-field sl-task sbp-wide${route ? '' : ' is-missing'}`}><small>Customer and task</small>
        <select value={route ? it.routeId : ''} disabled={locked} onChange={e => onChange(chooseTask(batch, i, e.target.value, routes, book))}>
          <option value="">Choose a task</option>
          {mine.length > 0 && mine.length < routes.length ? <><optgroup label={custOf(it, mine) || 'Matching tasks'}>{mine.map(option)}</optgroup>
            <optgroup label="Other tasks">{routes.filter(r => !mine.includes(r)).map(option)}</optgroup></> : routes.map(option)}
        </select>
      </label>
      <label className={`tu-field sbp-wide${longComment(it) ? ' is-missing' : ''}`}><small>Comment{commentLength(it.comment)}</small><input type="text" dir={entryDirection(it.comment)} value={it.comment} placeholder={DEFAULT_WORK_NOTE}
        disabled={locked} onChange={e => edit(sure({ ...it, comment: e.target.value, noted: true }, 'comment'))}/></label>
      <div className="tu-row sbp-wide">
        {items.some(x => !x.comment.trim()) && <button type="button" className="tu-link" disabled={locked}
          onClick={() => onChange(change(batch, x => (x.comment.trim() ? x : { ...x, comment: DEFAULT_WORK_NOTE })))}>Fill empty comments</button>}
        {items.length > 1 && <button type="button" className="tu-link" disabled={locked || !(mins(it.from) < mins(it.to))}
          onClick={() => onChange(change(batch, x => ({ ...endAt(x, it.to), from: it.from, defaultHours: it.defaultHours })))}>Times to all</button>}
        {items.length > 1 && <button type="button" className="tu-link" disabled={locked}
          onClick={() => onChange(change(batch, x => sure({ ...x, comment: it.comment, noted: true }, 'comment')))}>Comment to all</button>}
      </div>
    </div>}
  </li>
}
