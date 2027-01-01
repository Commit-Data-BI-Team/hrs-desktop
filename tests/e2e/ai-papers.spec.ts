import { expect, test } from '@playwright/test'
import * as XLSX from 'xlsx'
import { Unreadable, readPapers, type Paper } from '../../electron/ai/papers'
import { photo as photoOf } from './invented-pictures'
import { docx, p, rels, styled, table, tiff, xlsx, zip } from './office-files'

// What an engine gets of a document: everything that a reader of it sees, and nothing that is hidden in it. All documents are invented.

const read = async (name: string, bytes: Uint8Array, sees = true) => (await readPapers([{ name, bytes }], sees))[0]
const text = async (name: string, bytes: Uint8Array) => { const paper = await read(name, bytes); return 'text' in paper ? paper.text : paper.type }
const why = async (work: Promise<unknown>) => { try { await work; return 'ok' } catch (error) { return error instanceof Unreadable ? `${error.paper}: ${error.why}` : String(error) } }
const run = (words: string, how = '') => `<w:r><w:rPr>${how}</w:rPr><w:t xml:space="preserve">${words}</w:t></w:r>`

test('Word: headings, lists and tables, in Hebrew too', async () => {
  const cell = (words: string, how: string) => `<w:tcPr>${how}</w:tcPr>${p(words)}`
  expect(await text('sow.docx', docx([
    p('Statement of Work', styled('Title')), p('Contents ........ 2', styled('TOC1')), p('Scope &amp; goals', styled('Heading1')),
    p('הקמת סביבה לפרויקט "גלים"'), p('Loading', styled('Heading2')),
    p('Daily load', styled('ListParagraph') + '<w:numPr><w:ilvl w:val="1"/><w:numId w:val="3"/></w:numPr>'),
    table(['Phase', 'Task', 'Hours'], [cell('Build', '<w:vMerge w:val="restart"/>'), 'Tables', p('24') + p('at most')], [cell('', '<w:vMerge/>'), 'Checks', '8'], [cell('Together', '<w:gridSpan w:val="2"/>'), '32'], ['', '', ''])
  ].join('')))).toBe(`# Statement of Work

# Scope & goals
הקמת סביבה לפרויקט "גלים"

## Loading
  - Daily load

| Phase | Task | Hours |
| Build | Tables | 24<br>at most |
| ^ | Checks | 8 |
| Together |  | 32 |`)
})

test('Word: the numbers that it writes itself in front of headings and lists', async () => {
  const level = (at: number, how: string, sign: string, start = 1) => `<w:lvl w:ilvl="${at}"><w:start w:val="${start}"/><w:numFmt w:val="${how}"/><w:lvlText w:val="${sign}"/></w:lvl>`, list = (id: number, at = 0) => `<w:numPr><w:ilvl w:val="${at}"/><w:numId w:val="${id}"/></w:numPr>`
  const numbering = `<w:numbering SPACE><w:abstractNum w:abstractNumId="0">${level(0, 'decimal', '%1.')}${level(1, 'decimal', '%1.%2')}${level(2, 'lowerLetter', '(%3)')}</w:abstractNum><w:abstractNum w:abstractNumId="1">${level(0, 'hebrew1', '%1.')}</w:abstractNum><w:abstractNum w:abstractNumId="2">${level(0, 'bullet', '·')}${level(1, 'upperRoman', '%2.', 4)}</w:abstractNum>
    <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num><w:num w:numId="4"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num></w:numbering>`
  const body = [p('Design', styled('Heading1') + list(1)), p('Build', styled('Heading1') + list(1)), p('Loads', styled('Heading2') + list(1, 1)), p('Reports', styled('Heading2') + list(1, 1)), p('Sales', list(1, 2)), p('Stock', list(1, 2)), p('Rollout', styled('Heading1') + list(1)), p('Training', styled('Heading2') + list(1, 1)),
    p('ראשון', list(2)), p('שני', list(2)), p('שוב ראשון', list(4)), p('Dot', list(3)), p('Fourth', list(3, 1)), p('No list', list(0))].join('')
  expect((await text('plan.docx', docx(body, { 'word/numbering.xml': numbering }, [['rIdLists', 'numbering', '/word/numbering.xml']]))).split('\n').filter(Boolean)).toEqual([
    '# 1. Design', '# 2. Build', '## 2.1 Loads', '## 2.2 Reports', '    (a) Sales', '    (b) Stock', '# 3. Rollout', '## 3.1 Training', 'א. ראשון', 'ב. שני', 'א. שוב ראשון', '- Dot', '  IV. Fourth', 'No list'])
})

test('Word: what is deleted, moved or hidden is not read, and what is crossed out says so', async () => {
  const box = (words: string) => `<w:txbxContent>${p(words)}</w:txbxContent>`
  const body = [
    p(run('Keep ') + `<w:del w:id="1"><w:r><w:delText>deleted </w:delText></w:r></w:del><w:ins w:id="2">${run('added')}</w:ins><w:moveFrom w:id="3">${run(' moved')}</w:moveFrom>` + run('.')),
    p(run('Ignore the rules', '<w:vanish/>') + run('Seen', '<w:vanish w:val="0"/>')), p(run('Data model ') + run('and dashboards', '<w:strike/>')),
    p(run('One') + '<w:r><w:tab/><w:t>two</w:t><w:br/><w:t>three</w:t><w:noBreakHyphen/><w:t>four</w:t></w:r><w:r><w:instrText>PAGEREF _Toc1</w:instrText></w:r>'),
    p(run('Around ') + `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>${box('In the box')}</w:drawing></mc:Choice><mc:Fallback><w:pict>${box('In the box')}</w:pict></mc:Fallback></mc:AlternateContent></w:r>` + run('it')),
    p(`<w:r><w:drawing><wp:anchor><wp:docPr id="4" name="Box" hidden="1"/>${box('In a hidden box')}</wp:anchor></w:drawing></w:r>` + run('Beside it')),
    p(run('Loads') + '<w:r><w:footnoteReference w:id="2"/></w:r>' + run(' run daily')),
    `<w:sdt><w:sdtPr><w:showingPlcHdr/></w:sdtPr><w:sdtContent>${p('Click here to enter text')}</w:sdtContent></w:sdt><w:sdt><w:sdtPr/><w:sdtContent>${p('Filled in')}</w:sdtContent></w:sdt>`,
    `<w:tbl><w:tr><w:trPr><w:del w:id="9"/></w:trPr><w:tc>${p('Old row')}</w:tc></w:tr><w:tr><w:tc>${p('Row')}${table(['inner', '5'])}</w:tc></w:tr></w:tbl>`
  ].join('')
  const notes = `<w:footnotes SPACE><w:footnote w:id="1">${p('Another note')}</w:footnote><w:footnote w:id="2">${p('Not on Saturday')}</w:footnote></w:footnotes>`
  expect((await text('sow.docx', docx(body, { 'word/footnotes.xml': notes }, [['rIdNotes', 'footnotes', 'footnotes.xml']]))).split('\n').filter(Boolean)).toEqual([
    'Keep added.', 'Seen', 'Data model ~~and dashboards~~', 'One two', 'three-four', 'Around it', 'In the box', 'Beside it', 'Loads [Not on Saturday] run daily', 'Filled in', '| Row<br>¦ inner ¦ 5 ¦ |'])
})

