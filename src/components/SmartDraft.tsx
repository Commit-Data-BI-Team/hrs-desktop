import { clock } from '../clock'
import { commentLength, longComment } from '../dayIntegrity'
import { hhmm, mins, routeText, teach, unlearn } from '../smartBatch'
import { aliasProposal, type AliasBook } from '../smartCustomerAliases'
import { namesCustomer, type Route } from '../smartLog'
import { DEFAULT_WORK_NOTE, entryDirection, workComment } from '../smartNote'
import type { Preview } from '../smartStore'
import { notCounted } from '../sharedProjects'
import { CapNotes, type Caps } from './CapNotes'
import { When } from './When'

type Props = {
  draft: Preview
  /** Every task, most used first. */
  routes: Route[]
  book?: AliasBook
  /** A save runs or is unclear, or a question waits: nothing here can be changed. */
  frozen: boolean
  /** Nothing can be logged right now, for a reason that is shown elsewhere. */
  hold: boolean
  saving: boolean
  /** "Tue 22 Dec will have 9:00 of 9:00", or '' while unknown. */
  dayLine: (date: string, minutes: number) => string
  caps?: Caps
  onChange: (draft: Preview) => void
  onLog: () => void
}

const length = (draft: Preview) => mins(draft.to ?? '') - mins(draft.from ?? '')
/** The length in the text, when the times on screen do not have it. It is told and never stops anybody. */
const told = (draft: Preview) =>
  (draft.durationMinutes && !draft.fullDay && draft.durationMinutes !== length(draft) ? `The text says ${clock(draft.durationMinutes)} h.` : '')
/** What still keeps a draft from being logged, in the words of Manual report, or '' when it is complete. */
function draftProblem(draft: Preview, routes: Route[]) {
  const { dateField, from, to } = draft
  if (!dateField && draft.dateUnread) return 'The date in the text was not understood. Choose it.'
  const needs = [
    !dateField && 'a date',
    !routes.some(r => r.id === draft.routeId) && (draft.customerName ? 'the task' : 'customer and task'),
    from && to ? !(length(draft) > 0) && 'an end time after the start' : from ? 'an end time' : to ? 'a start time' : 'start and end time',
    draft.comment.trim() && draft.comment.trim().length < 3 && 'a comment of at least 3 letters',
    longComment(draft) && 'a comment of at most 2,000 characters'
  ].filter(Boolean)
  return needs.length ? `Still needed: ${needs.join(', ')}${from && to ? '' : `. ${told(draft)}`}`.replace(/\. $/, '') : ''
}

// One report under review, as compact labelled fields. Logging it is the only main action.
export function SmartDraft({ draft, routes, book, frozen, hold, saving, dayLine, caps, onChange, onLog }: Props) {
  const { dateField: date, routeId } = draft, from = draft.from ?? '', to = draft.to ?? ''
  if (draft.warnings.length) return <div className="tu-note is-warn" role="alert">{draft.warnings.join(' ')} Edit the sentence to try again.</div>
  const problem = draftProblem(draft, routes), differs = problem ? '' : told(draft)
  const route = routes.find(r => r.id === routeId), early = notCounted(route?.starts, date)
  const line = saving ? 'Saving…' : problem || [[dayLine(date, length(draft)), early].filter(Boolean).join(' · '), differs].filter(Boolean).join('. ')
  // The tasks that fit the text come first. Every other task stays reachable, because a match can be wrong.
  const fits = new Set(draft.choices.map(r => r.id)), known = routes.filter(r => fits.has(r.id)), others = routes.filter(r => !fits.has(r.id))
  const option = (r: Route) => <option key={r.id} value={r.id}>{routeText(r)}</option>

  function pick(id: string) {
    const picked = routes.find(r => r.id === id), source = draft.commentSource
    // A task picked by hand for an unknown name teaches that name; re-picking in this draft corrects it.
    const unknown = unlearn(book, source, picked?.customerName, routes) || draft.learned || (!draft.match && !draft.customerName && !draft.candidateIds?.length && !namesCustomer(source, routes))
    const alias = book?.ready && unknown ? aliasProposal(source) : ''
    const learned = teach(book, alias, draft.learned, picked?.customerName)
    const route = picked && learned === picked.customerName ? { ...picked, learnedAliases: [...(picked.learnedAliases ?? []), alias] } : picked
    onChange({ ...draft, routeId: id, learned, comment: draft.edited ? draft.comment : workComment(source, route ? [route] : draft.choices, draft.noteHint) })
  }
  // A range that had the length in the text and is changed by hand replaces that length.
  const retime = (next: Partial<Preview>) =>
    onChange({ ...draft, ...next, flex: false, durationMinutes: draft.durationMinutes === length(draft) ? null : draft.durationMinutes })
  function start(value: string) {
    if (!draft.durationMinutes || (to && !draft.flex)) return retime({ from: value })
    // An end that the text leaves open follows the start.
    const end = mins(value) + draft.durationMinutes
    onChange({ ...draft, from: value, to: end < 1440 ? hhmm(end) : '', flex: true })
  }

  return <>
    {draft.fallback && <p className="tu-muted" role="status">AI unavailable, basic reading. Check every field.</p>}
    <label className={`tu-field sl-entry sl-task${routeId ? '' : ' is-missing'}`}>
      <small>Customer and task{!routeId && draft.customerName && <> · choose for <bdi>{draft.customerName}</bdi></>}</small>
      <select value={routeId} disabled={frozen} onChange={e => pick(e.currentTarget.value)}>
        <option value="">{routes.length ? 'Choose a task' : 'No available tasks'}</option>
        {known.length && others.length ? <><optgroup label="Matching the text">{known.map(option)}</optgroup>
          <optgroup label="Other tasks">{others.map(option)}</optgroup></> : routes.map(option)}
      </select>
    </label>
    <div className="sl-times">
      <When label="Date" type="date" value={date} missing={!date} disabled={frozen} onChange={dateField => onChange({ ...draft, dateField })}/>
      <When label="Start" type="time" value={from} missing={!from} disabled={frozen} onChange={start}/>
      <When label="End" type="time" value={to} missing={!to} disabled={frozen} onChange={value => retime({ to: value })}/>
    </div>
    <label className={`tu-field sl-entry${longComment(draft) ? ' is-missing' : ''}`}>
      <small>Comment{commentLength(draft.comment)}</small>
      <textarea className="sl-note" aria-label="Draft comment" rows={1} dir={entryDirection(draft.comment)} placeholder="Add a comment" disabled={frozen}
        value={draft.comment} onChange={e => onChange({ ...draft, comment: e.currentTarget.value, edited: true })}
        onBlur={() => { if (!draft.comment.trim()) onChange({ ...draft, comment: DEFAULT_WORK_NOTE }) }}/>
    </label>
    {caps && !saving && <CapNotes caps={caps} disabled={frozen} rows={[{ route, date, minutes: length(draft) }]}/>}
    <button type="button" className="tu-go" disabled={frozen || hold || !!problem} onClick={onLog}>Log work</button>
    {line && <p className={`sl-line ${saving ? 'tu-muted' : problem ? 'tu-bad' : differs ? 'tu-warn' : 'tu-muted'}`} role="status">{line}</p>}
  </>
}
