export {}

type LogWorkPayload = {
  date: string
  workLogs: Array<{
    id: number
    from: string
    to: string
    hours_HHMM: string
    hours: number
    comment: string
    notSaved: boolean
    reporting_from: string
    taskId: number
  }>
}

type MonthlyReport = {
  totalHoursNeeded: number
  totalHours: number
  closed_date: string
  totalDays: number
  days: Array<{
    date: string
    minWorkLog: number
    isHoliday: boolean
    reports: Array<{
      taskId: number
      taskName: string
      projectInstance: string
      hours_HHMM: string
      comment: string
      reporting_from: string
      from?: string
      to?: string
    }>
  }>
  weekend: string
}

type EmployeeAdminItem = {
  id: string
  priorityId: string
  fullName: string
  role: string
  internalId: string
  username: string
  email: string
  phone: string
  pnl: string
  nextPnl: string
  userRoles: string
  reportsTo: string
  positionType: string
  maximumHours: string
  isSubContractor: boolean
  isActive: boolean
  href: string
}

type EmployeeAccessResult = {
  hasAccess: boolean
  hasEmployees: boolean
  currentEmployeeName: string | null
  currentEmployee: EmployeeAdminItem | null
  employees: EmployeeAdminItem[]
  allEmployeesCount: number
  source: 'directReports' | 'accessibleRows' | 'none'
}

type HrsIdentity = {
  employeeId: string | null
  employeeName: string | null
  email: string | null
  username: string | null
  source: 'employee_admin' | 'api_payload' | 'html' | 'credentials' | 'none'
}

type EmployeeHoursEntry = {
  date: string
  employee: string
  customer: string
  task: string
  milestone: string
  hoursHHMM: string
  minutes: number
  rawValue: string
  taskId: string | null
}

type EmployeeHoursDay = {
  date: string
  totalMinutes: number
  entries: EmployeeHoursEntry[]
}

type EmployeeHoursReport = {
  fetchedAt?: string
  employeeId: string
  employeeName: string
  fromDate: string
  toDate: string
  customerId: string
  customerOptions: Array<{ value: string; label: string }>
  dateColumns: string[]
  days: EmployeeHoursDay[]
  entries: EmployeeHoursEntry[]
  totalMinutes: number
  sourceUrl: string
}

type JiraStatus = {
  configured: boolean
  email: string | null
  baseUrl: string
  projectKey: string
  projectKeys?: string[]
  projectName?: string
  hasCredentials: boolean
  /** Why Jira did not answer who is signed in. That disconnects nobody: only a refused token does. */
  problem?: string | null
}

type JiraEpic = {
  key: string
  summary: string
}

export type JiraAgileBoard = {
  id: number
  name: string
  type: string
  projectKey: string | null
}

export type JiraSprint = {
  id: number
  name: string
  state: 'active' | 'future' | 'closed'
  goal: string | null
  startDate: string | null
  endDate: string | null
  originBoardId: number | null
}

export type JiraSprintIssue = {
  key: string
  summary: string
  statusName: string
  statusCategoryKey: 'todo' | 'indeterminate' | 'done'
  assigneeName: string | null
  timespent: number
  estimateSeconds: number
}

export type JiraSprintIssueDetails = {
  issueKey: string
  description: string
  attachments: Array<{
    id: string
    name: string
    mimeType: string | null
    previewDataUrl?: string | null
  }>
  comments: IntegrationRecentMessage[]
}

export type SupabaseSprintTaskUsage = {
  issueKey: string
  taskId: string
  taskName: string
  usedSeconds: number
  budgetSeconds: number | null
  employees: Array<{
    employeeId: number
    employeeName: string
    seconds: number
    completedAt: string | null
  }>
  completionAvailable: boolean
  completionRequiredCount: number
  completionCount: number
}

type JiraWorkItem = {
  subtasks?: JiraSubtaskItem[]
  key: string
  summary: string
  timespent: number
  estimateSeconds: number
  statusName?: string | null
  worklogTotal?: number
  lastWorklog?: JiraWorklogEntry | null
  worklogs?: JiraWorklogEntry[]
}

type JiraWorklogAuthor = {
  name: string | null
  accountId: string | null
}

type JiraSubtaskItem = JiraWorkItem & {
  assigneeName: string | null
  worklogs: JiraWorklogEntry[]
}

type JiraWorkItemDetail = JiraWorkItem & {
  assigneeName: string | null
  worklogs: JiraWorklogEntry[]
  subtasks: JiraSubtaskItem[]
}

type JiraWorklogEntry = {
  id: string
  started: string | null
  seconds: number
  comment: unknown | null
  authorName?: string | null
  authorId?: string | null
}

type JiraCreatedIssue = {
  id?: string
  key: string
  summary: string
  parentIssueKey: string
  estimateSeconds: number
  /** Why the hours are not in the issue. The issue is there all the same. */
  estimateProblem?: string | null
}

