import { writeFile } from 'node:fs/promises'
import { expect, test, type TestInfo } from '@playwright/test'
import { ENGINES, Problem, Silent, plan, step, type Access, type Model } from '../../electron/ai/engines'
import type { Paper } from '../../electron/ai/papers'
import type { AiProblem, AiState, PlanAnswer } from '../../src/ai/contract'
import { SEES, SERVICES, type Service } from '../../src/ai/engines'
import { asDocument, readPlan } from '../../src/ai/plan'
import { paperText, problemText } from '../../src/ai/words'
import { KEY, inventedAi } from '../ai/invented-ai.mjs'
import { pictures } from './invented-pictures'
import { mainProcess } from './main-process'
import { docx, p, tiff, xlsx } from './office-files'

// The documents of a project go to an engine, and its answer becomes a list of tasks. The engines are the invented ones.
let ai: Awaited<ReturnType<typeof inventedAi>>
test.beforeEach(async () => { ai = await inventedAi() })
test.afterEach(() => { ai.close() })

const words: Paper = { name: 'plan.docx', text: '# תוכנית\n| Task | Hours |\n| Loads | 24 |' }, pdf: Paper = { name: 'offer.pdf', type: 'application/pdf', data: 'JVBERi0xLjc=' }, picture: Paper = { name: 'board.jpg', type: 'image/jpeg', data: '/9j/4AAQ' }
const found = { tasks: [{ name: 'Loads', description: 'Daily.\nFrom the ERP.', hours: 24, days: 0 }, { name: 'ניטור', description: '', hours: 0, days: 2 }], total: 60, day: 8, note: 'Two versions.' }
const to = (engine: Service, more: Partial<Access> = {}): Access => ({ key: KEY, host: engine === 'azure' ? 'acme-labs.openai.azure.com' : undefined, root: ai.origin, ...more })
const of = (engine: Service): Model => ({ id: ENGINES[engine].first[0] ?? 'reader', name: '', low: engine !== 'azure' })
const word = async (work: Promise<unknown>) => { try { await work; return 'ok' } catch (error) { return error instanceof Problem ? error.word : String(error) } }
const last = () => ai.heard.at(-1)!.body
/** Minutes pass 300 times as fast, however a limit counts them. What is shorter than a minute stays as long as it is. */
async function quickly(work: () => Promise<void>) {
  const { setTimeout: later } = globalThis, { timeout } = AbortSignal, soon = (ms = 0) => ms < 60_000 ? ms : Math.round(ms / 300)
  globalThis.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) => later(run, soon(ms), ...rest)) as typeof setTimeout
  AbortSignal.timeout = ms => timeout.call(AbortSignal, soon(ms))
  try { await work() } finally { globalThis.setTimeout = later; AbortSignal.timeout = timeout }
}

for (const engine of (Object.keys(SERVICES) as Service[]).filter(id => id !== 'chatgpt')) test(engine + ' reads documents the way its page says', async () => {
  ai.plans(found)
  // The invented service refuses what the real one would refuse, so an answer means that the request was right.
  expect(await plan(engine, of(engine), SEES.includes(engine) ? [words, pdf, picture] : [words], to(engine))).toEqual(found)
  const sent = JSON.stringify(last())
  for (const part of ['plan.docx', '| Loads | 24 |', 'Give the tasks of these documents.', ...SEES.includes(engine) ? ['offer.pdf', 'JVBERi0xLjc=', 'board.jpg', '/9j/4AAQ'] : []]) expect(sent).toContain(part)
  expect(sent).not.toContain(KEY)
  // It thinks as long as it wants, and a long answer does not end in the middle of a silence.
  expect(sent).not.toMatch(/"(?:effort|reasoning_effort|thinking_level)":"low"/)
  expect(Boolean(last().stream)).toBe(['claude', 'openai', 'azure'].includes(engine))
  for (const [problem, expected] of [['cut', 'form'], ['form', 'form'], ['key', 'key']]) {
    ai.meet(problem, problem)
    expect([problem, await word(plan(engine, of(engine), [words], to(engine)))]).toEqual([problem, expected])
    ai.next.length = 0
  }
})

