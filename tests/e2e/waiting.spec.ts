import { expect, test } from '@playwright/test'
import { createBringer, pauseAfter, refused, type Waiting } from '../../src/waiting'
import { away } from '../../src/settingsWords'

// What one service has and another one does not have yet is brought by the app itself. Here with a clock that stands still
// until the test moves it, so nothing depends on the day or on how fast the computer is.

const SECOND = 1000, MINUTE = 60 * SECOND

/** `answers`: what the next tries of a thing bring, 'ok' or the text of the error. After the last one everything works. */
function world(things: Record<string, { needs: Waiting['needs']; answers?: string[] }>) {
  let now = 0, alarms: { id: number; at: number; then: () => void }[] = [], ids = 0, running = 0
  const tried: [string, number][] = [], state = { saving: false, most: 0 }
  const waiting = { ...things }
  const bringer = createBringer(() => Object.entries(waiting).map(([id, { needs, answers = [] }]) => ({
    id, needs, bring: async () => {
      state.most = Math.max(state.most, ++running)
      tried.push([id, now / SECOND])
      await Promise.resolve()
      running--
      const answer = answers.shift() ?? 'ok'
      if (answer !== 'ok') throw Error(answer)
      delete waiting[id]
    }
  })), () => state.saving, away, {
    now: () => now,
    wait: (then, ms) => { alarms.push({ id: ++ids, at: now + ms, then }); return ids },
    stop: id => { alarms = alarms.filter(alarm => alarm.id !== id) }
  })
  const settle = () => new Promise(done => setImmediate(done))
  return {
    bringer, waiting, tried, state,
    /** How often each thing was tried. */
    times: (id: string) => tried.filter(([one]) => one === id).map(([, at]) => at),
    async pass(ms: number) {
      const end = now + ms
      for (;;) {
        const next = alarms.filter(alarm => alarm.at <= end).sort((a, b) => a.at - b.at)[0]
        if (!next) break
        alarms = alarms.filter(alarm => alarm !== next)
        now = Math.max(now, next.at)
        next.then()
        await settle()
      }
      now = end
    }
  }
}

test('at the start everything that waits is brought, one after the other and once', async () => {
  const x = world({ day: { needs: ['HRS'] }, copy: { needs: ['Supabase'] }, edit: { needs: ['Jira'] } })
  for (const service of ['HRS', 'Jira', 'Supabase'] as const) x.bringer.anew(service)
  await x.pass(SECOND)
  expect(x.tried.map(([id]) => id)).toEqual(['day', 'copy', 'edit'])
  expect(x.state.most).toBe(1)
  await x.pass(600 * MINUTE)
  expect(x.tried).toHaveLength(3)
})

test('the pauses grow and never end, and nothing is forgotten', async () => {
  const down = Array.from({ length: 40 }, () => 'JIRA 503: down')
  const x = world({ edit: { needs: ['Jira'], answers: down }, day: { needs: ['HRS'], answers: down.map(() => 'HRS did not answer for this day yet.') } })
  x.bringer.anew('Jira')
  await x.pass(3 * 60 * MINUTE)
  const gaps = (id: string) => x.times(id).slice(1).map((at, i) => at - x.times(id)[i])
  expect(gaps('edit')).toEqual([60, 120, 240, 480, 960, 1920, 3600])
  expect(gaps('day').slice(0, 8)).toEqual([1, 2, 4, 8, 16, 32, 64, 128])
  expect(Math.max(...gaps('day'))).toBe(15 * 60)
  expect(Object.keys(x.waiting).sort()).toEqual(['day', 'edit'])
  expect(pauseAfter('HRS', 60)).toBe(15 * MINUTE)
  expect(pauseAfter('Supabase', 60)).toBe(60 * MINUTE)
})

