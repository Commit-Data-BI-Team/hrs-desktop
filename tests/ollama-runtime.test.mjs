import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const source = require('esbuild').buildSync({
  entryPoints: [fileURLToPath(new URL('../electron/ai/ollamaRuntime.ts', import.meta.url))], bundle: true, write: false, platform: 'node', format: 'cjs', target: 'node20'
}).outputFiles[0].text
const fixture = 'tiny-test-archive'
const digest = createHash('sha256').update(fixture).digest('hex')

// Real streaming/hash, staging and atomic rename. No real download, ports or processes.
function setup(t, { platform = 'darwin', arch = 'arm64', tiny = false } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'hrs-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fake = {
    dir, calls: [], children: [], kills: [], progress: [],
    controller: new AbortController(), archive: fixture, version: '0.40.22',
    location: 'https://release-assets.githubusercontent.com/fixture',
    executable: platform === 'win32' ? 'ollama.exe' : 'ollama',
    place(root) {
      mkdirSync(root, { recursive: true })
      writeFileSync(path.join(root, fake.executable), 'fixture', { mode: 0o700 })
    }
  }
  const proc = Object.assign(new EventEmitter(), {
    platform, arch, env: { SOME_SECRET: 'must-not-pass' },
    kill: (...args) => fake.kills.push(args)
  })
  const modules = {
    'node:net': {
      createServer: () => Object.assign(new EventEmitter(), {
        listen(options) {
          assert.equal(options.host, '127.0.0.1')
          assert.equal(options.port, 0)
          queueMicrotask(() => this.emit('listening'))
        },
        address: () => ({ port: 56789 }), close: cb => cb()
      })
    },
    'node:child_process': {
      spawn(bin, args, opts) {
        const child = Object.assign(new EventEmitter(), {
          bin, args, opts, pid: 1234, exitCode: null, signalCode: null,
          stderr: new PassThrough(), kill() { child.emit('close', 1) }
        })
        fake.children.push(child)
        queueMicrotask(() => {
          if (args[0] === 'serve') {
            if (fake.onStart) return fake.onStart(child)
            child.stderr.write('msg="Ollama cloud dis')
            child.stderr.write('abled: true"\n')
            child.stderr.write('Listening on 127.')
            child.stderr.write('0.0.1:56789 (version 0.40.22)')
          } else {
            if (args[0] === '-xf') {
              assert.equal(readFileSync(args[1], 'utf8'), fixture)
              fake.place(args[3])
            }
            child.emit('close', args[0] === '--verify' && fake.badSignature ? 1 : 0)
          }
        })
        return child
      },
      spawnSync(bin, args) { fake.kills.push([bin, args]); return { status: 0 } }
    }
  }
  function fetch(url, options) {
    fake.calls.push(String(url))
    if (String(url).startsWith('https://github.com/')) {
      assert.equal(options.redirect, 'manual')
      return new Response(null, { status: 302, headers: { location: fake.location } })
    }
    if (String(url) === fake.location) return new Response(fake.archive)
    assert.equal(url, 'http://127.0.0.1:56789/api/version')
    assert.equal(options.redirect, 'error')
    return Response.json({ version: fake.version })
  }
  const compiled = tiny ? source
    .replace('193525367', String(fixture.length))
    .replace('52d17a0e4611b998c30aab437361a93503e0a9d0c9dc89e8f7eec21794aaa042', digest)
    : source
  const module = { exports: {} }
  new Function('require', 'module', 'process', 'fetch', compiled)(
    name => modules[name] ?? require(name), module, proc, fetch
  )
  const { exports } = module
  fake.runtime = new exports.OllamaRuntime(dir)
  fake.bytes = exports.runtimeBytes()
  fake.start = (allowInstall = false) => fake.runtime.ensureServer({
    allowInstall, signal: fake.controller.signal, onProgress: (...args) => {
      fake.progress.push(args)
      fake.onProgress?.(...args)
    }
  })
  return fake
}

test('no consent, unsupported platform or previous cancellation: no download/launch', async t => {
  const f = setup(t)
  assert.equal(f.bytes, 193525367)
  await assert.rejects(f.start(), /consent/)
  f.controller.abort()
  await assert.rejects(f.start(true), { name: 'AbortError' })
  assert.deepEqual(f.calls, [])
  assert.deepEqual(f.children, [])
  assert.deepEqual(readdirSync(f.dir), [])
  const linux = setup(t, { platform: 'linux' })
  await assert.rejects(linux.start(true), /Unsupported/)
  assert.deepEqual(linux.calls, [])
})

