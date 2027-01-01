import { isSignedOut, signedOutText } from './hrsErrors'
import { jiraRefusal } from './integrationEditor'
import type { PendingJiraEdit } from './jiraLinks'
import { messageOf } from './loads'
import { noAccess } from './settingsMatters'
import { CONFIRM_REPORT_ACCOUNT, TEAM_DATA_AWAY, WRONG_REPORT_ACCOUNT } from './reportProfile'
import { isWeb } from './shell'
import { refused, type Service } from './waiting'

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
  [/delete the same reports again|legacy Jira link/i, 'This deletion did not get through. Open the day on Log and delete the same reports again.'],
  // Supabase
  [/supabase does not answer\./i, TEAM_DATA_AWAY],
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
  [/confirm the current HRS account/i, 'Confirm in Settings that this is your account.'],
  [/account does not match/i, 'Somebody else is signed in to HRS than to Supabase. Sign in with your own account here.'],
  [/did not answer for this day yet/i, 'HRS did not answer, so nothing was copied yet. Try again in a moment.'],
  [/different set of reports/i, 'HRS has other reports for this day than you saved. Look at the day on Log first.'],
  [/did not confirm every report/i, 'Not every report arrived. Copy them again. Do not log the hours again.'],
  [/unknown sync result/i, 'The answer got lost. Copy the hours again. Do not log them again.'],
  [/did not confirm the requested report dates/i, 'HRS did not answer for these days, so nothing was copied. Try again.'],
  [/refresh shared tasks/i, 'The shared tasks are not loaded yet. Try again in a moment.'],
  [/duplicate keys in|ownership review required/i, 'It is not clear whose reports these are, so nothing was copied. Ask an administrator.'],
  [/no profile for the signed-in/i, 'Your account is not set up yet. Ask an administrator to add it.'],
  [/original supabase account/i, 'This day belongs to another account. Sign in to that one first.'],
  [/supabase account changed/i, 'Somebody else is signed in to Supabase now. Check the account, then try again.'],
  [/sign in to supabase|supabase auth(?:entication)?\b/i, 'Sign in to Supabase first.'],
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
/** The service that cannot help right now, whatever it is asked, or null. An answer that names nobody is the one of `asked`. */
export const away = (error: unknown, asked: Service): Service | null => {
  const text = messageOf(error)
  return text.includes(TEAM_DATA_AWAY) ? 'Supabase'
    : /\bJIRA(?: (?:429|5\d\d)|_AUTH_REQUIRED|_REQUEST_TIMEOUT)\b/.test(text) ? 'Jira'
    : isSignedOut(text) || /\bHRS (?:returned|is not available|did not answer|ended)\b/.test(text) ? 'HRS'
    : OFFLINE.test(text) || SLOW.test(text) ? asked : null
}
/** A deletion that HRS confirmed and that stopped on its way after that. The reason stands behind it. */
const STOPPED = /^Deleted in HRS.*?(?:deletions confirmed|yet for [\d-]+)\. /
/** Written for people: a whole sentence without codes, addresses or JSON. */
const readable = (text: string) => /^[A-Z"“][^{}<>_\\]*[.!?]$/.test(text) && /\s/.test(text) && !/:\/\/|\b[A-Za-z]*Error\b|\b[45]\d\d\b/.test(text)

/** HRS has it, and the app brings it to Supabase by itself. When somebody has to do something first, this says what. */
export const supabaseLater = (reason: string) =>
  /sign in to supabase/i.test(reason) ? 'Supabase gets it once it is connected in Settings.'
    : reason.includes(CONFIRM_REPORT_ACCOUNT) ? 'Supabase gets it once you confirm your account in Settings.'
    : reason.includes(WRONG_REPORT_ACCOUNT) ? 'Supabase gets it once your own account is connected in Settings.'
    : /no valid employee ID|no profile for the signed-in/i.test(reason) ? 'Supabase gets it once an administrator links your account.'
    : /duplicate keys in|ownership review required/i.test(reason) ? 'Supabase does not take it yet. Ask an administrator.'
    : 'Supabase gets it later.'
/** The same for Jira. What Jira refuses is not tried again, so Jira stays as it is. `when`: the reports it is about. */
export const jiraLater = (issue: string, reason: string, when: string[] = []) =>
  refused(reason) ? `Jira ${issue} stays as it is${when.length ? ` for ${when.join(', ')}` : ''}. ${plainAnswer(reason, 'Jira')}`
    : /JIRA_AUTH_REQUIRED|jira session expired|connect jira/i.test(reason) ? 'Jira gets it once it is connected again in Settings.' : 'Jira gets it later.'
/** What Jira has after it refused a change for good. A report that moved has two work items, and how far it came tells where its hours are. */
export function jiraRefused({ issueKey, worklogId, move }: Pick<PendingJiraEdit, 'issueKey' | 'worklogId' | 'move'>, reason: string, when: string[] = []) {
  const why = plainAnswer(reason, 'Jira'), days = when.length ? ` for ${when.join(', ')}` : ''
  const changed = /\bJIRA_REPORT_CHANGED\b/.test(reason)
  if (move?.issue && (changed || /\bJIRA_HAS_HOURS\b/.test(reason))) {
    const two = !worklogId.startsWith('new:') && (move.step === 'delete' || move.step === 'deleting')
    // Nobody looked at Jira for a report that was changed. After a lost answer either of them can have the hours.
    return (changed ? `Jira ${move.issue} may not have the right hours${days}, because this report was changed in HRS since.`
      : `Jira ${move.issue} already has hours${days} that may be this report, so nothing was added.`) +
      (two ? ` Jira ${issueKey} ${changed && move.step === 'deleting' ? 'may still have them' : 'stays as it is'}. Look at both in Jira yourself.` : ' Look there yourself.')
  }
  if (!move?.issue || worklogId.startsWith('new:')) return jiraLater(issueKey, reason, when)
  if (move.step === 'add' || move.step === 'adding')
    return `Jira ${issueKey} no longer has these hours${days}, and Jira ${move.issue} did not take them. ${why} Add them in Jira yourself.`
  if (move.copy === 'there') return `Jira ${move.issue} has these hours now${days}. Jira ${issueKey} may still have them, too. ${why}`
  if (move.copy === 'kept') return `Jira ${issueKey} stays as it is${days}, because these hours cannot be deleted there. ${why}`
  if (move.copy === 'sent' || move.copy === 'back') return `Jira ${issueKey} stays as it is${days}. Jira ${move.issue} may have these hours, too. ${why}`
  return move.copy ? `Jira ${issueKey} stays as it is${days}, because Jira ${move.issue} did not take the hours. ${why}` : jiraLater(issueKey, reason, when)
}

/** Why a deletion did not happen, or what is still on its way. */
export function notDeleted(error: string): string {
  const text = messageOf(error)
  const more = /^Nothing more was deleted, [^.]*\. (.+)$/s.exec(text)
  const last = more && STOPPED.exec(more[1])?.[0]
  if (last) return `Nothing was deleted. The last deletion of this day is still on its way. ${plainAnswer(more[1].slice(last.length), /Jira deletion/.test(last) ? 'Jira' : 'Supabase')}`
  if (more) return `Nothing more was deleted. ${notDeleted(more[1])}`
  const stopped = STOPPED.exec(text)?.[0]
  if (stopped) {
    const reason = text.slice(stopped.length)
    return `Deleted in HRS. ${/Jira deletion not confirmed/.test(stopped) ? jiraLater('', reason) : supabaseLater(reason)}`
  }
  // HRS replaces the whole day, so it did all of it or nothing.
  if (/^HRS deletion not confirmed/.test(text)) return 'HRS did not answer, so it is not clear yet whether this was deleted. This is checked by itself.'
  if (/HRS_DIFFERENT/.test(text)) return 'HRS has other hours for this day now. Look at them, then delete again.'
  const kept = /HRS_NOT_SAVED: (.*?) The day is as it was\./s.exec(text)
  if (kept) return `${kept[1]} Nothing was deleted. Try again.`
  const refusal = /HRS (?:rejected the save(?: \(\d+\))?|did not accept the report\. Nothing was saved)\.\s*(.*)$/s.exec(text)
  if (refusal) return `HRS refused the deletion. Nothing was deleted. ${refusal[1]}`.trim()
  // In Settings these are about the copy, or they lead to the day. Here the day stands in front of the person.
  const why = /^HRS_DAY_CHANGED/.test(text) ? text.replace(/^HRS_DAY_CHANGED: /, '') : plainAnswer(text.replace(/^Nothing was deleted\. (?=.)/, ''), 'HRS')
  if (/nothing was deleted/i.test(why)) return why
  const [first, ...rest] = why.split(/(?<=[.!?]) /)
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