test('a service that is away is asked once in a round, and the others go on', async () => {
  const x = world({
    a: { needs: ['Supabase'], answers: ['Supabase does not answer.'] }, b: { needs: ['Supabase'] }, c: { needs: ['Supabase'] }, edit: { needs: ['Jira'] }
  })
  x.bringer.anew('Jira'); x.bringer.anew('Supabase')
  await x.pass(10 * SECOND)
  expect(x.tried.map(([id]) => id)).toEqual(['a', 'edit'])
  await x.pass(MINUTE)
  expect(x.tried.map(([id]) => id)).toEqual(['a', 'edit', 'b', 'c', 'a'])
})

test('a service that is away holds back only what needs it, whoever found it out', async () => {
  // The deletion asks Supabase whose day it is, before it goes to Jira. Jira works.
  const gone = () => Array(40).fill('Deleted in HRS. Jira deletion not confirmed for DEMO-7 / 12. 0 of 1 Jira deletions confirmed. Supabase does not answer.')
  const x = world({ deletion: { needs: ['Jira', 'HRS', 'Supabase'], answers: gone() }, edit: { needs: ['Jira'] }, copy: { needs: ['Supabase', 'HRS'] } })
  for (const service of ['HRS', 'Jira', 'Supabase'] as const) x.bringer.anew(service)
  await x.pass(SECOND)
  expect(x.tried.map(([id]) => id)).toEqual(['deletion', 'edit'])
  await x.pass(12 * 60 * MINUTE)
  expect(Object.keys(x.waiting)).toEqual(['deletion'])
  // HRS is asked in quick steps. That makes no pause of another service longer.
  const y = world({ day: { needs: ['HRS'], answers: Array(9).fill('HRS returned 503') }, copy: { needs: ['Supabase', 'HRS'] } })
  y.bringer.anew('HRS')
  await y.pass(10 * MINUTE)
  expect(y.waiting).toEqual({})
  expect(y.times('copy')).toHaveLength(1)
})

test('something that Jira answers with an error every time does not keep the others from their turn', async () => {
  const x = world({ bad: { needs: ['Jira'], answers: Array(40).fill('JIRA 500: oops') }, a: { needs: ['Jira'] }, b: { needs: ['Jira'] } })
  x.bringer.anew('Jira')
  await x.pass(5 * MINUTE)
  expect(Object.keys(x.waiting)).toEqual(['bad'])
})

test('a service that is back shortens the pause of what also needs it, and nothing is sent to Jira twice in a minute', async () => {
  const x = world({})
  x.bringer.plan()
  x.waiting.edit = { needs: ['Jira', 'HRS'] }
  x.bringer.plan()
  await x.pass(5 * SECOND)
  x.bringer.anew('HRS')
  await x.pass(50 * SECOND)
  expect(x.tried).toEqual([])
  await x.pass(10 * SECOND)
  expect(x.tried).toHaveLength(1)
})

test('one day that Supabase does not take keeps no other day back', async () => {
  const x = world({ a: { needs: ['Supabase'], answers: ['Ownership review required: two people.', 'Ownership review required: two people.'] }, b: { needs: ['Supabase'] } })
  x.bringer.plan()
  await x.pass(10 * SECOND)
  expect(x.tried.map(([id]) => id)).toEqual(['a', 'b'])
})

test('an opened window or a network that is back shortens the pause to a minute, and opening it again and again asks nothing more', async () => {
  const x = world({ copy: { needs: ['Supabase'], answers: Array(9).fill('fetch failed') } })
  x.bringer.plan()
  await x.pass(16 * MINUTE)
  const before = x.times('copy').length
  for (let i = 0; i < 20; i++) { x.bringer.opened(); await x.pass(SECOND) }
  expect(x.times('copy').length - before).toBeLessThanOrEqual(1)
  const last = x.times('copy').length
  await x.pass(5 * MINUTE)
  x.bringer.opened()
  await x.pass(SECOND)
  expect(x.times('copy').length).toBeGreaterThan(last)
})

