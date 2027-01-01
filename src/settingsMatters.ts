import dayjs from 'dayjs'

// The accounts that need the user, and the update, for the top of Settings: the most urgent first. Pure, so every case can be tested.

export type UpdatePhase = 'disabled' | 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'error'

export type SettingsFacts = {
  calendar: { connected: boolean; /** Of the last sync. */ error: string | null; /** Another password was saved since. */ renewed: boolean }
  team: {
    connected: boolean
    /** The account has an HRS employee number. */
    numbered: boolean
    /** Somebody else is signed in to HRS than to Supabase. */
    foreign: boolean
    /** The last question who is signed in had no answer. */
    unread: boolean
    /** HRS did not say that it is the same person. */
    unconfirmed: boolean
  }
  /** `refused`: Jira does not accept the token. `problem`: why it did not answer the last question. */
  jira: { refused: boolean; problem?: string | null }
  update: { state: UpdatePhase; version?: string | null; /** Only the full installer can bring it. */ manual: boolean }
}

export type Matter = {
  id: string
  /** 'bad': something does not work until the user does something. 'warn': it can wait. Good news has no dot. */
  tone: 'bad' | 'warn' | null
  name: string
  text: string
  /** Where it stands: a matter that comes later is put in by this. */
  rank: string
  /** Why an account is here. It decides what stands below its row. */
  why?: 'password' | 'user' | 'token' | 'number' | 'foreign' | 'unread' | 'same'
  /** It was solved while Settings was open. */
  done?: boolean
}

const CALENDAR: [RegExp, string, 'password' | 'user'][] = [
  [/rejected the saved username or password/i, 'Password rejected', 'password'],
  [/password has expired/i, 'Password expired', 'password'],
  [/could not find the saved account/i, 'User name not known', 'user']
]

/** "Mon 21 Dec". The year stands there only when it is another one. */
export const dayName = (date: string, today: string) =>
  dayjs(date).format(date.slice(0, 4) === today.slice(0, 4) ? 'ddd D MMM' : 'D MMM YYYY')

/** Jira knows the person and does not let them in. Another token would not change that. */
export const noAccess = (problem: string) => /\bJIRA 403\b/.test(problem)

export function mattersOnTop({ calendar, team, jira, update }: SettingsFacts): Matter[] {
  const found: Matter[] = []
  if (team.foreign) {
    found.push({ id: 'team', tone: 'bad', name: 'Supabase', text: 'Belongs to somebody else', rank: '1 team', why: 'foreign' })
  } else if (team.unread) {
    found.push({ id: 'team', tone: 'warn', name: 'Supabase', text: 'Could not be reached', rank: '4 team', why: 'unread' })
  } else if (team.connected && !team.numbered) {
    found.push({ id: 'team', tone: 'warn', name: 'Supabase', text: 'No employee number yet', rank: '4 team', why: 'number' })
  } else if (team.connected && team.unconfirmed) {
    found.push({ id: 'team', tone: 'warn', name: 'Supabase', text: 'Is this your account?', rank: '4 team', why: 'same' })
  }
  const refused = calendar.connected && !calendar.renewed && CALENDAR.find(([pattern]) => pattern.test(calendar.error ?? ''))
  if (refused) found.push({ id: 'calendar', tone: 'bad', name: 'Calendar', text: refused[1], rank: '2 calendar', why: refused[2] })
  if (jira.refused) found.push({ id: 'jira', tone: 'bad', name: 'Jira', text: 'Could not sign in', rank: '3 jira', why: 'token' })
  else if (jira.problem) {
    found.push({ id: 'jira', tone: 'warn', name: 'Jira', text: noAccess(jira.problem) ? 'Refused this account' : 'Could not be reached', rank: '4 jira', why: 'unread' })
  }
  // A check that failed has no version. It is said beside the version of this app, because nothing waits for the user.
  const news = update.manual || ['available', 'downloading', 'ready'].includes(update.state) || (update.state === 'checking' && Boolean(update.version))
  if (news || (update.state === 'error' && update.version)) {
    found.push({
      id: 'update', tone: news ? null : 'bad', name: 'Update', rank: '9 update',
      text: news ? update.version || 'A new version' : `${update.version} was not downloaded`
    })
  }
  return found.sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0))
}

/** The list as it is shown while Settings is open. What was there keeps its place, also when it is solved, so nothing
    moves under the pointer. A new matter takes its place between the others. */
export function keepMatters(before: Matter[], now: Matter[]): Matter[] {
  const current = new Map(now.map(matter => [matter.id, matter]))
  const kept = before.map(matter => current.get(matter.id) ?? (matter.done ? matter : { ...matter, done: true }))
  for (const matter of now) {
    if (before.some(old => old.id === matter.id)) continue
    const next = kept.findIndex(other => other.rank > matter.rank)
    kept.splice(next < 0 ? kept.length : next, 0, matter)
  }
  return JSON.stringify(kept) === JSON.stringify(before) ? before : kept
}
