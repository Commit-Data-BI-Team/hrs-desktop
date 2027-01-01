import { useCallback, useEffect, useState } from 'react'
import { readable } from '../plainWords'
import { dayLabel } from '../teamView'
import { DoneMark } from './motion'
import './LogMessages.css'

type Props = {
  /** Customers whose message Slack did not confirm. */
  slack: { id: string; customer: string }[]
  onSlack: (id: string) => void
  slackBusy: boolean
  /** An update for Jira and Slack that did not arrive everywhere while its sheet was closed. */
  update: { customer: string | null; problem: string; onOpen: () => void } | null
  error: string | null
  saved: string | null
  /** Brings a new message into view. Without it the page stays, and the message comes for a moment to where the person is. */
  show?: (message: HTMLElement | null) => void
}

type DraftProps = {
  draft: { date: string; fromTime: string; toTime: string }
  busy: boolean
  onRestore: () => void
  onDiscard: () => void
}

/** What a person has to know, whatever is open below it. Without `onSeen` it goes by itself, when it is no longer true. */
export function KnowNote({ text, onSeen }: { text: string; onSeen?: () => void }) {
  return (
    <div className="log-messages tu" data-glide>
      <div className="tu-note is-warn tu-row" role="alert">
        <span>{text}</span>
        {onSeen && <button type="button" className="tu-link is-quiet tu-end" onClick={onSeen}>OK</button>}
      </div>
    </div>
  )
}

/** A report that was still being written when the app closed. It stands above the calendar: below the forms nobody would see it. */
export function DraftNote({ draft, busy, onRestore, onDiscard }: DraftProps) {
  return (
    <div className="log-messages tu" data-glide>
      <div className="tu-note is-warn" role="alert">
        <div className="tu-title">Unsent draft recovered</div>
        <div>{dayLabel(draft.date)} · {draft.fromTime}–{draft.toTime}. Check HRS before submitting.</div>
        <div className="tu-row">
          <button type="button" className="tu-link" disabled={busy} onClick={onRestore}>Restore draft</button>
          <button type="button" className="tu-link is-quiet" onClick={onDiscard}>Discard</button>
        </div>
      </div>
    </div>
  )
}

/** Settings that a crash had damaged and that begin anew: said once, also before the sign-in. */
export function DamagedSettings({ onSettings }: { onSettings?: () => void }) {
  const [what, setWhat] = useState<string[]>([])
  const ask = (seen: boolean) => void window.hrs?.damagedSettings?.(seen).then(setWhat).catch(() => {})
  useEffect(() => ask(false), [])
  if (!what.length) return null
  return (
    <div className="log-messages tu">
      <div className="tu-note is-warn" role="alert">
        <div>Some saved settings were damaged and start empty: {what.join(', ')}. Check them in Settings.</div>
        <div className="tu-row">
          {onSettings ? <button type="button" className="tu-link" onClick={onSettings}>Open Settings</button> : null}
          <button type="button" className="tu-link is-quiet" onClick={() => ask(true)}>OK</button>
        </div>
      </div>
    </div>
  )
}

/** What is left to say below the forms of Log: a message for Slack that is still missing, and how the last save ended. */
export function LogMessages({ slack, onSlack, slackBusy, update, error, saved, show }: Props) {
  // It can come while the next report is being typed, and then nothing moves under the fingers.
  const showUpdate = useCallback((note: HTMLElement | null) => { if (!document.activeElement?.matches('input, textarea')) show?.(note) }, [show])
  if (!slack.length && !update && !error && !saved) return null
  const again = ({ id, customer }: Props['slack'][number]) => (
    <button key={id} type="button" className="tu-link" aria-label={`Send to Slack again · ${customer}`} disabled={slackBusy} onClick={() => onSlack(id)}>
      {slackBusy ? 'Sending…' : 'Send to Slack again'}
    </button>
  )
  // The error of the last save says it already, so what helps stands there. With several messages waiting each keeps its own line with its name.
  const told = slack.length === 1 && error && /Slack (?:notification )?failed|Slack message is missing/.test(error) ? slack[0] : undefined
  return (
    <div className={`log-messages tu${!show && saved && !slack.length && !update && !error ? ' is-brief' : ''}`}>
      {slack.filter(item => item !== told).map(item => (
        <div key={item.id} className="tu-note is-warn">
          <div>Slack did not confirm the message for <bdi>{item.customer}</bdi>.</div>
          {again(item)}
        </div>
      ))}
      {update ? (
        <div ref={showUpdate} className="tu-note is-bad" role="alert">
          <div>The update{update.customer ? <> for <bdi>{update.customer}</bdi></> : null} did not arrive everywhere. {update.problem.replace(/\n/g, ' ')}</div>
          <button type="button" className="tu-link" onClick={update.onOpen}>Open the update</button>
        </div>
      ) : null}
      {error ? <div ref={show} className="tu-note is-bad" role="alert"><div>{readable(error)}</div>{told && again(told)}</div> : null}
      {saved ? <div ref={show} className="tu-note is-ok tray-log-saved tu-row" role="status"><DoneMark /><span>{saved}</span></div> : null}
    </div>
  )
}
