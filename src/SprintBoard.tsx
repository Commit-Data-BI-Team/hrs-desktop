import { Select } from '@mantine/core'
import { IconX } from '@tabler/icons-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { DragEvent as ReactDragEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { clock } from './clock'
import type {
  JiraAgileBoard,
  JiraSprint,
  JiraSprintIssue,
  JiraSprintIssueDetails,
  SupabaseSprintTaskUsage
} from './types/hrs'
import { keepFocus } from './components/focus'
import { DoneMark, Slide, Tick } from './components/motion'
import { nameRows, pickField } from './components/PickField'
import { SprintIssue } from './components/SprintIssue'
import { loadTaskUsage } from './projectUsage'
import { dateInIsrael, missingSprints, momentLabel, sprintLeft, sprintProblem, sprintSpan, taskBudget, usedOf, type SprintProblem, type SprintTaskHours } from './sprintView'
import { dayLabel, distinctPeople } from './teamView'
import './SprintBoard.css'

type SprintProjectStatus = {
  configured: boolean
  baseUrl?: string
  email?: string | null
  projectKey: string
  projectKeys?: string[]
}

type SprintColumn = 'backlog' | 'todo' | 'indeterminate' | 'done'

type SprintDragState = {
  issueKey: string
  source: SprintColumn
}

type SprintUndo = {
  label: string
  run: () => Promise<void>
}

type SprintCatalogItem = {
  board: JiraAgileBoard
  sprint: JiraSprint
}

/** By Jira issue. Null until the hours of the sprint were read once. */
type SprintUsage = Record<string, SprintTaskHours> | null

type SprintCachedView = {
  backlogIssues: JiraSprintIssue[]
  sprintIssues: JiraSprintIssue[]
  supabaseUsage: SprintUsage
  /** When the issues were read from Jira. */
  savedAt: string
}

type SprintBoardCache = {
  catalog: SprintCatalogItem[]
  sprintSelection: string | null
  views: Record<string, SprintCachedView>
}

/** What went wrong, and where: a read can be tried again, a press on an issue is answered in its row. */
type SprintError = SprintProblem & {
  from: 'catalog' | 'issues' | 'press'
  issueKey?: string
  /** Where its issue stood at the press. Once it has moved on, the answer is out of date. */
  status?: JiraSprintIssue['statusCategoryKey']
  /** Jira answered, but it has no sprint. Nothing is wrong then. */
  isEmpty?: boolean
}

type Props = {
  /** Null until it is known whether Jira is connected. */
  jiraStatus: SprintProjectStatus | null
  /** Asks once more whether Jira is connected. */
  onAskJira?: () => Promise<unknown>
  accountScope?: string
  linkedIssueKeys: string[]
  supabaseConnected: boolean
  canEdit: boolean
  currentEmployeeId: number | null
  /** The tab is on screen. Its hours are read again when it comes back. */
  shown?: boolean
  compact?: boolean
  /** Leads to the place where Jira and the team data are connected. */
  /** Opens the row of this service in Settings. */
  onSettings?: (service: 'jira' | 'team') => void
  onClose: () => void
}

const COLUMN_LABELS: Record<SprintColumn, string> = {
  backlog: 'Backlog',
  todo: 'To do',
  indeterminate: 'In progress',
  done: 'Done'
}
/** The choice of the person field that hides nothing. */
const EVERYBODY = 'everybody'
const EMPTY_COLUMNS: Record<SprintColumn, string> = {
  backlog: 'The backlog is empty.',
  todo: 'Nothing left to start.',
  indeterminate: 'Nothing in progress.',
  done: 'Nothing done yet.'
}

function categoryForStatusName(value: string): Exclude<SprintColumn, 'backlog'> {
  const normalized = value.toLowerCase()
  if (/done|closed|resolved|complete/.test(normalized)) return 'done'
  if (/progress|review|testing|blocked/.test(normalized)) return 'indeterminate'
  return 'todo'
}

function statusNameForColumn(column: Exclude<SprintColumn, 'backlog'>) {
  if (column === 'done') return 'Done'
  if (column === 'indeterminate') return 'In Progress'
  return 'To Do'
}

function sprintSelectionValue(item: SprintCatalogItem) {
  return `${item.board.id}:${item.sprint.id}`
}

function sprintTimestamp(sprint: JiraSprint) {
  const value = Date.parse(sprint.endDate ?? sprint.startDate ?? '')
  return Number.isFinite(value) ? value : 0
}

function sprintUsageRange(sprint: JiraSprint) {
  const today = dateInIsrael(new Date().toISOString())!
  const start = dateInIsrael(sprint.startDate) ?? `${today.slice(0, 7)}-01`
  const sprintEnd = dateInIsrael(sprint.endDate)
  const end = sprintEnd && sprintEnd < today ? sprintEnd : today
  return { start, end: end < start ? start : end }
}

/** The two lists are wider than their fields, so that a name and what stands beside it fit on one line. */
const LIST_WIDTH = 276

export function SprintBoard(props: Props) {
  const { jiraStatus, currentEmployeeId, supabaseConnected, canEdit } = props
  const identified = jiraStatus?.configured && jiraStatus.baseUrl && jiraStatus.email
  const scope = JSON.stringify([props.accountScope, identified ? jiraStatus.baseUrl : null, identified ? jiraStatus.email : null,
    jiraStatus?.projectKeys ?? jiraStatus?.projectKey, currentEmployeeId, supabaseConnected, canEdit])
  useEffect(() => {
    try {
      localStorage.removeItem('hrs-sprint-board-cache-v1')
      localStorage.removeItem('hrs-sprint-selection')
    } catch { /* The board does not use persistent storage. */ }
  }, [])
  return <ScopedSprintBoard key={scope} {...props} jiraStatus={identified ? jiraStatus : null} jiraKnown={Boolean(jiraStatus)} />
}

