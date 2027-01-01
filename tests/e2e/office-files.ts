import { crc32, deflateRawSync } from 'node:zlib'

// Office files and scans for the tests, made of invented parts: only what a reader looks at, in the way Word and PowerPoint write it.

/** A ZIP with these parts. */
export function zip(parts: Record<string, string>): Buffer {
  const files: Buffer[] = [], list: Buffer[] = []
  let at = 0
  for (const [name, text] of Object.entries(parts)) {
    const path = Buffer.from(name), raw = Buffer.from(text), data = deflateRawSync(raw), head = Buffer.alloc(30), entry = Buffer.alloc(46)
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8); head.writeUInt32LE(crc32(raw), 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(path.length, 26)
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); head.copy(entry, 10, 8, 28); entry.writeUInt32LE(at, 42)
    files.push(head, path, data); list.push(entry, path)
    at += 30 + path.length + data.length
  }
  const all = Buffer.concat(list), end = Buffer.alloc(22), count = Object.keys(parts).length
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(all.length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...files, all, end])
}

const TYPES = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/', XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
export const rels = (...links: Array<[id: string, type: string, to: string]>) =>
  `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${links.map(([id, type, to]) => `<Relationship Id="${id}" Type="${TYPES}${type}" Target="${to}"/>`).join('')}</Relationships>`

/** A paragraph of Word. `how` stands in front of its text: a style, a list. */
export const p = (text: string, how = '') => `<w:p><w:pPr>${how}</w:pPr>${text.startsWith('<') ? text : `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`}</w:p>`
export const styled = (style: string) => `<w:pStyle w:val="${style}"/>`
/** A table of Word. A cell is its text, or its paragraphs. */
export const table = (...rows: string[][]) => `<w:tbl><w:tblPr/>${rows.map(cells => `<w:tr>${cells.map(cell => `<w:tc>${cell.startsWith('<') ? cell : p(cell)}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`
const STYLES = [['Title', 'Title'], ['Heading1', 'heading 1'], ['Heading2', 'heading 2'], ['TOC1', 'toc 1'], ['ListParagraph', 'List Paragraph']]
export function docx(body: string, more: Record<string, string> = {}, links: Array<[string, string, string]> = []): Buffer {
  const space = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
  return zip({
    '[Content_Types].xml': `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    '_rels/.rels': rels(['rId1', 'officeDocument', 'word/document.xml']),
    'word/document.xml': `${XML}<w:document ${space}><w:body>${body}<w:sectPr/></w:body></w:document>`,
    'word/styles.xml': `${XML}<w:styles ${space}>${STYLES.map(([id, name]) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/></w:style>`).join('')}</w:styles>`,
    ...Object.fromEntries(Object.entries(more).map(([name, text]) => [name, text.replace('SPACE', space)])),
    'word/_rels/document.xml.rels': rels(['rIdStyles', 'styles', 'styles.xml'], ...links)
  })
}

const EXCEL = 'application/vnd.openxmlformats-officedocument.spreadsheetml.', SHEET = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
/** A workbook. Each sheet is what stands inside its <worksheet>. */
export function xlsx(sheets: string[], more: Record<string, string> = {}): Buffer {
  const each = (make: (n: number, inside: string) => string) => sheets.map((inside, i) => make(i + 1, inside)).join(''), override = (name: string, kind: string) => `<Override PartName="/xl/${name}.xml" ContentType="${EXCEL}${kind}+xml"/>`
  return zip({
    '[Content_Types].xml': `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>${override('workbook', 'sheet.main')}${override('sharedStrings', 'sharedStrings')}${override('styles', 'styles')}${each(n => override(`worksheets/sheet${n}`, 'worksheet'))}</Types>`,
    '_rels/.rels': rels(['rId1', 'officeDocument', 'xl/workbook.xml']),
    'xl/workbook.xml': `${XML}<workbook xmlns="${SHEET}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${each(n => `<sheet name="Sheet ${n}" sheetId="${n}" r:id="rId${n}"/>`)}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels(...sheets.map((_, i): [string, string, string] => [`rId${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`]), ['rIdWords', 'sharedStrings', 'sharedStrings.xml'], ['rIdStyles', 'styles', 'styles.xml']),
    ...Object.fromEntries(sheets.map((inside, i) => [`xl/worksheets/sheet${i + 1}.xml`, `${XML}<worksheet xmlns="${SHEET}">${inside}</worksheet>`])),
    'xl/sharedStrings.xml': `${XML}<sst xmlns="${SHEET}"/>`, 'xl/styles.xml': `${XML}<styleSheet xmlns="${SHEET}"/>`,
    ...more
  })
}

/** A TIFF of so many directories, one for each of these kinds: 0 and 2 are pages, 1 is a small version of one, 4 a mask over one. Number n is 100 + n wide. next: the place that the last one names as the next. */
export function tiff(kinds: number[], little = true, next = 0): Uint8Array {
  const size = 2 + 3 * 12 + 4, all = new DataView(new ArrayBuffer(8 + kinds.length * size)), place = (n: number) => 8 + n * size
  all.setUint16(0, little ? 0x4949 : 0x4d4d); all.setUint16(2, 42, little); all.setUint32(4, place(0), little)
  kinds.forEach((kind, n) => {
    all.setUint16(place(n), 3, little)
    for (const [i, [tag, value]] of [[254, kind], [256, 100 + n], [257, 100]].entries()) { const to = place(n) + 2 + 12 * i; all.setUint16(to, tag, little); all.setUint16(to + 2, 4, little); all.setUint32(to + 4, 1, little); all.setUint32(to + 8, value, little) }
    all.setUint32(place(n + 1) - 4, n + 1 < kinds.length ? place(n + 1) : next, little)
  })
  return new Uint8Array(all.buffer)
}
