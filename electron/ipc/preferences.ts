import { ipcMain } from 'electron'
import { validateMeetingsResultPayload } from '../app/meetingContract'
import { validPendingScope } from '../../src/reportSyncScope'
import { damagedSettings, damageSeen } from '../utils/settingsFile'
import {
  validateCalendarPassword,
  validateDate,
  validateEnum,
  validateExactObject,
  validateNumberRange,
  validateOptionalString,
  validateSafeObject,
  validateStringLength
} from '../utils/validation'
import {
  getJiraLoggedEntries,
  getPendingReportSyncMonths,
  getPreferences,
  readPreferences,
  setJiraLoggedEntries,
  setPendingReportSyncMonths,
  updatePreferences
} from '../app/preferences'
import { emptyMail } from '../mail/empty'
import { calendarUserChanged } from './meetings'

const PREF_PATCH_KEYS = [
  'jiraActiveOnly',
  'jiraReportedOnly',
  'jiraSectionOpen',
  'reminderEnabled',
  'reminderLastDate',
  'reminderLastMidday',
  'reminderLastEnd',
  'reminderStartHour',
  'reminderMiddayHour',
  'reminderEndHour',
  'reminderIdleMinutes',
  'reviewMode',
  'filtersOpen',
  'reportsOpen',
  'logWorkOpen',
  'trayPinned',
  'autoLoginEnabled',
  'autoSuggestEnabled',
  'heatmapEnabled',
  'exportFiltered',
  'commentRules',
  'jiraManualBudgets',
  'jiraBudgetInHours',
  'jiraBudgetSortByProgress',
  'jiraBudgetTitle',
  'jiraEpicAliases',
  'jiraCustomerAliases',
  'jiraProjectStartDates',
  'jiraProjectPeoplePercent',
  'jiraProjectPositionSnapshots',
  'meetingsBrowser',
  'meetingsUsername',
  'meetingsPassword',
  'meetingsHeadless',
  'trayMeetingsSettingsOpen',
  'meetingsCollapsed',
  'meetingsCache',
  'meetingsCacheOwner',
  'meetingClientMappings',
  'meetingExcludedSubjects',
  'integrationFavoritePeople',
  'integrationTextDirection',
  'favoriteProjects',
  'hiddenProjects',
  'smartDefaults',
  'smartNicknames'
] as const

function validateStringRecord(value: unknown, label: string, maxEntries = 1000) {
  const obj = validateSafeObject<Record<string, unknown>>(value ?? {})
  const entries = Object.entries(obj)
  if (entries.length > maxEntries) {
    throw new Error(`Invalid ${label}: too many entries`)
  }
  const out: Record<string, string> = {}
  for (const [key, raw] of entries) {
    const safeKey = validateStringLength(key, 1, 200)
    const safeVal = validateStringLength(raw, 0, 500)
    out[safeKey] = safeVal
  }
  return out
}

function validateNoPrototypeObject(value: unknown, label: string) {
  try {
    return validateSafeObject<Record<string, unknown>>(value ?? {})
  } catch {
    throw new Error(`Invalid ${label}: expected plain object`)
  }
}

