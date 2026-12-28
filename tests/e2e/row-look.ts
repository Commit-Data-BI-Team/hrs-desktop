import { expect } from '@playwright/test'
import type { Locator } from 'playwright'

// What the rows of My month and Team have in common, measured where they stand on the screen.

/** 09:30 as a length. Times of the day are ranges (09:00–12:30) or follow "at". */
const LEADING_ZERO = /(?<![\d:–]|at )0\d:\d\d(?!–)/

/** Every row that opens has its chevron at the end, all chevrons and all values stand on one right edge, and a length has no leading zero. */
export async function expectRows(root: Locator, atLeast: number) {
  const seen = await root.evaluate(async element => {
    // What is still moving is measured where it ends.
    await Promise.allSettled(document.getAnimations().map(move => move.finished))
    const edges = (items: Element[]) => [...new Set(items.map(item => Math.round(item.getBoundingClientRect().right * 2) / 2))]
    const rows = [...element.querySelectorAll('.tu-open[aria-expanded], .team-what-link')]
    const plain = rows.filter(row => !row.lastElementChild?.matches('.tu-chevron.is-end')).map(row => row.textContent)
    const values = [...element.querySelectorAll('.tu-end:not(.tu-link, .tu-btn, .tu-switch)')].filter(value => value.textContent)
    return { rows: rows.length, plain, chevrons: edges(rows.map(row => row.lastElementChild ?? row)), values: edges(values) }
  })
  expect(seen).toEqual({ rows: seen.rows, plain: [], chevrons: [expect.any(Number)], values: [expect.any(Number)] })
  expect(seen.rows).toBeGreaterThanOrEqual(atLeast)
  await expect(root).not.toContainText(LEADING_ZERO)
}

/** For every name that is cut: the room, in pixels, that stays empty beside its last letter. */
export const emptyBesideCutNames = (root: Locator) => root.evaluate(element => {
  const pen = document.createElement('canvas').getContext('2d')!
  return [...element.querySelectorAll<HTMLElement>('bdi')].filter(name => name.scrollWidth > name.clientWidth + 1).map(name => {
    const { fontWeight, fontSize, fontFamily } = getComputedStyle(name)
    pen.font = `${fontWeight} ${fontSize} ${fontFamily}`
    const text = name.textContent!
    const room = name.getBoundingClientRect().width - pen.measureText('…').width
    let letters = text.length
    while (letters > 0 && pen.measureText(text.slice(0, letters)).width > room + 0.6) letters--
    return room - pen.measureText(text.slice(0, letters)).width
  })
})
