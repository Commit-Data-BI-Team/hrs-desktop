import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Select } from '@mantine/core'
import type { AiModel, AiProblem, AiState, EngineId } from '../ai/contract'
import { BILLING, SERVICES, USAGE, azureOf, type Service } from '../ai/engines'
import { useAi } from '../ai/useAi'
import { problemText } from '../ai/words'
import logo from '../assets/chatgpt.svg'
import { readingOf } from '../mail/reading'
import { isWeb, keepText } from '../shell'
import { downloadSize, type ModelState, type SetupAction } from '../smartLogContract'
import { glide, Slide } from './motion'
import { pickField } from './PickField'
import { Bar, Fact, Field, Item, Link, Press, Row, useAsk, Wrong, type Ask } from './SettingsParts'

// The row "AI": which engine reads what the person writes. Opened, it has a line for every engine. Below the one in use
// stand its model and where the text goes, below another one its key or its sign-in.

export type LocalModel = { model: ModelState | null; change: (action: SetupAction) => Promise<void> }
const api = () => window.hrs.ai!
const ALL = Object.keys(SERVICES) as Service[], FIRST: Service[] = ['claude', 'chatgpt', 'gemini']
/** On a phone it is another computer than the one in the hand. */
const COMPUTER = isWeb ? 'the computer' : 'this computer'

const title = (id: Service, model: string) => { const { name } = SERVICES[id]; return !model ? name : model.startsWith(name) ? model : `${name}, ${model}` }
const never = () => () => {}
/** Where the text goes, and what goes with it: the mail as soon as the person allowed that this service reads it. */
function Where({ id, team }: Pick<Panel, 'id' | 'team'>) {
  const mail = window.hrs.mail ? readingOf(window.hrs.mail) : null, isRead = useSyncExternalStore(mail?.subscribe ?? never, () => { const { read, engine = id } = mail?.get().state ?? {}; return Boolean(read) && engine === id })
  useEffect(() => { void mail?.load() }, [mail])
  return <p className="tu-muted">{`Text, tasks, meetings${isRead ? ', mail' : ''}${team ? ', hours and the team' : ' and hours'} go to ${SERVICES[id].to}.${id === 'gemini' ? ' Google uses what is sent with a free key.' : ''}`}</p>
}
/** For the closed row: only what does not pass by itself. */
const needs = (id: Service, { problem, signedIn }: AiState) => {
  if (problem === 'withheld' || problem === 'off' || problem === 'billing') return problemText(problem, id)
  const what = problem === 'key' ? `needs a new ${signedIn ? 'sign-in' : 'key'}` : problem === 'credit' ? 'has no credit left' : problem === 'limit' && 'has reached its limit'
  return what && `${SERVICES[id].name} ${what}`
}
/** What a press met. 'lost': the app behind this page did not answer, as on a phone without a network. */
type Met = AiProblem | 'lost'
/** In words, above the press that helps. */
const happened = (id: Service, problem: Met, signedIn = false) => {
  const { name } = SERVICES[id]
  return {
    key: `${name} did not accept this ${signedIn ? 'sign-in' : 'key'}.`,
    credit: `${signedIn ? '' : 'The key is right, but '}${name} has no credit left.`,
    limit: `${name} has reached its limit.${id === 'chatgpt' ? '' : ' Try again later.'}`,
    busy: `${name} has a problem at the moment. Try again later.`,
    network: id === 'azure' ? 'Not reached. Check the address and the deployment.' : `There is no connection to ${name}.`,
    refused: signedIn ? `${name} did not allow it.` : 'This key has no model that can do this.',
    form: 'The last answer could not be read. Try another model.',
    program: 'The sign-in did not work on this computer. An API key works too.',
    withheld: `HRS did not get the saved ${signedIn ? 'sign-in' : 'key'} from ${COMPUTER}. Allow it the next time, or disconnect and connect again.`,
    off: 'The Gemini API is turned off in the Google project.',
    billing: 'The Google project has no billing.',
    lost: 'There is no connection.',
    file: '',
    stopped: ''
  }[problem]
}

