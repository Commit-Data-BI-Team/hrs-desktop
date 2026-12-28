import { app, ipcMain } from 'electron'
import { spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import {
  validateCalendarPassword,
  validateEnum,
  validateExactObject,
  validateOptionalString
} from '../utils/validation'
import { resolvePythonRunner } from './pythonRuntime'

import { calendarProfile, endLeftoverBrowser, forgetOtherCalendars, openCalendarProfile } from '../app/calendarBrowser'
import { validateMeetingsResultPayload, type MeetingsResult } from '../app/meetingContract'
import { calendarPassword } from '../app/preferences'

type MeetingsOptions = {
  browser: 'safari' | 'chrome'
  headless?: boolean
  month?: string | null
  username?: string | null
  password?: string | null
}

const REQUIRED_PACKAGES = [
  'selenium==4.26.1',
  'requests==2.32.5',
  'pytz==2026.2',
  'urllib3==1.26.20'
]
const DUO_ACTION_REQUIRED_SIGNAL = '__HRS_DUO_ACTION_REQUIRED__'
const MAX_MEETINGS_JSON_BYTES = 25 * 1024 * 1024
const DUO_CHOICE_MS = 120_000
// The script closes its browser in this time, usually in one second.
const STOP_MS = 8_000

type ActiveMeetingsRun = {
  child: ChildProcessWithoutNullStreams
  awaitingDuoAction: boolean
  cancel: (reason: string) => void
  timer?: NodeJS.Timeout
}

const activeMeetingsRuns = new Map<number, ActiveMeetingsRun>()
let starting: { cancelled: boolean } | null = null

function redactSensitiveText(input: string): string {
  let value = input
  value = value.replace(
    /("?(?:authorization|cookie|set-cookie|x-api-key|api[_-]?key|token|password|passwd|secret|customauth|sessionid|csrftoken)"?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;}\]]+)/gi,
    '$1[REDACTED]'
  )
  value = value.replace(/\b(Bearer)\s+[A-Za-z0-9\-._~+/]+=*/gi, '$1 [REDACTED]')
  value = value.replace(
    /([?&](?:token|password|passwd|auth|authorization|cookie|session|apikey|api_key|customauth)=)[^&\s]+/gi,
    '$1[REDACTED]'
  )
  return value
}

function sanitizeProgressLine(line: string): string {
  return redactSensitiveText(line).replace(/\s+/g, ' ').trim().slice(0, 500)
}

function shouldIgnoreProgressLine(line: string) {
  const value = line.trim()
  if (!value) return true
  if (value === DUO_ACTION_REQUIRED_SIGNAL) return true
  if (value === 'Stacktrace:') return true
  if (/Created TensorFlow Lite XNNPACK delegate for CPU/i.test(value)) return true
  if (/google_apis[\\/]+gcm[\\/]+engine[\\/]+registration_request\.cc/i.test(value)) return true
  if (/Registration response error message:\s*DEPRECATED_ENDPOINT/i.test(value)) return true
  if (/cpu_probe_win\.cc/i.test(value)) return true
  if (/PdhAddEnglishCounter/i.test(value)) return true
  if (/\\Processor\(_Total\)\\% Processor Time/i.test(value)) return true
  if (/DevTools listening on/i.test(value)) return true
  if (/^\d+\s+chromedriver\b/i.test(value)) return true
  if (value.includes('cxxbridge1$str$ptr')) return true
  if (value.includes('libsystem_pthread.dylib')) return true
  if (value.includes('thread_start +')) return true
  if (value.includes('_pthread_start +')) return true
  return false
}

function sanitizeScriptError(stderr: string) {
  const lines = stderr
    .split(/\r?\n/)
    .map(sanitizeProgressLine)
    .filter(line => line && !shouldIgnoreProgressLine(line))
  const explicitError = [...lines]
    .reverse()
    .find(line => /^(?:RuntimeError|ValueError|PermissionError|TimeoutError|OSError):/i.test(line))
  if (explicitError) {
    const message = explicitError.replace(/^[A-Za-z]+Error:\s*/i, '').trim()
    if (message.toLowerCase().includes('failed to obtain graph access token')) {
      return (
        'Microsoft calendar authentication could not be completed in the background. Verify the ' +
        'Microsoft credentials, then try again and approve the DUO choice shown in HRS Desktop.'
      )
    }
    return message.slice(0, 1200)
  }
  return lines.slice(-4).join(' ').trim().slice(0, 1200)
}

