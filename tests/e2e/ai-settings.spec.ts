import { expect, test, type Page } from '@playwright/test'
import { SERVICES } from '../../src/ai/engines'
import { KEY, inventedAi } from '../ai/invented-ai.mjs'
import { onPhone, phoneTest } from './phone-look'
import { run, type Ctx } from './saving-app'

// The row "AI" of the Settings screen in the real app. The engines are the invented ones, and the browser of the computer is a list.
type Invented = Awaited<ReturnType<typeof inventedAi>>
type World = Ctx & { ai: Invented; opened: () => Promise<string[]>; /** Every call for the model on this computer. */ local: () => Promise<string[]> }
async function start(body: (world: World) => Promise<void>, phase = 'unsupported', width = 0) {
  const ai = await inventedAi()
  process.env.HRS_AI_ORIGIN = ai.origin
  try {
    await run({}, async ctx => {
      const { app, page } = ctx
      await app.evaluate(({ ipcMain, shell }, phase) => {
        const x: any = Object.assign((globalThis as any).fixture, { opened: [], local: [], phase })
        const mock = (name: string, answer: (action: string) => unknown) => { ipcMain.removeHandler(name); ipcMain.handle(name, (_event, action) => answer(action)) }
        const state = () => ({ phase: x.phase, notice: false, engineBytes: 0, completed: 812e6, total: 2497e6, error: x.phase === 'error' ? 'Free up disk space, then try again.' : undefined })
        mock('smart-log:status', state)
        mock('smart-log:change', action => { x.local.push(action); x.phase = ({ download: 'model', cancel: 'paused', enable: 'ready', disable: 'off' } as any)[action]; return state() })
        shell.openExternal = async address => { x.opened.push(address) }
      }, phase)
      if (width) await onPhone(page, width, 800)
      else await page.reload()
      const read = (name: string) => () => ctx.get().then(x => x[name])
      await openRow(page)
      await body({ ...ctx, ai, opened: read('opened'), local: read('local') })
    })
  } finally { delete process.env.HRS_AI_ORIGIN; ai.close() }
}
const row = (page: Page) => page.locator('[data-row=ai] > button')
const inside = (page: Page) => page.getByRole('group', { name: 'AI', exact: true })
/** The line of an engine. All of it is the button. */
const line = (page: Page, name: string) => inside(page).getByRole('button', { name: new RegExp(`^${name}( |$)`) })
const press = (page: Page, name: string) => inside(page).getByRole('button', { name, exact: true })
async function openRow(page: Page) {
  await page.getByRole('tab', { name: 'Settings', exact: true }).click()
  await row(page).click()
  await expect(line(page, 'Claude')).toBeVisible()
}
async function connect(page: Page, name: string, key = KEY) {
  await line(page, name).click()
  await inside(page).getByLabel('API key', { exact: true }).fill(key)
  await press(page, `Connect: ${name}`).click()
}
/** Something is said and done, with the engine in use. What it met shows in the row. */
const say = (page: Page) => page.evaluate(() => window.hrs.ai!.turn({ facts: '', turns: [{ from: 'person', text: 'Hello' }] }))
const lines = (page: Page) => inside(page).locator('.tu-open').allTextContents()

