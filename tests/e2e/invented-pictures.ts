import { readFile, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'

// Photos that say how they lie, and what stands in for the pictures of Electron and for the tool of macOS that reads what Electron cannot.

type Photo = { turn?: number; little?: boolean; wide?: number; high?: number }
const START = Buffer.from([0xff, 0xd8])
const part = (kind: number, ...body: Array<string | Buffer>) => { const all = Buffer.concat(body.map(one => Buffer.from(one as string, 'latin1'))), head = Buffer.from([0xff, kind, 0, 0]); head.writeUInt16BE(all.length + 2, 2); return Buffer.concat([head, all]) }
/** The part of a JPEG that says how it lies. */
function lie({ turn, little = false }: Photo) {
  const number = (size: 2 | 4, value: number) => { const all = Buffer.alloc(size); if (little) all.writeUIntLE(value, 0, size); else all.writeUIntBE(value, 0, size); return all }
  const tag = (name: number, value: number) => Buffer.concat([number(2, name), number(2, 3), number(4, 1), number(2, value), Buffer.alloc(2)])
  const tags = [tag(271, 6), ...(turn === undefined ? [] : [tag(274, turn)]), tag(296, 2)]
  return part(0xe1, 'Exif\0\0', little ? 'II' : 'MM', number(2, 42), number(4, 8), number(2, tags.length), ...tags, number(4, 0))
}
/** A JPEG with nothing in it but how it lies. The stand-in reads its size at the end. */
export const photo = ({ wide = 4, high = 2, ...how }: Photo = {}) => Buffer.concat([START, part(0xe1, 'http://ns.adobe.com/xap/1.0/\0<x/>'), lie(how), part(0xda, '\x01'), Buffer.from(JSON.stringify({ wide, high }))])
/** A real JPEG that says how it lies. */
export const lying = (jpeg: Buffer, turn: number) => Buffer.concat([START, lie({ turn }), jpeg.subarray(2)])

/** heard: what the system was asked for. system: the picture that it makes of a file, or null when it cannot read it. */
export function pictures(system: (file: Buffer) => Photo | null = file => (/^(?:ftyp|II\*)/.test(file.toString('latin1')) ? {} : null)) {
  const heard: string[][] = [], made: Array<{ width: number; height: number; points: Buffer }> = []
  const image = (width: number, height: number, points = Buffer.alloc(width * height * 4, 255)) => ({
    isEmpty: () => !width, getSize: () => ({ width, height }), toBitmap: () => points,
    resize: ({ width: wide, height: high }: { width?: number; height?: number }) => image(wide ?? Math.round(width * high! / height), high ?? Math.round(height * wide! / width)),
    toJPEG: (quality: number) => Buffer.from(`\xff\xd8\xff${width} x ${height} at ${quality}`, 'latin1')
  })
  const sizeOf = (bytes: Buffer) => { const said = /^(?:\xff\xd8|\x89PNG)[^]*(\{.*\})$/.exec(bytes.toString('latin1')); return said ? JSON.parse(said[1]) as { wide: number; high: number } : { wide: 0, high: 0 } }
  const tool = async (_: string, words: string[]) => {
    const asks = words[0] === '-g', file = words.at(asks ? -1 : -3)!, found = system(await readFile(file)), most = words.includes('-Z') ? Number(words[words.indexOf('-Z') + 1]) : Infinity
    heard.push(words.map(word => word.replace(/^.*[\\/]/, '')))
    if (!found) throw Error('Cannot extract image from file.')
    const { wide = 4, high = 2 } = found, less = Math.min(1, most / Math.max(wide, high))
    if (!asks) await writeFile(words.at(-1)!, photo({ ...found, wide: Math.round(wide * less), high: Math.round(high * less) }))
    return { stdout: `${file}\n  pixelWidth: ${wide}\n  pixelHeight: ${high}\n`, stderr: '' }
  }
  return {
    heard, made, modules: { 'node:child_process': { execFile: Object.assign(() => {}, { [promisify.custom]: tool }) } },
    nativeImage: {
      createFromPath: () => image(0, 0), createFromBuffer: (bytes: Buffer) => { const { wide, high } = sizeOf(bytes); return image(wide, high) },
      createFromBitmap: (points: Buffer, { width, height }: { width: number; height: number }) => { made.push({ width, height, points }); return image(width, height, points) },
      // Windows makes a small picture, and says no when it has none.
      createThumbnailFromPath: async (file: string, { width }: { width: number }) => {
        const found = system(await readFile(file))
        heard.push(['small', `${width}`])
        if (!found || width > 1024) throw Error('Failed to get thumbnail from local thumbnail cache reference')
        const { wide = 4, high = 2 } = found, less = Math.min(1, width / wide)
        return image(Math.round(wide * less), Math.round(high * less))
      }
    }
  }
}
