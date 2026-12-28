import { useEffect, useRef } from 'react'

// The team data gave no answer. The sign-in is still there, so nobody has to do anything: the app asks again.

const MINUTE = 60_000
/** Minutes until the next question. The pauses grow, so a server in trouble is not kept in trouble. */
const PAUSES = [1, 2, 4, 8, 15]
export const pauseAfter = (questions: number) => PAUSES[Math.min(questions, PAUSES.length - 1)] * MINUTE

/** Asks again when the window opens or the network is back, not more than once a minute, and in between after the pauses.
    The pauses go on growing when the trouble comes back right after a good answer.
    `away.trying`: the last attempt is still running. Then only its result is asked for, without a new one. */
export function useAskAgain(away: { trying: boolean } | null, ask: (anew: boolean) => unknown) {
  const latest = useRef(ask)
  const asked = useRef({ at: 0, times: 0 })
  latest.current = ask
  useEffect(() => {
    if (!away) return
    const last = asked.current
    if (Date.now() - last.at > 2 * MINUTE) last.times = 0
    last.at = Date.now()
    const again = () => {
      last.at = Date.now()
      if (!away.trying) last.times += 1
      void latest.current(!away.trying)
    }
    let timer = window.setTimeout(again, away.trying ? 5_000 : pauseAfter(last.times))
    // At once, or when the minute is over: a Mac that wakes up opens the window before its network is back.
    const opened = () => {
      if (away.trying) return
      window.clearTimeout(timer)
      timer = window.setTimeout(again, last.at + MINUTE - Date.now())
    }
    window.addEventListener('focus', opened)
    window.addEventListener('online', opened)
    document.addEventListener('visibilitychange', opened)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', opened)
      window.removeEventListener('online', opened)
      document.removeEventListener('visibilitychange', opened)
    }
  }, [away])
}