test('a key connects an engine, and the row says which model is in use', () => start(async ({ page, ai }) => {
  await expect(row(page)).toHaveText('AINot connected')
  // The model on this computer is not for every computer.
  expect(await lines(page)).toEqual(['ClaudeConnect', 'ChatGPTConnect', 'GeminiConnect'])
  await line(page, 'Claude').click()
  await expect(inside(page)).toContainText('Text, tasks, meetings and hours go to Anthropic.')
  await expect(press(page, 'Connect: Claude')).toBeDisabled()
  await inside(page).getByLabel('API key', { exact: true }).fill('another-key')
  await page.keyboard.press('Enter')
  await expect(inside(page).getByRole('alert')).toHaveText('Claude did not accept this key.')
  await expect(row(page)).toHaveText('AINot connected')
  // What was typed is still there, so that it can be corrected.
  await expect(inside(page).getByLabel('API key', { exact: true })).toHaveValue('another-key')
  await inside(page).getByLabel('API key', { exact: true }).fill(` ${KEY} `)
  await press(page, 'Connect: Claude').click()
  await expect(row(page)).toHaveText('AIClaude, Opus 5.6')
  await expect(line(page, 'Claude')).toHaveText('ClaudeIn use')
  await expect(inside(page).getByRole('alert')).toHaveCount(0)
  await expect(page.locator('input[type=password]')).toHaveCount(0)
  expect(await page.content()).not.toContain(KEY)

  await inside(page).getByLabel('Model').first().click()
  await expect(page.getByRole('option')).toHaveText(['Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5'])
  await page.getByRole('option', { name: 'Haiku 5.5' }).click()
  await expect(row(page)).toHaveText('AIClaude, Haiku 5.5')
  await say(page)
  expect(ai.heard.at(-1)!.body.model).toBe('claude-haiku-5-5')
  await page.reload()
  await page.getByRole('tab', { name: 'Settings', exact: true }).click()
  await expect(row(page)).toHaveText('AIClaude, Haiku 5.5')
}))

test('several engines are kept: one press uses another one, and each of them can be ended', () => start(async ({ page }) => {
  await connect(page, 'Claude')
  await expect(line(page, 'Claude')).toHaveText('ClaudeIn use')
  await connect(page, 'Gemini')
  await expect(row(page)).toHaveText('AIGemini Helium')
  await expect(inside(page)).toContainText('Google uses what is sent with a free key.')
  await press(page, 'More: engines').click()
  await connect(page, 'Mistral')
  await expect(row(page)).toHaveText('AIMistral Large 4.0')
  expect((await lines(page)).slice(0, 4)).toEqual(['ClaudeUse', 'ChatGPTConnect', 'GeminiUse', 'MistralIn use'])
  await line(page, 'Claude').click()
  await expect(row(page)).toHaveText('AIClaude, Opus 5.6')
  await expect(line(page, 'Mistral')).toHaveText('MistralUse')
  // Turned off, its key stays. Disconnected, it is gone.
  await press(page, 'Turn off: Claude').click()
  await expect(row(page)).toHaveText('AINot connected')
  await expect(line(page, 'Claude')).toHaveText('ClaudeUse')
  await line(page, 'Claude').click()
  await press(page, 'Disconnect: Claude').click()
  await expect(line(page, 'Claude')).toHaveText('ClaudeConnect')
  await expect(row(page)).toHaveText('AINot connected')
}))

test('what stays wrong stands in the closed row, and what helps stands inside', () => start(async ({ page, ai }) => {
  ai.meet('credit')
  await connect(page, 'Claude')
  await expect(row(page)).toHaveText('AIClaude has no credit left')
  await expect(inside(page).getByRole('status')).toHaveText('The key is right, but Claude has no credit left.')
  await say(page)
  await expect(row(page)).toHaveText('AIClaude, Opus 5.6')
  await expect(inside(page).getByRole('status')).toHaveCount(0)
  // Trouble that passes is only told inside, and it is over when the engine answers again.
  ai.meet('busy', 'busy')
  await say(page)
  await expect(inside(page).getByRole('status')).toHaveText('Claude has a problem at the moment. Try again later.')
  await expect(row(page)).toHaveText('AIClaude, Opus 5.6')
  await row(page).click(); await row(page).click()
  await expect(inside(page).getByRole('status')).toHaveCount(0)
  ai.meet('key')
  await say(page)
  await expect(row(page)).toHaveText('AIClaude needs a new key')
  await expect(inside(page).getByRole('alert')).toHaveText('Claude does not accept the saved key.')
  await inside(page).getByLabel('New API key', { exact: true }).fill('another-key')
  await press(page, 'Connect: Claude').click()
  await expect(inside(page).getByRole('alert')).toHaveText('Claude did not accept this key.')
  await inside(page).getByLabel('New API key', { exact: true }).fill(KEY)
  await press(page, 'Connect: Claude').click()
  await expect(row(page)).toHaveText('AIClaude, Opus 5.6')
}))

