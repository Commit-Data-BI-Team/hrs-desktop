import { expect, test } from '@playwright/test'
import { plainQuestion } from '../../src/ai/plain'
import { smartCatalog } from '../../src/smartLog'

// Everyday questions without any language model. What is not surely understood is said, never guessed.
const today = '2026-12-27' // a Sunday
const task = ([customerName, projectName, taskName]: string[], i: number) => ({ customerName, projectName, taskName, taskId: i + 1 })
const routes = smartCatalog([['Dodo', 'Data platform', 'Expert hours'], ['Dodo', 'Data platform', 'Meetings'], ['Dalit', 'BI reports', 'Development'], ['Harbor', 'Portal', 'Support'], ['בנק הצפון', 'מחסן נתונים', 'פיתוח דוחות'], ['בנק הדרום', 'אתר חדש', 'עיצוב'], ['מאי טכנולוגיות', 'ענן', 'הקמה']].map(task), [], [], { Dodo: 'דודו', Dalit: 'דלית' })
/** "2026-12-01..2026-12-31 Dodo by customer list" */
const read = (typed: string) => {
  const got = plainQuestion(typed, today, routes)
  if (!got) return 'no question'
  if ('lost' in got) return 'lost'
  const { about, from, to, versusFrom, versusTo, customers, projects, tasks, words, by, only, list } = got.look
  return [about === 'reports' ? '' : about, from === to ? from : `${from}..${to}`, versusFrom && `versus ${versusFrom === versusTo ? versusFrom : `${versusFrom}..${versusTo}`}`, ...customers, ...projects, ...tasks, words && `"${words}"`, by && `by ${by}`, only, list && 'list'].filter(Boolean).join(' ')
}
const all = (cases: Record<string, string>) => { for (const [typed, want] of Object.entries(cases)) expect.soft(read(typed), typed).toBe(want) }
const DEC = '2026-12-01..2026-12-31', NOV = '2026-11-01..2026-11-30'

test('the time a question names, in Hebrew and in English', () => {
  all({
    'כמה שעות עבדתי החודש?': DEC, 'כמה שעות עבדתי?': DEC, 'כמה שעות עבדתי עד עכשיו': DEC, 'how many hours this month?': DEC, 'כמה שעות בחודש שעבר?': NOV, 'how much did I work last month': NOV,
    'כמה עבדתי בנובמבר': NOV, 'כמה שעות היו לי בחודש נובמבר 2025?': '2025-11-01..2025-11-30', 'how many hours in November?': NOV, 'hours in nov 2025?': '2025-11-01..2025-11-30', 'כמה שעות ב-11/2026?': NOV, 'כמה שעות בחודש שעבר': NOV,
    'כמה שעות עבדתי השבוע?': '2026-12-27..2027-01-02', 'כמה שעות עבדתי בשבוע שעבר?': '2026-12-20..2026-12-26', 'how many hours last week?': '2026-12-20..2026-12-26',
    'כמה שעות עבדתי אתמול?': '2026-12-26', 'כמה שעות היום': '2026-12-27', 'כמה שעות שלשום?': '2026-12-25',
    'כמה שעות ב-7 הימים האחרונים?': '2026-12-21..2026-12-27', 'how many hours in the last 3 days?': '2026-12-25..2026-12-27', 'כמה שעות בשבועיים האחרונים?': '2026-12-14..2026-12-27', 'כמה שעות בשלושת החודשים האחרונים?': '2026-09-28..2026-12-27', 'how much in the past two weeks?': '2026-12-14..2026-12-27',
    'כמה שעות השנה?': '2026-01-01..2026-12-31', 'כמה שעות בשנה שעברה?': '2025-01-01..2025-12-31', 'כמה שעות ב-2025?': '2025-01-01..2025-12-31', 'how many hours in 2026?': '2026-01-01..2026-12-31', 'כמה שעות ברבעון הזה': '2026-10-01..2026-12-31', 'כמה שעות בחודש הזה': DEC, 'כמה שעות בשבוע הזה?': '2026-12-27..2027-01-02', 'כמה שעות בשנה הזאת?': '2026-01-01..2026-12-31', 'how many hours in Q3?': '2026-07-01..2026-09-30', 'כמה שעות ברבעון שעבר?': '2026-07-01..2026-09-30',
    'כמה שעות בין 1.12 ל-15.12?': '2026-12-01..2026-12-15', 'כמה שעות מ-1.12 עד 15.12?': '2026-12-01..2026-12-15', 'כמה שעות מ-1 עד 15 בנובמבר?': '2026-11-01..2026-11-15', 'כמה שעות מה-1 עד ה-15 לחודש?': '2026-12-01..2026-12-15', 'כמה שעות 1-15/11?': '2026-11-01..2026-11-15', 'כמה שעות בין ה-1 ל-5 לחודש?': '2026-12-01..2026-12-05', 'how many hours between the 1st and the 5th of December?': '2026-12-01..2026-12-05', 'hours from 1/12 to 15/12?': '2026-12-01..2026-12-15', 'how many hours between Dec 1 and Dec 15?': '2026-12-01..2026-12-15', 'how many hours Dec 1-15?': '2026-12-01..2026-12-15', 'how many hours from November to December?': '2026-11-01..2026-12-31', 'כמה שעות מנובמבר עד דצמבר?': '2026-11-01..2026-12-31', 'כמה שעות בנובמבר ובדצמבר?': '2026-11-01..2026-12-31',
    'כמה שעות מה-13 לחודש?': '2026-12-13..2026-12-27', 'כמה שעות מתחילת החודש?': '2026-12-01..2026-12-27', 'כמה שעות מתחילת השנה?': '2026-01-01..2026-12-27', 'how much did I work since December 1?': '2026-12-01..2026-12-27', 'how many hours since the beginning of the year?': '2026-01-01..2026-12-27', 'כמה שעות מאז נובמבר?': '2026-11-01..2026-12-27', 'כמה שעות מתחילת השבוע עד אתמול?': 'lost', 'כמה שעות מתחילת החודש עד אתמול?': '2026-12-01..2026-12-26', 'כמה שעות החודש עד היום?': '2026-12-01..2026-12-27'
  })
})

