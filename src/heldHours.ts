/**
 * A save holds its hours on the team server until the team has the report, so that two people do not use the last hours of a
 * cap at once. What this computer holds is noted here for the account that holds it. After a save without an answer, or when
 * the app was closed, nobody else would give the hours back, and for 15 minutes the next try would find the cap full.
 */
type Held = { id: string; date: string; until: number }
const LEASE = 15 * 60_000
const key = (owner: string) => 'hrs-held-hours:v1:' + owner

export function heldHours(store: Storage, owner: string, now = Date.now()): Held[] {
  try {
    const list: unknown = JSON.parse(store.getItem(key(owner)) || '[]')
    return Array.isArray(list) ? list.filter((held): held is Held => typeof held?.id === 'string' && typeof held.date === 'string' && held.until > now) : []
  } catch { return [] }
}
function write(store: Storage, owner: string, list: Held[]) {
  try {
    if (list.length) store.setItem(key(owner), JSON.stringify(list))
    else store.removeItem(key(owner))
  } catch { /* The server lets the hours go by itself. */ }
}
export const noteHeld = (store: Storage, owner: string, id: string, date: string, now = Date.now()) =>
  write(store, owner, [...heldHours(store, owner, now), { id, date, until: now + LEASE }])
export const forgetHeld = (store: Storage, owner: string, id: string) =>
  write(store, owner, heldHours(store, owner).filter(held => held.id !== id))
