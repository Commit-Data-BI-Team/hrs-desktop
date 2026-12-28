import { expect, test } from '@playwright/test'
import { addOnly, hasPendingMove, leaveJiraEdit, pendingJiraEdits, queueJiraEdit, runJiraMove, type JiraMove, type PendingJiraEdit } from '../../src/jiraLinks'
import { isTheirs } from '../../src/people'

// A report went to another customer: its worklog leaves the old issue and one is added to the new issue.
// A small Jira in memory that can refuse a call, or do it and lose the answer. Invented data only.
const storage = () => {
  const values = new Map<string, string>()
  return { get length() { return values.size }, key: (i: number) => [...values.keys()][i] ?? null, getItem: (k: string) => values.get(k) ?? null,
    removeItem: (k: string) => { values.delete(k) }, clear: () => values.clear(), setItem: (k: string, v: string) => { values.set(k, v) } } as Storage
}
const date = '2026-12-15'
const report = { taskId: 103, hours_HHMM: '01:00', comment: 'Prepared slides', reporting_from: 'HOME', projectInstance: 'Mobile app', from: '09:00', to: '10:00' }
const started = date + 'T09:00:00.000+0200'
const LOST = 'JIRA_DELETE_UNCERTAIN: no answer'

type Fault = 'refuse' | 'lose' | 'before'
async function setup(move: Partial<JiraMove> = {}, more: Partial<PendingJiraEdit> = {}) {
  const store = storage(), sent: string[] = [], links: string[] = []
  const jira = { logs: [{ id: '9', issue: 'OLD-1', started, seconds: 3600, comment: 'Prepared slides' }], faults: [] as (Fault | null)[], day: [report] as object[], linked: false }
  const edit = await queueJiraEdit(store, { issueKey: 'OLD-1', worklogId: '9', owner: 'me', date, expectedAccount: 'account', seconds: 3600, comment: 'Prepared slides',
    move: { issue: 'NEW-2', started, step: 'delete', row: report, ...move }, ...more })
  const step = () => pendingJiraEdits(store, 'me')[0]?.move?.step ?? 'done'
  // 'before' = the connection breaks before Jira sees the call, 'lose' = after Jira did it.
  const call = (name: string, work: () => void) => {
    sent.push(name + ' ' + step())
    const fault = jira.faults.shift()
    if (fault === 'refuse') throw Error('Jira 403: no permission')
    if (fault !== 'before') work()
    if (fault) throw Error(name.startsWith('delete') ? LOST : 'socket hang up')
  }
  const run = (confirmed = false) => runJiraMove(store, pendingJiraEdits(store, 'me')[0] ?? edit, {
    remove: async ({ issueKey, worklogId, retryUncertain }) => {
      call(`delete ${issueKey}/${worklogId}${retryUncertain ? ' again' : ''}`, () => { jira.logs = jira.logs.filter(log => log.id !== worklogId) })
      return true
    },
    linked: async () => jira.linked,
    day: async () => jira.day as (typeof report)[],
    own: async issue => jira.logs.filter(log => log.issue === issue && !links.includes(issue + '/' + log.id)),
    add: async ({ issueKey, ...log }) => {
      const id = String(10 + sent.length)
      call('add ' + issueKey, () => { jira.logs.push({ id, issue: issueKey, ...log }) })
      return id
    },
    link: async ({ issueKey, worklogId }) => { links.push(issueKey + '/' + worklogId) }
  }, confirmed)
  return { store, edit, jira, sent, links, run, step, at: () => jira.logs.map(log => log.issue) }
}

test('the old worklog is deleted, then one is added and linked; each step is stored before it is sent', async () => {
  const x = await setup()
  await x.run(true)
  expect(x.sent).toEqual(['delete OLD-1/9 deleting', 'add NEW-2 adding'])
  expect(x.jira.logs).toEqual([{ id: '11', issue: 'NEW-2', started, seconds: 3600, comment: 'Prepared slides' }])
  expect(x.links).toEqual(['NEW-2/11'])
  expect(x.step()).toBe('done')
  // A finished move cannot run again from an old copy.
  await expect(x.run()).rejects.toThrow(/replaced/)
  expect(x.sent).toHaveLength(2)
})

test('a refused deletion adds nothing, and the next try is a first deletion again', async () => {
  const x = await setup()
  x.jira.faults = ['refuse']
  await expect(x.run(true)).rejects.toThrow(/403/)
  expect([x.step(), x.at()]).toEqual(['delete', ['OLD-1']])
  await x.run()
  expect(x.sent).toEqual(['delete OLD-1/9 deleting', 'delete OLD-1/9 deleting', 'add NEW-2 adding'])
  expect(x.at()).toEqual(['NEW-2'])
})

