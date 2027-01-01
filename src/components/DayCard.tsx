import { Fragment } from 'react'
import { clock } from '../clock'
import type { DayReport } from './ReportEditor'
import './DayCard.css'

/** What was reported on one day, by customer, the longest first. name: what is shown, which two customers can share. */
export type DayGroup = { customer: string; name: string; minutes: number; reports: number; tasks: string[] }
/** late: it goes past midnight, which a report cannot do. allDay: an entry for the whole day, so there is nothing to report. */
export type DayMeeting = { key: string; subject: string; time: string; logged: boolean; late?: boolean; allDay?: boolean }

export function groupDay<T extends { taskName?: string }>(reports: T[], customerOf: (report: T) => Pick<DayGroup, 'customer' | 'name'>, minutesOf: (report: T) => number): DayGroup[] {
  const groups = new Map<string, DayGroup>()
  for (const report of reports) {
    const { customer, name } = customerOf(report)
    const group = groups.get(customer) ?? { customer, name, minutes: 0, reports: 0, tasks: [] }
    group.minutes += minutesOf(report)
    group.reports += 1
    if (report.taskName && !group.tasks.includes(report.taskName)) group.tasks.push(report.taskName)
    groups.set(customer, group)
  }
  return Array.from(groups.values()).sort((a, b) => b.minutes - a.minutes)
}

type Props = {
  /** "Mon 7 Dec" */
  day: string
  today: boolean
  /** Names of the holidays, from Hebcal. */
  holidays: string[]
  groups: DayGroup[]
  minutes: number
  /** The hours of this workday, or 0 when nothing has to be reported on it. */
  target: number
  meetings: DayMeeting[]
  onLog: (index: number) => void
}

const Holidays = ({ names }: { names: string[] }) => names.length ? (
  <p className="tu-row">
    <bdi className="tu-name tu-warn">{names.join(' · ')}</bdi>
    <span className="tu-small tu-muted tu-end" title="The holidays come from Hebcal">Hebcal</span>
  </p>
) : null

/** The card over a day of the calendar: what was reported, what is missing, and the meetings with their Log. */
export function DayCard({ day, today, holidays, groups, minutes, target, meetings, onLog }: Props) {
  const missing = groups.length ? Math.max(0, target - minutes) : 0
  return (
    <div className="tu day-card" lang="en" dir="ltr">
      <div className="tu-row">
        <strong className="tu-title">{today && missing > 0 ? 'Today so far' : day}</strong>
        <span className="tu-num tu-end">
          {groups.length ? clock(minutes) : <span className="tu-muted">No reports</span>}
          {today && missing > 0 && <span className="tu-muted"> of {clock(target)}</span>}
        </span>
      </div>
      <Holidays names={holidays} />
      {groups.length > 0 && (
        <ul>
          {groups.map(group => (
            <li key={group.customer} className="tu-item">
              <div className="tu-row">
                <bdi className="tu-name">{group.name}</bdi>
                <span className="tu-num tu-end">{clock(group.minutes)}</span>
              </div>
              <div className="tu-row tu-small tu-muted day-card-tasks">
                <span className="tu-num">{group.reports} report{group.reports > 1 ? 's' : ''}</span>
                {group.tasks.slice(0, 2).map(task => <Fragment key={task}><span>·</span><bdi className="tu-name">{task}</bdi></Fragment>)}
                {group.tasks.length > 2 && <span className="tu-num">+{group.tasks.length - 2}</span>}
              </div>
            </li>
          ))}
          {missing > 0 && !today && <li className="tu-item tu-row tu-warn">Missing {clock(missing)}</li>}
        </ul>
      )}
      {meetings.length > 0 && (
        <ul className="calendar-day-hover-meetings" aria-label="Meetings">
          {meetings.map((meeting, index) => (
            <li key={`${meeting.key}-${index}`} className="tu-row">
              <span className={`tu-num tu-muted${meeting.allDay ? ' is-all-day' : ''}`}>{meeting.allDay ? 'All day' : meeting.time}</span>
              <bdi className="tu-name" title={meeting.subject}>{meeting.subject}</bdi>
              {meeting.allDay ? null : meeting.logged
                ? <span className="tu-num tu-muted tu-end">Logged</span>
                : meeting.late ? <span className="tu-num tu-muted tu-end" title="A report cannot go past midnight. Add this one in Manual report.">Past midnight</span>
                : <button type="button" className="tu-link tu-num tu-end" onClick={event => { event.stopPropagation(); onLog(index) }}>Log</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

type ChosenProps = Pick<Props, 'day' | 'today' | 'holidays' | 'minutes' | 'target'> & {
  reports: Omit<DayReport, 'asked'>[]
  /** Said instead of the hours while the reports of the day are not known. */
  unknown: string | null
  busy: boolean
  /** Absent when the day is today. */
  onToday?: () => void
  onOpen: () => void
  onReport: (index: number) => void
}

/** The chosen day below the calendar of a phone, where no day can be pointed at. A tap on a report opens its form. */
export function ChosenDay({ day, today, holidays, minutes, target, reports, unknown, busy, onToday, onOpen, onReport }: ChosenProps) {
  const missing = reports.length ? Math.max(0, target - minutes) : 0
  return (
    <section className="tu day-chosen" aria-label={day} lang="en" dir="ltr" data-glide>
      <div className="tu-row">
        <strong className="tu-title tu-num">{day}</strong>
        {reports.length
          ? <span className="tu-num">{clock(minutes)}{today && missing > 0 && <span className="tu-muted"> of {clock(target)}</span>}</span>
          : <span className="tu-muted tu-name">{unknown ?? 'No reports'}</span>}
        <span className="tu-end" />
        {onToday && <button type="button" className="tu-link tu-num" disabled={busy} onClick={onToday}>Today</button>}
        {reports.length > 0 && <button type="button" className="tu-link tu-num" aria-label="Edit reports"
          disabled={busy} onClick={onOpen}>Edit</button>}
      </div>
      <Holidays names={holidays} />
      {reports.length > 0 && (
        <ul>
          {reports.map(report => (
            <li key={report.index} className="tu-item">
              <button type="button" className="tu-open" disabled={busy} onClick={() => onReport(report.index)}>
                <span className="day-report">
                  <bdi className="tu-name">{report.customer}</bdi>
                  <span className="tu-row tu-small tu-muted">
                    <bdi className="tu-name">{report.task}</bdi>
                    {report.comment && <><span>·</span><bdi className="tu-name">{report.comment}</bdi></>}
                  </span>
                </span>
                {reports.length > 1 && <span className="tu-num tu-end">{report.hours}</span>}
                <i className="tu-chevron is-end" aria-hidden="true" />
              </button>
            </li>
          ))}
          {missing > 0 && !today && <li className="tu-item tu-warn">Missing {clock(missing)}</li>}
        </ul>
      )}
    </section>
  )
}
