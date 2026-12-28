// Several customers, runs of days and days behind words of the work in one sentence, read without a window and without the model. All names are invented.
import { test } from '@playwright/test'
import { check, SUNDAY, THURSDAY, TUESDAY } from './sentences'

const W1 = '13.12 14.12 15.12 16.12 17.12', W2 = '20.12 21.12 22.12 23.12 24.12', UNTIL26 = `14.12 15.12 16.12 17.12 ${W2}`, SINCE14 = UNTIL26 + ' 27.12', SINCE13 = '13.12 ' + SINCE14, SINCE21 = '21.12 22.12 23.12 24.12 27.12'
const MONTH = '1.12 2.12 3.12 6.12 7.12 8.12 9.12 10.12 ' + SINCE13

test.describe('several customers in one sentence, each with days of its own', () => {
  check(SUNDAY, [
    ['גלים 9-17 13.12, אורנים 13-17 14.12', '13.12, 9-17 גלים, שוטף', '14.12, 13-17 אורנים?, שוטף'],
    ['13.12 גלים 9-17, 14.12 אורנים 13-17', '13.12, 9-17 גלים, שוטף', '14.12, 13-17 אורנים?, שוטף'],
    ['13.12 גלים 9-17 ו14.12 אורנים 13-17', '13.12, 9-17 גלים, שוטף', '14.12, 13-17 אורנים?, שוטף'],
    ['13/12 גלים 9-17 14/12 אורנים 13-17', '13.12, 9-17 גלים, שוטף', '14.12, 13-17 אורנים?, שוטף'],
    ['גלים 13.12 9-17 אורנים 14.12 13-17', '13.12, 9-17 גלים, שוטף', '14.12, 13-17 אורנים?, שוטף'],
    ['גלים 9-17 ב-13.12 ואורנים 13-17 ב-14.12', '13.12, 9-17 גלים, שוטף', '14.12, 13-17 אורנים?, שוטף'],
    ['Acme 9-17 Dec 13, Orchid Labs 13-17 Dec 14', '13.12, 9-17 Acme, שוטף', '14.12, 13-17 Orchid?, שוטף'],
    ['Acme 9-17 on Dec 13 and Orchid Labs 13-17 on Dec 14', '13.12, 9-17 Acme, שוטף', '14.12, 13-17 Orchid?, שוטף'],
    ['Acme 9-17 on the 13th, Orchid Labs 13-17 on the 14th', '13.12, 9-17 Acme, שוטף', '14.12, 13-17 Orchid?, שוטף'],
    ['Dec 13 Acme 9-17, Dec 14 Orchid Labs 13-17', '13.12, 9-17 Acme, שוטף', '14.12, 13-17 Orchid?, שוטף'],
    ['Acme 9-17 yesterday, Orchid Labs 13-17 today', '26.12, 9-17 Acme, שוטף', '27.12, 13-17 Orchid?, שוטף'],
    ['גלים 9-17 אתמול, אורנים 13-17 היום', '26.12, 9-17 גלים, שוטף', '27.12, 13-17 אורנים?, שוטף'],
    ['גלים מה-13 עד ה-17 9-17, אורנים מה-20 עד ה-24 9-17', W1 + ', 9-17 גלים, שוטף', W2 + ', 9-17 אורנים?, שוטף'],
    ['גלים 9-17 מ-13.12 עד 17.12, אורנים 13-17 מ-20.12 עד 24.12', W1 + ', 9-17 גלים, שוטף', W2 + ', 13-17 אורנים?, שוטף'],
    ['Acme 9-12 from the 13th until the 17th, Orchid Labs 13-17 from the 20th until the 24th', W1 + ', 9-12 Acme, שוטף', W2 + ', 13-17 Orchid?, שוטף'],
    ['Acme Dec 13-17 9-17, Orchid Labs Dec 20-24 13-17', W1 + ', 9-17 Acme, שוטף', W2 + ', 13-17 Orchid?, שוטף'],
    ['Dec 13-17 Acme 9-17 and Dec 20-24 Orchid Labs 13-17', W1 + ', 9-17 Acme, שוטף', W2 + ', 13-17 Orchid?, שוטף'],
    ['13.12 - 17.12 גלים 9-17, 20.12 - 24.12 אורנים 13-17', W1 + ', 9-17 גלים, שוטף', W2 + ', 13-17 אורנים?, שוטף'],
    ['13.12-17.12 9-17 גלים ו20.12-24.12 13-17 אורנים', W1 + ', 9-17 גלים, שוטף', W2 + ', 13-17 אורנים?, שוטף'],
    ['between Dec 13 and Dec 17 Acme 9-17 and between Dec 20 and Dec 24 Orchid Labs 13-17', W1 + ', 9-17 Acme, שוטף', W2 + ', 13-17 Orchid?, שוטף'],
    ['גלים בין ה-13.12 ל-17.12 9-17 ואורנים בין ה-20.12 ל-24.12 13-17', W1 + ', 9-17 גלים, שוטף', W2 + ', 13-17 אורנים?, שוטף'],
    ['מ-13/12 עד 17/12 גלים 9-17 ומ-20/12 עד 24/12 אורנים 13-17', W1 + ', 9-17 גלים, שוטף', W2 + ', 13-17 אורנים?, שוטף'],
    ['from 13th to 17th 9-17 Acme and from 20th to 24th 13-17 Orchid Labs', W1 + ', 9-17 Acme, שוטף', W2 + ', 13-17 Orchid?, שוטף'],
    ['every day from Dec 13 to Dec 17 9-17 Acme and every day from Dec 20 to Dec 24 13-17 Orchid Labs', W1 + ', 9-17 Acme, שוטף', W2 + ', 13-17 Orchid?, שוטף'],
    ['כל יום מה-13 עד ה-17 9-17 גלים וכל יום מה-20 עד ה-24 13-17 אורנים', W1 + ', 9-17 גלים, שוטף', W2 + ', 13-17 אורנים?, שוטף'],
    ['בתאריכים 13.12-17.12 9-17 גלים ובתאריכים 20.12-24.12 13-17 אורנים', W1 + ', 9-17 גלים, שוטף', W2 + ', 13-17 אורנים?, שוטף'],
    ['8 שעות ביום גלים החל מה-13 ועד ה-17 ו4 שעות ביום אורנים החל מה-20 ועד ה-24', W1 + ', 480m גלים, שוטף', W2 + ', 240m אורנים?, שוטף'],
    ['גלים 8 שעות ביום מ-13/12 עד 17/12 תכנון ואפיון, אורנים 4 שעות ביום מ-20/12 עד 24/12', W1 + ', 480m גלים, תכנון ואפיון', W2 + ', 240m אורנים?, שוטף'],
    ['Acme 8 hours a day planning and coding from Dec 13 to Dec 17, Orchid Labs 4 hours a day from Dec 20 to Dec 24', W1 + ', 480m Acme, planning and coding', W2 + ', 240m Orchid?, שוטף'],
    ['גלים 9-17 תכנון ואפיון מה-13 לחודש עד ה-17 לחודש, אורנים 13-17 מה-20 לחודש עד ה-24 לחודש', W1 + ', 9-17 גלים, תכנון ואפיון', W2 + ', 13-17 אורנים?, שוטף'],
    ['גלים 9-17 כתיבת קוד 13.12, אורנים 13-17 פגישה עם דנה 14.12', 'error: The date in "\u2067כתיבת קוד 13.12\u2069" was not understood. Write each day beside its hours, for example "20.12 9-12", or after "\u2067הערה:\u2069" if it belongs to the comment.'],
    ['Acme 9-17 13.12 and 14.12, Orchid Labs 13-17 15.12', '13.12 14.12, 9-17 Acme, שוטף', '15.12, 13-17 Orchid?, שוטף'],
    ['גלים 9-17 ב-13 וב-14, אורנים 13-17 ב-15', '13.12 14.12, 9-17 גלים, שוטף', '15.12, 13-17 אורנים?, שוטף'],
    ['גלים 9-12 ראשון תכנון, אורנים 13-17 שני דוחות', '? Which week do you mean?'],
    ['Acme 9-12 Dec 13, Orchid Labs 13-17 Dec 13, Acme 9-17 Dec 14', '13.12, 9-12 Acme, שוטף', '13.12, 13-17 Orchid?, שוטף', '14.12, 9-17 Acme, שוטף'],
    ['גלים 9-12 13.12\nאורנים 13-17 14.12', '13.12, 9-12 גלים, שוטף', '14.12, 13-17 אורנים?, שוטף'],
    ['חופש 14.12, גלים 9-17 15.12', '14.12, 9-18 Vacation, חופש', '15.12, 9-17 גלים, שוטף'],
    ['Acme 9-17 Dec 13, vacation Dec 14', '13.12, 9-17 Acme, שוטף', '14.12, 9-18 Vacation, חופש'],
    ['13.12 - 17.12 גלים מ-9 עד 17, 20.12 - 24.12 אורנים מ-13 עד 17', W1 + ', 9-17 גלים, שוטף', W2 + ', 13-17 אורנים?, שוטף'],
    ['13.12 עד 17.12: גלים מ-9 עד 17, 20.12 עד 24.12: אורנים מ-13 עד 17', W1 + ', 9-17 גלים, שוטף', W2 + ', 13-17 אורנים?, שוטף'],
    ['13/12-17/12 גלים מ-9 עד 17 ו20/12-24/12 אורנים מ-13 עד 17', W1 + ', 9-17 גלים, שוטף', W2 + ', 13-17 אורנים?, שוטף'],
    ['Dec 13-17 Acme from 9 to 17 and Dec 20-24 Orchid Labs from 13 to 17', W1 + ', 9-17 Acme, שוטף', W2 + ', 13-17 Orchid?, שוטף'],
    ['13/12 to 17/12 Acme from 9 to 17, 20/12 to 24/12 Orchid Labs from 13 to 17', W1 + ', 9-17 Acme, שוטף', W2 + ', 13-17 Orchid?, שוטף'],
    ['Acme 9-17 13-17 Dec planning and coding and Orchid Labs 13-17 20-24 Dec', W1 + ', 9-17 Acme, planning and coding', W2 + ', 13-17 Orchid?, שוטף']
  ])
})

