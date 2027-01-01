import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { CLAUDE_PAGE } from '../../src/ai/engines'
import { Problem } from './engines'
import { install, usable, windows, type Release } from './program'

// Claude with a sign-in in the browser. Anthropic's own program "ant" does all of it
// (platform.claude.com/docs/en/cli-sdks-libraries/cli/authentication, January 2027): it opens the browser, keeps the sign-in in a folder
// of HRS Desktop, renews it and ends it. HRS asks it for the token of the hour. It is an account of the Claude Console, paid per use.

const VERSION = '2.24.0', FILE = windows ? 'ant.exe' : 'ant'
const RELEASES: Record<string, [asset: string, bytes: number, sha256: string]> = {
  'darwin arm64': ['macos_arm64', 11692676, '9785e3d9d694f4ad8761b438eaef9340d7f7a9aeaed62093cd120599ba0e36fe'],
  'darwin x64': ['macos_amd64', 12627100, '3b6d8c3cbf58feeccefea015a6b1c574928ba067897b84d83ced1678dd9917f3'],
  'win32 x64': ['windows_amd64', 12291921, '5a09a9a1cab197ef3f171223a1534e0812cae797bd0f039f2f06ecb439616377'],
  'win32 arm64': ['windows_arm64', 11169125, '9ee9f3628092334396f3de82b413d9cd8989e53593bbeb64d28cd55c86f2b48a']
}
/** The download for a computer, or nothing when there is none. */
export function releaseFor(platform: string, arch: string): Release | null {
  const [asset, bytes, sha256] = RELEASES[`${platform} ${arch}`] ?? []
  return asset && bytes && sha256 ? {
    url: `https://github.com/anthropics/anthropic-cli/releases/download/v${VERSION}/ant_${VERSION}_${asset}.zip`, bytes, sha256,
    file: platform === 'win32' ? 'ant.exe' : 'ant', ...(platform === 'darwin' ? { team: 'Q6L2SF6YDW' } : {})
  } : null
}

/** What came of a process. code: null when it was ended from here. said: its error output, which never leaves this file. */
type Went = { code: number | null; out: string; said: string }
const MINUTE = 60_000

export class Ant {
  private readonly dir: string
  private readonly home: string
  /** Where the program is. */
  readonly root: string
  private held: { token: string; until: number } | undefined
  /** The one that waits for the browser. state: what its codes end with. typed: it has got one. */
  private waiting: { child: ChildProcess; state?: string; typed?: boolean } | undefined
  private last: Promise<unknown> = Promise.resolve()

  constructor(dataDir: string, private readonly hosts?: string, private readonly release = releaseFor(process.platform, process.arch)) {
    this.dir = path.resolve(dataDir, 'claude')
    this.home = path.join(this.dir, 'sign-in')
    this.root = path.join(this.dir, 'program', VERSION)
  }

