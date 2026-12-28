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

export function deleteSecureCredential(key: string) {
  if (encrypted.has(key)) encrypted.delete(key)
}