test('a lost answer to the deletion is sent as a repeat, so a worklog that is gone counts as deleted', async () => {
  for (const fault of ['lose', 'before'] as const) {
    const x = await setup()
    x.jira.faults = [fault]
    await expect(x.run(true)).rejects.toThrow(/UNCERTAIN/)
    expect(x.step()).toBe('deleting')
    // Also after a second lost answer it stays a repeat.
    x.jira.faults = ['refuse']
    await expect(x.run()).rejects.toThrow(/403/)
    expect(x.step()).toBe('deleting')
    await x.run()
    expect(x.sent).toEqual(['delete OLD-1/9 deleting', 'delete OLD-1/9 again deleting', 'delete OLD-1/9 again deleting', 'add NEW-2 adding'])
    expect(x.at()).toEqual(['NEW-2'])
  }
})

test('after a lost answer to the add, a worklog that arrived is taken over instead of added twice', async () => {
  const arrived = await setup()
  arrived.jira.faults = [null, 'lose']
  await expect(arrived.run(true)).rejects.toThrow(/hang up/)
  expect(arrived.step()).toBe('adding')
  await arrived.run()
  expect(arrived.sent).toEqual(['delete OLD-1/9 deleting', 'add NEW-2 adding'])
  expect([arrived.at(), arrived.links, arrived.step()]).toEqual([['NEW-2'], ['NEW-2/11'], 'done'])

  // It did not arrive: only then it is sent again. A worklog that differs, or belongs to another report, is not it.
  const missing = await setup()
  missing.jira.faults = [null, 'before']
  await expect(missing.run(true)).rejects.toThrow(/hang up/)
  missing.links.push('NEW-2/77')
  missing.jira.logs.push({ id: '76', issue: 'NEW-2', started, seconds: 1800, comment: 'Prepared slides' }, { id: '77', issue: 'NEW-2', started, seconds: 3600, comment: 'Prepared slides' })
  await missing.run()
  expect(missing.sent).toEqual(['delete OLD-1/9 deleting', 'add NEW-2 adding', 'add NEW-2 adding'])
  expect(missing.jira.logs.map(log => log.id)).toEqual(['76', '77', '12'])
})

test('a report that left HRS meanwhile gets no worklog on a later try, and its change waits on', async () => {
  const x = await setup()
  x.jira.faults = [null, 'refuse']
  await expect(x.run(true)).rejects.toThrow(/403/)
  x.jira.day = [{ ...report, from: '13:00', to: '14:00' }]
  await expect(x.run()).rejects.toThrow('This report is no longer in HRS, so nothing was added to Jira NEW-2. Check that issue for a worklog of ' + date + '.')
  expect([x.at(), x.step(), x.sent.length]).toEqual([[], 'adding', 2])
  // It is back in HRS, for example because the day was corrected on the website.
  x.jira.day = [report]
  await x.run()
  expect([x.at(), x.step(), x.sent.length]).toEqual([['NEW-2'], 'done', 3])
  // HRS may have kept only the hours. That is still the report.
  const hourly = await setup()
  hourly.jira.faults = [null, 'before']
  await expect(hourly.run(true)).rejects.toThrow()
  hourly.jira.day = [{ ...report, from: '', to: '' }]
  await hourly.run()
  expect(hourly.at()).toEqual(['NEW-2'])
})

test('a report that was deleted and logged again has its worklog already, so the change that waited adds no second one', async () => {
  const x = await setup()
  x.jira.faults = [null, 'refuse']
  await expect(x.run(true)).rejects.toThrow(/403/)
  x.jira.linked = true
  await x.run()
  expect([x.at(), x.step(), x.sent.length]).toEqual([[], 'done', 2])
})

test('only the user gives a change up; then nothing more is sent, and what may be left in Jira is named', async () => {
  const cases: [Fault[], string[]][] = [[['refuse'], ['OLD-1']], [['lose'], ['OLD-1']], [[null, 'before'], ['NEW-2']]]
  for (const [faults, left] of cases) {
    const x = await setup()
    x.jira.faults = faults
    await expect(x.run(true)).rejects.toThrow()
    const [edit] = pendingJiraEdits(x.store, 'me')
    expect(leaveJiraEdit(x.store, edit)).toEqual(left)
    expect(x.step()).toBe('done')
    expect(() => leaveJiraEdit(x.store, edit)).toThrow(/replaced/)
    await expect(runJiraMove(x.store, edit, {} as never)).rejects.toThrow(/replaced/)
  }
  // Nothing of it is in Jira: the old worklog was deleted and no other was sent. Or only the words of a worklog had to change.
  const { store, edit } = await setup({ step: 'add' })
  expect(leaveJiraEdit(store, edit)).toEqual([])
  const plain = await queueJiraEdit(store, { ...edit, move: undefined })
  expect(leaveJiraEdit(store, plain)).toEqual([])
  expect(pendingJiraEdits(store, 'me')).toEqual([])
})

test('without a new issue the worklog is only deleted; without an old one it is only added', async () => {
  const gone = await setup({ issue: null })
  await gone.run(true)
  expect([gone.sent, gone.at(), gone.step()]).toEqual([['delete OLD-1/9 deleting'], [], 'done'])
  const only = await setup({ step: 'add' }, { issueKey: 'NEW-2', worklogId: addOnly(date, report) })
  await only.run(true)
  expect([only.sent, only.at(), only.links]).toEqual([['add NEW-2 adding'], ['OLD-1', 'NEW-2'], ['NEW-2/10']])
})

