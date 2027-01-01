import { useId, useState, type ReactNode } from 'react'
import { hoursShown } from '../capForecast'
import { clock } from '../clock'
import { changeRow, PLAN_NEEDS, tasksText, type PlanRow, type PlanView, type TaskPlan } from '../taskPlan'
import { keepFocusAt } from './focus'
import { glide } from './motion'
import './SmartBatchPanel.css'
import './PlanList.css'

type Props = {
  plan: TaskPlan
  view: PlanView[]
  /** The hours of the chosen tasks. */
  sum: number
  /** Nothing can be changed: they are being added, or others are on their way. */
  locked: boolean
  onPlan: (plan: TaskPlan) => void
  onDiscard: () => void
}

/** Asked before a list goes that the person has changed. */
export const PlanAsk = ({ label, plan, yes, onKeep, children }: { label: string; plan: TaskPlan; yes: ReactNode; onKeep: () => void; children: string }) => <div className="pl-ask" role="group" aria-label={label}>
  <p role="status">{children}{plan.rows.some(({ added }) => added) ? ' The tasks that were added stay.' : ''}</p>
  <div className="tu-row">
    {yes}
    <button type="button" className="tu-btn" onClick={onKeep}>Keep it</button>
  </div>
</div>

/** The tasks that were found in the documents: which ones to add, with their hours. A row opens to be changed. */
export function PlanList({ plan, view, sum, locked, onPlan, onDiscard }: Props) {
  const [open, setOpen] = useState<number | null>(null)
  /** Asked before the changes of the person go with the list. */
  const [asks, setAsks] = useState(false)
  const chosen = view.filter(({ on }) => on).length, minutes = Math.round(sum * 60), all = Math.round(plan.total * 60)
  return <div className="pl">
    <div className="tu-row">
      <strong className="tu-title">{chosen === view.length ? tasksText(chosen) : `${chosen} of ${tasksText(view.length)}`}</strong>
      <span className="tu-num">{clock(minutes)} total</span>
      <button type="button" className="tu-link is-quiet tu-end" disabled={locked} aria-expanded={plan.changed ? asks : undefined} onClick={() => plan.changed ? glide(() => setAsks(!asks)) : onDiscard()}>Discard list</button>
    </div>
    {asks && !locked && <PlanAsk label="Discard this list" plan={plan} yes={<button type="button" className="tu-btn is-bad" onClick={onDiscard}>Discard</button>}
      onKeep={() => { glide(() => setAsks(false)); keepFocusAt('.pl .is-quiet') }}>Discard this list with your changes?</PlanAsk>}
    {all > 0 && all !== minutes && <p className="tu-muted pl-line">The documents say {clock(all)} for the project.</p>}
    {plan.note && <p className="tu-note is-warn" dir="auto">{plan.note}</p>}
    <ul className="sbp-list" aria-label="Tasks from the documents">
      {view.map(item => <Row key={item.row.id} item={item} open={open === item.row.id} locked={locked} onOpen={() => glide(() => setOpen(open === item.row.id ? null : item.row.id))}
        onChange={change => onPlan(changeRow(plan, item.row.id, change))} />)}
    </ul>
  </div>
}

function Row({ item: { row, on, there, hours, length, problem }, open, locked, onOpen, onChange }: { item: PlanView; open: boolean; locked: boolean; onOpen: () => void; onChange: (change: Partial<PlanRow>) => void }) {
  const still = locked || row.added, name = row.name.trim(), notes = row.notes.trim().replace(/\s+/g, ' ')
  const state = row.added ? 'added' : problem || (there ? 'already there' : ''), why = useId()
  // The reason stands in the line above, and the field that it is about points there.
  const wrong = !problem ? '' : problem === PLAN_NEEDS.hours ? 'hours' : 'name'
  const box = (field: string) => `tu-field${wrong === field ? ' is-missing' : ''}`, about = (field: string) => ({ 'aria-invalid': wrong === field, 'aria-describedby': wrong === field ? why : undefined })
  return <li className={`sbp-row${on ? '' : ' is-off'}`} data-glide>
    <div className="sbp-sum">
      <input type="checkbox" className="tu-check" aria-label={`Add ${name || 'this task'}`} checked={on} disabled={still} onChange={event => onChange({ on: event.target.checked })} />
      <button type="button" className="sbp-toggle" aria-expanded={open} onClick={onOpen}>
        <span className="tu-row">
          <bdi className="tu-name pl-name">{name || 'No name'}</bdi>
          {length !== null && <span className="tu-end tu-num">{clock(Math.round(length * 60))}</span>}
          <i className="tu-chevron is-end" aria-hidden="true" />
        </span>
        {(state || (notes && !open)) && <span className="tu-row tu-muted sbp-what">
          {state && <span id={why} className={`tu-num ${row.added ? 'tu-ok' : problem ? 'tu-bad' : ''}`}>{state}</span>}
          {state && notes && !open && <span className="tu-num">·</span>}
          {notes && !open && <bdi className="tu-name">{notes}</bdi>}
        </span>}
      </button>
    </div>
    {open && <div className="sbp-edit">
      <label className={`${box('name')} sbp-wide`}><small>Task name</small><input type="text" dir="auto" autoComplete="off" value={row.name} disabled={still} {...about('name')} onChange={event => onChange({ name: event.target.value })} /></label>
      <label className={box('hours')}><small>Hours</small><input type="text" inputMode="decimal" autoComplete="off" placeholder="None" value={hoursShown(hours)} disabled={still} {...about('hours')}
        onChange={event => onChange({ hours: event.target.value.replace(/[^\d.,:]/g, '') })} /></label>
      <label className="tu-field sbp-wide"><small>Description</small><textarea dir="auto" rows={3} placeholder="Optional" value={row.notes} disabled={still} onChange={event => onChange({ notes: event.target.value })} /></label>
    </div>}
  </li>
}
