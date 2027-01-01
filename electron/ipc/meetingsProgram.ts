import { app, type WebContents } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { calendarProfile, endLeftoverBrowser, openCalendarProfile } from '../app/calendarBrowser'
import { resolvePythonRunner } from './pythonRuntime'

export { canShowWindow } from './pythonRuntime'

// scripts/meetings_fetch.py signs in to Microsoft with a hidden browser: for the calendar (meetings.ts), and for a token that
// can read more (../microsoft/token.ts). That browser has one folder per user, and only one browser can hold it. So the
// program runs once at a time in the whole app, whoever asks for it.
const REQUIRED_PACKAGES = [
  'selenium==4.26.1',
  'requests==2.32.5',
  'pytz==2026.2',
  'urllib3==1.26.20'
]
const DUO_ACTION_REQUIRED_SIGNAL = '__HRS_DUO_ACTION_REQUIRED__'
const MAX_OUTPUT_BYTES = 25 * 1024 * 1024
const DUO_CHOICE_MS = 120_000
// The script closes its browser in this time, usually in one second.
const STOP_MS = 8_000
// A run with a question of DUO in it ends within this time.
const PATIENCE_MS = 5 * 60_000
export const CANCELLED = 'Meeting sync cancelled.'

type Run = {
  /** The page that started it. Only this page can cancel it or answer for it. */
  owner: number
  child: ChildProcessWithoutNullStreams | null
  awaitingDuoAction: boolean
  timer?: NodeJS.Timeout
  stop: (reason: string) => void
  /** The program has ended, and its browser with it. */
  over: Promise<void>
}
let current: Run | null = null

/** `problem`: what the program said about its failure. */
export type Outcome = { code: number | null; stdout: string; problem: string }

/** The end of the run that is going on, null when there is none. */
export const programOver = () => current?.over ?? null

/** Waits for the end of the run that is going on, or for the signal. False: it did not end in a long time. */
export async function waitForProgram(signal: AbortSignal) {
  const patience = AbortSignal.timeout(PATIENCE_MS), enough = AbortSignal.any([signal, patience])
  await Promise.race([current?.over, new Promise(done => enough.addEventListener('abort', done, { once: true }))])
  return !patience.aborted
}

/** Ends the run of this page. False: it has none. */
export function stopProgram(owner: number) {
  if (current?.owner !== owner) return false
  current.stop(CANCELLED)
  return true
}

/** A running sync or sign-in ends, and its browser with it. */
export async function endMeetingSync() {
  const run = current
  if (!run) return
  run.stop(CANCELLED)
  const { child } = run
  if (child && child.exitCode === null && child.signalCode === null) {
    await Promise.race([run.over, new Promise(done => child.once('exit', done))])
  }
}

/** What the person chose at the question of DUO. */
export function answerDuo(owner: number, choice: { action: string; passcode?: string }) {
  if (current?.owner !== owner || !current.child || !current.awaitingDuoAction) {
    throw new Error('There is no pending DUO verification choice for this meeting sync.')
  }
  if (!current.child.stdin.writable || current.child.stdin.destroyed) {
    throw new Error('The meeting sync is no longer accepting a DUO verification choice.')
  }
  current.child.stdin.write(`${JSON.stringify(choice)}\n`)
  clearTimeout(current.timer)
  current.awaitingDuoAction = false
}

/** Hears when the page closes or reloads, until the function that comes back is called. */
export function whenPageLeaves(sender: WebContents, leave: () => void) {
  const onNavigation = (_event: unknown, _url: string, sameDocument: boolean, mainFrame: boolean) => {
    if (mainFrame && !sameDocument) leave()
  }
  sender.once('destroyed', leave)
  sender.once('render-process-gone', leave)
  sender.on('did-start-navigation', onNavigation)
  return () => {
    sender.removeListener('destroyed', leave)
    sender.removeListener('render-process-gone', leave)
    sender.removeListener('did-start-navigation', onNavigation)
  }
}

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