function validatePreferencesPatch(payload: unknown) {
  const raw = validateExactObject<Record<string, unknown>>(
    payload ?? {},
    PREF_PATCH_KEYS,
    'preferences patch'
  )
  const out: Record<string, unknown> = {}

  const booleanKeys = new Set([
    'jiraActiveOnly',
    'jiraReportedOnly',
    'jiraSectionOpen',
    'reminderEnabled',
    'reviewMode',
    'filtersOpen',
    'reportsOpen',
    'logWorkOpen',
    'trayPinned',
    'autoLoginEnabled',
    'autoSuggestEnabled',
    'heatmapEnabled',
    'exportFiltered',
    'jiraBudgetInHours',
    'jiraBudgetSortByProgress',
    'meetingsHeadless',
    'trayMeetingsSettingsOpen',
    'meetingsCollapsed'
  ])

  for (const [key, value] of Object.entries(raw)) {
    if (booleanKeys.has(key)) {
      if (typeof value !== 'boolean') throw new Error(`Invalid ${key}: expected boolean`)
      out[key] = value
      continue
    }
    switch (key) {
      case 'reminderStartHour':
      case 'reminderMiddayHour':
      case 'reminderEndHour':
        out[key] = validateNumberRange(value, 0, 23, { integer: true })
        break
      case 'reminderIdleMinutes':
        out[key] = validateNumberRange(value, 1, 24 * 60, { integer: true })
        break
      case 'reminderLastDate':
        out[key] = value === null ? null : validateDate(value)
        break
      case 'reminderLastMidday':
      case 'reminderLastEnd':
        out[key] = value === null ? null : validateStringLength(value, 1, 64)
        break
      case 'jiraBudgetTitle':
        out[key] = validateStringLength(value, 0, 500)
        break
      case 'meetingsCacheOwner':
      case 'meetingsUsername':
        out[key] = validateStringLength(value, 0, 200)
        break
      case 'meetingsPassword':
        out[key] = validateCalendarPassword(value)
        break
      case 'meetingsBrowser':
        out[key] = validateEnum(value, ['safari', 'chrome'] as const)
        break
      case 'integrationTextDirection':
        out[key] = validateEnum(value, ['auto', 'ltr', 'rtl'] as const)
        break
      case 'favoriteProjects':
      case 'hiddenProjects':
        if (!Array.isArray(value)) throw new Error(`Invalid ${key}: expected array`)
        out[key] = Array.from(
          new Set(value.slice(0, 1000).map(project => validateStringLength(project, 1, 500)))
        )
        break
      case 'jiraManualBudgets':
      case 'jiraEpicAliases':
      case 'jiraCustomerAliases':
      case 'jiraProjectStartDates':
      case 'meetingClientMappings':
        out[key] = validateStringRecord(value, key)
        break
      case 'meetingExcludedSubjects': {
        const root = validateNoPrototypeObject(value, key)
        const result: Record<string, string[]> = {}
        for (const [month, subjects] of Object.entries(root)) {
          if (!Array.isArray(subjects)) continue
          result[validateStringLength(month, 1, 20)] = subjects
            .slice(0, 300)
            .map(subject => validateStringLength(subject, 0, 500).trim().toLowerCase())
            .filter(Boolean)
        }
        out[key] = result
        break
      }
      case 'integrationFavoritePeople': {
        if (!Array.isArray(value)) {
          throw new Error('Invalid integrationFavoritePeople: expected array')
        }
        out[key] = value.slice(0, 100).map(item => {
          const safe = validateExactObject<{
            key?: unknown
            label?: unknown
            email?: unknown
            avatarUrl?: unknown
            jiraAccountId?: unknown
            slackUserId?: unknown
          }>(
            item,
            ['key', 'label', 'email', 'avatarUrl', 'jiraAccountId', 'slackUserId'],
            'integration favorite person'
          )
          const jiraAccountId = validateOptionalString(safe.jiraAccountId, {
            min: 1,
            max: 500
          })
          const slackUserId = validateOptionalString(safe.slackUserId, { min: 1, max: 100 })
          if (!jiraAccountId && !slackUserId) {
            throw new Error('Invalid integration favorite person: missing Jira or Slack identity')
          }
          return {
            key: validateStringLength(safe.key, 1, 700),
            label: validateStringLength(safe.label, 1, 200),
            email:
              validateOptionalString(safe.email, { min: 0, max: 320, allowNull: true }) ?? null,
            avatarUrl:
              validateOptionalString(safe.avatarUrl, { min: 0, max: 3000, allowNull: true }) ??
              null,
            ...(jiraAccountId ? { jiraAccountId } : {}),
            ...(slackUserId ? { slackUserId } : {})
          }
        })
        break
      }
      case 'commentRules': {
        if (!Array.isArray(value)) throw new Error('Invalid commentRules: expected array')
        if (value.length > 300) throw new Error('Invalid commentRules: too many entries')
        out[key] = value.map(item => {
          const safeItem = validateExactObject<{
            id?: unknown
            scope?: unknown
            match?: unknown
            tags?: unknown
          }>(item, ['id', 'scope', 'match', 'tags'], 'comment rule')
          if (!Array.isArray(safeItem.tags) || safeItem.tags.length > 40) {
            throw new Error('Invalid comment rule tags')
          }
          return {
            id: validateStringLength(safeItem.id, 1, 120),
            scope: validateEnum(safeItem.scope, ['project', 'customer'] as const),
            match: validateStringLength(safeItem.match, 0, 300),
            tags: safeItem.tags.map(tag => validateStringLength(tag, 0, 80))
          }
        })
        break
      }
      case 'jiraProjectPeoplePercent': {
        const root = validateNoPrototypeObject(value, key)
        const result: Record<string, Record<string, number>> = {}
        for (const [epicKey, peopleRaw] of Object.entries(root)) {
          const safeEpicKey = validateStringLength(epicKey, 1, 120)
          const people = validateNoPrototypeObject(peopleRaw, `${key}:${safeEpicKey}`)
          const peopleOut: Record<string, number> = {}
          for (const [name, percent] of Object.entries(people)) {
            peopleOut[validateStringLength(name, 1, 160)] = validateNumberRange(percent, 0, 100)
          }
          result[safeEpicKey] = peopleOut
        }
        out[key] = result
        break
      }
      case 'jiraProjectPositionSnapshots': {
        const root = validateNoPrototypeObject(value, key)
        const result: Record<string, unknown> = {}
        for (const [epicKey, snapshotRaw] of Object.entries(root)) {
          const safe = validateExactObject<{
            monthKey?: unknown
            frozen?: unknown
            computedAt?: unknown
            totalSeconds?: unknown
            secondsByPerson?: unknown
            percents?: unknown
          }>(
            snapshotRaw,
            ['monthKey', 'frozen', 'computedAt', 'totalSeconds', 'secondsByPerson', 'percents'],
            'jiraProjectPositionSnapshot'
          )
          result[validateStringLength(epicKey, 1, 120)] = {
            monthKey: validateStringLength(safe.monthKey, 1, 20),
            frozen: typeof safe.frozen === 'boolean' ? safe.frozen : false,
            computedAt: validateStringLength(safe.computedAt, 1, 64),
            totalSeconds: validateNumberRange(safe.totalSeconds, 0, 10_000_000, { integer: true }),
            secondsByPerson: Object.fromEntries(
              Object.entries(
                validateNoPrototypeObject(safe.secondsByPerson, 'secondsByPerson')
              ).map(([person, seconds]) => [
                validateStringLength(person, 1, 160),
                validateNumberRange(seconds, 0, 10_000_000, { integer: true })
              ])
            ),
            percents: Object.fromEntries(
              Object.entries(validateNoPrototypeObject(safe.percents, 'percents')).map(
                ([person, percent]) => [
                  validateStringLength(person, 1, 160),
                  validateNumberRange(percent, 0, 100)
                ]
              )
            )
          }
        }
        out[key] = result
        break
      }
      case 'meetingsCache': {
        const root = validateNoPrototypeObject(value, key)
        const result: Record<string, unknown> = {}
        for (const [month, entryRaw] of Object.entries(root)) {
          const entry = validateExactObject<{ updatedAt?: unknown; meetings?: unknown }>(
            entryRaw,
            ['updatedAt', 'meetings'],
            'meetings cache entry'
          )
          if (!Array.isArray(entry.meetings)) throw Error('Invalid meetings cache')
          result[month] = {
            updatedAt: validateStringLength(entry.updatedAt, 1, 64),
            meetings: validateMeetingsResultPayload({
              month, meetings: entry.meetings, count: entry.meetings.length
            }).meetings
          }
        }
        out[key] = result
        break
      }
      case 'smartDefaults': {
        const safe = validateExactObject<{ lastTaskByWeekday?: unknown; lastTaskId?: unknown }>(
          value,
          ['lastTaskByWeekday', 'lastTaskId'],
          'smartDefaults'
        )
        const byWeekday = validateNoPrototypeObject(safe.lastTaskByWeekday, 'lastTaskByWeekday')
        const outByWeekday: Record<string, number> = {}
        for (const [weekday, taskId] of Object.entries(byWeekday)) {
          outByWeekday[validateStringLength(weekday, 1, 20)] = validateNumberRange(taskId, 1, 10_000_000, {
            integer: true
          })
        }
        out[key] = {
          lastTaskByWeekday: outByWeekday,
          lastTaskId:
            safe.lastTaskId === null
              ? null
              : validateNumberRange(safe.lastTaskId, 1, 10_000_000, { integer: true })
        }
        break
      }
      case 'smartNicknames': {
        if (!Array.isArray(value)) throw new Error('Invalid smartNicknames: expected array')
        out[key] = value.slice(0, 200).map(item => {
          const safe = validateExactObject<{ alias?: unknown; customer?: unknown }>(item, ['alias', 'customer'], 'nickname')
          return { alias: validateStringLength(safe.alias, 1, 40), customer: validateStringLength(safe.customer, 1, 200) }
        })
        break
      }
      default:
        throw new Error(`Unhandled preferences field "${key}"`)
    }
  }
  return out
}

