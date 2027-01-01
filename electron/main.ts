import {
  app,
  BrowserWindow,
  ipcMain,
  nativeImage,
  session,
  shell,
  Tray,
  Menu,
  screen,
  type BrowserWindowConstructorOptions
} from 'electron'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import util from 'node:util'
import { fileURLToPath } from 'node:url'
import {
  announcementFor, macReleaseNotes, MacReleaseCatalog, officialMacInstaller,
  RELEASE_OWNER, RELEASE_REPO, safeMacReleaseLink, usesPublicMacCatalog
} from './macReleaseDiscovery'
import { registerHrsIpc, type LoginEnd } from './ipc/hrs'
import { registerSmartLogIpc } from './ipc/smartLog'
import { registerAiIpc } from './ipc/ai'
import { registerMailIpc } from './ipc/mail'
import { mayOpen } from './ai/account'
import { registerJiraIpc } from './ipc/jira'
import { registerPreferencesIpc } from './ipc/preferences'
import { registerExportIpc } from './ipc/export'
import { registerDownloadsIpc } from './ipc/downloads'
import { registerNotificationIpc } from './ipc/notifications'
import { registerMeetingsIpc } from './ipc/meetings'
import { registerAgendaIpc } from './ipc/agenda'
import { registerProjectManagementIpc } from './ipc/projectManagement'
import { registerSupabaseIpc, requireSupabaseManager } from './ipc/supabase'
import { registerSlackIpc } from './ipc/slack'
import { registerIsraeliHolidaysIpc } from './ipc/holidays'
import { registerIntegrationAttachmentsIpc } from './integration/attachments'
import { damagedFiles } from './utils/settingsFile'
import {
  getPreferences,
  migrateHrsCredentialFlowPreferences,
  setPreferences
} from './app/preferences'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const nodeRequire = createRequire(import.meta.url)

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object'
}

// Native view injection was disabled. Keep the existing support probe only.
let glassProbe: (() => boolean) | null | undefined
function supportsLiquidGlass() {
  if (glassProbe === undefined) {
    glassProbe = null
    try {
      const loaded: unknown = nodeRequire('electron-liquid-glass')
      const api = isRecord(loaded) && 'default' in loaded ? loaded.default : loaded
      if (isRecord(api) && typeof api.isGlassSupported === 'function') {
        const probe = api.isGlassSupported
        glassProbe = () => Boolean(probe.call(api))
      }
    } catch (error) {
      logWarn('[native liquid glass] module unavailable', error)
    }
  }
  return glassProbe?.() ?? false
}

let floatingWindow: BrowserWindow | null = null
let trayWindow: BrowserWindow | null = null
let reportsWindow: BrowserWindow | null = null
let settingsWindow: BrowserWindow | null = null
let meetingsWindow: BrowserWindow | null = null
let activeLoginWindow: BrowserWindow | null = null
let activeLoginPromise: Promise<boolean> | null = null
let activeAutoLogin: Promise<boolean> | null = null
let tray: Tray | null = null
let trayOpenOnReady = false
let trayRecoveryAttempted = false
let trayRecoveryStopped = false
let traySuppressBlurUntil = 0
let trayHideTimer: NodeJS.Timeout | null = null
let trayPinned = false
let isQuitting = false
const processBootAt = Date.now()
// HRS is intentionally a tray-only desktop app. Do not allow environment flags
// or renderer IPC to create the former full-page Main window.
const startInTray = true
const iconPath = path.join(app.getAppPath(), 'build', 'icon.icns')
const trayIconCandidates = {
  macTemplate: [
    path.join(process.resourcesPath, 'build', 'tray-icon-macTemplate.png'),
    path.join(process.resourcesPath, 'tray-icon-macTemplate.png'),
    path.join(app.getAppPath(), 'build', 'tray-icon-macTemplate.png')
  ],
  win: [
    path.join(process.resourcesPath, 'build', 'icon.ico'),
    path.join(process.resourcesPath, 'icon.ico'),
    path.join(app.getAppPath(), 'build', 'icon.ico')
  ],
  png: [
    path.join(process.resourcesPath, 'build', 'tray-icon.png'),
    path.join(process.resourcesPath, 'tray-icon.png'),
    path.join(process.resourcesPath, 'build', 'icon.png'),
    path.join(process.resourcesPath, 'icon.png'),
    path.join(app.getAppPath(), 'build', 'icon.png')
  ]
}
const floatingSizes = {
  collapsed: { width: 360, height: 75 },
  expanded: { width: 360, height: 320 }
} as const
const trayWindowSize = { width: 430, height: 660 }
const TRAY_WINDOW_MIN_HEIGHT = 180
const TRAY_WINDOW_SCREEN_MARGIN = 8
const reportsWindowSize = { width: 1220, height: 860 }
const settingsWindowSize = { width: 700, height: 780 }
const meetingsWindowSize = { width: 1220, height: 860 }
const MAIN_LOG_MAX_BYTES = 2 * 1024 * 1024
const MAIN_LOG_ROTATIONS = 4
const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000
/** Opening the window asks again after an hour at the earliest. GitHub answers an address 60 times an hour. */
const UPDATE_OPEN_INTERVAL_MS = 60 * 60 * 1000
const DEFAULT_GITHUB_UPDATE_OWNER = RELEASE_OWNER
const DEFAULT_GITHUB_UPDATE_REPO = RELEASE_REPO
let publicMacCatalog: MacReleaseCatalog | null = null
let downloadStarted = false
const hasSingleInstanceLock = app.requestSingleInstanceLock()