test('an attempt that takes long can be cancelled', () => start(async ({ page, ai }) => {
  ai.meet('hang')
  await connect(page, 'Claude')
  await expect(press(page, 'Connecting…: Claude')).toBeVisible()
  await press(page, 'Cancel: Claude').click()
  await expect(press(page, 'Connect: Claude')).toBeEnabled()
  await expect(row(page)).toHaveText('AINot connected')
}))

test('"Continue with ChatGPT" goes to the browser and comes back by itself', () => start(async ({ page, ai, opened }) => {
  await line(page, 'ChatGPT').click()
  await press(page, 'Continue with ChatGPT').click()
  await expect(inside(page).getByRole('status')).toHaveText('Waiting for the browser…')
  await expect.poll(async () => (await opened()).length).toBe(1)
  const [address] = await opened()
  await inside(page).getByRole('link', { name: 'Open again' }).click()
  await expect.poll(opened).toEqual([address, address])
  expect((await fetch(ai.allow(address, { no: true }))).status).toBe(200)
  await expect(inside(page).getByRole('alert')).toHaveText('ChatGPT did not allow it.')

  await press(page, 'Continue with ChatGPT').click()
  await expect.poll(async () => (await opened()).length).toBe(3)
  await fetch(ai.allow((await opened())[2]))
  await expect(row(page)).toHaveText('AIChatGPT, GPT-6.2 Sol')
  await expect(inside(page)).toContainText('dana@example.invalid')
  await expect(inside(page)).toContainText('Using your ChatGPT plan')
  await inside(page).getByRole('link', { name: 'Manage usage' }).click()
  await expect.poll(async () => (await opened()).at(-1)).toBe('https://chatgpt.com/settings/usage')
  ai.meet('limit')
  await say(page)
  await expect(row(page)).toHaveText('AIChatGPT has reached its limit')

  // Signed out while OpenAI does not answer: here it is over, and the person knows that it is not over there.
  ai.meet('busy', 'busy')
  await press(page, 'Disconnect: ChatGPT').click()
  await expect(inside(page).getByRole('status')).toHaveText('Disconnected here, but ChatGPT was not reached.')
  await expect(row(page)).toHaveText('AINot connected')
  // The next sign-in knows who it was, and somebody else can take the place.
  await line(page, 'ChatGPT').click()
  await press(page, 'Continue with ChatGPT').click()
  await expect(inside(page)).toContainText('dana@example.invalid')
  await press(page, 'Another account: ChatGPT').click()
  await expect.poll(async () => (await opened()).length).toBe(6)
  await fetch(ai.allow((await opened())[5], { account: { sub: 'user-noa', email: 'noa@example.invalid' } }))
  await expect(inside(page)).toContainText('noa@example.invalid')
}))

test('a key of the OpenAI platform is the other way of ChatGPT, and has a line of its own once it is connected', () => start(async ({ page }) => {
  await line(page, 'ChatGPT').click()
  await press(page, 'API key: ChatGPT').click()
  await inside(page).getByLabel('API key', { exact: true }).fill(KEY)
  await press(page, 'Connect: OpenAI').click()
  await expect(row(page)).toHaveText('AIOpenAI, GPT-6.2 Sol')
  expect(await lines(page)).toEqual(['ClaudeConnect', 'ChatGPTConnect', 'OpenAIIn use', 'GeminiConnect'])
}))

