import { useEffect, useRef } from 'react'
import { niceDates } from '../smartBatch'
import { HERE } from '../shell'
import { entryDirection } from '../smartNote'
import type { SmartQuestion } from '../smartStore'
import { keepFocus } from './focus'

/** A text that is plainly a question. */
export const ASKS=/[?؟]\s*$|^\s*(?:how (?:many|much)|which|who|why|כמה|איזה|איזו|אילו|מתי|מי|למה|האם)\s/iu

type AskProps = {
  ask:SmartQuestion; busy:boolean
  onReply:(reply:string)=>void
  onAnswer:(answer:string)=>void
  onDismiss:()=>void
}

// One clarifying question. An answer only re-plans the preview; nothing here can log.
export function SmartAsk({ask,busy,onReply,onAnswer,onDismiss}:AskProps) {
  const reply=ask.reply ?? '', revise=ask.mode==='revise', oneOfTwo=ask.mode==='day'
  const send=()=>{if(reply.trim() && !busy) onAnswer(reply)}
  return <div className="sl-ask" role="group" aria-label="Smart Log question">
    <p className="tu-title" role="status" dir="auto">{niceDates(ask.question)}</p>
    {!!ask.choices?.length && <div className="sl-choices" dir={entryDirection(ask.question)}>{ask.choices.slice(0,6).map((c,i)=>
      <button key={i+':'+c.answer} type="button" className="tu-btn" disabled={busy} onClick={()=>onAnswer(c.answer)}><bdi className="tu-name">{niceDates(c.label)}</bdi></button>)}</div>}
    <div className="tu-row sl-reply">
      {!oneOfTwo && <><label className="tu-field"><small>Your answer</small>
        <input type="text" dir={entryDirection(reply)}
          disabled={busy} value={reply}
          onChange={e=>onReply(e.currentTarget.value)}
          onKeyDown={e=>{if(e.key==='Enter' && !e.nativeEvent.isComposing){e.preventDefault();send()}}}/></label>
      <button type="button" className="tu-btn" disabled={busy || !reply.trim()} onClick={send}>Answer</button></>}
      <button type="button" className="tu-link" disabled={busy} onClick={onDismiss}>{revise?'Keep draft':'Cancel'}</button>
    </div>
  </div>
}

type RefineProps = {
  text:string; busy:boolean; disabled:boolean; canUndo:boolean; list:boolean
  /** An engine reads this, so it can be a question too. doing = what it does now. */
  engine:boolean; doing:string
  onText:(text:string)=>void
  onRefine:(text:string)=>void
  onUndo:()=>void
  onCancel:()=>void
}

// Conversational changes to the unsaved draft. Enter updates the preview and never logs. Text that was not applied
// yet holds Log work, so a wish that was typed is never forgotten in a saved report.
export function SmartRefine({text,busy,disabled,canUndo,list,engine,doing,onText,onRefine,onUndo,onCancel}:RefineProps) {
  const waiting=!!text.trim()
  // The field is closed while the change is read, and the pressed button goes: the keyboard goes on in the field.
  const field=useRef<HTMLInputElement>(null), pressed=useRef(false)
  useEffect(()=>{
    if(!pressed.current || busy || disabled) return
    pressed.current=false
    keepFocus(field.current)
  },[busy,disabled,waiting,canUndo])
  const send=()=>{if(waiting && !busy && !disabled){pressed.current=true;onRefine(text)}}
  return <div className="sl-refine">
    <div className="tu-row sl-reply">
      <label className="tu-field"><small>{engine ? 'Change it, or ask' : 'Change it'}</small>
        <input ref={field} type="text" dir={entryDirection(text)}
          placeholder={list ? '6 hours in total, skip Tuesday' : 'Add 30 minutes, not yesterday'} disabled={busy || disabled} value={text}
          onChange={e=>onText(e.currentTarget.value)}
          onKeyDown={e=>{if(e.key==='Enter' && !e.nativeEvent.isComposing){e.preventDefault();send()}}}/></label>
      {busy ? <button type="button" className="tu-btn" onClick={onCancel}>Cancel</button> :
        waiting ? <button type="button" className="tu-btn" disabled={disabled} onClick={send}>{engine && ASKS.test(text) ? 'Ask' : 'Update preview'}</button> :
        canUndo && <button type="button" className="tu-btn" disabled={disabled} onClick={()=>{pressed.current=true;onUndo()}}>Undo last change</button>}
    </div>
    {(busy || waiting) && <p className="tu-muted" role="status">{busy?doing || `Updating the preview ${HERE}…`:'Update the preview, or clear this text, before logging.'}</p>}
  </div>
}