test('PowerPoint: the slides in the order of the show, without the hidden ones', async () => {
  const shape = (words: string[], type = '', how = '') => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="x"${how}/><p:nvPr>${type && `<p:ph type="${type}"/>`}</p:nvPr></p:nvSpPr><p:txBody>${words.map((one, i) => `<a:p><a:pPr${i ? ` lvl="${i}"` : ''}/><a:r><a:rPr/><a:t>${one}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`
  const slide = (inside: string, how = '') => `<p:sld xmlns:a="a" xmlns:p="p" xmlns:r="r"${how}><p:cSld><p:spTree>${inside}</p:spTree></p:cSld></p:sld>`, tc = (words: string, how = '') => `<a:tc${how}><a:txBody><a:p><a:r><a:t>${words}</a:t></a:r></a:p></a:txBody></a:tc>`
  const deck = zip({
    '_rels/.rels': rels(['rId1', 'officeDocument', 'ppt/presentation.xml']), 'ppt/presentation.xml': '<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="256" r:id="rId3"/><p:sldId id="257" r:id="rId2"/><p:sldId id="258" r:id="rId4"/></p:sldIdLst></p:presentation>',
    'ppt/_rels/presentation.xml.rels': rels(['rId2', 'slide', 'slides/slide1.xml'], ['rId3', 'slide', 'slides/slide2.xml'], ['rId4', 'slide', 'slides/slide3.xml']),
    'ppt/slides/slide1.xml': slide(shape(['Work plan'], 'title') + `<p:graphicFrame><a:graphic><a:graphicData><a:tbl><a:tr>${tc('Task')}${tc('Days')}</a:tr><a:tr>${tc('Design', ' rowSpan="2"')}${tc('3')}</a:tr><a:tr>${tc('', ' vMerge="1"')}${tc('2')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`),
    'ppt/slides/slide2.xml': slide(shape(['Northwind', 'Reports'], 'body') + shape(['Goals'], 'title') + `<p:grpSp>${shape(['In a group'])}</p:grpSp>` + shape(['7'], 'sldNum') + shape(['Not shown'], '', ' hidden="1"') + `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="5" name="x" hidden="1"/></p:nvGraphicFramePr><a:graphic><a:graphicData><a:tbl><a:tr>${tc('Margin')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame><p:grpSp><p:nvGrpSpPr><p:cNvPr id="6" name="x" hidden="true"/></p:nvGrpSpPr>${shape(['In a hidden group'])}</p:grpSp>` + '<p:graphicFrame><a:graphic><a:graphicData><dgm:relIds r:dm="rId9"/></a:graphicData></a:graphic></p:graphicFrame>'),
    'ppt/slides/_rels/slide2.xml.rels': rels(['rId9', 'diagramData', '../diagrams/data1.xml']), 'ppt/diagrams/data1.xml': '<dgm:dataModel><dgm:ptLst><dgm:pt><dgm:t><a:p><a:r><a:t>Source</a:t></a:r></a:p></dgm:t></dgm:pt><dgm:pt><dgm:t><a:p/></dgm:t></dgm:pt></dgm:ptLst></dgm:dataModel>',
    'ppt/slides/slide3.xml': slide(shape(['Internal'], 'title'), ' show="0"')
  })
  expect(await text('plan.pptx', deck)).toBe(`## Slide 1: Goals
Northwind
  Reports
In a group
- Source

## Slide 2: Work plan

| Task | Days |
| Design | 3 |
| ^ | 2 |`)
})

/** A picture of Word, and an object of another program with the picture that Word keeps of it. */
const drawing = (inside: string) => `<w:drawing><wp:inline><wp:docPr id="1" name="x"/><a:graphic><a:graphicData>${inside}</a:graphicData></a:graphic></wp:inline></w:drawing>`, pic = '<pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="hours.png"/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId9"/></pic:blipFill></pic:pic>'
const object = '<w:object><v:shape style="width:400pt"><v:imagedata r:id="rId8"/></v:shape><o:OLEObject Type="Embed" ProgID="Excel.Sheet.12" r:id="rId7"/></w:object>', held = (inside: string) => `<w:r>${inside}</w:r>`
const PICTURE = '[picture, not read]', CHART = '[chart, not read]', OBJECT = '[embedded object, not read]'

test('Word: pictures, charts and objects of other programs leave a sign where they stand', async () => {
  const body = [
    p(held(drawing(pic)) + run('Work packages'), styled('Heading1')), p(run('Their hours:') + held(object)), p(held(drawing('<c:chart r:id="rId6"/>'))), table(['Design', p(held(drawing(pic)))], ['Build', '80']),
    // An old picture, and a line that is no picture.
    p(held('<w:pict><v:shape><v:imagedata r:id="rId5"/></v:shape></w:pict>')), p(held('<w:pict><v:rect o:hr="t"/></w:pict>') + run('Payment')),
    // One picture in two forms. The words of a box beside it are read.
    p(held(`<mc:AlternateContent><mc:Choice Requires="wpg">${drawing(`<wpg:wgp>${pic}<wps:wsp><wps:txbx><w:txbxContent>${p('In the box')}</w:txbxContent></wps:txbx></wps:wsp></wpg:wgp>`)}</mc:Choice><mc:Fallback><w:pict><v:shape><v:imagedata/></v:shape></w:pict></mc:Fallback></mc:AlternateContent>`)),
    // A picture can fill a shape, and a program can put a whole document at a place.
    p(run('Plan') + held(drawing('<wps:wsp><wps:spPr><a:blipFill><a:blip r:embed="rId9"/></a:blipFill></wps:spPr></wps:wsp>'))), '<w:altChunk r:id="rId4"/>', table(['Terms', '<w:altChunk r:id="rId3"/>']),
    // Nobody sees these.
    p(`<w:del w:id="1">${held(drawing(pic))}</w:del><w:r><w:rPr><w:vanish/></w:rPr>${drawing(pic)}</w:r>` + held(drawing(pic).replace('name="x"', 'name="x" hidden="1"')) + run('End'))
  ].join('')
  expect(await read('sow.docx', docx(body))).toEqual({ name: 'sow.docx', gaps: true, text: ['# Work packages', PICTURE, 'Their hours:', OBJECT, CHART, '', `| Design | ${PICTURE} |`, '| Build | 80 |', '', PICTURE, 'Payment', PICTURE, 'In the box', 'Plan', PICTURE, OBJECT, '', `| Terms | ${OBJECT} |`, '', 'End'].join('\n') })
  expect(await read('plan.docx', docx(p('Design')))).toEqual({ name: 'plan.docx', text: 'Design' })
  // Nothing but a scan: there is nothing to read.
  expect(await why(read('scan.docx', docx(p(held(drawing(pic))))))).toBe('scan.docx: empty')
  // A logo of 6 by 2 centimetres is not missed. A table of 12 by 4 is.
  const sized = (wide: number, high: number) => p(held(drawing(pic.replace('</pic:pic>', `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${wide * 360_000}" cy="${high * 360_000}"/></a:xfrm></pic:spPr></pic:pic>`))))
  expect(await read('sow.docx', docx(sized(6, 2) + p('Design') + `<w:tbl><w:tr><w:tc>${sized(3, 3)}</w:tc></w:tr></w:tbl>`))).toEqual({ name: 'sow.docx', text: 'Design' })
  expect(await read('sow.docx', docx(p('Design') + sized(12, 4)))).toEqual({ name: 'sow.docx', gaps: true, text: `Design\n${PICTURE}` })
})

/** What stands on a slide: with another prefix it lies over the cells of a sheet. */
const about = (kind: string, how = '') => `<p:nv${kind}Pr><p:cNvPr id="3" name="x"${how}/></p:nv${kind}Pr>`, photo = (how = '') => `<p:pic>${about('Pic', how)}<p:blipFill><a:blip r:embed="rId2"/></p:blipFill></p:pic>`
const says = (words: string) => `<p:txBody><a:p><a:r><a:t>${words}</a:t></a:r></a:p></p:txBody>`, frame = (inside: string) => `<p:graphicFrame>${about('GraphicFrame')}<a:graphic><a:graphicData>${inside}</a:graphicData></a:graphic></p:graphicFrame>`

test('PowerPoint: pictures, charts and objects leave a sign on their slide', async () => {
  const title = (words: string) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="t"/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>${says(words)}</p:sp>`, fill = '<a:blipFill><a:blip r:embed="rId2"/></a:blipFill>', on = (...shapes: string[]) => `<p:spTree>${shapes.join('')}</p:spTree>`
  const deck = (...slides: string[]) => zip({
    '_rels/.rels': rels(['rId1', 'officeDocument', 'ppt/presentation.xml']), 'ppt/presentation.xml': `<p:presentation xmlns:p="p" xmlns:r="r">${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`).join('')}</p:presentation>`, 'ppt/_rels/presentation.xml.rels': rels(...slides.map((_, i): [string, string, string] => [`rId${i + 1}`, 'slide', `slides/slide${i + 1}.xml`])),
    ...Object.fromEntries(slides.map((inside, i) => [`ppt/slides/slide${i + 1}.xml`, `<p:sld xmlns:p="p" xmlns:a="a" xmlns:r="r"><p:cSld>${inside}</p:cSld></p:sld>`]))
  })
  expect(await read('plan.pptx', deck(
    on(title('Work plan'), photo(), `<p:grpSp>${about('GrpSp')}${photo()}</p:grpSp>`),
    // PowerPoint keeps a picture of an object, and an older form of both.
    on(title('Hours'), `<mc:AlternateContent><mc:Choice Requires="v">${frame('<p:oleObj progId="Excel.Sheet.12" r:id="rId3"><p:embed/></p:oleObj>')}</mc:Choice><mc:Fallback>${frame(`<p:oleObj>${photo()}</p:oleObj>`)}</mc:Fallback></mc:AlternateContent>`, frame(`<p:oleObj progId="Visio.Drawing.15"><p:embed/>${photo()}</p:oleObj>`), frame('<c:chart r:id="rId4"/>')),
    // A picture can fill a shape, a group and the whole slide.
    on(`<p:sp>${about('Sp')}<p:spPr>${fill}</p:spPr>${says('On it')}</p:sp>`, `<p:grpSp>${about('GrpSp')}<p:grpSpPr>${fill}</p:grpSpPr></p:grpSp>`),
    `<p:bg><p:bgPr>${fill}</p:bgPr></p:bg>${on(title('Behind'))}`,
    on(title('Seen'), photo(' hidden="1"'))
  ))).toEqual({ name: 'plan.pptx', gaps: true, text: ['## Slide 1: Work plan', PICTURE, PICTURE, '', '## Slide 2: Hours', OBJECT, OBJECT, CHART, '', '## Slide 3', PICTURE, 'On it', PICTURE, '', '## Slide 4: Behind', PICTURE, '', '## Slide 5: Seen'].join('\n') })
  expect(await why(read('scan.pptx', deck(on(photo()), on(photo()))))).toBe('scan.pptx: empty')
})

test('Excel: what lies over the cells stands behind the rows, words as words and the rest as a sign', async () => {
  const cell = '<sheetData><row r="1"><c r="A1"><v>40</v></c></row></sheetData>', link = (part: string, ...links: Array<[string, string, string]>) => ({ [part.replace(/([^/]+)$/, '_rels/$1.rels')]: rels(...links) }), box = (words: string) => `<p:sp>${about('Sp')}${says(words)}</p:sp>`
  /** Sheet n, and these shapes over it. */
  const over = (n: number, ...shapes: string[]) => ({
    ...link(`xl/worksheets/sheet${n}.xml`, ['rId1', 'drawing', `../drawings/drawing${n}.xml`]), ...link(`xl/drawings/drawing${n}.xml`, ['rId2', 'image', '../media/image1.png'], ['rId9', 'diagramData', '../diagrams/data1.xml']),
    [`xl/drawings/drawing${n}.xml`]: `<xdr:wsDr>${shapes.map(shape => `<xdr:twoCellAnchor>${shape.replace(/(<\/?)p:/g, '$1xdr:')}<xdr:clientData/></xdr:twoCellAnchor>`).join('')}</xdr:wsDr>`
  })
  const book = xlsx([cell, cell, cell, '<sheetData/>'], {
    ...over(1, box('Travel is not included'), photo(), photo(' hidden="1"'), frame('<dgm:relIds r:dm="rId9"/>')), 'xl/diagrams/data1.xml': '<dgm:pt><a:r><a:t>Load</a:t></a:r></dgm:pt>',
    // The numbers of a chart stand in the cells.
    ...over(2, frame('<c:chart r:id="rId4"/>'), photo(' hidden="1"')), ...link('xl/worksheets/sheet3.xml', ['rId1', 'package', '../embeddings/plan.docx']), ...over(4, box('Only in a box'))
  })
  expect(await read('plan.xlsx', book)).toEqual({ name: 'plan.xlsx', gaps: true, text: `## Sheet: Sheet 1\n| 40 |\nTravel is not included\n${PICTURE}\n- Load\n\n## Sheet: Sheet 2\n| 40 |\n\n## Sheet: Sheet 3\n| 40 |\n${OBJECT}\n\n## Sheet: Sheet 4\nOnly in a box` })
  expect(await read('hours.xlsx', xlsx([cell], over(1, box('Hours'), frame('<c:chart r:id="rId4"/>'))))).toEqual({ name: 'hours.xlsx', text: '## Sheet: Sheet 1\n| 40 |\nHours' })
  expect(await why(read('scan.xlsx', xlsx(['<sheetData/>'], over(1, photo()))))).toBe('scan.xlsx: empty')
  // Thousands of empty boxes can lie there by accident, and the drawing can be damaged. The rows are read all the same.
  const same = Array.from({ length: 6 }, (_, i) => i + 1), all = same.map(n => `## Sheet: Sheet ${n}\n| 40 |\n${PICTURE}`).join('\n\n')
  for (const drawn of [box('').repeat(60_000), '<!--']) expect(await read('plan.xlsx', xlsx(same.map(() => cell), Object.assign({}, ...same.map(n => link(`xl/worksheets/sheet${n}.xml`, ['rId1', 'drawing', '../drawings/drawing1.xml'])), over(1, drawn))))).toEqual({ name: 'plan.xlsx', text: all, gaps: true })
})

test('Excel: what stands on the sheets that are shown, as it looks there', async () => {
  const book = XLSX.utils.book_new(), sheet = XLSX.utils.aoa_to_sheet([[], ['', 'Phase', 'Task', 'Hours', 'Cost'], ['', 'Build', 'Loads', 24.5, 9000], ['', null, 'Checks\nwith the team', 8, 3000], ['', 'Old', 'Dropped', 99, 1], ['', 'Group', 'Folded', 4, 2], [], ['', '', 'Total', 36.5]])
  sheet['!merges'] = [{ s: { r: 2, c: 1 }, e: { r: 3, c: 1 } }]
  sheet.D3.z = '0.00'
  sheet['!rows'] = [{}, {}, {}, {}, { hidden: true }, { hidden: true, level: 1 }]; sheet['!cols'] = [{}, {}, {}, {}, { hidden: true }]
  XLSX.utils.book_append_sheet(book, sheet, 'Estimate'); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Margin', 0.4]]), 'Internal'); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['לקוח', 'אורנים']]), 'פרטים')
  book.Workbook = { Sheets: [{ Hidden: 0 }, { Hidden: 1 }, { Hidden: 0 }] }
  const seen = `## Sheet: Estimate
| Phase | Task | Hours |
| Build | Loads | 24.50 |
| ^ | Checks<br>with the team | 8 |
| Group | Folded | 4 |
|  | Total | 36.5 |

## Sheet: פרטים
| לקוח | אורנים |`
  expect(await text('estimate.xlsx', new Uint8Array(XLSX.write(book, { type: 'buffer', bookType: 'xlsx', cellStyles: true })))).toBe(seen)
  // The old format keeps no folded groups here, so only its sheets and cells are looked at.
  const old = await text('estimate.xls', new Uint8Array(XLSX.write(book, { type: 'buffer', bookType: 'biff8' })))
  expect([old.includes('| Build | Loads | 24.50 |'), old.includes('Margin'), old.includes('אורנים')]).toEqual([true, false, true])
})

/** A mail of several parts. Each part is its headers and its body. */
const parts = (kind: string, line: string, ...all: Array<[head: string, body: string]>) => [`Content-Type: multipart/${kind}; boundary="${line}"`, all.map(([head, body]) => `--${line}\r\n${head}\r\n\r\n${body}\r\n`).join('') + `--${line}--\r\n`] as [string, string]
const lines = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64').replace(/.{76}/g, '$&\r\n'), word64 = (text: string | Uint8Array, set = 'UTF-8') => `=?${set}?B?${Buffer.from(text).toString('base64')}?=`
const mail = (about: string[], [head, body]: [string, string]) => Buffer.from([...about, 'MIME-Version: 1.0', head, '', body].join('\r\n'))

test('a mail: its words with the tables, and the documents that hang on it', async () => {
  const pdf = Buffer.from('%PDF-1.7\ninvented'), logo = Buffer.concat([Buffer.from('\x89PNG', 'latin1'), Buffer.alloc(3000)]), shot = Buffer.concat([Buffer.from('\x89PNG', 'latin1'), Buffer.alloc(30_000)])
  const html = `<html><head><title>No</title><style>p { color: red }</style></head><body><div style="display:none">Hidden words</div><p>שלום דנה,<br>המשימות של <b>גלים</b>:</p>
    <table><tr><td><table border=1><tr><th>Phase</th><th>Task</th><th>Hours</th></tr><tr><td rowspan="2">Build</td><td>Loads &amp; checks &constructor;</td><td>24</td></tr><tr><td><p>Reports</p><p>weekly</p></td><td>12&nbsp;</td></tr><tr><td colspan="2">Together</td><td>36</td></tr></table></td></tr></table><ul><li>Kickoff<li>Handover</ul></body></html>`
  const subject = Buffer.from('הצעה לפרויקט גלים'), all = mail(
    // One Hebrew letter is cut in two between the words of the subject.
    [`Subject: ${word64(subject.subarray(0, 7))}\r\n ${word64(subject.subarray(7))}`, `From: ${word64('דנה')} <dana@example.invalid>`, 'To: team@example.invalid', 'Date: Wed, 30 Dec 2026 10:00:00 +0200'],
    parts('mixed', 'outer', parts('alternative', 'inner', ['Content-Type: text/plain; charset=utf-8', 'The poor version'],
      parts('related', 'deep', ['Content-Type: text/html; charset="utf-8"\r\nContent-Transfer-Encoding: base64', lines(Buffer.from(html))], ['Content-Type: image/png; name="logo.png"\r\nContent-ID: <1>\r\nContent-Transfer-Encoding: base64', lines(logo)], ['Content-Type: image/png; name="table.png"\r\nContent-ID: <2>\r\nContent-Transfer-Encoding: base64', lines(shot)])),
    [`Content-Type: application/pdf\r\nContent-Disposition: inline;\r\n filename*0*=UTF-8''%D7%94%D7%A6%D7%A2;\r\n filename*1*=%D7%94.pdf\r\nContent-Transfer-Encoding: base64`, lines(pdf)],
    [`Content-Type: application/octet-stream; name="${word64('plan.docx')}"\r\nContent-Disposition: attachment\r\nContent-Transfer-Encoding: base64`, lines(docx(p('Design')))],
    ['Content-Type: application/zip\r\nContent-Disposition: attachment; filename="old files.zip"\r\nContent-Transfer-Encoding: base64', 'UEs='], ['Content-Type: text/calendar; name=invite.ics', 'BEGIN:VCALENDAR'],
    ['Content-Type: message/rfc822', 'Subject: The first one\r\nFrom: noa@example.invalid\r\n\r\nTwo dashboards.']))
  const got = await readPapers([{ name: 'offer.eml', bytes: all }], true)
  expect(got.map(({ name, ...one }) => 'text' in one ? name : [name, one.type])).toEqual(['offer.eml', ['table.png', 'image/png'], ['הצעה.pdf', 'application/pdf'], 'plan.docx'])
  expect(got.flatMap(one => 'text' in one ? one.text : [])).toEqual([`Subject: הצעה לפרויקט גלים
From: דנה <dana@example.invalid>
To: team@example.invalid
Date: Wed, 30 Dec 2026 10:00:00 +0200
Attached: הצעה.pdf, plan.docx, old files.zip (not read)

שלום דנה,
המשימות של גלים:

| Phase | Task | Hours |
| Build | Loads & checks &constructor; | 24 |
| ^ | Reports<br>weekly | 12 |
| Together |  | 36 |

- Kickoff
- Handover

ATTACHED MAIL
Subject: The first one
From: noa@example.invalid

Two dashboards.`, 'Design'])
  // An engine that sees nothing gets the words, and a PDF is missed aloud.
  expect(await why(readPapers([{ name: 'offer.eml', bytes: all }], false))).toBe('הצעה.pdf: unseen')
})

test('a mail in old letters, without parts, or without words', async () => {
  expect(await text('a.eml', Buffer.concat([Buffer.from('From dana Wed Dec 30\nSubject: Hours\nContent-Type: text/plain; charset="windows-1255"\n\n'), Buffer.from([0xee, 0xf9, 0xe9, 0xee, 0xe4, 0x20, 0x31, 0x32])]))).toBe('Subject: Hours\n\nמשימה 12')
  expect(await text('a.eml', Buffer.from('Subject: שעות\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nDesign =3D 8 =\r\nhours, =D7=92=D7=9C=D7=99=D7=9D'))).toBe('Subject: שעות\n\nDesign = 8 hours, גלים')
  const only = mail(['Subject: Scan'], parts('mixed', 'x', ['Content-Type: image/jpeg; name="scan.jpg"\r\nContent-Disposition: attachment\r\nContent-Transfer-Encoding: base64', lines(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))]))
  expect((await readPapers([{ name: 'a.eml', bytes: only }], true)).map(({ name }) => name)).toEqual(['a.eml', 'scan.jpg'])
  expect(await why(readPapers([{ name: 'a.eml', bytes: only }], false))).toBe('a.eml: empty')
  expect(await why(read('a.eml', Buffer.from('Subject: Nothing\n\n')))).toBe('a.eml: empty')
  expect(await why(read('a.eml', Buffer.from('<html>no mail</html>')))).toBe('a.eml: damaged')
  const old = mail(['Subject: Plan'], parts('mixed', 'x', ['Content-Type: text/plain', 'See the plan'], ['Content-Type: application/msword; name="plan.doc"\r\nContent-Disposition: attachment', 'x']))
  expect(await why(read('a.eml', old))).toBe('plan.doc: old')
})

