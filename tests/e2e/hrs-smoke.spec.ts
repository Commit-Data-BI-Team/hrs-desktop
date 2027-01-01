import { test, expect } from '@playwright/test'
import { _electron as electron } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { openManualReport } from './manual-form'
import { hiddenTest } from './hidden-screens'

hiddenTest('renders My month, its export and the quick log', async () => {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-smoke-'))
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${userDataDir}`],
    env: {
      ...process.env,
      HRS_E2E: '1',
      E2E_USE_FILE: '1'
    }
  })

  try {
    const window = await app.firstWindow()
    await window.waitForLoadState('domcontentloaded')
    await window.evaluate(() => window.hrs.setTrayPinned(true))
    const browserWindow = await app.browserWindow(window)
    await browserWindow.evaluate(current => {
      current.show()
      current.focus()
    })

    await openManualReport(window)
    await expect(window.getByLabel('Comment', { exact: true })).toBeVisible()
    await expect(
      window.getByRole('button', { name: 'Update Jira and Slack' })
    ).toBeVisible()
    const jiraEpics = await window.evaluate(() => window.hrs.getJiraEpics())
    expect(jiraEpics.map(epic => epic.key)).toContain('LSM-10')
    const createdLsmMission = await window.evaluate(() =>
      window.hrs.createJiraIssue({
        parentIssueKey: 'LSM-10',
        summary: 'E2E LSM mission'
      })
    )
    expect(createdLsmMission.key).toMatch(/^LSM-/)
    await expect(window.getByRole('tab', { name: 'Log', exact: true })).toBeVisible()
    await window.getByRole('tab', { name: 'My month', exact: true }).click()

    const myMonth = window.locator('.mm')
    await expect(myMonth.locator('.tu-big')).toHaveText(/^\d+:\d\d$/)
    await expect(myMonth.locator('.mm-bar')).toHaveCount(6)
    // No Supabase account here: the row says so instead of disappearing, and there are no commitments to show.
    await expect(myMonth.getByRole('button', { name: /^Shared projects/ })).toContainText('Not connected')
    await expect(myMonth.getByRole('button', { name: /^My goals/ })).toHaveCount(0)
    const detailedExportButton = myMonth.getByRole('button', {
      name: 'Export detailed XLSX report'
    })
    await expect(detailedExportButton).toBeVisible()
    await detailedExportButton.click()
    const detailedExportDialog = window.getByRole('dialog', { name: /^Export [A-Z][a-z]+ \d{4}$/ })
    await expect(detailedExportDialog).toBeVisible()
    // One field for all customers or one of them, and one line that says what the file will hold.
    const exportCustomer = detailedExportDialog.getByRole('textbox', { name: 'Customer' })
    await expect(exportCustomer).toHaveValue('All customers')
    await expect(detailedExportDialog.getByRole('status').locator('p').first()).toHaveText(/^\d+ reports? · \d+:\d\d$/)
    await expect(detailedExportDialog.getByRole('button', { name: 'Export', exact: true })).toBeEnabled()
    await exportCustomer.click()
    await window.getByRole('option', { name: /Acme Labs/ }).click()
    await expect(exportCustomer).toHaveValue('Acme Labs')
    await detailedExportDialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(detailedExportDialog).toBeHidden()

    await browserWindow.evaluate(current => {
      current.webContents.send('app:updateState', {
        state: 'available',
        version: '9.9.9',
        currentVersion: '1.0.0'
      })
    })
    await expect(window.locator('.tray-update-note')).toHaveText('Update available')
    await browserWindow.evaluate(current => {
      current.webContents.send('app:updateState', {
        state: 'error',
        version: '9.9.9',
        currentVersion: '1.0.0',
        manualInstallRequired: true,
        manualInstallUrl: 'https://example.invalid/HRS-Desktop-9.9.9-arm64.dmg',
        message: 'A full macOS installer is required.'
      })
    })
    await expect(window.locator('.tray-update-note')).toHaveText('Update available')

    await window.getByRole('tab', { name: 'Log', exact: true }).click()
    await openManualReport(window)
    const quickLogFilters = window.locator('.tray-filters')
    await expect(quickLogFilters).toBeVisible()
    const regularShortcut = window
      .locator('.quicklog-recent-shortcut')
      .filter({ hasText: 'Acme Labs · Design sync' })
    await expect(regularShortcut).toBeVisible()
    await regularShortcut.click({ button: 'right' })
    await window.getByRole('button', { name: 'Change display name' }).click()
    const taskAliasDialog = window.getByRole('dialog', { name: 'Rename shortcut' })
    const shortcutName = taskAliasDialog.getByRole('textbox', { name: 'Shortcut name' })
    await expect(shortcutName).toHaveValue('Acme Labs · Design sync')
    await expect(taskAliasDialog.getByRole('button', { name: 'Restore original' })).toHaveCount(0)
    // Without a name nothing is saved, and the field says why.
    await shortcutName.fill('  ')
    await shortcutName.press('Enter')
    await expect(taskAliasDialog.getByText('Enter a name.', { exact: true })).toBeVisible()
    await expect(taskAliasDialog.getByRole('button', { name: 'Save name' })).toBeDisabled()
    await expect(shortcutName).toHaveAttribute('aria-invalid', 'true')
    await shortcutName.fill('Design sync UI alias')
    await expect(taskAliasDialog.getByText('Enter a name.', { exact: true })).toHaveCount(0)
    await taskAliasDialog.getByRole('button', { name: 'Save name' }).click()
    const aliasedShortcut = window
      .locator('.quicklog-recent-shortcut')
      .filter({ hasText: 'Design sync UI alias' })
    await expect(aliasedShortcut).toHaveText('Design sync UI alias')
    await expect(taskAliasDialog).toBeHidden()
    // The name of its own is told together with the way back to the original.
    await aliasedShortcut.click({ button: 'right' })
    await window.getByRole('button', { name: 'Change display name' }).click()
    await expect(taskAliasDialog).toContainText('Original name: Acme Labs · Design sync')
    await expect(taskAliasDialog.getByRole('button', { name: 'Restore original' })).toBeVisible()
    await taskAliasDialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(taskAliasDialog).toBeHidden()
    await aliasedShortcut.click()
    await expect(window.getByRole('textbox', { name: 'Task' })).toHaveValue('Design sync')
    await expect(window.getByRole('textbox', { name: 'Customer', exact: true })).toHaveValue(
      'Acme Labs'
    )
    await expect.poll(() =>
      window.evaluate(() => {
        const aliases = JSON.parse(localStorage.getItem('hrs-recent-shortcut-aliases-v2') || '{}')
        return Object.values(aliases).includes('Design sync UI alias')
      })
    ).toBe(true)
    const originalHrsTasks = await window.evaluate(() => window.hrs.getWorkLogs())
    expect(originalHrsTasks.some(task => task.taskName === 'Design sync')).toBe(true)
    await expect.poll(() =>
      quickLogFilters.evaluate(element =>
        getComputedStyle(element).gridTemplateColumns.trim().split(/\s+/).length
      )
    ).toBe(1)
    await expect.poll(() =>
      window.locator('.tray-content').evaluate(element =>
        element.scrollWidth <= element.clientWidth + 1
      )
    ).toBe(true)
    await window.getByRole('button', { name: 'Update Jira and Slack' }).click()
    const updatePanel = window.locator('.tray-communicate-panel')
    await expect(updatePanel.getByText('Update Jira and Slack', { exact: true })).toBeVisible()
    await expect(window.getByLabel('Comment', { exact: true })).toBeVisible()
    // For whom, the Jira work item and the Slack channel are three lines; each opens where it stands.
    const line = (name: string) => updatePanel.locator('.up-row').getByRole('button', { name: new RegExp(`^${name}\\b`) })
    await expect(line('For')).toHaveAttribute('aria-expanded', 'false')
    await line('For').click()
    await expect(line('For')).toHaveAttribute('aria-expanded', 'true')
    await updatePanel.getByRole('textbox', { name: 'Customer' }).fill('Orchid Software')
    await window.getByRole('option', { name: 'Orchid Software', exact: true }).click()
    await line('Jira').click()
    const jiraWorkItem = updatePanel.getByLabel('Jira work item')
    await expect(jiraWorkItem).toHaveValue(/^VDA-147/)
    await expect(
      updatePanel.getByText('The customer’s own work item, because no shared task is chosen.')
    ).toBeVisible()
    await expect(line('Slack')).toHaveText(/#orchid-project/)
    await line('Slack').click()
    await expect(updatePanel.getByLabel('Slack channel')).toHaveValue('#orchid-project')
    const messagesFrom = (source: string) =>
      updatePanel.getByRole('group', { name: 'Messages from' }).getByRole('button', { name: source, exact: true })
    await expect(messagesFrom('All')).toHaveAttribute('aria-pressed', 'true')
    await expect(updatePanel.getByText(/latest Jira update for VDA-147/)).toBeVisible()
    await expect(updatePanel.getByText(/latest Slack update in C0123456789/)).toBeVisible()
    await messagesFrom('Slack').click()
    await expect(messagesFrom('Slack')).toHaveAttribute('aria-pressed', 'true')
    await expect(updatePanel.getByText(/latest Jira update for VDA-147/)).toHaveCount(0)
    await expect(updatePanel.getByText(/latest Slack update in C0123456789/)).toBeVisible()
    await messagesFrom('Jira').click()
    await expect(updatePanel.getByText(/latest Slack update in C0123456789/)).toHaveCount(0)
    await expect(updatePanel.getByText(/latest Jira update for VDA-147/)).toBeVisible()
    await expect(
      updatePanel.getByRole('button', { name: 'Open Jira attachment hrs-e2e-image.png' })
    ).toBeVisible()
    await expect(
      updatePanel.getByRole('button', { name: 'Open Jira attachment hrs-e2e-image.png' }).locator('img')
    ).toBeVisible()
    await messagesFrom('All').click()
    await updatePanel.getByRole('button', { name: 'Reply to Omer Katz on Jira' }).click()
    // The answer takes the place of the update: whom it answers, their words, and only the service it goes to.
    await expect(updatePanel.locator('.up-quote')).toContainText('Reply to Omer Katz')
    await expect(updatePanel.locator('.up-quote')).toContainText('latest Jira update for VDA-147')
    await expect(updatePanel.getByRole('textbox', { name: 'Update' })).toHaveCount(0)
    await expect(line('Jira')).toHaveCount(1)
    await expect(line('Slack')).toHaveCount(0)
    const jiraReply = updatePanel.getByRole('textbox', { name: 'Reply' })
    await expect(jiraReply).toHaveValue('@[Omer Katz] ')
    await expect(jiraReply).toBeFocused()
    await expect(updatePanel.getByRole('button', { name: 'Reply in Jira' })).toBeVisible()
    await updatePanel.getByRole('button', { name: 'Cancel' }).click()
    await expect(updatePanel.getByRole('textbox', { name: 'Update' })).toHaveValue('')
    await updatePanel.getByRole('button', { name: 'Reply to Omer Katz on Slack' }).click()
    const slackReply = updatePanel.getByRole('textbox', { name: 'Reply' })
    await slackReply.fill('@[Omer Katz] Thanks, I will review it.')
    await updatePanel.getByRole('button', { name: 'Reply in Slack' }).click()
    await expect(updatePanel.getByText('Slack reply posted.')).toBeVisible()
    await updatePanel.getByRole('button', { name: 'New message' }).click()
    const updateText = updatePanel.getByRole('textbox', { name: 'Update' })
    const writingTools = updatePanel.getByRole('toolbar', { name: 'Writing tools' })
    await writingTools.getByRole('button', { name: 'Template', exact: true }).click()
    await expect(updateText).toHaveValue(/^\*Update\*/)
    await writingTools.getByRole('button', { name: 'Right to left' }).click()
    await expect(writingTools.getByRole('button', { name: 'Right to left' })).toHaveAttribute('aria-pressed', 'true')
    await expect(updateText).toHaveAttribute('dir', 'rtl')
    await expect.poll(() =>
      window.evaluate(async () => (await window.hrs.getPreferences()).integrationTextDirection)
    ).toBe('rtl')
    await updatePanel.getByRole('button', { name: 'Insert image' }).click()
    await expect(updatePanel.getByRole('img', { name: 'hrs-e2e-image.png' })).toBeVisible()
    await expect(updateText).toHaveValue(/🖼️ hrs-e2e-image\.png/)
    await line('Jira').click()
    const statusSelect = updatePanel.getByLabel('Status change (optional)')
    await expect(statusSelect).toBeEnabled()
    await statusSelect.click()
    await window.getByRole('option', { name: 'Done', exact: true }).click()
    await line('Jira').click()
    await expect(line('Jira')).toContainText('Status changes to Done')
    await updateText.fill('Please check @Ed')
    await updateText.press('End')
    const addFavorite = window.getByRole('button', { name: 'Add Eden Levi to favorites' })
    await expect(addFavorite).toBeVisible()
    await addFavorite.click()
    await expect(
      window.getByRole('button', { name: 'Remove Eden Levi from favorites' })
    ).toBeVisible()
    await expect.poll(() =>
      window.evaluate(async () => (await window.hrs.getPreferences()).integrationFavoritePeople.length)
    ).toBe(1)
    await updateText.fill('Please check @')
    const favoritePerson = window.getByRole('option', { name: /Eden Levi/ })
    await expect(favoritePerson).toBeVisible()
    await favoritePerson.click()
    await expect(updateText).toHaveValue('Please check @[Eden Levi] ')
    await expect(updatePanel).not.toContainText('Requires Jira attachment permission')
    await updatePanel.getByRole('button', { name: 'Send to Jira and Slack', exact: true }).click()
    await expect(
      updatePanel.getByText(
        'Jira comment posted, status updated, 1 file uploaded · Slack message and 1 file posted.'
      )
    ).toBeVisible()
    await updatePanel.getByRole('button', { name: 'Close customer update' }).click()
    await expect(updatePanel).toBeHidden()

    const projectPicker = window.locator('.tray-filters').getByRole('textbox', { name: 'Project' })
    await projectPicker.click()
    const hideProject = window.getByRole('button', { name: /^Hide / }).first()
    await expect(hideProject).toBeVisible()
    const visibleProjectDropdown = window.locator('.pick-list:visible')
    await expect.poll(() =>
      visibleProjectDropdown.evaluate(element => element.scrollWidth <= element.clientWidth + 1)
    ).toBe(true)
    const favoriteProjectButton = visibleProjectDropdown
      .getByRole('button', { name: /^Add .* to favorites$/ })
      .last()
    const favoriteProjectAriaLabel = await favoriteProjectButton.getAttribute('aria-label')
    const favoriteProjectLabel = favoriteProjectAriaLabel
      ?.replace(/^Add /, '')
      .replace(/ to favorites$/, '')
    expect(favoriteProjectLabel).toBeTruthy()
    await favoriteProjectButton.click()
    await expect.poll(() =>
      window.evaluate(async () => (await window.hrs.getPreferences()).favoriteProjects.length)
    ).toBe(1)
    const favoriteProjectValue = await window.evaluate(
      async () => (await window.hrs.getPreferences()).favoriteProjects[0]
    )
    await expect(visibleProjectDropdown.getByRole('option').first()).toContainText(
      favoriteProjectValue
    )
    await expect(
      visibleProjectDropdown.getByRole('button', {
        name: `Remove ${favoriteProjectLabel} from favorites`
      })
    ).toBeVisible()
    await expect.poll(async () => {
      const [dropdownBox, eyeBox] = await Promise.all([
        visibleProjectDropdown.boundingBox(),
        hideProject.boundingBox()
      ])
      if (!dropdownBox || !eyeBox) return false
      return eyeBox.x >= dropdownBox.x && eyeBox.x + eyeBox.width <= dropdownBox.x + dropdownBox.width + 1
    }).toBe(true)
    await hideProject.click()
    await expect.poll(() =>
      window.evaluate(async () => (await window.hrs.getPreferences()).hiddenProjects.length)
    ).toBe(1)
    await window.getByRole('tab', { name: 'Settings', exact: true }).click()
    await expect(window.getByText('Posted to Slack', { exact: true })).toHaveCount(0)
    await expect(window.getByText('Slack bot permissions', { exact: true })).toHaveCount(0)
    await expect(window.getByLabel('Private channel ID')).toHaveCount(0)
    const hiddenProjects = window.getByRole('button', { name: 'Projects 1 hidden', exact: true })
    await expect(hiddenProjects).toBeVisible()
    await hiddenProjects.click()
    await window.getByRole('group', { name: 'Projects', exact: true }).getByRole('button', { name: /^Show: / }).click()
    await expect.poll(() =>
      window.evaluate(async () => (await window.hrs.getPreferences()).hiddenProjects.length)
    ).toBe(0)

  } finally {
    await app.close().catch(() => undefined)
    await fs.rm(userDataDir, { recursive: true, force: true })
  }
})
