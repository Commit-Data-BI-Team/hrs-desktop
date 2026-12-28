import { renameSync } from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import Store from 'electron-store'

/** The settings files that could not be read at this start: what they hold, in words, and the name of the old file. */
const damaged: Array<{ what: string; file: string }> = []
export const damagedSettings = () => [...new Set(damaged.map(({ what }) => what))]
export const damagedFiles = () => damaged.map(({ file }) => file)
export const damageSeen = () => { damaged.length = 0 }

/** A file with settings. After a crash it can be empty or cut off, and electron-store then stops the whole start of the app.
    Such a file is kept under another name, its settings begin anew, and the window says so. */
export function settingsStore<T extends Record<string, any>>(name: string, what: string): Store<T> {
  try {
    return new Store<T>({ name })
  } catch (error) {
    // A file that is locked or may not be read is not damaged.
    if (!(error instanceof Error) || error.name !== 'SyntaxError') throw error
    const now = name + '.json', kept = `${name}.damaged-${new Date().toISOString().slice(0, 19).replace(/\D/g, '-')}.json`
    let moved = true
    try { renameSync(path.join(app.getPath('userData'), now), path.join(app.getPath('userData'), kept)) } catch { moved = false }
    damaged.push({ what, file: moved ? kept : now })
    // Windows moves no file that another program holds. It then stays where it is until these settings are saved again.
    return new Store<T>({ name, clearInvalidConfig: !moved })
  }
}
