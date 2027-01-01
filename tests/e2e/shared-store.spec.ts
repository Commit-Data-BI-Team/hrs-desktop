import { expect, test } from '@playwright/test'
import { failed } from '../../src/plainWords'
import { computer, DANA, hours, MAYA, NOAM, sent, task, teamServer } from './shared-store'

const ARCHIVED = { archived_at: '2026-12-20T08:00:00Z', status: 'archived', updated_at: '2026-12-20T08:00:00Z' }
const OTHER = '00000000-0000-4000-8000-0000000009ff'

test('a copy that is sent again changes nothing of a task that the team has or had', async () => {
  for (const [who, row, copy] of [
    // Deleted by a manager while the computer of its creator still kept the old copy.
    [DANA, ARCHIVED, {}],
    [MAYA, { ...ARCHIVED, created_by: MAYA.id }, {}],
    // The same Jira issue was shared under another id, then deleted.
    [DANA, ARCHIVED, { id: OTHER }],
    // It is still there, renamed and with another cap, and it may belong to somebody else.
    [DANA, { name: 'Landing page 2027', capped_seconds: 72000 }, {}],
    [NOAM, {}, { id: OTHER }]
  ] as const) {
    const server = teamServer({ shared_fictive_tasks: [task(row)], shared_project_hour_budgets: [hours({ updated_by: MAYA.id })] })
    const before = structuredClone(server.tables), call = await computer(server, who)
    const back = await call('upsertSharedFictiveTask', sent({ name: 'Launch page, old', projectCappedHours: 40, ...copy, repeat: true }))
    expect(server.writes, who.display_name).toEqual([])
    expect(server.tables).toEqual(before)
    // The window learns which task it was and that it is gone, so that it can drop its copy.
    expect(back).toMatchObject({ id: task().id, name: task(row).name, archivedAt: task(row).archived_at, projectCappedHours: 80 })
  }
})

test('a task that was made while the team server was away is shared once', async () => {
  const server = teamServer(), call = await computer(server, DANA), copy = sent({ projectCappedHours: 40, repeat: true })
  expect(await call('upsertSharedFictiveTask', copy)).toMatchObject({ id: copy.id, shared: true, archivedAt: null, projectCappedHours: 40 })
  await call('upsertSharedFictiveTask', copy)
  expect(server.tables.shared_fictive_tasks).toHaveLength(1)
  expect(server.writes.map(([method, table]) => method + ' ' + table)).toEqual(['POST shared_fictive_tasks', 'POST shared_project_hour_budgets'])
  // Two windows at the same moment: the second one gets what the first one made.
  const racing = teamServer(), [one, two] = [await computer(racing, DANA), await computer(racing, NOAM)]
  const made = await Promise.all([one('upsertSharedFictiveTask', copy), two('upsertSharedFictiveTask', { ...copy, id: OTHER })])
  expect(new Set(made.map(item => item.id)).size).toBe(1)
  expect(racing.tables.shared_fictive_tasks).toHaveLength(1)
})

test('a repeated copy never replaces the hours of its project', async () => {
  const server = teamServer({ shared_project_hour_budgets: [hours()] }), call = await computer(server, DANA)
  expect(await call('upsertSharedFictiveTask', sent({ projectCappedHours: 40, repeat: true }))).toMatchObject({ projectCappedHours: 80 })
  expect(server.tables.shared_project_hour_budgets[0].capped_seconds).toBe(80 * 3600)
})

