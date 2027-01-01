import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { EngineId } from '../ai/contract'
import { SERVICES } from '../ai/engines'
import { ENGINES } from '../ai/words'
import type { DuoMethod } from '../logOverview'
import type { MailApi } from '../mail/contract'
import { readingOf, type Reading } from '../mail/reading'
import { sayOf, slowText, stepText, withoutText, type Help, type Told } from '../mail/view'
import { isTouch } from '../shell'
import { keepFocus, keepFocusAt } from './focus'
import { glide, Slide } from './motion'
import './MailReading.css'

export type MailReadingProps = {
  mail: MailApi
  /** Connected, and not the local one. */
  engine: EngineId
  /** Settings, where an engine is connected. */
  onConnect: () => void
  /** Settings, where the Microsoft sign-in of the calendar is. */
  onAccess: () => void
}
/** The first button of whatever stands here, and the field of the question. */
const NEXT = '.mr-do', QUESTION = '.bo-field textarea'

/** Below a question, what has to happen before the mail is there: the permission, the sign-in, the reading itself, or what helps when it did not work. Mostly there is nothing to do and nothing to say. */
export function MailReading({ mail, engine, onConnect, onAccess }: MailReadingProps) {
  const reading = readingOf(mail), now = useSyncExternalStore(reading.subscribe, reading.get), { state, step, duo, wrong } = now, unknown = !state
  useEffect(() => { if (unknown) void reading.load() }, [reading, unknown])
  // Buttons come and go while it reads. Whoever pressed one here goes on from the next one, and at the end from the question.
  const pressed = useRef(false), busy = !!step
  const goOn = () => keepFocus(document.querySelector<HTMLElement>(NEXT) ?? (isTouch ? null : document.querySelector<HTMLElement>(QUESTION)))
  useEffect(() => {
    if (pressed.current) goOn()
    if (!busy) pressed.current = false
  }, [busy, duo])

  const read = (ask = false) => {
    pressed.current = true
    glide(() => { void reading.read(engine, ask) })
  }
  const helps: Record<Help, () => void> = { read: () => read(), ask: () => read(true), 'sign-in': onAccess, engine: onConnect }

  const say = sayOf(now, engine)
  /** It says what becomes of the question. */
  const without = (kind = 'tu-btn') => state && <button type="button" className={kind} onClick={() => { glide(reading.leave); goOn() }}>{withoutText(state)}</button>
  return (
    <Slide when={JSON.stringify([say, !!step?.of, step?.slow, duo, wrong?.text])}>
      {say && (
        <section className="tu-card mr" aria-label="Mail">
          {say.as === 'doing' ? <Doing now={now} without={now.asked ? without('tu-link mr-do') : undefined} onStop={() => { pressed.current = true; reading.stop() }} onDuo={(method, passcode) => { pressed.current = true; void reading.approve(method, passcode) }} />
            : say.as === 'before' ? <Before engine={engine} was={say.was} without={without()} onRead={() => read()} />
              : <Why told={say} without={without()} onHelp={helps[say.help]} onAgain={() => read()} />}
        </section>
      )}
    </Slide>
  )
}

/** The step, and beside it the count, which changes too often to be read aloud. */
function Doing({ now: { step, duo, chosen, stopping, wrong, agreed }, without, onStop, onDuo }: { now: Reading; without?: ReactNode; onStop: () => void; onDuo: (method: DuoMethod, passcode?: string) => void }) {
  const { text, count, waits } = stepText(step!, duo), { done, of } = step!, slow = slowText(step!, agreed)
  return <>
    <div className="mr-head">
      <span className={waits ? 'tu-warn' : undefined}><span role="status">{text}</span>{count && <span className="tu-muted">{count}</span>}</span>
      {/* A question that waits has a Cancel of its own, so here it goes on without the rest. */}
      {without ?? <button type="button" className="tu-link mr-do" aria-label={stopping ? undefined : 'Cancel reading the mail'} aria-disabled={stopping || undefined} onClick={onStop}>{stopping ? 'Stopping…' : 'Cancel'}</button>}
    </div>
    {of > 0 && <span className="tu-bar" role="progressbar" aria-label="Progress" aria-valuemax={of} aria-valuenow={done}><i style={{ width: `${(done / of) * 100}%` }} /></span>}
    {slow && <p className="mr-more tu-muted" role="status">{slow}</p>}
    {duo === 'choose' && <DuoChoice chosen={chosen} onChoose={onDuo} />}
    {wrong && !wrong.id && <p className="tu-note is-warn" role="alert">{wrong.text}</p>}
  </>
}

