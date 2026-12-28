import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { accessSync, constants, createWriteStream, lstatSync } from 'node:fs'
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { setTimeout as delay } from 'node:timers/promises'

const version = '0.40.22'
const windows = process.platform === 'win32'
const executable = windows ? 'ollama.exe' : 'ollama'
const system32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')
const release = windows && process.arch === 'x64'
  ? {
      asset: 'ollama-windows-amd64.zip',
      bytes: 1770695005,
      sha256: '8c07d3b7cdc20d8d5a5e129b44f2001e1bd55a06623c448ddcfa91673103f0a8'
    }
  : process.platform === 'darwin' && ['arm64', 'x64'].includes(process.arch)
    ? {
        asset: 'ollama-darwin.tgz',
        bytes: 193525367,
        sha256: '52d17a0e4611b998c30aab437361a93503e0a9d0c9dc89e8f7eec21794aaa042'
      }
    : null

export function runtimeBytes() { return release?.bytes ?? 0 }

type StartOptions = {
  allowInstall: boolean
  signal: AbortSignal
  onProgress: (completed: number, total: number) => void
}

function usable(root: string) {
  try {
    const file = path.join(root, executable)
    if (!lstatSync(root).isDirectory() || !lstatSync(file).isFile()) return false
    accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

async function download(file: string, { signal, onProgress }: StartOptions) {
  if (!release) throw new Error('Unsupported platform for local Ollama')
  const { asset, bytes, sha256 } = release
  const url = `https://github.com/ollama/ollama/releases/download/v${version}/${asset}`
  const options = { signal, redirect: 'manual', credentials: 'omit' } as const
  onProgress(0, bytes)
  let response = await fetch(url, options)
  if (response.status === 302) {
    await response.body?.cancel()
    const target = new URL(response.headers.get('location') || '', url)
    if (target.origin !== 'https://release-assets.githubusercontent.com') {
      throw new Error('Unexpected Ollama download destination')
    }
    response = await fetch(target, options)
  }
  const length = response.headers.get('content-length')
  if (response.status !== 200 || !response.body || (length !== null && Number(length) !== bytes)) {
    await response.body?.cancel()
    throw new Error('Unexpected Ollama release response')
  }

  const hash = createHash('sha256')
  let received = 0, last = 0
  const reader = response.body.getReader()
  async function* chunks() {
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        received += value.byteLength
        if (received > bytes) throw new Error('Oversized Ollama archive')
        hash.update(value)
        yield value
        if (Date.now() - last >= 120 && received < bytes) {
          last = Date.now()
          onProgress(received, bytes)
        }
      }
    } finally {
      await reader.cancel().catch(() => {})
    }
  }
  await pipeline(chunks(), createWriteStream(file, { flags: 'wx', mode: 0o600 }), { signal })
  if (received !== bytes || hash.digest('hex') !== sha256) {
    throw new Error('Ollama archive verification failed')
  }
  onProgress(bytes, bytes)
}

async function runTool(bin: string, args: string[], signal: AbortSignal) {
  signal.throwIfAborted()
  const child = spawn(bin, args, {
    windowsHide: true, stdio: 'ignore', env: windows ? { SystemRoot: path.dirname(system32) } : {}
  })
  const cancel = () => child.kill('SIGKILL')
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const [code] = await once(child, 'close')
    signal.throwIfAborted()
    if (code !== 0) throw new Error('Ollama runtime preparation failed')
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

async function install(root: string, options: StartOptions) {
  const { signal } = options
  const parent = path.dirname(root)
  await mkdir(parent, { recursive: true, mode: 0o700 })
  const temp = await mkdtemp(path.join(parent, '.install-'))
  try {
    const archive = path.join(temp, 'archive')
    const staging = path.join(temp, 'runtime')
    await download(archive, options)
    await mkdir(staging, { mode: 0o700 })
    const tar = windows ? path.join(system32, 'tar.exe') : '/usr/bin/tar'
    await runTool(tar, ['-xf', archive, '-C', staging], signal)
    if (!usable(staging)) throw new Error('Missing Ollama executable')
    if (!windows) {
      await runTool('/usr/bin/codesign', [
        '--verify', '--strict', '--verbose=1',
        '-R=anchor apple generic and certificate leaf[subject.OU] = "3MU9H2V9Y9"',
        path.join(staging, executable)
      ], signal)
    }
    signal.throwIfAborted()
    // Only publish a complete tree. Another instance may have finished first.
    try {
      await rename(staging, root)
    } catch (error) {
      if (!usable(root)) throw error
    }
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 3 })
  }
}