/** One press for an engine. What the page shows after it is always what the app has. */
type Run = (place: string, id: EngineId, work: () => Promise<AiState>) => Promise<Met | null>
type Panel = { id: Service; ask: Ask; run: Run; /** Who sees colleagues can ask about them. */ team: boolean }

export function AiRow({ model, change, team }: LocalModel & { team: boolean }) {
  const [state, setState] = useAi()
  const ask = useAsk()
  // undefined: the line of the engine in use is the open one.
  const [open, setOpen] = useState<EngineId | null | undefined>()
  const [more, setMore] = useState(false)
  /** What stands under the line of an engine after a press there. A form says it itself. */
  const [met, setMet] = useState<{ id: EngineId; text: string } | null>(null)
  const phase = model?.phase ?? 'unsupported', local = phase === 'ready'
  const engine = state?.engine && state.engine !== 'local' ? state.engine : local ? 'local' : null
  const shown = open === undefined ? engine : open
  // Whoever fetches a key or signs in on a phone may find the page loaded anew. The same line is open then; a key is never put aside.
  const left = useRef<() => string>(() => '')
  left.current = () => (shown && shown !== engine ? shown : '')
  useEffect(() => keepText('ai', () => left.current(), kept => setOpen(kept as EngineId)), [])
  const run: Run = (place, id, work) => {
    setMet(null)
    return ask.press(place, async () => {
      const problem = await work().then(next => next.problem, () => 'lost' as const)
      await api().state().then(setState, () => {})
      if (problem === 'lost' && place !== 'connect') setMet({ id, text: 'There is no connection.' })
      return problem
    })
  }
  const then = () => setOpen(undefined)
  const use = (id: Service) => run('use', id, () => api().use(id)).then(then)
  const off = () => run('off', engine!, async () => { if (local) await change('disable'); return api().use(null) }).then(then)
  const forget = (id: Service) => run('forget', id, () => api().forget(id)).then(problem => {
    then()
    if (problem === 'network') setMet({ id, text: `Disconnected here, but ${SERVICES[id].name} was not reached.` })
  })
  const note = (id: EngineId) => met?.id === id && <div className="tu-note is-warn" role="status">{met.text}</div>

  const kept = state?.kept ?? []
  const main = ALL.filter(id => FIRST.includes(id) || kept.includes(id)), rest = ALL.filter(id => !main.includes(id) && id !== 'openai')
  const line = (id: Service) => {
    const used = engine === id, opened = shown === id, ready = kept.includes(id) && !(used && state!.problem === 'key')
    const end = <Press look="quiet" word="Disconnect" wait="Disconnecting…" about={SERVICES[id].name} busy={ask.busy === 'forget'} disabled={Boolean(ask.busy)} onPress={() => void forget(id)} />
    return (
      <Line key={id} name={SERVICES[id].name} open={opened} word={used ? 'In use' : kept.includes(id) ? 'Use' : opened ? '' : 'Connect'}
        onPress={() => (kept.includes(id) && !used ? void use(id) : glide(() => { setMet(null); setOpen(opened ? null : id) }))}>
        {!opened || !state ? note(id) : <>
          {note(id)}
          {ready ? <Used {...{ id, run, team, state }} end={<><Press look="link" word="Turn off" about={SERVICES[id].name} disabled={Boolean(ask.busy)} onPress={() => void off()} />{end}</>} />
            : <Connect {...{ id, ask, run, team, state }} ended={kept.includes(id)} end={kept.includes(id) && end} onDone={() => setOpen(now => (now === id ? undefined : now))} />}
        </>}
      </Line>
    )
  }
  const said = engine && engine !== 'local' && needs(engine, state!)
  const layout = JSON.stringify([state, phase, met, ask.last])
  return (
    <Slide when={layout}>
      <Row id="ai" name="AI" fact={
        !state ? <Fact>Checking…</Fact> : said ? <Fact tone={state.problem === 'key' ? 'bad' : 'warn'} title={said}>{said}</Fact>
          : <Fact>{engine === 'local' ? `On ${COMPUTER}` : engine ? title(engine, state.modelName) : phase === 'engine' || phase === 'model' ? 'Downloading…' : 'Not connected'}</Fact>
      }>
        <div className="set-engines">
          {main.map(line)}
          {model && phase !== 'unsupported' && (
            <OnComputer model={model} change={change} open={shown === 'local'} used={engine === 'local'} busy={Boolean(ask.busy)} note={note('local')}
              onOpen={() => glide(() => setOpen(shown === 'local' ? null : 'local'))} onOff={() => void off()}
              onUse={() => void run('use', 'local', async () => { if (!local) await change('enable'); return api().use('local') }).then(then)} />
          )}
          {more ? rest.map(line) : rest.length > 0 && <Item><div className="set-row"><Press look="link" word="More" about="engines" onPress={() => glide(() => setMore(true))} /></div></Item>}
        </div>
      </Row>
    </Slide>
  )
}

