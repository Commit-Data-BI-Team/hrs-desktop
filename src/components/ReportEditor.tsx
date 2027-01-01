import { Select } from '@mantine/core'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import dayjs from 'dayjs'
import { namesHours } from '../ai/hours'
import { clock } from '../clock'
import { commentLength, durationOnly } from '../dayIntegrity'
import { readable } from '../plainWords'
import { readEdit, type EditReading, type ExactEdit } from '../reportEditDraft'
import {
  apart, checkEdit, editSummary, exactForm, formOf, HOURS_ONLY, lengthOf, retimed, searchOptions, shortLength,
  type EditForm, type EditOption, type ReportRow, type RowChange
} from '../reportEditRow'
import { LINE_LIMIT, MODEL_LIMIT } from '../smartLogContract'
import { cutNote, entryDirection } from '../smartNote'
import { keepFocus } from './focus'
import { DoneMark } from './motion'
import { pickField } from './PickField'
import { When } from './When'
import './ReportEditor.css'
import { isTouch } from '../shell'

/** "Mon 7 December · 3 reports · 9:00", the title of the dialog. The year is said only when it is another one. */
export function DayTitle({ date, reports, minutes }: { date: string; reports: number; minutes: number }) {
  const day = dayjs(date)
  return <span className="tu-row re-title">
    <span className="tu-num">{day.format(day.isSame(dayjs(), 'year') ? 'ddd D MMM' : 'ddd D MMM YYYY')}</span>
    {reports > 0 && <span className="tu-num tu-muted">{reports} {reports === 1 ? 'report' : 'reports'} · {clock(minutes)}</span>}
  </span>
}

// The reports of one day, each with Edit and Delete. Edit opens the form in the place of the report.
export type DayReport = {
  index: number; customer: string; project: string; task: string; hours: string; time: string; comment: string
  asked: boolean // the report a Smart Log sentence may mean
}
// A short name stays whole beside a long one, which is cut.
const shortName = (name: string) => (name.length > 14 ? 'tu-name' : 'tu-num')
type ListProps = {
  reports: DayReport[]; empty: ReactNode; status: ReactNode; error: string | null
  notice: { error: boolean; text: string } | null
  /** What the person has to know of this day besides the last answer. */
  toKnow: string
  editing: number | null; editor: ReactNode
  /** The reports that are being deleted now. */
  leaving: number[]
  canEdit: boolean; canDelete: boolean
  onEdit: (index: number) => void; onDelete: (index: number) => void
}
export function DayReports({ reports, empty, status, error, notice, toKnow, editing, editor, leaving, canEdit, canDelete, onEdit, onDelete }: ListProps) {
  const edits = useRef(new Map<number, HTMLButtonElement>()), id = useId()
  // Every report has the same two buttons: what they belong to is read with them.
  const about = (report: DayReport) => ({ 'aria-describedby': `${id}${report.index}who ${id}${report.index}what` })
  const last = useRef<number | null>(null)
  // After Save or Cancel the keyboard is back on the button that opened the form.
  useEffect(() => {
    if (editing === null && last.current !== null) edits.current.get(last.current)?.focus()
    last.current = editing
  }, [editing])
  // A deleted report takes its buttons along: the keyboard goes on from what is said about it.
  const said = useRef<HTMLDivElement>(null)
  useEffect(() => { if (notice) keepFocus(said.current) }, [notice])
  return <div className="tu re-day" lang="en" dir="ltr">
    {error && <div className="tu-note is-bad re-note" role="alert">{readable(error)}</div>}
    {notice && <div ref={said} tabIndex={-1} className={'re-note ' + (notice.error ? 'tu-note is-bad' : 'tu-row tu-ok')} role="status">{!notice.error && <DoneMark />}{readable(notice.text)}</div>}
    {toKnow && <p className="tu-warn re-note" role="alert">{toKnow}</p>}
    {status && <p className="tu-muted re-note" role="status">{status}</p>}
    {!reports.length && <p className="tu-muted">{empty}</p>}
    {reports.length > 0 && <div className="re-reports">
      {reports.map(report => <article key={report.index}
        className={'tu-item re-report' + (report.asked && editing === null ? ' is-asked' : '') + (leaving.includes(report.index) ? ' is-leaving' : '')}>
        <div className="tu-row" id={`${id}${report.index}who`}>
          <bdi className="tu-title tu-name" title={report.customer}>{report.customer}</bdi>
          <span className="tu-end tu-num">{report.hours}</span>
        </div>
        <div className="tu-row tu-muted re-where" id={`${id}${report.index}what`}>
          {report.project && <><bdi className={shortName(report.project)} title={report.project}>{report.project}</bdi><span>·</span></>}
          <bdi className={shortName(report.task)} title={report.task}>{report.task}</bdi>
          {report.time && <span className="tu-end tu-num">{report.time}</span>}
        </div>
        {report.index === editing ? editor : <>
          <p className="re-comment" dir="auto">{report.comment || 'No comment'}</p>
          <div className="tu-row re-actions">
            <button type="button" className="tu-link" aria-expanded={false} {...about(report)} disabled={!canEdit} onClick={() => onEdit(report.index)}
              ref={node => { if (node) edits.current.set(report.index, node); else edits.current.delete(report.index) }}>Edit</button>
            <button type="button" className="tu-link is-quiet re-delete" {...about(report)} disabled={!canDelete} onClick={() => onDelete(report.index)}>Delete</button>
          </div>
        </>}
      </article>)}
    </div>}
  </div>
}

