import { IconX } from '@tabler/icons-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import dayjs from 'dayjs'
import { answerAlone } from '../ai/alone'
import type { EngineId } from '../ai/contract'
import { readMonths, type Months } from '../ai/facts'
import { patient, say, type Said } from '../ai/say'
import { useAi } from '../ai/useAi'
import { stays } from '../ai/engines'
import { ENGINES, lookingText, notRead, problemText, readingText } from '../ai/words'
import { clock } from '../clock'
import { LINE_LIMIT, MODEL_LIMIT, SENTENCE_LIMIT, type ModelState, type SetupAction, type SmartRequest } from '../smartLogContract'
import type { Route } from '../smartLog'
import type { AliasBook } from '../smartCustomerAliases'
import './SmartQuickLog.css'
import { cutNote, DEFAULT_WORK_NOTE, entryDirection } from '../smartNote'
import type { EditRequest } from '../reportEditDraft'
import { SmartAnswer } from './SmartAnswer'
import type { Caps } from './CapNotes'
import { SmartBatchPanel } from './SmartBatchPanel'
import { SmartDraft } from './SmartDraft'
import { SmartNotice } from './SmartNotice'
import { ASKS, SmartAsk, SmartRefine } from './SmartConversation'
import { HERE, isTouch } from '../shell'
import { keepFocus } from './focus'
import { DoneMark, Slide } from './motion'
import { draftRows, following, joinDays, keepMeetings, keepMoves, loggable, newBatch, niceDate, niceDates, restOf, review, tickedRows, type Batch } from '../smartBatch'
import { whichDay } from '../smartDay'
import { readSentence, reviseRows, TAGGED, tooLong, type Reading } from '../smartRead'
import { withTimeout } from '../monthLoader'
import { fillRows, LIST_MAX, meetingRows, type ListRow } from '../smartRequest'
import { checkDays, saveBatch, saveDraft, type SmartApi } from '../smartRun'
import { barText, CLEARED, progress, unsaved, useSmartState, type SmartState, type SmartStore } from '../smartStore'
import { onDay } from '../smartV2Context'
import { rankByHistory } from '../smartV2Resolve'
import type { VContext } from '../smartV2Types'
import { lookUp, type LookSource } from '../ai/look'

export function useSmartSetup(tray:boolean) {
  const [model,setModel]=useState<ModelState|null>(null)
  useEffect(()=>{
    const api=window.hrs?.smartLog
    if (!tray || !api) return
    let changed=false
    const unsub=api.onChange(next=>{changed=true;setModel(next)})
    void api.status().then(next=>{if(!changed)setModel(next)}).catch(()=>{})
    return ()=>{changed=true;unsub()}
  },[tray])
  const change=async (action:SetupAction)=>{
    try {
      const next=await window.hrs?.smartLog?.change(action)
      if(next)setModel(next)
    } catch {
      setModel({phase:'error',engineBytes:model?.engineBytes??0,notice:true,error:'That did not work. Try again in Settings.'})
    }
  }
  return {model,change}
}

/** The one-time offer of the local model above the screens. Settings has its own row for it. */
export function SmartSetup({setup:{model,change}}:{setup:ReturnType<typeof useSmartSetup>}) {
  if (!model?.notice || model.phase==='unsupported') return null
  return <SmartNotice model={model} onChange={action=>void change(action)}/>
}

/** A box that opens softly comes into view when it is as high as it will be. */
const bring=(box:HTMLElement|null)=>{
  const moves=box?.getAnimations({subtree:true}).filter(move=>move.effect?.getComputedTiming().iterations!==Infinity) ?? []
  void Promise.allSettled(moves.map(move=>move.finished)).then(()=>box?.scrollIntoView({block:'nearest'}))
}
/** A new error comes into view: it stands below the draft, on a phone behind the tabs. */
const showError=(note:HTMLElement|null)=>{ if (note) requestAnimationFrame(()=>note.scrollIntoView({block:'nearest'})) }

type Props = {
  model:ModelState|null
  store:SmartStore
  api:SmartApi
  // Every task of the app; empty while Smart Log is closed and idle.
  routes:Route[]
  context:VContext
  // What questions about the data are answered from.
  look?:LookSource
  caps?:Caps
  book?:AliasBook
  // A one-click request from the Log screen. Each new id is handled once.
  request?:SmartRequest|null
  selectedDate:string
  busy:boolean
  open:boolean
  // The Log tab is on screen in a visible window.
  shown:boolean
  // The public holiday list of this day's month could not be read. HRS still names its own holidays.
  noHolidays?:(date:string)=>boolean
  onOpen:(open:boolean)=>void
  onEditExisting:(request:EditRequest)=>boolean|string
  /** Opens the row of the engines in Settings. */
  onConnect?:()=>void
}

