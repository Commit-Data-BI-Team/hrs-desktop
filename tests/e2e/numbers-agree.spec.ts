import { expect, test } from '@playwright/test'
import type { Page } from 'playwright'
import { defaultWork, people, withTeam } from './team-app'
import { hiddenTest } from './hidden-screens'

const minutes = (text: string) => { const [, h, m] = /(\d+):(\d\d)/.exec(text) ?? ['', '0', '0']; return Number(h) * 60 + Number(m) }
const read = async (page: Page, selector: string) => minutes(await page.locator(selector).first().innerText())

// The manager has nine hours reported for 27 December, a day that is still to come, and a goal that began on the 14th.
const work = () => [
  ...defaultWork(),
  { employeeId: people.manager, date: '2026-12-27', customer: 'Commit', project: 'Management', task: 'One on one', from: '09:00', to: '18:00', comment: 'Planned', synced: true },
  { employeeId: people.dana, date: '2026-12-27', customer: 'Orchid Bank', project: 'Payments', task: 'Architecture', from: '09:00', to: '18:00', comment: 'Planned', synced: true }
]

hiddenTest('My projects adds up to its title and to My month', async () => {
  await withTeam(async (page, app) => {
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('supabase:getCommitments')
      ipcMain.handle('supabase:getCommitments', () => ({ people: [], rows: [{ id: 'g1', profileId: 'e2e-manager', customer: 'Commit', project: 'Management', percent: 50, start: '2026-12-14', end: null }] }))
    })
    await page.reload()
    await expect(page.locator('.quick-project-cap').first()).toContainText(/\d+:\d\d \/ \d+:\d\d/) // the goal is there
    const title = await read(page, '.quick-project-total')
    const rows = await page.locator('.quick-project-hours').allInnerTexts()
    await page.getByRole('tab', { name: 'My month', exact: true }).click()
    await expect(page.locator('.mm > section').first()).toContainText('days reported')
    const month = await read(page, '.mm > section')
    expect(rows.reduce((sum, row) => sum + minutes(row), 0), 'the rows against the title').toBe(title)
    expect(title, 'the title against My month').toBe(month)
  }, { work: work() })
})

test('a month in which only later days are reported keeps My projects, which names those hours', async () => {
  const planned = ['2026-12-27', '2026-12-28'].map(date => ({ employeeId: people.manager, date, customer: 'Acme Labs', project: 'Website revamp', task: 'Review', from: '09:00', to: '18:00', comment: 'Planned', synced: true }))
  await withTeam(async page => {
    const card = page.getByRole('region', { name: 'My projects' })
    await expect(card).toContainText('18:00 more reported for later days')
    expect(await read(page, '.quick-project-total')).toBe(0)
    await expect(card.locator('.quick-project-cap')).toHaveCount(0)
    // A month without any hours still has no card, and the later days are not named there.
    await page.getByRole('button', { name: 'Next month', exact: true }).click()
    await expect(page.locator('.tray-month-label')).toHaveText('January 2027')
    await expect(card).toHaveCount(0)
  }, { work: planned })
})

test('Team shows one person the same hours under People and under Projects', async () => {
  await withTeam(async page => {
    await page.getByRole('tab', { name: 'Team', exact: true }).click()
    await page.getByRole('button', { name: 'Filter', exact: true }).click()
    await page.getByLabel('Person').selectOption({ label: 'Dana Levi' })
    await expect(page.locator('.team-person')).toContainText(/\d+:\d\d/)
    const own = minutes((await page.locator('.team-person .team-head').first().innerText()).replace(/^[^:]*?(\d+:\d\d)\s*$/s, '$1'))
    await page.getByRole('button', { name: 'Projects', exact: true }).click()
    await expect(page.locator('section[aria-label=Projects] p').first()).toContainText(/\d+:\d\d/)
    const projects = await read(page, 'section[aria-label=Projects] p')
    expect(projects).toBe(own)
  }, { work: work() })
})

test('the card of today says how much there is so far, and only finished days miss hours', async () => {
  const half = (date: string) => ({ employeeId: people.manager, date, customer: 'Commit', project: 'Management', task: 'One on one', from: '09:00', to: '11:30', comment: 'Planning', synced: true })
  await withTeam(async page => {
    const card = async (day: number) => {
      const cell = page.locator('button.tray-day-button:not(.is-outside)').filter({ hasText: new RegExp(`^${day}$`) })
      const shown = page.locator('.calendar-day-hover-dropdown:visible').last()
      // A window that has just opened can take the pointer away again: then it points once more.
      await expect(async () => {
        await page.mouse.move(3, 3)
        await cell.hover()
        await expect(shown).toBeVisible({ timeout: 1000 })
      }).toPass()
      return shown
    }
    await expect(await card(23)).toContainText('Today so far')
    await expect(await card(23)).not.toContainText('Missing')
    await page.mouse.move(3, 3)
    await expect(await card(22)).toContainText('Missing 6:30')
  }, { work: [...defaultWork().filter(item => item.employeeId !== people.manager || item.date !== '2026-12-22'), half('2026-12-22'), half('2026-12-23')] })
})
