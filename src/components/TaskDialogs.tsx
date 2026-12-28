import { Select, Textarea, TextInput } from '@mantine/core'
import { hoursShown, typedHours } from '../capForecast'
import { clock } from '../clock'
import { failed } from '../plainWords'
import { JiraSelect } from './JiraSelect'
import { field, nameList, TrayDialog, useSettled } from './TrayDialog'

type Choice = { value: string; label: string }
type Hours = string | number

/** A cap stands everywhere as 40:00, so it can be typed like that, too. */
function HoursInput({ hours, onHours, ...props }: { label: string; hours: Hours; onHours: (hours: Hours) => void } & Pick<React.ComponentProps<typeof TextInput>, 'placeholder' | 'disabled' | 'readOnly' | 'onKeyDown'> & { 'data-autofocus'?: boolean }) {
  return <TextInput {...field} {...props} inputMode="decimal" autoComplete="off" value={hoursShown(hours)} error={typedHours(hours) === null ? 'Write 40 or 40:30.' : undefined}
    onChange={event => onHours(event.currentTarget.value.replace(/[^\d.,:]/g, ''))} />
}

export const NAME_NEEDED = 'Enter a name.'
/** What stops a new task. Each of them belongs to one field, and is told there. */
export const TASK_NEEDS = {
  name: NAME_NEEDED,
  task: 'Choose the task in HRS.',
  customer: 'Choose a customer on Log first.',
  epic: 'Choose the Jira epic of this customer.',
  jira: 'Connect Jira in Settings first.'
}

/** What is stored of a task. Jira takes more, and a task that is refused only afterwards has its issue there already. */
const TASK_LENGTHS = { name: 240, notes: 4000 }

type AddTaskProps = {
  opened: boolean
  floating: boolean
  /** Whether the team can share tasks: nobody is signed in to the team data, it is still being asked, it does not answer, or it is not set up. */
  team: 'ready' | 'signed out' | 'asking' | 'away' | 'missing'
  /** A cap for the whole project can be stored. */
  projectCaps: boolean
  /** Who has set the cap of this project. `fixed`: the user cannot change it. */
  projectCapSet?: { hours: number; mine: boolean; setBy: string | null; fixed: boolean }
  name: string
  onName: (name: string) => void
  tasks: Choice[]
  task: string | null
  onTask: (task: string | null) => void
  /** The customer who gets this epic from now on. Missing while the epic is the one that is saved already. */
  remembersFor: string | null
  epics: Choice[]
  onAllEpics: () => Promise<void>
  /** Why there are none: Jira did not give them. */
  epicsProblem: string
  onEpicsAgain: () => void
  epic: string | null
  onEpic: (epic: string | null) => void
  jira: 'ready' | 'off' | 'loading'
  planned: Hours
  onPlanned: (hours: Hours) => void
  cap: Hours
  onCap: (hours: Hours) => void
  projectCap: Hours
  onProjectCap: (hours: Hours) => void
  notes: string
  onNotes: (notes: string) => void
  error: string | null
  /** The issue that a failed try left in Jira. The next one goes on with it. */
  made?: string
  busy: boolean
  /** The task was added, so the form behind goes on with its next field. */
  added: boolean
  onAdd: () => void
  /** Closes this dialog and opens the row of the team data. */
  onSettings: () => void
  onClose: () => void
}

