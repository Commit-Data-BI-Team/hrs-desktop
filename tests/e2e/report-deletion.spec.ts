import { expect, test } from '@playwright/test'
import { runDeletionDay, readDeleteJob, deletionSelectionKey, dayFingerprint, hrsOwner, leaveJiraTargets, signInDeletes } from '../../src/reportDeletion'

function fixture() {
  const map = new Map<string,string>()
  const store = { getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string,v: string) => { map.set(k,v) }, removeItem: (k: string) => { map.delete(k) } }
  const owner = { profileId: 'fixture-a', employeeId: 42 }
  const calls: string[] = []
  const state = { hash: 'before', deny: '', failHrs: false, lostHrs: false, failDb: false, wrongAccount: false }
  const steps = { store, owner, date: '2026-11-12',
    readDayHash: async () => state.hash,
    deleteJira: async ({worklogId}: {worklogId: string}) => {
      calls.push('jira:'+worklogId); if (worklogId === state.deny) throw Error('Permission denied')
    },
    verifyOwner: async () => { if (state.wrongAccount) throw Error('Wrong employee') },
    reconcile: async () => { calls.push('supabase'); if (state.failDb) throw Error('no connection') } }
  const selection = { selected: [0,1], before: 'before', after: 'after',
    resolveJira: async () => ({ account: 'jira/fixture', targets: ['1','2'].map(worklogId => ({ issueKey: 'TEST-2', worklogId, authorId: 'fixture' })) }),
    writeDay: async () => {
      calls.push('hrs'); if (state.failHrs) throw Error('HRS_PENDING_VERIFICATION: Check this day in HRS before trying again.')
      state.hash = 'after'; if (state.lostHrs) throw Error('response lost')
    } }
  return { map, steps, selection, state, calls, pending: () => readDeleteJob(store,owner,steps.date) }
}

test('bulk deletion confirms HRS day, exact Jira targets, then Supabase', async () => {
  const f = fixture()
  await runDeletionDay(f.steps, f.selection)
  expect(f.calls).toEqual(['hrs','jira:1','jira:2','supabase'])
  expect(f.pending()).toBeNull()
})
test('an unlinked report does not call Jira', async () => {
  const f = fixture()
  await runDeletionDay(f.steps, {...f.selection,resolveJira: async () => ({account:'', targets:[]})})
  expect(f.calls).toEqual(['hrs','supabase'])
})
test('a denied bulk Jira delete retries only remaining frozen Jira targets and Supabase', async () => {
  const f = fixture()
  f.state.deny = '2'
  await expect(runDeletionDay(f.steps,f.selection)).rejects.toThrow(/1 of 2/)
  expect(f.calls).toEqual(['hrs','jira:1','jira:2'])
  expect(f.pending()?.uncertain).toBeUndefined()
  expect(f.pending()?.completed).toBe(1)
  f.state.deny = ''
  await runDeletionDay(f.steps)
  expect(f.calls).toEqual(['hrs','jira:1','jira:2','jira:2','supabase'])
})
test('a lost HRS reply is verified before reconciling; an unchanged day is never assumed deleted', async () => {
  const f = fixture()
  f.state.failHrs = true
  await expect(runDeletionDay(f.steps,f.selection)).rejects.toThrow(/HRS deletion not confirmed/)
  expect(f.calls).toEqual(['hrs'])
  await expect(runDeletionDay(f.steps)).rejects.toThrow(/delete the same reports again/)
  f.state.failHrs = false; f.state.lostHrs = true
  await runDeletionDay(f.steps,f.selection)
  expect(f.calls).toEqual(['hrs','hrs','jira:1','jira:2','supabase'])
})
test('a deletion that was never sent or was refused leaves nothing behind that blocks the day', async () => {
  for (const reason of ['HRS rejected the save (400).', 'HRS_DAY_CHANGED: This day changed in HRS.', 'Invalid HRS comment',
    'HRS_TEMPORARY_UNAVAILABLE: HRS returned 502', 'fetch failed', 'AUTH_REQUIRED']) {
    const f = fixture()
    await expect(runDeletionDay(f.steps, { ...f.selection, writeDay: async () => { throw Error(reason) } })).rejects.toThrow('Nothing was deleted. ' + reason)
    expect(f.pending(), reason).toBeNull()
    await runDeletionDay(f.steps, { ...f.selection, selected: [1], after: 'after' })
    expect(f.calls).toEqual(['hrs','jira:1','jira:2','supabase'])
  }
  // The day cannot be read afterwards either: it still was not sent.
  const f = fixture()
  await expect(runDeletionDay({ ...f.steps, readDayHash: async () => { if (f.calls.length) throw Error('fetch failed'); return 'before' } },
    { ...f.selection, writeDay: async () => { f.calls.push('tried'); throw Error('fetch failed') } })).rejects.toThrow(/Nothing was deleted/)
  expect(f.pending()).toBeNull()
})
// A day with real reports: what HRS holds, which worklog each is linked to, and what an unanswered deletion leaves behind.
type Row = { taskId: number; hours_HHMM: string; comment: string; from: string; to: string }
const row = (taskId: number, from: string, to: string, comment = 'שוטף'): Row => ({ taskId, comment, from, to,
  hours_HHMM: new Date(Date.parse(`2026-11-12T${to}Z`) - Date.parse(`2026-11-12T${from}Z`)).toISOString().slice(11, 16) })
