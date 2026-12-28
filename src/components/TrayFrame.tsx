import { Tooltip } from '@mantine/core'
import { IconPin, IconX } from '@tabler/icons-react'
import { useRef } from 'react'
import type { ReactNode } from 'react'
import { APP, APPROVE, START_AGAIN } from '../shell'
import { signInWords, startWords, type SignIn } from '../signInWords'
import './TrayHeader.css'
import './TrayFrame.css'

/** Close beside the title and the pin below it, at the same places in every state of the window. */
export function TrayControls({ pinned = false, onPin, onClose }: { pinned?: boolean; onPin?: () => void; onClose: () => void }) {
  return (
    <div className="tray-window-controls tu">
      {onPin ? (
        <Tooltip label={pinned ? 'Stays open' : 'Keep open'} openDelay={400} withinPortal>
          <button type="button" className={`tu-icon tray-window-control-btn${pinned ? ' is-active' : ''}`} aria-label="Keep open" aria-pressed={pinned} onClick={onPin}>
            <span><IconPin size={16} stroke={2} /></span>
          </button>
        </Tooltip>
      ) : null}
      <Tooltip label="Close" openDelay={400} withinPortal>
        <button type="button" className="tu-icon tray-window-control-btn is-close" aria-label="Close" onClick={onClose}>
          <span><IconX size={16} stroke={2} /></span>
        </button>
      </Tooltip>
    </div>
  )
}

/** The window while it has no screen to show: its title, what is going on, and below it what can be pressed. */
export function TrayState({ title = APP, what, more, waiting, className = '', children }: {
  title?: string
  what: ReactNode
  /** One quiet line that helps. */
  more?: ReactNode
  /** Something is on its way: a line below the words moves. */
  waiting?: boolean
  className?: string
  children?: ReactNode
}) {
  return (
    <section className={`tray-state tu ${className}`} aria-label={title}>
      <div className="tray-top-title"><strong>{title}</strong></div>
      <div className="tray-state-say" role="status">
        <div key={String(what)}>{what}</div>
        {more ? <div key={String(more)} className="tu-small tu-muted">{more}</div> : null}
      </div>
      {waiting ? <div className="tray-state-wait" aria-hidden="true"><i /></div> : null}
      {children}
    </section>
  )
}

/** Everything the window can show before there is a screen. */
export function TrayGate({ state, status, onSignIn, onForget, ...signIn }: SignIn & {
  state: 'broken' | 'start' | 'phone' | 'sign-in'
  status: string
  onSignIn: () => void
  /** Removes the saved user name and password. */
  onForget: () => void
}) {
  const signInButton = useRef<HTMLButtonElement>(null)
  if (state === 'broken') return <TrayState what="The app did not start correctly." more={START_AGAIN} />
  if (state === 'start') return <TrayState className="tray-loading" what={startWords(status)} waiting />
  if (state === 'phone') return <TrayState title="Sign in" what={APPROVE} waiting />
  const [what, more] = signInWords(signIn)
  return (
    <TrayState title={signIn.away ? APP : 'Sign in'} what={what} more={more}>
      <button ref={signInButton} type="button" className="tu-go" onClick={onSignIn}>{signIn.away ? 'Try again' : 'Sign in to HRS'}</button>
      {signIn.saved && !signIn.away ? (
        <div className="tray-state-saved tu-small tu-muted">
          User name or password changed? <button type="button" className="tu-link" onClick={() => { signInButton.current?.focus(); onForget() }}>Remove the saved ones</button>
        </div>
      ) : null}
    </TrayState>
  )
}