if (!hasSingleInstanceLock) {
  isQuitting = true
  app.quit()
} else {
  app.on('second-instance', () => {
    if (trayWindow && !trayWindow.isDestroyed()) {
      showTrayWindow()
      return
    }
    trayOpenOnReady = true
    createTrayWindow()
  })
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

type UpdaterLike = {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  setFeedURL: (options: Record<string, unknown>) => void
  checkForUpdates: () => Promise<unknown>
  downloadUpdate: () => Promise<unknown>
  quitAndInstall: () => void
  on: (event: string, listener: (...args: unknown[]) => void) => void
}

type ThemeMode = 'dark' | 'oled' | 'liquid' | 'h4c37'
type TrayCloseReason = 'blur' | 'toggle' | 'open-main' | 'dismiss'

let updateCheckTimer: NodeJS.Timeout | null = null
let updaterConfigured = false
let latestUpdateState: AppUpdateState = { state: 'idle', currentVersion: app.getVersion() }
let appUpdater: UpdaterLike | null = null
let updateCheckInFlight: Promise<unknown | null> | null = null
let updateCheckedAt = 0
let updaterSetupPromise: Promise<void> | null = null
let requestedMainView: 'default' | 'sprints' = 'default'
const macNativeGlassWindowOptions: Partial<BrowserWindowConstructorOptions> =
  process.platform === 'darwin' ? { transparent: true, backgroundColor: '#00000000' } : {}

function configureMacNativeGlassWindow(window: BrowserWindow, options: { windowButtons?: boolean } = {}) {
  if (process.platform !== 'darwin') return
  try {
    window.setBackgroundColor('#00000000')
    window.setWindowButtonVisibility(Boolean(options.windowButtons))
  } catch (error) {
    logWarn('[native liquid glass] failed to configure transparent window', error)
  }
}

function enforceWindowedMode(window: BrowserWindow) {
  const leaveProhibitedMode = () => {
    setImmediate(() => {
      if (window.isDestroyed()) return
      if (window.isFullScreen()) window.setFullScreen(false)
      if (window.isMaximized()) window.unmaximize()
    })
  }
  try {
    window.setFullScreenable(false)
    window.setMaximizable(false)
  } catch (error) {
    logWarn('[window] could not disable fullscreen/maximize', error)
  }
  window.on('enter-full-screen', leaveProhibitedMode)
  window.on('maximize', leaveProhibitedMode)
}

function fitWindowSizeToDisplay(width: number, height: number, margin = 32) {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const maxWidth = Math.max(480, display.workArea.width - margin * 2)
  const maxHeight = Math.max(420, display.workArea.height - margin * 2)
  return {
    width: Math.min(width, maxWidth),
    height: Math.min(height, maxHeight)
  }
}

function normalizeChangelog(raw: unknown): string[] {
  if (!raw) return []
  if (typeof raw === 'string') {
    const decodeHtmlEntities = (value: string) =>
      value.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos|nbsp);/gi, (match, entity: string) => {
        const normalized = entity.toLowerCase()
        if (normalized === 'amp') return '&'
        if (normalized === 'lt') return '<'
        if (normalized === 'gt') return '>'
        if (normalized === 'quot') return '"'
        if (normalized === 'apos') return "'"
        if (normalized === 'nbsp') return ' '
        const radix = normalized.startsWith('#x') ? 16 : 10
        const numericValue = Number.parseInt(normalized.replace(/^#x?/, ''), radix)
        return Number.isFinite(numericValue) ? String.fromCodePoint(numericValue) : match
      })

    const plainText = decodeHtmlEntities(raw)
      .replace(/<\s*h[1-6]\b[^>]*>/gi, '\n# ')
      .replace(/<\s*li\b[^>]*>/gi, '\n- ')
      .replace(/<\s*(?:br|\/p|\/div|\/li|\/h[1-6])\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')

    return decodeHtmlEntities(plainText)
      .split(/\r?\n/)
      .map(line =>
        line
          .trim()
          .replace(/^[-*+]\s+/, '')
          .replace(/\[([^\]]+)]\([^\s)]+\)/g, '$1')
          .replace(/\*\*([^*]+)\*\*/g, '$1')
          .replace(/`([^`]+)`/g, '$1')
          .replace(/\s+/g, ' ')
      )
      .filter(line => Boolean(line) && !/^#{1,6}\s+/.test(line))
      .filter((line, index, lines) => lines.indexOf(line) === index)
      .slice(0, 12)
  }
  if (Array.isArray(raw)) {
    const collected = raw
      .map(item => {
        if (typeof item === 'string') return item
        if (item && typeof item === 'object') {
          const typed = item as { note?: unknown; version?: unknown }
          if (typeof typed.note === 'string') return typed.note
          if (typeof typed.version === 'string') return `Release ${typed.version}`
        }
        return ''
      })
      .filter(Boolean)
      .join('\n')
    return normalizeChangelog(collected)
  }
  return []
}

function formatUpdaterError(error: unknown): string {
  const raw = error instanceof Error ? error.message || String(error) : String(error)
  const compact = raw.replace(/\s+/g, ' ').trim()
  const withoutHeaders = compact.split(/\bHeaders:\b/i)[0]?.trim() ?? compact
  const redacted = redactLogText(withoutHeaders)

  if (process.platform === 'darwin' && /\b404\b/.test(redacted) && /latest-mac\.yml/i.test(redacted)) {
    return 'The automatic macOS update is unavailable for this release. Check its manual downloads.'
  }
  if (/releases\.atom/i.test(redacted) && /\b404\b/.test(redacted)) {
    return 'Update feed returned 404. Repository is likely private or no public release feed is available.'
  }
  if (/authentication token is correct/i.test(redacted) || /unauthorized|forbidden/i.test(redacted)) {
    return 'Update feed requires authentication. Configure a public update feed for end users.'
  }
  if (isMacSignatureValidationError(error)) {
    return 'This Mac installation uses an older incompatible signature. Install the full macOS update once; automatic updates will resume after the app is distributed with a consistent Developer ID signature.'
  }

  return redacted.length > 260 ? `${redacted.slice(0, 257)}...` : redacted
}

function isMacSignatureValidationError(error: unknown) {
  if (process.platform !== 'darwin') return false
  const message = error instanceof Error ? error.message : String(error)
  return (
    /code signature at url/i.test(message) ||
    /did not pass validation/i.test(message) ||
    /specified code requirement/i.test(message)
  )
}

function getManualMacInstallerUrl(version: string | undefined) {
  return officialMacInstaller(version, process.arch)
}

/** The updater of the app cannot bring this release, the full installer can. */
function needsFullInstaller(error: unknown) {
  return isMacSignatureValidationError(error) ||
    (Boolean(publicMacCatalog) && /latest-mac\.yml/i.test(String(error)) && /\b404\b/.test(String(error)))
}

function emitUpdaterError(error: unknown) {
  if (latestUpdateState.state === 'ready') return
  // Without a version that was found the link would lead to the public one, which can be older than this app.
  const manualInstallRequired = Boolean(latestUpdateState.version) && needsFullInstaller(error)
  emitUpdateState({
    state: 'error',
    message: formatUpdaterError(error),
    version: latestUpdateState.version,
    releaseDate: latestUpdateState.releaseDate,
    changelog: latestUpdateState.changelog,
    manualInstallRequired,
    manualInstallUrl: manualInstallRequired
      ? getManualMacInstallerUrl(latestUpdateState.version)
      : undefined
  })
}

function emitUpdateState(next: AppUpdateState) {
  const normalized: AppUpdateState = {
    ...next,
    currentVersion: app.getVersion()
  }
  latestUpdateState = normalized
  const targets = [
    trayWindow,
    reportsWindow,
    settingsWindow,
    meetingsWindow,
    floatingWindow
  ]
  for (const target of targets) {
    if (!target || target.isDestroyed()) continue
    target.webContents.send('app:updateState', normalized)
  }
}

function setUpdateDisabled(message: string) {
  updaterConfigured = false
  emitUpdateState({ state: 'disabled', message })
}

async function checkForUpdatesNow(byHand = false) {
  if (updateCheckInFlight) return updateCheckInFlight
  if (downloadStarted || latestUpdateState.state === 'downloading' || latestUpdateState.state === 'ready') return null
  if (latestUpdateState.manualInstallRequired && !publicMacCatalog) return null
  if (!updaterConfigured || !appUpdater) {
    if (latestUpdateState.state !== 'disabled') {
      setUpdateDisabled('Updates are not configured for this build.')
    }
    return null
  }
  const operation = (async () => {
    const prior = latestUpdateState
    let found: ReturnType<typeof announcementFor> | null = null
    updateCheckedAt = Date.now()
    try {
      // The version and the news that are shown stay while GitHub is asked.
      emitUpdateState({ ...prior, state: 'checking', message: undefined })
      if (publicMacCatalog) {
        const release = await publicMacCatalog.latest()
        found = announcementFor(release, app.getVersion(), macReleaseNotes(release.body, normalizeChangelog))
        if (!release.hasNativeChannel || found.state === 'idle' ||
          (prior.manualInstallRequired && release.version === prior.version)) {
          emitUpdateState(found)
          return release.version
        }
      }
      return await appUpdater!.checkForUpdates()
    } catch (error) {
      logError('[updater] check failed', error)
      if (found && needsFullInstaller(error)) emitUpdateState(found)
      // Nobody knows more than before. A press on "Check now" gets its answer, but not in the place of a version that waits.
      else if (prior.version || !byHand) emitUpdateState(prior)
      else emitUpdateState({ state: 'error', message: formatUpdaterError(error) })
      return null
    }
  })()
  updateCheckInFlight = operation
  try {
    return await operation
  } finally {
    if (updateCheckInFlight === operation) updateCheckInFlight = null
  }
}

async function checkForUpdatesOnOpen(source: string) {
  if (!app.isPackaged) return null
  if (
    latestUpdateState.state === 'available' ||
    latestUpdateState.state === 'downloading' ||
    latestUpdateState.state === 'ready' ||
    latestUpdateState.manualInstallRequired
  ) {
    return null
  }
  if (updaterSetupPromise) await updaterSetupPromise
  if (!updaterConfigured || !appUpdater) return null
  if (Math.abs(Date.now() - updateCheckedAt) < UPDATE_OPEN_INTERVAL_MS) return null
  logInfo('[updater] automatic check on open', source)
  return checkForUpdatesNow()
}

function isUpdater(value: unknown): value is UpdaterLike {
  return isRecord(value) &&
    typeof value.checkForUpdates === 'function' &&
    typeof value.downloadUpdate === 'function' &&
    typeof value.quitAndInstall === 'function' &&
    typeof value.setFeedURL === 'function' &&
    typeof value.on === 'function' &&
    typeof value.autoDownload === 'boolean' &&
    typeof value.autoInstallOnAppQuit === 'boolean'
}

async function ensureUpdaterLoaded() {
  if (appUpdater) return true
  const loadErrors: string[] = []
  const tryAttachUpdater = (mod: unknown): boolean => {
    if (!isRecord(mod)) return false
    const fallback = mod.default
    const updater = [mod.autoUpdater, isRecord(fallback) ? fallback.autoUpdater : undefined, fallback, mod].find(isUpdater)
    if (!updater) return false
    appUpdater = updater
    return true
  }

  try {
    const required = nodeRequire('electron-updater')
    if (tryAttachUpdater(required)) return true
    loadErrors.push('require() succeeded but no autoUpdater export found')
  } catch (error) {
    loadErrors.push(error instanceof Error ? error.message : String(error))
  }

  try {
    const imported = await import('electron-updater')
    if (tryAttachUpdater(imported)) return true
    loadErrors.push('import() succeeded but no autoUpdater export found')
  } catch (error) {
    loadErrors.push(error instanceof Error ? error.message : String(error))
  }

  const message = loadErrors.join(' | ')
  logWarn('[updater] module not available', message)
  setUpdateDisabled('Updater package missing or invalid export in this build.')
  return false
}

async function setupAutoUpdater() {
  if (!app.isPackaged) {
    setUpdateDisabled('Auto-update works in packaged builds only.')
    return
  }
  const hasUpdater = await ensureUpdaterLoaded()
  if (!hasUpdater || !appUpdater) return

  const feedUrl = process.env.HRS_UPDATE_FEED_URL?.trim()
  try {
    if (feedUrl) {
      appUpdater.setFeedURL({ provider: 'generic', url: feedUrl })
      updaterConfigured = true
      logInfo('[updater] using feed URL from HRS_UPDATE_FEED_URL')
    } else {
      const defaultConfigPath = path.join(process.resourcesPath, 'app-update.yml')
      if (fs.existsSync(defaultConfigPath)) {
        updaterConfigured = true
        if (process.platform === 'darwin') {
          try {
            const updaterRequire = createRequire(nodeRequire.resolve('electron-updater'))
            const config: unknown = updaterRequire('js-yaml').load(fs.readFileSync(defaultConfigPath, 'utf8'))
            if (usesPublicMacCatalog(process.platform, config)) publicMacCatalog = new MacReleaseCatalog(process.arch)
          } catch { logWarn('[updater] cannot identify the configured public Mac feed') }
        }
      } else {
        // Fallback: if packaged app lacks app-update.yml, use publish config from package.json.
        try {
          const packageJsonPath = path.join(app.getAppPath(), 'package.json')
          const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) as {
            build?: { publish?: Array<Record<string, unknown>> | Record<string, unknown> }
          }
          const publishRaw = pkg.build?.publish
          const publishList = Array.isArray(publishRaw)
            ? publishRaw
            : publishRaw
              ? [publishRaw]
              : []
          const first = publishList[0] ?? null
          const provider =
            first && typeof first.provider === 'string' ? first.provider.toLowerCase() : null
          if (provider === 'github') {
            const owner = typeof first.owner === 'string' ? first.owner : ''
            const repo = typeof first.repo === 'string' ? first.repo : ''
            if (owner && repo) {
              if (usesPublicMacCatalog(process.platform, first)) publicMacCatalog = new MacReleaseCatalog(process.arch)
              appUpdater.setFeedURL({ provider: 'github', owner, repo })
              updaterConfigured = true
              logInfo('[updater] using GitHub publish config fallback', `${owner}/${repo}`)
            }
          } else if (provider === 'generic') {
            const url = typeof first.url === 'string' ? first.url.trim() : ''
            if (url) {
              appUpdater.setFeedURL({ provider: 'generic', url })
              updaterConfigured = true
              logInfo('[updater] using generic publish config fallback')
            }
          }
        } catch (error) {
          logWarn('[updater] failed to read package publish config fallback', error)
        }
      }
      if (!updaterConfigured) {
        // Final fallback for this app: fixed GitHub repository updater feed.
        if (process.platform === 'darwin') publicMacCatalog = new MacReleaseCatalog(process.arch)
        appUpdater.setFeedURL({
          provider: 'github',
          owner: DEFAULT_GITHUB_UPDATE_OWNER,
          repo: DEFAULT_GITHUB_UPDATE_REPO
        })
        updaterConfigured = true
        logInfo(
          '[updater] using hardcoded GitHub fallback',
          `${DEFAULT_GITHUB_UPDATE_OWNER}/${DEFAULT_GITHUB_UPDATE_REPO}`
        )
      }
    }
  } catch (error) {
    const message = formatUpdaterError(error)
    logError('[updater] failed to configure updater', message)
    setUpdateDisabled(message)
    return
  }

  appUpdater.autoDownload = false
  appUpdater.autoInstallOnAppQuit = true

  appUpdater.on('checking-for-update', () => {
    emitUpdateState({ ...latestUpdateState, state: 'checking' })
  })
  appUpdater.on('update-available', (info: unknown) => {
    const typed = info as { version?: string; releaseDate?: string | Date; releaseNotes?: unknown }
    emitUpdateState({
      state: 'available',
      version: typed.version,
      releaseDate: typed.releaseDate ? String(typed.releaseDate) : undefined,
      changelog: normalizeChangelog(typed.releaseNotes)
    })
  })
  appUpdater.on('update-not-available', () => {
    emitUpdateState({ state: 'idle', message: 'You are up to date.' })
  })
  appUpdater.on('download-progress', (progress: unknown) => {
    const typed = progress as { percent?: number }
    const percent = typed.percent ?? 0
    emitUpdateState({
      state: 'downloading',
      version: latestUpdateState.version,
      releaseDate: latestUpdateState.releaseDate,
      changelog: latestUpdateState.changelog,
      percent,
      message: `${Math.round(percent)}% downloaded`
    })
  })
  appUpdater.on('update-downloaded', (info: unknown) => {
    const typed = info as { version?: string; releaseDate?: string | Date; releaseNotes?: unknown }
    const downloadedChangelog = normalizeChangelog(typed.releaseNotes)
    emitUpdateState({
      state: 'ready',
      version: typed.version ?? latestUpdateState.version,
      releaseDate: typed.releaseDate
        ? String(typed.releaseDate)
        : latestUpdateState.releaseDate,
      changelog:
        downloadedChangelog.length > 0 ? downloadedChangelog : latestUpdateState.changelog,
      message: 'Update ready. Restart to install.'
    })
  })
  appUpdater.on('error', error => {
    logError('[updater] runtime error', error)
    // A check that failed is answered where it was asked.
    if (!updateCheckInFlight) emitUpdaterError(error)
  })

  emitUpdateState({ state: 'idle', message: 'Ready to check for updates.' })
  void checkForUpdatesNow()
  updateCheckTimer = setInterval(() => {
    void checkForUpdatesNow()
  }, UPDATE_CHECK_INTERVAL_MS)
}

function getMainLogPaths(): string[] {
  const paths = new Set<string>()
  paths.add(path.join(app.getPath('temp'), 'hrs-desktop-main.log'))
  try {
    paths.add(path.join(app.getPath('userData'), 'logs', 'main.log'))
  } catch {}
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    paths.add(path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'logs', 'main.log'))
  }
  return Array.from(paths)
}

function rotateLogFileIfNeeded(logPath: string) {
  try {
    const stat = fs.statSync(logPath)
    if (stat.size < MAIN_LOG_MAX_BYTES) return
  } catch {
    return
  }

  for (let index = MAIN_LOG_ROTATIONS; index >= 1; index -= 1) {
    const src = `${logPath}.${index}`
    const dest = `${logPath}.${index + 1}`
    try {
      if (index === MAIN_LOG_ROTATIONS) {
        fs.rmSync(src, { force: true })
      } else if (fs.existsSync(src)) {
        fs.renameSync(src, dest)
      }
    } catch {}
  }

  try {
    if (fs.existsSync(logPath)) {
      fs.renameSync(logPath, `${logPath}.1`)
    }
  } catch {}
}

function redactLogText(input: string): string {
  let text = input

  // Redact credentials and auth-like key/value pairs.
  text = text.replace(
    /("?(?:authorization|cookie|set-cookie|x-api-key|api[_-]?key|token|password|passwd|secret|customauth|sessionid|csrftoken)"?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;}\]]+)/gi,
    '$1[REDACTED]'
  )

  // Redact bearer tokens.
  text = text.replace(/\b(Bearer)\s+[A-Za-z0-9\-._~+/]+=*/gi, '$1 [REDACTED]')

  // Redact sensitive query parameters.
  text = text.replace(
    /([?&](?:key|token|password|passwd|auth|authorization|cookie|session|apikey|api_key|customauth)=)[^&\s]+/gi,
    '$1[REDACTED]'
  )

  return text
}

function writeMainLog(level: 'INFO' | 'WARN' | 'ERROR', ...parts: unknown[]) {
  const timestamp = new Date().toISOString()
  const raw = parts
    .map(part =>
      typeof part === 'string'
        ? part
        : util.inspect(part, { depth: 4, breakLength: 120, compact: true })
    )
    .join(' ')
  const line = `[${timestamp}] [${level}] ${redactLogText(raw)}`
  for (const logPath of getMainLogPaths()) {
    try {
      fs.mkdirSync(path.dirname(logPath), { recursive: true })
      rotateLogFileIfNeeded(logPath)
      fs.appendFileSync(logPath, `${line}\n`)
    } catch {}
  }
}

function logInfo(...parts: unknown[]) {
  writeMainLog('INFO', ...parts)
  const safeLine = redactLogText(
    parts
      .map(part =>
        typeof part === 'string'
          ? part
          : util.inspect(part, { depth: 4, breakLength: 120, compact: true })
      )
      .join(' ')
  )
  console.log(safeLine)
}

function logWarn(...parts: unknown[]) {
  writeMainLog('WARN', ...parts)
  const safeLine = redactLogText(
    parts
      .map(part =>
        typeof part === 'string'
          ? part
          : util.inspect(part, { depth: 4, breakLength: 120, compact: true })
      )
      .join(' ')
  )
  console.warn(safeLine)
}

function logError(...parts: unknown[]) {
  writeMainLog('ERROR', ...parts)
  const safeLine = redactLogText(
    parts
      .map(part =>
        typeof part === 'string'
          ? part
          : util.inspect(part, { depth: 4, breakLength: 120, compact: true })
      )
      .join(' ')
  )
  console.error(safeLine)
}

process.on('uncaughtException', error => {
  logError('[process] uncaughtException', error)
})

process.on('unhandledRejection', reason => {
  logError('[process] unhandledRejection', reason)
})

function attachRendererLogging(window: BrowserWindow, label: string) {
  const contents = window.webContents
  contents.on('console-message', ({ level, message, lineNumber, sourceId }) => {
    logInfo(`[renderer:${label}]`, level, message, sourceId ? `${sourceId}:${lineNumber}` : '')
  })
  contents.on('did-fail-load', (_event, code, desc, url) => {
    logError(`[main] ${label} failed to load`, code, desc, url)
  })
  contents.on('did-finish-load', () => {
    logInfo(`[main] ${label} loaded`, contents.getURL())
  })
  contents.on('dom-ready', async () => {
    try {
      const info = await contents.executeJavaScript(
        `({
          href: location.href,
          hasRoot: Boolean(document.getElementById('root')),
          rootChildren: document.getElementById('root')?.childElementCount ?? -1
        })`,
        true
      )
      logInfo(`[main] ${label} dom-ready`, info)
    } catch (error) {
      logError(`[main] ${label} dom-ready probe failed`, error)
    }
  })
  contents.on('render-process-gone', (_event, details) => {
    logError(`[main] ${label} renderer gone`, details.reason)
    if (label !== 'tray' || window !== trayWindow || window.isDestroyed() || isQuitting) return
    if (!trayRecoveryAttempted) {
      trayRecoveryAttempted = true
      // Only reload the original Tray document. Do not replay IPC writes or
      // create a full-size window. The renderer restores its own saved draft.
      try { contents.reload(); return } catch { /* Stop below. */ }
    }
    trayRecoveryStopped = true
    window.hide()
    tray?.setToolTip('HRS Desktop stopped responding. Quit and reopen it to recover.')
  })
}

function applyDockIcon() {
  if (process.platform !== 'darwin') return
  if (!fs.existsSync(iconPath)) return
  try {
    app.dock?.setIcon(nativeImage.createFromPath(iconPath))
  } catch (error) {
    logWarn('[main] failed to set dock icon', error)
  }
}

function applyTrayOnlyMode() {
  if (process.platform !== 'darwin') return
  try {
    app.setActivationPolicy('accessory')
  } catch (error) {
    logWarn('[main] failed to set accessory activation policy', error)
  }
  try {
    app.dock?.hide()
  } catch (error) {
    logWarn('[main] failed to hide dock', error)
  }
}

function getTrayIcon() {
  const fallback = nativeImage.createEmpty()
  const isWin = process.platform === 'win32'
  const isMac = process.platform === 'darwin'
  const macTemplatePath = trayIconCandidates.macTemplate.find(candidate => fs.existsSync(candidate))
  const winPath = trayIconCandidates.win.find(candidate => fs.existsSync(candidate))
  const pngPath = trayIconCandidates.png.find(candidate => fs.existsSync(candidate))
  if (isMac && macTemplatePath) {
    const templateImage = nativeImage.createFromPath(macTemplatePath)
    if (!templateImage.isEmpty()) {
      templateImage.setTemplateImage(true)
      return templateImage
    }
  }
  const iconPath = pngPath ?? winPath
  let base = iconPath ? nativeImage.createFromPath(iconPath) : null
  if (!base || base.isEmpty()) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">
      <rect x="1" y="2" width="14" height="13" rx="3" fill="#1f7a8c"/>
      <rect x="1" y="2" width="14" height="4" rx="2" fill="#49c2d0"/>
      <rect x="4" y="8" width="3" height="3" rx="1" fill="#0b1a20"/>
      <rect x="9" y="8" width="3" height="3" rx="1" fill="#0b1a20"/>
    </svg>`
    const dataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
    base = nativeImage.createFromDataURL(dataUrl)
  }
  if (base.isEmpty()) return fallback
  if (isWin && winPath && !pngPath) {
    const test = nativeImage.createFromPath(winPath)
    if (!test.isEmpty()) {
      return winPath
    }
  }
  const size = isWin ? 16 : 18
  const image = base.resize({ width: size, height: size })
  if (isMac) image.setTemplateImage(true)
  return image
}

