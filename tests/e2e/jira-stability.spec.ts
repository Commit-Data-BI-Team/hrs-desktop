import { test, expect } from '@playwright/test'
import { collectJiraPages, verifyWorklog, updateVerifiedWorklog } from '../../electron/ipc/jiraVerification'
import { uniqueMentions } from '../../electron/ipc/mentionIdentity'
import { deliverOnce, mergeIntegrationMentions } from '../../src/integrationEditor'
import { mainModule } from './hrs-server'
import { answer, EMAIL, jiraMain, SITE } from './jira-main'
import { findJiraLoggedEntry, jiraSlotKey, withJiraLoggedEntryAliases, queueJiraEdit, pendingJiraEdits, retryJiraEdit } from '../../src/jiraLinks'

const target = { issueKey: 'TEST-1', worklogId: '4', authorId: 'u', retryUncertain: true }

function storage() {
  const values = new Map<string, string>()
  return { get length() { return values.size }, key: (i:number) => [...values.keys()][i],
    getItem: (key:string) => values.get(key) ?? null, removeItem: (key:string) => { values.delete(key) },
    clear: () => values.clear(), setItem: (key:string, value:string) => { values.set(key, value) } } as Storage
}
function mock(override: Record<string, unknown> = {}) {
  const paths: string[] = []
  const bodies: unknown[] = []
  const responses: Record<string, unknown> = {
    myself: { accountId: 'u' }, mypermissions: { permissions: {
      DELETE_OWN_WORKLOGS: { havePermission: true }, EDIT_OWN_WORKLOGS: { havePermission: true }
    }}, '4': Error('JIRA 404: not found'), 'TEST-1': { key: 'TEST-1' },
    worklog: { total: 1, startAt: 0, worklogs: [{ id: '7' }] }, ...override
  }
  return { paths, bodies, request: async (url: string, options?: RequestInit) => {
    const part = url.split('?')[0].split('/').at(-1)!
    if (typeof options?.body === 'string') bodies.push(JSON.parse(options.body))
    paths.push((options?.method || 'GET') + ':' + part)
    const result = responses[options?.method || part]
    if (result instanceof Error) throw result
    return result
  }}
}

test('a 404 needs prior uncertainty, same author, issue visibility, permissions and a complete negative lookup', async () => {
  const good = mock()
  expect(await verifyWorklog(good.request, target, 'DELETE')).toBeNull()
  expect(good.paths).toEqual(['GET:myself','GET:mypermissions','GET:4','GET:TEST-1','GET:worklog'])
  for (const change of [{ retryUncertain: false }, { authorId: undefined }, { authorId: 'other' }])
    await expect(verifyWorklog(mock().request, { ...target, ...change }, 'DELETE')).rejects.toThrow()
  for (const change of [{ '4': Error('JIRA 403: denied') }, { mypermissions: { permissions: {} } },
    { 'TEST-1': { key: 'TEST-2' } }, { worklog: { total: 1, startAt: 0, worklogs: [] } },
    { worklog: { total: 1, startAt: 0, worklogs: [{ id: '4' }] } }, { worklog: Error('JIRA_AUTH_REQUIRED') }])
    await expect(verifyWorklog(mock(change).request, target, 'DELETE')).rejects.toThrow()
})

test('whether a worklog can be deleted is asked without deleting it, and nothing is answered for another account', async () => {
  const api = { may: true, there: true }
  const jira = await jiraMain(url => {
    const part = url.pathname.split('/').at(-1)
    return part === 'myself' ? { accountId: 'u' } : part === 'mypermissions' ? { permissions: { DELETE_OWN_WORKLOGS: { havePermission: api.may } } }
      : part === '4' ? api.there ? { id: '4', author: { accountId: 'u' } } : answer({ errorMessages: ['Cannot find worklog'] }, 404) : part === 'TEST-1' ? { key: 'TEST-1' } : { startAt: 0, total: 0, worklogs: [] }
  })
  const ask = (change: object = {}) => jira.call('jira:canDeleteWorklog', { ...target, retryUncertain: false, expectedAccount: JSON.stringify([SITE, EMAIL]), ...change })
  expect(await ask()).toBe(true)
  api.there = false
  await expect(ask()).rejects.toThrow('JIRA 404')
  // Its deletion was sent before, and it is really gone.
  expect(await ask({ retryUncertain: true })).toBe(false)
  Object.assign(api, { may: false, there: true })
  await expect(ask()).rejects.toThrow('JIRA_WORKLOG_DELETE_PERMISSION_REQUIRED: TEST-1')
  await expect(ask({ expectedAccount: JSON.stringify([SITE, 'omer@example.invalid']) })).rejects.toThrow('Reconnect the original Jira account.')
  expect(jira.asked.filter(request => !request.startsWith('GET '))).toEqual([])
})

