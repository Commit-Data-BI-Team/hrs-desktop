import { Notification, ipcMain } from 'electron'
import {
  validateEnum,
  validateExactObject,
  validateStringLength
} from '../utils/validation'

/** The last ones that can be pressed, also later in the list of the system. Without a reference they are cleaned up, and nobody
    hears the press. */
const pressable: Notification[] = []

export function registerNotificationIpc(showLog?: () => void) {
  ipcMain.handle('app:notify', async (_event, payload: { title: string; body: string; open?: 'log' }) => {
    if (!Notification.isSupported()) return false
    const safe = validateExactObject<{ title?: unknown; body?: unknown; open?: unknown }>(
      payload ?? {},
      ['title', 'body', 'open'],
      'notification payload'
    )
    const title = validateStringLength(safe.title, 1, 120)
    const body = validateStringLength(safe.body, 1, 2000)
    const open = safe.open === undefined ? null : validateEnum(safe.open, ['log'])
    return new Promise<boolean>(resolve => {
      const notification = new Notification({ title, body })
      if (open) {
        notification.on('click', () => showLog?.())
        pressable.push(notification)
        if (pressable.length > 3) pressable.shift()
      }
      const finish = (shown: boolean) => {
        clearTimeout(timer)
        resolve(shown)
      }
      const timer = setTimeout(() => finish(false), 10_000)
      notification.once('show', () => finish(true))
      notification.once('failed', () => finish(false))
      try { notification.show() } catch { finish(false) }
    })
  })
}
