import { test, expect } from '@playwright/test'
import { page, updates } from './main-process'

// When GitHub did not tell its versions, the app said "Update available" and led to the public release, which was older than the app.
const SITE = 'https://github.com/Commit-Data-BI-Team/hrs-desktop/releases'
/** A public release of the Mac. `feed`: with the file that the updater of the app reads. */
const release = (version: string, { feed = false } = {}) => () => {
  const file = (name: string) => ({ name, size: 1, state: 'uploaded', browser_download_url: `${SITE}/download/v${version}/${name}` })
  return Response.json({
    draft: false, prerelease: false, tag_name: 'v' + version, html_url: `${SITE}/tag/v${version}`, published_at: '2026-12-22T10:00:00Z', body: '- News of ' + version,
    assets: [file(`HRS-Desktop-${version}-arm64.dmg`), ...(feed ? [file('latest-mac.yml')] : [])]
  })
}
const limited = () => new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } })
const noFeed = () => { throw Error('Cannot find latest-mac.yml in the latest release artifacts: HttpError: 404') }
const noNetwork = () => { throw Error('net::ERR_INTERNET_DISCONNECTED') }
const offered = { state: 'available', version: '1.0.32', changelog: ['News of 1.0.32'], manualInstallRequired: true, manualInstallUrl: `${SITE}/download/v1.0.32/HRS-Desktop-1.0.32-arm64.dmg` }

test('Mac: a list of versions that cannot be read offers nothing, and what was found stays', async () => {
  const world = { platform: 'darwin' as const, installed: '1.0.30', github: release('1.0.22'), feed: noFeed }
  const app = await updates(world)
  // The public release is older. It is no version that can be had.
  expect(app.now()).toMatchObject({ state: 'idle', message: 'This build is newer than the latest published release (v1.0.22).' })
  expect(app.now().version).toBeUndefined()

  for (const refuses of [limited, () => page(502), noNetwork]) {
    world.github = refuses
    const known = app.now()
    await app.open(61)
    expect(app.now()).toEqual(known)
    await app.later()
    expect(app.now()).toEqual(known)
  }
  expect(app.states.filter(state => state.manualInstallRequired || state.version)).toEqual([])
  // Somebody who pressed "Check now" is told, but not that there is an update.
  await app.press()
  expect(app.now()).toEqual({ state: 'error', message: 'net::ERR_INTERNET_DISCONNECTED', currentVersion: '1.0.30' })

  world.github = release('1.0.32')
  await app.later()
  expect(app.now()).toMatchObject(offered)
  // It stays on the screen while GitHub is asked, and when GitHub does not answer.
  world.github = limited
  app.states.length = 0
  await app.later()
  await app.press()
  expect(app.states.map(state => state.state)).toEqual(['checking', 'available', 'checking', 'available'])
  for (const state of app.states) expect(state).toMatchObject({ ...offered, state: state.state })
  // The same release as the installed one ends it.
  world.github = release('1.0.30')
  await app.later()
  expect(app.now()).toMatchObject({ state: 'idle', message: 'You have the latest release.' })
  expect(app.now().version).toBeUndefined()
})

test('Mac: installing by hand is said only of a newer version that was found', async () => {
  const world = { platform: 'darwin' as const, installed: '1.0.30', github: release('1.0.32', { feed: true }), feed: (): string => '1.0.32' }
  const app = await updates(world)
  expect(app.now()).toMatchObject({ state: 'available', version: '1.0.32', changelog: ['News of 1.0.32'] })
  expect(app.now().manualInstallRequired).toBeFalsy()

  // GitHub names the version, but its file for the updater is gone.
  world.feed = noFeed
  await app.later()
  expect(app.now()).toMatchObject(offered)

  const same = await updates({ ...world, installed: '1.0.32' })
  expect(same.now()).toMatchObject({ state: 'idle' })
  expect(same.asked.feed).toBe(0)
  const unsure = await updates({ ...world, feed: noNetwork })
  expect(unsure.now()).toMatchObject({ state: 'idle', message: 'Ready to check for updates.' })
  expect(unsure.now().version).toBeUndefined()
})

test('opening the window asks at most once an hour, "Check now" always', async () => {
  const world = { platform: 'darwin' as const, installed: '1.0.30', github: release('1.0.30'), feed: noFeed }
  const app = await updates(world)
  expect(app.asked.github).toBe(1)
  for (let i = 0; i < 5; i++) await app.open(10)
  expect(app.asked.github).toBe(1)
  await app.press()
  expect(app.asked.github).toBe(2)
  await app.open(59)
  expect(app.asked.github).toBe(2)
  world.github = release('1.0.32')
  await app.open(2)
  expect(app.asked.github).toBe(3)
  expect(app.now()).toMatchObject(offered)
})

test('Windows: a check that fails keeps the version that waits, and only a press is told about it', async () => {
  const world = { platform: 'win32' as const, installed: '1.0.30', feed: noNetwork as () => string }
  const app = await updates(world)
  expect(app.now()).toMatchObject({ state: 'idle', message: 'Ready to check for updates.' })
  await app.press()
  expect(app.now()).toEqual({ state: 'error', message: 'net::ERR_INTERNET_DISCONNECTED', currentVersion: '1.0.30' })
  world.feed = () => '1.0.32'
  await app.later()
  expect(app.now()).toMatchObject({ state: 'available', version: '1.0.32', changelog: ['News of 1.0.32'] })
  world.feed = noNetwork
  app.states.length = 0
  await app.later()
  expect(new Set(app.states.map(state => `${state.state} ${state.version} ${state.changelog}`))).toEqual(new Set(['checking 1.0.32 News of 1.0.32', 'available 1.0.32 News of 1.0.32']))
  expect(app.now().state).toBe('available')
  expect(app.asked.github).toBe(0)
})
