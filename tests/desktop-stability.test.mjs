import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'

// All dependencies with external effects are fail-closed fakes. Exercise the
// actual handlers without starting Electron, connecting, or loading keytar.
const require = createRequire(import.meta.url)
function desktop({ offline = false, fetch = () => assert.fail('Unexpected network request') } = {}) {
  const modules = new Map(), handlers = new Map()
  const stores = {}, credentials = new Map()
  const sender = Object.assign(new EventEmitter(), { id: 1, send() {}, isDestroyed: () => false })
  const fake = {
    user: 'fixture-one', vaultAvailable: true, keychainCalls: 0, notification: 'show', stores,
    invoke(name, ...args) { return handlers.get(name)({ sender }, ...args) },
    sender, load: name => load(new URL('../electron/' + name + '.ts', import.meta.url))
  }
  class Store {
    constructor({ name }) { this.name = name; this.state = stores[name] ??= {} }
    get(key) { return structuredClone(this.state[key]) }
    has(key) { return Object.hasOwn(this.state, key) }
    set(key, value) { this.state[key] = structuredClone(value) }
    delete(key) {
      if (fake.held === this.name) throw Object.assign(Error('EPERM: operation not permitted, rename'), { code: 'EPERM' })
      const [parent, child] = key.split('.')
      if (child) delete this.state[parent][child]
      else delete this.state[key]
    }
  }
  const electron = {
    safeStorage: {
      isEncryptionAvailable: () => Boolean(fake.encryptionAvailable),
      encryptString: value => Buffer.from('fake-os:' + value),
      decryptString: bytes => bytes.toString().slice('fake-os:'.length)
    },
    ipcMain: { handle(name, fn) { handlers.set(name, fn) } },
    app: { isPackaged: !offline, getPath: () => '/fixture' },
    Notification: class extends EventEmitter {
      static isSupported() { return true }
      show() { this.emit(fake.notification) }
    },
    session: { fromPartition: () => ({ cookies: {
      get: async () => [{ name: 'sessionid', value: fake.user }]
    } }) },
    dialog: { showSaveDialog: async (...args) => { fake.dialogArgs = args; return { canceled:true } } },
    BrowserWindow: class {
      static getFocusedWindow() { return fake.focused ?? null }
      webContents = Object.assign(new EventEmitter(), { getURL: () => 'https://hrs.comm-it.co.il/admin/', executeJavaScript: async () => 'fixture-key' })
      async loadURL() { this.webContents.emit('did-finish-load') }
      close() {}
    }
  }
  const keytar = {
    getPassword: (s,u) => credentials.get(s + u),
    setPassword: (s,u,v) => credentials.set(s + u, v),
    deletePassword: (s,u) => credentials.delete(s + u)
  }
  function load(url) {
    if (modules.has(url.href)) return modules.get(url.href)
    const exports = {}
    modules.set(url.href, exports)
    const js = ts.transpileModule(readFileSync(url, 'utf8'), { compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true
    } }).outputText
    const localRequire = name => {
      if (name === 'electron') return electron
      if (name === 'electron-store') return Store
      if (name === 'node:fs/promises') return { writeFile: () => assert.fail('Unexpected disk write'),
        lstat: async () => { throw Error('ENOENT') } }
      if (name === 'ws') return class {
        constructor(url, protocols) {
          this.url = url
          this.protocols = protocols
          fake.socket = this
        }
        send(data) { this.sent = data }
        close(code, reason) { this.onclose({ code, reason, wasClean:true }) }
      }
      if (name === 'node:fs') return { renameSync: () => assert.fail('Unexpected file move') }
      if (name === 'keytar') {
        fake.keychainCalls++
        if (!fake.vaultAvailable) throw Error('OS keychain unavailable')
        return keytar
      }
      if (name === './pythonRuntime') return { resolvePythonRunner: () => ({ args: [], bin: 'mock' }) }
      if (name === 'node:child_process') return { spawn: () => (fake.child = Object.assign(new EventEmitter(), {
        stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), exitCode: null, kill() {}
      })), execFile: () => assert.fail('Unexpected program') }
      if (name.startsWith('.')) return load(new URL(name + '.ts', url))
      if (['node:crypto','node:path','node:util','dayjs'].includes(name)) return require(name)
      assert.fail('Unexpected dependency ' + name)
    }
    // Between two looks at a day that was just saved the app waits for seconds. Here nothing gets better by waiting.
    const soon = url.pathname.endsWith('/dayWriter.ts') ? done => setTimeout(done, 1) : setTimeout
    new Function('require','exports','process','fetch','setTimeout', js)(localRequire, exports, { env: { HRS_E2E: offline ? '1' : '' } }, fetch, soon)
    return exports
  }
  return fake
}