/** A task that the whole team sees. Its hours go to one task in HRS. */
export function AddTaskDialog(props: AddTaskProps) {
  const { team, error, made, remembersFor, epic, epics, jira, projectCapSet } = props
  const at = (...needs: string[]) => (error && needs.includes(error) ? error : undefined)
  const epicNeeded = at(TASK_NEEDS.jira) ?? (epic ? undefined : at(TASK_NEEDS.epic))
  const incomplete = Boolean(error) && Object.values(TASK_NEEDS).includes(error ?? '')
  const elsewhere = error && !incomplete
    ? failed('Adding the task failed.', error) + (made ? ` ${made} is in Jira already. Press Add task again to go on with it. Another name or customer makes a new task.` : '')
    : null
  return (
    <TrayDialog opened={props.opened} floating={props.floating} returnFocus={!props.added} title="Add task" onClose={props.onClose} action="Add task" doing="Adding…"
      onAction={props.onAdd} ready={team === 'ready' && ![props.planned, props.cap, props.projectCap].some(hours => typedHours(hours) === null)} busy={props.busy} holds error={elsewhere}>
      {team === 'ready' ? (
        <p className="tu-muted">The whole team sees this task.</p>
      ) : (
        <div className={`tu-note${team === 'asking' ? '' : ' is-warn'}`} role="status">
          {team === 'signed out' ? <>The team data is not connected. <button type="button" className="tu-link" onClick={props.onSettings}>Open Settings</button></>
            : team === 'asking' ? 'Checking the team data…'
            : team === 'away' ? 'The team data does not answer. Try again later.' : 'Shared tasks are not set up for this team yet.'}
        </div>
      )}
      <TextInput {...field} data-autofocus label="Task name" dir="auto" autoComplete="off" maxLength={TASK_LENGTHS.name} value={props.name} onChange={event => props.onName(event.currentTarget.value)} error={incomplete && !props.name.trim() ? TASK_NEEDS.name : undefined} />
      <Select {...nameList} label="Task in HRS" placeholder="Choose"
        data={props.tasks} value={props.task} onChange={props.onTask} nothingFoundMessage="No task with this name" error={props.task ? at(TASK_NEEDS.customer) : at(TASK_NEEDS.task, TASK_NEEDS.customer)} />
      {props.task ? (
        <JiraSelect {...nameList} clearable label="Jira epic" inputWrapperOrder={['label', 'input', 'error', 'description']} data={epics} onAll={props.onAllEpics} value={epic} onChange={props.onEpic} nothingFoundMessage="No epic with this name"
          placeholder={jira === 'off' ? 'Jira is not connected' : jira === 'loading' ? 'Loading the epics…' : epics.length ? 'Choose' : props.epicsProblem ? 'Not loaded' : 'No epics in Jira'}
          description={jira === 'ready' && props.epicsProblem ? <span className="tu-warn" role="alert">{props.epicsProblem} <button type="button" className="tu-link" onClick={props.onEpicsAgain}>Try again</button></span>
            : remembersFor && !epicNeeded ? <>Saved as the epic of <bdi>{remembersFor}</bdi>.</> : undefined}
          disabled={jira !== 'ready' || !epics.length} error={epicNeeded} />
      ) : null}
      <div className="td-three">
        <HoursInput label="Planned hours" placeholder="None" hours={props.planned} onHours={props.onPlanned} />
        <HoursInput label="Task cap" placeholder="None" hours={props.cap} onHours={props.onCap} />
        <HoursInput label="Project cap" placeholder={!props.projectCaps ? 'Not available' : projectCapSet ? hoursShown(projectCapSet.hours) : 'None'} hours={props.projectCap} onHours={props.onProjectCap} disabled={!props.projectCaps || projectCapSet?.fixed} />
      </div>
      <div className="td-hint">In hours.{projectCapSet
        ? <> {projectCapSet.mine ? 'You' : projectCapSet.setBy ? <bdi>{projectCapSet.setBy}</bdi> : 'A colleague'} set it{projectCapSet.fixed ? ', so only they or a manager can change it.' : '.'}</> : null}</div>
      <Textarea label="Notes" placeholder="Optional" dir="auto" rows={2} maxLength={TASK_LENGTHS.notes} value={props.notes} onChange={event => props.onNotes(event.currentTarget.value)} />
    </TrayDialog>
  )
}

type RenameProps = {
  opened: boolean
  floating: boolean
  /** Whose task this is. */
  customer: string
  project: string
  name: string
  onName: (name: string) => void
  error: string | null
  onSave: () => void
  onClose: () => void
}
/** The line that says whose task gets the name. */
const Whose = ({ customer, project }: { customer: string; project: string }) =>
  customer ? <p className="tu-muted"><bdi>{customer}</bdi>{project && project !== customer ? <> / <bdi>{project}</bdi></> : null}</p> : null

