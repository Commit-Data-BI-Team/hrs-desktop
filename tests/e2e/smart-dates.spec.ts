// Which days a sentence means, read without a window and without the model. All names are invented.
import { expect, test } from '@playwright/test'
import { type Case, check, read, show, TUESDAY, SUNDAY } from './sentences'

test.describe('an open "from yesterday" behind words of the work belongs to them', () => {
  check(TUESDAY, [
    ['גלים 9-12 המשך מאתמול', '29.12, 9-12 גלים, המשך מאתמול'],
    ['אורנים 9-12 המשך מאתמול', '29.12, 9-12 אורנים?, המשך מאתמול'],
    ['המשך מאתמול גלים 9-12', '29.12, 9-12 גלים, המשך מאתמול גלים'],
    ['גלים 9-12 סיכום פגישה מ-20.12', '29.12, 9-12 גלים, סיכום פגישה מ-20.12'],
    ['גלים 9-12 סיכום פגישות מה-20 לחודש', '29.12, 9-12 גלים, סיכום פגישות מה-20 לחודש'],
    ['גלים 9-12 סגירת פערים מתחילת החודש', '? Does "\u2067מתחילת החודש\u2069" mean every workday from Tue 1 Dec, or is it part of the comment?'],
    ['גלים 9-12 הטעינה מאתמול נכשלה', '29.12, 9-12 גלים, הטעינה מאתמול נכשלה'],
    ['גלים 9-12 טיפול בתקלה מאתמול בלילה', '29.12, 9-12 גלים, טיפול בתקלה מאתמול בלילה'],
    ['גלים 3 שעות המשך מאתמול', '29.12, 180m גלים, המשך מאתמול'],
    ['גלים כל היום המשך מאתמול', '29.12, 9-18 גלים, המשך מאתמול'],
    ['Acme 9-12 follow up from yesterday', '29.12, 9-12 Acme, follow up from yesterday'],
    ['Acme 9-12 data since December 1st', '29.12, 9-12 Acme, data since December 1st'],
    ['Acme 9-12 notes from Sunday', '29.12, 9-12 Acme, notes from Sunday'],
    ['Acme 9-12 copy files from yesterday', '29.12, 9-12 Acme, copy files from yesterday'],
    ['Orchid Labs Dec 24 9-12 follow up from yesterday', '24.12, 9-12 Orchid?, follow up from yesterday'],
    ['Acme from Dec 13 to Dec 15 9-12 follow up from yesterday', '13.12 14.12 15.12, 9-12 Acme, follow up from yesterday'],
    ['גלים 9-12 המשך מאתמול, Acme 13-17', '29.12, 9-12 גלים, המשך מאתמול', '29.12, 13-17 Acme, שוטף'],
    ['Acme 9-12 follow up from yesterday\nגלים 13-17', '29.12, 9-12 Acme, follow up from yesterday', '29.12, 13-17 גלים, שוטף'],
    // No hours at all: they are asked for, and no full days are made up.
    ['המשך מאתמול', '29.12, no hours ?, המשך מאתמול']
  ])
})
test.describe('a day that belongs to a word of the work is not the day of the report, however many tasks the customer has', () => {
  check(TUESDAY, [
    ['אורנים 9-12 הכנה לדמו של מחר', '29.12, 9-12 אורנים?, הכנה לדמו של מחר'],
    ['Orchid Labs 9-12 prep for tomorrow', '29.12, 9-12 Orchid?, prep for tomorrow'],
    ['אורנים 24.12 9-12 הכנה לישיבה של מחר', '24.12, 9-12 אורנים?, הכנה לישיבה של מחר'],
    ['Orchid Labs yesterday 9-12 VAT report 18%', '28.12, 9-12 Orchid?, VAT report 18%'],
    ['גלים כל היום משעה 10', '29.12, 10-18 גלים, שוטף']
  ])
})
test.describe('a real run of days stays one', () => {
  const run = '20.12 21.12 22.12 23.12 24.12 27.12 28.12 29.12'
  check(TUESDAY, [
    ['גלים מאתמול 9-12', '28.12 29.12, 9-12 גלים, שוטף'], ['גלים 9-12 מאתמול', '28.12 29.12, 9-12 גלים, שוטף'], ['גלים 9-17 מ-20.12', run + ', 9-17 גלים, שוטף'],
    ['מ-20.12 גלים 9-17', run + ', 9-17 גלים, שוטף'], ['גלים מ-20.12 9-17 אפיון', run + ', 9-17 גלים, אפיון'], ['אפיון גלים מ-20.12 9-17', run + ', 9-17 גלים, אפיון גלים'],
    ['גלים 9-17 אפיון, מ-20.12', run + ', 9-17 גלים, אפיון'], ['גלים 9-17 אפיון החל מ-20.12', run + ', 9-17 גלים, אפיון'], ['גלים 9-12 בדיקות מ-20.12', run + ', 9-12 גלים, שוטף'],
    ['Acme since Dec 20 2 hours', run + ', 120m Acme, שוטף'], ['I worked at Acme from Dec 20 9-17', run + ', 9-17 Acme, שוטף'], ['Acme two hours from Dec 20', run + ', 120m Acme, שוטף'],
    ['Acme 9-12 design from Dec 13 to Dec 16', '13.12 14.12 15.12 16.12, 9-12 Acme, design'], ['גלים 9-12 אפיון מ-20.12 עד 22.12', '20.12 21.12 22.12, 9-12 גלים, אפיון'],
    ['גלים מה-20 לחודש כל יומיים 9-12 אפיון', '20.12 22.12 24.12 28.12, 9-12 גלים, אפיון'], ['קוקו מאתמול 9-12', '28.12 29.12, 9-12 ?, קוקו']
  ])
})
test.describe('hours of each day are no words of the work', () => {
  const [DECEMBER, REST] = ['1.12 2.12 3.12 6.12 7.12 8.12 9.12 10.12 13.12 14.12 15.12 16.12 17.12 20.12 21.12 22.12 23.12 24.12 27.12 28.12 29.12', ' 30.12 31.12']
  check(TUESDAY, [
    ['גלים 3 שעות ביום השבוע', '27.12 28.12 29.12 30.12 31.12, 180m גלים, שוטף'], ['Acme 3 hours each day this week', '27.12 28.12 29.12 30.12 31.12, 180m Acme, שוטף'],
    ['גלים 3 שעות ביום מתחילת החודש', DECEMBER + ', 180m גלים, שוטף'], ['Acme 3 hours per day since Dec 13', DECEMBER.slice(DECEMBER.indexOf('13.12')) + ', 180m Acme, שוטף'], ['גלים 9-12 ביום מאתמול', '28.12 29.12, 9-12 גלים, שוטף'],
    ...['כל דצמבר', 'מתחילת החודש עד סוף החודש'].map((days): Case => ['גלים 3 שעות ביום ' + days, DECEMBER + REST + ', 180m גלים, שוטף']), ['Acme 3 hours a day from the start of the month until the end of the month', DECEMBER + REST + ', 180m Acme, שוטף'],
    ['Acme 3 hours a day all of December except the 2nd', DECEMBER.replace(' 2.12', '') + REST + ', 180m Acme, שוטף']
  ])
})
test.describe('days in a row are days with a dot, too, also with one digit and with nothing but a space between them', () => {
  const three = '6.12 7.12 8.12, 9-17 גלים, שוטף'
  for (const today of [SUNDAY, '2026-12-08', '2027-01-03']) check(today, [
    ['6.12, 10.12, 13.12 גלים 9-17', '6.12 10.12 13.12, 9-17 גלים, שוטף'], ['6.12, 7.12 ו-8.12 גלים 9-17', three], ['6.12 7.12 8.12 גלים 9-17', three],
    ['גלים 9-17 6.12, 7.12, 8.12', three], ['6.12.2026, 7.12.2026, 8.12.2026 גלים 9-17', three], ['6.12+7.12+8.12 גלים 9-17', three], ['6.12, 7.12 וגם 8.12 גלים 9-17', three],
    ['Acme 9-17 design on 6.12 and 7.12', '6.12 7.12, 9-17 Acme, design'], ['30.12, 31.12, 3.1 גלים 9-17', '30.12 31.12 3.1, 9-17 גלים, שוטף']
  ])
  check(SUNDAY, [
    // Every day has every report, not only the last day.
    ['6.12, 7.12 גלים 9-12, Acme 13-17', '6.12 7.12, 9-12 גלים, שוטף', '6.12 7.12, 13-17 Acme, שוטף'],
    ['אתמול והיום גלים 9-12, Acme 13-17', '26.12 27.12, 9-12 גלים, שוטף', '26.12 27.12, 13-17 Acme, שוטף'],
    ['Dec 13 and Dec 14 Acme 9-12\nגלים 13-17', '13.12 14.12, 9-12 Acme, שוטף', '13.12 14.12, 13-17 גלים, שוטף'],
    ['13.12, 14.12 גלים 9-12, 15.12 Acme 13-17, 17-18', '13.12 14.12, 9-12 גלים, שוטף', '15.12, 13-17 Acme, שוטף', '15.12, 17-18 Acme, שוטף'],
    ['מ-6.12 עד 8.12 גלים 9-12, Acme 13-17', '6.12 7.12 8.12, 9-12 גלים, שוטף', '6.12 7.12 8.12, 13-17 Acme, שוטף'],
    ['13.12-15.12: גלים 9-12', '13.12 14.12 15.12, 9-12 גלים, שוטף']
  ])
})
test.describe('an end by its number behind a start with its month', () => {
  // The end stood in the comment, and every workday up to today was reported.
  const five = '20.12 21.12 22.12 23.12 24.12, 9-17 גלים, שוטף'
  for (const today of [SUNDAY, '2027-01-03']) check(today, [
    ...['מ-20.12 עד ה-24', 'מ-20/12 עד ה-24', 'מה-20.12 עד 24', 'מה-20 לחודש עד ה-24', 'מה-20 בדצמבר עד ה-24', '20.12 עד ה-24', '20/12-24'].map((when): Case => [`גלים ${when} 9-17`, five]),
    ['גלים 9-17 מ-20.12 עד ה-24', five], ['מ-20.12 עד ה-24 גלים 9-17', five], ['Acme from the 20th of December to the 24th 9-17', '20.12 21.12 22.12 23.12 24.12, 9-17 Acme, שוטף'], ['חופש מ-20.12 עד ה-24', '20.12 21.12 22.12 23.12 24.12, 9-18 Vacation, חופש'],
    ['גלים מ-5/11 עד ה-10 9-17', '5.11 8.11 9.11 10.11, 9-17 גלים, שוטף'], ['גלים מ-28.12 עד ה-2 9-17', '28.12 29.12 30.12 31.12, 9-17 גלים, שוטף'], ['גלים מה-15 בדצמבר עד ה-17 לחודש 9-17', '15.12 16.12 17.12, 9-17 גלים, שוטף'],
    ['גלים מ-20.12 עד ה-24 9-17 חוץ מה-22', '20.12 21.12 23.12 24.12, 9-17 גלים, שוטף'], ['גלים מ-20.12 עד ה-20 9-17', '20.12, 9-17 גלים, שוטף'],
    ['Acme from the 20th of November to the 24th 9-17', '22.11 23.11 24.11, 9-17 Acme, שוטף'], ['גלים מה-20 בנובמבר עד ה-24 9-17', '22.11 23.11 24.11, 9-17 גלים, שוטף'], ['גלים מה-28 לחודש עד ה-2 9-17', '28.12 29.12 30.12 31.12, 9-17 גלים, שוטף'],
    // An hour, and words of the work.
    ['גלים מ-20.12 עד 16', '? What are the start and end times?'], ['גלים 20.12 9-17 נתונים עד ה-24', '20.12, 9-17 גלים, נתונים עד ה-24']
  ])
})
test.describe('amounts, versions and tickets never become days', () => {
  const MAY = '2027-05-10', none = (text: string): Case => [`גלים 9-12 ${text}`, '27.12, 9-12 גלים, ' + text]
  check(SUNDAY, [['גלים 1.5, 2.5 שעות', '27.12, 150m גלים, 1.5'], none('שדרוג python 3.11, 3.12'), none('גרסאות 3.12, 4.12'), none('סעיפים 1.12 ו-2.12'), none('טיקטים 4.12, 5.12, 6.12'), none('הכנה ל-3.12, 4.12')])
  check(MAY, [['גלים 9-17 אפיון 1.5, 2.5', '10.5, 9-17 גלים, אפיון 1.5, 2.5'], ['גלים 9.5-10.5', '10.5, no hours גלים, 9.5-10.5'], ['5.5, 6.5 גלים 9-17', '5.5 6.5, 9-17 גלים, שוטף'],
    ['גלים 8.5 שעות', '10.5, 510m גלים, שוטף'], ['גלים 5.5 8.5 שעות', '5.5, 510m גלים, שוטף'], ['5.5, 6.5, 8.5 שעות גלים', '? Is 8.5 שעות the total across those 2 days, or 8.5 שעות each day?']])
})
test.describe('a day without its month', () => {
  // In the first days of a month a day more than two weeks ahead is one of the month that just ended.
  check('2027-01-03', [
    ['גלים ב-31 9-17', '31.12, 9-17 גלים, שוטף'], ['גלים ב-28 וב-30 9-17', '28.12 30.12, 9-17 גלים, שוטף'], ['גלים ב-28, 29 ו-30 9-17', '28.12 29.12 30.12, 9-17 גלים, שוטף'],
    ['גלים ה-28 וה-30 9-17', '28.12 30.12, 9-17 גלים, שוטף'], ['גלים 28 ו-30 לחודש 9-17', '28.12 30.12, 9-17 גלים, שוטף'], ['Acme on the 28th and the 30th 9-17', '28.12 30.12, 9-17 Acme, שוטף'],
    ['גלים מה-20 עד ה-24 9-17', '20.12 21.12 22.12 23.12 24.12, 9-17 גלים, שוטף'], ['גלים מה-28 עד ה-3 9-17', '28.12 29.12 30.12 31.12 3.1, 9-17 גלים, שוטף'], ['גלים ב-31 וב-3 9-17', '31.12 3.1, 9-17 גלים, שוטף'],
    ['גלים מה-30 עד היום 9-17', '30.12 31.12 3.1, 9-17 גלים, שוטף'], ['גלים ב-10 9-17', '10.1, 9-17 גלים, שוטף'], ['גלים ב-31 3 שעות', '31.12, 180m גלים, שוטף'],
    // A leave is planned long before.
    ['חופש ב-31', '31.1, 9-18 Vacation, חופש'], ['חופש ב-28 וב-31', '28.1 31.1, 9-18 Vacation, חופש'],
    // A run that has not begun is asked about.
    ['Acme from the 13th 9-17', '! date unread'], ['גלים מה-13 9-17', '! date unread']
  ])
  check('2027-01-01', [['גלים ב-13 וב-17 9-17', '13.12 17.12, 9-17 גלים, שוטף'], ['Acme from the 13th to the 17th 9-17', '13.12 14.12 15.12 16.12 17.12, 9-17 Acme, שוטף'], ['גלים מתחילת החודש 9-17', '1.1, 9-17 גלים, שוטף']])
  check('2026-12-08', [['גלים מה-20 עד ה-24 9-17', '22.11 23.11 24.11, 9-17 גלים, שוטף'], ['גלים ב-20 9-17', '20.12, 9-17 גלים, שוטף'], ['גלים ב-31 9-17', '! date unread']])
  check('2027-02-28', [['גלים ב-31 9-17', '! date unread'], ['גלים ב-13 וב-17 9-17', '13.2 17.2, 9-17 גלים, שוטף']])
  // Every entry can have such a day, and it is never left in the comment of the selected day.
  check(SUNDAY, [
    ['ב-13 גלים 9-12, ב-14 Acme 13-17', '13.12, 9-12 גלים, שוטף', '14.12, 13-17 Acme, שוטף'], ['ה-13 גלים 9-12, Acme 13-17', '13.12, 9-12 גלים, שוטף', '13.12, 13-17 Acme, שוטף'],
    ['ה-13 גלים 9-17\nה-14 Acme 9-17', '13.12, 9-17 גלים, שוטף', '14.12, 9-17 Acme, שוטף'], ['Acme the 13th 9-12, גלים the 14th 13-17', '13.12, 9-12 Acme, שוטף', '14.12, 13-17 גלים, שוטף'],
    ['גלים 9-12, Acme 13-17 ב-13 וב-14', '13.12 14.12, 9-12 גלים, שוטף', '13.12 14.12, 13-17 Acme, שוטף'], ['גלים ב-31 וב-1 9-17', '31.12 1.1, 9-17 גלים, שוטף'], ['גלים ב-24 וב-22 9-17', '22.12 24.12, 9-17 גלים, שוטף'],
    ['Acme on the 13 and 14 9-17', '13.12 14.12, 9-17 Acme, שוטף'], ['גלים ב-13 עד ה-15 9-17', '13.12 14.12 15.12, 9-17 גלים, שוטף'], ['גלים מה-13 כל יומיים 9-12', '13.12 15.12 17.12 21.12 23.12 27.12, 9-12 גלים, שוטף'],
    ['גלים 9-12 אפיון ב-13', '? Is "\u2067ב-13\u2069" the day of the report, or part of the comment?'], ['Acme 9-12 on 3 slides', '27.12, 9-12 Acme, 3 slides'], ['גלים ב-13 3 שעות', '27.12, 13-16 גלים, שוטף'], ['גלים 9-12 הערה: סיכום ה-13', '27.12, 9-12 גלים, סיכום ה-13']
  ])
  check('2026-12-31', [['גלים ב-29 וב-2 9-17', '! date unread']])
})
test.describe('days that a range leaves out', () => {
  const [ALL, NO_15, NO_TUESDAY] = ['13.12 14.12 15.12 16.12 17.12 20.12 21.12 22.12 23.12 24.12', '13.12 14.12 16.12 17.12 20.12 21.12 22.12 23.12 24.12', '13.12 14.12 16.12 17.12 20.12 21.12 23.12 24.12'].map(days => days + ', 9-17 גלים, שוטף')
  const out = (text: string, want: string): Case => ['גלים מ-13.12 עד 24.12 9-17 ' + text, want]
  for (const today of [TUESDAY, '2027-01-03']) check(today, [
    ...['ללא ה-15.12', 'בלי ה-15.12', 'לא ב-15.12', 'מלבד ה-15.12', 'לא כולל ה-15.12', 'חוץ מה-15', 'אבל לא ב-15.12', 'לא עבדתי ב-15.12', '(ללא ה-15.12)'].map(text => out(text, NO_15)),
    ...['בלי יום שלישי', 'ללא יום שלישי', 'לא ביום שלישי', 'לא בשלישי', 'לא עבדתי ביום שלישי'].map(text => out(text, NO_TUESDAY)),
    // A list has workdays only, so there is nothing to do for these.
    ...['בלי שישי שבת', 'בלי שישי ושבת', 'ללא שישי שבת', 'לא כולל שישי שבת', 'חוץ משישי ושבת', 'לא בימי שישי ושבת'].map(text => out(text, ALL)),
    out('ללא ה-15.12 וה-16.12', '13.12 14.12 17.12 20.12 21.12 22.12 23.12 24.12, 9-17 גלים, שוטף'),
    // On 3 January these are days of the range in December, too.
    ...['ללא ה-15 עד ה-17', 'חוץ מה-15 עד ה-17', 'לא עבדתי מ-15.12 עד 17.12'].map(text => out(text, '13.12 14.12 20.12 21.12 22.12 23.12 24.12, 9-17 גלים, שוטף')),
    ['גלים מ-13.12 עד 24.12 ללא ה-15.12 9-17', NO_15], ['גלים ללא ה-15.12 מ-13.12 עד 24.12 9-17', NO_15], ['גלים מ-6.12 עד 10.12 9-17 בלי ה-7.12 וה-8.12', '6.12 9.12 10.12, 9-17 גלים, שוטף'],
    ['גלים מ-13.12 עד 24.12 9-12, Acme 13-17 ללא ה-15.12', NO_15.replace('9-17', '9-12'), NO_15.replace('9-17 גלים', '13-17 Acme')],
    ['Acme from Dec 13 to Dec 17 9-17, did not work on Dec 15', '13.12 14.12 16.12 17.12, 9-17 Acme, שוטף'], ['Acme from Dec 13 to Dec 17 9-17 except Tuesday', '13.12 14.12 16.12 17.12, 9-17 Acme, שוטף']
  ])
  check(TUESDAY, [
    ['גלים מ-20.12 9-17 ללא ה-22.12', '20.12 21.12 23.12 24.12 27.12 28.12 29.12, 9-17 גלים, שוטף'], ['גלים השבוע 9-17 בלי שישי שבת', '27.12 28.12 29.12 30.12 31.12, 9-17 גלים, שוטף'],
    // "בלילה" is not "בלי", and what is no day belongs to the work.
    out('עבודה בלילה', ALL.replace('שוטף', 'עבודה')), out('בלי בדיקות', ALL), ['גלים 9-12 תחזוקה בלילה', '29.12, 9-12 גלים, תחזוקה בלילה'], ['גלים 9-12 ללא הפסקה', '29.12, 9-12 גלים, ללא הפסקה'], ['גלים 9-12 שדרוג חוץ מ-3.5', '29.12, 9-12 גלים, שדרוג חוץ מ-3.5'],
    // The days end where the marked note begins, and the note is kept.
    out('ללא ה-15.12 הערה: אפיון', NO_15.replace('שוטף', 'אפיון')), out('הערה: אפיון בלי בדיקות', ALL.replace('שוטף', 'אפיון בלי בדיקות')), ['Acme from Dec 13 to Dec 15 9-17 except Dec 14 note: design', '13.12 15.12, 9-17 Acme, design']
  ])
})
test.describe('days to leave out that come with a word for them', () => {
  const MONTH = '1.12 2.12 3.12 6.12 7.12 8.12 9.12 10.12 13.12 14.12 15.12 16.12 17.12 20.12 21.12 22.12 23.12 24.12 27.12 28.12 29.12 30.12 31.12'
  const but = (...days: string[]) => MONTH.split(' ').filter(day => !days.includes(day)).join(' ')
  const he = (said: string, ...days: string[]): Case => ['גלים החודש 9-17 ' + said, but(...days) + ', 9-17 גלים, שוטף'], en = (said: string, ...days: string[]): Case => ['Acme 9-17 all of December ' + said, but(...days) + ', 9-17 Acme, שוטף']
  const [WED, TUE] = [['2.12', '9.12', '16.12', '23.12', '30.12'], ['1.12', '8.12', '15.12', '22.12', '29.12']]
  check(TUESDAY, [
    he('חוץ מהתאריכים 7/12, 9/12', '7.12', '9.12'), he('חוץ מהתאריכים: 7/12, 9/12', '7.12', '9.12'), he('ללא התאריכים 7/12-9/12', '7.12', '8.12', '9.12'), he('חוץ מתאריך 7.12', '7.12'),
    he('לא עבדתי בתאריכים 7/12, 9/12', '7.12', '9.12'), he('לא כולל את התאריכים 7/12 ו-9/12', '7.12', '9.12'), he('למעט התאריכים 7 ו-9 לחודש', '7.12', '9.12'), he('חוץ מהימים 7/12, 9/12', '7.12', '9.12'),
    he('חוץ מהימים שלישי ורביעי', ...TUE, ...WED), he('בלי ימים ג ו-ד', ...TUE, ...WED), he("בלי ימים ג', ד'", ...TUE, ...WED), he('חוץ מהיום ה-7', '7.12'), he('בלי יום ה-7', '7.12'), he('חוץ מהיום', '29.12'),
    en('except on the dates 7/12, 9/12', '7.12', '9.12'), en('except for the following dates: Dec 7, Dec 9', '7.12', '9.12'), en('except the days Dec 7 and Dec 9', '7.12', '9.12'), en('without the days Tuesday and Wednesday', ...TUE, ...WED),
    en('except from the 7th to the 9th', '7.12', '8.12', '9.12'), en('except from the 7th until the 9th', '7.12', '8.12', '9.12'), en('except from 7/12 until 9/12', '7.12', '8.12', '9.12'), en('except between Dec 7 and Dec 9', '7.12', '8.12', '9.12'),
    // No day follows, so they are words of the work.
    ['גלים החודש 9-17 בלי תאריך יעד', MONTH + ', 9-17 גלים, בלי תאריך יעד'], ['גלים החודש 9-17 בלי תאריכים', MONTH + ', 9-17 גלים, בלי תאריכים'], ['Acme this month 9-17 without date checks', MONTH + ', 9-17 Acme, without date checks']
  ])
  // Also in January the 15th is the one of the range in December.
  const said = (range: string, who: string, texts: string[]): Case[] => texts.map((text): Case => [`${range} 9-17 ${text}`, `13.12 14.12 20.12 21.12 22.12 23.12 24.12, 9-17 ${who}, שוטף`])
  for (const today of [TUESDAY, '2027-01-03']) check(today, [
    ...said('Acme from Dec 13 to Dec 24', 'Acme', ['except from the 15th to the 17th', 'except between the 15th and the 17th', 'excluding from the 15th through the 17th', 'but not between Dec 15 and Dec 17', 'except from Dec 15 to 17', 'did not work from the 15th to the 17th', 'except from the 15th to the 16th and from the 17th to the 18th']),
    ...said('גלים מ-13.12 עד 24.12', 'גלים', ['לא עבדתי בין ה-15 ל-17', 'לא עבדתי בין 15/12 ל-17/12', 'לא כולל מה-15 עד ה-17', 'למעט בין ה-15 וה-17', 'חוץ מ-15.12 ל-17.12', 'חוץ מה-15 עד 17', 'חוץ מה-15 עד ה-16 ומה-17 עד ה-18']),
    ['גלים מ-13.12 עד 24.12 9-17 לא עבדתי ב-15 וב-17 לחודש', '13.12 14.12 16.12 20.12 21.12 22.12 23.12 24.12, 9-17 גלים, שוטף'], ['גלים מ-1.12 עד 10.12 9-17 ללא ה-5.12 עד ה-7.12', '1.12 2.12 3.12 8.12 9.12 10.12, 9-17 גלים, שוטף']
  ])
  // With one end only you are told to name the days to log. "not between 9 and 12" are hours.
  const LOGGED = 'error: A day that the text leaves out would be logged. Name the days to log, for example "from 01/12/2026 to 15/12/2026".'
  check(TUESDAY, [
    ...['לא עבדתי מ-20/12', 'לא עבדתי מה-20', 'חוץ מה-20 והלאה', 'לא עבדתי עד ה-14', 'לא עבדתי לפני 15.12'].map((text): Case => ['גלים מ-13.12 עד 24.12 9-17 ' + text, LOGGED]),
    ...['except from the 20th', 'except since Dec 20', 'except the 20th onwards', 'did not work until Dec 14'].map((text): Case => ['Acme from Dec 13 to Dec 24 9-17 ' + text, LOGGED]),
    ['Acme from Dec 13 to Dec 15 13-17 except between 9 and 12', '13.12 14.12 15.12, 13-17 Acme, except between 9 and 12'], ['Acme from Dec 13 to Dec 24 9-17 except on Dec 14 and on Dec 15', '13.12 16.12 17.12 20.12 21.12 22.12 23.12 24.12, 9-17 Acme, שוטף']
  ])
})
test.describe('several times days to leave out in one sentence', () => {
  const said = (range: string, who: string, texts: string[]): Case[] => texts.map((text): Case => [`${range} 9-17 ${text}`, `13.12 14.12 16.12 17.12 20.12 21.12 23.12 24.12, 9-17 ${who}, שוטף`])
  for (const today of [TUESDAY, '2027-01-03']) check(today, [
    ...said('Acme from Dec 13 to Dec 24', 'Acme', ['except Dec 15, except Dec 22', 'except Dec 15 except the 22nd', 'except Dec 15 and did not work on Dec 22', 'except Dec 15, not on Dec 22', 'except the 15th and not on the 22nd']),
    ...said('גלים מ-13/12 עד 24/12', 'גלים', ['חוץ מ-15/12, חוץ מה-22', 'חוץ מ-15/12 ולא עבדתי ב-22/12', 'חוץ מה-15, לא עבדתי ב-22/12', 'ללא ה-15.12 וללא ה-22.12', 'ובלי יום שלישי']),
    ['Acme from Dec 13 to Dec 24 9-17 except Tuesday, except Dec 23', '13.12 14.12 16.12 17.12 20.12 21.12 24.12, 9-17 Acme, שוטף'], ['גלים מ-13/12 עד 24/12 9-17 בלי יום שלישי, ללא ה-23.12', '13.12 14.12 16.12 17.12 20.12 21.12 24.12, 9-17 גלים, שוטף'],
    ['גלים מ-13/12 עד 24/12 9-17 ולא עבדתי ב-22/12', '13.12 14.12 15.12 16.12 17.12 20.12 21.12 23.12 24.12, 9-17 גלים, שוטף'], ['Acme from Dec 13 to Dec 24 9-17, and I did not work on Dec 22', '13.12 14.12 15.12 16.12 17.12 20.12 21.12 23.12 24.12, 9-17 Acme, שוטף']
  ])
  check(TUESDAY, [
    ['גלים השבוע 9-17 בלי יום שלישי ובלי שישי שבת', '27.12 28.12 30.12 31.12, 9-17 גלים, שוטף'], ['Acme this week 9-17 except Tuesday and without weekends', '27.12 28.12 30.12 31.12, 9-17 Acme, שוטף'],
    ['גלים 9-12 ולא ב-20/12', 'error: A day that the text leaves out would be logged. Name the days to log, for example "from 01/12/2026 to 15/12/2026".']
  ])
})
test.describe('a week that is left out', () => {
  const [FIRST, LAST, THIS] = ['1.12 2.12 3.12 6.12 7.12 8.12 9.12 10.12 13.12 14.12 15.12 16.12 17.12', '20.12 21.12 22.12 23.12 24.12', '27.12 28.12 29.12 30.12 31.12']
  const UNCLEAR = 'error: The days to leave out are unclear. Write them with their month, for example "except 15/12/2026".'
  check(TUESDAY, [
    ...['this month 9-17 except last week', 'this month 9-17 except next week and last week', '9-17 all of December except last week', 'from Dec 1 to Dec 31 9-17 without last week', 'this month 9-17, I did not work last week', 'this month 9-17, not last week'].map((text): Case => ['Acme ' + text, `${FIRST} ${THIS}, 9-17 Acme, שוטף`]),
    ...['חוץ משבוע שעבר', 'חוץ מהשבוע שעבר', 'חוץ מהשבוע הקודם', 'בלי שבוע שעבר', 'לא עבדתי שבוע שעבר', 'לא עבדתי בשבוע שעבר'].map((text): Case => ['גלים כל החודש 9-17 ' + text, `${FIRST} ${THIS}, 9-17 גלים, שוטף`]),
    ...['חוץ מהשבוע', 'בלי השבוע', 'בלי השבוע הזה'].map((text): Case => ['גלים כל החודש 9-17 ' + text, `${FIRST} ${LAST}, 9-17 גלים, שוטף`]), ['Acme this month 9-17 except this week', `${FIRST} ${LAST}, 9-17 Acme, שוטף`],
    ...['except last week and this week', 'except last week, this week', 'except last week and except this week'].map((text): Case => ['Acme this month 9-17 ' + text, `${FIRST}, 9-17 Acme, שוטף`]), ['גלים כל החודש 9-17 בלי שבוע שעבר ובלי השבוע', `${FIRST}, 9-17 גלים, שוטף`],
    ['Acme this month 9-17 except last week and Dec 7', `${FIRST.replace(' 7.12', '')} ${THIS}, 9-17 Acme, שוטף`], ['גלים כל החודש 9-17 חוץ מה-7 ומשבוע שעבר', `${FIRST.replace(' 7.12', '')} ${THIS}, 9-17 גלים, שוטף`],
    ...['חוץ מה-7 ומ-20/12 עד 26/12', 'חוץ מה-7 ומ-20.12 עד 26.12', 'חוץ מה-7 ומ-20/12/2026 - 26/12/2026', 'חוץ מה-7 ומה-20 עד ה-26'].map((text): Case => ['גלים כל החודש 9-17 ' + text, `${FIRST.replace(' 7.12', '')} ${THIS}, 9-17 גלים, שוטף`]),
    ['this month except last week Acme 9-12, Orchid Labs 13-17', `${FIRST} ${THIS}, 9-12 Acme, שוטף`, `${FIRST} ${THIS}, 13-17 Orchid?, שוטף`], ['חופש כל החודש חוץ משבוע שעבר', `${FIRST} ${THIS}, 9-18 Vacation, חופש`],
    // Which days these are is not said, so nothing is guessed.
    ...['except two weeks', 'except the last two weeks', 'except weeks 1 and 2', 'except the last 3 days', 'except the first week', 'without the first week of December', 'except the beginning of the month'].map((text): Case => ['Acme from Dec 1 to Dec 31 9-17 ' + text, UNCLEAR]),
    ...['חוץ משבועיים', 'חוץ מהשבועיים האחרונים', 'חוץ מיומיים', 'בלי 3 ימים', 'חוץ מהשבוע הראשון', 'בלי השבוע האחרון', 'חוץ מתחילת החודש'].map((text): Case => ['גלים כל החודש 9-17 ' + text, UNCLEAR]), ['גלים כל החודש חוץ משבועיים 9-17', UNCLEAR],
    ['Acme last month 9-17 except last week', UNCLEAR], ['Acme 9-12 release notes without last week', UNCLEAR], ['גלים 9-12 תכנון בלי השבוע הבא', UNCLEAR],
    // Words of the work.
    ['Acme this month 9-17 design without two weeks of delay', `${FIRST} ${LAST} ${THIS}, 9-17 Acme, design without two weeks of delay`], ['Acme this month 9-17 note: except last week', `${FIRST} ${LAST} ${THIS}, 9-17 Acme, except last week`],
    ['Acme 9-12 design, not this week', '29.12, 9-12 Acme, design, not this week'], ['גלים 9-12 לא עבדתי השבוע', '29.12, 9-12 גלים, לא עבדתי השבוע'], ['גלים אתמול 9-12 תכנון בלי השבוע הבא', '28.12, 9-12 גלים, תכנון בלי השבוע הבא'],
    // "of the month" is no word of the work.
    ...['except the 7th and 9th of the month', 'without the 7th and the 9th of the month', 'except 7 and 9 of the month', 'without the days 7 and 9 of the month'].map((text): Case => ['Acme this month 9-17 ' + text, `1.12 2.12 3.12 6.12 8.12 10.12 13.12 14.12 15.12 16.12 17.12 ${LAST} ${THIS}, 9-17 Acme, שוטף`])
  ])
  // On Sunday 3 January last week is the last days of December.
  check('2027-01-03', [['Acme from Dec 1 to Dec 31 9-17 except last week', `${FIRST} ${LAST}, 9-17 Acme, שוטף`], ['גלים מ-1/12 עד 31/12 9-17 חוץ משבוע שעבר', `${FIRST} ${LAST}, 9-17 גלים, שוטף`]])
})
test.describe('days left out by their number go by the range beside them, also in the first days of a month', () => {
  const JANUARY = [3, 4, 5, 6, 7, 10, 11, 12, 13, 14, 17, 18, 19, 20, 21, 24, 25, 26, 27, 28, 31], but = (...out: number[]) => JANUARY.filter(day => !out.includes(day)).map(day => day + '.1').join(' ')
  check('2027-01-03', [
    ['Acme this month 9-17 except the 20th', but(20) + ', 9-17 Acme, שוטף'], ['Acme this month 9-17 except the 20th and the 21st', but(20, 21) + ', 9-17 Acme, שוטף'],
    ...['except 20-24 of the month', 'except the 20th to the 24th', 'except between the 20th and the 24th', 'except between 20 and 24 of the month', 'except from 20 to 24 of the month'].map((text): Case => ['Acme this month 9-17 ' + text, but(20, 21, 24) + ', 9-17 Acme, שוטף']),
    ['גלים כל החודש 9-17 חוץ מה-20 לחודש', but(20) + ', 9-17 גלים, שוטף'], ['גלים כל החודש 9-17 חוץ מה-7 ו-20-24 לחודש', but(7, 20, 21, 24) + ', 9-17 גלים, שוטף'],
    ...['חוץ מ-20-24 לחודש', 'לא עבדתי ב-20-24 לחודש', 'למעט בין 20 ל-24 לחודש', 'חוץ מבין ה-20 ל-24 לחודש'].map((text): Case => ['גלים כל החודש 9-17 ' + text, but(20, 21, 24) + ', 9-17 גלים, שוטף']),
    ['גלים מ-13/12 עד 24/12 9-17 חוץ מ-15-17 לחודש', '13.12 14.12 20.12 21.12 22.12 23.12 24.12, 9-17 גלים, שוטף'],
    ...['חוץ מ-2-3 לחודש', 'ללא 2-3 לחודש'].map((text): Case => ['גלים מ-1.12 עד 10.12 9-17 ' + text, '1.12 6.12 7.12 8.12 9.12 10.12, 9-17 גלים, שוטף']),
    // "between 9 and 12" can be hours.
    ['Acme this month 9-17 except between 9 and 12', but() + ', 9-17 Acme, except between 9 and 12'],
    ['Acme from Dec 1 to Dec 24 9-17 except from the 20th', 'error: A day that the text leaves out would be logged. Name the days to log, for example "from 01/12/2026 to 15/12/2026".']
  ])
})
test.describe('days left out behind words of the work', () => {
  const DECEMBER = [1, 2, 3, 6, 7, 8, 9, 10, 13, 14, 15, 16, 17, 20, 21, 22, 23, 24, 27, 28, 29, 30, 31], but = (...out: number[]) => DECEMBER.filter(day => !out.includes(day)).map(day => day + '.12').join(' ')
  const NEVER = 'error: A day that the text leaves out would be logged. Name the days to log, for example "from 01/12/2026 to 15/12/2026".'
  check(TUESDAY, [
    // The days of the hours, not words of the work.
    ...['ללא ה-15', 'ללא ה15', 'לא עבדתי ב-15', 'בלי ה-15', 'חוץ מה-15'].map((text): Case => ['גלים 9-17 החודש ' + text, but(15) + ', 9-17 גלים, שוטף']), ['גלים 9-17 החודש ללא ה-15 עד ה-17', but(15, 16, 17) + ', 9-17 גלים, שוטף'],
    ['גלים 9-17 אפיון החודש חוץ מה-6', but(6) + ', 9-17 גלים, אפיון'], ['Acme 9-17 design this month except the 6th and the 8th', but(6, 8) + ', 9-17 Acme, design'], ['Acme 9-17 design this week except Monday', '27.12 29.12 30.12 31.12, 9-17 Acme, design'],
    ['גלים 9-17 אפיון 1.12-24.12 ללא ה-15 וה-16', but(15, 16, 27, 28, 29, 30, 31) + ', 9-17 גלים, אפיון'], ['גלים 9-17 אפיון מ-13.12 ללא ה-15', but(1, 2, 3, 6, 7, 8, 9, 10, 15, 30, 31) + ', 9-17 גלים, אפיון'],
    ['גלים 9-17 אפיון מתחילת השבוע ללא ה-28', '27.12 29.12, 9-17 גלים, אפיון'], ['Acme 9-17 design since Dec 1 except Dec 6-8', but(6, 7, 8, 30, 31) + ', 9-17 Acme, design'], ['Acme 9-17 design from the start of the month until the end of the month except the 28th and the 30th', but(28, 30) + ', 9-17 Acme, design'],
    ['Acme 9-17 design all of December except the 2nd, except the 3rd', but(2, 3) + ', 9-17 Acme, design'], ['גלים 9-17 אפיון כל דצמבר לא עבדתי בין ה-2 ל-3', but(2, 3) + ', 9-17 גלים, אפיון'], ['גלים כל ימי החודש 9-17', but() + ', 9-17 גלים, שוטף'], ['כל ימי החודש גלים 9-17 חוץ מה-2', but(2) + ', 9-17 גלים, שוטף'],
    // "לא עבדתי ב-6" is a day, "ב-6 פרויקטים" can be both.
    ['גלים החודש 9-17 לא עבדתי ב-6 אפיון', but(6) + ', 9-17 גלים, אפיון'], ['גלים החודש 9-17 לא עבדתי ב-6 וב-7 אפיון', but(6, 7) + ', 9-17 גלים, אפיון'], ['גלים החודש 9-17 לא עבדתי ב-6 פרויקטים', NEVER], ['החודש לא עבדתי ב-6 גלים 9-12, אורנים 13-17', NEVER],
    // A run that is named already keeps its days, and "summary of last month" is no range.
    ['from Dec 13 to Dec 17 Acme 9-12, Orchid Labs 13-17 notes from yesterday except Dec 15', '13.12 14.12 16.12 17.12, 9-12 Acme, שוטף', '13.12 14.12 16.12 17.12, 13-17 Orchid?, notes from yesterday'], ['Acme 9-12 summary of last month except the 15th', NEVER],
    ['גלים 9-12 אפיון החודש', '29.12, 9-12 גלים, אפיון החודש'], ['גלים 9-12 אפיון בלי ה-20', '29.12, 9-12 גלים, אפיון בלי ה-20'], ['Acme 9-12 design without the 20th', '29.12, 9-12 Acme, design without the 20th'], ['גלים 9-12 אפיון חוץ מה-20', '29.12, 9-12 גלים, אפיון חוץ מה-20'],
    // A day in front of "until the end of the month" is the first one, and the end alone is never the whole month from its first day.
    ...['גלים 22/12 9-17 תכנון עד סוף החודש חוץ מ-24/12', 'גלים 22/12 9-17 תכנון עד סוף החודש לא ב-24/12', 'גלים 22/12 9-17 תכנון עד 31/12 חוץ מ-24/12', 'גלים 9-17 תכנון 22/12 עד סוף החודש חוץ מ-24/12'].map((text): Case => [text, but(...DECEMBER.filter(day => day < 22), 24) + ', 9-17 גלים, תכנון']),
    ...['Acme Dec 22 9-17 planning until the end of the month except Dec 24', 'Acme Dec 22 9-17 planning until Dec 31 except Dec 24'].map((text): Case => [text, but(...DECEMBER.filter(day => day < 22), 24) + ', 9-17 Acme, planning']),
    ['גלים 22/12 9-12, אורנים 13-17 תכנון עד סוף החודש חוץ מ-24/12', but(...DECEMBER.filter(day => day < 22), 24) + ', 9-12 גלים, שוטף', but(...DECEMBER.filter(day => day < 22), 24) + ', 13-17 אורנים?, תכנון'],
    ['גלים 9-17 הדרכה ל-30 עובדים עד סוף החודש חוץ מ-30/12', '! date unread'], ['גלים 9-17 סיכום סוף החודש חוץ מ-30/12', '! date unread'], ['Acme 9-17 phase 2 until the end of this month except Dec 30', NEVER],
    ['גלים החודש 9-17 הכנות לסוף החודש', but() + ', 9-17 גלים, הכנות לסוף החודש'], ['Acme this month 9-17 end of month reports', but() + ', 9-17 Acme, end of month reports']
  ])
})
test.describe('a range and the days that it leaves out, put together', () => {
  // The days are counted here, so what is expected comes from no reader.
  const EN = ['Jan', 'Feb', 'Mar', '', '', '', '', '', '', '', 'Nov', 'Dec'], HE = ['ינואר', 'פברואר', 'מרץ', '', '', '', '', '', '', '', 'נובמבר', 'דצמבר'], th = (n: number) => n + (n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : 'th')
  const later = (date: string, days: number) => new Date(Date.parse(date) + days * 864e5).toISOString().slice(0, 10), end = (month: string) => later(later(month + '-28', 4).slice(0, 8) + '01', -1)
  const workdays = (from: string, to: string) => { const all: string[] = []; for (let day = from; day <= to; day = later(day, 1)) if (new Date(day).getUTCDay() < 5) all.push(day); return all }
  const ranges = (now: string, past: string, he: boolean): [string, string, string][] => {
    const n = Number(past.slice(5)), whole: [string, string] = [now + '-01', end(now)], part: [string, string] = [past + '-01', past + '-24']
    return he ? [['החודש', ...whole], ['חודש שעבר', past + '-01', end(past)], [`מ-1/${n} עד 24/${n}`, ...part], [`1.${n}-24.${n}`, ...part], ['מתחילת החודש עד סוף החודש', ...whole], ['כל ' + HE[Number(now.slice(5)) - 1], ...whole]]
      : [['this month', ...whole], ['last month', past + '-01', end(past)], [`from 1/${n} to 24/${n}`, ...part], [`from ${EN[n - 1]} 1 to ${EN[n - 1]} 24`, ...part], ['from the start of the month until the end of the month', ...whole], ['all of ' + EN[Number(now.slice(5)) - 1], ...whole]]
  }
  const outs = (a: number, b: number, n: number, he: boolean): [string, 'one' | 'two' | 'run'][] => he
    ? [[`חוץ מה-${a}`, 'one'], [`חוץ מה-${a} ומה-${b}`, 'two'], [`חוץ מה-${a} עד ה-${b}`, 'run'], [`חוץ מ-${a}-${b} לחודש`, 'run'], [`ללא ה-${a}`, 'one'], [`בלי ה-${a} וה-${b}`, 'two'], [`לא עבדתי ב-${a} וב-${b}`, 'two'], [`לא עבדתי בין ה-${a} ל-${b}`, 'run'],
      [`חוץ מ-${a}/${n}`, 'one'], [`חוץ מ-${a}/${n} ומ-${b}/${n}`, 'two'], [`חוץ מ-${a}/${n} עד ${b}/${n}`, 'run'], [`חוץ מ-${a} ב${HE[n - 1]}`, 'one'], [`חוץ מה-${a}, חוץ מה-${b}`, 'two'], [`חוץ מה-${a} ולא עבדתי ב-${b}`, 'two']]
    : [[`except the ${th(a)}`, 'one'], [`except the ${th(a)} and the ${th(b)}`, 'two'], [`except from the ${th(a)} to the ${th(b)}`, 'run'], [`except between the ${th(a)} and the ${th(b)}`, 'run'], [`except ${a}-${b} of the month`, 'run'], [`without the ${th(a)}`, 'one'], [`not on the ${th(a)}`, 'one'],
      [`did not work on the ${th(a)} and the ${th(b)}`, 'two'], [`except ${EN[n - 1]} ${a}`, 'one'], [`except ${EN[n - 1]} ${a} and ${EN[n - 1]} ${b}`, 'two'], [`except from ${EN[n - 1]} ${a} to ${EN[n - 1]} ${b}`, 'run'], [`except ${a}/${n} and ${b}/${n}`, 'two'], [`except the ${th(a)}, except the ${th(b)}`, 'two']]
  for (const [today, past] of [[TUESDAY, '2026-11'], ['2027-01-03', '2026-12'], ['2027-03-02', '2027-02']]) for (const he of [true, false]) test(`${today}, ${he ? 'Hebrew' : 'English'}`, async () => {
    const wrong: string[] = [], [who, work] = he ? ['גלים', 'אפיון'] : ['Acme', 'design']
    for (const [range, from, to] of ranges(today.slice(0, 7), past, he)) for (const [a, b] of [[6, 8], [20, 24]]) for (const [out, what] of outs(a, b, Number(from.slice(5, 7)), he)) {
      const want = workdays(from, to).filter(date => { const day = Number(date.slice(8)); return what === 'run' ? day < a || day > b : day !== a && (what === 'one' || day !== b) }).join(' ')
      for (const [text, comment] of [[`${who} ${range} 9-17 ${out}`, 'שוטף'], [`${range} ${who} 9-17 ${work} ${out}`, work], [`${who} 9-17 ${range} ${out}`, 'שוטף'], [`${who} 9-17 ${work} ${range} ${out}`, work]]) {
        const got = await read(text, today), rows = got.rows ?? []
        if (rows.map(row => row.date).sort().join(' ') !== want || rows.some(row => row.comment !== comment || row.from !== '09:00' || row.to !== '17:00')) wrong.push(`${text} => ${show(got).join(' | ')}`)
      }
    }
    expect(wrong).toEqual([])
  })
})
test.describe('days left out beside a customer with days of its own', () => {
  const [RANGE, WEEK] = ['13.12 14.12 16.12 17.12 20.12 21.12 22.12 23.12 24.12', '27.12 28.12 30.12 31.12']
  for (const today of [TUESDAY, '2027-01-03']) check(today, [
    ...['גלים מ-13/12 עד 24/12 9-12 חוץ מ-15/12, אורנים 13-17 ב-31/12', 'גלים מ-13/12 עד 24/12 9-12 חוץ מ-15/12, אורנים ב-31/12 13-17', 'גלים מ-13/12 עד 24/12 9-12 חוץ מ-15/12 ואורנים 13-17 ב-31/12', 'גלים מ-13/12 עד 24/12 9-12 חוץ מ-15/12\nאורנים 13-17 ב-31/12', 'מ-13/12 עד 24/12 חוץ מ-15/12 גלים 9-12, אורנים 13-17 ב-31/12', 'אורנים 13-17 ב-31/12, גלים מ-13/12 עד 24/12 9-12 חוץ מ-15/12']
      .map((text): Case => [text, RANGE + ', 9-12 גלים, שוטף', '31.12, 13-17 אורנים?, שוטף']),
    ...['from Dec 13 to Dec 24 Acme 9-12 except Dec 15, Orchid Labs 13-17 on Dec 31', 'Acme from Dec 13 to Dec 24 9-12 except Dec 15 and Orchid Labs 13-17 on Dec 31', 'from Dec 13 to Dec 24 except Dec 15 Acme 9-12, Orchid Labs on Dec 31 13-17'].map((text): Case => [text, RANGE + ', 9-12 Acme, שוטף', '31.12, 13-17 Orchid?, שוטף']),
    // The day that one leaves out can be the day of the other.
    ['גלים מ-13/12 עד 24/12 9-12 חוץ מ-15/12, אורנים 13-17 ב-15/12', '13.12 14.12 16.12 17.12 20.12 21.12 22.12 23.12 24.12, 9-12 גלים, שוטף', '15.12, 13-17 אורנים?, שוטף'],
    ['Acme Dec 13-17 9-12 except Dec 15, Orchid Labs Dec 20-24 13-17 except Dec 22', '13.12 14.12 16.12 17.12, 9-12 Acme, שוטף', '20.12 21.12 23.12 24.12, 13-17 Orchid?, שוטף'],
    ['Acme from Dec 13 to Dec 24 9-12 except Dec 15 and Dec 16, Orchid Labs 13-17 on Dec 31', '13.12 14.12 17.12 20.12 21.12 22.12 23.12 24.12, 9-12 Acme, שוטף', '31.12, 13-17 Orchid?, שוטף'],
    // The same with a length. "Dec 31" is the day and no word of the work.
    ['גלים מ-13/12 עד 24/12 3 שעות ביום חוץ מ-15/12, אורנים 4 שעות ב-31/12', RANGE + ', 180m גלים, שוטף', '31.12, 240m אורנים?, שוטף'],
    ['גלים מ-13/12 עד 24/12 9-12 חוץ מ-15/12, אורנים 4 שעות ב-31/12', RANGE + ', 9-12 גלים, שוטף', '31.12, 240m אורנים?, שוטף'],
    ['Acme from Dec 13 to Dec 24 3 hours each day except Dec 15, Orchid Labs 4 hours on Dec 31', RANGE + ', 180m Acme, שוטף', '31.12, 240m Orchid?, שוטף'],
    ['Acme Dec 13-24 9-12 except Dec 15, Orchid Labs Dec 13-24 13-17 except Dec 22', '13.12 14.12 16.12 17.12 20.12 21.12 23.12 24.12, 9-12 Acme, שוטף', '13.12 14.12 16.12 17.12 20.12 21.12 23.12 24.12, 13-17 Orchid?, שוטף'],
    // Without a day of its own the second one has the days of the first.
    ['גלים מ-13/12 עד 24/12 9-12 חוץ מ-15/12, אורנים 13-17', RANGE + ', 9-12 גלים, שוטף', RANGE + ', 13-17 אורנים?, שוטף']
  ])
  const [WHO, NEVER] = ['? Which customer and hours should I log?', 'error: A day that the text leaves out would be logged. Name the days to log, for example "from 01/12/2026 to 15/12/2026".']
  check(TUESDAY, [
    // The week is the run of the first one, never the week of the other one's weekday. The day that it leaves out is not logged for it.
    ['גלים 9-12 השבוע חוץ מיום שלישי, אורנים 13-17 ביום שלישי', WEEK + ', 9-12 גלים, שוטף', '29.12, 13-17 אורנים?, שוטף'], ['אורנים 13-17 ביום שלישי, גלים 9-12 השבוע חוץ מיום שלישי', WEEK + ', 9-12 גלים, שוטף', '29.12, 13-17 אורנים?, שוטף'],
    ['גלים השבוע 9-12 חוץ מיום שני, אורנים ביום שני 13-17', '27.12 29.12 30.12 31.12, 9-12 גלים, שוטף', '28.12, 13-17 אורנים?, שוטף'], ['השבוע חוץ מיום שלישי גלים 9-12, אורנים 13-17', WEEK + ', 9-12 גלים, שוטף', WEEK + ', 13-17 אורנים?, שוטף'],
    ['מה-1 עד ה-24 חוץ מה-20 ולא עבדתי ב-24 גלים 9-12, אורנים 13-17', NEVER],
    ['גלים השבוע 9-12 חוץ מיום שלישי, אורנים 13-17 ב-20/12', '20.12, 13-17 אורנים?, שוטף', WEEK + ', 9-12 גלים, שוטף'], ['גלים כל יום השבוע 9-12 חוץ מיום שלישי, אורנים 13-17 אתמול', WEEK + ', 9-12 גלים, שוטף', '28.12, 13-17 אורנים?, שוטף'],
    ['Acme every day this week 9-12 except weekends, Orchid Labs 13-17 yesterday', '27.12 28.12 29.12 30.12 31.12, 9-12 Acme, שוטף', '28.12, 13-17 Orchid?, שוטף'],
    ['אורנים 13-17 ב-10/12 אפיון, גלים מ-13/12 עד 24/12 9-12 חוץ מ-15/12 תכנון', '10.12, 13-17 אורנים?, אפיון', RANGE + ', 9-12 גלים, תכנון'],
    ['גלים מ-13/12 עד 17/12 9-12 חוץ מ-15/12, אורנים 13-17 השבוע', '13.12 14.12 16.12 17.12, 9-12 גלים, שוטף', '27.12 28.12 29.12 30.12 31.12, 13-17 אורנים?, שוטף'],
    ['Acme Dec 13-17 9-12 except Dec 15, Orchid Labs 13-17 every day this week', '13.12 14.12 16.12 17.12, 9-12 Acme, שוטף', '27.12 28.12 29.12 30.12 31.12, 13-17 Orchid?, שוטף'],
    // An end and words of the work are no days of the second one.
    ['13/12 - 24/12 גלים 9-12, אורנים 13-17 תכנון עד סוף החודש חוץ מ-15/12', RANGE + ', 9-12 גלים, שוטף', RANGE + ', 13-17 אורנים?, תכנון עד סוף החודש'],
    ['השבוע גלים 9-12, אורנים 13-17 סיכום החודש חוץ מיום שלישי', WEEK + ', 9-12 גלים, שוטף', WEEK + ', 13-17 אורנים?, סיכום החודש'],
    ['מ-13.12 עד ה-24 ללא ה-15.12 גלים 9-12, אורנים 13-17 המשך מאתמול', RANGE + ', 9-12 גלים, שוטף', RANGE + ', 13-17 אורנים?, המשך מאתמול'],
    ...['גלים מ-15/11 עד 19/11 9-12 חוץ מ-17/11, אורנים 13-17 ב-10/12 סיכום החודש', 'גלים מ-15/11 עד 19/11 9-12 חוץ מ-17/11, אורנים 13-17 ב-10/12, Acme 17-18 סיכום החודש', 'from Dec 13 to Dec 24 Acme 9-12 except Dec 15, Orchid Labs 13-17 until Dec 31']
      .map((text): Case => [text, '? I could not tell which hours go to which days. Write the days first, then the customer and the hours.']),
    // Behind another run an end alone does not say when it begins.
    ['מ-13/12 עד 24/12 גלים 9-12, אורנים 13-17 עד 31/12', 'error: Entry 2: The dates are unclear. Use explicit dates, for example "from 01/12/2026 to 15/12/2026".'],
    // A day that is left out is left out of every run, wherever that is said.
    ...['from Dec 13 to Dec 24 Acme 9-12, Orchid Labs 13-17 on Dec 31 except Dec 15', 'Acme from Dec 13 to Dec 24 9-12, Orchid Labs on Dec 31 13-17 except Dec 15'].map((text): Case => [text, RANGE + ', 9-12 Acme, שוטף', '31.12, 13-17 Orchid?, שוטף']),
    ['גלים מ-13/12 עד 24/12 9-12 חוץ מ-15/12, אורנים מ-14/12 עד 16/12 13-17', RANGE + ', 9-12 גלים, שוטף', '14.12 16.12, 13-17 אורנים?, שוטף'],
    ...['Acme this week 9-12 except Tuesday, Orchid Labs this week 13-17', 'Acme this week 9-12, Orchid Labs this week 13-17 except Tuesday'].map((text): Case => [text, WEEK + ', 9-12 Acme, שוטף', WEEK + ', 13-17 Orchid?, שוטף']),
    ['גלים השבוע 9-12, אורנים השבוע 13-15 חוץ מיום שלישי, Acme 16-17 ב-20/12', '20.12, 16-17 Acme, שוטף', WEEK + ', 9-12 גלים, שוטף', WEEK + ', 13-15 אורנים?, שוטף']
  ])
  // A model's plan has one range for the whole text, so it gave the second customer the days of the first, or lost it.
  const op = (customer: string, start: string, end: string, day: string, until = '', exclude = '') => ({ action: 'add', customer, task: '', note: '', day, until, exclude, period: 'single', scope: '', amount: '', start, end, target: '', toCustomer: '' })
  for (const [name, second] of [['right', op('אורנים', '13', '17', '31/12')], ['one range for both', op('אורנים', '13', '17', '13/12', '24/12', '15/12')], ['first customer only', null]] as const) test('a model answer: ' + name, async () => {
    const plan = [op('גלים', '9', '12', '13/12', '24/12', '15/12'), ...(second ? [second] : [])]
    expect(show(await read('גלים מ-13/12 עד 24/12 9-12 חוץ מ-15/12, אורנים 13-17 ב-31/12', TUESDAY, TUESDAY, {}, plan))).toEqual([RANGE + ', 9-12 גלים, שוטף', '31.12, 13-17 אורנים?, שוטף'])
  })
  // When every customer names days of its own, what is read here counts more than a plan that mixes them up.
  const OWN: [string, object, object, ...string[]][] = [
    ['גלים מ-13/12 עד 24/12 9-12, אורנים 13-17 ב-31/12', op('גלים', '9', '12', '13/12', '24/12'), op('אורנים', '13', '17', '31/12'), '13.12 14.12 15.12 16.12 17.12 20.12 21.12 22.12 23.12 24.12, 9-12 גלים, שוטף', '31.12, 13-17 אורנים?, שוטף'],
    ['מ-13/12 עד 17/12 גלים 9-12, אורנים 13-17 ב-20/12', op('גלים', '9', '12', '13/12', '17/12'), op('אורנים', '13', '17', '20/12'), '13.12 14.12 15.12 16.12 17.12, 9-12 גלים, שוטף', '20.12, 13-17 אורנים?, שוטף'],
    ['גלים 9-12 ב-13/12, אורנים 13-17 ב-14/12', op('גלים', '9', '12', '13/12'), op('אורנים', '13', '17', '14/12'), '13.12, 9-12 גלים, שוטף', '14.12, 13-17 אורנים?, שוטף']
  ]
  for (const [text, first, second, ...want] of OWN) test('a model answer: ' + text, async () => {
    const { day, until } = first as { day: string; until: string }
    for (const plan of [[first, second], [first, { ...second, day, until }], [first]]) expect(show(await read(text, TUESDAY, TUESDAY, {}, plan))).toEqual(want)
  })
  test('a model answer that forgets the second day to leave out is not used', async () => {
    const got = await read('Acme Dec 13-24 9-12 except Dec 15, except Dec 22', TUESDAY, TUESDAY, {}, [op('Acme', '9', '12', '13/12/2026', '24/12/2026', '15/12/2026')])
    expect(show(got)).toEqual([RANGE.replace(' 22.12', '') + ', 9-12 Acme, שוטף'])
  })
})
test.describe('until the end of the month', () => {
  const NOW = '27.12 28.12 29.12 30.12 31.12', SINCE_20 = '20.12 21.12 22.12 23.12 24.12 ' + NOW, NOVEMBER = '22.11 23.11 24.11 25.11 26.11 29.11 30.11', full = (days: string, who = 'גלים, שוטף') => `${days}, 9-17 ${who}`
  check(SUNDAY, [
    // Without a first day it begins today, never on the days before.
    ...['גלים מהיום עד סוף החודש 9-17', 'גלים היום עד סוף החודש 9-17', 'גלים 9-17 עד סוף החודש', 'גלים עד סוף דצמבר 9-17', 'גלים כל יום עד סוף החודש 9-17', 'כל יום עד סוף החודש גלים 9-17', 'גלים 9-5 עד סוף החודש', 'גלים עד ה-31 9-17', 'גלים עד 31/12 9-17', 'גלים כל יום עד 31/12 9-17']
      .map((text): Case => [text, full(NOW)]),
    ...['Acme from today until the end of the month 9-17', 'Acme until the end of the month 9-17', 'Acme every day until the end of December 9-17', 'Acme until Dec 31 9-17'].map((text): Case => [text, full(NOW, 'Acme, שוטף')]),
    ['גלים מחר עד סוף החודש 9-17', full('28.12 29.12 30.12 31.12')], ['גלים שעתיים ביום עד סוף החודש', NOW + ', 120m גלים, שוטף'], ['Acme every other day until the end of the month 2 hours', '27.12 29.12 31.12, 120m Acme, שוטף'], ['חופש עד סוף החודש', NOW + ', 9-18 Vacation, חופש'],
    ...['גלים מ-20.12 עד סוף החודש 9-17', 'גלים מ-20/12 9-17 עד סוף דצמבר', 'גלים מה-20 לחודש עד סוף החודש 9-17', 'גלים מה-20 כל יום עד סוף החודש 9-17', 'גלים בין ה-20 לסוף החודש 9-17'].map((text): Case => [text, full(SINCE_20)]),
    ...['Acme from the 20th until the end of the month 9-17', 'Acme from Dec 20 to the end of December 9-17'].map((text): Case => [text, full(SINCE_20, 'Acme, שוטף')]),
    // It is the month that the run begins in.
    ['גלים מ-20.11 עד סוף החודש 9-17', full(NOVEMBER)], ['גלים מ-20.11 עד סוף נובמבר 9-17', full(NOVEMBER)], ['Acme from Nov 20 until the end of the month 9-17', full(NOVEMBER, 'Acme, שוטף')],
    ['גלים מתחילת החודש עד ה-10 9-17', full('1.12 2.12 3.12 6.12 7.12 8.12 9.12 10.12')], ['גלים כל דצמבר 9-17', full('1.12 2.12 3.12 6.12 7.12 8.12 9.12 10.12 13.12 14.12 15.12 16.12 17.12 ' + SINCE_20)],
    ['גלים מ-20.12 עד סוף החודש 9-17 חוץ מ-22.12', full(SINCE_20.replace(' 22.12', ''))], ['גלים מהיום עד סוף החודש 9-12, Acme 13-17', NOW + ', 9-12 גלים, שוטף', NOW + ', 13-17 Acme, שוטף'], ['גלים 9-12 אפיון מ-20.12 עד סוף החודש', SINCE_20 + ', 9-12 גלים, אפיון'],
    ['גלים עד סוף נובמבר 9-17', 'error: The range ends before it starts.'],
    // Words of the work stay words of the work.
    ...['סיכום סוף החודש', 'תכנון עד סוף החודש', 'תוכנית עבודה עד סוף דצמבר', 'ייצוא נתונים מתחילת החודש עד סוף החודש', 'ייצוא נתונים מתחילת החודש ועד סופו', 'העברת הדמו מ-20.12 לסוף החודש', 'הכנה לסוף השבוע'].map((note): Case => ['גלים 9-12 ' + note, '27.12, 9-12 גלים, ' + note]),
    ...['planning until the end of the month', 'end of month report', 'move the deadline from today to the end of the month'].map((note): Case => ['Acme 9-12 ' + note, '27.12, 9-12 Acme, ' + note]),
    ['גלים 9-12 הערה: עובדים על זה עד סוף החודש', '27.12, 9-12 גלים, עובדים על זה עד סוף החודש'], ['גלים 22.12 9-12 נתונים מ-1.12 עד סוף החודש', '22.12, 9-12 גלים, נתונים מ-1.12 עד סוף החודש'],
    ['גלים מהיום עד סוף החודש 9-17 הערה: עד סוף החודש', full(NOW, 'גלים, עד סוף החודש')], ['גלים מ-9 עד 12.30', '27.12, 9-12:30 גלים, שוטף'], ['גלים 9-12 עד מחר לסיים', '28.12, 9-12 גלים, עד לסיים']
  ])
  // At the turn of the year and of the month.
  check('2027-01-03', [
    ['גלים מ-20.12 עד סוף דצמבר 9-17', full(SINCE_20)], ['גלים מה-20 עד סוף החודש 9-17', full(SINCE_20)], ['גלים מ-28.12 עד סוף השנה 9-17', full('28.12 29.12 30.12 31.12')], ['גלים מתחילת נובמבר עד סוף נובמבר 9-17', full('1.11 2.11 3.11 4.11 5.11 8.11 9.11 10.11 11.11 12.11 15.11 16.11 17.11 18.11 19.11 ' + NOVEMBER)]
  ])
  check('2027-02-28', [['גלים מ-21.2 עד סוף החודש 9-17', full('21.2 22.2 23.2 24.2 25.2 28.2')], ['גלים 9-17 עד סוף החודש', full('28.2')]])
  check('2028-02-27', [['גלים 9-17 עד סוף החודש', full('27.2 28.2 29.2')]])
  // The day selected in the calendar is the first one. Something repeated still never begins before today.
  for (const [text, selected, days] of [['גלים 9-17 עד סוף החודש', '2026-12-22', '22.12 23.12 24.12 ' + NOW], ['גלים 9-17 עד סוף החודש', '2026-11-24', '24.11 25.11 26.11 29.11 30.11'], ['גלים כל יום עד סוף החודש 9-17', '2026-12-22', NOW], ['גלים כל יום עד סוף החודש 9-17', '2026-12-29', '29.12 30.12 31.12']])
    test(`${selected.slice(5)} is selected: "${text}"`, async () => { expect(show(await read(text, SUNDAY, selected))).toEqual([full(days)]) })
})
test.describe('a month or a week that ends earlier', () => {
  const [HALF, NOVEMBER, WEEK] = ['1.12 2.12 3.12 6.12 7.12 8.12 9.12 10.12 13.12 14.12 15.12', '1.11 2.11 3.11 4.11 5.11 8.11 9.11 10.11 11.11 12.11 15.11', '27.12 28.12 29.12 30.12']
  check(TUESDAY, [
    ...['גלים החודש עד ה-15 9-17', 'גלים החודש 9-17 עד ה-15', 'גלים החודש עד 15/12 9-17', 'גלים 9-17 החודש עד 15/12', 'החודש עד ה-15 גלים 9-17', 'גלים כל יום החודש עד ה-15 9-17'].map((text): Case => [text, HALF + ', 9-17 גלים, שוטף']),
    ...['Acme this month until the 15th 9-17', 'Acme this month 9-17 until the 15th', 'Acme 9-17 this month until Dec 15', 'Acme every day this month until the 15th 9-17'].map((text): Case => [text, HALF + ', 9-17 Acme, שוטף']),
    ['גלים חודש שעבר עד ה-15 9-17', NOVEMBER + ', 9-17 גלים, שוטף'], ['Acme last month until Nov 15 9-17', NOVEMBER + ', 9-17 Acme, שוטף'], ['גלים השבוע עד ה-30 9-17', WEEK + ', 9-17 גלים, שוטף'], ['Acme this week 9-17 until the 30th', WEEK + ', 9-17 Acme, שוטף'],
    ['גלים שבוע שעבר עד ה-22 9-17', '20.12 21.12 22.12, 9-17 גלים, שוטף'], ['החודש עד ה-15 גלים 9-12, אורנים 13-17', HALF + ', 9-12 גלים, שוטף', HALF + ', 13-17 אורנים?, שוטף'], ['גלים החודש עד ה-15 3 שעות ביום', HALF + ', 180m גלים, שוטף'],
    ...['Acme 3 hours each day this month until the 15th', 'Acme this month until the 15th 3 hours a day'].map((text): Case => [text, HALF + ', 180m Acme, שוטף']),
    ...['גלים החודש עד ה-15 9-17 חוץ מה-7', 'גלים החודש עד ה-15 9-17 חוץ מה-7 לחודש', 'החודש עד ה-15 חוץ מ-7/12 גלים 9-17'].map((text): Case => [text, HALF.replace(' 7.12', '') + ', 9-17 גלים, שוטף']),
    ...['גלים החודש עד ה-15 9-17 חוץ מה-6 עד ה-8 לחודש', 'גלים החודש עד ה-15 9-17 חוץ מ-6-8 לחודש', 'גלים החודש 9-17 עד ה-15 ללא ה-6 עד ה-8'].map((text): Case => [text, HALF.replace(' 6.12 7.12 8.12', '') + ', 9-17 גלים, שוטף']),
    ['גלים 9-17 אפיון ובדיקות החודש עד ה-15 חוץ מה-7', HALF.replace(' 7.12', '') + ', 9-17 גלים, אפיון ובדיקות'], ['Acme 9-17 design and slides this month until the 15th except 6-8 of the month', HALF.replace(' 6.12 7.12 8.12', '') + ', 9-17 Acme, design and slides'],
    ['גלים החודש עד ה-15 9-17 תכנון עד סוף החודש', HALF + ', 9-17 גלים, תכנון עד סוף החודש'], ['גלים החודש עד ה-15 9-17 הערה: עד ה-20', HALF + ', 9-17 גלים, עד ה-20'],
    // An end behind it changes nothing, and the days of the week are its own, not those since a week ago.
    ['גלים השבוע עד סוף החודש 9-17', WEEK + ' 31.12, 9-17 גלים, שוטף'], ['גלים שבוע שעבר 9-17 עד סוף החודש', '20.12 21.12 22.12 23.12 24.12, 9-17 גלים, עד סוף החודש'], ['סיכום השבוע גלים 9-17 עד סוף החודש', '29.12 30.12 31.12, 9-17 גלים, סיכום השבוע גלים'],
    // With words of the work between them the end is a word of the work, too.
    ['שבוע שעבר גלים 9-17 תכנון עד סוף החודש חוץ מיום שלישי', '20.12 21.12 23.12 24.12, 9-17 גלים, תכנון עד סוף החודש']
  ])
  check('2026-12-08', [['שבוע שעבר גלים 9-17 תכנון עד סוף החודש חוץ מיום שלישי', '29.11 30.11 2.12 3.12, 9-17 גלים, תכנון עד סוף החודש']])
  check('2027-01-03', [['גלים חודש שעבר עד ה-15 9-17', HALF + ', 9-17 גלים, שוטף'], ['Acme this month until the 5th 9-17', '3.1 4.1 5.1, 9-17 Acme, שוטף']])
})
test.describe('a pasted numbered list', () => {
  const two = ['20.12, 9-17 גלים, שוטף', '21.12, 9-17 Acme, שוטף']
  for (const today of [SUNDAY, '2027-01-03']) check(today, [
    ['1. 20.12 גלים 9-17\n2. 21.12 Acme 9-17', ...two], ['1) 20.12 גלים 9-17\n2) 21.12 Acme 9-17', ...two], ['(1) 20/12 גלים 9-17\n(2) 21/12 Acme 9-17', ...two], ['1 - 20.12 גלים 9-17\n2 - 21.12 Acme 9-17', ...two],
    ['1 20.12 גלים 9-17\n2 21.12 Acme 9-17', ...two], ['1.20.12 גלים 9-17\n2.21.12 Acme 9-17', ...two], ['1. גלים 20.12 9-17\n\n2. Acme 21/12 9-17\n', ...two], ['3. 20.12.2026 גלים 9-17\n4. 21.12.2026 Acme 9-17', ...two],
    ['1. 20.12 גלים 9-17; 2. 21.12 Acme 9-17', ...two], ['1. 20.12 גלים 9-17', two[0]], ['1. 20.12 גלים 9-17 הערה: 1. אפיון\n2. 21.12 Acme 9-17', two[0].replace('שוטף', '1. אפיון'), two[1]]
  ])
  check(SUNDAY, [
    ['1. גלים 9-12\n2. Acme 13-17', '27.12, 9-12 גלים, שוטף', '27.12, 13-17 Acme, שוטף'], ['1. 3 שעות גלים\n2. 4 שעות Acme', '27.12, 180m גלים, שוטף', '27.12, 240m Acme, שוטף'], ['1. 9-12 גלים\n2. 13-17 Acme', '27.12, 9-12 גלים, שוטף', '27.12, 13-17 Acme, שוטף'],
    // These numbers are days and amounts.
    ['1.12 גלים 9-17\n2.12 Acme 9-17', '1.12, 9-17 גלים, שוטף', '2.12, 9-17 Acme, שוטף'], ['1.12.2026 גלים 9-17\n2.12.2026 Acme 9-17', '1.12, 9-17 גלים, שוטף', '2.12, 9-17 Acme, שוטף'], ['1 בדצמבר גלים 9-17\n2 בדצמבר Acme 9-17', '1.12, 9-17 גלים, שוטף', '2.12, 9-17 Acme, שוטף'],
    ['1 שעה גלים\n2 שעות Acme', '27.12, 60m גלים, שוטף', '27.12, 120m Acme, שוטף'], ['1.5 שעות גלים\n2.5 שעות Acme', '27.12, 90m גלים, שוטף', '27.12, 150m Acme, שוטף'],
    // A numbered note stays as it was typed.
    ['גלים 9-17 1. בדיקות 2. אפיון', '27.12, 9-17 גלים, 1. בדיקות 2. אפיון'], ['גלים 9-12 הערה: 1. בדיקות; 2. אפיון', '27.12, 9-12 גלים, 1. בדיקות; 2. אפיון']
  ])
})
test.describe('a full date with a dot, also with one digit', () => {
  check(TUESDAY, [['6.12.2026 גלים 9-17', '6.12, 9-17 גלים, שוטף'], ['Acme 9-17 6.12.2026', '6.12, 9-17 Acme, שוטף'], ['16.1.2027 גלים 9-17', '16.1, 9-17 גלים, שוטף'], ['גלים מ-6.12.2026 עד 8.12.2026 9-17', '6.12 7.12 8.12, 9-17 גלים, שוטף'], ['חופש 6.12.2026', '6.12, 9-18 Vacation, חופש'],
    ['גלים 9-17 גרסה 3.1.2026', '29.12, 9-17 גלים, גרסה 3.1.2026']])
})
test.describe('days with their month that look like hours', () => {
  const three = '1.12 2.12 3.12, 9-17 גלים, שוטף', acme = '1.12 2.12 3.12, 9-17 Acme, שוטף', week = '13.12 14.12 15.12 16.12 17.12, 9-17 גלים, שוטף'
  check(SUNDAY, [
    ['גלים 1-3 לחודש 9-17', three], ['גלים 9-17 1-3 לחודש', three], ['1-3 בדצמבר גלים 9-17', three], ['גלים 1-3 דצמבר 9-17', three], ['גלים מ-1 עד 3 לחודש 9-17', three], ['גלים בין 1 ל-3 לחודש 9-17', three],
    ['גלים 1-5.12 9-17', three], ['גלים 9-17 1-5.12', three], ['גלים 13-17.12 9-17', week], ['גלים מה-1 עד ה-5.12 9-17', three], ['Acme Dec 1-3 9-17', acme], ['Acme 1-3 December 9-17', acme], ['Acme 9-17 1-3 of the month', acme], ['Acme between 1 and 3 December 9-17', acme],
    ['גלים 1-3 לחודש', '1.12 2.12 3.12, 9-18 גלים, שוטף'], ['גלים 1-3 לחודש כל היום', '1.12 2.12 3.12, 9-18 גלים, שוטף'], ['גלים 1-3 לחודש שעתיים', '? Is שעתיים the total across those 3 days, or שעתיים each day?'], ['חופש 1-3 לחודש', '1.12 2.12 3.12, 9-18 Vacation, חופש'],
    ['חופש 20-24.12', '20.12 21.12 22.12 23.12 24.12, 9-18 Vacation, חופש'], ['חופש מ-20.12 עד 24.12', '20.12 21.12 22.12 23.12 24.12, 9-18 Vacation, חופש'],
    ['גלים 1-3 לחודש 9-12, Acme 6-8 לחודש 13-17', '1.12 2.12 3.12, 9-12 גלים, שוטף', '6.12 7.12 8.12, 13-17 Acme, שוטף'], ['גלים 1-10.12 9-17 חוץ מ-3-7.12', '1.12 2.12 8.12 9.12 10.12, 9-17 גלים, שוטף'],
    // A run and more days.
    ['גלים 1-3 ו-6 לחודש 9-17', '1.12 2.12 3.12 6.12, 9-17 גלים, שוטף'], ['גלים 7-9/12, 13/12 9-17', '7.12 8.12 9.12 13.12, 9-17 גלים, שוטף'], ['6.12-8.12, 10.12 גלים 9-17', '6.12 7.12 8.12 10.12, 9-17 גלים, שוטף'], ['Acme 1-3 and 7-9 December 9-17', '1.12 2.12 3.12 7.12 8.12 9.12, 9-17 Acme, שוטף'],
    // Hours, amounts and words of the work.
    ['גלים 1-3', '27.12, 13-15 גלים, שוטף'], ['גלים 9-12.30', '27.12, 9-12:30 גלים, שוטף'], ['גלים 1-3 אפיון לחודש הבא', '27.12, 13-15 גלים, אפיון לחודש הבא'], ['Acme 1-3 December report', '27.12, 13-15 Acme, December report'], ['גלים 9-12 דוח לחודש דצמבר', '27.12, 9-12 גלים, דוח לחודש דצמבר'],
    ['גלים 9-17 סעיפים 3-5.2', '27.12, 9-17 גלים, סעיפים 3-5.2'], ['גלים 22.12 9-17 נתוני 1-5.12', '22.12, 9-17 גלים, נתוני 1-5.12'], ['גלים 9-17 הערה: 1-3 לחודש', '27.12, 9-17 גלים, 1-3 לחודש'], ['Acme 9-12 Dec 23', '23.12, 9-12 Acme, שוטף']
  ])
  check('2027-01-05', [['גלים 28-3.1 9-17', '28.12 29.12 30.12 31.12 3.1, 9-17 גלים, שוטף'], ['גלים 28-30 לחודש 9-17', '28.12 29.12 30.12, 9-17 גלים, שוטף'], ['גלים 3-5.1 9-17', '3.1 4.1 5.1, 9-17 גלים, שוטף'], ['1. 3-4 לחודש גלים 9-17\n2. 5 לחודש Acme 9-17', '3.1 4.1, 9-17 גלים, שוטף', '5.1, 9-17 Acme, שוטף']])
})
test.describe('days of the last and the next month', () => {
  check(SUNDAY, [
    ['גלים ב-5 לחודש הבא 9-17', '5.1, 9-17 גלים, שוטף'], ['חופש מה-5 עד ה-7 לחודש הבא', '5.1 6.1 7.1, 9-18 Vacation, חופש'], ['חופש 5 ו-7 לחודש הבא', '5.1 7.1, 9-18 Vacation, חופש'], ['Acme on the 5th and 7th of next month 9-17', '5.1 7.1, 9-17 Acme, שוטף'],
    ['גלים ב-15 לחודש נובמבר 9-17', '15.11, 9-17 גלים, שוטף'], ['ב-7 לחודש דצמבר וב-9 לחודש דצמבר גלים 9-17', '7.12 9.12, 9-17 גלים, שוטף'],
    ['Acme from the 9th to the 11th of last month 9-17', '9.11 10.11 11.11, 9-17 Acme, שוטף'], ['גלים ב-29 וב-30 לחודש שעבר 9-17', '29.11 30.11, 9-17 גלים, שוטף'], ['גלים 9-12 תכנון לחודש הבא', '27.12, 9-12 גלים, תכנון לחודש הבא']
  ])
  // On 3 January it was read as 15 January, a day still to come.
  check('2027-01-03', [['גלים ב-15 לחודש דצמבר 9-17', '15.12, 9-17 גלים, שוטף'], ['חופש ב-15 לחודש דצמבר', '15.12, 9-18 Vacation, חופש']])
})
test.describe('one weekday of every week', () => {
  // 1.12 is a Tuesday: it was read as "Tuesday, 1 December", and every workday of the month was reported.
  check(SUNDAY, ['גלים כל יום שלישי 1/12-31/12 9-17', 'גלים כל שלישי מ-1/12 עד 31/12 9-17', 'גלים ימי שלישי 1/12-31/12 9-17', 'Acme every Tuesday 1/12-31/12 9-17', 'גלים כל שלישי 9-17'].map(text => [text, 'error: Only every-workday (Sunday–Thursday) repeats are supported. Enter other days as separate entries.'] as Case))
  check(SUNDAY, [['גלים יום שלישי 1/12 9-17', '1.12, 9-17 גלים, שוטף'], ['גלים 9-12 פגישה עם כל שני הצוותים', '27.12, 9-12 גלים, פגישה עם כל שני הצוותים']])
})
test.describe('one weekday with two customers', () => {
  const both = (day: string, rest = 'שוטף') => [`${day}, 9-12 גלים, ${rest}`, `${day}, 13-17 Acme, ${rest}`]
  check(TUESDAY, [
    ['ביום חמישי גלים 9-12, Acme 13-17', ...both('24.12')], ['חמישי גלים 9-12, Acme 13-17', ...both('24.12')], ['יום ה׳: גלים 9-12, Acme 13-17', ...both('24.12')], ['Thursday: גלים 9-12, Acme 13-17', ...both('24.12')], ['on Sunday גלים 9-12 and Acme 13-17', ...both('27.12')],
    ['בראשון גלים 9-12 ו-Acme 13-17', ...both('27.12')], ['גלים 9-12, Acme 13-17 ביום חמישי', ...both('24.12')], ['ביום שלישי גלים 9-12, Acme 13-17', ...both('29.12')], ['ביום ראשון ושני גלים 9-12, Acme 13-17', ...both('27.12 28.12')],
    ['ביום ראשון גלים 3 שעות, Acme 4 שעות', '27.12, 180m גלים, שוטף', '27.12, 240m Acme, שוטף'], ['ביום חמישי גלים 9-12, 13-17', '24.12, 9-12 גלים, שוטף', '24.12, 13-17 גלים, שוטף'],
    // Every part with a weekday of its own.
    ['ביום ראשון גלים 9-12, ביום שני Acme 13-17', '27.12, 9-12 גלים, שוטף', '28.12, 13-17 Acme, שוטף'], ['on Sunday Acme 9-12, on Monday גלים 13-17', '27.12, 9-12 Acme, שוטף', '28.12, 13-17 גלים, שוטף'], ['ביום ראשון גלים 9-12, Acme 13-17, ביום שני גלים 9-17', '27.12, 9-12 גלים, שוטף', '27.12, 13-17 Acme, שוטף', '28.12, 9-17 גלים, שוטף'],
    // Another weekday in the words of the work.
    ['Tuesday Acme 9-11, prep for Sunday', '29.12, 9-11 Acme, prep for Sunday'], ['ביום שלישי גלים 9-12, Acme 13-17 הכנה ליום רביעי', '29.12, 9-12 גלים, שוטף', '29.12, 13-17 Acme, הכנה ליום רביעי']
  ])
  check('2027-01-03', [['ביום חמישי גלים 9-12, Acme 13-17', ...both('31.12')], ['ביום ראשון גלים 9-12, Acme 13-17', ...both('3.1')]])
})
test.describe('weekdays that would land in two weeks and out of their order', () => {
  /** The week is asked for, and each answer counts for all of the days. */
  const asks = (today: string, cases: [text: string, now: string[], before: string[]][]) => {
    for (const [text, now, before] of cases) test(`${today.slice(5)} "${text.replace(/\n/g, ' // ')}" asks for the week`, async () => {
      const got = await read(text, today)
      expect([show(got), got.ask?.choices?.map(c => c.answer)]).toEqual([['? Which week do you mean?'], ['this week', 'last week']])
      expect(show(await read(got.ask!.base + ' this week', today))).toEqual(now)
      expect(show(await read(got.ask!.base + ' last week', today))).toEqual(before)
    })
  }
  const [MONDAY, WEDNESDAY] = ['2026-12-28', '2026-12-30'], all = (days: string, what = '9-17 גלים, שוטף') => [`${days}, ${what}`]
  const lines = (names: string, rest: string) => names.split(' ').map(name => name + ' ' + rest).join('\n')
  asks(TUESDAY, [
    ...['גלים ראשון, שלישי וחמישי 9-17', 'ראשון, שלישי וחמישי גלים 9-17', 'גלים בימים ראשון, שלישי וחמישי 9-17', 'גלים ימים א, ג, ה 9-17'].map((text): [string, string[], string[]] => [text, all('27.12 29.12 31.12'), all('20.12 22.12 24.12')]),
    ['Acme Sun, Tue and Thu 9-17', all('27.12 29.12 31.12', '9-17 Acme, שוטף'), all('20.12 22.12 24.12', '9-17 Acme, שוטף')],
    ['חופש ביום ראשון וביום חמישי', all('27.12 31.12', '9-18 Vacation, חופש'), all('20.12 24.12', '9-18 Vacation, חופש')],
    // A list with one day to a line, or with hours for each day.
    [lines('ראשון שני שלישי רביעי חמישי', 'גלים 9-17'), all('27.12 28.12 29.12 30.12 31.12'), all('20.12 21.12 22.12 23.12 24.12')],
    [lines('Sunday Monday Tuesday Wednesday Thursday', 'Acme 9-17'), all('27.12 28.12 29.12 30.12 31.12', '9-17 Acme, שוטף'), all('20.12 21.12 22.12 23.12 24.12', '9-17 Acme, שוטף')],
    ['ביום ראשון גלים 9-12, ביום חמישי Acme 13-17', ['27.12, 9-12 גלים, שוטף', '31.12, 13-17 Acme, שוטף'], ['20.12, 9-12 גלים, שוטף', '24.12, 13-17 Acme, שוטף']],
    ['ראשון עד שלישי גלים 9-17\nרביעי וחמישי Acme 9-17', ['27.12 28.12 29.12, 9-17 גלים, שוטף', '30.12 31.12, 9-17 Acme, שוטף'], ['20.12 21.12 22.12, 9-17 גלים, שוטף', '23.12 24.12, 9-17 Acme, שוטף']],
    // The last line has a day of its own.
    ['Sunday Acme 9-12\nThursday Acme 13-17\nyesterday גלים 13-15', ['27.12, 9-12 Acme, שוטף', '28.12, 13-15 גלים, שוטף', '31.12, 13-17 Acme, שוטף'], ['20.12, 9-12 Acme, שוטף', '24.12, 13-17 Acme, שוטף', '28.12, 13-15 גלים, שוטף']]
  ])
  asks(MONDAY, [['גלים ראשון ושלישי 9-17', all('27.12 29.12'), all('20.12 22.12')]])
  asks(WEDNESDAY, [['גלים רביעי וחמישי 9-17', all('30.12 31.12'), all('23.12 24.12')]])
  asks('2027-01-03', [['גלים ראשון ושני 9-17', all('3.1 4.1'), all('27.12 28.12')]])
  // In order, or the newest day first: nothing to ask.
  check(TUESDAY, [
    ['גלים חמישי וראשון 9-17', ...all('24.12 27.12')], ['חמישי גלים 9-17\nראשון גלים 9-17', ...all('24.12 27.12')], ['גלים ראשון ושלישי 9-17', ...all('27.12 29.12')], ['גלים רביעי וחמישי 9-17', ...all('23.12 24.12')],
    ['Acme Thursday and Sunday 9-17', ...all('24.12 27.12', '9-17 Acme, שוטף')], [lines('שלישי שני ראשון חמישי רביעי', 'גלים 9-17'), ...all('23.12 24.12 27.12 28.12 29.12')],
    ['גלים שבוע שעבר ראשון, שלישי וחמישי 9-17', ...all('20.12 22.12 24.12')], ['גלים ראשון, שלישי וחמישי השבוע 9-17', ...all('27.12 29.12 31.12')]
  ])
  check(MONDAY, [['גלים חמישי וראשון 9-17', ...all('24.12 27.12')]])
  // The week that was named once: only the first day had it.
  const both = (a: string, b: string) => [`${a}, 9-12 גלים, שוטף`, `${b}, 13-17 Acme, שוטף`]
  check(TUESDAY, [
    ...['שבוע שעבר ראשון גלים 9-12, שני Acme 13-17', 'שבוע שעבר: ראשון גלים 9-12, שני Acme 13-17', 'ראשון גלים 9-12, שני Acme 13-17 שבוע שעבר', 'שבוע שעבר:\nראשון גלים 9-12\nשני Acme 13-17', 'Last week: Sunday גלים 9-12, Monday Acme 13-17', 'Last week\nSunday גלים 9-12\nMonday Acme 13-17', 'ראשון גלים 9-12\nשני Acme 13-17 last week'].map((text): Case => [text, ...both('20.12', '21.12')]),
    ['השבוע ראשון גלים 9-12, חמישי Acme 13-17', ...both('27.12', '31.12')], ['גלים שבוע שעבר ראשון 9-12, שני 13-17', '20.12, 9-12 גלים, שוטף', '21.12, 13-17 גלים, שוטף'],
    ['שבוע שעבר גלים 9-17', ...all('20.12 21.12 22.12 23.12 24.12')], ['חמישי שבוע שעבר גלים 9-12, ראשון Acme 13-17', ...both('24.12', '27.12')]
  ])
})
test.describe('missing hours up to a day', () => {
  // 10 November, 10 and 22 December lack hours, 13 and 17 December are empty.
  const gaps = { '2026-11-10': 300, '2026-12-10': 240, '2026-12-13': 0, '2026-12-17': 0, '2026-12-22': 360 }
  const fill = (today: string, cases: Case[]) => {
    for (const [text, ...want] of cases) test(`${today.slice(5)} "${text}"`, async () => {
      const got = await read(text, today, today, gaps)
      expect([...show(got), ...(got.kind === 'rows' ? [(got.notice ?? '').split(':')[0]] : [])]).toEqual(want)
    })
  }
  const until = (last: string, who = 'גלים') => ['10.12, 300m ' + who + ', שוטף', '13.12, 540m ' + who + ', שוטף', `Missing from 1 Dec to ${last}`]
  const november = (last: string, who = 'גלים') => ['10.11, 240m ' + who + ', שוטף', `Missing from 1 Nov to ${last}`], week = ['13.12 17.12, 540m גלים, שוטף', 'Missing from 13 Dec to 17 Dec']
  const all = ['10.12, 300m גלים, שוטף', '13.12 17.12, 540m גלים, שוטף', '22.12, 180m גלים, שוטף', 'Missing from 1 Dec to 26 Dec']
  fill(SUNDAY, [
    // The end alone: from the 1st of its month.
    ...['עד ה-15 לחודש', 'עד 15 לחודש', 'עד ה-15', 'עד 15.12', 'עד ה-15.12', 'עד 15/12', 'עד 15 בדצמבר', 'עד ה-15 לדצמבר', 'מתחילת החודש עד ה-15', 'בדצמבר עד ה-15', 'מה-1 עד ה-15', '1-15 לחודש', '1-15.12'].map((when): Case => ['תשלים חוסרים בגלים ' + when, ...until('15 Dec')]),
    ...['until the 15th', 'until December 15', 'until Dec 15th', 'until the 15th of December', 'until 15.12', 'up to the 15th', 'by the 15th', 'by December 15', 'from the start of the month until the 15th'].map((when): Case => [`fill my missing hours with Acme ${when}`, ...until('15 Dec', 'Acme')]),
    ['תשלים חוסרים עד ה-15 לחודש גלים', ...until('15 Dec')], ['תשלים חוסרים בגלים לפני ה-15', ...until('14 Dec')], ['fill my missing days before December 15 with Acme', ...until('14 Dec', 'Acme')],
    ['תשלים חוסרים בגלים עד ה-10 בנובמבר', ...november('10 Nov')], ['תשלים חוסרים בגלים בחודש שעבר עד ה-15', ...november('15 Nov')], ['fill my missing hours with Acme until the 15th of last month', ...november('15 Nov', 'Acme')],
    ['תשלים חוסרים בגלים שבוע שעבר עד ה-23', '22.12, 180m גלים, שוטף', 'Missing from 20 Dec to 23 Dec'], ['תשלים חוסרים בגלים עד אתמול', ...all],
    // A range, days of their own and days to leave out.
    ...['מ-13.12 עד 17.12', 'ב-13 עד ה-17', 'בין ה-13 ל-17', '13-17.12', '13.12-17.12', '13-17 לחודש', 'ב-13 וב-17', 'ב-13, 17', '13.12, 17.12'].map((when): Case => ['תשלים חוסרים בגלים ' + when, ...week]),
    ['תשלים חוסרים בגלים מה-13', '13.12 17.12, 540m גלים, שוטף', '22.12, 180m גלים, שוטף', 'Missing from 13 Dec to 26 Dec'], ['תשלים חוסרים בגלים אחרי ה-13', '17.12, 540m גלים, שוטף', '22.12, 180m גלים, שוטף', 'Missing from 14 Dec to 26 Dec'],
    // "ביום שלישי" was no valid calendar date.
    ...['ביום שלישי', 'ביום שלישי שעבר'].map((when): Case => ['תשלים חוסרים בגלים ' + when, '22.12, 180m גלים, שוטף', 'Missing on 22 Dec']), ['fill my missing hours with Acme on Tuesday', '22.12, 180m Acme, שוטף', 'Missing on 22 Dec'],
    ['תשלים חוסרים בגלים ב-13', '13.12, 540m גלים, שוטף', 'Missing on 13 Dec'], ['fill my missing hours with Acme on the 13th', '13.12, 540m Acme, שוטף', 'Missing on 13 Dec'],
    ...['חוץ מה-13 וה-17', 'חוץ מ-13.12, 17.12', 'חוץ מ-13/12, 17/12', 'בלי ה-13.12 וה-17.12'].map((but): Case => ['תשלים חוסרים בגלים ' + but, '10.12, 300m גלים, שוטף', '22.12, 180m גלים, שוטף', 'Missing from 1 Dec to 26 Dec']),
    // A run of days is left out from its first to its last day, a week as a whole.
    ...['חוץ מה-20 עד ה-26', 'חוץ מ-20/12 עד 26/12', 'חוץ מ-20/12/2026 - 26/12/2026', 'חוץ משבוע שעבר', 'בלי שבוע שעבר'].map((but): Case => ['תשלים חוסרים בגלים ' + but, '10.12, 300m גלים, שוטף', '13.12 17.12, 540m גלים, שוטף', 'Missing from 1 Dec to 19 Dec']),
    ...['בלי השבוע', 'חוץ מהשבוע'].map((but): Case => ['תשלים חוסרים בגלים ' + but, ...all]), ['fill my missing hours with Acme except from Dec 13 to Dec 17', '10.12, 300m Acme, שוטף', '22.12, 180m Acme, שוטף', 'Missing from 1 Dec to 26 Dec'],
    // Numbers that are no days, and days that do not exist.
    ['תשלים חוסרים בגלים עד 9', ...all], ['תשלים חוסרים בגלים ב-3 פרויקטים', ...all], ['תשלים חוסרים בגלים גרסה 2.5', ...all], ['תשלים חוסרים בגלים מ-9 עד 17', '27.12, 9-17 גלים, תשלים חוסרים'], ['תשלים חוסרים בגלים היום עד 17', '27.12, 540m גלים, שוטף', 'Missing on 27 Dec'],
    ['תשלים חוסרים בגלים עד ה-32', '? "32/12" is not a valid calendar date.'], ['fill my missing hours with Acme until the 31st of November', '? That is not a valid calendar date. Which date do you mean?']
  ])
  // On the 3rd, "the 31st" is the one that was. The 15th is still ahead.
  fill('2027-01-03', [['תשלים חוסרים בגלים עד ה-31', '10.12, 300m גלים, שוטף', '13.12 17.12, 540m גלים, שוטף', '22.12, 180m גלים, שוטף', 'Missing from 1 Dec to 31 Dec'], ['תשלים חוסרים בגלים עד 15.12', ...until('15 Dec')],
    ['תשלים חוסרים בגלים עד ה-15 לחודש דצמבר', ...until('15 Dec')], ['תשלים חוסרים בגלים מה-13 עד ה-17', '? Those days have not passed yet. Which past days should I complete?']])
})

