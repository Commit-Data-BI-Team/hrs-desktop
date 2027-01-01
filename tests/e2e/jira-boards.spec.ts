import { expect, test } from '@playwright/test'
import { answer, connectJira, jiraMain } from './jira-main'
import { run, tab } from './saving-app'
import { hiddenTest } from './hidden-screens'

// Atlassian takes the addresses that the Sprint tab read its issues from away on 30 January 2027. This Jira speaks both
// forms: the older one counts from the start and tells a total, the newer one names the next page. Nothing here is real.

type Form = 'agile' | 'software'
type Card = { id: string; key: string; fields: Record<string, unknown> }
const STATUS = [['To Do', 'new'], ['In Progress', 'indeterminate'], ['Done', 'done']] as const
const card = (n: number): Card => {
  const [name, key] = STATUS[n % 3]
  return {
    id: String(10_000 + n), key: `DEMO-${n}`,
    fields: {
      summary: `Launch page ${n}`, status: { name, statusCategory: { key } }, assignee: n % 4 ? { displayName: 'Dana Example' } : null,
      timespent: n * 60, timeoriginalestimate: null, timetracking: { originalEstimateSeconds: n * 120 }
    }
  }
}
/** What the Sprint tab gets for the card, with the same fields as ever. */
const shown = (n: number) => ({
  key: `DEMO-${n}`, summary: `Launch page ${n}`, statusName: STATUS[n % 3][0], statusCategoryKey: (['todo', 'indeterminate', 'done'] as const)[n % 3],
  assigneeName: n % 4 ? 'Dana Example' : null, timespent: n * 60, estimateSeconds: n * 120
})
/** In the order of their rank, which is not the order of their numbers. */
const SPRINT = Array.from({ length: 250 }, (_, n) => ((n * 7) % 250) + 1)
const BACKLOG = Array.from({ length: 130 }, (_, n) => 1000 - n)
const GONE = { errorMessages: ['This operation was removed.'], replacement: { path: '/rest/software/1.0/board/{boardId}/backlog' } }

