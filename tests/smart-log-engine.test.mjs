import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

// The local model on a computer that needs longer to load it than a sentence can wait. The handlers and their requests are the
// real ones; the engine is a stand-in that, like Ollama, gives up a loading as soon as the request behind it ends. Times are
// a thousand times shorter.
const root = fileURLToPath(new URL('..', import.meta.url)), main = path.join(root, 'electron/ipc/smartLog.ts')
const source = readFileSync(path.join(root, 'electron/ai/smartLog.ts'), 'utf8')
const digest = /const digest = '([0-9a-f]+)'/.exec(source)[1]
const answers = {
  plan: { intent: 'create', field: '', change: '', ops: [{ action: 'add', customer: 'Acme', day: 'yesterday', start: '9', end: '12' }] },
  edit: { intent: 'edit', field: 'end', change: '17:00', customer: '', project: '', task: '', note: '', items: [] },
  picks: { picks: [1, 0] }
}
const compiled = (await build({
  entryPoints: [main], bundle: true, write: false, platform: 'node', format: 'cjs', external: ['electron'], define: { fetch: 'globalThis.engineFetch' },
  plugins: [{ name: 'short', setup(b) {
    b.onResolve({ filter: /settingsFile$|ollamaRuntime$/ }, a => ({ path: path.basename(a.path), external: true }))
    b.onLoad({ filter: /electron\/(ipc|ai)\/smartLog\.ts$/ }, a => {
      let contents = readFileSync(a.path, 'utf8')
      const short = a.path === main ? { '155_000': '155', '45_000': '45', '30_000': '30', '5*60_000': '3_000' }
        : { 'export function modelOnDisk(dataDir:string) {': 'export function modelOnDisk(dataDir:string) { return true' }
      for (const [from, to] of Object.entries(short)) { assert.equal(contents.split(from).length, 2, from); contents = contents.replace(from, to) }
      return { contents, loader: 'ts' }
    })
  } }]
})).outputFiles[0].text

function setup(t, load = 130) {
  const dir = mkdtempSync(path.join(tmpdir(), 'hrs-test-')), handlers = {}, kept = {}
  const size = Number(/MODEL_BYTES = ([\d_]+)/.exec(readFileSync(path.join(root, 'src/smartLogContract.ts'), 'utf8'))[1].replace(/_/g, ''))
  const f = { load, up: false, room: 0, loads: 0, given: 0, stops: 0, starts: 0, atOnce: 0, chats: 0 }
  const stop = () => { f.up = false; f.room = 0; f.stops++ }
  let starting = false, busy = 0
  class OllamaRuntime {
    installed() { return true }
    async ensureServer({ signal }) {
      signal.throwIfAborted()
      if (starting) throw Error('Ollama startup already in progress')
      if (f.up) return 'http://127.0.0.1:1234'
      starting = true
      try { await delay(5, undefined, { signal }); f.up = true; f.starts++; return 'http://127.0.0.1:1234' } finally { starting = false }
    }
    stop = stop
  }
  globalThis.engineFetch = async (url, { signal, body }) => {
    assert.equal(f.up, true, 'the engine is running')
    if (url.endsWith('/api/tags')) return Response.json({ models: [{ name: 'qwen3:4b', digest, size }] })
    const { messages, options, model } = JSON.parse(body)
    if (f.broken) return new Response('', { status: 500 })
    if (f.room !== options.num_ctx) {
      f.room = 0; f.loads++; f.atOnce = Math.max(f.atOnce, ++busy)
      try { await delay(f.load, undefined, { signal }); f.room = options.num_ctx } catch (e) { f.given++; throw e } finally { busy-- }
    }
    if (!messages) return Response.json({ model, done: true, done_reason: 'load' })
    f.chats++
    const kind = options.num_predict === 48 ? 'picks' : options.num_predict === 768 ? 'plan' : 'edit'
    return Response.json({ model, done: true, message: { content: JSON.stringify(answers[kind]) } })
  }
  const modules = {
    electron: { app: { getPath: () => dir, isPackaged: true, once: (_name, quit) => { f.quit = quit } }, ipcMain: { handle: (name, call) => { handlers[name] = call } } },
    settingsFile: { settingsStore: () => ({ get: name => kept[name], set: (name, value) => { kept[name] = value } }) },
    ollamaRuntime: { OllamaRuntime, runtimeBytes: () => 1 }
  }
  const module = { exports: {} }, require = createRequire(import.meta.url)
  new Function('require', 'module', 'exports', compiled)(name => modules[name] ?? require(name), module, module.exports)
  const window = { isDestroyed: () => false, send() {} }
  module.exports.registerSmartLogIpc(() => window)
  f.ask = (name, ...a) => Promise.resolve().then(() => handlers['smart-log:' + name]({ sender: window }, ...a))
  f.plan = () => f.ask('extract', 'Acme yesterday 9-12', 'plan')
  t.after(async () => { f.quit(); await delay(10); rmSync(dir, { recursive: true, force: true }) })
  return f
}
const gone = /Use basic parsing/

