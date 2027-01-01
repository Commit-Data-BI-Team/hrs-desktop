import { Component, useMemo, type ReactNode } from 'react'
import { cleaned } from '../ai/words'
import { directionOfPage, linesOf, notesOf, placesOf } from '../botti/compose'
import type { Data, Shown, Tint } from '../botti/page'
import { directionOf, Named, Said } from './AnswerWords'
import { Reports, useOpening, type Opening } from './BottiReports'
import { BottiNumbers, BottiView, Short, type Ways } from './BottiViews'
import './BottiPage.css'

export type BottiPageProps = {
  shown: Shown
  tint: Tint
  today: string
  /** The next question is on its way. This page stays until its answer is there. */
  busy: boolean
  /** Asks the next question. */
  onAsk: (question: string) => void
  onOpenDay: (date: string) => void
  /** Smart Log begins with these words. */
  onLog: (text: string) => void
  /** The screen shows matters and tasks out of the mail with everything that can be done with them. */
  threads?: (threads: NonNullable<Data['threads']>) => ReactNode
  mail?: (tasks: NonNullable<Data['mail']>) => ReactNode
  /** The file that came with the answer. */
  file?: ReactNode
}

/**
 * Pages are put together while the app runs, so a part that throws may not take the others with it. Whoever uses it gives it the page and the
 * place as its key, so that it begins again with the next one.
 */
class Safe extends Component<{ instead: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError(error: unknown) {
    // React writes the error into the console by itself. Its message can hold a name or a comment, the places in the code cannot.
    if (error instanceof Error) { error.stack = error.stack?.replace(error.message, ''); error.message = '' }
    return { failed: true }
  }
  render() { return this.state.failed ? this.props.instead : this.props.children }
}
const NOT_SHOWN = <section className="tu-card"><p className="bv-short tu-muted" dir="ltr">This part cannot be shown.</p></section>

/** The answer, what shows it, and what else could be asked about it. All of it begins at the side of the answer: a Hebrew one at the right. */
function Whole({ shown: { page, tables }, file, ...ways }: BottiPageProps) {
  const { say, views, next } = page, { busy, onAsk } = ways
  const words = cleaned(say), side = useMemo(() => directionOfPage(page, tables), [page, tables]), places = useMemo(() => placesOf(views, tables), [views, tables]), notes = useMemo(() => notesOf(views, tables), [views, tables])
  const view = (at: number, shared?: Opening) => {
    const view = views[at], table = view.as === 'text' ? undefined : tables[view.table - 1], props = { ...ways, view, at, table, tables, side, notes: notes[at], shared }
    if (places[at] === 'heading') return <Short key={at} as="h3" className="tu-title bp-heading">{cleaned(view.title)}</Short>
    return <Safe key={at} instead={table?.head.length ? <Safe instead={NOT_SHOWN}><BottiNumbers {...props} /></Safe> : NOT_SHOWN}><BottiView {...props} /></Safe>
  }
  return (
    <div className={`bp${busy ? ' is-busy' : ''}`} dir={side} aria-busy={busy}>
      {words && <p className="sa-text bp-say" role="status"><Said text={words} dir={side} /></p>}
      {file}
      {linesOf(places).map(line => (line.length < 2 ? view(line[0]) : <Pair key={line[0]} {...ways} first={line[0]} isWide={line.some(at => !['text', 'numbers'].includes(views[at].as))} tables={line.map(at => { const one = views[at]; return one.as === 'text' ? undefined : tables[one.table - 1] })}>{shared => line.map(at => view(at, shared))}</Pair>))}
      {!!next.length && <div className="bp-next">{next.map(words => <button key={words} type="button" className="tu-btn" dir={directionOf(words)} disabled={busy} onClick={() => onAsk(words)}><span><Named text={words} /></span></button>)}</div>}
    </div>
  )
}
type PairProps = Ways & { first: number; /** On a phone they stand below each other: there is no room for two charts. */ isWide: boolean; tables: Parameters<typeof useOpening>[1]; children: (shared: Opening) => ReactNode }
/** Two halves beside each other. The reports behind a number of one of them have the room of both. */
function Pair({ first, isWide, tables, today, onOpenDay, children }: PairProps) {
  const open = useOpening(false, tables), { last } = open
  return (
    <div className={`bp-pair${isWide ? ' is-wide' : ''}`} onKeyDown={open.onKeyDown}>
      {children(open)}
      {last && <section className={`tu-card${last.id.startsWith(`${first} `) ? ' is-first' : ''}`} aria-label={last.title}><Reports key={last.id} {...last} today={today} onOpenDay={onOpenDay} onClose={() => open.close(last.id)} /></section>}
    </div>
  )
}

/** Whatever an engine, or the app itself, put together. */
export function BottiPage(props: BottiPageProps) {
  const { question, page } = props.shown, key = useMemo(() => JSON.stringify([question, page]), [question, page])
  return <Safe key={key} instead={NOT_SHOWN}><Whole {...props} /></Safe>
}
