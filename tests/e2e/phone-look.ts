import { test, type Page } from '@playwright/test'
import { transformSync } from 'esbuild'
import { existsSync, readFileSync } from 'node:fs'

/** A test of the phone version. It is left out where the project comes without it. */
export const phoneTest = existsSync('src/web/phone.ts') ? test : test.skip

/** The desktop build as the phone version shows it (src/web): its mark in the page, its styles and its script, on a screen of this size.
    `finger`: nothing can be pointed at, as on a real phone. */
export async function onPhone(page: Page, width = 390, height = 844, finger = false) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true })
  if (finger) await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await page.addInitScript(() => {
    window.confirm = () => true
    const mark = () => { if (document.documentElement) document.documentElement.dataset.shell = 'web' }
    mark()
    new MutationObserver((_, watch) => { mark(); watch.disconnect() }).observe(document, { childList: true })
  })
  await page.reload()
  await page.addStyleTag({ path: 'src/web/phone.css' })
  await page.evaluate(transformSync(readFileSync('src/web/phone.ts', 'utf8'), { loader: 'ts', format: 'iife' }).code)
  return cdp
}

/** What makes the page scroll sideways, or reaches over the edge of the screen and is cut there. */
export const tooWide = (page: Page) => page.evaluate(() => [
  ...(document.documentElement.scrollWidth > innerWidth ? ['the page'] : []),
  ...Array.from(document.querySelectorAll('#tray-panel :is(button, input, bdi, .tu-card, .tu-num, .tu-end)')).filter(el => {
    const { left, right, width } = el.getBoundingClientRect()
    return width > 0 && (left < 0 || right > innerWidth)
  }).map(el => el.textContent || el.className)
])
