import { expect, test } from '@playwright/test'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { build } from 'vite'
import { deliverOnce, pairUploads, plainServiceText } from '../../src/integrationEditor'

// What Jira and Slack receive from an update. The app's own handlers run here; the two services are invented and read a
// request as their documentation says. Nothing leaves the computer.
type Call = { url: URL; method: string; type: string; args: Record<string, any>; bytes?: string }
let dir = '', code = ''
const standIns = ['electron', 'electron-store', 'slack/config', 'jira/config', '/supabase']
test.beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'hrs-update-'))
  const entry = path.join(dir, 'entry.ts')
  await writeFile(entry, ['ipc/slack', 'ipc/jira', 'integration/attachments'].map(file => `export * from ${JSON.stringify(path.resolve('electron', file))}`).join('\n'))
  const made = await build({
    configFile: false, logLevel: 'silent',
    build: { write: false, minify: false, target: 'node20', lib: { entry, formats: ['cjs'], fileName: 'services' },
      rollupOptions: { external: id => id.startsWith('node:') || standIns.some(name => id.endsWith(name)) } }
  })
  code = (Array.isArray(made) ? made : [made]).flatMap(part => ('output' in part ? part.output : [])).map(part => (part.type === 'chunk' ? part.code : '')).join('\n')
})
test.afterAll(async () => { await rm(dir, { recursive: true, force: true }) })

function services() {
  const calls: Call[] = [], handlers: Record<string, (event: unknown, value?: unknown) => Promise<any>> = {}
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const fetch = async (address: string, init: RequestInit = {}) => {
    const url = new URL(address), type = new Headers(init.headers).get('content-type') ?? '', name = url.pathname.split('/').at(-1)!
    const sent = init.body instanceof Blob ? await init.body.text() : typeof init.body === 'string' ? init.body : ''
    const onlyForm = name === 'files.getUploadURLExternal'
    const args = /urlencoded/.test(type) ? Object.fromEntries(new URLSearchParams(sent)) : /json/.test(type) && sent && !onlyForm ? JSON.parse(sent) : {}
    calls.push({ url, method: init.method ?? 'GET', type, args, bytes: init.body instanceof Blob ? sent : undefined })
    if (url.hostname === 'upload.example.invalid') return new Response('OK')
    if (url.hostname !== 'slack.com') return answer({ id: '1', key: 'TEST-9', fields: { project: { key: 'TEST' } } })
    if (onlyForm) return answer(args.filename && Number(args.length) > 0
      ? { ok: true, upload_url: 'https://upload.example.invalid/' + args.filename, file_id: 'F' + calls.length } : { ok: false, error: 'invalid_arguments' })
    return answer(name === 'chat.postMessage' ? { ok: true, channel: args.channel, ts: '1.2' } : { ok: true, files: args.files })
  }
  const chosen: string[] = []
  const parts: Record<string, unknown> = {
    electron: {
      app: { isPackaged: true }, shell: {}, nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
      ipcMain: { handle: (name: string, answer: (typeof handlers)[string]) => { handlers[name] = answer } },
      BrowserWindow: { fromWebContents: () => null }, dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: chosen }) }
    },
    'electron-store': class { get() { return undefined } set() {} delete() {} },
    'slack/config': { getSlackBotToken: async () => 'xoxb-invented', getSlackConfigStatus: async () => ({ mappings: {} }) },
    'jira/config': { getJiraCredentials: async () => ({ baseUrl: 'https://jira.example.invalid', email: 'dana@example.invalid', token: 'invented' }) },
    '/supabase': {}
  }
  const real = createRequire(path.resolve('package.json')), exports: Record<string, () => void> = {}
  new Function('require', 'exports', 'fetch', code)((name: string) => parts[standIns.find(part => name.endsWith(part)) ?? ''] ?? real(name), exports, fetch)
  exports.registerSlackIpc(); exports.registerJiraIpc(); exports.registerIntegrationAttachmentsIpc()
  const call = (name: string, value: unknown) => handlers[name]({ sender: {} }, value)
  return {
    calls, call, chosen,
    attach: async (files: Record<string, string>) => {
      chosen.length = 0
      for (const [name, text] of Object.entries(files)) { chosen.push(path.join(dir, name)); await writeFile(path.join(dir, name), text) }
      return (await call('integration:selectAttachments', {})) as { id: string; name: string }[]
    }
  }
}

