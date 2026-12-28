import { useEffect, useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import './Names.css'

/* A name that does not fit is cut at a letter, and what is left of that letter stays empty: a hole before the slash, and in
   front of a Hebrew name, which is cut on its left. So each name gets exactly the width of what it still shows. */
const dots = new Map<string, number>()
function dotsWidth(name: HTMLElement) {
  const { fontWeight, fontSize, fontFamily } = getComputedStyle(name)
  const font = `${fontWeight} ${fontSize} ${fontFamily}`
  let width = dots.get(font)
  if (width === undefined) {
    const pen = document.createElement('canvas').getContext('2d')
    if (pen) pen.font = font
    width = pen?.measureText('…').width ?? 0
    dots.set(font, width)
  }
  return width
}

function fit(name: HTMLElement) {
  const text = name.firstChild
  if (!(text instanceof Text)) return
  const range = document.createRange()
  range.selectNodeContents(name)
  const box = name.getBoundingClientRect().width
  if (!box || range.getBoundingClientRect().width <= box + 0.1) return
  // While the browser cuts the name, the range counts the letters that are left a second time.
  name.style.textOverflow = 'clip'
  // A name of two directions is several pieces; together they are as wide as the letters before the cut.
  const width = (letters: number) => {
    range.setEnd(text, letters)
    return Array.from(range.getClientRects()).reduce((sum, piece) => sum + piece.width, 0)
  }
  const end = dotsWidth(name)
  let low = 0
  let high = text.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (width(middle) + end <= box) low = middle
    else high = middle - 1
  }
  while (low > 1 && text.data[low - 1] === ' ') low--
  name.style.maxWidth = `${width(low) + end + 0.1}px`
  name.style.textOverflow = ''
}

/** Fits the names inside `ref` again after every render, and when the row around them gets another width. */
function useFit(ref: RefObject<HTMLElement | null>, whole = false) {
  const again = useRef(() => {})
  again.current = () => {
    const root = ref.current
    if (!root) return
    const names = root.matches('bdi') ? [root] : Array.from(root.querySelectorAll('bdi'))
    // All of them first: the room of one name depends on the width of the other.
    for (const name of names) if (name.style.maxWidth) name.style.maxWidth = ''
    if (!whole) names.forEach(fit)
  }
  useLayoutEffect(() => again.current())
  useEffect(() => {
    const row = ref.current?.parentElement
    if (!row) return undefined
    let width = row.clientWidth
    const watch = new ResizeObserver(() => {
      if (row.clientWidth === width) return
      width = row.clientWidth
      again.current()
    })
    watch.observe(row)
    return () => watch.disconnect()
  }, [ref])
}

/** Up to so many letters a name is never cut. */
const SHORT = 14
const kind = (name: string) => (name.length > SHORT ? 'tu-name' : 'tu-num')

/** One name in its own direction. */
export function Name({ children, muted }: { children: string; muted?: boolean }) {
  const ref = useRef<HTMLElement>(null)
  useFit(ref)
  return <bdi ref={ref} className={`${kind(children)}${muted ? ' tu-muted' : ''}`} title={children}>{children}</bdi>
}

/** Customer / project. When they do not fit, each of the two loses its own end, so both can still be recognized. `whole` shows all of both. */
export function Names({ names, whole = false }: { names: string[]; whole?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [first, second] = names
  useFit(ref, whole)
  return (
    <span ref={ref} className={`names${whole ? ' is-whole' : ''}`} title={names.join(' / ')}>
      <bdi className={kind(first)}>{first}</bdi>
      {second && <><span className="names-slash"> / </span><bdi className={kind(second)}>{second}</bdi></>}
    </span>
  )
}
