import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Select } from '@mantine/core'
import type { AiModel, AiProblem, AiState, EngineId } from '../ai/contract'
import { SERVICES, USAGE, azureOf, type Service } from '../ai/engines'
import { useAi } from '../ai/useAi'
import logo from '../assets/chatgpt.svg'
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
const where = (id: Service, team: boolean) => `Text, tasks, meetings${team ? ', hours and the team' : ' and hours'} go to ${SERVICES[id].to}.${id === 'gemini' ? ' Google uses what is sent with a free key.' : ''}`
/** For the closed row: only what does not pass by itself. */
const needs = (id: Service, problem: AiProblem | null) => {
  const what = problem === 'key' ? `needs a new ${id === 'chatgpt' ? 'sign-in' : 'key'}` : problem === 'credit' ? 'has no credit left' : problem === 'limit' && 'has reached its limit'
  return what && `${SERVICES[id].name} ${what}`
}
/** What a press met. 'lost': the app behind this page did not answer, as on a phone without a network. */
type Met = AiProblem | 'lost'
/** In words, above the press that helps. */
const happened = (id: Service, problem: Met) => {
  const { name } = SERVICES[id]
  return {
    key: `${name} did not accept this ${id === 'chatgpt' ? 'sign-in' : 'key'}.`,
    credit: `The key is right, but ${name} has no credit left.`,
    limit: `${name} has reached its limit.${id === 'chatgpt' ? '' : ' Try again later.'}`,
    busy: `${name} has a problem at the moment. Try again later.`,
    network: id === 'azure' ? 'Not reached. Check the address and the deployment.' : `There is no connection to ${name}.`,
    refused: id === 'chatgpt' ? 'ChatGPT did not allow it.' : 'This key has no model that can do this.',
    form: 'The last answer could not be read. Try another model.',
    lost: 'There is no connection.',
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
    const used = engine === id, opened = shown === id, ready = kept.includes(id) && !(used && state?.problem === 'key')
    const end = <Press look="quiet" word="Disconnect" wait="Disconnecting…" about={SERVICES[id].name} busy={ask.busy === 'forget'} disabled={Boolean(ask.busy)} onPress={() => void forget(id)} />
    return (
      <Line key={id} name={SERVICES[id].name} open={opened} word={used ? 'In use' : kept.includes(id) ? 'Use' : opened ? '' : 'Connect'}
        onPress={() => (kept.includes(id) && !used ? void use(id) : glide(() => { setMet(null); setOpen(opened ? null : id) }))}>
        {!opened || !state ? note(id) : <>
          {note(id)}
          {ready ? <Used {...{ id, run, team, state }} end={<><Press look="link" word="Turn off" about={SERVICES[id].name} disabled={Boolean(ask.busy)} onPress={() => void off()} />{end}</>} />
            : <Connect {...{ id, ask, run, team }} ended={kept.includes(id)} end={kept.includes(id) && end} onDone={() => setOpen(now => (now === id ? undefined : now))} />}
        </>}
      </Line>
    )
  }
  const said = engine && engine !== 'local' && needs(engine, state!.problem)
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
  const { problem } = state, note = problem && problem !== 'refused' && happened(id, problem)
  return (
    <div className="set-part">
      {note && <div className="tu-note is-warn" role="status">{note}</div>}
      {state.who && <p><bdi>{state.who}</bdi></p>}
      {id !== 'azure' && (
        <Select {...pickField()} searchable={false} onFocus={undefined} label="Model" data={all.map(({ id, name }) => ({ value: id, label: name }))} value={state.model}
          onChange={model => { if (model) void run('model', id, () => api().model(model)) }} />
      )}
      {id === 'chatgpt' && <div className="set-line"><span>Using your ChatGPT plan</span><Link look={problem === 'limit' ? 'go' : 'link'} word="Manage usage" to={USAGE} /></div>}
      <p className="tu-muted">{where(id, team)}</p>
      <div className="set-foot">{end}</div>
    </div>
  )
}

type Connecting = Panel & { /** It was connected, and its key or its sign-in does not count any more. */ ended: boolean; end: ReactNode; onDone: () => void }
function Connect(props: Connecting) {
  const [byKey, setByKey] = useState(false)
  if (props.id !== 'chatgpt') return <Key {...props} />
  return byKey ? <Key {...props} id="openai" ended={false} end={<Press look="link" word="ChatGPT plan" onPress={() => glide(() => setByKey(false))} />} />
    : <SignIn {...props} onKey={() => glide(() => setByKey(true))} />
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
      <p className="tu-muted">{where(id, team)}</p>
      <div className="set-foot">
        <Press submit look="go" word="Connect" wait="Connecting…" about={name} busy={busy} disabled={!ready || Boolean(ask.busy)} />
        {busy ? <Press look="quiet" word="Cancel" about={name} onPress={() => void api().stop()} /> : <Link word="Get a key" to={page} />}
        {!busy && end}
      </div>
    </form>
  )
}

/** "Continue with ChatGPT". On the computer the browser comes back by itself. On a phone its last page cannot be opened, and its address is pasted here. */
function SignIn({ ask, run, team, ended, end, onDone, onKey }: Connecting & { onKey: () => void }) {
  const [way, setWay] = useState<{ address: string; who: string } | null>(null)
  const [pasted, setPasted] = useState('')
  const [met, setMet] = useState(ended ? 'This sign-in has ended.' : '')
  const last = useRef(0), busy = ask.busy === 'connect'
  const said = (problem: Met | null) => setMet(!problem ? '' : problem === 'form' ? 'This is not the address of the last page.' : problem === 'stopped' ? 'That took too long. Start again.' : happened('chatgpt', problem))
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
    <div className="set-part">
      {wrong}
      <div className="set-foot">{way ? <><span role="status">Waiting for the browser…</span><Link word="Open again" to={way.address} /></> : <>{go}{other}{end}</>}</div>
      {who}
      <p className="tu-muted">{where('chatgpt', team)}</p>
    </div>
  )
  return (
    <form className="set-part" onSubmit={event => { event.preventDefault(); if (pasted.trim() && !ask.busy) void paste() }}>
      <ol className="set-steps">
        <li>{go}{who}</li>
        <li>The last page does not open. Copy its address and paste it here.</li>
      </ol>
      <Field label="Address of the last page" value={pasted} onChange={setPasted} />
      {wrong}
      <p className="tu-muted">{where('chatgpt', team)}</p>
      <div className="set-foot">
        <Press submit look="go" word="Connect" wait="Connecting…" about="ChatGPT" busy={busy} disabled={!pasted.trim() || Boolean(ask.busy)} />
        {other}{end}
      </div>
    </form>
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
