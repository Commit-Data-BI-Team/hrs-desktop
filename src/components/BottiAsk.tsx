import { IconArrowUp, IconPlayerStopFilled, IconX } from '@tabler/icons-react'
import { useEffect, useRef, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import type { AiState } from '../ai/contract'
import { stays } from '../ai/engines'
import { ENGINES } from '../ai/words'
import type { Asking, AskSource, AskStore } from '../botti/ask'
import { HERE, isTouch } from '../shell'
import { entryDirection } from '../smartNote'
import { BottiFile } from './BottiFile'
import { BottiPage, type BottiPageProps } from './BottiPage'
import { keepFocus } from './focus'
import { glide, still } from './motion'

type Props = {
  store: AskStore
  /** What a question is answered from, as it is at that moment. */
  source: () => AskSource
  ai: AiState | null
  /** What a page needs besides the answer. */
  page: Omit<BottiPageProps, 'shown' | 'busy' | 'onAsk' | 'file'>
  /** Something was reported or changed since the page in front was made. */
  isOld: boolean
  /** What the app has to know or to do before it can go on with this question. */
  needs?: ReactNode
  /** These words are a report: Smart Log takes them, when it saves something only after that. taken: it has them. */
  onLog: (text: string, taken?: () => void) => void
  onConnect: () => void
}
type Parts = Props & { place: RefObject<HTMLElement>; field: RefObject<HTMLTextAreaElement>; send: (words: string) => void }

/** A question about anything, and below it the page that answers the last one. */
export function BottiAsk(props: Props) {
  const { store, source } = props, place = useRef<HTMLElement>(null), field = useRef<HTMLTextAreaElement>(null)
  const send = (words: string) => {
    if (!words.trim() || store.get().busy) return
    // On a phone the keyboard would cover the answer.
    if (isTouch) field.current?.blur()
    void store.ask(words, source()).then(() => { if (!isTouch) keepFocus(field.current) })
  }
  const parts = { ...props, place, field, send }
  return <><Question {...parts} /><Answer {...parts} /></>
}

function Question({ store, ai, needs, onLog, onConnect, place, field, send }: Parts) {
  const { text, busy, steps, shown, ask, without, report } = useSyncExternalStore(store.subscribe, store.get)
  const engine = ai?.engine && ai.engine !== 'local' ? ai.engine : null, going = steps.length ? steps : [`Reading ${HERE}…`]
  const help = !engine ? 'Connect AI' : stays(ai?.problem) ? 'Settings' : ''
  // What was pressed can stand at the end of a long page, or be gone by now. What comes of it is seen up here.
  useEffect(() => {
    if (!busy) return
    place.current?.scrollIntoView({ block: 'nearest', behavior: still() ? 'instant' : 'smooth' })
    if (!isTouch) keepFocus(field.current)
  }, [busy])
  return (
    <section ref={place} className="bo-ask" aria-label="Ask Botti">
      {ask && (
        <div className="bo-back" role="group" aria-label="Question of the AI">
          <Asked text={ask.of.join(' · ')} label="Leave this question" onClose={store.leave} />
          <p className="tu-title" role="status" dir="auto">{ask.question}</p>
          {!!ask.choices.length && <div className="bo-chips" dir={entryDirection(ask.question)}>{ask.choices.map(choice => <button key={choice} type="button" className="tu-btn" disabled={busy} onClick={() => send(choice)}><bdi>{choice}</bdi></button>)}</div>}
        </div>
      )}
      <div className={`bo-field${shown || ask ? ' is-small' : ''}`} onClick={event => { if (event.target === event.currentTarget) field.current?.focus() }}>
        <textarea ref={field} rows={1} dir={entryDirection(text)} value={text} readOnly={busy} aria-label={ask ? 'Your answer' : shown ? 'Your next question' : 'Your question'} placeholder={ask ? 'Your answer' : shown ? 'Ask more' : 'Ask anything about your work'}
          onChange={event => store.write(event.currentTarget.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(text) } }} />
        <div className="bo-field-end">
          {/* The line below the field offers it already when a question was not understood. */}
          {ai && (engine ? <span className="tu-small tu-muted">{ENGINES[engine]}</span> : !without && <button type="button" className="tu-link tu-small" onClick={onConnect}>Connect AI</button>)}
          {busy ? <button type="button" className="bo-send is-stop" aria-label="Cancel" title="Cancel" onClick={store.stop}><IconPlayerStopFilled size={14} /></button>
            : <button type="button" className="bo-send" aria-label={ask ? 'Answer' : 'Ask'} title={ask ? 'Answer' : 'Ask'} disabled={!text.trim()} onClick={() => send(text)}><IconArrowUp size={17} stroke={2.2} /></button>}
        </div>
      </div>
      {busy && <ol className="bo-steps" role="status">{going.slice(-4).map((step, i, all) => {
        const over = i < all.length - 1
        return <li key={going.length - all.length + i} className={over ? 'is-over' : undefined} dir="auto">{over ? step.replace(/…$/, '') : step}</li>
      })}</ol>}
      {/* What was begun before the question goes on, also when an answer stands in front. */}
      {(busy || shown) && needs}
      {report && <p role="status">This is a report. <button type="button" className="tu-link" onClick={() => onLog(report, () => { if (store.get().report === report) store.write('') })}>Continue in Smart Log</button></p>}
      {without && <p className="tu-muted" role="status">{without}{help && <>. <button type="button" className="tu-link" onClick={onConnect}>{help}</button></>}</p>}
    </section>
  )
}

