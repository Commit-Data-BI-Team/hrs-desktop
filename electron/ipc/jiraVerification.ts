type Worklog = { id?: string; author?: { accountId?: string }; timeSpentSeconds?: number; comment?: unknown; started?: string }
type Target = { issueKey: string; worklogId: string; authorId?: string; retryUncertain?: boolean }
type Request = (path: string, options?: RequestInit) => Promise<unknown>
type Page<T> = { startAt?: number; total?: number; isLast?: boolean; items?: T[] }
type TokenPage<T> = { nextPageToken?: string | null; isLast?: boolean; items?: T[] }

export const INCOMPLETE_LIST = 'Jira returned an incomplete or changing list. Refresh and try again.'

// Reject partial or non-advancing pages. Never use a partial board as a total,
// or a partial worklog listing as proof that a previous DELETE succeeded.
export async function collectJiraPages<T>(fetchPage: (offset: number) => Promise<Page<T>>, key: (item: T) => string | undefined, requireTotal = false) {
  const result: T[] = []
  const seen = new Set<string>()
  let total: number | undefined
  const failure = INCOMPLETE_LIST
  for (;;) {
    const page = await fetchPage(result.length)
    if (!Array.isArray(page.items) || (page.startAt !== undefined && page.startAt !== result.length)) throw Error(failure)
    if (requireTotal && (page.total === undefined || page.startAt === undefined)) throw Error(failure)
    if (page.total !== undefined) {
      if (!Number.isSafeInteger(page.total) || page.total < 0 || (total !== undefined && total !== page.total)) throw Error(failure)
      total = page.total
    }
    for (const item of page.items) {
      const id = key(item)
      if (!id || seen.has(id)) throw Error(failure)
      seen.add(id)
      result.push(item)
    }
    if (total !== undefined && result.length > total) throw Error(failure)
    if (result.length === total) return result
    if (!page.items.length || page.isLast) {
      if (total !== undefined || page.isLast === false) throw Error(failure)
      return result
    }
  }
}

// The newer lists name the next page by a token and tell no total. A row that moved while the pages were read can stand
// on two of them, which skips nothing here. `cut` says that the limit left something out.
export async function collectTokenPages<T>(fetchPage: (token?: string) => Promise<TokenPage<T>>, key: (item: T) => string | undefined, limit = Infinity) {
  const found = new Map<string, T>()
  const tokens = new Set<string>()
  for (let token: string | undefined; ;) {
    const page = await fetchPage(token)
    const before = found.size
    if (!Array.isArray(page.items)) throw Error(INCOMPLETE_LIST)
    for (const item of page.items) {
      const id = key(item)
      if (!id) throw Error(INCOMPLETE_LIST)
      if (!found.has(id)) found.set(id, item)
    }
    token = page.isLast ? undefined : page.nextPageToken || undefined
    if (found.size > limit || (found.size === limit && token)) return { items: [...found.values()].slice(0, limit), cut: true }
    if (!token) {
      if (page.isLast === false) throw Error(INCOMPLETE_LIST)
      return { items: [...found.values()], cut: false }
    }
    // The same page again, or no end: this is not the list.
    if (tokens.has(token) || tokens.size > 500 || (page.items.length > 0 && found.size === before)) throw Error(INCOMPLETE_LIST)
    tokens.add(token)
  }
}

