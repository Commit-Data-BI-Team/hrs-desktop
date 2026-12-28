import { isTemporary, readSecret, writeSecret } from '../utils/secretVault'
import { settingsStore } from '../utils/settingsFile'

type JiraMappings = Record<string, string>

type Schema = {
  baseUrl?: string
  email?: string
  token?: string
  mappings?: JiraMappings
}

const store = settingsStore<Schema>('jira-config', 'connection to Jira')

const DEFAULT_BASE_URL = 'https://commit.atlassian.net'
const KEYTAR_SERVICE = 'hrs-desktop-jira'
async function getStoredToken(email: string | null, baseUrl: string) {
  if (!email) return null
  const legacy = store.get('token')
  const value = await readSecret(KEYTAR_SERVICE, baseUrl + ':' + email, legacy)
  if (legacy && value && !isTemporary(KEYTAR_SERVICE, baseUrl + ':' + email)) store.delete('token')
  return value
}

export async function getJiraCredentials() {
  const baseUrl = store.get('baseUrl') ?? DEFAULT_BASE_URL
  const email = store.get('email') ?? null
  const token = await getStoredToken(email, baseUrl)
  return {
    baseUrl,
    email,
    token
  }
}

export async function setJiraCredentials(
  email: string,
  token: string,
  baseUrl = DEFAULT_BASE_URL
): Promise<void> {
  const trimmedEmail = email.trim()
  const trimmedUrl = baseUrl.trim()
  await writeSecret(KEYTAR_SERVICE, trimmedUrl + ':' + trimmedEmail, token.trim())
  store.delete('token')
  store.set('email', trimmedEmail)
  store.set('baseUrl', trimmedUrl)
}

export async function clearJiraCredentials(): Promise<void> {
  const baseUrl = store.get('baseUrl') ?? DEFAULT_BASE_URL
  const email = store.get('email') ?? null
  store.delete('email')
  store.delete('token')
  if (email) await writeSecret(KEYTAR_SERVICE, baseUrl + ':' + email, null)
}

export function getJiraMappings(): JiraMappings {
  return store.get('mappings') ?? {}
}

export function setJiraMapping(customer: string, epicKey: string | null): JiraMappings {
  const mappings = getJiraMappings()
  if (epicKey) {
    mappings[customer] = epicKey
  } else {
    delete mappings[customer]
  }
  store.set('mappings', mappings)
  return mappings
}
