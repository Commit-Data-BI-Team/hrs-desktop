import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

// The calendar is read by a hidden Chrome with a profile folder of its own. When a sync ended hard, that Chrome can still
// run and hold the folder, and then no other sync can start.
const run = promisify(execFile)
const limits = { windowsHide: true, timeout: 15_000, maxBuffer: 32 * 1024 * 1024 }
const WINDOWS_LIST = '[Console]::OutputEncoding = [Text.Encoding]::UTF8; ' +
  "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe' OR Name='chromedriver.exe'\" | " +
  "ForEach-Object { '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, $_.CommandLine }"

/** Chrome with exactly this profile folder in its own command line, and the ChromeDriver that started it. */
export function browsersOf(profile: string, list: string, windows = process.platform === 'win32') {
  const programs = list.split(/\r?\n/).flatMap(line => {
    const [, id, parent, command] = /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line) ?? []
    return command ? [{ id: Number(id), parent: Number(parent), command }] : []
  })
  const folder = profile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const own = new RegExp(`--user-data-dir="?${folder}(?:["\\s]|$)`, windows ? 'i' : '')
  const chrome = programs.filter(program => own.test(program.command))
  const parents = new Set(chrome.map(program => program.parent))
  return [...programs.filter(program => parents.has(program.id) && /chromedriver/i.test(program.command)), ...chrome].map(program => program.id)
}

const find = async (profile: string) => browsersOf(profile, (process.platform === 'win32'
  ? await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_LIST], limits)
  : await run('ps', ['-axww', '-o', 'pid=,ppid=,command='], limits)).stdout)

const send = (id: number, signal: NodeJS.Signals | 0) => {
  try { return process.kill(id, signal) } catch { return false }
}

const SHARED = 'meetings-chrome-profile'
const OURS = new RegExp(`^${SHARED}(-[0-9a-f]{16})?$`)

/** The browser stays signed in, so every Microsoft user has a folder of their own. */
export const calendarProfile = (folder: string, username: string) => path.join(folder,
  `${SHARED}-${createHash('sha256').update(username.trim().toLowerCase()).digest('hex').slice(0, 16)}`)

// One at a time: a sync must not start in a folder that is being removed.
let turn: Promise<unknown> = Promise.resolve()
const inTurn = (job: () => Promise<void>) => {
  const next = turn.then(job)
  turn = next.catch(() => {})
  return next
}

/** Removes the browser folders of everybody but this user. What Windows still holds is removed before the next sync. */
async function removeOthers(folder: string, own: string | null) {
  for (const name of await fs.readdir(folder)) {
    const profile = path.join(folder, name)
    if (!OURS.test(name) || profile === own) continue
    await endLeftoverBrowser(profile).catch(() => {})
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  }
}

/** `username`: who is saved now, '' for nobody. */
export const forgetOtherCalendars = (folder: string, username: string) =>
  inTurn(() => removeOthers(folder, username ? calendarProfile(folder, username) : null))

/** Makes the folder of this user ready for a sync. */
export const openCalendarProfile = (folder: string, username: string) => inTurn(async () => {
  const own = calendarProfile(folder, username), shared = path.join(folder, SHARED)
  await endLeftoverBrowser(own).catch(() => {})
  if (!await fs.stat(own).catch(() => null)) {
    // Older versions had one folder for everybody. The calendar script finds out whether it belongs to this user.
    await endLeftoverBrowser(shared).catch(() => {})
    await fs.rename(shared, own).catch(() => {})
  }
  await removeOthers(folder, own)
})

/** Ends the Chrome that a sync left behind. The Chrome of the user has another folder and is never touched. */
export async function endLeftoverBrowser(profile: string) {
  // Chrome keeps this file as long as it uses the folder.
  const lock = path.join(profile, process.platform === 'win32' ? 'lockfile' : 'SingletonLock')
  if (!await fs.lstat(lock).catch(() => null)) return
  let left = await find(profile)
  for (const signal of ['SIGTERM', 'SIGKILL'] as const) {
    left.forEach(id => send(id, signal))
    for (let wait = 0; wait < 15 && left.length; wait++) {
      await new Promise(done => setTimeout(done, 200))
      left = left.filter(id => send(id, 0))
    }
  }
  // Nobody uses the folder now. The lock of a program that is gone stops Chrome when the computer was renamed since then.
  if (!left.length) await fs.rm(lock, { force: true })
}
