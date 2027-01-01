import { app, ipcMain, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { validateExactObject, validateStringLength } from '../utils/validation'
import { saveDialog, type Hold } from './export'

// The Excel files of Botti. The page names no folder and no path: a file goes into the Downloads of the person, or to where the window for
// saving says, and only what was saved here since the app was started can be opened from the page.

const saved = new Map<string, string>()
const NAME = /^(?![.\s])(?!(?:con|prn|aux|nul|com\d|lpt\d)\.)[^<>:"/\\|?*\u0000-\u001f]{1,120}\.xlsx$/i, FREE = 200
/** An xlsx is a zip. */
const ZIP = Buffer.from('PK\u0003\u0004')

/** A file that is there already is never touched: the new one is "December 2026 (2).xlsx". */
async function writeFree(folder: string, name: string, data: Buffer): Promise<string> {
  const { name: title, ext } = path.parse(name)
  for (let n = 1; n <= FREE; n++) {
    const file = path.join(folder, n > 1 ? `${title} (${n})${ext}` : name)
    try {
      await fs.writeFile(file, data, { flag: 'wx' })
      return file
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
      // The disk can be full in the middle of it.
      await fs.rm(file, { force: true }).catch(() => {})
      throw error
    }
  }
  throw new Error('No free name')
}

export function registerDownloadsIpc(hold: Hold = open => open()) {
  ipcMain.handle('app:saveDownload', async (_event, payload: unknown) => {
    const safe = validateExactObject<{ name?: unknown; content?: unknown; choose?: unknown }>(payload ?? {}, ['name', 'content', 'choose'], 'saveDownload payload')
    const name = validateStringLength(safe.name, 6, 125), content = validateStringLength(safe.content, 1, 8_000_000)
    if (!NAME.test(name)) throw new Error('Invalid file name')
    const data = Buffer.from(content, 'base64')
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(content) || !data.subarray(0, 4).equals(ZIP)) throw new Error('Invalid file')
    let file: string
    if (safe.choose === true) {
      const { canceled, filePath } = await saveDialog({ defaultPath: name, filters: [{ name: 'Excel', extensions: ['xlsx'] }] }, hold)
      if (canceled || !filePath) return null
      file = /\.xlsx$/i.test(filePath) ? filePath : `${filePath}.xlsx`
      await fs.writeFile(file, data)
    } else file = await writeFree(app.getPath('downloads'), name, data)
    const id = randomUUID()
    saved.set(id, file)
    return { id, name: path.basename(file) }
  })

  /** false: it is not there any more. Where no program opens it, the folder shows it at least. */
  ipcMain.handle('app:openDownload', async (_event, id: unknown, where: unknown) => {
    const file = typeof id === 'string' ? saved.get(id) : undefined
    if (!file || !(await fs.stat(file).then(stat => stat.isFile(), () => false))) return false
    if (where === 'folder' || (await shell.openPath(file))) shell.showItemInFolder(file)
    return true
  })
}
