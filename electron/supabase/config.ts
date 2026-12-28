import { app } from 'electron'
import Store from 'electron-store'

import { isTemporary, readSecret, writeSecret } from '../utils/secretVault'
import { settingsStore } from '../utils/settingsFile'

type SupabaseSession = {
  access_token: string
  refresh_token: string
  expires_at?: number
}

type Schema = {
  url?: string
  publishableKey?: string
  session?: SupabaseSession
}

const DEFAULT_URL = 'https://qyafofkruvflczsxhqbt.supabase.co'
const DEFAULT_PUBLISHABLE_KEY = 'sb_publishable_kK0PgoUdPPovoKWd6S3MWw_2ZeKNajY'
const KEYTAR_SERVICE = 'hrs-desktop-supabase'
const KEYTAR_ACCOUNT = 'session'
const IS_E2E = !app.isPackaged && process.env.HRS_E2E === '1'

const store = settingsStore<Schema>('supabase-config', 'connection to the team data')

type LastAnswer = {
  url: string
  id: string
  profile?: { email: string; employee_id: number | null; display_name: string | null }
  tasks?: unknown[]
  past?: unknown[]
}
// What the team data said last, for the time in which it does not answer. A broken file is no loss.
const last = new Store<{ answer?: LastAnswer }>({ name: 'supabase-last-answer', clearInvalidConfig: true })
/** Whose sign-in is stored, as this run read it. The Keychain is not asked again for it. */
let owner: { sub?: string; email?: string } = {}

export function getSupabaseConfig() {
  return {
    url: store.get('url') ?? DEFAULT_URL,
    publishableKey: store.get('publishableKey') ?? DEFAULT_PUBLISHABLE_KEY
  }
}

export function setSupabaseConfig(url: string, publishableKey: string) {
  const trimmedUrl = url.trim().replace(/\/+$/, '')
  const trimmedKey = publishableKey.trim()
  if (!/^https:\/\/[a-z0-9.-]+\.supabase\.co$/i.test(trimmedUrl)) {
    throw new Error('Invalid Supabase project URL')
  }
  if (!trimmedKey) {
    throw new Error('Supabase publishable key is required')
  }
  store.set('url', trimmedUrl)
  store.set('publishableKey', trimmedKey)
  return getSupabaseConfig()
}

export async function getSupabaseSession(): Promise<SupabaseSession | null> {
  // Automated HRS fixtures must never inherit a developer's real OS-keychain session.
  // Otherwise an automatic report sync can publish synthetic data to production.
  if (IS_E2E) return null
  const legacy = store.get('session')
  const value = await readSecret(KEYTAR_SERVICE, KEYTAR_ACCOUNT, legacy ? JSON.stringify(legacy) : null)
  if (legacy && value && !isTemporary(KEYTAR_SERVICE, KEYTAR_ACCOUNT)) store.delete('session')
  try {
    const session = value ? JSON.parse(value) as SupabaseSession : null
    owner = tokenClaims(session?.access_token)
    return session
  } catch {
    return null
  }
}

export async function setSupabaseSession(session: SupabaseSession | null) {
  if (IS_E2E) return
  owner = tokenClaims(session?.access_token)
  await writeSecret(KEYTAR_SERVICE, KEYTAR_ACCOUNT, session ? JSON.stringify(session) : null)
  store.delete('session')
}

export function rememberTeamAnswer(id: string, news: Pick<LastAnswer, 'profile' | 'tasks' | 'past'>) {
  // An answer can come after the sign-out.
  if (IS_E2E || id !== owner.sub) return
  const { url } = getSupabaseConfig(), before = last.get('answer')
  const answer: LastAnswer = { ...(before?.id === id && before.url === url ? before : { url, id }), ...news }
  // The shared tasks are read every half minute. The file is written when they changed.
  if (JSON.stringify(answer) !== JSON.stringify(before)) last.set('answer', answer)
}

export function forgetTeamAnswer() {
  last.delete('answer')
}

/** Who is signed in here, and what the team data told that person last. The role is never known from here. */
export function lastTeamAnswer() {
  const answer = last.get('answer')
  const known = answer && answer.id === owner.sub && answer.url === getSupabaseConfig().url ? answer : null
  const email = owner.email || known?.profile?.email || null
  return {
    email,
    // Also before the first answer it is known whose hours wait. Without the employee number nothing is copied.
    profile: owner.sub ? { id: owner.sub, email: email ?? '', employee_id: null, display_name: null, ...known?.profile, role: 'employee' as const } : null,
    tasks: known?.tasks ?? [],
    past: known?.past ?? []
  }
}

function tokenClaims(token = ''): { sub?: string; email?: string } {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) ?? {}
  } catch {
    return {}
  }
}

export async function clearSupabaseConfig() {
  store.clear()
  forgetTeamAnswer()
  if (!IS_E2E) await setSupabaseSession(null)
}
