import { expect, test } from '@playwright/test'
import { addOnly, hasPendingMove, jiraSideOf, keepOldWorklog, leaveJiraEdit, linkKeeper, pendingJiraEdits, queueJiraEdit, runJiraMove, withJiraLoggedEntryAliases, type JiraMove, type PendingJiraEdit } from '../../src/jiraLinks'
import { isTheirs } from '../../src/people'
import { jiraRefused } from '../../src/settingsWords'
import { refused } from '../../src/waiting'

// A report went to another customer: one worklog is added to the new issue, and then the old one leaves its issue.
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

const NO = 'JIRA 403: {"errorMessages":["You do not have the permission"]}'

type Fault = 'refuse' | 'lose' | 'before'
async function setup(move: Partial<JiraMove> = {}, more: Partial<PendingJiraEdit> = {}) {
  const store = storage(), sent: string[] = [], links: string[] = []
  const jira = { logs: [{ id: '9', issue: 'OLD-1', started, seconds: 3600, comment: 'Prepared slides' }], faults: [] as (Fault | null)[], day: [report] as object[], linked: undefined as string | undefined, locked: false, hidden: '' }
  const edit = await queueJiraEdit(store, { issueKey: 'OLD-1', worklogId: '9', owner: 'me', date, expectedAccount: 'account', seconds: 3600, comment: 'Prepared slides',
    move: { issue: 'NEW-2', started, step: 'delete', row: report, ...move }, ...more })
  const step = () => { const now = pendingJiraEdits(store, 'me')[0]?.move; return now ? [now.step, now.copy].filter(Boolean).join(' ') : 'done' }
  // 'before' = the connection breaks before Jira sees the call, 'lose' = after Jira did it.
  const call = (name: string, work: () => void) => {
    sent.push(name + ' ' + step())
    const fault = jira.faults.shift()
    if (fault === 'refuse') throw Error(NO)
    if (fault !== 'before') work()
    if (fault) throw Error(/^(delete|take)/.test(name) ? LOST : 'socket hang up')
  }
  const run = (confirmed = false) => runJiraMove(store, pendingJiraEdits(store, 'me')[0] ?? edit, {
    there: async ({ issueKey, worklogId }) => {
      if (jira.locked) throw Error('JIRA_WORKLOG_DELETE_PERMISSION_REQUIRED: ' + issueKey)
      return jira.logs.some(log => log.id === worklogId)
    },
    remove: async ({ issueKey, worklogId, retryUncertain }) => {
      call(`delete ${issueKey}/${worklogId}${retryUncertain ? ' again' : ''}`, () => { jira.logs = jira.logs.filter(log => log.id !== worklogId) })
      return true
    },
    back: async ({ issueKey, worklogId }) => {
      call(`take back ${issueKey}/${worklogId}`, () => { jira.logs = jira.logs.filter(log => log.id !== worklogId) })
      return true
    },
    // A link whose worklog is gone counts for nothing.
    linked: async () => links.some(link => link.endsWith('/' + jira.linked)) && !jira.logs.some(log => log.id === jira.linked) ? undefined : jira.linked,
    day: async () => jira.day as (typeof report)[],
    own: async issue => {
      if (jira.hidden === issue) throw Error('JIRA 404: {"errorMessages":["Issue does not exist"]}')
      return jira.logs.filter(log => log.issue === issue && !links.includes(issue + '/' + log.id))
    },
    add: async ({ issueKey, ...log }) => {
      const id = String(10 + sent.length)
      call('add ' + issueKey, () => { jira.logs.push({ id, issue: issueKey, ...log }) })
      return id
    },
    link: async ({ issueKey, worklogId }) => { links.push(issueKey + '/' + worklogId); jira.linked = worklogId }
  }, confirmed)
  /** It is given up: what a person reads then. */
  const leave = (reason = NO) => jiraRefused(leaveJiraEdit(store, pendingJiraEdits(store, 'me')[0]), reason)
  return { store, edit, jira, sent, links, run, step, leave, at: () => jira.logs.map(log => log.issue) }
}

test('one worklog is added and linked, then the old one is deleted; each step is stored before it is sent', async () => {
  const x = await setup()
  await x.run(true)
  expect(x.sent).toEqual(['add NEW-2 delete sent', 'delete OLD-1/9 deleting there'])
  expect(x.jira.logs).toEqual([{ id: '10', issue: 'NEW-2', started, seconds: 3600, comment: 'Prepared slides' }])
  expect(x.links).toEqual(['NEW-2/10'])
  expect(x.step()).toBe('done')
  // A finished move cannot run again from an old copy.
  await expect(x.run()).rejects.toThrow(/replaced/)
  expect(x.sent).toHaveLength(2)
})

