import { expect, test, type Page } from '@playwright/test'
import { _electron as electron, type ElectronApplication } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { plainServiceText } from '../../src/integrationEditor'
import { openManualReport } from './manual-form'
import { onPhone, phoneTest } from './phone-look'

const LONG = 'Month-end closing and reconciliation of the accounts of all regional branches together'

/** The manual report of one customer with an invented Jira and Slack that count what arrives. `before` changes them before the app starts with them. */
async function withReport(run: (page: Page, app: ElectronApplication) => Promise<void>, before?: (app: ElectronApplication) => Promise<void>) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-jira-slack-'))
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${dir}`],
    env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', HRS_SPRINT_E2E_ROLE: 'employee', E2E_USE_FILE: '1' }
  })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await app.evaluate(({ ipcMain }, long) => {
      const state: any = ((globalThis as any).sheet = { jira: [], slack: [], files: [], slackFails: '', jiraFails: '', chosen: [] })
      const mock = (channel: string, answer: (...args: any[]) => unknown) => {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, (_event, ...args) => answer(...args))
      }
      mock('jira:getMappings', () => ({ 'Acme Labs': 'TEST-1' }))
      mock('jira:getEpics', () => [{ key: 'TEST-1', summary: 'Acme Labs' }])
      mock('jira:getWorkItems', () => [{ key: 'TEST-2', summary: long, timespent: 27000, estimateSeconds: 0, subtasks: [] }])
      mock('jira:getTransitions', () => [{ id: '31', name: 'Finish', toStatusName: 'Done' }])
      mock('jira:getRecentComments', () => [{ id: '9', source: 'jira', authorId: 'j1', authorName: 'נועה הדגמה', avatarUrl: null, text: 'הדוח מוכן לבדיקה', createdAt: '2026-01-05T09:12:00' }])
      mock('jira:addComment', payload => { state.jira.push(payload); if (state.jiraFails) throw Error(state.jiraFails); return { id: '10' } })
      // Files are chosen by their name. Jira answers in an order of its own.
      mock('integration:selectAttachments', () => state.chosen.map((name: string) => ({ id: `file ${name}`, name, size: 9, mimeType: 'text/plain' })))
      mock('jira:uploadAttachments', ({ attachmentIds }) => {
        state.files.push(attachmentIds)
        return attachmentIds.map((id: string) => ({ id: `jira-${id.slice(5)}`, filename: id.slice(5) })).reverse()
      })
      mock('slack:getStatus', () => ({ configured: true, hasToken: true, accountScope: 'invented', mappings: { 'Acme Labs': { customerName: 'Acme Labs', channelId: 'C1', channelName: 'acme', updatedAt: '2026-01-01' } } }))
      mock('slack:getChannels', () => [{ id: 'C1', name: 'acme', label: '#acme' }])
      mock('slack:getRecentMessages', () => [])
      mock('slack:postMessage', payload => {
        state.slack.push(payload)
        if (state.slackFails) throw Error(state.slackFails)
        return { posted: true, channelId: payload.channelId, ts: '1.1' }
      })
    }, LONG)
    await before?.(app)
    await page.reload()
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    await openManualReport(page)
    await page.locator('#manual-project').fill('Website')
    await page.getByRole('option', { name: /Website revamp/ }).click()
    await page.getByLabel('Comment', { exact: true }).fill('The new page is online.')
    await run(page, app)
  } finally {
    await app.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
}

const opener = (page: Page) => page.getByRole('button', { name: 'Update Jira and Slack' })
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Update Jira and Slack' })
const line = (page: Page, name: string) => sheet(page).locator('.up-row').filter({ has: page.locator('.up-key', { hasText: new RegExp(`^${name}$`) }) })
const send = (page: Page) => sheet(page).locator('.tu-go')
const arrived = (app: ElectronApplication) => app.evaluate(() => { const { jira, slack } = (globalThis as any).sheet; return [jira.length, slack.length] })

test('the main button names where the update goes, and after a half-failed sending only what is missing', async () => {
  await withReport(async (page, app) => {
    await opener(page).click()
    await expect(sheet(page).getByRole('textbox', { name: 'Update' })).toHaveValue('The new page is online.')
    await expect(send(page)).toHaveText('Send to Jira and Slack')
    await app.evaluate(() => { (globalThis as any).sheet.slackFails = 'Slack chat.postMessage failed: not_in_channel. The connected Slack bot cannot access the mapped channel.' })
    await send(page).click()
    // What went wrong is said in words, without the code of the service.
    await expect(sheet(page).getByRole('alert')).toHaveText('Slack message not confirmed. The Slack app is not in this channel. Invite it there first.')
    // It stands below the button, and comes into view by itself.
    await expect(sheet(page).getByRole('alert')).toBeInViewport({ ratio: 1 })
    await expect(sheet(page).getByText('Jira comment posted.')).toBeVisible()
    await expect(sheet(page).getByRole('textbox', { name: 'Update' })).toHaveValue('The new page is online.')
    await expect(send(page)).toHaveText('Send to Slack')
    expect(await arrived(app)).toEqual([1, 1])

    await app.evaluate(() => { (globalThis as any).sheet.slackFails = '' })
    page.once('dialog', question => question.accept())
    await send(page).click()
    await expect(sheet(page).getByText('Jira comment already posted · Slack message posted.')).toBeVisible()
    await expect(sheet(page).getByRole('alert')).toHaveCount(0)
    await expect(sheet(page).getByRole('textbox', { name: 'Update' })).toHaveValue('')
    expect(await arrived(app)).toEqual([1, 2])
  })
})

const world = (app: ElectronApplication, values: object) => app.evaluate((_electron, values) => { Object.assign((globalThis as any).sheet, values) }, values)
const attach = async (page: Page, app: ElectronApplication, chosen: string[]) => {
  await world(app, { chosen })
  await sheet(page).getByRole('button', { name: 'Attach', exact: true }).click()
  for (const name of chosen) await expect(sheet(page).getByRole('button', { name: `Remove ${name}` })).toBeVisible()
}
const detach = (page: Page, name: string) => sheet(page).getByRole('button', { name: `Remove ${name}` }).click()

test('a comment that Jira has is not sent again when only the files change', async () => {
  await withReport(async (page, app) => {
    const got = () => app.evaluate(() => { const { jira, slack, files } = (globalThis as any).sheet; return { jira: jira.map((one: any) => one.attachments.map((file: any) => file.id)), slack: slack.map((one: any) => one.attachmentIds), files } })
    page.on('dialog', question => void question.dismiss())
    await opener(page).click()
    await attach(page, app, ['plan.txt', 'costs.txt'])
    await world(app, { slackFails: 'Slack files.completeUploadExternal failed: not_in_channel' })
    await send(page).click()
    await expect(sheet(page).getByText('Jira comment posted, 2 files uploaded.')).toBeVisible()
    await expect(send(page)).toHaveText('Send to Slack')
    // Without one file: Jira has everything, and only Slack is asked again.
    await detach(page, 'plan.txt')
    await expect(send(page)).toHaveText('Send to Slack')
    await send(page).click()
    await expect(sheet(page).getByText('Jira comment already posted.')).toBeVisible()
    // Another file is still missing in Jira. It goes there without a second comment.
    await attach(page, app, ['photo.txt'])
    await expect(send(page)).toHaveText('Send to Jira and Slack')
    await send(page).click()
    await expect(sheet(page).getByText('Jira comment already posted, 2 files uploaded.')).toBeVisible()
    expect(await got()).toEqual({
      jira: [['jira-plan.txt', 'jira-costs.txt']], files: [['file plan.txt', 'file costs.txt'], ['file photo.txt']],
      slack: [['file plan.txt', 'file costs.txt'], ['file costs.txt'], ['file costs.txt', 'file photo.txt']]
    })
    await detach(page, 'costs.txt')
    await detach(page, 'photo.txt')
    await world(app, { slackFails: '' })
    await send(page).click()
    await expect(sheet(page).getByText('Jira comment already posted · Slack message posted.')).toBeVisible()
    expect((await got()).jira).toHaveLength(1)
    expect((await got()).slack.at(-1)).toEqual([])
    await expect(sheet(page).getByRole('textbox', { name: 'Update' })).toHaveValue('')
  })
})

test('another text is another comment, and a message that Slack has stays one message when a file is removed', async () => {
  await withReport(async (page, app) => {
    const text = sheet(page).getByRole('textbox', { name: 'Update' }), asked: string[] = []
    page.on('dialog', question => { asked.push(question.message()); void question.accept() })
    await opener(page).click()
    await attach(page, app, ['plan.txt', 'costs.txt'])
    await world(app, { jiraFails: 'JIRA 503: gateway' })
    await send(page).click()
    await expect(sheet(page).getByText('Slack message and 2 files posted.')).toBeVisible()
    await detach(page, 'plan.txt')
    await expect(send(page)).toHaveText('Send to Jira')
    await send(page).click()
    // The answer of Jira was lost, so it is asked before the comment goes there again, also without the file.
    await expect.poll(() => asked).toEqual([expect.stringContaining('It is not known whether the last try arrived')])
    await expect(sheet(page).getByText('Slack message already posted.')).toBeVisible()
    await world(app, { jiraFails: '' })
    await text.fill('The new page is online since noon.')
    await expect(send(page)).toHaveText('Send to Jira and Slack')
    await send(page).click()
    await expect(text).toHaveValue('')
    expect(asked).toHaveLength(1)
    const { jira, slack } = await app.evaluate(() => (globalThis as any).sheet)
    expect(slack.map((one: any) => [one.text, one.attachmentIds])).toEqual([
      ['The new page is online.', ['file plan.txt', 'file costs.txt']], ['The new page is online since noon.', ['file costs.txt']]
    ])
    // Of the two files in Jira the comment names the one that is still part of the update.
    expect(jira.map((one: any) => one.attachments)).toEqual([
      ['plan.txt', 'costs.txt'], ['costs.txt'], ['costs.txt']
    ].map(names => names.map(name => ({ id: `jira-${name}`, filename: name }))))
  })
})

test('a message to Slack whose answer was lost is asked about before it goes there again, also without its file', async () => {
  await withReport(async (page, app) => {
    const asked: string[] = []
    page.on('dialog', question => { asked.push(question.message()); void question.dismiss() })
    await opener(page).click()
    await attach(page, app, ['plan.txt'])
    await world(app, { slackFails: 'The operation was aborted due to timeout' })
    await send(page).click()
    await expect(sheet(page).getByText('Slack message not confirmed.', { exact: false })).toBeVisible()
    await detach(page, 'plan.txt')
    await send(page).click()
    await expect.poll(() => asked).toEqual([expect.stringContaining('It is not known whether the last try arrived')])
    await expect(send(page)).toHaveText('Send to Slack')
    expect(await app.evaluate(() => (globalThis as any).sheet.slack.length)).toBe(1)
  })
})

test('a service that is switched off or not connected gets nothing, and the button says so', async () => {
  await withReport(async (page, app) => {
    await opener(page).click()
    const toJira = sheet(page).getByRole('switch', { name: 'Send to Jira' })
    const toSlack = sheet(page).getByRole('switch', { name: 'Send to Slack' })
    await toJira.click()
    await toSlack.click()
    await expect(send(page)).toHaveText('Send update')
    await expect(send(page)).toHaveAttribute('aria-disabled', 'true')
    await toJira.click()
    await expect(toJira).toHaveAttribute('aria-checked', 'true')
    await expect(toSlack).toHaveAttribute('aria-checked', 'false')
    await expect(send(page)).toHaveText('Send to Jira')
    await send(page).click()
    await expect(sheet(page).getByText('Jira comment posted.')).toBeVisible()
    expect(await arrived(app)).toEqual([1, 0])
    // Nothing to send yet.
    await expect(send(page)).toHaveAttribute('aria-disabled', 'true')

    await sheet(page).getByRole('button', { name: 'Close customer update' }).click()
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('slack:getStatus')
      ipcMain.handle('slack:getStatus', () => ({ configured: false, hasToken: false, mappings: {} }))
    })
    await opener(page).click()
    await expect(line(page, 'Slack')).toContainText('Not connected')
    await expect(toSlack).toHaveCount(0)
    await expect(send(page)).toHaveText('Send to Jira')
    await line(page, 'Slack').getByRole('button', { name: 'Connect in Settings' }).click()
    await expect(page.getByRole('tab', { name: 'Settings', exact: true })).toHaveAttribute('aria-selected', 'true')
  })
})

test('a customer without a work item sends nothing to the one of the customer before', async () => {
  await withReport(async (page, app) => {
    const customer = sheet(page).getByRole('textbox', { name: 'Customer' })
    await opener(page).click()
    await expect(line(page, 'Jira')).toContainText('TEST-1')
    await line(page, 'For').getByRole('button', { name: /^For/ }).click()
    await customer.click()
    await page.getByRole('option', { name: /^Northwind/ }).click()
    await expect(line(page, 'Jira')).toContainText('No work item for this customer')
    await expect(send(page)).toHaveText('Send update')
    await expect(send(page)).toHaveAttribute('aria-disabled', 'true')
    await send(page).click({ force: true })
    expect(await arrived(app)).toEqual([0, 0])

    // Back to the first one its own work item is there again; without any customer there is none.
    await customer.click()
    await page.getByRole('option', { name: /^Acme Labs/ }).click()
    await expect(line(page, 'Jira')).toContainText('TEST-1')
    await expect(send(page)).toHaveText('Send to Jira and Slack')
    await sheet(page).locator('.pick-field').filter({ hasText: 'Customer' }).locator('.mantine-InputClearButton-root').click()
    await expect(customer).toHaveValue('')
    await expect(line(page, 'Jira')).toContainText('Choose a customer first')
    await expect(send(page)).toHaveAttribute('aria-disabled', 'true')
  })
})

/** Acme Labs and Northwind with a work item and a channel of their own. The channels named in `late` answer only after `arrive`. */
const twoCustomers = (app: ElectronApplication) => app.evaluate(({ ipcMain }) => {
  const state = (globalThis as any).sheet
  let waiting: (() => void)[] = []
  Object.assign(state, { late: [], moves: [], arrive: () => { state.late = []; waiting.forEach(go => go()); waiting = [] } })
  const mock = (channel: string, answer: (...args: any[]) => unknown) => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async (_event, ...args) => {
      if (state.late.includes(channel)) await new Promise<void>(go => waiting.push(go))
      return answer(...args)
    })
  }
  const slack = (customerName: string, channelId: string, channelName: string) => ({ [customerName]: { customerName, channelId, channelName, updatedAt: '2026-01-01' } })
  const said = (source: string, id: string, authorName: string, text: string) => [{ id, source, authorId: id, authorName, avatarUrl: null, text, createdAt: '2026-01-05T09:12:00' }]
  state.channels = { ...slack('Acme Labs', 'C1', 'acme'), ...slack('Northwind', 'C2', 'northwind') }
  mock('jira:getMappings', () => ({ 'Acme Labs': 'TEST-1', Northwind: 'ORCH-1' }))
  mock('jira:getWorkItems', epic => [{ key: epic === 'TEST-1' ? 'TEST-3' : 'ORCH-3', summary: 'Shop', timespent: 0, estimateSeconds: 0, subtasks: [] }])
  mock('jira:getTransitions', key => [{ id: '31', name: 'Next', toStatusName: key.startsWith('TEST') ? 'Done' : 'Cancelled' }])
  mock('jira:transitionIssue', move => { state.moves.push(move); return true })
  mock('jira:addComment', payload => { state.jira.push(payload); return { id: '10' } })
  mock('jira:getRecentComments', key => said('jira', '9', 'Dana Example', `Comment in ${key}`))
  mock('slack:getStatus', () => ({ configured: true, hasToken: true, accountScope: 'invented', mappings: state.channels }))
  mock('slack:getChannels', () => [])
  mock('slack:getRecentMessages', id => said('slack', '1.1', 'Lee Example', `Message in ${id}`))
})
const arrive = (app: ElectronApplication) => app.evaluate(() => (globalThis as any).sheet.arrive())
const choose = async (page: Page, row: string, field: string, option: string | RegExp) => {
  const box = sheet(page).getByRole('textbox', { name: field })
  if (!await box.count()) await line(page, row).locator('.tu-open').click()
  await box.click()
  await page.getByRole('option', { name: option }).click()
}

test('the messages below an update are those of its work item and its channel, also while the next ones load', async () => {
  await withReport(async (page, app) => {
    const messages = sheet(page).getByRole('region', { name: 'Recent messages' }).locator('.up-words')
    const read = sheet(page).getByRole('button', { name: 'Refresh recent Jira and Slack messages' })
    await opener(page).click()
    await expect(messages).toHaveText(['Comment in TEST-1', 'Message in C1'])
    await world(app, { late: ['jira:getRecentComments', 'slack:getRecentMessages'] })
    await choose(page, 'For', 'Customer', 'Northwind')
    await expect(line(page, 'Slack')).toContainText('#northwind')
    await expect(messages).toHaveCount(0)
    await arrive(app)
    await expect(messages).toHaveText(['Comment in ORCH-1', 'Message in C2'])

    // Another customer is chosen while this update is still on its way.
    await world(app, { late: ['jira:addComment'] })
    await send(page).click()
    await choose(page, 'For', 'Customer', 'Acme Labs')
    await expect(messages).toHaveText(['Comment in TEST-1', 'Message in C1'])
    await arrive(app)
    await expect(sheet(page).getByText('Jira comment posted · Slack message posted.')).toBeVisible()
    await expect(read).toBeEnabled()
    await expect(messages).toHaveText(['Comment in TEST-1', 'Message in C1'])
  }, twoCustomers)
})

test('a customer or a channel that is chosen while the channels load is not changed back, and nothing goes to the channel of the first one', async () => {
  await withReport(async (page, app) => {
    const channel = line(page, 'Slack'), close = () => sheet(page).getByRole('button', { name: 'Close customer update' }).click()
    await world(app, { late: ['slack:getChannels'] })
    await opener(page).click()
    await choose(page, 'For', 'Customer', 'Northwind')
    await expect(channel).toContainText('#northwind')
    await arrive(app)
    await send(page).click()
    await expect(sheet(page).getByText('Jira comment posted · Slack message posted.')).toBeVisible()
    await close()

    await world(app, { late: ['slack:getChannels'] })
    await opener(page).click()
    await expect(channel).toContainText('#acme')
    await choose(page, 'Slack', 'Slack channel', '#northwind')
    await arrive(app)
    await send(page).click()
    await expect(sheet(page).getByText('Jira comment posted · Slack message posted.')).toBeVisible()
    const { jira, slack } = await app.evaluate(() => (globalThis as any).sheet)
    expect(jira.map((one: any) => one.issueKey)).toEqual(['ORCH-1', 'TEST-1'])
    expect(slack.map((one: any) => one.channelId)).toEqual(['C2', 'C2'])
    await close()

    // The team has another channel for this customer now. Whoever chose none gets it.
    await app.evaluate(() => { Object.assign((globalThis as any).sheet.channels['Acme Labs'], { channelId: 'C3', channelName: 'acme-new' }) })
    await opener(page).click()
    await expect(channel).toContainText('#acme-new')
  }, twoCustomers)
})

test('a status is changed only in the work item for which it was chosen, also while the list of work items loads', async () => {
  await withReport(async (page, app) => {
    const jira = line(page, 'Jira'), status = 'Status change (optional)', moves = () => app.evaluate(() => (globalThis as any).sheet.moves)
    const sent = async () => {
      await send(page).click()
      await expect(sheet(page).getByText(/^Jira comment posted.* · Slack message posted\.$/)).toBeVisible()
    }
    await opener(page).click()
    await choose(page, 'Jira', 'Jira work item', /^TEST-3/)
    await sheet(page).getByRole('button', { name: 'Close customer update' }).click()
    await world(app, { late: ['jira:getWorkItems'] })
    await opener(page).click()
    await choose(page, 'Jira', 'Jira work item', /^TEST-3/)
    await choose(page, 'Jira', status, /^Done/)
    await arrive(app)
    await page.waitForTimeout(300)
    await expect(sheet(page).getByRole('textbox', { name: status })).toHaveValue('Done')
    await sent()
    expect(await moves()).toEqual([{ issueKey: 'TEST-3', transitionId: '31' }])

    await sheet(page).getByRole('textbox', { name: 'Update' }).fill('The numbers of Northwind')
    await choose(page, 'Jira', status, /^Done/)
    await world(app, { late: ['jira:getWorkItems'] })
    await choose(page, 'For', 'Customer', 'Northwind')
    await expect(sheet(page).getByRole('textbox', { name: status })).toHaveValue('')
    await sent()
    // The same number means something else there.
    expect(await moves()).toHaveLength(1)
  }, twoCustomers)
})

test('a connection that is still being read says so, and one that cannot be read leads to Settings', async () => {
  const slackStatus = (app: ElectronApplication, fails: boolean) => app.evaluate(({ ipcMain }, fails) => {
    ipcMain.removeHandler('slack:getStatus')
    ipcMain.handle('slack:getStatus', () => fails ? Promise.reject(Error('EACCES')) : new Promise(() => {}))
  }, fails)
  await withReport(async (page, app) => {
    await opener(page).click()
    await expect(line(page, 'Slack')).toContainText('Checking…')
    await expect(send(page)).toHaveText('Send to Jira')
    await sheet(page).getByRole('button', { name: 'Close customer update' }).click()
    await slackStatus(app, true)
    await opener(page).click()
    await expect(line(page, 'Slack')).toContainText('Not connected')
    await expect(line(page, 'Slack').getByRole('button', { name: 'Connect in Settings' })).toBeVisible()
  }, app => slackStatus(app, false))
})

test('the sheet takes the focus and gives it back, and what was written there waits behind another tab', async () => {
  await withReport(async page => {
    await opener(page).focus()
    await page.keyboard.press('Enter')
    const text = sheet(page).getByRole('textbox', { name: 'Update' })
    await expect(text).toBeFocused()
    expect(await text.evaluate((field: HTMLTextAreaElement) => field.selectionStart === field.value.length)).toBe(true)
    // The tools are one stop on the way to Send; the arrow keys go through them.
    await page.keyboard.press('Tab')
    await expect(sheet(page).getByRole('button', { name: 'Bold selected text' })).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await expect(sheet(page).getByRole('button', { name: 'Italicize selected text' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(send(page)).toBeFocused()
    // Tab stays in the sheet, because the form behind it cannot be seen.
    await sheet(page).getByRole('button', { name: 'Close customer update' }).focus()
    await page.keyboard.press('Shift+Tab')
    await expect(sheet(page).locator(':focus')).toHaveCount(1)

    await text.fill('Half written')
    await page.getByRole('tab', { name: 'Botti', exact: true }).click()
    await expect(sheet(page)).toHaveCount(0)
    await page.getByRole('tab', { name: 'Log', exact: true }).click()
    await expect(text).toHaveValue('Half written')

    await page.keyboard.press('Escape')
    await expect(sheet(page)).toHaveCount(0)
    await opener(page).click()
    await page.keyboard.press('Escape')
    await expect(sheet(page)).toHaveCount(0)
    await expect(opener(page)).toBeFocused()
    await expect(page.getByLabel('Comment', { exact: true })).toHaveValue('The new page is online.')
  })
})

test('a text of one\'s own is still there after the sheet was closed, a text that only came from the report is not', async () => {
  await withReport(async (page, app) => {
    const text = sheet(page).getByRole('textbox', { name: 'Update' }), comment = page.getByLabel('Comment', { exact: true })
    const close = async () => { await sheet(page).getByRole('button', { name: 'Close customer update' }).click(); await expect(sheet(page)).toHaveCount(0) }
    await opener(page).click()
    await expect(text).toHaveValue('The new page is online.')
    await close()
    await comment.fill('The new page is tested.')
    await opener(page).click()
    await expect(text).toHaveValue('The new page is tested.')
    await text.fill('Please look at it until Sunday.')
    await page.keyboard.press('Escape')
    await expect(sheet(page)).toHaveCount(0)
    await comment.fill('The new page is ready.')
    await opener(page).click()
    await expect(text).toHaveValue('Please look at it until Sunday.')
    await expect(line(page, 'Jira')).toContainText('TEST-1')

    // Clear asks first, and No keeps every word.
    const answer = (yes: boolean) => page.evaluate(yes => { window.confirm = question => { (window as any).asked = question; return yes } }, yes)
    await answer(false)
    await sheet(page).getByRole('button', { name: 'Clear', exact: true }).click()
    expect(await page.evaluate(() => (window as any).asked)).toBe('Clear the text?')
    await expect(text).toHaveValue('Please look at it until Sunday.')
    await answer(true)
    await sheet(page).getByRole('button', { name: 'Clear', exact: true }).click()
    await expect(text).toHaveValue('')
    await expect(sheet(page).getByText('Still needed: a text', { exact: true })).toBeVisible()
    expect(await arrived(app)).toEqual([0, 0])

    // What was sent does not come back with the next report.
    await text.fill('It is online now.')
    await send(page).click()
    await expect(sheet(page).getByText('Jira comment posted · Slack message posted.')).toBeVisible()
    await close()
    await opener(page).click()
    await expect(text).toHaveValue('The new page is ready.')
  })
})

test('files beyond ten are not added, and the sheet says how many', async () => {
  await withReport(async (page, app) => {
    const text = sheet(page).getByRole('textbox', { name: 'Update' }), attached = sheet(page).getByRole('list', { name: 'Attached' }).getByRole('listitem')
    const names = (first: number, last: number, kind: string) => Array.from({ length: last - first + 1 }, (_, index) => `${kind} ${first + index}`)
    await opener(page).click()
    await attach(page, app, names(1, 8, 'file'))
    await world(app, { chosen: names(1, 5, 'picture') })
    await sheet(page).getByRole('button', { name: 'Insert image' }).click()
    await expect(sheet(page).getByRole('alert')).toHaveText('3 files were not added. An update can have 10 files at most.')
    await expect(attached).toHaveCount(10)
    // Only a picture that is attached is named in the text.
    await expect(text).toHaveValue('The new page is online.\n🖼️ picture 1\n🖼️ picture 2')
    await world(app, { chosen: ['one more'] })
    await sheet(page).getByRole('button', { name: 'Attach', exact: true }).click()
    await expect(sheet(page).getByRole('alert')).toHaveText('1 file was not added. An update can have 10 files at most.')
    await detach(page, 'file 1')
    await sheet(page).getByRole('button', { name: 'Attach', exact: true }).click()
    await expect(sheet(page).getByRole('alert')).toHaveCount(0)
    await expect(attached.last()).toContainText('one more')
    await expect(attached).toHaveCount(10)
  })
})

phoneTest('on a phone a file that is still on its way says so, and the update waits for it', async () => {
  await withReport(async (page, app) => {
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('integration:selectAttachments')
      ipcMain.handle('integration:selectAttachments', () => new Promise(done => {
        (globalThis as any).sheet.arrive = () => done([{ id: 'file photo.jpg', name: 'photo.jpg', size: 9, mimeType: 'image/jpeg' }])
      }))
    })
    await opener(page).click()
    await expect(send(page)).toBeEnabled()
    await sheet(page).getByRole('button', { name: 'Insert image', exact: true }).click()
    await expect(sheet(page).getByText('Adding…', { exact: true })).toBeVisible()
    await expect(send(page)).toBeDisabled()
    // What is typed meanwhile stays.
    const update = sheet(page).getByRole('textbox', { name: 'Update' })
    await update.fill('The new page is online. A picture is below.')
    await app.evaluate(() => (globalThis as any).sheet.arrive())
    await expect(sheet(page).getByRole('button', { name: 'Remove photo.jpg' })).toBeVisible()
    await expect(update).toHaveValue('The new page is online. A picture is below.\n🖼️ photo.jpg')
    await expect(sheet(page).getByText('Adding…', { exact: true })).toHaveCount(0)
    await expect(send(page)).toBeEnabled()
  }, async app => onPhone(await app.firstWindow(), 375, 812))
})

test('an update that was begun waits behind a reply and comes back with its file, its status and what has arrived already', async () => {
  await withReport(async (page, app) => {
    const text = sheet(page).getByRole('textbox', { name: 'Update' }), answer = sheet(page).getByRole('textbox', { name: 'Reply', exact: true })
    const reply = async () => {
      await sheet(page).getByRole('button', { name: 'Reply to נועה הדגמה on Jira' }).click()
      await expect(answer).toHaveValue('@[נועה הדגמה] ')
      await expect(sheet(page).getByRole('list', { name: 'Attached' })).toHaveCount(0)
    }
    const back = async (words: string) => {
      await expect(text).toHaveValue(words)
      await expect(sheet(page).getByRole('button', { name: 'Remove plan.txt' })).toBeVisible()
      await expect(line(page, 'Jira')).toContainText('Status changes to Done')
    }
    await opener(page).click()
    await text.fill('Half written')
    await attach(page, app, ['plan.txt'])
    await line(page, 'Jira').getByRole('button', { name: /^Jira/ }).click()
    await sheet(page).getByRole('textbox', { name: 'Status change (optional)' }).click()
    await page.getByRole('option', { name: /^Done/ }).click()
    await reply()
    await answer.fill('')
    await sheet(page).getByRole('button', { name: 'Close customer update' }).click()
    await opener(page).click()
    await expect(answer).toHaveValue('')
    await sheet(page).getByRole('button', { name: 'Cancel', exact: true }).click()
    await back('Half written')

    // One half has arrived. The reply in between does not make the app forget that.
    await text.fill('All written')
    await world(app, { slackFails: 'Slack files.completeUploadExternal failed: not_in_channel' })
    await send(page).click()
    await expect(send(page)).toHaveText('Send to Slack')
    await reply()
    await answer.fill('@[נועה הדגמה] Thank you')
    await send(page).click()
    await expect(sheet(page).getByText('Jira reply posted.')).toBeVisible()
    await back('All written')
    await expect(send(page)).toHaveText('Send to Slack')
    await world(app, { slackFails: '' })
    page.once('dialog', question => void question.accept()) // whether the first try arrived after all
    await send(page).click()
    await expect(sheet(page).getByText(/^Jira comment already posted.* · Slack message and 1 file posted\.$/)).toBeVisible()
    await expect(text).toHaveValue('')
    const { jira, slack } = await app.evaluate(() => (globalThis as any).sheet)
    expect(jira.map((one: any) => [one.text, one.attachments.length])).toEqual([['All written', 1], ['\u200F@[נועה הדגמה] Thank you', 0]])
    expect(slack.map((one: any) => one.text)).toEqual(['All written', 'All written'])
  })
})

test('a reply that was begun waits behind another reply, and both go to where the message was', async () => {
  await withReport(async (page, app) => {
    const text = sheet(page).getByRole('textbox', { name: 'Update' }), answer = sheet(page).getByRole('textbox', { name: 'Reply', exact: true })
    const reply = (to: string) => sheet(page).getByRole('button', { name: `Reply to ${to}` }).click()
    const task = async (name: string) => {
      await page.locator('#manual-task').fill(name)
      await page.getByRole('option', { name: new RegExp(`^${name}`) }).click()
    }
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('slack:getRecentMessages')
      ipcMain.handle('slack:getRecentMessages', () => [{ id: '7.7', source: 'slack', authorId: 'U7', authorName: 'Dana Example', avatarUrl: null, text: 'When is it ready?', createdAt: '2026-01-05T09:12:00' }])
    })
    await task('Old page')
    await opener(page).click()
    await expect(line(page, 'Jira')).toContainText('TEST-6')
    await text.fill('Half written')
    await reply('Dana Example on Slack')
    await answer.fill('@[Dana Example] On Sunday')
    await reply('נועה הדגמה on Jira')
    await reply('נועה הדגמה on Jira') // nothing was written in this one, so it does not wait
    await expect(answer).toHaveValue('@[נועה הדגמה] ')
    await answer.fill('@[נועה הדגמה] Thank you')
    // The same customer has another work item in the report now. The reply stays where the message is.
    await sheet(page).getByRole('button', { name: 'Close customer update' }).click()
    await task('Landing page')
    await opener(page).click()
    await expect(line(page, 'Jira')).toContainText('TEST-6')
    await send(page).click()
    await expect(answer).toHaveValue('@[Dana Example] On Sunday')
    await send(page).click()
    await expect(text).toHaveValue('Half written')
    await expect(line(page, 'Jira')).toContainText('TEST-7')
    const { jira, slack } = await app.evaluate(() => (globalThis as any).sheet)
    expect(jira.map((one: any) => [one.issueKey, one.text])).toEqual([['TEST-6', '\u200F@[נועה הדגמה] Thank you']])
    expect(slack.map((one: any) => [one.threadTs, one.text])).toEqual([['7.7', '@[Dana Example] On Sunday']])
  }, async app => {
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('supabase:getSharedFictiveTasks')
      ipcMain.handle('supabase:getSharedFictiveTasks', () => ({ available: true, globalHoursAvailable: true, tasks: ['Old page', 'Landing page'].map((name, index) => ({
        id: `shared:${index}`, virtual: true, shared: true, projectName: 'Website revamp', customerName: 'Acme Labs', name, cappedHours: null,
        notes: '', jiraIssueKey: `TEST-${6 + index}`, source: 'manual', hrsTaskIds: ['101'], createdAt: '2026-01-01T08:00:00Z', updatedAt: '2026-01-01T08:00:00Z'
      })) }))
    })
  })
})

test('while an update is sent no other one begins, and what went wrong is still there after the sheet was closed', async () => {
  await withReport(async (page, app) => {
    const text = sheet(page).getByRole('textbox', { name: 'Update' }), close = () => sheet(page).getByRole('button', { name: 'Close customer update' }).click()
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('slack:postMessage')
      ipcMain.handle('slack:postMessage', () => new Promise((_done, stop) => { (globalThis as any).sheet.stop = () => stop(Error('Slack chat.postMessage failed: not_in_channel')) }))
    })
    await opener(page).click()
    await text.fill('A long update')
    await send(page).click()
    await expect(send(page)).toHaveText('Sending…')
    await close()
    const sending = page.getByRole('button', { name: 'Sending the update…', exact: true })
    await expect(sending).toBeDisabled()
    await app.evaluate(() => (globalThis as any).sheet.stop())
    await expect(sending).toHaveCount(0)
    await opener(page).click()
    await expect(text).toHaveValue('A long update')
    await expect(sheet(page).getByRole('alert')).toHaveText('Slack message not confirmed. The Slack app is not in this channel. Invite it there first.')
    await expect(sheet(page).getByText('Jira comment posted.')).toBeVisible()
    await expect(send(page)).toHaveText('Send to Slack')
  })
})

test('an update that did not arrive behind a closed sheet is told on Log, and opens as it was sent', async () => {
  await withReport(async (page, app) => {
    const note = page.locator('.log-messages').getByRole('alert'), text = sheet(page).getByRole('textbox', { name: 'Update' })
    const close = () => sheet(page).getByRole('button', { name: 'Close customer update' }).click()
    await world(app, { late: ['jira:addComment'], slackFails: 'Slack chat.postMessage failed: not_in_channel' })
    await opener(page).click()
    await send(page).click()
    await close()
    // Meanwhile the next report is written, for another customer.
    await page.locator('#manual-project').fill('Core')
    await page.getByRole('option', { name: /^Core platform/ }).click()
    await expect(note).toHaveCount(0)
    await arrive(app)
    await expect(note).toContainText('The update for Acme Labs did not arrive everywhere. Slack message not confirmed. The Slack app is not in this channel. Invite it there first.')
    await note.getByRole('button', { name: 'Open the update' }).click()
    await expect(text).toHaveValue('The new page is online.')
    await expect(line(page, 'For')).toContainText('Acme Labs')
    await expect(line(page, 'Jira')).toContainText('TEST-1')
    await expect(sheet(page).getByRole('alert')).toContainText('Slack message not confirmed.')
    await expect(send(page)).toHaveText('Send to Slack')
    // Seen once, it is not told again.
    await close()
    await expect(note).toHaveCount(0)
    const { jira, slack } = await app.evaluate(() => (globalThis as any).sheet)
    expect([jira.map((one: any) => one.issueKey), slack.map((one: any) => one.channelId)]).toEqual([['TEST-1'], ['C1']])
  }, twoCustomers)
})

test('nothing changes the text or the files while they are sent, so a second try sends the comment only once', async () => {
  await withReport(async (page, app) => {
    await people(app)
    await twoCustomers(app)
    await world(app, { late: ['jira:addComment'], slackFails: 'Slack chat.postMessage failed: not_in_channel' })
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('slack:postMessage')
      ipcMain.handle('slack:postMessage', () => { throw Error((globalThis as any).sheet.slackFails) })
    })
    await opener(page).click()
    await attach(page, app, ['plan.txt'])
    const text = sheet(page).getByRole('textbox', { name: 'Update' }), names = sheet(page).getByRole('listbox', { name: 'People' })
    await text.focus()
    await page.keyboard.press('End')
    await page.keyboard.type(' @No')
    await expect(names.getByRole('option')).toHaveCount(2)
    await send(page).press('Enter') // the list of people covers it, but Tab leads there
    await expect(send(page)).toHaveText('Sending…')
    await expect(names).toHaveCount(0)
    for (const name of ['Remove plan.txt', 'Bold selected text', 'Italicize selected text', 'Toggle bulleted list', 'Toggle numbered list', 'Left to right', 'Right to left', 'Tidy up', 'Clear'])
      await expect(sheet(page).getByRole('button', { name, exact: true }), name).toBeDisabled()
    await arrive(app)
    await expect(send(page)).toHaveText('Send to Slack')
    await expect(sheet(page).getByRole('button', { name: 'Tidy up', exact: true })).toBeEnabled()
    await send(page).click()
    await expect(sheet(page).getByText('Jira comment already posted.')).toBeVisible()
    expect((await arrived(app))[0]).toBe(1)
  })
})

test('the work item that was chosen for an update stays, and its files do not go along to another customer', async () => {
  await withReport(async (page, app) => {
    const text = sheet(page).getByRole('textbox', { name: 'Update' })
    const close = () => sheet(page).getByRole('button', { name: 'Close customer update' }).click()
    await opener(page).click()
    await line(page, 'Jira').getByRole('button', { name: /^Jira/ }).click()
    await sheet(page).getByRole('textbox', { name: 'Jira work item' }).click()
    await page.getByRole('option', { name: /^TEST-2/ }).click()
    await text.fill('Only for Acme')
    await attach(page, app, ['prices.txt'])
    await close()
    await opener(page).click()
    await expect(text).toHaveValue('Only for Acme')
    await expect(line(page, 'Jira')).toContainText('TEST-2')
    await close()
    await page.locator('#manual-project').fill('Core')
    await page.getByRole('option', { name: /^Core platform/ }).click()
    // What was written for the first customer is given up only after a question, and No brings it back whole.
    const answer = (yes: boolean) => page.evaluate(yes => { window.confirm = question => { (window as any).asked = question; return yes } }, yes)
    await answer(false)
    await opener(page).click()
    expect(await page.evaluate(() => (window as any).asked)).toBe('The update for Acme Labs was not sent yet. Discard it?')
    await expect(line(page, 'For')).toContainText('Acme Labs')
    await expect(line(page, 'Jira')).toContainText('TEST-2')
    await expect(text).toHaveValue('Only for Acme')
    await expect(sheet(page).getByRole('list', { name: 'Attached' })).toContainText('prices.txt')
    await close()
    await answer(true)
    await opener(page).click()
    await expect(line(page, 'For')).toContainText('Northwind')
    await expect(text).toHaveValue('The new page is online.')
    await expect(sheet(page).getByRole('list', { name: 'Attached' })).toHaveCount(0)
    // Nothing of one's own is in it now, so nobody is asked again.
    await page.evaluate(() => { delete (window as any).asked })
    await close()
    await page.locator('#manual-project').fill('Website')
    await page.getByRole('option', { name: /^Website revamp/ }).click()
    await opener(page).click()
    await expect(line(page, 'For')).toContainText('Acme Labs')
    expect(await page.evaluate(() => (window as any).asked)).toBeUndefined()
  })
})

/** Another customer is chosen in the report, and the question before something is lost is kept and answered. */
const northwind = async (page: Page) => {
  await page.locator('#manual-project').fill('Core')
  await page.getByRole('option', { name: /^Core platform/ }).click()
}
const answer = (page: Page, yes: boolean) => page.evaluate(yes => { window.confirm = question => { (window as any).asked = question; return yes } }, yes)
const asked = (page: Page) => page.evaluate(() => { const { asked } = window as any; delete (window as any).asked; return asked })

test('No to the question keeps an update whole: it goes to its own customer, its work item and its channel', async () => {
  await withReport(async (page, app) => {
    const text = sheet(page).getByRole('textbox', { name: 'Update' })
    await opener(page).click()
    await text.fill('Only for Acme: the price is 100')
    await sheet(page).getByRole('button', { name: 'Close customer update' }).click()
    await northwind(page)
    await answer(page, false)
    await opener(page).click()
    expect(await asked(page)).toBe('The update for Acme Labs was not sent yet. Discard it?')
    await expect(line(page, 'For')).toContainText('Acme Labs')
    await expect(line(page, 'Jira')).toContainText('TEST-1')
    await expect(line(page, 'Slack')).toContainText('acme')
    await send(page).click()
    await expect.poll(() => arrived(app)).toEqual([1, 1])
    const { jira, slack } = await app.evaluate(() => (globalThis as any).sheet)
    expect([jira[0].issueKey, slack[0].channelId]).toEqual(['TEST-1', 'C1'])
  }, twoCustomers)
})

test('a reply of which only the button was pressed is nothing to ask about', async () => {
  await withReport(async page => {
    const text = sheet(page).getByRole('textbox', { name: /^(Update|Reply)$/ }), close = () => sheet(page).getByRole('button', { name: 'Close customer update' }).click()
    const reply = () => sheet(page).getByRole('button', { name: /^Reply to / }).first().click()
    await answer(page, false)
    await opener(page).click()
    await reply()
    await expect(text).toHaveValue(/^@/)
    await close()
    await northwind(page)
    await opener(page).click()
    expect(await asked(page)).toBeUndefined()
    await expect(line(page, 'For')).toContainText('Northwind')
    await expect(text).toHaveValue('The new page is online.')
    // With words of one's own it is.
    await reply()
    await page.keyboard.type('It is ready on Sunday.')
    await close()
    await page.locator('#manual-project').fill('Website')
    await page.getByRole('option', { name: /^Website revamp/ }).click()
    await opener(page).click()
    expect(await asked(page)).toBe('The update for Northwind was not sent yet. Discard it?')
    await expect(text).toHaveValue(/It is ready on Sunday\.$/)
  }, twoCustomers)
})

test('an update that failed behind its closed sheet comes into view, the keyboard is where the sheet was opened, and the question says that a part arrived', async () => {
  await withReport(async (page, app) => {
    const note = page.locator('.log-messages').getByRole('alert')
    await page.setViewportSize({ width: 430, height: 560 })
    await world(app, { late: ['jira:addComment'], slackFails: 'Slack chat.postMessage failed: not_in_channel' })
    await opener(page).click()
    await send(page).click()
    await page.keyboard.press('Escape')
    await expect(sheet(page)).toHaveCount(0)
    const sending = page.getByRole('button', { name: 'Sending the update…' })
    await expect(sending).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(sheet(page)).toHaveCount(0)
    await arrive(app)
    await expect(note).toBeInViewport({ ratio: 0.99 })
    await expect(opener(page)).toBeFocused()

    await northwind(page)
    await answer(page, false)
    await opener(page).click()
    expect(await asked(page)).toBe('The update for Acme Labs did not arrive everywhere. Discard it?')
    await expect(send(page)).toHaveText('Send to Slack')
    await sheet(page).getByRole('button', { name: 'Close customer update' }).click()
    await opener(page).click()
    expect(await asked(page), 'also when it was seen in the sheet').toBe('The update for Acme Labs did not arrive everywhere. Discard it?')
  }, twoCustomers)
})

test('a comment that Jira has is not sent there again after the sheet was closed and opened', async () => {
  await withReport(async (page, app) => {
    const close = () => sheet(page).getByRole('button', { name: 'Close customer update' }).click(), text = sheet(page).getByRole('textbox', { name: 'Update' })
    await world(app, { slackFails: 'Slack chat.postMessage failed: not_in_channel' })
    await opener(page).click()
    await send(page).click()
    await expect(send(page)).toHaveText('Send to Slack')
    await close()
    await opener(page).click()
    await expect(send(page)).toHaveText('Send to Slack')
    await world(app, { slackFails: '' })
    await send(page).click()
    await expect.poll(() => arrived(app)).toEqual([1, 2])

    // Another text of the report is another update. It takes the place of the one before only after the question.
    await world(app, { slackFails: 'Slack chat.postMessage failed: not_in_channel' })
    await close()
    await opener(page).click()
    await send(page).click()
    await expect(send(page)).toHaveText('Send to Slack')
    await close()
    await page.getByLabel('Comment', { exact: true }).fill('The new page is tested.')
    await answer(page, false)
    await opener(page).click()
    expect(await asked(page)).toBe('The update for Acme Labs did not arrive everywhere. Discard it?')
    await expect(text).toHaveValue('The new page is online.')
    await close()
    await answer(page, true)
    await opener(page).click()
    await expect(text).toHaveValue('The new page is tested.')
    await expect(send(page)).toHaveText('Send to Jira and Slack')
  })
})

test('an update that fails while the next report is typed moves nothing', async () => {
  await withReport(async (page, app) => {
    await page.setViewportSize({ width: 430, height: 560 })
    await world(app, { late: ['jira:addComment'], slackFails: 'Slack chat.postMessage failed: not_in_channel' })
    await opener(page).click()
    await send(page).click()
    await page.keyboard.press('Escape')
    const comment = page.getByLabel('Comment', { exact: true })
    await comment.fill('The next one')
    const at = () => comment.evaluate(field => Math.round(field.getBoundingClientRect().top))
    const before = await at()
    await arrive(app)
    await expect(page.locator('.log-messages').getByRole('alert')).toHaveCount(1)
    await page.waitForTimeout(600)
    expect(await at()).toBe(before)
  }, twoCustomers)
})

test('bold and italic stand around the words, not around the space that was selected with them', async () => {
  await withReport(async page => {
    await opener(page).click()
    const text = sheet(page).getByRole('textbox', { name: 'Update' })
    const select = (part: string) => text.evaluate((field: HTMLTextAreaElement, part) => field.setSelectionRange(field.value.indexOf(part), field.value.indexOf(part) + part.length), part)
    const selected = () => text.evaluate((field: HTMLTextAreaElement) => field.value.slice(field.selectionStart, field.selectionEnd))
    await text.fill('The $& page is online')
    // Windows takes the space behind a word into the selection.
    await select('$& ')
    await sheet(page).getByRole('button', { name: 'Bold selected text' }).click()
    await expect(text).toHaveValue('The *$&* page is online')
    await expect.poll(selected).toBe('$&')
    await sheet(page).getByRole('button', { name: 'Italicize selected text' }).click()
    await expect(text).toHaveValue('The *_$&_* page is online')
    await text.fill('')
    await sheet(page).getByRole('button', { name: 'Bold selected text' }).click()
    await expect(text).toHaveValue('*bold text*')
    await expect.poll(selected).toBe('bold text')
  })
})

/** Two people whom Jira finds for every name. */
const people = (app: ElectronApplication) => app.evaluate(({ ipcMain }) => {
  ipcMain.removeHandler('jira:searchUsers')
  ipcMain.handle('jira:searchUsers', () => [{ accountId: 'j1', displayName: 'Noa Example', emailAddress: null, avatarUrl: null }, { accountId: 'j2', displayName: 'Noam Example', emailAddress: null, avatarUrl: null }])
})

test('a person is mentioned with the keyboard alone', async () => {
  await withReport(async (page, app) => {
    await people(app)
    await opener(page).click()
    const text = sheet(page).getByRole('textbox', { name: 'Update' })
    await text.focus()
    await page.keyboard.press('End')
    await page.keyboard.type(' @No')
    const found = sheet(page).getByRole('listbox', { name: 'People' }).getByRole('option')
    await expect(found).toHaveCount(2)
    await page.keyboard.press('ArrowDown')
    await expect(found.nth(0)).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(text).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(found.nth(0)).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(found.nth(1)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(sheet(page).getByRole('listbox', { name: 'People' })).toHaveCount(0)
    await expect(text).toHaveValue('The new page is online. @[Noam Example] ')
    await expect(text).toBeFocused()
    expect(await arrived(app)).toEqual([0, 0])
  })
})

test('a person whose name has square brackets is mentioned like everybody else', async () => {
  await withReport(async (page, app) => {
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('jira:searchUsers')
      ipcMain.handle('jira:searchUsers', () => [{ accountId: 'j7', displayName: 'Noam Example [External]', emailAddress: null, avatarUrl: null }])
    })
    await opener(page).click()
    const text = sheet(page).getByRole('textbox', { name: 'Update' })
    await text.focus()
    await page.keyboard.press('End')
    await page.keyboard.type(' @No')
    await sheet(page).getByRole('listbox', { name: 'People' }).getByRole('option', { name: /External/ }).click()
    await expect(text).toHaveValue('The new page is online. @[Noam Example (External)] ')
    await send(page).click()
    await expect(sheet(page).getByText(/^Jira comment posted/)).toBeVisible()
    expect((await app.evaluate(() => (globalThis as any).sheet.jira))[0].mentions).toEqual([{ accountId: 'j7', label: 'Noam Example (External)' }])
  })
})

test('Escape closes an open list first, and only then the sheet with what was written', async () => {
  await withReport(async (page, app) => {
    await people(app)
    await opener(page).click()
    const text = sheet(page).getByRole('textbox', { name: 'Update' })
    await text.fill('Half written')
    await line(page, 'For').getByRole('button', { name: /^For/ }).click()
    await sheet(page).getByRole('textbox', { name: 'Customer' }).click()
    await expect(page.getByRole('option', { name: /^Northwind/ })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('option')).toHaveCount(0)
    await expect(text).toHaveValue('Half written')

    await text.focus()
    await page.keyboard.press('End')
    await page.keyboard.type(' @No')
    const list = sheet(page).getByRole('listbox', { name: 'People' })
    await expect(list).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(list).toHaveCount(0)
    await expect(text).toHaveValue('Half written @No')
    await page.keyboard.press('Escape')
    await expect(sheet(page)).toHaveCount(0)
  })
})

test('it fills the window under the tabs, and long names end inside it', async () => {
  await withReport(async page => {
    await opener(page).click()
    const place = await page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
      const inside = box('.tray-integration-sheet'), cards = box('.up-compose')
      return { left: cards.left, right: innerWidth - cards.right, under: inside.top - box('[role="tablist"]').bottom, bottom: innerHeight - inside.bottom }
    })
    expect(Math.abs(place.left - place.right)).toBeLessThanOrEqual(3)
    expect(place.under).toBeGreaterThanOrEqual(0)
    expect(place.bottom).toBeLessThanOrEqual(2)
    // Nothing of Log can be seen or pressed beside it, also not in the round corners.
    const behind = await sheet(page).evaluate(box => {
      const { left, right, top, bottom } = box.getBoundingClientRect(), middle = (left + right) / 2
      return [[left, top], [right - 1, top], [left, bottom - 1], [middle, bottom - 1], [right - 1, bottom - 1]]
        .map(([x, y]) => document.elementFromPoint(x + 0.5, y + 0.5))
        .filter(hit => hit?.closest('#tray-panel') && !hit.closest('.tray-integration-sheet')).length
    })
    expect(behind).toBe(0)
    // The three rows are one column: their chevrons stand under each other, also where there is no switch.
    const chevrons = await sheet(page).locator('.up-row .tu-chevron').evaluateAll(marks => marks.map(mark => Math.round(mark.getBoundingClientRect().right)))
    expect(chevrons).toHaveLength(3)
    expect(new Set(chevrons).size).toBe(1)

    await line(page, 'Jira').getByRole('button', { name: /^Jira/ }).click()
    await sheet(page).getByRole('textbox', { name: 'Jira work item' }).click()
    const option = page.getByRole('option', { name: /^TEST-2/ })
    await expect(option).toContainText('7:30 logged')
    expect(await option.evaluate(row => row.scrollWidth <= row.clientWidth && row.getBoundingClientRect().right <= innerWidth)).toBe(true)
    await option.click()
    await line(page, 'Jira').getByRole('button', { name: /^Jira/ }).click()
    await expect(line(page, 'Jira')).toContainText(`TEST-2 · ${LONG}`)
    expect(await page.locator('.tray-integration-sheet').evaluate(box => box.scrollWidth <= box.clientWidth)).toBe(true)
    // A Hebrew name starts where the other names start; its text is read from the right.
    const message = sheet(page).locator('.up-message').filter({ hasText: 'נועה הדגמה' })
    const [name, row] = await message.evaluate(item => [item.querySelector('bdi')!.getBoundingClientRect().left, item.getBoundingClientRect().left])
    expect(Math.abs(name - row)).toBeLessThanOrEqual(1)
  })
})

test('choices that do not load are said in the Jira line and can be read again, while the update can be sent', async () => {
  await withReport(async (page, app) => {
    const answer = (fails: boolean) => app.evaluate(({ ipcMain }, fails) => {
      ipcMain.removeHandler('jira:getTransitions')
      ipcMain.handle('jira:getTransitions', () => { if (fails) throw Error('JIRA 503: <html><body>down</body></html>'); return [{ id: '31', name: 'Finish', toStatusName: 'Done' }] })
    }, fails)
    await answer(true)
    await opener(page).click()
    await expect(line(page, 'Jira')).toContainText('Not all choices loaded')
    await expect(sheet(page).getByRole('alert')).toHaveCount(0)
    await expect(send(page)).toHaveText('Send to Jira and Slack')
    await expect(send(page)).toHaveAttribute('aria-disabled', 'false')
    await line(page, 'Jira').getByRole('button', { name: /^Jira/ }).click()
    await expect(line(page, 'Jira')).toContainText('The statuses of this work item did not load. Jira has a problem of its own right now.')
    await answer(false)
    await line(page, 'Jira').getByRole('button', { name: 'Try again' }).click()
    await sheet(page).getByRole('textbox', { name: 'Status change (optional)' }).click()
    await page.getByRole('option', { name: /^Done/ }).click()
    await line(page, 'Jira').getByRole('button', { name: /^Jira/ }).click()
    await expect(line(page, 'Jira')).toContainText('Status changes to Done')
    await sheet(page).getByRole('switch', { name: 'Send to Jira' }).click()
    await expect(line(page, 'Jira')).not.toContainText('Status changes')
  })
})

test('answers of Jira and Slack are told in words', () => {
  const remote = (channel: string, text: string) => Error(`Error invoking remote method '${channel}': Error: ${text}`)
  const told: [Error, 'Jira' | 'Slack', string][] = [
    [remote('slack:postMessage', 'Slack chat.postMessage failed: channel_not_found. The connected Slack bot cannot access the mapped channel.'), 'Slack', 'The Slack app cannot see this channel. Invite it there, or choose another one.'],
    [remote('slack:postMessage', 'Slack chat.postMessage failed: not_in_channel. The connected Slack bot cannot access the mapped channel.'), 'Slack', 'The Slack app is not in this channel. Invite it there first.'],
    [remote('slack:getRecentMessages', 'Slack conversations.history failed: missing_scope. Add channels:history for public channels'), 'Slack', 'The Slack app is not allowed to read messages. Add channels:history and groups:history in Slack, then connect it again in Settings.'],
    [remote('slack:postMessage', 'Slack chat.postMessage failed: token_revoked'), 'Slack', 'Slack no longer accepts the sign-in. Connect it again in Settings.'],
    [remote('jira:addComment', 'JIRA_AUTH_REQUIRED'), 'Jira', 'Jira no longer accepts the sign-in. Connect it again in Settings.'],
    [remote('jira:addComment', 'JIRA 400: {"errorMessages":["Comment body is not valid!"],"errors":{}}'), 'Jira', 'Jira refused it: Comment body is not valid.'],
    [remote('jira:getTransitions', 'JIRA 502: <html><head><title>502</title></head></html>'), 'Jira', 'Jira has a problem of its own right now.'],
    [remote('jira:getTransitions', 'JIRA_REQUEST_TIMEOUT'), 'Jira', 'Jira took too long to answer.'],
    [Error('Delivery not confirmed. Check the destination before retrying. ' + remote('slack:postMessage', 'fetch failed').message), 'Slack', 'Slack could not be reached. Check the connection.'],
    [Error('Delivery not confirmed. Check the destination before retrying. No complete receipt returned.'), 'Slack', 'It may have arrived. Check there before you send it again.'],
    [Error('Check delivery before retrying. No update was sent.'), 'Slack', 'Nothing was sent. First check whether it has already arrived.'],
    [remote('jira:addComment', '{"code":"X1","stack":"at Object.<anonymous>"}'), 'Jira', 'Jira did not answer as expected.']
  ]
  for (const [error, service, words] of told) expect(plainServiceText(error, service)).toBe(words)
  expect(plainServiceText(remote('integration:selectAttachments', 'picture.png exceeds the 25 MB attachment limit.'), 'Jira')).toBe('picture.png is larger than 25 MB.')
  expect(plainServiceText(remote('integration:selectAttachments', 'EACCES: open'), 'Jira', 'The file could not be added.')).toBe('The file could not be added.')
})
