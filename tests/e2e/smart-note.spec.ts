import { expect, test } from '@playwright/test'
import { smartCatalog, suggestDraft } from '../../src/smartLog'
import { parseSmartTime } from '../../src/smartTime'
import { entryDirection, workComment } from '../../src/smartNote'

const routes=smartCatalog([
  {taskId:11,customerName:'מועדון NOYA',projectName:'אתר חדש נויה',taskName:'שעות מומחה'},
  {taskId:12,customerName:'Acme Labs',projectName:'Project Alpha',taskName:'Design sync'},
  {taskId:13,customerName:'קבוצת אלמוג',projectName:'Portal',taskName:'Discovery'}
],[],[],{})
const today='2026-12-16'
const cases=[
  ['נויה כל היום','שוטף'],
  ['עבדתי בנויה אתמול מ־09:00 עד 18:00','שוטף'],
  ['בפרויקט נויה שעתיים','שוטף'],
  ['אתמול עבדתי באלמוג מ־9 עד 12 על Discovery','שוטף'],
  ['Acme 9–18','שוטף'],
  ['yesterday worked on Acme Labs all day','שוטף'],
  ['09:00-11:00','שוטף'],
  ['נויה 9 עד 12 הכנת דוח BI','הכנת דוח BI'],
  ['נויה כל היום, שדרוג API לגרסה 1.0.24','שדרוג API לגרסה 1.0.24'],
  ['NOYA מ-8:30 עד 12:00 בדיקת 3 דוחות Power BI','בדיקת 3 דוחות Power BI'],
  ['נויה 9-18 הערה: בדיקות SQL, תיקון 2 תקלות','בדיקות SQL, תיקון 2 תקלות'],
  ['אתמול עבדתי באלמוג על Discovery מ־9 עד 12, בדיקת CPI','בדיקת CPI'],
  ['Yesterday Acme Labs from 09:30 to 11:30, Fixed 3 SQL queries','Fixed 3 SQL queries'],
  ['NOYA from 9 to 11 API v2.4 migration','API v2.4 migration'],
  ['עבדתי ב-Acme מתשע עד אחת עשרה תיקנתי 2 דוחות','תיקנתי 2 דוחות'],
  ['הכנת מצגת עבור נויה מ-15 עד 17','הכנת מצגת'],
  ['NOYA 2h from 14:00, Reviewed QA metrics','Reviewed QA metrics'],
  ['נויה שעתיים וחצי משעה 10, פיתוח וניטור','פיתוח וניטור']
]
test('derive descriptions independently of the model and never reinsert a time span',()=>{
  for(const [text,expected] of cases) {
    const times=parseSmartTime(text,today)
    for(const note of [undefined,text,'כל היום','09:00','9-18',expected,'invented activity']) {
      const result=suggestDraft(text,today,routes,note===undefined?undefined:{customer:'',project:'',task:'',note})
      expect.soft(result.comment,text+'; hint: '+note).toBe(expected)
      expect(result).toMatchObject(times)
    }
  }
})
test('the local fallback preserves work, prose and numbers even if the AI truncates',()=>{
  expect(workComment('Acme תיקנתי 3 דוחות API', [routes[1]],'דוחות API')).toBe('תיקנתי 3 דוחות API')
  expect(workComment('בדיקת API v2.0', [], 'API')).toBe('בדיקת API v2.0')
  expect(workComment('Acme 09:00', [routes[1]])).toBe('שוטף')
})
test('hebrew takes priority over a leading Latin identifier; controls stay out of notes',()=>{
  expect(entryDirection('DEV-42 בדיקות API')).toBe('rtl')
  expect(entryDirection('Review SQL 2022')).toBe('ltr')
  expect(entryDirection('')).toBe('ltr')
  expect(entryDirection('09:00 – 18:00')).toBe('ltr')
  expect(suggestDraft('NOYA 9-18 \u2067בדיקות API\u2069',today,routes).comment).toBe('בדיקות API')
})
