import { Modal } from '@mantine/core'
import { useEffect, useState, type ReactNode } from 'react'
import { nameRows } from './PickField'
import './TrayDialog.css'

type Props = {
  opened: boolean
  title: string
  onClose: () => void
  /** What Cancel does, when that is not the same as closing. */
  onCancel?: () => void
  /** The main action. It says what happens, and while it runs `doing` says that it does. */
  action: string
  doing: string
  onAction: () => void
  /** The action takes something away. */
  removes?: boolean
  ready?: boolean
  busy?: boolean
  /** Stays open while it is busy, so that nobody closes it over a save that is still running. */
  holds?: boolean
  /** There is work in it. A press beside it does not close it then. */
  keeps?: boolean
  /** What went wrong, when no field is to blame for it. */
  error?: string | null
  /** A quiet action at the start of the last line. */
  aside?: ReactNode
  /** The small timer window has its own look for dialogs. */
  floating?: boolean
  /** Whether the focus goes back to what opened it. Not when the next step is somewhere else. */
  returnFocus?: boolean
  children: ReactNode
}

/** The second press of a double click lands beside the dialog that the first one opened. Only a later press there closes it. */
export function useSettled(opened: boolean) {
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    setSettled(false)
    if (!opened) return
    const timer = window.setTimeout(() => setSettled(true), 400)
    return () => window.clearTimeout(timer)
  }, [opened])
  return settled
}

/** A dialog of the tray: its fields, what will happen in one line, and the action at the end of the last line. */
export function TrayDialog({ opened, title, onClose, onCancel = onClose, action, doing, onAction, removes, ready = true, busy = false, holds = false, keeps = false, error, aside, floating, returnFocus = true, children }: Props) {
  const held = holds && busy, settled = useSettled(opened)
  return (
    <Modal opened={opened} onClose={onClose} title={title} centered closeOnClickOutside={!held && !keeps && settled} closeOnEscape={!held} returnFocus={returnFocus}
      classNames={{ content: `tray-dialog${floating ? ' floating-modal' : ''}` }}>
      <div className="td tu">
        {children}
        {error ? <div className="tu-note is-bad" role="alert">{error}</div> : null}
        <div className="td-foot">
          {aside}
          <button type="button" className="tu-btn" disabled={held} onClick={onCancel}>Cancel</button>
          {/* While it is busy it keeps the keyboard, so it only says that it is off. */}
          <button type="button" className={removes ? 'tu-btn is-bad' : 'tu-go'} disabled={!ready && !busy} aria-disabled={busy || undefined} onClick={() => { if (!busy) onAction() }}>
            {busy ? doing : action}
          </button>
        </div>
      </div>
    </Modal>
  )
}

/** What every field of a dialog shares: a screen reader says at once what is wrong with it. */
export const field = { errorProps: { role: 'alert' } } as const

/** A list of names in a dialog. */
export const nameList = { ...nameRows, ...field }