const date = '2026-11-02'
const row = (n) => ({
  id: n, taskId: 100 + n, hours_HHMM: '01:00', hours: 1, reporting_from: 'OFFICE',
  from: (9+n) + ':00', to: (10+n) + ':00', comment: 'שורה ' + n, notSaved: true
})

test('three previous-month writes retain all rows, serialize, and block changed snapshots and sessions', async () => {
  const d = desktop({ offline: true })
  d.load('ipc/hrs').registerHrsIpc()
  const session = await d.invoke('hrs:getSessionKey')
  assert.equal(session, 'e2e')
  const rows = [row(1), row(2), row(3)]
  const write = (n) => d.invoke('hrs:logWork', { date, workLogs: rows.slice(0,n) }, { session, before: rows.slice(0,n-1) })
  const concurrent = await Promise.allSettled([write(1), write(1)])
  assert.equal(concurrent[0].status, 'fulfilled')
  assert.match(concurrent[1].reason.message, /DAY_CHANGED/)
  await write(2)
  await write(3)
  const saved = await d.invoke('hrs:getReports', date, date)
  assert.deepEqual(saved.days[0].reports.map(x => x.comment), rows.map(x => x.comment))
  await assert.rejects(d.invoke('hrs:deleteLog', date, { session:'other', before: rows }), /sign-in changed/)
  await assert.rejects(d.invoke('hrs:deleteLog', date, { session, before: [{ ...row(1), from: undefined }] }), /did not send the times/)
  await assert.rejects(d.invoke('hrs:getEmployees'), /managers only/)
  await assert.rejects(d.invoke('hrs:getEmployeeHoursReport', { employeeId:'123', fromDate:date, toDate:date }), /managers only/)
  assert.equal(d.keychainCalls, 0)
})

test('vacation: real FROM_TO envelope verifies all six workdays, no retry or duplicate after a lost response',async()=>{
  const saved=new Map(),writes=[]
  const dates=['03','06','07','08','09','10'].map(d=>'2026-12-'+d)
  const d=desktop({fetch:async(url,options)=>{
    const param=new URL(url).searchParams
    if(url.includes('getReports')){
      const date=param.get('startDate')
      const reports=(saved.get(date)??[]).map(({hours_HHMM,comment,reporting_from,taskId})=>
        ({taskId,taskName:'Vacation',projectInstance:'Absence',hours_HHMM,comment,reporting_from}))
      return Response.json({days:[{date,reports}]})
    }
    if(url.includes('user_work_logs')){
      const slots=saved.get(param.get('date'))??[]
      return Response.json([{taskId:101,taskName:'Sick',reporting_mode:'FROM_TO',reports:[]},
        {taskId:102,taskName:'Vacation',reporting_mode:'FROM_TO',reports:slots.map(
          ({id,hours_HHMM,hours,comment,reporting_from,from,to})=>({id,hours_HHMM,hours,comment,reporting_from,from,to}))}])
    }
    assert.ok(url.includes('/log_work/'))
    const {date,workLogs}=JSON.parse(options.body)
    writes.push(date)
    saved.set(date,workLogs)
    if(date===dates[1])throw Error('reply lost')
    return Response.json({ok:true})
  }})
  d.load('ipc/hrs').registerHrsIpc()
  const session=await d.invoke('hrs:getSessionKey')
  const add=date=>d.invoke('hrs:logWork',{date,workLogs:[{...row(1),from:'09:00',to:'18:00',hours_HHMM:'09:00',
    taskId:102,hours:9,comment:'חופש'}]},{session,before:[]})
  for(const date of dates)assert.equal(await add(date),true)
  for(const date of dates)await assert.rejects(add(date),/DAY_CHANGED/)
  assert.deepEqual(writes,dates)
})