function restoreMainWindowFromFloating() {
  if (tray) showTrayWindow()
}

function getFloatingOptions() {
  return {
    width: floatingSizes.collapsed.width,
    height: floatingSizes.collapsed.height,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    minimizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    movable: true,
    frame: false,
    ...macNativeGlassWindowOptions,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      // SECURITY: Same security flags as main window
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      navigateOnDragDrop: false
    }
  } as const
}

function loadRendererWindow(
  window: BrowserWindow,
  mode: 'floating' | 'tray' | 'reports' | 'settings' | 'meetings'
) {
  const useFile =
    app.isPackaged || process.env.E2E_USE_FILE === '1' || process.env.HRS_E2E === '1'
  const devServerUrl = !useFile
    ? process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173/'
    : null
  const query: Record<string, string> | null =
    mode === 'floating'
      ? { floating: '1' }
      : mode === 'tray'
        ? { tray: '1', ...(!app.isPackaged && process.env.HRS_E2E_HIDDEN_SCREENS === '1' ? { hidden: 'shown' } : {}) }
        : mode === 'reports'
          ? { reports: '1' }
          : mode === 'settings'
            ? { settings: '1' }
            : mode === 'meetings'
              ? { meetings: '1' }
              : null
  if (devServerUrl) {
    const baseUrl = devServerUrl.endsWith('/') ? devServerUrl.slice(0, -1) : devServerUrl
    const url = query ? `${baseUrl}?${new URLSearchParams(query).toString()}` : baseUrl
    logInfo('[main] loading dev URL', url)
    window.loadURL(url)
    return
  }
  const indexPath = path.join(app.getAppPath(), 'dist-renderer', 'index.html')
  logInfo('[main] loading file', indexPath)
  window.loadFile(indexPath, query ? { query } : undefined)
}