test('two clicks at once run one move', async () => {
  const x = await setup()
  const results = await Promise.allSettled([x.run(), x.run()])
  expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected'])
  expect(x.sent).toEqual(['delete OLD-1/9 deleting', 'add NEW-2 adding'])
})

test('a waiting move is found for its own report only, and never for another day or account', async () => {
  const { store, edit } = await setup()
  expect(hasPendingMove(store, 'me', date, report)).toBe(true)
  expect(hasPendingMove(store, 'me', date, { ...report, from: '', to: '' })).toBe(true)
  for (const other of [{ comment: 'Other words' }, { from: '11:00', to: '12:00' }, { hours_HHMM: '02:00' }, { taskId: 104 }])
    expect(hasPendingMove(store, 'me', date, { ...report, ...other })).toBe(false)
  expect(hasPendingMove(store, 'me', '2026-12-16', report)).toBe(false)
  expect(hasPendingMove(store, 'you', date, report)).toBe(false)
  // An update that stays on its issue is no move.
  const plain = storage()
  await queueJiraEdit(plain, { ...edit, move: undefined })
  expect(hasPendingMove(plain, 'me', date, report)).toBe(false)
  await expect(queueJiraEdit(plain, { ...edit, date: '2026-12-16' })).rejects.toThrow(/original report day/)
  // Two reports that both only add to one issue wait side by side.
  expect(addOnly(date, report)).not.toBe(addOnly(date, { ...report, from: '10:00', to: '11:00' }))
  expect(addOnly(date, report)).not.toBe(addOnly('2026-12-16', report))
})

test('what waits belongs to the person who noted it, through every sign-in; when nobody can tell, its Jira account decides', () => {
  const nobody = { mark: '', user: '' }, dana = { mark: 'd1', user: 'dana.example' }
  const here = { ...nobody, session: 'now', profile: '', jira: 'dana', foreign: false }
  const mine = (owner: string, by: typeof dana | undefined, now: Partial<typeof here>, jira = 'dana') => isTheirs({ owner, by, jira }, { ...here, ...now })
  // The same sign-in, also when the password of another user was saved since.
  expect(mine('session-now', dana, { user: 'noam.example', jira: '' })).toBe(true)
  // Every sign-in has its own key. HRS says who it is, whatever became of the team data and of Jira since.
  for (const owner of ['session-old', 'team-dana']) for (const profile of ['', 'team-dana', 'team-other']) for (const jira of ['', 'dana', 'other']) {
    expect(mine(owner, dana, { mark: 'd1', profile, jira })).toBe(true)
    expect(mine(owner, dana, { mark: 'n1', profile, jira })).toBe(false)
  }
  // HRS names nobody, or it says only a first name: the saved user tells it.
  expect(mine('session-old', dana, { user: 'Dana.Example@example.invalid', jira: 'other' })).toBe(true)
  expect(mine('session-old', dana, { user: 'noam.example' })).toBe(false)
  // Nobody can tell it. It is only shown where it can be done, or while no Jira account is connected at all.
  for (const by of [undefined, nobody, dana]) {
    expect(mine('session-old', by, {})).toBe('maybe')
    expect(mine('session-old', by, { jira: '' })).toBe('maybe')
    expect(mine('session-old', by, { jira: 'other' })).toBe(false)
    expect(mine('session-old', by, { mark: 'n1', foreign: true })).toBe(false)
  }
  expect(mine('session-old', undefined, { jira: 'other' }, '')).toBe('maybe')
  // Version 1.0.30 noted only the account of the team data.
  expect(mine('team-dana', undefined, { profile: 'team-dana', jira: 'other' })).toBe(true)
  expect(mine('team-dana', undefined, { profile: 'team-other' })).toBe(false)
  expect(mine('team-dana', undefined, {})).toBe('maybe')
})

test('of two changes of one worklog, or of one place in the day, only the last one waits', async () => {
  const { store, edit } = await setup({}, { owner: 'session-old' })
  const add = { ...edit, worklogId: addOnly(date, report) }, later = { ...report, from: '10:00', to: '11:00' }
  await queueJiraEdit(store, add)
  await queueJiraEdit(store, { ...add, worklogId: addOnly(date, later) })
  const waiting = () => pendingJiraEdits(store, () => true)
  // The next day, with the team data connected, the report was logged again with another work item.
  await queueJiraEdit(store, { ...add, owner: 'team', issueKey: 'NEW-3' }, waiting())
  await queueJiraEdit(store, { ...edit, owner: 'team', seconds: 1800 }, waiting())
  expect(waiting().map(change => [change.owner, change.issueKey, change.worklogId, change.seconds]).sort()).toEqual([
    ['session-old', 'OLD-1', addOnly(date, later), 3600], ['team', 'NEW-3', addOnly(date, report), 3600], ['team', 'OLD-1', '9', 1800]])
  // Nothing of somebody else is replaced.
  await queueJiraEdit(store, { ...edit, owner: 'other' }, [])
  expect(waiting()).toHaveLength(4)
})