test('what the new issue refuses leaves the old worklog as it is, and that is what is said', async () => {
  for (const [reason, words] of [
    [NO, 'This Jira account may not change it.'],
    ['JIRA 404: {"errorMessages":["Issue does not exist"]}', 'Jira does not have this work item or worklog any more.'],
    ['JIRA 400: {"errors":{"timeLogged":"Time tracking is off."}}', 'Jira refused it: Time tracking is off.']
  ]) {
    const x = await setup()
    x.jira.faults = ['refuse']
    await expect(x.run(true)).rejects.toThrow(/403/)
    expect([x.step(), x.at(), x.links]).toEqual(['delete refused', ['OLD-1'], []])
    expect(x.leave(reason)).toBe(`Jira OLD-1 stays as it is, because Jira NEW-2 did not take the hours. ${words}`)
    expect([x.step(), x.at()]).toEqual(['done', ['OLD-1']])
  }
  // Jira said no because the whole site was switched off. The change waited, and the next try is a first one.
  const later = await setup()
  later.jira.faults = ['refuse']
  await expect(later.run(true)).rejects.toThrow(/403/)
  await later.run()
  expect([later.at(), later.step(), later.sent]).toEqual([['NEW-2'], 'done', ['add NEW-2 delete sent', 'add NEW-2 delete sent', 'delete OLD-1/9 deleting there']])
})

test('where the old worklog may not be deleted none is added, so the hours do not count twice', async () => {
  const x = await setup()
  x.jira.locked = true
  await expect(x.run(true)).rejects.toThrow(/PERMISSION_REQUIRED/)
  expect([x.sent, x.at(), x.step()]).toEqual([[], ['OLD-1'], 'delete'])
  expect(x.leave('JIRA_WORKLOG_DELETE_PERMISSION_REQUIRED: OLD-1')).toBe('Jira OLD-1 stays as it is. This Jira account may not change it.')
})

test('an old issue that refuses the deletion only when it is asked keeps the hours, and the new worklog is taken back', async () => {
  const CLOSED = 'JIRA 400: {"errorMessages":["You can not edit the issue as it is in a non-editable workflow state."]}'
  const sent = ['add NEW-2 delete sent', 'delete OLD-1/9 deleting there', 'take back NEW-2/10 delete back']
  const x = await setup()
  x.jira.faults = [null, 'refuse']
  await expect(x.run(true)).rejects.toThrow(/403/)
  expect([x.sent, x.at(), x.links, x.step()]).toEqual([sent, ['OLD-1'], ['NEW-2/10', 'OLD-1/9'], 'delete kept'])
  expect(x.leave(CLOSED)).toBe('Jira OLD-1 stays as it is, because these hours cannot be deleted there. Jira refused it: You can not edit the issue as it is in a non-editable workflow state.')
  // Jira was away in between: the change waits, and the next try ends in the same way.
  for (const fault of ['before', 'lose'] as const) {
    const away = await setup()
    away.jira.faults = [null, 'refuse', fault]
    await expect(away.run(true)).rejects.toThrow(/UNCERTAIN/)
    // From here on the old one is never deleted, also if Jira would do it now: the new one can be gone.
    expect(away.step(), fault).toBe('delete back')
    await expect(away.run()).rejects.toThrow(/403/)
    expect([away.at(), away.links.at(-1), away.step()], fault).toEqual([['OLD-1'], 'OLD-1/9', 'delete kept'])
  }
  // The same when the new worklog came on an earlier try.
  const later = await setup()
  later.jira.faults = [null, 'before', 'refuse']
  await expect(later.run(true)).rejects.toThrow(/UNCERTAIN/)
  await expect(later.run()).rejects.toThrow(/403/)
  expect([later.at(), later.step()]).toEqual([['OLD-1'], 'delete kept'])
  // The old one went, but the answer was lost, and now Jira refuses: the new one is the only one and is never taken back.
  for (const locked of [false, true]) {
    const only = await setup()
    only.jira.faults = [null, 'lose', 'refuse']
    await expect(only.run(true)).rejects.toThrow(/UNCERTAIN/)
    only.jira.locked = locked
    await expect(only.run()).rejects.toThrow(/403/)
    expect([only.at(), only.links, only.step()]).toEqual([['NEW-2'], ['NEW-2/10'], 'deleting there'])
  }
  // Neither of them goes: both are named.
  const both = await setup()
  both.jira.faults = [null, 'refuse', 'refuse']
  await expect(both.run(true)).rejects.toThrow(/403/)
  expect([both.sent, both.at(), both.links, both.step()]).toEqual([sent, ['OLD-1', 'NEW-2'], ['NEW-2/10'], 'delete there'])
  expect(both.leave()).toBe('Jira NEW-2 has these hours now. Jira OLD-1 may still have them, too. This Jira account may not change it.')
})