/** One engine: its name, and at the end what a press does or that it is in use. */
const Line = ({ name, word, open, onPress, children }: { name: string; word: string; open: boolean; onPress: () => void; children: ReactNode }) => (
  <Item>
    <button type="button" className="tu-open" aria-expanded={open} onClick={onPress}>
      <span className="set-fact is-name">{name}</span>
      {word && <span className={word === 'In use' ? 'tu-muted' : 'set-connect'}>{word}</span>}
      <i className="tu-chevron is-end" aria-hidden="true" />
    </button>
    {children && <div className="tu-inside">{children}</div>}
  </Item>
)

/** The engine in use. */
function Used({ id, state, run, team, end }: Pick<Panel, 'id' | 'run' | 'team'> & { state: AiState; end: ReactNode }) {
  const [models, setModels] = useState<AiModel[]>([])
  useEffect(() => {
    let here = true
    void api().models().then(list => { if (here) setModels(list) }, () => {})
    return () => { here = false }
  }, [id])
  const all = models.some(one => one.id === state.model) ? models : [{ id: state.model, name: state.modelName }, ...models]
  const { problem, signedIn } = state, note = problem && problem !== 'refused' && happened(id, problem, signedIn)
  return (
    <div className="set-part">
      {note && <div className="tu-note is-warn" role="status">{note}</div>}
      {state.who && <p><bdi>{state.who}</bdi></p>}
      {id !== 'azure' && (
        <Select {...pickField()} searchable={false} onFocus={undefined} label="Model" data={all.map(({ id, name }) => ({ value: id, label: name }))} value={state.model}
          onChange={model => { if (model) void run('model', id, () => api().model(model)) }} />
      )}
      {id === 'chatgpt' && <div className="set-line"><span>Using your ChatGPT plan</span><Link look={problem === 'limit' ? 'go' : 'link'} word="Manage usage" to={USAGE} /></div>}
      {id === 'claude' && signedIn && <Paid isEmpty={problem === 'credit'} />}
      <Where id={id} team={team} />
      <div className="set-foot">{end}</div>
    </div>
  )
}

/** What a sign-in to Claude costs. It is no part of a Claude plan. */
const Paid = ({ isEmpty = false }: { isEmpty?: boolean }) => (
  <div className="set-line"><span className="tu-muted">Claude Console account, paid per use.</span><Link look={isEmpty ? 'go' : 'link'} word="Billing" to={BILLING} /></div>
)

