import { expect, test } from '@playwright/test'
import type { Plan, PlanTask } from '../../src/ai/contract'
import { PLAN_NEEDS, capFor, changeRow, nameKey, placeOf, planOf, reviewPlan, tasksText, triedKey, type PlanRow, type TaskPlan } from '../../src/taskPlan'

// The rules of new shared tasks: where they go, which cap their project gets, and the list that came out of documents: what is
// chosen, how long it is and what is missing.

const task = (name: string, more: Partial<PlanTask> = {}): PlanTask => ({ name, description: '', hours: 0, days: 0, ...more })
const plan = (tasks: PlanTask[], more: Partial<Plan> = {}) => planOf(['plan.docx'], { tasks, total: 0, day: 0, note: '', ...more })
const seen = (list: TaskPlan, taken: string[] = []) => reviewPlan(list, new Set(taken.map(nameKey)))
const said = (list: TaskPlan, taken: string[] = []) => seen(list, taken).view.map(({ row, on, length, problem, there }) => `${on ? 'x' : '-'} ${row.name} ${length ?? 'none'}${there ? ' there' : ''}${problem ? ' ' + problem : ''}`)
const set = (list: TaskPlan, id: number, change: Partial<PlanRow>) => changeRow(list, id, change)

test('hours stay as the documents have them, days become hours of the working day', () => {
  const list = plan([task('Launch page', { hours: 12.5 }), task('Sign-up form', { days: 2 }), task('Hand-over')])
  expect(said(list)).toEqual(['x Launch page 12.5', 'x Sign-up form 18', 'x Hand-over none'])
  expect(seen(list)).toMatchObject({ sum: 30.5, inDays: true, ready: true, added: 0 })
  // The documents say how long a day is, or the person does.
  expect(said(plan([task('Sign-up form', { days: 2 })], { day: 8 }))).toEqual(['x Sign-up form 16'])
  expect(said({ ...list, day: '8:30' })[1]).toBe('x Sign-up form 17')
  // An empty field is the usual day, and what is no length has to be put right first.
  expect(said({ ...list, day: '' })[1]).toBe('x Sign-up form 18')
  expect(seen({ ...list, day: '8:75' }).ready).toBe(false)
  // Hours that were typed are not touched by another day, and a list without days asks for none.
  const typed = set(list, 1, { hours: '20' })
  expect(said({ ...typed, day: 7 })[1]).toBe('x Sign-up form 20')
  expect(seen(typed).inDays).toBe(false)
  expect(seen(plan([task('Launch page', { hours: 3, days: 1 })])).inDays).toBe(false)
})

test('typed hours count, no hours are allowed, and what is no length is told', () => {
  const list = plan([task('Launch page', { hours: 8 })])
  for (const [typed, length] of [['40', 40], ['40:30', 40.5], ['7.5', 7.5], ['7,5', 7.5], ['', null], ['0', null]] as const) {
    const now = seen(set(list, 0, { hours: typed }))
    expect([typed, now.view[0].length, now.view[0].problem, now.ready]).toEqual([typed, length, '', true])
  }
  for (const typed of ['1:75', ':', '..', '4:30:1']) {
    const now = seen(set(list, 0, { hours: typed }))
    expect([typed, now.view[0].length, now.view[0].problem, now.ready]).toEqual([typed, null, PLAN_NEEDS.hours, false])
  }
})

test('a task that the project has already comes unticked, and may be added all the same', () => {
  const list = plan([task('Launch page', { hours: 8 }), task('Sign-up  FORM', { hours: 4 })])
  expect(said(list, ['sign-up form', 'Other'])).toEqual(['x Launch page 8', '- Sign-up  FORM 4 there'])
  expect(seen(list, ['sign-up form']).sum).toBe(8)
  const wanted = set(list, 1, { on: true })
  expect(said(wanted, ['sign-up form'])).toEqual(['x Launch page 8', 'x Sign-up  FORM 4 there'])
  expect(seen(wanted, ['sign-up form']).ready).toBe(true)
  // Another name makes it a new one, and nobody has to tick it.
  expect(said(set(list, 1, { name: 'Newsletter' }), ['sign-up form'])).toEqual(['x Launch page 8', 'x Newsletter 4'])
  // What was just added is in the project now. It stays a task of this list.
  const added = set(list, 0, { added: true, on: true })
  expect(said(added, ['launch page', 'sign-up form'])).toEqual(['x Launch page 8', '- Sign-up  FORM 4 there'])
  expect(seen(added, ['launch page', 'sign-up form'])).toMatchObject({ added: 1, ready: false, sum: 8 })
})