test('a task that could not be saved leaves no hours behind, and hours that were lost come with the repeat', async () => {
  const server = teamServer(), call = await computer(server, DANA), { shared_fictive_tasks: tasks, shared_project_hour_budgets: budgets } = server.tables
  const lose = (table: string) => { server.trouble = request => request.startsWith('POST /rest/v1/' + table)
    ? new Response(JSON.stringify({ code: '57014', message: 'canceling statement due to statement timeout' }), { status: 500, headers: { 'content-type': 'application/json' } }) : undefined }
  lose('shared_fictive_tasks')
  await expect(call('upsertSharedFictiveTask', sent({ projectCappedHours: 40 }))).rejects.toThrow()
  expect([tasks, budgets]).toEqual([[], []])
  // The task is there, only its project got no hours. The window hears that something is missing and sends its copy again.
  lose('shared_project_hour_budgets')
  await expect(call('upsertSharedFictiveTask', sent({ projectCappedHours: 40 }))).rejects.toThrow()
  expect([tasks.length, budgets.length]).toEqual([1, 0])
  server.trouble = null
  for (let turn = 0; turn < 2; turn++) expect(await call('upsertSharedFictiveTask', sent({ name: 'Launch page, old', projectCappedHours: 40, repeat: true }))).toMatchObject({ id: task().id, name: 'Launch page', projectCappedHours: 40 })
  expect(budgets).toEqual([expect.objectContaining({ capped_seconds: 40 * 3600, created_by: DANA.id })])
  expect(tasks).toEqual([expect.objectContaining({ name: 'Launch page' })])
  // A task that was deleted meanwhile brings none.
  const deleted = teamServer({ shared_fictive_tasks: [task(ARCHIVED)] })
  expect(await (await computer(deleted, DANA))('upsertSharedFictiveTask', sent({ projectCappedHours: 40, repeat: true }))).toMatchObject({ archivedAt: ARCHIVED.archived_at, projectCappedHours: null })
  expect(deleted.writes).toEqual([])
})

test('hours that nobody typed are kept only for a project that has none', async () => {
  for (const who of [DANA, NOAM, MAYA]) for (const set of [80, 0, null]) {
    const server = teamServer({ shared_project_hour_budgets: set === null ? [] : [hours({ capped_seconds: set * 3600 })] }), call = await computer(server, who)
    // The window can be older than the hours: it did not know them when it sent its own.
    expect(await call('upsertSharedFictiveTask', sent({ projectCappedHours: 60, projectCapIfNone: true })), `${who.display_name} ${set}`).toMatchObject({ name: 'Launch page', projectCappedHours: set ?? 60 })
    expect(server.tables.shared_project_hour_budgets).toEqual([expect.objectContaining({ capped_seconds: (set ?? 60) * 3600, created_by: set === null ? who.id : DANA.id })])
  }
  // Typed ones of who has set them, or of a manager, hold.
  for (const [who, holds] of [[DANA, 60], [NOAM, 80], [MAYA, 60]] as const) {
    const server = teamServer({ shared_project_hour_budgets: [hours()] })
    expect(await (await computer(server, who))('upsertSharedFictiveTask', sent({ projectCappedHours: 60, projectCapIfNone: false })), who.display_name).toMatchObject({ projectCappedHours: holds })
  }
})

test('a manager changes a shared task and project hours that somebody else made', async () => {
  const server = teamServer({
    shared_fictive_tasks: [task({ capped_seconds: 72000 })], shared_project_hour_budgets: [hours()],
    work_reports: [{ id: 'r1', employee_id: NOAM.employee_id, shared_fictive_task_id: task().id, task_name: 'Launch page', seconds: 3600 }]
  })
  const manager = await computer(server, MAYA)
  expect(await manager('renameSharedFictiveTask', { id: task().id, name: 'Landing page' })).toMatchObject({ name: 'Landing page' })
  expect(server.tables.work_reports[0].task_name).toBe('Landing page')
  // The window of the manager still knows an older cap. Renaming sends the name alone.
  expect(server.tables.shared_fictive_tasks[0]).toMatchObject({ name: 'Landing page', capped_seconds: 72000, created_by: DANA.id })
  expect(await manager('upsertSharedFictiveTask', sent({ id: OTHER, name: 'Landing page 2027', cappedHours: 30, projectCappedHours: 120 })))
    .toMatchObject({ id: task().id, name: 'Landing page 2027', cappedHours: 30, projectCappedHours: 120, createdBy: DANA.id })
  expect(server.tables.shared_project_hour_budgets).toEqual([expect.objectContaining({ capped_seconds: 120 * 3600, created_by: DANA.id, updated_by: MAYA.id })])
})