async function loopbackAddress() {
  const server = createServer()
  server.listen({ host: '127.0.0.1', port: 0, exclusive: true })
  await once(server, 'listening')
  const address = server.address()
  await new Promise<void>((resolve) => server.close(() => resolve()))
  if (!address || typeof address === 'string') throw new Error('No free local port')
  return `127.0.0.1:${address.port}`
}

function terminate(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
  // Stop only our server and its runners, never another installation of Ollama.
  if (windows) {
    const result = spawnSync(path.join(system32, 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], {
      windowsHide: true, stdio: 'ignore', timeout: 3000
    })
    if (result.status !== 0) child.kill()
  } else {
    // detached on POSIX creates a private process group for the server.
    try { process.kill(-child.pid, 'SIGTERM') } catch { child.kill() }
    const fallback = setTimeout(() => {
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        try { process.kill(-child.pid, 'SIGKILL') } catch { child.kill('SIGKILL') }
      }
    }, 4_000)
    fallback.unref()
    child.once('exit', () => clearTimeout(fallback))
  }
}

export class OllamaRuntime {
  private readonly dir: string
  readonly root: string
  private starting?: AbortController
  private server?: ChildProcess
  private url?: string

  /** reach: gets the address of the server before it is asked. */
  constructor(dataDir: string, private readonly reach = (_host: string) => {}) {
    this.dir = path.resolve(dataDir, 'smart-log')
    this.root = path.join(this.dir, 'ollama', version)
  }

  installed() { return !!release && usable(this.root) }

  async ensureServer(options: StartOptions): Promise<string> {
    options.signal.throwIfAborted()
    if (!release) throw new Error('Unsupported platform for local Ollama')
    if (this.starting) throw new Error('Ollama startup already in progress')
    if (this.url && this.server) return this.url
    this.starting = new AbortController()
    const signal = AbortSignal.any([options.signal, this.starting.signal, AbortSignal.timeout(60 * 60 * 1000)])
    try {
      if (!this.installed()) {
        if (!options.allowInstall) throw new Error('Local Ollama installation requires consent')
        await install(this.root, { ...options, signal })
      }
      signal.throwIfAborted()
      const home = path.join(this.dir, 'home')
      const models = path.join(this.dir, 'models')
      await Promise.all([home, models].map(dir => mkdir(dir, { recursive: true, mode: 0o700 })))
      const host = await loopbackAddress()
      this.reach(host)
      signal.throwIfAborted()
      const child = spawn(path.join(this.root, executable), ['serve'], {
        cwd: home, detached: !windows, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
        env: {
          ...(windows ? {
            USERPROFILE: home, SystemRoot: path.dirname(system32), TEMP: process.env.TEMP, TMP: process.env.TMP
          } : { PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8', TMPDIR: process.env.TMPDIR }),
          HOME: home,
          OLLAMA_HOST: host,
          OLLAMA_MODELS: models,
          OLLAMA_NO_CLOUD: '1',
          OLLAMA_KEEP_ALIVE: '2m',
          OLLAMA_MAX_LOADED_MODELS: '1',
          OLLAMA_NUM_PARALLEL: '1'
        }
      })
      this.server = child
      const exited = new AbortController()
      const cleanup = () => {
        process.off('exit', onExit)
        if (this.server === child) {
          this.server = undefined
          this.url = undefined
        }
        exited.abort(new Error('Local Ollama exited unexpectedly'))
      }
      const onExit = () => terminate(child)
      process.once('exit', onExit)
      child.once('exit', cleanup)
      child.once('error', cleanup)
      const startup = AbortSignal.any([signal, exited.signal, AbortSignal.timeout(45_000)])
      // Require our child to announce the bind before probing: another service
      // could race the reservation. Never forward server logs to the renderer.
      let tail = '', bound = false, cloudDisabled = false
      child.stderr.setEncoding('utf8')
      child.stderr.on('data', (chunk: string) => {
        if (bound && cloudDisabled) return
        const logs = tail + chunk
        bound ||= logs.includes(`Listening on ${host} (version ${version})`)
        cloudDisabled ||= logs.includes('Ollama cloud disabled: true')
        tail = bound && cloudDisabled ? '' : logs.slice(-128)
      })
      while (!bound || !cloudDisabled) await delay(100, undefined, { signal: startup })
      const url = `http://${host}`
      const response = await fetch(url + '/api/version', { signal: startup, redirect: 'error' })
      if (!response.ok || (await response.json()).version !== version) throw new Error('Unexpected Ollama version')
      startup.throwIfAborted()
      this.url = url
      return url
    } catch (error) {
      this.stop()
      throw error
    } finally {
      this.starting = undefined
    }
  }

  stop() {
    this.starting?.abort()
    const child = this.server
    this.url = undefined
    this.server = undefined
    if (child) terminate(child)
  }
}