test('a day is saved when its hours stand on their tasks, also after a lost answer, and an unclear save is never sent twice', async () => {
  for (const scenario of ['hourly','no-mode','timed','changed','extra','lost-before','ambiguous']) {
    const original = row(2)
    let day = [original], posts = 0
    const d = desktop({fetch:async(url,opts)=>{
      if(url.includes('getReports')) return Response.json({days:[{date,reports:day}]})
      if(url.includes('user_work_logs')) return Response.json(scenario==='no-mode'?[]:
        [{taskId:101, reporting_mode:scenario==='timed'?'FROM_TO':'HOURLY'}])
      assert.ok(url.includes('log_work'))
      posts++
      const sent=JSON.parse(opts.body).workLogs[1]
      if(scenario==='lost-before') throw Error('Connection failed')
      const duration = {...sent,from:null,to:null}
      if(scenario==='changed') duration.comment='Not what was sent'
      day = [duration,original]
      if(scenario==='extra') day.push(row(3))
      if(scenario==='ambiguous') day.push({...duration})
      if(scenario==='hourly') throw Error('Connection lost after commit')
      return Response.json({ok:true})
    }})
    d.load('ipc/hrs').registerHrsIpc()
    const session=await d.invoke('hrs:getSessionKey')
    const input={...row(1),from:'09:00',to:'18:00',hours:9,hours_HHMM:'09:00',comment:'חופש'}
    const post=()=>d.invoke('hrs:logWork',{date,workLogs:[original,input]},{session,before:[original]})
    const refused={extra:/HRS_DIFFERENT/,ambiguous:/HRS_DIFFERENT/,'lost-before':/HRS_NOT_SAVED/}[scenario]
    if(refused) await assert.rejects(post(),refused,scenario)
    else{
      assert.equal(await post(),true,scenario)
      await assert.rejects(post(),/DAY_CHANGED|did not send the times/,scenario)
    }
    assert.equal(posts,1)
  }
})

test('an existing hourly row survives a mixed-day append; duplicate hours and invented blank slots never reach POST',async()=>{
  const old={...row(1),from:'',to:''}
  let day=[old],posts=0
  const d=desktop({fetch:async(url,opts)=>{
    if(url.includes('getReports'))return Response.json({days:[{date,reports:day}]})
    if(url.includes('user_work_logs'))return Response.json([{taskId:101,reporting_mode:'HOURLY'}])
    assert.ok(url.includes('log_work'))
    posts++
    day=JSON.parse(opts.body).workLogs
    return Response.json({success:true})
  }})
  d.load('ipc/hrs').registerHrsIpc()
  const session=await d.invoke('hrs:getSessionKey')
  const append=r=>d.invoke('hrs:logWork',{date,workLogs:[old,r]},{session,before:[old]})
  await assert.rejects(append(row(1)),/already reported/)
  await assert.rejects(append({...row(2),from:'',to:''}),/did not send the times/)
  assert.equal(posts,0)
  assert.equal(await append(row(2)),true)
  assert.deepEqual(day,[old,row(2)])
  assert.equal(posts,1)
})