function realDay(...rows: Row[]) {
  const f = fixture(), state = { rows, links: new Map<string, string>(), changing: [] as string[], answers: true, works: true, jira: '' }
  const linked = (r: Row) => ({ ...r, worklogId: state.links.get(JSON.stringify(r)) })
  const steps = { ...f.steps,
    readDayHash: () => dayFingerprint(state.rows),
    readDay: async () => ({ rows: state.rows.map(linked), changing: state.changing }),
    deleteJira: async ({ worklogId }: { worklogId: string }) => { if (state.jira) throw Error(state.jira); f.calls.push('jira:' + worklogId) },
    ended: async (job: { targets: { worklogId: string }[] }) => { f.calls.push('ended:' + job.targets.map(target => target.worklogId)) } }
  const remove = async (...selected: number[]) => {
    const day = state.rows, kept = day.filter((_, i) => !selected.includes(i))
    return runDeletionDay(steps, { selected, before: await dayFingerprint(day), after: await dayFingerprint(kept),
      removed: selected.map(i => linked(day[i])), kept,
      resolveJira: async () => ({ account: 'jira/fixture', targets: selected.flatMap(i => linked(day[i]).worklogId ?? [])
        .map(worklogId => ({ issueKey: 'DEMO-' + worklogId, worklogId, authorId: 'fixture' })) }),
      writeDay: async () => {
        f.calls.push('hrs')
        if (state.works) state.rows = kept
        if (!state.answers) throw Error('HRS_PENDING_VERIFICATION: Check this day in HRS before trying again.')
      } })
  }
  /** HRS gives no answer to this deletion. `works`: it did it all the same, and the app cannot see that at once. */
  const unanswered = async (works: boolean, ...selected: number[]) => {
    Object.assign(state, { answers: false, works })
    const sees = steps.readDayHash
    steps.readDayHash = async () => { if (f.calls.at(-1) === 'hrs') throw Error('fetch failed'); return sees() }
    await expect(remove(...selected)).rejects.toThrow(/HRS deletion not confirmed/)
    Object.assign(state, { answers: true, works: true })
    steps.readDayHash = sees
    f.calls.length = 0
  }
  const link = (r: Row, id: string) => { state.links.set(JSON.stringify(r), id); return r }
  return { ...f, state, steps, remove, link, unanswered, check: () => runDeletionDay(steps) }
}
const nine = row(101, '09:00', '10:00'), noon = row(102, '11:00', '12:00'), late = row(103, '14:00', '15:00')

