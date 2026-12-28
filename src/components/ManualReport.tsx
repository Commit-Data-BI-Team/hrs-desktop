import { Popover } from '@mantine/core'
import { useRef } from 'react'
import { clock } from '../clock'
import { isTouch } from '../shell'
import { glide } from './motion'
import { TaskCap } from './QuickProjectCaps'

// Parts of the manual report on the Log screen. The form itself, with everything it knows, is in App.tsx.

type Recent = {
  id: string; customerLabel: string; taskLabel: string; originalDisplayName: string; displayLabel: string
  sharedMissionId: string | null; regularTaskId: number | null
}
type RecentProps<T> = {
  items: T[]
  /** The one whose menu is open. A right click opens it. */
  menu: string | null
  onMenu: (id: string | null) => void
  onUse: (item: T) => void
  onRename: (item: T) => void
}

/** The tasks of the last reports: a click fills project, customer and task. */
export function RecentTasks<T extends Recent>({ items, menu, onMenu, onUse, onRename }: RecentProps<T>) {
  const shortcuts = useRef(new Map<string, HTMLButtonElement>())
  if (!items.length) return null
  return (
    <div className="manual-recent" role="group" aria-label="Recent tasks">
      {items.map(item => {
        const canRename = Boolean(item.sharedMissionId) || item.regularTaskId !== null
        return (
          <Popover key={item.id} opened={menu === item.id} onChange={opened => onMenu(opened ? item.id : null)} position="bottom-start" withinPortal>
            <Popover.Target>
              <button
                type="button"
                ref={node => { if (node) shortcuts.current.set(item.id, node); else shortcuts.current.delete(item.id) }}
                className="tu-btn quicklog-recent-shortcut"
                title={`${item.displayLabel}. ${isTouch ? 'Hold' : 'Right click'} to rename.`}
                onClick={() => { onMenu(null); onUse(item) }}
                onContextMenu={event => {
                  if (!canRename) return
                  event.preventDefault()
                  onMenu(item.id)
                }}
              >
                <span className="quicklog-recent-route">
                  {item.displayLabel === item.originalDisplayName
                    ? <><bdi className="tu-name">{item.customerLabel}</bdi><span> · </span><bdi className="tu-name">{item.taskLabel}</bdi></>
                    : <bdi className="tu-name">{item.displayLabel}</bdi>}
                </span>
              </button>
            </Popover.Target>
            {canRename && (
              <Popover.Dropdown>
                {/* The menu goes. With the focus on the shortcut the dialog gives it back there. */}
                <button type="button" className="manual-menu-item" onClick={() => { shortcuts.current.get(item.id)?.focus(); onRename(item) }}>
                  {item.sharedMissionId ? 'Rename shared task' : 'Change display name'}
                </button>
              </Popover.Dropdown>
            )}
          </Popover>
        )
      })}
    </div>
  )
}

type CapProps = {
  name: string
  capMinutes: number
  /** null: the hours that were used could not be read. */
  usedMinutes: number | null
  /** Who reported on the task. Only a manager gets the list. */
  people: { employeeId: number | null; employeeName: string; minutes: number }[]
  open: boolean
  onToggle: () => void
}

/** How full the cap of the chosen shared task is, in the words of My projects. */
export function ChosenTaskCap({ name, capMinutes, usedMinutes, people, open, onToggle }: CapProps) {
  const line = <TaskCap name={name} cap={capMinutes} used={usedMinutes} />
  if (!people.length) return <div className="manual-cap">{line}</div>
  return (
    <div className="manual-cap">
      <button type="button" className="tu-open" aria-expanded={open} title={open ? undefined : 'Show who reported on this task'} onClick={() => glide(onToggle)}>
        {line}
        <i className="tu-chevron is-end" aria-hidden="true" />
      </button>
      {open && (
        <ul className="tu-inside" aria-label="Who reported on this task">
          {people.map(person => (
            <li key={person.employeeId ?? person.employeeName} className="tu-row">
              <bdi className="tu-name">{person.employeeName}</bdi>
              <span className="tu-num tu-end">{clock(person.minutes)}</span>
              <span className="tu-num tu-muted manual-share">{usedMinutes ? Math.round((person.minutes / usedMinutes) * 100) : 0}%</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Stands under a chosen task that only this computer has. `why` is empty while the task is on its way to the team. */
export function NotShared({ why, onAgain, onSettings }: { why: string; onAgain?: () => void; onSettings?: () => void }) {
  return (
    <div className={why ? 'tu-note is-warn' : 'tu-muted'} role="status">
      {why || 'Sharing this task with the team…'}
      {onAgain && <> <button type="button" className="tu-link" onClick={onAgain}>Try again</button></>}
      {onSettings && <> <button type="button" className="tu-link" onClick={onSettings}>Open Settings</button></>}
    </div>
  )
}