export function sanitizeProgressLine(line: string): string {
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

/** Runs the program for this user and waits for its end. It fails when the run is stopped: by the person, by `signal`, by the end
 *  of the page, or because it takes too long. `progress` hears the lines that the page gets. `quiet`: nobody pressed for it, so the
 *  page gets no line and no question, and a question of DUO ends the run. */
export async function runMeetingsProgram({ sender, user, password, args, env, signal, progress, quiet = false }: {
  sender: WebContents
  user: string
  password: () => Promise<string>
  args: string[]
  env?: NodeJS.ProcessEnv
  signal?: AbortSignal
  progress?: (line: string) => void
  quiet?: boolean
}): Promise<Outcome> {
  if (current) throw new Error('A meeting sync is already running in this window.')
  let stopped = ''
  let free = () => {}
  const run: Run = current = {
    owner: sender.id, child: null, awaitingDuoAction: false,
    stop: reason => { stopped ||= reason },
    over: new Promise<void>(done => { free = done })
  }
  const cancel = () => run.stop(CANCELLED)
  signal?.addEventListener('abort', cancel)
  const release = () => {
    signal?.removeEventListener('abort', cancel)
    current = null
    // Not at once: whoever waits for the end looks for the token that came with this run, and its caller keeps that first.
    setTimeout(free, 0)
  }

  const profile = calendarProfile(app.getPath('userData'), user)
  let child: ChildProcessWithoutNullStreams
  try {
    const secret = await password()
    await openCalendarProfile(app.getPath('userData'), user).catch(() => {})
    if (stopped) throw new Error(stopped)
    if (sender.isDestroyed()) throw new Error('Meeting sync is no longer available.')
    const runner = resolvePythonRunner('meetings_fetch.py', REQUIRED_PACKAGES)
    child = run.child = spawn(runner.bin, [...runner.args, ...args], {
      env: {
        ...(runner.env ?? process.env),
        PYTHONDONTWRITEBYTECODE: '1',
        MS_USERNAME: user,
        MS_PASSWORD: secret,
        MEETINGS_CHROME_PROFILE: profile,
        MEETINGS_STOP_WITH_APP: '1',
        ...env
      },
      windowsHide: true
    })
  } catch (error) {
    release()
    throw error
  }

  return new Promise<Outcome>((resolve, reject) => {
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    let fallback: NodeJS.Timeout | undefined
    run.stop = reason => {
      if (stopped) return
      stopped = reason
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
      reject(new Error(reason))
    }
    const stay = whenPageLeaves(sender, () => run.stop('Meeting sync cancelled because the window closed or reloaded.'))
    child.stdin.on('error', () => run.stop('The meeting sync is no longer accepting input.'))
    const timeout = setTimeout(() => run.stop('Meeting sync timed out. Start a new sync.'), 15 * 60_000)
    const cleanup = () => {
      clearTimeout(timeout)
      clearTimeout(fallback)
      clearTimeout(run.timer)
      stay()
      release()
    }
    const say = (line: string) => {
      if (!quiet) sender.send('meetings:progress', line)
      progress?.(line)
    }
    let stdout = ''
    let stderr = ''
    let stderrBuffer = ''
    let receivedBytes = 0
    let oversized = false
    child.stdout.on('data', data => {
      if (oversized) return
      receivedBytes += Buffer.byteLength(data, 'utf8')
      if (receivedBytes > MAX_OUTPUT_BYTES) {
        oversized = true
        stdout = ''
        child.kill()
        return
      }
      stdout += data
    })
    child.stderr.on('data', data => {
      if (stopped || sender.isDestroyed()) return
      const text = data.toString()
      stderr = (stderr + text).slice(-64 * 1024)
      stderrBuffer += text
      const lines = stderrBuffer.split(/\r?\n/)
      stderrBuffer = (lines.pop() ?? '').slice(-4096)
      for (const line of lines) {
        const trimmed = sanitizeProgressLine(line)
        if (trimmed === DUO_ACTION_REQUIRED_SIGNAL) {
          if (quiet) { run.stop('The sign-in needs your approval in DUO.'); return }
          run.awaitingDuoAction = true
          clearTimeout(run.timer)
          run.timer = setTimeout(() => run.stop('DUO verification timed out. Start a new sync.'), DUO_CHOICE_MS)
          sender.send('meetings:duo-action-required')
          say('Choose a DUO verification method.')
          continue
        }
        if (trimmed && !shouldIgnoreProgressLine(trimmed)) say(trimmed)
      }
    })
    child.on('error', err => {
      cleanup()
      reject(err)
    })
    child.on('close', code => {
      cleanup()
      if (stopped) return
      if (sender.isDestroyed()) { reject(new Error('Meeting sync is no longer available.')); return }
      if (oversized) { reject(new Error('Meetings response exceeds the supported 25 MB limit.')); return }
      const remaining = sanitizeProgressLine(stderrBuffer)
      if (remaining && !shouldIgnoreProgressLine(remaining)) say(remaining)
      resolve({ code, stdout, problem: code === 0 ? '' : sanitizeScriptError(stderr) })
    })
  })
}