test('reject login pages, verify ambiguous commits, invalidate employee reports and isolate logins', async () => {
  let rows = [], mode = 'html', writes = 0, employeeReads = 0, network = 0, role = 'employee', flipDuringRead = false
  const d = desktop({ fetch: async (url, options) => {
    network++
    if (url.includes('edithoursreport')) {
      if (flipDuringRead) role = 'employee'
      else employeeReads++
      return new Response('<table id="result_list"><tbody></tbody></table>')
    }
    const login = () => new Response('<html>login</html>', { headers: { 'Content-Type':'text/html' } })
    if (url.includes('user_work_logs')) return mode === 'html' ? login() : Response.json([d.user])
    if (url.includes('getReports')) return Response.json({ days: [{ date, reports: rows }] })
    assert.ok(url.includes('log_work'))
    assert.equal(options.redirect, 'manual')
    writes++
    if (mode === 'html') return login()
    if (mode === 'committed') rows = JSON.parse(options.body).workLogs
    throw Error('Lost reply')
  } })
  d.load('ipc/hrs').registerHrsIpc(undefined, undefined, async () => {
    if (role !== 'manager') throw Error('Only managers can edit the Jira Sprint Board.')
  })
  const managerOnly = error => {
    assert.match(error.message, /Employee data is available to managers only/)
    assert.doesNotMatch(error.message, /Jira/)
    return true
  }
  const networkBeforeDenied = network
  await assert.rejects(d.invoke('hrs:getEmployees'), managerOnly)
  await assert.rejects(d.invoke('hrs:getEmployeeHoursReport', { employeeId:'123', fromDate:date, toDate:date }), managerOnly)
  assert.equal(network, networkBeforeDenied)
  role = 'manager'
  const session = await d.invoke('hrs:getSessionKey')
  assert.ok(!session.includes(d.user))
  const add = () => d.invoke('hrs:logWork', { date, workLogs:[row(1)] }, { session, before:[] })
  await assert.rejects(add(), /AUTH_REQUIRED/)
  mode = 'lost'
  await assert.rejects(add(), /HRS_NOT_SAVED/)
  const report = () => d.invoke('hrs:getEmployeeHoursReport', { employeeId:'123', fromDate:date, toDate:date })
  assert.ok(Date.parse((await report()).fetchedAt))
  await report()
  assert.equal(employeeReads, 1)
  // Role flips to employee after caching: nothing is served from cache and nothing is fetched.
  role = 'employee'
  const networkAfterCaching = network
  await assert.rejects(report(), managerOnly)
  await assert.rejects(d.invoke('hrs:getEmployees'), managerOnly)
  assert.equal(network, networkAfterCaching)
  // Role flips while a manager's read is in flight: the fetched result is withheld.
  role = 'manager'
  flipDuringRead = true
  await assert.rejects(d.invoke('hrs:getEmployeeHoursReport', { employeeId:'124', fromDate:date, toDate:date }), managerOnly)
  assert.ok(network > networkAfterCaching)
  assert.equal(role, 'employee')
  flipDuringRead = false
  role = 'manager'
  assert.equal(employeeReads, 1)
  mode = 'committed'
  assert.equal(await add(), true)
  await report()
  assert.equal(employeeReads, 2)
  assert.deepEqual(await d.invoke('hrs:getWorkLogs', date), ['fixture-one'])
  d.user = 'fixture-two'
  assert.deepEqual(await d.invoke('hrs:getWorkLogs', date), ['fixture-two'])
  await assert.rejects(add(), /sign-in changed/)
  assert.equal(writes, 3)
})

test('the mark of a person stays the same from one HRS sign-in to the next, and nobody is named by a first name', async () => {
  let name = 'dana@example.invalid', status = 200, asked = 0
  const d = desktop({ fetch: async url => {
    assert.match(String(url), /\/admin\/$/)
    asked++
    return new Response(`<div id="user-tools">Welcome, <strong>${name}</strong>.</div>`, { status })
  } })
  d.load('ipc/hrs').registerHrsIpc()
  const mark = async () => d.invoke('hrs:getSessionUser', await d.invoke('hrs:getSessionKey'))
  const dana = await mark(), before = await d.invoke('hrs:getSessionKey')
  assert.match(dana, /^[0-9a-f]{16}$/)
  assert.equal(await mark(), dana)
  assert.equal(asked, 1)
  d.user = 'second'
  name = 'Dana@Example.invalid'
  assert.equal(await mark(), dana)
  assert.equal(await d.invoke('hrs:getSessionUser', before), '')
  d.user = 'third'
  name = 'noam@example.invalid'
  assert.match(await mark(), /^[0-9a-f]{16}$/)
  assert.notEqual(await mark(), dana)
  // Without a first name HRS shows the user name, which need not be an address.
  d.user = 'user name'
  name = 'dana.example'
  assert.match(await mark(), /^[0-9a-f]{16}$/)
  for (const first of ['Dana', 'D.', 'J.R.', 'Dana Example', 'דנה']) {
    d.user = 'greeted as ' + encodeURIComponent(first)
    name = first
    assert.equal(await mark(), '', first)
  }
  // HRS that does not answer is asked again.
  d.user = 'fifth'
  name = 'dana@example.invalid'
  status = 503
  assert.equal(await mark(), '')
  status = 200
  assert.equal(await mark(), dana)
})

