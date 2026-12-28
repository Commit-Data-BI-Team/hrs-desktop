import { isSignedOut, signedOutText } from './hrsErrors'
import { jiraRefusal } from './integrationEditor'
import { messageOf } from './loads'
import { noAccess } from './settingsMatters'
import { TEAM_DATA_AWAY } from './reportProfile'
import { isWeb } from './shell'

// The answers of the services in the words of the Settings screen. Pure, so every one can be tested.

/** A new account counts from the moment its link was opened. HRS Desktop itself answers that link, so it has to be running.
    On a phone nothing answers it, but the account counts all the same: https://github.com/supabase/auth/blob/master/internal/api/verify.go */
const LINK = 'Open the link we sent'
export const openLink = (email: string) => isWeb
  ? `${LINK} to ${email.trim()}. An error page there is normal. Then sign in here.`
  : `${LINK} to ${email.trim()} on this computer, while HRS Desktop is running. Then sign in here.`
export const waitsForLink = (...texts: (string | null)[]) => texts.some(text => text?.includes(LINK))

const KNOWN: [RegExp, string][] = [
  // HRS
  [/HRS ended the sign-in|session expired/i, 'HRS ended the sign-in. Sign in again, then try again.'],
  [/HRS (?:session|sign-in) (?:or reports )?changed/i, 'The HRS sign-in changed in the meantime. Try again.'],
  [/HRS returned \d+|HRS is not available|could not reach HRS/i, 'HRS is not available at the moment. Try again later.'],
  [/this day changed in HRS|the HRS day has changed|review the changed day/i, 'HRS has changed this day. Look at it on Log, then try again.'],
  [/^(This day has changed since the deletion\. .*)$/, '$1'],
  [/delete the same reports again|legacy Jira link/i, 'This deletion did not get through. Open the day on Log and delete the same reports again.'],
  // Team data
  [/the team data does not answer\./i, TEAM_DATA_AWAY],
  [/^Partial report:/, 'The list did not arrive completely. Try again.'],
  [/invalid login credentials/i, 'The e-mail or the password is not right.'],
  [/already (?:been )?registered|user already exists/i, 'There is already an account with this e-mail. Sign in instead.'],
  [/password should be at least (\d+)/i, 'Choose a password with at least $1 characters.'],
  [/password should contain|known to be weak/i, 'This password is too easy to guess. Choose another one.'],
  [/validate email|invalid email|email address .* is invalid/i, 'This is not a complete e-mail address.'],
  [/only request this after (\d+) seconds?/i, 'Wait $1 seconds, then try again.'],
  [/rate limit|ratelimited|too many requests/i, 'That was asked too often. Wait a few minutes, then try again.'],
  [/signups? (?:not allowed|(?:is )?disabled)/i, 'New accounts are switched off. Ask an administrator for one.'],
  [/account or its employee/i, 'The account or its employee number changed. Refresh it, then try again.'],
  [/no valid employee ID/i, 'Your account has no employee number yet. Ask an administrator to add it. Do not log the hours again.'],
  [/account does not match/i, 'Somebody else is signed in to HRS than to the team data. Sign in with your own account here.'],
  [/did not answer for this day yet/i, 'HRS did not answer, so nothing was copied yet. Try again in a moment.'],
  [/different set of reports/i, 'HRS has other reports for this day than you saved. Look at the day on Log first.'],
  [/did not confirm every report/i, 'Not every report arrived. Copy them again. Do not log the hours again.'],
  [/unknown sync result/i, 'The answer got lost. Copy the hours again. Do not log them again.'],
  [/did not confirm the requested report dates/i, 'HRS did not answer for these days, so nothing was copied. Try again.'],
  [/refresh shared tasks/i, 'The shared tasks are not loaded yet. Try again in a moment.'],
  [/duplicate keys in|ownership review required/i, 'It is not clear whose reports these are, so nothing was copied. Ask an administrator.'],
  [/no profile for the signed-in/i, 'Your account is not set up yet. Ask an administrator to add it.'],
  [/original supabase account/i, 'This day belongs to another account. Sign in to that one first.'],
  [/supabase account changed/i, 'Somebody else is signed in to the team data now. Check the account, then try again.'],
  [/sign in to supabase|supabase auth(?:entication)?\b/i, 'Sign in to the team data first.'],
  // Jira
  [/jira credentials are invalid/i, 'Jira did not accept this e-mail and token. Check the e-mail or create a new token.'],
  [/jira session expired|JIRA_AUTH_REQUIRED/i, 'Jira ended the sign-in. Create a new token and connect again.'],
  [/original jira (?:account|worklog author)/i, 'This change belongs to another Jira account. Connect that one first.'],
  [/loading jira status timed out/i, 'Jira has not answered yet.'],
  [/verify the result before retrying|jira did not confirm/i, 'Jira did not say whether it worked. Try again, nothing happens twice.'],
  [/edit was replaced/i, 'A later change took the place of this one.'],
  [/\bJIRA 403\b|^JIRA_\w+_PERMISSION_REQUIRED\b/, 'This Jira account may not change it.'],
  [/\bJIRA 404\b/, 'Jira does not have this work item or worklog any more.'],
  [/\bJIRA 429\b/, 'Jira is busy at the moment. Try again in a minute.'],
  [/\bJIRA 5\d\d\b/, 'Jira is not available at the moment. Try again later.'],
  [/unable to copy url/i, 'The address could not be copied. Select it below.'],
  [/string too (?:short|long)/i, 'This is not a complete token.'],
  // Slack
  [/expected xoxb-/i, 'This is not a bot token. A bot token starts with xoxb-.'],
  [/invalid_auth|not_authed|token_revoked|token_expired|account_inactive/, 'Slack did not accept this token. Check it or create a new one.'],
  [/conversations\.list failed: missing_scope/, 'This token may not read the channels. Add channels:read and groups:read to the Slack app, then connect again.']
]
const OFFLINE = /there is no connection(?! to )|fetch failed|failed to fetch|\bnetwork\b|\b(?:ENOTFOUND|ECONN\w+|ETIMEDOUT|EAI_AGAIN)\b|\bERR_[A-Z_]+|socket hang up/i
const SLOW = /timed? ?out/i
/** Later it can work, so nobody has to give up. */
export const passing = (error: string) => OFFLINE.test(error) || SLOW.test(error) || isSignedOut(error) ||
  /\b(?:JIRA (?:429|5\d\d)|HRS (?:returned|is not available|did not answer|ended))\b/.test(error)
