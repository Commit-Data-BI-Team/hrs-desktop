import { expect, test as base, type Page } from '@playwright/test'
import dayjs from 'dayjs'
import { buildSync } from 'esbuild'
import { clock } from '../../src/clock'
import { createMonths } from '../../src/months'
import { recentMonths } from '../../src/personalInsights'
import { onPhone, phoneTest as anyPhone } from './phone-look'
import { button, days, lastMonth, month, pickDay, preview, row, run, smart, tab, workdays, type Ctx } from './saving-app'
import { hiddenTest as test } from './hidden-screens'

const phoneTest = anyPhone === base ? test : test.skip

// The months of My month are read before it is opened and stay when it is closed. First the rules alone, then in the app.

/** The sign-in at HRS, the team and the account. */
const who = (...parts: string[]) => JSON.stringify(parts)
const DANA = who('sign-in 1', 'team', 'dana'), NOAM = who('sign-in 2', 'team', 'noam')
/** HRS answers for a month only when the test says so. */
function hrs() {
  const asked: string[] = []
  const open: { name: string; answer: (value: unknown) => void; fail: (error: Error) => void }[] = []
  const months = createMonths(name => {
    asked.push(name)
    return new Promise((answer, fail) => open.push({ name, answer, fail }))
  })
  const beat = () => new Promise(done => setTimeout(done, 0))
  const take = (name: string) => open.splice(open.findIndex(item => item.name === name), 1)[0]
  const answer = async (name: string, minutes = 60, holidays: string[] | null = []) => {
    take(name).answer({ month: name, days: [], holidays, rows: [{ date: name + '-02', minutes }] })
    await beat()
  }
  /** It is asked for twice before it counts as failed. */
  const fail = async (name: string) => {
    take(name).fail(Error('offline'))
    await expect.poll(() => open.some(item => item.name === name)).toBe(true)
    take(name).fail(Error('offline'))
    await beat()
  }
  const rest = async () => { while (open.length) await answer(open[0].name) }
  /** The minutes that this person sees for each month, with "!" when they could not be read again. */
  const seen = (person = DANA) => Object.fromEntries(Object.entries(months.of(person)).map(([name, entry]) =>
    [name, entry.state === 'error' ? 'failed' : entry.data.rows[0].minutes + (entry.failed ? '!' : '')]))
  return { months, asked, open, answer, fail, rest, seen }
}
const YEAR_END = recentMonths('2026-12'), [DEC, NOV, OCT, SEP] = YEAR_END
const still = () => 'same'

test('unseen, one month is read at a time, and the month that somebody opens comes next', async () => {
  const { months, asked, open, answer, rest } = hrs()
  months.want(DANA, YEAR_END, null, still, false)
  expect(asked).toEqual([DEC])
  await answer(DEC)
  await answer(NOV)
  expect(asked).toEqual([DEC, NOV, OCT])
  months.want(DANA, recentMonths('2026-06'), null, still)
  expect(asked.slice(3)).toEqual(['2026-06'])
  await answer(OCT)
  expect(asked.slice(3)).toEqual(['2026-06', '2026-05'])
  // The screen is closed again: what is on its way comes, and nothing more is asked for.
  months.pause()
  await rest()
  expect(asked).toHaveLength(5)
  months.want(DANA, YEAR_END, null, still, false)
  expect(open.map(item => item.name)).toEqual([SEP])
})

