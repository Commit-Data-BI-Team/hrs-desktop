import { MantineProvider } from '@mantine/core'
import '@mantine/core/styles.css'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { AiProblem } from '../../src/ai/contract'
import '../../src/index.css'
import '../../src/components/tray-ui.css'
import '../../src/components/Botti.css'
import { MailReading } from '../../src/components/MailReading'
import { MailTasks } from '../../src/components/MailTasks'
import type { MailAnswer, MailApi, MailMove, MailState, MailStep, MailTask, MicrosoftProblem } from '../../src/mail/contract'
import { readingOf } from '../../src/mail/reading'

// What Botti shows of the mail, with invented mail: the way to it, below a question, and the tasks in a card.
// Every scene decides what a reading says on its way and how it ends.
const TODAY = '2026-12-17'
const at = (day: number, hour = 9, minute = 0) => `2026-12-${String(day).padStart(2, '0')}T${String(hour - 2).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`
const from = (who: string) => (day: number, hour?: number): MailMove => ({ at: at(day, hour), who, mine: false })
const dana = from('Dana Levi'), omer = from('Omer Cohen'), tal = from('Tal Ron'), noa = from('נועה בר'), gil = from('גיל אלון')
const me = (day: number, hour?: number): MailMove => ({ at: at(day, hour), who: 'Ada Example', mine: true })
const task = (id: string, todo: string, who: string, subject: string, patch: Partial<MailTask>): MailTask => ({
  id, todo, quote: '', subject, who, people: [], domains: ['contoso.example.com'], asked: at(16), due: '', kind: 'do', state: 'open', answered: '', moves: [], mark: '', ...patch
})
const TASKS: MailTask[] = [
  task('contract', 'Send Dana the signed contract of the support package', 'Dana Levi', 'RE: Support package 2027', {
    quote: 'We need the signed contract by Tuesday, otherwise the support stops at the end of the month.', asked: at(10), due: '2026-12-15', people: ['Omer Cohen', 'Michal Shani'],
    moves: [dana(2), me(3), omer(3, 15), dana(6), me(7), dana(8), omer(9), dana(10)]
  }),
  task('golive', 'לאשר לגיל את מועד העלייה לאוויר', 'גיל אלון', 'השב: עלייה לאוויר של ממשק ההזמנות', {
    quote: 'אפשר לסגור על יום שני בבוקר? אנחנו צריכים תשובה עד מחר בצהריים.', kind: 'reply', domains: ['galim.example.com'], due: '2026-12-17', people: ['נועה בר'], moves: [me(14), gil(16)]
  }),
  task('summary', 'לשלוח לנועה את סיכום הפגישה עם רשימת הפערים', 'נועה בר', 'פגישת אפיון דוחות', {
    quote: 'אשלח לך את הסיכום עד יום ראשון.', kind: 'promise', domains: ['oranim.example.com'], asked: at(15), due: '2026-12-20', answered: at(15, 17), moves: [noa(15), me(15, 17)]
  }),
  task('prices', 'Compare the new price list with last year, write down what changed and send it to Omer and to the finance team', 'Omer Cohen', 'Price list', {
    quote: 'Could you go over the attached price list and tell us what is different from last year?', domains: ['globex.example.com'], asked: at(14), due: '2026-12-24', answered: at(15, 11), moves: [omer(14), me(15, 11)]
  }),
  task('access', 'Answer Tal about the access to the test server', 'Tal Ron', 'Access to the test server', {
    quote: 'Who can open the test server for our team?', kind: 'reply', domains: ['northwind.example.com'], asked: at(8), moves: [tal(8), tal(13)]
  }),
  task('refunds', 'לענות לדנה אם ה-API של ההזמנות תומך בביטול חלקי', 'Dana Levi', 'API של ההזמנות', { quote: 'האם ה-API תומך בביטול של חלק מההזמנה?', kind: 'reply', asked: at(14), moves: [dana(14)] }),
  task('charts', 'Add the two missing charts to the sales dashboard', 'Michal Shani', 'Sales dashboard', { domains: ['example.com'], asked: at(13), answered: at(16, 10), moves: [from('Michal Shani')(13), me(16, 10)] }),
  task('users', 'Get the list of users for the migration from Omer', 'Omer Cohen', 'Migration: list of users', {
    domains: ['globex.example.com'], state: 'waiting', asked: at(9), answered: at(14), due: '2026-12-20', moves: [omer(9), me(14)]
  }),
  task('files', 'לקבל את קובצי הבדיקה', 'גיל אלון', 'קבצים לבדיקה', { domains: ['galim.example.com'], state: 'waiting', asked: at(7), answered: at(10), moves: [gil(7), me(10)] }),
  task('invoice', 'Send the invoice for November', 'Dana Levi', 'Invoice November', { state: 'done', asked: at(6), answered: at(7), moves: [dana(6), me(7), dana(7, 16)] }),
  task('hours', 'לעדכן את נועה בשעות של נובמבר', 'נועה בר', 'שעות נובמבר', { domains: ['oranim.example.com'], asked: at(9), moves: [noa(9)], mark: 'done' }),
  task('training', 'Confirm the training on Wednesday', 'Tal Ron', 'Training', { domains: ['northwind.example.com'], state: 'done', asked: at(13), answered: at(13, 12), moves: [tal(13), me(13, 12)] })
]
const CUSTOMERS: Record<string, string> = { 'contoso.example.com': 'Contoso', 'galim.example.com': 'גלים', 'oranim.example.com': 'אורנים', 'globex.example.com': 'Globex', 'northwind.example.com': 'Northwind' }
const NEVER: MailState = { read: '', from: '', threads: 0, left: 0, account: '', tasks: [] }
const known = (patch: Partial<MailState> = {}): MailState => ({ read: at(17, 14, 5), from: '2026-12-03', threads: 120, left: 0, account: 'ada@example.com', tasks: TASKS, ...patch })