/** A deletion that stopped on its way: how far it came. The reason stands behind it. */
const STOPPED = /^Deleted in HRS.*?Retry in Settings\. /
/** Written for people: a whole sentence without codes, addresses or JSON. */
const readable = (text: string) => /^[A-Z"“][^{}<>_\\]*[.!?]$/.test(text) && /\s/.test(text) && !/:\/\/|\b[A-Za-z]*Error\b|\b[45]\d\d\b/.test(text)

const parts = (text: string) => text.split(/(?<=[.!?]) /)
/** HRS has something that another service does not have yet: why, and where it is sent again. What the reason says about trying again would stand there twice. */
const notYet = (what: string, reason: string, service: string, then = reason.includes(TEAM_DATA_AWAY) ? 'It is copied by itself later.' : 'Send it again in Settings.') =>
  [what, ...parts(plainAnswer(reason, service)).filter(part => !/^(?:Try again|Copy|Do not log)\b/.test(part)), then].filter(Boolean).join(' ')
export const notInTeamData = (reason: string) => notYet('Not in the team data yet.', reason, 'the team data')
/** `when`: the reports that have no worklog on this issue yet. */
export const notInJira = (issue: string, reason: string, when: string[] = []) =>
  notYet(`Not in Jira ${issue} yet${when.length ? ': ' + when.join(', ') : ''}.`, reason, 'Jira')

/** Why a deletion did not happen, or how far it came. `day` stands in "Press Check for Sun 8 Nov in Settings." */
export function notDeleted(error: string, day: string): string {
  const text = messageOf(error), check = `Press Check for ${day} in Settings.`
  const more = /^(Nothing more was deleted, [^.]*\.) (.+)$/s.exec(text)
  if (more) return `${more[1]} ${notDeleted(more[2], day).replace(/^Deleted/, 'It is deleted')}`
  if (STOPPED.test(text)) return notYet('', text, 'HRS', check)
  // HRS replaces the whole day, so it did all of it or nothing.
  if (/^HRS deletion not confirmed/.test(text)) return 'HRS did not answer, so it is not clear yet whether this was deleted. This is checked by itself.'
  if (/HRS_DIFFERENT/.test(text)) return 'HRS has other hours for this day now. Look at them, then delete again.'
  const kept = /HRS_NOT_SAVED: (.*?) The day is as it was\./s.exec(text)
  if (kept) return `${kept[1]} Nothing was deleted. Try again.`
  const refused = /HRS (?:rejected the save(?: \(\d+\))?|did not accept the report\. Nothing was saved)\.\s*(.*)$/s.exec(text)
  if (refused) return `HRS refused the deletion. Nothing was deleted. ${refused[1]}`.trim()
  // In Settings these are about the copy, or they lead to the day. Here the day stands in front of the person.
  const why = /^HRS_DAY_CHANGED/.test(text) ? text.replace(/^HRS_DAY_CHANGED: /, '') : plainAnswer(text.replace(/^Nothing was deleted\. (?=.)/, ''), 'HRS')
  if (/nothing was deleted/i.test(why)) return why
  const [first, ...rest] = parts(why)
  // A deletion that an old version began had Jira before HRS.
  return [first, /\b[1-9]\d* Jira deletions? /.test(text) ? 'Nothing was deleted in HRS.' : 'Nothing was deleted.', ...rest].join(' ')
}

/** Why Jira did not say who is signed in. The token is as good as before, so nobody has to make a new one. */
export const jiraAway = (problem: string) => noAccess(problem)
  ? 'Jira refused this account. Ask your Jira administrator for access.'
  // Nothing was looked for, so "not found" comes from a site that is switched off.
  : `${plainAnswer(problem.replace(/\bJIRA 4(?:04|10)\b/, 'JIRA 503'), 'Jira')} You stay connected.`

/** What a service answered, for the person in front of the window. `service` stands in "There is no connection to …". */
export function plainAnswer(error: string | null | undefined, service: string): string {
  if (!error) return ''
  let text = signedOutText(messageOf(error)).replace(/\s+/g, ' ')
  const stopped = STOPPED.exec(text)?.[0]
  if (stopped) {
    const where = /Jira deletion not confirmed/.test(stopped) ? 'Jira' : 'the team data'
    return `Deleted in HRS, but not in ${where} yet. ${plainAnswer(text.slice(stopped.length), where)}`
  }
  for (const [pattern, words] of KNOWN) {
    const match = pattern.exec(text)
    if (match) return words.replace('$1', match[1] ?? '')
  }
  const refusal = /\bJIRA 4\d\d\b/.test(text) ? jiraRefusal(text) : ''
  if (refusal) return refusal
  text = text.replace(/^[A-Z]+(?:_[A-Z]+)+:\s*/, '')
  if (OFFLINE.test(text)) return `There is no connection to ${service}. Check your internet.`
  const Service = service[0].toUpperCase() + service.slice(1)
  if (SLOW.test(text)) return `${Service} did not answer in time. Try again.`
  return readable(text) ? text : `${Service} did not accept this. Try again.`
}