/** `agile` and `software` say how each form answers: with the list, or with this refusal. */
async function boards(forms: Partial<Record<Form, 'lists' | number | Error>> = {}) {
  const x = { agile: 'lists', software: 'lists', cards: { sprint: SPRINT.map(card), backlog: BACKLOG.map(card) }, ...forms } as
    Record<Form, 'lists' | number | Error> & { cards: Record<'sprint' | 'backlog', Card[]>; page?: (page: any, url: URL) => unknown }
  const main = await jiraMain(url => {
    const [, form, list] = /^\/rest\/(agile|software)\/1\.0\/board\/7\/(backlog|sprint\/70\/issue)$/.exec(url.pathname) ?? []
    if (url.pathname === '/rest/agile/1.0/board') return { isLast: true, values: [{ id: 7, name: 'Acme board', type: 'scrum' }] }
    if (url.pathname.endsWith('/board/7/sprint')) return { isLast: true, values: [{ id: 70, name: 'Acme sprint 7', state: 'active', startDate: null, endDate: null }] }
    if (!form) return {}
    const how = x[form as Form]
    if (how instanceof Error) throw how
    if (how !== 'lists') return answer(how === 410 ? GONE : { errorMessages: ['Not for you'] }, how)
    const cards = x.cards[list === 'backlog' ? 'backlog' : 'sprint'], size = Number(url.searchParams.get('maxResults'))
    // It gives the fields it was asked for and no others.
    const fields = url.searchParams.get('fields')!.split(',')
    const rows = (from: number) => cards.slice(from, from + size).map(row => ({ ...row, fields: Object.fromEntries(fields.map(name => [name, row.fields[name]])) }))
    if (form === 'agile') {
      const startAt = Number(url.searchParams.get('startAt') ?? 0)
      return { startAt, maxResults: size, total: cards.length, issues: rows(startAt) }
    }
    const from = Number(url.searchParams.get('nextPageToken')?.replace('next page ', '') ?? 0), last = from + size >= cards.length
    const page = { issues: rows(from), isLast: last, ...(last ? {} : { nextPageToken: `next page ${from + size}` }) }
    return x.page ? x.page(page, url) : page
  })
  return Object.assign(x, main, {
    read: async () => ({ sprint: await main.call('jira:getSprintIssues', 7, 70), backlog: await main.call('jira:getBacklogIssues', 7) }),
    /** Which addresses were asked since the last look, once for every page. */
    forms: () => main.asked.splice(0).map(line => /\/rest\/(agile|software)\//.exec(line)?.[1]).filter(Boolean)
  })
}
const EVERYTHING = { sprint: SPRINT.map(shown), backlog: BACKLOG.map(shown) }

test('the older address gives the issues of 1.0.30, before the date', async () => {
  const jira = await boards({ software: 404 })
  expect(await jira.read()).toEqual(EVERYTHING)
})

test('after the date the newer address gives the same issues, in the same order and with the same fields', async () => {
  const jira = await boards({ agile: 410 })
  expect(await jira.read()).toEqual(EVERYTHING)
  expect(jira.forms()).toEqual(['software', 'software', 'software', 'software', 'software']) // three pages and two
})

test('the address that works is remembered, and changes when it is taken away while the app runs', async () => {
  for (const refusal of [401, 403, 404, 501]) {
    const jira = await boards({ software: refusal })
    expect(await jira.read()).toEqual(EVERYTHING)
    expect(jira.forms()).toEqual(['software', 'agile', 'agile', 'agile', 'agile', 'agile'])
    expect(await jira.read()).toEqual(EVERYTHING)
    expect(jira.forms()).toEqual(['agile', 'agile', 'agile', 'agile', 'agile'])
    // 30 January 2027, 2:00 at night, and nobody restarted anything.
    Object.assign(jira, { agile: 410, software: 'lists' })
    expect(await jira.read()).toEqual(EVERYTHING)
    expect(jira.forms()).toEqual(['agile', 'software', 'software', 'software', 'software', 'software'])
  }
  // Another account can be let in where the one before was not.
  const jira = await boards({ software: 403 })
  await jira.read()
  jira.software = 'lists'
  await jira.call('jira:setCredentials', 'dana@example.invalid', 'another-invented-token')
  jira.forms()
  await jira.read()
  expect(new Set(jira.forms())).toEqual(new Set(['software']))
})

test('when neither address has the list, that is said, and it is never shown as empty', async () => {
  const fails = async (forms: Parameters<typeof boards>[0]) => {
    const jira = await boards(forms)
    const said = await jira.read().then(() => 'a list', error => String(error.message))
    return [said.slice(0, 40), jira.forms()]
  }
  expect(await fails({ software: 403, agile: 410 })).toEqual(['JIRA 403: {"errorMessages":["Not for you', ['software', 'agile']])
  expect(await fails({ software: 404, agile: 404 })).toEqual(['JIRA 404: {"errorMessages":["Not for you', ['software', 'agile']])
  // A token that is refused at both is a refused token.
  expect(await fails({ software: 401, agile: 401 })).toEqual(['JIRA_AUTH_REQUIRED', ['software', 'agile']])
  expect(await fails({ software: 401, agile: 410 })).toEqual(['JIRA_AUTH_REQUIRED', ['software', 'agile']])
  // The reason that can pass counts more than the one that stays.
  expect(await fails({ software: 404, agile: 503 })).toEqual(['JIRA 503: {"errorMessages":["Not for you', ['software', 'agile']])
  // What says nothing about the address is no reason to ask at the other one.
  expect(await fails({ software: 503 })).toEqual(['JIRA 503: {"errorMessages":["Not for you', ['software']])
  expect(await fails({ software: TypeError('fetch failed') })).toEqual(['fetch failed', ['software']])
})

test('a list that is cut off or goes round in circles is refused, and one without its fields is read at the other address', async () => {
  const strange = async (page: (page: any, url: URL) => unknown, agile: 'lists' | number = 410) => {
    const jira = await boards({ agile })
    jira.page = page
    return jira.call('jira:getSprintIssues', 7, 70).then(list => list, error => error.message)
  }
  const INCOMPLETE = 'Jira returned an incomplete or changing list. Refresh and try again.'
  expect(await strange(page => ({ ...page, nextPageToken: undefined }))).toBe(INCOMPLETE)
  expect(await strange(page => ({ ...page, isLast: false, nextPageToken: 'next page 0' }))).toBe(INCOMPLETE)
  expect(await strange(page => ({ ...page, issues: undefined }))).toBe(INCOMPLETE)
  const without = (page: any) => ({ ...page, issues: page.issues.map(({ id, key }: Card) => ({ id, key, fields: {} })) })
  expect(await strange(without)).toBe(INCOMPLETE)
  expect(await strange(without, 'lists')).toEqual(EVERYTHING.sprint)
  // An empty page is no end while there is a next one, and an issue that moved meanwhile stands there once.
  expect(await strange((page, url) => (url.searchParams.has('nextPageToken') ? page : { issues: [], isLast: false, nextPageToken: 'next page 0' }))).toEqual(EVERYTHING.sprint)
  expect(await strange((page, url) => (url.searchParams.get('nextPageToken') === 'next page 100' ? { ...page, issues: [card(SPRINT[0]), ...page.issues] } : page))).toEqual(EVERYTHING.sprint)
})

test('an issue that was changed here is read anew on every page, and not for ever', async () => {
  const jira = await boards({ agile: 410 })
  await jira.read()
  jira.asked.length = 0
  await jira.call('jira:transitionIssue', { issueKey: 'DEMO-8', transitionId: '21' })
  await jira.call('jira:transitionIssue', { issueKey: 'DEMO-15', transitionId: '21' })
  jira.asked.length = 0
  await jira.call('jira:getSprintIssues', 7, 70)
  const anew = () => jira.asked.splice(0).map(line => new URLSearchParams(line.split('?')[1]).getAll('reconcileIssues').join())
  expect(anew()).toEqual(['10008,10015', '10008,10015', '10008,10015'])
  // A Jira that does not take the numbers gives the list without them.
  jira.page = (page, url) => (url.searchParams.has('reconcileIssues') ? answer({ errorMessages: ['No such issue'] }, 400) : page)
  expect(await jira.call('jira:getSprintIssues', 7, 70)).toEqual(EVERYTHING.sprint)
  expect(anew()).toEqual(['10008,10015', '', '', ''])
  // Another account has other issues.
  await jira.call('jira:transitionIssue', { issueKey: 'DEMO-8', transitionId: '21' })
  await jira.call('jira:setCredentials', 'dana@example.invalid', 'another-invented-token')
  jira.asked.length = 0
  await jira.call('jira:getSprintIssues', 7, 70)
  expect(anew()).toEqual(['', '', ''])
})

test('Start work and the last confirmation take the step they mean, and none when only a person can tell', async () => {
  // Somebody is signed in to Supabase, and everybody has confirmed the task.
  const row = { select: () => row, eq: () => row, maybeSingle: async () => ({ data: { id: 'task' }, error: null }) }
  const team = { auth: { onAuthStateChange() {}, getUser: async () => ({ data: { user: { id: 'u-dana' } }, error: null }) }, from: () => row,
    rpc: async () => ({ data: [{ required_count: 1, completed_count: 1 }], error: null }) }
  let offered: string[][] = [], went = ''
  process.env.HRS_JIRA_PROJECT_KEYS = 'DEMO'
  const main = await jiraMain((_url, options) => {
    if (options.method !== 'POST') return { transitions: offered.map(([key, name], id) => ({ id: String(id), name: `Go to ${name}`, to: { name, statusCategory: { key } } })) }
    went = offered[Number(JSON.parse(String(options.body)).transition.id)][1]
    return new Response(null, { status: 204 })
  }, { more: { '@supabase/supabase-js': { createClient: () => team } } }).finally(() => { delete process.env.HRS_JIRA_PROJECT_KEYS })
  const step = async (press: 'start' | 'done', ...steps: string[]) => {
    offered = steps.map(text => text.split(': '))
    went = ''
    const said = await (press === 'start' ? main.call('jira:startSprintIssue', 'DEMO-7')
      : main.call('jira:completeSprintIssueByConsensus', { issueKey: 'DEMO-7', taskId: '00000000-0000-4000-8000-000000000001' })).then(() => '', error => error.message)
    return went || said
  }
  expect(await step('start', 'new: To Do', 'indeterminate: In Progress', 'done: Done')).toBe('In Progress')
  expect(await step('start', 'indeterminate: Blocked', 'indeterminate: In Review', 'indeterminate: In Progress')).toBe('In Progress')
  expect(await step('start', 'new: Ready for review', 'indeterminate: Ready for development', 'indeterminate: In Development')).toBe('In Development')
  expect(await step('start', 'indeterminate: In Review', 'indeterminate: Blocked')).toBe('No Jira transition to In Progress is available.')
  expect(await step('done', 'new: To Do', 'indeterminate: In Progress', 'done: Done')).toBe('Done')
  expect(await step('done', 'new: Incomplete', 'done: Closed as duplicate', 'done: Done')).toBe('Done')
  expect(await step('done', 'done: Cancelled', 'done: Released')).toBe('Released')
  expect(await step('done', 'indeterminate: In Review', 'done: Cancelled', 'done: Closed as duplicate')).toBe('No Jira transition to Done is available.')
})

hiddenTest('the Sprint tab shows the whole sprint after the date', async () => run({}, async ({ app, page }) => {
  const jira = await boards({ agile: 410 })
  await connectJira(app, jira)
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  await tab(page, 'Sprint').click()
  const columns = page.getByRole('radiogroup', { name: 'Status' }).getByRole('radio')
  await expect(columns).toHaveText(['Backlog 130', 'To do 83', 'In progress 84', 'Done 83'])
  await columns.nth(1).click()
  const rows = page.locator('[data-issue-key]')
  await expect(rows).toHaveCount(83)
  // The first ones by rank, not by number.
  const todo = SPRINT.filter(n => n % 3 === 0).slice(0, 3)
  for (const [at, n] of todo.entries()) await expect(rows.nth(at)).toContainText(`Launch page ${n}`)
}))
