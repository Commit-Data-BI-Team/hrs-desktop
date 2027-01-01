import { useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react'
import type { MailApi, MailMark, MailTask } from '../mail/contract'
import { readingOf } from '../mail/reading'
import { answerOf, dueOf, groupsOf, logWords, movesOf, nextOf, peopleOf, subjectOf, whenText, type Move } from '../mail/view'
import { keepFocus } from './focus'
import { DoneMark, glide } from './motion'
import './MailTasks.css'

export type MailTasksProps = {
  tasks: MailTask[]
  mail: MailApi
  today: string
  /** The customer behind one of these mail domains, as the person calls it, or ''. */
  customerOf: (domains: string[]) => string
  /** Smart Log with these words in its field. */
  onLog: (text: string) => void
  /** Something was ticked, hidden or taken back, and it is saved. */
  onChange?: () => void
  /** How many are shown before "Show all". */
  first?: number
}

/** Tasks out of the mail, the most urgent first. It stands alone: under an answer it shows only those that belong to the question. */
export function MailTasks({ tasks, mail, today, customerOf, onLog, onChange, first }: MailTasksProps) {
  const reading = readingOf(mail), { marks, kept, wrong } = useSyncExternalStore(reading.subscribe, reading.get)
  const [open, setOpen] = useState<string[]>([]), [all, setAll] = useState(false)
  const { open: owed, waiting, done } = groupsOf(tasks.map(task => ({ ...task, mark: marks[task.id] ?? task.mark })), today, kept)
  const sorted = [...owed, ...waiting, ...done], shown = all || !first ? sorted : sorted.slice(0, first), ids = shown.map(({ id }) => id)
  const groups = ([['To do', owed], ['Waiting for others', waiting], ['Done', done]] as [string, MailTask[]][]).map(([name, list]) => ({ name, list: list.filter(({ id }) => ids.includes(id)) })).filter(({ list }) => list.length)

  const list = useRef<HTMLDivElement>(null)
  /** The keyboard goes on from this task. An answer above may show the same one, so this list is asked first. */
  const goOn = (id: string) => {
    const place = `[data-task="${CSS.escape(id)}"] button`
    keepFocus(list.current?.querySelector<HTMLElement>(place) ?? document.querySelector<HTMLElement>(place))
  }
  const mark = (id: string, mark: MailMark) => {
    // The one that was kept leaves now. Without a next one the way back is the next thing.
    const next = (mark && nextOf(ids.filter(one => one === id || one !== kept), id)) || id
    glide(() => { void reading.mark(id, mark).then(saved => { if (saved) onChange?.(); else goOn(id) }) })
    goOn(next)
  }
  const wrongOf = ({ id }: MailTask) => wrong?.id === id ? wrong.text : ''
  const row = (task: MailTask) => task.id === kept && task.mark
    ? <Gone key={task.id} task={task} wrong={wrongOf(task)} onUndo={() => mark(task.id, '')} />
    : <Task key={task.id} task={task} today={today} customer={customerOf(task.domains)} open={open.includes(task.id)} wrong={wrongOf(task)}
        onToggle={() => glide(() => setOpen(ids => ids.includes(task.id) ? ids.filter(id => id !== task.id) : [...ids, task.id]))}
        onMark={to => mark(task.id, to)} onOutlook={() => { void reading.open(task.id) }} onLog={() => onLog(logWords(task, customerOf(task.domains), today))} />

  if (!sorted.length) return null
  return (
    <div ref={list} className="mt">
      {groups.map(({ name, list }) => (
        <div key={name}>
          {groups.length > 1 && <h4 className="mt-name">{name}</h4>}
          <ul>{list.map(row)}</ul>
        </div>
      ))}
      {shown.length < sorted.length && <button type="button" className="tu-link mt-all" onClick={() => { glide(() => setAll(true)); goOn(sorted[shown.length].id) }}>Show all {sorted.length}</button>}
    </div>
  )
}

/** What was just ticked or hidden, at its place, with the way back. */
function Gone({ task, wrong, onUndo }: { task: MailTask; wrong: string; onUndo: () => void }) {
  return (
    <li className="tu-item mt-gone" data-task={task.id}>
      <div className="tu-row">
        {task.mark === 'done' && <DoneMark />}
        <span role="status">{task.mark === 'done' ? 'Done' : 'Hidden'}</span>
        <bdi className="tu-name tu-muted">{task.todo}</bdi>
        <button type="button" className="tu-link tu-end" onClick={onUndo}>Undo</button>
      </div>
      {wrong && <p className="tu-warn" role="alert">{wrong}</p>}
    </li>
  )
}

type TaskProps = { task: MailTask; today: string; customer: string; open: boolean; wrong: string; onToggle: () => void; onMark: (mark: MailMark) => void; onOutlook: () => void; onLog: () => void }
function Task({ task, today, customer, open, wrong, onToggle, onMark, onOutlook, onLog }: TaskProps) {
  const due = dueOf(task, today), answer = answerOf(task, today), finished = task.mark === 'done' || task.state === 'done'
  return (
    <li className="tu-item mt-task" data-task={task.id}>
      <button type="button" className="tu-open" aria-expanded={open} onClick={onToggle}>
        <span className="mt-todo" dir="auto">{task.todo}</span>
        <span className="tu-chevron is-end" aria-hidden="true" />
        <span className="mt-about tu-small tu-muted">
          {task.who && <bdi className="tu-name">{task.who}</bdi>}
          {answer && [answer.text, answer.short].map((text, i) => <span key={i} className={`${i ? 'mt-short' : 'mt-long'}${answer.silent ? ' tu-warn' : ''}`}>{text}</span>)}
          {due && <span className={`mt-due${due.late ? ' tu-bad' : ''}`}>{due.text}</span>}
        </span>
      </button>
      {open && (
        <div className="tu-inside mt-inside">
          {task.quote && <p className="mt-quote" dir="auto"><q>{task.quote}</q> <bdi className="tu-num tu-muted">{whenText(task.asked, today)}</bdi></p>}
          <Facts task={task} today={today} customer={customer} />
          <div className="mt-acts">
            {!finished && <button type="button" className="tu-btn" onClick={() => onMark('done')}>Done</button>}
            {task.mark === 'done' && <button type="button" className="tu-btn" onClick={() => onMark('')}>Not done yet</button>}
            <button type="button" className="tu-btn" onClick={onOutlook}>Open in Outlook</button>
            <span className="mt-more">
              <button type="button" className="tu-link" onClick={onLog}>Log hours</button>
              {!finished && <button type="button" className="tu-link is-quiet" onClick={() => onMark('hidden')}>Not a task</button>}
            </span>
          </div>
          {wrong && <p className="tu-warn" role="alert">{wrong}</p>}
        </div>
      )}
    </li>
  )
}

function Facts({ task, today, customer }: { task: MailTask; today: string; customer: string }) {
  const [all, setAll] = useState(false)
  const { first, more, last } = movesOf(task.moves, today, all), { names, more: others } = peopleOf(task.who, task.people), subject = subjectOf(task.subject)
  const unfold = (event: MouseEvent<HTMLElement>) => {
    const next = event.currentTarget.closest('.mt-inside')?.querySelector<HTMLElement>('.mt-acts > button')
    glide(() => setAll(true))
    keepFocus(next)
  }
  const move = ({ who, when }: Move, i: number) => <li key={i}><bdi className="tu-name">{who}</bdi><span className="tu-muted">{when}</span></li>
  const facts: [name: string, value: ReactNode][] = []
  if (subject) facts.push(['Subject', <bdi>{subject}</bdi>])
  if (customer) facts.push(['Customer', <bdi>{customer}</bdi>])
  if (task.moves.length) facts.push(['Thread', (
    <ol className="mt-moves">
      {first.map(move)}
      {more > 0 && <li><button type="button" className="tu-link" dir="ltr" onClick={unfold}>{more} more</button></li>}
      {last.map(move)}
    </ol>
  )])
  else if (!task.quote) facts.push([task.kind === 'promise' ? 'Promised' : 'Asked', whenText(task.asked, today)])
  if (names.length) facts.push(['With', <>{names.map((name, i) => <span key={name}>{i > 0 && ', '}<bdi>{name}</bdi></span>)}{others > 0 && ` and ${others} more`}</>])
  return <dl className="mt-facts">{facts.map(([name, value]) => <div key={name}><dt className="tu-muted">{name}</dt><dd>{value}</dd></div>)}</dl>
}