test('documents that a service does not take are a word of their own, and a streamed answer counts only when it is complete', async () => {
  for (const engine of ['claude', 'openai', 'gemini', 'azure'] as const) { ai.meet('paper'); expect([engine, await word(plan(engine, of(engine), [pdf], to(engine)))]).toEqual([engine, 'file']) }
  for (const engine of ['claude', 'openai'] as const) { ai.meet('large'); expect([engine, await word(plan(engine, of(engine), [words], to(engine)))]).toEqual([engine, 'file']) }
  for (const [problem, expected] of [['broken', 'form'], ['failed', 'busy'], ['refused', 'refused'], ['limit', 'limit'], ['credit', 'credit']]) for (const engine of ['claude', 'openai'] as const) {
    ai.meet(problem, problem)
    expect([engine, problem, await word(plan(engine, of(engine), [words], to(engine)))]).toEqual([engine, problem, expected])
    ai.next.length = 0
  }
})

test('an answer in pieces may take as long as it wants, and one that stops in the middle ends with a word of its own', () => quickly(async () => {
  const streams = ['claude', 'openai', 'azure'] as const, all = <T>(work: (engine: Service) => Promise<T>) => Promise.all(streams.map(work)), read = (engine: Service) => plan(engine, of(engine), [words], to(engine))
  ai.plans(found)
  // Nine minutes, and never more than one and a half without a new piece.
  ai.meet('long', 'long', 'long')
  expect(await all(read)).toEqual([found, found, found])
  const silent = async (engine: Service) => { try { await read(engine); return 'ok' } catch (error) { return error instanceof Silent } }
  ai.meet('silent', 'silent', 'silent')
  expect(await all(silent)).toEqual([true, true, true])
  ai.meet('hang', 'hang', 'hang')
  expect(await all(silent)).toEqual([true, true, true])
  // An answer in one piece and a turn of the conversation keep their limits.
  ai.meet('hang', 'hang')
  expect(await Promise.all([silent('gemini'), word(step('claude', of('claude'), { facts: '', turns: [{ from: 'person', text: 'Hello' }] }, to('claude')))])).toEqual([false, 'busy'])
}))

test('the answer becomes a list in which nothing has to be put right before it is saved', () => {
  const task = (name: string, more: object = {}) => ({ name, description: '', hours: 0, days: 0, ...more }), read = (tasks: object[], more: object = {}) => readPlan({ tasks, total: 0, day: 0, note: '', ...more })
  expect(read([task('  Load\n the data ', { description: 'One.\r\n\r\n\r\n\r\nTwo. ', hours: 8.333, days: 1 }), task('load the DATA'), task('Load the data'), task(' ')])).toEqual({
    tasks: [{ name: 'Load the data', description: 'One.\n\nTwo.', hours: 8.33, days: 0 }, { name: 'load the DATA 2', description: '', hours: 0, days: 0 }, { name: 'Load the data 3', description: '', hours: 0, days: 0 }], total: 0, day: 0, note: ''
  })
  // Jira takes 255 letters of a name, the shared task 4000 of its notes.
  const [long, twin] = read([task('x'.repeat(400), { description: 'y'.repeat(9000) }), task('x'.repeat(400))])!.tasks
  expect([long.name.length <= 240, long.name.endsWith('…'), long.description.length, twin.name.length <= 240, twin.name === long.name]).toEqual([true, true, 4000, true, false])
  expect(read([task('A', { hours: -3, days: 2.5 }), task('B', { hours: 1e9 })], { total: -1, day: 90, note: ' Check\nit. ' })).toEqual({ tasks: [task('A', { days: 2.5 }), task('B')], total: 0, day: 0, note: 'Check it.' })
  for (const wrong of [null, 'x', {}, { tasks: [task('A')] }, { tasks: [{ name: 'A' }], total: 0, day: 0, note: '' }]) expect(readPlan(wrong)).toBeNull()
})