type JiraDirectoryUser = {
  accountId: string
  displayName: string
  emailAddress: string | null
  avatarUrl: string | null
}

type JiraTransition = {
  id: string
  name: string
  toStatusName: string
}

type SupabaseProfile = {
  id: string
  email: string
  employee_id: number | null
  display_name: string | null
  role: 'manager' | 'employee'
}

type SupabaseStatus = {
  configured: boolean
  url: string
  hasPublishableKey: boolean
  email: string | null
  profile: SupabaseProfile | null
  /** Supabase is connected, but to the account of somebody else than the person signed in to HRS. */
  otherAccount?: boolean
  /** The team server gave no answer. Everything else here is what it said last; the role is never known from that. */
  away?: { /** An attempt to use the stored sign-in is still running. */ trying: boolean; tasks: ProjectMission[]; /** Deleted ones, for the reports that belong to them. */ past?: ProjectMission[] }
}

type IsraeliHoliday = {
  date: string
  name: string
  nameEnglish: string
  category: string
  yomTov: boolean
}

type SupabaseWorkReportRow = {
  id: string
  employee_id: number
  employee_name: string
  customer: string
  project: string | null
  task_id: number | null
  task_name: string
  report_date: string
  seconds: number
  comment: string | null
  reporting_from: string | null
  from_time: string | null
  to_time: string | null
  shared_fictive_task_id: string | null
  source: string
  synced_at?: string
}

type SupabaseProjectUsage = {
  customer: string
  project: string
  startDate: string
  endDate: string
  usedSeconds: number
  contributorCount: number
  employees: Array<{
    employeeId: number
    employeeName: string
    seconds: number
  }>
}

type SharedFictiveTaskUsage = {
  taskId: string
  usedSeconds: number
  contributorCount: number
  lastReportedAt: string | null
  employees: Array<{
    employeeId: number
    employeeName: string
    seconds: number
  }>
}

type MeetingItem = {
  subject: string
  startTime: string
  endTime: string
  participants: string
  attendanceCount: number | null
  attendanceEmails: string[]
  attendeeEmails: string[]
}

type MeetingsResult = {
  month: string
  count: number
  /** When they were read, if that was earlier than now. */
  readAt?: string
  meetings: MeetingItem[]
}
type AgendaItem = {
  id?: string
  kind?: string
  title?: string
  summary?: string
  priority?: string
  reason?: string
  owner?: string
  ownerEmail?: string
  threadKey?: string
  link?: string
  sourceIds?: string[]
  Type?: string
  Title?: string
  Owner?: string
  'Owner Email'?: string
  'Start Date'?: string
  'End Date'?: string
  Priority?: string
  Status?: string
  Preview?: string
  Link?: string
  'Mission Reason'?: string
  category?: string
  categoryLabel?: string
  actionTitle?: string
  brief?: string
  suggestedAction?: string
  whenLabel?: string
  sourceTitle?: string
  project?: string
  customer?: string
  sourceSender?: string
  sourceSenderEmail?: string
  relevanceScore?: number
  sourceRole?: string
  sourceType?: string
  directAskEvidence?: string
  latestMessageFromIdentity?: boolean
  ccOnly?: boolean
  latestAt?: string
  threadTimeline?: Array<{
    time?: string
    from?: string
    direction?: string
    preview?: string
  }>
  aiSource?: string
}
type AgendaResult = {
  mailWindow: string
  meetingWindow: string
  unansweredEmails: number
  meetingsThisWeek: number
  outputDir: string
  brief?: string
  focus?: string[]
  aiProvider?: string
  sections?: {
    tasks: AgendaItem[]
    emailSummaries: AgendaItem[]
    needReply: AgendaItem[]
    followUps: AgendaItem[]
    projectSignals: AgendaItem[]
    meetingPrep: AgendaItem[]
  }
  missions: AgendaItem[]
}

type MeetingsCacheEntry = {
  updatedAt: string
  meetings: MeetingItem[]
}

type JiraMappings = Record<string, string>

export type ReportingSource = 'hrs' | 'jira'
export type ProjectSyncMode = 'manual' | 'automatic'
export type MissionStatus = 'todo' | 'in_progress' | 'blocked' | 'done' | 'archived'

type CustomerProjectMapping = {
  id: string
  hrsCustomerName: string
  jiraProjectKeys: string[]
  jiraEpicKeys: string[]
  defaultJiraIssueKey?: string
  active: boolean
  notes?: string
  updatedAt: string
}

/** The hours that somebody has set for a whole project. Who set them: a name only for a manager. */
export type SharedProjectHours = {
  customerName: string
  projectName: string
  hours: number
  mine: boolean
  setBy: string | null
}

