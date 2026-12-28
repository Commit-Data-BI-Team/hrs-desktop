import { expect, test } from '@playwright/test'
import { EventEmitter } from 'node:events'
import { mainProcess, ORIGIN, page, signInWindow } from './main-process'

// HRS is down for a moment, or it ends the sign-in. Both answer with a web page, and only one of them is a reason to sign in again.

const DAY = '2026-11-08'
const row = { id: 1, taskId: 101, hours: 1, hours_HHMM: '01:00', from: '09:00', to: '10:00', comment: 'Prepared the plan', reporting_from: 'OFFICE', notSaved: true }
const errorPages = [500, 502, 503, 504]

/** HRS with one day. `answer` decides about the request; without a word from it HRS works. */
function hrs(answer: (path: string, body?: any) => Response | void = () => {}, key: string | null = 'invented-key-0123456789', electron = {}) {
  const days: Record<string, any[]> = {}, posts: any[] = []
  const app = mainProcess('ipc/hrs', {
    key, electron,
    hrs: (path, body) => {
      if (path === '/api/log_work/') posts.push(body)
      const said = answer(path, body)
      if (path === '/api/log_work/' && said?.headers.get('x-kept') !== 'no') days[body.date] = body.workLogs.map((log: any) => ({ ...log, notSaved: undefined }))
      if (said) return said
      if (path.startsWith('/api/getReports/')) {
        const date = new URLSearchParams(path.split('?')[1]).get('startDate')!
        return Response.json({ days: [{ date, reports: days[date] ?? [] }] })
      }
      return Response.json([])
    }
  })
  app.exports.registerHrsIpc(async () => true)
  const save = async () => app.invoke('hrs:logWork', { date: DAY, workLogs: [row] }, { session: await app.invoke('hrs:getSessionKey'), before: [] })
  return { ...app, days, posts, save }
}

test('a report that HRS keeps although it answers with an error page counts as saved, and is sent once', async () => {
  for (const status of errorPages) {
    const { save, posts, days } = hrs(path => (path === '/api/log_work/' ? page(status) : undefined))
    expect(await save(), String(status)).toBe(true)
    expect(posts).toHaveLength(1)
    expect(days[DAY]).toHaveLength(1)
  }
})

test('a report that HRS did not keep behind an error page is neither called saved nor sent again', async () => {
  const lost = () => new Response('<html>502</html>', { status: 502, headers: { 'content-type': 'text/html', 'x-kept': 'no' } })
  const { save, posts } = hrs(path => (path === '/api/log_work/' ? lost() : undefined))
  await expect(save()).rejects.toThrow('HRS_NOT_SAVED: HRS answered with error 502. The day is as it was. Try again.')
  expect(posts).toHaveLength(1)
})

test('a report that HRS refuses in a good sign-in asks for another try, and only an ended one for a new sign-in', async () => {
  for (const [asked, says] of [[200, 'HRS did not accept the report. Nothing was saved. Try again.'], [401, 'AUTH_REQUIRED'], [503, 'AUTH_REQUIRED']] as const) {
    let refuses = true, keys = 0
    const refusal = () => Response.json({ detail: 'Invented' }, { status: 403, headers: { 'x-kept': 'no' } })
    const { save, posts, days } = hrs(path => path === '/api/log_work/' && refuses ? refusal()
      : path.startsWith('/api/user_work_logs/') && asked !== 200 ? page(asked) : undefined, 'invented-key-0123456789', { BrowserWindow: class {
      webContents = Object.assign(new EventEmitter(), { getURL: () => ORIGIN + '/admin/', executeJavaScript: async () => { keys++; return 'invented-key-0123456789' } })
      async loadURL() { this.webContents.emit('did-finish-load') }
      close() {}
    } })
    await expect(save(), String(asked)).rejects.toThrow(says)
    expect([posts.length, keys]).toEqual([1, 1])
    refuses = false
    // The next press reads the key anew.
    expect(await save(), String(asked)).toBe(true)
    expect([posts.length, keys, days[DAY].length]).toEqual([2, 2, 1])
  }
})

test('an error page of HRS says nothing about the sign-in, a login page does', async () => {
  const check = (answer: () => Response) => hrs(path => (path.startsWith('/api/user_work_logs/') ? answer() : undefined)).invoke('hrs:checkSession')
  for (const status of errorPages) await expect(check(() => page(status)), String(status)).rejects.toThrow('HRS_TEMPORARY_UNAVAILABLE')
  expect(await check(() => page(200, '<form action="/admin/login/"></form>'))).toBe(false)
  expect(await check(() => new Response(null, { status: 302, headers: { location: '/admin/login/' } }))).toBe(false)
  for (const status of [401, 403]) expect(await check(() => Response.json({}, { status })), String(status)).toBe(false)
  expect(await check(() => Response.json([]))).toBe(true)
})

