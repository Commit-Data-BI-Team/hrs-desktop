import { safeStorage } from 'electron'
import { settingsStore } from './settingsFile'

// Secondary OS-protected vault for platforms where keytar is unavailable.
// Never accept Electron's Linux plaintext backend, embedded keys, or raw
// strings as a substitute for a successfully decrypted credential.
const encrypted = settingsStore<Record<string, string>>('os-protected-credentials', 'saved passwords')

function available() {
  return safeStorage?.isEncryptionAvailable() &&
    (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
}

export function setSecureCredential(key: string, value: string) {
  if (!available()) return false
  try {
    const ciphertext = safeStorage.encryptString(value)
    if (safeStorage.decryptString(ciphertext) !== value) return false
    encrypted.set(key, ciphertext.toString('base64'))
    return true
  } catch {
    return false
  }
}

export function getSecureCredential(key: string): string | null {
  if (!available()) return null
  const value = encrypted.get(key)
  if (typeof value !== 'string') return null
  try {
    return safeStorage.decryptString(Buffer.from(value, 'base64'))
  } catch {
    return null
  }
}

export const hasSecureCredential = (key: string) => encrypted.has(key)

export function deleteSecureCredential(key: string) {
  if (encrypted.has(key)) encrypted.delete(key)
}

// Everything above stops the whole app while macOS asks the person for the Keychain, as it does after an update, and Electron 46 no longer
// has these calls: https://www.electronjs.org/docs/latest/breaking-changes. The two below wait beside everything else.

/** Without a keyring Linux would take a password that is no secret. */
const unprotected = () =>
  process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text'

/** A text that only this user of this computer can read again. null: the system does not protect it. */
export async function seal(value: string): Promise<string | null> {
  try {
    if (unprotected()) return null
    const ciphertext = await safeStorage.encryptStringAsync(value)
    const { result } = await safeStorage.decryptStringAsync(ciphertext)
    return result === value ? ciphertext.toString('base64') : null
  } catch {
    return null
  }
}

/** null: the system does not give the key, or it is not from this computer. */
export async function unseal(sealed: string): Promise<string | null> {
  try {
    if (unprotected()) return null
    return (await safeStorage.decryptStringAsync(Buffer.from(sealed, 'base64'))).result
  } catch {
    return null
  }
}