test('single days, also without a month or a year', () => {
  all({
    'מה עשיתי אתמול?': '2026-12-26 list', 'what did I do yesterday': '2026-12-26 list', 'מה דיווחתי ב-13.12?': '2026-12-13 list', 'מה דיווחתי ב-13/12/26?': '2026-12-13 list', 'מה עשיתי ב-13 לחודש?': '2026-12-13 list', 'מה עשיתי ב-13': '2026-12-13 list', 'מה עשיתי ב-29': '2026-11-29 list', 'what did I do on Dec 13?': '2026-12-13 list', 'what did I work on on the 13th?': '2026-12-13 list',
    'מה עשיתי ב-1.3?': '2026-03-01 list', 'מה עשיתי ב-13 בדצמבר 2025?': '2025-12-13 list', 'מה עשיתי ביום שלישי?': '2026-12-22 list', 'מה עשיתי ביום שלישי שעבר?': '2026-12-22 list', "מה עשיתי ביום ג'?": '2026-12-22 list', 'what did I do on Tuesday?': '2026-12-22 list', 'what did I do last Tuesday?': '2026-12-22 list', 'what did I do on December 13, 2025?': '2025-12-13 list', 'what did I do on the 13th of December?': '2026-12-13 list', 'כמה שעות עבדתי ב-13 על דודו?': '2026-12-13 Dodo', 'מה עשיתי ב-13 ב-דצמבר?': '2026-12-13 list', 'מה עשיתי ביום ראשון?': '2026-12-27 list', 'מה עשיתי ביום ראשון שעבר?': '2026-12-20 list', 'מה עשיתי בשבת?': '2026-12-26 list',
    'האם דיווחתי אתמול?': '2026-12-26 list', 'מה דיווחתי ביום חמישי בשבוע שעבר?': '2026-12-24 list', 'what did I do on Thursday last week?': '2026-12-24 list', 'מה עשיתי לפני יומיים?': '2026-12-25 list', 'what did I do 3 days ago?': '2026-12-24 list', 'כמה שעות ב 24.12?': '2026-12-24', 'מה עשיתי ביום 24.12?': '2026-12-24 list', 'did I report yesterday?': '2026-12-26 list', 'מה עשיתי השבוע?': '2026-12-27..2027-01-02 list'
  })
})

