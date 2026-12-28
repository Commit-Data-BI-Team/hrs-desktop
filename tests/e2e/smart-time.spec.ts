import { expect, test } from '@playwright/test'
import { parseSmartTime } from '../../src/smartTime'

const parse = (text: string) => parseSmartTime(text, '2026-01-01')

test('whole workdays are 09:00–18:00 without overriding the calendar selection', () => {
  for (const phrase of ['כל היום', 'כל   היום', 'לכל היום', 'במשך כל היום', 'יום מלא', 'יום שלם',
    'יום עבודה מלא', 'כל יום העבודה', 'all day', 'ALL-DAY', 'full day', 'a full workday', 'the whole day']) {
    expect(parse('נויה ' + phrase), phrase).toEqual({date:null,from:'09:00',to:'18:00',durationMinutes:540,
      remainder:'נויה',warnings:[],fullDay:true})
  }
  expect(parse('אתמול נויה כל היום בדיקות')).toMatchObject({date:'2025-12-31', remainder:'נויה בדיקות',warnings:[]})
  expect(parse('כל היום נויה 15/12/2026')).toMatchObject({date:'2026-12-15',remainder:'נויה',warnings:[]})
  expect(parse('נויה היום')).toMatchObject({date:'2026-01-01',from:null,to:null})
  expect(parse('נויה כל יום')).toMatchObject({from:null,to:null})
})

test('explicit bounds override the whole-day shortcut, not other drafts', () => {
  expect(parse('נויה כל היום עד 14:00')).toMatchObject({from:'09:00',to:'14:00',durationMinutes:300})
  expect(parse('נויה כל היום משעה 10')).toMatchObject({from:'10:00',to:'18:00',durationMinutes:480})
  expect(parse('נויה יום מלא 08:30-16:30')).toMatchObject({from:'08:30',to:'16:30',durationMinutes:480})
  expect(parse('נויה עד 14:00')).toMatchObject({from:null,to:'14:00'})
  for (const phrase of ['כל היום חוץ משעה', 'לא כל היום', 'כמעט כל היום', 'not all day',
    'כל היום עד 08:00','כל היום 2h','כל היום 10:00','כל היום מחר ואתמול','כל היום 9-11 13-15']) {
    expect(parse(phrase),phrase).toMatchObject({from:null,to:null})
    expect(parse(phrase).warnings.length,phrase).toBeGreaterThan(0)
  }
})

test('Hebrew text retains the original non-time words and punctuation', () => {
  expect(parse('אתמול עבדתי בשונות מ־9 עד 12 על Discovery, הכנת מסמך ארכיטקטורה')).toEqual({
    date: '2025-12-31', from: '09:00', to: '12:00', durationMinutes: 180,
    remainder: 'עבדתי בשונות על Discovery, הכנת מסמך ארכיטקטורה', warnings: []
  })
  expect(parse('אתמול שעתיים בנויה משעה 14 בדיקות דאטה')).toEqual({
    date: '2025-12-31', from: '14:00', to: '16:00', durationMinutes: 120,
    remainder: 'בנויה בדיקות דאטה', warnings: []
  })
  expect(parse('VDA-486 מ־8:30 עד 10:00 פגישת אפיון')).toEqual({
    date: null, from: '08:30', to: '10:00', durationMinutes: 90,
    remainder: 'VDA-486 פגישת אפיון', warnings: []
  })
})

test('short ranges are normalized without choosing an implicit date', () => {
  for (const phrase of ['9–11', '09:00-11:00', 'מ-9 עד 11', 'מ9 עד 11', 'from 9 to 11', '9 to 11', 'בין 9 ל-11', 'between 9 and 11']) {
    expect(parse('אופק ' + phrase + ' הכנת מסמך')).toEqual({
      date: null, from: '09:00', to: '11:00', durationMinutes: 120, remainder: 'אופק הכנת מסמך', warnings: []
    })
  }
})

test('spoken hours require explicit markers and leave customer and comment text intact', () => {
  expect(parse('אתמול עבדתי באורן מתשע עד אחת עשרה על Discovery, סקרתי מסמכי אפיון')).toEqual({
    date: '2025-12-31', from: '09:00', to: '11:00', durationMinutes: 120,
    remainder: 'עבדתי באורן על Discovery, סקרתי מסמכי אפיון', warnings: []
  })
  for (const [phrase, from, to] of [
    ['מתשע וחצי עד שתים עשרה', '09:30', '12:00'], ['מתשע ורבע ועד שתיים עשרה', '09:15', '12:00'],
    ['משעה תשע עד 11', '09:00', '11:00'], ['מ-9 עד אחת עשרה', '09:00', '11:00'],
    ['בין תשע לאחת עשרה', '09:00', '11:00'], ['from nine to eleven', '09:00', '11:00'],
    ['between Nine and Eleven', '09:00', '11:00'], ['שלוש שעות משעה תשע', '09:00', '12:00']
  ]) {
    expect(parse(phrase), phrase).toMatchObject({ from, to, warnings: [], remainder: '' })
  }
  for (const text of ['בדקתי תשע מערכות ואחת עשרה משימות', 'one-to-one review', 'nine-eleven', 'אחת עשרה בדיקות',
    'migrated from one team to another', 'phone PM']) {
    expect(parse(text)).toEqual({ date: null, from: null, to: null, durationMinutes: null, remainder: text, warnings: [] })
  }
})

