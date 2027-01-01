import { Fragment, memo, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import type { Table } from '../ai/contract'
import type { Made } from '../botti/behind'
import { givenOf } from '../botti/plot/cast'
import { layOut } from '../botti/plot/layout'
import type { Tint, View } from '../botti/page'
import { belongs, canGlide, liveOf, spotAt, stepFrom, type Key, type Look, type Plot, type Shape, type Spot } from '../botti/plot/plot'
import './BottiChart.css'

export type BottiChartProps = {
  view: Extract<View, { as: 'chart' }>
  table: Table
  tint: Tint
  today: string
  /** A mark was pressed. rows: the rows of table.data that it is made of, title: what it is called. The second press on the same mark takes it back. */
  onPick?: (picked: { made: Made; title: string } | null) => void
  /** Whether a press on these rows opens something. Without it every mark that has rows does. */
  leads?: (made: Made) => boolean
  /** The page runs from right to left. A chart goes along, unless it has a time in it: that goes from left to right everywhere. */
  isRtl?: boolean
}

/** What is looked at right now. Only what floats over the chart listens to it, so a pointer that moves costs nothing. */
function lookingAt() {
  let at = -1
  const heard = new Set<() => void>()
  return { get: () => at, set(next: number) { if (next !== at) { at = next; heard.forEach(hear => hear()) } }, subscribe(hear: () => void) { heard.add(hear); return () => { heard.delete(hear) } } }
}
type Looking = ReturnType<typeof lookingAt>
/** What was pressed, or a name that is pointed at. The others step back. */
type Chosen = { key: string; at: string; of: string }

const Outline = ({ shape: { d, fill = 'none', stroke, wide, dash, blunt, back, shift }, away = false }: { shape: Shape; away?: boolean }) => (
  <path d={d} transform={shift} style={{ fill, stroke }} strokeWidth={wide} strokeDasharray={dash} strokeLinecap={blunt ? 'butt' : 'round'} strokeLinejoin="round" className={away ? 'is-away' : back ? 'is-back' : undefined} />
)

const ON = { strong: 'var(--tu-on-accent)', quiet: 'color-mix(in srgb, var(--tu-on-accent) 68%, transparent)' }
/** Everything that stays while the pointer moves. */
const Picture = memo(function Picture({ plot: { sheets, rules, words, isMirrored }, chosen }: { plot: Plot; chosen: Chosen | null }) {
  return (
    <>
      <svg className="bc-sheet" aria-hidden="true" shapeRendering="crispEdges">{rules.map(shape => <Outline key={shape.key} shape={shape} />)}</svg>
      {sheets.map(({ key, how, from, shapes }) => (
        <svg key={key} className={`bc-sheet is-${how}`} style={{ transformOrigin: `${from[0]}px ${from[1]}px`, '--bc-x': `${from[0]}px`, '--bc-y': `${from[1]}px` } as CSSProperties} aria-hidden="true">
          {shapes.map(shape => <Outline key={shape.key} shape={shape} away={!!chosen && !belongs(shape, chosen)} />)}
        </svg>
      ))}
      {words.map(({ key, text, more, x, y, wide, side, look, name, color, isOn, at, of, back }) => {
        const away = !!chosen && !!(at || of) && !belongs({ at, of }, chosen)
        return (
          <span key={key} aria-hidden="true" className={`bc-word${look ? ` is-${look}` : ''}${side ? ` is-${side}` : ''}${away ? ' is-away' : back ? ' is-back' : ''}`}
            style={{ left: x, top: y, maxWidth: wide, color: isOn && !away && !back ? ON[isOn] : color }} dir={more ? (isMirrored ? 'rtl' : undefined) : name ? 'auto' : undefined} title={name && wide ? text : undefined}>{more ? <><bdi>{text}</bdi><span className="bc-more"> · <bdi>{more}</bdi></span></> : text}</span>
        )
      })}
    </>
  )
})

const useLooking = (looking: Looking, { spots }: Plot): Spot | undefined => spots[useSyncExternalStore(looking.subscribe, looking.get)]
const Under = ({ looking, plot }: { looking: Looking; plot: Plot }) => { const spot = useLooking(looking, plot); return spot?.under ? <svg className="bc-sheet bc-under" aria-hidden="true"><path d={spot.under} transform={spot.shift} /></svg> : null }
const Over = ({ looking, plot }: { looking: Looking; plot: Plot }) => { const over = useLooking(looking, plot)?.over; return over?.length ? <svg className="bc-sheet bc-over" aria-hidden="true">{over.map(shape => <Outline key={shape.key} shape={shape} />)}</svg> : null }

/** Each of several names keeps its own direction, and all of them stand in that of the page. */
const Named = ({ text }: { text: string }) => <>{text.split(' · ').map((name, i) => <Fragment key={i}>{i > 0 && ' · '}<bdi>{name}</bdi></Fragment>)}</>
const EDGE = 8, AWAY = 10
/** The words about a mark. They stand beside a column and above everything else, where there is room in the window. They follow the page, and a number keeps its order in it. */
function Tip({ looking, plot, isRtl }: { looking: Looking; plot: Plot; isRtl: boolean }) {
  const spot = useLooking(looking, plot), box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const tip = box.current, stage = tip?.parentElement
    if (!spot || !tip || !stage) return
    const { left, top, width } = stage.getBoundingClientRect(), { offsetWidth: wide, offsetHeight: high } = tip, { x, y, wide: markWide, high: markHigh } = spot.anchor ?? spot.box, page = document.documentElement.clientWidth
    const inside = (at: number) => Math.min(page - EDGE - wide, Math.max(EDGE, left + at)) - left, middle = x + markWide / 2, beside = spot.beside && width >= 280
    const above = (spot.beside ? 0 : y) - high - AWAY + 2, fits = top + above >= EDGE && !spot.below
    tip.style.left = `${beside ? (middle > width / 2 ? Math.max(-EDGE, x - AWAY - wide) : Math.min(width + EDGE - wide, x + markWide + AWAY)) : inside(middle - wide / 2)}px`
    tip.style.top = `${beside ? 0 : fits ? above : (spot.beside ? 0 : y + markHigh) + AWAY - 2}px`
  }, [spot])
  if (!spot) return null
  const { tip: { value, name, parts, more }, part } = spot, side = isRtl ? 'rtl' : 'ltr'
  return (
    <div ref={box} role="tooltip" className="bc-tip" dir={side}>
      <p className="bc-first">{value && <strong dir="ltr">{value}</strong>}{name && <bdi dir={side} className={value ? undefined : 'is-strong'}><Named text={name} /></bdi>}</p>
      {parts.map(({ key, color, text, value }) => <p key={key} className={part && part !== key ? undefined : 'is-meant'}><i style={{ background: color }} /><bdi>{text}</bdi><span><bdi dir="ltr">{value}</bdi></span></p>)}
      {more.map(([name, value]) => <p key={name}><bdi>{name}</bdi><span><bdi>{value}</bdi></span></p>)}
    </div>
  )
}