  /** One process at a time, except for the one that waits for the browser. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.last.then(work)
    this.last = next.catch(() => {})
    return next
  }

  /** Fetches the program when it is not here yet: at the first sign-in, and after an update of HRS Desktop that has a newer one. */
  private async ready(signal?: AbortSignal, onProgress: (completed: number, total: number) => void = () => {}) {
    if (usable(this.root, FILE)) return
    if (!this.release) throw new Problem('program')
    const programs = path.dirname(this.root), late = AbortSignal.timeout(10 * MINUTE)
    let fetched = false
    try {
      // A virus scanner can have taken the program out of its folder.
      await rm(this.root, { recursive: true, force: true })
      await install(this.root, this.release, { signal: signal ? AbortSignal.any([signal, late]) : late, root: this.hosts, onProgress: (completed, total) => { fetched = completed === total; onProgress(completed, total) } })
      // What is older, and what a crash left behind.
      for (const old of await readdir(programs)) if (old !== VERSION) await rm(path.join(programs, old), { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
    } catch (error) {
      // errno: the disk is full, or this folder may not be written.
      throw new Problem(signal?.aborted ? 'stopped' : fetched || (error as NodeJS.ErrnoException).errno !== undefined ? 'program' : 'network')
    }
  }

  /** signal: ends the process at once. heard: gets all of its error output so far, whenever there is more. */
  private async run(args: string[], signal: AbortSignal, started = (_child: ChildProcess) => {}, heard = (_said: string) => {}): Promise<Went> {
    await mkdir(this.home, { recursive: true, mode: 0o700 })
    signal.throwIfAborted()
    // A key or another address in the environment would win over the sign-in. The rest stays, because the browser can be started from here.
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^ANTHROPIC_/i.test(name)))
    return new Promise((done, failed) => {
      const child = spawn(path.join(this.root, FILE), args, { cwd: this.dir, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...env, ANTHROPIC_CONFIG_DIR: this.home } })
      // Only this process, which has no others of its own, and never its tree: on Windows a browser that it opened could be part of that.
      const end = () => { child.kill('SIGKILL') }
      let out = '', said = ''
      child.stdout.setEncoding('utf8').on('data', (text: string) => { out += text })
      child.stderr.setEncoding('utf8').on('data', (text: string) => { said += text; heard(said) })
      child.stdin.on('error', () => {}) // it has ended by itself
      signal.addEventListener('abort', end, { once: true })
      const over = (code: number | null) => { signal.removeEventListener('abort', end); done({ code: signal.aborted ? null : code, out, said }) }
      child.once('error', error => { signal.removeEventListener('abort', end); failed(error) })
      child.once('close', over)
      // A browser that holds on to its output would keep it from closing.
      child.once('exit', code => { setTimeout(over, 1000, code) })
      started(child)
    })
  }
  private async ask(args: string[], fetching?: AbortSignal): Promise<Went> {
    await this.ready(fetching)
    return this.run(args, AbortSignal.timeout(MINUTE), child => { child.stdin!.end() })
  }

  /** Waits until the person has signed in. page: the address that shows a code, for a browser that does not come back. */
  async login(signal: AbortSignal, step: (at: { percent: number } | { page: string }) => void): Promise<void> {
    // The program keeps the organisation of the sign-in before. In an empty folder the person chooses it anew.
    await this.leave()
    await this.inTurn(() => this.ready(signal, (completed, total) => step({ percent: Math.floor(completed / total * 100) })))
    const late = AbortSignal.timeout(5.5 * MINUTE)
    let went: Went | undefined, page: string | undefined
    try {
      went = await this.run(['auth', 'login', '--timeout', '5m'], AbortSignal.any([signal, late]), child => { this.waiting = { child }; step({ page: '' }) }, said => {
        if (page) return
        page = said.split(/\s/).slice(0, -1).find(word => word.startsWith(CLAUDE_PAGE + '?'))
        if (!page || !this.waiting) return
        this.waiting.state = new URL(page).searchParams.get('state') ?? undefined
        step({ page })
      })
    } catch { /* it did not start */ }
    const typed = this.waiting?.typed
    this.waiting = undefined
    if (went?.code === 0 && !signal.aborted) return
    await this.leave()
    const { said = '' } = went ?? {}
    // Anthropic is asked only for the exchange. Everything else that goes wrong is on this computer.
    throw new Problem(signal.aborted || late.aborted || /timed out waiting/.test(said) ? 'stopped' : /authorization denied/.test(said) ? 'refused'
      : /token endpoint returned 4/.test(said) ? (typed ? 'form' : 'key') : /token endpoint returned/.test(said) ? 'busy' : /exchange code for token/.test(said) ? 'network' : 'program')
  }
  /** The code that the browser shows, with the state of its attempt after a "#". Whether it can be right. The program takes only one, and of
      a code from another attempt or without its end it says nothing and waits on, so that one is not given to it. */
  code(text: string): boolean {
    const { waiting } = this, [code, ...rest] = text.split('#')
    if (!waiting || waiting.typed || !code || rest.length && rest.join('#') !== waiting.state) return false
    waiting.typed = true
    waiting.child.stdin!.end(text + '\n')
    return true
  }

  /** The token for a request. refused: the one that the service did not take. "key": the sign-in has ended. */
  token(refused?: string): Promise<string> {
    return this.inTurn(async () => {
      if (this.held && this.held.token !== refused && Date.now() < this.held.until) return this.held.token
      this.held = undefined
      const { code, out, said } = await this.ask(['auth', 'print-credentials', '--access-token']).catch(error => { throw error instanceof Problem ? error : new Problem('program') })
      const token = out.trim()
      if (code === null) throw new Problem('network') // it took too long
      // When it could not renew the token, it says so and prints the old one.
      const old = /refresh failed/.test(said)
      if (code !== 0 || !token || old && /token endpoint returned 40[01]/.test(said)) throw new Problem('key')
      if (token === refused) throw new Problem(old ? 'network' : 'key')
      // The program renews one that ends within two minutes, so this one is good for a minute without asking again.
      if (!old) this.held = { token, until: Date.now() + MINUTE }
      return token
    })
  }

  /** The organisation and the address of who signed in, or '' when that cannot be read. */
  who(): Promise<string> {
    return this.inTurn(async () => {
      const [, team = '', email = ''] = /Logged in(?: to (.+))? as (\S+@\S+)/.exec((await this.ask(['auth', 'status'])).out) ?? []
      // An organisation of one person is often called by the address.
      return !team || team.includes(email) ? email : `${team} · ${email}`
    }).catch(() => '')
  }

  /** Ends the sign-in at Anthropic and removes it from here. Whether both worked. */
  leave(): Promise<boolean> {
    return this.inTurn(async () => {
      this.held = undefined
      let ended = true
      if (existsSync(path.join(this.home, 'credentials'))) {
        ended = await this.ask(['auth', 'logout'], AbortSignal.timeout(20_000)).then(({ code, said }) => code === 0 && !/warning/i.test(said), () => false)
      }
      await rm(this.home, { recursive: true, force: true, maxRetries: 3 }).catch(() => { ended = false })
      return ended
    })
  }
}