test('durations after end markers do not supply implicit starts', () => {
  for (const phrase of ['עד 11 במשך שעתיים', 'עד שעה 11 שעתיים', 'עד אחת עשרה לשעתיים', 'עד לשעה אחת עשרה שעתיים']) {
    expect(parse(phrase), phrase).toEqual({
      date: null, from: null, to: '11:00', durationMinutes: 120, remainder: '', warnings: []
    })
  }
  expect(parse('עד אחת עשרה וחצי במשך שעה וחצי')).toMatchObject({ from: null, to: '11:30', durationMinutes: 90 })
  expect(parse('עד אחת עשרה וחצי שעה וחצי')).toMatchObject({ from: null, to: '11:30', durationMinutes: 90 })
})

test('past and future calendar phrases consume only the date and interval', () => {
  for (const [phrase, date] of [
    ['מחר', '2026-01-02'], ['Tomorrow', '2026-01-02'], ['מחרתיים', '2026-01-03'],
    ['day after tomorrow', '2026-01-03'], ['the day before yesterday', '2025-12-30'], ['שלשום', '2025-12-30'],
    ['בעוד 3 ימים', '2026-01-04'], ['לפני 4 ימים', '2025-12-28'], ['בעוד יומיים', '2026-01-03'],
    ['in 10 days', '2026-01-11'], ['1 day ago', '2025-12-31'], ['3 days ago', '2025-12-29'],
    ['שבוע הבא', '2026-01-08'], ['בשבוע הבא', '2026-01-08'], ['בעוד שבוע', '2026-01-08'],
    ['לפני שבוע', '2025-12-25'], ['בשבוע שעבר', '2025-12-25'], ['בשבוע הקודם', '2025-12-25'],
    ['next week', '2026-01-08'], ['last week', '2025-12-25'], ['ב-15.01.2026', '2026-01-15'],
  ]) {
    expect(parse('Acme ' + phrase + ' 9-11 בדיקות API v1.2.3'), phrase).toEqual({
      date, from:'09:00', to:'11:00', durationMinutes:120, remainder:'Acme בדיקות API v1.2.3', warnings:[]
    })
  }
  expect(parse('כל היום מחר')).toEqual({ date:'2026-01-02', from:'09:00', to:'18:00',
    durationMinutes:540, remainder:'', warnings:[], fullDay:true })
  expect(parse('מחרתיים שעתיים')).toMatchObject({date:'2026-01-03',from:null,to:null,durationMinutes:120})
  expect(parse('מחר 9-11 בדקתי גרסה: 12.04.2026')).toMatchObject({
    date:'2026-01-02',remainder:'בדקתי גרסה: 12.04.2026',warnings:[]
  })
})

test('explicit weekday direction picks the strictly next or previous occurrence', () => {
  for (const [phrase, date] of [
    ['ביום ראשון הבא', '2026-01-04'], ['ביום ראשון הקודם', '2025-12-28'],
    ["ביום א' שעבר", '2025-12-28'], ['בשבת הבאה', '2026-01-03'], ['בשבת הקודמת', '2025-12-27'],
    ['next Monday', '2026-01-05'], ['last Sunday', '2025-12-28'],
    ['on NEXT   Thursday', '2026-01-08'], ['ביום חמישי שעבר', '2025-12-25'],
  ]) {
    expect(parse(phrase), phrase).toEqual({date,from:null,to:null,durationMinutes:null,remainder:'',warnings:[]})
  }
})

test('calendar arithmetic crosses month, leap day and year boundaries', () => {
  for (const [today, phrase, date] of [
    ['2024-02-28','מחר','2024-02-29'], ['2024-02-28','the day after tomorrow','2024-03-01'],
    ['2024-03-01','day before yesterday','2024-02-28'], ['2025-02-28','in 1 day','2025-03-01'],
    ['2026-12-31','מחר','2027-01-01'], ['2027-01-02','לפני יומיים','2026-12-31'],
    ['2026-12-31','בעוד שבוע','2027-01-07'], ['2026-12-31','next Friday','2027-01-01']
  ]) {
    expect(parseSmartTime(phrase,today),phrase).toMatchObject({date,remainder:'',warnings:[]})
  }
})