test('only the month that changed is read again, with its old numbers until then', async () => {
  const { months, asked, answer, rest, seen } = hrs()
  let calendar = 'none'
  const made = (name: string) => (name === OCT ? calendar : 'same')
  months.want(DANA, YEAR_END, null, made)
  await rest()
  calendar = 'synced'
  months.want(DANA, YEAR_END, null, made)
  expect(asked.slice(6)).toEqual([OCT])
  expect(seen()).toMatchObject({ [OCT]: '60' })
  await answer(OCT, 90)
  expect(seen()).toMatchObject({ [OCT]: '90', [NOV]: '60' })

  // A report is saved, and once more while the month is on its way: that answer can be from before it.
  months.changed(NOV)
  months.want(DANA, YEAR_END, null, made)
  months.changed(NOV)
  await answer(NOV, 120)
  expect(seen()).toMatchObject({ [NOV]: '60' })
  await answer(NOV, 180)
  expect(seen()).toMatchObject({ [NOV]: '180' })
  // While the tasks are loading themselves nothing is read twice.
  months.want(DANA, YEAR_END, null, () => null)
  expect(asked.slice(7)).toEqual([NOV, NOV])
})

test('what cannot be read again stays and says so, and somebody who comes back asks again for that and for what is old', async () => {
  const { months, asked, fail, rest, seen } = hrs()
  const now = Date.now
  try {
    let passed = 0
    Date.now = () => now() + passed
    months.want(DANA, YEAR_END, null, still)
    await rest()
    months.renew()
    expect(asked).toHaveLength(6)
    passed = 6 * 60_000
    months.want(DANA, YEAR_END, null, still)
    expect(asked).toHaveLength(6) // time alone asks for nothing
    months.renew()
    months.renew()
    expect(asked).toHaveLength(8)
    expect(Object.values(seen())).toEqual(Array(6).fill('60'))
    await fail(DEC)
    await rest()
    expect(asked.slice(6).sort()).toEqual([...YEAR_END, DEC].sort())
    expect(seen()).toMatchObject({ [DEC]: '60!', [NOV]: '60' })
    months.renew()
    expect(asked.slice(13)).toEqual([DEC])
    expect(seen()).toMatchObject({ [DEC]: '60!' })
    months.retry() // and whoever presses "Try again" sees that it is asked
    expect(seen()).toMatchObject({ [DEC]: '60' })
    await rest()
    expect(asked).toHaveLength(14)
  } finally {
    Date.now = now
  }
})

test('a month that came without its holidays is read again at the next opening', async () => {
  const { months, asked, answer, seen } = hrs()
  months.want(DANA, [DEC, NOV], null, still)
  await answer(DEC, 60, null)
  await answer(NOV)
  months.renew()
  expect(asked).toEqual([DEC, NOV, DEC])
  expect(seen()).toEqual({ [DEC]: '60', [NOV]: '60' })
})

test('going back for years keeps the latest months and those on screen, and asks for each one once', async () => {
  const { months, asked, open, rest, seen } = hrs()
  const back = Array.from({ length: 40 }, (_, step) => dayjs('2026-12-01').subtract(step, 'month').format('YYYY-MM'))
  for (const name of back) {
    months.want(DANA, recentMonths(name), null, still)
    expect(open.length).toBeLessThanOrEqual(2)
    await rest()
  }
  expect(asked).toHaveLength(45)
  expect(new Set(asked).size).toBe(45)
  expect(Object.keys(seen())).toHaveLength(18)
  months.want(DANA, YEAR_END, null, still)
  expect(asked).toHaveLength(45)
  expect(Object.keys(seen())).toEqual(expect.arrayContaining(YEAR_END))
})

test('nobody is given the months of somebody else, also not from the page before this one', async () => {
  const { months, asked, answer, rest, seen } = hrs()
  months.want(DANA, YEAR_END, null, still)
  await answer(DEC, 111)
  expect(seen(NOAM)).toEqual({})
  months.want(NOAM, YEAR_END, null, still)
  expect([seen(DANA), seen(NOAM)]).toEqual([{}, {}])
  await answer(NOV, 222) // it was asked for by Dana
  expect(seen(NOAM)).toEqual({})
  await rest()
  expect(asked.slice(3)).toEqual(YEAR_END)
  const page = months.putAside()
  months.forget()
  expect([seen(NOAM), months.putAside()]).toEqual([{}, ''])

  const next = hrs()
  next.months.takeBack('{"scope":"noam"}')
  expect(next.months.putAside()).toBe('')
  next.months.takeBack(page)
  expect([next.seen(DANA), next.seen(who('', 'team', 'noam'))]).toEqual([{}, {}])
  expect(next.months.putAside()).toBe(page) // the page is left again before anybody is signed in
  next.months.want(DANA, [DEC], null, still)
  expect([next.seen(DANA), next.seen(NOAM), next.months.putAside()]).toEqual([{}, {}, ''])
})

