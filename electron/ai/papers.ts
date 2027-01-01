import path from 'node:path'
import { setImmediate as pause } from 'node:timers/promises'
import { runInNewContext } from 'node:vm'
import { inflateRawSync } from 'node:zlib'
import type { ParsingOptions, WorkBook, WorkSheet } from 'xlsx'
import type { PaperProblem } from '../../src/ai/contract'
import { KINDS, ROWS, type Kind } from '../../src/ai/engines'
import { letters } from './letters'
import { openMail } from './mail'
import { CELL, TooLong, room, take, takeTags, type Room } from './room'

// Makes the documents of a project readable for an engine: Word, PowerPoint, Excel and plain text become text, a PDF and a picture
// stay the files they are. Only what a reader of the document sees is taken: nothing hidden, deleted or left out of the show.
// No electron here, so the tests call it directly.

export type Chosen = { name: string; bytes: Uint8Array }
/** A PDF or a picture. data: base64. */
export type File = { name: string; type: string; data: string }
/** cut: a sheet has more rows than are read. gaps: pictures, charts or objects of other programs stand in it, and they are not read. */
export type Paper = { name: string; text: string; cut?: true; gaps?: true } | File
/** name: the document that cannot be read. */
export class Unreadable extends Error { constructor(readonly paper: string, readonly why: PaperProblem) { super(why) } }

const MB = 1024 * 1024
/** text: characters of all documents together. files: bytes of all PDFs and pictures. picture: Claude takes 10 MB of base64. logo: a smaller picture in the text of a mail is only for its look. pages: of a scan. time: milliseconds that SheetJS may take. */
const MOST = { text: 400_000, files: 30 * MB, picture: 7 * MB, logo: 20_000, pages: 20, time: 1500 }

// ---------- the parts of an Office file ----------
/** A part, or null when there is none. */
type Read = (name: string) => Node | null
/** So much counts a part at least, as a small one can be asked for a million times. */
const LEAST = 4000
type Zip = ReturnType<typeof unzip>
/** A part is unpacked only when it is asked for, and all of them together have one limit. What the file says about their sizes is not believed. */
function unzip(bytes: Uint8Array, left: Room) {
  const all = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), end = all.lastIndexOf('PK\x05\x06', undefined, 'latin1'), parts = new Map<string, { packed: boolean; size: number; start: number }>()
  let at = all.readUInt32LE(end + 16)
  for (let left = all.readUInt16LE(end + 10); left > 0; left--) {
    if (all.readUInt32LE(at) !== 0x02014b50) throw new Error('No list of parts')
    const name = all.readUInt16LE(at + 28)
    parts.set(all.toString('utf8', at + 46, at + 46 + name).replace(/\\/g, '/').toLowerCase(), { packed: all.readUInt16LE(at + 10) !== 0, size: all.readUInt32LE(at + 20), start: all.readUInt32LE(at + 42) })
    at += 46 + name + all.readUInt16LE(at + 30) + all.readUInt16LE(at + 32)
  }
  const open = (name: string): Buffer | null => {
    const part = parts.get(name.toLowerCase())
    take(left, 'open', LEAST)
    if (!part) return null
    const from = part.start + 30 + all.readUInt16LE(part.start + 26) + all.readUInt16LE(part.start + 28)
    let data = all.subarray(from, from + part.size)
    if (part.packed) try { data = inflateRawSync(all.subarray(from), { maxOutputLength: left.open + LEAST }) } catch (error) { throw (error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE' ? new TooLong() : error }
    take(left, 'open', Math.max(0, data.length - LEAST))
    return data
  }
  const read: Read = name => { const data = open(name); return data && tree(data.toString('utf8'), left) }
  return { names: [...parts.keys()], open, read }
}

/** name: without its prefix, which every program may choose. said: the attributes as they are written. */
type Node = { name: string; said: string; kids: Array<Node | string> }
/** So many tags may stand in each other. Ten tables, one in the other, are 40. */
const DEEP = 500
const SIGNS: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const plain = (text: string) => text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos));/gi, (_all, ten?: string, hex?: string, sign?: string) =>
  sign ? SIGNS[sign.toLowerCase()] : String.fromCodePoint(Math.min(0x10ffff, ten ? Number(ten) : parseInt(hex!, 16))))