test('when only the page with the key does not come, HRS itself is asked whether the sign-in is over', async () => {
  // The page came without a key: an error page.
  const down = hrs(() => {}, null)
  await expect(down.invoke('hrs:getReports', DAY, DAY)).rejects.toThrow('HRS is not available at the moment.')
  await expect(down.save()).rejects.toThrow('HRS is not available at the moment.')
  expect(down.posts).toHaveLength(0)
  const ended = hrs(path => (path.startsWith('/api/user_work_logs/') ? page(401) : undefined), null)
  await expect(ended.invoke('hrs:getReports', DAY, DAY)).rejects.toThrow('AUTH_REQUIRED')
})

test('the hidden window for the key does not wait on the sign-in page of HRS', async () => {
  let gone = false, waits = true
  class SignInPage {
    webContents = Object.assign(new EventEmitter(), { getURL: () => ORIGIN + '/admin/login/?next=/admin/reactuserreporting/', executeJavaScript: async () => null })
    async loadURL() { this.webContents.emit('did-navigate'); waits = !gone }
    close() { gone = true }
  }
  // Only the answer of HRS itself says that the sign-in is over.
  for (const [status, says] of [[401, 'AUTH_REQUIRED'], [200, 'HRS is not available at the moment.']] as const) {
    gone = false
    const app = hrs(path => (path.startsWith('/api/user_work_logs/') ? (status === 200 ? Response.json([]) : page(status)) : undefined), null, { BrowserWindow: SignInPage })
    await expect(app.invoke('hrs:getReports', DAY, DAY)).rejects.toThrow(says)
    expect(waits).toBe(false)
  }
})

// The sign-in window. While it works by itself the tray has only "Approve the sign-in on your phone", so it must always come to an end.
const LOGIN = { has: 'login' } as const, PHONE = { path: '/duo/', has: 'nothing' } as const

test('the saved password is sent once, and the approval on the phone signs in', async () => {
  const hrs = signInWindow(form => (form ? PHONE : LOGIN)), opened = hrs.open('by itself')
  await hrs.pass(5)
  expect(hrs.sent).toEqual([{ username: 'dana@example.invalid', password: 'invented' }])
  expect(hrs.windows[0].visible).toBe(false)
  hrs.enter()
  await hrs.pass(1)
  expect(opened.end).toBe('signed in')
  expect(hrs.windows[0].gone).toBe(true)
})

test('an HRS that does not answer the sign-in ends the wait at once', async () => {
  for (const [name, answer] of Object.entries({
    'an error page': { status: 502, has: 'nothing' }, 'an error page with a search field': { status: 503, has: 'code' },
    'no connection': { fails: -106 }, 'a page without a form': { has: 'nothing' }
  } as const)) {
    const hrs = signInWindow(() => answer), opened = hrs.open('by itself')
    await hrs.pass(1)
    expect(opened.end, name).toBe('away')
    expect(hrs.windows[0].gone, name).toBe(true)
    expect(hrs.sent, name).toHaveLength(0)
  }
  const silent = signInWindow(() => new Promise(() => {})), waits = silent.open('by itself')
  await silent.pass(31)
  expect(waits.end).toBe('away')
  // The form had been sent, so a request may be on the phone: another word, after which nothing is sent again by itself.
  for (const answer of [{ status: 504, has: 'nothing' }, { fails: -324 }] as const) {
    const hrs = signInWindow(form => (form ? answer : LOGIN)), opened = hrs.open('by itself')
    await hrs.pass(1)
    expect(opened.end).toBe('cut')
    expect(hrs.windows[0].gone).toBe(true)
  }
})

