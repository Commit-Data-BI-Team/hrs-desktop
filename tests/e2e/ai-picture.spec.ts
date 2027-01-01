import { mkdirSync, readdirSync } from 'node:fs'
import { expect, test, type TestInfo } from '@playwright/test'
import { turnOf } from '../../electron/ai/papers'
import { photo, pictures } from './invented-pictures'
import { mainProcess } from './main-process'

// The JPEG that an engine gets of a picture that it does not take as it is. The tool of macOS, the small pictures of Windows and Electron are stand-ins.

type Picture = typeof import('../../electron/ai/picture')
function desk(info: TestInfo, platform: NodeJS.Platform, system?: Parameters<typeof pictures>[0]) {
  mkdirSync(info.outputDir, { recursive: true })
  const { heard, made, modules, nativeImage } = pictures(system), { exports } = mainProcess('ai/picture', { platform, modules, electron: { app: { getPath: () => info.outputDir }, nativeImage } })
  return { heard, made, of: async (name: string, bytes: Buffer | string) => { const jpeg = await (exports as Picture).asJpeg({ name, bytes: Buffer.from(bytes as string, 'latin1') }); return jpeg && Buffer.from(jpeg).toString('latin1').slice(3) }, upright: (exports as Picture).upright }
}

test('a photo says how it lies', () => {
  for (const little of [false, true]) for (let turn = 1; turn <= 8; turn++) expect(turnOf(photo({ turn, little }))).toBe(turn)
  // Nothing is said, or something that means nothing.
  for (const one of [photo(), photo({ turn: 0 }), photo({ turn: 9 }), Buffer.from('\x89PNG and more', 'latin1'), Buffer.alloc(0)]) expect(turnOf(one)).toBe(1)
  // One that was cut off anywhere is no reason to stop.
  const whole = photo({ turn: 6 })
  for (let length = 0; length < whole.length; length++) expect([1, 6]).toContain(turnOf(whole.subarray(0, length)))
})

test('it stands upright afterwards, whichever way it lies, and what is open is white', ({}, info) => {
  const { upright } = desk(info, 'darwin'), points = (words: string) => Buffer.from(Array.from(words, letter => [letter.charCodeAt(0), 0, 0, 255]).flat())
  const turned = (turn: number) => { const made = upright(points('abcdef'), 3, 2, turn), words = Array.from({ length: 6 }, (_, i) => String.fromCharCode(made.points[4 * i])).join(''); expect(made.width * made.height).toBe(6); return Array.from({ length: made.height }, (_, row) => words.slice(row * made.width, (row + 1) * made.width)).join(' ') }
  expect([1, 2, 3, 4, 5, 6, 7, 8].map(turned)).toEqual(['abc def', 'cba fed', 'fed cba', 'def abc', 'ad be cf', 'da eb fc', 'fc eb da', 'cf be ad'])
  // Black letters without a ground, a point that is half open, and one that covers everything.
  expect([...upright(Buffer.from([0, 0, 0, 0, 10, 20, 30, 128, 1, 2, 3, 255]), 3, 1, 1).points]).toEqual([255, 255, 255, 255, 137, 147, 157, 255, 1, 2, 3, 255])
})

test('on a Mac its own tool reads what Electron cannot, in its proportions and never larger than it is', async ({}, info) => {
  const it = desk(info, 'darwin', file => (String(file).startsWith('ftyp') ? { turn: 6, wide: 4000, high: 3000 } : String(file).startsWith('BM') ? { wide: 600, high: 800 } : null))
  expect(await it.of('board.HEIC', 'ftypheic')).toBe('1800 x 2400 at 88')
  expect(await it.of('flow.bmp', 'BM')).toBe('600 x 800 at 88')
  expect(it.heard).toEqual([
    ['-g', 'pixelWidth', '-g', 'pixelHeight', 'picture.heic'], ['-s', 'format', 'jpeg', '-s', 'formatOptions', '95', '-Z', '2400', 'picture.heic', '--out', 'made.jpg'],
    ['-g', 'pixelWidth', '-g', 'pixelHeight', 'picture.bmp'], ['-s', 'format', 'jpeg', '-s', 'formatOptions', '95', 'picture.bmp', '--out', 'made.jpg']])
  // One that nobody can read is no picture, and nothing of any of them stays on the disk.
  expect(await it.of('broken.heic', 'x')).toBeNull()
  expect(readdirSync(info.outputDir)).toEqual([])
})

test('on Windows its small pictures do that, and they are never asked for more than they can', async ({}, info) => {
  const it = desk(info, 'win32', file => (String(file).startsWith('ftyp') ? { wide: 3000, high: 4000 } : null))
  expect(await it.of('board.heic', 'ftypheic')).toBe('1024 x 1365 at 88')
  expect(await it.of('broken.heic', 'x')).toBeNull()
  expect(it.heard).toEqual([['small', '1024'], ['small', '1024']])
  expect(readdirSync(info.outputDir)).toEqual([])
})

test('a PNG and a JPEG need no system, and only a large one gets smaller', async ({}, info) => {
  for (const platform of ['darwin', 'win32'] as const) {
    const it = desk(info, platform)
    expect(await it.of('page.jpg', photo({ turn: 8, wide: 6000, high: 4000 }))).toBe('1600 x 2400 at 88')
    expect(await it.of('page.jpg', photo({ turn: 1, wide: 3000, high: 4000 }))).toBe('1800 x 2400 at 88')
    expect(await it.of('page.jpg', photo({ turn: 3, wide: 1200, high: 900 }))).toBe('1200 x 900 at 88')
    expect(await it.of('flow.png', '\x89PNG{"wide":3000,"high":1500}')).toBe('2400 x 1200 at 88')
    expect(it.heard).toEqual([])
  }
})