test('every page for a key opens in the browser, and nothing else does', () => start(async ({ page, opened }) => {
  await press(page, 'More: engines').click()
  const pages: string[] = []
  for (const { name, key } of Object.values(SERVICES)) if (key && name !== 'OpenAI') {
    await line(page, name).click()
    await inside(page).getByRole('link', { name: 'Get a key' }).click()
    pages.push(key)
    await expect.poll(opened).toEqual(pages)
  }
  await page.evaluate(() => { window.open('https://example.invalid/'); window.open('file:///etc/hosts') })
  await page.waitForTimeout(200)
  expect(await opened()).toEqual(pages)
}))

test('Azure needs the address of the resource and the deployment', () => start(async ({ page, ai }) => {
  await press(page, 'More: engines').click()
  await line(page, 'Azure').click()
  const field = (name: string) => inside(page).getByLabel(name, { exact: true })
  await field('Address of the resource').fill('https://example.invalid')
  await field('Deployment').fill('reader')
  await field('API key').fill(KEY)
  await press(page, 'Connect: Azure').click()
  await expect(inside(page).getByRole('alert')).toHaveText('Not reached. Check the address and the deployment.')
  expect(ai.heard).toHaveLength(0)
  // The portal shows an address that has the deployment in it.
  await field('Deployment').fill('')
  await field('Address of the resource').fill('https://acme-labs.openai.azure.com/openai/deployments/reader/chat/completions?api-version=2026-01-01')
  await expect(field('Deployment')).toHaveValue('reader')
  // Nobody answers there: nothing is connected, and what was typed is still there to be corrected.
  ai.meet('lost')
  await press(page, 'Connect: Azure').click()
  await expect.poll(() => ai.heard.length).toBe(1)
  await expect(press(page, 'Connect: Azure')).toBeEnabled()
  await expect(row(page)).toHaveText('AINot connected')
  await expect(field('API key')).toHaveValue(KEY)
  await press(page, 'Connect: Azure').click()
  await expect(row(page)).toHaveText('AIAzure, reader')
  await expect(inside(page)).toContainText('acme-labs.openai.azure.com')
}))

test('the model on this computer: a download, and then it is used like the others', () => start(async ({ app, page, local }) => {
  await expect(inside(page)).toContainText('On this computer2.5 GBDownload')
  const at = 'the model on this computer', phase = async (phase: string) => {
    await app.evaluate((_electron, phase) => { (globalThis as any).fixture.phase = phase }, phase)
    await page.reload(); await openRow(page)
  }
  await press(page, `Download: ${at}`).click()
  await expect(inside(page)).toContainText('Step 2 of 2')
  await expect(inside(page)).toContainText('812 of 2,497 MB, 32%')
  await expect(row(page)).toHaveText('AIDownloading…')
  await press(page, `Cancel: ${at}`).click()
  await expect(inside(page).getByRole('progressbar')).toHaveCount(0)
  await phase('error')
  await expect(inside(page).getByRole('alert')).toHaveText('There is not enough disk space.')
  await expect(press(page, `Try again: ${at}`)).toBeVisible()
  // It was on before this row had other engines: it is in use without a press.
  await phase('ready')
  await expect(row(page)).toHaveText('AIOn this computer')
  await expect(line(page, 'On this computer')).toHaveText('On this computerIn use')
  await expect(inside(page)).toContainText('Nothing leaves this computer.')
  await press(page, `Turn off: ${at}`).click()
  await expect(row(page)).toHaveText('AINot connected')
  await line(page, 'On this computer').click()
  await expect(row(page)).toHaveText('AIOn this computer')
  await connect(page, 'Claude')
  await expect(row(page)).toHaveText('AIClaude, Opus 5.6')
  await expect(line(page, 'On this computer')).toHaveText('On this computerUse')
  await line(page, 'On this computer').click()
  await expect(row(page)).toHaveText('AIOn this computer')
  expect(await local()).toEqual(['download', 'cancel', 'disable', 'enable'])
  // Turned off, nothing reads: the model that was on before does not step in.
  await line(page, 'Claude').click()
  await press(page, 'Turn off: Claude').click()
  await expect(row(page)).toHaveText('AINot connected')
}, 'missing'))