test('Jira edit only PUTs an existing owned ID and validates the receipt', async () => {
  const original = { id: '4', author: { accountId: 'u' } }
  const ok = mock({ '4': original, PUT: { ...original, timeSpentSeconds: 900, comment: { text: 'fixed' } } })
  await updateVerifiedWorklog(ok.request, target, 900, 'fixed')
  expect(ok.paths).toEqual(['GET:myself','GET:mypermissions','GET:4','PUT:4'])
  expect(ok.bodies[0]).not.toHaveProperty('started')
  const committed = mock({ '4': { ...original, timeSpentSeconds: 900, comment: { text: 'fixed' } } })
  await updateVerifiedWorklog(committed.request, target, 900, 'fixed')
  expect(committed.paths).toEqual(['GET:myself','GET:mypermissions','GET:4'])
  for (const change of [{ '4': { ...original, id: '5' } }, { '4': { ...original, author: { accountId:'other' } } },
    { '4': original, PUT: original }, {}])
    await expect(updateVerifiedWorklog(mock(change).request, target, 900, 'fixed')).rejects.toThrow()
})

test('a project that Jira does not show to the user cannot hide a worklog of the day; one that did not answer can', async () => {
  // Jira answers a search in a project without the right to see it with 400 "The value 'TEST' does not exist for the field 'project'."
  const day = async (hidden: () => Response | Promise<Response>) => {
    const handlers = new Map<string, (...args: any[]) => any>(), json = (body: unknown) => new Response(JSON.stringify(body))
    process.env.HRS_JIRA_PROJECT_KEYS = 'DEMO,TEST'
    const jira = await mainModule('electron/ipc/jira.ts', {
      electron: { app: { isPackaged: true }, shell: {}, ipcMain: { handle: (name: string, f: (...args: any[]) => any) => handlers.set(name, f) } },
      'electron-store': class { get() { return undefined } set() {} delete() {} },
      '../jira/config': { getJiraCredentials: async () => ({ baseUrl: 'https://jira.example.invalid', email: 'dana@example.invalid', token: 'invented' }) },
      '../integration/attachments': {}, './supabase': {}
    }, async address => {
      const url = new URL(address)
      return url.pathname.endsWith('/myself') ? json({ accountId: 'u' })
        : url.pathname.endsWith('/worklog') ? json({ total: 1, startAt: 0, maxResults: 100, worklogs: [{ id: '4', author: { accountId: 'u' }, started: '2026-12-15T09:00:00.000+0200', timeSpentSeconds: 3600 }] })
          : /TEST/.test(url.searchParams.get('jql') ?? '') ? hidden() : json({ issues: [{ key: 'DEMO-7' }], isLast: true })
    }).finally(() => { delete process.env.HRS_JIRA_PROJECT_KEYS })
    jira.registerJiraIpc()
    const { worklogs, partial } = await handlers.get('jira:findWorklogsForDate')!(null, '2026-12-15')
    expect(worklogs).toMatchObject([{ id: '4', issueKey: 'DEMO-7' }])
    return partial
  }
  const status = (code: number) => () => new Response('{"errorMessages":["The value \'TEST\' does not exist for the field \'project\'."]}', { status: code, headers: { 'retry-after': '0.001' } })
  for (const code of [400, 403, 404]) expect(await day(status(code)), String(code)).toBe(false)
  for (const code of [401, 429, 500, 503]) expect(await day(status(code)), String(code)).toBe(true)
  expect(await day(async () => { throw TypeError('fetch failed') })).toBe(true)
  expect(await day(() => new Response('{"issues":[]}'))).toBe(false)
})

const timing = { previousStarted: '2026-12-15T09:00:00.000+0200', started: '2026-12-15T01:30:00.000+0200' }
const before = { id: '4', author: { accountId: 'u' }, timeSpentSeconds: 900, comment: { text: 'fixed' },
  started: '2026-12-15T07:00:00.000+0000' }
const after = { ...before, started: '2026-12-14T23:30:00Z' }