export type ProjectMission = {
  id: string
  customerName: string
  projectName?: string | null
  name: string
  jiraIssueKey: string
  hrsTaskIds: string[]
  originalHrsTaskName?: string | null
  virtual: boolean
  parentMissionId?: string
  assignedEmployees: string[]
  plannedHours: number | null
  cappedHours: number | null
  projectCappedHours?: number | null
  projectBudgetCreatedAt?: string | null
  status: MissionStatus
  startDate?: string
  dueDate?: string
  dependencies: string[]
  notes?: string
  createdAt: string
  updatedAt: string
  shared?: boolean
  createdBy?: string
  archivedAt?: string | null
}

type SyncAuditStatus = 'pending' | 'applied' | 'skipped' | 'failed' | 'dry_run'
type SyncAuditAction = 'create' | 'update' | 'delete' | 'skip' | 'error'
type SyncAuditEntity = 'worklog' | 'mapping' | 'mission' | 'cap_validation'

export type SyncAuditEntry = {
  id: string
  action: SyncAuditAction
  entity: SyncAuditEntity
  source: ReportingSource | 'system'
  status: SyncAuditStatus
  employee?: string
  customerName?: string
  taskName?: string
  jiraIssueKey?: string
  hrsTaskId?: string
  reportingDate?: string
  previousSeconds?: number | null
  nextSeconds?: number | null
  message?: string
  createdAt: string
}

export type ProjectManagementConfig = {
  reportingSource: ReportingSource
  syncMode: ProjectSyncMode
  utilizationThresholds: number[]
  customerMappings: CustomerProjectMapping[]
  missions: ProjectMission[]
  updatedAt: string
}

type SlackChannelMapping = {
  customerName: string
  channelId: string
  channelName: string
  updatedAt: string
}

export type SlackStatus = {
  accountScope?: string | null
  configured: boolean
  hasToken: boolean
  mappings: Record<string, SlackChannelMapping>
}

export type SlackChannelOption = {
  id: string
  name: string
  label: string
}

type SlackDirectoryUser = {
  id: string
  displayName: string
  realName: string
  email: string | null
  avatarUrl: string | null
}

export type IntegrationAttachment = {
  id: string
  name: string
  size: number
  mimeType: string
  previewDataUrl?: string
}

export type IntegrationRecentMessage = {
  id: string
  source: 'jira' | 'slack'
  authorId: string | null
  authorName: string
  avatarUrl: string | null
  text: string
  attachments?: Array<{
    id: string
    name: string
    mimeType: string | null
    previewDataUrl?: string
  }>
  createdAt: string
  replyCount?: number
}

export type SlackPostResult = {
  posted: boolean
  reason?: string
  channelId?: string
  ts?: string | null
}

export type SlackUpdateMetrics = {
  capLabel?: string
  usedLabel?: string
  remainingLabel?: string
  usedPercent?: number
}

type MissionCapValidationResult = {
  mission: ProjectMission
  capped: boolean
  usedHours: number
  additionalHours: number
  nextHours: number
  utilizationPercent: number | null
  exceeded: boolean
  crossedThresholds: number[]
  requiresSeventyPercentPrompt: boolean
}

type CommentRule = {
  id: string
  scope: 'project' | 'customer'
  match: string
  tags: string[]
}

type SmartDefaults = {
  lastTaskByWeekday: Record<string, number>
  lastTaskId: number | null
}

type StoredReportLogEntry = {
  taskId: number
  from: string | null
  to: string | null
  hours_HHMM: string
  comment: string
  reporting_from: string
  projectInstance?: string
}

type IntegrationFavoritePerson = {
  key: string
  label: string
  email: string | null
  avatarUrl: string | null
  jiraAccountId?: string
  slackUserId?: string
}

type AppPreferences = {
  jiraActiveOnly: boolean
  jiraReportedOnly: boolean
  jiraSectionOpen: boolean
  reminderEnabled: boolean
  reminderLastDate: string | null
  reminderLastMidday: string | null
  reminderLastEnd: string | null
  reminderStartHour: number
  reminderMiddayHour: number
  reminderEndHour: number
  reminderIdleMinutes: number
  reviewMode: boolean
  filtersOpen: boolean
  reportsOpen: boolean
  logWorkOpen: boolean
  trayPinned: boolean
  autoLoginEnabled: boolean
  autoSuggestEnabled: boolean
  heatmapEnabled: boolean
  exportFiltered: boolean
  commentRules: CommentRule[]
  jiraManualBudgets: Record<string, string>
  jiraBudgetInHours: boolean
  jiraBudgetSortByProgress: boolean
  jiraBudgetTitle: string
  jiraEpicAliases: Record<string, string>
  jiraCustomerAliases: Record<string, string>
  jiraProjectStartDates: Record<string, string>
  jiraProjectPeoplePercent: Record<string, Record<string, number>>
  jiraProjectPositionSnapshots?: Record<
    string,
    {
      monthKey: string
      frozen: boolean
      computedAt: string
      totalSeconds: number
      secondsByPerson: Record<string, number>
      percents: Record<string, number>
    }
  >
  meetingsBrowser: 'safari' | 'chrome'
  meetingsUsername: string
  meetingsHasPassword: boolean
  meetingsPasswordTemporary: boolean
  meetingsHeadless: boolean
  trayMeetingsSettingsOpen: boolean
  meetingsCollapsed: boolean
  meetingsCache: Record<string, MeetingsCacheEntry>
  meetingClientMappings: Record<string, string>
  meetingExcludedSubjects: Record<string, string[]>
  integrationFavoritePeople: IntegrationFavoritePerson[]
  integrationTextDirection: 'auto' | 'ltr' | 'rtl'
  favoriteProjects: string[]
  hiddenProjects: string[]
  reportWorkLogsCache?: Record<string, StoredReportLogEntry[]>
  smartDefaults: SmartDefaults
  smartNicknames: Array<{ alias: string; customer: string }>
}