type Connecting = Panel & { state: AiState; /** It was connected, and its key or its sign-in does not count any more. */ ended: boolean; end: ReactNode; onDone: () => void }
function Connect(props: Connecting) {
  const { id, ended, end, state } = props, either = id === 'claude', keyEnded = either && ended && !state.signedIn
  const [byKey, setByKey] = useState(keyEnded && !state.signingIn)
  if (id !== 'chatgpt' && (!either || isWeb)) return <Key {...props} />
  const turn = (on: boolean) => () => glide(() => setByKey(on)), signing = { ...props, ended: ended && !keyEnded, onKey: turn(true) }
  if (!byKey) return either ? <ClaudeSignIn {...signing} /> : <SignIn {...signing} />
  return either ? <Key {...props} ended={keyEnded} end={<><Press look="link" word="Sign in with the browser" onPress={turn(false)} />{end}</>} />
    : <Key {...props} id="openai" ended={false} end={<Press look="link" word="ChatGPT plan" onPress={turn(false)} />} />
}

function Key({ id, ask, run, team, ended, end, onDone }: Connecting) {
  const [key, setKey] = useState(''), [address, setAddress] = useState(''), [deployment, setDeployment] = useState('')
  const { name, key: page } = SERVICES[id], azure = id === 'azure', busy = ask.busy === 'connect'
  const [met, setMet] = useState(ended ? `${name} does not accept the saved key.` : '')
  const ready = Boolean(key.trim() && (!azure || address.trim() && deployment.trim()))
  const connect = async () => {
    const { host } = azureOf(address)
    const problem = azure && !host ? 'network' : await run('connect', id, () => api().connect(id, key, azure ? `https://${host}/openai/deployments/${deployment.trim()}` : undefined))
    setMet(problem ? happened(id, problem) : '')
    if (!problem) onDone()
  }
  return (
    <form className="set-part" onSubmit={event => { event.preventDefault(); if (ready && !ask.busy) void connect() }}>
      {azure && (
        <>
          <Field label="Address of the resource" hint="https://….openai.azure.com" value={address} onChange={text => { setAddress(text); setDeployment(azureOf(text).deployment || deployment) }} />
          <Field label="Deployment" value={deployment} onChange={setDeployment} />
        </>
      )}
      <Field label={ended ? 'New API key' : 'API key'} token value={key} onChange={setKey} />
      {met && <Wrong running={busy}>{met}</Wrong>}
      <Where id={id} team={team} />
      <div className="set-foot">
        <Press submit look="go" word="Connect" wait="Connecting…" about={name} busy={busy} disabled={!ready || Boolean(ask.busy)} />
        {busy ? <Press look="quiet" word="Cancel" about={name} onPress={() => void api().stop('connect')} /> : <Link word="Get a key" to={page} />}
        {!busy && end}
      </div>
    </form>
  )
}

type Signing = Connecting & { onKey: () => void }
/** A sign-in in the browser of this computer: what starts it or what it waits for, and below it what belongs to it. */
const Browser = ({ id, team, wrong, foot, children }: Pick<Panel, 'id' | 'team'> & { wrong: ReactNode; foot: ReactNode; children?: ReactNode }) => (
  <div className="set-part">
    {wrong}
    <div className="set-foot">{foot}</div>
    {children}
    <Where id={id} team={team} />
  </div>
)
const WAITING = <span role="status">Waiting for the browser…</span>, LATE = 'That took too long. Start again.', ENDED = 'This sign-in has ended.'