export async function verifyWorklog(request: Request, target: Target, operation: 'DELETE' | 'EDIT') {
  const { issueKey, worklogId, authorId, retryUncertain } = target
  const issue = '/rest/api/3/issue/' + encodeURIComponent(issueKey)
  const path = issue + '/worklog/' + encodeURIComponent(worklogId)
  const own = operation + '_OWN_WORKLOGS'
  const all = operation + '_ALL_WORKLOGS'
  const query = new URLSearchParams({ issueKey, permissions: own + ',' + all })
  const me = await request('/rest/api/3/myself') as {accountId?: string}
  if (!me.accountId || (authorId && me.accountId !== authorId)) throw Error('Reconnect the original Jira worklog author.')
  const { permissions } = await request('/rest/api/3/mypermissions?' + query) as {
    permissions?: Record<string, { havePermission?: boolean }>
  }
  if (permissions?.[own]?.havePermission !== true && permissions?.[all]?.havePermission !== true)
    throw Error('JIRA_WORKLOG_' + operation + '_PERMISSION_REQUIRED: ' + issueKey)
  let worklog: Worklog
  try {
    worklog = await request(path) as Worklog
  } catch (error) {
    if (operation !== 'DELETE' || !retryUncertain || !authorId || !(error instanceof Error) ||
        !/^JIRA 404:/.test(error.message)) throw error
    const visible = await request(issue + '?fields=summary') as {key?: string}
    if (visible.key !== issueKey) throw Error('Jira issue identity could not be confirmed.')
    const logs = await collectJiraPages<Worklog>(async startAt => {
      const page = await request(issue + '/worklog?startAt=' + startAt + '&maxResults=100') as {
        startAt?: number; total?: number; worklogs?: Worklog[]
      }
      return { startAt: page.startAt, total: page.total, items: page.worklogs }
    }, row => row.id, true)
    if (logs.some(row => row.id === worklogId)) throw Error('Jira reports conflicting worklog status.')
    return null
  }
  if (worklog.id !== worklogId || worklog.author?.accountId !== me.accountId)
    throw Error('Jira could not confirm the exact worklog and its owner. No changes were sent.')
  return { path, accountId: me.accountId, worklog }
}

function contentText(node: unknown): string {
  if (!node || typeof node !== 'object') return ''
  const { text, content } = node as { text?: string; content?: unknown[] }
  return text ?? (Array.isArray(content) ? content.map(contentText).join('') : '')
}

// Jira may return the same instant in another timezone. Do not accept local
// timestamps without an offset or the calendar rollovers Date.parse permits.
function jiraInstant(value: unknown): number {
  if (typeof value !== 'string') return NaN
  const match = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:0\d|1[0-3]):?[0-5]\d|[+-]14:?00)$/.exec(value)
  if (!match) return NaN
  const date = new Date(match[1] + 'T00:00:00Z')
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== match[1]) return NaN
  return Date.parse(value)
}

export async function updateVerifiedWorklog(request: Request, target: Target, seconds: number, comment: string,
  { started, previousStarted }: { started?: unknown; previousStarted?: unknown } = {}) {
  const changingStart = started !== undefined || previousStarted !== undefined
  const nextInstant = jiraInstant(started)
  const previousInstant = jiraInstant(previousStarted)
  if (changingStart && (!target.authorId || typeof started !== 'string' || typeof previousStarted !== 'string' ||
      !Number.isFinite(nextInstant) || !Number.isFinite(previousInstant) ||
      !/\.\d{3}[+-]\d{4}$/.test(started) || !/\.\d{3}[+-]\d{4}$/.test(previousStarted) ||
      started.slice(0, 10) !== previousStarted.slice(0, 10)))
    throw Error('A Jira start change requires the original author and two valid times on the same day.')
  const verified = await verifyWorklog(request, target, 'EDIT')
  if (!verified) throw Error('Jira worklog not found.')
  // On a computer that is in another time zone now, the worklog keeps the zone it was written in. After a lost answer it can have the new time already.
  const was = String(verified.worklog.started), zone = /[+-]\d{4}$/.exec(was)?.[0]
  const start = changingStart && zone && jiraInstant(was) !== previousInstant &&
    [previousStarted, started].some(time => String(time).slice(0, 16) === was.slice(0, 16)) ? String(started).slice(0, -5) + zone : started
  const matches = (row: Worklog) => row.timeSpentSeconds === seconds && contentText(row.comment) === comment &&
    (!changingStart || jiraInstant(row.started) === jiraInstant(start))
  // A crash may have followed a successful PUT but preceded the local receipt.
  // Do not create another Jira edit event when the remote row is already exact.
  if (matches(verified.worklog)) return true
  if (changingStart && start === started && jiraInstant(verified.worklog.started) !== previousInstant)
    throw Error('The Jira worklog start has changed or could not be verified. No changes were sent.')
  const data = await request(verified.path, {
    method: 'PUT',
    body: JSON.stringify({
      started: start,
      timeSpentSeconds: seconds,
      comment: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: comment }] }] }
    })
  }) as Worklog
  if (data?.id !== target.worklogId || data.author?.accountId !== verified.accountId || !matches(data))
    throw Error('Jira did not confirm the requested edit.')
  return true
}