test('two chosen tasks need two names, and every one needs a name', () => {
  const list = plan([task('Launch page'), task('launch PAGE'), task('Hand-over')])
  expect(said(list)).toEqual([`x Launch page none ${PLAN_NEEDS.twice}`, `x launch PAGE none ${PLAN_NEEDS.twice}`, 'x Hand-over none'])
  expect(seen(list).ready).toBe(false)
  expect(seen(set(list, 1, { on: false })).ready).toBe(true)
  // The first one was added: the second one cannot have its name.
  expect(said(set(set(list, 0, { added: true, on: true }), 2, { on: false }))).toEqual(['x Launch page none', `x launch PAGE none ${PLAN_NEEDS.twice}`, '- Hand-over none'])
  const unnamed = set(list, 0, { name: '   ' })
  expect(said(unnamed)[0]).toBe(`x     none ${PLAN_NEEDS.name}`)
  expect(seen(unnamed).ready).toBe(false)
  expect(seen(set(unnamed, 0, { on: false })).ready).toBe(true)
  // Two unnamed ones are two missing names, not one name twice.
  expect(seen(set(unnamed, 1, { name: '' })).view.slice(0, 2).map(({ problem }) => problem)).toEqual([PLAN_NEEDS.name, PLAN_NEEDS.name])
})

test('nothing chosen is nothing to add, and a new list has no changes of the person', () => {
  const list = plan([task('Launch page', { hours: 8 })], { total: 60 })
  expect(seen(list).ready).toBe(true)
  expect(seen(set(list, 0, { on: false })).ready).toBe(false)
  expect(list.changed).toBe(false)
})

test('a cap that nobody typed is new only for a project that has none', () => {
  const place = placeOf('Acme Labs', '101')
  // What the team has set stands there and is not sent, also 0, minutes that are not whole, and whatever the documents say.
  for (const hours of [80, 0, 14.33]) for (const fixed of [false, true]) for (const total of [0, 120])
    expect(capFor(place, { hours, fixed }, total)).toEqual({ shown: hours, changed: null, holds: hours, typed: false })
  expect(capFor(place, undefined, 120)).toEqual({ shown: 120, changed: 120, holds: 120, typed: false })
  expect(capFor(place)).toEqual({ shown: '', changed: null, holds: null, typed: false })
})

test('a typed cap is new when it is another one, and stays with its task in HRS', () => {
  const typed = (cap: string | number) => ({ ...placeOf('Acme Labs', '101'), cap }), mine = { hours: 80, fixed: false }
  expect(capFor(typed('120:30'), mine, 60)).toEqual({ shown: '120:30', changed: 120.5, holds: 120.5, typed: true })
  expect(capFor(typed('80'), mine)).toMatchObject({ changed: null, holds: 80 })
  expect(capFor(typed('40'), undefined, 60)).toMatchObject({ shown: '40', changed: 40, holds: 40 })
  // An emptied field leaves the cap that is set, and gives none to a project without one.
  expect(capFor(typed(''), mine, 60)).toMatchObject({ shown: '', changed: null, holds: 80 })
  expect(capFor(typed(''), undefined, 60)).toMatchObject({ shown: '', changed: null, holds: null })
  // A cap that only a colleague can change is not touched.
  expect(capFor(typed('40'), { hours: 80, fixed: true })).toEqual({ shown: 80, changed: null, holds: 80, typed: false })
  // Another task in HRS can be another project: its epic and its cap are not those of the one before.
  expect(placeOf('Acme Labs', '104')).toEqual({ customer: 'Acme Labs', task: '104', epic: null, cap: null })
})

test('a try goes on for the same name in the same project and epic, and nowhere else', () => {
  const key = triedKey('Acme Labs', 'Website revamp', 'DEMO-1', 'Launch page')
  expect(triedKey(' acme  Labs', 'Website Revamp', 'DEMO-1', '  launch   PAGE ')).toBe(key)
  for (const [customer, project, epic, name] of [
    ['Northwind', 'Website revamp', 'DEMO-1', 'Launch page'], ['Acme Labs', 'Mobile app', 'DEMO-1', 'Launch page'],
    ['Acme Labs', 'Website revamp', 'DEMO-2', 'Launch page'], ['Acme Labs', 'Website revamp', 'DEMO-1', 'Launch pages']
  ]) expect(triedKey(customer, project, epic, name), [customer, project, epic, name].join(', ')).not.toBe(key)
})

test('a name and a description are as long as Jira and the team take them', () => {
  const list = set(plan([task('Launch page')]), 0, { name: 'n'.repeat(500), notes: 'd'.repeat(9000) })
  expect([list.rows[0].name.length, list.rows[0].notes.length]).toEqual([240, 4000])
  // Only the row that was changed is another one.
  const two = plan([task('Launch page'), task('Hand-over')])
  expect(set(two, 1, { on: false }).rows[0]).toBe(two.rows[0])
  expect([tasksText(1), tasksText(8), nameKey('  Sign-up\u00a0 Form ')]).toEqual(['1 task', '8 tasks', 'sign-up form'])
})