function createFloatingWindow() {
  if (startInTray) {
    logWarn('[main] blocked detached floating window in tray-only mode')
    if (tray) showTrayWindow()
    return
  }
  if (floatingWindow) {
    floatingWindow.focus()
    return
  }
  floatingWindow = new BrowserWindow(getFloatingOptions())
  enforceWindowedMode(floatingWindow)
  configureMacNativeGlassWindow(floatingWindow)
  attachRendererLogging(floatingWindow, 'floating')
  floatingWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  floatingWindow.once('ready-to-show', () => {
    floatingWindow?.show()
  })
  floatingWindow.on('closed', () => {
    floatingWindow = null
    restoreMainWindowFromFloating()
  })
  loadRendererWindow(floatingWindow, 'floating')
}

function createTrayWindow() {
  if (trayWindow) return
  trayWindow = new BrowserWindow({
    width: trayWindowSize.width,
    height: trayWindowSize.height,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    frame: false,
    transparent: process.platform === 'darwin',
    show: false,
    backgroundColor: process.platform === 'darwin' ? '#00000000' : '#0e151b',
    hasShadow: true,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      navigateOnDragDrop: false
    }
  })
  enforceWindowedMode(trayWindow)
  configureMacNativeGlassWindow(trayWindow)
  applyTrayPinnedWindowBehavior()
  attachRendererLogging(trayWindow, 'tray')
  trayWindow.once('ready-to-show', () => {
    if (!trayOpenOnReady) return
    trayOpenOnReady = false
    showTrayWindow()
  })
  trayWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (mayOpen(url)) { void shell.openExternal(url).catch(() => logWarn('[ai] the browser did not open')); return { action: 'deny' } }
    try { logWarn('[security] blocked secondary window from tray', new URL(url).origin) }
    catch { logWarn('[security] blocked malformed secondary window from tray') }
    return { action: 'deny' }
  })
  trayWindow.webContents.on('will-navigate', (event, url) => {
    try {
      const target = new URL(url)
      const fileTray = target.protocol === 'file:' &&
        target.pathname.endsWith('/dist-renderer/index.html') &&
        target.searchParams.get('tray') === '1'
      const devOrigin = process.env.VITE_DEV_SERVER_URL
        ? new URL(process.env.VITE_DEV_SERVER_URL).origin : null
      const devTray = devOrigin !== null && target.origin === devOrigin &&
        target.searchParams.get('tray') === '1'
      if (fileTray || devTray) return
    } catch {}
    event.preventDefault()
    logWarn('[security] blocked navigation away from the Tray renderer')
  })
  trayWindow.on('blur', () => {
    const blurAt = Date.now()
    if (blurAt < traySuppressBlurUntil) {
      const waitMs = Math.max(0, traySuppressBlurUntil - blurAt) + 16
      setTimeout(() => {
        if (!trayWindow || !trayWindow.isVisible()) return
        if (!trayWindow.isFocused()) {
          beginHideTrayWindow('blur')
        }
      }, waitMs)
      return
    }
    beginHideTrayWindow('blur')
  })
  trayWindow.on('closed', () => {
    if (trayHideTimer) {
      clearTimeout(trayHideTimer)
      trayHideTimer = null
    }
    trayWindow = null
  })
  loadRendererWindow(trayWindow, 'tray')
}