test('the months stay while more becomes known about the same person', async () => {
  const { months, asked, open, answer, rest, seen } = hrs()
  // Opened right after the start: the team has not answered yet.
  const early = who('sign-in 1', '', '')
  let tasks: string | null = null
  months.want(early, YEAR_END, null, () => tasks)
  await answer(DEC, 111)
  tasks = 'known'
  months.want(DANA, YEAR_END, null, () => tasks)
  expect(seen(DANA)).toEqual({ [DEC]: '111' })
  expect(open.map(item => item.name)).toEqual([NOV, OCT]) // still the two from before, and no more at the same time
  await answer(NOV, 99)
  expect(seen(DANA)).toEqual({ [DEC]: '111', [NOV]: '99' })
  await rest()
  expect(asked).toEqual([DEC, NOV, OCT, DEC, NOV, OCT, ...YEAR_END.slice(3)]) // the first three were read without the tasks
  // The next page has them before the team answers, and drops them when it is another account.
  const next = hrs()
  next.months.takeBack(months.putAside())
  expect(Object.keys(next.seen(early))).toHaveLength(6)
  next.months.want(early, YEAR_END, null, () => null)
  next.months.want(DANA, YEAR_END, null, () => 'known')
  expect(next.asked).toEqual([])
  expect([Object.keys(next.seen(DANA)).length, next.seen(who('sign-in 1', 'team', 'omer'))]).toEqual([6, {}])
})

// In the app, with the month before this one.
test.setTimeout(90_000)
const NOW = dayjs().format('YYYY-MM'), SHOWN = recentMonths(month.format('YYYY-MM')), LAST = SHOWN[0]
const total = (page: Page) => page.locator('.mm .tu-big')
/**
 * Starts the app, waits until My month is read in the background and answers the minutes that Log shows for the month.
 * x.months is what was asked for besides the month that Log keeps up to date by itself. x.hold and x.fails: this month
 * waits or fails, with '20' every one. x.half: HRS has half of every report. x.teamAway: the team server does not answer yet.
 */