function validateJiraEntriesPayload(payload: unknown) {
  const raw = validateNoPrototypeObject(payload, 'jira logged entries')
  const out: Record<string, { issueKey: string; loggedAt: string; worklogId?: string }> = {}
  for (const [entryKey, value] of Object.entries(raw)) {
    const safe = validateExactObject<{ issueKey?: unknown; loggedAt?: unknown; worklogId?: unknown }>(
      value,
      ['issueKey', 'loggedAt', 'worklogId'],
      'jira logged entry'
    )
    // Legacy keys include the HRS comment and project label, not just a Jira ID.
    out[validateStringLength(entryKey, 1, 8192)] = {
      issueKey: validateStringLength(safe.issueKey, 1, 64),
      loggedAt: validateStringLength(safe.loggedAt, 1, 64),
      worklogId: validateOptionalString(safe.worklogId, { min: 1, max: 64 }) ?? undefined
    }
  }
  return out
}

export function registerPreferencesIpc() {
  ipcMain.handle('app:getPreferences', async () => {
    return readPreferences()
  })

  ipcMain.handle('app:setPreferences', async (_event, next: unknown) => {
    const before = getPreferences().meetingsUsername
    const saved = await updatePreferences(validatePreferencesPatch(next))
    if (saved.meetingsUsername !== before) {
      const changed = calendarUserChanged(saved.meetingsUsername)
      emptyMail()
      await changed
    }
    return saved
  })

  // What could not be read at this start, until somebody has seen it.
  ipcMain.handle('app:damagedSettings', async (_event, seen: unknown) => {
    if (seen === true) damageSeen()
    return damagedSettings()
  })

  ipcMain.handle('app:getJiraLoggedEntries', async () => {
    return getJiraLoggedEntries()
  })

  ipcMain.handle(
    'app:setJiraLoggedEntries',
    async (
      _event,
      entries: Record<string, { issueKey: string; loggedAt: string; worklogId?: string }>
    ) => setJiraLoggedEntries(validateJiraEntriesPayload(entries))
  )

  ipcMain.handle('app:getPendingReportSyncMonths', async () => getPendingReportSyncMonths())

  ipcMain.handle('app:setPendingReportSyncMonths', async (_event, months: unknown) => {
    if (!Array.isArray(months) || months.length > 4096) {
      throw new Error('Invalid pending report sync months.')
    }
    return setPendingReportSyncMonths(
      months.map(month => {
        const value = validateStringLength(month, 7, 150)
        if (!validPendingScope(value)) throw new Error('Invalid report sync scope.')
        return value
      })
    )
  })
}
