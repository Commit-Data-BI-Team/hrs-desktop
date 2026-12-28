import { test, expect, type Page } from '@playwright/test'
import { _electron as electron } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

// After a crash of the computer a file of the app can be empty, cut off or full of zero bytes. One such file kept the whole app
// from starting, at every start.
const CUT = '{\n\t"preferences": {\n\t\t"reminderEnabled": tr', ZEROS = '\0'.repeat(64)
const SETTINGS: Record<string, [damage: string, inWords: string]> = {
  'hrs-preferences': [CUT, 'automatic sign-in, reminder, calendar, favourite projects, links to Jira worklogs, days not in team data yet'],
  'hrs-credentials': ['', 'HRS sign-in'],
  'os-protected-credentials': [ZEROS, 'saved passwords'],
  'credential-revocations': ['', 'saved passwords'],
  'supabase-config': [CUT, 'connection to the team data'],
  'jira-config': [ZEROS, 'connection to Jira'],
  'slack-config': ['', 'connection to Slack'],
  'project-management': [CUT, 'tasks added on this computer'],
  'agenda-ai-config': ['', 'agenda'],
  'smart-log-v1': [CUT, 'Smart Log'],
  'ai': [ZEROS, 'AI']
}
/** Read again from the services, or not used any more: nothing to say. */
const CACHES = ['jira-cache', 'meetings-cache', 'israeli-holidays-cache', 'hrs-config', 'hrs-auth']

async function startWith(files: Record<string, string>, verify: (page: Page, folder: { names: () => Promise<string[]>; read: (name: string) => Promise<string> }) => Promise<void>) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-damaged-'))
  for (const [name, text] of Object.entries(files)) await fs.writeFile(path.join(dir, name + '.json'), text)
  const app = await electron.launch({ args: ['.', '--user-data-dir=' + dir], env: { ...process.env, HRS_E2E: '1', E2E_USE_FILE: '1' } })
  try {
    const page = await app.firstWindow({ timeout: 15_000 })
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible({ timeout: 30_000 })
    await verify(page, { names: () => fs.readdir(dir), read: name => fs.readFile(path.join(dir, name), 'utf8') })
  } finally {
    await app.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
}

test('damaged files do not stop the app: settings are kept beside the new ones and named once, caches just begin anew', async () => {
  await startWith({
    ...Object.fromEntries(Object.entries(SETTINGS).map(([name, [damage]]) => [name, damage])),
    ...Object.fromEntries(CACHES.map((name, i) => [name, ['', CUT, ZEROS][i % 3]]))
  }, async (page, folder) => {
    const note = page.getByRole('alert').filter({ hasText: 'Some saved settings were damaged and start empty' })
    await expect(note).toBeVisible()
    for (const [, inWords] of Object.values(SETTINGS)) await expect(note).toContainText(inWords)
    await expect(note).toHaveText(/^(?!.*saved passwords.*saved passwords).*Check them in Settings\./)

    const names = await folder.names()
    for (const [name, [damage]] of Object.entries(SETTINGS)) {
      const kept = names.filter(file => file.startsWith(name + '.damaged-'))
      expect(kept, name).toHaveLength(1)
      expect(await folder.read(kept[0]), name).toBe(damage)
    }
    expect(names.filter(file => file.includes('.damaged-'))).toHaveLength(Object.keys(SETTINGS).length)

    await note.getByRole('button', { name: 'OK', exact: true }).click()
    await expect(note).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('tab', { name: 'My month', exact: true })).toBeVisible({ timeout: 30_000 })
    await expect.poll(() => page.evaluate(() => window.hrs.damagedSettings())).toEqual([])
    await expect(note).toHaveCount(0)
  })
})

test('files that can be read stay as they are, also values that no key here can open', async () => {
  const files = {
    'jira-config': JSON.stringify({ baseUrl: 'https://jira.example.invalid', email: 'dana@example.invalid' }),
    'os-protected-credentials': JSON.stringify({ 'an-invented-entry': 'bm90IG91cnM=' }),
    'slack-config': '{}'
  }
  await startWith(files, async (page, folder) => {
    expect((await folder.names()).filter(name => name.includes('.damaged-'))).toEqual([])
    for (const [name, text] of Object.entries(files)) expect(await folder.read(name + '.json'), name).toBe(text)
    expect(await page.evaluate(() => window.hrs.damagedSettings?.() ?? [])).toEqual([])
  })
})