async function start(x: Ctx) {
  const { app, page } = x
  await app.evaluate(({ ipcMain }) => {
    const x = (globalThis as any).fixture, handlers = (ipcMain as any)._invokeHandlers, read = handlers.get('hrs:getReports'), team = handlers.get('supabase:getStatus')
    Object.assign(x, { months: [], open: 0, hold: '-', fails: '-' })
    ipcMain.removeHandler('supabase:getStatus')
    ipcMain.handle('supabase:getStatus', async (...a) => { while (x.teamAway) await new Promise(done => setTimeout(done, 20)); return team(...a) })
    ipcMain.removeHandler('hrs:getReports')
    ipcMain.handle('hrs:getReports', async (event, from: string, to: string, fresh: boolean) => {
      const count = Number(from !== to && !fresh)
      if (count) x.months.push(from.slice(0, 7))
      x.open += count
      try {
        while (count && from.startsWith(x.hold)) await new Promise(done => setTimeout(done, 20))
        if (count && from.startsWith(x.fails)) throw Error('HRS did not answer (503).')
        const report = await read(event, from, to)
        const half = (time: string) => new Date((Number(time.slice(0, 2)) * 60 + Number(time.slice(3))) * 30_000).toISOString().slice(11, 16)
        return x.half ? { ...report, days: report.days.map((day: any) => ({ ...day, reports: day.reports.map((one: any) => ({ ...one, hours_HHMM: half(one.hours_HHMM) })) })) } : report
      } finally {
        x.open -= count
      }
    })
  })
  await page.reload()
  await page.evaluate(() => { window.confirm = () => true })
  await known(x)
  const [, h, m] = /(\d+):(\d\d)/.exec(await page.locator('.quick-project-total').innerText())!
  return Number(h) * 60 + Number(m)
}
/** Everything that My month shows for the last month was read, without anybody opening it. */
async function known({ page, get }: Ctx) {
  await lastMonth(page)
  await expect.poll(async () => {
    const { months, open } = await get()
    return open === 0 && SHOWN.every(name => months.includes(name))
  }, { timeout: 20_000 }).toBe(true)
}
const asked = async (x: Ctx) => (await x.get()).months as string[]
/** Everything that My month shows from now on, also only for a moment, after the height of its card. */
const watch = (page: Page) => page.evaluate(() => {
  const seen = ((window as any).seen = [] as string[])
  const look = () => {
    const card = document.querySelector<HTMLElement>('.mm > section')
    if (card) seen.push(`${card.offsetHeight} ${document.querySelector('.mm')!.textContent}`)
  }
  look()
  new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true })
})
const seen = (page: Page) => page.evaluate(() => (window as any).seen as string[])
/** Somebody comes back to the app so many minutes later. */
async function comeBack({ page }: Ctx, minutes: number) {
  await page.clock.setFixedTime(await page.evaluate(() => Date.now()) + minutes * 60_000)
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')) })
}
/** A phone puts its page aside, or shows it again. */
const hide = (page: Page, hidden: boolean) => page.evaluate(now => {
  if (now) Object.defineProperty(document, 'hidden', { configurable: true, value: true })
  else delete (document as any).hidden
  document.dispatchEvent(new Event('visibilitychange'))
}, hidden)
const aside = (page: Page) => page.evaluate(() => sessionStorage.getItem('hrs-typed-months'))

test('My month is there when it is opened for the first time, and every time after', async () => run({ full: true }, async x => {
  const { page, set } = x
  const hours = await start(x)
  const once = await asked(x)
  expect(once.filter(name => name < SHOWN[1])).toEqual(SHOWN.slice(2))

  await watch(page)
  await set({ hold: '20' }) // whatever is asked for now would be seen
  for (let time = 0; time < 3; time += 1) {
    await tab(page, 'My month').click()
    await expect(total(page)).toHaveText(clock(hours))
    await page.waitForTimeout(400)
    await tab(page, 'Log').click()
    await expect(page.locator('.mm')).toHaveCount(0)
  }
  expect(new Set(await seen(page)).size).toBe(1) // the same screen all the time
  expect(await asked(x)).toEqual(once)

  // A slow start is left alone: as long as Log waits for its month nothing else is asked for.
  await set({ hold: NOW, months: [] })
  await page.reload()
  await expect.poll(() => asked(x)).toEqual([NOW])
  await page.waitForTimeout(2500)
  expect(await asked(x)).toEqual([NOW])
  await set({ hold: '-' })
  await known(x)
}))

test('after a report is saved only its month is read again, and nothing goes blank', async () => run({ full: true }, async x => {
  const { page, set } = x
  const hours = await start(x)
  const before = (await asked(x)).length
  const log = async (date: string) => {
    await pickDay(page, date)
    await preview(page, 'Acme 9-10, design call')
    await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
    await expect(smart(page)).toContainText('Report saved.')
  }
  await set({ fails: LAST })
  await log(days[0])

  await watch(page)
  await tab(page, 'My month').click()
  await expect(page.locator('.mm')).toContainText('1 month did not load.')
  await expect(total(page)).toHaveText(clock(hours))
  await set({ fails: '-' })
  await button(page, 'Try again').click()
  await expect(total(page)).toHaveText(clock(hours + 60))
  await expect(page.locator('.mm')).not.toContainText('did not load')
  expect((await seen(page)).join()).not.toContain('Loading')
  expect(new Set((await asked(x)).slice(before))).toEqual(new Set([LAST]))

  // Also when another month is on the screen by then.
  await tab(page, 'Log').click()
  await log(days[1])
  await button(page, 'Next month').click()
  await tab(page, 'My month').click()
  await expect(page.locator('.mm-bar').nth(4)).toHaveAttribute('aria-label', new RegExp(clock(hours + 120)))
}))