test('ambiguous or invalid dates do not silently select today', () => {
  for (const phrase of ['יום ראשון', 'ביום שני', 'בשבת', 'Monday', 'not tomorrow', 'לא מחר',
    'in -2 days', 'לפני 1.5 ימים', '1.5 days ago', 'in 99999999 days', '31.04.2026', '0000-01-01']) {
    const result = parse(phrase + ' 9-11')
    expect(result,phrase).toMatchObject({date:null,from:null,to:null,durationMinutes:null})
    expect(result.warnings,phrase).toContain('Check the calendar date.')
  }
  for (const phrase of ['מחר ומחרתיים', 'tomorrow last Sunday', 'בעוד שבוע 2026-01-02']) {
    expect(parse(phrase + ' 9-11'),phrase).toMatchObject({date:null,from:null,to:null,warnings:['Specify one date.']})
  }
})

test('partial times stay partial, including a duration with no start', () => {
  expect(parse('אתמול אופק עד 11 הכנת מצגת')).toEqual({
    date: '2025-12-31', from: null, to: '11:00', durationMinutes: null, remainder: 'אופק הכנת מצגת', warnings: []
  })
  expect(parse('2h until 14:00')).toMatchObject({ from: null, to: '14:00', durationMinutes: 120 })
  expect(parse('שעתיים וחצי')).toMatchObject({ from: null, to: null, durationMinutes: 150 })
  expect(parse('from 8:15')).toMatchObject({ from: '08:15', to: null, durationMinutes: null })
})

test('durations use a supplied start only', () => {
  for (const [phrase, to] of [
    ['2h from 14:00', '16:00'], ['for 2 hours and 30 minutes at 14', '16:30'],
    ['from 14:00 1.5 hours', '15:30'], ['שעה וחצי בשעה 14', '15:30'],
    ['שלוש שעות ורבע מ-14', '17:15'], ['מ-14 שעה ו-30 דקות', '15:30'],
    ['חצי שעה מ־14', '14:30'], ['ארבעים דקות משעה 14', '14:40'], ['45min from 14', '14:45'],
    ['ב-14 לשעתיים', '16:00']
  ]) {
    expect(parse(phrase), phrase).toMatchObject({ from: '14:00', to, warnings: [], remainder: '' })
  }
})

test('calendar dates use the supplied local day, including leap days', () => {
  expect(parseSmartTime('Yesterday', '2024-03-01').date).toBe('2024-02-29')
  for (const phrase of ['היום', 'today', 'ב-1/1/2026', 'on 2026-01-01', 'בתאריך 1/1/2026']) {
    expect(parse(phrase + ' 9:00-11:30')).toEqual({
      date: '2026-01-01', from: '09:00', to: '11:30', durationMinutes: 150, remainder: '', warnings: []
    })
  }
  for (const phrase of ['yesterday today', 'אתמול והיום', 'אתמול 1/1/2026', '31/04/2026', '2025-02-29', '2026-13-01', '1/1/26']) {
    expect(parse(phrase).date).toBeNull()
    expect(parse(phrase).warnings.length).toBeGreaterThan(0)
  }
})

test('invalid clocks, ambiguous intervals and overnight entries require review', () => {
  for (const phrase of [
    '9-11 13-14', '9-11 from 12', 'from 8 from 9', '09:60-11', '9:5-12', 'until 24:00',
    '9-9', '22-1', 'from 22 2h', '9-11 1h', 'from 14 0h', '1h 2h',
    '9–11 ו־12–15', 'מ-9 עד 11 ועד 13', '9-11 13:30', '9-11 pm', '9-11 בלילה',
    'מתשע עד אחת עשרה בלילה', 'from nine AM to eleven PM', 'מתשע עד אחת', 'מתשע עד אחת עשרה 13-14'
  ]) {
    const result = parse(phrase)
    expect(result.warnings.length, phrase).toBeGreaterThan(0)
    expect(result, phrase).toMatchObject({ from: null, to: null, durationMinutes: null })
  }
})

test('project names, Jira keys, version numbers and counts are not clocks', () => {
  for (const text of ['VDA-486', 'VDA-9-11', 'Data-Pipeline 2', 'API v1.9-11', 'תיקון 12 תקלות בגרסה 2.0', 'טיפול ב-5 משימות',
    'API v12.04.2026', 'Release 12.04.2026', 'עדכון לגרסה 12.04.2026', 'בדיקות 1.2.3', 'version 12.04.2026.2']) {
    expect(parse(text)).toEqual({ date: null, from: null, to: null, durationMinutes: null, remainder: text, warnings: [] })
  }
})