function createDetachedWindow(
  mode: 'reports' | 'settings' | 'meetings',
  width: number,
  height: number,
  title: string
) {
  if (startInTray) {
    logWarn('[main] blocked detached application window in tray-only mode', mode)
    return null as unknown as BrowserWindow
  }
  const fittedSize = fitWindowSizeToDisplay(width, height)
  const window = new BrowserWindow({
    width: fittedSize.width,
    height: fittedSize.height,
    minWidth: Math.min(fittedSize.width, 640),
    minHeight: Math.min(fittedSize.height, 520),
    center: true,
    show: false,
    skipTaskbar: true,
    autoHideMenuBar: process.platform === 'win32',
    fullscreen: false,
    fullscreenable: false,
    maximizable: false,
    title,
    ...macNativeGlassWindowOptions,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      navigateOnDragDrop: false
    }
  })
  enforceWindowedMode(window)
  configureMacNativeGlassWindow(window, { windowButtons: true })
  attachRendererLogging(window, mode)
  window.once('ready-to-show', () => {
    window.show()
  })
  window.on('closed', () => {
    if (mode === 'reports') reportsWindow = null
    if (mode === 'settings') settingsWindow = null
    if (mode === 'meetings') meetingsWindow = null
  })
  loadRendererWindow(window, mode)
  return window
}

function openReportsWindow() {
  if (startInTray) { if (tray) showTrayWindow(); return }
  if (!reportsWindow || reportsWindow.isDestroyed()) {
    reportsWindow = createDetachedWindow(
      'reports',
      reportsWindowSize.width,
      reportsWindowSize.height,
      'HRS Reports'
    )
  }
  reportsWindow.show()
  if (reportsWindow.isMinimized()) reportsWindow.restore()
  reportsWindow.focus()
  void checkForUpdatesOnOpen('reports window')
}

function openSettingsWindow() {
  if (startInTray) { if (tray) showTrayWindow(); return }
  if (!settingsWindow || settingsWindow.isDestroyed()) {
    settingsWindow = createDetachedWindow(
      'settings',
      settingsWindowSize.width,
      settingsWindowSize.height,
      'HRS Settings'
    )
  }
  settingsWindow.show()
  if (settingsWindow.isMinimized()) settingsWindow.restore()
  settingsWindow.focus()
  void checkForUpdatesOnOpen('settings window')
}

function openMeetingsWindow() {
  if (startInTray) { if (tray) showTrayWindow(); return }
  if (!meetingsWindow || meetingsWindow.isDestroyed()) {
    meetingsWindow = createDetachedWindow(
      'meetings',
      meetingsWindowSize.width,
      meetingsWindowSize.height,
      'HRS Meetings'
    )
  }
  meetingsWindow.show()
  if (meetingsWindow.isMinimized()) meetingsWindow.restore()
  meetingsWindow.focus()
  void checkForUpdatesOnOpen('meetings window')
}