/** A document of Jira as text: **bold**, //italic//, `code`, <a person>, and one line for every line on the screen. */
const shown = (node: any): string => {
  const inner = (node.content ?? []).map(shown).join(node.type === 'doc' ? '\n' : '')
  if (node.type === 'hardBreak') return '\n'
  if (node.type === 'mention') return `<${node.attrs.text} ${node.attrs.id}>`
  return (node.marks ?? []).reduce((text: string, { type }: any) => { const mark = { strong: '**', em: '//', code: '`' }[type as string]; return mark + text + mark }, node.text ?? inner)
}

test('names, links and queries arrive in Jira as they were typed, and bold and italic words are marked', async () => {
  const { call, calls } = services()
  const inJira = async (text: string) => {
    await call('jira:addComment', { issueKey: 'TEST-1', text, mentions: [{ accountId: 'a1', label: 'Dana Example' }] })
    return shown(calls.at(-1)!.args.body)
  }
  const asTyped = [
    'Fixed dbo.fact_sales_daily and dim_customer_id, load into stg_orders_v2',
    'See https://files.example.invalid/q4_report_final.pdf and https://files.example.invalid/_new_/*a*?x=_b_ today',
    'select * from a where b * c > 5 and b*c > 2 * d', 'select *, b.* from b; select a.*, count(*) from a', '2*(3+4)*5 and 6*(7)*8',
    'copy *.csv to data/* and *.txt to C:\\_tmp_\\x', '__init__.py, _private_method, dbo._tmp_ and _tmp_.table', '*note: count(*) is slow', '***', '____', '*/5 * * * *',
    'ב_שדה_חדש וגם fact_מכירות_יומי', '', 'dana_example_2@example.invalid'
  ].join('\n')
  expect(await inJira(asTyped)).toBe(asTyped)
  expect(await inJira([
    '*Update*: the _new_ page (*today*), "_soon_".', '• *Status:* done, ב-*Power BI* ו־_דוח חדש_!', '✅*Done.* *a* _b_ *c*, _d_', '*_both_* and _*both*_ `select a_b, *`',
    '_fact_sales_daily_ and *b*c is big*', '*see https://files.example.invalid/a_b_c.pdf* and _https://files.example.invalid/a_b_', '*@[Dana Example] please look*, @[Dana Example]'
  ].join('\n'))).toBe([
    '**Update**: the //new// page (**today**), "//soon//".', '• **Status:** done, ב-**Power BI** ו־//דוח חדש//!', '✅**Done.** **a** //b// **c**, //d//', '//**both**// and **//both//** `select a_b, *`',
    '//fact_sales_daily// and **b*c is big**', '**see https://files.example.invalid/a_b_c.pdf** and //https://files.example.invalid/a_b//', '<@Dana Example a1>** please look**, <@Dana Example a1>'
  ].join('\n'))
})

test('a person whom Jira or Slack does not know stands there with the name alone', async () => {
  const { call, calls } = services(), text = '@[Dana Example] and @[Dana Example (slack:U7)], see *@[נועה הדגמה]*'
  await call('jira:addComment', { issueKey: 'TEST-1', text, mentions: [{ accountId: 'a1', label: 'נועה הדגמה' }] })
  expect(shown(calls.at(-1)!.args.body)).toBe('@Dana Example and @Dana Example, see <@נועה הדגמה a1>')
  await call('slack:postMessage', { channelId: 'C1', text, mentions: [{ slackUserId: 'U7', label: 'Dana Example (slack:U7)' }] })
  const { text: sent, blocks } = calls.at(-1)!.args
  expect([sent, blocks[0].text.text]).toEqual(Array(2).fill('@Dana Example and <@U7>, see *@נועה הדגמה*'))
})