test('a sign-in that only takes long is not given up before an approval has run out', async () => {
  // HRS has answered, but something that belongs to its page comes late.
  const slow = signInWindow(form => (form ? PHONE : { ...LOGIN, slow: 70 })), late = slow.open('by itself')
  await slow.pass(69)
  expect(late.end).toBeNull()
  await slow.pass(30)
  expect(slow.sent).toHaveLength(1)
  slow.enter()
  await slow.pass(1)
  expect(late.end).toBe('signed in')
  const never = signInWindow(() => ({ ...LOGIN, slow: 900 })), waits = never.open('by itself')
  await never.pass(151)
  expect(waits.end).toBe('away')
  // The form was sent, but the window never says so.
  for (const approved of [true, false]) {
    const mute = signInWindow(form => (form ? new Promise(() => {}) : { ...LOGIN, mute: true })), unknown = mute.open('by itself')
    await mute.pass(50)
    expect(unknown.end).toBeNull()
    if (approved) mute.enter()
    await mute.pass(101)
    expect(unknown.end).toBe(approved ? 'signed in' : 'late')
    expect(mute.sent).toHaveLength(1)
  }
})

test('a refused password is told at once, is not sent again, and the window stays for typing', async () => {
  const hrs = signInWindow(async (form, after) => { if (form) await after(3); return LOGIN }), opened = hrs.open('by itself')
  await hrs.pass(4)
  expect(opened.end).toBe('refused')
  // The tray listens to the same window, however long somebody types, and even when a second press opens it "again".
  const typed = hrs.open('by hand'), pressed = hrs.open('by hand')
  await hrs.pass(900)
  expect(hrs.windows).toHaveLength(1)
  expect(hrs.windows[0]).toMatchObject({ gone: false, visible: true })
  expect(typed.end).toBeNull()
  hrs.enter()
  await hrs.pass(1)
  expect([typed.end, pressed.end]).toEqual(['signed in', 'signed in'])
  expect(hrs.sent).toHaveLength(1)
})

test('a request that was declined or ran out is told as such, not as a wrong password', async () => {
  const back = signInWindow(async (form, after) => { if (form) await after(60); return LOGIN }), opened = back.open('by itself')
  await back.pass(61)
  expect(opened.end).toBe('late')
  expect(back.windows[0].gone).toBe(true)
  const never = signInWindow(form => (form ? PHONE : LOGIN)), waits = never.open('by itself')
  await never.pass(140)
  expect(waits.end).toBeNull()
  await never.pass(11)
  expect(waits.end).toBe('late')
})

test('another step of HRS is for a person, who has the time that an approval has', async () => {
  for (const [seconds, end] of [[149, 'signed in'], [151, 'late']] as const) {
    const hrs = signInWindow(form => (form ? { path: '/admin/login/code/', has: 'code' } : LOGIN)), opened = hrs.open('by itself')
    await hrs.pass(seconds)
    expect(hrs.windows[0].visible).toBe(true)
    if (end === 'signed in') hrs.enter()
    await hrs.pass(1)
    expect(opened.end).toBe(end)
  }
})

test('a window that was closed says so, and one that a person opened is never closed by the app', async () => {
  const hrs = signInWindow(form => (form ? PHONE : LOGIN)), opened = hrs.open('by itself')
  await hrs.pass(15)
  expect(hrs.windows[0].visible).toBe(true)
  hrs.windows[0].close()
  await hrs.pass(1)
  expect(opened.end).toBe('Login cancelled')
  for (const answer of [LOGIN, { status: 502, has: 'nothing' }, { fails: -106 }] as const) {
    const own = signInWindow(() => answer), typed = own.open('by hand')
    await own.pass(3600)
    expect(typed.end).toBeNull()
    expect(own.windows[0].gone).toBe(false)
    expect(own.sent).toHaveLength(0)
  }
})

const login = (name: string) => '<div id="user-tools">Welcome, <strong>' + name + '</strong></div>'
test('the tray gets the reason, and by hand only the saved user counts as the same person', async () => {
  const answer = async (opened: () => Promise<boolean>, byHand?: boolean, who = 'dana@example.invalid') => {
    const app = mainProcess('ipc/hrs', { stores: { 'hrs-credentials': { username: 'dana@example.invalid' } }, hrs: () => page(200, login(who)) })
    // Whoever signs in gets a session of their own.
    app.exports.registerHrsIpc(() => opened().then(in_ => { app.world.user = 'two'; return in_ }))
    await app.invoke('hrs:setCredentials', 'dana@example.invalid', 'invented')
    return app.invoke('hrs:autoLogin', byHand)
  }
  const ends = (why: string) => () => Promise.reject(Error(why)), done = async () => true
  for (const why of ['refused', 'late', 'away', 'cut']) expect(await answer(ends(why))).toBe(why)
  expect(await answer(ends('Login cancelled'))).toBe('closed')
  expect(await answer(done)).toBe(true)
  expect(await answer(done, false, 'noa@example.invalid')).toBe('other')
  expect(await answer(done, true)).toBe(true)
  expect(await answer(done, true, 'dana')).toBe(true)
  for (const who of ['noa@example.invalid', 'Noa Example']) expect(await answer(done, true, who), who).toBe('other')
})

