import { MantineProvider } from '@mantine/core'
import '@mantine/core/styles.css'
import { createRoot } from 'react-dom/client'
import type { AiState } from '../../src/ai/contract'
import { createBotti } from '../../src/botti/kept'
import type { ThoughtAnswer } from '../../src/botti/page'
import { readThought } from '../../src/botti/rules'
import { Botti } from '../../src/components/Botti'
import type { MailAnswer, MailApi, MailState, MailStep } from '../../src/mail/contract'
import type { MonthEntries } from '../../src/monthLoader'
import '../../src/index.css'
import '../../src/components/tray-ui.css'
import { MAIL, ROUTES, worldOf } from '../ai/botti-world'
import { entriesOf, rows, TODAY } from './botti-data'

// The whole screen of Botti with invented data, each state of the conversation as a scene of its own.
const root = createRoot(document.getElementById('root')!), wait = (ms = 60) => new Promise(done => setTimeout(done, ms))
const gives = (step: object): ThoughtAnswer => ({ thought: readThought(step)! })
const NEVER: MailState = { read: '', from: '', threads: 0, left: 0, account: '', tasks: [] }
/** A mailbox that answers, or one that goes on forever at this step. */
const mailbox = (state: MailState, at?: MailStep, answer: MailAnswer = { state: MAIL }): MailApi => {
  const listeners = new Set<(step: MailStep) => void>()
  return {
    state: async () => state, stop: async () => {}, mark: async () => {}, open: async () => {}, onStep: tell => { listeners.add(tell); return () => { listeners.delete(tell) } },
    read: async () => { if (!at) return answer; await wait(); listeners.forEach(tell => tell(at)); return new Promise(() => {}) }
  }
}
/** saves: so many reports were saved, changed or deleted. again: draws the screen once more, as the app does after each of them. */
let count = 0, saves = 0, again = () => {}
type Start = { engine?: AiState['engine']; answers?: ThoughtAnswer[]; mail?: MailApi | null; entries?: MonthEntries; world?: Parameters<typeof worldOf>[0] }
/** answers: what the engine says, one after the other. After the last one it thinks forever. */
function screen({ engine = 'claude', answers = [], mail = null, entries = entriesOf(), world = {} }: Start = {}) {
  const kept = createBotti(), left = [...answers], key = count++, { mail: _mail, ...look } = worldOf(world)
  Object.assign(window, { hrs: { ai: {
    onChange: () => () => {}, state: async () => ({ engine, model: '', modelName: '', kept: [], who: '', problem: null }), stop: async () => {}, stopThreads: async () => {}, threads: async () => ({ problem: 'busy' }),
    think: () => { const next = left.shift(); return next ? Promise.resolve(next) : new Promise(() => {}) }
  } } })
  again = () => root.render(<MantineProvider defaultColorScheme="dark"><div id="tray-panel"><Botti key={key} month="2026-12" today={TODAY} scopeKey="me" months={{ subscribe: () => () => {}, of: () => entries, retry() {} }} onRetry={() => {}} kept={kept} mail={mail} around={[]}
    source={() => ({ routes: ROUTES, look })} seen={() => ({ saves })} customerName={name => name} customerOf={() => ''} onOpenDay={() => {}} onLog={() => {}} onConnect={() => {}} onAccess={() => {}} /></div></MantineProvider>)
  again()
  return kept
}
/** Types this and sends it, like a person. */
async function ask(kept: ReturnType<typeof createBotti>, text: string) {
  await wait(120)
  kept.ask.write(text)
  await wait()
  document.querySelector<HTMLElement>('.bo-send')!.click()
  await wait(400)
}
const late = (month: string): MonthEntries => ({ ...entriesOf(), [month]: { state: 'error', seen: null, made: null, at: 0 } })
const WEEKS = gives({ kind: 'look', doing: 'Reading Acme, week by week', look: [{ about: 'reports', from: '2026-10-01', to: '2026-12-17', customers: ['Acme'], by: 'week' }] })
const PAGE = gives({ kind: 'page', say: 'Acme goes up and down with the payments screen.', views: [{ as: 'chart', title: 'Acme by week', table: 5, layers: [{ mark: 'bar', x: 'Week', y: 'Hours' }] }], next: ['Only the payments screen', 'Together with Contoso'] })
const WHICH = gives({ kind: 'ask', text: 'Which project of Contoso?', choices: ['Reports', 'Meetings', 'Both'] }), HEBREW = gives({ kind: 'ask', text: 'לספור גם את הפגישות?', choices: ['כן, עם הפגישות', 'רק עבודה'] })
Object.assign(window, { scenes: {
  start: () => { screen() },
  bare: () => { screen({ engine: null }) },
  empty: () => { screen({ entries: {} }) },
  lost: () => { screen({ entries: late('2026-10') }) },
  busy: async () => { await ask(screen({ answers: [WEEKS] }), 'How did Acme go since October?') },
  answer: async () => { await ask(screen({ answers: [WEEKS, PAGE] }), 'How did Acme go since October?') },
  old: async () => { await ask(screen({ answers: [WEEKS, PAGE] }), 'How did Acme go since October?'); saves++; again(); await wait(200) },
  asks: async () => { await ask(screen({ answers: [WHICH] }), 'How much did Contoso take?') },
  hebrew: async () => { await ask(screen({ answers: [HEBREW] }), 'כמה שעות היו לגלים החודש?') },
  earlier: async () => { const kept = screen({ engine: null }); await ask(kept, 'Hours by customer in December'); await ask(kept, 'Hours by week in November') },
  report: async () => { await ask(screen({ engine: null }), 'Acme 3 hours today') },
  unclear: async () => { await ask(screen({ engine: null }), 'Why is the sky blue?') },
  invite: () => { screen({ mail: mailbox(NEVER) }) },
  mail: () => { screen({ mail: mailbox(MAIL) }) },
  reading: async () => { await ask(screen({ mail: mailbox({ ...MAIL, read: '2026-12-16T06:00:00Z' }, { at: 'engine', done: 12, of: 46 }), answers: [gives({ kind: 'look', doing: 'Looking at your mail', look: [{ about: 'mail', from: '2026-12-03', to: '2026-12-17' }] })] }), 'What do I still owe people?') }
} })