test('who may not rename a task is told so, and nothing changes', async () => {
  const server = teamServer({ shared_fictive_tasks: [task()] }), before = structuredClone(server.tables)
  await expect((await computer(server, NOAM))('renameSharedFictiveTask', { id: task().id, name: 'Mine now' })).rejects.toThrow('Only the employee who created this shared task or a manager can rename it.')
  expect(server.tables).toEqual(before)
  // The creator may, but not after a colleague has deleted the task: its name does not bring it back.
  Object.assign(server.tables.shared_fictive_tasks[0], ARCHIVED)
  await expect((await computer(server, DANA))('renameSharedFictiveTask', { id: task().id, name: 'Landing page' })).rejects.toThrow('This shared task was deleted meanwhile.')
  expect(server.tables.shared_fictive_tasks[0]).toMatchObject({ name: 'Launch page', ...ARCHIVED })
})

test('a report of an earlier day moves the first day of its shared task back, never forward', async () => {
  const server = teamServer({ shared_fictive_tasks: [task({ created_at: '2026-12-27T22:30:00Z' })] }), first = () => server.tables.shared_fictive_tasks[0].created_at
  const [dana, noam, maya] = [await computer(server, DANA), await computer(server, NOAM), await computer(server, MAYA)]
  const from = (date: string) => ({ id: task().id, date })
  // Noon in Israel, so it is the same day there and everywhere near it. Nothing else of the task is written.
  expect(await dana('startSharedFictiveTask', from('2026-12-20'))).toEqual({ createdAt: '2026-12-20T10:00:00.000Z' })
  expect(server.writes).toEqual([['PATCH', 'shared_fictive_tasks', { created_at: '2026-12-20T10:00:00.000Z' }]])
  expect(server.tables.shared_fictive_tasks[0]).toMatchObject({ name: 'Launch page', capped_seconds: 36000, created_by: DANA.id, archived_at: null })
  // A window that does not know it yet asks for a later day and learns which one holds.
  for (const ask of [dana, noam, maya]) expect(await ask('startSharedFictiveTask', from('2026-12-23'))).toEqual({ createdAt: first() })
  expect(first()).toBe('2026-12-20T10:00:00.000Z')
  await expect(noam('startSharedFictiveTask', from('2026-12-13'))).rejects.toThrow('Only the employee who created this shared task or a manager can count earlier days in it.')
  expect(first()).toBe('2026-12-20T10:00:00.000Z')
  expect(await maya('startSharedFictiveTask', from('2026-12-13'))).toEqual({ createdAt: '2026-12-13T10:00:00.000Z' })
  for (const date of ['', 'soon', '2026-13-01', '13.12.2026']) await expect(dana('startSharedFictiveTask', from(date)), date).rejects.toThrow('Invalid date')
  Object.assign(server.tables.shared_fictive_tasks[0], ARCHIVED)
  await expect(dana('startSharedFictiveTask', from('2026-12-01'))).rejects.toThrow('This shared task was deleted meanwhile.')
  expect(first()).toBe('2026-12-13T10:00:00.000Z')
})

