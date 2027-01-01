import type { WebContents } from 'electron'
import { calendarPassword, getPreferences } from '../app/preferences'
import { canShowWindow, programOver, runMeetingsProgram, waitForProgram, whenPageLeaves, type Outcome } from '../ipc/meetingsProgram'

/** What the person allows this app to read at Microsoft, for about an hour. It is kept in memory only. */
export type MicrosoftToken = { token: string; account: string; expires: number; scopes: string[] }
/** `permission`: the person has to allow it first, in a window of Microsoft. `admin`: only an administrator can. `busy`: another sign-in, mostly
 *  the calendar's, did not end. `stopped`: by the person, or with the page. `late`: it took too long. The others say what to look at.
 *  `duo` is also the end of a quiet sign-in that would have needed the person, for DUO or for the password. */
export type MicrosoftProblem = 'user' | 'password' | 'duo' | 'chrome' | 'permission' | 'admin' | 'declined' | 'busy' | 'stopped' | 'late' | 'network' | 'other'
export class MicrosoftError extends Error {
  constructor(readonly problem: MicrosoftProblem, why = '') { super(why) }
}

/** A token that ends sooner is not worth beginning with. */
const LEFT_MS = 2 * 60_000

const name = (user: string) => user.trim().toLowerCase()
let kept: { user: string; token: MicrosoftToken } | null = null

/** Another user is saved now, or Microsoft no longer accepts this token. */
export function forgetMicrosoftToken(): void {
  kept = null
}

/** The token of a moment ago, when it belongs to this user and can read this. */
export function keptToken(user: string, need: string): MicrosoftToken | null {
  if (!kept || kept.user !== name(user) || kept.token.expires * 1000 - Date.now() < LEFT_MS) return null
  const scopes = kept.token.scopes.map(scope => scope.toLowerCase()), wanted = need.toLowerCase()
  // Whoever may change mails may also read them.
  return scopes.includes(wanted) || scopes.includes(wanted + 'write') ? kept.token : null
}

/** Keeps the token out of a line of the program. */
export function keepToken(user: string, line: string): void {
  try {
    const { token, account, expires, scopes } = JSON.parse(line)
    if (token && typeof token === 'string' && typeof account === 'string' && Number.isFinite(expires) && Array.isArray(scopes)) {
      kept = { user: name(user), token: { token, account, expires, scopes: scopes.map(String) } }
    }
  } catch { /* no token */ }
}

// What the program, its browser and its run say, and what is behind it. The first that fits counts.
const PROBLEMS: Array<[RegExp, MicrosoftProblem]> = [
  [/sync cancelled|closed before an answer|no longer (?:available|accepting input)/i, 'stopped'],
  [/ERR_INTERNET|ERR_NAME|ERR_NETWORK|ERR_CONNECTION|ERR_ADDRESS|ERR_PROXY|getaddrinfo|ConnectionError|Max retries/i, 'network'],
  [/could not find the saved account|of another account/i, 'user'],
  [/rejected the saved username or password|password has expired/i, 'password'],
  [/sync timed out|not answered in time|did not show its page|duo was approved, but/i, 'late'],
  [/authentication could not be completed/i, 'other'],
  [/\bduo\b/i, 'duo'],
  [/chrome|webdriver|selenium/i, 'chrome']
]
const failed = (message: string) => new MicrosoftError(PROBLEMS.find(([pattern]) => pattern.test(message))?.[1] ?? 'other', message)

const ANSWERS: Partial<Record<MicrosoftProblem, string>> = {
  permission: 'Microsoft needs your permission first.',
  admin: 'Your organization has to allow this first.',
  declined: 'You declined at Microsoft.'
}
function noToken({ code, stdout, problem }: Outcome) {
  if (code === 3) {
    try {
      const said: MicrosoftProblem | 'person' = JSON.parse(stdout).problem
      if (said === 'person') return new MicrosoftError('duo', 'Microsoft needs you for this sign-in.')
      if (ANSWERS[said]) return new MicrosoftError(said, ANSWERS[said])
    } catch { /* it said something else */ }
  }
  // On the phone the program belongs to the installed HRS Desktop, and that can be an older one.
  if (code === 2) return new MicrosoftError('other', 'HRS Desktop on the computer is too old for this. Update it there.')
  return failed(problem)
}

/** A token of the saved Microsoft user that may read `need`, for example Mail.Read. One in memory needs no sign-in. `ask`: Microsoft may ask
 *  the person for the permission, in a window that opens for it. `quiet`: nobody pressed for it and nobody waits. It takes what the open
 *  session of the browser gives, asks for nothing, and tells the page nothing. `refused`: the token that Microsoft no longer
 *  accepts. It does not come back, from memory or from the browser. Fails with a MicrosoftError. */
export async function microsoftToken({ need, ask = false, quiet = false, refused, sender, signal, progress }: {
  need: string
  ask?: boolean
  quiet?: boolean
  refused?: string
  sender: WebContents
  signal: AbortSignal
  progress: (line: string) => void
}): Promise<MicrosoftToken> {
  const user = getPreferences().meetingsUsername
  if (!user.trim()) throw new MicrosoftError('user', 'Save your Microsoft sign-in in Settings first.')
  const page = new AbortController(), stay = whenPageLeaves(sender, () => page.abort())
  const end = AbortSignal.any([signal, page.signal])
  try {
    for (let waited = false; ; waited = true) {
      if (end.aborted) throw new MicrosoftError('stopped')
      if (refused && kept?.token.token === refused) forgetMicrosoftToken()
      const known = keptToken(user, need)
      if (known) return known
      if (!programOver()) break
      // Mostly it is the calendar. It signs in as the same person, so it is worth waiting for: it saves a second sign-in, and a second approval in DUO.
      if (!waited) progress('Waiting for the Microsoft sign-in that is running.')
      if (!await waitForProgram(end)) throw new MicrosoftError('busy', 'Another Microsoft sign-in is still running. Try again when it is done.')
    }
    if (ask && !canShowWindow) throw new MicrosoftError('permission', ANSWERS.permission)
    let outcome: Outcome
    try {
      outcome = await runMeetingsProgram({
        sender, user, signal: end, progress, quiet,
        password: async () => {
          // A quiet sign-in types nothing, so it does not get the password.
          if (quiet) return ''
          const password = await calendarPassword(user)
          if (!password) throw new MicrosoftError('password', 'Save your Microsoft password in Settings first.')
          return password
        },
        args: ['--browser', 'chrome', '--token', '--need', need, ask ? '--ask' : '--headless', ...(quiet ? ['--quiet'] : []), ...(refused ? ['--renew'] : [])]
      })
    } catch (error) {
      throw error instanceof MicrosoftError ? error : failed((error as Error).message)
    }
    if (outcome.code !== 0) throw noToken(outcome)
    keepToken(user, outcome.stdout)
    const token = keptToken(user, need)
    if (!token) throw new MicrosoftError('other', 'Microsoft gave a token that cannot be used.')
    return token
  } finally { stay() }
}