/** The words of the person, above what came of them, in the direction in which they are read. */
const Asked = ({ text, label, onClose }: { text: string; label: string; onClose: () => void }) => (
  <div className="bo-question" dir={entryDirection(text)}>
    <h2>{text}</h2>
    <button type="button" className="tu-icon" aria-label={label} title="Close" onClick={() => glide(onClose)}><IconX size={16} /></button>
  </div>
)

const useOne = <K extends keyof Asking>(store: AskStore, key: K) => useSyncExternalStore(store.subscribe, () => store.get()[key])
/** The page in front. It hears nothing of the typing above it, so a page with many charts does not slow that down. */
function Answer({ store, page, isOld, send }: Parts) {
  const shown = useOne(store, 'shown'), busy = useOne(store, 'busy')
  if (!shown) return null
  return (
    <section className="bo-answer" aria-label="Answer">
      <Asked text={shown.question} label="Close the answer" onClose={store.close} />
      {isOld && !busy && <p className="bo-old tu-muted" role="status">Something has changed since then. <button type="button" className="tu-link" onClick={() => send(shown.of ?? shown.question)}>Ask again</button></p>}
      <BottiPage key={JSON.stringify([shown.question, shown.page])} {...page} shown={shown} busy={busy} onAsk={send} file={shown.file && <BottiFile store={store} shown={shown} file={shown.file} />} />
    </section>
  )
}

/** So many of the answers before this one are offered. */
const EARLIER = 4
/** What was answered before. It stands at the end of the screen, whatever is on it. */
export function Earlier({ store }: { store: AskStore }) {
  const before = useOne(store, 'before'), busy = useOne(store, 'busy'), ask = useOne(store, 'ask')
  if (!before.length || busy || ask) return null
  return (
    <section className="tu-card bo-before" aria-label="Earlier questions">
      <h2 className="tu-title">Earlier</h2>
      {before.slice(0, EARLIER).map(old => <button key={old.question} type="button" className="tu-item tu-open" onClick={() => {
        glide(() => store.reopen(old))
        document.querySelector('.bo-ask')?.scrollIntoView({ block: 'nearest', behavior: still() ? 'instant' : 'smooth' })
      }}><bdi className="tu-name">{old.question}</bdi><span className="tu-chevron is-end" aria-hidden="true" /></button>)}
    </section>
  )
}
