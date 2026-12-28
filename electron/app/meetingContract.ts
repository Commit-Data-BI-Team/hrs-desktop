import { validateExactObject, validateNumberRange, validateStringLength } from '../utils/validation'

export type MeetingsResult = {
  month: string
  count: number
  /** When they were read, if that was earlier than now. */
  readAt?: string
  meetings: Array<{
    subject: string
    startTime: string
    endTime: string
    participants: string
    attendanceCount: number | null
    attendanceEmails: string[]
    attendeeEmails: string[]
  }>
}

const MAX_PARTICIPANTS_TEXT_LENGTH = 20_000
const MAX_MEETING_EMAILS = 1_000

export function validateMeetingsResultPayload(payload: unknown): MeetingsResult {
  const safe = validateExactObject<{
    month?: unknown
    count?: unknown
    meetings?: unknown
  }>(payload ?? {}, ['month', 'count', 'meetings'], 'meetings result')

  const month = validateStringLength(safe.month, 7, 7)
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new Error('Invalid meetings result month')
  }
  if (!Array.isArray(safe.meetings)) {
    throw new Error('Invalid meetings result: meetings must be an array')
  }
  if (Buffer.byteLength(JSON.stringify(safe.meetings), 'utf8') > 25 * 1024 * 1024) throw Error('Meeting month exceeds 25 MB')
  if (safe.meetings.length > 5000) {
    throw new Error('Invalid meetings result: too many meetings')
  }

  const meetings = safe.meetings.map((entry, index) => {
    const item = validateExactObject<{
      subject?: unknown
      startTime?: unknown
      endTime?: unknown
      participants?: unknown
      attendanceCount?: unknown
      attendanceEmails?: unknown
      attendeeEmails?: unknown
    }>(
      entry,
      ['subject', 'startTime', 'endTime', 'participants', 'attendanceCount', 'attendanceEmails', 'attendeeEmails'],
      `meeting item ${index + 1}`
    )
    const attendanceCountRaw =
      item.attendanceCount == null
        ? null
        : validateNumberRange(item.attendanceCount, 0, 10000, { integer: true })
    const validateEmailList = (value: unknown): string[] => {
      if (value == null) return []
      if (!Array.isArray(value) || value.length > MAX_MEETING_EMAILS) throw Error('Invalid or oversized meeting email list')
      return value
        .map(email => validateStringLength(email, 0, 320))
    }
    return {
      subject: validateStringLength(item.subject, 0, 500),
      startTime: validateStringLength(item.startTime, 1, 64),
      endTime: validateStringLength(item.endTime, 1, 64),
      participants: validateStringLength(item.participants, 0, MAX_PARTICIPANTS_TEXT_LENGTH),
      attendanceCount: attendanceCountRaw,
      attendanceEmails: validateEmailList(item.attendanceEmails),
      attendeeEmails: validateEmailList(item.attendeeEmails)
    }
  })

  const count = validateNumberRange(safe.count, 0, 5000, { integer: true })
  if (count !== meetings.length) throw Error('Meeting count does not match returned records')
  return {
    month,
    count,
    meetings
  }
}