test('the notes of a new task keep their lines in Jira', async () => {
  const { call, calls } = services()
  await call('jira:createIssue', { parentIssueKey: 'TEST-1', summary: 'Landing page', description: ' First line\r\nSecond_line_here\n- a *point*\n\n\nשורה אחרונה\n', estimateSeconds: null })
  const { description, summary } = calls.at(-1)!.args.fields
  expect([summary, shown(description)]).toEqual(['Landing page', 'First line\nSecond_line_here\n- a *point*\nשורה אחרונה'])
  expect(description.content).toHaveLength(2)
})

test('an update with files reaches Slack: one message with the text and every file, also as a reply', async () => {
  const { call, calls, attach } = services()
  const files = await attach({ 'סיכום המחסן.txt': 'שלום', 'plan & cost.txt': 'Two pages' })
  const sent = await call('slack:postMessage', { channelId: 'C1', text: 'The plan is ready', attachmentIds: files.map(file => file.id), threadTs: '1700000000.000100' })
  expect(sent.posted).toBe(true)
  const [first, upload, second, , done] = calls
  // The length counts bytes, not letters.
  expect([first.args, second.args]).toEqual([{ filename: 'סיכום המחסן.txt', length: '8' }, { filename: 'plan & cost.txt', length: '9' }])
  expect(first.type).toBe('application/x-www-form-urlencoded')
  expect([upload.url.hostname, upload.bytes]).toEqual(['upload.example.invalid', 'שלום'])
  expect(done.url.pathname).toBe('/api/files.completeUploadExternal')
  expect(done.args).toEqual({
    channel_id: 'C1', initial_comment: 'The plan is ready', thread_ts: '1700000000.000100',
    files: [{ id: 'F1', title: 'סיכום המחסן.txt' }, { id: 'F3', title: 'plan & cost.txt' }]
  })
  expect(calls).toHaveLength(5)

  // Slack refuses a file without content. Nothing is posted, and the user reads which file it is.
  const [empty] = await attach({ 'new_notes.txt': '' })
  const refused = await call('slack:postMessage', { channelId: 'C1', text: 'The plan is ready', attachmentIds: [files[0].id, empty.id] }).catch(error => error)
  expect(plainServiceText(refused, 'Slack')).toBe('new_notes.txt is empty, and Slack takes no empty files. Remove it.')
  expect(calls).toHaveLength(5)
})

test('a chosen file that was moved before it is sent is named, and the next try does not ask whether it arrived', async () => {
  const { call, calls, attach } = services(), kept = new Map<string, string>()
  const store = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) } as Storage
  const attachmentIds = (await attach({ 'plan.txt': 'Two pages' })).map(file => file.id)
  await rm(path.join(dir, 'plan.txt'))
  const said = async (kind: 'jira-files' | 'slack', service: 'Jira' | 'Slack', channel: string, value: object) =>
    plainServiceText(await deliverOnce(kind, [kind], () => call(channel, { ...value, attachmentIds }), store).catch(error => error), service)
  expect(await said('jira-files', 'Jira', 'jira:uploadAttachments', { issueKey: 'TEST-1' })).toBe('plan.txt is no longer there.')
  expect(await said('slack', 'Slack', 'slack:postMessage', { channelId: 'C1', text: 'The plan is ready' })).toBe('plan.txt is no longer there.')
  expect([calls.length, kept.size]).toEqual([0, 0])
})

test('a long comment reaches Slack shortened, also when it is cut at an emoji', async () => {
  const { call, calls } = services(), comment = `${'a'.repeat(158)}🚀${'b'.repeat(429)}🚀${'c'.repeat(1400)}`
  const { posted } = await call('slack:postCustomerUpdate', { customer: 'Acme Labs', title: 'Hours logged', channelId: 'C1', metrics: null, lines: ['Hours: 01:00', `Comment: ${comment}`] })
  expect(posted).toBe(true)
  const { text, blocks } = calls[0].args
  expect(text).toContain(`\nComment: ${comment.slice(0, 589)}...\n`)
  expect(blocks[1].rows[1].map((cell: any) => cell.text)).toContain('a'.repeat(158) + '...')
})