/** A running sync ends, and its browser with it. */
export async function endMeetingSync() {
  if (starting) starting.cancelled = true
  await Promise.all([...activeMeetingsRuns.values()].map(({ child, cancel }) => new Promise<unknown>(done => {
    if (child.exitCode !== null || child.signalCode !== null) return done(null)
    child.once('exit', done)
    cancel('Meeting sync cancelled.')
  })))
}

/** Another Microsoft user was saved, or nobody. A running sync ends, and the sign-in of the last user leaves this computer. */
export async function calendarUserChanged(username: string) {
  await endMeetingSync()
  await forgetOtherCalendars(app.getPath('userData'), username).catch(() => {})
}

export function registerMeetingsIpc() {
  ipcMain.handle('meetings:cancel', event => {
    if (starting) starting.cancelled = true
    const run = activeMeetingsRuns.get(event.sender.id)
    if (!run) return Boolean(starting)
    run.cancel('Meeting sync cancelled.')
    return true
  })
  ipcMain.handle('meetings:duo-action', async (event, payload: unknown) => {
    const safe = validateExactObject<{ action?: unknown; passcode?: unknown }>(
      payload ?? {},
      ['action', 'passcode'],
      'DUO verification choice'
    )
    const selected = validateEnum(safe.action, ['push', 'call', 'passcode'] as const)
    const passcode =
      validateOptionalString(safe.passcode, { min: 0, max: 10, allowNull: true }) ?? null
    if (selected === 'passcode' && (!passcode || !/^\d{4,10}$/.test(passcode))) {
      throw new Error('Enter a valid numeric DUO passcode.')
    }
    const activeRun = activeMeetingsRuns.get(event.sender.id)
    if (!activeRun || !activeRun.awaitingDuoAction) {
      throw new Error('There is no pending DUO verification choice for this meeting sync.')
    }
    if (!activeRun.child.stdin.writable || activeRun.child.stdin.destroyed) {
      throw new Error('The meeting sync is no longer accepting a DUO verification choice.')
    }
    activeRun.child.stdin.write(
      `${JSON.stringify({ action: selected, ...(passcode ? { passcode } : {}) })}\n`
    )
    clearTimeout(activeRun.timer)
    activeRun.awaitingDuoAction = false
    return true
  })

  ipcMain.handle('meetings:run', async (event, options: MeetingsOptions) => {
    const sender = event.sender
    const senderId = sender.id
    if (starting || activeMeetingsRuns.size) {
      throw new Error('A meeting sync is already running in this window.')
    }
    const safe = validateExactObject<{
      browser?: unknown
      headless?: unknown
      month?: unknown
      username?: unknown
      password?: unknown
    }>(options ?? {}, ['browser', 'headless', 'month', 'username', 'password'], 'meetings options')
    const browser = validateEnum(safe.browser, ['safari', 'chrome'] as const)
    const headless = true
    const month =
      validateOptionalString(safe.month, { min: 7, max: 7, allowNull: true }) ?? null
    if (month && !/^\d{4}-\d{2}$/.test(month)) {
      throw new Error('Invalid month format (expected YYYY-MM)')
    }
    const username = validateOptionalString(safe.username, {
      min: 0,
      max: 200,
      allowNull: true
    })
    const user = username || process.env.MS_USERNAME || ''
    const profile = calendarProfile(app.getPath('userData'), user)
    const start = starting = { cancelled: false }
    let password: string | null
    try {
      password = safe.password == null ? await calendarPassword(username) : validateCalendarPassword(safe.password)
      await openCalendarProfile(app.getPath('userData'), user).catch(() => {})
    } finally {
      starting = null
    }
    if (start.cancelled) throw Error('Meeting sync cancelled.')
    if (sender.isDestroyed()) throw Error('Meeting sync is no longer available.')

    const pythonRunner = resolvePythonRunner('meetings_fetch.py', REQUIRED_PACKAGES)
    const args = [...pythonRunner.args, '--browser', browser]
    if (headless) {
      args.push('--headless')
    }
    if (month) {
      args.push('--month', month)
    }
    const env = {
      ...(pythonRunner.env ?? process.env),
      PYTHONDONTWRITEBYTECODE: '1',
      AGENDA_BROWSER: process.env.AGENDA_BROWSER || browser,
      AGENDA_HEADLESS: process.env.AGENDA_HEADLESS || (headless ? '1' : '0'),
      MS_USERNAME: user,
      MS_PASSWORD: password || (!username && process.env.MS_PASSWORD) || '',
      MEETINGS_CHROME_PROFILE: profile,
      MEETINGS_STOP_WITH_APP: '1'
    }
    return new Promise<MeetingsResult>((resolve, reject) => {
      const child = spawn(pythonRunner.bin, args, { env, windowsHide: true })
      child.stdout.setEncoding('utf8')
      child.stderr.setEncoding('utf8')
      let cancelled = false
      let fallback: NodeJS.Timeout | undefined
      const stop = (reason: string) => {
        if (cancelled) return
        cancelled = true
        clearTimeout(run.timer)
        run.awaitingDuoAction = false
        // The end of its input asks the script to close its browser and to end. On Windows a signal would end it at once
        // and leave the browser behind; elsewhere it also interrupts a step that waits for a page.
        child.stdin.end()
        if (process.platform !== 'win32') child.kill()
        fallback = setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
          void endLeftoverBrowser(profile).catch(() => {})
        }, STOP_MS)
        reject(Error(reason))
      }
      const run: ActiveMeetingsRun = { child, awaitingDuoAction: false, cancel: stop }
      activeMeetingsRuns.set(senderId, run)
      const onClosed = () => stop('Meeting sync cancelled because the window closed or reloaded.')
      const onNavigation = (_event: unknown, _url: string, sameDocument: boolean, mainFrame: boolean) => {
        if (mainFrame && !sameDocument) onClosed()
      }
      sender.once('destroyed', onClosed)
      sender.once('render-process-gone', onClosed)
      sender.on('did-start-navigation', onNavigation)
      child.stdin.on('error', () => stop('The meeting sync is no longer accepting input.'))
      const timeout = setTimeout(() => stop('Meeting sync timed out. Start a new sync.'), 15 * 60_000)
      const cleanup = () => {
        clearTimeout(timeout)
        clearTimeout(fallback)
        clearTimeout(run.timer)
        if (activeMeetingsRuns.get(senderId) === run) activeMeetingsRuns.delete(senderId)
        sender.removeListener('destroyed', onClosed)
        sender.removeListener('render-process-gone', onClosed)
        sender.removeListener('did-start-navigation', onNavigation)
      }
      let stdout = ''
      let stderr = ''
      let stderrBuffer = ''
      let receivedBytes = 0
      let oversized = false
      child.stdout.on('data', data => {
        if (oversized) return
        receivedBytes += Buffer.byteLength(data, 'utf8')
        if (receivedBytes > MAX_MEETINGS_JSON_BYTES) {
          oversized = true
          stdout = ''
          child.kill()
          return
        }
        stdout += data
      })
      child.stderr.on('data', data => {
        if (cancelled || sender.isDestroyed()) return
        const text = data.toString()
        stderr = (stderr + text).slice(-64 * 1024)
        stderrBuffer += text
        const lines = stderrBuffer.split(/\r?\n/)
        stderrBuffer = (lines.pop() ?? '').slice(-4096)
        for (const line of lines) {
          const trimmed = sanitizeProgressLine(line)
          if (trimmed === DUO_ACTION_REQUIRED_SIGNAL) {
            const activeRun = activeMeetingsRuns.get(senderId)
            if (activeRun?.child === child) {
              activeRun.awaitingDuoAction = true
              clearTimeout(activeRun.timer)
              activeRun.timer = setTimeout(() => stop('DUO verification timed out. Start a new sync.'), DUO_CHOICE_MS)
              event.sender.send('meetings:duo-action-required')
              event.sender.send('meetings:progress', 'Choose a DUO verification method.')
            }
            continue
          }
          if (trimmed && !shouldIgnoreProgressLine(trimmed)) {
            event.sender.send('meetings:progress', trimmed)
          }
        }
      })
      child.on('error', err => {
        cleanup()
        reject(err)
      })
      child.on('close', code => {
        cleanup()
        if (cancelled || sender.isDestroyed()) return
        if (oversized) { reject(new Error('Meetings response exceeds the supported 25 MB limit.')); return }
        const remaining = sanitizeProgressLine(stderrBuffer)
        if (remaining && !shouldIgnoreProgressLine(remaining)) {
          event.sender.send('meetings:progress', remaining)
        }
        if (code !== 0) {
          const safeError = sanitizeScriptError(stderr)
          reject(new Error(safeError || `Meetings script failed (${code})`))
          return
        }
        try {
          if (Buffer.byteLength(stdout, 'utf8') > MAX_MEETINGS_JSON_BYTES) {
            throw new Error('Meetings response is larger than the supported 25 MB limit')
          }
          const parsed = JSON.parse(stdout)
          resolve(validateMeetingsResultPayload(parsed))
        } catch (err) {
          reject(new Error(`Invalid meetings JSON: ${sanitizeProgressLine((err as Error).message)}`))
        }
      })
    })
  })
}