function getTrayWindowPosition() {
  if (!trayWindow || !tray) return null
  const trayBounds = tray.getBounds()
  const windowBounds = trayWindow.getBounds()
  const display = screen.getDisplayNearestPoint({ x: trayBounds.x, y: trayBounds.y })
  const workArea = display.workArea

  let x = Math.round(trayBounds.x + trayBounds.width / 2 - windowBounds.width / 2)
  let y = Math.round(trayBounds.y + trayBounds.height + 6)

  if (process.platform === 'win32') {
    y = Math.round(trayBounds.y - windowBounds.height - 6)
  }

  if (x + windowBounds.width > workArea.x + workArea.width) {
    x = workArea.x + workArea.width - windowBounds.width - 8
  }
  if (x < workArea.x) x = workArea.x + 8
  if (y + windowBounds.height > workArea.y + workArea.height) {
    y = workArea.y + workArea.height - windowBounds.height - 8
  }
  if (y < workArea.y) y = workArea.y + 8
  return { x, y }
}

function resizeTrayWindowToContent(requestedHeight: number) {
  if (!trayWindow || trayWindow.isDestroyed()) {
    return { height: 0, maxHeight: 0, constrained: false }
  }

  const trayBounds = tray?.getBounds()
  const display = trayBounds
    ? screen.getDisplayNearestPoint({ x: trayBounds.x, y: trayBounds.y })
    : screen.getDisplayMatching(trayWindow.getBounds())
  const maxHeight = Math.max(
    TRAY_WINDOW_MIN_HEIGHT,
    display.workArea.height - TRAY_WINDOW_SCREEN_MARGIN * 2
  )
  const normalizedHeight = Math.max(TRAY_WINDOW_MIN_HEIGHT, Math.ceil(requestedHeight))
  const height = Math.min(normalizedHeight, maxHeight)
  const currentBounds = trayWindow.getBounds()

  if (currentBounds.height !== height) {
    trayWindow.setSize(trayWindowSize.width, height, false)
    if (trayWindow.isVisible()) {
      const position = getTrayWindowPosition()
      if (position) trayWindow.setPosition(position.x, position.y, false)
    }
  }

  return {
    height,
    maxHeight,
    constrained: normalizedHeight > maxHeight
  }
}

function showTrayWindow(panel?: 'log') {
  if (!trayWindow || trayRecoveryStopped || trayWindow.isDestroyed() || trayWindow.webContents.isCrashed()) return
  if (trayHideTimer) {
    clearTimeout(trayHideTimer)
    trayHideTimer = null
  }
  traySuppressBlurUntil = Date.now() + 220
  const position = getTrayWindowPosition()
  if (position) {
    trayWindow.setPosition(position.x, position.y, false)
  }
  trayWindow.show()
  trayWindow.focus()
  trayWindow.webContents.send('app:trayOpened')
  if (panel) trayWindow.webContents.send('app:showLog')
  void checkForUpdatesOnOpen('tray')
}

function applyTrayPinnedWindowBehavior() {
  if (!trayWindow || trayWindow.isDestroyed()) return
  trayWindow.setAlwaysOnTop(true)
  if (process.platform === 'darwin') {
    trayWindow.setVisibleOnAllWorkspaces(trayPinned, { visibleOnFullScreen: trayPinned })
  }
}

function setTrayPinnedPreference(next: boolean) {
  trayPinned = next
  setPreferences({ trayPinned })
  applyTrayPinnedWindowBehavior()
  if (trayPinned) {
    if (trayHideTimer) {
      clearTimeout(trayHideTimer)
      trayHideTimer = null
    }
    trayWindow?.webContents.send('app:trayOpened')
  } else if (trayWindow?.isVisible() && !trayWindow.isFocused()) {
    beginHideTrayWindow('blur')
  }
  return trayPinned
}

/** The window for choosing or saving files takes the focus. The tray stays open behind it and gets the focus back. */
let trayHolds = 0
async function holdTray<T>(open: () => Promise<T>): Promise<T> {
  trayHolds += 1
  try { return await open() } finally {
    trayHolds -= 1
    if (trayWindow?.isVisible() && !trayWindow.isFocused()) trayWindow.focus()
  }
}

function beginHideTrayWindow(reason: TrayCloseReason = 'blur') {
  if (!trayWindow || !trayWindow.isVisible()) return
  if (reason === 'blur' && (trayPinned || trayHolds)) return
  if (trayHideTimer) {
    clearTimeout(trayHideTimer)
    trayHideTimer = null
  }
  trayWindow.webContents.send('app:trayClosing', reason)
  trayHideTimer = setTimeout(() => {
    trayHideTimer = null
    if (!trayWindow || !trayWindow.isVisible()) return
    if (reason === 'blur' && trayPinned) {
      trayWindow.webContents.send('app:trayOpened')
      return
    }
    if (reason === 'blur' && trayWindow.isFocused()) {
      trayWindow.webContents.send('app:trayOpened')
      return
    }
    trayWindow.hide()
  }, 140)
}

function toggleTrayWindow() {
  if (!trayWindow) {
    trayOpenOnReady = true
    createTrayWindow()
    return
  }
  if (!trayWindow) return
  if (trayWindow.isVisible()) {
    beginHideTrayWindow('toggle')
    return
  }
  showTrayWindow()
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    {
      label: 'Keep the window open',
      type: 'checkbox',
      checked: trayPinned,
      click: menuItem => {
        setTrayPinnedPreference(menuItem.checked)
      }
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true
        app.quit()
      }
    }
  ])
}

function createTray(): boolean {
  if (tray) return true
  try {
    const trayIcon = getTrayIcon()
    tray = new Tray(trayIcon)
    tray.setToolTip('HRS Desktop')
    tray.on('click', () => toggleTrayWindow())
    tray.on('right-click', () => {
      tray?.popUpContextMenu(buildTrayMenu())
    })
    // 'destroyed' is an optional lifecycle event, not a documented Tray input.
    // Keep the existing best-effort recovery through its EventEmitter base.
    const lifecycle: NodeJS.EventEmitter = tray
    lifecycle.on('destroyed', () => {
      tray = null
      if (!isQuitting) {
        setTimeout(() => {
          if (isQuitting || tray) return
          if (createTray()) {
            createTrayWindow()
            logInfo('[main] restored tray icon after it was destroyed')
          }
        }, 500)
      }
    })
    // Keep context menu on explicit right-click only.
    return true
  } catch (error) {
    tray = null
    logError('[main] failed to create tray', error)
    return false
  }
}