// The × and Undo take each other's place. The second click of a double click is not meant for the other one.
const once=(act:()=>void)=>(e:{detail:number})=>{if(e.detail<2) act()}
const monthName=(month:string)=>dayjs(month+'-01').format('MMMM')
const message=(cause:unknown)=>cause instanceof Error && cause.message ? cause.message : 'HRS could not be read. Try again.'
/** What was read of HRS for an engine is used for two minutes, a month that did not answer is asked again after ten seconds. */
const FRESH=120_000, AGAIN=10_000, PATIENCE=12_000
/** An engine reads a long line, too. */
const tooMuch=(text:string,engine:EngineId|null)=>engine && text.trim().length<=SENTENCE_LIMIT ? '' : tooLong(text)
/** Without an engine, or when it failed, the rules of the app read alone. */
const ALONE={hear:async()=>undefined,ai:false}
/** The list after a change in words, or the first one. after: what these words change in HRS besides. */
const redone=(was:Batch|null|undefined,rows:ListRow[],after:EditRequest[]=[]):Batch=>was
  ? {...newBatch(keepMoves(draftRows(was,true) ?? [],keepMeetings(was.items,rows)),was.kind),touched:true,after:joinDays(was.after ?? [],after)} : {...newBatch(rows),after}

export function SmartQuickLog(props:Props) {
  const {model,store,api,routes,context,book,request,selectedDate,busy,open,shown,onOpen}=props
  const state=useSmartState(store)
  const {sentence,draft,batch,ask,waiting}=state
  const saving=state.busy==='save', reading=state.busy==='read'||state.busy==='list'
  const ai=model?.phase==='ready', [connected]=useAi()
  // The local model only helps the rules. Every other engine reads by itself.
  const engine=connected?.engine && connected.engine!=='local' ? connected.engine : null
  const root=useRef<HTMLDivElement>(null)
  const bar=useRef<HTMLButtonElement>(null)
  const box=useRef<HTMLTextAreaElement>(null)
  // Task choices are offered most-used first; history never picks a task by itself.
  const ranked=useMemo(()=>{
    if (!routes.length) return routes
    try {
      const first=rankByHistory(routes,context.history).filter(r=>routes.some(k=>k.id===r.id))
      return [...first,...routes.filter(r=>!first.some(k=>k.id===r.id))]
    } catch { return routes }
  },[routes,context.own])
  // A reading outlives many renders, and this panel too. It always works with the newest values.
  const live=useRef({...props,ranked,ai,engine})
  live.current={...props,ranked,ai,engine}

  // Without an answer of the local model a safe, editable draft is still possible.
  const hear=async(text:string,mode:'plan'|'revise')=>
    live.current.ai && text.length<=MODEL_LIMIT.text ? await window.hrs?.smartLog?.extract(text,mode).catch(()=>undefined) : undefined
  // The local model reads one text at a time, so a reading that nobody waits for is stopped.
  function cancel() {
    const {busy:now,doing}=store.get()
    store.begin()
    if (['read','refine'].includes(now)) void (doing ? window.hrs?.ai?.stop('turn') : window.hrs?.smartLog?.cancelExtraction())?.catch(()=>{})
  }
  // Ends a reading or a question. The text and the draft stay as they are.
  function stop() {
    cancel()
    store.set({busy:'',doing:'',ask:null})
  }

  function show(next:Batch,patch:Partial<SmartState>={}) {
    store.set({busy:'',draft:null,ask:null,refine:'',undo:null,notice:'',error:'',answer:null,...patch,batch:next})
    void checkDays(store,api,live.current.ranked)
  }

  // What the engine has to know of HRS. It is read while the text is still being typed, so that nobody waits for it.
  const read=useRef<{day:string;own:unknown;until:number;months:Promise<Months>}|null>(null)
  function months(ctx:VContext) {
    const day=ctx.today+ctx.selected, own=(ctx.own as unknown[]|undefined)?.length ? ctx.own : null, last=read.current
    if (last?.day===day && last.own===own && Date.now()<last.until) return last.months
    const now={day,own,until:Date.now()+FRESH,months:readMonths(ctx)}
    read.current=now
    void now.months.then(found=>{if(Object.values(found).includes(null)) now.until=Date.now()+AGAIN})
    return now.months
  }
  /** What the engine made of a text. null: nobody waits any more, or it failed and the rules read. */
  async function hearEngine(engine:EngineId,text:string,ctx:VContext,draft:ListRow[],current:()=>boolean):Promise<Said|null> {
    const known=await withTimeout(months(ctx),PATIENCE).catch(():Months=>({})), {ranked:routes,book,look}=live.current
    if (!current()) return null
    const got=await say(text,store.get().talk,{
      source:{ctx,time:dayjs().format('HH:mm'),routes,nicknames:book?.items ?? [],months:known,draft},look,current,
      turn:patient(call=>window.hrs.ai!.turn(call),current),
      doing:queries=>{if(current()) store.set({doing:queries ? lookingText(queries,ctx.today) : readingText(engine)})}
    })
    if (!current()) return null
    store.set('problem' in got ? {doing:'',without:`${ASKS.test(text) ? 'No answer' : 'Read without AI'}: ${problemText(got.problem,engine)}`} : {doing:'',talk:got.talk})
    return 'said' in got ? got.said : null
  }
  /** was: the draft on the screen that the text was about. */
  function take(said:Said,text:string,was:SmartState|null) {
    const undo=was && {draft:was.draft,batch:was.batch,notice:was.notice,talk:was.talk}
    if (said.kind==='ask') return store.set({busy:'',ask:{mode:was ? 'revise' : 'plan',base:text,question:said.question,choices:said.choices.map(label=>({label,answer:label})),talk:true}})
    if (said.kind==='answer') {
      // The answer shows its question, so the field is free for the next one. On a phone the keyboard would cover it.
      if (isTouch) (document.activeElement as HTMLElement | null)?.blur()
      return was ? store.set({busy:'',refine:'',answer:said.answer}) : store.clear({answer:said.answer})
    }
    if (said.kind==='edits' && !said.rows.length) return openDays(joinDays(said.requests,store.get().later),!!was)
    const drafted=was ? draftOf(was,true,true) ?? [] : [], notice=[said.notice,leftOut(was?.batch ? loggable(was.batch)-drafted.length : 0)].filter(Boolean).join(' ')
    if (said.kind==='edits') show(redone(was?.batch,[...drafted,...said.rows],said.requests),{undo,notice})
    else show(redone(was?.batch,said.rows),{undo,notice,answer:said.answer})
  }
  /** An everyday question without an engine. false: it is no question, or nobody waits any more. */
  async function askApp(text:string,ctx:VContext,was:SmartState|null,current:()=>boolean) {
    const {ranked:routes,look}=live.current
    const got=await answerAlone(text,{today:ctx.today,routes,tableOf:look && (async query=>(await lookUp([query],look))[0]),doing:queries=>{if(current()) store.set({doing:lookingText(queries,ctx.today)})}})
    if (!got || !current()) return false
    const {without}=store.get()
    if ('lost' in got) store.set({busy:'',doing:'',without:without || notRead(got.lost)})
    else {
      take({kind:'answer',answer:got},text,was)
      store.set({doing:'',without:without.replace(/^No answer/,'Answered without AI')})
    }
    return true
  }
  // Reports that HRS has are changed in the form of their day, one day after the other. Nothing is saved without it.
  function openDays(requests:EditRequest[],stay:boolean) {
    const [first,...later]=requests
    // The editor opens in front of what the user is looking at, so never after they went elsewhere.
    if (!live.current.shown) return store.set({busy:'',refine:'',later:requests})
    const opened=live.current.onEditExisting(first)
    if (opened!==true) return store.set({busy:'',refine:'',later:requests,error:opened || 'Reports cannot be changed right now. Try again in a moment.'})
    if (stay || later.length) return store.set({busy:'',refine:'',later,error:'',...(stay ? {} : {used:true})})
    store.clear({sentence:store.get().sentence,used:true,later})
    live.current.onOpen(false)
  }
  function hold(got:Exclude<Reading,{kind:'rows'}>) {
    if (got.kind==='draft') return store.set({busy:'',draft:got.draft})
    if (got.kind==='ask') return store.set({busy:'',ask:got.ask})
    if (got.kind==='error') return store.set({busy:'',error:got.error})
    if (got.kind==='none') return store.set({busy:'',notice:got.notice})
    // The editor opens in front of what the user is looking at, so never after they went elsewhere.
    if (!live.current.shown) return store.set({busy:'',notice:'This changes an existing report. Preview it again to open the editor.'})
    const opened=live.current.onEditExisting(got.request)
    if (opened!==true) return store.set({busy:'',error:opened || 'Reports cannot be changed right now. Try again in a moment.'})
    store.clear({sentence:store.get().sentence,used:true})
    if (!store.get().later.length) live.current.onOpen(false)
  }

  // reply: the answer to a question of the engine. It is the next message, and the rules read it behind the text before it.
  async function preview(prompt?:string,reply?:string) {
    const now=store.get(), text=(prompt??now.sentence).trim(), {context,selectedDate,engine}=live.current
    if (!text || now.busy || live.current.busy || now.batch || (prompt===undefined && tooMuch(text,engine))) return
    if (TAGGED.test(text)) return store.set({error:'Remove the text in [HRS-PM…] and try again.'})
    // An answer belongs to the day of its question, and so does what "yesterday" means in it.
    const answered=!!now.ask && now.ask.mode!=='day', then=answered || now.written?.sure ? now.written : null
    if (now.written && !then) {
      const open=whichDay(text,now.written,{today:context.today,day:selectedDate},live.current.routes)
      if (open) return store.set({ask:{mode:'day',base:text,...open},notice:'',error:'',saved:''})
    }
    // A sentence without a date means the day that is selected in the calendar now. From here on it keeps that day:
    // another click in the calendar is for the next sentence.
    const day=answered ? now.day : then ? then.day : selectedDate
    const turn=store.begin(), current=()=>store.current(turn), today=context.today, ctx=onDay(context,day,then?.today)
    store.set({busy:'read',doing:engine ? readingText(engine) : '',without:'',below:false,day,draft:null,ask:null,refine:'',undo:null,notice:'',error:'',saved:'',used:false,unsure:false})
    const said=engine ? await hearEngine(engine,reply ?? text,ctx,[],current) : null
    if (!said && current() && await askApp(text,ctx,null,current)) return
    // The rules read reports only, never a question.
    if (engine && !said && current() && (tooLong(text) || ASKS.test(text))) return store.set({busy:'',error:tooLong(text)})
    // A long text is read for a moment without a pause: what is going on has to be on the screen before that.
    if (!said && text.length>MODEL_LIMIT.text) await new Promise(done=>setTimeout(done,40))
    const got=!said && current() ? await readSentence(text,{ctx,hear,...live.current,...(engine ? ALONE : {})},current) : null
    if (!(said || got) || !current()) return
    if (live.current.context.today!==today) store.set({busy:'',error:'The day changed while planning. Preview again.'})
    else if (said) take(said,text,null)
    else if (got?.kind==='rows') show(newBatch(got.rows),{notice:got.notice,error:got.error})
    else if (got) hold(got)
  }

  // The unsaved draft exactly as reviewed now: edited times, task, note, ticked rows. all: every row, when none is ticked.
  function draftOf(now:SmartState,all=false,drawn=false):ListRow[]|null {
    if (now.batch) return draftRows(now.batch,all,drawn)
    if (!now.draft) return null
    const {dateField,from,to,comment,durationMinutes,customerName,candidateIds}=now.draft
    const route=live.current.ranked.find(r=>r.id===now.draft?.routeId)
    const row:ListRow={date:dateField || now.day,from:from || '',to:to || '',comment:comment.trim() || DEFAULT_WORK_NOTE,
      routeId:route?.id ?? '',defaultHours:false}
    if (!row.from && !row.to && typeof durationMinutes==='number') row.durationMinutes=durationMinutes
    if (!route) {
      const ids=candidateIds?.filter(id=>live.current.ranked.some(k=>k.id===id))
      if (customerName) row.customerName=customerName
      if (ids?.length) row.candidateIds=ids
    }
    return [row]
  }
  // Refining only replaces the preview. Any unclear or failed change leaves the draft
  // untouched; a question keeps Log disabled until it is answered or dismissed.
  const leftOut=(n:number)=>n>0 && `${n} unselected ${n===1?'report was':'reports were'} left out.`
  async function refine(input:string,reply?:string) {
    const now=store.get(), text=input.trim(), {engine}=live.current, rows=draftOf(now,!!engine,true)
    if (!text || !rows || now.busy || live.current.busy || now.unsure) return
    if (TAGGED.test(text)) return store.set({error:'Remove the text in [HRS-PM…] and try again.'})
    const long=cutNote(text).body.length>LINE_LIMIT && 'This change is too long. Write only what should change.'
    if (long && !(engine && text.length<=SENTENCE_LIMIT)) return store.set({error:long})
    const left=now.batch ? loggable(now.batch)-rows.length : 0
    const turn=store.begin(), current=()=>store.current(turn), {today}=live.current.context, ctx=onDay(live.current.context,now.draft?.dateField || now.day,now.refineOn || today)
    store.set({busy:'refine',doing:engine ? readingText(engine) : '',without:'',below:true,ask:null,error:''})
    const said=engine ? await hearEngine(engine,reply ?? text,ctx,draftOf(now,true,true) ?? rows,current) : null
    if (!said && current() && await askApp(text,ctx,now,current)) return
    if (engine && !said && current() && (long || ASKS.test(text))) return store.set({busy:'',error:long || ''})
    const got=!said && current() ? await reviseRows(text,rows,{ctx,hear,...live.current,days:now.batch?.days,...(engine ? ALONE : {})},current) : null
    if (!(said || got) || !current()) return
    if (live.current.context.today!==today) return store.set({busy:'',error:'The day changed while planning. The draft is unchanged.'})
    if (said) return take(said,text,now)
    if (!got) return
    if (got.kind!=='rows') return hold(got)
    const undo={draft:now.draft,batch:now.batch,notice:now.notice,talk:now.talk}, [only]=got.rows
    if (now.draft && got.rows.length===1 && only.from && !only.loose) {
      // One report stays one report on screen: only its fields change. Hours that the app chose go to the list, which looks at the day.
      const {routeId,customerName,candidateIds}=only, same=routeId===now.draft.routeId && customerName===now.draft.customerName
      const match=live.current.ranked.find(r=>r.id===routeId)
      return store.set({busy:'',refine:'',undo,notice:'Draft updated. Check it before logging.',draft:{...now.draft,dateField:only.date,dateUnread:false,from:only.from,to:only.to,
        durationMinutes:null,fullDay:false,flex:false,comment:only.comment,edited:now.draft.edited || only.comment!==now.draft.comment,
        ...(same ? {} : {routeId,customerName:match?.customerName ?? customerName,candidateIds,match,
          choices:live.current.ranked.filter(r=>match ? r.customerName===match.customerName : candidateIds?.includes(r.id))})}})
    }
    show(redone(now.batch,got.rows),{
      undo,
      notice:[got.notice,leftOut(left)].filter(Boolean).join(' ')
    })
  }
  function answer(value:string) {
    const reply=value.trim(), {ask:asked,written}=store.get()
    if (!asked || !reply) return
    if (asked.mode==='day') {
      const now={today:live.current.context.today,day:live.current.selectedDate}
      store.set({ask:null,written:{...(written && reply==='then' ? written : now),at:Date.now(),sure:true}})
      return void preview()
    }
    // A reply is an instruction: it goes ahead of a typed note, never into it.
    const at=cutNote(asked.base).more ? asked.base.lastIndexOf('\n')+1 : 0, last=asked.base.slice(at), cut=cutNote(last), next=cut.note ? asked.base.slice(0,at)+cut.body+' '+reply+' '+last.slice(cut.body.length).trimStart() : asked.base+' '+reply
    if (asked.mode==='plan') void preview(next,asked.talk && reply)
    else void refine(next,asked.talk && reply)
  }
  // The next question after an answer. With a draft on the screen it is about that, too.
  function askMore(text:string) {
    const {draft,batch,answer}=store.get()
    if (draft || batch?.phase==='edit') {
      store.change(text,live.current.context.today)
      return void refine(text)
    }
    store.clear({sentence:text,answer})
    void preview()
  }
  function undoLast() {
    const {undo,busy:now}=store.get()
    if (!undo || now) return
    cancel()
    store.set({...undo,undo:null,ask:null,refine:'',error:''})
  }

  // The lists of one click. The whole month is read again, so the list is what HRS holds now.
  async function list({kind,month}:SmartRequest) {
    cancel()
    store.clear({busy:'list'})
    const turn=store.begin(), name=monthName(month), ctx=live.current.context, known=live.current.ranked
    try {
      let rows:ListRow[]=[], notice=''
      if (kind==='fill') {
        if (!ctx.missing) throw Error('Your HRS reports are not available yet. Try again.')
        const found=await ctx.missing(month), days=(n:number)=>`${n} ${n===1?'day':'days'}`
        rows=fillRows(found)
        notice=!rows.length ? `No hours are missing in ${name}.` : `${name}: `+[found.empty.length && `${days(found.empty.length)} without a report`,
          found.short.length && `${days(found.short.length)} with too few hours`].filter(Boolean).join(', ')+'. Uncheck days you did not work.'
      } else {
        const all=meetingRows(month,{today:ctx.today,time:dayjs().format('HH:mm')},ctx.toReport?.(month) ?? ctx.meetings,known)
        rows=all.slice(0,LIST_MAX)
        notice=!all.length ? `No meetings to report in ${name}.` : `Meetings in ${name} that are over and not reported.`+(all.length>rows.length ? ` The first ${rows.length} of ${all.length}.` : '')
      }
      if (!store.current(turn)) return
      if (rows.length) show(newBatch(rows,kind),{notice})
      else store.set({busy:'',notice})
    } catch (cause) {
      if (store.current(turn)) store.set({busy:'',error:message(cause)})
    }
  }
  useEffect(()=>{
    if (!request) return
    // Closed before it could start: it must not start later, when Smart Log is opened for something else.
    if (!open) return void store.take(request.id)
    // The tasks may still be loading.
    if (!saving && (busy || !routes.length)) return
    if (!store.take(request.id)) return
    // A running save is never disturbed, and what the user has not saved is never replaced without asking. A day that waits stays anyway.
    if (saving || unsaved({...store.get(),later:[]})) store.set({waiting:request})
    else void list(request)
  },[request,open,busy,routes,saving])

  function write(value:string) {
    if (store.get().busy==='save') return
    cancel()
    // The last answer can be read while the next text is typed.
    store.clear({sentence:value,answer:store.get().answer})
    if (engine && value.trim()) void months(onDay(context,selectedDate))
  }
  function logDraft() {
    const now=store.get(), one=now.draft
    if (!one || held || now.busy) return
    // The reviewed task must still exist; its current version is the one logged.
    const route=ranked.find(r=>r.id===one.routeId)
    if (!route) return store.set({error:'This task is no longer available. Edit the sentence to preview again.'})
    void saveDraft(store,api,{route,date:one.dateField,from:one.from ?? '',to:one.to ?? '',comment:one.comment}).finally(()=>{read.current=null})
  }
  function logRows() {
    const now=store.get()
    if (!now.batch || held || now.busy) return
    const {chosen,minutes,hint}=review(now.batch,ranked)
    // One report: the button is the explicit action. Several reports still confirm.
    if (hint || (chosen.length>1 && !window.confirm(`Log ${chosen.length} reports to HRS?\n${clock(minutes)} in total.`))) return
    void saveBatch(store,api,ranked).finally(()=>{read.current=null})
  }
  function close() {
    // A running save goes on and keeps its list; the × only hides it.
    if (!saving) {
      cancel()
      store.drop({today:context.today,day:selectedDate})
    }
    clicked.current=true
    onOpen(false)
  }
  function takeBack() {
    store.restore(context.today)
    clicked.current=!open
    if (!open) return onOpen(true)
    box.current?.focus()
    void checkDays(store,api,ranked)
  }
  // A list that was closed while its days were still read is checked again.
  useEffect(()=>{ if (open && routes.length) void checkDays(store,api,live.current.ranked) },[open,!!routes.length])

  // Nothing may be logged while a change is typed or read, a question waits or the app is busy with another report.
  const held=busy || (!!state.busy && !saving) || !!ask || !!waiting || !!state.refine.trim()
  // The month on the screen knows only its own days, so any other day is asked for, but not while its year is being typed.
  const [otherDay,setOtherDay]=useState<{date:string;minutes:number;target:number}|null>(null)
  const far=draft && draft.dateField>'2000' && !context.reported?.(draft.dateField) ? draft.dateField : ''
  useEffect(()=>{
    setOtherDay(null)
    if (!far) return
    let on=true
    void context.days([far]).then(({[far]:day})=>{if (on && day) setOtherDay({date:far,minutes:day.logged,target:day.target})}).catch(()=>{})
    return ()=>{on=false}
  },[far])
  function dayLine(date:string,minutes:number) {
    // After an unclear answer nobody knows whether these hours count already.
    const day=state.unsure ? null : context.reported?.(date) ?? (otherDay?.date===date ? otherDay : null)
    return day ? `${niceDate(date)} will have ${clock(day.minutes+minutes)}${day.target ? ` of ${clock(day.target)}` : ''}` : ''
  }

  const clicked=useRef(false)
  useEffect(()=>{
    if (!clicked.current) return
    clicked.current=false
    if (!open) return bar.current?.focus()
    box.current?.focus()
    if (store.get().used) box.current?.select()
    root.current?.scrollIntoView({block:'nearest'})
  },[open])
  // Whatever is new comes into view: a draft or list that was just made, and a save that went on while the user was on
  // another tab or had the window closed.
  const away=useRef(false), last=useRef('')
  const made=draft ? 'draft' : batch ? (batch.days ? batch.phase : 'check') : ask ? 'ask' : ''
  useEffect(()=>{
    if (!shown) { away.current=away.current || saving; return }
    if (away.current || (open && made && made!==last.current)) bring(root.current)
    away.current=false
    if (open && made!==last.current) keepFocus(root.current)
    last.current=made
  },[shown,saving,open,made])
  const answered=useRef<HTMLDivElement>(null)
  useEffect(()=>{ if (shown && open && state.answer) bring(answered.current) },[state.answer])

  // Whatever appears or goes away inside moves the blocks around it softly.
  const look=[open,!!state.cleared,!!draft,batch?.phase,batch?.open,batch?.items.length,!!ask,!!waiting,!!state.notice,!!state.saved,!!state.error,state.answer?.text,!!state.without,state.later.length].join()
  const undo=state.cleared && <button type="button" className="tu-link" onClick={once(takeBack)}>Undo</button>
  if (!open) {
    const {text,tone,free}=barText(state)
    return <Slide when={look}><div className="tu sl-closed" lang="en" dir="ltr" ref={root}>
      <button ref={bar} type="button" className="sl-toggle tu-card" aria-expanded={false} aria-label="Open Smart Log" aria-describedby="smart-log-now"
        disabled={busy && text==='What did you do?'} onClick={()=>{clicked.current=true;onOpen(true)}}>
        <b className="tu-title">Smart Log</b>
        <span className={`sl-place ${tone ? 'tu-'+tone : 'tu-muted'}`}>
          {tone==='ok' && <DoneMark/>}
          <span id="smart-log-now" className="tu-name">{free ? <bdi>{text}</bdi> : text}</span>
        </span>
      </button>
      {undo}
    </div></Slide>
  }
  // A one-click list has no sentence. Once a save was tried there is nothing left to refine.
  const long=tooMuch(sentence,engine), oneClick=!!batch?.kind, tried=saving || state.unsure || (!!batch && batch.phase!=='edit'), asks=ASKS.test(sentence)
  // The next day in HRS waits as long as there is a draft. A report that moves is removed there once its row is saved.
  const ready=!draft && !ask && (!batch || batch.phase==='done'), [next]=[...state.later,...(batch && !ready ? following(batch.after,tickedRows(batch)) : [])], removes=next?.exact?.filter(edit=>edit.remove).length ?? 0, changes=(next?.exact?.length ?? 0)-removes
  const told=<>
    {state.answer && <div ref={answered}><SmartAnswer answer={state.answer} busy={busy || !!state.busy} onAsk={askMore} onClose={()=>store.set({answer:null})}/></div>}
    {state.without && <p className="tu-muted" role="status">{state.without}{' '}
      {props.onConnect && (!connected?.engine ? <button type="button" className="tu-link" onClick={props.onConnect}>Connect AI</button>
        : stays(connected.problem) && <button type="button" className="tu-link" onClick={props.onConnect}>Settings</button>)}</p>}
  </>
  return <Slide when={look}><div className="tu sl-root" lang="en" dir="ltr" ref={root} tabIndex={-1}>
    <section className="sl-panel tu-card" aria-label="Smart Log" onKeyDown={e=>e.stopPropagation()}>
      <div className="tu-row sl-title"><strong className="tu-title">Smart Log</strong>
        {engine ? <span className="tu-name tu-small tu-muted">{ENGINES[engine]}</span>
          : connected && !connected.engine && !ai && !state.without && props.onConnect && <button type="button" className="tu-link tu-small" onClick={props.onConnect}>Connect AI</button>}
        <button type="button" className="tu-icon sl-close tu-end" aria-label="Close Smart Log" title={saving?'Hide. Saving goes on.':'Close and clear'} onClick={once(close)}><IconX size={15}/></button>
      </div>
      {waiting && <div className="sl-ask" role="group" aria-label="Replace unsaved work">
        <p role="status">Replace what is here with the {waiting.kind==='fill'?'missing hours':'unreported meetings'} of {monthName(waiting.month)}?</p>
        <div className="tu-row"><button type="button" className="tu-btn" disabled={busy || saving} onClick={()=>void list(waiting)}>Replace</button>
          <button type="button" className="tu-link" onClick={()=>store.set({waiting:null})}>Keep my work</button></div>
      </div>}
      {!oneClick && <textarea ref={box} className="sl-text" dir={entryDirection(sentence)} aria-label="Describe work" value={sentence} disabled={saving}
        placeholder={`Yesterday Acme 9–11, prepared slides\n${engine ? 'or ask: how much in November?' : 'or several days: Sun–Thu Acme 9–17'}`}
        onChange={e=>write(e.currentTarget.value)}
        onKeyDown={e=>{
          if(e.key==='Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            if(!e.metaKey && !e.ctrlKey && !draft && !batch) void preview()
          }
        }}/>}
      {!draft && !batch && !ask && <div className="tu-row sl-next">
        <span className={`tu-small ${long ? 'tu-warn' : 'tu-muted'}`} role={reading || long ? 'status' : undefined}>{state.busy==='read' ? state.doing || `Reading ${HERE}…` : state.busy==='list' ? 'Reading your month in HRS…' :
          long || (busy ? 'Waiting for HRS…' : asks ? '' : sentence.trim() ? `Without a date: ${niceDate(state.written?.sure ? state.written.day : selectedDate)}` : state.cleared ? CLEARED : '')}</span>
        {!busy && undo}
        {reading ? <button key="stop" type="button" className="tu-link tu-end" onClick={stop}>Cancel</button> :
          <button key="go" type="button" className="tu-go sl-preview tu-end" disabled={!sentence.trim() || !!long || busy} onClick={()=>void preview()}>{asks ? 'Ask' : 'Preview'}</button>}
      </div>}
      {!state.below && told}
      {state.notice && <p className="tu-muted" role="status" dir="auto">{niceDates(state.notice)}</p>}
      {batch?.days && batch.phase==='edit' && batch.items.some(it=>props.noHolidays?.(it.date)) &&
        <p className="tu-muted" role="status">Holidays could not be loaded. Check that none is listed.</p>}
      {batch && <SmartBatchPanel batch={batch} routes={ranked} book={book} locked={held} progress={progress(state)} dayLine={dayLine} caps={props.caps}
        onChange={next=>store.set({batch:next})} onLog={logRows}
        onToggle={row=>{const now=store.get().batch;if(now)store.set({batch:{...now,open:now.open===row?-1:row}})}}
        onBack={()=>{cancel();store.clear({sentence});if (oneClick) onOpen(false)}}
        onRest={()=>show(restOf(batch),{notice:'These reports were not sent yet.'})}/>}
      {draft && <SmartDraft draft={draft} routes={ranked} book={book} frozen={saving || state.unsure || state.busy==='refine' || !!ask} hold={held} saving={saving}
        dayLine={dayLine} caps={props.caps} onChange={next=>store.set({draft:next,error:''})} onLog={logDraft}/>}
      {state.below && told}
      {ask && <SmartAsk ask={ask} busy={busy || !!state.busy} onReply={reply=>store.set({ask:{...ask,reply}})} onAnswer={answer} onDismiss={stop}/>}
      {(draft || batch) && !tried && !draft?.warnings.length && <SmartRefine text={state.refine} busy={state.busy==='refine'}
        disabled={!!ask || !!waiting || busy || reading || (!!batch && !batch.days)} canUndo={!!state.undo} list={!!batch && batch.items.length>1} engine={!!engine} doing={state.doing}
        onText={text=>store.change(text,context.today)} onRefine={text=>void refine(text)} onUndo={undoLast} onCancel={stop}/>}
      {next && <div className="tu-row" role="group" aria-label="Next day">
        <span>{ready ? 'Next' : 'Then'}: {niceDate(next.date)}, {[changes && `${changes} ${changes===1?'change':'changes'}`,removes && `delete ${removes}`].filter(Boolean).join(', ')}</span>
        {ready && <><button type="button" className="tu-btn tu-end" disabled={busy || !!state.busy} onClick={()=>openDays(state.later,true)}>Open</button>
          <button type="button" className="tu-link is-quiet" onClick={()=>store.set({later:state.later.slice(1)})}>Skip</button></>}
      </div>}
      {state.saved && <p className="tu-row tu-ok" role="status"><DoneMark/>{state.saved}</p>}
      {state.error && <div ref={showError} className={`tu-note ${state.error===state.refused?'is-bad':'is-warn'}`} role="alert">{state.saved ? state.error.replace(/^Saved in HRS\. /,'') : state.error}</div>}
    </section>
  </div></Slide>
}