test('nothing is sent to the phone while nobody is at the computer, unless somebody presses', async () => {
  const signIn = async (state: string, touched: number, ...how: boolean[]) => {
    let windows = 0
    const app = mainProcess('ipc/hrs', { hrs: () => page(200, login('dana@example.invalid')), electron: {
      powerMonitor: { getSystemIdleState: (limit: number) => state === 'active' && touched >= limit ? 'idle' : state }
    } })
    app.exports.registerHrsIpc(async () => { windows++; return true })
    await app.invoke('hrs:setCredentials', 'dana@example.invalid', 'invented')
    return [await app.invoke('hrs:autoLogin', ...how), windows]
  }
  // Seconds since the last touch. A display that is only switched off says nothing by itself.
  for (const [state, touched] of [['locked', 5], ['active', 600]] as const) {
    expect(await signIn(state, touched), state).toEqual(['absent', 0])
    expect(await signIn(state, touched, false, true), state).toEqual([true, 1])
    expect(await signIn(state, touched, true), state).toEqual([true, 1])
  }
  for (const [state, touched] of [['active', 599], ['unknown', 5]] as const) expect(await signIn(state, touched), state).toEqual([true, 1])
  // Nor while somebody types in the window of HRS.
  const hrs = signInWindow(() => LOGIN), typed = hrs.open('by hand')
  await hrs.pass(5)
  const asked = hrs.open('by itself')
  await hrs.pass(5)
  expect([asked.end, typed.end]).toEqual(['absent', null])
  expect([hrs.windows.length, hrs.sent.length]).toEqual([1, 0])
})

test('hours never go into the record of the one before after another HRS user was saved', async () => {
  const dana = 'dana.c@example.invalid', noa = 'noa@example.invalid', noam = 'noam@example.invalid'
  // How HRS greets who is signed in ('' when it does not answer), who was saved so far, who is saved now, and whether the sign-in stays.
  for (const [greeting, before, now, stays] of [
    [dana, null, dana, true], [dana, dana, ' Dana.C@Example.invalid', true], [dana, dana, 'dana.c', true], ['dana.c', dana, dana, true],
    [dana, dana, noam, false], ['dana.c', noam, noam, false], [dana, noam, noam, false], [noa, null, noam, false],
    // A first name alone. Somebody else may have signed in by hand while Dana was saved, or removed the saved sign-in first.
    ['Dana', dana, dana, true], ['Dana', null, dana, true], ['Dana', dana, noam, false], ['Noam', dana, dana, false], ['Dana', null, noam, false],
    ['Noa', noa, noam, false], ['', dana, dana, true], ['', dana, noam, false], ['', null, noam, false]
  ] as const) {
    const app = hrs(path => (path === '/admin/' ? (greeting ? page(200, login(greeting)) : page(503)) : undefined)), what = [greeting, before, now].join(', ')
    if (before) app.world.stores['hrs-credentials'].username = before
    const session = await app.invoke('hrs:getSessionKey')
    await app.invoke('hrs:setCredentials', now, 'invented')
    const save = app.invoke('hrs:logWork', { date: DAY, workLogs: [row] }, { session, before: [] })
    if (stays) expect(await save, what).toBe(true)
    else await expect(save, what).rejects.toThrow('AUTH_REQUIRED')
    expect(app.posts, what).toHaveLength(stays ? 1 : 0)
  }
})

test('a removed sign-in is forgotten, and a keychain that keeps the password is no removal', async () => {
  for (const refuses of [false, true]) {
    const app = mainProcess('hrs/credentials', refuses ? { keychain: { deletePassword: async () => { throw Error('User interaction is not allowed.') } } } : {})
    await app.exports.setHrsCredentials('dana@example.invalid', 'invented')
    expect(await app.exports.getHrsCredentials()).toMatchObject({ username: 'dana@example.invalid', password: 'invented' })
    expect(await app.exports.clearHrsCredentials()).toBe(!refuses)
    expect(await app.exports.getHrsCredentials()).toMatchObject({ username: null, password: null })
    // The same name typed again does not bring the old password back.
    app.world.stores['hrs-credentials'].username = 'dana@example.invalid'
    expect((await app.exports.getHrsCredentials()).password).toBeNull()
  }
})