test('a lost answer to the deletion is sent as a repeat, and nothing is added a second time', async () => {
  for (const fault of ['lose', 'before'] as const) {
    const x = await setup()
    x.jira.faults = [null, fault]
    await expect(x.run(true)).rejects.toThrow(/UNCERTAIN/)
    expect(x.step()).toBe('deleting there')
    // Also after a second lost answer it stays a repeat.
    x.jira.faults = ['before']
    await expect(x.run()).rejects.toThrow(/UNCERTAIN/)
    expect(x.step()).toBe('deleting there')
    await x.run()
    expect(x.sent).toEqual(['add NEW-2 delete sent', 'delete OLD-1/9 deleting there', 'delete OLD-1/9 again deleting there', 'delete OLD-1/9 again deleting there'])
    expect([x.at(), x.step()]).toEqual([['NEW-2'], 'done'])
  }
})

test('after a lost answer to the add, a worklog that arrived is taken over instead of added twice', async () => {
  const arrived = await setup()
  arrived.jira.faults = ['lose']
  await expect(arrived.run(true)).rejects.toThrow(/hang up/)
  expect([arrived.step(), arrived.at()]).toEqual(['delete sent', ['OLD-1', 'NEW-2']])
  await arrived.run()
  expect(arrived.sent).toEqual(['add NEW-2 delete sent', 'delete OLD-1/9 deleting there'])
  expect([arrived.at(), arrived.links, arrived.step()]).toEqual([['NEW-2'], ['NEW-2/10'], 'done'])

  // It did not arrive: only then it is sent again. A worklog that differs, or belongs to another report, is not it.
  const missing = await setup()
  missing.jira.faults = ['before']
  await expect(missing.run(true)).rejects.toThrow(/hang up/)
  missing.links.push('NEW-2/77')
  missing.jira.logs.push({ id: '76', issue: 'NEW-2', started: date + 'T11:00:00.000+0200', seconds: 1800, comment: 'Prepared slides' }, { id: '77', issue: 'NEW-2', started, seconds: 3600, comment: 'Prepared slides' })
  await missing.run()
  expect(missing.sent).toEqual(['add NEW-2 delete sent', 'add NEW-2 delete sent', 'delete OLD-1/9 deleting there'])
  expect(missing.jira.logs.map(log => log.id)).toEqual(['76', '77', '11'])

  // Nobody knows whether it arrived, and now the issue cannot be read: both are named.
  const unknown = await setup()
  unknown.jira.faults = ['before']
  await expect(unknown.run(true)).rejects.toThrow(/hang up/)
  expect(unknown.leave()).toBe('Jira OLD-1 stays as it is. Jira NEW-2 may have these hours, too. This Jira account may not change it.')
})

