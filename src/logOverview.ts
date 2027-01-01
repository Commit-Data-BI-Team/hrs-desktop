import dayjs from 'dayjs'
import { isWeb } from './shell'

// The short words of the two boxes on the Log screen. Pure, so every state of a calendar sync can be tested.
export type SyncPhase = 'idle' | 'init' | 'auth' | 'query' | 'finalize' | 'done' | 'error'
export type DuoMethod = 'push' | 'call' | 'passcode'
/** 'choose': Microsoft waits for a choice. A method: Duo confirmed that request and waits for the user. */
export type DuoState = 'choose' | DuoMethod | null

/** The step a running sync is in. It has to fit in one line of half the window. `sending`: the choice is on its way. */
export function syncStep(phase: SyncPhase, duo: DuoState, sending: DuoMethod | null = null) {
  if (duo === 'choose' && sending === 'push') return '2/4 Sending the push'
  if (duo === 'choose' && sending === 'call') return '2/4 Asking for the call'
  if (duo === 'choose' && sending === 'passcode') return '2/4 Checking the passcode'
  if (duo === 'choose') return '2/4 Duo approval needed'
  if (duo === 'push') return '2/4 Approve on your phone'
  if (duo === 'call') return '2/4 Answer the phone call'
  if (duo === 'passcode') return '2/4 Passcode accepted'
  if (phase === 'init') return '1/4 Opening the browser'
  if (phase === 'auth') return '2/4 Signing in to Microsoft'
  if (phase === 'query') return '3/4 Getting the meetings'
  if (phase === 'finalize') return '4/4 Building the list'
  return 'Syncing meetings'
}

/** What the user has to do now, or nothing. `progress`: the last line of the calendar script. */
export function syncHint(duo: DuoState, sending: DuoMethod | null = null, progress: string | null = null) {
  if (duo === 'choose') return sending ? '' : 'Continue below'
  // After half a minute it says that an approval still counts.
  const left = /approval.*\((\d+)s remaining\)/i.exec(progress ?? '')
  if (left && Number(left[1]) <= 45 && (duo === 'push' || duo === 'call')) return 'Still waiting for approval'
  // Microsoft and Duo can also ask in a window of their own. Nobody but the person answers there.
  if (/answer in its window/i.test(progress ?? '')) return 'Answer in the browser window'
  if (duo === 'push') return 'Open Duo Mobile now'
  if (duo === 'call') return 'Answer the call'
  return ''
}

/** "Synced 22:42" today, with the date on other days and only the date in another year. */
export function syncedLabel(updatedAt: string, now: number) {
  const time = dayjs(updatedAt)
  if (!time.isValid()) return 'Synced'
  const today = dayjs(now)
  return `Synced ${time.format(time.isSame(today, 'day') ? 'HH:mm' : time.isSame(today, 'year') ? 'D MMM HH:mm' : 'D MMM YYYY')}`
}

/** `access`: the saved Microsoft sign-in in Settings, Calendar is the place to look. */
export type SyncProblem = { text: string; access: boolean }

const PROBLEMS: Array<[RegExp, string, 'access'?]> = [
  [/rejected the saved username or password/i, 'Microsoft did not accept the saved user name or password. Save the current ones in Settings, then sync again.', 'access'],
  [/could not find the saved account/i, 'Microsoft does not know the saved user name. Correct it in Settings, then sync again.', 'access'],
  [/calendar of another account/i, 'Microsoft opened the calendar of somebody else. Check the user name in Settings, then sync again.', 'access'],
  [/password has expired/i, 'Your Microsoft password has expired. Change it at Microsoft, save the new one in Settings, then sync again.', 'access'],
  [/account is locked/i, 'Microsoft has locked this account. Unlock it, then sync again.'],
  [/too many attempts/i, 'There were too many sign-in attempts. Wait a few minutes, check the saved password, then sync again.', 'access'],
  [/organizational access policy/i, 'Your organization does not allow this sign-in. Ask your IT team.'],
  [/asks for your permission/i, 'Microsoft asks for your permission first. Sign in to Graph Explorer in your browser and accept it, then sync again.'],
  [/approval of an administrator/i, 'Your organization has to allow this first. Ask your IT team.'],
  [/authentication could not be completed|graph access token/i, 'The Microsoft sign-in did not finish. Check the saved sign-in, then try again and approve it in Duo.', 'access'],
  [/request was denied/i, 'The sign-in was declined in Duo. Try again and approve it.'],
  [/rejected the passcode/i, 'Duo did not accept the passcode. Take a new one from Duo Mobile and try again.'],
  [/numeric (?:duo )?passcode/i, 'Enter the numeric passcode shown in Duo Mobile.'],
  [/(?:button|option) is not available on the sign-in page/i, 'This Duo choice is not available. Try again and choose another one.'],
  [/could not deliver the verification|did not confirm that the verification/i, 'Duo could not reach your phone. Try again, or choose the phone call.'],
  [/duo was approved, but/i, 'You approved the sign-in, but Microsoft did not finish it. Try again.'],
  [/duo (?:login window expired|verification timed out|verification choice was not received)|(?:no pending|no longer accepting a) duo/i, 'The sign-in was not approved in time. Try again.'],
  [/select the duo verification method/i, 'Your choice was not sent. Choose again.'],
  [/offline copy could not be saved/i, 'The meetings are here, but they could not be kept for offline use.'],
  [/sync timed out/i, 'The sync took too long and was stopped. Try again.'],
  [/no longer (?:accepting input|available)/i, 'The sync stopped before it was done. Try again.'],
  [/already running/i, 'The last sync is still closing. Try again in a few seconds.'],
  [/supported 5000 events|25 MB/i, 'This month has too many meetings to load.'],
  [/calendar request failed \((\d+)\)/i, 'Microsoft did not send the calendar (error $1). Try again later.'],
  [/invalid (?:calendar page|meetings)|calendar (?:continuation|pagination)|none had usable dates/i, 'The calendar that Microsoft sent could not be read. Try again.'],
  [/ERR_INTERNET|ERR_NAME|ERR_NETWORK|getaddrinfo|ConnectionError|Max retries|network or proxy|matching distribution/i, 'There is no connection to Microsoft. Check your internet and try again.'],
  [/chrome|webdriver|selenium|graph explorer/i, `The browser that reads the calendar did not finish. Check that Google Chrome is installed${isWeb ? ' on the computer' : ''}, then try again.`],
  [/calendar runtime|python|\bpip\b|\bspawn\b/i, 'The part of HRS Desktop that reads the calendar did not start. Install HRS Desktop again, then try again.']
]

/** A failed sync in plain words. Stopping it yourself is not a problem. */
export function syncProblem(error: string | null): SyncProblem | null {
  const message = (error ?? '').replace(/^(?:Error invoking remote method '[^']*': )?(?:Error: )*/, '').trim()
  if (!message || /^meeting sync cancelled/i.test(message)) return null
  for (const [pattern, text, place] of PROBLEMS) {
    const match = pattern.exec(message)
    if (match) return { text: text.replace('$1', match[1] ?? ''), access: place === 'access' }
  }
  return { text: message.length > 200 ? `${message.slice(0, 199).trimEnd()}…` : message, access: false }
}
