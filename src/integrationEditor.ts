import { messageOf } from './loads'

export type IntegrationTextDirection = 'ltr' | 'rtl'

export function detectIntegrationTextDirection(value: string): IntegrationTextDirection {
  for (const character of value) {
    if (/[\u0590-\u08FF]/.test(character)) return 'rtl'
    if (/[A-Za-z\u00C0-\u02AF]/.test(character)) return 'ltr'
  }
  return 'ltr'
}

export function formatIntegrationMessage(value: string) {
  if (!value.trim()) {
    return '*Update*\n\n• Status: \n• Progress: \n• Blockers: \n• Next step: '
  }

  const normalizedLines = value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line =>
      line
        .trim()
        .replace(/^[-•]\s+/, '• ')
        .replace(/^(\d+)[.)]\s+/, '$1. ')
    )

  const compactLines: string[] = []
  for (const line of normalizedLines) {
    if (!line && compactLines.at(-1) === '') continue
    compactLines.push(line)
  }
  return compactLines.join('\n').trim()
}

type Mention = { key: string; label: string; email: string | null; avatarUrl: string | null; jiraAccountId?: string; slackUserId?: string }
type JiraUser = { accountId: string; displayName: string; emailAddress: string | null; avatarUrl: string | null }
type SlackUser = { id: string; displayName: string; email: string | null; avatarUrl: string | null }

/** A person stands in the text as @[name]. A square bracket inside the name would end that too early. */
export const mentionLabel = (name: string) => name.trim().replace(/\[/g, '(').replace(/\]/g, ')')

export function mergeIntegrationMentions(favorites: Mention[], jira: JiraUser[], slack: SlackUser[]): Mention[] {
  const byId = new Map<string, Mention>()
  // Old favorites may themselves have been merged by display name. Split them
  // before applying the authoritative live results, never trusting that pairing.
  for (const { label, avatarUrl, jiraAccountId, slackUserId } of favorites) {
    if (jiraAccountId) byId.set('jira:' + jiraAccountId, { key: 'jira:' + jiraAccountId, jiraAccountId, label, avatarUrl, email: null })
    if (slackUserId) byId.set('slack:' + slackUserId, { key: 'slack:' + slackUserId, slackUserId, label, avatarUrl, email: null })
  }
  for (const user of jira) {
    const key = 'jira:' + user.accountId
    if (user.accountId) byId.set(key, { key, jiraAccountId: user.accountId, email: user.emailAddress, label: user.displayName, avatarUrl: user.avatarUrl })
  }
  for (const user of slack) {
    const key = 'slack:' + user.id
    if (user.id) byId.set(key, { key, slackUserId: user.id, email: user.email, label: user.displayName, avatarUrl: user.avatarUrl })
  }
  const emails = new Map<string, Mention[]>()
  for (const user of byId.values()) {
    const email = user.email?.trim().toLowerCase()
    if (email && email.includes('@')) emails.set(email, [...(emails.get(email) ?? []), user])
  }
  for (const pair of emails.values()) {
    if (pair.length !== 2) continue
    const j = pair.find(user => user.jiraAccountId)
    const s = pair.find(user => user.slackUserId)
    if (!j || !s) continue
    byId.set(j.key, { ...j, slackUserId: s.slackUserId, avatarUrl: j.avatarUrl || s.avatarUrl })
    byId.delete(s.key)
  }
  const people = Array.from(byId.values())
  // The editor serializes visible labels in @[label] tokens; collisions must
  // stay distinguishable even after the menu closes.
  const canonical = (user: Mention) => user.label.trim().toLowerCase()
  return people.map(user => people.some(other => other !== user && canonical(other) === canonical(user))
    ? { ...user, label: user.label + ' (' + user.key + ')' } : user)
}

type Delivery = 'jira-comment' | 'jira-files' | 'jira-transition' | 'slack'
const inFlight = new Set<string>()
const receiptPrefix = 'hrs.delivery.v1:'
// A clear no: the service refused it, or it was stopped before it left. After Slack's own errors (fatal_error and the like) a part can have arrived.
const NOT_SENT = /\bJIRA_AUTH_REQUIRED\b|\bJIRA 4(?!08)\d\d: |\bSlack [a-z]+\.\w+ failed: (?!fatal_error|internal_error|service_unavailable)\w|\bSlack file upload failed for |\bdid not provide an upload URL|Connect Slack first|Attachment selection expired|is no longer available\.|attachments? limit|attachments exceed the|Slack does not take it/

