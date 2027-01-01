import { expect, test, type Page } from '@playwright/test'
import { _electron as electron, type ElectronApplication } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

async function withTray(run: (page: Page, app: ElectronApplication) => Promise<void>) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-motion-'))
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${dir}`],
    env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', HRS_SPRINT_E2E_ROLE: 'manager', E2E_USE_FILE: '1' }
  })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    await (await app.browserWindow(page)).evaluate(win => { win.show(); win.focus() })
    await expect(page.getByRole('tab', { name: 'Log', exact: true })).toBeVisible()
    await expect(page.locator('.tray-day-button.has-reports').first()).toBeVisible()
    await run(page, app)
  } finally {
    await app.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
}

const running = (page: Page) => page.evaluate(() => document.getAnimations().filter(move => move.playState === 'running').length)
/** The window is exactly as high as its content, and nothing is left on its way. */
const settled = (page: Page) => page.evaluate(() => {
  const shell = document.querySelector<HTMLElement>('.tray-shell')!, content = document.querySelector<HTMLElement>('.tray-content')!
  const frame = getComputedStyle(shell), edges = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'] as const
  const wanted = content.scrollHeight + edges.reduce((sum, edge) => sum + parseFloat(frame[edge]), 0)
  return {
    gliding: Boolean(document.querySelector('[data-gliding]')),
    gap: Math.round(Math.min(wanted, screen.availHeight - 16) - innerHeight) || 0, // 8px stay free above and below
    moved: [...document.querySelectorAll<HTMLElement>('[data-glide], .tu-card')].filter(block => getComputedStyle(block).transform !== 'none').length
  }
})
const REST = { gliding: false, gap: 0, moved: 0 }

test('opening and closing slides the blocks, and leaves the window as high as its content', async () => {
  await withTray(async page => {
    // The tray lies open for hours: at rest nothing keeps moving.
    await expect.poll(() => running(page)).toBe(0)
    await page.evaluate(() => {
      const seen: string[] = ((window as any).moves = []), heights: (number | string)[] = ((window as any).heights = [])
      const animate = Element.prototype.animate
      Element.prototype.animate = function (frames, timing) {
        seen.push(this.className); return animate.call(this, frames, timing)
      }
      // As high as the screen allows is one height: the Dock changes it when other apps open or close.
      window.addEventListener('resize', () => { const now = innerHeight >= screen.availHeight - 24 ? 'full' : innerHeight; if (now !== heights.at(-1)) heights.push(now) })
    })
    const actions = [
      () => page.getByRole('button', { name: 'Open Smart Log' }).click(),
      () => page.getByRole('button', { name: 'Whole month', exact: true }).click(),
      () => page.getByRole('button', { name: 'Manual report', exact: true }).click(),
      () => page.getByRole('button', { name: 'Manual report', exact: true }).click()
    ]
    for (const act of actions) {
      await page.evaluate(() => { (window as any).moves.length = 0; (window as any).heights.length = 0 })
      await act()
      await expect.poll(() => settled(page)).toEqual(REST)
      const { moves, heights } = await page.evaluate(() => ({ moves: (window as any).moves, heights: (window as any).heights }))
      expect(moves.join(' ')).toContain('tray-smart-slot')
      expect(heights.length, `window heights ${heights}`).toBeLessThanOrEqual(1) // resized once, not on every frame
    }

    // Pressed again before it ended, it turns around from where it was.
    const manual = page.getByRole('button', { name: 'Manual report', exact: true })
    await manual.evaluate(async (button: HTMLElement) => {
      button.click(); await new Promise(done => setTimeout(done, 70)); button.click(); await new Promise(done => setTimeout(done, 70)); button.click()
    })
    await expect.poll(() => settled(page)).toEqual(REST)
    await expect(manual).toHaveAttribute('aria-expanded', 'true')

    // The highlight of the screens stands on the chosen one.
    for (const name of ['Settings', 'Team', 'Log']) {
      const tab = page.getByRole('tab', { name, exact: true })
      await tab.click()
      await expect.poll(() => tab.evaluate(button => {
        const list = button.closest('[role=tablist]')!, mark = getComputedStyle(list, '::before')
        return Math.abs(Math.round(list.getBoundingClientRect().left + new DOMMatrix(mark.transform).m41 - button.getBoundingClientRect().left))
      })).toBe(0)
    }
    await expect.poll(() => running(page)).toBe(0)
  })
})

test('with Reduce Motion on, nothing moves', async () => {
  await withTray(async page => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect.poll(() => running(page)).toBe(0)
    const act = (selector: string) => page.evaluate(target => {
      document.querySelector<HTMLElement>(target)!.click()
      return new Promise<string[]>(done => requestAnimationFrame(() => done(document.getAnimations().map(move =>
        `${(move as CSSAnimation).animationName ?? (move as CSSTransition).transitionProperty} ${((move.effect as KeyframeEffect).target as Element).className}`))))
    }, selector)
    for (const target of ['[aria-label="Open Smart Log"]', '[aria-label="Previous month"]', '#tray-tab-settings', '#tray-tab-log', '[aria-label="Manual report"]']) {
      const moved = (await act(target)).filter(move => /tu-|transform|height/.test(move))
      expect(moved, target).toEqual([])
    }
    await expect.poll(() => settled(page)).toEqual(REST)
  })
})
