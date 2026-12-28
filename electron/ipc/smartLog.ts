import { app, ipcMain, type WebContents } from 'electron'
import { statfs } from 'node:fs/promises'
import { settingsStore } from '../utils/settingsFile'
import { OllamaRuntime, runtimeBytes } from '../ai/ollamaRuntime'
import { checkModel, extractHints, insightFacts, loadModel, modelOnDisk, pullModel, rankInsights, roomFor } from '../ai/smartLog'
import { MODEL_BYTES, MODEL_LIMIT, type ModelState, type SetupAction } from '../../src/smartLogContract'

const running = (s: ModelState) => ['engine','model','checking'].includes(s.phase)
/** Waits for work that others may need too: when this wait is over, the work goes on. */
const within = <T>(signal: AbortSignal, work: Promise<T>) => new Promise<T>((done, stop) => {
  work.then(done, stop)
  if (signal.aborted) stop(signal.reason)
  signal.addEventListener('abort', () => stop(signal.reason), { once: true })
})

export function registerSmartLogIpc(tray:()=>WebContents | undefined, reach?:(host:string)=>void) {
  const prefs = settingsStore<{ mode?:'on'|'off'|'later'; dismissed?:boolean }>('smart-log-v1', 'Smart Log')
  const dir = app.getPath('userData')
  const runtime = new OllamaRuntime(dir, reach)
  const test = !app.isPackaged && (process.env.HRS_E2E === '1' || process.env.HRS_SPRINT_E2E === '1')
  const available = () => runtime.installed() && modelOnDisk(dir)
  function initial():ModelState {
    const mode = prefs.get('mode')
    const phase = test || !runtimeBytes() ? 'unsupported'
      : available() ? (mode === 'off' ? 'off' : 'ready')
      : mode === 'later' || mode === 'off' ? 'paused' : 'missing'
    return {phase,engineBytes:runtime.installed()?0:runtimeBytes(),notice:
      phase==='missing' || (phase==='ready' && !prefs.get('dismissed'))}
  }
  let state=initial()
  let downloading:AbortController | null = null
  let parsing:AbortController | null = null
  let insight:{job:AbortController;done:Promise<void>} | null = null
  let warming:{room:number;job:AbortController;done:Promise<string>} | null = null
  let idle:ReturnType<typeof setTimeout> | undefined
  function publish(next:ModelState) {
    state=next
    const target=tray()
    if (target && !target.isDestroyed()) target.send('smart-log:changed',state)
    return state
  }
  function standby() {
    clearTimeout(idle)
    idle=setTimeout(()=>{if (!parsing && !downloading && !insight && !warming) runtime.stop()},155_000)
    idle.unref()
  }
  // Starts the engine and loads the model. On a slow computer that takes longer than a sentence can wait, so it is work of
  // its own: a sentence that gave up is read by the rules, and the next one finds the model ready.
  function warm(room:number):Promise<string> {
    if (warming?.room===room && !warming.job.signal.aborted) return warming.done
    const before=warming, job=new AbortController()
    const signal=AbortSignal.any([job.signal,AbortSignal.timeout(5*60_000)])
    before?.job.abort()
    const done=(async()=>{
      await before?.done.catch(()=>{})
      const url=await runtime.ensureServer({allowInstall:false,signal,onProgress:()=>{}})
      await loadModel(url,room,signal)
      return url
    })()
    const current=warming={room,job,done}
    const end=(failed:boolean)=>{
      if (warming!==current) return
      warming=null
      if (failed) runtime.stop()
      if (!parsing && !downloading) standby()
    }
    done.then(()=>end(false),()=>end(true))
    return done
  }
  // Ranking insights is background work: reporting and setup always get the engine
  // first. The running job is aborted and has let go of the engine when this resolves.
  async function yieldInsights() {
    const current=insight
    if (!current) return
    current.job.abort()
    await current.done
  }
  function cancel() {
    clearTimeout(idle)
    warming?.job.abort()
    insight?.job.abort()
    parsing?.abort()
    parsing=null
    downloading?.abort()
    downloading=null
    runtime.stop()
  }
  async function download(job:AbortController) {
    const signal=AbortSignal.any([job.signal,AbortSignal.timeout(60*60*1000)])
    const post=(phase: ModelState['phase'],completed?:number,total?:number) => {
      if (downloading===job) publish({phase,completed,total,engineBytes:state.engineBytes,notice:true})
    }
    const engine=runtime.installed()?0:runtimeBytes()
    try {
      post(engine?'engine':'checking',0,engine)
      await yieldInsights()
      warming?.job.abort()
      await warming?.done.catch(()=>{})
      const free=await statfs(dir)
      const needed=engine*4+(modelOnDisk(dir)?0:MODEL_BYTES)+512*1024*1024
      if (free.bavail*free.bsize<needed) throw Error('disk')
      const url=await runtime.ensureServer({allowInstall:true,signal,onProgress:(n,t)=>post('engine',n,t)})
      post('checking')
      if (!modelOnDisk(dir) || !await checkModel(url,signal)) {
        post('model',0,MODEL_BYTES)
        await pullModel(url,signal,(n,verify)=>post(verify?'checking':'model',n,MODEL_BYTES))
      }
      signal.throwIfAborted()
      if (!available() || downloading!==job) throw Error('files')
      prefs.set('mode','on')
      prefs.set('dismissed',false)
      publish(initial())
      standby()
    } catch (err) {
      if (downloading!==job) return
      runtime.stop()
      publish({phase:'error',engineBytes:runtime.installed()?0:runtimeBytes(),notice:true,
        error: err instanceof Error && err.message==='disk'
          ? 'Free up disk space, then try again. Basic entry is available.'
          : 'Could not prepare the local model. Check your connection and try again. Basic entry still works.'})
    } finally { if (downloading===job) downloading=null }
  }

  const verify=(sender:WebContents)=>{
    if (sender !== tray() || sender.isDestroyed()) throw Error('Tray only')
  }
  ipcMain.handle('smart-log:status',event=>{verify(event.sender);return state})
  ipcMain.handle('smart-log:change',(event,action:SetupAction)=>{
    verify(event.sender)
    if (test || !runtimeBytes()) return state
    if (action==='download') {
      if (!downloading && !parsing && !running(state)) {
        downloading=new AbortController()
        void download(downloading)
      }
      return state
    }
    if (action==='cancel' || action==='later' || action==='disable') {
      cancel()
      prefs.set('mode',available()?'off':'later')
      prefs.set('dismissed',true)
    } else if(action==='enable' && available() && !downloading) {
      prefs.set('mode','on')
      prefs.set('dismissed',true)
    } else if(action==='dismiss' && state.phase==='ready') {
      prefs.set('dismissed',true)
    } else return state
    return publish(initial())
  })
  ipcMain.handle('smart-log:cancel',event=>{
    verify(event.sender)
    parsing?.abort()
    parsing=null
    if (!downloading) standby()
  })
  ipcMain.handle('smart-log:extract',async(event,text:unknown,mode?:unknown)=>{
    verify(event.sender)
    const smartMode = mode==='plan' ? 'plan' as const : mode==='revise' ? 'revise' as const : undefined
    if (mode!==undefined && !smartMode) throw Error('Local parsing unavailable')
    if (test || state.phase!=='ready' || typeof text!=='string' || !text.trim() || text.length>MODEL_LIMIT.text ||
        downloading || parsing) throw Error('Local parsing unavailable')
    if (!available()) { publish(initial()); throw Error('Local model missing') }
    const job = new AbortController(), signal=AbortSignal.any([job.signal,AbortSignal.timeout(45_000)])
    parsing=job
    clearTimeout(idle)
    try {
      await yieldInsights()
      const url=await within(signal,warm(roomFor(smartMode)))
      const draft=await extractHints(url,text,signal,smartMode)
      signal.throwIfAborted()
      return draft
    } catch {
      // Never leak the user's sentence, response or provider errors into logs. An engine that is only slow goes on.
      if (parsing===job && !signal.aborted) runtime.stop()
      throw Error('Local model unavailable. Use basic parsing.')
    } finally {
      if (parsing===job) {
        parsing=null
        standby()
      }
    }
  })
  // Personal Insights: orders facts the app computed and returns positions only.
  // [] means "no pick" (model off, missing, busy with Smart Log, or a failed reply):
  // the caller keeps its own order. Only a malformed request throws.
  ipcMain.handle('smart-log:insights',async(event,input:unknown)=>{
    verify(event.sender)
    const facts=insightFacts(input)
    if (test || state.phase!=='ready' || downloading || parsing) return []
    if (!available()) { publish(initial()); return [] }
    if (facts.length<2) return facts.map((_,index)=>index)
    // The newest request wins: an older month's ranking is stale.
    const previous=insight, job=new AbortController()
    let settle=()=>{}
    const current={job,done:new Promise<void>(resolve=>{settle=resolve})}
    previous?.job.abort()
    insight=current
    clearTimeout(idle)
    try {
      await previous?.done
      const signal=AbortSignal.any([job.signal,AbortSignal.timeout(30_000)])
      signal.throwIfAborted()
      const url=await within(signal,warm(roomFor('plan')))
      const picks=await rankInsights(url,facts,signal)
      signal.throwIfAborted()
      return picks
    } catch {
      // Never leak facts, the response or provider errors into logs. The engine is
      // left running so a failed ranking cannot slow the next Smart Log request.
      return []
    } finally {
      if (insight===current) {
        insight=null
        if (!parsing && !downloading) standby()
      }
      settle()
    }
  })
  app.once('before-quit',cancel)
}