/** Everything that the tip shows, once: a screen reader reads it with the mark. */
const wordsOf = ({ said, tip: { more } }: Spot) => [said, ...more.filter(([, value]) => !said.includes(value)).map(([name, value]) => `${name} ${value}`)].join(', ')
/** One place for the Tab key; the arrow keys go from mark to mark. */
const Spots = memo(function Spots({ plot: { spots }, stop, chosen, live }: { plot: Plot; stop: { current: number }; chosen: string; live: ReadonlySet<string> }) {
  return (
    <>
      {spots.map((spot, i) => {
        const { key, box: { x, y, wide, high } } = spot
        return <button key={key} type="button" className="bc-spot" data-spot={i} tabIndex={i === Math.min(stop.current, spots.length - 1) ? 0 : -1} aria-label={wordsOf(spot)} aria-pressed={live.has(key) ? key === chosen : undefined} aria-disabled={live.has(key) ? undefined : true} style={{ left: x, top: y, width: Math.max(1, wide), height: Math.max(1, high) }} />
      })}
    </>
  )
})

/** The names of the colours: one place for the Tab key as well, and what is reached lights up as under a pointer. */
function Names({ keys, live, chosen, pressed, isRtl, onLook, onPress }: { keys: Key[]; live: ReadonlySet<string>; chosen: Chosen | null; pressed: string; isRtl: boolean; onLook: (key: Key | null) => void; onPress?: (key: Key) => void }) {
  const [stop, setStop] = useState(''), buttons = onPress ? keys.filter(({ key }) => live.has(key)) : [], first = buttons.find(({ key }) => key === stop) ?? buttons[0]
  const step = (event: KeyboardEvent<HTMLElement>) => {
    const all = [...event.currentTarget.querySelectorAll('button')], now = all.indexOf(event.target as HTMLButtonElement), way = { ArrowRight: isRtl ? -1 : 1, ArrowDown: 1, ArrowLeft: isRtl ? 1 : -1, ArrowUp: -1 }[event.key], next = event.key === 'Home' ? all[0] : event.key === 'End' ? all[all.length - 1] : way && all[now + way]
    if (now < 0 || !next) return
    event.preventDefault()
    next.focus()
  }
  return (
    <div className="bc-keys" role={first && 'toolbar'} aria-label={first && 'Names of the colours'} onPointerLeave={() => onLook(null)} onKeyDown={step} onBlur={() => onLook(null)}>
      {keys.map(one => {
        const inside = one.steps ? <><bdi>{one.text}</bdi><span className="bc-steps">{one.steps.map((color, i) => <i key={i} style={{ background: color }} />)}</span><bdi>{one.to}</bdi></> : <><i className={`is-${one.look}`} style={{ color: one.color }} /><bdi className="tu-name" title={one.text}>{one.text}</bdi></>, state = `bc-key${chosen && (one.of || one.at) && !belongs(one, chosen) ? ' is-away' : one.back ? ' is-back' : ''}`
        return onPress && live.has(one.key) ? <button key={one.key} type="button" className={state} tabIndex={one === first ? 0 : -1} aria-pressed={pressed === one.key} onPointerEnter={() => onLook(one)} onFocus={() => { setStop(one.key); onLook(one) }} onClick={() => onPress(one)}>{inside}</button> : <span key={one.key} className={state} onPointerEnter={() => onLook(one.of || one.at ? one : null)}>{inside}</span>
      })}
    </div>
  )
}