/** "Continue with ChatGPT". On the computer the browser comes back by itself. On a phone its last page cannot be opened, and its address is pasted here. */
function SignIn({ ask, run, team, ended, end, onDone, onKey }: Signing) {
  const [way, setWay] = useState<{ address: string; who: string } | null>(null)
  const [pasted, setPasted] = useState('')
  const [met, setMet] = useState(ended ? ENDED : '')
  const last = useRef(0), busy = ask.busy === 'connect'
  const said = (problem: Met | null) => setMet(!problem ? '' : problem === 'form' ? 'This is not the address of the last page.' : problem === 'stopped' ? LATE : happened('chatgpt', problem, true))
  const begin = async (other = false) => {
    const mine = ++last.current
    try {
      const next = await api().signIn(other)
      if (last.current !== mine) return
      setWay(next)
      if (isWeb) return
      window.open(next.address, '_blank', 'noreferrer')
      setMet('')
      const { problem } = await api().signedIn('')
      if (last.current === mine) { setWay(null); said(problem); if (!problem) onDone() }
    } catch { if (last.current === mine) said('lost') }
  }
  // A phone opens a page only right at the press, so its address is there before.
  useEffect(() => { if (isWeb) void begin(); return () => { last.current++ } }, [])
  const paste = async () => {
    const problem = await run('connect', 'chatgpt', () => api().signedIn(pasted))
    // Every other answer has ended this attempt.
    if (problem && problem !== 'form' && problem !== 'lost') { setPasted(''); await begin() }
    said(problem)
    if (!problem) onDone()
  }
  const button = <><img src={logo} alt="" />Continue with ChatGPT</>
  const go = isWeb && way ? <a className="set-chatgpt" href={way.address} target="_blank" rel="noreferrer">{button}</a>
    : <button type="button" className="set-chatgpt" onClick={() => void begin()}>{button}</button>
  const who = way?.who && <div className="set-line"><bdi className="set-fact is-name">{way.who}</bdi><Press look="link" word="Another account" about="ChatGPT" onPress={() => void begin(true)} /></div>
  const wrong = met && <Wrong running={busy}>{met}</Wrong>
  const other = <Press look="link" word="API key" about="ChatGPT" onPress={onKey} />
  if (!isWeb) return (
    <Browser id="chatgpt" team={team} wrong={wrong} foot={way ? <>{WAITING}<Link word="Open again" to={way.address} /></> : <>{go}{other}{end}</>}>{who}</Browser>
  )
  return (
    <form className="set-part" onSubmit={event => { event.preventDefault(); if (pasted.trim() && !ask.busy) void paste() }}>
      <ol className="set-steps">
        <li>{go}{who}</li>
        <li>The last page does not open. Copy its address and paste it here.</li>
      </ol>
      <Field label="Address of the last page" value={pasted} onChange={setPasted} />
      {wrong}
      <Where id="chatgpt" team={team} />
      <div className="set-foot">
        <Press submit look="go" word="Connect" wait="Connecting…" about="ChatGPT" busy={busy} disabled={!pasted.trim() || Boolean(ask.busy)} />
        {other}{end}
      </div>
    </form>
  )
}