test('after a sync of the calendar its month is read again, and at midnight the running month', async () => run({ full: true }, async x => {
  const { page } = x
  // The night to the 15th, by the clock of Israel.
  let midnight = dayjs().date(14).hour(12).startOf('hour')
  while (new Date(midnight.valueOf()).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }).endsWith('14')) midnight = midnight.add(1, 'minute')
  await page.clock.setFixedTime(midnight.subtract(1, 'minute').toDate())
  await start(x)
  let before = (await asked(x)).length
  await button(page, 'Sync Meetings').click()
  await expect(page.locator('.lo-boxes')).toContainText('Synced')
  await button(page, 'Next month').click() // it is read although another month is on the screen by then
  await expect.poll(async () => (await asked(x)).slice(before).filter(name => name !== NOW)).toEqual([LAST])

  await tab(page, 'My month').click()
  await expect(page.locator('.mm-bar.is-ready')).toHaveCount(6)
  before = (await asked(x)).length
  await comeBack(x, 2)
  await expect.poll(async () => (await asked(x)).slice(before)).toEqual([NOW])
}))

test('a report that another computer has put into a shared task reads its month again', async () => run({ full: true, shared: [{}] }, async x => {
  const { app, page, set } = x
  await app.evaluate(({ ipcMain }) => {
    const x = (globalThis as any).fixture
    ipcMain.removeHandler('supabase:getWorkReports')
    ipcMain.handle('supabase:getWorkReports', async (_event, from: string, to: string) => {
      while (!x.rows) await new Promise(done => setTimeout(done, 20))
      return x.rows.filter((row: any) => row.report_date >= from && row.report_date <= to)
    })
  })
  await start(x)
  await button(page, 'Next month').click()
  const before = (await asked(x)).length
  await set({ rows: [{
    id: 'there', employee_id: 44, task_id: 103, report_date: workdays.at(-1), seconds: 9 * 3600, comment: 'Regular day', reporting_from: 'OFFICE',
    from_time: '09:00', to_time: '18:00', shared_fictive_task_id: '00000000-0000-4000-8000-000000000001', source: 'hrs'
  }] })
  await expect.poll(async () => (await asked(x)).slice(before).filter(name => name !== NOW)).toEqual([LAST])
}))

test('whoever comes back after a pause sees the old numbers until the new ones are there', async () => run({ full: true }, async x => {
  const { page, set } = x
  const hours = await start(x)
  await tab(page, 'My month').click()
  await expect(total(page)).toHaveText(clock(hours))
  const before = (await asked(x)).length
  await comeBack(x, 2)
  await page.waitForTimeout(500)
  expect((await asked(x)).slice(before)).toEqual([])

  await watch(page)
  await set({ half: true, hold: '20' })
  await comeBack(x, 6)
  await expect.poll(async () => (await asked(x)).slice(before)).toEqual(SHOWN.slice(0, 2)) // never more than two at a time
  await expect(total(page)).toHaveText(clock(hours))
  await set({ hold: '-' })
  await expect(total(page)).toHaveText(clock(hours / 2))
  await expect.poll(async () => (await asked(x)).slice(before).sort()).toEqual([...SHOWN].sort())
  expect((await seen(page)).join()).not.toContain('Loading')
}))