test.describe('days that stand once count for every customer', () => {
  check(SUNDAY, [
    ['גלים 9-17 ואורנים 13-17 מה-14 עד היום', SINCE14 + ', 9-17 גלים, שוטף', SINCE14 + ', 13-17 אורנים?, שוטף'],
    ['גלים מ-9 עד 17 ואורנים מ-13 עד 17 מה-14 עד אתמול', UNTIL26 + ', 9-17 גלים, שוטף', UNTIL26 + ', 13-17 אורנים?, שוטף'],
    ['גלים 8 שעות ביום ואורנים 4 שעות ביום מה-14 עד אתמול', UNTIL26 + ', 480m גלים, שוטף', UNTIL26 + ', 240m אורנים?, שוטף'],
    ['גלים 4 שעות ביום ואורנים 4 שעות ביום מ-13/12 עד היום', SINCE13 + ', 240m גלים, שוטף', SINCE13 + ', 240m אורנים?, שוטף'],
    ['Acme 9-17 and Orchid Labs 13-17 since Dec 14', SINCE14 + ', 9-17 Acme, שוטף', SINCE14 + ', 13-17 Orchid?, שוטף'],
    ['Acme 4 hours a day and Orchid Labs 4 hours a day from Dec 13 to Dec 17', W1 + ', 240m Acme, שוטף', W1 + ', 240m Orchid?, שוטף'],
    ['Acme 8 hours a day, Orchid Labs 4 hours a day planning and coding from Dec 14 until today', SINCE14 + ', 480m Acme, שוטף', SINCE14 + ', 240m Orchid?, planning and coding'],
    ['Acme 8 hours a day, Orchid Labs 4 hours a day planning and coding every day since Dec 14', SINCE14 + ', 480m Acme, שוטף', SINCE14 + ', 240m Orchid?, planning and coding'],
    ['Acme 8 hours a day, Orchid Labs 4 hours a day planning and coding from the start of the month until yesterday', '1.12 2.12 3.12 6.12 7.12 8.12 9.12 10.12 13.12 14.12 15.12 16.12 17.12 20.12 21.12 22.12 23.12 24.12, 480m Acme, שוטף', '1.12 2.12 3.12 6.12 7.12 8.12 9.12 10.12 13.12 14.12 15.12 16.12 17.12 20.12 21.12 22.12 23.12 24.12, 240m Orchid?, planning and coding'],
    ['20.12, 22.12 גלים 8 שעות ביום, אורנים 4 שעות ביום', '20.12 22.12, 480m גלים, שוטף', '20.12 22.12, 240m אורנים?, שוטף'],
    ['Dec 20, Dec 22 Acme 8 hours a day, Orchid Labs 4 hours a day', '20.12 22.12, 480m Acme, שוטף', '20.12 22.12, 240m Orchid?, שוטף'],
    ['Acme 8 hours a day, Orchid Labs 4 hours a day on Dec 20 and 22', '20.12 22.12, 480m Acme, שוטף', '20.12 22.12, 240m Orchid?, שוטף'],
    ['Acme 8 hours a day, Orchid Labs 4 hours a day on Monday and Wednesday', '21.12 23.12, 480m Acme, שוטף', '21.12 23.12, 240m Orchid?, שוטף'],
    ['גלים 8 שעות ביום, אורנים 4 שעות ביום בימים ראשון ושלישי', '? Which week do you mean?'],
    ['גלים 9-17 כתיבת קוד, אורנים 13-17 פגישה עם דנה מה-14 עד היום', SINCE14 + ', 9-17 גלים, כתיבת קוד', SINCE14 + ', 13-17 אורנים?, פגישה עם דנה'],
    ['since Dec 14 Acme from 9 to 17\nOrchid Labs from 13 to 17', SINCE14 + ', 9-17 Acme, שוטף', SINCE14 + ', 13-17 Orchid?, שוטף'],
    ['Dec 14, 2026: Acme 9-17, Orchid Labs 13-17', '14.12, 9-17 Acme, שוטף', '14.12, 13-17 Orchid?, שוטף'],
    ['on the 14th of Dec Acme 9-17, Orchid Labs 13-17', '14.12, 9-17 Acme, שוטף', '14.12, 13-17 Orchid?, שוטף'],
    ['Acme Dec 14, 2026 9-17, Orchid Labs Dec 15, 2026 13-17', '14.12, 9-17 Acme, שוטף', '15.12, 13-17 Orchid?, שוטף'],
    ['מאז 14.12 גלים 9-17, אורנים 13-17', SINCE14 + ', 9-17 גלים, שוטף', SINCE14 + ', 13-17 אורנים?, שוטף'],
    ['החל מ-14.12: גלים 9-17, אורנים 13-17', SINCE14 + ', 9-17 גלים, שוטף', SINCE14 + ', 13-17 אורנים?, שוטף'],
    ['גלים 9-17, אורנים 13-17 מה-14 עד היום', SINCE14 + ', 9-17 גלים, שוטף', SINCE14 + ', 13-17 אורנים?, שוטף'],
    ['גלים 8 שעות ביום, אורנים 4 שעות ביום מה-14 עד אתמול', UNTIL26 + ', 480m גלים, שוטף', UNTIL26 + ', 240m אורנים?, שוטף'],
    ['since Dec 14 Acme 9-17\nOrchid Labs 13-17', SINCE14 + ', 9-17 Acme, שוטף', SINCE14 + ', 13-17 Orchid?, שוטף'],
    ['מתחילת החודש גלים 9-12, אורנים 13-17', MONTH + ', 9-12 גלים, שוטף', MONTH + ', 13-17 אורנים?, שוטף'],
    ['since Monday Acme 9-12, Orchid Labs 13-17', SINCE21 + ', 9-12 Acme, שוטף', SINCE21 + ', 13-17 Orchid?, שוטף'],
    ['Acme 9-12, Orchid Labs 13-17 since Monday', SINCE21 + ', 9-12 Acme, שוטף', SINCE21 + ', 13-17 Orchid?, שוטף'],
    ['גלים 9-12, אורנים 13-17 מיום שני', SINCE21 + ', 9-12 גלים, שוטף', SINCE21 + ', 13-17 אורנים?, שוטף'],
    ['גלים 9-12, אורנים 13-17 מה-14 ל-17', '14.12 15.12 16.12 17.12, 9-12 גלים, שוטף', '14.12 15.12 16.12 17.12, 13-17 אורנים?, שוטף'],
    ['מ-14/12 ועד אתמול גלים 8 שעות ביום, אורנים 4 שעות ביום תכנון ואפיון', UNTIL26 + ', 480m גלים, שוטף', UNTIL26 + ', 240m אורנים?, תכנון ואפיון'],
    ['גלים 4 שעות ביום ואורנים 4 שעות ביום מ-13/12 עד 17/12', W1 + ', 240m גלים, שוטף', W1 + ', 240m אורנים?, שוטף'],
    ['גלים 4 שעות ביום ואורנים 4 שעות ביום כל יום מאז 14/12', SINCE14 + ', 240m גלים, שוטף', SINCE14 + ', 240m אורנים?, שוטף']
  ])
})