test('customers, projects, tasks and words of a comment', () => {
  all({
    'כמה שעות לדודו החודש?': `${DEC} Dodo`, 'כמה שעות דיווחתי על דודו': `${DEC} Dodo`, 'כמה שעות עבדתי על דלית בחודש שעבר?': `${NOV} Dalit`, 'how many hours for Dodo in November?': `${NOV} Dodo`, 'hours for Dodo and Harbor in November?': `${NOV} Dodo Harbor by customer`, 'כמה שעות לדודו ולדלית החודש?': `${DEC} Dodo Dalit by customer`,
    'כמה שעות היו לי בבנק הצפון בשבוע שעבר?': '2026-12-20..2026-12-26 בנק הצפון', 'כמה שעות מומחה עשיתי?': 'lost', 'how many expert hours for Dodo this month?': `${DEC} Dodo Expert hours`, 'כמה שעות על פיתוח דוחות?': `${DEC} פיתוח דוחות`, 'כמה זמן השקעתי במחסן נתונים השנה?': '2026-01-01..2026-12-31 מחסן נתונים', 'how long did I work on the Data platform?': `${DEC} Data platform`,
    'כמה שעות על "דשבורד מכירות" החודש?': `${DEC} "דשבורד מכירות"`, 'how many hours on "Login page"?': `${DEC} "Login page"`, 'כמה שעות על "דודו"?': `${DEC} Dodo`, 'כמה שעות עבדתי במאי?': '2026-05-01..2026-05-31', 'כמה שעות עבדתי עבור מאי טכנולוגיות?': `${DEC} מאי טכנולוגיות`, 'כמה שעות במאי על מאי טכנולוגיות?': '2026-05-01..2026-05-31 מאי טכנולוגיות', 'show me everything for Dodo in December': `${DEC} Dodo by customer`
  })
})

test('sums by customer, project, task, day, week and month, and a second time beside the first', () => {
  all({
    'כמה שעות לפי לקוח החודש?': `${DEC} by customer`, 'כמה שעות לכל לקוח?': `${DEC} by customer`, 'hours by project last month?': `${NOV} by project`, 'how many hours per task for Dodo?': `${DEC} Dodo by task`, 'כמה שעות בכל שבוע?': `${DEC} by week`, 'כמה שעות עבדתי בכל חודש השנה?': '2026-01-01..2026-12-31 by month', 'כמה שעות בכל יום השבוע?': '2026-12-27..2027-01-02 by day',
    'על מה עבדתי החודש?': `${DEC} by customer`, 'על מה עבדתי הכי הרבה השנה?': '2026-01-01..2026-12-31 by customer', 'כמה לקוחות היו לי החודש?': `${DEC} by customer`, 'how many hours a day do I work?': `${DEC} by day`, 'שעות לפי פרויקט בנובמבר': `${NOV} by project`, 'סה"כ שעות החודש': DEC, 'what did I work on last month?': `${NOV} by customer`, 'על אילו לקוחות עבדתי בנובמבר?': `${NOV} by customer`, 'על איזה לקוח עבדתי הכי הרבה?': `${DEC} by customer`, 'which customers did I work for in November?': `${NOV} by customer`, 'על איזה פרויקט עבדתי הכי הרבה השנה?': '2026-01-01..2026-12-31 by project', 'which project did I spend the most time on?': `${DEC} by project`,
    'כמה ימים עבדתי על דודו החודש?': `${DEC} Dodo by day`, 'how many days did I work for Dodo?': `${DEC} Dodo by day`, 'מתי עבדתי על דודו?': `${DEC} Dodo by day`, 'when did I work for Harbor in November?': `${NOV} Harbor by day`,
    'כמה שעות עבדתי החודש לעומת חודש שעבר?': `${DEC} versus ${NOV}`, 'how many hours this month compared to last month?': `${DEC} versus ${NOV}`, 'כמה שעות לדודו בנובמבר לעומת דצמבר?': `${NOV} versus ${DEC} Dodo`, 'כמה שעות נובמבר מול דצמבר': `${NOV} versus ${DEC}`,
    'show my reports from last week': '2026-12-20..2026-12-26 list', 'תראה לי את הדיווחים של השבוע שעבר': '2026-12-20..2026-12-26 list', 'סכם את החודש': `${DEC} by customer`, 'כמה שעות מנובמבר?': NOV, 'כמה עבדתי מנובמבר?': '2026-11-01..2026-12-27', 'פירוט שעות לדודו החודש': `${DEC} Dodo list`
  })
})

test('a report that ends with a question mark is a report', () => {
  all({
    'Dodo 9-12 tickets?': 'no question', 'דודו 9-12 מצגת?': 'no question', 'דודו חצי יום דלית חצי יום?': 'no question', 'Dalit 3 hours yesterday, development?': 'no question',
    'כמה שעות מומחה עשיתי 9-12?': 'lost', 'האם דיווחתי 3 שעות על משהו מוזר?': 'lost', 'something odd?': 'lost'
  })
})

