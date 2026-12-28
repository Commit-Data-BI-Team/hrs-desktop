import { expect, test } from '@playwright/test'
import { createLoads } from '../../src/loads'

/** A server that answers only when the test says so. */
function server(options: Parameters<typeof createLoads<string>>[1] = {}) {
  const waiting = new Map<string, { resolve: (value: string) => void; reject: (error: Error) => void }>()
  const asked: string[] = []
  let peak = 0
  let time = 1_000_000
  const loads = createLoads<string>(
    key => {
      asked.push(key)
      return new Promise<string>((resolve, reject) => {
        waiting.set(key, { resolve, reject })
        peak = Math.max(peak, waiting.size)
      })
    },
    { now: () => time, ...options }
  )
  const settle = async (key: string, act: 'resolve' | 'reject', value: string) => {
    const request = waiting.get(key)
    if (!request) throw Error(`${key} was not asked for`)
    waiting.delete(key)
    if (act === 'resolve') request.resolve(value)
    else request.reject(new Error(value))
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  return {
    loads, asked, waiting, peak: () => peak, pass: (ms: number) => { time += ms },
    answer: (key: string, value = `${key}!`) => settle(key, 'resolve', value),
    fail: (key: string, message = 'employee hours 503') => settle(key, 'reject', message)
  }
}

test('at most three requests run at once, in the given order, and each value appears as it arrives', async () => {
  const { loads, asked, answer, peak } = server()
  loads.owner('me')
  loads.want(['a', 'b', 'c', 'd', 'e'])
  expect(asked).toEqual(['a', 'b', 'c'])
  await answer('b')
  expect(loads.get('b')).toEqual(expect.objectContaining({ value: 'b!', loading: false, error: '' }))
  expect(loads.get('a')).toEqual(expect.objectContaining({ value: undefined, loading: true }))
  expect(asked).toEqual(['a', 'b', 'c', 'd'])
  for (const key of ['a', 'c', 'd', 'e']) await answer(key)
  expect(peak()).toBe(3)
})

test('opening the screen again asks for nothing that is still fresh, and refreshes what is old without hiding it', async () => {
  const { loads, asked, answer, pass } = server({ maxAgeMs: 1000 })
  loads.owner('me')
  loads.want(['a'])
  loads.want(['a']) // twice in a row
  await answer('a')
  loads.want(['a'])
  expect(asked).toEqual(['a'])
  pass(1000)
  loads.want(['a'])
  expect(asked).toEqual(['a', 'a'])
  expect(loads.get('a')).toMatchObject({ value: 'a!', loading: true })
  await answer('a', 'newer')
  expect(loads.get('a')).toMatchObject({ value: 'newer', loading: false })
  loads.expire(key => key === 'other')
  loads.want(['a'])
  expect(asked).toHaveLength(2)
  loads.expire()
  loads.want(['a'])
  expect(asked).toHaveLength(3)
})

test('a value that was read while a report was being saved is shown, but asked for again', async () => {
  const { loads, asked, answer } = server()
  loads.owner('me')
  loads.want(['a', 'b'])
  loads.expire(key => key === 'a') // the report is saved while both are on their way
  await answer('a', 'before the change')
  await answer('b')
  expect(loads.get('a')).toMatchObject({ value: 'before the change', loading: false })
  loads.want(['a', 'b'])
  expect(asked).toEqual(['a', 'b', 'a'])
  await answer('a', 'after it')
  loads.want(['a', 'b'])
  expect(asked).toHaveLength(3)
})

test('a failure keeps the last value, tells the reason and is repeated only by hand for a while', async () => {
  const { loads, asked, answer, fail, pass } = server({ maxAgeMs: 1000, retryAfterMs: 500 })
  loads.owner('me')
  loads.want(['a', 'b'])
  await answer('a')
  await fail('b', "Error invoking remote method 'x': Error: employee hours 503")
  expect(loads.get('b')).toMatchObject({ value: undefined, error: 'employee hours 503', loading: false })
  loads.want(['a', 'b'])
  expect(asked).toEqual(['a', 'b'])
  loads.retry('b')
  loads.retry('b') // a double click
  expect(asked).toEqual(['a', 'b', 'b'])
  await answer('b')
  expect(loads.get('b')).toMatchObject({ value: 'b!', error: '' })
  pass(1000)
  loads.want(['a'])
  await fail('a')
  expect(loads.get('a')).toMatchObject({ value: 'a!', error: 'employee hours 503' })
  pass(500)
  loads.want(['a'])
  expect(asked.filter(key => key === 'a')).toHaveLength(3)
})

test('another month drops what is still waiting, and another person forgets everything', async () => {
  const { loads, asked, answer } = server({ workers: 1 })
  loads.owner('me')
  loads.want(['nov-a', 'nov-b', 'nov-c'])
  loads.want(['dec-a'])
  await answer('nov-a')
  await answer('dec-a')
  expect(asked).toEqual(['nov-a', 'dec-a'])
  expect(loads.get('nov-a').value).toBe('nov-a!') // already on its way, so it is kept

  loads.want(['jan-a', 'jan-b'])
  loads.owner('somebody else')
  expect(loads.get('dec-a').value).toBeUndefined()
  loads.want(['jan-a'])
  await answer('jan-a', 'private') // the reply for the first person
  expect(loads.get('jan-a').value).toBeUndefined()
  await answer('jan-a', 'mine')
  expect(loads.get('jan-a').value).toBe('mine')

  loads.owner(null)
  expect(loads.get('jan-a').value).toBeUndefined()
  loads.want(['jan-a'])
  loads.retry('jan-a')
  expect(asked.filter(key => key === 'jan-a')).toHaveLength(2)
})

test('a request that never answers ends, and a sign-in problem is not repeated for everybody', async () => {
  const slow = server({ workers: 1, timeoutMs: 20 })
  slow.loads.owner('me')
  slow.loads.want(['a', 'b'])
  await expect.poll(() => slow.loads.get('a').error).toBe('It took too long to answer.')
  expect(slow.asked).toEqual(['a', 'b'])
  await slow.answer('a', 'too late')
  expect(slow.loads.get('a').value).toBeUndefined()

  const signedOut = server({ workers: 2, fatal: message => message.includes('AUTH_REQUIRED') })
  signedOut.loads.owner('me')
  signedOut.loads.want(['a', 'b', 'c', 'd'])
  await signedOut.fail('a', 'AUTH_REQUIRED')
  expect(signedOut.asked).toEqual(['a', 'b'])
  expect(signedOut.loads.get('d').error).toBe('AUTH_REQUIRED')
})

test('somebody who waits for a value gets the kept one, the one on its way or a new one, and never an old or a failed one', async () => {
  const { loads, asked, answer, fail, pass, peak } = server({ workers: 1, maxAgeMs: 1000 })
  await expect(loads.ask('a')).rejects.toThrow('Nobody is signed in.')
  loads.owner('me')
  loads.want(['a', 'b', 'c'])
  const onItsWay = loads.ask('a'), beside = loads.ask('c')
  expect(asked).toEqual(['a', 'c']) // not behind the queue, and 'c' is not asked for twice
  await answer('c')
  expect(await beside).toBe('c!')
  await answer('a')
  expect(await onItsWay).toBe('a!')
  await answer('b')
  expect(asked).toEqual(['a', 'c', 'b'])
  expect(peak()).toBe(2)

  expect(await loads.ask('a')).toBe('a!')
  expect(asked).toHaveLength(3)
  pass(1000)
  const fresh = loads.ask('a')
  loads.want([]) // another screen is opened: the one who waits still gets it
  await answer('a', 'newer')
  expect(await fresh).toBe('newer')

  const lost = loads.ask('d').catch(error => error.message)
  await fail('d')
  expect(await lost).toBe('employee hours 503')
  const again = loads.ask('d') // at once, not after the pause of a screen
  await answer('d')
  expect(await again).toBe('d!')

  const mine = loads.ask('e').catch(error => error.message)
  loads.owner('somebody else')
  expect(await mine).toBe('Nobody is signed in.')
})