test('start-only edit PUTs the exact existing ID and retries by instant even across UTC midnight', async () => {
  const ok = mock({ '4': before, PUT: after })
  await updateVerifiedWorklog(ok.request, target, 900, 'fixed', timing)
  expect(ok.paths).toEqual(['GET:myself','GET:mypermissions','GET:4','PUT:4'])
  expect(ok.bodies[0]).toMatchObject({ started: timing.started, timeSpentSeconds: 900 })
  expect(ok.bodies[0]).not.toHaveProperty('previousStarted')
  const committed = mock({ '4': after })
  await updateVerifiedWorklog(committed.request, target, 900, 'fixed', timing)
  expect(committed.paths).toEqual(['GET:myself','GET:mypermissions','GET:4'])
})

test('on a computer in another time zone the worklog keeps its own zone, also when Jira is asked again after a lost answer', async () => {
  const away = { previousStarted: '2026-12-15T09:00:00.000-0500', started: '2026-12-15T08:00:00.000-0500' }
  const at = (started: string) => ({ ...before, started }), now = at('2026-12-15T08:00:00.000+0200')
  const ok = mock({ '4': at('2026-12-15T09:00:00.000+0200'), PUT: now })
  await updateVerifiedWorklog(ok.request, target, 900, 'fixed', away)
  expect(ok.bodies).toMatchObject([{ started: now.started }])
  const again = mock({ '4': now })
  await updateVerifiedWorklog(again.request, target, 900, 'fixed', away)
  expect(again.bodies).toEqual([])
  // Somebody moved it in Jira.
  const moved = mock({ '4': at('2026-12-15T10:00:00.000+0200'), PUT: now })
  await expect(updateVerifiedWorklog(moved.request, target, 900, 'fixed', away)).rejects.toThrow(/has changed/)
  expect(moved.bodies).toEqual([])
  // At home nothing depends on it, also in the night in which the clocks change.
  const night = { previousStarted: '2027-03-26T09:00:00.000+0300', started: '2027-03-26T01:00:00.000+0200' }
  const home = mock({ '4': at(night.previousStarted), PUT: at(night.started) })
  await updateVerifiedWorklog(home.request, target, 900, 'fixed', night)
  expect(home.bodies).toMatchObject([{ started: night.started }])
})

test('invalid or cross-day start changes and missing author fail before contacting Jira', async () => {
  const api = mock({ '4': before, PUT: after })
  for (const change of [{ started: timing.started }, { previousStarted: timing.previousStarted },
    { ...timing, started: '2026-12-16T09:00:00.000+0200' },
    { ...timing, started: '2026-12-15T24:00:00.000+0200' },
    { ...timing, started: '2026-12-15T09:00:00.000+1401' },
    { ...timing, previousStarted: '2026-12-15T09:00:00.000' },
    { started: '2026-02-29T09:00:00.000+0200', previousStarted: '2026-02-29T10:00:00.000+0200' }])
    await expect(updateVerifiedWorklog(api.request, target, 900, 'fixed', change)).rejects.toThrow()
  await expect(updateVerifiedWorklog(api.request, { ...target, authorId: undefined }, 900, 'fixed', timing)).rejects.toThrow()
  expect(api.paths).toEqual([])
})

test('start changes reject conflicting remote rows and incomplete or mismatched receipts', async () => {
  for (const row of [{ ...before, started: undefined }, { ...before, started: '2026-12-15T07:01:00Z' },
    { ...after, timeSpentSeconds: 901 }, { ...after, comment: { text: 'external edit' } },
    { ...after, id: '7' }, { ...after, author: { accountId: 'other' } }]) {
    const api = mock({ '4': row, PUT: after })
    await expect(updateVerifiedWorklog(api.request, target, 900, 'fixed', timing)).rejects.toThrow()
    expect(api.paths).toEqual(['GET:myself','GET:mypermissions','GET:4'])
  }
  for (const row of [before, { ...after, started: undefined }, { ...after, id: '5' },
    { ...after, author: { accountId: 'other' } }, { ...after, timeSpentSeconds: 901 }, { ...after, comment: {} }]) {
    const api = mock({ '4': before, PUT: row })
    await expect(updateVerifiedWorklog(api.request, target, 900, 'fixed', timing)).rejects.toThrow(/did not confirm/)
  }
})

test('start changes survive journal reload; another report day cannot overwrite them', async () => {
  const store = storage()
  const edit = await queueJiraEdit(store, { ...target, owner:'profile', date:'2026-12-15', expectedAccount:'fixture',
    comment:'fixed', seconds:900, ...timing })
  await expect(queueJiraEdit(store, { ...edit, date: '2026-12-16' })).rejects.toThrow(/original report day/)
  await expect(retryJiraEdit(store, edit, async () => false)).rejects.toThrow()
  const [reloaded] = pendingJiraEdits(store, 'profile')
  await retryJiraEdit(store, reloaded, async payload => {
    expect(payload).toEqual({ ...timing, expectedAccount:'fixture', issueKey:'TEST-1', worklogId:'4',
      authorId:'u', comment:'fixed', seconds:900 })
    return true
  })
  expect(pendingJiraEdits(store, 'profile')).toEqual([])
})

