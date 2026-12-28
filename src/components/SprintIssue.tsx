import { useId, useState } from 'react'
import type { HTMLAttributes } from 'react'
import { clock } from '../clock'
import { budgetUse, momentLabel, usedOf, type SprintProblem, type SprintTaskHours } from '../sprintView'
import type { JiraSprintIssue, JiraSprintIssueDetails } from '../types/hrs'
import { DoneMark, Tick } from './motion'

const minutesOf = (seconds: number) => Math.round(seconds / 60)

/** Everything reported on the task against its budget, or against the Jira estimate when it has none. */
function BudgetUse({ issue, usage }: { issue: JiraSprintIssue; usage: SprintTaskHours }) {
  const { minutes, estimated, used, percent, tone, left } = budgetUse(issue, usage)
  const numbers = usedOf(used, minutes)
  return (
    <div title="Everything reported on this task, by everybody and in all months">
      <div className="tu-row">
        <span>{!minutes ? 'All months, no budget' : `${estimated ? 'Jira estimate' : 'Budget'} used, all months`}</span>
        <span className={`tu-num tu-end${used === null ? ' tu-muted' : left !== null && left < 0 ? ' tu-bad' : ''}`}>{numbers}</span>
      </div>
      {percent !== null && left !== null ? (
        <>
          <span
            className={`tu-bar is-${tone}`}
            role="meter"
            aria-label={`Budget used, ${issue.key}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(100, percent)}
            aria-valuetext={`${numbers}, ${percent}%`}
          >
            <i style={{ width: `${Math.min(100, percent)}%` }} />
          </span>
          <div className="tu-small tu-muted">{left < 0 ? `${clock(-left)} over` : left ? `${clock(left)} left` : 'Used up'}</div>
        </>
      ) : null}
    </div>
  )
}

/** A text from Jira in its own direction. A long one shows its beginning and opens in place. */
function LongText({ text, className = '' }: { text: string; className?: string }) {
  const [all, setAll] = useState(false)
  const lines = text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 56)), 0)
  const long = lines > 8
  return (
    <>
      <p className={`sprint-text${long && !all ? ' is-cut' : ''} ${className}`}>{text}</p>
      {long ? (
        <button type="button" className="tu-link" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show less' : 'Show all'}
        </button>
      ) : null}
    </>
  )
}

const FIRST_FILES = 5
const FIRST_COMMENTS = 3

/** What Jira knows about the issue: its description, files and comments, the newest comment first. */
function IssueDetails({ details, today, readAt }: { details: JiraSprintIssueDetails; today: string; readAt: string }) {
  const [allFiles, setAllFiles] = useState(false)
  const [allComments, setAllComments] = useState(false)
  const { description, attachments, comments } = details
  const pictures = attachments.filter(file => file.previewDataUrl)
  const files = attachments.filter(file => !file.previewDataUrl)
  const missing = [description ? '' : 'description', attachments.length ? '' : 'attachments', comments.length ? '' : 'comments'].filter(Boolean)
  const open = (file: { id: string; name: string }) => void window.hrs.openJiraAttachment({ id: file.id, filename: file.name })
  return (
    <>
      {description ? (
        <section aria-label="Description">
          <LongText text={description} className="sprint-detail-description" />
        </section>
      ) : null}
      {attachments.length ? (
        <section aria-label="Attachments">
          {pictures.length ? (
            <div className="sprint-pictures">
              {pictures.map(file => (
                <button
                  key={file.id}
                  type="button"
                  className="sprint-picture sprint-detail-attachment"
                  aria-label={`Open Jira attachment ${file.name}`}
                  title={file.name}
                  onClick={() => open(file)}
                >
                  <img src={file.previewDataUrl!} alt="" />
                  <bdi className="tu-small tu-muted tu-name">{file.name}</bdi>
                </button>
              ))}
            </div>
          ) : null}
          {(allFiles ? files : files.slice(0, FIRST_FILES)).map(file => (
            <div className="tu-row" key={file.id}>
              <button
                type="button"
                className="tu-link sprint-detail-attachment"
                aria-label={`Open Jira attachment ${file.name}`}
                title={file.name}
                onClick={() => open(file)}
              >
                <bdi className="tu-name">{file.name}</bdi>
              </button>
            </div>
          ))}
          {files.length > FIRST_FILES ? (
            <button type="button" className="tu-link" aria-expanded={allFiles} onClick={() => setAllFiles(!allFiles)}>
              {allFiles ? 'Show fewer' : `Show all ${files.length}`}
            </button>
          ) : null}
        </section>
      ) : null}
      {comments.length ? (
        <section aria-label="Comments">
          {(allComments ? comments : comments.slice(0, FIRST_COMMENTS)).map(comment => (
            <div className="sprint-comment" key={comment.id}>
              <div className="tu-row tu-small tu-muted">
                <bdi className="tu-name" title={comment.authorName}>{comment.authorName}</bdi>
                <span className="tu-num">· {momentLabel(comment.createdAt, today)}</span>
              </div>
              {comment.text ? <LongText text={comment.text} /> : <p className="tu-muted">Only an attachment</p>}
            </div>
          ))}
          {comments.length > FIRST_COMMENTS ? (
            <button type="button" className="tu-link" aria-expanded={allComments} onClick={() => setAllComments(!allComments)}>
              {allComments ? 'Show fewer' : `Show all ${comments.length}`}
            </button>
          ) : null}
        </section>
      ) : null}
      <div className="tu-small tu-muted sprint-read">
        {missing.length ? `No ${missing.join(', ').replace(/, (\w+)$/, ' or $1')} in Jira` : ''}
        {missing.length && readAt ? ' · ' : ''}
        {readAt ? `${missing.length ? 'read' : 'Read from Jira'} ${readAt}` : ''}
      </div>
    </>
  )
}

export type IssueDetailsState = {
  details?: JiraSprintIssueDetails
  loading: boolean
  problem?: string
  /** When the details were read, as an ISO time. */
  readAt?: string
  retry: () => void
}

type Props = {
  issue: JiraSprintIssue
  usage?: SprintTaskHours
  /** Why no hours are known for this very issue. Empty while the reason counts for all of them. */
  noHours: string
  currentEmployeeId: number | null
  isPastSprint: boolean
  today: string
  open: boolean
  onToggle: () => void
  starting: boolean
  onStart: () => void
  confirming: boolean
  /** `again`: everybody has confirmed, and only the step in Jira is missing. */
  onConfirm: (usage: SprintTaskHours, again?: boolean) => Promise<void>
  problem?: SprintProblem | null
  onSettings?: (service: 'jira' | 'team') => void
  details: IssueDetailsState
  /** The wide board: how the row is dragged. */
  row?: HTMLAttributes<HTMLLIElement> & { [data: `data-${string}`]: string }
}

/** One issue. Closed it says what it is, who has it and its hours; open it shows all that is known, in place. */
export function SprintIssue(props: Props) {
  const { issue, usage, currentEmployeeId, isPastSprint, today, open, starting, confirming, problem, details } = props
  const id = useId()
  /** The step in Jira is tried again, and no confirmation is saved. */
  const [moving, setMoving] = useState(false)
  const running = !isPastSprint && issue.statusCategoryKey !== 'done'
  const mine = usage?.employees.find(employee => employee.employeeId === currentEmployeeId)
  const canStart = !isPastSprint && issue.statusCategoryKey === 'todo'
  const canConfirm = running && usage?.completionAvailable && mine
  const confirmed = Boolean(mine?.completedAt)
  // How many have confirmed, of all who ever reported hours on the task. While nobody has, the row stays quiet.
  const count = running && usage?.completionAvailable && usage.completionRequiredCount > 0
    ? `${usage.completionCount} of ${usage.completionRequiredCount} confirmed`
    : ''
  /** The press itself changes Jira, so the button says it. */
  const isLast = usage && !confirmed && usage.completionRequiredCount > 0 && usage.completionCount + 1 >= usage.completionRequiredCount
  /** Jira did not move it, although everybody has confirmed. */
  const isLeft = confirmed && usage!.completionRequiredCount > 0 && usage!.completionCount >= usage!.completionRequiredCount
  const budget = usage ? budgetUse(issue, usage) : null
  const over = budget?.left ? Math.max(0, -budget.left) : 0
  return (
    <li {...props.row} className={`tu-item sprint-issue ${props.row?.className ?? ''}`}>
      <button type="button" className="tu-open" aria-expanded={open} aria-controls={open ? id : undefined} onClick={props.onToggle}>
        <span className="sprint-issue-main">
          <bdi className="sprint-issue-title" title={issue.summary}>{issue.summary}</bdi>
          <span className="tu-row tu-small tu-muted">
            <span className="tu-num">{issue.key}</span>
            <span className="tu-num" aria-hidden="true">·</span>
            {issue.assigneeName
              ? <bdi className="tu-name" title={issue.assigneeName}>{issue.assigneeName}</bdi>
              : <span className="tu-name">not assigned</span>}
            {count && usage?.completionCount ? <span className="tu-num">· {count}</span> : null}
            {over ? <span className="tu-num tu-bad">· {clock(over)} over {budget?.estimated ? 'the estimate' : 'budget'}</span> : null}
          </span>
        </span>
        {usage?.usedSeconds ? <span className="tu-num sprint-issue-hours"><Tick>{clock(minutesOf(usage.usedSeconds))}</Tick></span> : null}
        <i className="tu-chevron is-end" aria-hidden="true" />
      </button>
      {open ? (
        <div className="tu-inside sprint-issue-details" id={id}>
          <section>
            {usage?.employees.length ? (
              <ul className="sprint-people">
                {usage.employees.map(employee => {
                  const hours = clock(minutesOf(employee.seconds))
                  const state = !usage.completionAvailable
                    ? ''
                    : employee.completedAt ? `confirmed ${momentLabel(employee.completedAt, today)}` : 'not confirmed'
                  return (
                    <li
                      key={employee.employeeId}
                      className="tu-row"
                      aria-label={`${employee.employeeName} reported ${hours} this sprint${state ? `, ${state}` : ''}`}
                    >
                      <bdi className="tu-name" title={employee.employeeName}>{employee.employeeName}</bdi>
                      {state ? <span className="tu-small tu-muted tu-num">{state}</span> : null}
                      <span className="tu-num tu-end">{hours}</span>
                    </li>
                  )
                })}
              </ul>
            ) : usage ? (
              <p className="tu-muted">{isPastSprint ? 'No hours in this sprint' : 'No hours in this sprint yet'}</p>
            ) : props.noHours ? (
              <p className="tu-muted">{props.noHours}</p>
            ) : null}
            {usage ? <BudgetUse issue={issue} usage={usage} /> : issue.estimateSeconds > 0 ? (
              <div className="tu-row">
                <span>Jira estimate</span>
                <span className="tu-num tu-end">{clock(minutesOf(issue.estimateSeconds))}</span>
              </div>
            ) : null}
            {canStart || canConfirm ? (
              <div className="tu-row sprint-actions">
                {canStart ? (
                  <button type="button" className="tu-btn" aria-disabled={starting} onClick={() => { if (!starting) props.onStart() }}>
                    {starting ? 'Starting…' : 'Start work'}
                  </button>
                ) : null}
                {canConfirm ? (
                  <>
                    {/* The same button stays under the finger and the keyboard: Mark done becomes Undo. */}
                    <span className="tu-row tu-ok" role="status" hidden={!confirmed}>{confirmed ? <><DoneMark />Done confirmed</> : null}</span>
                    <button
                      type="button"
                      className={confirmed ? 'tu-link' : 'tu-btn'}
                      aria-disabled={confirming}
                      onClick={() => { if (!confirming) void props.onConfirm(usage!) }}
                    >
                      {confirming && !moving ? 'Saving…' : confirmed ? 'Undo' : isLast ? 'Confirm and move to Done' : 'Mark done'}
                    </button>
                    {isLeft && (moving || !confirming) ? (
                      <button type="button" className="tu-btn" aria-disabled={confirming} onClick={() => {
                        if (confirming) return
                        setMoving(true)
                        void props.onConfirm(usage!, true).finally(() => setMoving(false))
                      }}>
                        {moving ? 'Moving…' : 'Move to Done'}
                      </button>
                    ) : null}
                  </>
                ) : null}
              </div>
            ) : null}
            {problem ? (
              <p className="tu-bad" role="alert">
                {problem.text}{' '}
                {problem.settings && props.onSettings
                  ? <button type="button" className="tu-link" onClick={() => props.onSettings?.(problem.settings!)}>Open Settings</button>
                  : null}
              </p>
            ) : null}
            {running && usage && !usage.completionAvailable ? (
              <p className="tu-muted">Marking a task done together is not set up yet. Ask an administrator.</p>
            ) : null}
          </section>
          {details.details
            ? <IssueDetails details={details.details} today={today} readAt={details.readAt ? readLabel(details.readAt, today) : ''} />
            : details.loading ? <div className="tu-muted">Loading the details from Jira…</div> : null}
          {details.problem ? (
            <div>
              <span className="tu-bad">{details.details ? 'The details could not be read again. ' : 'The details did not load. '}{details.problem}</span>{' '}
              <button type="button" className="tu-link" onClick={details.retry}>Try again</button>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}

/** at 15:10, and with the day when it was another one. */
function readLabel(readAt: string, today: string) {
  const label = momentLabel(readAt, today)
  return momentLabel(new Date().toISOString(), today).slice(0, -5) === label.slice(0, -5) ? `at ${label.slice(-5)}` : label
}