// What moving the report to a task does outside HRS: its Jira issue before and after, why it cannot be done, and a remark.
export type MoveEffect = { was: string | null; now: string | null; problem: string; note: string }
type EditorProps = {
  date: string; index: number
  rows: ReportRow[] | null // the day as HRS confirmed it; null while the original times are still being read
  shown: ReportRow
  options: EditOption[]; current: EditOption
  request: { instruction: string; note?: string; exact?: ExactEdit } | null
  ai: boolean; saving: boolean; blocked: boolean; error: string | null
  effectOf: (option: EditOption) => MoveEffect
  onChange: () => void; onCancel: () => void
  onSave: (change: RowChange, option: EditOption) => void
}
// One form for everything that can change in a report. Nothing is sent before Save, and Save says why it waits.
export function ReportEditor(props: EditorProps) {
  // The fields start again from the verified day once it has been read.
  return <Form key={props.rows ? 'read' : 'reading'} {...props} row={props.rows?.[props.index] ?? props.shown} />
}

// "customer · project · task" in this order also when some of the names are Hebrew.
const shownLabel = (o: EditOption) => /[\u0590-\u08ff]/u.test(o.label)
  ? o.label.split(' · ').map(name => '\u2068' + name + '\u2069').join(' · ') : o.label

type Fields = Omit<EditForm, 'option'>
function Form({ date, index, rows, row, options, current, request, ai, saving, blocked, error, effectOf, onChange, onCancel, onSave }: EditorProps & { row: ReportRow }) {
  const id = useId()
  const only = durationOnly(row)
  const [fields, setFields] = useState<Fields>(() => formOf(row, ''))
  // null = the task stays as it is, also when shared tasks load after the form was opened.
  const [picked, setPicked] = useState<string | null>(null)
  const [search, setSearch] = useState(shownLabel(current))
  const [text, setText] = useState(request?.instruction ?? '')
  const [used, setUsed] = useState('')
  // Times that nobody named are the app's own, as long as they stay as they are.
  const [own, setOwn] = useState('')
  const [message, setMessage] = useState('')
  const [reading, setReading] = useState(false)
  const turn = useRef(0)
  const asking = useRef(false)
  const pick = useRef<HTMLInputElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const started = useRef(false)

  const value = picked ?? current.value
  const option = options.find(o => o.value === value)
  const moved = value !== current.value
  const locked = !rows || saving

  function stopReading() {
    turn.current++
    setReading(false)
    if (!asking.current) return
    asking.current = false
    void window.hrs?.smartLog?.cancelExtraction().catch(() => {})
  }
  useEffect(() => () => {
    turn.current++
    if (asking.current) void window.hrs?.smartLog?.cancelExtraction().catch(() => {})
  }, [])

  // On a day with many reports the whole form comes into view, with its Save button.
  // In braces: since Chromium 150 a scroll returns a promise, and React would call it as the clean-up of the effect.
  useEffect(() => { top.current?.closest('.re-report')?.scrollIntoView({ block: 'nearest' }) }, [])

  const read = (words: string, noteHint?: string) => readEdit(words, {
    date, today: dayjs().format('YYYY-MM-DD'), choices: options, current: value, noteHint,
    base: { from: fields.from, to: fields.to, comment: fields.comment, ...(only ? { hours: fields.hours } : {}) }
  })
  const taskOf = (option: string) => option !== current.value && options.find(o => o.value === option)?.hrs.taskId || row.taskId
  function fill(words: string, next: EditReading) {
    const { chosen, ...said } = retimed(fields, next, namesHours(next, cutNote(words).body)), times = chosen && rows ? apart(said, rows, index, taskOf(next.option || value)) : said
    setFields(now => ({ ...times, hours: next.hours ?? now.hours, comment: next.comment }))
    if (chosen) setOwn(times.from + times.to)
    if (next.option) setPicked(next.option === current.value ? null : next.option)
    setMessage(moved && next.option === value ? '' : next.message)
    if (!next.search) setUsed(words)
  }
  const reason = (failure: unknown) => failure instanceof Error ? failure.message : 'Check the requested changes.'

  // A sentence Smart Log has already read fills the form once. It asks no model again and never saves.
  useEffect(() => {
    if (!request || !rows || started.current) return
    started.current = true
    const words = request.instruction.trim(), { exact } = request
    if (exact) {
      const chosen = !!exact.loose || !!(exact.minutes && !exact.from && !exact.to), said = exactForm(row, exact), next = chosen ? apart(said, rows, index, taskOf(exact.option)) : said
      setFields(next)
      if (chosen) setOwn(next.from + next.to)
      setUsed(words)
      if (options.some(o => o.value === exact.option)) setPicked(exact.option === current.value ? null : exact.option)
      else if (exact.option) setMessage('The new task is not in this list. Choose it yourself.')
      return
    }
    try { fill(words, read(words, request.note)) } catch (failure) { setMessage(reason(failure)) }
  }, [])

  // Only Enter or Fill use the text, so the fields never change under a click on Save.
  async function apply() {
    const words = text.trim()
    if (!words || locked || words === used) return
    if (cutNote(words).body.length > LINE_LIMIT) return setMessage('This text is too long. Write only what should change. A long comment can go straight into Comment.')
    stopReading()
    onChange()
    const now = turn.current
    let next: EditReading
    try { next = read(words) } catch (failure) { setMessage(reason(failure)); return }
    fill(words, next)
    if (next.search) {
      pick.current?.focus()
      setSearch(next.search)
    }
    // The local model may only shorten the new comment to words of the sentence.
    if (!ai || words.length > MODEL_LIMIT.text || next.exact || next.comment === fields.comment || !window.hrs?.smartLog) return
    asking.current = true
    setReading(true)
    const hints = await window.hrs.smartLog.extract(words).catch(() => null)
    if (turn.current !== now) return
    asking.current = false
    setReading(false)
    if (!hints?.note) return
    try {
      const { comment } = read(words, hints.note)
      setFields(held => held.comment === next.comment ? { ...held, comment } : held)
    } catch { /* the plain reading stays */ }
  }

  function change(next: Partial<Fields>) {
    stopReading()
    onChange()
    setFields(now => ({ ...now, ...next }))
  }
  function choose(next: string) {
    stopReading()
    onChange()
    setPicked(next === current.value ? null : next)
    // Choosing answers "which task did you mean?".
    setUsed(text.trim())
    setMessage('')
  }

  const groups = useMemo(() => {
    const byCustomer = (list: EditOption[]) => {
      const map = new Map<string, EditOption[]>()
      for (const o of list) map.set(o.customer || 'Other', [...(map.get(o.customer || 'Other') ?? []), o])
      return [...map].map(([group, items]) => ({ group, items: items.map(o => ({ value: o.value, label: shownLabel(o) })) }))
    }
    return { all: byCustomer(options), find: (words: string) => byCustomer(searchOptions(options, words)) }
  }, [options])
  const byValue = useMemo(() => new Map(options.map(o => [o.value, o])), [options])

  const form: EditForm = { ...fields, option: value }
  const check = rows && option ? checkEdit(date, rows, index, form, moved ? option.hrs : null, own === fields.from + fields.to) : null
  const effect = option && moved ? effectOf(option) : null
  const waiting = text.trim() !== '' && text.trim() !== used
  const problem = blocked ? 'Wait until the deletion is finished.'
    : !rows ? (error ? 'The original hours could not be checked. Nothing was changed.' : 'Checking the original hours…')
    : reading ? 'Reading your text…'
    : waiting ? message ? 'Correct or clear the text above.' : 'Press Enter to use your text, or clear it.'
    : !option ? 'This task is no longer available. Choose another one.'
    : check!.problem || effect?.problem || ''
  const wrong = rows && !waiting && !reading ? !option ? 'option' : check!.field : ''
  const summary = rows && option ? editSummary(row, form, current, option) : null
  const length = !only && (fields.from !== row.from || fields.to !== row.to) && lengthOf(fields.from, fields.to)
  const ready = !problem && !!check?.change && !saving
  const box = (field: string) => 'tu-field' + (wrong === field ? ' is-missing' : '')

  return <div className="re-form" ref={top} role="group" aria-label="Edit report" onKeyDown={e => e.stopPropagation()}>
    <div className="tu-field">
      <small><label htmlFor={id + 'text'}>What should change?</label></small>
      <span className="tu-row">
        <input id={id + 'text'} autoFocus={!!rows && !isTouch} dir={entryDirection(text)} autoComplete="off" value={text} disabled={locked}
          placeholder="another customer, 09:00–13:00"
          onChange={e => { stopReading(); onChange(); setMessage(''); setText(e.currentTarget.value) }}
          onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void apply() } }} />
        {rows && waiting && !reading && <button type="button" className="tu-link tu-num" disabled={locked} onClick={() => void apply()}>Fill</button>}
      </span>
    </div>
    {message && <p className="re-hint tu-warn" role="status">{message}</p>}
    <Select {...pickField(wrong === 'option')} className="re-select" label="Customer and task" ref={pick} disabled={locked || only}
      dir={option && search === shownLabel(option) ? 'ltr' : entryDirection(search)} title={option?.label}
      data={groups.all} value={value} onChange={next => { if (next) choose(next) }}
      searchValue={search} onSearchChange={setSearch}
      filter={({ search: words }) => words ? groups.find(words) : groups.all}
      onFocus={e => e.currentTarget.select()} onClick={e => e.currentTarget.select()}
      nothingFoundMessage="No task matches this search"
      renderOption={({ option: item }) => {
        const o = byValue.get(item.value)
        return <>
          <bdi className="pick-name" title={o?.label}>{o?.task}</bdi>
          {o?.project && o.project !== o.customer && <bdi className="pick-note" title={o.project}>{o.project}</bdi>}
        </>
      }} />
    {only && <p className="re-hint tu-muted">{HOURS_ONLY}</p>}
    {only ? <label className={box('hours')}><small>Hours</small>
      <input inputMode="decimal" autoComplete="off" placeholder="HH:MM or 1.5" value={fields.hours} disabled={locked} aria-invalid={wrong === 'hours'}
        onChange={e => change({ hours: e.currentTarget.value })} /></label>
      : <div className="re-times">
        <When label="Start" type="time" value={fields.from} missing={wrong === 'from'} disabled={locked} aria-invalid={wrong === 'from'} onChange={from => change({ from })} />
        <When label="End" type="time" value={fields.to} missing={wrong === 'to'} disabled={locked} aria-invalid={wrong === 'to'} onChange={to => change({ to })} />
      </div>}
    <div className={box('comment')}><small><label htmlFor={id + 'comment'}>Comment{commentLength(fields.comment)}</label></small>
      <textarea id={id + 'comment'} rows={1} dir={entryDirection(fields.comment)} value={fields.comment} disabled={locked} aria-invalid={wrong === 'comment'}
        onChange={e => change({ comment: e.currentTarget.value })} /></div>
    {error && <div className="tu-note is-bad" role="alert">{readable(error)}</div>}
    <div className="tu-row re-buttons">
      <button type="button" className="tu-go" disabled={!ready} onClick={() => { if (ready) onSave(check!.change!, option!) }}>Save</button>
      <button type="button" className="tu-btn" disabled={saving} onClick={onCancel}>Cancel</button>
    </div>
    <p className="re-review" role="status">
      {saving ? 'Saving to HRS…' : problem ? <span className={wrong ? 'tu-bad' : 'tu-muted'}>{problem}</span> : <>
        {summary!.parts.map((part, i) => <span key={i} className="re-part"><bdi>{part.was}</bdi> → <bdi>{part.now}</bdi></span>)}
        {length && <span className="re-part">{shortLength(length)}</span>}
        {summary!.comment && <span className="re-part">new comment</span>}
        {effect && effect.was !== effect.now && <span className="re-part tu-muted">{effect.was && effect.now ? `Jira ${effect.was} → ${effect.now}`
          : effect.was ? `removed from Jira ${effect.was}` : `logged to Jira ${effect.now}`}</span>}
        {effect?.note && <span className="re-part tu-warn">{effect.note}</span>}
      </>}
    </p>
  </div>
}