test('a cap is changed alone, by who set it or a manager', async () => {
  const other = { scope_key: '["globex","analytics"]', customer: 'Globex', project: 'Analytics' }
  const server = teamServer({ shared_fictive_tasks: [task()], shared_project_hour_budgets: [hours({ updated_by: MAYA.id }), hours(other)] })
  const { shared_fictive_tasks: tasks, shared_project_hour_budgets: budgets } = server.tables, [dana, noam, maya] = [await computer(server, DANA), await computer(server, NOAM), await computer(server, MAYA)]
  // The name of a project is found however it is written. The day that the cap was set, and so what counts in it, stays.
  expect(await dana('setSharedCap', { customer: ' acme  Labs', project: 'Website Revamp', hours: 44.5 })).toBe(true)
  expect(await maya('setSharedCap', { taskId: task().id, customer: 'Acme Labs', project: 'Website revamp', hours: 12 })).toBe(true)
  expect(server.writes).toEqual([['PATCH', 'shared_project_hour_budgets', { capped_seconds: 44.5 * 3600, updated_by: DANA.id }], ['PATCH', 'shared_fictive_tasks', { capped_seconds: 12 * 3600 }]])
  expect(budgets[0]).toMatchObject({ customer: 'Acme Labs', project: 'Website revamp', created_by: DANA.id, created_at: hours().created_at })
  expect(budgets[1]).toMatchObject({ ...other, capped_seconds: 80 * 3600 })
  expect(await maya('setSharedCap', { customer: 'Acme Labs', project: 'Website revamp', hours: 50 })).toBe(true)
  expect(budgets[0]).toMatchObject({ capped_seconds: 50 * 3600, created_by: DANA.id, updated_by: MAYA.id })
  await expect(noam('setSharedCap', { customer: 'Acme Labs', project: 'Website revamp', hours: 90 })).rejects.toThrow('Only the employee who set this cap or a manager can change it.')
  await expect(noam('setSharedCap', { taskId: task().id, hours: 90 })).rejects.toThrow('Only the employee who created this shared task or a manager can change it.')
  // Nothing takes a cap away by accident.
  for (const value of ['', null, 0]) await expect(dana('setSharedCap', { taskId: task().id, hours: value }), String(value)).rejects.toThrow('Enter the hours of the cap.')
  for (const value of [-5, 1e9]) await expect(dana('setSharedCap', { taskId: task().id, hours: value }), String(value)).rejects.toThrow('Invalid')
  await expect(dana('setSharedCap', { hours: 5 })).rejects.toThrow('Customer and project are required')
  Object.assign(tasks[0], ARCHIVED)
  await expect(dana('setSharedCap', { taskId: task().id, hours: 5 })).rejects.toThrow('This shared task was deleted meanwhile.')
  expect([tasks[0].capped_seconds, budgets[0].capped_seconds]).toEqual([12 * 3600, 50 * 3600])
})

test('a cap that was typed as 14.33 holds the whole minutes that the database lets through', async () => {
  const seconds = Math.round(14.33 * 3600)
  const server = teamServer({ shared_fictive_tasks: [task({ capped_seconds: seconds })], shared_project_hour_budgets: [hours({ capped_seconds: seconds })] })
  const all = await (await computer(server, DANA))('getSharedFictiveTasks')
  for (const cap of [all.tasks[0].cappedHours, all.tasks[0].projectCappedHours, all.projectHours[0].hours]) expect(Math.round(cap * 60)).toBe(14 * 60 + 19)
})

test('"not installed" is said only when the table is not there', async () => {
  const server = teamServer({ shared_fictive_tasks: [task()] }), call = await computer(server, DANA)
  const refuse = (code: string, message: string, status: number) => { server.trouble = request => request.startsWith('PATCH /rest/v1/shared_fictive_tasks')
    ? new Response(JSON.stringify({ code, message }), { status, headers: { 'content-type': 'application/json' } }) : undefined }
  const said = () => Promise.all([
    call('upsertSharedFictiveTask', sent({ name: 'Landing page' })), call('renameSharedFictiveTask', { id: task().id, name: 'Landing page' }), call('archiveSharedFictiveTask', task().id),
    call('startSharedFictiveTask', { id: task().id, date: '2026-11-20' }), call('setSharedCap', { taskId: task().id, hours: 5 })
  ].map(answer => answer.then(() => 'saved', (error: Error) => error.message)))
  refuse('42501', 'new row violates row-level security policy for table "shared_fictive_tasks"', 403)
  for (const text of await said()) expect(text).not.toMatch(/not installed/)
  refuse('23514', 'new row for relation "shared_fictive_tasks" violates check constraint "shared_fictive_tasks_name_check"', 400)
  for (const text of await said()) expect(text).not.toMatch(/not installed/)
  refuse('PGRST205', "Could not find the table 'public.shared_fictive_tasks' in the schema cache", 404)
  for (const text of await said()) expect(text).toMatch(/not installed/)
})

test('without a sign-in a change says that Supabase is not connected', async () => {
  const call = await computer(teamServer({ shared_fictive_tasks: [task()] }), null)
  for (const [name, value] of [['upsertSharedFictiveTask', sent()], ['renameSharedFictiveTask', { id: task().id, name: 'Landing page' }], ['startSharedFictiveTask', { id: task().id, date: '2026-11-20' }], ['setSharedCap', { taskId: task().id, hours: 5 }], ['archiveSharedFictiveTask', task().id]])
    expect(failed('It did not work.', await call(name as string, value).catch(error => error)), name as string).toBe('It did not work. Supabase is not connected. Connect it in Settings.')
})