type Script = { state?: MailState; steps?: MailStep[]; /** Without one the reading goes on for ever. */ end?: MailAnswer; broken?: ('state' | 'mark' | 'open')[] }
function mailOf({ state = known(), steps = [], end, broken = [] }: Script): MailApi {
  let hear: (step: MailStep) => void = () => {}, stop = () => {}, now = state
  const fine = async (what: 'state' | 'mark' | 'open') => { if (broken.includes(what)) throw new Error('No answer') }
  return {
    state: async () => { await fine('state'); return now },
    read: () => new Promise(done => {
      stop = () => done({ stopped: true })
      setTimeout(() => { steps.forEach(step => hear(step)); if (end) { if ('state' in end) now = end.state; done(end) } }, 20)
    }),
    stop: async () => { setTimeout(stop, 2000) },
    mark: async (id, mark) => { await fine('mark'); now = { ...now, tasks: now.tasks.map(task => task.id === id ? { ...task, mark } : task) } },
    open: () => fine('open'),
    onStep: handler => { hear = handler; return () => { hear = () => {} } }
  }
}

let duo = () => {}, line: (text: string) => void = () => {}
Object.assign(window, { say: (text: string) => line(text), ask: () => duo(), hrs: {
  onMeetingsDuoActionRequired: (handler: () => void) => { duo = handler; return () => {} }, onMeetingsProgress: (handler: (text: string) => void) => { line = handler; return () => {} },
  selectMeetingsDuoAction: () => new Promise(() => {})
} })

const root = createRoot(document.getElementById('root')!), wait = (ms = 60) => new Promise(done => setTimeout(done, ms))
let scene = 0
const show = (part: ReactNode) => {
  localStorage.clear()
  root.render(<MantineProvider defaultColorScheme="dark"><div id="tray-panel"><div className="tu bo" lang="en" dir="ltr" key={++scene}>{part}</div></div></MantineProvider>)
  return wait()
}
const press = async (selector: string, at = 0) => { document.querySelectorAll<HTMLElement>(selector)[at].click(); await wait(320) }
const way = { onConnect: () => {}, onAccess: () => {} }, list = { today: TODAY, customerOf: (domains: string[]) => CUSTOMERS[domains[0]] ?? '', onLog: (text: string) => { document.title = text } }

/** Below a question that waits for the mail. The first time it takes a press. */
async function asks({ frame = part => part, state = known(), ...script }: Script & { frame?: (part: ReactNode) => ReactNode }, allow = true) {
  const mail = mailOf({ ...script, state })
  await show(frame(<MailReading {...way} mail={mail} engine="chatgpt" />))
  void readingOf(mail).ready('chatgpt')
  await wait()
  if (allow && !state.read) await press('.mr-do'); else await wait(320)
}
const signing: MailStep[] = [{ at: 'sign-in', done: 0, of: 0 }], finding: MailStep[] = [{ at: 'engine', done: 12, of: 30 }]
const microsoft = (problem: MicrosoftProblem, why = '') => asks({ state: NEVER, end: { microsoft: problem, why } })
const ai = (problem: AiProblem, left = 0) => asks({ state: NEVER, end: { ai: problem, state: known({ left }) } })

/** The question on the screen of Botti, and what stands below it while it is answered. */
const Ask = ({ words = '', children }: { words?: string; children?: ReactNode }) => (
  <section className="bo-ask" aria-label="Ask Botti">
    <div className="bo-field"><textarea rows={1} readOnly={!!words} defaultValue={words} placeholder="Ask anything about your work" aria-label="Your question" /><div className="bo-field-end"><span className="tu-small tu-muted">ChatGPT</span></div></div>
    {words && <ol className="bo-steps"><li>Looking for open tasks in your mail…</li></ol>}
    {children}
  </section>
)
const below = (part: ReactNode) => <Ask words="What do I still owe Contoso?">{part}</Ask>
/** Tasks as a page of Botti shows them. dir: a Hebrew page begins at the right. */
const Card = ({ title, tasks, first, broken, dir }: { title: string; tasks: MailTask[]; first?: number; broken?: Script['broken']; dir?: 'rtl' }) => (
  <section className="tu-card" dir={dir}><h3 className="tu-title" style={{ marginBottom: 10 }}>{title}</h3><MailTasks {...list} mail={mailOf({ broken })} tasks={tasks} first={first} /></section>
)
const row = (id: string) => `[data-task="${id}"]`, OPEN = TASKS.filter(({ state, mark }) => state === 'open' && !mark)
const card = (patch: Partial<Parameters<typeof Card>[0]> = {}) => show(<Card title="Still to do" tasks={OPEN} {...patch} />)