// The signature is scoped to ONE service and destination. Store only the
// fingerprint and the response fields needed to safely resume downstream work.
// `files` go along with a message. With other files it is a new message, but a
// try whose end is not known may have arrived whatever was attached to it.
export async function deliverOnce<T>(kind: Delivery, signature: unknown, send: () => Promise<T>,
  store: Storage = localStorage, confirmRetry = () => window.confirm(
    'It is not known whether the last try arrived. Look in Jira or Slack first. Is it missing there? With OK it is sent again.'
  ), files: string[] = []): Promise<T> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(signature)))
  const key = receiptPrefix + kind + ':' + Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')
  if (inFlight.has(key)) throw Error('This delivery is already in progress.')
  inFlight.add(key)
  try {
    const previous = JSON.parse(store.getItem(key) || 'null')
    if (previous?.state === 'sent' && Date.now() - previous.at < 86_400_000 && String(previous.with ?? '') === String(files)) return previous.receipt as T
    if (previous?.state === 'unknown' && !confirmRetry()) throw Error('Nothing was sent again.')
    const attached = files.length ? { with: files } : {}
    store.setItem(key, JSON.stringify({ state: 'unknown', at: Date.now(), ...attached }))
    try {
      const value = await send()
      const data = value as { id?: string; ts?: string; posted?: boolean; channelId?: string; files?: { id: string }[] }
      if ((kind === 'slack' && data?.posted !== true) || (kind === 'jira-transition' && value !== true) ||
          (kind === 'jira-files' && (!Array.isArray(value) || !value.length || value.some(file => !file?.id))) ||
          (kind === 'jira-comment' && !data?.id)) throw Error('No complete receipt returned.')
      const receipt = kind === 'jira-comment' ? { id: data.id }
        : kind === 'slack' ? { posted: true, ts: data.ts, channelId: data.channelId, files: data.files?.map(file => ({ id: file.id })) }
        : kind === 'jira-files' && Array.isArray(value) ? value.map(({ id, filename }) => ({ id, filename }))
        : true
      store.setItem(key, JSON.stringify({ state: 'sent', at: Date.now(), ...attached, receipt }))
      return value
    } catch (reason) {
      if (NOT_SENT.test(messageOf(reason))) {
        if (previous?.state === 'sent') store.setItem(key, JSON.stringify(previous))
        else store.removeItem(key)
      }
      throw Error('Delivery not confirmed. Check the destination before retrying. ' +
        (reason instanceof Error ? reason.message : String(reason)))
    }
  } finally { inFlight.delete(key) }
}

const MOST_FILES = 10
/** The chosen files that still have room beside the `present` ones, and what to say about the others. */
export function filesThatFit<T>(present: T[], chosen: T[]) {
  const added = chosen.slice(0, Math.max(0, MOST_FILES - present.length)), left = chosen.length - added.length
  return { added, problem: left ? `${left === 1 ? '1 file was' : `${left} files were`} not added. An update can have ${MOST_FILES} files at most.` : null }
}

/** The files that Jira has confirmed, each with the chosen `file` it came from. */
export function pairUploads(chosen: { id: string; name: string }[], answer: { id?: string | number; filename?: string }[]) {
  const left = answer.filter(sent => sent.id && sent.filename)
  const named = chosen.map(({ name }) => {
    const at = left.findIndex(item => item.filename!.normalize() === name.normalize())
    return at < 0 ? undefined : left.splice(at, 1)[0]
  })
  return chosen.flatMap(({ id: file }, index) => {
    // Jira promises no order. When it has changed a name, the file takes what is left.
    const sent = named[index] ?? left.shift()
    return sent ? [{ file, id: String(sent.id), filename: sent.filename! }] : []
  })
}

// What the Slack app is not allowed to do yet, and the permission that is missing.
const SLACK_PERMISSIONS: [RegExp, string, string][] = [
  [/users\./, 'look up people', 'users:read and users:read.email'],
  [/chat\./, 'post messages', 'chat:write'],
  [/conversations\.(?:history|replies)/, 'read messages', 'channels:history and groups:history'],
  [/files\./, 'send files', 'files:write']
]

/** Why Jira refused something. It says so in words, inside the JSON. Long answers arrive cut off, so this is not parsed as JSON. */
export function jiraRefusal(text: string): string {
  const why = (/"errorMessages":\s*\[\s*"([^"\\]{3,160})"/.exec(text) ?? /"errors":\s*\{\s*"[^"]*":\s*"([^"\\]{3,160})"/.exec(text))?.[1]
  return why ? `Jira refused it: ${why.replace(/[.!\s]*$/, '.')}` : ''
}