test('a reused slot with a changed HRS comment is not a link', () => {
  const row = { taskId:1, hours_HHMM:'01:00', comment:'before', reporting_from:'office', projectInstance:'demo', from:'10:00', to:'11:00' }
  const date = '2026-12-15'
  const entry = { ...target, loggedAt: 'now' }
  const links = withJiraLoggedEntryAliases({ [jiraSlotKey(row,date)!]: entry }, row, date, entry)
  expect(findJiraLoggedEntry(links,row,date,true)?.entry.worklogId).toBe('4')
  expect(findJiraLoggedEntry(links,{ ...row, comment:'changed' },date)).toBeNull()
  expect(() => findJiraLoggedEntry(links,{ ...row, comment:'changed' },date,true)).toThrow(/TEST-1/)
  expect(() => findJiraLoggedEntry(links,{ ...row, from:'12:00', to:'13:00' },date,true)).toThrow()
  const current = withJiraLoggedEntryAliases({}, row, date, entry)
  expect(() => findJiraLoggedEntry(current,{ ...row, comment:'changed' },date,true)).toThrow(/TEST-1/)
  expect(() => findJiraLoggedEntry(current,{ ...row, from:'12:00', to:'13:00' },date,true)).toThrow()
  const missingId = withJiraLoggedEntryAliases({}, row, date, { ...entry, worklogId: undefined })
  expect(() => findJiraLoggedEntry(missingId,row,date,true)).toThrow(/unknown ID/)
})

test('edit journal only retries Jira, protects a newer edit and isolates profiles', async () => {
  const store = storage()
  const edit = await queueJiraEdit(store, { ...target, owner:'profile', date:'2026-12-15', expectedAccount:'fixture', comment:'edited', seconds:900 })
  await expect(retryJiraEdit(store,edit,async () => false)).rejects.toThrow()
  expect(pendingJiraEdits(store,'other')).toEqual([])
  const next = await queueJiraEdit(store, { ...edit, seconds: 1200 })
  await expect(retryJiraEdit(store,edit,async () => true)).rejects.toThrow(/replaced/)
  await retryJiraEdit(store, next, async payload => payload.seconds === 1200 && payload.worklogId === '4')
  expect(pendingJiraEdits(store,'profile')).toEqual([])
})

test('501 cards are all returned; incomplete and repeated pages fail explicitly', async () => {
  const cards = Array.from({ length:501 }, (_,i) => String(i))
  expect(await collectJiraPages<string>(async startAt => ({ total:501, startAt, items:cards.slice(startAt,startAt+100) }), x => x)).toEqual(cards)
  for (const items of [[], ['same']]) await expect(collectJiraPages<string>(async () => ({ total:2, items }), x => x)).rejects.toThrow()
})

test('names and ambiguous emails cannot merge people', () => {
  expect(() => uniqueMentions([{ label:'Kim', id:'one' },{ label:' KIM ', id:'two' }], u => u.id)).toThrow(/Ambiguous/)
  const jira = ['j1','j2'].map(accountId => ({ accountId, displayName:'Kim', emailAddress:null, avatarUrl:null }))
  const slack = [{ id:'s1', displayName:'Kim', email:'x@example.test', avatarUrl:null }]
  const separate = mergeIntegrationMentions([], jira, slack)
  expect(new Set(separate.map(user => user.label)).size).toBe(3)
  const sameEmail = jira.map(user => ({ ...user, emailAddress:slack[0].email }))
  expect(mergeIntegrationMentions([], sameEmail, slack)).toHaveLength(3)
  expect(mergeIntegrationMentions([], sameEmail.slice(0,1), slack)).toMatchObject([{ jiraAccountId:'j1', slackUserId:'s1' }])
})