test('calendar survives 401 Hebrew meetings and 4001 characters; passwords are write-only, migrated or ephemeral', async () => {
  const d = desktop()
  d.load('ipc/preferences').registerPreferencesIpc()
  d.stores['hrs-preferences'].preferences = { meetingsUsername:'a', meetingsPassword:'old-secret', reportWorkLogsCache:{ old:true } }
  const migrated = await d.invoke('app:getPreferences')
  assert.equal(migrated.meetingsHasPassword, true)
  assert.equal(migrated.meetingsPassword, undefined)
  assert.equal(migrated.reportWorkLogsCache, undefined)
  assert.equal(await d.load('app/preferences').calendarPassword('a'), 'old-secret')
  d.vaultAvailable = false
  const result = await d.invoke('app:setPreferences', { meetingsUsername:'b', meetingsPassword:' temporary-secret ' })
  assert.equal(result.meetingsPasswordTemporary, true)
  assert.equal(await d.load('app/preferences').calendarPassword('b'), ' temporary-secret ')
  assert.equal(await d.load('app/preferences').calendarPassword('a'), null)
  const entry = { subject:'שיחה', participants:'א'.repeat(4001), startTime:'09:00', endTime:'10:30', attendanceCount:1100 }
  const cache = { '2026-11': { updatedAt:new Date().toISOString(), meetings: Array(401).fill(entry) } }
  await assert.rejects(d.invoke('app:setPreferences', { meetingsCache:cache, meetingsCacheOwner:'a' }), /account changed/)
  await d.invoke('app:setPreferences', { meetingsCache:cache, meetingsCacheOwner:'b' })
  const saved = await d.invoke('app:getPreferences')
  assert.equal(saved.meetingsCache['2026-11'].meetings.length, 401)
  assert.equal(saved.meetingsCache['2026-11'].meetings[400].participants, entry.participants)
  assert.equal(d.stores['hrs-preferences'].preferences.meetingsCache, undefined)
  assert.doesNotMatch(JSON.stringify([saved, d.stores]), /secret/)
  entry.participants = 'א'.repeat(20001)
  await assert.rejects(async () => d.invoke('app:setPreferences', { meetingsCache:cache, meetingsCacheOwner:'b' }))
  const prefs = await d.invoke('app:setPreferences', { reminderEnabled:false })
  assert.equal(prefs.reminderEnabled, false)
  assert.equal(prefs.meetingsCache['2026-11'].meetings.length, 401)
})

test('legacy secret migration waits for protected storage; fixtures never load the OS keychain', async () => {
  for (const secure of [false,true]) {
    const d = desktop()
    d.vaultAvailable = false
    d.encryptionAvailable = secure
    d.load('ipc/preferences').registerPreferencesIpc()
    const prefs = d.stores['hrs-preferences']
    prefs.preferences = { meetingsUsername:'a', meetingsPassword:'legacy-password' }
    const status = await d.invoke('app:getPreferences')
    assert.equal(status.meetingsPasswordTemporary, !secure)
    assert.equal(status.meetingsHasPassword, true)
    assert.equal(status.meetingsPassword, undefined)
    assert.equal(prefs.preferences.meetingsPassword, secure ? undefined : 'legacy-password')
    assert.equal(await d.load('app/preferences').calendarPassword('a'), 'legacy-password')
    await d.invoke('app:setPreferences', { meetingsUsername:'', meetingsPassword:'' })
    assert.doesNotMatch(JSON.stringify(d.stores), /legacy-password/)
  }
  const d = desktop({offline:true})
  d.encryptionAvailable = true
  d.load('ipc/preferences').registerPreferencesIpc()
  const status = await d.invoke('app:setPreferences', { meetingsUsername:'fixture', meetingsPassword:'e2e-plaintext' })
  assert.equal(status.meetingsPasswordTemporary, true)
  assert.equal(d.keychainCalls, 0)
  assert.doesNotMatch(JSON.stringify(d.stores), /e2e-plaintext/)
})