test.describe('one customer with several reports in a sentence', () => {
  check(SUNDAY, [
    ['גלים 9-12 13.12, 13-17 14.12', '13.12, 9-12 גלים, שוטף', '14.12, 13-17 גלים, שוטף'],
    ['Acme 9-12 Dec 13, 13-17 Dec 14', '13.12, 9-12 Acme, שוטף', '14.12, 13-17 Acme, שוטף'],
    ['גלים 13.12 9-12, 14.12 9-17, 15.12 10-15', '13.12, 9-12 גלים, שוטף', '14.12, 9-17 גלים, שוטף', '15.12, 10-15 גלים, שוטף'],
    ['גלים 13.12, 14.12 9-12, 15.12 9-17', '13.12 14.12, 9-12 גלים, שוטף', '15.12, 9-17 גלים, שוטף'],
    ['Acme Dec 13 9-12, Dec 14 9-17', '13.12, 9-12 Acme, שוטף', '14.12, 9-17 Acme, שוטף'],
    ['13.12, 14.12: גלים 9-12, אורנים 13-17', '13.12 14.12, 9-12 גלים, שוטף', '13.12 14.12, 13-17 אורנים?, שוטף'],
    ['13.12: גלים 9-12, אורנים 13-17. 14.12: גלים 9-17', '13.12, 9-12 גלים, שוטף', '13.12, 13-17 אורנים?, שוטף', '14.12, 9-17 גלים, שוטף']
  ])
})

test.describe('days to leave out belong to the customer beside them', () => {
  check(SUNDAY, [
    ['גלים 9-17 מ-13.12 עד 17.12, אורנים 13-17 מ-20.12 עד 24.12 חוץ מה-22.12', W1 + ', 9-17 גלים, שוטף', '20.12 21.12 23.12 24.12, 13-17 אורנים?, שוטף'],
    ['Acme 9-17 Dec 13 to Dec 17 except Dec 15, Orchid Labs 13-17 Dec 20 to Dec 24', '13.12 14.12 16.12 17.12, 9-17 Acme, שוטף', W2 + ', 13-17 Orchid?, שוטף']
  ])
})

test.describe('every way to write a run of days', () => {
  check(SUNDAY, [
    ['גלים מה-13 ל-17 9-17', W1 + ', 9-17 גלים, שוטף'],
    ['גלים מה-13 ל-17, 9-17', W1 + ', 9-17 גלים, שוטף'],
    ['גלים 8 שעות ביום מה-13 ל-17', W1 + ', 480m גלים, שוטף'],
    ['גלים 9-17 כתיבת קוד מה-13 ל-17', W1 + ', 9-17 גלים, כתיבת קוד'],
    ['גלים 9-17 העברת הדמו מה-13 ל-17', '27.12, 9-17 גלים, העברת הדמו מה-13 ל-17'],
    ['מה-13 עד ה-17: גלים 9-17', W1 + ', 9-17 גלים, שוטף'],
    ['החל מה-13 ועד ה-17: גלים 9-17', W1 + ', 9-17 גלים, שוטף'],
    ['גלים מאז ה-13 9-17', SINCE13 + ', 9-17 גלים, שוטף'],
    ['גלים 9-17 ב-1/12 ומ-6/12 עד 8/12', '1.12 6.12 7.12 8.12, 9-17 גלים, שוטף'],
    ['גלים 9-17 מ-1.12 עד 3.12 ומ-6.12 עד 8.12', '1.12 2.12 3.12 6.12 7.12 8.12, 9-17 גלים, שוטף'],
    ['Acme 9-17 Dec 1 and from Dec 6 to Dec 8', '1.12 6.12 7.12 8.12, 9-17 Acme, שוטף'],
    ['Acme from 9 to 17 Dec 13 through Dec 17', W1 + ', 9-17 Acme, שוטף'],
    ['Acme from 9 to 17 Dec 13 - Dec 17', W1 + ', 9-17 Acme, שוטף'],
    ['Acme 9-17 every day from the 20th until the 24th', W2 + ', 9-17 Acme, שוטף'],
    ['גלים כל יום מה-13 עד ה-17 9-17', W1 + ', 9-17 גלים, שוטף'],
    ['גלים 8 שעות ביום מה-13 עד ה-17', W1 + ', 480m גלים, שוטף'],
    ['Acme 8 hours a day design from the 13th to the 17th', W1 + ', 480m Acme, design'],
    ['גלים 8 שעות ביום מתחילת החודש', MONTH + ', 480m גלים, שוטף'],
    ['גלים 8 שעות ביום משבוע שעבר', W2 + ', 480m גלים, שוטף'],
    ['Acme 8 hours per day since Dec 13', SINCE13 + ', 480m Acme, שוטף'],
    ['Acme 8 hours a day design since Dec 13', SINCE13 + ', 480m Acme, design'],
    ['מ-9 עד 17 בגלים מתחילת החודש', MONTH + ', 9-17 גלים, שוטף'],
    ['I worked from 9 to 17 for Acme since Dec 13', SINCE13 + ', 9-17 Acme, שוטף'],
    ['Acme Mon/Tue/Wed 9-17', '21.12 22.12 23.12, 9-17 Acme, שוטף'],
    ['גלים ימים א ג ה 9-17', '? Which week do you mean?'],
    ['Acme 9-17 Dec 20 and 22', '20.12 22.12, 9-17 Acme, שוטף'],
    ['Acme 9-17 design on the 20th and 22nd', '20.12 22.12, 9-17 Acme, design'],
    ['Acme from Dec 13 to Dec 17 9-17 hours a day', W1 + ', 9-17 Acme, שוטף'],
    ['Acme Dec 13-17 9-17 hours', W1 + ', 9-17 Acme, שוטף'],
    ['Acme from 13 to 17 Dec 8 hours a day', W1 + ', 480m Acme, שוטף'],
    ['גלים 9-17 כתיבת קוד מה-14 עד היום', SINCE14 + ', 9-17 גלים, כתיבת קוד'],
    ['גלים 9-12 המערכת לא עבדה מה-20 עד אתמול', W2 + ', 9-12 גלים, המערכת לא עבדה'],
    ['גלים אתמול 9-12 המערכת לא עבדה מה-20 עד אתמול', '26.12, 9-12 גלים, המערכת לא עבדה מה-20 עד אתמול'],
    ['Acme from Dec 13, 2026 to Dec 17, 2026 9-17', W1 + ', 9-17 Acme, שוטף']
  ])
})