/** What Jira, Slack or the app answered, as what happened and what to do. Codes, JSON and HTML are never shown. */
export function plainServiceText(error: unknown, service: 'Jira' | 'Slack', otherwise = `${service} did not answer as expected.`): string {
  const text = messageOf(messageOf(error).replace(/^Delivery not confirmed\. Check the destination before retrying\.\s*/, ''))
  const says = (pattern: RegExp) => pattern.test(text)
  const part = (pattern: RegExp) => pattern.exec(text)?.[1]

  if (says(/^Connect Slack first/)) return 'Slack is not connected. Connect it in Settings.'
  if (says(/^JIRA_AUTH_REQUIRED|\b(?:invalid_auth|not_authed|token_revoked|token_expired|account_inactive)\b/))
    return `${service} no longer accepts the sign-in. Connect it again in Settings.`

  const status = Number(part(/^JIRA (\d{3})\b/) ?? 0)
  if (status === 403) return 'Your Jira account is not allowed to do this.'
  if (status === 404) return 'Jira does not find this issue, or your account cannot see it.'
  if (status === 413) return 'The files are too large for Jira.'
  if (status === 429) return 'Jira has too many requests right now. Wait a minute.'
  if (status >= 500) return 'Jira has a problem of its own right now.'
  if (status) return jiraRefusal(text) || 'Jira refused it.'

  if (says(/\bmissing_scope\b/)) {
    const [, action, permission] = SLACK_PERMISSIONS.find(([method]) => says(method)) ?? []
    return action ? `The Slack app is not allowed to ${action}. Add ${permission} in Slack, then connect it again in Settings.` : 'The Slack app is missing a permission.'
  }
  if (says(/\bnot_in_channel\b/)) return 'The Slack app is not in this channel. Invite it there first.'
  // Not found can also mean that the app may not see it.
  if (says(/\bchannel_not_found\b/)) return 'The Slack app cannot see this channel. Invite it there, or choose another one.'
  if (says(/\bis_archived\b|unavailable or archived/)) return 'This Slack channel is archived or gone. Choose another one.'
  if (says(/\brate_?limited\b/)) return 'Slack has too many requests right now. Wait a minute.'

  if (says(/_TIMEOUT\b|\btime(?:d )?-?out\b|\baborted\b/i)) return `${service} took too long to answer.`
  if (says(/fetch failed|\bnetwork\b|\bnet::|ENOTFOUND|EAI_AGAIN|ECONN|ETIMEDOUT/i)) return `${service} could not be reached. Check the connection.`

  if (says(/already in progress/)) return 'It is still being sent.'
  if (says(/No update was sent/)) return 'Nothing was sent. First check whether it has already arrived.'
  const lost = part(/file upload failed for (.+?) \(\d+\)/) ?? part(/an upload URL for (.+)\.$/)
  if (lost) return `${lost} did not get through, so nothing was posted.`
  if (says(/No complete receipt|did not confirm/)) return 'It may have arrived. Check there before you send it again.'
  if (says(/too long\.?$|msg_too_long/)) return 'The text is too long.'
  const twice = part(/^Ambiguous mention: (.+)\. Remove it/)
  if (twice) return `More than one person is called ${twice}. Remove the mention and choose the person again.`

  const large = /^(.+) exceeds the (\d+ MB) attachment limit/.exec(text)
  if (large) return `${large[1]} is larger than ${large[2]}.`
  const total = part(/attachments exceed the (\d+ MB) total limit/)
  if (total) return `Together the files are larger than ${total}.`
  const empty = part(/^(.+) is empty\. Slack does not take it\.$/)
  if (empty) return `${empty} is empty, and Slack takes no empty files. Remove it.`
  const folder = part(/^(.+) is not a file\.$/)
  if (folder) return `${folder} is a folder, so nothing was added. Compress it to one file first.`
  const gone = part(/^(.+) is no longer available\.$/)
  if (gone) return `${gone} is no longer there.`
  if (says(/^Attachment selection expired/)) return 'A chosen file is no longer ready. Remove it and choose it again.'
  // A sentence stays as it is; anything that looks like code does not.
  return says(/^[A-Z][^{}<>_\\]{3,160}[.!?]$/) && !says(/\bfailed: |\bInvalid\b|[a-z]\.[a-z]/) ? text : otherwise
}