test('tasks out of documents are written down in Slack one by one, however many they are', async () => {
  const { call, calls } = services(), head = ['Reporter: Dana Levi', 'Original HRS task: Portal', '', 'Global project cap: 94:00']
  const post = async (tasks: string[]) => {
    await call('slack:postCustomerUpdate', { customer: 'Acme & Sons', title: `${tasks.length} tasks created`, channelId: 'C1', metrics: null, lines: [...head, ...tasks] })
    const { text, blocks } = calls.pop()!.args as { text: string; blocks: { type: string; text?: { type: string; text: string } }[] }
    // https://docs.slack.dev/reference/block-kit/blocks and its page about sections, "text" of chat.postMessage, and
    // https://github.com/slackapi/bolt-js/issues/2509 for all blocks together.
    expect(blocks.length).toBeLessThanOrEqual(50)
    const parts = blocks.flatMap(({ text }) => text?.text ?? [])
    for (const part of parts) expect(part.length).toBeLessThanOrEqual(3000)
    expect(parts.join('').length).toBeLessThanOrEqual(13_000)
    expect(text.length).toBeLessThanOrEqual(4000)
    return { text, kinds: [...new Set(blocks.map(({ type }) => type))], lines: parts.flatMap(part => part.split('\n')) }
  }
  const lines = ['*3 TASKS CREATED*', 'Customer: Acme &amp; Sons', 'Reporter: Dana Levi', 'Original HRS task: Portal', 'Global project cap: 94:00', 'DEMO-90: Design &lt;draft&gt;, 40:00 hours', 'DEMO-91: Hours: data model, 24:00 hours', 'DEMO-92: אפיון']
  expect(await post(['DEMO-90: Design <draft>, 40:00 hours', 'DEMO-91: Hours: data model, 24:00 hours', 'DEMO-92: אפיון'])).toEqual({ text: lines.join('\n'), kinds: ['section', 'divider'], lines })

  const many = (count: number, name: string) => post(Array.from({ length: count }, (_, at) => `DEMO-${at}: ${name}, 40:00 hours`))
  const whole = (all: string[]) => all.filter(line => /^DEMO-\d+: .+, 40:00 hours$/.test(line)).length
  const sixty = await many(60, 'n'.repeat(120))
  expect([whole(sixty.lines), sixty.lines.at(-1)]).toEqual([60, `DEMO-59: ${'n'.repeat(120)}, 40:00 hours`])
  // More than Slack takes: whole lines, and how many are missing. The signs are those that Slack wants written out.
  for (const [count, name] of [[60, '&'.repeat(240)], [300, 'n'.repeat(240)]] as const) {
    const { lines, text } = await many(count, name)
    for (const all of [lines, text.split('\n')]) expect(all.at(-1)).toBe(`and ${count - whole(all)} more`)
    expect(whole(lines)).toBeGreaterThan(5)
  }
})

test('a choice of files that cannot be taken says why, and which files Jira has is known by their names', async () => {
  const { call, chosen } = services()
  const said = async (...files: string[]) => {
    chosen.splice(0, chosen.length, ...files)
    return plainServiceText(await call('integration:selectAttachments', {}).catch(error => error), 'Jira')
  }
  await mkdir(path.join(dir, 'Plan.pages'))
  expect(await said(path.join(dir, 'Plan.pages'))).toBe('Plan.pages is a folder, so nothing was added. Compress it to one file first.')
  expect(await said(...Array(12).fill(path.join(dir, 'entry.ts')))).toBe('None of the 12 files was added. An update can have 10 files at most.')

  // Jira answers in its own order, and it has changed one of the names.
  expect(pairUploads([{ id: 'a', name: 'plan: 1.txt' }, { id: 'b', name: 'costs.txt' }], [{ id: 2, filename: 'costs.txt' }, { id: 1, filename: 'plan_ 1.txt' }]))
    .toEqual([{ file: 'a', id: '1', filename: 'plan_ 1.txt' }, { file: 'b', id: '2', filename: 'costs.txt' }])
})