/** Any chart that an engine can describe. */
export function BottiChart({ view, table, tint, today, onPick, leads, isRtl = false }: BottiChartProps) {
  const root = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null), stop = useRef(0)
  const [looking] = useState(lookingAt), [room, setRoom] = useState<{ wide: number; look: Look } | null>(null), [all, setAll] = useState(false), [spare, setSpare] = useState(0)
  const [picked, setPicked] = useState<Chosen | null>(null), [lit, setLit] = useState<Chosen | null>(null)
  useLayoutEffect(() => {
    const box = root.current!
    const measure = () => {
      const style = getComputedStyle(box), wide = Math.floor(box.clientWidth), text = parseFloat(style.fontSize), small = parseFloat(style.getPropertyValue('--bc-small')) || 11
      const mono = /mono|menlo|consolas|courier/i.test(style.fontFamily.split(',')[0]), next = { wide, look: { text, small, mono, touch: window.matchMedia('(hover: none)').matches } }
      if (wide) setRoom(now => (JSON.stringify(now) === JSON.stringify(next) ? now : next))
    }
    measure()
    // Another theme can bring other letters.
    const sizes = new ResizeObserver(measure), themes = new MutationObserver(measure)
    sizes.observe(box)
    themes.observe(document.documentElement, { attributeFilter: ['data-theme-mode'] })
    return () => { sizes.disconnect(); themes.disconnect() }
  }, [])
  const given = useMemo(() => givenOf(view, table, tint, today), [view, table, tint, today])
  const own = useMemo(() => (room ? layOut(given, { ...room, all, isRtl }) : null), [given, room, all, isRtl]), grow = own?.isUpright ? Math.min(spare, Math.round(own.high / 2)) : 0
  const plot = useMemo(() => (room && grow ? layOut(given, { ...room, all, isRtl, grow }) : own), [given, room, all, isRtl, grow, own]), more = plot && own ? plot.high - own.high : 0
  // What leads nowhere says what it is, and does not look as if it could be pressed.
  const isPicked = !!onPick, [spots, names] = useMemo(() => [plot?.spots ?? [], plot?.keys ?? []].map(all => (isPicked ? liveOf<Spot | Key>(all, one => !leads || leads(one)) : new Set<string>())), [plot, isPicked, leads])
  // In a card that is higher because of the one beside it an upright chart takes the room that is left. The card counts only its own height, so it never grows with it.
  useLayoutEffect(() => {
    const box = root.current!, place = box.parentElement
    if (!own?.isUpright || !place || !getComputedStyle(box).getPropertyValue('--bc-fill')) return setSpare(0)
    const measure = () => setSpare(Math.max(0, Math.floor(place.clientHeight - box.offsetHeight + more)))
    measure()
    const sizes = new ResizeObserver(measure)
    sizes.observe(place)
    return () => sizes.disconnect()
  }, [own, more])
  // How often the marks have come. Other amounts and another width move them, so that only a chart that is really another one comes again.
  const drawn = useRef<{ plot: Plot; times: number; more: number; isStill: boolean } | null>(null)
  if (plot && plot !== drawn.current?.plot) drawn.current = { plot, more, isStill: !!drawn.current && drawn.current.more !== more, times: (drawn.current?.times ?? 0) + Number(!drawn.current || !canGlide(drawn.current.plot, plot)) }

  const pick = (next: Chosen, { rows, fields }: Made, title: string) => {
    const again = picked?.key === next.key
    setPicked(again ? null : next)
    onPick?.(again ? null : { made: { rows, fields }, title })
  }
  const press = (i: number) => { const spot = plot?.spots[i]; if (spot && spots.has(spot.key)) pick({ key: spot.key, at: spot.at, of: spot.of }, spot, spot.title) }
  const under = (event: { clientX: number; clientY: number }) => { const { left, top } = stage.current!.getBoundingClientRect(); return plot ? spotAt(plot.spots, event.clientX - left, event.clientY - top) : -1 }
  const move = (event: PointerEvent) => { const at = under(event); looking.set(at); stage.current!.classList.toggle('is-on', at >= 0 && spots.has(plot!.spots[at].key)) }
  // A finger that is lifted leaves the words where they are; the next touch somewhere else takes them away.
  const leave = (event: PointerEvent) => { if (event.pointerType !== 'touch') return looking.set(-1); document.addEventListener('pointerdown', next => { if (!stage.current?.contains(next.target as Node)) looking.set(-1) }, { once: true }) }
  const focus = (i: number) => { stage.current!.querySelectorAll<HTMLElement>('.bc-spot').forEach((button, at) => { button.tabIndex = at === i ? 0 : -1; if (at === i) button.focus({ preventScroll: true }) }); stop.current = i }
  const click = (event: MouseEvent) => {
    // A key that presses a button has no place on the screen.
    const own = (event.target as HTMLElement).closest<HTMLElement>('.bc-spot'), i = event.detail || !own ? under(event) : Number(own.dataset.spot)
    if (i < 0) return
    if (event.detail) focus(i)
    press(i)
  }
  /** Takes back what is looked at and what was pressed. When there is nothing of it, the key belongs to the page. */
  const away = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || (looking.get() < 0 && !picked)) return
    event.stopPropagation()
    looking.set(-1)
    if (picked) { setPicked(null); onPick?.(null) }
  }
  const keys = (event: KeyboardEvent) => {
    const next = plot && stepFrom(plot.spots, stop.current, event.key, plot.isMirrored)
    if (next === null || next === undefined) return
    event.preventDefault()
    focus(next)
  }
  // What was pressed can be gone when the table was asked for again.
  const chosen = lit ?? (picked && plot && [...plot.spots, ...plot.keys].some(({ key }) => key === picked.key) ? picked : null)
  return (
    <div ref={root} className={`bc${plot?.isMirrored ? ' is-mirrored' : ''}${plot?.isUpright ? ' is-upright' : ''}${drawn.current?.isStill ? ' is-still' : ''}`} style={more ? { marginTop: -more } : undefined} dir={isRtl ? 'rtl' : 'ltr'} role="group" aria-label={view.title || table.title} onKeyDown={away}>
      {plot?.empty && <p className="tu-muted"><bdi>{plot.empty}</bdi></p>}
      {plot && plot.keys.length > 0 && <Names keys={plot.keys} live={names} chosen={chosen} pressed={picked?.key ?? ''} isRtl={isRtl} onLook={key => setLit(key && { key: key.key, at: key.at ?? '', of: key.of })} onPress={onPick && (key => pick({ key: key.key, at: key.at ?? '', of: key.of }, key, key.text))} />}
      {plot && !plot.empty && (
        // Every place in it is counted from the left, and so are the letters of a date or a number.
        <div ref={stage} className="bc-stage" dir="ltr" style={{ height: plot.high }} onPointerMove={move} onPointerDown={move} onPointerLeave={leave} onMouseDown={event => event.preventDefault()} onClick={click} onKeyDown={keys}
          onFocus={event => { const i = Number((event.target as HTMLElement).dataset.spot); stop.current = i; looking.set(i) }} onBlur={() => looking.set(-1)}>
          <Under looking={looking} plot={plot} />
          <Picture key={drawn.current?.times} plot={plot} chosen={chosen} />
          <Over looking={looking} plot={plot} />
          <Spots plot={plot} stop={stop} chosen={picked?.key ?? ''} live={spots} />
          <Tip looking={looking} plot={plot} isRtl={isRtl} />
        </div>
      )}
      {plot?.more ? <button type="button" className="tu-link bc-all" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : plot.more === true ? 'Show all' : `Show all ${plot.more}`}</button> : null}
    </div>
  )
}