test('an old file that another program holds does not stop the start, and the next start cleans it', () => {
  const d = desktop(), { discardLegacyHrsTokens } = d.load('hrs/config')
  Object.assign(d.stores, { 'hrs-config': { customAuth: 'old' }, 'hrs-auth': { customAuth: 'old', cookies: 'old', kept: 1 } })
  d.held = 'hrs-config'
  discardLegacyHrsTokens()
  assert.deepEqual(d.stores, { 'hrs-config': { customAuth: 'old' }, 'hrs-auth': { kept: 1 } })
  d.held = null
  discardLegacyHrsTokens()
  assert.deepEqual(d.stores['hrs-config'], {})
})

test('missing or ambiguous details block a write; matching details allow one exact replacement', async () => {
  const original = row(1)
  const summary = { ...original, from: undefined, to: undefined }
  let reports = [summary], details = [], writes = 0
  const d = desktop({ fetch: async (url, options) => {
    if (url.includes('user_work_logs')) return Response.json(details)
    if (url.includes('getReports')) return Response.json({ days:[{date,reports}] })
    assert.ok(url.includes('log_work'))
    writes++
    reports = JSON.parse(options.body).workLogs
    return Response.json({ success:true })
  } })
  d.load('ipc/hrs').registerHrsIpc()
  const session = await d.invoke('hrs:getSessionKey')
  const save = () => d.invoke('hrs:logWork', { date, workLogs: [original, row(2)] }, { before:[original], session })
  await assert.rejects(save(), /did not send the times/)
  details = [original, { ...original, from:'13:00', to:'14:00' }]
  await assert.rejects(save(), /did not send the times/)
  assert.equal(writes, 0)
  details = [original]
  assert.equal(await save(), true)
  assert.equal(writes, 1)
})

test('cancel and reload close Duo input without approving, and release the run on close', async () => {
  const d = desktop({ offline: true })
  d.load('ipc/meetings').registerMeetingsIpc()
  for (const cancel of [() => d.invoke('meetings:cancel'), () => d.sender.emit('did-start-navigation', {}, 'url', false, true)]) {
    d.child = undefined
    const result = d.invoke('meetings:run', { browser:'chrome', password:'' })
    while (!d.child) await new Promise(setImmediate)
    d.child.stderr.write('__HRS_DUO_ACTION_REQUIRED__\n')
    const rejected = assert.rejects(result, /cancelled/)
    await cancel()
    assert.equal(d.child.stdin.writableEnded, true)
    assert.equal(d.child.stdin.readableLength, 0)
    d.child.emit('close', 1)
    await rejected
    assert.equal(d.sender.listenerCount('destroyed'), 0)
  }
})

test('cancelled export uses a parent only when a window is focused and does not write', async () => {
  const d = desktop()
  d.load('ipc/export').registerExportIpc()
  assert.equal(await d.invoke('app:saveExport', { defaultPath:'fixture', content:'example', format:'csv' }), null)
  assert.equal(d.dialogArgs.length, 1)
  assert.equal(d.dialogArgs[0].defaultPath, 'fixture')
  d.focused = {}
  assert.equal(await d.invoke('app:exportPdf', { defaultPath:'fixture', html:'<p>example</p>' }), null)
  assert.equal(d.dialogArgs.length, 2)
  assert.equal(d.dialogArgs[0], d.focused)
})

test('the realtime adapter preserves protocols, binary mode and event payloads without opening a socket', () => {
  const d = desktop()
  const { RealtimeTransport } = d.load('supabase/realtimeTransport')
  const client = new RealtimeTransport(new URL('wss://fixture.invalid/'), ['protocol'])
  assert.equal(d.socket.url, 'wss://fixture.invalid/')
  assert.deepEqual(d.socket.protocols, ['protocol'])
  client.binaryType = 'arraybuffer'
  assert.equal(d.socket.binaryType, 'arraybuffer')
  const seen = []
  client.onopen = ev => seen.push(ev.type)
  client.onmessage = ev => seen.push(ev.data)
  client.onclose = ev => seen.push([ev.code, ev.reason, ev.wasClean])
  client.addEventListener('error', ev => seen.push(ev.message))
  d.socket.onopen()
  d.socket.onmessage({ data: 'message' })
  d.socket.onerror({ message: 'error' })
  client.send('hello')
  assert.equal(d.socket.sent, 'hello')
  client.close(1000, 'done')
  assert.deepEqual(seen, ['open', 'message', 'error', [1000, 'done', true]])
})