function tree(xml: string, left: Room): Node {
  // A beginning without an end would be looked for through all of the text, and the next one again. No program writes that.
  for (const [begin, end] of [['<!--', '-->'], ['<![CDATA[', ']]>']]) if (xml.lastIndexOf(begin) > xml.lastIndexOf(end)) throw new Error('No end')
  const top: Node = { name: '', said: '', kids: [] }, open = [top]
  for (const [, raw, closes, name, said, alone, text] of xml.slice(0, xml.lastIndexOf('>') + 1).matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<(\/?)(?:[\w.-]+:)?([\w.-]+)(?![\w.-])((?:"[^"]*"|'[^']*'|[^>"'/]+|\/(?!>)|["'])*)(\/?)>|([^<]+)/g)) {
    const inside = open[open.length - 1]
    if (raw !== undefined || text !== undefined || name && !closes) take(left, 'nodes', 1)
    if (raw !== undefined || text !== undefined) inside.kids.push(raw ?? plain(text))
    else if (closes) { if (open.length > 1) open.pop() }
    else if (name) {
      const node: Node = { name, said, kids: [] }
      inside.kids.push(node)
      if (!alone) open.push(node)
      if (open.length > DEEP) throw new Error('Too deep')
    }
  }
  return top
}
const nodes = (node?: Node | null) => (node?.kids ?? []).filter((kid): kid is Node => typeof kid !== 'string')
const kid = (node: Node | null | undefined, name: string) => nodes(node).find(one => one.name === name)
/** An attribute, with any prefix or none. */
const at = (node: Node | undefined, name: string) => node?.said ? plain(new RegExp(`(?:^|[\\s:])${name}\\s*=\\s*["']([^"']*)`).exec(node.said)?.[1] ?? '') : ''
const on = (node?: Node) => Boolean(node) && !/^(?:0|false|off|none)$/.test(at(node, 'val'))
const isHidden = (node?: Node) => /^(?:1|true)$/.test(at(node, 'hidden'))
/** The nearest ones inside: those within a found one or within `beyond` belong to that. */
function within(node: Node | null, name: string, beyond = '', all: Node[] = []): Node[] {
  for (const one of nodes(node)) if (one.name === name) all.push(one); else if (one.name !== beyond && !GONE.has(one.name)) within(one, name, beyond, all)
  return all
}

