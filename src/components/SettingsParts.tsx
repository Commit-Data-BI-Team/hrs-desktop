import { createContext, useContext, useEffect, useId, useRef, useState, type HTMLAttributes, type KeyboardEvent, type ReactNode } from 'react'
import { IconExternalLink } from '@tabler/icons-react'
import { messageOf } from '../loads'
import { plainAnswer } from '../settingsWords'
import { isWeb } from '../shell'
import { keepFocus } from './focus'
import { DoneMark, glide } from './motion'

// The pieces of the Settings screen: one grid of name, fact and end, and what stands below a row.

export type SettingsRow = 'hrs' | 'team' | 'calendar' | 'jira' | 'slack' | 'ai' | 'projects'

/** The row that is open. There is only one at a time. */
export const OpenRow = createContext<{ row: SettingsRow | null; toggle: (row: SettingsRow) => void }>({ row: null, toggle: () => undefined })

/** A line of a group. When its control with the focus goes away, because the press was answered, the focus stays in the line. */
export function Item(props: HTMLAttributes<HTMLDivElement>) {
  const item = useRef<HTMLDivElement>(null)
  const inside = useRef(false)
  useEffect(() => {
    if (inside.current) keepFocus(item.current?.querySelector<HTMLElement>('button:not(:disabled)') ?? item.current)
  })
  return (
    <div {...props} ref={item} className="tu-item" tabIndex={-1} onFocus={() => { inside.current = true }} onBlur={() => { inside.current = false }} />
  )
}

/** The second column. With a tone it is something to look at: the words in full ink, behind a dot. */
export const Fact = ({ tone, title, children }: { tone?: 'bad' | 'warn' | null; title?: string; children: ReactNode }) =>
  tone === undefined ? (
    <span className="set-fact" title={title}>{children}</span>
  ) : (
    <span className="set-fact is-now" title={title}>
      {tone && <i className={`tu-dot tu-${tone}`} aria-hidden="true" />}
      <span className="tu-name">{children}</span>
    </span>
  )

type RowProps = {
  id: SettingsRow
  name: string
  fact: ReactNode
  /** A state or an answer before the chevron. */
  end?: ReactNode
  /** Nothing is set up yet: the closed row invites to it. */
  connect?: boolean
  /** What a matter asks for. It stands there while the row is closed. */
  below?: ReactNode
  children: ReactNode
}
/** A row that opens. The whole line is the button, and what it opens stands under the fact. */
export function Row({ id, name, fact, end, connect, below, children }: RowProps) {
  const { row, toggle } = useContext(OpenRow)
  const panel = useId()
  const open = row === id
  const close = (event: KeyboardEvent<HTMLDivElement>) => {
    // A list that is open in the row closes first. What was typed stays.
    if (event.key !== 'Escape' || (event.target as HTMLElement).dataset.expanded) return
    event.stopPropagation()
    const button = event.currentTarget.parentElement?.querySelector('button')
    glide(() => toggle(id))
    button?.focus()
  }
  return (
    <Item data-row={id}>
      <button type="button" className="tu-open" aria-expanded={open} aria-controls={open ? panel : undefined} onClick={() => glide(() => toggle(id))}>
        <span className="set-name">{name}</span>
        {fact}
        {end}
        {connect && !open && <span className="set-connect">Connect</span>}
        <i className="tu-chevron is-end" aria-hidden="true" />
      </button>
      {below && !open && <div className="tu-inside">{below}</div>}
      {open && <div className="tu-inside" id={panel} role="group" aria-label={name} onKeyDown={close}>{children}</div>}
    </Item>
  )
}

export type Ask = {
  press: <T>(place: string, action: () => Promise<T>) => Promise<T>
  /** The press that is running, and the one that was answered last. Empty when there is none. */
  busy: string
  last: string
}
/** One press at a time, so that an answer or an error always stands where it was asked for. */
export function useAsk(): Ask {
  const [state, setState] = useState({ busy: '', last: '' })
  return {
    ...state,
    press: async (place, action) => {
      setState({ busy: place, last: '' })
      try {
        return await action()
      } finally {
        setState({ busy: '', last: place })
      }
    }
  }
}

const LOOK = { go: 'tu-go', btn: 'tu-btn', link: 'tu-link', quiet: 'tu-link is-quiet' }
type PressProps = {
  /** 'go' is the one press that matters most, 'quiet' takes something away. */
  look: keyof typeof LOOK
  word: string
  /** What it says while it runs. */
  wait?: string
  busy?: boolean
  disabled?: boolean
  /** What it is about, when the word alone does not say it. */
  about?: string
  submit?: boolean
  onPress?: () => void
}
/** While it runs, a press keeps its place and the focus, and says what it is doing. */
export const Press = ({ look, word, wait = word, busy = false, disabled = false, about, submit, onPress }: PressProps) => (
  <button
    type={submit ? 'submit' : 'button'}
    className={LOOK[look]}
    disabled={disabled && !busy}
    aria-disabled={busy || undefined}
    aria-label={about && `${busy ? wait : word}: ${about}`}
    onClick={event => {
      if (busy) event.preventDefault()
      else onPress?.()
    }}
  >
    {busy ? wait : word}
  </button>
)