test('a move that an older version left half done comes to its end', async () => {
  // That version deleted first. Its deletion got no answer: the worklog is there, or it is gone.
  for (const there of [true, false]) {
    const x = await setup({ step: 'deleting' })
    if (!there) x.jira.logs = []
    await x.run()
    expect([x.at(), x.links, x.step()]).toEqual([['NEW-2'], ['NEW-2/10'], 'done'])
    expect(x.sent).toEqual(there ? ['add NEW-2 deleting sent', 'delete OLD-1/9 again deleting there'] : ['add NEW-2 adding'])
  }
  // The old worklog was deleted already, and the new one was not sent yet, or its answer was lost.
  for (const step of ['add', 'adding'] as const) for (const arrived of step === 'adding' ? [true, false] : [false]) {
    const x = await setup({ step })
    x.jira.logs = arrived ? [{ id: '12', issue: 'NEW-2', started, seconds: 3600, comment: 'Prepared slides' }] : []
    await x.run()
    expect([x.at(), x.sent, x.step()]).toEqual([['NEW-2'], arrived ? [] : ['add NEW-2 adding'], 'done'])
  }
  // The new issue refuses it. The old worklog cannot be brought back, so nobody is told that it stays.
  for (const step of ['add', 'adding'] as const) {
    const x = await setup({ step })
    x.jira.logs = []
    x.jira.faults = ['refuse']
    await expect(x.run()).rejects.toThrow(/403/)
    expect(x.leave()).toBe('Jira OLD-1 no longer has these hours, and Jira NEW-2 did not take them. This Jira account may not change it. Add them in Jira yourself.')
  }
  const gone = await setup({ step: 'deleting' })
  gone.jira.logs = []
  gone.jira.faults = ['refuse']
  await expect(gone.run()).rejects.toThrow(/403/)
  expect(gone.leave()).toContain('Jira OLD-1 no longer has these hours, and Jira NEW-2 did not take them.')
})

test('a report that is another one in HRS by now: nothing is added or deleted on a guess, and it is said', async () => {
  const CHANGED = 'because this report was changed in HRS since.'
  const x = await setup()
  x.jira.faults = ['before']
  await expect(x.run(true)).rejects.toThrow(/hang up/)
  x.jira.day = [{ ...report, from: '13:00', to: '14:00' }]
  const why = await x.run().catch(String) as string
  expect([refused(why), x.at(), x.step(), x.sent.length]).toEqual([true, ['OLD-1'], 'delete sent', 1])
  expect(x.leave(why)).toBe(`Jira NEW-2 may not have the right hours, ${CHANGED} Jira OLD-1 stays as it is. Look at both in Jira yourself.`)
  // An older version began with the deletion, and its answer was lost.
  const half = await setup({ step: 'deleting' })
  half.jira.day = []
  expect(half.leave(await half.run().catch(String) as string)).toBe(`Jira NEW-2 may not have the right hours, ${CHANGED} Jira OLD-1 may still have them. Look at both in Jira yourself.`)
  // The old worklog is gone already, or there never was one.
  for (const more of [{}, { issueKey: 'NEW-2', worklogId: addOnly(date, report) }]) {
    const one = await setup({ step: 'add' }, more)
    one.jira.logs = []
    one.jira.day = []
    const reason = await one.run().catch(String) as string
    expect([one.sent, jiraRefused(leaveJiraEdit(one.store, pendingJiraEdits(one.store, 'me')[0]), reason, ['Tue 15 Dec 09:00'])]).toEqual([[], `Jira NEW-2 may not have the right hours for Tue 15 Dec 09:00, ${CHANGED} Look there yourself.`])
  }
  // HRS may have kept only the hours, and then it shows them without times or from midnight on. It writes blanks in its own way, too. That is still the report.
  for (const shown of [{ from: '', to: '' }, { from: '00:00', to: '01:00' }, { comment: 'Prepared  slides ' }]) {
    const hourly = await setup()
    hourly.jira.faults = ['before']
    await expect(hourly.run(true)).rejects.toThrow()
    hourly.jira.day = [{ ...report, ...shown }]
    await hourly.run()
    expect(hourly.at()).toEqual(['NEW-2'])
    expect(hasPendingMove((await setup()).store, 'me', date, { ...report, ...shown })).toBe(true)
  }
  // From midnight on with other hours is another report.
  const other = await setup({ step: 'add' })
  other.jira.day = [{ ...report, hours_HHMM: '02:00', from: '00:00', to: '02:00' }]
  await expect(other.run()).rejects.toThrow('JIRA_REPORT_CHANGED')
})

test('a new work item that is gone by now is named, and the old one keeps the hours', async () => {
  const x = await setup()
  x.jira.hidden = 'NEW-2'
  const why = await x.run().catch(String) as string
  expect([x.sent, x.at(), x.step()]).toEqual([[], ['OLD-1'], 'delete refused'])
  expect(x.leave(why)).toBe('Jira OLD-1 stays as it is, because Jira NEW-2 did not take the hours. Jira does not have this work item or worklog any more.')
})

