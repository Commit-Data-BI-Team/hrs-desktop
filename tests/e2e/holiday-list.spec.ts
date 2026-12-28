import { expect, test } from '@playwright/test'
import { _electron as electron } from 'playwright'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { button, days, lastMonth, month, pickDay, preview, run, smart, type Ctx } from './saving-app'

// The public list of holidays only adds to what HRS says about a day. Without it hours are saved all the same.
test.setTimeout(150_000)
const log = (x: Ctx) => smart(x.page).getByRole('button', { name: 'Log work', exact: true })
const rows = (x: Ctx) => smart(x.page).locator('.sbp-list > li')
const posts = async (x: Ctx) => (await x.get()).posts.map((p: { date: string; rows: string[] }) => `${p.date} ${p.rows.at(-1)}`)
const MISSING = 'Holidays could not be loaded. Check that none is listed.'

/** How the public site answers from now on, and which days HRS itself calls holidays. */
const site = ({ app }: Ctx, mode: 'away' | 'silent' | 'works', feasts: string[] = [], hrs: string[] = []) => app.evaluate(({ ipcMain }, { mode, feasts, hrs }) => {
  const fixture = (globalThis as any).fixture, handlers = (ipcMain as any)._invokeHandlers
  fixture.asked ??= []
  ipcMain.removeHandler('holidays:getIsraeli')
  ipcMain.handle('holidays:getIsraeli', async (_event, month: string) => {
    fixture.asked.push(month)
    if (mode === 'silent') await new Promise(done => setTimeout(done, 12_000))
    if (mode !== 'works') throw Error('fetch failed')
    return feasts.filter(date => date.startsWith(month)).map(date => ({ date, name: 'חג', nameEnglish: 'Feast', category: 'major', yomTov: true }))
  })
  const reports = fixture.reports ??= handlers.get('hrs:getReports')
  ipcMain.removeHandler('hrs:getReports')
  ipcMain.handle('hrs:getReports', async (...a) => {
    const report = await reports(...a)
    return { ...report, days: report.days.map((day: any) => ({ ...day, isHoliday: hrs.includes(day.date) })) }
  })
}, { mode, feasts, hrs })
async function open(x: Ctx) {
  await x.page.reload()
  await x.page.evaluate(() => { window.confirm = () => true; return window.hrs.setTrayPinned(true) })
  await lastMonth(x.page)
}

test('the public holiday site is away: hours are saved, HRS still names its holidays, and a list says what is missing', async () => run({}, async x => {
  const { page } = x
  await site(x, 'away', [], [days[2]])
  await open(x)
  await pickDay(page, days[0])
  await preview(page, 'Acme 9-10, notes')
  await log(x).click()
  await expect(smart(page)).toContainText('Report saved.', { timeout: 20_000 })
  expect(await posts(x)).toEqual([`${days[0]} 101 09:00 10:00 notes`])
  // A day that HRS calls a holiday is refused as before.
  await preview(page, `${days[2]} Acme 9-10, notes`)
  await log(x).click()
  await expect(smart(page).getByRole('alert')).toContainText('is a holiday. Nothing was saved.')
  await preview(page, [1, 2, 3].map(i => `${days[i]} Acme 11-12, notes`).join('\n'))
  await expect(rows(x)).toHaveCount(3)
  await expect(smart(page)).toContainText('2 of 3 selected')
  await expect(rows(x).nth(1)).toContainText('holiday')
  await expect(smart(page).getByText(MISSING)).toBeVisible()
  await button(page, 'Log 2 reports').click()
  await expect(smart(page)).toContainText('All 2 reports saved.', { timeout: 30_000 })
  expect(await posts(x)).toEqual([`${days[0]} 101 09:00 10:00 notes`, `${days[1]} 101 11:00 12:00 notes`, `${days[3]} 101 11:00 12:00 notes`])
}))

test('the list is read again: a holiday that only the public site knows is refused as soon as the site answers', async () => run({}, async x => {
  const { page } = x
  await site(x, 'away')
  await open(x)
  await preview(page, `${days[1]} Acme 9-10, notes\n${days[3]} Acme 9-10, notes`)
  await expect(smart(page)).toContainText('2 of 2 selected')
  await expect(smart(page).getByText(MISSING)).toBeVisible()
  await button(page, 'Close Smart Log').click()
  await site(x, 'works', [days[3]])
  // The list that could not be read is not remembered as "no holidays".
  await expect.poll(async () => {
    await preview(page, `${days[1]} Acme 9-10, notes\n${days[3]} Acme 9-10, notes`)
    await expect(smart(page)).toContainText(/\d of 2 selected/)
    const found = await smart(page).locator('.sbp .tu-title').first().innerText()
    await button(page, 'Close Smart Log').click()
    return found
  }, { timeout: 40_000, intervals: [2_000] }).toBe('1 of 2 selected')
  await preview(page, `${days[1]} Acme 9-10, notes\n${days[3]} Acme 9-10, notes`)
  await expect(rows(x).nth(1)).toContainText('holiday')
  await expect(smart(page).getByText(MISSING)).toHaveCount(0)
  // "Try again" asks at once.
  await site(x, 'away')
  await open(x)
  await expect(page.locator('.tray-content')).toContainText('No holiday list')
  await site(x, 'works', [days[3]])
  await button(page, 'Try again: load the holidays').click()
  await expect(page.locator('.tray-content')).not.toContainText('No holiday list')
}))

test('a holiday site that never answers holds nobody up', async () => run({}, async x => {
  const { page } = x
  await site(x, 'silent')
  await open(x)
  await expect(page.locator('.tray-no-tasks')).toHaveCount(0)
  const start = Date.now()
  for (const [i, times] of ['9-10', '11-12', '13-14'].entries()) {
    await preview(page, `${days[0]} Acme ${times}, notes`)
    await log(x).click()
    await expect.poll(async () => (await posts(x)).length, { timeout: 15_000 }).toBe(i + 1)
    await expect(smart(page)).toContainText('Report saved.')
  }
  expect(Date.now() - start).toBeLessThan(11_000)
  expect((await x.get()).asked.filter((m: string) => m === month.format('YYYY-MM')).length).toBeLessThan(3)
}))

test('months that are read at the same time are all kept for the next start', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'hrs-holidays-'))
  const app = await electron.launch({ args: ['.', '--user-data-dir=' + dir], env: { ...process.env, HRS_E2E: '1', E2E_USE_FILE: '1' } })
  try {
    await app.firstWindow()
    await app.evaluate(async ({ ipcMain }) => {
      globalThis.fetch = (async (url: string) => {
        await new Promise(done => setTimeout(done, 50))
        return Response.json({ items: [{ category: 'holiday', date: new URL(url).searchParams.get('start'), hebrew: 'חג', yomtov: true }] })
      }) as typeof fetch
      const read = (ipcMain as any)._invokeHandlers.get('holidays:getIsraeli')
      await Promise.all(['2031-01', '2031-02', '2031-03'].map(month => read(null, month)))
    })
    const { months } = JSON.parse(await readFile(path.join(dir, 'israeli-holidays-cache.json'), 'utf8'))
    expect(Object.keys(months)).toEqual(expect.arrayContaining(['2031-01', '2031-02', '2031-03']))
  } finally {
    await app.close()
    await rm(dir, { recursive: true, force: true })
  }
})
