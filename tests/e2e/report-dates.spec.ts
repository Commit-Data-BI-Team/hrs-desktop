import { expect, test } from '@playwright/test'
import { detectReportIntent, isEditRequest, previewEdit } from '../../src/reportEditDraft'
import type { DraftHints } from '../../src/smartLogContract'

const date='2026-12-31'
const existing={from:'09:00',to:'12:00',comment:'Reviewed report'}
const preview=(s:string)=>previewEdit(s,date,'2027-01-01',existing,'invented comment')

test('an edit may adjust time or comment independently without defaulting the other field',()=>{
  expect(isEditRequest('שנה את הדיווח אתמול ל-10:00 עד 11:00')).toBe(true)
  expect(isEditRequest('Change yesterday to 10:00-11:00')).toBe(true)
  expect(isEditRequest('Acme 9-10 updated API')).toBe(false)
  expect(preview('שנה ל-10:00 עד 11:00')).toEqual({...existing,from:'10:00',to:'11:00'})
  expect(preview('שנה את הדיווח של אתמול ל-10:00 עד 11:00')).toEqual({...existing,from:'10:00',to:'11:00'})
  expect(preview('Change 2026-12-31 to 08:00–09:00')).toEqual({...existing,from:'08:00',to:'09:00'})
  expect(preview('Change yesterday to 10:00 to 11:00')).toEqual({...existing,from:'10:00',to:'11:00'})
  expect(preview('Change to 2h')).toEqual({...existing,to:'11:00'})
  expect(preview('אתמול כל היום')).toEqual({...existing,to:'18:00'})
  expect(preview('comment: prepared slides')).toEqual({...existing,comment:'prepared slides'})
  expect(preview('שנה ל-10:00 עד 15:00, מצגת ללקוח')).toEqual({from:'10:00',to:'15:00',comment:'מצגת ללקוח'})
})
test('editing a specific report does not silently change day, ticket or roll into tomorrow',()=>{
  for(const request of ['tomorrow 10–12','change to 20h','23:00–02:00','TEST-17, fixed bug','09:45','[HRS-PM:abc]','10-12 13-15','09:00–12:00']){
    expect(()=>preview(request),request).toThrow()
  }
})
const hint=(x:Partial<DraftHints>):DraftHints=>({customer:'',project:'',task:'',note:'',...x})
const intent=(s:string,h?:Partial<DraftHints>)=>detectReportIntent(s,'2027-01-01',h&&hint(h))
test('a glued day prefix targets that day and an invalid date asks instead of using the selected day',()=>{
  expect(intent('שנה את הדיווח מאתמול ל-10 עד 11',{intent:'edit',field:'range',change:'10 עד 11'}))
    .toEqual({kind:'edit',date,instruction:'10:00-11:00',selector:''})
  expect(intent('שנה את הדיווח מאתמול ל-10 עד 11')).toEqual({kind:'edit',date,instruction:'10:00-11:00',selector:''})
  for(const customer of ['את','הדיווח של אתמול'])
    expect(intent('תשנה את הדיווח של אתמול ל-9-12',{intent:'edit',field:'range',change:'9-12',customer})).toMatchObject({kind:'edit',date,selector:''})
  expect(intent('תשנה את נויה אתמול ל-9-12',{intent:'edit',field:'range',change:'9-12',customer:'נויה'})).toMatchObject({selector:'נויה'})
  // A model that keeps one side of a stated range must not change only the end.
  for(const hint of [{field:'end',change:'12'},{field:'start',change:'9'}])
    expect(intent('תשנה את הדיווח של אתמול ל-9-12',{intent:'edit',...hint})).toMatchObject({kind:'edit',date,instruction:'09:00-12:00'})
  expect(intent('הדיווח מאתמול נגמר ב-15:00, לא ב-14:00',{intent:'edit',field:'end',change:'15:00'}))
    .toEqual({kind:'edit',date,instruction:'עד 15:00',selector:''})
  expect(intent('תשנה את הדיווח ל-10 עד 12 ב-31/02/2026',{intent:'edit',field:'range',change:'10 עד 12'})).toMatchObject({kind:'clarify'})
  expect(intent('תשנה את הדיווח ל-10 עד 12 ב-31/02/2026')).toMatchObject({kind:'clarify'})
})
test('an explicit edit command overrides the model, and a work note stays a new report',()=>{
  expect(intent('תשנה את הדיווח של אתמול ל-10 עד 12',{intent:'create'})).toEqual({kind:'edit',date,instruction:'10:00-12:00',selector:''})
  expect(intent('תשנה לשעתיים')).toEqual({kind:'edit',date:null,instruction:'2h',selector:''})
  expect(intent('תשנה את הדיווח של אתמול בנויה ל-10 עד 12',{intent:'edit',field:'range',change:'10 עד 12'}))
    .toEqual({kind:'edit',date,instruction:'10:00-12:00',selector:'נויה'})
  expect(intent('תשנה את הדיווח של אתמול בנויה ל-10 עד 12',{intent:'create'})).toMatchObject({kind:'edit',date,selector:'נויה'})
  expect(intent('Change 2027-01-12 to 08:00–09:00')).toEqual({kind:'edit',date:'2027-01-12',instruction:'08:00-09:00',selector:''})
  expect(intent('בעצם אתמול סיימתי בארבע')).toMatchObject({kind:'edit',date})
  for(const note of ['Update hours report page 2h','עדכנתי מסמך','Update API docs 2027-01-12 09:00–11:00','2027-01-12 09:00-11:00 update report template']){
    expect(intent(note),note).toEqual({kind:'create'})
  }
})