app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return
  logInfo('[main] app ready', `boot=${Date.now() - processBootAt}ms`)
  logInfo('[main] logging to', getMainLogPaths())
  try {
    if (migrateHrsCredentialFlowPreferences()) {
      logInfo('[auth] preserved HRS credentials and reset Auto-login for the corrected login flow')
    }
  } catch (error) {
    logWarn('[auth] could not apply the HRS credential-flow preference migration', error)
  }
  try {
    trayPinned = getPreferences().trayPinned
  } catch (error) {
    trayPinned = false
    logWarn('[main] could not load the tray pinned preference', error)
  }
  app.on('before-quit', () => {
    isQuitting = true
    logInfo('[main] before-quit')
  })
  if (startInTray) {
    applyTrayOnlyMode()
  } else {
    applyDockIcon()
  }
  const trayReady = createTray()
  logInfo('[main] tray init done', `tray=${trayReady}`, `elapsed=${Date.now() - processBootAt}ms`)
  // Employees and employee hour reports are manager-only. hrs.ts fails closed and reports its
  // own manager-only error instead of the Sprint Board wording.
  registerHrsIpc(openLoginWindow, closeActiveLoginWindow, requireSupabaseManager)
  registerSmartLogIpc(() => trayWindow?.webContents)
  registerAiIpc(() => trayWindow?.webContents, () => showTrayWindow())
  registerMailIpc(() => trayWindow?.webContents)
  registerJiraIpc()
  registerPreferencesIpc()
  registerExportIpc(holdTray)
  registerDownloadsIpc(holdTray)
  registerNotificationIpc(() => (trayWindow ? showTrayWindow('log') : toggleTrayWindow()))
  registerMeetingsIpc()
  registerAgendaIpc()
  registerProjectManagementIpc()
  registerSupabaseIpc()
  registerSlackIpc()
  registerIsraeliHolidaysIpc()
  registerIntegrationAttachmentsIpc(holdTray)
  if (damagedFiles().length) logWarn('[settings] damaged files begin anew, the old ones are kept as', damagedFiles())
  updaterSetupPromise = setupAutoUpdater()
  ipcMain.handle('app:getTrayPinned', () => trayPinned)
  ipcMain.handle('app:setTrayPinned', (_event, pinned: unknown) => {
    if (typeof pinned !== 'boolean') {
      throw new Error('Invalid app:setTrayPinned payload')
    }
    return setTrayPinnedPreference(pinned)
  })
  ipcMain.handle('app:dismissTray', () => {
    beginHideTrayWindow('dismiss')
    return true
  })
  ipcMain.handle('app:resizeTrayToContent', (_event, requestedHeight: unknown) => {
    if (
      typeof requestedHeight !== 'number' ||
      !Number.isFinite(requestedHeight) ||
      requestedHeight <= 0 ||
      requestedHeight > 20_000
    ) {
      throw new Error('Invalid app:resizeTrayToContent payload')
    }
    return resizeTrayWindowToContent(requestedHeight)
  })
  ipcMain.handle('app:openMainWindow', () => {
    requestedMainView = 'default'
    if (!tray) return false
    showTrayWindow()
    return true
  })
  ipcMain.handle('app:openReportsWindow', () => {
    if (startInTray) { if (tray) showTrayWindow(); return false }
    openReportsWindow()
    return true
  })
  ipcMain.handle('app:openSettingsWindow', () => {
    if (startInTray) { if (tray) showTrayWindow(); return false }
    openSettingsWindow()
    return true
  })
  ipcMain.handle('app:openMeetingsWindow', () => {
    if (startInTray) { if (tray) showTrayWindow(); return false }
    openMeetingsWindow()
    return true
  })
  ipcMain.handle('app:openSprintWindow', () => false)
  ipcMain.handle('app:closeSprintWindow', () => {
    requestedMainView = 'default'
    return true
  })
  ipcMain.handle('app:getRequestedMainView', () => requestedMainView)
  ipcMain.handle('app:openFloatingTimer', () => {
    if (startInTray) { if (tray) showTrayWindow(); return false }
    createFloatingWindow()
    return true
  })
  ipcMain.handle('app:closeFloatingTimer', () => {
    if (floatingWindow) floatingWindow.close()
    return true
  })
  ipcMain.handle('app:setFloatingCollapsed', (_event, collapsed: boolean) => {
    if (typeof collapsed !== 'boolean') {
      throw new Error('Invalid app:setFloatingCollapsed payload')
    }
    if (!floatingWindow) return false
    const size = collapsed ? floatingSizes.collapsed : floatingSizes.expanded
    floatingWindow.setSize(size.width, size.height, false)
    return true
  })
  ipcMain.handle('app:setNativeThemeMode', (_event, mode: ThemeMode) => {
    if (mode !== 'dark' && mode !== 'oled' && mode !== 'liquid' && mode !== 'h4c37') {
      throw new Error('Invalid app:setNativeThemeMode payload')
    }
    return {
      nativeLiquidGlass: process.platform === 'darwin',
      supported:
        process.platform === 'darwin' &&
        supportsLiquidGlass()
    }
  })
  ipcMain.handle('app:getVersion', () => app.getVersion())
  ipcMain.handle('app:getUpdateState', () => latestUpdateState)
  ipcMain.handle('app:checkForUpdates', async () => {
    const result = await checkForUpdatesNow(true)
    return Boolean(result)
  })
  ipcMain.handle('app:downloadUpdate', async () => {
    if (downloadStarted || latestUpdateState.state !== 'available' || latestUpdateState.manualInstallRequired) return false
    if (!updaterConfigured || !appUpdater) {
      setUpdateDisabled('Updates are not configured for this build.')
      return false
    }
    try {
      downloadStarted = true
      await appUpdater.downloadUpdate()
      return true
    } catch (error) {
      emitUpdaterError(error)
      return false
    } finally {
      downloadStarted = false
    }
  })
  ipcMain.handle('app:installUpdate', async () => {
    if (latestUpdateState.state !== 'ready') return false
    if (!updaterConfigured || !appUpdater) {
      setUpdateDisabled('Updates are not configured for this build.')
      return false
    }
    setImmediate(() => {
      appUpdater?.quitAndInstall()
    })
    return true
  })
  ipcMain.handle('app:openManualUpdateInstaller', async () => {
    if (!latestUpdateState.manualInstallRequired || process.platform !== 'darwin') return false
    const url = latestUpdateState.manualInstallUrl || getManualMacInstallerUrl(latestUpdateState.version)
    if (!safeMacReleaseLink(url, latestUpdateState.version, process.arch)) return false
    await shell.openExternal(url)
    return true
  })
  if (startInTray && trayReady) {
    logInfo('[main] starting in tray-only mode (main window lazy)')
    // Show tray panel once on startup so users see the app immediately.
    trayOpenOnReady = true
    createTrayWindow()
  } else {
    logError('[main] tray initialization failed; refusing to open the large Main window')
  }
})

app.on('window-all-closed', () => {
  logInfo('[main] window-all-closed', `tray=${Boolean(tray)}`, `isQuitting=${isQuitting}`)
  if (tray && !isQuitting) return
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  if (updateCheckTimer) {
    clearInterval(updateCheckTimer)
    updateCheckTimer = null
  }
})

/* =========================
   LOGIN FLOW (COOKIE BASED)
   ========================= */

type LoginOptions = {
  username?: string
  password?: string
  autoSubmit?: boolean
}

function closeActiveLoginWindow() {
  if (!activeLoginWindow || activeLoginWindow.isDestroyed()) {
    activeLoginWindow = null
    return
  }
  try {
    activeLoginWindow.close()
  } catch (error) {
    logWarn('[auth] failed to close active login window', error)
  } finally {
    activeLoginWindow = null
  }
}