test('a deletion that HRS did not answer does not block the day when another report is logged', async () => {
  for (const [name, selected, rest] of [['the same report', 0, [noon, late]], ['another report', 1, [nine, late]], ['the new report', 2, [nine, noon]]] as const) {
    const d = realDay(nine, noon)
    d.link(nine, '1')
    await d.unanswered(false, 0)
    d.state.rows = [...d.state.rows, late]
    await d.remove(selected)
    expect(d.state.rows, name).toEqual(rest)
    // The first report is still there, so its worklog goes only together with it.
    expect(d.calls, name).toEqual(['hrs', ...(selected === 0 ? ['jira:1'] : []), 'supabase'])
    expect(d.pending()).toBeNull()
  }
})
test('a deletion that HRS did without an answer is finished before the next one', async () => {
  const d = realDay(nine, noon)
  d.link(nine, '1')
  await d.unanswered(true, 0)
  d.state.rows = [...d.state.rows, late]
  expect((await d.remove(0))?.left).toBeUndefined()
  expect(d.state.rows).toEqual([late])
  expect(d.calls).toEqual(['jira:1', 'ended:1', 'hrs', 'supabase'])
  // The app finishes it by itself as well.
  const other = realDay(nine, noon)
  other.link(nine, '1')
  await other.unanswered(true, 0)
  other.state.rows = [...other.state.rows, late]
  expect((await other.check())?.unsure).toBeUndefined()
  expect(other.calls).toEqual(['jira:1', 'supabase'])
  expect(other.pending()).toBeNull()
})
test('when nobody can tell who deleted, only a report that stayed proves that HRS did it', async () => {
  const guess = async (rows: Row[], ...before: Row[]) => {
    const d = realDay(...before)
    d.link(before[0], '1')
    await d.unanswered(true, 0)
    d.state.rows = rows
    const job = await runDeletionDay({ ...d.steps, guessed: true })
    expect(d.pending()).toBeNull()
    return [!!job?.unsure, job?.left ?? [], d.calls]
  }
  expect(await guess([noon], nine, noon)).toEqual([false, [], ['jira:1', 'supabase']])
  expect(await guess([noon, late], nine, noon)).toEqual([false, [], ['jira:1', 'supabase']])
  // It can be the day of somebody else, so Jira stays as it is and its issue is named.
  expect(await guess([late], nine, noon)).toEqual([true, ['DEMO-1'], ['supabase']])
  expect(await guess([], nine)).toEqual([true, ['DEMO-1'], ['supabase']])
})
test('every deletion without a team account is found, whatever sign-in it was, and with who noted it', async () => {
  const f = fixture(), by = { mark: 'd1', user: 'dana.example' }
  const store = { ...f.steps.store, get length() { return f.map.size }, key: (i: number) => [...f.map.keys()][i] ?? null, clear() {} } as Storage
  f.state.deny = '1'
  for (const [owner, date] of [[hrsOwner('one'), '2026-11-11'], [hrsOwner('two'), '2026-11-12'], [f.steps.owner, '2026-11-13']] as const) {
    f.state.hash = 'before'
    await expect(runDeletionDay({ ...f.steps, owner, date, by }, f.selection)).rejects.toThrow(/Jira deletion not confirmed/)
  }
  f.map.set('hrs.personal-delete.v1:session-three:0:2026-11-14', '{')
  expect(signInDeletes(store).map(job => [job.profileId, job.date, job.by])).toEqual([['session-one', '2026-11-11', by], ['session-two', '2026-11-12', by]])
})
test('Settings says that the report is still there, and nothing waits any more', async () => {
  for (const more of [[], [late]]) {
    const d = realDay(nine, noon)
    d.link(nine, '1')
    await d.unanswered(false, 0)
    d.state.rows = [...d.state.rows, ...more]
    await expect(d.check()).rejects.toThrow(/delete the same reports again/)
    expect(d.pending()).toBeNull()
    expect(d.calls).toEqual([])
  }
})
test('the Jira worklog of a report that still exists is never deleted', async () => {
  // Edited in the app after the unanswered deletion: the changed report has the same worklog.
  const edited = realDay(nine, noon)
  edited.link(nine, '1')
  await edited.unanswered(false, 0)
  edited.state.rows = [edited.link(row(101, '09:00', '11:00'), '1'), noon]
  await expect(edited.check()).rejects.toThrow(/delete the same reports again/)
  // Moved to another task, and Jira still waits for it.
  const moved = realDay(nine, noon)
  moved.link(nine, '1')
  await moved.unanswered(false, 0)
  Object.assign(moved.state, { rows: [row(104, '16:00', '17:00'), noon], changing: ['1'] })
  await expect(moved.check()).rejects.toThrow(/delete the same reports again/)
  // Changed on the website, to another length or to another task: nobody knows whether it is the same report.
  for (const [name, now] of [['length', row(101, '09:00', '11:00')], ['task', row(104, '09:00', '10:00')], ['hours', { ...nine, taskId: 104, from: '', to: '' }]] as const) {
    const d = realDay(nine, noon)
    d.link(nine, '1')
    await d.unanswered(false, 0)
    d.state.rows = [now, noon]
    expect(await d.check(), name).toMatchObject({ unsure: true, left: ['DEMO-1'], targets: [] })
    const next = realDay(nine, noon)
    next.link(nine, '1')
    await next.unanswered(false, 0)
    next.state.rows = [now, noon]
    expect(await next.remove(1), name).toMatchObject({ left: ['DEMO-1'] })
    expect([...d.calls, ...next.calls], name).toEqual(['supabase', 'ended:', 'hrs', 'supabase'])
    for (const day of [d, next]) expect(day.pending()).toBeNull()
  }
  expect([...edited.calls, ...moved.calls]).toEqual([])
})
test('the same report once more is not taken for the deleted one', async () => {
  // HRS held it twice and one was deleted.
  const twice = realDay(nine, { ...nine }, noon)
  await twice.unanswered(true, 0)
  twice.state.rows = [...twice.state.rows, late]
  expect(await twice.check()).toBeTruthy()
  expect(twice.calls).toEqual(['supabase'])
  const both = realDay(nine, { ...nine }, noon)
  await both.unanswered(false, 0)
  both.state.rows = [...both.state.rows, late]
  await expect(both.check()).rejects.toThrow(/delete the same reports again/)
  // Deleted, then logged again with a worklog of its own: only the old worklog goes.
  const again = realDay(nine, noon)
  again.link(nine, '1')
  await again.unanswered(true, 0)
  again.state.rows = [again.link(nine, '2'), noon, late]
  await again.check()
  expect(again.calls).toEqual(['jira:1', 'supabase'])
})
test('a deletion that waits for Jira ends before the next one of the day, or nothing more is deleted', async () => {
  const d = realDay(nine, noon, late)
  d.link(nine, '1')
  d.state.jira = 'JIRA 503: unavailable'
  await expect(d.remove(0)).rejects.toThrow(/Deleted in HRS\. Jira deletion not confirmed/)
  await expect(d.remove(0)).rejects.toThrow(/^Nothing more was deleted.*JIRA 503/)
  expect(d.state.rows).toEqual([noon, late])
  d.state.jira = ''
  await d.remove(0)
  expect(d.state.rows).toEqual([late])
  expect(d.calls).toEqual(['hrs', 'jira:1', 'ended:1', 'hrs', 'supabase'])
  expect(d.pending()).toBeNull()
})
test('a worklog that was changed by hand while the deletion waited stays in Jira, and that is said', async () => {
  const d = realDay(nine, noon)
  d.link(nine, '1')
  d.state.jira = 'fetch failed'
  await expect(d.remove(0)).rejects.toThrow(/Jira deletion not confirmed/)
  // Only a later try has to look at the worklog again.
  const later: boolean[] = []
  const direct = realDay(nine)
  direct.link(nine, '1')
  for (const day of [d, direct])
    Object.assign(day.steps, { deleteJira: async (...[, , , again]: [unknown, string, boolean, boolean]) => { later.push(again); return again ? 'left' : undefined } })
  expect(await d.check()).toMatchObject({ left: ['DEMO-1'], completed: 1 })
  expect(d.pending()).toBeNull()
  expect((await direct.remove(0))?.left).toBeUndefined()
  expect(later).toEqual([true, false])
})
test('a worklog that Jira does not delete for this account stays there by itself, and the rest of the deletion ends', async () => {
  for (const no of ['JIRA_WORKLOG_DELETE_PERMISSION_REQUIRED: TEST-2', 'JIRA 403: {"errorMessages":["no"]}', 'JIRA 404: gone']) {
    const f = fixture()
    const steps = { ...f.steps, deleteJira: async ({ worklogId }: { worklogId: string }) => { f.calls.push('jira:' + worklogId); if (worklogId === '1') throw Error(no) } }
    // Supabase still follows, and the links of both reports go.
    expect(await runDeletionDay(steps, f.selection), no).toMatchObject({ left: ['TEST-2'], targets: [{ worklogId: '1' }, { worklogId: '2' }] })
    expect(f.calls, no).toEqual(['hrs', 'jira:1', 'jira:2', 'supabase'])
    expect(f.pending()).toBeNull()
  }
})
test('what Jira can still do later is never given up', async () => {
  for (const wait of ['fetch failed', 'JIRA_AUTH_REQUIRED', 'JIRA 401: no', 'JIRA 429: busy', 'JIRA 503: down', 'Reconnect the original Jira account.', 'JIRA_DELETE_UNCERTAIN: Verify the result before retrying.']) {
    const f = fixture(), steps = { ...f.steps, deleteJira: async () => { throw Error(wait) } }
    await expect(runDeletionDay(steps, f.selection)).rejects.toThrow(/Jira deletion not confirmed for TEST-2/)
    for (let i = 0; i < 3; i++) await expect(runDeletionDay(steps)).rejects.toThrow(/Jira deletion not confirmed/)
    expect(f.pending(), wait).toMatchObject({ phase: 'hrs-confirmed', completed: 0 })
    await runDeletionDay(f.steps)
    expect(f.calls, wait).toEqual(['hrs', 'jira:1', 'jira:2', 'supabase'])
  }
})
test('worklogs of another Jira account can be left there, so that the day is free for the next deletion', async () => {
  const f = fixture(), owner = f.steps.owner, date = f.steps.date
  const steps = { ...f.steps, deleteJira: async ({ worklogId }: { worklogId: string }) => { if (worklogId === '2') throw Error('Reconnect the original Jira account.') } }
  await expect(runDeletionDay(steps, f.selection)).rejects.toThrow(/Jira deletion not confirmed for TEST-2.*Reconnect/)
  leaveJiraTargets(f.steps.store, { profileId: 'other', employeeId: 99 }, date)
  expect(f.pending()?.phase).toBe('hrs-confirmed')
  leaveJiraTargets(f.steps.store, owner, date)
  // Supabase still follows, and the links of both reports go.
  expect(await runDeletionDay(steps)).toMatchObject({ left: ['TEST-2'], targets: [{ worklogId: '1' }, { worklogId: '2' }] })
  expect(f.pending()).toBeNull()
  // Nobody knows yet whether HRS deleted anything: this cannot be skipped.
  const lost = fixture()
  lost.state.failHrs = true
  await expect(runDeletionDay(lost.steps, lost.selection)).rejects.toThrow(/HRS deletion not confirmed/)
  leaveJiraTargets(lost.steps.store, lost.steps.owner, date)
  expect(lost.pending()?.phase).toBe('hrs-sent')
})
test('what Jira keeps, and the links that go with the report, outlive an unanswered deletion', async () => {
  const f = fixture(), loose = [{ issueKey: 'TEST-3', worklogId: '3', loggedAt: 'then' }]
  f.state.failHrs = true
  await expect(runDeletionDay(f.steps, { ...f.selection, resolveJira: async () => ({ account: '', targets: [], left: ['TEST-3'], loose }) })).rejects.toThrow(/HRS deletion not confirmed/)
  f.state.hash = 'after'
  expect(await runDeletionDay(f.steps)).toMatchObject({ left: ['TEST-3'], loose, targets: [] })
  expect(f.pending()).toBeNull()
})
test('a report that was logged again after its deletion is deleted again, not only in Supabase', async () => {
  const d = realDay(nine, noon)
  const team = d.steps.reconcile
  d.steps.reconcile = async () => { throw Error('fetch failed') }
  await expect(d.remove(0)).rejects.toThrow(/Not in Supabase yet/)
  d.steps.reconcile = team
  d.state.rows = [nine, noon]
  await d.remove(0)
  expect(d.state.rows).toEqual([noon])
  expect(d.calls).toEqual(['hrs', 'ended:', 'hrs', 'supabase'])
})
test('an unanswered deletion of version 1.0.30 is judged by the whole day and by its worklogs', async () => {
  const old = async (d: ReturnType<typeof realDay>) => {
    await d.unanswered(false, 0)
    const [[key, value]] = d.map
    const { removed, kept, ...job } = JSON.parse(value)
    d.map.set(key, JSON.stringify(job))
  }
  const there = realDay(nine, noon)
  there.link(nine, '1')
  await old(there)
  there.state.rows = [...there.state.rows, late]
  await there.remove(1)
  expect(there.calls).toEqual(['hrs', 'supabase'])
  const gone = realDay(nine, noon)
  gone.link(nine, '1')
  await old(gone)
  gone.state.rows = [noon, late]
  expect(await gone.check()).toMatchObject({ unsure: true, left: ['DEMO-1'] })
  expect(gone.calls).toEqual(['supabase'])
})
test('Supabase repair after restart is account scoped and repeats neither HRS nor Jira', async () => {
  const f = fixture()
  f.state.failDb = true
  await expect(runDeletionDay(f.steps,f.selection)).rejects.toThrow(/Not in Supabase yet/)
  expect(f.pending()?.phase).toBe('supabase')
  await runDeletionDay({...f.steps, owner: {profileId:'other',employeeId:99}})
  f.state.wrongAccount = true
  await expect(runDeletionDay(f.steps)).rejects.toThrow(/Wrong employee/)
  f.state.failDb = f.state.wrongAccount = false
  await runDeletionDay(f.steps)
  expect(f.calls).toEqual(['hrs','jira:1','jira:2','supabase','supabase'])
})
test('lost Jira response flags only the uncertain ID on the next try', async () => {
  const f = fixture()
  const steps = { ...f.steps, deleteJira: async ({worklogId}: {worklogId: string}, account: string, uncertain: boolean) => {
    expect(account).toBe('jira/fixture')
    f.calls.push(worklogId + ':' + uncertain)
    if (!uncertain && worklogId === '1') throw Error('JIRA_DELETE_UNCERTAIN')
  }}
  await expect(runDeletionDay(steps, f.selection)).rejects.toThrow(/Deleted in HRS/)
  await runDeletionDay(steps)
  expect(f.calls).toEqual(['hrs','1:false','1:true','2:false','supabase'])
})
test('concurrent change while verifying links sends no writes and does not lock the day', async () => {
  const f = fixture()
  const selection = { ...f.selection, resolveJira: async () => { f.state.hash = 'other'; return f.selection.resolveJira() } }
  await expect(runDeletionDay(f.steps, selection)).rejects.toThrow(/changed/)
  expect(f.pending()).toBeNull()
  expect(f.calls).toEqual([])
})
test('a crash after remote success persists the exact uncertain ID for restart verification', async () => {
  const f = fixture()
  const interrupted = { ...f.steps, store: { ...f.steps.store, setItem: (key: string, value: string) => {
    if (JSON.parse(value).completed === 1) throw Error('lost local receipt')
    f.steps.store.setItem(key, value)
  }} }
  await expect(runDeletionDay(interrupted, f.selection)).rejects.toThrow(/lost local receipt/)
  expect(f.pending()?.uncertain).toBe(0)
  await runDeletionDay({ ...f.steps, deleteJira: async ({worklogId}, _, retry) => {
    f.calls.push((retry ? 'verify:' : 'jira:') + worklogId)
  } })
  expect(f.calls).toEqual(['hrs','jira:1','verify:1','jira:2','supabase'])
})
test('a target missing the verified author stops before HRS', async () => {
  const f = fixture()
  await expect(runDeletionDay(f.steps, { ...f.selection, resolveJira: async () => ({
    account:'jira/fixture', targets: [{ issueKey:'TEST-2', worklogId:'7' }]
  }) })).rejects.toThrow(/verify/)
  expect(f.calls).toEqual([])
})
test('stale days, duplicate Jira targets and failed durable storage never start a deletion', async () => {
  const f = fixture()
  f.state.hash = 'changed'
  await expect(runDeletionDay(f.steps,f.selection)).rejects.toThrow(/changed/)
  f.state.hash = 'before'
  await expect(runDeletionDay(f.steps,{...f.selection,resolveJira: async () => ({
    account:'', targets: Array(2).fill({issueKey:'TEST-1',worklogId:'2'}) })})).rejects.toThrow(/same Jira/)
  await expect(runDeletionDay({...f.steps,store:{...f.steps.store,setItem: () => { throw Error('storage full') }}},f.selection)).rejects.toThrow(/storage full/)
  expect(f.calls).toEqual([])
})
test('rows with otherwise identical reports have distinct selection keys and day fingerprints', async () => {
  const a = { dateKey:'2026-11-11',dayIndex:0,taskId:1,hours_HHMM:'01:00',comment:'same',from:'09:00',to:'10:00' }
  const b = {...a,dayIndex:1,from:'11:00',to:'12:00'}
  expect(deletionSelectionKey(a)).not.toBe(deletionSelectionKey(b))
  expect(await dayFingerprint([a,b])).not.toBe(await dayFingerprint([b,a]))
})
