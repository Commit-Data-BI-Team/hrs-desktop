import type { WorkRow } from '../../src/botti/contract'

// An invented month of a consultant with four customers, written as such a person writes it. The first word of a line is the matter that this person would
// name when asked; '-' stands for nothing in particular.
type Told = [matter: string, day: number, hours: number, comment: string, more?: Partial<WorkRow>]
const shop = { customer: 'Acme', project: 'Web shop', task: 'BI', taskId: 11 }, lake = { customer: 'Northwind', project: 'Data platform', task: 'Development', taskId: 21 }
const rooms = { customer: 'גלים', project: 'אתר הזמנות', task: 'פיתוח', taskId: 31 }, pines = { customer: 'אורנים', project: 'מחסן נתונים', task: 'יישום', taskId: 41 }
const weekly = { task: 'Meetings', taskId: 12, meeting: true }
const MONTH: [Omit<WorkRow, 'date' | 'minutes'>, Told[]][] = [
  [shop, [
    ['sales', 1, 5, 'איפיון דוח מכירות לפי סניף'], ['weekly', 1, 1, 'Weekly status', weekly], ['daily', 2, .5, 'דיילי', weekly], ['sales', 3, 8, 'המשך דוח מכירות'], ['daily', 4, .5, 'דיילי', weekly], ['sales', 5, 3, 'שיחה עם עומר על דוח מכירות'],
    ['-', 5, 1, 'שוטף'], ['weekly', 8, 1, 'Weekly status', weekly], ['sales', 8, 4, 'דוח מכירות - בדיקות מול כספים'], ['daily', 9, .5, 'דיילי', weekly], ['daily', 11, .5, 'דיילי', weekly], ['board', 12, 4, 'דשבורד הנהלה - אפיון'],
    ['weekly', 15, 1, 'Weekly status', weekly], ['board', 15, 8, 'דשבורד הנהלה, מודל נתונים'], ['daily', 16, .5, 'דיילי', weekly], ['daily', 18, .5, 'דיילי', weekly], ['board', 19, 3, 'המשך דשבורד'], ['weekly', 22, 1, 'Weekly status', weekly],
    ['board', 22, 7, 'דשבורד הנהלה - גרפים'], ['sales', 25, 1.5, 'דוח מכירות: סניף חיפה חסר'], ['daily', 25, .5, 'דיילי', weekly], ['weekly', 29, 1, 'Weekly status', weekly], ['board', 29, 4, 'הצגת דשבורד הנהלה למנכ"ל'], ['-', 30, 1, 'שוטף']
  ]],
  [lake, [
    ['empty', 1, 2, 'NW-118 load fails on empty files'], ['empty', 2, 6, 'NW-118 fix + tests'], ['empty', 4, 2, 'deploy of the empty files fix'], ['orders', 9, 8.5, 'Incremental load for orders'], ['orders', 10, 7, 'orders incremental load, merge logic'],
    ['orders', 12, 4, 'cont.'], ['late', 17, 3, 'nw-131 late orders report'], ['late', 18, 8, 'NW-131'], ['late', 23, 6, 'Late orders report: add carrier'], ['costs', 23, 2, 'call with Omer about BigQuery costs'], ['costs', 26, 1, 'BigQuery costs, list of heavy queries'],
    ['costs', 30, 5, 'BigQuery costs - partitioning']
  ]],
  [rooms, [
    ['search', 2, 3, 'מסך חיפוש חדרים - שינויים לפי הערות של דנה'], ['search', 5, 5, 'חיפוש חדרים, סינון לפי מחיר'], ['card', 10, 2, 'תקלה בתשלום באשראי'], ['card', 11, 6, 'תיקון תשלום אשראי + לוגים'], ['search', 19, 4, 'העלאה לייצור של חיפוש חדרים'],
    ['search', 19, 2, 'בדיקות אחרי העלאה'], ['busy', 25, 6, 'דוח תפוסה - אפיון'], ['busy', 26, 8, 'דוח תפוסה'], ['busy', 30, 3, 'המשך']
  ]],
  [pines, [
    ['map', 4, 6.5, 'מיפוי מקורות'], ['map', 8, 4, 'המשך מיפוי'], ['map', 11, 3, 'פגישת אפיון עם דנה על המיפוי'], ['tables', 16, 8.5, 'טעינת טבלאות לקוחות'], ['tables', 17, 5, 'טעינת טבלאות - הזמנות'], ['tables', 24, 8.5, 'טעינת טבלאות, תיקון כפילויות'],
    ['access', 25, 1, 'הרשאות למשתמשי BI'], ['access', 26, .5, 'הרשאות - משתמש נוסף'], ['tables', 29, 3, 'טבלת לקוחות: שדות חסרים']
  ]]
]
export const month: (WorkRow & { matter: string })[] = MONTH.flatMap(([where, days]) => days.map(([matter, day, hours, comment, more]) => ({ ...where, date: `2026-11-${String(day).padStart(2, '0')}`, minutes: hours * 60, comment, ...more, matter: matter === '-' ? '' : `${where.customer} ${matter}` })))
