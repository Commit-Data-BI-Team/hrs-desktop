import { app } from 'electron'
import { deleteSecureCredential, getSecureCredential, setSecureCredential } from './secureStorage'
import { settingsStore } from './settingsFile'
import { createHash } from 'node:crypto'

// Retain the existing OS keychain item names. Never fall back to writing
// plaintext. A failed overwrite/delete must not resurrect an older key after
// restart, so remember revoked entries by a non-secret identifier only.
const revoked = settingsStore<Record<string, boolean>>('credential-revocations', 'saved passwords')
const temporary = new Map<string, string>()
export const offline = !app.isPackaged && [process.env.HRS_E2E, process.env.HRS_SPRINT_E2E, process.env.JIRA_E2E].includes('1')
const id = (service: string, user: string) =>
  createHash('sha256').update(JSON.stringify([service, user])).digest('hex')

async function keychain() {
  // keytar exports a CommonJS object; native import() may expose it only as default.
  const module = await import('keytar')
  return module.default ?? module
}

export function isTemporary(service: string, user: string) {
  return temporary.has(id(service, user))
}

/** Whether that is settled: the value is kept beyond this run, or the old one was deleted wherever it was. */
export async function writeSecret(service: string, user: string, value: string | null): Promise<boolean> {
  const key = id(service, user)
  if (!offline) {
    try {
      const keytar = await keychain()
      if (value) await keytar.setPassword(service, user, value)
      else await keytar.deletePassword(service, user)
      deleteSecureCredential(key)
      temporary.delete(key)
      if (revoked.has(key)) revoked.delete(key)
      return true
    } catch {
      revoked.set(key, true)
      if (value && setSecureCredential(key, value)) {
        temporary.delete(key)
        return true
      }
      deleteSecureCredential(key)
    }
  }
  if (value) temporary.set(key, value)
  else temporary.delete(key)
  return offline
}

export async function readSecret(service: string, user: string, legacy?: string | null) {
  const key = id(service, user)
  if (temporary.has(key)) return temporary.get(key)!
  if (offline) return null
  // A legacy fallback can be newer than a keychain item if overwriting
  // that item previously failed. Prefer the user's latest explicit value.
  if (legacy) {
    await writeSecret(service, user, legacy)
    return legacy
  }
  if (revoked.has(key)) return getSecureCredential(key)
  try {
    const keytar = await keychain()
    return await keytar.getPassword(service, user)
  } catch {
    return null
  }
}
