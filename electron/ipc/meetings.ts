import { app, ipcMain, type WebContents } from 'electron'
import {
  validateCalendarPassword,
  validateEnum,
  validateExactObject,
  validateOptionalString
} from '../utils/validation'
import { forgetOtherCalendars } from '../app/calendarBrowser'
import { validateMeetingsResultPayload } from '../app/meetingContract'
import { calendarPassword } from '../app/preferences'
import { forgetMicrosoftToken, keepToken, keptToken } from '../microsoft/token'
import { CANCELLED, answerDuo, endMeetingSync, programOver, runMeetingsProgram, sanitizeProgressLine, stopProgram, waitForProgram, whenPageLeaves } from './meetingsProgram'

export { endMeetingSync }

type MeetingsOptions = {
  browser: 'safari' | 'chrome'
  headless?: boolean
  month?: string | null
  username?: string | null
  password?: string | null
}

/** Another Microsoft user was saved, or nobody. A running sync ends, and the sign-in of the last user leaves this computer. */
export async function calendarUserChanged(username: string) {
  forgetMicrosoftToken()
  await endMeetingSync()
  await forgetOtherCalendars(app.getPath('userData'), username).catch(() => {})
}

let syncing = false
/** Ends the waiting of a sync that did not begin yet. */
let waiting: { owner: number; stop: () => void } | null = null

/** Only one sign-in can run at a time. The one for the mail is for the calendar as well, so a sync waits for it and needs none of its own. */
async function myTurn(sender: WebContents) {
  const end = new AbortController(), stay = whenPageLeaves(sender, () => end.abort())
  waiting = { owner: sender.id, stop: () => end.abort() }
  sender.send('meetings:progress', 'Waiting for the Microsoft sign-in that is running.')
  try {
    if (!await waitForProgram(end.signal)) throw new Error('Another Microsoft sign-in is still running. Try again when it is done.')
    if (end.signal.aborted) throw new Error(CANCELLED)
  } finally {
    waiting = null
    stay()
  }
}

export function registerMeetingsIpc() {
  ipcMain.handle('meetings:cancel', event => {
    if (waiting?.owner !== event.sender.id) return stopProgram(event.sender.id)
    waiting.stop()
    return true
  })
  ipcMain.handle('meetings:duo-action', async (event, payload: unknown) => {
    const safe = validateExactObject<{ action?: unknown; passcode?: unknown }>(
      payload ?? {},
      ['action', 'passcode'],
      'DUO verification choice'
    )
    const selected = validateEnum(safe.action, ['push', 'call', 'passcode'] as const)
    const passcode =
      validateOptionalString(safe.passcode, { min: 0, max: 10, allowNull: true }) ?? null
    if (selected === 'passcode' && (!passcode || !/^\d{4,10}$/.test(passcode))) {
      throw new Error('Enter a valid numeric DUO passcode.')
    }
    answerDuo(event.sender.id, { action: selected, ...(passcode ? { passcode } : {}) })
    return true
  })

  ipcMain.handle('meetings:run', async (event, options: MeetingsOptions) => {
    if (syncing) {
      throw new Error('A meeting sync is already running in this window.')
    }
    syncing = true
    try { return await sync(event.sender, options) } finally { syncing = false }
  })
}

async function sync(sender: WebContents, options: MeetingsOptions) {
  const safe = validateExactObject<{
    browser?: unknown
    headless?: unknown
    month?: unknown
    username?: unknown
    password?: unknown
  }>(options ?? {}, ['browser', 'headless', 'month', 'username', 'password'], 'meetings options')
  const browser = validateEnum(safe.browser, ['safari', 'chrome'] as const)
  const month =
    validateOptionalString(safe.month, { min: 7, max: 7, allowNull: true }) ?? null
  if (month && !/^\d{4}-\d{2}$/.test(month)) {
    throw new Error('Invalid month format (expected YYYY-MM)')
  }
  const username = validateOptionalString(safe.username, {
    min: 0,
    max: 200,
    allowNull: true
  })
  const user = username || process.env.MS_USERNAME || ''
  const readPassword = async () => {
    const password = safe.password == null ? await calendarPassword(username) : validateCalendarPassword(safe.password)
    return password || (!username && process.env.MS_PASSWORD) || ''
  }
  // Somebody else who waited can be faster, such as the mail that was stopped and pressed again.
  while (programOver()) await myTurn(sender)
  // The sign-in of a moment ago saves another one, whether it was for the calendar or for the mail.
  const given = keptToken(user, 'Calendars.Read')
  const { code, stdout, problem } = await runMeetingsProgram({
    sender, user, password: readPassword,
    args: ['--browser', browser, '--headless', ...(month ? ['--month', month] : [])],
    env: { MEETINGS_GIVE_SIGN_IN: '1', ...(given ? { GRAPH_ACCESS_TOKEN: given.token } : {}) },
    // Every other failure, for example that Microsoft is busy, leaves the token as good as it was.
    progress: line => { if (line.startsWith('Microsoft no longer accepts the sign-in')) forgetMicrosoftToken() }
  })
  if (code !== 0) throw new Error(problem || `Meetings script failed (${code})`)
  try {
    // The meetings are the last line. A new sign-in stands before them.
    const lines = stdout.trimEnd().split('\n')
    const result = validateMeetingsResultPayload(JSON.parse(lines.pop() ?? ''))
    if (lines.length) keepToken(user, lines[0])
    return result
  } catch (err) {
    throw new Error(`Invalid meetings JSON: ${sanitizeProgressLine((err as Error).message)}`)
  }
}