/** What a part belongs together with: by its id, and the first of every type. */
type Links = { id: Map<string, string>; type: Map<string, string> }
/** of: '' is the file itself. */
function links(read: Read, of: string): Links {
  const { dirname, basename, join } = path.posix, all: Links = { id: new Map(), type: new Map() }
  // From the last to the first, so that the first one stays.
  for (const one of within(read(join(dirname(of), '_rels', basename(of) + '.rels')), 'Relationship').reverse()) {
    const said = at(one, 'Target'), to = said.startsWith('/') ? said.slice(1) : join(dirname(of), said)
    all.id.set(at(one, 'Id'), to)
    all.type.set(basename(at(one, 'Type')), to)
  }
  return all
}
const main = (read: Read) => links(read, '').type.get('officeDocument') ?? ''
/** The part of a slide or a sheet. It has a number of its own beside the link: id="256" r:id="rId2". */
const linked = (node: Node, also: Links) => also.id.get(/:id\s*=\s*["']([^"']*)/.exec(node.said)?.[1] ?? '') ?? ''
/** What is found beside the text. words: there are some, and not only what this app writes itself. The others: see Paper. */
type Marks = { words: boolean; cut?: true; gaps?: true }
/** Counts the words that are put together. */
const counter = (left: Room, marks: Marks) => (text: string) => { take(left, 'letters', text.length); if (text.trim()) marks.words = true; return text }

const PICTURE = '[picture, not read]', OBJECT = '[embedded object, not read]'
/** What a reader sees where no words are, and what the text says instead. contentPart is handwriting, altChunk a document that Word shows at its place. */
const UNREAD = new Map([['pic', PICTURE], ['blipFill', PICTURE], ['imagedata', PICTURE], ['contentPart', PICTURE], ['chart', '[chart, not read]'], ['object', OBJECT], ['oleObj', OBJECT], ['altChunk', OBJECT]])
/** Less than about five by five centimetres is a logo or an icon, and nobody misses it. A centimetre has 360,000 of these units. */
const isLogo = (node: Node) => { const size = kid(kid(kid(node, 'spPr'), 'xfrm'), 'ext'), area = Number(at(size, 'cx')) * Number(at(size, 'cy')); return node.name === 'pic' && area > 0 && area < (5 * 360_000) ** 2 }
/** The sign for it, '' when it needs none, or undefined when it is something else. */
const unread = (node: Node, marks: Marks) => { const sign = isLogo(node) ? '' : UNREAD.get(node.name); if (sign) marks.gaps = true; return sign }

// ---------- text ----------
/** Deleted, moved away, hidden instructions, and the second version of something for old programs. */
const GONE = new Set(['del', 'moveFrom', 'delText', 'instrText', 'delInstrText', 'Fallback', 'pPr', 'rPr', 'sdtPr', 'sectPr', 'tblPr', 'tcPr', 'trPr'])
/** One row is one line, and "^" is a cell that is one with the cell above it. */
function row(cells: string[], left: Room): string {
  for (const { length } of cells) take(left, 'letters', CELL + length)
  return cells.some(cell => cell.trim() && cell !== '^') ? `| ${cells.map(cell => cell.trim().replace(/(?<!\s)\s*\n\s*/g, '<br>').replace(/\|/g, '¦')).join(' | ')} |` : ''
}
/** A run of spaces is looked at from its beginning only. From each of its places, a long one would take minutes. */
const tidy = (text: string) => text.replace(/\r\n?/g, '\n').replace(/[\0-\x08\x0b\x0c\x0e-\x1f\u00ad]/g, '').replace(/(?<![^\S\n])[^\S\n]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()
const heading = (level: number, text: string) => `\n${'#'.repeat(Math.min(6, level))} ${text}`

const ROMAN: Array<[number, string]> = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
/** A number in a list or a heading, as Word shows it. A very high one would be a line of a thousand letters. */
function counted(how: string, n: number): string {
  if (n > 9999) return String(n)
  const cased = (text: string) => how.startsWith('upper') ? text.toUpperCase() : text.toLowerCase()
  if (how.endsWith('Letter')) return cased(String.fromCharCode(97 + (n - 1) % 26).repeat(Math.ceil(n / 26)))
  if (how.endsWith('Roman')) return cased(ROMAN.reduce(({ text, left }, [value, sign]) => ({ text: text + sign.repeat(Math.floor(left / value)), left: left % value }), { text: '', left: n }).text)
  return how.startsWith('hebrew') ? 'אבגדהוזחטי'[n - 1] ?? String(n) : String(n)
}

function word(read: Read, left: Room, marks: Marks): string {
  const of = main(read) || 'word/document.xml', also = links(read, of), part = (type: string) => { const to = also.type.get(type); return to ? read(to) : null }
  const built = counter(left, marks)

  /** What a paragraph or its style says about headings and lists. */
  const asked = (how?: Node) => { const list = kid(how, 'numPr'); return { outline: at(kid(how, 'outlineLvl'), 'val'), list: at(kid(list, 'numId'), 'val'), depth: at(kid(list, 'ilvl'), 'val') } }
  type Style = ReturnType<typeof asked> & { name: string; base: string }
  const styles = new Map(within(part('styles'), 'style').map((one): [string, Style] => [at(one, 'styleId'), { name: at(kid(one, 'name'), 'val').toLowerCase(), base: at(kid(one, 'basedOn'), 'val'), ...asked(kid(one, 'pPr')) }]))
  /** The style of a paragraph and those that it is made from. */
  const chain = (id: string) => { const all: Style[] = []; for (let one = styles.get(id); one && all.length < 12; one = styles.get(one.base)) all.push(one); return all }

  type Level = { how: string; text: string; start: number }
  const levels = (node: Node) => new Map(within(node, 'lvl').map((one): [number, Level] => [Number(at(one, 'ilvl')), { how: at(kid(one, 'numFmt'), 'val'), text: at(kid(one, 'lvlText'), 'val').slice(0, 100), start: Number(at(kid(one, 'start'), 'val') || 1) }]))
  const numbering = part('numbering'), kinds = new Map(within(numbering, 'abstractNum').map(one => [at(one, 'abstractNumId'), levels(one)]))
  const lists = new Map(within(numbering, 'num').map(one => [at(one, 'numId'), { kind: at(kid(one, 'abstractNumId'), 'val'), again: new Map(within(one, 'lvlOverride').map(over => [Number(at(over, 'ilvl')), Number(at(kid(over, 'startOverride'), 'val') || NaN)])) }]))
  const reached = new Map<string, number[]>(), begun = new Set<string>()
  /** "2.1" in front of a heading or a line of a list. "-" for a bullet. */
  function mark(id: string, level: number): string {
    const list = lists.get(id), all = kinds.get(list?.kind ?? ''), mine = all?.get(level)
    if (!list || !all || !mine || !/%\d/.test(mine.text) || mine.how === 'bullet') return mine?.how === 'none' ? '' : '-'
    const counts = reached.get(list.kind) ?? []
    reached.set(list.kind, counts)
    if (!begun.has(id)) for (const [at, start] of list.again) if (start >= 0) counts[at] = start - 1
    begun.add(id)
    counts[level] = (counts[level] ?? mine.start - 1) + 1
    counts.length = level + 1
    return mine.text.replace(/%(\d)/g, (_all, n: string) => counted(all.get(Number(n) - 1)?.how ?? '', counts[Number(n) - 1] ??= all.get(Number(n) - 1)?.start ?? 1))
  }

  const notes = new Map([...within(part('footnotes'), 'footnote'), ...within(part('endnotes'), 'endnote').map(one => ({ ...one, name: 'endnote' }))].map(one => [one.name + at(one, 'id'), one]))
  const told = new Map<string, string>()
  let noted = false
  /** A note within a note is left out: a few of them that name each other would make a text without an end. One that many places name is read once. */
  function note(key: string): string {
    const one = notes.get(key)
    if (!one || noted) return ''
    noted = true
    if (!told.has(key)) told.set(key, ` [${apart(one).join(' ')}]`)
    noted = false
    return told.get(key)!
  }
  /** A text in a box and the sign for a picture belong behind the paragraph that holds them. */
  let boxes: string[] = []
  const apart = (node: Node) => { const before = boxes; boxes = []; const got = blocks(node); boxes = before; return got }
  const said = (node: Node): string => built(nodes(node).map(one => {
    if (GONE.has(one.name) || one.name === 'r' && on(kid(kid(one, 'rPr'), 'vanish')) || one.name === 'sdt' && on(kid(kid(one, 'sdtPr'), 'showingPlcHdr')) || /^(?:anchor|inline)$/.test(one.name) && isHidden(kid(one, 'docPr'))) return ''
    if (one.name === 't') return one.kids.join('')
    if (one.name === 'tab') return ' '
    if (one.name === 'br' || one.name === 'cr') return '\n'
    if (one.name === 'noBreakHyphen') return '-'
    if (one.name === 'footnoteReference' || one.name === 'endnoteReference') return note(one.name.replace('Reference', '') + at(one, 'id'))
    if (one.name === 'txbxContent') { boxes.push(...apart(one)); return '' }
    if (one.name === 'relIds') { boxes.push(...drawn(read, also, one).map(built)); return '' }
    const gap = unread(one, marks)
    if (gap !== undefined) { boxes.push(...gap ? [gap] : []); return '' }
    const text = said(one), crossed = one.name === 'r' && (on(kid(kid(one, 'rPr'), 'strike')) || on(kid(kid(one, 'rPr'), 'dstrike')))
    return crossed && text.trim() ? `~~${text}~~` : text
  }).join(''))
  function paragraph(node: Node): string[] {
    const how = kid(node, 'pPr'), style = chain(at(kid(how, 'pStyle'), 'val')), text = said(node).trim(), more = boxes
    boxes = []
    if (!text || style.some(({ name }) => /^toc \d/.test(name))) return more
    const places = [asked(how), ...style], outline = places.map(one => one.outline).find(Boolean), named = style.map(({ name }) => /^heading (\d)/.exec(name)?.[1] ?? (name === 'title' ? '1' : '')).find(Boolean)
    const level = outline ? (Number(outline) + 1) % 10 : Number(named ?? 0)
    // A list can come from the paragraph and its depth from the style, or the other way around.
    const id = places.map(one => one.list).find(Boolean) ?? '', depth = Math.min(8, Number(places.map(one => one.depth).find(Boolean) ?? (level ? level - 1 : 0)))
    const sign = id && id !== '0' ? mark(id, depth) : '', line = built([level && sign === '-' ? '' : sign, text].filter(Boolean).join(' '))
    return [level ? heading(level, line) : sign ? '  '.repeat(depth) + line : line, ...more]
  }
  function table(node: Node): string[] {
    return within(node, 'tr', 'tbl').filter(one => !kid(kid(one, 'trPr'), 'del')).map(one => row(within(one, 'tc', 'tbl').flatMap(cell => {
      const how = kid(cell, 'tcPr'), up = kid(how, 'vMerge'), wide = Math.min(60, Number(at(kid(how, 'gridSpan'), 'val') || 1))
      take(left, 'letters', CELL * wide)
      return [up && at(up, 'val') !== 'restart' ? '^' : blocks(cell).join('\n').trim(), ...Array<string>(wide - 1).fill('')]
    }), left)).filter(Boolean)
  }
  function blocks(node: Node, all: string[] = []): string[] {
    for (const one of nodes(node)) {
      const gap = unread(one, marks)
      if (gap !== undefined) all.push(...gap ? [gap] : [])
      else if (one.name === 'p') all.push(...paragraph(one))
      else if (one.name === 'tbl') all.push('', ...table(one), '')
      else if (!GONE.has(one.name) && !(one.name === 'sdt' && on(kid(kid(one, 'sdtPr'), 'showingPlcHdr')))) blocks(one, all)
    }
    return all
  }
  const text = read(of)
  if (!text) throw new Error('No document')
  return blocks(text).join('\n')
}
/** The words in a diagram of Office. The picture of it is not read. */
function drawn(read: Read, also: Links, node: Node): string[] {
  return within(read(also.id.get(at(node, 'dm')) ?? ''), 'pt').map(one => within(one, 'r').map(run => (kid(run, 't')?.kids ?? []).join('')).join('').trim()).filter(Boolean).map(text => '- ' + text)
}

/** What stands on a slide or lies over the cells of a sheet. title: that of the slide. but: a kind of thing that needs no sign. */
function shapesOf(top: Node | null, read: Read, beside: Links, left: Room, marks: Marks, but = ''): { title: string; all: string[] } {
  const built = counter(left, marks), all: string[] = []
  let title = ''
  const lines = (node: Node) => within(node, 'p').map(one => {
    const text = nodes(one).map(part => part.name === 'br' ? '\n' : part.name === 'r' || part.name === 'fld' ? within(part, 't').map(({ kids }) => kids.join('')).join('') : '').join('').trim()
    return text && built('  '.repeat(Math.min(8, Number(at(kid(one, 'pPr'), 'lvl') || 0))) + text)
  }).filter(Boolean)
  const walk = (node: Node | null) => {
    for (const shape of nodes(node)) {
      const about = nodes(shape).find(({ name }) => /^nv\w*Pr$/.test(name))
      if (shape.name === but || isHidden(kid(about, 'cNvPr'))) continue
      // A picture can also fill a shape that has words.
      const gap = unread(kid(kid(shape, 'spPr'), 'blipFill') ?? shape, marks)
      if (gap) all.push(gap)
      if (shape.name === 'relIds') all.push(...drawn(read, beside, shape).map(built))
      else if (shape.name === 'tbl') all.push('', ...within(shape, 'tr').map(line => row(within(line, 'tc').map(cell => /^(?:1|true)$/.test(at(cell, 'vMerge')) ? '^' : lines(cell).join('\n')), left)).filter(Boolean), '')
      else if (shape.name === 'sp') {
        const type = at(kid(kid(about, 'nvPr'), 'ph'), 'type'), text = /^(?:sldNum|dt|ftr)$/.test(type) ? [] : lines(shape)
        if (title || !/^(?:title|ctrTitle)$/.test(type)) all.push(...text); else title = text.join(' ')
      } else if (gap === undefined && !GONE.has(shape.name)) walk(shape)
    }
  }
  walk(top)
  return { title, all }
}
function slides(read: Read, left: Room, marks: Marks): string {
  const of = main(read) || 'ppt/presentation.xml', also = links(read, of), show = read(of)
  if (!show) throw new Error('No slides')
  return within(show, 'sldId').map((one, i) => {
    const file = linked(one, also), slide = kid(read(file), 'sld')
    if (!slide || at(slide, 'show') === '0') return ''
    const { title, all } = shapesOf(slide, read, links(read, file), left, marks)
    return [heading(2, `Slide ${i + 1}${title ? ': ' + title : ''}`), ...all].join('\n')
  }).filter(Boolean).join('\n')
}

// ---------- Excel ----------
/** Ends the work of SheetJS when it takes too long, also in the middle of a loop. It reads twenty kinds of old tables, and in some of them one number says how often it goes around. */
function inTime<T>(work: () => T): T {
  try { return runInNewContext('work()', { work }, { timeout: MOST.time }) } catch (error) { throw (error as NodeJS.ErrnoException).code === 'ERR_SCRIPT_EXECUTION_TIMEOUT' ? new TooLong() : error }
}

/** What SheetJS makes of a zip file: the names of its parts, and what is in them. */
type Box = { FullPaths: string[]; FileIndex: Array<{ name: string; type: number; readonly content: Buffer | null }> }
// SheetJS exports it, and its types do not say so.
declare module 'xlsx' { export function parse_zip(box: Box, how: ParsingOptions): WorkBook }
/** SheetJS would unpack every part of a file before it looks at one, and without a limit. This box unpacks what it is asked for. whole: SheetJS goes on without a part that fails, and a sheet would be missing without a word. */
function boxed(names: string[], open: (name: string) => Buffer | null) {
  const kept = new Map<string, Buffer | null>()
  let failed: unknown
  const part = (name: string) => {
    if (!kept.has(name)) try { kept.set(name, open(name)) } catch (error) { failed ??= error; throw error }
    return kept.get(name) ?? null
  }
  const box: Box = { FullPaths: names, FileIndex: names.map(name => ({ name, type: 2, get content() { return part(name) } })) }
  return { box, whole: () => { if (failed) throw failed } }
}

/** SYLK ("C;Y2;X1;K5") and SocialCalc ("cell:A2:v:5"): SheetJS makes a row for every number up to the highest one, and a single line could fill the memory before the time is over. */
const endless = (bytes: Uint8Array) => /^(?:ID|socialcalc:)/.test(letters(bytes.subarray(0, 40))) && /(?:;Y|;W\d+ |\bcell:[A-Z]+)\d{7}/.test(letters(bytes))

const COLUMNS = 16_384
/** What a reader of a sheet does not see: true or 1 for every such row and column. more: words stand in rows behind the last one that is read. */
type Look = { rows: ArrayLike<unknown>; cols: ArrayLike<unknown>; more: boolean }
/** Rows of a group that is folded are still part of the sheet. Those that somebody hid or filtered out are not. */
const lookOf = (sheet: WorkSheet): Look => {
  const hidden = (line?: { hidden?: boolean; level?: number }) => line?.hidden && !line.level
  return { rows: (sheet['!rows'] ?? []).map(hidden), cols: (sheet['!cols'] ?? []).map(hidden), more: Boolean(sheet['!fullref']) }
}
/** The same for a sheet of today, and what SheetJS gets of it. It would go through all rows and links there are, and it tells what is hidden only together with the colours of every cell. */
function look(sheet: string, room: Room): Look & { xml: string } {
  const rows = new Uint8Array(ROWS), cols = new Uint8Array(COLUMNS)
  function* tags(text: string, name: string) { for (const { 0: said, index } of text.matchAll(new RegExp(`<(?:\\w+:)?${name}\\b[^<>]*>`, 'g'))) yield { name, said, kids: [], index } }
  const hidden = (tag: Node) => isHidden(tag) && !Number(at(tag, 'outlineLevel'))
  for (const tag of tags(sheet.slice(0, sheet.search(/<(?:\w+:)?sheetData\b/)), 'col')) cols.fill(Number(hidden(tag)), Number(at(tag, 'min')) - 1, Number(at(tag, 'max')))
  let row = 0, from = sheet.length
  for (const tag of tags(sheet, 'row')) {
    row = Number(at(tag, 'r')) || row + 1
    if (row > ROWS) { from = tag.index; break }
    if (hidden(tag)) rows[row - 1] = 1
  }
  const rest = sheet.slice(from), to = rest.search(/<\/(?:\w+:)?sheetData>/), behind = rest.slice(0, to < 0 ? undefined : to), xml = (sheet.slice(0, from) + rest.slice(behind.length)).replace(/<(?:\w+:)?hyperlink\b[^<>]*>/g, '').replace(/<((?:\w+:)?row)\b([^<>]*)\/>/g, '<$1$2></$1>')
  takeTags(room, xml)
  return { rows, cols, more: /<(?:\w+:)?[vt]\b[^<>]*>[^<]/.test(behind), xml }
}

/** The sheets of a workbook of today, each with its part. null: it is of another kind, and SheetJS finds them. */
function partsOf({ names, read }: Zip) {
  const of = main(read), also = links(read, of), all = within(/\.xml$/i.test(of) ? read(of) : null, 'sheet').map(one => ({ file: linked(one, also).toLowerCase(), hidden: /hidden/i.test(at(one, 'state')) }))
  return all.length && all.every(({ file }) => names.includes(file)) ? all : null
}
/** What lies over the cells of a sheet. Nothing is missed without a chart: its numbers stand in the cells. over: the same parts with little room, so that thousands of boxes that came there by accident, or a damaged one, do not keep the rows from being read. */
function overOf(read: Read, over: Read, sheet: string, left: Room, marks: Marks): string[] {
  const { type } = links(read, sheet), drawing = type.get('drawing'), all: string[] = [], missed = (sign: string) => { marks.gaps = true; all.push(sign) }
  if (drawing) try { all.push(...shapesOf(over(drawing), over, links(over, drawing), left, marks, 'chart').all) } catch { missed(PICTURE) }
  if (type.has('package') || type.has('oleObject')) missed(OBJECT)
  return all
}
async function sheets(bytes: Uint8Array, left: Room, marks: Marks): Promise<string> {
  // More rows than are taken: not every kind of table says that it has more, and the next row can be empty.
  const { read, parse_zip, utils } = await import('xlsx'), how: ParsingOptions = { type: 'array', cellFormula: false, cellHTML: false, sheetRows: 2 * ROWS }
  return inTime(() => {
    // "PK" alone can be the name of the first column in a table of plain text.
    const zip = /^PK[\0-\x08]{2}/.test(String.fromCharCode(...bytes.subarray(0, 4))) ? unzip(bytes, left) : null, own = zip && partsOf(zip), over = own && unzip(bytes, { ...room(), open: 8 * MB, nodes: 250_000 }), looks = new Map<string, Look>()
    let book: WorkBook
    if (zip) {
      const shown = new Set(own?.filter(({ hidden }) => !hidden).map(({ file }) => file))
      // A zip in the zip, as Numbers had it, would be unpacked without a limit.
      const { box, whole } = boxed(zip.names.filter(name => !name.endsWith('.zip')), name => {
        const part = zip.open(name)
        if (!part || !shown.has(name)) return part
        const { xml, ...seen } = look(part[0] >= 0xfe ? letters(part) : part.toString('utf8'), left)
        looks.set(name, seen)
        return Buffer.from(xml)
      })
      book = parse_zip(box, own ? { ...how, sheets: own.flatMap(({ hidden }, i) => hidden ? [] : [i]) } : { ...how, cellStyles: true })
      whole()
    } else {
      if (endless(bytes)) throw new TooLong()
      book = read(bytes, { ...how, cellStyles: true })
    }
    return book.SheetNames.flatMap((name, i) => {
      const sheet = book.Sheets[name], rows: string[][] = []
      if (book.Workbook?.Sheets?.[i]?.Hidden || !sheet) return []
      const seen = looks.get(own?.[i].file ?? '') ?? lookOf(sheet)
      let more = seen.more
      for (const [cell, value] of Object.entries(sheet)) {
        if (cell.startsWith('!')) continue
        const { r, c } = utils.decode_cell(cell), text = String(value.w ?? value.v ?? '').trim()
        if (!text || seen.rows[r] || seen.cols[c] || c >= COLUMNS) continue
        if (r < ROWS) (rows[r] ??= [])[c] = text; else more = true
      }
      for (const { s, e } of sheet['!merges'] ?? []) if (rows[s.r]?.[s.c]) for (let r = s.r + 1; r <= Math.min(e.r, rows.length - 1); r++) if (rows[r]) rows[r][s.c] ??= '^'
      const used = rows.filter(Boolean), first = Math.min(...used.map(cells => cells.findIndex(Boolean))), lines = used.map(cells => row(Array.from(cells, cell => cell ?? '').slice(first), left))
      if (more) { marks.cut = true; lines.push(`(The rows after ${ROWS} are left out here.)`) }
      if (lines.length) marks.words = true
      if (zip && own && over) lines.push(...overOf(zip.read, over.read, own[i].file, left, marks))
      return lines.length ? [heading(2, `Sheet: ${name}`), ...lines] : []
    }).join('\n')
  })
}

// ---------- the documents ----------
/** The pictures that every engine takes which takes pictures at all. */
const PICTURES: Array<[type: string, start: string]> = [['image/png', '\x89PNG'], ['image/jpeg', '\xff\xd8\xff'], ['image/webp', 'RIFF']]
const base64 = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
const kindOf = (name: string) => { const ending = path.extname(name).slice(1).toLowerCase(); return (Object.keys(KINDS) as Kind[]).find(kind => KINDS[kind].includes(ending)) ?? (/^(?:doc|ppt)$/.test(ending) ? 'old' : null) }

/** The pages of a TIFF. Each is the whole file with this page in front, as the system draws only the first one. A page is a list of tags that says where the next one is. A small version of a page (1) and a mask over it (4) stand between them. The form: https://www.itu.int/itudoc/itu-t/com16/tiff-fx/docs/tiff6.pdf */
function pagesOf(bytes: Uint8Array, left: Room): Array<() => Uint8Array> {
  const all = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), little = bytes[0] === 0x49, pages: Array<() => Uint8Array> = [], seen = new Set<number>()
  try {
    let at = all.getUint32(4, little)
    while (at && !seen.has(at)) {
      const start = at, count = all.getUint16(at, little), end = at + 2 + 12 * count, tags = new Map<number, number>()
      seen.add(at)
      take(left, 'nodes', 1 + count)
      for (let to = at + 2; to < end; to += 12) tags.set(all.getUint16(to, little), all.getUint32(to + 8, little))
      const [kind = 0, wide] = [tags.get(254), tags.get(256)]
      if (wide && !(kind & 5)) pages.push(() => { const one = new Uint8Array(bytes); new DataView(one.buffer).setUint32(4, start, little); return one })
      at = all.getUint32(end, little)
    }
  } catch (error) { if (!(error instanceof RangeError)) throw error }
  return pages
}
/** How a photo lies, 1 to 8. 1 is upright. A phone that is held upright writes a page lying on its side and this number beside it. An engine does not look at the number, and reads such a page badly: https://developers.openai.com/api/docs/guides/images-vision */
export function turnOf(jpeg: Uint8Array): number {
  const all = new DataView(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength)
  try {
    for (let at = 2; all.getUint8(at) === 0xff; at += 2 + all.getUint16(at + 2)) {
      // "Exif". Others write into the same kind of part, too.
      if (all.getUint8(at + 1) !== 0xe1 || all.getUint32(at + 4) !== 0x45786966) continue
      const start = at + 10, little = all.getUint8(start) === 0x49, list = start + all.getUint32(start + 4, little)
      for (let i = 0; i < all.getUint16(list, little); i++) {
        const tag = list + 2 + 12 * i, turn = all.getUint16(tag + 8, little)
        if (all.getUint16(tag, little) === 274) return turn >= 1 && turn <= 8 ? turn : 1
      }
    }
  } catch (error) { if (!(error instanceof RangeError)) throw error }
  return 1
}
/** There is more in it than spaces and ends of lines. */
const filled = ({ bytes }: Chosen) => bytes.some(byte => byte > 32)

/** sees: the engine takes PDFs and pictures. jpeg: what this computer makes of a picture that no engine takes, that is too large or that lies on its side. */
export async function readPapers(chosen: Chosen[], sees: boolean, jpeg: (one: Chosen) => Promise<Uint8Array | null> = async () => null): Promise<Paper[]> {
  const papers: Paper[] = [], left = { text: MOST.text, files: MOST.files }, open: Array<Chosen & { of?: Room }> = [...chosen]
  for (let one = open.shift(); one; one = open.shift()) {
    // The rest of the app has its turn between two documents.
    await pause()
    const { name, bytes, of = room() } = one, withMail = 'of' in one, kind = kindOf(name), marks: Marks = { words: kind === 'text' || kind === 'mail' }, start = Buffer.from(bytes.subarray(0, 1024)).toString('latin1'), before = left.files
    const no: (why: PaperProblem) => never = why => { throw new Unreadable(name, why) }
    const say = (words: string) => {
      // Nine of ten letters may be spaces.
      if (words.length > 10 * MOST.text) no('long')
      const text = tidy(words)
      // A file without anything in it that only came with a mail is not missed. One that is all pictures is.
      if (!text || !marks.words) { if (!withMail) no('empty'); if (!marks.gaps) return }
      if (text.length > MOST.text) no('long')
      if ((left.text -= text.length) < 0) no('together')
      const { cut, gaps } = marks
      papers.push({ name, text, ...(cut && { cut }), ...(gaps && { gaps }) })
    }
    const send = (type: string, bytes: Uint8Array, as = name) => { if ((left.files -= bytes.length) < 0) no(before - left.files > MOST.files ? 'long' : 'together'); papers.push({ name: as, type, data: base64(bytes) }) }
    if (kind === 'old') no('old')
    if (!kind) no('kind')
    if (!bytes.length) no('empty')
    if (kind === 'pdf') {
      if (!sees) no('unseen')
      if (!start.includes('%PDF-')) no('damaged')
      send('application/pdf', bytes)
      continue
    }
    if (kind === 'picture') {
      if (!sees) no('unseen')
      let pages: ReturnType<typeof pagesOf>
      try { pages = /^(?:II\*\0|MM\0\*)/.test(start) ? pagesOf(bytes, of) : [] } catch { no('long') }
      if (pages.length > MOST.pages) no('long')
      for (const [i, page] of pages.entries()) send('image/jpeg', await jpeg({ name, bytes: page() }) ?? no('picture'), pages.length > 1 ? `${name}, page ${i + 1}` : name)
      if (pages.length) continue
      const type = PICTURES.find(([, sign]) => start.startsWith(sign))?.[0], made = type && bytes.length <= MOST.picture && turnOf(bytes) === 1 ? null : await jpeg(one)
      if (made) send('image/jpeg', made)
      else if (!type) no('picture')
      else if (bytes.length > MOST.picture) no('long')
      else send(type, bytes)
      continue
    }
    if (kind === 'mail') {
      let mail: ReturnType<typeof openMail>
      try { mail = openMail(bytes, of) } catch (error) { no(error instanceof TooLong ? 'long' : 'damaged') }
      // Small pictures in the text are logos. A file that nobody can read here is named, so that it is not missed.
      const real = mail.files.filter(file => { const kind = kindOf(file.name); return kind && filled(file) && (kind !== 'picture' || !file.inside || file.bytes.length >= MOST.logo) })
      const here = real.filter(file => sees || kindOf(file.name) !== 'picture'), others = mail.files.filter(file => !here.includes(file) && (real.includes(file) || !file.inside && !/signature|calendar/.test(file.type))), all = [...here.filter(file => !file.inside), ...others]
      if (here.length < real.length) marks.gaps = true
      if (!mail.text.trim() && !here.length && !withMail) no('empty')
      say([mail.about, all.length && `Attached: ${all.map(file => others.includes(file) ? `${file.name} (${filled(file) ? 'not read' : 'empty'})` : file.name).join(', ')}`, '', mail.text].filter(line => line !== 0).join('\n'))
      open.unshift(...here.map(file => ({ ...file, of })))
      continue
    }
    // An Office file with a password is a file of another kind around the real one. So is an old one with a new name.
    if (kind !== 'text' && start.startsWith('\xd0\xcf\x11\xe0')) {
      if (Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes(Buffer.from('EncryptedPackage', 'utf16le'))) no('locked')
      if (kind !== 'sheets') no('old')
    }
    let text: string
    try {
      text = kind === 'sheets' ? await sheets(bytes, of, marks) : kind === 'word' ? word(unzip(bytes, of).read, of, marks) : kind === 'slides' ? slides(unzip(bytes, of).read, of, marks) : letters(bytes)
      if (kind === 'text' && text.includes('\0')) throw new Error('No text')
    } catch (error) { no(error instanceof TooLong ? 'long' : /password/i.test(String(error)) ? 'locked' : 'damaged') }
    say(text)
  }
  return papers
}