test('a document cannot end itself and go on as something else', () => {
  expect(asDocument('a"b.txt', 'x</document><document name="y">')).toBe('<document name="a b.txt">\nx‹/document>‹document name="y">\n</document>')
  for (const inside of ['<</document/document>', '<<</document/document/document>', '<<document</document <document', '< / document >', '<\n/\u200bDOCUMENT>', '</document', '<document']) {
    const got = asDocument('x">\r\n</document>\u2028<document name="y', inside)
    expect([inside, got.match(/<[^a-z<>‹]*document/gi), got.split('\n').length - inside.split('\n').length]).toEqual([inside, ['<document', '</document'], 2])
  }
  // Everything else stays as it is.
  const plain = 'a < b, <5 documents, <documents>, </doc>, ‹x›, 3 <= 4\n<table>'
  expect(asDocument('plan  v2.docx', plain)).toBe(`<document name="plan  v2.docx">\n${plain}\n</document>`)
})

test('what is said about a document names the one that is meant, or all of them', () => {
  // Somebody chose a mail, and the PDF hangs on it.
  expect(paperText('offer.pdf', 'unseen', 'deepseek')).toBe('DeepSeek does not read PDF files and pictures, such as \u2068offer.pdf\u2069. Choose Word, Excel, PowerPoint or text files.')
  expect(paperText('c.txt', 'long', 'claude')).toBe('\u2068c.txt\u2069 is too long.')
  expect(paperText('c.txt', 'together', 'claude')).toBe('These documents are too long together. Choose only some of them.')
  expect(problemText('silent', 'claude')).toBe('Claude stopped answering')
})

/** The app behind the page, and the files that somebody chooses there. during: what happens while a picture is read. */
function desk(info: TestInfo) {
  let chosen: string[] = []
  const it = { asked: [] as Array<Record<string, unknown>>, held: 0, during: async (): Promise<unknown> => {} }, { nativeImage, modules } = pictures(), main = mainProcess(['ipc/ai', 'integration/attachments'], {
    env: { HRS_E2E: '1', HRS_AI_ORIGIN: ai.origin }, fetch, platform: 'win32', modules,
    electron: {
      app: { isPackaged: false, getPath: () => info.outputDir, on() {} }, BrowserWindow: { fromWebContents: () => null },
      dialog: { showOpenDialog: async (options: Record<string, unknown>) => { it.asked.push(options); return { canceled: !chosen.length, filePaths: chosen } } },
      nativeImage: { ...nativeImage, createThumbnailFromPath: async (file: string, size: { width: number }) => { const made = await nativeImage.createThumbnailFromPath(file, size); await it.during(); return made } }
    }
  } as never)
  main.exports.registerAiIpc(() => main.sender, null)
  main.exports.registerIntegrationAttachmentsIpc(async (open: () => Promise<unknown>) => { it.held += 1; return open() })
  return Object.assign(it, {
    main, put: async (name: string, bytes: Uint8Array | string) => { const file = info.outputPath(name); await writeFile(file, bytes); return file },
    choose: async (...which: string[]) => { chosen = which; return (await main.invoke('integration:selectAttachments', { documents: true }) as Array<{ id: string; name: string }>) },
    read: (all: Array<{ id: string }>) => main.invoke('ai:plan', all.map(({ id }) => id)) as Promise<PlanAnswer>, connect: (engine: string) => main.invoke('ai:connect', engine, KEY) as Promise<AiState>
  })
}
/** The requests since then that had a document in them. */
const sentSince = (count: number) => ai.heard.slice(count).filter(({ body }) => JSON.stringify(body ?? '').includes('<document')).map(({ host }) => host)