test.describe('hours for each day leave nothing of the days in the comment', () => {
  check(SUNDAY, [
    ['גלים מה-13 עד ה-17, 8 שעות ביום, כתיבת קוד', W1 + ', 480m גלים, כתיבת קוד'],
    ['גלים מה-13 עד ה-17, 8 שעות ביום, כתיבת קוד\nאורנים מה-20 עד ה-24, 4 שעות ביום, פגישה עם דנה', W1 + ', 480m גלים, כתיבת קוד', W2 + ', 240m אורנים?, פגישה עם דנה'],
    ['החל מה-13 ועד ה-17 גלים 8 שעות ביום, החל מה-20 ועד ה-24 אורנים 4 שעות ביום', W1 + ', 480m גלים, שוטף', W2 + ', 240m אורנים?, שוטף'],
    ['גלים החל מה-13 ועד ה-17 8 שעות ביום כתיבת קוד, אורנים החל מה-20 ועד ה-24 4 שעות ביום פגישה עם דנה', W1 + ', 480m גלים, כתיבת קוד', W2 + ', 240m אורנים?, פגישה עם דנה'],
    ['8 שעות ביום גלים 27.12 עד 31.12', '27.12 28.12 29.12 30.12 31.12, 480m גלים, שוטף'],
    ['8 שעות ביום גלים תכנון ואפיון כל יום מאז 14/12', SINCE14 + ', 480m גלים, תכנון ואפיון'],
    ['8 שעות ביום גלים מתחילת החודש עד היום', MONTH + ', 480m גלים, שוטף'],
    ['Acme from 13th to 17th, 8 hours a day, planning and coding', W1 + ', 480m Acme, planning and coding'],
    ['מ-14/12 ועד אתמול 8 שעות ביום גלים ו4 שעות ביום אורנים', UNTIL26 + ', 480m גלים, שוטף', UNTIL26 + ', 240m אורנים?, שוטף'],
    ['מ-14/12/2026 עד 17/12/2026 גלים 9-17, אורנים 13-17', '14.12 15.12 16.12 17.12, 9-17 גלים, שוטף', '14.12 15.12 16.12 17.12, 13-17 אורנים?, שוטף'],
    ['since 14/12/2026 Acme 9-17, Orchid Labs 13-17', SINCE14 + ', 9-17 Acme, שוטף', SINCE14 + ', 13-17 Orchid?, שוטף'],
    ['Acme 13 Dec to 17 Dec 8 hours a day', W1 + ', 480m Acme, שוטף'],
    ['Acme 13 Dec to 17 Dec 8 hours a day planning and coding and Orchid Labs 20 Dec to 24 Dec 4 hours a day', W1 + ', 480m Acme, planning and coding', W2 + ', 240m Orchid?, שוטף'],
    ['Dec 27 through Dec 31: Acme 8 hours a day', '27.12 28.12 29.12 30.12 31.12, 480m Acme, שוטף'],
    ['מה-14 עד היום גלים 8 שעות ביום', SINCE14 + ', 480m גלים, שוטף'],
    ['8 שעות ביום גלים כל יום מה-14 עד אתמול כתיבת קוד', UNTIL26 + ', 480m גלים, כתיבת קוד'],
    ['20.12, 22.12 גלים 8 שעות ביום', '20.12 22.12, 480m גלים, שוטף'],
    ['גלים ימים שני ורביעי 8 שעות ביום', '21.12 23.12, 480m גלים, שוטף']
  ])
  check(SUNDAY, [
    ['Acme 8 hours a day Dec 20 and 22', '20.12 22.12, 480m Acme, שוטף'],
    ['Dec 20, Dec 22 Acme 8 hours a day', '20.12 22.12, 480m Acme, שוטף'],
    ['on Dec 20 and Dec 22: Acme 8 hours a day', '20.12 22.12, 480m Acme, שוטף'],
    ['Acme 8 hours a day design on Dec 20 and Dec 22', '20.12 22.12, 480m Acme, design'],
    ['Acme 8 hours a day on Monday and Wednesday', '21.12 23.12, 480m Acme, שוטף'],
    ['Acme 8 hours each day Dec 20 and 22', '20.12 22.12, 480m Acme, שוטף'],
    ['גלים 8 שעות ביום ב-20.12 וב-22.12', '20.12 22.12, 480m גלים, שוטף'],
    ['גלים 8 שעות ביום ב-20 לחודש', '20.12, 480m גלים, שוטף'],
    ['גלים 8 שעות ביום ב-20.12', '20.12, 480m גלים, שוטף'],
    ['Acme 8 hours a day yesterday', '26.12, 480m Acme, שוטף'],
    ['Acme 8 hours a day on Monday', '21.12, 480m Acme, שוטף'],
    ['Acme 8 hours a day on Dec 20', '20.12, 480m Acme, שוטף'],
    ['Acme 8 hours a day tomorrow', '28.12, 480m Acme, שוטף'],
    ['גלים 8 שעות ביום השבוע', '27.12 28.12 29.12 30.12 31.12, 480m גלים, שוטף'],
    ['גלים 8 שעות ביום תכנון ואפיון השבוע', '27.12 28.12 29.12 30.12 31.12, 480m גלים, תכנון ואפיון'],
    ['Acme 8 hours a day planning and coding this week', '27.12 28.12 29.12 30.12 31.12, 480m Acme, planning and coding'],
    ['גלים 8 שעות ביום סיכום השבוע', '27.12 28.12 29.12 30.12 31.12, 480m גלים, סיכום השבוע'],
    ['Acme 8 hours a day last week', W2 + ', 480m Acme, שוטף'],
    ['גלים 8 שעות ביום, אורנים 4 שעות ביום תכנון ואפיון השבוע', '27.12 28.12 29.12 30.12 31.12, 480m גלים, שוטף', '27.12 28.12 29.12 30.12 31.12, 240m אורנים?, תכנון ואפיון'],
    ['Acme 8 hours a day, Orchid Labs 4 hours a day planning and coding this week', '27.12 28.12 29.12 30.12 31.12, 480m Acme, שוטף', '27.12 28.12 29.12 30.12 31.12, 240m Orchid?, planning and coding'],
    ['Acme 8 hours a day from Dec 13 to Dec 17 plan of this week', W1 + ', 480m Acme, plan of this week'],
    ['גלים 8 שעות ביום מ-13.12 עד 17.12 תכנון השבוע', W1 + ', 480m גלים, תכנון השבוע'],
    ['Acme 8 hours a day Dec 13-17 prep for next week', W1 + ', 480m Acme, prep for next week'],
    ['Acme 8 hours a day', 'error: Say which days to repeat, for example "from 01/12/2026 to 15/12/2026" or "every day this week".'],
    ['גלים 8 שעות ביום', 'error: Say which days to repeat, for example "from 01/12/2026 to 15/12/2026" or "every day this week".'],
    ['גלים 4 שעות ביום, אורנים 4 שעות ביום', 'error: Entry 1: Say which days to repeat, for example "from 01/12/2026 to 15/12/2026" or "every day this week".'],
    ['Acme 8 hours a day in December', 'error: Say which days to repeat, for example "from 01/12/2026 to 15/12/2026" or "every day this week".']
  ])
  check('2026-12-01', [
    ['Acme 9-17 every day from the beginning of the month to today', '1.12, 9-17 Acme, שוטף'],
    ['גלים 9-12 כל יום, אורנים 13-17 כל יום מתחילת החודש', '1.12, 9-12 גלים, שוטף', '1.12, 13-17 אורנים?, שוטף']
  ])
})

test.describe('hours in front of a month can also be days', () => {
  check(SUNDAY, [
    ['Acme 9-17 Dec 13-17', 'error: "9-17 Dec 13-17" can mean two things. Write the days as "from Dec 13 to Dec 17" or "from Dec 9 to Dec 17".'],
    ['Acme from 9 to 17 Dec 13-17', 'error: "9 to 17 Dec 13-17" can mean two things. Write the days as "from Dec 13 to Dec 17" or "from Dec 9 to Dec 17".'],
    ['Acme 9-17 Dec 1-3', 'error: "9-17 Dec 1-3" can mean two things. Write the days as "from Dec 1 to Dec 3" or "from Dec 9 to Dec 17".'],
    ['Acme 9-12 December report', 'error: "9-12 December" can mean two things. Write the days as "from December 9 to December 12", or the hours as "9:00-12:00".'],
    ['Acme 9-12 May report', 'error: "9-12 May" can mean two things. Write the days as "from May 9 to May 12", or the hours as "9:00-12:00".'],
    ['Acme 9-17 13-17 Dec planning and coding', W1 + ', 9-17 Acme, planning and coding'],
    ['Acme 9-17 13-17 Dec planning and coding, Orchid Labs 13-17 20-24 Dec', W1 + ', 9-17 Acme, planning and coding', W2 + ', 13-17 Orchid?, שוטף'],
    ['Acme 1-5 Dec 9-17', '1.12 2.12 3.12, 9-17 Acme, שוטף'],
    ['Acme 13-17 Dec 9-17', W1 + ', 9-17 Acme, שוטף'],
    ['Acme 9-12 December design', '9.12 10.12, 9-18 Acme, design']
  ])
})