test('notification IPC distinguishes OS acceptance and failure', async () => {
  const d = desktop()
  d.load('ipc/notifications').registerNotificationIpc()
  const payload = {title:'Reminder',body:'Fixture'}
  assert.equal(await d.invoke('app:notify', payload), true)
  d.notification = 'failed'
  assert.equal(await d.invoke('app:notify', payload), false)
})

// Load these exact declarations without evaluating app.whenReady() or any
// production event handlers. No system updater or window is instantiated.
function lifecycleHarness() {
  const source = ts.createSourceFile('main.ts', readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true)
  const names = ['checkForUpdatesNow', 'attachRendererLogging', 'emitUpdaterError']
  const declarations = source.statements.filter(node => ts.isFunctionDeclaration(node) && names.includes(node.name?.text))
  assert.equal(declarations.length, names.length)
  const js = ts.transpileModule(declarations.map(node => node.getText(source)).join('\n'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 }
  }).outputText
  return new Function('EventEmitter', `
    const logError = () => {}, logInfo = () => {}
    let trayRecoveryAttempted = false, trayRecoveryStopped = false, isQuitting = false
    let reloads = 0, hides = 0, checks = 0, updateCheckInFlight = null
    let latestUpdateState = {state: 'downloading'}, downloadStarted = false
    const appUpdater = {checkForUpdates: () => { checks++ }}
    const trayWindow = {
      isDestroyed: () => false, hide: () => { hides++ },
      webContents: Object.assign(new EventEmitter(), { reload: () => { reloads++ } })
    }
    const tray = { setToolTip() {} }
    ${js}
    attachRendererLogging(trayWindow, 'tray')
    return {
      crash: () => trayWindow.webContents.emit('render-process-gone', {}, { reason: 'crashed' }),
      state: () => ({ reloads, hides, checks, trayRecoveryStopped }),
      check: checkForUpdatesNow,
      ready: () => { latestUpdateState = {state:'ready'}; emitUpdaterError(Error('late error')) }
    }
  `)(EventEmitter)
}

test('tray reloads once and stays closed on a repeat crash; periodic checks preserve ready/download state', async () => {
  const life = lifecycleHarness()
  life.crash()
  assert.deepEqual(life.state(), {reloads:1,hides:0,checks:0,trayRecoveryStopped:false})
  life.crash()
  assert.deepEqual(life.state(), {reloads:1,hides:1,checks:0,trayRecoveryStopped:true})
  assert.equal(await life.check(), null)
  life.ready()
  assert.equal(await life.check(), null)
  assert.equal(life.state().checks, 0)
})

test('published Mac release without a native feed offers the official matching DMG only', () => {
  const {parsePublishedMacRelease, announcementFor, officialMacInstaller, safeMacReleaseLink} = desktop().load('macReleaseDiscovery')
  const version = '1.0.23', link = officialMacInstaller(version, 'arm64')
  const release = parsePublishedMacRelease({ draft:false, prerelease:false, tag_name:'v' + version,
    html_url:'https://github.com/Commit-Data-BI-Team/hrs-desktop/releases/tag/v' + version,
    assets:[{ name:link.split('/').pop(), size:1, state:'uploaded', browser_download_url:link }] }, 'arm64')
  assert.equal(release.hasNativeChannel, false)
  assert.equal(announcementFor(release, '1.0.22', []).manualInstallUrl, link)
  assert.equal(announcementFor(release, version, []).state, 'idle')
  assert.equal(safeMacReleaseLink(link, version, 'x64'), false)
  assert.equal(safeMacReleaseLink(link + '?redirect=other', version, 'arm64'), false)
})
