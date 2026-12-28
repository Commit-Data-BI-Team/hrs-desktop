import Store from 'electron-store'

// Only the current in-memory session may reuse an admin key. Obsolete keys
// and cookies were persisted by older versions without an account binding.
// Nobody reads anything else from these two files, so a damaged one is no loss.
let active: { session: string; token: string } | undefined

export function discardLegacyHrsTokens() {
  for (const [name, fields] of [['hrs-config', ['customAuth']], ['hrs-auth', ['customAuth', 'cookies']]] as const) try {
    const file = new Store({ name, clearInvalidConfig: true })
    for (const field of fields) if (file.has(field)) file.delete(field)
  } catch {
    // Windows changes no file that another program holds. The app starts without that, and the next start tries again.
  }
}

export function getCustomAuth(session?: string): string | null {
  return active && active.session === session ? active.token : null
}

export function setCustomAuth(token: string, session: string): void {
  active = { session, token: token.trim() }
}

export function clearCustomAuth(): void {
  active = undefined
}
