import { test } from '@playwright/test'

/** For a test of what is in My month or Sprint. Nothing leads to them in the app (src/trayTabs.ts), so this start shows their tabs. */
export const hiddenTest = test.extend<{ hiddenScreens: void }>({
  hiddenScreens: [async ({}, use) => {
    process.env.HRS_E2E_HIDDEN_SCREENS = '1'
    await use()
    delete process.env.HRS_E2E_HIDDEN_SCREENS
  }, { auto: true }]
})
