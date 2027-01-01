import { letters } from './letters'
import { CELL, TooLong, room, take, takeTags, type Room } from './room'

// A mail that was saved as a file (.eml): its words, and the files that come with it. No electron here.
// The form: https://www.rfc-editor.org/rfc/rfc5322, 2045 to 2047 for the parts and 2231 for long names.

/** inside: a picture in the text, such as a screenshot or a logo, and no file that somebody attached. */
export type Attached = { name: string; type: string; bytes: Uint8Array; inside: boolean }

const latin = (text: string) => Buffer.from(text, 'latin1')
/** In the letters that the mail names. Many name none, or plain English ones although there are others. */
function read(bytes: Uint8Array, set: string): string {
  try { return !set || /^(?:us-)?ascii$/i.test(set) ? letters(bytes) : new TextDecoder(set).decode(bytes) } catch { return letters(bytes) }
}
const HEX = new Map([...'0123456789abcdefABCDEF'].map(sign => [sign.charCodeAt(0), parseInt(sign, 16)]))
/** "=D7=A9" is one letter, and a "=" at the end of a line joins it with the next one. Byte by byte, as a mail can have millions of them. */
function quoted(text: string): Buffer {
  const all = latin(text.replace(/=[ \t]*\r?\n/g, ''))
  let to = 0
  for (let at = 0; at < all.length; at++) {
    const high = all[at] === 0x3d ? HEX.get(all[at + 1]) : undefined, low = high === undefined ? undefined : HEX.get(all[at + 2])
    if (low === undefined) all[to++] = all[at]; else { all[to++] = high! * 16 + low; at += 2 }
  }
  return all.subarray(0, to)
}
/** "=?UTF-8?B?16nXnA==?=". One letter can be cut between two of them, so those that follow each other are read together. */
function words(text: string): string {
  const own = /[\x80-\xff]/.test(text) ? letters(latin(text)) : text
  return own.replace(/=\?[^?\s]+\?[bq]\?[^?]*\?=(?:\s+=\?[^?\s]+\?[bq]\?[^?]*\?=)*/gi, all => {
    const runs: Array<{ set: string; bytes: Buffer[] }> = []
    for (const [, set, how, coded] of all.matchAll(/=\?([^?*\s]+)[^?\s]*\?([bq])\?([^?]*)\?=/gi)) {
      const bytes = /b/i.test(how) ? Buffer.from(coded, 'base64') : quoted(coded.replace(/_/g, ' ')), last = runs[runs.length - 1]
      if (last?.set === set.toLowerCase()) last.bytes.push(bytes); else runs.push({ set: set.toLowerCase(), bytes: [bytes] })
    }
    return runs.map(({ set, bytes }) => read(Buffer.concat(bytes), set)).join('')
  })
}
/** A value behind the first one, such as the name in 'attachment; filename="SOW.pdf"'. A long one can come in numbered pieces. */
function beside(value: string, name: string): string {
  const pieces = [...value.matchAll(new RegExp(`;\\s*${name}(?:\\*(\\d+))?(\\*)?\\s*=\\s*(?:"((?:[^"\\\\]|\\\\.)*)"|([^;\\s]*))`, 'gi'))].map(([, n, coded, closed, open]) => ({ n: Number(n ?? 0), coded: Boolean(coded), text: closed?.replace(/\\(.)/g, '$1') ?? open ?? '' })).sort((a, b) => a.n - b.n)
  if (!pieces.some(({ coded }) => coded)) return words(pieces.map(({ text }) => text).join(''))
  const [, set = '', rest = ''] = /^([^']*)'[^']*'([\s\S]*)$/.exec(pieces.map(({ text }) => text).join('')) ?? [, '', pieces.map(({ text }) => text).join('')]
  return read(latin(rest.replace(/%([\da-f]{2})/gi, (_all, code: string) => String.fromCharCode(parseInt(code, 16)))), set)
}

/** No mail has more of them. */
const PARTS = 2000
type Part = { head: (name: string) => string; body: string }
function part(all: string): Part {
  const end = /^\r?\n|\r?\n\r?\n/.exec(all), head = new Map<string, string>()
  for (const line of all.slice(0, end?.index ?? all.length).replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    // (?!\s): the value begins behind all of the spaces, and not behind each of them in turn.
    const [, name, value] = /^([\w-]+)\s*:\s*(?!\s)(.*)$/.exec(line) ?? []
    if (name && !head.has(name.toLowerCase())) head.set(name.toLowerCase(), value)
  }
  return { head: name => head.get(name) ?? '', body: end ? all.slice(end.index + end[0].length) : '' }
}

const about = (head: Part['head']) => ['Subject', 'From', 'To', 'Date'].map(name => [name, words(head(name.toLowerCase()))]).filter(([, value]) => value).map(line => line.join(': ')).join('\n')
/** What the parts of one mail share. files: what is a file of its own. parts: how many there were. left: see room. */
type Found = { files: Attached[]; parts: number; left: Room }
/** The words of a part. */
function inside({ head, body }: Part, found: Found, depth: number): string {
  const kind = head('content-type') || 'text/plain', type = kind.split(';')[0].trim().toLowerCase(), how = head('content-disposition'), coded = head('content-transfer-encoding').trim().toLowerCase()
  if (++found.parts > PARTS) throw new TooLong()
  if (depth > 20) return ''
  if (type.startsWith('multipart/')) {
    const line = beside(kind, 'boundary').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // What stands before the first line and behind the last one is for programs that know no parts.
    const parts = body.split(new RegExp(`(?:^|\\r?\\n)--${line}(?:--)?[ \\t]*(?=\\r?\\n|$)`), PARTS + 2).slice(1).map(one => inside(part(one.replace(/^\r?\n/, '')), found, depth + 1)).filter(text => text.trim())
    // The same words in several forms: the last one is the best, and it still has its tables.
    return type === 'multipart/alternative' ? parts[parts.length - 1] ?? '' : parts.join('\n\n')
  }
  const bytes = coded === 'base64' ? Buffer.from(body, 'base64') : coded === 'quoted-printable' ? quoted(body) : latin(body)
  if (type === 'message/rfc822') { const mail = part(bytes.toString('latin1')); return ['ATTACHED MAIL', about(mail.head), '', inside(mail, found, depth + 1)].join('\n') }
  const name = beside(how, 'filename') || beside(kind, 'name'), attached = /^attachment/i.test(how)
  if (!name && !attached && (type === 'text/plain' || type === 'text/html')) { const text = read(bytes, beside(kind, 'charset')); return type === 'text/html' ? page(text, found.left) : text }
  // A file without a name is called after its kind, "image.png". Another form of the words, such as text/x-amp-html, is no file.
  const called = name.replace(/^.*[\\/]/, '') || (attached || /^(?:image|application)\//.test(type) ? type.replace('/', '.') : '')
  if (called) found.files.push({ name: called, type, bytes, inside: type.startsWith('image/') && !attached })
  return ''
}
/** about: who wrote it to whom, when and on what. */
export function openMail(bytes: Uint8Array, left = room()): { about: string; text: string; files: Attached[] } {
  const found: Found = { files: [], parts: 0, left }, all = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('latin1').replace(/^(?:From .*\r?\n|\s+)/, '')
  if (!/^[\w-]+\s*:/.test(all)) throw new Error('No mail')
  const mail = part(all)
  return { about: about(mail.head), text: inside(mail, found, 0), files: found.files }
}

const SIGNS = new Map(Object.entries({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', bull: '•', middot: '·', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', times: '×', frac12: '½', lrm: '', rlm: '', zwnj: '', shy: '' }))
const plain = (text: string) => text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w+));?/gi, (all, ten?: string, hex?: string, sign?: string) =>
  sign ? SIGNS.get(sign.toLowerCase()) ?? all : String.fromCodePoint(Math.min(0x10ffff, ten ? Number(ten) : parseInt(hex!, 16))))
/** open: how many rows the cell of a column still goes down. wide: how many columns the open cell takes, 0 between the cells. before: the words in front of the table. */
type Table = { rows: string[]; row: string[] | null; open: number[]; wide: number; before: string }
/** Takes out everything from a tag up to the first end of the same name. A tag without an end stays: nobody knows how far it goes. upTo: where the tag itself ends, -1 when it is none of those. */
function without(html: string, tags: RegExp, upTo: (from: number, named: number) => number): string {
  const ends = new Map<string, number[]>()
  for (const { 0: tag, 1: name, index } of html.matchAll(/<\/(\w+)\s*>/g)) {
    const all = ends.get(name.toLowerCase())
    if (all) all.push(index + tag.length); else ends.set(name.toLowerCase(), [index + tag.length])
  }
  for (const all of ends.values()) all.reverse()
  let kept = '', from = 0
  for (const { 0: tag, 1: name, index } of html.matchAll(tags)) {
    const to = index < from ? -1 : upTo(index, index + tag.length), all = to < 0 ? undefined : ends.get(name.toLowerCase())
    while (all?.length && all[all.length - 1] <= to) all.pop()
    if (!all?.length) continue
    kept += html.slice(from, index)
    from = all[all.length - 1]
  }
  return kept + html.slice(from)
}
/** Whether a tag hides what is in it. Several "<" can stand in front of one ">", as in "a <5", and it is looked for once for all of them. */
function hiding(html: string) {
  let end = -1, hides = -1
  return (from: number) => {
    if (from > end) {
      end = html.indexOf('>', from)
      if (end < 0) end = Infinity
      hides = from + (/^.*display\s*:\s*none/is.exec(html.slice(from, end))?.[0].length ?? 0)
    }
    return from < hides && end < Infinity ? end + 1 : -1
  }
}
/** The words of a mail in HTML, with its tables. What its reader does not see is left out. No pattern here goes through the same letters again and again: it begins only where a run of spaces begins, and looks for an end only where there is one. */
export function page(html: string, left = room()): string {
  take(left, 'open', html.length)
  // A tag here takes twice the time of one in an Office file.
  takeTags(left, html, 2)
  let text = ''
  const tables: Table[] = [], size = (said: string, name: string) => Math.min(100, Math.max(1, Number(new RegExp(name + '\\s*=\\s*["\']?(\\d+)', 'i').exec(said)?.[1] ?? 1)))
  /** "^" where a cell of a row above still goes on. */
  const down = ({ row, open }: Table) => { while (row && open[row.length] > 0) { take(left, 'letters', CELL); open[row.length] -= 1; row.push('^') } }
  const endCell = (table: Table) => { if (table.wide) { take(left, 'letters', text.length + CELL * table.wide); table.row!.push(text, ...Array<string>(table.wide - 1).fill('')); table.wide = 0; text = '' } }
  const endRow = (table: Table) => {
    endCell(table); down(table)
    const cells = (table.row ?? []).map(one => one.replace(/(?<!\s)\s*\n\s*/g, '\n').trim()), said = cells.filter(Boolean)
    // One cell alone is there for the look of the page.
    if (said.length) table.rows.push(said.length === 1 ? said[0] : `| ${cells.map(one => one.replace(/\n/g, '<br>')).join(' | ')} |`)
    table.row = null
  }
  const endTable = (table: Table) => { endRow(table); text = table.before + ['', ...table.rows, ''].join('\n') }
  const add = (words: string) => { text += plain(words.replace(/\s+/g, ' ')) }
  const noted = html.lastIndexOf('-->') + 3, shown = html.slice(0, noted).replace(/<!--[\s\S]*?-->/g, '') + html.slice(noted)
  const own = without(shown, /<(script|style|head|title|template)\b/gi, (_from, named) => named), seen = without(own, /<(\w+)\b/g, hiding(own)), end = seen.lastIndexOf('>') + 1
  for (const [, closes, tag, said, words] of seen.slice(0, end).matchAll(/<(\/?)([a-z][\w:]*)(?![\w:])((?:"[^"]*"|'[^']*'|[^>"']+|["'])*)>|([^<]+|<)/gi)) {
    if (words) { add(words); continue }
    const name = tag.toLowerCase(), table = tables[tables.length - 1]
    if (name === 'table') {
      if (!closes) { tables.push({ rows: [], row: null, open: [], wide: 0, before: text }); text = '' } else if (table) endTable(tables.pop()!)
    } else if (table && name === 'tr') { endRow(table); if (!closes) table.row = []; text = '' }
    else if (table && (name === 'td' || name === 'th')) {
      endCell(table)
      if (closes) continue
      table.row ??= []; down(table); text = ''; table.wide = size(said, 'colspan')
      const deep = size(said, 'rowspan') - 1
      for (let i = 0; i < table.wide; i++) table.open[table.row.length + i] = deep
    } else if (name === 'br') text += '\n'
    else if (name === 'li' && !closes) text += '\n- '
    else if (/^h[1-6]$/.test(name)) text += closes ? '\n' : `\n\n${'#'.repeat(Number(name[1]))} `
    else if (/^(?:p|div|ul|ol|blockquote|section|article|header|footer|hr|pre|address)$/.test(name)) text += '\n'
  }
  add(seen.slice(end))
  while (tables.length) endTable(tables.pop()!)
  return text.replace(/(?<![^\S\n])[^\S\n]+(?=\n)/g, '').replace(/\n[^\S\n]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}