test.describe('a start behind words of the work is asked about, and both answers are understood', () => {
  check(SUNDAY, [
    ['Acme 9-17 design since Dec 14', '? Does "since Dec 14" mean every workday from Mon 14 Dec, or is it part of the comment?'],
    ['Acme design since the start of the month 9-17', '? Does "since the start of the month" mean every workday from Tue 1 Dec, or is it part of the comment?'],
    ['גלים 9-17 כתיבת קוד מתחילת החודש', '? Does "\u2067מתחילת החודש\u2069" mean every workday from Tue 1 Dec, or is it part of the comment?'],
    ['גלים כתיבת קוד מאז 14.12 9-17', '? Does "\u2067מאז 14.12\u2069" mean every workday from Mon 14 Dec, or is it part of the comment?'],
    ['גלים 9-17 כתיבת קוד מה-14', '? Does "\u2067מה-14\u2069" mean every workday from Mon 14 Dec, or is it part of the comment?'],
    ['Acme 9-17 waiting since Monday', '? Does "since Monday" mean every workday from Mon 21 Dec, or is it part of the comment?'],
    ['Acme 9-12 design, Orchid Labs 13-17 meeting with Dana since Dec 14', '? Does "since Dec 14" mean every workday from Mon 14 Dec, or is it part of the comment?'],
    ['Acme 9-17 design since Dec 14 every workday', SINCE14 + ', 9-17 Acme, design'],
    ['גלים 9-17 כתיבת קוד מה-14 every workday', SINCE14 + ', 9-17 גלים, כתיבת קוד'],
    ['גלים 9-12 כתיבת קוד מאז 14.12, אורנים 13-17 פגישה עם דנה every workday', SINCE14 + ', 9-12 גלים, כתיבת קוד', SINCE14 + ', 13-17 אורנים?, פגישה עם דנה'],
    ['Acme 9-17 design since Dec 14 27/12/2026', '27.12, 9-17 Acme, design since Dec 14'],
    ['Acme 9-17 meeting notes from the 20th', '27.12, 9-17 Acme, meeting notes from the 20th'],
    ['Acme 9-17 data since Dec 14', '27.12, 9-17 Acme, data since Dec 14'],
    ['גלים 9-17 המשך מאז 14.12', '27.12, 9-17 גלים, המשך מאז 14.12'],
    ['גלים 9-17 נתונים מתחילת החודש', '27.12, 9-17 גלים, נתונים מתחילת החודש'],
    ['גלים 9-17 כתיבת קוד מאתמול', '27.12, 9-17 גלים, כתיבת קוד מאתמול'],
    ['Acme 9-17 fixes since the last release', '27.12, 9-17 Acme, fixes since the last release'],
    ['Acme 26.12 9-17 design since Dec 14', '26.12, 9-17 Acme, design since Dec 14'],
    ['Acme 9-17 design since Dec 26', '27.12, 9-17 Acme, design since Dec 26'],
    ['Acme 9-17 design since Dec 28', '27.12, 9-17 Acme, design since Dec 28']
  ])
  check(SUNDAY, [
    ['מאז 14.12 גלים 9-17', SINCE14 + ', 9-17 גלים, שוטף'],
    ['גלים מאז 14.12 9-17', SINCE14 + ', 9-17 גלים, שוטף'],
    ['גלים 9-17 מאז ה-14', SINCE14 + ', 9-17 גלים, שוטף'],
    ['מאז 14.12 גלים 9-17 כתיבת קוד', SINCE14 + ', 9-17 גלים, כתיבת קוד'],
    ['מאז 14.12 גלים 9-17 חוץ מ-16.12', '14.12 15.12 17.12 20.12 21.12 22.12 23.12 24.12 27.12, 9-17 גלים, שוטף'],
    ['מאז 14.12 חופש', SINCE14 + ', 9-18 Vacation, חופש'],
    ['גלים 9-17 כתיבת קוד מאז 14.12', '? Does "\u2067מאז 14.12\u2069" mean every workday from Mon 14 Dec, or is it part of the comment?']
  ])
})

test.describe('a run behind words of the work can be what the work is about', () => {
  check(SUNDAY, [
    ['גלים 9-17 כתיבת קוד מ-13.12 ל-17.12', '? Does "\u2067מ-13.12 ל-17.12\u2069" mean every workday from Sun 13 Dec to Thu 17 Dec, or is it part of the comment?'],
    ['גלים 9-17 כתיבת קוד מ-13.12 ל-17.12 from 13/12/2026 to 17/12/2026', W1 + ', 9-17 גלים, כתיבת קוד מ-13.12 ל-17.12'],
    ['Acme 9-12 upgrade from 3.11 to 3.12', '? Does "from 3.11 to 3.12" mean every workday from Tue 3 Nov to Thu 3 Dec, or is it part of the comment?'],
    ['Acme 9-12 upgrade from 3.11 to 3.12 27/12/2026', '27.12, 9-12 Acme, upgrade from 3.11 to 3.12'],
    ['גלים 9-12 שדרוג מ-3.11 עד 3.12', '? Does "\u2067מ-3.11 עד 3.12\u2069" mean every workday from Tue 3 Nov to Thu 3 Dec, or is it part of the comment?'],
    ['Acme 9-12 upgrade Python 3.11 to 3.12', '27.12, 9-12 Acme, upgrade Python 3.11 to 3.12'],
    ['Acme 13.12 9-12 upgrade from 3.11 to 3.12', '13.12, 9-12 Acme, upgrade from 3.11 to 3.12'],
    ['Acme 9-12 design from 3.12 to 7.12', '3.12 6.12 7.12, 9-12 Acme, design'],
    ['Acme from 3.12 to 7.12 9-12 move servers', '3.12 6.12 7.12, 9-12 Acme, move servers'],
    ['גלים 9-12 העברת הדמו מ-13.12 ל-17.12', '? Does "\u2067מ-13.12 ל-17.12\u2069" mean every workday from Sun 13 Dec to Thu 17 Dec, or is it part of the comment?']
  ])
  check(SUNDAY, [
    ['Acme 9-12 move the demo from Dec 3 to Dec 10', '? Does "from Dec 3 to Dec 10" mean every workday from Thu 3 Dec to Thu 10 Dec, or is it part of the comment?'],
    ['Acme 9-12 move the demo from Dec 3 to Dec 10 from 03/12/2026 to 10/12/2026', '3.12 6.12 7.12 8.12 9.12 10.12, 9-12 Acme, move the demo from Dec 3 to Dec 10'],
    ['Acme 9-12 move the demo from Dec 3 to Dec 10 27/12/2026', '27.12, 9-12 Acme, move the demo from Dec 3 to Dec 10'],
    ['גלים 9-12 העברת הדמו מ-13/12 ל-20/12', '? Does "\u2067מ-13/12 ל-20/12\u2069" mean every workday from Sun 13 Dec to Sun 20 Dec, or is it part of the comment?'],
    ['גלים 9-12 הזזת הפגישה מ-20/12 ל-3/1', '27.12, 9-12 גלים, הזזת הפגישה מ-20/12 ל-3/1'],
    ['גלים 9-12, אורנים 13-17 העברת הדמו מ-3.12 ל-10.12', '? Does "\u2067מ-3.12 ל-10.12\u2069" mean every workday from Thu 3 Dec to Thu 10 Dec, or is it part of the comment?'],
    ['גלים 9-12, אורנים 13-17 העברת הדמו מ-3.12 ל-10.12 from 03/12/2026 to 10/12/2026', '3.12 6.12 7.12 8.12 9.12 10.12, 9-12 גלים, שוטף', '3.12 6.12 7.12 8.12 9.12 10.12, 13-17 אורנים?, העברת הדמו מ-3.12 ל-10.12'],
    ['Acme from Dec 13 to Dec 17 9-12 move the demo', W1 + ', 9-12 Acme, move the demo'],
    ['Acme 8 hours a day moving servers from Dec 13 to Dec 17', W1 + ', 480m Acme, moving servers'],
    ['גלים 9-17 העברת שרתים מה-14 עד היום', SINCE14 + ', 9-17 גלים, העברת שרתים'],
    ['Acme 9-17 moving servers since Dec 14', '? Does "since Dec 14" mean every workday from Mon 14 Dec, or is it part of the comment?'],
    ['גלים 9-12 העברת הדמו מ-20.12 לסוף החודש', '27.12, 9-12 גלים, העברת הדמו מ-20.12 לסוף החודש'],
    ['Acme 9-12 move the demo from Dec 3 to Dec 10, Orchid Labs 13-17 move the review from Dec 13 to Dec 17', 'error: "from Dec 3 to Dec 10" was not read as a day. Write all the days together, for example "20.12, 22.12", or write it after "note:" if it belongs to the comment.'],
    ['Acme 9-17 design until Jan 5, 2027', '27.12, 9-17 Acme, design until Jan 5, 2027'],
    ['גלים 9-17 הכנה למסירה עד 31 בדצמבר 2026', '27.12, 9-17 גלים, הכנה למסירה עד 31 בדצמבר 2026']
  ])
})