test('reopened deliveries reuse each receipt and block blind retry after a lost response', async () => {
  const store = storage()
  let calls = 0
  const send = async () => { calls++; return { id:'receipt' } }
  for (const channel of ['a','b']) {
    await deliverOnce('jira-comment', ['u','TEST-1','text'], send, store)
    await deliverOnce('slack', ['u',channel,'text'], async () => ({ posted:true, ts:'123' }), store)
  }
  expect(calls).toBe(1)
  await expect(deliverOnce('jira-comment', ['u','TEST-2'], async () => { throw Error('timeout') }, store)).rejects.toThrow()
  await expect(deliverOnce('jira-comment', ['u','TEST-2'], send, store, () => false)).rejects.toThrow()
  expect(calls).toBe(1)
  await deliverOnce('jira-comment', ['u','TEST-2'], send, store, () => true)
  expect(calls).toBe(2)
})

test('a message with other files is a new one, but a try whose end is not known is asked about first', async () => {
  const store = storage(), message = ['u','channel','text'], sent: string[][] = []
  const send = (files: string[], lost = false) => async () => { sent.push(files); if (lost) throw Error('timeout'); return { posted: true, ts: '100' } }
  await deliverOnce('slack', message, send(['plan']), store, () => false, ['plan'])
  await deliverOnce('slack', message, send(['plan']), store, () => false, ['plan'])
  expect(sent).toEqual([['plan']])
  await expect(deliverOnce('slack', message, send(['plan','costs'], true), store, () => false, ['plan','costs'])).rejects.toThrow()
  expect(sent).toHaveLength(2)
  // One file was taken away. The message may be in Slack all the same.
  await expect(deliverOnce('slack', message, send(['costs']), store, () => false, ['costs'])).rejects.toThrow(/Nothing was sent again/)
  expect(sent).toHaveLength(2)
  await deliverOnce('slack', message, send(['costs']), store, () => true, ['costs'])
  expect(sent).toHaveLength(3)
})

test('after a clear no nothing is asked, after an unclear end it is', async () => {
  for (const [reason, asks] of [
    ["Error invoking remote method 'slack:postMessage': Error: Slack chat.postMessage failed: not_in_channel", false],
    ["Error invoking remote method 'slack:postMessage': Error: Slack files.completeUploadExternal failed: missing_scope", false],
    ["Error invoking remote method 'jira:addComment': Error: JIRA 400: Comment body is not valid", false],
    ["Error invoking remote method 'jira:addComment': Error: JIRA_AUTH_REQUIRED", false],
    ['plan.txt is no longer available.', false],
    ["Error invoking remote method 'slack:postMessage': Error: Slack chat.postMessage failed: internal_error", true],
    ["Error invoking remote method 'slack:postMessage': Error: Slack chat.postMessage failed", true],
    ['Slack did not confirm every uploaded file. Verify delivery before retrying.', true],
    ["Error invoking remote method 'jira:addComment': Error: JIRA 502: Bad gateway", true],
    ["Error invoking remote method 'jira:addComment': Error: JIRA_REQUEST_TIMEOUT", true],
    ['The operation was aborted due to timeout', true]
  ] as const) {
    const store = storage()
    let asked = 0
    const confirm = () => { asked++; return true }
    await expect(deliverOnce('slack', ['u','channel'], async () => { throw Error(reason) }, store, confirm)).rejects.toThrow()
    await deliverOnce('slack', ['u','channel'], async () => ({ posted: true, ts: '100' }), store, confirm)
    expect(asked, reason).toBe(asks ? 1 : 0)
  }
  // What Slack has stays known when the same message with one more file is refused.
  const store = storage(), sent: string[] = []
  const post = (name: string, fails = '') => async () => { if (fails) throw Error(fails); sent.push(name); return { posted: true, ts: '100' } }
  await deliverOnce('slack', ['u'], post('first'), store, () => false, ['plan'])
  await expect(deliverOnce('slack', ['u'], post('second', 'costs.txt exceeds the 25 MB attachment limit.'), store, () => false, ['plan','costs'])).rejects.toThrow()
  await deliverOnce('slack', ['u'], post('third'), store, () => false, ['plan'])
  expect(sent).toEqual(['first'])
})

test('restart with lost local delivery receipt requires explicit verification', async () => {
  const store = storage()
  const save = store.setItem.bind(store)
  store.setItem = (key, value) => {
    if (JSON.parse(value).state === 'sent') throw Error('interrupted receipt')
    save(key, value)
  }
  let writes = 0
  const send = async () => { writes++; return { posted: true, ts: '100' } }
  await expect(deliverOnce('slack', ['u', 'channel'], send, store)).rejects.toThrow(/interrupted receipt/)
  store.setItem = save
  await expect(deliverOnce('slack', ['u', 'channel'], send, store, () => false)).rejects.toThrow(/Nothing was sent again/)
  expect(writes).toBe(1)
})
