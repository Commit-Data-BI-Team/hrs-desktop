// Values that are loaded one by one, a few at a time, and kept: a screen that is opened again asks only for what is
// missing or old, and what is on screen stays there while it is refreshed. No React and no window, so it can be tested.

export type Loaded<T> = {
  /** The last value that arrived. It stays while a newer one is loading and when that fails. */
  value: T | undefined
  loading: boolean
  error: string
}
export type Loads<T> = {
  get: (key: string) => Loaded<T>
  /** Loads these keys in this order as far as they are missing or old. Waiting keys that are not in the list are dropped. */
  want: (keys: string[]) => void
  /** Loads one key now, whatever its age. */
  retry: (key: string) => void
  /** The value for somebody who waits for it: the kept one while it is fresh, otherwise a new one, beside the queue. */
  ask: (key: string) => Promise<T>
  /** Marks values as old, so the next want() loads them again. */
  expire: (match?: (key: string) => boolean) => void
  /** Whose values these are. Another owner, or null, forgets everything, including replies still on their way. */
  owner: (next: string | null) => void
  subscribe: (listener: () => void) => () => void
  version: () => number
}
type Item<T> = Loaded<T> & { at: number; ticket: number; /** Expired while it was loading: the reply may be from before the change. */ old?: boolean }

const NOTHING: Loaded<never> = { value: undefined, loading: false, error: '' }
export const messageOf = (error: unknown) =>
  (error instanceof Error ? error.message : String(error ?? ''))
    .replace(/^Error invoking remote method '[^']*':\s*/i, '')
    .replace(/^(?:[A-Za-z]*Error:\s*)+/, '')
    .trim() || 'Unknown error'

export function createLoads<T>(
  load: (key: string) => Promise<T>,
  options: {
    workers?: number
    timeoutMs?: number
    maxAgeMs?: number
    /** A failed key is not asked for again before this, except by retry(). */
    retryAfterMs?: number
    /** True when the rest would fail in the same way: the waiting keys get this error without a request. */
    fatal?: (message: string) => boolean
    now?: () => number
  } = {}
): Loads<T> {
  const { workers = 3, timeoutMs = 45_000, maxAgeMs = 5 * 60_000, retryAfterMs = 30_000, fatal, now = Date.now } = options
  const items = new Map<string, Item<T>>()
  const listeners = new Set<() => void>()
  let queue: string[] = []
  let running = 0
  let tickets = 0
  let revision = 0
  let current: string | null = null

  const changed = () => {
    revision += 1
    for (const listener of [...listeners]) listener()
  }
  const patch = (key: string, change: Partial<Item<T>>) =>
    items.set(key, { ...(items.get(key) ?? { ...NOTHING, at: 0, ticket: 0 }), ...change })
  const due = (key: string) => {
    const item = items.get(key)
    if (!item) return true
    if (item.loading) return false
    return now() - item.at >= (item.error ? retryAfterMs : maxAgeMs)
  }

  async function start(key: string) {
    const ticket = ++tickets
    let timer: ReturnType<typeof setTimeout> | undefined
    running += 1
    patch(key, { loading: true, ticket, old: false })
    try {
      const late = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('It took too long to answer.')), timeoutMs)
      })
      const value = await Promise.race([load(key), late])
      const item = items.get(key)
      if (item?.ticket === ticket) patch(key, { value, error: '', loading: false, at: item.old ? -Infinity : now() })
    } catch (caught) {
      // A reply for somebody who has signed out meanwhile, or a newer request for the same key, has nobody to tell.
      if (items.get(key)?.ticket === ticket) {
        const error = messageOf(caught)
        patch(key, { error, loading: false, at: now() })
        if (fatal?.(error)) for (const waiting of queue.splice(0)) patch(waiting, { error, loading: false, at: now() })
      }
    } finally {
      clearTimeout(timer)
      running -= 1
      pump()
      changed()
    }
  }

  function pump() {
    while (running < workers && queue.length) void start(queue.shift() as string)
  }

  return {
    get: key => items.get(key) ?? NOTHING,
    want: keys => {
      if (current === null) return
      queue = [...new Set(keys)].filter(due)
      if (!queue.length) return
      pump()
      changed()
    },
    retry: key => {
      if (current === null || items.get(key)?.loading) return
      queue = [key, ...queue.filter(waiting => waiting !== key)]
      pump()
      changed()
    },
    ask: key =>
      new Promise((resolve, reject) => {
        const owner = current, kept = items.get(key)
        const settle = () => {
          const item = items.get(key)
          if (owner !== null && current === owner && item?.loading) return
          listeners.delete(settle)
          if (owner === null || current !== owner || !item) reject(new Error('Nobody is signed in.'))
          else if (item.error) reject(new Error(item.error))
          else resolve(item.value as T)
        }
        listeners.add(settle)
        if (owner === null || kept?.loading || (kept && !kept.error && !due(key))) return settle()
        queue = queue.filter(waiting => waiting !== key)
        void start(key)
        changed()
      }),
    expire: match => {
      for (const [key, item] of items) if (!match || match(key)) items.set(key, { ...item, at: -Infinity, old: item.loading })
    },
    owner: next => {
      if (next === current) return
      current = next
      queue = []
      if (!items.size) return
      items.clear()
      changed()
    },
    subscribe: listener => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    version: () => revision
  }
}