/** Another name for a task that the whole team sees. */
export function RenameTaskDialog({ busy, ...props }: RenameProps & { busy: boolean }) {
  return (
    <TrayDialog opened={props.opened} floating={props.floating} title="Rename shared task" onClose={props.onClose} action="Save name" doing="Saving…"
      onAction={props.onSave} ready={Boolean(props.name.trim())} busy={busy} holds
      error={props.error && props.error !== NAME_NEEDED ? failed('The name could not be saved.', props.error) : null}>
      <Whose {...props} />
      <TextInput {...field} data-autofocus label="Shared task name" dir="auto" autoComplete="off" value={props.name} readOnly={busy} error={props.error === NAME_NEEDED ? props.error : undefined}
        onChange={event => props.onName(event.currentTarget.value)} onKeyDown={event => { if (event.key === 'Enter' && !busy) props.onSave() }} />
    </TrayDialog>
  )
}

/** Another cap for a project or a shared task. It holds for everybody. */
export function CapDialog({ busy, task, used, needs, hours, onHours, ...props }: Omit<RenameProps, 'name' | 'onName'> & {
  busy: boolean
  /** The shared task whose cap it is, '' for the cap of the project. */
  task: string
  /** The minutes used so far, null when they are not known, and what the reports on screen add to them. */
  used: number | null
  needs: number
  hours: Hours
  onHours: (hours: Hours) => void
}) {
  const ready = Boolean(typedHours(hours)), kind = task ? 'Task cap' : 'Project cap'
  return (
    <TrayDialog opened={props.opened} floating={props.floating} title={task ? 'Change task cap' : 'Change project cap'} onClose={props.onClose} action="Save cap" doing="Saving…"
      onAction={props.onSave} ready={ready} busy={busy} holds error={props.error ? failed('The cap could not be saved.', props.error) : null}>
      <Whose {...props} />
      {task ? <p><bdi>{task}</bdi></p> : null}
      <HoursInput data-autofocus label={kind} hours={hours} readOnly={busy} onHours={onHours}
        onKeyDown={event => { if (event.key === 'Enter' && ready && !busy) props.onSave() }} />
      <div className="td-hint">In hours.{used === null ? '' : ` ${clock(used)} used so far${needs ? `, ${clock(used + needs)} with these reports` : ''}.`}</div>
    </TrayDialog>
  )
}

/** Asked before a task goes that the team sees or that has reports. */
export function DeleteTaskDialog({ name, shared, busy, ...props }: {
  opened: boolean; floating: boolean; name: string; shared: boolean
  error: string | null; busy: boolean; onDelete: () => void; onClose: () => void
}) {
  // The second press of a double click on the x is no answer.
  const settled = useSettled(props.opened)
  return (
    <TrayDialog opened={props.opened} floating={props.floating} title={shared ? 'Delete shared task' : 'Delete task'} onClose={props.onClose}
      action={shared ? 'Delete for everybody' : 'Delete task'} doing="Deleting…" removes onAction={() => { if (settled) props.onDelete() }} busy={busy} holds
      error={props.error && failed('The task could not be deleted.', props.error)}>
      <div className="td-facts">
        <p><bdi>{name}</bdi> {shared ? 'disappears for the whole team.' : 'is only on this computer and disappears here.'}</p>
        <p className="tu-muted">{shared ? 'Its reports stay and keep this name.' : 'Its reports stay and count for the task in HRS.'}</p>
      </div>
    </TrayDialog>
  )
}

/** Another name for one of the recent choices above the form. Nothing but this button changes. */
export function RenameShortcutDialog({ original, onRestore, ...props }: RenameProps & {
  /** What the button says without a name of its own. */
  original: string
  /** Goes back to that. Missing while the button has no name of its own. */
  onRestore?: () => void
}) {
  return (
    <TrayDialog opened={props.opened} floating={props.floating} title="Rename shortcut" onClose={props.onClose} action="Save name" doing="Saving…"
      onAction={props.onSave} ready={Boolean(props.name.trim())} error={props.error && props.error !== NAME_NEEDED ? props.error : null}
      aside={onRestore ? <button type="button" className="tu-link" onClick={onRestore}>Restore original</button> : null}>
      <Whose {...props} />
      <TextInput {...field} data-autofocus label="Shortcut name" dir="auto" autoComplete="off" value={props.name} error={props.error === NAME_NEEDED ? props.error : undefined}
        onChange={event => props.onName(event.currentTarget.value)} onKeyDown={event => { if (event.key === 'Enter') props.onSave() }} />
      {onRestore ? <div className="td-hint">Original name: <bdi>{original}</bdi></div> : null}
    </TrayDialog>
  )
}