test('days that miss hours, and meetings', () => {
  all({
    'באילו ימים חסרות לי שעות?': 'days 2026-12-01..2026-12-27 gaps list', 'מה חסר לי החודש?': 'days 2026-12-01..2026-12-27 gaps list', 'כמה שעות חסרות לי?': 'days 2026-12-01..2026-12-27 gaps list', 'which days are missing?': 'days 2026-12-01..2026-12-27 gaps list', 'ימים חסרים': 'days 2026-12-01..2026-12-27 gaps list', 'am I missing any hours?': 'days 2026-12-01..2026-12-27 gaps list', 'which days did I miss?': 'days 2026-12-01..2026-12-27 gaps list', 'what is missing last month?': `days ${NOV} gaps list`, 'באילו ימים לא דיווחתי בנובמבר?': `days ${NOV} missing list`, 'which days did I not report?': 'days 2026-12-01..2026-12-27 missing list', "which days haven't I reported?": 'lost', 'which days are not reported': 'days 2026-12-01..2026-12-27 missing list',
    'באילו ימים עבדתי יותר מדי?': 'days 2026-12-01..2026-12-27 over list', 'כמה שעות נוספות היו לי בנובמבר?': `days ${NOV} over list`,
    'אילו פגישות היו לי אתמול?': 'meetings 2026-12-26 list', 'which meetings are not reported?': `meetings ${DEC} toReport list`, 'אילו פגישות לא דיווחתי השבוע?': 'meetings 2026-12-27..2027-01-02 toReport list', 'how many meetings this week?': 'meetings 2026-12-27..2027-01-02'
  })
})

test('two times side by side, and days that are still to come', () => {
  const both = '2026-12-01..2026-12-31 versus 2026-11-01..2026-11-30'
  all({
    'compare November and December': both, 'compare this month to last month by project': `${both} by project`, 'תשווה בין דצמבר לנובמבר לפי לקוח': `${both} by customer`, 'תשווה בין נובמבר לדצמבר לפי לקוח': `${both} by customer`,
    'תשווה את החודש לחודש שעבר': both, 'להשוות בין השבוע לשבוע שעבר': '2026-12-27..2027-01-02 versus 2026-12-20..2026-12-26', 'בוא נשווה בין נובמבר לדצמבר': both, 'compare last week with this week, day by day': '2026-12-27..2027-01-02 versus 2026-12-20..2026-12-26 by day',
    'compare Dodo and Dalit': `${DEC} Dodo Dalit by customer`, 'תשוו בין דודו לדלית': `${DEC} Dodo Dalit by customer`, 'דודו ודלית, כמה שעות כל אחד?': `${DEC} Dodo Dalit by customer`, 'על דודו או דלית, על מי עבדתי יותר?': `${DEC} Dodo Dalit by customer`,
    'break down November by project': `${NOV} by project`, 'תפלח לי את השעות לפי לקוח': `${DEC} by customer`, 'כמה שעות עבדתי כל שבוע?': `${DEC} by week`, 'כמה שעות עבדתי כל חודש?': '2026-01-01..2026-12-31 by month', 'באיזה חודש עבדתי הכי הרבה?': '2026-01-01..2026-12-31 by month',
    'באיזה יום בשבוע אני עובד הכי הרבה?': `${DEC} by weekday`, 'which day of the week do I work most?': `${DEC} by weekday`, 'על מי עבדתי הכי הרבה?': `${DEC} by customer`, 'who did I work for this month?': `${DEC} by customer`,
    'אילו פגישות יש לי מחר?': 'meetings 2026-12-28 list', 'what meetings do I have next week?': 'meetings 2027-01-03..2027-01-09 list', 'מתי הפגישה הבאה שלי?': 'meetings 2026-12-27..2027-01-03 list', 'כמה פעמים נפגשתי עם דודו?': `meetings ${DEC} Dodo`, 'עם מי נפגשתי השבוע?': 'meetings 2026-12-27..2027-01-02 by person'
  })
})

