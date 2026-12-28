import { expect, test } from '@playwright/test'
import { days, lastMonth, pickDay, preview, run, smart, tab } from './saving-app'

// The start goes on before the stored lists were read. What is added meanwhile joins them and does not take their place.
test('a report saved before the late answers of the start keeps the stored Jira links and the days that wait', async () => {
  const old = { issueKey: 'DEMO-1', loggedAt: '2026-01-05T09:00:00.000Z', worklogId: '77' }
  // The team server refuses both days, so neither leaves the list by itself.
  await run({ shared: [{}], sbFail: [days[1], '2026-01-05'] }, async ({ app, page }) => {
    const waiting = 'fixture-id|44|2026-01-05'
    await page.evaluate(([link, day]) => Promise.all([
      window.hrs.setJiraLoggedEntries({ stored: link } as never), window.hrs.setPendingReportSyncMonths([day] as never)
    ]), [old, waiting] as const)
    await app.evaluate(({ ipcMain }) => {
      const handlers = (ipcMain as any)._invokeHandlers as Map<string, (...a: any[]) => any>, late = new Promise<void>(done => { (globalThis as any).answerNow = done })
      for (const name of ['app:getJiraLoggedEntries', 'app:getPendingReportSyncMonths']) {
        const real = handlers.get(name)!
        let first = true
        ipcMain.removeHandler(name)
        // Read at once, answered late: the main process was asked before the report was saved.
        ipcMain.handle(name, async (...a) => { const answer = await real(...a); if (first) { first = false; await late } return answer })
      }
    })
    await page.reload()
    await expect(tab(page, 'Log')).toBeVisible({ timeout: 25_000 })
    await lastMonth(page)
    await pickDay(page, days[1])
    await preview(page, 'Acme Launch page 9-10')
    await smart(page).getByRole('button', { name: /^Log (work|1 report)$/ }).click()
    await expect.poll(() => app.evaluate(() => (globalThis as any).fixture.worklogs.length), { timeout: 15_000 }).toBe(1)
    await app.evaluate(() => (globalThis as any).answerNow())
    const stored = () => page.evaluate(async () => ({ links: await window.hrs.getJiraLoggedEntries(), days: await window.hrs.getPendingReportSyncMonths() }))
    await expect.poll(async () => (await stored()).days.length, { timeout: 15_000 }).toBe(2)
    const { links, days: kept } = await stored()
    expect(kept).toContain(waiting)
    expect(kept.find(key => key !== waiting)).toContain(days[1])
    expect(links).toMatchObject({ stored: old })
    expect(Object.values(links).some(link => link.issueKey === 'DEMO-7')).toBe(true)
  })
})