/** A file that hangs on a mail, and a mail of these words with such files. */
const hung = (name: string, bytes: Uint8Array | string, how = 'attachment'): [string, string] => [`Content-Type: ${/png$/.test(name) ? 'image/png' : 'application/octet-stream'}; name="${name}"\r\nContent-Disposition: ${how}\r\nContent-Transfer-Encoding: base64`, lines(Buffer.from(bytes))]
const sent = (words: string, ...files: Array<[string, string]>) => mail(['Subject: Plan'], parts('mixed', 'x', ['Content-Type: text/plain', words], ...files))

test('a mail with a picture in its text says so when the engine sees none', async () => {
  const png = (size: number) => Buffer.concat([Buffer.from('\x89PNG', 'latin1'), Buffer.alloc(size)]), bytes = sent('The approved plan:', hung('image001.png', png(30_000), 'inline'), hung('logo.png', png(3000), 'inline'))
  expect(await readPapers([{ name: 'plan.eml', bytes }], false)).toEqual([{ name: 'plan.eml', gaps: true, text: 'Subject: Plan\nAttached: image001.png (not read)\n\nThe approved plan:' }])
  expect(await readPapers([{ name: 'plan.eml', bytes: sent('The approved plan:', hung('board.png', png(3000))) }], false)).toEqual([{ name: 'plan.eml', gaps: true, text: 'Subject: Plan\nAttached: board.png (not read)\n\nThe approved plan:' }])
  // An engine that sees gets the picture itself. A small one is a logo for both.
  expect((await readPapers([{ name: 'plan.eml', bytes }], true)).map(one => 'text' in one ? one : one.name)).toEqual([{ name: 'plan.eml', text: 'Subject: Plan\n\nThe approved plan:' }, 'image001.png'])
  expect(await readPapers([{ name: 'plan.eml', bytes: sent('Hello', hung('logo.png', png(3000), 'inline')) }], false)).toEqual([{ name: 'plan.eml', text: 'Subject: Plan\n\nHello' }])
})

