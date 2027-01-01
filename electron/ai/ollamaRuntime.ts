import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'node:net'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { install, system32, usable, windows, type Fetching, type Release } from './program'

const version = '0.40.22'
const executable = windows ? 'ollama.exe' : 'ollama'
const from = `https://github.com/ollama/ollama/releases/download/v${version}/`
const release: Release | null = windows && process.arch === 'x64'
  ? {
      url: from + 'ollama-windows-amd64.zip',
      bytes: 1770695005,
      sha256: '8c07d3b7cdc20d8d5a5e129b44f2001e1bd55a06623c448ddcfa91673103f0a8',
      file: executable
    }
  : process.platform === 'darwin' && ['arm64', 'x64'].includes(process.arch)
    ? {
        url: from + 'ollama-darwin.tgz',
        bytes: 193525367,
        sha256: '52d17a0e4611b998c30aab437361a93503e0a9d0c9dc89e8f7eec21794aaa042',
        file: executable,
        team: '3MU9H2V9Y9'
      }
    : null

export function runtimeBytes() { return release?.bytes ?? 0 }

type StartOptions = Omit<Fetching, 'root'> & { allowInstall: boolean }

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

  installed() { return !!release && usable(this.root, executable) }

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
        await install(this.root, release, { ...options, signal })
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
