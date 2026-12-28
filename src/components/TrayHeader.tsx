import { VisuallyHidden } from '@mantine/core'
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react'
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'
import { useTurn } from './motion'
import './TrayHeader.css'

export type TrayTab = {
  id: string
  label: string
  icon: ReactNode
  /** News above this screen: the word that fits beside the month, and the rest of the sentence for screen readers. */
  note?: [word: string, rest: string]
}
type Props = {
  /** The month every tab shows, YYYY-MM, and how it is written. A screen without a month passes its own title instead. */
  month: string
  monthName: string
  title?: string
  busy: boolean
  onMonth: (delta: number) => void
  tabs: TrayTab[]
  active: string
  onTab: (id: string) => void
}

/** The month with its two arrows, and under it every screen by name. Pin and close sit beside them. */
export function TrayHeader({ month, monthName, title, busy, onMonth, tabs, active, onTab }: Props) {
  const at = tabs.findIndex(tab => tab.id === active)
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, Home: -tabs.length, End: tabs.length }[event.key]
    if (!step) return
    event.preventDefault()
    const next = Math.abs(step) > 1 ? (step > 0 ? tabs.length - 1 : 0) : (at + step + tabs.length) % tabs.length
    onTab(tabs[next].id)
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
  }
  const turn = useTurn(month)
  return (
    <header className="tray-top tu">
      <div className="tray-top-title">
        {title ? (
          <strong>{title}</strong>
        ) : (
          <>
            <button type="button" aria-label="Previous month" disabled={busy} onClick={() => onMonth(-1)}>
              <IconChevronLeft size={16} stroke={2} />
            </button>
            <strong className="tray-month-label" aria-live="polite" data-turn={turn}>{monthName}</strong>
            <button type="button" aria-label="Next month" disabled={busy} onClick={() => onMonth(1)}>
              <IconChevronRight size={16} stroke={2} />
            </button>
          </>
        )}
      </div>
      <div className={`tray-top-tabs${at < 0 ? ' is-none' : ''}`} role="tablist" aria-label="Screens" onKeyDown={move}
        style={{ '--tabs': tabs.length, '--at': at } as CSSProperties}>
        {tabs.map(tab => (
          <div key={tab.id} role="presentation">
            {tab.note ? (
              <span className="tray-update-note" role="status">
                <i className="tu-dot tu-warn" aria-hidden="true" />{tab.note[0]}<VisuallyHidden component="span"> {tab.note[1]}</VisuallyHidden>
              </span>
            ) : null}
            <button type="button" role="tab" id={`tray-tab-${tab.id}`} aria-controls="tray-panel"
              aria-selected={active === tab.id} tabIndex={active === tab.id ? 0 : -1} onClick={() => onTab(tab.id)}>
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          </div>
        ))}
      </div>
    </header>
  )
}