test.describe('one day behind words of the work is asked about', () => {
  check(SUNDAY, [
    ['Acme 9-17 design on the 14th', '? Is "on the 14th" the day of the report, or part of the comment?'],
    ['9-17 Acme on the 14th design', '? Is "the 14th" the day of the report, or part of the comment?'],
    ['גלים 9-17 כתיבת קוד ב-14', '? Is "\u2067ב-14\u2069" the day of the report, or part of the comment?'],
    ['גלים 9-12 הכנה לישיבה ב-13', '? Is "\u2067ב-13\u2069" the day of the report, or part of the comment?'],
    ['גלים 9-12, אורנים 13-17 תכנון ב-14', '? Is "\u2067ב-14\u2069" the day of the report, or part of the comment?'],
    ['גלים 9-12, אורנים 13-17 תכנון ב-14 14/12/2026', '14.12, 9-12 גלים, שוטף', '14.12, 13-17 אורנים?, תכנון ב-14'],
    ['גלים 9-12 תכנון ב-14 27/12/2026', '27.12, 9-12 גלים, תכנון ב-14'],
    ['גלים 9-17 כתיבת קוד ב-20 וב-22', '? Are "\u2067ב-20 וב-22\u2069" the days of the report, or part of the comment?'],
    ['גלים 9-17 כתיבת קוד ב-20 וב-22 20/12/2026, 22/12/2026', '20.12 22.12, 9-17 גלים, כתיבת קוד ב-20 וב-22'],
    ['גלים 9-12, אורנים 13-17 כתיבת קוד ב-20 וב-22', 'error: "\u2067ב-20 וב-22\u2069" was not read as a day. Write all the days together, for example "20.12, 22.12", or write it after "\u2067הערה:\u2069" if it belongs to the comment.'],
    ['גלים 9-17 כתיבת קוד ב-20 וב-30', 'error: "\u2067ב-20 וב-30\u2069" was not read as a day. Write all the days together, for example "20.12, 22.12", or write it after "\u2067הערה:\u2069" if it belongs to the comment.'],
    ['גלים 9-12 הכנה לישיבה ב-30', '27.12, 9-12 גלים, הכנה לישיבה ב-30'],
    ['Acme 9-12 on the 3rd floor', '27.12, 9-12 Acme, the 3rd floor'],
    ['Acme 9-12 the 2nd release', '27.12, 9-12 Acme, the 2nd release'],
    ['גלים 9-12 הגרסה ה-3', '27.12, 9-12 גלים, הגרסה ה-3'],
    ['גלים 9-12 הספרינט ה-14', '27.12, 9-12 גלים, הספרינט ה-14'],
    ['גלים 9-12 תיקון ב-5 סביבות', '27.12, 9-12 גלים, תיקון ב-5 סביבות'],
    ['נרקיס 9-11 הכנה לפגישה ב-3 אחר הצהריים', '27.12, 9-11 ?, נרקיס הכנה לפגישה ב-3 אחר הצהריים'],
    ['Acme 14.12 9-12 design on the 3rd', '14.12, 9-12 Acme, design on the 3rd']
  ])
  check(SUNDAY, [
    ['Acme 9-17 design since Dec 14', '? Does "since Dec 14" mean every workday from Mon 14 Dec, or is it part of the comment?'],
    ['Acme 9-17 design since Dec 14 20/12/2026', '20.12, 9-17 Acme, design since Dec 14'],
    ['Acme 9-17 design on the 14th', '? Is "on the 14th" the day of the report, or part of the comment?']
  ], '2026-12-20')
})

test.describe('a day that was not understood is never dropped without a word', () => {
  check(SUNDAY, [
    ['מה-13 עד 17, 20.12 גלים 9-17', 'error: "20.12" was not read as a day. Write all the days together, for example "20.12, 22.12", or write it after "\u2067הערה:\u2069" if it belongs to the comment.'],
    ['גלים 9-17 13.12, חצי יום חופש 14.12', 'error: Write "\u2067חצי יום חופש 14.12\u2069" on a line of its own, or after "\u2067הערה:\u2069" if it belongs to the comment.'],
    ['גלים 9-17 13.12 הערה: חופש 14.12', '13.12, 9-17 גלים, חופש 14.12'],
    ['גלים 9-17 13.12 תכנון חופש 14.12', '13.12, 9-17 גלים, תכנון חופש 14.12'],
    ['חופש ביום חמישי, גלים 9-17 בשאר השבוע', 'error: "\u2067בשאר השבוע\u2069" was not read as a day. Write all the days together, for example "20.12, 22.12", or write it after "\u2067הערה:\u2069" if it belongs to the comment.'],
    ['vacation on Thursday, Acme 9-17 the rest of the week', 'error: "the rest of the week" was not read as a day. Write all the days together, for example "20.12, 22.12", or write it after "note:" if it belongs to the comment.'],
    ['גלים 9-17 בשאר הימים', 'error: "\u2067בשאר הימים\u2069" was not read as a day. Write all the days together, for example "20.12, 22.12", or write it after "\u2067הערה:\u2069" if it belongs to the comment.'],
    ['Acme 9-17 the rest of the week', 'error: "the rest of the week" was not read as a day. Write all the days together, for example "20.12, 22.12", or write it after "note:" if it belongs to the comment.'],
    ['גלים 9-17 הערה: שאר השבוע', '27.12, 9-17 גלים, שאר השבוע'],
    ['Acme 9-17 planning the rest of the week', '27.12, 9-17 Acme, planning the rest of the week']
  ])
  check('2027-01-03', [
    ['גלים 9-17 עד ה-31', 'error: "\u2067עד ה-31\u2069" was not read as a day. Write all the days together, for example "20.12, 22.12", or write it after "\u2067הערה:\u2069" if it belongs to the comment.'],
    ['Acme 9-17 planning until the 31st', '3.1, 9-17 Acme, planning until the 31st']
  ])
})