test('verify and atomically install once, with dedicated app-owned paths and process group', async t => {
  const f = setup(t, { tiny: true })
  assert.equal(await f.start(true), 'http://127.0.0.1:56789')
  assert.equal(f.calls[0], 'https://github.com/ollama/ollama/releases/download/v0.40.22/ollama-darwin.tgz')
  assert.equal(f.runtime.installed(), true)
  assert.deepEqual(f.children.map(c => c.bin), ['/usr/bin/tar', '/usr/bin/codesign', path.join(f.runtime.root, 'ollama')])
  assert.match(f.children[1].args[3], /subject\.OU\] = "3MU9H2V9Y9"/)
  assert.deepEqual(f.progress, [[0, fixture.length], [fixture.length, fixture.length]])
  const { env, detached } = f.children[2].opts
  assert.equal(detached, true)
  assert.equal(env.HOME, path.join(f.dir, 'smart-log', 'home'))
  assert.equal(env.OLLAMA_MODELS, path.join(f.dir, 'smart-log', 'models'))
  assert.equal(env.OLLAMA_NO_CLOUD, '1')
  assert.equal(env.SOME_SECRET, undefined)
  await f.start()
  assert.equal(f.children.length, 3)
  f.runtime.stop()
  assert.deepEqual(f.kills, [[-1234, 'SIGTERM']])
  await f.start()
  assert.equal(f.calls.filter(url => url.startsWith('https:')).length, 2)
  f.runtime.stop()
})

test('reject unexpected redirects, tampering, wrong sizes and signature failures; discard staging', async t => {
  const f = setup(t, { tiny: true })
  const location = f.location
  f.location = 'https://example.invalid/asset'
  await assert.rejects(f.start(true), /destination/)
  assert.equal(f.calls.length, 1)
  f.location = location
  for (const archive of ['small', fixture + 'x', fixture.toUpperCase()]) {
    f.archive = archive
    await assert.rejects(f.start(true), /archive/)
    assert.deepEqual(f.children, [])
  }
  f.archive = fixture
  f.badSignature = true
  await assert.rejects(f.start(true), /preparation/)
  assert.equal(f.runtime.installed(), false)
  assert.deepEqual(readdirSync(path.dirname(f.runtime.root)), [])
})

test('stopping mid-stream discards partial archive and allows retry', async t => {
  const f = setup(t, { tiny: true })
  f.archive = new ReadableStream({
    start(controller) {
      controller.enqueue(Buffer.from('tiny-'))
      controller.enqueue(Buffer.from('test-archive'))
      controller.close()
    }
  })
  f.onProgress = (bytes) => { if (bytes > 0) f.runtime.stop() }
  await assert.rejects(f.start(true), { name: 'AbortError' })
  assert.deepEqual(f.children, [])
  assert.deepEqual(readdirSync(path.dirname(f.runtime.root)), [])
  f.onProgress = null
  f.archive = fixture
  await f.start(true)
  assert.equal(f.runtime.installed(), true)
  f.runtime.stop()
})

test('wrong version or cancellation before owned bind stops child; no probing a different process', async t => {
  const f = setup(t, { arch: 'x64' })
  f.place(f.runtime.root)
  f.onStart = child => {
    child.stderr.write('Listening on 127.0.0.1:56788 (version 0.40.22)')
    f.controller.abort()
  }
  await assert.rejects(f.start(), { name: 'AbortError' })
  assert.deepEqual(f.calls, [])
  assert.equal(f.kills.length, 1)
  f.onStart = null
  f.controller = new AbortController()
  f.version = 'unexpected'
  await assert.rejects(f.start(), /version/)
  assert.equal(f.kills.length, 2)
})

test('cloud disabled must be confirmed by spawned server; log order does not matter', async t => {
  const f = setup(t)
  f.place(f.runtime.root)
  f.onStart = child => {
    child.stderr.write('Listening on 127.0.0.1:56789 (version 0.40.22)')
    child.stderr.write('Ollama cloud disabled: false')
    setTimeout(() => child.emit('exit', 1), 150)
  }
  await assert.rejects(f.start())
  assert.deepEqual(f.calls, [])
  f.onStart = child => {
    child.stderr.write('Listening on 127.0.0.1:56789 (version 0.40.22)')
    child.stderr.write('Ollama cloud disabled: true')
  }
  await f.start()
  assert.equal(f.calls.length, 1)
  f.runtime.stop()
})

test('Windows x64 uses local executable, isolated profile and PID-scoped tree shutdown', async t => {
  const f = setup(t, { platform: 'win32', arch: 'x64' })
  assert.equal(f.bytes, 1770695005)
  f.place(f.runtime.root)
  await f.start()
  assert.equal(f.children[0].bin, path.join(f.runtime.root, 'ollama.exe'))
  assert.equal(f.children[0].opts.env.USERPROFILE, path.join(f.dir, 'smart-log', 'home'))
  f.runtime.stop()
  assert.deepEqual(f.kills[0][1], ['/PID', '1234', '/T', '/F'])
})