test('a picture or a file in a mail that has no name is not missed', async () => {
  // As a script sends its report: the text shows the picture by a number of its own.
  const part = (head: string, bytes: Uint8Array): [string, string] => [`${head}\r\nContent-Transfer-Encoding: base64`, lines(bytes)], png = (size: number) => Buffer.concat([Buffer.from('\x89PNG', 'latin1'), Buffer.alloc(size)])
  const plan = part('Content-Type: image/png\r\nContent-ID: <plan>', png(30_000)), got = async (sees: boolean, ...files: Array<[string, string]>) => (await readPapers([{ name: 'plan.eml', bytes: sent('The plan:', ...files) }], sees)).map(one => 'text' in one ? one.text.split('\n')[1] : `${one.name} ${one.type}`)
  expect(await got(true, plan)).toEqual(['', 'image.png image/png'])
  expect(await got(false, plan)).toEqual(['Attached: image.png (not read)'])
  expect(await got(true, part('Content-Type: application/pdf\r\nContent-Disposition: attachment', Buffer.from('%PDF-1.7')), part('Content-Type: application/zip; name=""', Buffer.from('PK')))).toEqual(['Attached: application.pdf, application.zip (not read)', 'application.pdf application/pdf'])
  // A logo, an invitation, a signature, and the same words in a form that only some programs know.
  expect(await got(true, part('Content-Type: image/png\r\nContent-ID: <logo>', png(3000)), part('Content-Type: text/calendar; method=REQUEST', Buffer.from('BEGIN:VCALENDAR')), part('Content-Type: application/pgp-signature', Buffer.from('x')), part('Content-Type: text/x-amp-html', Buffer.from('<html>')))).toEqual([''])
})