type AppUpdateState = {
  state: 'disabled' | 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'error'
  message?: string
  version?: string
  currentVersion?: string
  releaseDate?: string
  changelog?: string[]
  percent?: number
  manualInstallRequired?: boolean
  manualInstallUrl?: string
}

type HrsApi = {
  smartLog?: import('../smartLogContract').SmartLogApi
  ai?: import('../ai/contract').AiApi
  /** Tasks out of the person's mail. The web version has none. */
  mail?: import('../mail/contract').MailApi
  login: () => Promise<boolean>
  connectViaAdminLogin: () => Promise<boolean>
  getCredentials: () => Promise<{ username: string | null; hasPassword: boolean; passwordTemporary?: boolean }>
  setCredentials: (username: string, password: string) => Promise<boolean>
  /** false: the app forgot them, but the system keychain did not delete the password. */
  clearCredentials: () => Promise<boolean>
  /**
   * 'other' = somebody else than the saved user signed in by hand. false = there is no saved password.
   * The other words say why nobody is signed in, see LoginEnd in electron/ipc/hrs.ts.
   */
  autoLogin: (byHand?: boolean, opened?: boolean) => Promise<boolean | 'other' | 'refused' | 'closed' | 'late' | 'away' | 'cut' | 'absent'>
  checkSession: () => Promise<boolean>
  getWorkLogs: (date?: string, fresh?: boolean) => Promise<unknown[]>
  getReports: (startDate: string, endDate: string, fresh?: boolean) => Promise<MonthlyReport>
  getEmployees: () => Promise<EmployeeAccessResult>
  getHrsIdentity: (fresh?: boolean) => Promise<HrsIdentity>
  getEmployeeHoursReport: (payload: {
    employeeId: string
    fromDate: string
    toDate: string
    customerId?: string
  }) => Promise<EmployeeHoursReport>
  getSessionKey: () => Promise<string>
  /** The same mark for every sign-in of one person, or '' when it is not known or `session` is not the present one. */
  getSessionUser: (session: string) => Promise<string>
  trayDraft: (session:string, value?:string|null) => Promise<string|null>
  logWork: (payload: LogWorkPayload, guard: import('../dayIntegrity').DayGuard) => Promise<boolean>
  submitIntegratedWork?: (payload: {
    date: string
    taskId: number
    from: string
    to: string
    comment: string
    reportingFrom: string
    sharedTaskId: string | null
    logToJira: boolean
    jiraIssueKey: string | null
  }) => Promise<{
    operationId: string
    hrs: string
    supabase: string
    jira: string
  }>
  deleteLog: (date: string, guard: import('../dayIntegrity').DayGuard) => Promise<boolean>
  /** With `ask: false` it tells who is connected, without a question to Jira. */
  getJiraStatus: (options?: { ask?: boolean }) => Promise<JiraStatus>
  setJiraCredentials: (email: string, token: string) => Promise<boolean>
  clearJiraCredentials: () => Promise<boolean>
  /** The first 200 of each project, or all of them. */
  getJiraEpics: (all?: boolean) => Promise<JiraEpic[]>
  getJiraBoards: (projectKey: string) => Promise<JiraAgileBoard[]>
  getJiraSprints: (boardId: number) => Promise<JiraSprint[]>
  getJiraBacklogIssues: (boardId: number) => Promise<JiraSprintIssue[]>
  getJiraSprintIssues: (boardId: number, sprintId: number) => Promise<JiraSprintIssue[]>
  getJiraSprintIssueDetails: (issueKey: string) => Promise<JiraSprintIssueDetails>
  startJiraSprintIssue: (issueKey: string) => Promise<boolean>
  completeJiraSprintIssueByConsensus: (payload: {
    issueKey: string
    taskId: string
  }) => Promise<boolean>
  moveJiraIssuesToSprint: (payload: {
    sprintId: number
    issueKeys: string[]
  }) => Promise<boolean>
  moveJiraIssuesToBacklog: (issueKeys: string[]) => Promise<boolean>
  rankJiraIssues: (payload: {
    issueKeys: string[]
    rankBeforeIssue?: string | null
    rankAfterIssue?: string | null
  }) => Promise<boolean>
  searchJiraUsers: (query: string) => Promise<JiraDirectoryUser[]>
  getJiraTransitions: (issueKey: string) => Promise<JiraTransition[]>
  getJiraRecentComments: (issueKey: string) => Promise<IntegrationRecentMessage[]>
  openJiraAttachment: (payload: { id: string; filename: string }) => Promise<boolean>
  addJiraComment: (payload: {
    issueKey: string
    text: string
    mentions?: Array<{ accountId: string; label: string }>
    attachments?: Array<{ id: string; filename: string }>
  }) => Promise<{
    id?: string
    attachments?: Array<{ id: string; filename: string }>
  }>
  uploadJiraAttachments: (payload: {
    issueKey: string
    attachmentIds: string[]
  }) => Promise<Array<{ id?: string | number; filename?: string; size?: number }>>
  transitionJiraIssue: (payload: {
    issueKey: string
    transitionId: string
  }) => Promise<boolean>
  transitionJiraSprintIssue: (payload: {
    issueKey: string
    transitionId: string
  }) => Promise<boolean>
  getJiraMappings: () => Promise<JiraMappings>
  setJiraMapping: (customer: string, epicKey: string | null) => Promise<JiraMappings>
  /** The first 200, or all of them. */
  getJiraWorkItems: (epicKey: string, all?: boolean) => Promise<JiraWorkItem[]>
  getJiraWorkItemsSummary: (
    epicKey: string
  ) => Promise<{ spentSeconds: number; estimateSeconds: number; partial: boolean }>
  getJiraTimeTrackingConfig: () => Promise<{ hoursPerDay: number; daysPerWeek: number }>
  getJiraEpicDebug: (
    epicKey: string
  ) => Promise<{ epicKey: string; fields: Record<string, unknown> } | null>
  getJiraWorkItemDetails: (epicKey: string, forceRefresh?: boolean) => Promise<{
    items: JiraWorkItemDetail[]
    partial: boolean
  }>
  getJiraIssueWorklogs: (issueKey: string, ownOnly?: boolean) => Promise<JiraWorklogEntry[]>
  findJiraWorklogsForDate: (date: string) => Promise<{
    worklogs: Array<JiraWorklogEntry & { issueKey: string }>
    partial: boolean
  }>
  createJiraIssue: (payload: {
    parentIssueKey: string
    summary: string
    description?: string
    estimateSeconds?: number | null
    /** The issue that an earlier try made. */
    issueKey?: string
    /** An earlier try may have made one. It is looked for first. */
    again?: boolean
    /** The issues of other tasks. None of them is the one of an earlier try. */
    taken?: string[]
  }) => Promise<JiraCreatedIssue>
  addJiraWorklog: (payload: {
    issueKey: string
    started: string
    seconds: number
    comment?: string
  }) => Promise<JiraWorklogEntry | null>
  getJiraWorklogHistory: (issueKey: string) => Promise<JiraWorklogEntry[]>
  updateJiraWorklog: (payload: {issueKey:string;worklogId:string;expectedAccount:string;authorId?:string;seconds:number;comment:string;started?:string;previousStarted?:string}) => Promise<boolean>
  /** Whether this worklog is there and can be deleted. It throws when this account may not. */
  canDeleteJiraWorklog: (payload: { issueKey: string; worklogId: string; expectedAccount?:string; authorId?:string; retryUncertain?:boolean }) => Promise<boolean>
  deleteJiraWorklog: (payload: { issueKey: string; worklogId: string; expectedAccount?:string; authorId?:string; retryUncertain?:boolean }) => Promise<boolean>
  /** `again`: do not wait for the pause after a failed attempt. */
  getSupabaseStatus: (again?: boolean) => Promise<SupabaseStatus>
  setSupabaseConfig: (
    url: string,
    publishableKey: string
  ) => Promise<{ url: string; publishableKey: string }>
  signUpSupabase: (
    email: string,
    password: string
  ) => Promise<{ email: string | null; needsConfirmation: boolean }>
  signInSupabase: (
    email: string,
    password: string
  ) => Promise<{ email: string | null; profile: SupabaseProfile | null }>
  resendSupabaseConfirmation: (email: string) => Promise<boolean>
  signOutSupabase: () => Promise<boolean>
  claimSupabaseManager: (payload: {
    expectedProfileId: string
    displayName?: string
    employeeId: number
  }) => Promise<SupabaseProfile>
  getSupabaseWorkReports: (
    startDate: string,
    endDate: string
  ) => Promise<SupabaseWorkReportRow[]>
  getIsraeliHolidays: (month: string) => Promise<IsraeliHoliday[]>
  getSupabaseProjectUsage: (
    customer: string,
    project: string,
    startDate: string,
    endDate: string
  ) => Promise<SupabaseProjectUsage>
  getSharedFictiveTasks: () => Promise<{
    available: boolean
    globalHoursAvailable: boolean
    tasks: ProjectMission[]
    /** Deleted ones, for the reports that belong to them. Missing when they could not be read. */
    past?: ProjectMission[]
    projectHours?: SharedProjectHours[]
  }>
  upsertSharedFictiveTask: (payload: {
    id?: string
    customerName: string
    projectName?: string | null
    originalHrsTaskId: string | number
    originalHrsTaskName?: string | null
    jiraIssueKey: string
    name: string
    plannedHours?: number | null
    cappedHours?: number | null
    projectCappedHours?: number | null
    /** Nobody typed these hours of the project: they are kept only when it has none. */
    projectCapIfNone?: boolean
    status?: MissionStatus
    notes?: string
    assignedEmployeeIds?: Array<string | number>
    /** A copy of this computer goes out again: what the team has or had is only told, never written. Only a cap that its project does not have is added. */
    repeat?: boolean
  }) => Promise<ProjectMission>
  renameSharedFictiveTask: (id: string, name: string) => Promise<{ name: string; updatedAt: string }>
  /** The hours of the task count from this day on. An earlier first day stays as it is. */
  startSharedFictiveTask: (id: string, date: string) => Promise<{ createdAt: string }>
  /** Another cap, for everybody: of the shared task when there is a taskId, else of the project. */
  setSharedCap: (cap: { taskId?: string; customer: string; project: string; hours: number }) => Promise<boolean>
  archiveSharedFictiveTask: (taskId: string) => Promise<boolean>
  getSharedFictiveTaskUsage: (
    taskIds: string[],
    startDate: string,
    endDate: string
  ) => Promise<SharedFictiveTaskUsage[]>
  getSupabaseSprintTaskUsage: (
    issueKeys: string[],
    startDate: string,
    endDate: string
  ) => Promise<SupabaseSprintTaskUsage[]>
  setSupabaseSprintTaskCompletion: (
    taskId: string,
    completed: boolean
  ) => Promise<{ completedAt: string | null }>
  prepareReportSync: (payload: {expectedProfileId:string; employeeId:number; startDate:string; endDate:string; hrsSessionKey:string; confirmAccount?:boolean}) => Promise<string>
  reserveReportCapacity: (payload: {expectedProfileId:string; employeeId:number; customer:string; project:string; sharedTaskId?:string|null; seconds:number; reportDate:string}) => Promise<string>
  releaseReportCapacity: (id:string) => Promise<void>
  getCommitments: (
    scope: import('../commitments').CommitmentScope,
    manage: boolean
  ) => Promise<import('../commitments').CommitmentCatalog>
  getCommitmentProjects: (
    scope: import('../commitments').CommitmentScope,
    profileId: string
  ) => Promise<{ customer: string; project: string }[]>
  changeCommitment: (
    scope: import('../commitments').CommitmentScope,
    change: import('../commitments').CommitmentChange
  ) => Promise<void>
  summarizeInsights: (facts: string[]) => Promise<number[]>
  syncSupabaseWorkReports: (payload: {
    snapshotTicket: string
    expectedProfileId: string
    coveredDates: string[]
    startDate: string
    endDate: string
    employeeId?: string | number | null
    rows: Array<Record<string, unknown>>
  }) => Promise<{ synced: number; syncRunId: string }>
  getProjectManagementConfig: () => Promise<ProjectManagementConfig>
  setProjectReportingSource: (source: ReportingSource) => Promise<ProjectManagementConfig>
  setProjectSyncMode: (mode: ProjectSyncMode) => Promise<ProjectManagementConfig>
  upsertCustomerProjectMapping: (payload: {
    id?: string
    hrsCustomerName: string
    jiraProjectKeys: string[]
    jiraEpicKeys: string[]
    defaultJiraIssueKey?: string
    active?: boolean
    notes?: string
  }) => Promise<CustomerProjectMapping>
  removeCustomerProjectMapping: (id: string) => Promise<ProjectManagementConfig>
  upsertProjectMission: (payload: {
    id?: string
    customerName: string
    projectName?: string | null
    name: string
    jiraIssueKey: string
    hrsTaskIds?: string[]
    virtual?: boolean
    parentMissionId?: string
    assignedEmployees?: string[]
    plannedHours?: number | null
    cappedHours?: number | null
    projectCappedHours?: number | null
    status?: MissionStatus
    startDate?: string
    dueDate?: string
    dependencies?: string[]
    notes?: string
  }) => Promise<ProjectMission>
  removeProjectMission: (id: string) => Promise<ProjectManagementConfig>
  validateProjectMissionCap: (payload: {
    missionId: string
    usedHours: number
    additionalHours?: number
  }) => Promise<MissionCapValidationResult>
  getProjectSyncAuditLog: (limit?: number) => Promise<SyncAuditEntry[]>
  addProjectSyncAuditEntry: (payload: {
    action: SyncAuditAction
    entity: SyncAuditEntity
    source: ReportingSource | 'system'
    status: SyncAuditStatus
    employee?: string
    customerName?: string
    taskName?: string
    jiraIssueKey?: string
    hrsTaskId?: string
    reportingDate?: string
    previousSeconds?: number | null
    nextSeconds?: number | null
    message?: string
  }) => Promise<SyncAuditEntry>
  getSlackStatus: () => Promise<SlackStatus>
  setSlackToken: (token: string) => Promise<SlackStatus>
  clearSlack: () => Promise<SlackStatus>
  getSlackChannels: () => Promise<SlackChannelOption[]>
  searchSlackUsers: (query: string) => Promise<SlackDirectoryUser[]>
  getSlackRecentMessages: (channelId: string) => Promise<IntegrationRecentMessage[]>
  postSlackMessage: (payload: {
    channelId: string
    text: string
    mentions?: Array<{ slackUserId: string; label: string }>
    attachmentIds?: string[]
    threadTs?: string | null
  }) => Promise<SlackPostResult>
  selectIntegrationAttachments: (options?: { imagesOnly?: boolean; documents?: boolean }) => Promise<IntegrationAttachment[]>
  setSlackCustomerMapping: (payload: {
    customerName: string
    channelId: string
    channelName: string
  }) => Promise<SlackChannelMapping>
  removeSlackCustomerMapping: (customerName: string) => Promise<Record<string, SlackChannelMapping>>
  postSlackCustomerUpdate: (payload: {
    customer: string
    title: string
    lines: string[]
    channelId?: string | null
    metrics?: SlackUpdateMetrics | null
  }) => Promise<SlackPostResult>
  getPreferences: () => Promise<AppPreferences>
  getTrayPinned: () => Promise<boolean>
  setTrayPinned: (pinned: boolean) => Promise<boolean>
  dismissTray: () => Promise<boolean>
  resizeTrayToContent: (height: number) => Promise<{
    height: number
    maxHeight: number
    constrained: boolean
  }>
  setPreferences: (next: {
    jiraActiveOnly?: boolean
    jiraReportedOnly?: boolean
    jiraSectionOpen?: boolean
    reminderEnabled?: boolean
    reminderLastDate?: string | null
    reminderLastMidday?: string | null
    reminderLastEnd?: string | null
    reminderStartHour?: number
    reminderMiddayHour?: number
    reminderEndHour?: number
    reminderIdleMinutes?: number
    reviewMode?: boolean
    filtersOpen?: boolean
    reportsOpen?: boolean
    logWorkOpen?: boolean
    trayPinned?: boolean
    autoLoginEnabled?: boolean
    autoSuggestEnabled?: boolean
    heatmapEnabled?: boolean
    exportFiltered?: boolean
    commentRules?: CommentRule[]
    jiraManualBudgets?: Record<string, string>
    jiraBudgetInHours?: boolean
    jiraBudgetSortByProgress?: boolean
    jiraBudgetTitle?: string
	    jiraEpicAliases?: Record<string, string>
	    jiraCustomerAliases?: Record<string, string>
	    jiraProjectStartDates?: Record<string, string>
	    jiraProjectPeoplePercent?: Record<string, Record<string, number>>
	    jiraProjectPositionSnapshots?: Record<
	      string,
	      {
	        monthKey: string
	        frozen: boolean
	        computedAt: string
	        totalSeconds: number
	        secondsByPerson: Record<string, number>
	        percents: Record<string, number>
	      }
	    >
	    meetingsBrowser?: 'safari' | 'chrome'
	    meetingsUsername?: string
	    meetingsCacheOwner?: string
    meetingsPassword?: string
	    meetingsHeadless?: boolean
	    trayMeetingsSettingsOpen?: boolean
	    meetingsCollapsed?: boolean
	    meetingsCache?: Record<string, MeetingsCacheEntry>
	    meetingClientMappings?: Record<string, string>
	    meetingExcludedSubjects?: Record<string, string[]>
	    integrationFavoritePeople?: IntegrationFavoritePerson[]
	    integrationTextDirection?: 'auto' | 'ltr' | 'rtl'
	    favoriteProjects?: string[]
	    hiddenProjects?: string[]
	    reportWorkLogsCache?: Record<string, StoredReportLogEntry[]>
    smartDefaults?: SmartDefaults
    smartNicknames?: Array<{ alias: string; customer: string }>
  }) => Promise<AppPreferences>
  saveExport: (payload: {
    defaultPath: string
    content: string
    format: 'csv' | 'xlsx'
    encoding?: 'utf8' | 'base64'
  }) => Promise<string | null>
  /** An Excel file (base64) for the Downloads folder, under a name that is free there, or with the window for saving. null: cancelled. Not on a phone. */
  saveDownload?: (file: { name: string; content: string; choose?: boolean }) => Promise<{ id: string; name: string } | null>
  /** Only what was saved like that since the app was started. false: it is not there any more. */
  openDownload?: (id: string, where?: 'folder') => Promise<boolean>
  exportPdf: (payload: { defaultPath: string; html: string }) => Promise<string | null>
  /** `open`: a press on it shows this screen. */
  notify: (payload: { title: string; body: string; open?: 'log' }) => Promise<boolean>
  /** What the settings files held that could not be read at this start. `seen`: do not say it again. */
  damagedSettings: (seen?: boolean) => Promise<string[]>
  getJiraLoggedEntries: () => Promise<
    Record<string, { issueKey: string; loggedAt: string; worklogId?: string }>
  >
  setJiraLoggedEntries: (
    entries: Record<string, { issueKey: string; loggedAt: string; worklogId?: string }>
  ) => Promise<Record<string, { issueKey: string; loggedAt: string; worklogId?: string }>>
  getPendingReportSyncMonths: () => Promise<string[]>
  setPendingReportSyncMonths: (months: string[]) => Promise<string[]>
  cancelMeetings: () => Promise<boolean>
  getMeetings: (options: {
    browser: 'safari' | 'chrome'
    headless?: boolean
    month?: string | null
    username?: string | null
    password?: string | null
  }) => Promise<MeetingsResult>
  selectMeetingsDuoAction: (
    action: 'push' | 'call' | 'passcode',
    passcode?: string | null
  ) => Promise<boolean>
  onMeetingsDuoActionRequired: (handler: () => void) => () => void
  onMeetingsProgress: (handler: (message: string) => void) => () => void
  getAgenda: (options: {
    token?: string | null
    username?: string | null
    password?: string | null
    personNames?: string[]
    personTags?: string[]
    tuning?: {
      hiddenThreads?: string[]
      hiddenSenders?: string[]
      importantTerms?: string[]
    }
	  }) => Promise<AgendaResult>
	  getAgendaFact: () => Promise<string>
	  getAgendaAiConfig: () => Promise<{ hasApiKey: boolean; model: string }>
  setAgendaAiConfig: (payload: {
    apiKey?: string | null
    model?: string | null
  }) => Promise<{ hasApiKey: boolean; model: string }>
  clearAgendaAiConfig: () => Promise<{ hasApiKey: boolean; model: string }>
  onAgendaProgress: (handler: (message: string) => void) => () => void
  openFloatingTimer: () => Promise<boolean>
  closeFloatingTimer: () => Promise<boolean>
  setFloatingCollapsed: (collapsed: boolean) => Promise<boolean>
  openMainWindow: () => Promise<boolean>
  openReportsWindow: () => Promise<boolean>
  openSettingsWindow: () => Promise<boolean>
  openMeetingsWindow: () => Promise<boolean>
  openSprintWindow: () => Promise<boolean>
  closeSprintWindow: () => Promise<boolean>
  getRequestedMainView: () => Promise<'default' | 'sprints'>
  setNativeThemeMode: (mode: 'dark' | 'oled' | 'liquid' | 'h4c37') => Promise<{
    nativeLiquidGlass: boolean
    supported: boolean
  }>
  getAppVersion: () => Promise<string>
  getUpdateState: () => Promise<AppUpdateState>
  checkForUpdates: () => Promise<boolean>
  downloadUpdate: () => Promise<boolean>
  installUpdate: () => Promise<boolean>
  openManualUpdateInstaller: () => Promise<boolean>
  onUpdateState: (handler: (state: AppUpdateState) => void) => () => void
  onTrayOpened: (handler: () => void) => () => void
  /** A notification asks for the Log screen. */
  onShowLog: (handler: () => void) => () => void
  onMainViewRequested: (handler: (view: 'default' | 'sprints') => void) => () => void
  onTrayClosing: (
    handler: (reason: 'blur' | 'toggle' | 'open-main' | 'dismiss') => void
  ) => () => void
}

declare global {
  interface Window {
    hrs: HrsApi
    /** Only in the web version. `calendar`: on the computer that serves the page is HRS Desktop with its calendar program ('sync'), or only the meetings
        that it read ('desktop'), or neither (''). `syncing`: the month of a sync whose end this person has not heard yet; `synced` waits for it. */
    hrsWeb?: { signOut: (everywhere: boolean) => Promise<void>; calendar: 'sync' | 'desktop' | ''; syncing?: string; synced: () => ReturnType<HrsApi['getMeetings']> }
  }
}