/** Before the first reading, and before the first one with another service: what happens with the mail, because it leaves the computer, and because it goes on by itself from then on. */
function Before({ engine, was, without, onRead }: { engine: EngineId; was?: EngineId; without: ReactNode; onRead: () => void }) {
  const toOf = (engine?: EngineId) => (engine && engine !== 'local' ? SERVICES[engine].to : ''), to = toOf(engine), before = toOf(was)
  return <>
    <div role="status">
      <p className="tu-title">{ENGINES[engine]} has to read your {before && 'new '}mail for this</p>
      <p className="mr-more tu-muted">{before
        ? `New mail is sent to ${to}, now and when you open Botti, and what was found so far goes there with a question.${before === to ? '' : ` Until now it went to ${before}.`}`
        : `Your mail of the last two weeks, in all folders, is read and sent to ${to}. New mail follows when you open Botti.`}</p>
    </div>
    <div className="mr-acts"><button type="button" className="tu-go mr-do" onClick={onRead}>Read my mail</button>{without}</div>
  </>
}

/** Why there is nothing new, what helps, and how to go on without it. */
function Why({ told: { what, why, help, press }, without, onHelp, onAgain }: { told: Told; without: ReactNode; onHelp: () => void; onAgain: () => void }) {
  return <>
    <div role="alert"><p className="tu-title">{what}</p>{why && <p className="mr-more">{why}</p>}</div>
    <div className="mr-acts">
      <button type="button" className={`${help === 'ask' ? 'tu-go' : 'tu-btn'} mr-do`} onClick={onHelp}>{press}</button>
      {(help === 'sign-in' || help === 'engine') && <button type="button" className="tu-btn" onClick={onAgain}>Try again</button>}
      {without}
    </div>
  </>
}

/** How to approve the sign-in, with the words of the calendar. */
function DuoChoice({ chosen, onChoose }: { chosen: DuoMethod | null; onChoose: (method: DuoMethod, passcode?: string) => void }) {
  const [typing, setTyping] = useState(false), [code, setCode] = useState('')
  const busy = chosen !== null, send = () => { if (/^\d{4,10}$/.test(code) && !busy) onChoose('passcode', code) }
  if (typing) return (
    <form className="mr-acts" aria-label="Enter Duo passcode" onSubmit={event => { event.preventDefault(); send() }}>
      <label className="tu-field"><small>Duo passcode</small>
        <input autoFocus value={code} inputMode="numeric" autoComplete="one-time-code" readOnly={busy} onChange={event => setCode(event.currentTarget.value.replace(/\D/g, '').slice(0, 10))} />
      </label>
      <button type="submit" className="tu-btn" disabled={code.length < 4} aria-disabled={busy || undefined}>{busy ? 'Verifying…' : 'Verify'}</button>
      <button type="button" className="tu-link" disabled={busy} onClick={() => { setTyping(false); setCode(''); keepFocusAt('.mr-acts > :last-child') }}>Back</button>
    </form>
  )
  return <>
    <p role="status">Microsoft needs a Duo approval. Choose how:</p>
    <div className="mr-acts" role="group" aria-label="Choose how to approve in Duo">
      <button type="button" className="tu-btn" aria-disabled={busy || undefined} onClick={() => onChoose('push')}>Send Duo push</button>
      <button type="button" className="tu-btn" aria-disabled={busy || undefined} onClick={() => onChoose('call')}>Make a call</button>
      <button type="button" className="tu-btn" aria-disabled={busy || undefined} onClick={() => { if (!busy) setTyping(true) }}>Use Duo passcode</button>
    </div>
  </>
}