test('a sentence that waited in vain leaves the model loading, and the next one is answered', async t => {
  const f = setup(t)
  await assert.rejects(f.plan(), gone)
  assert.deepEqual([f.stops, f.given, f.loads], [0, 0, 1])
  await assert.rejects(f.plan(), gone)
  await delay(90)
  assert.equal((await f.plan()).v2[0].customer, 'Acme')
  assert.deepEqual([f.starts, f.loads, f.given, f.chats], [1, 1, 0, 1])
})

test('a user who goes elsewhere does not end the loading either', async t => {
  const f = setup(t)
  const first = assert.rejects(f.plan(), gone)
  await delay(20)
  await f.ask('cancel')
  await first
  await delay(140)
  assert.equal((await f.plan()).v2.length, 1)
  assert.deepEqual([f.loads, f.stops], [1, 0])
})

test('insights and sentences share one loading, and insights keep the order of the app until then', async t => {
  const f = setup(t), facts = ['5 h below the target', '3 days without a report']
  assert.deepEqual(await f.ask('insights', facts), [])
  await assert.rejects(f.plan(), gone)
  await delay(90)
  assert.deepEqual(await f.ask('insights', facts), [1, 0])
  assert.deepEqual([f.loads, f.given, f.stops], [1, 0, 0])
})

test('a change of a report needs more room: the other loading is given up first, never two at once', async t => {
  const f = setup(t)
  assert.deepEqual(await f.ask('insights', ['5 h below the target', '3 days without a report']), [])
  await assert.rejects(f.ask('extract', 'actually until 17:00'), gone)
  await delay(130)
  assert.equal((await f.ask('extract', 'actually until 17:00')).change, '17:00')
  assert.deepEqual([f.loads, f.given, f.atOnce], [2, 1, 1])
})

test('switching off and quitting end the loading and the engine, and switching on starts it anew', async t => {
  const f = setup(t)
  await assert.rejects(f.plan(), gone)
  await f.ask('change', 'disable')
  await f.ask('change', 'enable')
  await assert.rejects(f.plan(), gone)
  assert.deepEqual([f.loads, f.given, f.atOnce, f.up], [2, 1, 1, true])
  f.quit()
  await delay(20)
  assert.deepEqual([f.given, f.up], [2, false])
})

test('an engine that fails is stopped and started again with the next sentence', async t => {
  const f = setup(t, 5)
  f.broken = true
  await assert.rejects(f.plan(), gone)
  assert.equal(f.up, false)
  f.broken = false
  assert.equal((await f.plan()).v2.length, 1)
  assert.equal(f.starts, 2)
})

test('the engine is stopped when nothing was asked for a while, never while it loads', async t => {
  const f = setup(t, 260)
  await assert.rejects(f.plan(), gone)
  await delay(180)
  assert.equal(f.up, true)
  await delay(80)
  assert.equal((await f.plan()).v2.length, 1)
  assert.equal(f.loads, 1)
  await delay(200)
  assert.equal(f.up, false)
})