function ScopedSprintBoard({
  jiraStatus,
  jiraKnown,
  onAskJira,
  linkedIssueKeys,
  supabaseConnected,
  canEdit,
  currentEmployeeId,
  compact = false,
  shown,
  onSettings,
  onClose
}: Props & { jiraKnown: boolean }) {
  // Session-only snapshots. Remounting on an identity change also isolates
  // late responses from the previous tenant and any prior open details.
  const cacheRef = useRef<SprintBoardCache>({ catalog: [], sprintSelection: null, views: {} })
  const readSprintBoardCache = () => cacheRef.current
  const writeSprintBoardCache = (value: SprintBoardCache) => { cacheRef.current = value }
  const initialCache = cacheRef.current
  const initialView = initialCache.sprintSelection
    ? initialCache.views[initialCache.sprintSelection]
    : undefined
  const projectKeys = useMemo(() => {
    const values = jiraStatus?.projectKeys?.length
      ? jiraStatus.projectKeys
      : jiraStatus?.projectKey
        ? [jiraStatus.projectKey]
        : ['VDA', 'LSM']
    return Array.from(new Set(values.map(value => value.trim().toUpperCase()).filter(Boolean)))
    // The status is read again and again. Only other projects are a reason to read the sprints again.
  }, [jiraStatus?.projectKeys?.join(), jiraStatus?.projectKey])
  const [catalog, setCatalog] = useState<SprintCatalogItem[]>(initialCache.catalog)
  const [sprintSelection, setSprintSelection] = useState<string | null>(
    initialCache.sprintSelection
  )
  const [reporterFilter, setReporterFilter] = useState<string | null>(null)
  const [compactColumn, setCompactColumn] = useState<SprintColumn>('indeterminate')
  const [backlogIssues, setBacklogIssues] = useState<JiraSprintIssue[]>(
    initialView?.backlogIssues ?? []
  )
  const [sprintIssues, setSprintIssues] = useState<JiraSprintIssue[]>(
    initialView?.sprintIssues ?? []
  )
  /** The sprint these issues belong to. Until then an empty column says nothing about it. */
  const [issuesOf, setIssuesOf] = useState<string | null>(null)
  const [supabaseUsage, setSupabaseUsage] = useState<SprintUsage>(initialView?.supabaseUsage ?? null)
  const [loadingCatalog, setLoadingCatalog] = useState(!initialCache.catalog.length)
  const [loadingIssues, setLoadingIssues] = useState(false)
  const [loadingSupabaseUsage, setLoadingSupabaseUsage] = useState(false)
  const [catalogRefreshTick, setCatalogRefreshTick] = useState(0)
  const [askingJira, setAskingJira] = useState(false)
  const [mutationLoading, setMutationLoading] = useState(false)
  const [startLoadingKey, setStartLoadingKey] = useState<string | null>(null)
  const [completionLoadingKey, setCompletionLoadingKey] = useState<string | null>(null)
  const [expandedIssueKey, setExpandedIssueKey] = useState<string | null>(null)
  const [detailsLoadingKey, setDetailsLoadingKey] = useState<string | null>(null)
  const [detailsUpdated, setDetailsUpdated] = useState<Record<string, string>>({})
  const openDetails = useRef<string | null>(null)
  const detailsRequest = useRef(0)
  const [detailsByIssue, setDetailsByIssue] = useState<Record<string, JiraSprintIssueDetails>>({})
  const [detailsErrorByIssue, setDetailsErrorByIssue] = useState<Record<string, string>>({})
  const [dragState, setDragState] = useState<SprintDragState | null>(null)
  const [dragOverColumn, setDragOverColumn] = useState<SprintColumn | null>(null)
  const [error, setError] = useState<SprintError | null>(null)
  /** What a refresh that nobody asked for could not read. The last board stays, and one quiet line says so. */
  const [notRefreshed, setNotRefreshed] = useState<{ sprints?: SprintProblem; issues?: SprintProblem }>({})
  const [supabaseUsageError, setSupabaseUsageError] = useState<SprintProblem | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [undoAction, setUndoAction] = useState<SprintUndo | null>(null)
  /** The line that says what was done. It holds the place of the keyboard when the pressed row is gone. */
  const said = useRef<HTMLParagraphElement>(null)
  const catalogRequestRef = useRef(0)
  const issueRequestRef = useRef(0)
  /** Somebody waits for the answer of Jira, also when a refresh by itself has taken over meanwhile. */
  const awaited = useRef(false)
  const supabaseUsageRequestRef = useRef(0)
  const linkedKeys = useMemo(
    () => new Set(linkedIssueKeys.map(key => key.trim().toUpperCase())),
    [linkedIssueKeys]
  )

  const selectedCatalogItem = useMemo(
    () => catalog.find(item => sprintSelectionValue(item) === sprintSelection) ?? null,
    [catalog, sprintSelection]
  )
  const selectedSprint = selectedCatalogItem?.sprint ?? null
  const selectedBoard = selectedCatalogItem?.board ?? null
  const isPastSprint = selectedSprint?.state === 'closed'
  const isReadOnly = isPastSprint || !canEdit || compact

  useEffect(() => {
    if (!jiraStatus?.configured || !projectKeys.length) return
    const requestId = ++catalogRequestRef.current
    setLoadingCatalog(true)
    setError(current => (current?.from === 'catalog' ? null : current))
    setSuccess(null)
    setUndoAction(null)
    void (async () => {
      const before = readSprintBoardCache().catalog
      const boardResults = await Promise.allSettled(
        projectKeys.map(projectKey => window.hrs.getJiraBoards(projectKey))
      )
      const refused = boardResults.find(result => result.status === 'rejected')
      const boards = Array.from(
        new Map(
          boardResults
            .filter(
              (result): result is PromiseFulfilledResult<JiraAgileBoard[]> =>
                result.status === 'fulfilled'
            )
            .flatMap(result => result.value)
            // A project that did not answer has not lost its boards.
            .concat(refused ? before.map(item => item.board) : [])
            .map(board => [board.id, board])
        ).values()
      )
      if (!boards.length) {
        const problem = sprintProblem(refused?.reason ?? new Error('No Jira Scrum boards are available.'))
        if (requestId === catalogRequestRef.current) setError({ ...problem, from: 'catalog', isEmpty: !refused })
        return
      }
      const sprintResults = await Promise.allSettled(
        boards.map(async board => ({ board, sprints: await window.hrs.getJiraSprints(board.id) }))
      )
      const items = sprintResults.flatMap((result, index) =>
        result.status === 'fulfilled'
          ? result.value.sprints
            .filter(sprint => sprint.state === 'active' || sprint.state === 'closed')
            .map(sprint => ({ board: result.value.board, sprint }))
          : before.filter(item => item.board.id === boards[index].id)
      )
      const uniqueItems = Array.from(
        new Map(items.map(item => [item.sprint.id, item])).values()
      ).sort((left, right) => {
        if (left.sprint.state !== right.sprint.state) {
          return left.sprint.state === 'active' ? -1 : 1
        }
        return sprintTimestamp(right.sprint) - sprintTimestamp(left.sprint)
      })
      if (requestId !== catalogRequestRef.current) return
      setCatalog(current => (JSON.stringify(current) === JSON.stringify(uniqueItems) ? current : uniqueItems))
      setNotRefreshed(current => ({ ...current, sprints: uniqueItems.length ? missingSprints(boardResults, sprintResults) : undefined }))
      const saved = cacheRef.current.sprintSelection
      setSprintSelection(current => {
        const preferred =
          uniqueItems.find(item => sprintSelectionValue(item) === current) ??
          uniqueItems.find(item => sprintSelectionValue(item) === saved) ??
          uniqueItems.find(item => item.sprint.state === 'active') ??
          uniqueItems[0]
        const nextSelection = preferred ? sprintSelectionValue(preferred) : null
        const cache = readSprintBoardCache()
        writeSprintBoardCache({
          catalog: uniqueItems,
          sprintSelection: nextSelection,
          views: cache.views
        })
        return nextSelection
      })
      if (!uniqueItems.length) {
        const failed = sprintResults.find(result => result.status === 'rejected') ?? refused
        setError({ ...sprintProblem(failed?.reason ?? new Error('No active or past Jira sprints were found.')), from: 'catalog', isEmpty: !failed })
      }
    })()
      .catch(reason => {
        if (requestId === catalogRequestRef.current) {
          setError({ ...sprintProblem(reason), from: 'catalog' })
        }
      })
      .finally(() => {
        if (requestId === catalogRequestRef.current) setLoadingCatalog(false)
      })
  }, [jiraStatus?.configured, projectKeys, catalogRefreshTick])

  useEffect(() => {
    if (!jiraStatus?.configured) return
    const intervalId = window.setInterval(() => {
      setCatalogRefreshTick(value => value + 1)
    }, 5 * 60 * 1000)
    return () => window.clearInterval(intervalId)
  }, [jiraStatus?.configured])

  async function loadSupabaseUsage(
    issues: JiraSprintIssue[],
    sprint: JiraSprint,
    issueRequestId: number,
    selectionKey: string,
    cachedBacklogIssues: JiraSprintIssue[],
    cachedSprintIssues: JiraSprintIssue[]
  ) {
    const requestId = ++supabaseUsageRequestRef.current
    setSupabaseUsageError(null)
    if (!issues.length || !supabaseConnected || !currentEmployeeId) {
      setSupabaseUsage(issues.length ? null : {})
      setLoadingSupabaseUsage(false)
      return null
    }
    setLoadingSupabaseUsage(true)
    try {
      const keys = issues.map(issue => issue.key)
      const range = sprintUsageRange(sprint)
      const chunks: string[][] = []
      for (let index = 0; index < keys.length; index += 300) {
        chunks.push(keys.slice(index, index + 300))
      }
      const results = (
        await Promise.all(
          chunks.map(chunk =>
            window.hrs.getSupabaseSprintTaskUsage(chunk, range.start, range.end)
          )
        )
      ).flat()
      if (
        requestId !== supabaseUsageRequestRef.current ||
        issueRequestId !== issueRequestRef.current
      ) {
        // A newer reading shows the hours. Whoever pressed still has to know who has confirmed.
        return Object.fromEntries(results.map(usage => [usage.issueKey, usage]))
      }
      const cache = readSprintBoardCache()
      const known = cache.views[selectionKey]?.supabaseUsage
      const nextUsage: Record<string, SprintTaskHours> = Object.fromEntries(
        results.map(usage => {
          // Until the new totals arrive the last ones stay, unless somebody reported in between.
          const before = known?.[usage.issueKey]
          const unchanged = before?.taskId === usage.taskId && before.usedSeconds === usage.usedSeconds
          return [usage.issueKey, { ...usage, totalMinutes: unchanged ? before.totalMinutes : undefined }]
        })
      )
      setSupabaseUsage(nextUsage)
      writeSprintBoardCache({
        ...cache,
        sprintSelection: selectionKey,
        views: {
          ...cache.views,
          [selectionKey]: {
            backlogIssues: cachedBacklogIssues,
            sprintIssues: cachedSprintIssues,
            supabaseUsage: nextUsage,
            savedAt: cache.views[selectionKey]?.savedAt ?? new Date().toISOString()
          }
        }
      })
      void loadWholeTasks(nextUsage, selectionKey)
      return nextUsage
    } catch (reason) {
      if (
        requestId === supabaseUsageRequestRef.current &&
        issueRequestId === issueRequestRef.current
      ) {
        setSupabaseUsageError(sprintProblem(reason, 'The team data'))
      }
    } finally {
      if (requestId === supabaseUsageRequestRef.current) setLoadingSupabaseUsage(false)
    }
    return null
  }

  // A budget covers the whole task, so it is compared with everything ever reported on it. Only the very
  // answer these totals belong to is completed: a newer one, or another sprint, asks for its own.
  async function loadWholeTasks(usage: Record<string, SprintTaskHours>, selectionKey: string) {
    const totals = await loadTaskUsage(Object.values(usage).map(task => task.taskId))
    const complete = Object.fromEntries(
      Object.entries(usage).map(([issueKey, task]) => [
        issueKey,
        { ...task, totalMinutes: totals[task.taskId] ?? null }
      ])
    )
    setSupabaseUsage(current => (current === usage ? complete : current))
    const cache = readSprintBoardCache()
    const view = cache.views[selectionKey]
    if (view?.supabaseUsage !== usage) return
    writeSprintBoardCache({
      ...cache,
      views: { ...cache.views, [selectionKey]: { ...view, supabaseUsage: complete } }
    })
  }

  async function refreshIssues(options: { quiet?: boolean } = {}) {
    if (!selectedBoard || !selectedSprint || !sprintSelection) return
    const requestId = ++issueRequestRef.current
    if (!options.quiet) {
      awaited.current = true
      setLoadingIssues(true)
      setError(null)
    }
    try {
      const [backlog, sprint] = await Promise.all([
        selectedSprint.state === 'active'
          ? window.hrs.getJiraBacklogIssues(selectedBoard.id)
          : Promise.resolve([]),
        window.hrs.getJiraSprintIssues(selectedBoard.id, selectedSprint.id)
      ])
      if (requestId !== issueRequestRef.current) return
      setBacklogIssues(backlog)
      setSprintIssues(sprint)
      setIssuesOf(sprintSelection)
      setNotRefreshed(current => ({ ...current, issues: undefined }))
      // The answer to a press stays, unless its issue has moved on since.
      const status = (key?: string) => [...backlog, ...sprint].find(issue => issue.key === key)?.statusCategoryKey
      setError(current => (current?.from === 'issues' || (current?.status && current.status !== status(current.issueKey)) ? null : current))
      const opened = openDetails.current
      if (opened && [...backlog, ...sprint].some(issue => issue.key === opened)) void loadDetails(opened)
      const cache = readSprintBoardCache()
      const previousUsage = cache.views[sprintSelection]?.supabaseUsage ?? null
      writeSprintBoardCache({
        ...cache,
        sprintSelection,
        views: {
          ...cache.views,
          [sprintSelection]: {
            backlogIssues: backlog,
            sprintIssues: sprint,
            supabaseUsage: previousUsage,
            savedAt: new Date().toISOString()
          }
        }
      })
      void loadSupabaseUsage(
        [...backlog, ...sprint],
        selectedSprint,
        requestId,
        sprintSelection,
        backlog,
        sprint
      )
    } catch (reason) {
      if (requestId === issueRequestRef.current) {
        const problem = sprintProblem(reason)
        const readAt = readSprintBoardCache().views[sprintSelection]?.savedAt
        if (awaited.current || !readAt) setError({ ...problem, from: 'issues' })
        else {
          const now = dateInIsrael(new Date().toISOString())!
          const since = momentLabel(readAt, now).replace(`${dayLabel(now)}, `, '')
          setNotRefreshed(current => ({ ...current, issues: { ...problem, text: `Not refreshed since ${since}. ${problem.text}` } }))
        }
      }
    } finally {
      if (requestId === issueRequestRef.current) {
        awaited.current = false
        setLoadingIssues(false)
      }
    }
  }

  useEffect(() => {
    if (!sprintSelection) return
    setError(null)
    setNotRefreshed(current => ({ ...current, issues: undefined }))
    setSuccess(null)
    setUndoAction(null)
  }, [sprintSelection])

  useEffect(() => {
    if (!sprintSelection || !selectedCatalogItem) return
    const cachedView = readSprintBoardCache().views[sprintSelection]
    if (cachedView) {
      setBacklogIssues(cachedView.backlogIssues)
      setSprintIssues(cachedView.sprintIssues)
      setSupabaseUsage(cachedView.supabaseUsage)
      setIssuesOf(sprintSelection)
    } else {
      setBacklogIssues([])
      setSprintIssues([])
      setSupabaseUsage(null)
    }
    void refreshIssues({ quiet: Boolean(cachedView) })
  }, [sprintSelection, selectedCatalogItem, supabaseConnected])

  useEffect(() => {
    if (!selectedCatalogItem) return
    const intervalId = window.setInterval(() => {
      void refreshIssues({ quiet: true })
    }, 60 * 1000)
    return () => window.clearInterval(intervalId)
  }, [selectedCatalogItem, supabaseConnected])

  useEffect(() => {
    if (shown) void refreshIssues({ quiet: true })
  }, [shown])

  const issuesByColumn = useMemo<Record<SprintColumn, JiraSprintIssue[]>>(
    () => ({
      backlog: backlogIssues,
      todo: sprintIssues.filter(issue => issue.statusCategoryKey === 'todo'),
      indeterminate: sprintIssues.filter(issue => issue.statusCategoryKey === 'indeterminate'),
      done: sprintIssues.filter(issue => issue.statusCategoryKey === 'done')
    }),
    [backlogIssues, sprintIssues]
  )
  const reporterOptions = useMemo(() => {
    const reporters = new Map<number, { employeeName: string; seconds: number }>()
    const visibleIssueKeys = new Set([...backlogIssues, ...sprintIssues].map(issue => issue.key))
    for (const [issueKey, usage] of Object.entries(supabaseUsage ?? {})) {
      if (!visibleIssueKeys.has(issueKey)) continue
      for (const employee of usage.employees) {
        const existing = reporters.get(employee.employeeId)
        reporters.set(employee.employeeId, {
          employeeName: employee.employeeName,
          seconds: (existing?.seconds ?? 0) + employee.seconds
        })
      }
    }
    return distinctPeople(Array.from(reporters, ([employeeId, reporter]) => ({ id: String(employeeId), name: reporter.employeeName })))
      .map(person => ({
        value: person.id,
        label: person.name,
        note: clock((reporters.get(Number(person.id))?.seconds ?? 0) / 60)
      }))
      .sort((left, right) => left.label.localeCompare(right.label))
  }, [backlogIssues, sprintIssues, supabaseUsage])
  const filteredIssuesByColumn = useMemo<Record<SprintColumn, JiraSprintIssue[]>>(() => {
    if (!reporterFilter) return issuesByColumn
    const employeeId = Number(reporterFilter)
    const matchesReporter = (issue: JiraSprintIssue) =>
      supabaseUsage?.[issue.key]?.employees.some(employee => employee.employeeId === employeeId) ??
      false
    return {
      backlog: issuesByColumn.backlog.filter(matchesReporter),
      todo: issuesByColumn.todo.filter(matchesReporter),
      indeterminate: issuesByColumn.indeterminate.filter(matchesReporter),
      done: issuesByColumn.done.filter(matchesReporter)
    }
  }, [issuesByColumn, reporterFilter, supabaseUsage])

  useEffect(() => {
    if (!sprintSelection) {
      setReporterFilter(null)
      return
    }
    setReporterFilter(localStorage.getItem(`hrs-sprint-reporter:${sprintSelection}`))
  }, [sprintSelection])

  useEffect(() => {
    if (!reporterFilter || !reporterOptions.length) return
    if (reporterOptions.some(option => option.value === reporterFilter)) return
    setReporterFilter(null)
  }, [reporterFilter, reporterOptions])

  function changeReporterFilter(value: string | null) {
    setReporterFilter(value)
    if (!sprintSelection) return
    if (value) localStorage.setItem(`hrs-sprint-reporter:${sprintSelection}`, value)
    else localStorage.removeItem(`hrs-sprint-reporter:${sprintSelection}`)
  }
  // The hours of the sprint, and apart from them the whole tasks against their budgets. A task without a
  // budget is left out of both sides, and one unknown total makes the sum unknown instead of too low.
  const sprintHourTotals = useMemo(() => {
    let sprintSeconds = 0
    let budgetMinutes = 0
    let usedMinutes: number | null | undefined = 0
    for (const issue of sprintIssues) {
      const usage = supabaseUsage?.[issue.key]
      if (!usage) continue
      sprintSeconds += usage.usedSeconds
      const budget = taskBudget(issue, usage).minutes
      if (!budget) continue
      budgetMinutes += budget
      if (usage.totalMinutes === null) usedMinutes = null
      else if (usage.totalMinutes === undefined) usedMinutes = usedMinutes === null ? null : undefined
      else if (typeof usedMinutes === 'number') usedMinutes += usage.totalMinutes
    }
    return {
      sprint: clock(sprintSeconds / 60),
      budget: budgetMinutes ? usedOf(usedMinutes, budgetMinutes) : '',
      tone: usedMinutes === null ? ' tu-muted' : (usedMinutes ?? 0) > budgetMinutes ? ' tu-bad' : ''
    }
  }, [sprintIssues, supabaseUsage])
  const visibleColumns: SprintColumn[] = isPastSprint
    ? ['todo', 'indeterminate', 'done']
    : ['backlog', 'todo', 'indeterminate', 'done']
  const displayedColumns = compact ? [compactColumn] : visibleColumns

  useEffect(() => {
    if (!compact) return
    if (isPastSprint && compactColumn === 'backlog') setCompactColumn('done')
  }, [compact, isPastSprint, compactColumn])

  async function transitionToColumn(issueKey: string, column: Exclude<SprintColumn, 'backlog'>) {
    const transitions = await window.hrs.getJiraTransitions(issueKey)
    const transition = transitions.find(
      item => categoryForStatusName(item.toStatusName) === column
    )
    if (!transition) throw new Error(`No Jira transition is available for ${COLUMN_LABELS[column]}.`)
    await window.hrs.transitionJiraSprintIssue({ issueKey, transitionId: transition.id })
  }

  function optimisticallyMove(issue: JiraSprintIssue, target: SprintColumn) {
    setBacklogIssues(previous => previous.filter(item => item.key !== issue.key))
    setSprintIssues(previous => {
      const withoutIssue = previous.filter(item => item.key !== issue.key)
      if (target === 'backlog') return withoutIssue
      return [
        ...withoutIssue,
        { ...issue, statusCategoryKey: target, statusName: statusNameForColumn(target) }
      ]
    })
    if (target === 'backlog') setBacklogIssues(previous => [...previous, issue])
  }

  async function moveIssue(issueKey: string, source: SprintColumn, target: SprintColumn) {
    if (
      source === target ||
      mutationLoading ||
      !canEdit ||
      !selectedSprint ||
      selectedSprint.state !== 'active'
    ) return
    const issue = [...backlogIssues, ...sprintIssues].find(item => item.key === issueKey)
    if (!issue) return
    const previousBacklog = backlogIssues
    const previousSprint = sprintIssues
    setMutationLoading(true)
    setError(null)
    setSuccess(null)
    setUndoAction(null)
    optimisticallyMove(issue, target)
    try {
      if (target === 'backlog') {
        await window.hrs.moveJiraIssuesToBacklog([issue.key])
      } else {
        if (source === 'backlog') {
          await window.hrs.moveJiraIssuesToSprint({
            sprintId: selectedSprint.id,
            issueKeys: [issue.key]
          })
        }
        if (issue.statusCategoryKey !== target) await transitionToColumn(issue.key, target)
      }
      setSuccess(`${issue.key} moved from ${COLUMN_LABELS[source]} to ${COLUMN_LABELS[target]}`)
      setUndoAction({
        label: `Undo the move of ${issue.key}`,
        run: async () => {
          if (source === 'backlog') {
            if (target !== 'backlog' && issue.statusCategoryKey !== target) {
              await transitionToColumn(issue.key, issue.statusCategoryKey)
            }
            await window.hrs.moveJiraIssuesToBacklog([issue.key])
          } else {
            await window.hrs.moveJiraIssuesToSprint({
              sprintId: selectedSprint.id,
              issueKeys: [issue.key]
            })
            if (target !== 'backlog' && issue.statusCategoryKey !== target) {
              await transitionToColumn(issue.key, issue.statusCategoryKey)
            }
          }
        }
      })
      await refreshIssues({ quiet: true })
    } catch (reason) {
      setBacklogIssues(previousBacklog)
      setSprintIssues(previousSprint)
      setError(pressProblem(`${issue.key} was not moved.`, reason))
    } finally {
      setMutationLoading(false)
      setDragState(null)
      setDragOverColumn(null)
    }
  }

  async function rankIssue(issueKey: string, targetIssueKey: string, column: SprintColumn) {
    if (
      issueKey === targetIssueKey ||
      mutationLoading ||
      !canEdit ||
      !selectedSprint ||
      selectedSprint.state !== 'active'
    ) return
    const items = issuesByColumn[column]
    const originalIndex = items.findIndex(issue => issue.key === issueKey)
    const targetIndex = items.findIndex(issue => issue.key === targetIssueKey)
    if (originalIndex < 0 || targetIndex < 0) return
    const originalPrevious = items[originalIndex - 1]?.key ?? null
    const originalNext = items[originalIndex + 1]?.key ?? null
    const reordered = [...items]
    const [moved] = reordered.splice(originalIndex, 1)
    const adjustedTarget = reordered.findIndex(issue => issue.key === targetIssueKey)
    reordered.splice(Math.max(0, adjustedTarget), 0, moved)
    if (column === 'backlog') {
      setBacklogIssues(reordered)
    } else {
      const keys = new Set(reordered.map(issue => issue.key))
      setSprintIssues([...sprintIssues.filter(issue => !keys.has(issue.key)), ...reordered])
    }
    setMutationLoading(true)
    setError(null)
    try {
      await window.hrs.rankJiraIssues({ issueKeys: [issueKey], rankBeforeIssue: targetIssueKey })
      setSuccess(`${issueKey} has a new place in ${COLUMN_LABELS[column]}`)
      setUndoAction({
        label: `Undo the new place of ${issueKey}`,
        run: async () => {
          await window.hrs.rankJiraIssues({
            issueKeys: [issueKey],
            ...(originalNext
              ? { rankBeforeIssue: originalNext }
              : originalPrevious
                ? { rankAfterIssue: originalPrevious }
                : { rankBeforeIssue: targetIssueKey })
          })
        }
      })
      await refreshIssues({ quiet: true })
    } catch (reason) {
      await refreshIssues({ quiet: true })
      setError(pressProblem(`${issueKey} was not moved.`, reason))
    } finally {
      setMutationLoading(false)
      setDragState(null)
      setDragOverColumn(null)
    }
  }

  async function undoLastAction() {
    if (!undoAction || mutationLoading) return
    setMutationLoading(true)
    setError(null)
    try {
      await undoAction.run()
      setSuccess('Undone')
      setUndoAction(null)
      await refreshIssues({ quiet: true })
    } catch (reason) {
      setError(pressProblem('Not undone.', reason))
    } finally {
      setMutationLoading(false)
    }
  }

  function handleColumnDrop(event: ReactDragEvent, target: SprintColumn) {
    event.preventDefault()
    if (!dragState || isReadOnly) return
    void moveIssue(dragState.issueKey, dragState.source, target)
  }

  async function startEmployeeWork(issue: JiraSprintIssue) {
    if (isPastSprint || issue.statusCategoryKey !== 'todo') return
    setStartLoadingKey(issue.key)
    setError(null)
    try {
      await window.hrs.startJiraSprintIssue(issue.key)
      setSprintIssues(previous =>
        previous.map(item =>
          item.key === issue.key
            ? { ...item, statusName: 'In Progress', statusCategoryKey: 'indeterminate' }
            : item
        )
      )
      setSuccess(`${issue.key} is in progress now`)
      await refreshIssues({ quiet: true })
    } catch (reason) {
      setError(pressProblem('Not started.', reason, issue))
    } finally {
      setStartLoadingKey(null)
    }
  }

  /** `again`: everybody has confirmed, and only the step in Jira is missing. */
  async function toggleEmployeeCompletion(issue: JiraSprintIssue, usage: SupabaseSprintTaskUsage, again = false) {
    if (!selectedSprint || !sprintSelection || isPastSprint || issue.statusCategoryKey === 'done') {
      return
    }
    const reporter = usage.employees.find(employee => employee.employeeId === currentEmployeeId)
    if (!reporter) return
    const nextCompleted = again || !reporter.completedAt
    setCompletionLoadingKey(issue.key)
    setError(null)
    let failed = 'Not saved.'
    let service = 'The team data'
    try {
      if (!again) await window.hrs.setSupabaseSprintTaskCompletion(usage.taskId, nextCompleted)
      const updatedUsage = await loadSupabaseUsage(
        [...backlogIssues, ...sprintIssues],
        selectedSprint,
        issueRequestRef.current,
        sprintSelection,
        backlogIssues,
        sprintIssues
      )
      const nextTaskUsage = updatedUsage?.[issue.key]
      if (nextCompleted && !nextTaskUsage) {
        setError({ text: 'Your confirmation is saved, but it is not known who else has confirmed. Press the button again.', from: 'press', issueKey: issue.key, status: issue.statusCategoryKey })
        return
      }
      const consensusReached = Boolean(
        nextCompleted &&
          nextTaskUsage &&
          nextTaskUsage.completionRequiredCount > 0 &&
          nextTaskUsage.completionCount >= nextTaskUsage.completionRequiredCount
      )
      // Without that last step the row itself says what was saved: Done confirmed, or Mark done again.
      if (consensusReached) {
        failed = 'Everybody has confirmed, but the work item did not move to Done.'
        service = 'Jira'
        await window.hrs.completeJiraSprintIssueByConsensus({
          issueKey: issue.key,
          taskId: usage.taskId
        })
        setSuccess(`${issue.key} is done: everybody who reported hours confirmed it`)
        await refreshIssues({ quiet: true })
      }
    } catch (reason) {
      setError(pressProblem(failed, reason, issue, service))
    } finally {
      setCompletionLoadingKey(null)
    }
  }

  async function toggleIssueDetails(issueKey: string) {
    // The answer to a press goes with its row.
    if (error?.issueKey) setError(null)
    if (expandedIssueKey === issueKey) {
      openDetails.current = null
      setExpandedIssueKey(null)
      return
    }
    openDetails.current = issueKey
    setExpandedIssueKey(issueKey)
    await loadDetails(issueKey)
  }

  async function loadDetails(issueKey: string) {
    const requestId = ++detailsRequest.current
    setDetailsLoadingKey(issueKey)
    setDetailsErrorByIssue(previous => {
      const next = { ...previous }
      delete next[issueKey]
      return next
    })
    try {
      const details = await window.hrs.getJiraSprintIssueDetails(issueKey)
      if (requestId !== detailsRequest.current) return
      setDetailsByIssue(previous => ({ ...previous, [issueKey]: details }))
      setDetailsUpdated(previous => ({ ...previous, [issueKey]: new Date().toISOString() }))
    } catch (reason) {
      if (requestId !== detailsRequest.current) return
      setDetailsErrorByIssue(previous => ({
        ...previous,
        [issueKey]: sprintProblem(reason).text
      }))
    } finally {
      if (requestId === detailsRequest.current) setDetailsLoadingKey(null)
    }
  }

  /** An answer to a press: what did not happen, then why. */
  function pressProblem(what: string, reason: unknown, issue?: JiraSprintIssue, service?: string): SprintError {
    const problem = sprintProblem(reason, service)
    return { ...problem, text: `${what} ${problem.text}`, from: 'press', issueKey: issue?.key, status: issue?.statusCategoryKey }
  }

  // A press can move its issue to another column. The keyboard then goes on from the line that says so.
  const pressedKey = startLoadingKey ?? completionLoadingKey
  useEffect(() => {
    if (!pressedKey) keepFocus(said.current)
  }, [pressedKey])

  function chooseColumn(column: SprintColumn) {
    setCompactColumn(column)
    if (column === compactColumn) return
    // What was done is told once, where it was done. So is what did not work.
    setSuccess(null)
    setError(current => (current?.issueKey ? null : current))
  }

  function moveOnTrack(event: ReactKeyboardEvent<HTMLDivElement>) {
    const at = visibleColumns.indexOf(compactColumn)
    const last = visibleColumns.length - 1
    const next = { ArrowRight: at === last ? 0 : at + 1, ArrowDown: at === last ? 0 : at + 1, ArrowLeft: at ? at - 1 : last, ArrowUp: at ? at - 1 : last, Home: 0, End: last }[event.key]
    if (next === undefined) return
    event.preventDefault()
    chooseColumn(visibleColumns[next])
    event.currentTarget.querySelectorAll('button')[next]?.focus()
  }

  const today = dateInIsrael(new Date().toISOString())!
  const settings = (service: 'jira' | 'team') => onSettings ? <button type="button" className="tu-link" onClick={() => onSettings(service)}>Open Settings</button> : null
  const closeButton = compact ? null : (
    <button type="button" className="tu-icon sprint-close-button" aria-label="Close Sprint Board" title="Close Sprint Board" onClick={onClose}>
      <IconX size={18} />
    </button>
  )
  const root = `tu sprint-board-root${compact ? ' is-compact' : ''}`

  if (!jiraStatus?.configured) {
    return (
      <div className={root}>
        {closeButton}
        {jiraKnown ? <div className="tu-note">Sprint needs Jira. {settings('jira')}</div> : (
          // Nobody is sent to Settings before it is known that Jira is not connected.
          <div className="tu-note" role="status">
            Jira has not answered yet.{' '}
            {onAskJira ? (
              <button type="button" className="tu-link" aria-disabled={askingJira} onClick={() => {
                if (askingJira) return
                setAskingJira(true)
                void onAskJira().finally(() => setAskingJira(false))
              }}>
                {askingJira ? 'Trying…' : 'Try again'}
              </button>
            ) : null}
          </div>
        )}
      </div>
    )
  }

  const hasIssues = issuesOf === sprintSelection && Boolean(selectedSprint)
  const openIsShown = displayedColumns.some(column => filteredIssuesByColumn[column].some(issue => issue.key === expandedIssueKey))
  const inRow = error?.issueKey && error.issueKey === expandedIssueKey && openIsShown ? error : null
  const person = reporterOptions.find(option => option.value === reporterFilter)
  /** A note about the same is on the screen already when somebody asked for the refresh. */
  const old = error && error.from !== 'press' ? undefined : notRefreshed.issues ?? notRefreshed.sprints

  function renderIssue(issue: JiraSprintIssue, column: SprintColumn) {
    const usage = supabaseUsage?.[issue.key]
    const isOpen = expandedIssueKey === issue.key
    const linked = linkedKeys.has(issue.key.toUpperCase())
    return (
      <SprintIssue
        key={issue.key}
        issue={issue}
        usage={usage}
        noHours={!supabaseUsage ? '' : linked ? 'The hours of its shared task are not available to you' : 'Not linked to a shared task, so its hours are not known here'}
        currentEmployeeId={currentEmployeeId}
        isPastSprint={isPastSprint}
        today={today}
        open={isOpen}
        onToggle={() => void toggleIssueDetails(issue.key)}
        starting={startLoadingKey === issue.key}
        onStart={() => void startEmployeeWork(issue)}
        confirming={completionLoadingKey === issue.key}
        onConfirm={(task, again) => toggleEmployeeCompletion(issue, task, again)}
        problem={isOpen ? inRow : null}
        onSettings={onSettings}
        details={{
          details: detailsByIssue[issue.key],
          loading: detailsLoadingKey === issue.key,
          problem: detailsErrorByIssue[issue.key],
          readAt: detailsUpdated[issue.key],
          retry: () => void loadDetails(issue.key)
        }}
        row={{
          'data-issue-key': issue.key,
          'data-column': column,
          className: dragState?.issueKey === issue.key ? 'is-dragging' : isReadOnly ? '' : 'is-movable',
          draggable: !mutationLoading && !isReadOnly,
          onDragStart: event => {
            if (isReadOnly) return
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData('text/plain', issue.key)
            setDragState({ issueKey: issue.key, source: column })
          },
          onDragEnd: () => {
            setDragState(null)
            setDragOverColumn(null)
          },
          onDragOver: event => {
            if (isReadOnly) return
            event.preventDefault()
            event.stopPropagation()
          },
          onDrop: event => {
            event.preventDefault()
            event.stopPropagation()
            if (!dragState || isReadOnly) return
            if (dragState.source === column) void rankIssue(dragState.issueKey, issue.key, column)
            else void moveIssue(dragState.issueKey, dragState.source, column)
          }
        }}
      />
    )
  }

  /** What stands in a column without issues: why, and the way out when there is one. */
  function renderEmpty(column: SprintColumn): ReactNode {
    if (!hasIssues) return null
    if (person && issuesByColumn[column].length) {
      return (
        <p className="sprint-empty tu-muted">
          No work item here has hours of <bdi>{person.label}</bdi>.{' '}
          <button type="button" className="tu-link" onClick={() => changeReporterFilter(null)}>Show everybody</button>
        </p>
      )
    }
    const text = !isReadOnly
      ? 'Drop work items here'
      : !sprintIssues.length && !backlogIssues.length
        ? 'This sprint has no work items yet.'
        : isPastSprint && column === 'done' ? 'Nothing was done.' : EMPTY_COLUMNS[column]
    return <p className="sprint-empty tu-muted">{text}</p>
  }

  function renderHours() {
    if (!supabaseConnected) return <p className="tu-muted">Hours need the team data. {settings('team')}</p>
    if (!currentEmployeeId) return <p className="tu-muted">Hours need your employee number. Ask an administrator.</p>
    const waiting = loadingIssues || loadingSupabaseUsage || (!hasIssues && !error)
    return (
      <>
        {supabaseUsage || !supabaseUsageError ? (
          <div className="tu-row" title="Work items without a shared task are not counted">
            <span>Hours this sprint{person ? ', everybody' : ''}</span>
            <span className={`tu-num tu-end${supabaseUsage ? '' : ' tu-muted'}`}>
              {supabaseUsage ? <Tick>{sprintHourTotals.sprint}</Tick> : waiting ? '…' : 'Unavailable'}
            </span>
          </div>
        ) : null}
        {supabaseUsage && sprintHourTotals.budget ? (
          <div className="tu-row" title="Everything reported on these tasks, by everybody and in all months. A task without a budget counts with its Jira estimate.">
            <span>Budget used, all months</span>
            <span className={`tu-num tu-end${sprintHourTotals.tone}`}>{sprintHourTotals.budget}</span>
          </div>
        ) : null}
        {supabaseUsageError ? (
          <p>
            <span className="tu-bad">{supabaseUsage ? 'The hours could not be read again. ' : 'The hours did not load. '}{supabaseUsageError.text}</span>{' '}
            {supabaseUsageError.settings && onSettings
              ? settings(supabaseUsageError.settings)
              : <button type="button" className="tu-link" onClick={() => void refreshIssues({ quiet: true })}>Try again</button>}
          </p>
        ) : null}
      </>
    )
  }

  const goal = selectedSprint?.goal?.trim()
  const dates = selectedSprint
    ? [
        sprintSpan(dateInIsrael(selectedSprint.startDate), dateInIsrael(selectedSprint.endDate), today),
        sprintLeft(selectedSprint, today)
      ].filter(Boolean).join(' · ')
    : ''

  return (
    <div className={root}>
      {closeButton}
      <Slide when={[expandedIssueKey, compactColumn, Boolean(expandedIssueKey && detailsByIssue[expandedIssueKey]), hasIssues, error?.text, old?.text, success].join()}>
        {catalog.length ? (
          <section className="tu-card sprint-head">
            <div className="sprint-fields">
              <Select
                {...pickField()}
                label="Sprint"
                placeholder="Choose a sprint"
                nothingFoundMessage="No sprint with this name"
                comboboxProps={{ ...nameRows.comboboxProps, width: LIST_WIDTH }}
                data={(['active', 'closed'] as const)
                  .map(state => ({
                    group: state === 'active' ? 'Active' : 'Past',
                    items: catalog.filter(item => item.sprint.state === state).map(item => ({
                      value: sprintSelectionValue(item),
                      label: item.sprint.name,
                      note: sprintSpan(dateInIsrael(item.sprint.startDate), dateInIsrael(item.sprint.endDate), today)
                    }))
                  }))
                  .filter(group => group.items.length)}
                value={sprintSelection}
                onChange={setSprintSelection}
                disabled={!catalog.length}
              />
              <Select
                {...pickField()}
                label="Hours reported by"
                nothingFoundMessage="Nobody with this name"
                comboboxProps={{ ...nameRows.comboboxProps, width: LIST_WIDTH, position: 'bottom-end' }}
                data={[{ value: EVERYBODY, label: 'Everybody' }, ...reporterOptions]}
                value={reporterFilter ?? EVERYBODY}
                onChange={value => changeReporterFilter(value === EVERYBODY ? null : value)}
                disabled={!reporterOptions.length}
              />
            </div>
            {selectedSprint ? (
              <>
                <div className="sprint-about">
                  {goal ? <p className="sprint-goal" title={goal}>{goal}</p> : null}
                  <div className="tu-row">
                    <span className="tu-muted">{dates}</span>
                    <button type="button" className="tu-link tu-end" onClick={() => {
                      void refreshIssues()
                      if (notRefreshed.sprints) setCatalogRefreshTick(value => value + 1)
                    }}>
                      {loadingIssues && hasIssues ? 'Refreshing…' : 'Refresh'}
                    </button>
                  </div>
                  {old ? <p className="tu-small tu-muted" role="status">{old.text}{old.settings ? <> {settings(old.settings)}</> : null}</p> : null}
                </div>
                <div className="sprint-hours">{renderHours()}</div>
              </>
            ) : null}
          </section>
        ) : loadingCatalog ? (
          <p className="sprint-empty tu-muted">Loading the sprints from Jira…</p>
        ) : null}

        {error && !inRow ? (
          <div className={`tu-note${error.isEmpty ? '' : ' is-bad'}`} role="alert">
            {error.from === 'press' || error.isEmpty ? '' : `The ${error.from === 'issues' ? 'work items' : 'sprints'} ${(error.from === 'issues' ? hasIssues : catalog.length) ? 'could not be read again' : 'did not load'}. `}
            {error.text}{' '}
            {error.settings && onSettings ? settings(error.settings) : error.from !== 'press' ? (
              <button type="button" className="tu-link" onClick={() => (error.from === 'catalog' ? setCatalogRefreshTick(value => value + 1) : void refreshIssues())}>
                Try again
              </button>
            ) : null}
          </div>
        ) : null}

        {selectedSprint && compact && (hasIssues || !error) ? (
          <div className="tu-seg sprint-track" role="radiogroup" aria-label="Status" onKeyDown={moveOnTrack}>
            {visibleColumns.map(column => (
              <button
                key={column}
                type="button"
                role="radio"
                aria-checked={column === compactColumn}
                tabIndex={column === compactColumn ? 0 : -1}
                onClick={() => chooseColumn(column)}
              >
                {COLUMN_LABELS[column]}{hasIssues ? ` ${filteredIssuesByColumn[column].length}` : ''}
              </button>
            ))}
          </div>
        ) : null}

        {success ? (
          <p className="sprint-said" role="status" tabIndex={-1} ref={said}>
            <span className="tu-row tu-ok"><DoneMark />{success}</span>
            {undoAction ? (
              <button type="button" className="tu-link" aria-label={undoAction.label} title={undoAction.label} onClick={() => void undoLastAction()}>
                {mutationLoading ? 'Undoing…' : 'Undo'}
              </button>
            ) : null}
          </p>
        ) : null}

        {selectedSprint && !hasIssues && !error ? (
          <p className="sprint-empty tu-muted">Loading the work items from Jira…</p>
        ) : catalog.length && !selectedSprint ? (
          <p className="sprint-empty tu-muted">Choose a sprint to see its work items.</p>
        ) : null}

        {selectedSprint && hasIssues ? (
          <div className={`sprint-columns${isPastSprint ? ' is-past' : ''}`} aria-busy={loadingIssues || mutationLoading}>
            {displayedColumns.map(column => {
              const issues = filteredIssuesByColumn[column]
              const isCard = !compact || issues.length > 0
              return (
                <section
                  key={column}
                  data-sprint-column={column}
                  aria-label={COLUMN_LABELS[column]}
                  className={`${isCard ? 'tu-card ' : ''}sprint-column${dragOverColumn === column ? ' is-drag-over' : ''}`}
                  onDragEnter={event => {
                    if (isReadOnly) return
                    event.preventDefault()
                    setDragOverColumn(column)
                  }}
                  onDragOver={event => {
                    if (isReadOnly) return
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'move'
                  }}
                  onDragLeave={event => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      setDragOverColumn(current => (current === column ? null : current))
                    }
                  }}
                  onDrop={event => handleColumnDrop(event, column)}
                >
                  {compact ? null : <h3 className="tu-title">{COLUMN_LABELS[column]} {issues.length}</h3>}
                  {issues.length ? <ul>{issues.map(issue => renderIssue(issue, column))}</ul> : renderEmpty(column)}
                </section>
              )
            })}
          </div>
        ) : null}
      </Slide>
    </div>
  )
}