Object.assign(window, { scenes: {
  // Below a question.
  asks: () => asks({ state: NEVER }, false),
  signin: () => asks({ state: NEVER, steps: signing }),
  duo: async () => { await asks({ state: NEVER, steps: signing }); duo() },
  code: async () => { await asks({ state: NEVER, steps: signing }); duo(); await wait(); await press('.mr-acts > .tu-btn', 2) },
  phone: async () => { await asks({ state: NEVER, steps: signing }); line('DUO push request confirmed.') },
  moves: () => asks({ state: known({ engine: 'claude' }) }),
  consent: () => asks({ state: NEVER, steps: [{ at: 'permission', done: 0, of: 0 }] }),
  reading: () => asks({ state: NEVER, steps: [{ at: 'mail', done: 40, of: 120 }] }),
  finding: () => asks({ steps: finding }),
  slowly: () => asks({ state: NEVER, steps: [{ ...finding[0], slow: true }] }),
  stopping: async () => { await asks({ steps: finding }); await press('.mr-do') },
  user: () => microsoft('user'), password: () => microsoft('password'), late: () => microsoft('late'), chrome: () => microsoft('chrome'), permission: () => microsoft('permission'), admin: () => microsoft('admin'),
  declined: () => microsoft('declined'), busy: () => microsoft('busy', 'Another Microsoft sign-in is still running. Try again when it is done.'), unapproved: () => microsoft('duo'), network: () => microsoft('network'), other: () => microsoft('other', 'This account has no mailbox in the cloud.'),
  key: () => ai('key'), credit: () => ai('credit', 7), limit: () => ai('limit', 7), refused: () => ai('refused'), form: () => ai('form', 3), offline: () => ai('network', 30),
  renew: () => asks({ end: { microsoft: 'password' } }), again: () => asks({ end: { microsoft: 'network' } }),
  locked: () => asks({ state: { ...NEVER, locked: true } }, false),
  // The same where they stand.
  question: () => asks({ state: NEVER, frame: below }, false),
  answering: () => asks({ frame: below, steps: finding }),
  stuck: () => asks({ frame: below, end: { microsoft: 'network' } }),
  // Tasks in a card.
  tasks: () => card(),
  opened: async () => { await card(); await press(`${row('contract')} > button`) },
  hebrew: async () => { await card(); await press(`${row('golive')} > button`) },
  unfolded: async () => { await card(); await press(`${row('contract')} > button`); await press('.mt-moves .tu-link') },
  ticked: async () => { await card(); await press(`${row('golive')} > button`); await press('.mt-acts > .tu-btn') },
  hidden: async () => { await card(); await press(`${row('golive')} > button`); await press('.mt-more > .is-quiet') },
  unsaved: async () => { await card({ broken: ['mark'] }); await press(`${row('golive')} > button`); await press('.mt-acts > .tu-btn') },
  undone: async () => { const broken: Script['broken'] = []; await card({ broken }); await press(`${row('golive')} > button`); await press('.mt-acts > .tu-btn'); broken.push('mark'); await press(`${row('golive')} button`) },
  answer: () => card({ title: 'Contoso waits for you', tasks: OPEN.filter(({ domains }) => domains[0] === 'contoso.example.com') }),
  groups: () => card({ title: 'From your mail', tasks: TASKS }),
  finished: async () => { await card({ title: 'Done in December', tasks: TASKS.filter(({ state, mark }) => state === 'done' || mark) }); await press(`${row('hours')} > button`) },
  short: () => card({ title: 'From your mail', tasks: TASKS, first: 4 }),
  whole: async () => { await card({ title: 'From your mail', tasks: TASKS, first: 4 }); await press('.mt-all') },
  // The same on a Hebrew page.
  right: async () => { await card({ title: 'מה אני חייב', tasks: TASKS, dir: 'rtl' }); await press(`${row('contract')} > button`) },
  righthebrew: async () => { await card({ title: 'מה אני חייב', tasks: OPEN, first: 4, dir: 'rtl' }); await press(`${row('golive')} > button`) },
  rightticked: async () => { await card({ title: 'מה אני חייב', tasks: OPEN, first: 4, dir: 'rtl' }); await press(`${row('contract')} > button`); await press('.mt-acts > .tu-btn') }
} })
