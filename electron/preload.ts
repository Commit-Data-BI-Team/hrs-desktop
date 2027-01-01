import { contextBridge, ipcRenderer } from 'electron'
import type { CommitmentChange, CommitmentScope } from '../src/commitments'

console.log('[preload] loaded')

contextBridge.exposeInMainWorld('hrs', {
  smartLog: {
    status: () => ipcRenderer.invoke('smart-log:status'),
    change: (action: string) => ipcRenderer.invoke('smart-log:change', action),
    extract: (text: string, mode?: unknown) => mode === undefined
      ? ipcRenderer.invoke('smart-log:extract', text)
      : mode === 'plan' || mode === 'revise'
        ? ipcRenderer.invoke('smart-log:extract', text, mode)
        : Promise.reject(new Error('Invalid smart log mode')),
    cancelExtraction: () => ipcRenderer.invoke('smart-log:cancel'),
    onChange: (handler: (state: unknown) => void) => {
      const listener = (_event: unknown, state: unknown) => handler(state)
      ipcRenderer.on('smart-log:changed', listener)
      return () => { ipcRenderer.removeListener('smart-log:changed', listener) }
    }
  },
  ai: {
    state: () => ipcRenderer.invoke('ai:state'),
    onChange: (handler: (state: unknown) => void) => {
      const listener = (_event: unknown, state: unknown) => handler(state)
      ipcRenderer.on('ai:changed', listener)
      return () => { ipcRenderer.removeListener('ai:changed', listener) }
    },
    connect: (engine: string, key: string, address?: string) => ipcRenderer.invoke('ai:connect', engine, key, address),
    use: (engine: string | null) => ipcRenderer.invoke('ai:use', engine),
    models: () => ipcRenderer.invoke('ai:models'),
    model: (id: string) => ipcRenderer.invoke('ai:model', id),
    forget: (engine: string) => ipcRenderer.invoke('ai:forget', engine),
    signIn: (other?: boolean) => ipcRenderer.invoke('ai:signIn', other),
    signedIn: (pasted: string) => ipcRenderer.invoke('ai:signedIn', pasted),
    signInClaude: (join?: boolean) => ipcRenderer.invoke('ai:signInClaude', join),
    signInCode: (code: string) => ipcRenderer.invoke('ai:signInCode', code),
    turn: (call: unknown) => ipcRenderer.invoke('ai:turn', call),
    think: (call: unknown) => ipcRenderer.invoke('ai:think', call),
    stop: (what: string) => ipcRenderer.invoke('ai:stop', what),
    threads: (items: unknown) => ipcRenderer.invoke('ai:threads', items),
    stopThreads: () => ipcRenderer.invoke('ai:stopThreads'),
    plan: (files: string[]) => ipcRenderer.invoke('ai:plan', files),
    stopPlan: () => ipcRenderer.invoke('ai:stopPlan')
  },
  mail: {
    state: () => ipcRenderer.invoke('mail:state'),
    read: (how?: { again?: boolean; ask?: boolean; quiet?: boolean }) => ipcRenderer.invoke('mail:read', how),
    stop: () => ipcRenderer.invoke('mail:stop'),
    mark: (id: string, mark: string) => ipcRenderer.invoke('mail:mark', id, mark),
    open: (id: string) => ipcRenderer.invoke('mail:open', id),
    onStep: (handler: (step: unknown) => void) => {
      const listener = (_event: unknown, step: unknown) => handler(step)
      ipcRenderer.on('mail:step', listener)
      return () => { ipcRenderer.removeListener('mail:step', listener) }
    }
  },
  login: () => ipcRenderer.invoke('hrs:connectViaAdminLogin'),
  connectViaAdminLogin: () => ipcRenderer.invoke('hrs:connectViaAdminLogin'),
  getCredentials: () => ipcRenderer.invoke('hrs:getCredentials'),
  setCredentials: (username: string, password: string) =>
    ipcRenderer.invoke('hrs:setCredentials', username, password),
  clearCredentials: () => ipcRenderer.invoke('hrs:clearCredentials'),
  autoLogin: (byHand?: boolean, opened?: boolean) => ipcRenderer.invoke('hrs:autoLogin', byHand, opened),
  checkSession: () => ipcRenderer.invoke('hrs:checkSession'),
  getWorkLogs: (date?: string, fresh = false) => ipcRenderer.invoke('hrs:getWorkLogs', date, fresh),
  getReports: (startDate: string, endDate: string, fresh = false) =>
    ipcRenderer.invoke('hrs:getReports', startDate, endDate, fresh),
  getEmployees: () => ipcRenderer.invoke('hrs:getEmployees'),
  getHrsIdentity: (fresh = false) => ipcRenderer.invoke('hrs:getIdentity', fresh),
  getEmployeeHoursReport: (payload: unknown) =>
    ipcRenderer.invoke('hrs:getEmployeeHoursReport', payload),
  getSessionKey: () => ipcRenderer.invoke('hrs:getSessionKey'),
  getSessionUser: (session: string) => ipcRenderer.invoke('hrs:getSessionUser', session),
  trayDraft: (session:string, value?:string|null) => ipcRenderer.invoke('hrs:trayDraft',session,value),
  logWork: (payload: unknown, guard: unknown) => ipcRenderer.invoke('hrs:logWork', payload, guard),
  deleteLog: (date: string, guard: unknown) => ipcRenderer.invoke('hrs:deleteLog', date, guard),
  getJiraStatus: (options?: { ask?: boolean }) => ipcRenderer.invoke('jira:getStatus', options),
  setJiraCredentials: (email: string, token: string) =>
    ipcRenderer.invoke('jira:setCredentials', email, token),
  clearJiraCredentials: () => ipcRenderer.invoke('jira:clearCredentials'),
  getJiraEpics: (all?: boolean) => ipcRenderer.invoke('jira:getEpics', all),
  getJiraBoards: (projectKey: string) => ipcRenderer.invoke('jira:getBoards', projectKey),
  getJiraSprints: (boardId: number) => ipcRenderer.invoke('jira:getSprints', boardId),
  getJiraBacklogIssues: (boardId: number) =>
    ipcRenderer.invoke('jira:getBacklogIssues', boardId),
  getJiraSprintIssues: (boardId: number, sprintId: number) =>
    ipcRenderer.invoke('jira:getSprintIssues', boardId, sprintId),
  getJiraSprintIssueDetails: (issueKey: string) =>
    ipcRenderer.invoke('jira:getSprintIssueDetails', issueKey),
  startJiraSprintIssue: (issueKey: string) =>
    ipcRenderer.invoke('jira:startSprintIssue', issueKey),
  completeJiraSprintIssueByConsensus: (payload: { issueKey: string; taskId: string }) =>
    ipcRenderer.invoke('jira:completeSprintIssueByConsensus', payload),
  moveJiraIssuesToSprint: (payload: { sprintId: number; issueKeys: string[] }) =>
    ipcRenderer.invoke('jira:moveIssuesToSprint', payload),
  moveJiraIssuesToBacklog: (issueKeys: string[]) =>
    ipcRenderer.invoke('jira:moveIssuesToBacklog', issueKeys),
  rankJiraIssues: (payload: {
    issueKeys: string[]
    rankBeforeIssue?: string | null
    rankAfterIssue?: string | null
  }) => ipcRenderer.invoke('jira:rankIssues', payload),
  searchJiraUsers: (query: string) => ipcRenderer.invoke('jira:searchUsers', query),
  getJiraTransitions: (issueKey: string) =>
    ipcRenderer.invoke('jira:getTransitions', issueKey),
  getJiraRecentComments: (issueKey: string) =>
    ipcRenderer.invoke('jira:getRecentComments', issueKey),
  openJiraAttachment: (payload: { id: string; filename: string }) =>
    ipcRenderer.invoke('jira:openAttachment', payload),
  addJiraComment: (payload: {
    issueKey: string
    text: string
    mentions?: Array<{ accountId: string; label: string }>
    attachments?: Array<{ id: string; filename: string }>
  }) => ipcRenderer.invoke('jira:addComment', payload),
  uploadJiraAttachments: (payload: { issueKey: string; attachmentIds: string[] }) =>
    ipcRenderer.invoke('jira:uploadAttachments', payload),
  transitionJiraIssue: (payload: { issueKey: string; transitionId: string }) =>
    ipcRenderer.invoke('jira:transitionIssue', payload),
  transitionJiraSprintIssue: (payload: { issueKey: string; transitionId: string }) =>
    ipcRenderer.invoke('jira:transitionSprintIssue', payload),
  getJiraMappings: () => ipcRenderer.invoke('jira:getMappings'),
  setJiraMapping: (customer: string, epicKey: string | null) =>
    ipcRenderer.invoke('jira:setMapping', customer, epicKey),
  getJiraWorkItems: (epicKey: string, all?: boolean) =>
    ipcRenderer.invoke('jira:getWorkItems', epicKey, all),
  getJiraWorkItemsSummary: (epicKey: string) =>
    ipcRenderer.invoke('jira:getWorkItemsSummary', epicKey),
  getJiraTimeTrackingConfig: () => ipcRenderer.invoke('jira:getTimeTrackingConfig'),
  getJiraEpicDebug: (epicKey: string) =>
    ipcRenderer.invoke('jira:getEpicDebug', epicKey),
  getJiraWorkItemDetails: (epicKey: string, forceRefresh?: boolean) =>
    ipcRenderer.invoke('jira:getWorkItemDetails', epicKey, forceRefresh),
  getJiraIssueWorklogs: (issueKey: string, ownOnly = false) =>
    ipcRenderer.invoke('jira:getIssueWorklogs', issueKey, ownOnly),
  findJiraWorklogsForDate: (date: string) =>
    ipcRenderer.invoke('jira:findWorklogsForDate', date),
  createJiraIssue: (payload: {
    parentIssueKey: string
    summary: string
    description?: string
    estimateSeconds?: number | null
    issueKey?: string
    again?: boolean
    taken?: string[]
  }) => ipcRenderer.invoke('jira:createIssue', payload),
  addJiraWorklog: (payload: {
    issueKey: string
    started: string
    seconds: number
    comment?: string
  }) => ipcRenderer.invoke('jira:addWorklog', payload),
  getJiraWorklogHistory: (issueKey: string) =>
    ipcRenderer.invoke('jira:getWorklogHistory', issueKey),
  updateJiraWorklog: (payload: unknown) => ipcRenderer.invoke('jira:updateWorklog', payload),
  canDeleteJiraWorklog: (payload: unknown) => ipcRenderer.invoke('jira:canDeleteWorklog', payload),
  deleteJiraWorklog: (payload: unknown) =>
    ipcRenderer.invoke('jira:deleteWorklog', payload),
  getSupabaseStatus: (again?: boolean) => ipcRenderer.invoke('supabase:getStatus', again),
  setSupabaseConfig: (url: string, publishableKey: string) =>
    ipcRenderer.invoke('supabase:setConfig', url, publishableKey),
  signUpSupabase: (email: string, password: string) =>
    ipcRenderer.invoke('supabase:signUp', email, password),
  signInSupabase: (email: string, password: string) =>
    ipcRenderer.invoke('supabase:signIn', email, password),
  resendSupabaseConfirmation: (email: string) =>
    ipcRenderer.invoke('supabase:resendConfirmation', email),
  signOutSupabase: () => ipcRenderer.invoke('supabase:signOut'),
  claimSupabaseManager: (payload: { expectedProfileId: string; displayName?: string; employeeId: number }) =>
    ipcRenderer.invoke('supabase:claimManager', payload),
  getSupabaseWorkReports: (startDate: string, endDate: string) =>
    ipcRenderer.invoke('supabase:getWorkReports', startDate, endDate),
  getIsraeliHolidays: (month: string) => ipcRenderer.invoke('holidays:getIsraeli', month),
  getSupabaseProjectUsage: (customer: string, project: string, startDate: string, endDate: string) =>
    ipcRenderer.invoke('supabase:getProjectUsage', { customer, project, startDate, endDate }),
  getSharedFictiveTasks: () => ipcRenderer.invoke('supabase:getSharedFictiveTasks'),
  upsertSharedFictiveTask: (payload: unknown) =>
    ipcRenderer.invoke('supabase:upsertSharedFictiveTask', payload),
  renameSharedFictiveTask: (id: string, name: string) =>
    ipcRenderer.invoke('supabase:renameSharedFictiveTask', { id, name }),
  startSharedFictiveTask: (id: string, date: string) =>
    ipcRenderer.invoke('supabase:startSharedFictiveTask', { id, date }),
  setSharedCap: (cap: unknown) => ipcRenderer.invoke('supabase:setSharedCap', cap),
  archiveSharedFictiveTask: (taskId: string) =>
    ipcRenderer.invoke('supabase:archiveSharedFictiveTask', taskId),
  getSharedFictiveTaskUsage: (taskIds: string[], startDate: string, endDate: string) =>
    ipcRenderer.invoke('supabase:getSharedFictiveTaskUsage', { taskIds, startDate, endDate }),
  getSupabaseSprintTaskUsage: (issueKeys: string[], startDate: string, endDate: string) =>
    ipcRenderer.invoke('supabase:getSprintTaskUsage', { issueKeys, startDate, endDate }),
  setSupabaseSprintTaskCompletion: (taskId: string, completed: boolean) =>
    ipcRenderer.invoke('supabase:setSprintTaskCompletion', { taskId, completed }),
  prepareReportSync: (payload: unknown) => ipcRenderer.invoke('supabase:prepareReportSync', payload),
  reserveReportCapacity: (payload: unknown) => ipcRenderer.invoke('supabase:reserveReportCapacity', payload),
  releaseReportCapacity: (id: string) => ipcRenderer.invoke('supabase:releaseReportCapacity', id),
  getCommitments: (scope: CommitmentScope, manage: boolean) =>
    ipcRenderer.invoke('supabase:getCommitments', scope, manage === true),
  getCommitmentProjects: (scope: CommitmentScope, profileId: string) =>
    ipcRenderer.invoke('supabase:getCommitmentProjects', scope, profileId),
  changeCommitment: (scope: CommitmentScope, change: CommitmentChange) =>
    ipcRenderer.invoke('supabase:changeCommitment', scope, change),
  summarizeInsights: (facts: string[]) => ipcRenderer.invoke('smart-log:insights', facts),
  syncSupabaseWorkReports: (payload: {
    snapshotTicket: string
    startDate: string
    endDate: string
    employeeId?: string | number | null
    expectedProfileId: string
    coveredDates: string[]
    rows: unknown[]
  }) => ipcRenderer.invoke('supabase:syncWorkReports', payload),
  getProjectManagementConfig: () => ipcRenderer.invoke('pm:getConfig'),
  setProjectReportingSource: (source: 'hrs' | 'jira') =>
    ipcRenderer.invoke('pm:setReportingSource', source),
  setProjectSyncMode: (mode: 'manual' | 'automatic') =>
    ipcRenderer.invoke('pm:setSyncMode', mode),
  upsertCustomerProjectMapping: (payload: unknown) =>
    ipcRenderer.invoke('pm:upsertCustomerMapping', payload),
  removeCustomerProjectMapping: (id: string) =>
    ipcRenderer.invoke('pm:removeCustomerMapping', id),
  upsertProjectMission: (payload: unknown) => ipcRenderer.invoke('pm:upsertMission', payload),
  removeProjectMission: (id: string) => ipcRenderer.invoke('pm:removeMission', id),
  validateProjectMissionCap: (payload: unknown) =>
    ipcRenderer.invoke('pm:validateMissionCap', payload),
  getProjectSyncAuditLog: (limit?: number) => ipcRenderer.invoke('pm:getSyncAuditLog', limit),
  addProjectSyncAuditEntry: (payload: unknown) =>
    ipcRenderer.invoke('pm:addSyncAuditEntry', payload),
  getSlackStatus: () => ipcRenderer.invoke('slack:getStatus'),
  setSlackToken: (token: string) => ipcRenderer.invoke('slack:setToken', token),
  clearSlack: () => ipcRenderer.invoke('slack:clear'),
  getSlackChannels: () => ipcRenderer.invoke('slack:getChannels'),
  searchSlackUsers: (query: string) => ipcRenderer.invoke('slack:searchUsers', query),
  getSlackRecentMessages: (channelId: string) =>
    ipcRenderer.invoke('slack:getRecentMessages', channelId),
  postSlackMessage: (payload: {
    channelId: string
    text: string
    mentions?: Array<{ slackUserId: string; label: string }>
    attachmentIds?: string[]
    threadTs?: string | null
  }) => ipcRenderer.invoke('slack:postMessage', payload),
  selectIntegrationAttachments: (options?: { imagesOnly?: boolean; documents?: boolean }) =>
    ipcRenderer.invoke('integration:selectAttachments', options),
  setSlackCustomerMapping: (payload: {
    customerName: string
    channelId: string
    channelName: string
  }) => ipcRenderer.invoke('slack:setMapping', payload),
  removeSlackCustomerMapping: (customerName: string) =>
    ipcRenderer.invoke('slack:removeMapping', customerName),
  postSlackCustomerUpdate: (payload: {
    customer: string
    title: string
    lines: string[]
    channelId?: string | null
    metrics?: {
      capLabel?: string
      usedLabel?: string
      remainingLabel?: string
      usedPercent?: number
    } | null
  }) => ipcRenderer.invoke('slack:postCustomerUpdate', payload),
  getPreferences: () => ipcRenderer.invoke('app:getPreferences'),
  getTrayPinned: () => ipcRenderer.invoke('app:getTrayPinned'),
  setTrayPinned: (pinned: boolean) => ipcRenderer.invoke('app:setTrayPinned', pinned),
  dismissTray: () => ipcRenderer.invoke('app:dismissTray'),
  resizeTrayToContent: (height: number) =>
    ipcRenderer.invoke('app:resizeTrayToContent', height),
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
    autoSuggestEnabled?: boolean
    heatmapEnabled?: boolean
    exportFiltered?: boolean
    commentRules?: Array<{
      id: string
      scope: 'project' | 'customer'
      match: string
      tags: string[]
    }>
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
    meetingsCollapsed?: boolean
    meetingsCache?: Record<
      string,
      {
        updatedAt: string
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
    >
    meetingClientMappings?: Record<string, string>
    meetingExcludedSubjects?: Record<string, string[]>
    integrationFavoritePeople?: Array<{
      key: string
      label: string
      email: string | null
      avatarUrl: string | null
      jiraAccountId?: string
      slackUserId?: string
    }>
    integrationTextDirection?: 'auto' | 'ltr' | 'rtl'
    favoriteProjects?: string[]
    hiddenProjects?: string[]
    reportWorkLogsCache?: Record<
      string,
      Array<{
        taskId: number
        from: string | null
        to: string | null
        hours_HHMM: string
        comment: string
        reporting_from: string
        projectInstance?: string
      }>
    >
    smartDefaults?: {
      lastTaskByWeekday: Record<string, number>
      lastTaskId: number | null
    }
    smartNicknames?: Array<{ alias: string; customer: string }>
  }) => ipcRenderer.invoke('app:setPreferences', next),
  saveExport: (payload: {
    defaultPath: string
    content: string
    format: 'csv' | 'xlsx'
    encoding?: 'utf8' | 'base64'
  }) =>
    ipcRenderer.invoke('app:saveExport', payload),
  saveDownload: (file: { name: string; content: string; choose?: boolean }) => ipcRenderer.invoke('app:saveDownload', file),
  openDownload: (id: string, where?: 'folder') => ipcRenderer.invoke('app:openDownload', id, where),
  exportPdf: (payload: { defaultPath: string; html: string }) =>
    ipcRenderer.invoke('app:exportPdf', payload),
  notify: (payload: { title: string; body: string; open?: 'log' }) => ipcRenderer.invoke('app:notify', payload),
  damagedSettings: (seen?: boolean) => ipcRenderer.invoke('app:damagedSettings', seen),
  getJiraLoggedEntries: () => ipcRenderer.invoke('app:getJiraLoggedEntries'),
  setJiraLoggedEntries: (
    entries: Record<string, { issueKey: string; loggedAt: string; worklogId?: string }>
  ) =>
    ipcRenderer.invoke('app:setJiraLoggedEntries', entries),
  getPendingReportSyncMonths: () => ipcRenderer.invoke('app:getPendingReportSyncMonths'),
  setPendingReportSyncMonths: (months: string[]) =>
    ipcRenderer.invoke('app:setPendingReportSyncMonths', months),
  cancelMeetings: () => ipcRenderer.invoke('meetings:cancel'),
  getMeetings: (options: {
    browser: 'safari' | 'chrome'
    headless?: boolean
    month?: string | null
    username?: string | null
    password?: string | null
  }) => ipcRenderer.invoke('meetings:run', options),
  selectMeetingsDuoAction: (action: 'push' | 'call' | 'passcode', passcode?: string | null) =>
    ipcRenderer.invoke('meetings:duo-action', { action, passcode: passcode ?? null }),
  onMeetingsDuoActionRequired: (handler: () => void) => {
    const listener = () => handler()
    ipcRenderer.on('meetings:duo-action-required', listener)
    return () => {
      ipcRenderer.removeListener('meetings:duo-action-required', listener)
    }
  },
  onMeetingsProgress: (handler: (message: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, message: string) => handler(message)
    ipcRenderer.on('meetings:progress', listener)
    return () => {
      ipcRenderer.removeListener('meetings:progress', listener)
    }
  },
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
	  }) => ipcRenderer.invoke('agenda:run', options),
	  getAgendaFact: () => ipcRenderer.invoke('agenda:fact'),
	  getAgendaAiConfig: () => ipcRenderer.invoke('agenda:getAiConfig'),
  setAgendaAiConfig: (payload: { apiKey?: string | null; model?: string | null }) =>
    ipcRenderer.invoke('agenda:setAiConfig', payload),
  clearAgendaAiConfig: () => ipcRenderer.invoke('agenda:clearAiConfig'),
  onAgendaProgress: (handler: (message: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, message: string) => handler(message)
    ipcRenderer.on('agenda:progress', listener)
    return () => {
      ipcRenderer.removeListener('agenda:progress', listener)
    }
  },
  openFloatingTimer: () => ipcRenderer.invoke('app:openFloatingTimer'),
  closeFloatingTimer: () => ipcRenderer.invoke('app:closeFloatingTimer'),
  setFloatingCollapsed: (collapsed: boolean) =>
    ipcRenderer.invoke('app:setFloatingCollapsed', collapsed),
  openMainWindow: () => ipcRenderer.invoke('app:openMainWindow'),
  openReportsWindow: () => ipcRenderer.invoke('app:openReportsWindow'),
  openSettingsWindow: () => ipcRenderer.invoke('app:openSettingsWindow'),
  openMeetingsWindow: () => ipcRenderer.invoke('app:openMeetingsWindow'),
  openSprintWindow: () => ipcRenderer.invoke('app:openSprintWindow'),
  closeSprintWindow: () => ipcRenderer.invoke('app:closeSprintWindow'),
  getRequestedMainView: () => ipcRenderer.invoke('app:getRequestedMainView'),
  setNativeThemeMode: (mode: 'dark' | 'oled' | 'liquid' | 'h4c37') =>
    ipcRenderer.invoke('app:setNativeThemeMode', mode),
  getAppVersion: () => ipcRenderer.invoke('app:getVersion'),
  getUpdateState: () => ipcRenderer.invoke('app:getUpdateState'),
  checkForUpdates: () => ipcRenderer.invoke('app:checkForUpdates'),
  downloadUpdate: () => ipcRenderer.invoke('app:downloadUpdate'),
  installUpdate: () => ipcRenderer.invoke('app:installUpdate'),
  openManualUpdateInstaller: () => ipcRenderer.invoke('app:openManualUpdateInstaller'),
  onUpdateState: (
    handler: (state: {
      state: 'disabled' | 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'error'
      message?: string
      version?: string
      currentVersion?: string
      releaseDate?: string
      changelog?: string[]
      percent?: number
      manualInstallRequired?: boolean
      manualInstallUrl?: string
    }) => void
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      state: {
        state:
          | 'disabled'
          | 'idle'
          | 'checking'
          | 'available'
          | 'downloading'
          | 'ready'
          | 'error'
        message?: string
        version?: string
        currentVersion?: string
        releaseDate?: string
        changelog?: string[]
        percent?: number
        manualInstallRequired?: boolean
        manualInstallUrl?: string
      }
    ) => handler(state)
    ipcRenderer.on('app:updateState', listener)
    return () => {
      ipcRenderer.removeListener('app:updateState', listener)
    }
  },
  onTrayOpened: (handler: () => void) => {
    const listener = () => handler()
    ipcRenderer.on('app:trayOpened', listener)
    return () => {
      ipcRenderer.removeListener('app:trayOpened', listener)
    }
  },
  onShowLog: (handler: () => void) => {
    const listener = () => handler()
    ipcRenderer.on('app:showLog', listener)
    return () => {
      ipcRenderer.removeListener('app:showLog', listener)
    }
  },
  onMainViewRequested: (handler: (view: 'default' | 'sprints') => void) => {
    const listener = (_event: Electron.IpcRendererEvent, view: 'default' | 'sprints') =>
      handler(view)
    ipcRenderer.on('app:mainViewRequested', listener)
    return () => {
      ipcRenderer.removeListener('app:mainViewRequested', listener)
    }
  },
  onTrayClosing: (
    handler: (reason: 'blur' | 'toggle' | 'open-main' | 'dismiss') => void
  ) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      reason: 'blur' | 'toggle' | 'open-main' | 'dismiss'
    ) => handler(reason)
    ipcRenderer.on('app:trayClosing', listener)
    return () => {
      ipcRenderer.removeListener('app:trayClosing', listener)
    }
  }
})
