import { readSecret, writeSecret, isTemporary } from '../utils/secretVault'
import { settingsStore } from '../utils/settingsFile'

type Schema = {
  username?: string
  password?: string
}

const store = settingsStore<Schema>('hrs-credentials', 'HRS sign-in')

const KEYTAR_SERVICE = 'hrs-desktop-hrs'
export async function getHrsCredentials() {
  const username = store.get('username') ?? null
  if (!username) return { username: null, password: null, temporary: false }
  const legacy = store.get('password')
  const password = await readSecret(KEYTAR_SERVICE, username, legacy)
  if (legacy && password && !isTemporary(KEYTAR_SERVICE, username)) store.delete('password')
  return { username, password, temporary: isTemporary(KEYTAR_SERVICE, username) }
}

export async function setHrsCredentials(username: string, password: string): Promise<void> {
  const trimmedUser = username.trim()
  await writeSecret(KEYTAR_SERVICE, trimmedUser, password)
  store.delete('password')
  store.set('username', trimmedUser)
}

/** false: the system keychain did not delete the password. The app does not use it any more. */
export async function clearHrsCredentials(): Promise<boolean> {
  const username = store.get('username')
  const deleted = !username || await writeSecret(KEYTAR_SERVICE, username, null)
  store.delete('username')
  store.delete('password')
  return deleted
}
