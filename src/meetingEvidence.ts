import dayjs from 'dayjs'

// Local meeting evidence for Personal Insights. After an explicit, successful "log meetings"
// save the app remembers salted SHA-256 fingerprints of the saved slots. Nothing readable is
// stored (no subject, date, task or account), nothing is sent upstream, the history is finite
// and scoped to its owner, and every failure is silent so a save can never be affected by it.

export type MeetingSlot = {
  date: string
  taskId: string | number
  from?: string | null
  to?: string | null
  minutes: number
  comment?: string | null
}
export type CalendarEvent = { subject?: string | null; startTime: string; endTime: string }
export type EvidenceStore = Pick<Storage, 'getItem' | 'setItem'>

// Two fingerprints per saved meeting, so roughly the last 2000 saved meetings per owner.
export const MEETING_EVIDENCE_LIMIT = 4000

type Identity = { date: string; task: string; minutes: number; comment: string; from: string; to: string }

const tidy = (value?: string | null) => (value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim()

function clock(value?: string | null) {
  const match = /^(\d{1,2}):([0-5]\d)(?::\d{2})?$/.exec((value ?? '').trim())
  return match && Number(match[1]) < 24 ? `${match[1].padStart(2, '0')}:${match[2]}` : ''
}

function identify(slot: MeetingSlot | null | undefined): Identity | null {
  if (!slot || !/^\d{4}-\d{2}-\d{2}$/.test(String(slot.date))) return null
  const task = String(slot.taskId ?? '').trim()
  const minutes = Math.round(Number(slot.minutes))
  if (!task || !(minutes > 0)) return null
  const from = clock(slot.from)
  const to = clock(slot.to)
  const timed = Boolean(from && to)
  return { date: slot.date, task, minutes, comment: tidy(slot.comment), from: timed ? from : '', to: timed ? to : '' }
}

async function digest(parts: unknown[]) {
  const bytes = new TextEncoder().encode(JSON.stringify(['hrs-meeting-evidence', 1, ...parts]))
  const hash = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash.slice(0, 16), byte => byte.toString(16).padStart(2, '0')).join('')
}

// The exact slot (HRS rows that carry their times) and the same row without times (hourly rows).
const slotPrint = (owner: string, id: Identity) =>
  digest(['slot', owner, id.date, id.task, id.minutes, id.comment, id.from, id.to])
const dayPrint = (owner: string, id: Identity) =>
  digest(['day', owner, id.date, id.task, id.minutes, id.comment])
const storageKey = async (owner: string) => `hrs-meeting-evidence:${await digest(['owner', owner])}`

function read(store: EvidenceStore, key: string): string[] {
  try {
    const value: unknown = JSON.parse(store.getItem(key) ?? '[]')
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && /^[0-9a-f]{32}$/.test(item))
      : []
  } catch {
    return []
  }
}

function tally(keys: Array<string | null>) {
  const counts = new Map<string, number>()
  for (const key of keys) if (key) counts.set(key, (counts.get(key) ?? 0) + 1)
  return counts
}

/** Remembers explicitly saved meeting slots. Never rejects and never blocks the caller's save. */
export async function rememberMeetings(owner: string, slots: MeetingSlot[], store?: EvidenceStore): Promise<void> {
  try {
    if (!owner) return
    const prints: string[] = []
    for (const slot of slots ?? []) {
      const id = identify(slot)
      // Only a real timed slot is an explicit meeting save.
      if (!id || !id.from) continue
      prints.push(await slotPrint(owner, id), await dayPrint(owner, id))
    }
    if (!prints.length) return
    const target = store ?? globalThis.localStorage
    const key = await storageKey(owner)
    // Read and write in one synchronous step so concurrent saves cannot lose each other.
    const next = Array.from(new Set([...read(target, key), ...prints])).slice(-MEETING_EVIDENCE_LIMIT)
    target.setItem(key, JSON.stringify(next))
  } catch {
    // Evidence is optional: a failure must never surface in, or slow down, a save.
  }
}

/**
 * Tells, per current HRS row, whether it is a meeting. A row is linked when its exact current
 * metadata matches a remembered save, or (older rows only) when exactly one row matches a cached
 * personal calendar event by date, from, to, duration and subject. Each event is credited at
 * most once and ambiguous rows are never credited. `events: null` means no calendar cache.
 */
export async function meetingFlags(
  owner: string,
  rows: MeetingSlot[],
  events: CalendarEvent[] | null,
  store?: EvidenceStore
): Promise<boolean[]> {
  const ids = rows.map(identify)
  const flags = rows.map(() => false)
  const rowKeys = ids.map(id =>
    id ? JSON.stringify([id.date, id.task, id.minutes, id.comment, id.from, id.to]) : null
  )
  const rowCounts = tally(rowKeys)
  try {
    const known = owner
      ? new Set(read(store ?? globalThis.localStorage, await storageKey(owner)))
      : new Set<string>()
    for (let index = 0; known.size > 0 && index < ids.length; index += 1) {
      const id = ids[index]
      const key = rowKeys[index]
      if (!id || !key || rowCounts.get(key) !== 1) continue
      flags[index] = known.has(await (id.from ? slotPrint(owner, id) : dayPrint(owner, id)))
    }
  } catch {
    // No usable fingerprint store: explicit links stay unknown and nothing is guessed.
  }
  if (!events) return flags

  const happened = new Set<string>()
  for (const event of events) {
    const subject = tidy(event?.subject)
    const start = dayjs(String(event?.startTime ?? '').replace(' ', 'T'))
    const end = dayjs(String(event?.endTime ?? '').replace(' ', 'T'))
    if (!subject || !start.isValid() || !end.isValid() || !start.isSame(end, 'day')) continue
    const minutes = end.hour() * 60 + end.minute() - (start.hour() * 60 + start.minute())
    if (minutes <= 0) continue
    happened.add(
      JSON.stringify([start.format('YYYY-MM-DD'), start.format('HH:mm'), end.format('HH:mm'), minutes, subject])
    )
  }
  const eventKeys = ids.map(id =>
    id && id.from && id.comment ? JSON.stringify([id.date, id.from, id.to, id.minutes, id.comment]) : null
  )
  const eventCounts = tally(eventKeys)
  eventKeys.forEach((key, index) => {
    if (key && !flags[index] && happened.has(key) && eventCounts.get(key) === 1) flags[index] = true
  })
  return flags
}