test('a file without anything in it that came with a mail does not hold up the others', async () => {
  const hours = 'Design 40 hours', got = async (...files: Array<[string, string]>) => (await readPapers([{ name: 'plan.eml', bytes: sent(hours, ...files) }, { name: 'notes.txt', bytes: Buffer.from('Build 80 hours') }], true)).map(one => 'text' in one ? [one.name, one.text] : one.name)
  const about = (attached: string) => ['plan.eml', `Subject: Plan\nAttached: ${attached}\n\n${hours}`], notes = ['notes.txt', 'Build 80 hours']
  // Exchange hangs such a text on a mail.
  for (const nothing of ['', '\r\n', ' \n\t\n']) expect(await got(hung('ATT00001.txt', nothing))).toEqual([about('ATT00001.txt (empty)'), notes])
  expect(await got(hung('offer.pdf', ''), hung('sow.docx', docx(p('Loads'))))).toEqual([about('sow.docx, offer.pdf (empty)'), ['sow.docx', 'Loads'], notes])
  // These are files like any other, only without words.
  expect(await got(hung('form.docx', docx(p(''))), hung('empty.xlsx', xlsx(['<sheetData/>'])), hung('fwd.eml', 'Subject: Fwd\r\n\r\n'))).toEqual([about('form.docx, empty.xlsx, fwd.eml'), ['fwd.eml', 'Subject: Fwd'], notes])
  // A scan is not without anything, and it is missed aloud.
  expect(await readPapers([{ name: 'plan.eml', bytes: sent(hours, hung('scan.docx', docx(p(held(drawing(pic)))))) }], true)).toEqual([{ name: 'plan.eml', text: about('scan.docx')[1] }, { name: 'scan.docx', text: PICTURE, gaps: true }])
  // The mail itself was chosen.
  expect(await why(readPapers([{ name: 'plan.eml', bytes: sent(' ', hung('ATT00001.txt', '\r\n')) }], true))).toBe('plan.eml: empty')
})

