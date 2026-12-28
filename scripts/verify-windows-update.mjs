// The update as it happens on the computer of a colleague: installs the public version, lets it save settings and sign-ins, closes
// it, runs the installer of this build the way the app does it, opens the new version and looks for all of it.
// Only on a Windows computer of GitHub, which is thrown away afterwards. Every name and password is invented, and the app has no network there.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { _electron as electron } from 'playwright'

assert.equal(process.platform, 'win32', 'Run the update check on Windows.')
assert.equal(process.env.GITHUB_ACTIONS, 'true')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const fetched = async name => {
  const answer = await fetch('https://github.com/Commit-Data-BI-Team/hrs-desktop/releases/latest/download/' + name)
  assert.ok(answer.ok, `${name}: ${answer.status}`)
  return Buffer.from(await answer.arrayBuffer())
}
const feed = String(await fetched('latest.yml')), read = name => new RegExp(`^${name}: (.+)$`, 'm').exec(feed)[1].trim()
const before = read('version')
if (before === version) {
  console.log(`The public version is ${version} already, so there is nothing to update.`)
  process.exit(0)
}
const setup = await fetched(read('path'))
assert.equal(createHash('sha512').update(setup).digest('base64'), read('sha512'), 'The public installer is not the one of its feed')
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hrs-update-')), oldSetup = path.join(folder, 'old.exe')
fs.writeFileSync(oldSetup, setup)

const windows = script => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference='Stop'; " + script], { encoding: 'utf8', windowsHide: true, timeout: 60_000 }).trim()
/** Every installation that Windows knows, with its version and its folder. */
const installed = () => JSON.parse(windows(`
  $all = @(Get-ChildItem 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall' -ErrorAction SilentlyContinue | ForEach-Object { Get-ItemProperty $_.PSPath } |
    Where-Object { $_.DisplayName -like 'HRS Desktop*' } | ForEach-Object {
      if ($_.UninstallString -notmatch '^"([^"]+)"') { throw 'No uninstaller' }
      [pscustomobject]@{ version = $_.DisplayVersion; folder = (Split-Path -Parent $Matches[1]) } })
  ConvertTo-Json -InputObject $all -Compress`))
const running = () => windows("@(Get-Process -Name 'HRS Desktop' -ErrorAction SilentlyContinue).Count") !== '0'
const install = (file, ...how) => execFileSync(file, how, { stdio: 'inherit', windowsHide: true, timeout: 180_000 })

/** Opens the installed app with its usual folder of settings, does the work in its window and closes it. */
async function open(work) {
  const [{ version: opened, folder }] = installed()
  const app = await electron.launch({ executablePath: path.join(folder, 'HRS Desktop.exe'), timeout: 60_000 }), errors = []
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(60_000)
    page.on('pageerror', error => errors.push(String(error)))
    await page.waitForLoadState('domcontentloaded')
    await page.waitForFunction(() => window.hrs && document.getElementById('root')?.innerText.trim())
    await work(page, app)
    if (opened === version) assert.deepEqual(errors, [])
  } finally {
    await app.close()
    for (let i = 0; i < 40 && running(); i++) await wait(250)
  }
  assert.equal(running(), false, 'The app is still running after it was closed')
}

assert.deepEqual(installed(), [], 'Requires a clean hosted runner')
install(oldSetup, '/S', '/currentuser')
const [first] = installed()
assert.equal(first.version, before)

// The app reaches nobody, so an invented password is never sent anywhere.
const program = path.join(first.folder, 'HRS Desktop.exe')
execFileSync('netsh', ['advfirewall', 'set', 'allprofiles', 'state', 'on'])
execFileSync('netsh', ['advfirewall', 'firewall', 'add', 'rule', 'name=HRS update check', 'dir=out', 'action=block', 'program=' + program, 'enable=yes'])
const offline = async app => assert.equal(await app.evaluate(() => fetch('https://github.com', { signal: AbortSignal.timeout(8000) }).then(() => 'reached', () => 'not reached')), 'not reached', 'The app must not have a network here')

const settings = {
  favoriteProjects: ['Orchid Clinic'], hiddenProjects: ['Old project'], jiraCustomerAliases: { 'Orchid Ltd': 'Orchid Clinic' }, meetingsUsername: 'dana@example.invalid'
}
await open(async (page, app) => {
  await offline(app)
  assert.equal(await page.evaluate(() => window.hrs.getAppVersion()), before)
  await page.evaluate(async settings => {
    await window.hrs.setPreferences({ ...settings, meetingsPassword: 'invented-password' })
    await window.hrs.setCredentials('dana', 'invented-password')
    await window.hrs.setJiraCredentials('dana@example.invalid', 'invented-token')
    localStorage.setItem('hrs-theme-mode', 'oled')
  }, settings)
  // The browser part writes the look to the disk up to five seconds later.
  await wait(7000)
})

install(path.resolve('dist', `HRS Desktop Setup ${version}.exe`), '--updated', '/S')
assert.deepEqual(installed(), [{ version, folder: first.folder }], 'The update must replace the installed version in its place')

for (const start of ['the first start', 'the second start']) await open(async (page, app) => {
  await offline(app)
  const kept = await page.evaluate(async () => {
    const { favoriteProjects, hiddenProjects, jiraCustomerAliases, meetingsUsername, meetingsHasPassword } = await window.hrs.getPreferences()
    const hrs = await window.hrs.getCredentials(), jira = await window.hrs.getJiraStatus({ ask: false })
    return {
      version: await window.hrs.getAppVersion(), settings: { favoriteProjects, hiddenProjects, jiraCustomerAliases, meetingsUsername },
      calendar: meetingsHasPassword, hrs: [hrs.username, hrs.hasPassword], jira: [jira.email, jira.hasCredentials], look: localStorage.getItem('hrs-theme-mode')
    }
  })
  assert.deepEqual(kept, { version, settings, calendar: true, hrs: ['dana', true], jira: ['dana@example.invalid', true], look: 'oled' }, start)
  // Nobody is signed in to HRS, so the window offers it, or says that HRS did not answer.
  await page.waitForFunction(() => /Sign in|Try again/.test(document.getElementById('root').innerText)).catch(() => assert.fail(`${start}: no sign-in is offered`))
    .finally(async () => console.log(`${start}: ${(await page.locator('#root').innerText()).replace(/\s+/g, ' ').slice(0, 300)}`))
})
console.log(`PASS: ${before} was updated to ${version} in its place, it opens twice, and the settings and the saved HRS, Jira and calendar sign-ins are still there.`)