test('hours that the person added in Jira while the change waited are not added a second time', async () => {
  const mine = (more: object = {}) => ({ id: '50', issue: 'NEW-2', started, seconds: 3600, comment: 'Prepared slides', ...more }), at = (time: string) => date + `T${time}:00.000+0200`
  for (const step of ['add', 'adding', 'delete'] as const) {
    // The very same: it is the one of this report.
    const same = await setup({ step })
    same.jira.logs = step === 'delete' ? [...same.jira.logs, mine()] : [mine()]
    await same.run()
    expect([same.jira.logs.map(log => log.id), same.links, same.step()], step).toEqual([['50'], ['NEW-2/50'], 'done'])
    // Nearly the same: only the person knows, so nothing is added and nothing is deleted.
    for (const other of [{ comment: '' }, { started: at('14:00'), comment: '' }, { seconds: 1800 }]) {
      const near = await setup({ step })
      near.jira.logs = step === 'delete' ? [...near.jira.logs, mine(other)] : [mine(other)]
      const before = near.at(), why = await near.run().catch(String) as string
      expect([refused(why), near.sent, near.at()], step).toEqual([true, [], before])
      expect(near.leave(why)).toBe('Jira NEW-2 already has hours that may be this report, so nothing was added. ' + (step === 'delete' ? 'Jira OLD-1 stays as it is. Look at both in Jira yourself.' : 'Look there yourself.'))
    }
  }
  // What was typed stands for one report. The next one with as many hours goes to Jira.
  const first = await setup({ step: 'adding' }, { issueKey: 'NEW-2', worklogId: addOnly(date, report) })
  first.jira.logs = [mine({ started: at('15:20'), comment: '' })]
  first.jira.day = [report, { ...report, from: '10:00', to: '11:00' }]
  await expect(first.run()).rejects.toThrow('JIRA_HAS_HOURS')
  expect(first.links).toEqual(['NEW-2/50'])
  leaveJiraEdit(first.store, pendingJiraEdits(first.store, 'me')[0])
  const row = { ...report, from: '10:00', to: '11:00' }
  first.jira.linked = undefined
  await queueJiraEdit(first.store, { issueKey: 'NEW-2', worklogId: addOnly(date, row), owner: 'me', date, expectedAccount: 'account', seconds: 3600, comment: report.comment, move: { issue: 'NEW-2', started: at('10:00'), step: 'adding', row } })
  await first.run()
  expect([first.at(), first.step()]).toEqual([['NEW-2', 'NEW-2'], 'done'])
  // What plainly says another report of this day is not it, also at the same time or when HRS keeps only the hours.
  for (const review of [{ from: '09:00', to: '10:00' }, { from: '', to: '' }]) {
    const both = await setup({ step: 'add' })
    both.jira.day = [report, { ...report, taskId: 104, comment: 'Review [HRS-PM:7]', ...review }]
    both.jira.logs = [mine({ comment: 'Review' })]
    await both.run()
    expect(both.at()).toEqual(['NEW-2', 'NEW-2'])
  }
  // Words that fit both reports may mean this one.
  const alike = await setup({ step: 'adding' }, { issueKey: 'NEW-2', worklogId: addOnly(date, report), comment: 'Sprint work - API' })
  alike.jira.day = [report, { ...report, comment: 'Sprint work - UI', from: '14:00', to: '15:00' }]
  alike.jira.logs = [mine({ comment: 'Sprint work' })]
  await expect(alike.run()).rejects.toThrow('JIRA_HAS_HOURS')
  expect(alike.at()).toEqual(['NEW-2'])
  // Both were typed by hand, the later one first. The one at the very time is the one of this report, and the other one is left for the next.
  const two = await setup({ step: 'adding' }, { issueKey: 'NEW-2', worklogId: addOnly(date, report) })
  two.jira.day = [report, { ...report, from: '10:00', to: '11:00' }]
  two.jira.logs = [mine({ started: at('15:20'), comment: '' }), mine({ id: '51', comment: '' })]
  await expect(two.run()).rejects.toThrow('JIRA_HAS_HOURS')
  expect(two.links).toEqual(['NEW-2/51'])
  // The clock is the one of the report, wherever the computer is now: 02:00 on the next day in Tokyo is still this day.
  const away = await setup({ step: 'add' })
  away.jira.logs = [mine({ started: '2026-12-16T02:00:00.000+0900', comment: '' })]
  await expect(away.run()).rejects.toThrow('JIRA_HAS_HOURS')
  // Another day, other hours, or the worklog of another report of this day is none of it.
  const x = await setup({ step: 'add' })
  x.jira.day = [report, { ...report, comment: 'Review', from: '14:00', to: '15:00' }]
  x.jira.logs = [mine({ id: '51', started: '2026-12-14T09:00:00.000+0200' }), mine({ id: '52', started: at('12:00'), seconds: 1800 }), mine({ id: '53', started: at('14:00'), comment: 'Review' })]
  await x.run()
  expect([x.sent, x.step()]).toEqual([['add NEW-2 adding'], 'done'])
  // Right after the save nobody had the time for that, so Jira is not asked.
  const now = await setup()
  now.jira.logs.push(mine({ comment: '' }))
  await now.run(true)
  expect(now.at()).toEqual(['NEW-2', 'NEW-2'])
})