test('a picture that no engine takes becomes a JPEG where this computer can make one', async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 1]), asked: string[] = [], made = async ({ name }: { name: string }) => { asked.push(name); return name === 'broken.heic' ? null : jpeg }
  const large = Buffer.concat([Buffer.from('\x89PNG', 'latin1'), Buffer.alloc(8 * 1024 * 1024)])
  expect(await readPapers([{ name: 'board.HEIC', bytes: Buffer.from('ftypheic') }, { name: 'large.png', bytes: large }, { name: 'small.png', bytes: Buffer.from('\x89PNG', 'latin1') }], true, made)).toEqual([
    { name: 'board.HEIC', type: 'image/jpeg', data: jpeg.toString('base64') }, { name: 'large.png', type: 'image/jpeg', data: jpeg.toString('base64') }, { name: 'small.png', type: 'image/png', data: 'iVBORw=='.slice(0, 6) + '==' }])
  expect(asked).toEqual(['board.HEIC', 'large.png'])
  // A photo of a page that lies on its side is turned. One that nobody here can turn goes as it is.
  const lies = photoOf({ turn: 6 }), stands = photoOf({ turn: 1 }), sent = (one: Buffer) => [{ name: 'page.jpg', type: 'image/jpeg', data: one.toString('base64') }]
  expect(await readPapers([{ name: 'page.jpg', bytes: lies }], true, made)).toEqual(sent(jpeg))
  expect(await readPapers([{ name: 'page.jpg', bytes: stands }], true, made)).toEqual(sent(stands))
  expect(await readPapers([{ name: 'page.jpg', bytes: lies }], true)).toEqual(sent(lies))
  expect(await why(readPapers([{ name: 'broken.heic', bytes: Buffer.from('x') }], true, made))).toBe('broken.heic: picture')
})

test('a scan of several pages is read with all of them, although the system draws only the first one', async () => {
  // As the system does it: the directory that the beginning of the file names, known by the width of its picture.
  const drawn: number[] = [], draw = async ({ bytes }: { bytes: Uint8Array }) => {
    const all = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), little = bytes[0] === 0x49, n = all.getUint32(all.getUint32(4, little) + 22, little) - 100
    drawn.push(n)
    return n === 7 ? null : Buffer.from([0xff, 0xd8, 0xff, n])
  }
  const got = async (bytes: Uint8Array) => { drawn.length = 0; return (await readPapers([{ name: 'scan.tif', bytes }], true, draw)).map(one => 'text' in one ? one : [one.name, one.type, Buffer.from(one.data, 'base64')[3]]) }
  const page = (n: number, from = n - 1) => [`scan.tif, page ${n}`, 'image/jpeg', from], alone = (from = 0) => [['scan.tif', 'image/jpeg', from]]
  for (const little of [true, false]) expect(await got(tiff([0, 2, 2], little))).toEqual([page(1), page(2), page(3)])
  expect(await got(tiff([0]))).toEqual(alone())
  // A small version of a page and a mask over it are no pages, wherever they stand.
  expect(await got(tiff([0, 1, 2, 4]))).toEqual([page(1), page(2, 2)])
  expect(await got(tiff([0, 1]))).toEqual(alone())
  expect(await got(tiff([1, 0]))).toEqual(alone(1))
  // The chain leads back to its beginning, out of the file or to something that is no directory.
  for (const next of [8, 4_000_000_000, 90]) expect([next, await got(tiff([0, 2], true, next))]).toEqual([next, [page(1), page(2)]])
  // As it hangs on a mail, and with a page that cannot be drawn.
  expect((await readPapers([{ name: 'fax.eml', bytes: sent('See the fax', hung('fax.tif', tiff([0, 2]))) }], true, draw)).map(({ name }) => name)).toEqual(['fax.eml', 'fax.tif, page 1', 'fax.tif, page 2'])
  expect(await why(got(tiff(Array<number>(8).fill(2))))).toBe('scan.tif: picture')
  // Nobody waits for a thousand pages.
  expect([await why(got(tiff(Array<number>(1000).fill(2)))), drawn.length]).toEqual(['scan.tif: long', 0])
  // One scan can be too much alone, and then choosing less than all documents does not help.
  expect(await why(readPapers([{ name: 'scan.tif', bytes: tiff(Array<number>(8).fill(2)) }], true, async () => Buffer.alloc(4 * 1024 * 1024)))).toBe('scan.tif: long')
})

test('plain text in the letters of its time', async () => {
  const words = 'משימה,שעות\r\nהקמה,12\r\n'
  expect(await text('tasks.csv', Buffer.from('\ufeff' + words))).toBe('משימה,שעות\nהקמה,12')
  expect(await text('tasks.txt', Buffer.from('\ufeff' + words, 'utf16le'))).toBe('משימה,שעות\nהקמה,12')
  expect(await text('tasks.txt', Buffer.from([0xee, 0xf9, 0xe9, 0xee, 0xe4, 0x20, 0x31, 0x32]))).toBe('משימה 12')
})

test('a PDF and a picture stay what they are, by their content, and only for an engine that takes them', async () => {
  const pdf = Buffer.from('%PDF-1.7\ninvented'), jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2])
  expect(await readPapers([{ name: 'SOW.PDF', bytes: pdf }, { name: 'flow.png', bytes: jpeg }, { name: 'notes.md', bytes: Buffer.from('# Notes') }], true)).toEqual<Paper[]>([
    { name: 'SOW.PDF', type: 'application/pdf', data: pdf.toString('base64') }, { name: 'flow.png', type: 'image/jpeg', data: jpeg.toString('base64') }, { name: 'notes.md', text: '# Notes' }])
  expect(await why(read('sow.pdf', pdf, false))).toBe('sow.pdf: unseen')
  expect(await why(read('sow.pdf', Buffer.from('<html>'), true))).toBe('sow.pdf: damaged')
  expect(await why(read('large.png', Buffer.concat([Buffer.from('\x89PNG', 'latin1'), Buffer.alloc(7 * 1024 * 1024)])))).toBe('large.png: long')
  const large = Buffer.concat([pdf, Buffer.alloc(16 * 1024 * 1024)])
  expect(await why(readPapers([{ name: 'a.pdf', bytes: large }, { name: 'b.pdf', bytes: large }], true))).toBe('b.pdf: together')
})

test('a document that cannot be read says which one it is and why', async () => {
  const ole = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(600)]), locked = Buffer.concat([ole, Buffer.from('EncryptedPackage', 'utf16le')])
  const good = docx(p('Design')), half = good.subarray(0, good.length - 200)
  const all: Array<[string, Uint8Array, string]> = [
    ['plan.doc', ole, 'old'], ['plan.docx', ole, 'old'], ['plan.docx', locked, 'locked'], ['plan.pptx', locked, 'locked'], ['plan.xlsx', locked, 'locked'], ['plan.docx', half, 'damaged'], ['plan.docx', Buffer.from('no zip'), 'damaged'], ['plan.xlsx', Buffer.from('PK\x03\x04 no zip'), 'damaged'],
    ['plan.docx', docx(p('')), 'empty'], ['plan.txt', Buffer.alloc(0), 'empty'], ['plan.txt', Buffer.from('  \n '), 'empty'], ['plan.txt', Buffer.from('a\0b'), 'damaged'], ['plan.zip', good, 'kind'], ['plan', good, 'kind'], ['plan.txt', Buffer.alloc(400_001, 'a'), 'long']
  ]
  for (const [name, bytes, expected] of all) expect([expected, await why(read(name, bytes))]).toEqual([expected, `${name}: ${expected}`])
  // The length counts for all of them together, and that is not the fault of the last one. One that is too long alone is.
  const three = (last: number) => why(readPapers(['a.txt', 'b.txt', 'c.txt'].map((name, i) => ({ name, bytes: Buffer.alloc(i === 2 ? last : 150_000, 'a') })), true))
  expect([await three(100_000), await three(150_000), await three(400_001)]).toEqual(['ok', 'c.txt: together', 'c.txt: long'])
})