test('a deleted task can be deleted twice, but not by everybody', async () => {
  const server = teamServer({ shared_fictive_tasks: [task()] })
  await expect((await computer(server, NOAM))('archiveSharedFictiveTask', task().id)).rejects.toThrow('Only the employee who created this shared task or a manager can delete it.')
  expect(server.tables.shared_fictive_tasks[0].archived_at).toBeNull()
  expect(await (await computer(server, MAYA))('archiveSharedFictiveTask', task().id)).toBe(true)
  const { archived_at } = server.tables.shared_fictive_tasks[0]
  expect(await (await computer(server, DANA))('archiveSharedFictiveTask', task().id)).toBe(true)
  expect(server.tables.shared_fictive_tasks[0]).toMatchObject({ archived_at, status: 'archived' })
})

test('deleted tasks come on their own for the reports that belong to them, and nothing else fails with them', async () => {
  const server = teamServer({ shared_fictive_tasks: [task(), task({ id: OTHER, jira_issue_key: 'DEMO-9', name: 'Old page', ...ARCHIVED })], shared_project_hour_budgets: [hours()] })
  const call = await computer(server, NOAM), lists = async () => {
    const { available, tasks, past } = await call('getSharedFictiveTasks')
    return [available, tasks.map((item: any) => [item.name, item.projectCappedHours]), past?.map((item: any) => [item.name, item.archivedAt])]
  }
  expect(await lists()).toEqual([true, [['Launch page', 80]], [['Old page', ARCHIVED.archived_at]]])
  server.trouble = request => request.includes('archived_at=not.') ? new Response('{"message":"canceling statement due to statement timeout"}', { status: 400 }) : undefined
  expect(await lists()).toEqual([true, [['Launch page', 80]], undefined])
})

test('everybody learns which hours a project has and whether they are their own, a manager also whose they are', async () => {
  const server = teamServer({ shared_project_hour_budgets: [hours({ created_by: NOAM.id, updated_by: MAYA.id }), hours({ scope_key: '["orchid labs","portal"]', customer: 'Orchid Labs', project: 'Portal', capped_seconds: 5400 })] })
  const told = async (who: typeof DANA) => (await (await computer(server, who))('getSharedFictiveTasks')).projectHours
  const website = { customerName: 'Acme Labs', projectName: 'Website revamp', hours: 80 }, portal = { customerName: 'Orchid Labs', projectName: 'Portal', hours: 1.5 }
  expect(await told(DANA)).toEqual([{ ...website, mine: false, setBy: null }, { ...portal, mine: true, setBy: null }])
  expect(await told(MAYA)).toEqual([{ ...website, mine: false, setBy: 'Noam Example' }, { ...portal, mine: false, setBy: 'Dana Example' }])
})

test('a team server that never answers is given up after half a minute, and is not asked again and again', async () => {
  const server = teamServer({ shared_fictive_tasks: [task()] })
  const call = await computer(server, DANA, (run, ms = 0) => setTimeout(run, ms >= 30_000 ? 50 : ms))
  expect((await call('getSharedFictiveTasks')).tasks).toHaveLength(1)
  // As the real fetch: it waits until somebody stops it.
  server.trouble = (request, { signal }) => request.includes('/rest/') ? new Promise((_answer, stop) => signal?.addEventListener('abort', () => stop(signal.reason))) : undefined
  server.calls.length = 0
  for (const [name, value] of [['getSharedFictiveTasks'], ['upsertSharedFictiveTask', sent()], ['renameSharedFictiveTask', { id: task().id, name: 'New name' }]]) {
    const answer = call(name as string, value).then(() => 'saved', (error: Error) => error.message)
    expect(await Promise.race([answer, new Promise(done => setTimeout(() => done('still waiting'), 3_000))]), name as string).toMatch(/Supabase does not answer\./)
  }
  expect(server.calls.filter(request => request.includes('/rest/')).length).toBe(3)
})