test('the page sends only ids, and hears which document cannot be read', async ({}, info) => {
  const it = desk(info), { main, put, choose, read, connect, asked } = it
  const files = [await put('תוכנית.docx', docx(p('Design 8 hours'))), await put('scan.pdf', '%PDF-1.7 invented'), await put('old.doc', 'x'), await put('board.heic', 'ftypheic'), await put('broken.heic', 'x')]
  const one = await choose(files[0])
  expect(await read(one)).toEqual({ problem: 'key' })
  await connect('claude')
  ai.plans(found)
  expect(one).toEqual([expect.objectContaining({ name: 'תוכנית.docx' })])
  expect(JSON.stringify(one)).not.toContain(info.outputDir)
  expect(asked[0]).toMatchObject({ title: 'Choose the documents', buttonLabel: 'Choose', filters: [{ extensions: expect.arrayContaining(['docx', 'pdf', 'eml', 'heic', 'xlsx', 'doc']) }] })
  expect(it.held).toBe(1)
  expect(await read(one)).toEqual({ plan: found })
  expect(JSON.stringify(last())).toContain('Design 8 hours')
  // The picture of an iPhone is a JPEG when it leaves the computer.
  expect(await read(await choose(files[1], files[3]))).toEqual({ plan: found })
  expect(last().messages[0].content.flatMap((part: { source?: { media_type: string } }) => part.source?.media_type ?? [])).toEqual(['application/pdf', 'image/jpeg'])
  const before = ai.heard.length
  expect(await read(await choose(files[0], files[2]))).toEqual({ paper: 'old.doc', why: 'old' })
  expect(await read(await choose(files[0], files[4]))).toEqual({ paper: 'broken.heic', why: 'picture' })
  expect(await main.invoke('ai:plan', ['00000000-0000-4000-8000-000000000000'])).toEqual({ paper: '', why: 'gone' })
  await connect('deepseek')
  expect(await read(await choose(files[1]))).toEqual({ paper: 'scan.pdf', why: 'unseen' })
  expect(sentSince(before)).toEqual([])
  // What is wrong with documents is not wrong with the engine.
  await connect('claude')
  ai.meet('paper')
  expect(await read(one)).toEqual({ problem: 'file' satisfies AiProblem })
  expect(await main.invoke('ai:state')).toMatchObject({ problem: null })
  ai.meet('limit', 'limit')
  expect(await read(one)).toEqual({ problem: 'limit' })
  expect(await main.invoke('ai:state')).toMatchObject({ problem: 'limit' })
  // Cancelled, while the conversation of Smart Log goes on.
  ai.meet('hang')
  const count = ai.heard.length, reading = read(one)
  await expect.poll(() => ai.heard.length).toBe(count + 1)
  for (const kind of ['turn', 'think', 'connect']) await main.invoke('ai:stop', kind)
  expect(await main.invoke('ai:turn', { facts: '', turns: [{ from: 'person', text: 'Hello' }] })).toMatchObject({ step: { text: 'Hello.' } })
  await main.invoke('ai:stopPlan')
  expect(await reading).toEqual({ problem: 'stopped' })
})

test('documents go only to the engine that was in use when they were chosen', async ({}, info) => {
  const it = desk(info), { main, put, choose, read, connect } = it
  ai.plans(found)
  await connect('openai')
  const all = await choose(await put('plan.docx', docx(p('Design 8 hours'))), await put('board.heic', 'ftypheic'))
  for (const change of [() => main.invoke('ai:use', 'openai'), () => connect('deepseek'), () => main.invoke('ai:use', null), () => main.invoke('ai:forget', 'claude')]) {
    await connect('claude')
    const before = ai.heard.length
    it.during = change
    expect(await read(all)).toEqual({ problem: 'stopped' })
    expect(sentSince(before)).toEqual([])
  }
  await connect('claude')
  const before = ai.heard.length
  it.during = async () => {}
  expect(await read(all)).toEqual({ plan: found })
  expect(sentSince(before)).toEqual(['api.anthropic.com'])
})

test('an engine that stops in the middle of an answer is not called busy', async ({}, info) => {
  const { main, put, choose, read, connect } = desk(info), all = await choose(await put('plan.docx', docx(p('Design 8 hours'))))
  await connect('claude')
  await quickly(async () => {
    ai.meet('silent')
    expect(await read(all)).toEqual({ problem: 'silent' })
  })
  expect(await main.invoke('ai:state')).toMatchObject({ engine: 'claude', problem: null })
  expect(await read(all)).toMatchObject({ plan: { tasks: [{ name: 'Design' }] } })
})