/** A page of somebody else. It opens in the browser, on a phone beside this one. */
export const Link = ({ look = 'link', word, to }: Pick<PressProps, 'word'> & { look?: PressProps['look']; to: string }) => (
  <a className={LOOK[look]} href={to} target="_blank" rel="noreferrer">{word}<IconExternalLink size={14} stroke={1.8} aria-hidden="true" /></a>
)

export const Bar = ({ label, percent }: { label: string; percent: number }) => (
  <span className="tu-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}><i style={{ width: `${percent}%` }} /></span>
)

/** What stood there before, while a press runs. A line changes with the answer and not with the press, so nothing moves away under the pointer. */
export function useSteady<T>(now: T, running: boolean) {
  const [before, setBefore] = useState(now)
  if (!running && before !== now) setBefore(now)
  return running ? before : now
}

/** A red line above the press that helps. While that press runs it is quieter, and what comes after it is told anew. */
export const Wrong = ({ running, title, children }: { running: boolean; title?: string; children: ReactNode }) => (
  <div key={running ? 'before' : 'answer'} className={`tu-note is-bad${running ? ' is-before' : ''}`} role={running ? undefined : 'alert'} title={title}>{children}</div>
)

/** The answer to a press, in its place. */
export const Said = ({ children }: { children: ReactNode }) => (
  <span className="set-said tu-ok" role="status"><DoneMark />{children}</span>
)

/** What went wrong, directly above the press that helps. The answer of the service itself is in the title, for support.
    `children`: another way out, as a link behind the words. */
export function Trouble({ error, service, running, children }: { error: string | null; service: string; running: boolean; children?: ReactNode }) {
  const told = useSteady(error, running)
  const words = plainAnswer(told, service)
  return words ? <Wrong running={running} title={messageOf(told) === words ? undefined : messageOf(told)}>{words}{children && <> {children}</>}</Wrong> : null
}

type FieldProps = {
  label: string
  value: string
  onChange: (value: string) => void
  /** A password: hidden, with a word that shows what was typed. */
  secret?: boolean
  /** A token: hidden as well. A phone keeps what is typed into a password field, even with autocomplete="off", in place of the password of the same name.
      So there it is a field for text, and phone.css hides the letters:
      https://developer.mozilla.org/en-US/docs/Web/Security/Practical_implementation_guides/Turning_off_form_autocompletion */
  token?: boolean
  /** One is saved. It is never shown. */
  saved?: boolean
  hint?: string
  disabled?: boolean
  maxLength?: number
  inputMode?: 'email'
  autoComplete?: string
}
export function Field({ label, value, onChange, secret = false, token = false, saved = false, hint, ...input }: FieldProps) {
  const [shown, setShown] = useState(false)
  if (shown && !value) setShown(false)
  const hidden = (secret || token) && !shown, masked = hidden && token && isWeb
  return (
    <div className="set-field">
      <label className="tu-field">
        <small>{label}</small>
        <input autoComplete={token ? 'off' : undefined} {...input} type={hidden && !masked ? 'password' : 'text'} data-masked={masked || undefined}
          spellCheck={false} autoCapitalize="none" autoCorrect="off" placeholder={saved ? 'Saved' : hint}
          value={value} onChange={event => onChange(token ? event.currentTarget.value.trim() : event.currentTarget.value)} />
      </label>
      {(secret || token) && value && (
        <button type="button" className="tu-link is-quiet set-show" aria-label={`${shown ? 'Hide' : 'Show'} ${label.toLowerCase()}`} onClick={() => setShown(!shown)}>
          {shown ? 'Hide' : 'Show'}
        </button>
      )}
    </div>
  )
}

/** On or off, for a whole row. All of it can be pressed. */
export const SwitchRow = ({ name, fact, checked, disabled, onChange }: { name: string; fact: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) => (
  <Item>
    <label className="tu-open">
      <span className="set-name">{name}</span>
      <span className="set-fact">{fact}</span>
      <input type="checkbox" role="switch" className="tu-switch" checked={checked} disabled={disabled} onChange={event => onChange(event.currentTarget.checked)} />
    </label>
  </Item>
)

/** A few names of a list that can be long, and the rest on demand. */
export function useFirst<T>(all: T[], most: number, unit: string) {
  const [open, setOpen] = useState(false)
  const rest = open ? 0 : Math.max(0, all.length - most)
  return {
    shown: rest ? all.slice(0, most) : all,
    more: rest > 0 && (
      <Press look="link" word={`Show all ${all.length}`} about={unit} onPress={() => glide(() => setOpen(true))} />
    )
  }
}