test('a service or a sign-in that is back is asked at once, without the old pauses', async () => {
  const x = world({ edit: { needs: ['Jira'], answers: Array(20).fill('JIRA_AUTH_REQUIRED') } })
  x.bringer.anew('Jira')
  await x.pass(40 * MINUTE)
  const before = x.times('edit').length
  x.bringer.anew('Jira')
  await x.pass(SECOND)
  expect(x.times('edit').length).toBe(before + 1)
  await x.pass(MINUTE)
  expect(x.times('edit').length).toBe(before + 2)
})

test('a worklog that Jira did not answer a moment ago is not sent again in the same minute', async () => {
  const x = world({})
  x.bringer.plan()
  x.waiting.edit = { needs: ['Jira'] }
  x.waiting.day = { needs: ['HRS'] }
  x.bringer.plan()
  await x.pass(50 * SECOND)
  expect(x.tried.map(([id]) => id)).toEqual(['day'])
  await x.pass(20 * SECOND)
  expect(x.tried.map(([id]) => id)).toEqual(['day', 'edit'])
})

test('the file with the days that wait is written as soon as it is free, whoever else is away', async () => {
  const x = world({
    list: { needs: ['file'], answers: Array(4).fill("Error invoking remote method 'app:setPendingReportSyncMonths': Error: EBUSY: resource busy or locked") },
    copy: { needs: ['Supabase', 'HRS'], answers: Array(9).fill('Supabase does not answer.') }, day: { needs: ['HRS'], answers: Array(9).fill('HRS returned 503') }
  })
  x.bringer.plan()
  await x.pass(MINUTE)
  expect(x.times('list')).toEqual([0.5, 1.5, 3.5, 7.5, 15.5])
  expect(Object.keys(x.waiting)).toEqual(['copy', 'day'])
  // One that stays locked is asked less and less, and it keeps nobody back.
  const y = world({ list: { needs: ['file'], answers: Array(99).fill('Saving the days that wait timed out after 10000ms') }, copy: { needs: ['Supabase', 'HRS'] } })
  y.bringer.plan()
  await y.pass(60 * MINUTE)
  expect(Object.keys(y.waiting)).toEqual(['list'])
  expect(y.times('copy')).toHaveLength(1)
  expect(y.times('list').length).toBeLessThan(16)
})

test('while somebody saves nothing is brought, and it goes on by itself after that', async () => {
  const x = world({ day: { needs: ['HRS'] } })
  x.state.saving = true
  x.bringer.anew('HRS')
  await x.pass(MINUTE)
  expect(x.tried).toEqual([])
  x.state.saving = false
  await x.pass(3 * SECOND)
  expect(x.tried).toHaveLength(1)
})

test('only what Jira does not do for this account is given up; everything that passes waits', () => {
  for (const no of ['JIRA 403: {"errorMessages":["You do not have permission"]}', 'JIRA 404: gone', 'JIRA 400: {"errors":{"timeLogged":"Time tracking is off."}}',
    'JIRA_WORKLOG_EDIT_PERMISSION_REQUIRED: VDA-7', "Error invoking remote method 'jira:deleteWorklog': Error: JIRA_WORKLOG_DELETE_PERMISSION_REQUIRED: VDA-7",
    'Jira VDA-7 was changed by hand in the meantime, so it stays as it is.', 'JIRA_REPORT_CHANGED: VDA-7', 'JIRA_HAS_HOURS: VDA-7']) expect(refused(Error(no)), no).toBe(true)
  for (const wait of ['JIRA_AUTH_REQUIRED', 'JIRA 401: no', 'JIRA 408: slow', 'JIRA 409: conflict', 'JIRA 429: busy', 'JIRA 500: oops', 'JIRA 503: down', 'JIRA_REQUEST_TIMEOUT', 'fetch failed',
    'JIRA_DELETE_UNCERTAIN: Verify the result before retrying.', 'Reconnect the original Jira account.', 'Connect Jira first.',
    'JIRA 403: The IP address has been rejected because it is not on the allowlist.']) expect(refused(Error(wait)), wait).toBe(false)
})