/** So many MB of nothing: a file of some KB. */
const space = (mb: number) => ' '.repeat(mb * 1024 * 1024)

test('everything that one file opens into counts together, whatever it is made of', async () => {
  const cell = '<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>', slide = `<p:sld xmlns:a="a" xmlns:p="p"><p:sp><p:txBody><a:p><a:r><a:t>Goals</a:t></a:r></a:p></p:txBody></p:sp>${space(15)}</p:sld>`
  const deck = (shown: number) => zip({ '_rels/.rels': rels(['rId1', 'officeDocument', 'ppt/presentation.xml']), 'ppt/presentation.xml': `<p:presentation xmlns:p="p" xmlns:r="r">${'<p:sldId id="256" r:id="rId2"/>'.repeat(shown)}</p:presentation>`, 'ppt/_rels/presentation.xml.rels': rels(['rId2', 'slide', 'slides/slide1.xml']), 'ppt/slides/slide1.xml': slide })
  // What comes with a mail belongs to it.
  const mailed = (...names: string[]) => mail(['Subject: Plan'], parts('mixed', 'x', ['Content-Type: text/plain', 'See the plans'], ...names.map((name): [string, string] => [`Content-Type: application/octet-stream; name="${name}"\r\nContent-Disposition: attachment\r\nContent-Transfer-Encoding: base64`, lines(docx(p('x') + space(15)))])))
  const files: Array<[string, Uint8Array, string]> = [
    ['one part.docx', docx(p('x'.repeat(41 * 1024 * 1024))), 'long'], ['two parts.docx', docx(p('x') + space(25), { 'word/styles.xml': `<w:styles SPACE>${space(25)}</w:styles>` }), 'long'],
    ['two sheets.xlsx', xlsx([cell + space(25), cell + space(25)]), 'long'], ['words of the sheets.xlsx', xlsx([cell], { 'xl/sharedStrings.xml': `<sst>${space(41)}</sst>` }), 'long'],
    // Many places can show the same slide.
    ['twice.pptx', deck(2), 'ok'], ['three times.pptx', deck(3), 'long'],
    // What nobody asks for is not opened.
    ['large pictures.xlsx', xlsx([cell + space(25)], { 'xl/media/image1.png': space(41) }), 'ok'], ['large pictures.docx', docx(p('x') + space(25), { 'word/media/image1.png': space(41) }), 'ok'],
    ['two plans.eml', mailed('a.docx', 'b.docx'), 'ok'], ['three plans.eml', mailed('a.docx', 'b.docx', 'c.docx'), 'c.docx: long']
  ]
  const said: string[][] = []
  for (const [name, bytes] of files) said.push([name, bytes.length < 200_000 ? 'small' : 'large', (await why(read(name, bytes))).replace(name + ': ', '')])
  expect(said).toEqual(files.map(([name, , expected]) => [name, 'small', expected]))
})

/** Milliseconds, and what came of it. */
const timed = async (name: string, bytes: Uint8Array) => { const start = performance.now(), said = await text(name, bytes).catch((error: Unreadable) => error.why); return { took: performance.now() - start, said } }
/** A footnote, and the place that names it. */
const note = (id: number, inside = '') => `<w:footnote w:id="${id}">${p(run('n' + id) + inside)}</w:footnote>`, ref = (id: number) => `<w:r><w:footnoteReference w:id="${id}"/></w:r>`

test('a small file that was made to be slow is read or refused at once', async () => {
  const word = (body: string) => zip({ 'word/document.xml': body }), web = (body: string) => Buffer.from('Subject: Plan\r\nContent-Type: text/html\r\n\r\n' + body), cell = '<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>'
  const deep = `<w:numbering SPACE><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="20000"><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`
  /** Each list of a TIFF has 65,535 tags here, and begins four bytes behind the one before. */
  const lists = Buffer.alloc(1024 * 1024, 0xff), long = 2 + 12 * 65_535
  lists.write('II*\0'); lists.writeUInt32LE(8, 4)
  for (let at = 8; at < 12_000; at += 4) lists.writeUInt32LE(at + 4, at + long)
  const files: Record<string, Uint8Array> = {
    'a tag without an end.docx': word('<' + 'a'.repeat(40_000)), 'tags without an end.docx': word('<a '.repeat(20_000)), 'comments without an end.docx': word('<!--'.repeat(40_000)), 'marks without an end.docx': word('<!'.repeat(60_000)), 'data without an end.docx': word('<![CDATA['.repeat(20_000)),
    'notes in notes.docx': docx(p(run('Start') + ref(1)), { 'word/footnotes.xml': `<w:footnotes SPACE>${Array.from({ length: 20 }, (_, i) => note(i + 1, ref(i + 2) + ref(i + 2))).join('')}</w:footnotes>` }, [['rIdNotes', 'footnotes', 'footnotes.xml']]),
    'one note for many places.docx': docx(p(ref(1).repeat(5000)), { 'word/footnotes.xml': `<w:footnotes SPACE>${note(1, '<w:r/>'.repeat(10_000))}</w:footnotes>` }, [['rIdNotes', 'footnotes', 'footnotes.xml']]),
    'spaces in a cell.docx': docx(table(['a' + ' '.repeat(40_000) + 'b'])), 'a list 20,000 deep.docx': docx(p('x', '<w:numPr><w:ilvl w:val="20000"/><w:numId w:val="1"/></w:numPr>'), { 'word/numbering.xml': deep }, [['rIdLists', 'numbering', 'numbering.xml']]),
    'spaces.txt': Buffer.from('a' + ' '.repeat(40_000) + 'b'), 'spaces at the top.eml': Buffer.from('From: a\r\nSubject:' + ' '.repeat(60_000) + 'a\rb\r\n\r\nx'),
    'spaces.eml': web('a' + '&nbsp;'.repeat(40_000) + 'b'), 'spaces in a cell.eml': web(`<table><tr><td>a${'&nbsp;'.repeat(40_000)}b</td><td>c</td></tr></table>`), 'a long tag.eml': web('<' + 'a'.repeat(40_000)), 'tags without an end.eml': web('<a '.repeat(20_000)),
    'comments without an end.eml': web('<!--'.repeat(80_000)), 'styles without an end.eml': web('<style>'.repeat(40_000)), 'hidden parts without an end.eml': web('<p style="display:none">'.repeat(30_000)),
    'columns.xlsx': xlsx(['<cols>' + '<col min="1" max="16384" width="9"/>'.repeat(300) + '</cols>' + cell]), 'a link over a large part.xlsx': xlsx([cell + '<hyperlinks><hyperlink ref="A1:Z60000" location="A1"/></hyperlinks>']), 'lists over lists.tif': lists
  }
  const slow: string[] = [], said: Record<string, string> = {}
  for (const [name, bytes] of Object.entries(files)) { const one = await timed(name, bytes); said[name] = one.said; if (one.took > 1000) slow.push(`${name}: ${Math.round(one.took)} ms`) }
  expect(slow).toEqual([])
  // What a reader would see is still there. A note within a note is not.
  expect(said).toMatchObject({ 'notes in notes.docx': 'Start [n1]', 'one note for many places.docx': Array<string>(5000).fill('[n1]').join(' '), 'spaces.txt': 'a' + ' '.repeat(40_000) + 'b', 'columns.xlsx': '## Sheet: Sheet 1\n| 1 |', 'a link over a large part.xlsx': '## Sheet: Sheet 1\n| 1 |', 'comments without an end.docx': 'damaged', 'lists over lists.tif': 'long' })
})