test('a report that was deleted and logged again has its worklog already, so the change that waited adds no second one', async () => {
  const x = await setup()
  x.jira.faults = ['before']
  await expect(x.run(true)).rejects.toThrow(/hang up/)
  x.jira.linked = '77'
  await x.run()
  expect([x.at(), x.step(), x.sent]).toEqual([[], 'done', ['add NEW-2 delete sent', 'delete OLD-1/9 deleting sent']])
})

test('the old worklog is never taken for the new one, also when the list of links still names it', async () => {
  // Two shared tasks of one HRS task: the link has the same key before and after the move. Its removal could not be stored, and Jira was away.
  const x = await setup()
  x.jira.faults = ['before']
  await expect(x.run(true)).rejects.toThrow(/hang up/)
  x.jira.linked = '9'
  await x.run()
  expect(x.sent).toEqual(['add NEW-2 delete sent', 'add NEW-2 delete sent', 'delete OLD-1/9 deleting there'])
  expect([x.at(), x.links, x.step()]).toEqual([['NEW-2'], ['NEW-2/11'], 'done'])
})

test('a report whose move was refused still has its old worklog, so its hours count once after the next change and not at all after a deletion', async () => {
  const x = await setup()
  x.jira.faults = ['refuse']
  await expect(x.run(true)).rejects.toThrow(/403/)
  const links = keepOldWorklog({}, leaveJiraEdit(x.store, pendingJiraEdits(x.store, 'me')[0]))
  // The next change looks for it with the issue of the task where the report is now.
  const { target } = await jiraSideOf(report, date, { links, others: [], changing: [], issue: 'NEW-2', said: { started, seconds: 3600, comment: report.comment } },
    { issue: async key => x.jira.logs.filter(log => log.issue === key).map(log => ({ ...log, authorId: 'me' })) })
  // Back on its old task this one is updated, and a deletion takes it out.
  expect(target).toMatchObject({ issueKey: 'OLD-1', worklogId: '9' })
  const row = { ...report, taskId: 104 }
  x.jira.day = [row]
  await queueJiraEdit(x.store, { ...target!, owner: 'me', date, expectedAccount: 'account', seconds: 3600, comment: report.comment, move: { issue: 'NEW-3', started, step: 'delete', row } })
  await x.run(true)
  expect(x.at()).toEqual(['NEW-3'])
})

test('a report gets its old worklog back only where that may still be there and nothing took its place', async () => {
  const { edit } = await setup(), link = (worklogId: string) => ({ issueKey: 'NEW-2', worklogId, loggedAt: 'now' })
  const kept = (move: Partial<JiraMove>, links = {}) => [...new Set(Object.values(keepOldWorklog(links, { ...edit, move: { ...edit.move!, ...move } })).map(link => link.worklogId))]
  for (const move of [{}, { issue: null }, { copy: 'refused' }, { copy: 'sent' }, { step: 'deleting' }] as const) expect(kept(move)).toEqual(['9'])
  for (const move of [{ step: 'add' }, { step: 'adding' }] as const) expect(kept(move)).toEqual([])
  expect(kept({ copy: 'there' }, withJiraLoggedEntryAliases({}, report, date, link('10')))).toEqual(['10'])
  // It was deleted and logged again since.
  expect(kept({}, withJiraLoggedEntryAliases({}, report, date, link('77')))).toEqual(['77'])
  // A report with the same words at another time keeps its own.
  expect(kept({}, withJiraLoggedEntryAliases({}, { ...report, from: '13:00', to: '14:00' }, date, link('12'))).sort()).toEqual(['12', '9'])
  expect(keepOldWorklog({}, { ...edit, move: undefined })).toEqual({})
})

