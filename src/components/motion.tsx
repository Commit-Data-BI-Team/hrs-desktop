import { Component, useState, type HTMLAttributes, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import './motion.css'

/** Which way the month just turned, for an entrance from that side. Empty until the first turn. */
export function useTurn(month: string) {
  const [turn, setTurn] = useState({ month, count: 0, side: '' })
  if (turn.month !== month) {
    // Two names per side: an animation starts again only when its name changes.
    setTurn({ month, count: turn.count + 1, side: `${month > turn.month ? 'next' : 'back'}-${turn.count % 2}` })
  }
  return turn.side || undefined
}

/** A block whose content arrives from the side of the month that was asked for. `month` is YYYY-MM. */
export function MonthTurn({ month, ...props }: HTMLAttributes<HTMLDivElement> & { month: string }) {
  return <div {...props} data-turn={useTurn(month)} />
}

/** The check beside words that say something was saved. It draws itself once. */
export const DoneMark = () => (
  <svg className="tu-done-mark" viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="7.5" /><path d="m4.9 8.2 2.2 2.2 4.1-4.5" pathLength={1} />
  </svg>
)

/** A number on a screen. When it changes, the new one arrives softly; when the screen opens, nothing happens. */
export function Tick({ children }: { children: ReactNode }) {
  const text = String(children)
  const [first] = useState(text)
  const [changed, setChanged] = useState(false)
  if (!changed && text !== first) setChanged(true)
  return <span key={text} className={changed ? 'tu-tick' : undefined}>{children}</span>
}

/* When something opens or closes, the blocks around it slide from their old place and size to the new ones.
   The page is laid out once, in its final form. A block that changes height gets an opposite margin while it moves,
   so nothing after it is pushed and the window, which follows the height of the content, is resized only once. */
const PANEL = 'tray-panel', BLOCKS = '[data-glide], .tu-card, .tu-item'
const TIMING = { duration: 240, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' }
type Places = Map<HTMLElement, { top: number; height: number }>
let running: Animation[] = []

/** Reduce Motion is on in the system. */
export const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function places(): Places | null {
  const panel = document.getElementById(PANEL)
  if (!panel || still()) return null
  return new Map(Array.from(panel.querySelectorAll<HTMLElement>(BLOCKS)).filter(block => block.offsetParent)
    .map(block => { const { top, height } = block.getBoundingClientRect(); return [block, { top, height }] }))
}

function slide(before: Places | null) {
  const panel = document.getElementById(PANEL)
  if (!before || !panel) return
  running.forEach(move => move.cancel())
  const moves: Animation[] = [], shift = new Map<HTMLElement, number>()
  const after: Places = places() ?? new Map()
  for (const [block, now] of after) shift.set(block, (before.get(block)?.top ?? now.top) - now.top)
  for (const [block, now] of after) {
    const was = before.get(block)
    if (!was || Math.min(was.top, now.top) > window.innerHeight * 1.5) continue
    // Inside a block that moves itself, only the difference is left to do.
    const outer = block.parentElement?.closest<HTMLElement>(BLOCKS)
    const by = shift.get(block)! - ((outer && shift.get(outer)) || 0), grown = now.height - was.height
    if (Math.abs(by) < 1 && Math.abs(grown) < 1) continue
    // The margin is part of every move, also when it stays the same: it keeps all of them on one clock, step by step.
    const margin = parseFloat(getComputedStyle(block).marginBottom) || 0
    const from: Keyframe = { transform: `translateY(${by}px)`, marginBottom: `${margin + grown}px` }
    const to: Keyframe = { transform: 'none', marginBottom: `${margin}px` }
    if (Math.abs(grown) >= 1) {
      Object.assign(from, { height: `${was.height}px`, overflow: 'clip', alignContent: 'start' })
      Object.assign(to, { height: `${now.height}px`, overflow: 'clip', alignContent: 'start' })
    }
    moves.push(block.animate([from, to], TIMING))
  }
  running = moves
  if (!moves.length) return
  panel.dataset.gliding = ''
  void Promise.allSettled(moves.map(move => move.finished)).then(() => { if (running === moves) delete panel.dataset.gliding })
}

/** Opens or closes something on a screen. Use it around the state change of a click. */
export function glide(change: () => void) {
  const before = places()
  flushSync(change)
  slide(before)
}

type SlideProps = { when: string; children: ReactNode }
/** Slides the blocks of the screen when `when` changes, for state that is set in many places or after a wait. */
export class Slide extends Component<SlideProps> {
  getSnapshotBeforeUpdate(before: Readonly<SlideProps>) { return before.when === this.props.when ? null : places() }
  componentDidUpdate(_props: unknown, _state: unknown, before: Places | null) { slide(before) }
  render() { return this.props.children }
}
/** The screen itself. */
export const Glide = ({ when, ...props }: HTMLAttributes<HTMLDivElement> & { when: string }) =>
  <Slide when={when}><div {...props} id={PANEL} /></Slide>
