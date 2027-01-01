import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Route } from './smartLog'
import { FILLER, STATUS as WORK_WORDS, workWord } from './smartNames'

export type AliasBook = {
  items: { alias: string; customer: string }[]
  ready: boolean
  remember: (alias: string, customer: string) => string
  forget: (alias: string) => string
}

type Items = AliasBook['items']

const PREFIX = 'hrs.smart.customerAliases.v1:'
const BROUGHT = 'hrs.smart.customerAliases.brought:'
const MAX_ITEMS = 200
const MAX_ALIAS = 40
const MAX_WORDS = 5
const MAX_CUSTOMER = 200
const EMPTY: Items = []
const STORAGE_ERROR = 'Nicknames could not be saved on this device.'

// Filler, time and bookkeeping words that are never a customer nickname on their own.
const GENERIC = new Set(FILLER.split(' '))

const EDGE = '(?<![\\p{L}\\p{N}])'
const END = '(?![\\p{L}\\p{N}])'
// Emails, links, Jira keys, durations and clock/date numbers.
const NOISE = new RegExp(
  [
    '\\S+@\\S+',
    '(?:https?:\\/\\/|www\\.)\\S+',
    `${EDGE}[a-z][a-z0-9]+-\\d+${END}`,
    `${EDGE}(?:\\d+(?:[.,]\\d+)?\\s*(?:hours?|hrs?|h|minutes?|mins?|m|שעות|שעה|דקות|דקה|דק)\\s*)+${END}`,
    `${EDGE}\\d+(?:[:./-]\\d+)+${END}`,
  ].join('|'),
  'giu',
)
const LEADING = /^[\s\-–—*•·>#\/,;:.]+/
const MARKER = /^(?:notes?|comment|הערה|הערות)\s*[:\-–]\s*/iu
const SEPARATOR = /[,;:|()[\]{}!?\n\r\t]|\s[-–—]+\s|\/\/|\.(?:\s|$)/

export function aliasKey(value: string): string {
  return (String(value ?? '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(' ')
}

function tidy(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value
    .normalize('NFC')
    .replace(/[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function aliasProblem(alias: string): string {
  const tokens = aliasKey(alias).split(' ').filter(Boolean)
  if (tokens.join('').length < 2) return 'Enter a nickname of at least 2 characters.'
  if (alias.length > MAX_ALIAS || tokens.length > MAX_WORDS) {
    return `Keep the nickname short (up to ${MAX_WORDS} words, ${MAX_ALIAS} characters).`
  }
  if (/@|:\/\/|www\./i.test(alias) || (alias.match(/\d/g) ?? []).length > 4) {
    return 'Nicknames cannot contain emails, links or long numbers.'
  }
  if (tokens.every(token => GENERIC.has(token) || !/\p{L}/u.test(token))) {
    return 'That nickname is too generic. Use a name for the customer.'
  }
  return ''
}

// Free text is never a customer name: a labelled note ("comment: ..."), an email or a link.
const NOTE_LABEL = /(?<![\p{L}\p{N}])(?:comments?|notes?|remarks?|desc(?:ription)?|הערה|הערות|תיאור|פירוט)\s*[:=]/iu
const LINKISH = /\S@\S|https?:\/\/|www\./i
// Whole-day wording is a time span, not part of a name.
const DAY_SPAN = new RegExp(
  `${EDGE}(?:כל\\s+היום|יום\\s+(?:מלא|שלם)|חצי\\s+יום|(?:all|full|whole|half)[\\s-]+day)${END}`,
  'giu',
)
// Everyday status and work words: a phrase containing one is a note, not a nickname.
const STATUS = new Set(WORK_WORDS.split(' '))

export function aliasProposal(source: string): string {
  const raw = String(source ?? '').normalize('NFC')
  if (LINKISH.test(raw)) return ''
  // Only what comes before an explicit note label can name a customer.
  const label = raw.search(NOTE_LABEL)
  const text = (label < 0 ? raw : raw.slice(0, label))
    .replace(NOISE, ' ')
    .replace(DAY_SPAN, ' ')
    .replace(LEADING, '')
    .replace(MARKER, '')
  const cut = text.search(SEPARATOR)
  const words = (cut < 0 ? text : text.slice(0, cut))
    .split(/\s+/)
    .map(word => (word === '&' ? word : word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')))
    .filter(word => word === '&' || /\p{L}/u.test(word))
  const filler = (word: string) => word === '&' || GENERIC.has(aliasKey(word))
  while (words.length && filler(words[0])) words.shift()
  while (words.length && filler(words[words.length - 1])) words.pop()
  // The whole short phrase is the nickname or nothing is: a name is never chopped out of a longer work note.
  const joined = words.length === 3 && /^(?:and|&)$/i.test(words[1])
  if (!words.length || (words.length > (cut < 0 && label < 0 ? 2 : 4) && !joined)) return ''
  if (words.some(word => STATUS.has(word.toLowerCase()) || STATUS.has(aliasKey(word)))) return ''
  if (words.every(workWord)) return ''
  const candidate = tidy(words.join(' '))
  if (aliasProblem(candidate)) return ''
  return ` ${aliasKey(String(source ?? ''))} `.includes(` ${aliasKey(candidate)} `) ? candidate : ''
}

function sanitize(raw: unknown): Items {
  const box = raw as { v?: unknown; items?: unknown } | null
  const list: unknown[] = box && typeof box === 'object' && box.v === 1 && Array.isArray(box.items) ? box.items : []
  const out: Items = []
  const seen = new Set<string>()
  for (const entry of list) {
    if (out.length >= MAX_ITEMS) break
    const item = entry as { alias?: unknown; customer?: unknown } | null
    const alias = tidy(item?.alias)
    const customer = typeof item?.customer === 'string' ? item.customer : ''
    const key = aliasKey(alias)
    if (aliasProblem(alias) || !customer.trim() || customer.length > MAX_CUSTOMER || seen.has(key)) continue
    seen.add(key)
    out.push({ alias, customer })
  }
  return out
}

const storageKey = (scope: string) => PREFIX + encodeURIComponent(scope)

// null = storage unavailable; corrupted content degrades to an empty book.
function read(scope: string): Items | null {
  let text: string | null
  try {
    text = window.localStorage.getItem(storageKey(scope))
  } catch {
    return null
  }
  try {
    return sanitize(JSON.parse(text ?? 'null'))
  } catch {
    return []
  }
}

function write(scope: string, items: Items): boolean {
  try {
    window.localStorage.setItem(storageKey(scope), JSON.stringify({ v: 1, items: sanitize({ v: 1, items }) }))
    return true
  } catch {
    return false
  }
}

function builtins(routes: Route[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>()
  for (const route of routes) {
    for (const value of [route.customerName, route.alias, route.projectName, route.name, route.issue]) {
      const key = aliasKey(value ?? '')
      if (!key) continue
      const owners = map.get(key) ?? new Set<string>()
      owners.add(route.customerName)
      map.set(key, owners)
    }
  }
  return map
}

function rival(owners: Set<string> | undefined, customer: string): string | undefined {
  return owners ? Array.from(owners).find(name => name !== customer) : undefined
}

export function aliasedRoutes(routes: Route[], items: AliasBook['items']): Route[] {
  if (!items.length || !routes.length) return routes
  const taken = builtins(routes)
  const byCustomer = new Map<string, string[]>()
  for (const item of items) {
    if (rival(taken.get(aliasKey(item.alias)), item.customer) !== undefined) continue
    byCustomer.set(item.customer, [...(byCustomer.get(item.customer) ?? []), item.alias])
  }
  if (!byCustomer.size) return routes
  return routes.map(route => {
    const learnedAliases = byCustomer.get(route.customerName)
    return learnedAliases ? { ...route, learnedAliases } : route
  })
}

/** The names that customers were given on this computer: a sentence can say them, too. */
export const ownNames = (routes: Route[], nameOf: (customer: string) => string | undefined): AliasBook['items'] =>
  [...new Set(routes.map(route => route.customerName))].flatMap(customer => {
    const alias = nameOf(customer)?.trim()
    return alias && alias !== customer ? [{ alias, customer }] : []
  })

/** Nicknames that another place of the same person has learned. Each comes once: after that it can be changed or forgotten here. */
function bring(scope: string, known: Items): void {
  const items = read(scope), place = BROUGHT + encodeURIComponent(scope)
  if (!items) return
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(place) ?? '[]')
    const came = new Set<unknown>(Array.isArray(kept) ? kept : []), mine = new Set(items.map(item => aliasKey(item.alias)))
    const fresh = sanitize({ v: 1, items: known }).filter(item => !came.has(aliasKey(item.alias)))
    if (!fresh.length || !write(scope, [...items, ...fresh.filter(item => !mine.has(aliasKey(item.alias)))])) return
    window.localStorage.setItem(place, JSON.stringify([...came, ...fresh.map(item => aliasKey(item.alias))]))
  } catch { /* They come with the next start. */ }
}

export function useAliasBook(scope: string, routes: Route[], known?: Items): AliasBook {
  const key = typeof scope === 'string' && scope.trim() ? scope : ''
  const [state, setState] = useState<{ scope: string; items: Items | null }>({ scope: '', items: null })
  const routesRef = useRef(routes)
  routesRef.current = routes

  useEffect(() => {
    if (!key) return
    const sync = () => setState({ scope: key, items: read(key) })
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === storageKey(key)) sync()
    }
    if (known?.length) bring(key, known)
    sync()
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [key, known])

  const remember = useCallback(
    (input: string, customer: string): string => {
      if (!key) return 'Sign in to save nicknames.'
      const items = read(key)
      if (!items) return STORAGE_ERROR
      const alias = tidy(input)
      const problem = aliasProblem(alias)
      if (problem) return problem
      const current = routesRef.current ?? []
      if (!customer || customer.length > MAX_CUSTOMER || !current.some(route => route.customerName === customer)) {
        return 'Choose a customer for this nickname first.'
      }
      const wanted = aliasKey(alias)
      const existing = items.find(item => aliasKey(item.alias) === wanted)
      if (existing && existing.customer !== customer) {
        return `"${existing.alias}" is already a nickname for ${existing.customer}. Forget it before remapping.`
      }
      if (existing) {
        setState({ scope: key, items })
        return ''
      }
      const other = rival(builtins(current).get(wanted), customer)
      if (other !== undefined) {
        return `"${alias}" already matches ${other || 'another customer'}. Choose a different nickname.`
      }
      if (items.length >= MAX_ITEMS) return `Nickname limit reached (${MAX_ITEMS}). Forget one first.`
      const next = [...items, { alias, customer }]
      if (!write(key, next)) return STORAGE_ERROR
      setState({ scope: key, items: next })
      return ''
    },
    [key],
  )

  const forget = useCallback(
    (alias: string): string => {
      if (!key) return 'Sign in to manage nicknames.'
      const items = read(key)
      if (!items) return STORAGE_ERROR
      const wanted = aliasKey(alias)
      const next = items.filter(item => aliasKey(item.alias) !== wanted)
      if (next.length !== items.length && !write(key, next)) return STORAGE_ERROR
      setState({ scope: key, items: next })
      return ''
    },
    [key],
  )

  const live = key && state.scope === key ? state.items : null
  return useMemo(
    () => ({ items: live ?? EMPTY, ready: live !== null, remember, forget }),
    [live, remember, forget],
  )
}