test('a press that the app did not answer says so in its line, and nothing looks done', () => start(async ({ app, page }) => {
  await connect(page, 'Claude')
  await connect(page, 'Gemini')
  await expect(row(page)).toHaveText('AIGemini Helium')
  const broken = (name: string) => app.evaluate(({ ipcMain }, name) => { ipcMain.removeHandler(name); ipcMain.handle(name, () => { throw new Error('There is no connection. It is not known whether this was done.') }) }, name)
  await broken('ai:use')
  await line(page, 'Claude').click()
  await expect(inside(page).getByRole('status')).toHaveText('There is no connection.')
  await expect(line(page, 'Claude')).toHaveText('ClaudeUse')
  await expect(row(page)).toHaveText('AIGemini Helium')
  await broken('ai:forget')
  await press(page, 'Disconnect: Gemini').click()
  // It is not known to be gone, so it is not called gone.
  await expect(inside(page).getByRole('status')).toHaveText('There is no connection.')
  await expect(line(page, 'Gemini')).toHaveText('GeminiIn use')
}))

phoneTest('on a phone the model is the one of the computer behind it', () => start(async ({ page, local }) => {
  await expect(line(page, 'On the computer')).toHaveText('On the computerUse')
  await line(page, 'On the computer').click()
  await expect(row(page)).toHaveText('AIOn the computer')
  await expect(inside(page)).toContainText('Nothing leaves the computer.')
  await press(page, 'Turn off: the model on the computer').click()
  await expect(row(page)).toHaveText('AINot connected')
  expect(await local()).toEqual(['enable', 'disable'])
}, 'off', 375))

for (const width of [320, 375, 430]) phoneTest(`on a phone of ${width} px the address of the last page is pasted, and everything fits`, () => start(async ({ page, ai, opened }) => {
  const fits = async () => {
    // The sizes of a phone count, not those of the window behind it.
    const wrong = await inside(page).evaluate((box, width) => [...box.querySelectorAll<HTMLElement>('button, a, input, p, li, span')].filter(one => {
      const at = one.getBoundingClientRect()
      return at.width && (at.left < 0 || at.right > width || one.matches('button:not(.set-show), a') && at.height < 43.5)
    }).map(one => one.outerHTML.slice(0, 120)), width)
    expect(wrong).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  }
  await fits()
  await line(page, 'ChatGPT').click()
  const go = inside(page).getByRole('link', { name: 'Continue with ChatGPT' }), field = inside(page).getByLabel('Address of the last page')
  // A real link: a page that opens later than the press is kept back by the phone.
  await expect(go).toHaveAttribute('target', '_blank')
  await fits()
  await field.fill('hello')
  await press(page, 'Connect: ChatGPT').click()
  await expect(inside(page).getByRole('alert')).toHaveText('This is not the address of the last page.')
  await fits()
  // The person said no in the browser: the next attempt has another address.
  const first = await go.getAttribute('href')
  await field.fill(ai.allow(first!, { no: true }))
  await press(page, 'Connect: ChatGPT').click()
  await expect(inside(page).getByRole('alert')).toHaveText('ChatGPT did not allow it.')
  await expect(field).toHaveValue('')
  await expect(go).not.toHaveAttribute('href', first!)
  await field.fill(` ${ai.allow((await go.getAttribute('href'))!)}\n`)
  await press(page, 'Connect: ChatGPT').click()
  await expect(row(page)).toHaveText('AIChatGPT, GPT-6.2 Sol')
  await fits()
  await press(page, 'More: engines').click()
  await connect(page, 'OpenRouter', 'another-key')
  await expect(inside(page).getByRole('alert')).toHaveText('OpenRouter did not accept this key.')
  await fits()
  await line(page, 'Azure').click()
  await fits()
  // Nothing of this goes to the browser of the computer.
  expect(await opened()).toEqual([])
}, 'unsupported', width))