/** The sign-in to Claude. The program that does it is fetched the first time. How far it is stands in the state, so a page that was loaded again still shows it. */
function ClaudeSignIn({ state, ask, team, ended, end, onDone, onKey }: Signing) {
  const now = state.signingIn, page = now?.at === 'browser' ? now.page : ''
  const [met, setMet] = useState(ended ? ENDED : '')
  const [code, setCode] = useState<string | null>(null), [isWrong, setWrong] = useState(false), [isLong, setLong] = useState(false)
  const cancelled = useRef(false), fetches = now?.at === 'program'
  useEffect(() => {
    if (!fetches) return setLong(false)
    const timer = setTimeout(() => setLong(true), 1000)
    return () => clearTimeout(timer)
  }, [fetches])
  const wait = async (join: boolean) => {
    cancelled.current = false; setMet(''); setCode(null); setWrong(false)
    const problem = await api().signInClaude(join).then((next): Met | null => next.problem, (): Met => 'lost')
    if (!problem) return onDone()
    setMet(cancelled.current ? '' : problem === 'stopped' ? LATE : problem === 'form' ? 'This code did not work. Start again.' : problem === 'network' ? 'That did not work. Check your internet.' : happened('claude', problem, true))
  }
  // The line was closed, or the page loaded again, in the middle of it.
  useEffect(() => { if (now) void wait(true) }, [])
  const enter = async (code: string) => setWrong(!await api().signInCode(code))
  const cancel = <Press look="quiet" word="Cancel" about="Claude" onPress={() => { cancelled.current = true; void api().stop('connect') }} />
  const typed = code?.trim()
  return (
    <Browser id="claude" team={team} wrong={met && !now && <Wrong running={false}>{met}</Wrong>} foot={
      !now ? <><Press look="go" word="Sign in with the browser" disabled={Boolean(ask.busy)} onPress={() => void wait(false)} /><Press look="link" word="API key" about="Claude" onPress={onKey} />{end}</>
        : now.at !== 'browser' ? <><span role="status">{fetches ? 'Getting ready…' : 'Connecting…'}</span>{cancel}</>
          : <>{WAITING}{cancel}{code === null && <Press look="quiet" word="Enter a code" onPress={() => glide(() => setCode(''))} />}</>
    }>
      {now?.at === 'program' && isLong && <div className="set-progress"><Bar label="Getting ready" percent={now.percent} /><span className="tu-num tu-muted">{now.percent}%</span></div>}
      {now?.at === 'browser' && code !== null && (
        <form className="set-part" onSubmit={event => { event.preventDefault(); if (typed) void enter(typed) }}>
          <Field label="Code from the browser" value={code} onChange={text => { setCode(text); setWrong(false) }} />
          {isWrong && <Wrong running={false}>This code did not work.</Wrong>}
          <div className="set-foot"><Press submit look="go" word="Continue" about="Claude" disabled={!typed} />{page && <Link word="Get a code" to={page} />}</div>
        </form>
      )}
      <Paid />
    </Browser>
  )
}

const megabytes = (bytes: number) => Math.floor(bytes / 1e6).toLocaleString('en-US')
/** The language model on this computer: one download, and from then on it is used like the others. */
function OnComputer({ model, change, open, used, busy, note, onOpen, onUse, onOff }: LocalModel & { model: ModelState; open: boolean; used: boolean; busy: boolean; note: ReactNode; onOpen: () => void; onUse: () => void; onOff: () => void }) {
  const { phase, completed = 0, total = 0 } = model, name = `On ${COMPUTER}`
  if (phase === 'ready' || phase === 'off') return (
    <Line name={name} open={open && used} word={used ? 'In use' : 'Use'} onPress={used ? onOpen : onUse}>
      {!(open && used) ? note : <>
        {note}
        <div className="set-part">
          <p className="tu-muted">Nothing leaves {COMPUTER}.</p>
          <div className="set-foot"><Press look="link" word="Turn off" about={`the model on ${COMPUTER}`} disabled={busy} onPress={onOff} /></div>
        </div>
      </>}
    </Line>
  )
  const loading = phase === 'engine' || phase === 'model', working = loading || phase === 'checking', failed = phase === 'error'
  const percent = total ? Math.min(100, Math.floor((completed / total) * 100)) : 0
  return (
    <Item>
      <div className="set-row">
        <span className="set-name">{name}</span>
        <Fact>{loading ? `Step ${phase === 'engine' ? 1 : 2} of 2` : working ? 'Checking the model' : downloadSize(model)}</Fact>
        <Press look="link" word={working ? 'Cancel' : failed ? 'Try again' : 'Download'} about={`the model on ${COMPUTER}`} onPress={() => void change(working ? 'cancel' : 'download')} />
      </div>
      {loading && (
        <div className="tu-inside">
          <div className="set-progress">
            <Bar label="Download of the model" percent={percent} />
            <span className="tu-num tu-muted">{total ? `${megabytes(completed)} of ${megabytes(total)} MB, ${percent}%` : 'Starting…'}</span>
          </div>
        </div>
      )}
      {failed && <div className="tu-inside"><Wrong running={false}>{/disk space/i.test(model.error ?? '') ? 'There is not enough disk space.' : 'That did not work. Check your internet.'}</Wrong></div>}
    </Item>
  )
}