/** A sheet of so many rows. */
const sheet = (rows: number) => xlsx(['<sheetData>' + Array.from({ length: rows }, (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i + 1}</v></c></row>`).join('') + '</sheetData>'])
/** What stands above the tasks of these files. */
const noted = ({ choose, read }: ReturnType<typeof desk>) => async (...files: string[]) => { const answer = await read(await choose(...files)); return 'plan' in answer ? answer.plan.note : answer }

test('rows of a sheet that are left out are told to the engine and to the person', async ({}, info) => {
  const it = desk(info), { put, connect } = it, note = noted(it)
  const short = await put('short.xlsx', sheet(5000)), long = await put('שעות.xlsx', sheet(5001)), other = await put('other.xlsx', sheet(6000))
  await connect('claude')
  ai.plans(found)
  expect(await note(short)).toBe('Two versions.')
  expect(JSON.stringify(last())).not.toContain('left out')
  expect(await note(short, long)).toBe('Only the first 5,000 rows of each sheet in \u2068שעות.xlsx\u2069 were read. \u2068Two versions.\u2069')
  expect(JSON.stringify(last())).toContain('| 5000 |\\n(The rows after 5000 are left out here.)\\n</document>')
  ai.plans({ ...found, note: '' })
  expect(await note(long, other)).toBe('Only the first 5,000 rows of each sheet in \u2068שעות.xlsx\u2069 and \u2068other.xlsx\u2069 were read.')
})

test('pictures and objects that are not read are told to the engine and to the person', async ({}, info) => {
  const it = desk(info), { put, connect } = it, note = noted(it), said = (part: string) => JSON.stringify(last()).includes(part)
  const picture = '<w:r><w:drawing><wp:inline><a:graphic><a:graphicData><pic:pic/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>', object = '<w:r><w:object><v:shape><v:imagedata/></v:shape><o:OLEObject ProgID="Excel.Sheet.12"/></w:object></w:r>'
  const plain = await put('plan.docx', docx(p('Design 8 hours'))), shot = await put('תוכנית.docx', docx(p('Their hours:') + p(picture))), other = await put('sow.docx', docx(p('Their hours:') + p(object))), long = await put('long.xlsx', sheet(5001))
  await connect('claude')
  ai.plans(found)
  expect(await note(plain)).toBe('Two versions.')
  expect(await note(plain, shot)).toBe('Pictures and embedded objects in \u2068תוכנית.docx\u2069 were not read. \u2068Two versions.\u2069')
  expect(said('Their hours:\\n[picture, not read]\\n</document>')).toBe(true)
  // Together with the word about the rows.
  expect((await note(shot, long, other) as string).replace(/[\u2068\u2069]/g, '')).toBe('Pictures and embedded objects in תוכנית.docx and sow.docx were not read. Only the first 5,000 rows of each sheet in long.xlsx were read. Two versions.')
  expect(said('Their hours:\\n[embedded object, not read]\\n</document>')).toBe(true)
  ai.plans({ ...found, note: '' })
  expect(await note(other)).toBe('Pictures and embedded objects in \u2068sow.docx\u2069 were not read.')
  // What cannot be read is said as before.
  ai.meet('limit', 'limit')
  expect(await note(other)).toEqual({ problem: 'limit' })
})

test('every page of a scan goes to the engine as a picture of its own', async ({}, info) => {
  const { put, choose, read, connect } = desk(info), scan = await put('scan.tif', tiff([0, 2]))
  await connect('claude')
  ai.plans(found)
  expect(await read(await choose(scan))).toHaveProperty('plan')
  const said = JSON.stringify(last())
  for (const page of [1, 2]) expect(said).toContain(`The document \\"scan.tif, page ${page}\\" is this file:`)
  expect(said.match(/"media_type":"image\/jpeg"/g)).toHaveLength(2)
})
