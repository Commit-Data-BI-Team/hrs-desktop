import { test, expect, type Page } from '@playwright/test'
import { _electron as electron } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

// Regression: the tray painted its login prompt while the startup session check or
// auto-login was still unresolved, then signed in anyway. A startup that ends signed in
// must never render that prompt, not even for one frame.
const SIGN_IN = 'Your HRS session ended.'
const LOGIN = 'Sign in to HRS'
const RESET = 'Remove the saved ones'
const RETRY = 'Try again'
const DUO_WAITING = 'Approve the sign-in on your phone.'

type Channel = 'checkSession' | 'autoLogin' | 'credentials' | 'preferences' | 'jira'
type Counts = Record<Channel, number>
type MainMock = { calls: Counts; answered: Counts; byHand: number; windows: number; release: (channel: Channel) => void; signOut: () => void }
type MockHost = { trayAuthMock: MainMock }
type ProbeWindow = Window & { trayAuthSeen?: string[] }
type Startup = {
  // Successive hrs:checkSession outcomes; the last one repeats. 'network' rejects like an
  // unreachable HRS, 'approved' is true only once the mocked auto-login has resolved.
  checks: Array<boolean | 'network' | 'approved'>
  // A saved password with auto-login enabled, or neither.
  savedLogin: boolean
  // Channels answered only after release().
  hold?: Channel[]
  // Channels answered 300ms late, so an immediate session check always lands first.
  slow?: Channel[]
  // Supabase is connected, and after signOut() somebody else signs in to HRS.
  thenSomebodyElse?: boolean
  // Nobody ever saved a user name on this computer.
  firstStart?: boolean
  // What comes of the first automatic sign-ins, see LoginEnd in electron/ipc/hrs.ts. After these one is approved.
  ends?: string[]
  // The computer calls itself locked, also when somebody presses a button.
  locked?: boolean
  // The renderer's minute until it asks again is over after half a second.
  shortMinute?: boolean
  // Removing the saved sign-in: the disk is full, or the system keychain keeps the password.
  removal?: 'fails' | 'left'
}
type Tray = {
  page: Page
  release: (channel: Channel) => Promise<void>
  mock: () => Promise<{ calls: Counts; answered: Counts; byHand: number; windows: number }>
  // HRS ends the sign-in: every read is refused until an auto-login was approved.
  signOut: () => Promise<void>
  // The window is closed and opened as Electron tells it to the page: 'app:trayOpened' comes a moment before document.hidden
  // is false again. The test runner itself calls every window visible.
  hide: () => Promise<void>
  open: () => Promise<void>
  // Login UI that entered the DOM at any point since the simulated startup.
  seen: () => Promise<string[] | null>
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function startTray(startup: Startup, verify: (tray: Tray) => Promise<void>) {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-tray-auth-'))
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${userDataDir}`],
    env: {
      ...process.env,
      HRS_E2E: '1',
      E2E_USE_FILE: '1'
    }
  })

  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible({ timeout: 30_000 })
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    const browserWindow = await app.browserWindow(page)
    await browserWindow.evaluate(current => {
      current.show()
      current.focus()
    })

    const preferences = {
      ...(await page.evaluate(() => window.hrs.getPreferences())),
      autoLoginEnabled: startup.savedLogin
    }

    // Registered before the reload: it records login UI the moment it enters the DOM, so a
    // prompt that is replaced before any assertion could poll for it still counts.
    await page.addInitScript(
      phrases => {
        const seen: string[] = []
        ;(window as ProbeWindow).trayAuthSeen = seen
        const scan = (text: string | null) => {
          for (const phrase of phrases) {
            if (text?.includes(phrase) && !seen.includes(phrase)) seen.push(phrase)
          }
        }
        new MutationObserver(records => {
          for (const record of records) {
            if (record.type === 'characterData') scan(record.target.textContent)
            record.addedNodes.forEach(node => scan(node.textContent))
          }
        }).observe(document, { childList: true, subtree: true, characterData: true })
      },
      [SIGN_IN, LOGIN, RESET]
    )
    if (startup.shortMinute) {
      await page.addInitScript(() => {
        const later = window.setTimeout.bind(window) as (...rest: unknown[]) => number, now = Date.now.bind(Date), start = now()
        ;(window as any).setTimeout = (run: unknown, ms?: number, ...rest: unknown[]) => later(run, ms === 60_000 ? 500 : ms, ...rest)
        Date.now = () => start + (now() - start) * 120
      })
    }

    await app.evaluate(
      ({ ipcMain }, { preferences, startup }) => {
        const held = new Set<Channel>(startup.hold)
        const waiting: Array<[Channel, () => void]> = []
        const counts = (): Counts => ({ checkSession: 0, autoLogin: 0, credentials: 0, preferences: 0, jira: 0 })
        const mock: MainMock = {
          calls: counts(),
          answered: counts(),
          byHand: 0,
          windows: 0,
          release(channel) {
            held.delete(channel)
            for (const [name, go] of waiting) if (name === channel) go()
          },
          signOut() {
            approved = false
            person = 'second'
            held.add('autoLogin')
            for (const name of ['hrs:getReports', 'hrs:getWorkLogs']) {
              const read = (ipcMain as any)._invokeHandlers.get(name)
              ipcMain.removeHandler(name)
              ipcMain.handle(name, (...args) => {
                if (!approved) throw new Error('AUTH_REQUIRED')
                return read(...args)
              })
            }
          }
        }
        let approved = false
        let person = 'first'
        if (startup.thenSomebodyElse) {
          const answer = (name: string, reply: () => unknown) => { ipcMain.removeHandler(name); ipcMain.handle(name, reply) }
          answer('hrs:getSessionKey', () => person)
          answer('supabase:getStatus', () => ({
            configured: true, url: 'https://e2e.supabase.invalid', hasPublishableKey: true,
            ...(person === 'first'
              ? { email: 'first@example.invalid', profile: { id: 'p1', email: 'first@example.invalid', employee_id: 7, display_name: 'First', role: 'employee' } }
              : { email: null, profile: null, otherAccount: true })
          }))
        }
        const serve = (name: string, channel: Channel, reply: (call: number, opened?: boolean) => unknown) => {
          ipcMain.removeHandler(name)
          ipcMain.handle(name, async (_event, byHand?: boolean, opened?: boolean) => {
            // The window of HRS in which somebody types: it is open until release().
            if (channel === 'autoLogin' && byHand) {
              mock.byHand++
              await new Promise<void>(go => waiting.push([channel, go]))
              return (approved = true)
            }
            const call = ++mock.calls[channel]
            if (startup.slow?.includes(channel)) await new Promise(done => setTimeout(done, 300))
            if (held.has(channel)) await new Promise<void>(go => waiting.push([channel, go]))
            try {
              return reply(call, opened)
            } finally {
              mock.answered[channel]++
            }
          })
        }
        serve('hrs:checkSession', 'checkSession', call => {
          const outcome = startup.checks[Math.min(call, startup.checks.length) - 1]
          if (outcome === 'network') {
            throw new Error('HRS_TEMPORARY_UNAVAILABLE: network unreachable (fixture)')
          }
          return outcome === 'approved' ? approved : outcome
        })
        serve('hrs:autoLogin', 'autoLogin', (call, opened) => startup.ends?.[call - 1] ?? (startup.locked && !opened ? 'absent' : (approved = true)))
        // The window of HRS without a saved password. The person closes it.
        ipcMain.removeHandler('hrs:connectViaAdminLogin')
        ipcMain.handle('hrs:connectViaAdminLogin', () => {
          mock.windows++
          throw new Error('Login cancelled')
        })
        ipcMain.removeHandler('hrs:setCredentials')
        ipcMain.handle('hrs:setCredentials', () => true)
        if (startup.removal) {
          ipcMain.removeHandler('hrs:clearCredentials')
          ipcMain.handle('hrs:clearCredentials', () => {
            if (startup.removal === 'fails') throw new Error('ENOSPC: no space left on device, write')
            return false
          })
        }
        serve('hrs:getCredentials', 'credentials', () => ({
          username: startup.firstStart ? null : 'e2e@hrs.local',
          hasPassword: startup.savedLogin,
          passwordTemporary: false
        }))
        serve('app:getPreferences', 'preferences', () => preferences)
        serve('jira:getStatus', 'jira', () => ({
          baseUrl: 'https://jira.invalid', email: 'e2e@jira.invalid', configured: true, hasCredentials: true, projectKey: 'E2E', projectKeys: ['E2E'], projectName: 'E2E'
        }))
        Object.assign(globalThis, { trayAuthMock: mock })
      },
      { preferences, startup }
    )

    // The reload is the simulated app start: every boot request now hits the mocks above.
    await page.reload()

    const hidden = (now: boolean) => page.evaluate(now => {
      for (const [name, value] of [['hidden', now], ['visibilityState', now ? 'hidden' : 'visible']] as const) Object.defineProperty(document, name, { configurable: true, value })
      document.dispatchEvent(new Event('visibilitychange'))
    }, now)
    await verify({
      page,
      hide: () => hidden(true),
      open: async () => {
        await browserWindow.evaluate(current => current.webContents.send('app:trayOpened'))
        await hidden(false)
      },
      release: channel =>
        app.evaluate((_modules, channel) => {
          ;(globalThis as unknown as MockHost).trayAuthMock.release(channel)
        }, channel),
      mock: () =>
        app.evaluate(() => {
          const { calls, answered, byHand, windows } = (globalThis as unknown as MockHost).trayAuthMock
          return { calls, answered, byHand, windows }
        }),
      signOut: () => app.evaluate(() => (globalThis as unknown as MockHost).trayAuthMock.signOut()),
      seen: () => page.evaluate(() => (window as ProbeWindow).trayAuthSeen ?? null)
    })
  } finally {
    await app.close().catch(() => undefined)
    await fs.rm(userDataDir, { recursive: true, force: true })
  }
}

test('a slow successful session check never shows the tray login prompt', () =>
  startTray({ checks: [true], savedLogin: true, hold: ['checkSession'] }, async ({ page, release, mock, seen }) => {
    // Preferences and credentials have landed; the session check is still open.
    await expect
      .poll(async () => {
        const { calls, answered } = await mock()
        return calls.checkSession > 0 && answered.preferences > 0 && answered.credentials > 0
      })
      .toBe(true)
    // Nothing signals "the renderer painted its waiting state", so give it room to paint.
    await page.waitForTimeout(1_000)
    await release('checkSession')

    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible()
    expect(await seen()).toEqual([])
    expect((await mock()).calls.autoLogin).toBe(0)
  }))

test('auto-login after late credentials shows the DUO wait without login controls', () =>
  startTray(
    { checks: ['approved'], savedLogin: true, slow: ['credentials', 'preferences'], hold: ['autoLogin'] },
    async ({ page, release, mock, seen }) => {
      // The first check already answered "expired" before the saved login was known.
      await expect.poll(async () => (await mock()).calls.autoLogin).toBe(1)
      await expect(page.getByText(DUO_WAITING, { exact: true })).toBeVisible()
      await expect(button(page, LOGIN)).toBeHidden()
      await expect(button(page, RESET)).toBeHidden()

      // The DUO push is approved: auto-login resolves and the recheck succeeds.
      await release('autoLogin')
      await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible()
      await expect(page.getByText(DUO_WAITING, { exact: true })).toBeHidden()
      expect(await seen()).toEqual([])
      expect((await mock()).calls.autoLogin).toBe(1)
    }
  ))

test('a DUO wait that times out stops prompting and offers login and reset', () =>
  startTray({ checks: [false], savedLogin: true }, async ({ page, mock }) => {
    // First check, retry and auto-login recheck precede the DUO wait; a fourth answer
    // proves the wait is already polling, so its start time predates the jump below.
    await expect
      .poll(async () => (await mock()).answered.checkSession, { timeout: 20_000 })
      .toBeGreaterThanOrEqual(4)
    await expect(page.getByText(DUO_WAITING, { exact: true })).toBeVisible()
    expect((await mock()).calls.autoLogin).toBe(1)

    // Jump the renderer clock past the DUO wait (and the auto-login cooldown); the
    // real poll in flight then ends the wait.
    await page.evaluate(jumpMs => {
      const realNow = Date.now.bind(Date)
      Date.now = () => realNow() + jumpMs
    }, 125_000)

    await expect(button(page, LOGIN)).toBeVisible({ timeout: 15_000 })
    await expect(button(page, RESET)).toBeVisible()
    await expect(page.getByText(DUO_WAITING, { exact: true })).toBeHidden()
    await expect(page.getByText('No approval came from your phone.', { exact: true })).toBeVisible()
    expect((await mock()).calls.autoLogin).toBe(1)

    // Only a manual login prompts DUO again.
    await button(page, LOGIN).click()
    await expect.poll(async () => (await mock()).calls.autoLogin).toBe(2)
    await expect(page.getByText(DUO_WAITING, { exact: true })).toBeVisible()
  }))

// Only the wait for the phone may say that something waits on the phone.
for (const [end, says] of [
  ['closed', 'The HRS window was closed.'], ['late', 'No approval came from your phone.'], ['cut', 'HRS does not answer.']
]) {
  test(`an automatic sign-in that ended with "${end}" says so at once and waits for the button`, () =>
    startTray({ checks: ['approved'], savedLogin: true, ends: [end], shortMinute: true }, async ({ page, mock }) => {
      await expect(page.getByText(says, { exact: true })).toBeVisible()
      await expect(page.getByText(DUO_WAITING, { exact: true })).toBeHidden()
      const press = button(page, end === 'cut' ? RETRY : LOGIN)
      await expect(press).toBeVisible()
      // Two of its minutes later nothing more was sent to the phone.
      await page.waitForTimeout(1_500)
      expect((await mock()).calls.autoLogin).toBe(1)
      await expect(page.getByText(says, { exact: true })).toBeVisible()
      await press.click()
      await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible()
      expect((await mock()).calls.autoLogin).toBe(2)
    }))
}

test('a refused saved password is not sent again: the button opens the HRS window for typing', () =>
  startTray({ checks: ['approved'], savedLogin: true, ends: ['refused'], shortMinute: true }, async ({ page, mock, release }) => {
    await expect(page.getByText('HRS did not accept the saved sign-in.', { exact: true })).toBeVisible()
    await expect(page.getByText(DUO_WAITING, { exact: true })).toBeHidden()
    await expect(button(page, RESET)).toBeVisible()
    // The window that was refused stays open, and the tray listens to it.
    await expect.poll(async () => (await mock()).byHand).toBe(1)
    await button(page, LOGIN).click()
    await expect.poll(async () => (await mock()).byHand).toBe(2)
    await page.waitForTimeout(1_500)
    expect((await mock()).calls.autoLogin).toBe(1)
    await expect(page.getByText('HRS did not accept the saved sign-in.', { exact: true })).toBeVisible()
    await release('autoLogin')
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible()
    expect((await mock()).calls.autoLogin).toBe(1)
  }))

test('a sign-in page of HRS that does not answer is asked again every minute, because nothing was sent', () =>
  startTray({ checks: ['approved'], savedLogin: true, ends: ['away', 'away'], shortMinute: true }, async ({ page, mock }) => {
    await expect(page.getByText('HRS does not answer.', { exact: true })).toBeVisible()
    await expect(button(page, RETRY)).toBeVisible()
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible()
    expect((await mock()).calls.autoLogin).toBe(3)
  }))

test('while nobody is at the computer the screen speaks of no phone, and it signs in by itself when somebody is back', () =>
  startTray({ checks: ['approved'], savedLogin: true, ends: ['absent', 'absent'], shortMinute: true }, async ({ page, mock }) => {
    await expect(page.getByText(SIGN_IN, { exact: true })).toBeVisible()
    await expect(button(page, LOGIN)).toBeVisible()
    await expect(page.getByText(/phone/)).toHaveCount(0)
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible()
    expect(await mock()).toMatchObject({ byHand: 0, calls: { autoLogin: 3 } })
  }))

test('the button signs in, also on a computer that still calls itself locked', () =>
  startTray({ checks: ['approved'], savedLogin: true, locked: true }, async ({ page, mock }) => {
    await button(page, LOGIN).click()
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible()
    expect(await mock()).toMatchObject({ byHand: 0, calls: { autoLogin: 2 } })
  }))

test('while the window of HRS is open for typing the button brings it to the front', () =>
  startTray({ checks: ['approved'], savedLogin: true, ends: ['absent', 'absent'] }, async ({ page, mock, release }) => {
    await button(page, LOGIN).click()
    await expect.poll(async () => (await mock()).byHand).toBe(1)
    await expect(button(page, LOGIN)).toBeVisible()
    await release('autoLogin')
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible()
  }))

test('a sign-in that HRS ends while the window is closed sends nothing to the phone until somebody opens it', () =>
  startTray({ checks: ['approved'], savedLogin: true, shortMinute: true }, async ({ page, mock, release, signOut, hide, open }) => {
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible()
    await hide()
    await signOut()
    await button(page, 'Next month').click()
    await expect(button(page, LOGIN)).toBeVisible()
    const { checkSession } = (await mock()).calls
    // Some of its minutes later: no request, and HRS is not asked all night long either.
    await page.waitForTimeout(2_000)
    expect((await mock()).calls.autoLogin).toBe(1)
    expect((await mock()).calls.checkSession - checkSession).toBeLessThanOrEqual(1)
    // Opening the window is enough, and it is one request however often it is opened.
    await open()
    await expect(page.getByText(DUO_WAITING, { exact: true })).toBeVisible()
    await hide()
    await open()
    await page.waitForTimeout(1_000)
    expect((await mock()).calls.autoLogin).toBe(2)
    await release('autoLogin')
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible()
  }))

test('opening the window sends no second request after one that nobody approved', () =>
  startTray({ checks: ['approved'], savedLogin: true, ends: ['late'], shortMinute: true }, async ({ page, mock, hide, open }) => {
    await expect(page.getByText('No approval came from your phone.', { exact: true })).toBeVisible()
    await hide()
    await open()
    await page.waitForTimeout(1_000)
    expect((await mock()).calls.autoLogin).toBe(1)
    await expect(button(page, LOGIN)).toBeVisible()
  }))

test('without a saved password HRS is asked again every minute too, and no window opens by itself', () =>
  startTray({ checks: ['network', 'network', 'network', 'network', 'network', true], savedLogin: false, shortMinute: true }, async ({ page, mock }) => {
    await expect(page.getByText('HRS does not answer.', { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('Trying again every minute.', { exact: true })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible()
    expect(await mock()).toMatchObject({ windows: 0, byHand: 0, calls: { autoLogin: 0 } })
  }))

test('HRS that goes away after the approval ends the wait for the phone', () =>
  startTray({ checks: [false, false, 'network'], savedLogin: true }, async ({ page, mock }) => {
    await expect(page.getByText('HRS does not answer.', { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(button(page, RETRY)).toBeVisible()
    await expect(page.getByText(DUO_WAITING, { exact: true })).toBeHidden()
    expect((await mock()).calls.autoLogin).toBe(1)
  }))

test('after an approval that was given, the next ended sign-in speaks of no request on the phone', () =>
  startTray({ checks: ['approved'], savedLogin: true }, async ({ page, signOut }) => {
    await page.getByRole('tab', { name: 'Settings', exact: true }).click()
    await page.getByRole('button', { name: /^HRS/ }).click()
    await button(page, 'Remove saved sign-in').click()
    await expect(button(page, 'Remove saved sign-in')).toHaveCount(0)
    await page.getByRole('tab', { name: 'Log', exact: true }).click()
    await signOut()
    await button(page, 'Next month').click()
    await expect(button(page, LOGIN)).toBeVisible()
    await expect(page.getByText(/phone/)).toHaveCount(0)
  }))

test('after a new password was saved in place of the old one the app signs in by itself again', () =>
  startTray({ checks: ['approved'], savedLogin: true }, async ({ page, mock, signOut }) => {
    await page.getByRole('tab', { name: 'Settings', exact: true }).click()
    await page.getByRole('button', { name: /^HRS/ }).click()
    const automatic = page.getByRole('switch', { name: 'Sign in automatically' }), needs = page.getByText('Save a password first.', { exact: true })
    await expect(automatic).toBeChecked()
    await expect(needs).toHaveCount(0)
    await button(page, 'Remove saved sign-in').click()
    await expect(needs).toBeVisible()
    await expect(automatic).toBeChecked()
    await page.getByLabel('HRS user name', { exact: true }).fill('dana@example.invalid')
    await page.getByLabel('Password', { exact: true }).fill('invented')
    await button(page, 'Save').click()
    await expect(needs).toHaveCount(0)
    await page.getByRole('tab', { name: 'Log', exact: true }).click()
    const { autoLogin } = (await mock()).calls
    await signOut()
    await button(page, 'Next month').click()
    await expect(page.getByText(DUO_WAITING, { exact: true })).toBeVisible()
    expect((await mock()).calls.autoLogin).toBe(autoLogin + 1)
  }))

test('closing the HRS window of a sign-in by hand is told, and is no error of the app', () =>
  startTray({ checks: [false], savedLogin: false }, async ({ page, mock }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(String(error)))
    await button(page, LOGIN).click()
    await expect(page.getByText('The HRS window was closed.', { exact: true })).toBeVisible()
    await expect(button(page, LOGIN)).toBeVisible()
    expect((await mock()).windows).toBe(1)
    expect(errors).toEqual([])
  }))

for (const [still, windows] of [[true, 0], [false, 1]] as const) {
  test(`after an outage Try again asks HRS first: the sign-in is ${still ? 'still good and no window opens' : 'over and its window opens'}`, () =>
    startTray({ checks: ['network', 'network', 'network', still], savedLogin: false }, async ({ page, mock }) => {
      await expect(button(page, RETRY)).toBeVisible({ timeout: 20_000 })
      await button(page, RETRY).click()
      await expect(still ? page.getByRole('tab', { name: 'My month', exact: true }) : button(page, LOGIN)).toBeVisible()
      await expect.poll(async () => (await mock()).windows).toBe(windows)
    }))
}

test('an expired session without a saved password offers login and reset', () =>
  startTray({ checks: [false], savedLogin: false }, async ({ page, mock, seen }) => {
    await expect(page.getByText(SIGN_IN, { exact: true })).toBeVisible()
    await expect(button(page, LOGIN)).toBeVisible()
    await expect(button(page, RESET)).toBeVisible()
    await expect(button(page, RETRY)).toBeHidden()
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeHidden()
    // Also proves the probe sees this UI when it does render.
    expect(await seen()).toEqual(expect.arrayContaining([SIGN_IN, LOGIN, RESET]))
    expect((await mock()).calls.autoLogin).toBe(0)
  }))

test('a first start asks for the sign-in without speaking of a session or of saved names', () =>
  startTray({ checks: [false], savedLogin: false, firstStart: true }, async ({ page }) => {
    await expect(page.getByText('You are not signed in to HRS.', { exact: true })).toBeVisible()
    await expect(button(page, LOGIN)).toBeVisible()
    await expect(button(page, RESET)).toHaveCount(0)
    await expect(page.getByText(/session|expired/i)).toHaveCount(0)
  }))

test('the saved user name and password can be removed at the sign-in, and it says so', () =>
  startTray({ checks: [false], savedLogin: false }, async ({ page }) => {
    await button(page, RESET).click()
    await expect(page.getByRole('status').filter({ hasText: 'The saved user name and password were removed.' })).toBeVisible()
    await expect(button(page, LOGIN)).toBeVisible()
    await expect(button(page, RESET)).toHaveCount(0)
  }))

const KEPT = 'The saved user name and password could not be removed. The disk is full.'
const LEFT = 'The app forgot the saved sign-in, but the system keychain did not delete the password.'
test('a saved sign-in that could not be removed is not called removed, and stays there for another try', () =>
  startTray({ checks: [false], savedLogin: false, removal: 'fails' }, async ({ page }) => {
    await button(page, RESET).click()
    await expect(page.getByRole('status').filter({ hasText: KEPT })).toBeVisible()
    await expect(page.getByText(/were removed|session|phone/)).toHaveCount(0)
    await expect(button(page, LOGIN)).toBeVisible()
    await expect(button(page, RESET)).toBeVisible()
  }))

test('a saved password that could not be removed is not sent to HRS again by itself', () =>
  startTray({ checks: [false], savedLogin: true, ends: ['refused'], removal: 'fails', shortMinute: true }, async ({ page, mock }) => {
    await expect(page.getByText('HRS did not accept the saved sign-in.', { exact: true })).toBeVisible()
    await button(page, RESET).click()
    await expect(page.getByRole('status').filter({ hasText: KEPT })).toBeVisible()
    await page.waitForTimeout(2_000)
    expect((await mock()).calls.autoLogin).toBe(1)
    await expect(page.getByRole('status').filter({ hasText: KEPT })).toBeVisible()
  }))

test('a password that the system keychain did not delete is named, and the app does not use it', () =>
  startTray({ checks: [false], savedLogin: false, removal: 'left' }, async ({ page }) => {
    await button(page, RESET).click()
    await expect(page.getByRole('status').filter({ hasText: LEFT })).toBeVisible()
    await expect(button(page, LOGIN)).toBeVisible()
    await expect(button(page, RESET)).toHaveCount(0)
  }))

for (const [removal, words, stays] of [['fails', KEPT, 1], ['left', LEFT, 0]] as const) {
  test(`Settings says the same when the removal ${removal === 'fails' ? 'fails' : 'leaves the password in the keychain'}`, () =>
    startTray({ checks: ['approved'], savedLogin: true, removal }, async ({ page }) => {
      await page.getByRole('tab', { name: 'Settings', exact: true }).click()
      await page.getByRole('button', { name: /^HRS/ }).click()
      await button(page, 'Remove saved sign-in').click()
      await expect(page.getByText(words, { exact: true })).toBeVisible()
      await expect(button(page, 'Remove saved sign-in')).toHaveCount(stays)
      await expect(page.getByRole('tab', { name: 'Log', exact: true })).toBeVisible()
    }))
}

test('title, close and pin stay at their places from the start to the month, and nothing lies under them', () =>
  startTray({ checks: ['approved'], savedLogin: true, hold: ['checkSession', 'autoLogin'] }, async ({ page, release }) => {
    const places = async () => {
      const boxes = await Promise.all([page.locator('.tray-top-title strong'), button(page, 'Close'), button(page, 'Keep open')].map(item => item.boundingBox()))
      return boxes.map(box => box && [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)])
    }
    // Every letter of the message is clear of both buttons.
    const covered = () => page.evaluate(() => {
      const range = document.createRange(), keys = [...document.querySelectorAll('.tray-window-controls button')].map(key => key.getBoundingClientRect())
      range.selectNodeContents(document.querySelector('.tray-state-say') as Element)
      return [...range.getClientRects()].some(line => keys.some(key => line.right > key.left && line.left < key.right && line.bottom > key.top && line.top < key.bottom))
    })
    await expect(page.locator('.tray-loading').getByRole('status')).toHaveText(/^(?:Checking|Loading|Connecting|Starting).*…$/)
    const start = await places()
    expect(await covered()).toBe(false)
    await release('checkSession')
    await expect(page.getByText(DUO_WAITING, { exact: true })).toBeVisible()
    expect(await places()).toEqual(start)
    expect(await covered()).toBe(false)
    await release('autoLogin')
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible()
    expect(await places()).toEqual(start)
  }))

test('transient network errors recover on retry without a login prompt', () =>
  startTray({ checks: ['network', 'network', true], savedLogin: true }, async ({ page, mock, seen }) => {
    // Two failed checks, each retried after 1200ms, then a successful third.
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible({ timeout: 20_000 })
    expect(await seen()).toEqual([])
    expect((await mock()).calls.autoLogin).toBe(0)
  }))

test('a lasting outage ends on Try again, never on login controls', () =>
  startTray({ checks: ['network'], savedLogin: true }, async ({ page, mock, seen }) => {
    await expect
      .poll(async () => (await mock()).answered.checkSession, { timeout: 20_000 })
      .toBeGreaterThanOrEqual(3)
    await expect(button(page, RETRY)).toBeVisible()
    await expect(button(page, LOGIN)).toBeHidden()
    await expect(button(page, RESET)).toBeHidden()
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeHidden()
    await expect(page.getByText('HRS does not answer.', { exact: true })).toBeVisible()
    expect(await seen()).toEqual([])
    expect((await mock()).calls.autoLogin).toBe(0)
  }))

test('a sign-in that HRS ends while the app runs is renewed at once, in plain words', () =>
  startTray({ checks: ['approved'], savedLogin: true }, async ({ page, mock, release, signOut }) => {
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Open Smart Log' }).click()
    await page.getByLabel('Describe work').fill('a sentence that is not finished')
    await signOut()
    // The month before is in memory already; the next one has to be read.
    await page.getByRole('button', { name: 'Next month', exact: true }).click()
    // It cannot be read. The app asks for the approval by itself instead of showing the error of HRS.
    await expect(page.getByText(DUO_WAITING, { exact: true })).toBeVisible()
    await expect(page.getByText(/AUTH_REQUIRED|remote method/)).toHaveCount(0)
    expect((await mock()).calls.autoLogin).toBe(2)

    await release('autoLogin')
    // On the last days of a month the week of the same day in the next one has no reports.
    await page.getByRole('button', { name: 'Whole month', exact: true }).click()
    await expect(page.locator('.tray-day-button.has-reports').first()).toBeVisible()
    await expect(page.getByText(/AUTH_REQUIRED|remote method|Session expired/)).toHaveCount(0)
    await expect(page.getByLabel('Describe work')).toHaveValue('a sentence that is not finished')
  }))

test('a manual report that was being written is offered again to the same person', () =>
  startTray({ checks: ['approved'], savedLogin: true }, async ({ page, release, signOut }) => {
    const comment = page.getByRole('textbox', { name: /^Comment/ }).first()
    await page.getByRole('button', { name: 'Manual report', exact: true }).click()
    await comment.fill('Prepared the rota')
    await signOut()
    await page.getByRole('button', { name: 'Next month', exact: true }).click()
    await expect(page.getByText(DUO_WAITING, { exact: true })).toBeVisible()
    await release('autoLogin')
    await expect(page.getByText('Unsent draft recovered')).toBeVisible()
    await page.getByRole('button', { name: 'Restore draft' }).click()
    await expect(comment).toHaveValue('Prepared the rota')
  }))

test('a change that HRS refused with an ended sign-in is told on Log, not lost without a word', () =>
  startTray({ checks: ['approved'], savedLogin: true }, async ({ page, release, signOut }) => {
    await page.locator('.tray-day-button.has-reports:not(.is-outside)').first().click({ button: 'right' })
    const day = page.getByRole('dialog')
    await day.getByRole('button', { name: /^Edit/ }).first().click()
    await day.locator('textarea').first().fill('A longer note')
    await signOut()
    await day.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText(DUO_WAITING, { exact: true })).toBeVisible()
    await release('autoLogin')
    await expect(page.getByText(/HRS ended the sign-in, so the change of .* was not saved/)).toBeVisible()
    await expect(page.getByText(/AUTH_REQUIRED|remote method|Session expired/)).toHaveCount(0)
  }))

test('somebody else who signs in to HRS does not see the Supabase account of the person before', () =>
  startTray({ checks: ['approved'], savedLogin: true, thenSomebodyElse: true }, async ({ page, release, signOut }) => {
    const team = page.getByRole('button', { name: /^Team data/ })
    const access = async () => {
      await page.getByRole('tab', { name: 'Settings', exact: true }).click()
      await team.click()
    }
    await access()
    await expect(page.getByText(/employee number 7$/i)).toBeVisible()
    await page.getByRole('tab', { name: 'Log', exact: true }).click()
    await signOut()
    await page.getByRole('button', { name: 'Next month', exact: true }).click()
    await expect(page.getByText(DUO_WAITING, { exact: true })).toBeVisible()
    await release('autoLogin')
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible()
    await access()
    await expect(team).toContainText('Belongs to somebody else')
    await expect(page.getByLabel('Supabase e-mail', { exact: true })).toBeVisible()
    await expect(page.getByText(/employee number/i)).toHaveCount(0)
  }))

// macOS asks for the Keychain password after an update, and nobody may be at the computer for a while.
test('Jira that can answer only after the Keychain password was typed is connected without a restart', () =>
  startTray({ checks: [true], savedLogin: true, hold: ['jira'] }, async ({ page, release }) => {
    await expect(page.getByRole('tab', { name: 'Log', exact: true })).toBeVisible({ timeout: 30_000 })
    await expect(button(page, 'Previous month')).toBeVisible({ timeout: 30_000 })
    await page.getByRole('tab', { name: 'Settings', exact: true }).click()
    const jira = page.getByRole('button', { name: /^Jira/ })
    await expect(jira).toContainText('Checking…')
    await jira.click()
    await expect(page.getByRole('alert').getByText('Jira has not answered yet.')).toBeVisible()
    await release('jira')
    await expect(page.getByRole('button', { name: 'Disconnect: Jira', exact: true })).toBeVisible()
    await expect(jira).not.toContainText('Checking…')
    await expect(page.getByText('Jira has not answered yet.')).toHaveCount(0)
  }))