test('what is left, of the month and of a cap, and the hours of the team', () => {
  all({
    'כמה שעות נשארו לי עד סוף החודש?': `days ${DEC} by month`, 'כמה שעות אני צריך לעבוד החודש?': `days ${DEC} by month`, 'כמה שעות עוד אני צריך לדווח השבוע?': 'days 2026-12-27..2027-01-02 by week', 'מה המצב שלי החודש?': `days ${DEC} by month`, 'how am I doing this month?': `days ${DEC} by month`,
    'כמה נשאר מהמכסה של דודו?': 'caps Dodo', 'כמה שעות נשארו לדודו?': 'caps Dodo', 'how much is left of the Dodo cap?': 'caps Dodo', 'אילו מכסות נגמרו?': 'caps over', 'which budgets are exceeded?': 'caps over', 'כמה שעות נוצלו מהמכסה של דודו החודש?': `caps ${DEC} Dodo`, 'אני עומד ביעדים?': 'caps',
    'למי יש הכי הרבה שעות החודש?': `team ${DEC} by person`, 'מי לא דיווח השבוע?': 'team 2026-12-27..2027-01-02 by person missing', 'למי חסרות שעות החודש?': `team ${DEC} by person gaps`, 'מי עבד על דודו?': `team ${DEC} Dodo by person`, 'who worked on Dodo last month?': `team ${NOV} Dodo by person`, 'team hours by customer this month?': `team ${DEC} by customer`,
    'כמה שעות הצוות עבד בנובמבר?': `team ${NOV} by person`, 'מה עשה הצוות אתמול?': 'team 2026-12-26 list'
  })
})

test('what it does not know it does not answer', () => {
  all({
    'כמה שעות עבדתי על פוגו?': 'lost', 'how many hours did Dana work?': 'lost', 'כמה שעות עבדתי בלי דודו?': 'lost', 'כמה שעות בממוצע ביום?': 'lost', 'how many hours without Dodo?': 'lost', 'how many hours except meetings?': 'lost', 'כמה שעות לא עבדתי על דודו?': 'lost', 'למה חסר לי זמן?': 'lost', 'כמה שעות עבדתי על הבנק?': 'lost', 'מתי עבדתי לאחרונה על דודו?': 'lost', 'כמה שעות אעבוד מחר?': 'lost', 'כמה כסף הרווחתי?': 'lost', 'מה השעה?': 'lost', 'כמה שעות עד אתמול?': 'lost', 'כמה שעות ביום ראשון וביום שלישי?': 'lost', 'כמה שעות עבדתי ב-31.2?': 'lost', 'כמה שעות עבדנו על דודו?': 'lost', 'כמה שעות יש לדודו?': 'lost', 'כמה שעות ב-2 הפרויקטים של דודו?': 'lost', 'how many hours may I report?': 'lost', 'what time is it?': 'lost', 'כמה שעות עבדתי בימי שלישי?': 'lost', 'how many hours on Tuesdays?': 'lost', 'מתי הפגישה הבאה עם פוגו?': 'lost', 'מי אני?': 'lost', 'כמה שעות עבדתי כל יום ראשון?': 'lost', 'how many hours did I work every Sunday?': 'lost', 'כמה ימים נשארו עד סוף החודש?': 'lost', 'כמה שעות דנה עבדה?': 'lost', 'תשווה מחירים': 'no question', 'כמה שעות עבדתי החודש ביום שלישי?': 'lost', 'כמה ימי חופש לקחתי?': 'lost', 'כמה שעות דיווחו לדודו?': 'lost'
  })
})

test('a report is never taken for a question', () => {
  all({
    'דודו 9-17': 'no question', 'שעות מומחה דודו 9-12': 'no question', 'missing hours of yesterday Dodo 9-12': 'no question', 'דודו השלמת שעות חסרות 9-12': 'no question', 'צוות דודו 9-12': 'no question', 'מכסה דודו 9-12': 'no question', 'פגישת צוות 9-10': 'no question', 'נשאר לי דודו 9-12': 'no question', 'השווי של דודו 9-12': 'no question', 'דודו חצי יום דלית חצי יום': 'no question', 'סיכום פגישה דודו 9-12': 'no question', 'סיכום דוחות לדלית': 'no question', 'מה-13 לחודש דלית 9-17': 'no question', 'list of reports for Dalit 9-12': 'no question', 'show case for Dodo 10-11': 'no question', 'summary of the project 9-11 Dodo': 'no question', 'total rework of the portal 9-12': 'no question', 'פירוט דרישות 9-12 דלית': 'no question', 'תשלים לי את הימים החסרים עם דודו': 'no question', '': 'no question', 'Dodo 9-12 note: what is missing': 'no question'
  })
})