test('somebody else who signs in never sees the numbers of the one before', async () => run({ full: true }, async x => {
  const { page, set } = x
  const hours = await start(x)
  await tab(page, 'My month').click()
  await expect(total(page)).toHaveText(clock(hours))
  await set({ signedIn: false })
  await comeBack(x, 1)
  const again = button(page, 'Sign in to HRS')
  await expect(again).toBeVisible()
  await expect(page.locator('.mm')).toHaveCount(0)

  await watch(page)
  await set({ half: true, hold: '20' })
  await again.click()
  await expect(page.locator('.mm')).toContainText('Loading')
  await set({ hold: '-' })
  await expect(total(page)).toHaveText(clock(hours / 2))
  expect((await seen(page)).join()).not.toContain(clock(hours))
}))

phoneTest('a phone throws the page away and shows the months at once with the next one, but not to another sign-in', async () => run({ full: true, shared: [{}] }, async x => {
  const { page, set } = x
  const hours = await start(x)
  await hide(page, true)
  expect(await aside(page)).toBeNull() // the desktop app writes no reports down

  await set({ months: [] })
  await onPhone(page)
  await known(x)
  await hide(page, true)
  expect(Object.keys(JSON.parse((await aside(page))!).entries)).toEqual([...SHOWN].reverse())
  await hide(page, false)
  expect(await aside(page)).toBeNull()

  // The page is left and loaded again by the browser itself, and HRS and the team are slow.
  await set({ hold: LAST, teamAway: true, months: [] })
  await page.reload()
  await lastMonth(page)
  await watch(page)
  await tab(page, 'My month').click()
  await expect(total(page)).toHaveText(clock(hours))
  await set({ teamAway: false })
  await page.waitForTimeout(1000)
  await expect(total(page)).toHaveText(clock(hours))
  expect((await seen(page)).join()).not.toContain('Loading')
  expect((await asked(x)).filter(name => name < SHOWN[1])).toEqual([])
  expect(await aside(page)).toBeNull()

  await set({ session: 'somebody else', half: true })
  await page.reload()
  await lastMonth(page)
  await watch(page)
  await tab(page, 'My month').click()
  await expect(page.locator('.mm')).toContainText('Loading')
  await set({ hold: '-' })
  await expect(total(page)).toHaveText(clock(hours / 2))
  expect((await seen(page)).join()).not.toContain(clock(hours))

  // A sign-in that has ended leaves nothing for the next page.
  await set({ signedIn: false })
  await comeBack(x, 1)
  await expect(button(page, 'Sign in to HRS')).toBeVisible()
  await hide(page, true)
  expect(await aside(page)).toBeNull()
}))

phoneTest('nothing of the months stays in the browser of a phone after signing out, or for somebody else', async () => run({ full: true }, async x => {
  const { page, set } = x
  await start(x)
  await set({ months: [] })
  await onPhone(page)
  await known(x)
  await hide(page, true)
  const { text: door } = buildSync({ entryPoints: ['web/server/page-electron.ts'], bundle: true, write: false, format: 'iife', globalName: 'door' }).outputFiles[0]
  /** The next page of this browser belongs to this person. */
  const opened = async (owner: string) => {
    await page.evaluate(owner => {
      document.getElementById('hrs-kept')?.remove()
      document.body.append(Object.assign(document.createElement('script'), { id: 'hrs-kept', type: 'application/json', textContent: JSON.stringify({ owner, values: {} }) }))
    }, owner)
    await page.evaluate(door + ';window.door = door')
  }
  await page.evaluate(() => localStorage.setItem('hrs-web-owner', 'one'))
  await opened('one')
  expect(await aside(page)).not.toBeNull()
  await opened('two')
  expect(await aside(page)).toBeNull()

  await page.evaluate(() => {
    const here = window as any
    here.fetch = async () => new Response('{}')
    here.door.contextBridge.exposeInMainWorld('bridge', {})
    return here.hrsWeb.signOut(false)
  })
  await hide(page, true) // the page is left
  expect(await page.evaluate(() => [sessionStorage.length, localStorage.length])).toEqual([0, 0])
}))
