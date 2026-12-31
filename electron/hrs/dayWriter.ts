import { DAY_OTHER, afterSave, assertComments, assertDurationChanges, assertValidDay, durationOnly, longComment, sameDay, sameTimedDay, type DayRow } from '../../src/dayIntegrity'
import { validateExactObject } from '../utils/validation'

type DayIO = {
  currentSession: () => Promise<string>
  read: (session: string, readBack?: boolean) => Promise<DayRow[]>
  post: () => Promise<void>
  invalidate: () => void
}

/** page: HRS answered with a page. That can also follow a save, so the day is read before anybody is told that nothing was saved. */
export class RejectedWrite extends Error { constructor(message: string, readonly page = false) { super(message) } }
/** HRS gave no clear answer. ended: nothing of this try can still be running, so the same day can be sent once more. */
export class NoAnswer extends Error { constructor(message: string, readonly ended = false) { super(message) } }
// HRS refuses the whole day without a reason. The one thing that is known names the report to look at.
function refused(error: RejectedWrite, rows: DayRow[]) {
  const long = rows.find(longComment)
  if (!long || !error.message.startsWith('HRS rejected')) return error
  return new RejectedWrite(error.message + ' The comment of the report ' + (durationOnly(long) ? 'of ' + long.hours_HHMM + ' hours' : long.from + '–' + long.to) +
    ' has more than 2,000 characters. If that is the reason, shorten it first.')
}

// The waits between two looks at the day. HRS can show it as it was for a moment after it took the save, and a slow save can
// end after its answer was given up.
const TAKEN = [0, 500, 1000, 2000, 3000, 5000], UNCLEAR = [0, 1000, 2000, 4000, 8000], ENDED = [0, 1000]
const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms))
const pending = () => new Error('HRS_PENDING_VERIFICATION: Check this day in HRS before trying again.')

// One queue per date across all windows. A failed operation never prevents the next
// queued operation from checking its own snapshot.
const writes = new Map<string, Promise<boolean>>()
/** Until nothing of this day is being saved any more. Whoever reads the day then sees what became of it, also from another window. */
export const written = async (date: string) => { await writes.get(date)?.catch(() => {}) }
export async function writeDay(date: string, after: DayRow[], guard: unknown, io: DayIO) {
  const { before, session, overlap } = validateExactObject<{before: DayRow[]; session: string; overlap?: unknown}>(
    guard, ['before', 'session', 'overlap'], 'HRS snapshot'
  )
  if (!Array.isArray(before) || before.length > 200 || typeof session !== 'string' || !session) {
    throw new Error('This day is not loaded yet. Open it again, then save.')
  }
  assertValidDay(before, before)
  assertValidDay(after, before, overlap === true)
  assertComments(after, before)
  const checkSession = async () => {
    if (session !== await io.currentSession()) throw new Error('The HRS sign-in changed. Open the day again.')
  }
  const prior = writes.get(date)
  const operation = (async () => {
    if (prior) await prior.catch(() => {})
    await checkSession()
    const actual = await io.read(session)
    if (!sameDay(before, actual)) {
      throw new Error('HRS_DAY_CHANGED: This day changed in HRS in the meantime. Open it again and check it before saving.')
    }
    await checkSession()
    if (sameTimedDay(after, actual)) return true
    assertDurationChanges(actual, after)

    /** Nothing when HRS said yes, otherwise why its answer says nothing. A clear no ends the save. */
    const send = async (): Promise<unknown> => {
      try { await io.post() } catch (error) {
        if (error instanceof RejectedWrite && !error.page) throw refused(error, after)
        return error
      }
    }
    /** What HRS holds after the save: as soon as it is the day that was sent, or when the last look is over. */
    const look = async (waits: number[]) => {
      let seen: ReturnType<typeof afterSave> | 'not read' | 'signed out' = 'not read'
      for (const ms of waits) {
        if (ms) await wait(ms)
        // Behind another sign-in nobody can say any more what became of this save.
        await checkSession().catch(() => { throw pending() })
        let now: DayRow[]
        try { now = await io.read(session, true) } catch (error) {
          // HRS does not take the key of this save for reading either.
          if (String(error).includes('AUTH_REQUIRED')) return 'signed out'
          continue
        }
        await checkSession().catch(() => { throw pending() })
        seen = afterSave(actual, after, now)
        if (seen === 'saved') break
      }
      return seen
    }
    const patience = (lost: unknown) => !lost ? TAKEN : lost instanceof RejectedWrite ? [0] : lost instanceof NoAnswer && lost.ended ? ENDED : UNCLEAR

    try {
      let lost = await send(), seen = await look(patience(lost))
      // HRS replaces the whole day, so the same day once more leaves nothing twice. It is sent only after the first try has ended and the day is as it was.
      if (seen === 'as before' && lost instanceof NoAnswer && lost.ended) {
        lost = await send()
        seen = await look(patience(lost))
      }
      if (seen === 'saved') return true
      if (lost instanceof RejectedWrite && (seen === 'as before' || seen === 'signed out')) throw lost
      // HRS said yes, and the day only cannot be read right now.
      if (!lost && (seen === 'not read' || seen === 'signed out')) return true
      if (seen === 'as before') throw new Error(`HRS_NOT_SAVED: ${!lost ? 'HRS did not carry it out.' : lost instanceof NoAnswer ? lost.message : 'HRS did not answer.'} The day is as it was. Try again.`)
      if (seen === 'other') throw new Error(DAY_OTHER)
      throw pending()
    } finally {
      io.invalidate()
    }
  })()
  writes.set(date, operation)
  try {
    return await operation
  } finally {
    if (writes.get(date) === operation) writes.delete(date)
  }
}
