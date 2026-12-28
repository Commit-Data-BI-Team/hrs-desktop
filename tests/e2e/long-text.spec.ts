import { expect, test, type Page } from '@playwright/test'
import dayjs from 'dayjs'
import { tooLong } from '../../src/smartRead'
import { button, days, lastMonth, pickDay, preview, row, run, smart, workdays } from './saving-app'

// A month pasted as one list, and a comment that is longer than HRS takes: nothing is cut off, and the window says what is too long.
test.setTimeout(150_000)
const long = 'x'.repeat(2004)
/** As a person pastes: a field that takes only a part would keep only that part. */
async function paste(page: Page, name: string, text: string) {
  await page.getByLabel(name, { exact: true }).click()
  await page.evaluate(text => { (document.activeElement as HTMLTextAreaElement).select(); document.execCommand('insertText', false, text) }, text)
}

test('a list of a whole month is read and saved to its last hour', async () => run({}, async ({ page, hours }) => {
  const text = workdays.map((date, i) => `Acme ${dayjs(date).format('D.M')} 9:00-17:30 note: worked on part ${i + 1}`).join('\n')
  expect(text.length).toBeGreaterThan(700)
  await button(page, 'Open Smart Log').click()
  await paste(page, 'Describe work', text)
  await expect(page.getByLabel('Describe work')).toHaveValue(text)
  await smart(page).getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(smart(page)).toContainText(`${workdays.length} of ${workdays.length} selected`)
  await smart(page).getByRole('button', { name: /^Log \d+ reports/ }).click()
  await expect(smart(page)).toContainText(`All ${workdays.length} reports saved.`, { timeout: 60_000 })
  expect(await hours()).toEqual(Object.fromEntries(workdays.map((date, i) => [date, [`101 09:00 17:30 worked on part ${i + 1}`]])))
}))

test('what is too long to be read at once stays as it was written, and is not read', async () => run({}, async ({ page }) => {
  await button(page, 'Open Smart Log').click()
  const read = smart(page).getByRole('button', { name: 'Preview', exact: true }), line = 'Acme yesterday 9-11 design of the new page\n'
  await paste(page, 'Describe work', line.repeat(150))
  await expect(smart(page).getByRole('status')).toHaveText('6,449 characters. Smart Log reads 6,000 at once, so log this in two parts.')
  await expect(read).toBeDisabled()
  await page.getByLabel('Describe work').press('Enter')
  await expect(page.getByLabel('Describe work')).toHaveValue(line.repeat(150))
  await paste(page, 'Describe work', 'Acme yesterday 9-11 ' + 'and the design '.repeat(120))
  await expect(smart(page).getByRole('status')).toHaveText('One line has 1,819 characters. Put every report on its own line, and a long description after “note:”.')
  await expect(read).toBeDisabled()
  await paste(page, 'Describe work', 'Acme yesterday 9-11 note: ' + 'and the design '.repeat(120))
  await expect(read).toBeEnabled()
}))

test('a comment that HRS does not take is told at its field, and can be shortened', async () => run({ held: { [days[0]]: [row(102, '09:00', '10:00', 'call')] } }, async ({ page, hours }) => {
  await lastMonth(page)
  await pickDay(page, days[0])
  // One report.
  await preview(page, 'Acme 11-12 note: ' + long)
  await smart(page).locator('.sl-task select').selectOption({ label: await smart(page).locator('.sl-task option', { hasText: 'Design sync' }).innerText() })
  const draft = smart(page).getByLabel('Draft comment'), log = smart(page).getByRole('button', { name: 'Log work', exact: true })
  await expect(draft).toHaveValue(long)
  await expect(smart(page)).toContainText('Comment · 2,004 of 2,000 characters')
  await expect(smart(page).getByRole('status').last()).toHaveText('Still needed: a comment of at most 2,000 characters')
  await expect(log).toBeDisabled()
  await paste(page, 'Draft comment', long.slice(4))
  await expect(log).toBeEnabled()
  // A list.
  await preview(page, `Acme 11-12 note: ${long}\nAcme 13-14 note: short`)
  await expect(smart(page)).toContainText('2 of 2 selected')
  await expect(smart(page).locator('.sbp-row').first()).toContainText('comment too long')
  await smart(page).locator('.sbp-toggle').first().click()
  await expect(smart(page).locator('.sbp-edit')).toContainText('Comment · 2,004 of 2,000 characters')
  await expect(smart(page).getByRole('button', { name: /^Log \d+ reports/ })).toBeDisabled()
  await button(page, 'Close Smart Log').click()
  // Manual report.
  await button(page, 'Manual report').click()
  await paste(page, 'Comment', long)
  await expect(page.locator('.manual-report')).toContainText('Comment · 2,004 of 2,000 characters')
  await expect(page.locator('#manual-note')).toContainText('a comment of at most 2,000 characters')
  await button(page, 'Manual report').click()
  // The Edit form.
  await button(page, 'Edit reports').click()
  const form = page.getByRole('dialog')
  await form.getByRole('button', { name: 'Edit', exact: true }).click()
  await form.getByRole('textbox', { name: /^Comment/ }).click()
  await page.evaluate(text => { (document.activeElement as HTMLTextAreaElement).select(); document.execCommand('insertText', false, text) }, long)
  await expect(form).toContainText('Comment · 2,004 of 2,000 characters')
  await expect(form.locator('.re-review')).toHaveText('Shorten the comment to 2,000 characters.')
  await expect(form.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  expect((await hours())[days[0]]).toEqual(['102 09:00 10:00 call'])
}))

test('the limits of one text', () => {
  const day = 'Acme 9:00-17:30 wrote and checked the design of a page\n'
  expect(['', 'a'.repeat(1500), day.repeat(109), 'Acme 9-17 note: ' + 'a'.repeat(5000), '22.12 '.repeat(99)].map(tooLong)).toEqual(['', '', '', '', ''])
  expect(tooLong('a'.repeat(1501))).toContain('One line has 1,501 characters.')
  expect(tooLong(day.repeat(110))).toContain('6,049 characters.')
  // A line full of days would keep the window busy for half a minute.
  expect(tooLong('22.12 '.repeat(120))).toContain('One line has 719 characters.')
})
