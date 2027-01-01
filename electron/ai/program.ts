import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { accessSync, constants, createWriteStream, lstatSync } from 'node:fs'
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { setTimeout as wait } from 'node:timers/promises'

// Fetches a program that another maker publishes on GitHub: one version, known by its size and its SHA-256, into a folder of HRS Desktop.

export const windows = process.platform === 'win32'
export const system32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')

/** file: the one to start. team: who has to have signed it, on the Mac. */
export type Release = { url: string; bytes: number; sha256: string; file: string; team?: string }
/** root: where the tests keep their invented hosts, each under its real name. */
export type Fetching = { signal: AbortSignal; onProgress: (completed: number, total: number) => void; root?: string }

export function usable(root: string, name: string) {
  try {
    const file = path.join(root, name)
    if (!lstatSync(root).isDirectory() || !lstatSync(file).isFile()) return false
    accessSync(file, constants.X_OK)
    return true
  } catch {
    return false
  }
}

async function download(file: string, { url, bytes, sha256 }: Release, { signal, onProgress, root }: Fetching) {
  const options = { signal, redirect: 'manual', credentials: 'omit' } as const
  const ask = (address: string) => fetch(root ? address.replace('https:/', root) : address, options)
  onProgress(0, bytes)
  let response = await ask(url)
  if (response.status === 302) {
    await response.body?.cancel()
    const target = new URL(response.headers.get('location') || '', url)
    if (target.origin !== 'https://release-assets.githubusercontent.com') {
      throw new Error('Unexpected download destination')
    }
    response = await ask(target.href)
  }
  const length = response.headers.get('content-length')
  if (response.status !== 200 || !response.body || (length !== null && Number(length) !== bytes)) {
    await response.body?.cancel()
    throw new Error('Unexpected answer instead of the archive')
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
        if (received > bytes) throw new Error('Oversized archive')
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
    throw new Error('Wrong archive')
  }
  onProgress(bytes, bytes)
}

async function runTool(bin: string, args: string[], signal: AbortSignal, cwd?: string) {
  signal.throwIfAborted()
  const child = spawn(bin, args, {
    cwd, windowsHide: true, stdio: 'ignore', env: windows ? { SystemRoot: path.dirname(system32) } : {}
  })
  const cancel = () => child.kill('SIGKILL')
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const [code] = await once(child, 'close')
    signal.throwIfAborted()
    if (code !== 0) throw new Error('Runtime preparation failed')
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

/** Windows refuses to move what a virus scanner is still looking at, and a new program is looked at first of all. */
export async function settled(move: () => Promise<void>, signal: AbortSignal, step = 250, tries = 60) {
  for (let left = tries; ; left--) {
    try { return await move() } catch (error) {
      if (left <= 1 || !/^(?:EPERM|EACCES|EBUSY)$/.test((error as NodeJS.ErrnoException).code ?? '')) throw error
      await wait(step, undefined, { signal })
    }
  }
}

/** Afterwards all of the program is in this folder, or nothing. */
export async function install(root: string, release: Release, options: Fetching) {
  const { signal } = options
  const parent = path.dirname(root)
  await mkdir(parent, { recursive: true, mode: 0o700 })
  const temp = await mkdtemp(path.join(parent, '.install-'))
  try {
    const archive = path.join(temp, 'archive')
    const staging = path.join(temp, 'runtime')
    await download(archive, release, options)
    await mkdir(staging, { mode: 0o700 })
    const tar = windows ? path.join(system32, 'tar.exe') : '/usr/bin/tar'
    // Names without a folder: the tar of Windows does not find a folder whose letters its code page lacks, such as a Hebrew user name.
    await runTool(tar, ['-xf', 'archive', '-C', 'runtime'], signal, temp)
    if (!usable(staging, release.file)) throw new Error('Missing executable')
    if (release.team) {
      await runTool('/usr/bin/codesign', [
        '--verify', '--strict', '--verbose=1',
        `-R=anchor apple generic and certificate leaf[subject.OU] = "${release.team}"`,
        path.join(staging, release.file)
      ], signal)
    }
    signal.throwIfAborted()
    // Only publish a complete tree. Another instance may have finished first.
    try {
      await settled(() => rename(staging, root), signal)
    } catch (error) {
      if (!usable(root, release.file)) throw error
    }
  } finally {
    // What a virus scanner still holds stays here. The program is there all the same.
    await rm(temp, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}