test.describe('one report: the day in the middle, a weekday, weeks ago and lengths', () => {
  check(SUNDAY, [
    ['גלים 9-12 13.12 הערה: תכנון', '13.12, 9-12 גלים, תכנון'],
    ['Acme 9-12 Dec 13.', '13.12, 9-12 Acme, שוטף'],
    ['גלים 3 שעות ב-13 וב-14', '? Is 3 שעות the total across those 2 days, or 3 שעות each day?'],
    ['גלים 9-12 ב-5 סביבות', '! date unread'],
    ['גלים 9-12 ב-2 פגישות', '! date unread'],
    ['גלים תכנון 9-12 ב-13', '13.12, 9-12 גלים, תכנון'],
    ['גלים תכנון ב-13 9-12', '13.12, 9-12 גלים, תכנון'],
    ['Acme planning 9-12 on the 13th', '13.12, 9-12 Acme, planning'],
    ['Acme 9-12 on the 13th planning', '13.12, 9-12 Acme, planning'],
    ['גלים 9-12 13/12 תכנון', '13.12, 9-12 גלים, תכנון'],
    ['ה-13 גלים 3 שעות', '13.12, 180m גלים, שוטף'],
    ['the 13th Acme 3 hours', '13.12, 180m Acme, שוטף'],
    ['מה-13 עד ה-16: גלים 9-12', '13.12 14.12 15.12 16.12, 9-12 גלים, שוטף'],
    ['גלים 9-12 ראשון תכנון', '27.12, 9-12 גלים, תכנון'],
    ['גלים תכנון 9-12 ראשון', '27.12, 9-12 גלים, תכנון'],
    ['on the 14th Acme 8 hours', '14.12, 480m Acme, שוטף'],
    ['Acme 9-17 on the 14th design', '14.12, 9-17 Acme, design'],
    ['Acme a week ago 9-17', '20.12, 9-17 Acme, שוטף'],
    ['Acme two weeks ago 9-17', '13.12, 9-17 Acme, שוטף'],
    ['גלים לפני שבוע 9-17', '20.12, 9-17 גלים, שוטף'],
    ['גלים לפני שבועיים 9-17', '13.12, 9-17 גלים, שוטף'],
    ['גלים 9-17 המשך הפגישה של לפני שבוע', '27.12, 9-17 גלים, המשך הפגישה של לפני שבוע'],
    ['Acme 9-17 Mon design', '! Check the calendar date. Write the day first, or after "note:" if it belongs to the comment.'],
    ['Acme design 9-17 Tue', '22.12, 9-17 Acme, design'],
    ['Acme design Tuesday 9-17', '22.12, 9-17 Acme, design'],
    ['Acme fix for Tuesday 9-12', '! Check the calendar date. Write the day first, or after "note:" if it belongs to the comment.'],
    ['Acme 9-12, but Tuesday 9-14', '! Check the calendar date. Write the day first, or after "note:" if it belongs to the comment.'],
    ['Acme 8 hours design Mon', '! Check the calendar date. Write the day first, or after "note:" if it belongs to the comment.'],
    ['ב-13 גלים 3 שעות', '27.12, 13-16 גלים, שוטף'],
    ['גלים 9-12 שני דוחות', '27.12, 9-12 גלים, שני דוחות'],
    ["גלים 3-4 ש'", `error: "\u20673-4 ש'\u2069" is not one length. Write one, for example "\u20674 שעות\u2069", or the times, for example "9-13". If it belongs to the comment, write it after "\u2067הערה:\u2069".`],
    ['גלים שלוש ארבע שעות', 'error: "\u2067שלוש ארבע שעות\u2069" is not one length. Write one, for example "\u20674 שעות\u2069", or the times, for example "9-13". If it belongs to the comment, write it after "\u2067הערה:\u2069".'],
    ['גלים 9-17 מ-13.12 עד 17.12 תכנון 5 ימי עבודה', W1 + ', 9-17 גלים, תכנון 5 ימי עבודה'],
    ['גלים 9-17 מ-13.12 עד 17.12 חישוב ימי עבודה', W1 + ', 9-17 גלים, חישוב ימי עבודה'],
    ['Acme 9-17 Dec 13 to Dec 17 estimate 10 working days', W1 + ', 9-17 Acme, estimate 10 working days'],
    ['גלים מתחילת השבוע 9-17', '27.12, 9-17 גלים, שוטף'],
    ['Acme 9-17 since the start of the week', '27.12, 9-17 Acme, שוטף']
  ])
  check('2026-12-01', [
    ['Acme 9-17 since the start of the month', '1.12, 9-17 Acme, שוטף'],
    ['גלים 9-17 מתחילת החודש', '1.12, 9-17 גלים, שוטף'],
    ['גלים 9-17 מה-13 לחודש עד סוף החודש', '15.11 16.11 17.11 18.11 19.11 22.11 23.11 24.11 25.11 26.11 29.11 30.11, 9-17 גלים, שוטף'],
    ['גלים מה-13 לחודש 9-17', '! date unread']
  ])
  check('2026-12-31', [
    ['גלים 9-17 כתיבת קוד מתחילת החודש', '? Does "\u2067מתחילת החודש\u2069" mean every workday from Tue 1 Dec, or is it part of the comment?']
  ])
  check('2027-01-03', [
    ['גלים 9-17 מ-29.12 עד 31.12, אורנים 13-17 מ-1.1 עד 3.1', '29.12 30.12 31.12, 9-17 גלים, שוטף', '3.1, 13-17 אורנים?, שוטף'],
    ['גלים 9-17 כתיבת קוד מאז 29.12', '? Does "\u2067מאז 29.12\u2069" mean every workday from Tue 29 Dec, or is it part of the comment?'],
    ['Acme 9-17 design since Dec 29', '? Does "since Dec 29" mean every workday from Tue 29 Dec, or is it part of the comment?'],
    ['Acme 9-17 design on the 30th', '30.12, 9-17 Acme, design']
  ])
  check(SUNDAY, [
    ['Acme Dec 14, 2026 9-17', '14.12, 9-17 Acme, שוטף'],
    ['14 בדצמבר 2026 גלים 9-17', '14.12, 9-17 גלים, שוטף'],
    ['Acme on the 14th of December 2026 9-17', '14.12, 9-17 Acme, שוטף'],
    ['Acme 9-17 budget Dec 2026', '27.12, 9-17 Acme, budget Dec 2026'],
    ['נרקיס 13,17 לחודש 9-11', '13.12 17.12, 9-11 ?, נרקיס'],
    ['נרקיס ה-20 ה-21 וה-23 9-12', '20.12 21.12 23.12, 9-12 ?, נרקיס'],
    ['נרקיס ב-23 9-12 אפיון', '23.12, 9-12 ?, נרקיס אפיון'],
    ['20/12/2026 גלים 9-11 21/12/2026 Acme 13-15', '20.12, 9-11 גלים, שוטף', '21.12, 13-15 Acme, שוטף'],
    ['23 9-12 Acme upgrade 3.11 to 3.12', '27.12, 9-12 Acme, 23 Acme upgrade 3.11 to 3.12'],
    ['גלים 8 שעות ביום מ-13.12', SINCE13 + ', 480m גלים, שוטף'],
    ['גלים 9-17 כתיבת קוד, אורנים 13-17 פגישה עם דנה 14.12', 'error: The date in "\u2067פגישה עם דנה 14.12\u2069" was not understood. Write each day beside its hours, for example "20.12 9-12", or after "\u2067הערה:\u2069" if it belongs to the comment.'],
    ['גלים 9-17 כתיבת קוד מ-13.12 ל-17.12, אורנים 13-17', 'error: The date in "\u2067כתיבת קוד מ-13.12 ל-17.12\u2069" was not understood. Write each day beside its hours, for example "20.12 9-12", or after "\u2067הערה:\u2069" if it belongs to the comment.'],
    ['1. 20.12 גלים 9-17\n1. 21.12 אורנים 9-17', 'error: The date in "\u20671. 20.12 גלים\u2069" was not understood. Write each day beside its hours, for example "20.12 9-12", or after "\u2067הערה:\u2069" if it belongs to the comment.'],
    ['1. 20.12 גלים 9-17\n2. 21.12 אורנים 9-17', '20.12, 9-17 גלים, שוטף', '21.12, 9-17 אורנים?, שוטף'],
    ['Acme 13-17 Dec 8 hours', '? Is 8 hours the total across those 5 days, or 8 hours each day?'],
    ['Acme 9-12 Nov invoices', 'error: "9-12 Nov" can mean two things. Write the days as "from Nov 9 to Nov 12", or the hours as "9:00-12:00".'],
    ['גלים ימים א ג ה השבוע 9-17', '27.12 29.12 31.12, 9-17 גלים, שוטף'],
    ["גלים 20.12 3-4 ש'", `error: "\u20673-4 ש'\u2069" is not one length. Write one, for example "\u20674 שעות\u2069", or the times, for example "9-13". If it belongs to the comment, write it after "\u2067הערה:\u2069".`],
    ['Acme 9-17 hours a day from Dec 13 to Dec 17', W1 + ', 9-17 Acme, שוטף'],
    ['Acme 9-17 hours, Dec 13-17', W1 + ', 9-17 Acme, שוטף'],
    ['גלים 10-12 שעות נוספות', '27.12, 10-12 גלים, שעות נוספות'],
    ['גלים 8-10 שעות נוספות בערב', '27.12, 8-10 גלים, שעות נוספות בערב'],
    ['גלים 9-17 מ-13.12 עד 17.12 ניתוח ימי חול', W1 + ', 9-17 גלים, ניתוח ימי חול'],
    ['גלים 9-17 מ-13.12 עד 17.12 כל יום חול', W1 + ', 9-17 גלים, שוטף'],
    ['Acme 9-17 Dec 13 to Dec 17 on workdays', W1 + ', 9-17 Acme, שוטף']
  ])
})

