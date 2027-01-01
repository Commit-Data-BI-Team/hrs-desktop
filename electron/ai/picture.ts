import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { app, nativeImage } from 'electron'
import { turnOf, type Chosen } from './papers'

// A JPEG of a picture that no engine takes, such as the HEIC of an iPhone, of one that is too large, and of a photo that lies on its side.

/** No engine looks at more, across or down. */
const SIDE = 2400
/** The small pictures of Windows are never larger: https://learn.microsoft.com/en-us/windows/win32/api/thumbcache/nf-thumbcache-ithumbnailcache-getthumbnail */
const SMALL = 1024
const run = promisify(execFile)
/** A tool of macOS. The small pictures of its folders are no help: they are stretched into the size that was asked for, and of a large file only the icon comes. */
const sips = (...words: string[]) => run('/usr/bin/sips', words, { timeout: 30_000 })

/** The same points, standing upright and on white. turn: how the picture lies, as a photo says it. Each point is 4 bytes, the last of them how much covers what is behind it. */
export function upright(points: Buffer, width: number, height: number, turn: number) {
  const from = new Uint32Array(new Uint8Array(points).buffer), made = new Uint32Array(from.length), last = from.length - 1, below = last - width + 1, wide = turn > 4 ? height : width
  // Where it begins, how far the next point to the right is, and how far the next row.
  const [start, right, down] = [[0, 1, width], [width - 1, -1, width], [last, -1, -width], [below, 1, -width], [0, width, 1], [below, -width, 1], [last, -width, -1], [width - 1, width, -1]][turn - 1]
  for (let to = 0, row = start; to < made.length; row += down) for (let x = 0, at = row; x < wide; x++, at += right) {
    const point = from[at], open = 255 - (point >>> 24)
    made[to++] = open ? point + open * 0x1010101 : point
  }
  return { points: Buffer.from(made.buffer), width: wide, height: made.length / wide }
}

/** The picture as the system reads it, and how it lies. Electron reads PNG and JPEG by itself, on every system. */
async function opened({ name, bytes }: Chosen) {
  const own = nativeImage.createFromBuffer(Buffer.from(bytes))
  if (!own.isEmpty()) return { picture: own, turn: turnOf(bytes) }
  const folder = await mkdtemp(path.join(app.getPath('temp'), 'hrs-picture-')), file = path.join(folder, 'picture' + path.extname(name).toLowerCase()), made = path.join(folder, 'made.jpg')
  try {
    await writeFile(file, bytes)
    if (process.platform !== 'darwin') return { picture: await nativeImage.createThumbnailFromPath(file, { width: SMALL, height: SMALL }), turn: 1 }
    // It would also make a small picture larger.
    const { stdout } = await sips('-g', 'pixelWidth', '-g', 'pixelHeight', file), side = Math.max(...Array.from(stdout.matchAll(/^\s*pixel\w+: (\d+)$/gm), ([, points]) => +points))
    await sips('-s', 'format', 'jpeg', '-s', 'formatOptions', '95', ...(side > SIDE ? ['-Z', `${SIDE}`] : []), file, '--out', made)
    const jpeg = await readFile(made)
    return { picture: nativeImage.createFromBuffer(jpeg), turn: turnOf(jpeg) }
  } finally { await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {}) }
}

/** null: nobody here can read it. */
export async function asJpeg(one: Chosen): Promise<Uint8Array | null> {
  try {
    const { picture, turn } = await opened(one), size = picture.getSize()
    if (picture.isEmpty()) return null
    const small = Math.max(size.width, size.height) > SIDE ? picture.resize(size.width > size.height ? { width: SIDE } : { height: SIDE }) : picture, now = small.getSize()
    const { points, ...stands } = upright(small.toBitmap(), now.width, now.height, turn)
    return nativeImage.createFromBitmap(points, stands).toJPEG(88)
  } catch { return null }
}
