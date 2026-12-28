import { signedOutText } from './hrsErrors'
import { messageOf } from './loads'
import { TEAM_DATA_AWAY } from './reportProfile'

// A service answers for the people who made it. Here its answer becomes words for the person in front of the window:
// codes, JSON, web pages and addresses stay in the log file.

/** Where services put the sentence that a person can read, in their JSON. */
const SAID = ['detail', 'message', 'error_description', 'errorMessages', 'errors', 'error', 'reason', 'title']
function said(value: unknown): string[] {
  if (typeof value === 'string') return value.trim() ? [value.trim()] : []
  if (Array.isArray(value)) return value.flatMap(said)
  if (!value || typeof value !== 'object') return []
  const record = value as Record<string, unknown>, named = SAID.filter(key => key in record)
  return [...new Set((named.length ? named.map(key => record[key]) : Object.values(record)).flatMap(said))]
}
const sentence = (text: string) => (!text || /[.!?…]$/.test(text) ? text : `${text}.`)

/** The same message without what only a program can read. Everything that says what happened stays. */
export const readable = (text: string) =>
  signedOutText(text)
    .replace(/<(?:!doctype|html|\?xml)[\s\S]*$/i, '')
    .replace(/\{[\s\S]*\}/, json => {
      try {
        return said(JSON.parse(json)).map(sentence).join(' ')
      } catch {
        return json
      }
    })
    .replace(/\s*\((?:HTTP )?[1-5]\d\d\)/g, '')
    .replace(/\bJIRA \d{3}:\s*/g, '')
    .replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+:\s*(?:\d{3}\s+)?/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()

const REASON = /^(?:There is no connection|HRS is not available at the moment)\.$/
/**
 * A message that was written for people is a sentence. Everything else, such as "fetch failed", a code, JSON or a page of HTML,
 * comes from a service and is replaced by `instead`, which says what happened in words a colleague knows. When only the reason is known, both stand there.
 */
export function plainMessage(message: string, instead: string) {
  const text = signedOutText(message).replace(/\s+/g, ' ').trim()
  // What happened, then the reason, then what helps.
  if (REASON.test(text)) return instead.replace(/^[^.!?]*[.!?]?/, happened => `${happened} ${text}`).trim()
  const sentence = /^[A-Z"“'][^{}<>_\\]*[.!?]$/.test(text) && text.includes(' ') && text.length <= 240
  return sentence && !/\b[A-Za-z]*Error\b|:\/\/|\b[45]\d\d\b(?!:)/.test(text) ? text : instead
}

/** A name in the middle of a sentence keeps its own direction, and the full stop after it stays at the end. */
export const named = (name: string) => `\u2068${name}\u2069`

/** The team's database lacks what this part needs, so the part stays away instead of asking everybody to try again. */
export const NOT_SET_UP = /not (?:installed|set up)/i
/** Answers that everybody gets sooner or later, with what helps. */
const KNOWN: [RegExp, string][] = [
  [/JIRA_AUTH_REQUIRED/, 'Jira ended the sign-in. Connect it again in Settings.'],
  [/The team data does not answer\./, TEAM_DATA_AWAY],
  [/\bENOSPC\b/, 'The disk is full.'],
  [/\b(?:EACCES|EPERM|EROFS)\b/, 'This folder is protected. Choose another one.'],
  [/\bEBUSY\b/, 'The file is open in another program. Close it there first.'],
  [/row-level security|permission denied for/i, 'Your account is not allowed to do that.'],
  [/auth session missing|invalid refresh token|\bJWT expired\b|sign in to supabase/i, 'The team data is not connected. Connect it in Settings.'],
  [/^(?:no healthy upstream|upstream connect error|bad gateway|service unavailable|could not query the database|database error querying)/i, 'The server does not answer at the moment.'],
  [/migration \d|is not installed/i, 'It is not set up for the team yet.'],
  [/fetch failed|failed to fetch|\bnetwork\b|\b(?:ENOTFOUND|ECONN\w+|ETIMEDOUT|EAI_AGAIN)\b|ERR_INTERNET|socket hang up/i, 'There is no connection.'],
  [/_TIMEOUT\b|timed? ?out/i, 'It took too long to answer.'],
  [/^Partial report:/, 'The list did not arrive completely.']
]
export const PROGRAM = /[<>{}[\]\\`|]|:\/\/|\b[A-Za-z]+(?:_[A-Za-z0-9]+)+\b(?!@)|\b(?:undefined|null|NaN|JSON|SQL|JWT|constraint|violates|syntax)\b|\bunexpected token\b|\.(?:sql|m?[jt]sx?)\b/i

/** What happened, and the reason when a person can read it. `happened` is a whole sentence. */
export function failed(happened: string, error: unknown): string {
  const raw = messageOf(error)
  const reason = KNOWN.find(([pattern]) => pattern.test(raw))?.[1] ?? readable(raw)
  return !reason || raw === 'Unknown error' || PROGRAM.test(reason) ? happened : `${happened} ${sentence(reason)}`
}