test.describe('the hour of a meeting inside the hours of the report is no day of the month', () => {
  check(SUNDAY, [
    ['גלים 9-12 פגישה ב-10 עם דנה', '27.12, 9-12 גלים, פגישה ב-10 עם דנה'],
    ['גלים 9-17 ישיבת צוות ב-9 והדרכה', '27.12, 9-17 גלים, ישיבת צוות ב-9 והדרכה'],
    ['גלים 9-12 שיחה עם הלקוח ב-11 ופיתוח', '27.12, 9-12 גלים, שיחה עם הלקוח ב-11 ופיתוח'],
    ['גלים 9-12, אורנים 13-17 פגישה ב-15 עם דנה', '27.12, 9-12 גלים, שוטף', '27.12, 13-17 אורנים?, פגישה ב-15 עם דנה'],
    // At the end of the text it can be the day of the report as well, and behind its hours it can only be a day.
    ['גלים 9-17 פגישה עם דנה ב-14', '? Is "\u2067ב-14\u2069" the day of the report, or part of the comment?'],
    ['גלים 9-12 פגישה ב-12 עם דנה', '? Is "\u2067ב-12\u2069" the day of the report, or part of the comment?'],
    ['גלים 9-12 פגישה ב-20 עם דנה', '? Is "\u2067ב-20\u2069" the day of the report, or part of the comment?'],
    ['גלים 9-17 אפיון ב-10', '? Is "\u2067ב-10\u2069" the day of the report, or part of the comment?']
  ])
})

test.describe('a weekday beside a run belongs to the week of that run', () => {
  const rest = '20.12 21.12 23.12 24.12', thisWeek = '27.12 28.12 29.12 30.12 31.12'
  check(SUNDAY, [
    // The day that the run leaves out is the day of the other customer, and not the same weekday of next week.
    ['שבוע שעבר גלים 9-17 חוץ מיום שלישי, אורנים 9-17 ביום שלישי', rest + ', 9-17 גלים, שוטף', '22.12, 9-17 אורנים?, שוטף'],
    ['last week Acme 9-17 except Tuesday, Orchid Labs 9-17 on Tuesday', rest + ', 9-17 Acme, שוטף', '22.12, 9-17 Orchid?, שוטף'],
    ['גלים מ-20.12 עד 24.12 9-12 חוץ מ-22.12, אורנים 13-17 ביום שני', rest + ', 9-12 גלים, שוטף', '21.12, 13-17 אורנים?, שוטף'],
    ['גלים 20-24.12 9-17 חוץ מיום שלישי, חופש ביום שלישי', rest + ', 9-17 גלים, שוטף', '22.12, 9-18 Vacation, חופש'],
    // A week that is named once is the week of the weekday, too.
    ['גלים 9-12 השבוע, אורנים 13-17 ביום שלישי', thisWeek + ', 9-12 גלים, שוטף', '29.12, 13-17 אורנים?, שוטף'],
    ['Acme 9-12 this week, Orchid Labs 13-17 on Tuesday', thisWeek + ', 9-12 Acme, שוטף', '29.12, 13-17 Orchid?, שוטף'],
    ['כל השבוע גלים 9-12, ביום שלישי אורנים 13-17', thisWeek + ', 9-12 גלים, שוטף', '29.12, 13-17 אורנים?, שוטף'],
    ['שבוע שעבר גלים 9-12, ביום שלישי אורנים 13-17', W2 + ', 9-12 גלים, שוטף', '22.12, 13-17 אורנים?, שוטף'],
    ['Acme 9-12 last week, Orchid Labs 13-17 on Tuesday', W2 + ', 9-12 Acme, שוטף', '22.12, 13-17 Orchid?, שוטף'],
    // The week behind the weekdays is theirs, also behind the hours.
    ['גלים 9-12 ראשון עד חמישי שבוע שעבר', W2 + ', 9-12 גלים, שוטף'],
    ['גלים 9-12 מראשון עד חמישי בשבוע שעבר', W2 + ', 9-12 גלים, שוטף'],
    ['גלים 9-12 ראשון ושלישי שבוע שעבר', '20.12 22.12, 9-12 גלים, שוטף'],
    ['Acme 9-12 Sunday to Thursday last week', W2 + ', 9-12 Acme, שוטף'],
    ['גלים 9-12 שלישי סיכום שבוע שעבר', '22.12, 9-12 גלים, סיכום שבוע שעבר'],
    ['גלים 9-12 ראשון עד חמישי', '? Which week do you mean?'],
    // Nothing of "all week except Tuesday" is left over as a comment.
    ['כל השבוע גלים 9-12 חוץ מיום שלישי, אורנים 13-17 ב-31.12', '27.12 28.12 30.12 31.12, 9-12 גלים, שוטף', '31.12, 13-17 אורנים?, שוטף'],
    ['גלים 9-12 כל השבוע חוץ מיום שלישי, אורנים 13-17 ביום רביעי', '27.12 28.12 30.12 31.12, 9-12 גלים, שוטף', '30.12, 13-17 אורנים?, שוטף']
  ])
  check(THURSDAY, [['Acme 9-12 last week, Orchid Labs 13-17 on Tuesday', W1 + ', 9-12 Acme, שוטף', '15.12, 13-17 Orchid?, שוטף'],
    ['שבוע שעבר גלים 9-17 חוץ מיום שלישי, אורנים 9-17 ביום שלישי', '13.12 14.12 16.12 17.12, 9-17 גלים, שוטף', '15.12, 9-17 אורנים?, שוטף']])
  check(TUESDAY, [['Acme 9-12 last week, Orchid Labs 13-17 on Tuesday', W2 + ', 9-12 Acme, שוטף', '22.12, 13-17 Orchid?, שוטף']])
})

test.describe('a whole day of vacation or sickness takes the place of the work on that day', () => {
  const rest = '20.12 21.12 23.12 24.12'
  check(SUNDAY, [
    ['שבוע שעבר גלים 9-17, ביום שלישי חופש', rest + ', 9-17 גלים, שוטף', '22.12, 9-18 Vacation, חופש'],
    ['last week Acme 9-17, Tuesday vacation', rest + ', 9-17 Acme, שוטף', '22.12, 9-18 Vacation, חופש'],
    ['20.12-24.12 גלים 9-17, ב-22.12 חופש', rest + ', 9-17 גלים, שוטף', '22.12, 9-18 Vacation, חופש'],
    ['חופש ב-22.12, גלים 9-17 מ-20.12 עד 24.12', rest + ', 9-17 גלים, שוטף', '22.12, 9-18 Vacation, חופש'],
    // Two customers on one day stay two: only an absence rules work out.
    ['20.12-24.12 גלים 9-12, ב-22.12 אורנים 13-17', W2 + ', 9-12 גלים, שוטף', '22.12, 13-17 אורנים?, שוטף'],
    // Some hours of vacation leave room for work.
    ['20.12-24.12 גלים 9-12, ב-22.12 חופש 13-17', W2 + ', 9-12 גלים, שוטף', '22.12, 13-17 Vacation, חופש']
  ])
})

test.describe('in the first days of a month the days of the month that ended are meant', () => {
  check('2027-01-03', [
    ['גלים מה-13 לחודש עד ה-24 לחודש 9-17', '13.12 14.12 15.12 16.12 17.12 20.12 21.12 22.12 23.12 24.12, 9-17 גלים, שוטף'],
    ['גלים מה-10 לחודש עד ה-20 לחודש 9-17', '10.12 13.12 14.12 15.12 16.12 17.12 20.12, 9-17 גלים, שוטף'],
    ['גלים מה-13 עד סוף החודש 9-17', '13.12 14.12 15.12 16.12 17.12 20.12 21.12 22.12 23.12 24.12 27.12 28.12 29.12 30.12 31.12, 9-17 גלים, שוטף'],
    ['Acme from the 13th of the month to the 17th 9-17', '13.1 14.1 17.1, 9-17 Acme, שוטף'],
    ['גלים 9-17 ב-29 וב-31', '29.12 31.12, 9-17 גלים, שוטף']
  ])
  check('2027-01-01', [
    ['Acme from the 13th of the month to the 17th 9-17', W1 + ', 9-17 Acme, שוטף'],
    ['גלים מה-13 עד סוף החודש 9-17', '13.12 14.12 15.12 16.12 17.12 20.12 21.12 22.12 23.12 24.12 27.12 28.12 29.12 30.12 31.12, 9-17 גלים, שוטף']
  ])
})