async function openLoginWindow(options: LoginOptions = {}): Promise<boolean> {
  if (activeLoginPromise) {
    if (!options.autoSubmit && activeLoginWindow && !activeLoginWindow.isDestroyed()) {
      activeLoginWindow.show()
      activeLoginWindow.focus()
    }
    // Somebody types in the window. Nothing is sent to the phone, so nobody is told to look there.
    if (options.autoSubmit && !activeAutoLogin) throw new Error('absent')
    return options.autoSubmit && activeAutoLogin ? activeAutoLogin : activeLoginPromise
  }

  // A refused password ends the automatic sign-in at once, while its window stays open for signing in by hand.
  let refuse = () => {}
  const refused = new Promise<never>((_resolve, reject) => {
    refuse = () => reject(new Error('refused'))
  })
  const loginPromise = new Promise<boolean>((resolve, reject) => {
    const loginSession = session.fromPartition('persist:hrs')

    const { username, password, autoSubmit } = options
    const shouldAutoLogin = Boolean(autoSubmit && username && password)
    const fittedSize = fitWindowSizeToDisplay(900, 700)
    const loginWindow = new BrowserWindow({
      width: fittedSize.width,
      height: fittedSize.height,
      center: true,
      fullscreen: false,
      fullscreenable: false,
      maximizable: false,
      show: !shouldAutoLogin,
      modal: !shouldAutoLogin,
      icon: fs.existsSync(iconPath) ? iconPath : undefined,
      webPreferences: {
        session: loginSession,
        // SECURITY: keep login renderer isolated as well.
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInWorker: false,
        nodeIntegrationInSubFrames: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false
      }
    })
    enforceWindowedMode(loginWindow)
    activeLoginWindow = loginWindow

    logInfo('[auth] opening login window')

    let resolved = false
    let autoShowTimer: NodeJS.Timeout | null = null
    let autoLoginTimeout: NodeJS.Timeout | null = null
    let submittedAt = 0
    let handedOver = false
    let pageStatus = 0
    let isAuthenticatedAdminPage = false
    let sessionCookieCheckInFlight = false

    // The tray waits for the automatic sign-in without a button of its own, so every way out of it ends here.
    const giveUp = (reason: LoginEnd) => {
      if (!shouldAutoLogin || resolved || loginWindow.isDestroyed()) return
      // Once the form was sent, a request may be on the phone although HRS does not answer any more.
      const why = reason === 'away' && submittedAt ? 'cut' : reason
      logWarn('[auth] automatic HRS login ended:', why)
      reject(new Error(why))
      loginWindow.close()
    }
    const giveUpAfter = (ms: number, why: LoginEnd) => {
      if (autoLoginTimeout) clearTimeout(autoLoginTimeout)
      autoLoginTimeout = setTimeout(() => giveUp(why), ms)
    }

    const showInteractiveLogin = () => {
      if (autoShowTimer) {
        clearTimeout(autoShowTimer)
        autoShowTimer = null
      }
      if (autoLoginTimeout) {
        clearTimeout(autoLoginTimeout)
        autoLoginTimeout = null
      }
      if (!loginWindow.isDestroyed()) {
        loginWindow.show()
        loginWindow.focus()
      }
    }

    const resolveWhenSessionCookieIsReady = async () => {
      if (resolved || sessionCookieCheckInFlight) return
      sessionCookieCheckInFlight = true
      try {
        for (let attempt = 0; attempt < 20; attempt += 1) {
          if (loginWindow.isDestroyed()) return
          const cookies = await loginSession.cookies.get({
            domain: 'hrs.comm-it.co.il'
          })
          if (cookies.some(cookie => cookie.name === 'sessionid')) {
            resolved = true
            if (autoShowTimer) clearTimeout(autoShowTimer)
            if (autoLoginTimeout) clearTimeout(autoLoginTimeout)
            loginWindow.close()
            resolve(true)
            return
          }
          await new Promise<void>(cookieWaitResolve => setTimeout(cookieWaitResolve, 250))
        }
        logInfo('[auth] reached admin without session cookie yet; waiting for another navigation')
      } catch (error) {
        logWarn('[auth] failed while checking for the HRS session cookie', error)
      } finally {
        sessionCookieCheckInFlight = false
      }
    }

    const tryAutoLogin = async () => {
      if (!shouldAutoLogin || handedOver) return
      if (pageStatus >= 500) {
        giveUp('away')
        return
      }
      // Noted before the form is sent, so that a page that comes back at once is never answered with a second request.
      const sent = submittedAt > 0
      if (!sent) {
        submittedAt = Date.now()
        giveUpAfter(150000, 'late')
      }
      let page: 'sent' | 'form' | 'other' | 'empty' = 'other'
      try {
        page = await loginWindow.webContents.executeJavaScript(
          `(() => {
            if (location.origin !== 'https://hrs.comm-it.co.il' || !location.pathname.startsWith('/admin/login/')) return 'other';
            const userInput = document.querySelector('input[name="username"], #id_username');
            const passInput = document.querySelector('input[name="password"], #id_password');
            if (!userInput || !passInput || !userInput.form || userInput.form !== passInput.form ||
                new URL(userInput.form.action, location.href).origin !== location.origin)
              return document.querySelector('input:not([type="hidden"]), select, textarea, button, iframe') ? 'other' : 'empty';
            if (${sent}) return 'form';
            userInput.value = ${JSON.stringify(username ?? '')};
            passInput.value = ${JSON.stringify(password ?? '')};
            const form = userInput.form || document.querySelector('form#login-form') || document.querySelector('form');
            form.submit();
            return 'sent';
          })()`,
          true
        )
        if (!sent && page !== 'sent') submittedAt = 0
      } catch (error) {
        logWarn('[auth] automatic HRS form submission failed; switching to manual entry', error)
      }
      if (resolved || loginWindow.isDestroyed()) return
      if (page === 'sent') {
        autoShowTimer = setTimeout(() => {
          if (!resolved) {
            loginWindow.show()
          }
        }, 12000)
        return
      }
      if (page === 'empty' && !submittedAt) {
        giveUp('away')
        return
      }
      if (page === 'form') {
        // A wrong password is refused at once. Later it was the phone: the request was declined or has run out.
        if (Date.now() - submittedAt > 20000) {
          giveUp('late')
          return
        }
        logWarn('[auth] HRS refused the saved login; switching to manual entry')
        handedOver = true
        showInteractiveLogin()
        refuse()
        return
      }
      logWarn('[auth] HRS needs a person to go on with the login; switching to manual entry')
      handedOver = page !== 'empty'
      showInteractiveLogin()
      giveUpAfter(150000, submittedAt ? 'late' : 'closed')
    }

    loginWindow.webContents.on('did-navigate', (_e, url, status) => {
      logInfo('[auth] navigated')
      pageStatus = status
      // HRS has answered. Everything that belongs to its page may take longer to come.
      if (shouldAutoLogin && !submittedAt && !handedOver) giveUpAfter(150000, 'away')

      try {
        const parsedUrl = new URL(url)
        isAuthenticatedAdminPage =
          parsedUrl.origin === 'https://hrs.comm-it.co.il' &&
          parsedUrl.pathname.startsWith('/admin/') &&
          !parsedUrl.pathname.startsWith('/admin/login/')
      } catch {
        isAuthenticatedAdminPage = false
      }

      if (isAuthenticatedAdminPage) {
        void resolveWhenSessionCookieIsReady()
      }
    })

    loginWindow.webContents.on('did-finish-load', () => {
      const url = loginWindow.webContents.getURL()
      // Any other page, such as the one of the phone approval, goes on by itself once the form was sent.
      if (url.startsWith('https://hrs.comm-it.co.il/admin/login/') ||
          (!isAuthenticatedAdminPage && (!submittedAt || pageStatus >= 500))) {
        void tryAutoLogin()
      }
    })

    loginWindow.webContents.on('did-fail-load', (_e, code, _text, _url, isMainFrame) => {
      // -3: this page was left for another one before it was complete.
      if (isMainFrame && code !== -3 && !handedOver) giveUp('away')
    })

    // Nothing was sent to the phone yet. The first page has to come before anybody is asked to look there.
    if (shouldAutoLogin) giveUpAfter(30000, 'away')

    loginWindow.loadURL(
      'https://hrs.comm-it.co.il/admin/login/?next=/admin/'
    ).catch(() => {}) // told by did-fail-load

    loginWindow.on('closed', () => {
      if (activeLoginWindow === loginWindow) {
        activeLoginWindow = null
      }
      if (autoShowTimer) clearTimeout(autoShowTimer)
      if (autoLoginTimeout) clearTimeout(autoLoginTimeout)
      if (!resolved) {
        reject(new Error('Login cancelled'))
      }
    })
  })
  activeLoginPromise = loginPromise
  activeAutoLogin = options.autoSubmit ? Promise.race([loginPromise, refused]) : null
  void loginPromise
    .finally(() => {
      if (activeLoginPromise === loginPromise) activeLoginPromise = null
    })
    .catch(() => {})
  return activeAutoLogin ?? loginPromise
}