test('of a change that is given up nothing more is sent', async () => {
  const x = await setup()
  x.jira.faults = ['refuse']
  await expect(x.run(true)).rejects.toThrow()
  const [edit] = pendingJiraEdits(x.store, 'me')
  expect(leaveJiraEdit(x.store, edit)).toEqual(edit)
  expect(x.step()).toBe('done')
  expect(() => leaveJiraEdit(x.store, edit)).toThrow(/replaced/)
  await expect(runJiraMove(x.store, edit, {} as never)).rejects.toThrow(/replaced/)
  // Only the words of a worklog had to change, or a new one had to come: the issue is as it was.
  const plain = await queueJiraEdit(x.store, { ...edit, move: undefined })
  expect(jiraRefused(leaveJiraEdit(x.store, plain), NO, ['Tue 15 Dec'])).toBe('Jira OLD-1 stays as it is for Tue 15 Dec. This Jira account may not change it.')
  const only = await setup({ step: 'adding' }, { issueKey: 'NEW-2', worklogId: addOnly(date, report) })
  expect(only.leave()).toBe('Jira NEW-2 stays as it is. This Jira account may not change it.')
  expect(pendingJiraEdits(x.store, 'me')).toEqual([])
})

test('without a new issue the worklog is only deleted; without an old one it is only added', async () => {
  const gone = await setup({ issue: null })
  await gone.run(true)
  expect([gone.sent, gone.at(), gone.step()]).toEqual([['delete OLD-1/9 deleting'], [], 'done'])
  const refused = await setup({ issue: null })
  refused.jira.faults = ['refuse']
  await expect(refused.run(true)).rejects.toThrow(/403/)
  expect([refused.step(), refused.leave()]).toEqual(['delete', 'Jira OLD-1 stays as it is. This Jira account may not change it.'])
  const only = await setup({ step: 'add' }, { issueKey: 'NEW-2', worklogId: addOnly(date, report) })
  await only.run(true)
  expect([only.sent, only.at(), only.links]).toEqual([['add NEW-2 adding'], ['OLD-1', 'NEW-2'], ['NEW-2/10']])
})

test('a report that is saved while a waiting change goes to Jira leaves the link of that change in place', async () => {
  // The file of the links answers a moment later, as the one of the app does.
  let stored = {}, writes = 0
  const moment = () => new Promise(done => setTimeout(done, 1))
  const keep = linkKeeper(async () => { await moment(); return stored }, async links => { await moment(); if (++writes === 2) throw Error('EBUSY'); stored = links })
  const link = (taskId: number) => keep(links => withJiraLoggedEntryAliases(links, { ...report, taskId }, date, { issueKey: 'DEMO-7', worklogId: String(taskId), loggedAt: 'now' }))
  // One of them cannot be written. That is told to whoever asked for it, and the next one brings it along.
  const ends = await Promise.allSettled([link(1), link(2), link(3)])
  expect(ends.map(({ status }) => status)).toEqual(['fulfilled', 'rejected', 'fulfilled'])
  expect([...new Set(Object.values(stored as Record<string, { worklogId: string }>).map(({ worklogId }) => worklogId))]).toEqual(['1', '2', '3'])
})

test('two clicks at once run one move', async () => {
  const x = await setup()
  const results = await Promise.allSettled([x.run(), x.run()])
  expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected'])
  expect(x.sent).toEqual(['add NEW-2 delete sent', 'delete OLD-1/9 deleting there'])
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
  // Every sign-in has its own key. HRS says who it is, whatever became of Supabase and of Jira since.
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
  // Version 1.0.30 noted only the account of Supabase.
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
  // The next day, with Supabase connected, the report was logged again with another work item.
  await queueJiraEdit(store, { ...add, owner: 'team', issueKey: 'NEW-3' }, waiting())
  await queueJiraEdit(store, { ...edit, owner: 'team', seconds: 1800 }, waiting())
  expect(waiting().map(change => [change.owner, change.issueKey, change.worklogId, change.seconds]).sort()).toEqual([
    ['session-old', 'OLD-1', addOnly(date, later), 3600], ['team', 'NEW-3', addOnly(date, report), 3600], ['team', 'OLD-1', '9', 1800]])
  // Nothing of somebody else is replaced.
  await queueJiraEdit(store, { ...edit, owner: 'other' }, [])
  expect(waiting()).toHaveLength(4)
})