const HE_NOTE = '"\u2067הערה:\u2069"', TIME = 'Duration does not match the time range.', DATE = 'Check the calendar date.'
const timeOut = (note = HE_NOTE) => ` If a time belongs to the comment, write it after ${note}.`, dateOut = (note = HE_NOTE) => ` Write the day first, or after ${note} if it belongs to the comment.`
test.describe('a length inside the comment does not block full hours', () => {
  const he = (words: string, hours = '9-12'): Case => [`גלים ${hours} ${words}`, `29.12, ${hours} גלים, ${words}`], en = (words: string): Case => ['Acme 9-12 ' + words, '29.12, 9-12 Acme, ' + words]
  check(TUESDAY, [
    ...['פגישה של שעה עם דנה', 'פגישה של שעתיים עם דנה', 'פגישה בת שעה', 'פגישה של 30 דקות עם דנה', "שיחה של 30 דק' עם דנה", 'פגישה של חצי שעה', 'כולל פגישה של שעה', 'מתוכם שעה פגישה עם דנה', 'אפיון, כולל פגישה של שעה עם דנה', '2 פגישות של שעה וחצי', 'תקלה שנמשכה 5 שעות'].map(words => he(words)),
    ...['meeting of one hour with Dana', 'including a one hour meeting', 'of which one hour meeting', 'two one hour meetings', 'lunch meeting of one hour with Dana', 'less than 2 hours downtime report'].map(en),
    ['אורנים 9-12 פגישה של שעה עם דנה', '29.12, 9-12 אורנים?, פגישה של שעה עם דנה'], ['גלים 9-12, פגישה של שעה עם דנה', '29.12, 9-12 גלים, פגישה של שעה עם דנה'], ['גלים פגישה של שעה עם דנה 9-12', '29.12, 9-12 גלים, פגישה של שעה עם דנה'],
    ['גלים אתמול 9-12 פגישה של שעה עם דנה', '28.12, 9-12 גלים, פגישה של שעה עם דנה'], ['גלים ביום ראשון 9-12 פגישה של שעה עם דנה', '27.12, 9-12 גלים, פגישה של שעה עם דנה'],
    ['גלים 20.12, 21.12 9-12 פגישה של שעה עם דנה', '20.12 21.12, 9-12 גלים, פגישה של שעה עם דנה'], ['גלים אתמול והיום 9-12 פגישה של שעה עם דנה', '28.12 29.12, 9-12 גלים, פגישה של שעה עם דנה'],
    ['גלים 9-12 פגישה של שעה עם דנה, אורנים 13-17', '29.12, 9-12 גלים, פגישה של שעה עם דנה', '29.12, 13-17 אורנים?, שוטף'],
    // Nothing changes where the length fits, or stands behind the mark of the comment.
    ['גלים 9-12 3 שעות', '29.12, 9-12 גלים, שוטף'], ['גלים 9-12 הערה: אפיון 4 שעות', '29.12, 9-12 גלים, אפיון 4 שעות']
  ])
  // A length of the report itself, or of another one, contradicts the hours.
  check(TUESDAY, [
    ...['אפיון 4 שעות', 'אפיון שעה', '4 שעות אפיון', 'עבדתי שעתיים על אפיון', 'עבודה של שעתיים על אפיון', 'אפיון ועוד שעתיים בדיקות', 'אפיון, שעתיים בדיקות', 'נטו שעתיים'].map((words): Case => ['גלים 9-12 ' + words, `! ${TIME}${timeOut()}`]),
    ...['design 4 hours', 'design for one hour', 'worked for 2 hours on design', 'design and 2h review', 'total of 2 hours design'].map((words): Case => ['Acme 9-12 ' + words, `! ${TIME}${timeOut('"note:"')}`]),
    ['גלים 9-12 4 שעות', '! ' + TIME], ['גלים 9-12 אפיון 4 שעות, אורנים 13-17', `error: Entry 1: ${TIME}${timeOut()}`]
  ])
})
test.describe('a weekday, a day or a week inside the comment is not the day of the report', () => {
  const words = (he: string[], en: string[]): Case[] => [...he.map((said): Case => ['גלים 9-12 ' + said, '29.12, 9-12 גלים, ' + said]), ...en.map((said): Case => ['Acme 9-12 ' + said, '29.12, 9-12 Acme, ' + said])]
  check(TUESDAY, [
    ...words(['הכנה לפגישה ביום רביעי', 'הכנה לפגישה ביום ראשון', 'הכנה לדמו של יום רביעי', 'תיאום פגישה ביום חמישי', 'סיכום הישיבה של יום ראשון', 'סיכום שבוע שעבר', 'חשבוניות של שבוע שעבר', 'תכנון שבוע הבא', 'הכנה לפגישה מחר', 'הכנה לפגישה ב-30.12'],
      ['prep for the Wednesday demo', 'prep for Wednesday', 'prep for the meeting on Wednesday', 'follow up on the Sunday meeting', 'invoices for Wednesday', 'summary of last week', 'planning for next week', 'prep for the meeting tomorrow']),
    ['גלים 3 שעות הכנה לפגישה ביום רביעי', '29.12, 180m גלים, הכנה לפגישה ביום רביעי'], ['גלים הכנה לדמו של מחר 9-12', '29.12, 9-12 גלים, הכנה לדמו של מחר'], ['Acme prep for tomorrow 9-12', '29.12, 9-12 Acme, prep for tomorrow'],
    ['גלים 20.12, 21.12 9-12 הכנה לדמו של מחר', '20.12 21.12, 9-12 גלים, הכנה לדמו של מחר'], ['גלים מ-20.12 עד 22.12 9-17 הכנה לדמו של מחר', '20.12 21.12 22.12, 9-17 גלים, הכנה לדמו של מחר'], ['גלים כל השבוע 9-12 הכנה לדמו של מחר', '27.12 28.12 29.12 30.12 31.12, 9-12 גלים, הכנה לדמו של מחר'],
    // Every customer has words of its own.
    ['היום גלים 9-12, Acme 13-17 הכנה לדמו של מחר', '29.12, 9-12 גלים, שוטף', '29.12, 13-17 Acme, הכנה לדמו של מחר'], ['yesterday Acme 9-12 prep for tomorrow, גלים 13-17', '28.12, 9-12 Acme, prep for tomorrow', '28.12, 13-17 גלים, שוטף'],
    ['Monday Acme 9-12 report for last week, גלים 13-17', '28.12, 9-12 Acme, report for last week', '28.12, 13-17 גלים, שוטף'], ['ביום ראשון גלים 9-12, ביום שני Acme 13-17 סיכום שבוע שעבר', '27.12, 9-12 גלים, שוטף', '28.12, 13-17 Acme, סיכום שבוע שעבר']
  ])
  check(TUESDAY, [
    // The day of the report, as before.
    ['גלים 9-12 ביום ראשון', '27.12, 9-12 גלים, שוטף'], ['גלים 9-12 ביום ראשון אפיון', '27.12, 9-12 גלים, אפיון'], ['גלים הכנה לפגישה ביום ראשון 9-12', '27.12, 9-12 גלים, הכנה לפגישה'], ['Acme prep for the demo on Sunday 9-12', '27.12, 9-12 Acme, prep for the demo'],
    ['הכנה לגלים ביום ראשון 9-12', '27.12, 9-12 גלים, הכנה'], ['גלים 9-12 הכנה לפגישה ב-20.12', '20.12, 9-12 גלים, הכנה לפגישה'], ['Acme hours for yesterday 9-12', '28.12, 9-12 Acme, hours for'], ['שעות של אתמול גלים 9-12', '28.12, 9-12 גלים, של גלים'],
    ['Sunday and Thursday Acme 9-12 design last week', '20.12 24.12, 9-12 Acme, design'], ['ראשון עד שלישי גלים 9-12 אפיון שבוע שעבר', '20.12 21.12 22.12, 9-12 גלים, אפיון'],
    // It can be both.
    ...['אפיון ביום ראשון', 'פגישה עם דנה ביום ראשון'].map((said): Case => ['גלים 9-12 ' + said, `! ${DATE}${dateOut()}`]), ['Acme 9-12 design on Sunday', `! ${DATE}${dateOut('"note:"')}`], ['ביום שני גלים 9-12 אפיון, אורנים 13-17 הדרכה שבוע שעבר', `error: Entry 1: ${DATE}${dateOut()}`],
    ['גלים 9-12 הערה: אפיון ביום ראשון', '29.12, 9-12 גלים, אפיון ביום ראשון'], ['Acme 9-12 note: design on Sunday', '29.12, 9-12 Acme, design on Sunday'], ['גלים 31/11/2026 9-12 אפיון', '! ' + DATE]
  ])
})
test.describe('an end or a coming day that belongs to the work is not the day of the report', () => {
  check(TUESDAY, [
    ['Acme 9-12 planning until Dec 31', '29.12, 9-12 Acme, planning until Dec 31'],
    ['Acme 9-12 planning until 31/12', '29.12, 9-12 Acme, planning until 31/12'],
    ['Acme 9-12 planning until December 31, 2026', '29.12, 9-12 Acme, planning until December 31, 2026'],
    ['Acme 9-12 planning until tomorrow', '29.12, 9-12 Acme, planning until tomorrow'],
    ['Acme 9-12 phase 2 until Dec 31', '29.12, 9-12 Acme, phase 2 until Dec 31'],
    ['Acme from 9am to 12pm planning until Dec 31', '29.12, 9-12 Acme, planning until Dec 31'],
    ['Acme 9-12, Orchid Labs 13-17 planning until Dec 31', '29.12, 9-12 Acme, שוטף', '29.12, 13-17 Orchid?, planning until Dec 31'],
    ['Acme 9-12 planning until Dec 31, Orchid Labs 13-17', '29.12, 9-12 Acme, planning until Dec 31', '29.12, 13-17 Orchid?, שוטף'],
    ['Acme 9-12 planning by Dec 31', '29.12, 9-12 Acme, planning by Dec 31'],
    ['Acme 9-12 invoices before Dec 24', '29.12, 9-12 Acme, invoices before Dec 24'],
    ['Acme 9-12 cleanup after 20/12', '29.12, 9-12 Acme, cleanup after 20/12'],
    ['גלים 9-12 תכנון עד 31/12', '29.12, 9-12 גלים, תכנון עד 31/12'],
    ['גלים 9-12 תכנון עד 31.12.2026', '29.12, 9-12 גלים, תכנון עד 31.12.2026'],
    ['גלים 9-12 תכנון עד 31 בדצמבר', '29.12, 9-12 גלים, תכנון עד 31 בדצמבר'],
    ['גלים 9-12 תכנון עד ה-31 לחודש', '29.12, 9-12 גלים, תכנון עד ה-31 לחודש'],
    ['גלים 9-12 תכנון עד מחר', '29.12, 9-12 גלים, תכנון עד מחר'],
    ['גלים 9-12 ספרינט 14 עד 31/12', '29.12, 9-12 גלים, ספרינט 14 עד 31/12'],
    ['גלים 9-12 חשבוניות לפני 24/12', '29.12, 9-12 גלים, חשבוניות לפני 24/12'],
    ['גלים 9-12 הכנות לקראת 31/12', '29.12, 9-12 גלים, הכנות לקראת 31/12'],
    ['Acme 9-12 prep for the demo on Dec 30', '29.12, 9-12 Acme, prep for the demo on Dec 30'],
    ['Acme 9-12 prep for the demo on Dec 30, 13-17 design', '29.12, 9-12 Acme, prep for the demo on Dec 30', '29.12, 13-17 Acme, design'],
    ['Acme 9-12 prep for the demo tomorrow, 13-17 design', '29.12, 9-12 Acme, prep for the demo tomorrow', '29.12, 13-17 Acme, design'],
    ['Acme 9-12 slides for Dec 30', '29.12, 9-12 Acme, slides for Dec 30'],
    ['גלים 9-12 הכנה לדמו ב-30 בדצמבר', '29.12, 9-12 גלים, הכנה לדמו ב-30 בדצמבר'],
    ['גלים 9-12 מצגת ל-30/12', '29.12, 9-12 גלים, מצגת ל-30/12'],
    // A run that has its end already goes on around it.
    ['from Dec 13 to Dec 17 Acme 9-12, Orchid Labs 13-17 planning until Dec 31', '13.12 14.12 15.12 16.12 17.12, 9-12 Acme, שוטף', '13.12 14.12 15.12 16.12 17.12, 13-17 Orchid?, planning until Dec 31'],
    ['מ-13.12 עד ה-17 גלים 9-12, אורנים 13-17 תכנון עד 31 בדצמבר', '13.12 14.12 15.12 16.12 17.12, 9-12 גלים, שוטף', '13.12 14.12 15.12 16.12 17.12, 13-17 אורנים?, תכנון עד 31 בדצמבר'],
    // The end of a run, a day that is over, several days and a day of its own stay what they are.
    ['Acme 9-12 planning until Dec 31 from Dec 28', '28.12 29.12 30.12 31.12, 9-12 Acme, planning'],
    ['גלים 9-12 תכנון עד 31/12 החל מאתמול', '28.12 29.12 30.12 31.12, 9-12 גלים, תכנון'],
    ['Acme 9-12 design between Dec 28 and Dec 31', '28.12 29.12 30.12 31.12, 9-12 Acme, design'],
    ['Acme 9-12 design Dec 28 until Dec 31', '28.12 29.12 30.12 31.12, 9-12 Acme, design'],
    ['Acme 9-12 design for Dec 20', '20.12, 9-12 Acme, design for'],
    ['Acme 9-12 report for Dec 30', '30.12, 9-12 Acme, report for'],
    ['Acme 9-12 demo on Dec 30', '30.12, 9-12 Acme, demo'],
    ['Acme 9-12 prep for the demo on Dec 30 and Dec 31', '30.12 31.12, 9-12 Acme, prep for the demo'],
    ['Acme Dec 30 9-12 prep for the demo', '30.12, 9-12 Acme, prep for the demo'],
    ['Acme yesterday 9-12 planning until Dec 31', '28.12, 9-12 Acme, planning until Dec 31']
  ])
})

