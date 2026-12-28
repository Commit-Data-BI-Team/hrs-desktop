import { isSignedOut, SIGN_IN_AGAIN, SIGN_IN_KEPT, SIGN_IN_LEFT, SIGN_IN_REMOVED } from './hrsErrors'
import { failed } from './plainWords'
import { APPROVE, isWeb } from './shell'

/** What the start is waiting for, said for the person who opened the window. */
export function startWords(status: string) {
  const jira = /^Loading Jira tasks (\d+)\/(\d+)/.exec(status)
  if (jira) return `Loading Jira tasks, ${jira[1]} of ${jira[2]}…`
  return START_WORDS.find(([pattern]) => pattern.test(status))?.[1] ?? 'Starting…'
}
const START_WORDS: [RegExp, string][] = [
  [/unavailable\. Retrying/, 'HRS does not answer. Trying again…'],
  [/unavailable/, 'HRS does not answer.'],
  [/^Sent DUO|^Waiting for DUO/, APPROVE],
  [/session…$/i, 'Checking the sign-in to HRS…'],
  [/^Session restored|monthly report|synced reports/, 'Loading your month…'],
  [/work logs/, 'Loading your tasks…'],
  [/Jira/, 'Connecting to Jira…'],
  [/preferences/, 'Loading your settings…']
]

export type SignIn = {
  /** What the last check of the sign-in answered. */
  error: string | null
  /** HRS did not answer. That says nothing about the sign-in. */
  away: boolean
  /** The approval on the phone was waited for in vain. */
  late: boolean
  /** A request may still be waiting on the phone. */
  asked: boolean
  /** A user name or a password is saved on this computer. */
  saved: boolean
  /** The app asks again every minute, without a press. */
  automatic: boolean
}
/** Why the app did not get signed in. It waits for the button then, so nothing is sent to the phone again by itself. */
export const SIGN_IN_REFUSED = 'HRS did not accept the saved sign-in.'
export const SIGN_IN_UNREAD = 'The saved sign-in could not be read.'
export const SIGN_IN_CLOSED = 'The HRS window was closed.'
const ENDED = 'Your HRS session ended.'
/** The app has several sentences for a sign-in that HRS ended. Here they are one. */
const hasEnded = (error: string) => isSignedOut(error) || error.includes(SIGN_IN_AGAIN) || /\bsession (?:has )?expired\b/i.test(error)
/** Why the sign-in is on screen, and one line that helps. */
export function signInWords({ error, away, late, asked, saved, automatic }: SignIn): [what: string, more?: string] {
  if (away) return ['HRS does not answer.', automatic ? 'Trying again every minute.' : 'Check your connection.']
  if (error === SIGN_IN_REFUSED || error === SIGN_IN_UNREAD) return [error, 'Type your user name and password in the HRS window.']
  if (error === SIGN_IN_CLOSED) return [error]
  if (error?.startsWith(SIGN_IN_KEPT)) return [error]
  if (late) return ['No approval came from your phone.']
  if (error === SIGN_IN_REMOVED || error === SIGN_IN_LEFT) return [error, 'Sign in, then save the new ones in Settings.']
  if (error && !hasEnded(error)) return [failed('The sign-in could not be checked.', error)]
  if (error && asked) return [ENDED, 'If your phone shows a request, approve it first.']
  // On a phone nobody gets here without having signed in before.
  return isWeb || (error && saved) ? [ENDED] : ['You are not signed in to HRS.']
}