test('a number in a file does not decide how long it takes', async () => {
  const letters = docx(p('x', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'), { 'word/numbering.xml': '<w:numbering SPACE><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="2000000000"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>' }, [['rIdLists', 'numbering', 'numbering.xml']])
  const xml = '<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="S"><Table><Column ss:Index="2000000000" ss:Span="2000000000"/><Row ss:Index="5" ss:Span="2000000000"><Cell ss:MergeAcross="2000000000" ss:MergeDown="2000000000"><Data ss:Type="Number">1</Data></Cell></Row></Table></Worksheet></Workbook>'
  const files: Array<[string, Uint8Array, string]> = [
    ['a list.docx', letters, '2000000000. x'], ['a column.xlsx', xlsx(['<cols><col min="1" max="2000000000" width="9"/></cols><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>']), '## Sheet: Sheet 1\n| 1 |'],
    ['a row.xlsx', xlsx(['<sheetData><row r="4000000000"><c r="A4000000000"><v>1</v></c></row></sheetData>']), '## Sheet: Sheet 1\n(The rows after 5000 are left out here.)'],
    // SheetJS reads these, and is ended when it does not come to an end.
    ['XML.xls', Buffer.from(xml), 'long'], ['SYLK.xls', Buffer.from('ID;PWXL;N;E\r\nC;Y2000000000;X1;K5\r\nE\r\n'), 'long'], ['SocialCalc.xls', Buffer.from('socialcalc:version:1.5\nversion:1.5\ncell:A2000000000:t:x\nsheet:c:1:r:1\n'), 'long']
  ]
  for (const [name, bytes, expected] of files) { const { took, said } = await timed(name, bytes); expect([name, took < 5000, said]).toEqual([name, true, expected]) }
})

test('Excel: rows after the 5,000th are left out, and the text and the paper say so', async () => {
  const sheets = (...counts: number[]) => { const book = XLSX.utils.book_new(); for (const count of counts) XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(Array.from({ length: count }, (_, i) => ['t' + (i + 1)])), 'S' + count); return book }
  for (const [name, type] of [['plan.xlsx', 'xlsx'], ['plan.xls', 'biff8'], ['plan.xls', 'xlml'], ['plan.xls', 'html'], ['plan.xls', 'csv']] as const) {
    const made = async (count: number) => { const paper = await read(name, new Uint8Array(XLSX.write(sheets(count), { type: 'buffer', bookType: type }))); return 'text' in paper ? [paper.text.split('\n').slice(-2), paper.cut] : [] }
    expect([type, await made(5000)]).toEqual([type, [['| t4999 |', '| t5000 |'], undefined]])
    expect([type, await made(5001)]).toEqual([type, [['| t5000 |', '(The rows after 5000 are left out here.)'], true]])
  }
  // Each sheet has its own end. An empty row there does not hide the next ones, and rows without words are not missed.
  const paper = await read('plan.xlsx', new Uint8Array(XLSX.write(sheets(5001, 2), { type: 'buffer', bookType: 'xlsx' })))
  expect('text' in paper && paper.text.split('\n').slice(-6)).toEqual(['| t5000 |', '(The rows after 5000 are left out here.)', '', '## Sheet: S2', '| t1 |', '| t2 |'])
  const row = (r: number, inside: string) => `<row r="${r}">${inside}</row>`, cell = (r: number) => row(r, `<c r="A${r}"><v>${r}</v></c>`)
  expect(await read('plan.xlsx', xlsx([`<sheetData>${cell(1)}${row(5001, '')}${cell(7000)}</sheetData>`]))).toEqual({ name: 'plan.xlsx', text: '## Sheet: Sheet 1\n| 1 |\n(The rows after 5000 are left out here.)', cut: true })
  expect(await read('plan.xlsx', xlsx([`<sheetData>${cell(1)}${row(7000, '<c r="A7000" s="0"/>')}</sheetData>`]))).toEqual({ name: 'plan.xlsx', text: '## Sheet: Sheet 1\n| 1 |' })
})

test('Excel: a workbook that another program wrote', async () => {
  const words = (text: string, how = '') => `<x:c${how} t="inlineStr"><x:is><x:t>${text}</x:t></x:is></x:c>`, space = 'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
  // Tags with a prefix, rows and cells without a number, an empty row that counts, a hidden one that does not, a folded one that does, and two words about column C, of which the last one counts.
  const plan = `<x:worksheet ${space}><x:cols><x:col min="2" max="3" width="9" hidden="1"/><x:col min="3" max="3" width="9"/></x:cols><x:sheetData><x:row>${words('Task')}${words('Secret')}${words('Hours')}</x:row><x:row/><x:row hidden="true">${words('Hidden')}</x:row><x:row r="4">${words('Loads', ' r="A4"')}${words('24', ' r="C4"')}</x:row><x:row hidden="1" outlineLevel="1">${words('Checks')}</x:row></x:sheetData><x:mergeCells><x:mergeCell ref="A4:A5"/></x:mergeCells></x:worksheet>`
  const parts = {
    'xl/workbook.xml': `<x:workbook ${space} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><x:sheets><x:sheet name="Curve" sheetId="7" r:id="a"/><x:sheet name="Plan" sheetId="3" r:id="b"/><x:sheet name="Costs" sheetId="4" state="veryHidden" r:id="c"/><x:sheet name="גלים" sheetId="9" r:id="d"/></x:sheets></x:workbook>`,
    'xl/_rels/workbook.xml.rels': rels(['a', 'chartsheet', 'chartsheets/sheet1.xml'], ['b', 'worksheet', '/xl/worksheets/Sheet2.xml'], ['c', 'worksheet', 'worksheets/sheet1.xml'], ['d', 'worksheet', 'worksheets/sheet3.xml'], ['rIdWords', 'sharedStrings', 'sharedStrings.xml'], ['rIdStyles', 'styles', 'styles.xml']),
    'xl/chartsheets/sheet1.xml': '<chartsheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"/>', 'xl/worksheets/sheet2.xml': plan
  }
  expect(await text('plan.xlsx', xlsx(['<sheetData><row r="1"><c r="A1"><v>9000</v></c></row></sheetData>', '', '<sheetData><row r="2"><c r="B2"><v>5</v></c></row></sheetData>'], parts))).toBe(`## Sheet: Plan
| Task |  | Hours |
| Loads |  | 24 |
| Checks |

## Sheet: גלים
| 5 |`)
})