test.describe('a run whose customer and hours stand between its two days', () => {
  check(TUESDAY, [
    ['20/12 גלים 9-17 עד 24/12', '20.12 21.12 22.12 23.12 24.12, 9-17 גלים, שוטף'],
    ['20.12 גלים 9-17 עד ה-24', '20.12 21.12 22.12 23.12 24.12, 9-17 גלים, שוטף'],
    ['Dec 20 Acme 9-17 until Dec 24', '20.12 21.12 22.12 23.12 24.12, 9-17 Acme, שוטף'],
    ['Acme yesterday 9-17 until 31/12', '28.12 29.12 30.12 31.12, 9-17 Acme, שוטף'],
    ['גלים 9-17 עד 31.12.2026', '29.12 30.12 31.12, 9-17 גלים, שוטף'],
    ['Acme 9-17 until 31.12.26', '29.12 30.12 31.12, 9-17 Acme, שוטף'],
    ['20/12 גלים 9-17 עד 18/12', 'error: "\u2067עד 18/12\u2069" was not read as a day. Write all the days together, for example "20.12, 22.12", or write it after "\u2067הערה:\u2069" if it belongs to the comment.']
  ])
})

test.describe('days to leave out, an end and words of the work in one sentence', () => {
  const [W1, W2] = ['13.12 14.12 15.12 16.12 17.12', '20.12 21.12 22.12 23.12 24.12'], DECEMBER = `1.12 2.12 3.12 6.12 7.12 8.12 9.12 10.12 ${W1} ${W2} 27.12 28.12 29.12 30.12 31.12`, REST = '29.12 30.12 31.12', WEEK = '27.12 28.12 29.12 30.12 31.12'
  const day = (...left: string[]) => (days: string) => days.split(' ').filter(d => !left.includes(d)).join(' ')
  const OUT = 'error: A day that the text leaves out would be logged. Name the days to log, for example "from 01/12/2026 to 15/12/2026".', DAYS = `${W1} ${W2}`
  check(TUESDAY, [
    // Every day of the list is left out, whatever stands around it.
    ...['חוץ מה-7 ומה-9', 'חוץ מ-7.12 ומ-9.12', 'חוץ מ-7/12 ומ-9/12', 'ללא ה7 וה9', 'בלי ה-7 וה-9'].map((out): Case => ['גלים מ-1/12 עד 15/12 9-17 ' + out, '1.12 2.12 3.12 6.12 8.12 10.12 13.12 14.12 15.12, 9-17 גלים, שוטף']),
    ['גלים כל החודש 9-17 חוץ מה-14 ומה-16', day('14.12', '16.12')(DECEMBER) + ', 9-17 גלים, שוטף'], ['גלים מ-13/12 עד 24/12 9-17 חוץ מיום שני ומיום שלישי', '13.12 16.12 17.12 20.12 23.12 24.12, 9-17 גלים, שוטף'], ['גלים מ-24/12 עד 31/12 9-17 חוץ מאתמול', '24.12 27.12 29.12 30.12 31.12, 9-17 גלים, שוטף'],
    ...['without Wednesday', 'but not Wednesday', 'except Wednesday'].map((out): Case => ['Acme this week 9-12 prep for the demo ' + out, day('30.12')(WEEK) + ', 9-12 Acme, prep for the demo']),
    ...['בלי יום רביעי', 'לא ב-30/12', 'בלי מחר'].map((out): Case => ['גלים השבוע 9-12 הכנה לדמו ' + out, day('30.12')(WEEK) + ', 9-12 גלים, הכנה לדמו']), ['שבוע שעבר גלים 9-17 לא עבדתי ב-22/12 הערה: פגישה', day('22.12')(W2) + ', 9-17 גלים, פגישה'],
    ['Acme 9-17 Dec 13-24 without Tuesday', day('15.12', '22.12')(DAYS) + ', 9-17 Acme, שוטף'], ['Acme 9-17 Dec 13-24 except Dec 15', day('15.12')(DAYS) + ', 9-17 Acme, שוטף'],
    // Typed hours are never replaced by the hours that a day misses.
    ['גלים 9-17 אפיון השבוע בלי שישי שבת', WEEK + ', 9-17 גלים, אפיון'], ['גלים 9-17 אפיון שבוע שעבר בלי שישי שבת', W2 + ', 9-17 גלים, אפיון'], ['כל יום השבוע גלים 9-17 תכנון עד סוף החודש בלי יום שלישי', '27.12 28.12 30.12 31.12, 9-17 גלים, תכנון עד סוף החודש'],
    ['גלים מ-13/12 עד 24/12 9-12 סיכום ישיבות', DAYS + ', 9-12 גלים, סיכום ישיבות'], ['גלים מ-24/12 עד 31/12 9-12 סיכום ישיבות בלי אתמול', '24.12 27.12 29.12 30.12 31.12, 9-12 גלים, סיכום ישיבות'], ['Acme this week 9-12 meetings', WEEK + ', 9-12 Acme, meetings'],
    ['גלים 9-12 פגישות, Acme 13-17', '29.12, 9-12 גלים, פגישות', '29.12, 13-17 Acme, שוטף'], ['Acme meetings 9-10, 11-12', '29.12, 9-10 Acme, meetings', '29.12, 11-12 Acme, meetings'], ['ב-28 ישיבות צוות גלים 9-12, Acme 13-17', '28.12, 9-12 גלים, ישיבות צוות גלים', '28.12, 13-17 Acme, שוטף'], ['ב-2 פגישות גלים 9-12, Acme 13-17', '29.12, 9-12 גלים, 2 פגישות גלים', '29.12, 13-17 Acme, שוטף'],
    ['גלים 9-12, אורנים 13-15, השאר Acme', '? I could not work out the rest beside typed hours. Please give every customer its own hours, for example 9-12 and 12-17.'],
    ['on 28 slides for Acme 9-12', '29.12, 9-12 Acme, 28 slides'], ['Acme 9-17 2 hours support, the rest reports', '29.12, 120m Acme, שוטף', '29.12, 420m Acme, שוטף'],
    ['Acme meetings this week', '? I found no unlogged imported meetings for "Acme Labs" on those days. Check the customer, or name the days (for example "this week").'],
    // A day by its number that the run does not have.
    ...['גלים 9-12 עד סוף החודש חוץ מה-15', 'גלים מ-20/12 עד 24/12 9-12 חוץ מה-15'].map((text): Case => [text, 'error: The days to leave out are unclear. Write them with their month, for example "except 15/12/2026".']),
    // Alone it is not the day of the report …
    ...['גלים 9-12 ללא ה-15.12', 'גלים 9-12 לא עבדתי ב-15.12', 'גלים שעתיים ללא ה-15/12', 'גלים 9-12, Acme 13-17 לא ב-15/12'].map((text): Case => [text, OUT]),
    // … but an absence, another line and another part of the sentence can have that day.
    ['לא עבדתי ב-15/12 הייתי חולה', '15.12, no hours ?, לא עבדתי הייתי חולה'], ["didn't work yesterday, sick leave", "28.12, no hours ?, didn't work , sick leave"], ['Acme yesterday 9-12 I did not work yesterday afternoon', '28.12, 9-12 Acme, I did not work afternoon'],
    ['Acme this week 9-17 except Monday\nגלים this week 18-19', day('28.12')(WEEK) + ', 9-17 Acme, שוטף', WEEK + ', 18-19 גלים, שוטף'], ['Acme this week 9-17 except Monday\nMonday Acme 9-17', WEEK + ', 9-17 Acme, שוטף'], ['גלים 15/12 9-12 הערה: לא ב-15/12', '15.12, 9-12 גלים, לא ב-15/12']
  ])
  check('2027-02-28', [['גלים מ-13.12 עד 24.12 9-17 ללא ה-15.12', OUT]])
  check(TUESDAY, [
    // A run ends where it says, not where the comment ends.
    ['מה-13 עד ה-24 גלים 9-17 תכנון עד סוף החודש', DAYS + ', 9-17 גלים, תכנון עד סוף החודש'], ['מ-13.12 עד 24.12 חוץ מה-15 גלים 9-17 תכנון עד סוף החודש', day('15.12')(DAYS) + ', 9-17 גלים, תכנון עד סוף החודש'],
    ['כל יום מ-13/12 עד 24/12 גלים 9-17 תכנון עד סוף החודש', DAYS + ', 9-17 גלים, תכנון עד סוף החודש'], ['כל יום עד סוף החודש גלים 9-17 תכנון עד סוף החודש בלי יום שלישי', '30.12 31.12, 9-17 גלים, תכנון עד סוף החודש'],
    ['עד סוף החודש גלים 9-17 המשך מאתמול', REST + ', 9-17 גלים, המשך מאתמול'], ['גלים 9-17 אפיון מתחילת החודש עד ה-24', `1.12 2.12 3.12 6.12 7.12 8.12 9.12 10.12 ${DAYS}, 9-17 גלים, אפיון`],
    // Behind words of the work days to leave out show that a run is meant. Alone the words stay in the comment.
    ['Acme 9-17 design all of December except the 15th', day('15.12')(DECEMBER) + ', 9-17 Acme, design'], ['גלים 9-12, Acme 13-17 אפיון כל דצמבר חוץ מה-14 ומה-16', day('14.12', '16.12')(DECEMBER) + ', 9-12 גלים, שוטף', day('14.12', '16.12')(DECEMBER) + ', 13-17 Acme, אפיון'],
    ['גלים 9-17 תכנון עד סוף החודש בלי יום שלישי', '30.12 31.12, 9-17 גלים, תכנון'], ['Acme 9-17 planning until the end of the month except Thursday', '29.12 30.12, 9-17 Acme, planning'],
    ['Acme 9-17 design all of December except weekends', DECEMBER + ', 9-17 Acme, design'], ['גלים מ-9 עד 17 אפיון עד סוף החודש חוץ מה-30', '29.12 31.12, 9-17 גלים, אפיון'],
    ['Acme 9-12 planning until the end of the month without Monday demo', '! Check the calendar date. Write the day first, or after "note:" if it belongs to the comment.'],
    ['Acme 9-17 design all of December', '29.12, 9-17 Acme, design all of December'], ['גלים 22/12 9-17 תכנון עד סוף החודש', '22.12, 9-17 גלים, תכנון עד סוף החודש'],
    // It is for every customer, in front of them and behind them.
    ...['גלים 9-12, Acme 13-17 כל יום עד סוף החודש', 'גלים 9-12, Acme 13-17 עד סוף החודש', 'כל יום עד סוף החודש גלים 9-12, Acme 13-17', 'עד 31/12 גלים 9-12, Acme 13-17', 'גלים 9-12, Acme 13-17 until Dec 31'].map((text): Case => [text, REST + ', 9-12 גלים, שוטף', REST + ', 13-17 Acme, שוטף']),
    ['Acme 9-12 design, גלים 13-17 until the end of the month', REST + ', 9-12 Acme, design', REST + ', 13-17 גלים, שוטף'], ['אפיון גלים 9-17 עד סוף החודש', REST + ', 9-17 גלים, אפיון גלים'], ['גלים 9-12, Acme 13-17 כל דצמבר', DECEMBER + ', 9-12 גלים, שוטף', DECEMBER + ', 13-17 Acme, שוטף'],
    // Lengths, breaks and weeks beside days of a month.
    ['13-24 לחודש גלים 9-17 סיכום שבוע שעבר', DAYS + ', 9-17 גלים, סיכום שבוע שעבר'], ['Acme Dec 13-24 9-17 a meeting of one hour with Dana', DAYS + ', 9-17 Acme, a meeting of one hour with Dana'], ['every day until the end of the month Acme 9-17 a meeting of one hour with Dana', REST + ', 9-17 Acme, a meeting of one hour with Dana'],
    ['כל יום השבוע גלים 9-17 פגישה של שעה עם דנה', WEEK + ', 9-17 גלים, פגישה של שעה עם דנה'], ['Acme 9-12 meeting of one hour each day with Dana', 'error: Duration does not match the time range. If a time belongs to the comment, write it after "note:".']
  ])
  // Which day of that week is not said, also with two customers.
  const UNCLEAR = (entry: number, note: string) => `error: Entry ${entry}: The dates are unclear. Use explicit dates, for example "from 01/12/2026 to 15/12/2026". If a week belongs to the comment, write it after ${note}.`
  check(TUESDAY, [
    ['גלים 9-12, Acme 13-17 אפיון שבוע שעבר', UNCLEAR(2, '"\u2067הערה:\u2069"')], ['Acme 9-12 design last week, גלים 13-17', UNCLEAR(1, '"\u2067הערה:\u2069"')], ['גלים 9-12, Acme 13-17 אפיון שבוע שעבר בלי יום שלישי', day('22.12')(W2) + ', 9-12 גלים, שוטף', day('22.12')(W2) + ', 13-17 Acme, אפיון'],
    ['Last week\nAcme 20.12 9-12\nגלים 21.12 9-12', '20.12, 9-12 Acme, שוטף', '21.12, 9-12 גלים, שוטף']
  ])
})
test.describe('a break is never logged as work', () => {
  const none = (note: string) => `error: A break is not taken off the hours. Log the time before and after it, for example "9-12, 12:30-17", or write it after ${note} to log all of it.`
  check(TUESDAY, [
    ...['עם הפסקה של חצי שעה', 'עם חצי שעה הפסקה', 'הפסקת צהריים 30 דקות', 'כולל הפסקה של חצי שעה', 'פחות חצי שעה', 'הפסקה 12-13', 'עם הפסקה בין 12 ל-13', 'אפיון עם הפסקה של חצי שעה'].map((words): Case => ['גלים 9-17 ' + words, none(HE_NOTE)]),
    ...['with a 30 min break', 'with a half hour break', 'with a half-hour break', 'with an hour break', 'with an hour for lunch', 'with a lunch break of 30 minutes', 'minus 30 min', 'lunch 12-13'].map((words): Case => ['Acme 9-17 ' + words, none('"note:"')]),
    ...['גלים 9-17, הפסקה 12-13', 'גלים 9-17, הפסקה של חצי שעה', 'גלים 9-12, אורנים 13-17 עם הפסקה של חצי שעה', 'היום גלים 9-17 עם הפסקה של חצי שעה, מחר אורנים 9-12', 'גלים כל יום השבוע 9-17 עם הפסקה של חצי שעה', '20.12 גלים 9-17 הפסקה 12-13\n21.12 גלים 9-17', 'גלים 8 שעות עם הפסקה של חצי שעה'].map((text): Case => [text, none(HE_NOTE)]),
    // The ways out, and sentences that tell nothing to take off.
    ['גלים 9-12, 12:30-17', '29.12, 9-12 גלים, שוטף', '29.12, 12:30-17 גלים, שוטף'], ['גלים 9-17 הערה: עם הפסקה של חצי שעה', '29.12, 9-17 גלים, עם הפסקה של חצי שעה'], ['Acme 9-17 note: with a 30 min break', '29.12, 9-17 Acme, with a 30 min break'],
    ['גלים 9-17 בלי הפסקה', '29.12, 9-17 גלים, בלי הפסקה'], ['Acme 9-17 with a break', '29.12, 9-17 Acme, with a break'], ['Acme 9-17 8 hours including breaks', '29.12, 9-17 Acme, including breaks'], ['Acme 9-12 break down epic 3 hours', '29.12, 9-12 Acme, break down epic']
  ])
})
