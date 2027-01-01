import { expect, test } from '@playwright/test'
import type { Lineage, WorkRow } from '../../src/botti/contract'
import { lineage, threadPath } from '../../src/botti/threads'
import { month } from './lineage-month'

// From the comments of a person's own reports to threads of work. Every group of rows is written the way people write, and says what belongs together,
// for which reason, and what stays apart although it looks alike. All people, customers and matters are invented.
type Line = [day: number | string, comment: string, more?: Partial<WorkRow>]
/** Days are counted from Sunday, 1 November 2026. Another date is written out. */
const dateOf = (day: number | string) => (typeof day === 'string' ? day : new Date(Date.UTC(2026, 9, 31 + day)).toISOString().slice(0, 10))
const at = (customer: string, project: string, ...lines: Line[]): WorkRow[] => lines.map(([day, comment, more]) => ({ date: dateOf(day), customer, project, task: 'Development', taskId: 1, minutes: 120, comment, ...more }))
/** The comments of every thread, in time order. */
const matters = (rows: WorkRow[], all: Lineage = lineage(rows)) => all.threads.map(({ steps }) => steps.flatMap(({ rows: places }) => places.map(i => rows[i].comment)))
const whys = ({ threads }: Lineage, thread = 0) => threads[thread].steps.map(({ why, shared }) => (shared.length ? `${why}: ${shared.join(', ')}` : why))
const named = (rows: WorkRow[]) => lineage(rows).threads.map(({ name }) => name)
/** What came out of what, by the names. */
const lines = ({ threads }: Lineage) => threads.flatMap(({ name, after }) => after.map(({ id, words }) => `${name} < ${threads.find(thread => thread.id === id)!.name} (${words.join(', ')})`))

test('one matter from its first comment to its last, and why every step belongs to it', () => {
  for (const [rows, expected, name] of [
    // The subject stays, what is done with it changes: planned, corrected, taught.
    [at('Acme', 'Shop', [2, 'אפיון מסך תשלומים'], [3, 'המשך אפיון התשלומים'], [9, 'תיקונים במסך התשלומים'], [16, 'הדרכה על התשלומים']), ['first', 'words: התשלומים', 'words: במסך, התשלומים', 'words: התשלומים'], 'מסך תשלומים'],
    // Later days name nothing. Only the day and the task connect them.
    [at('גלים', 'Portal', [2, 'בדיקות ממשק'], [3, 'המשך מאתמול'], [4, 'המשך']), ['first', 'goes-on', 'goes-on'], 'בדיקות ממשק'],
    // The last one has no key, but its subject.
    [at('Northwind', 'Portal', [2, 'NW-42 login error'], [3, 'fix for NW-42'], [5, 'NW-42 deployed'], [6, 'login released']), ['first', 'key: NW-42', 'key: NW-42', 'words: login'], 'login error'],
    // Three steps on a shared task, which are named alike.
    [at('אורנים', 'ענן', [2, 'מיגרציה שלב 1', { missionId: 'm1' }], [9, 'המשך המיגרציה, שלב 2', { missionId: 'm1' }], [16, 'בדיקות אחרי מיגרציה', { missionId: 'm1' }]), ['first', 'words: המיגרציה', 'words: מיגרציה'], 'מיגרציה'],
    // And two that only the shared task connects.
    [at('אורנים', 'ענן', [2, 'חשבונות של ספקים', { missionId: 'm1', task: 'Go-live' }], [4, 'שרתים בחיפה', { missionId: 'm1', task: 'Go-live' }]), ['first', 'task'], 'Go-live'],
    // Hebrew and English in turn, a short form of another ending, and slips of the keyboard.
    [at('Contoso', 'BI', [2, 'דשבורד מכירות'], [3, 'sales dashboard, filters'], [5, 'דאשבורד המכירות'], [6, 'salse dashbord fixes']), ['first', 'words: sales, dashboard', 'words: דאשבורד, המכירות', 'words: salse, dashbord'], 'דשבורד מכירות'],
    [at('Contoso', 'BI', [2, 'Invoice matching'], [3, 'invoices: matched by amount'], [4, 'unmatched invocies']), ['first', 'words: invoices, matched', 'words: invocies'], 'Invoice matching'],
    [at('Contoso', 'BI', [2, 'הקמת איירפלו'], [3, 'airflow permissions'], [9, 'מעבר לאיירפלו']), ['first', 'words: airflow', 'words: לאיירפלו'], 'איירפלו'],
    // Of a system, what is done with it is all there is.
    [at('Contoso', 'Platform', [2, 'Postgres upgrade to 17 - plan'], [3, 'postgres upgrade rehearsal on staging'], [9, 'Postgres upgrade, production']), ['first', 'words: postgres', 'words: Postgres'], 'Postgres upgrade'],
    [at('Contoso', 'Risk', [2, 'VaR: backtesting'], [6, 'var backtest results w/ Dana'], [9, 'VaR docs']), ['first', 'words: var, backtest', 'words: VaR'], 'VaR']
  ] as [WorkRow[], string[], string][]) {
    const all = lineage(rows)
    expect([rows[0].comment, all.threads.length, whys(all), all.threads[0].name]).toEqual([rows[0].comment, 1, expected, name])
  }
})

test('the same words, and other work', () => {
  for (const rows of [
    // Both are a screen, a report, an error, a system. That says nothing about the matter.
    at('Acme', 'App', [2, 'מסך לקוחות'], [3, 'מסך הזמנות']), at('Acme', 'BI', [2, 'דוח מכירות חודשי'], [3, 'דוח מלאי חודשי']), at('Acme', 'BI', [2, 'תקלה בטעינת לקוחות'], [3, 'תקלה בטעינת ספקים']),
    at('Acme', 'ERP', [2, 'תיקון מערכת שכר'], [3, 'תיקון מערכת מלאי']), at('Acme', 'BI', [2, 'Report 17'], [3, 'Report 23']),
    // With whom one spoke is not what it was about.
    at('Acme', 'Office', [2, 'שיחה עם דנה לוי'], [3, 'פגישה עם דנה לוי על תקציב']), at('Acme', 'Sales', [2, 'call with Omer Cohen about pricing'], [3, 'call with Omer Cohen about hiring']),
    at('Acme', 'Office', [2, 'meeting with Dana - budget'], [3, 'meeting with Dana - newsletter']), at('Acme', 'Office', [2, 'פגישה עם דנה ועומר: תקציב'], [3, 'פגישה עם דנה ועומר: ניוזלטר']), at('Acme', 'BI', [2, 'בדיקות עם דנה - ניוזלטר'], [3, 'בדיקות עם דנה - קטלוג']),
    // The same word in two projects of a customer.
    [...at('Acme', 'CRM', [2, 'מיגרציה']), ...at('Acme', 'Billing', [3, 'מיגרציה'])],
    // Two matters in one system, two releases, and a shop that is no app store.
    at('Acme', 'ERP', [2, 'SAP - חשבוניות'], [3, 'SAP - הרשאות']), at('Acme', 'App', [2, 'release 3.2'], [3, 'release 3.3']), at('Acme', 'App', [2, 'store locator'], [3, 'app store release']),
    // Two keys, however alike the words are.
    at('Acme', 'App', [2, 'NW-41 login error'], [3, 'NW-42 login error'])
  ]) expect(matters(rows)).toEqual(rows.map(({ comment }) => [comment]))
})

test('the same thing with two systems is two matters', () => {
  const work = (...comments: string[]) => at('Acme', 'App', ...comments.map((comment, i): Line => [2 + i, comment]))
  for (const [one, other, fix] of [
    ['Jira integration', 'Slack integration', 'fix'], ['Oracle migration', 'MySQL migration', 'tests'], ['Tableau dashboard', 'Looker dashboard', 'colours'], ['Salesforce connector', 'HubSpot connector', 'fix'],
    ['קורס Excel', 'קורס Python', 'מצגת'], ['אינטגרציה עם Jira', 'אינטגרציה עם Slack', 'תיקון']
  ]) expect(matters(work(one, other, `${other}, ${fix}`, `${one}, ${fix}`))).toEqual([[one, `${one}, ${fix}`], [other, `${other}, ${fix}`]])
  // Also when the name was not written every day.
  expect(matters(work('Jira integration', 'integration tests', 'integration fixes', 'integration docs', 'Slack integration'))).toEqual([['Jira integration', 'integration tests', 'integration fixes', 'integration docs'], ['Slack integration']])
  // One matter with two systems, or one that names its system only now.
  for (const same of [['Jira integration', 'Jira integration with Slack'], ['sales dashboard in Tableau', 'sales dashboard in Looker'], ['data migration', 'Oracle migration'], ['Excel export', 'export']]) expect(matters(work(...same))).toEqual([same])
})

test('another real word is no slip of the keyboard', () => {
  const work = (...comments: string[]) => at('גלים', 'אשראי', ...comments.map((comment, i): Line => [2 + i, comment]))
  for (const comments of [
    ['דוח מכירות', 'הלוואה'], ['רשימת מכוניות', 'רשימת מכונות'], ['רכבים', 'רכיבים'], ['ביקורת', 'ביקור'], ['דוח מכירות', 'עמותות'], ['דוח מכירות', 'טיול שנתי'], ['טבלת עמודות', 'עמדות בכניסה'], ['התקנת חומרה', 'חומרים לקורס'], ['דוח שכר', 'דוח השכרה'],
    ['content for the site', 'contest for guests', 'consent banner'], ['hotels page', 'hostels page'], ['contract form', 'contrast of the buttons'], ['patients list', 'patents list'], ['refund rules', 'compete with others']
  ]) expect(matters(work(...comments))).toEqual(comments.map(comment => [comment]))
  expect(matters(work('דוח מכירות', 'הלוואה', 'הלוואה - אפיון', 'הלוואות'))).toEqual([['דוח מכירות'], ['הלוואה', 'הלוואה - אפיון', 'הלוואות']])
  // What the fingers do: two letters in the wrong order, one twice or only once, and in a long word one that is missing.
  for (const comments of [
    ['newsletter', 'newslettre', 'newsleter'], ['catalogue', 'catalgoue', 'cataloogue', 'catlogue'], ['invoices', 'invocies', 'invoicces'], ['permissions list', 'permisions list'], ['קטלוגים', 'קטולגים'], ['תשלומים', 'תשולמים'], ['הלוואה', 'הלואה'], ['כפילות', 'כפילויות']
  ]) expect(matters(work(...comments))).toEqual([comments])
})

test('a number behind the word for a ticket is another ticket, with a hyphen and without one', () => {
  const work = (...comments: string[]) => at('Acme', 'App', ...comments.map((comment, i): Line => [2 + i, comment]))
  for (const [one, other] of [['bug 123', 'bug 456'], ['bug #123', 'bug #456'], ['#123', '#456'], ['באג 123', 'באג 456'], ['משימה 12', 'משימה 13'], ['PR 12', 'PR 13'], ['ticket 12', 'ticket 13'], ['task 12 login', 'task 13 login'], ['bug 1234 login page', 'bug 1235 login page'], ['CR 12 login page', 'CR 13 login page'], ['תקלה 12 בכניסה', 'תקלה 13 בכניסה']])
    expect(matters(work('newsletter', one, other, `${one} fix`))).toEqual([['newsletter'], [one, `${one} fix`], [other]])
  // "#123" is the same ticket when its word is left out, and its name keeps the sign.
  const short = lineage(work('bug #123', 'login page', '#123 deployed', '#456 deployed'))
  expect(short.threads.map(({ name, steps }) => [name, steps.length])).toEqual([['bug #123', 2], ['login page', 1], ['#456 deployed', 1]])
  // The letters alone are nothing that two of them have in common.
  const requests = lineage(work('CR 12 login page', 'CR 13 invoices', 'CR 14 stock report'))
  expect([requests.threads.map(({ name }) => name), lines(requests)]).toEqual([['CR 12 login page', 'CR 13 invoices', 'CR 14 stock report'], []])
  // How often, how much and how far it is.
  for (const step of ['bug fixed 3 times', 'bugs 3', 'bug 2 hours', 'task 50%']) expect(matters(work('newsletter', step))).toEqual([['newsletter', step]])
})

test('tables of a warehouse and modules of a system are parts, and what they are of is the matter', () => {
  const work = (...comments: string[]) => at('Acme', 'DWH', ...comments.map((comment, i): Line => [2 + i, comment]))
  for (const comments of [
    ['fact_sales', 'fact_orders'], ['dim_product', 'dim_customers'], ['stg_orders', 'stg_payments'], ['inventory module spec', 'warehouse module spec', 'HR module spec'], ['payments module spec', 'invoices module spec', 'suppliers module spec'],
    ['מודול מלאי', 'מודול שכר', 'מודול כספים'], ['login component', 'search component'],
    // Also with a word that nobody listed.
    ['Kestrel invoices', 'Kestrel suppliers', 'Kestrel budget'], ['sales widget', 'orders widget']
  ]) { const all = lineage(work(...comments)); expect([matters(work(...comments), all), lines(all)]).toEqual([comments.map(comment => [comment]), []]) }
  expect(matters(work('fact_sales', 'fact_orders', 'fact_sales - load', 'fact_payments', 'fact_orders tests', 'fact_sales', 'fact_payments', 'fact_orders', 'fact_sales', 'fact_orders'))).toHaveLength(3)
})

test('a word of every day is no subject: the same trouble in four places is four matters', () => {
  const every = (days: number, ...comments: string[]) => at('Acme', 'Support', ...comments.map((comment, i): Line => [2 + i * days, comment]))
  for (const [days, ...comments] of [
    [4, 'Timeout in login', 'Timeout in search', 'Timeout in invoices', 'Timeout in budget report'], [4, 'Payments job stuck', 'Orders job stuck', 'Suppliers job stuck', 'Budget job stuck'],
    [1, 'Login broken', 'Invoice export broken', 'Newsletter broken', 'Search broken', 'Supplier list broken', 'Calendar broken'],
    [1, 'Wrong total in sales report', 'Wrong logo in newsletter', 'Wrong total in inventory report', 'Wrong address on invoices'], [1, 'Gap in sales report', 'Gap in inventory report', 'Empty calendar', 'Empty newsletter'],
    [1, 'טעינת לקוחות נופלת', 'דוח מכירות נופל', 'מסך תשלומים נופל', 'חיפוש ספקים נופל'], [1, 'סכום שגוי בדוח מכירות', 'לוגו שגוי בניוזלטר', 'סכום שגוי בדוח מלאי', 'כתובת שגויה בחשבוניות'],
    [1, 'ניוזלטר ריק', 'חניון ריק'], [1, 'קטלוג שבור', 'ניוזלטר שבור'], [1, 'עיכוב בניוזלטר', 'עיכוב בחניון'], [1, 'חיוב כפול', 'משלוח כפול'],
    // What does not work, with any verb. The "not" itself says nothing either.
    [1, 'Newsletter does not arrive', 'Calendar does not arrive', "Catalogue isn't there", "Magazine isn't printed"], [1, 'ניוזלטר לא נטען', 'חניון לא נטען', 'קטלוג אינו נטען'],
    // What was made or done, how, and with which part.
    [1, 'Draft of the newsletter', 'Draft of the calendar'], [1, 'טיוטה לניוזלטר', 'טיוטה לקטלוג'], [1, 'Credentials for newsletter', 'Credentials for calendar'], [1, 'סיסמה לניוזלטר', 'סיסמה לקטלוג'],
    [1, 'Temporary fix in calendar', 'Temporary fix in newsletter'], [1, 'Tooltip in calendar', 'Tooltip in newsletter'], [1, 'Later: calendar', 'Later: newsletter'], [1, 'כרגע קטלוג', 'כרגע ניוזלטר'],
    // "עובד" is an employee, but not here. With whom it was done is no subject, also when it stands first.
    [1, 'הניוזלטר לא עובד', 'החניון לא עובד', 'הקישורים לא עובדים'], [1, 'עובד על ניוזלטר', 'עובד על חניון'], [1, 'עובדת עם דנה על ניוזלטר', 'עובדת עם דנה על חניון'],
    [1, 'with Dana on the newsletter', 'with Dana on the calendar'], [1, 'עבודה עם דנה על ניוזלטר', 'עבודה עם דנה על חניון'], [1, 'With Dana and Omer: newsletter', 'With Dana and Omer: calendar'], [1, 'עם דנה - ניוזלטר', 'עם דנה - חניון'],
    [1, 'changes in order to free the attic', 'cleanup in order to open the kiosk']
  ] as [number, ...string[]][]) { const rows = every(days, ...comments), all = lineage(rows); expect([matters(rows, all), lines(all)]).toEqual([comments.map(comment => [comment]), []]) }
  for (const [first, ...comments] of [
    // By itself it is a step of what is under way.
    ['Pricing API', 'timeouts', 'wrong average', 'does not respond', 'טיוטה'],
    // The subject is the same, whatever is said about it. When nobody listed it, it is still one, and "broker" is no slip of "broken".
    ['Login broken', 'login page', "Login doesn't save", 'timeout in login'], ['Loyalty in checkout', 'loyalty prices', 'loyalty not visible', 'wrong loyalty points'], ['Broker portal', 'brokers: export', 'empty broker list'],
    ['Appointment reminders', 'reminders spec', 'reminders not sent'], ['קטלוג', 'קטלוג לא נטען', 'שגוי בקטלוג'], ['מסך עובדים', 'עובד לא מופיע', 'עובדים: תיקון', 'כרטיס עובד'],
    // What is handed over at the end is a piece of work, also when all other words only say what was done.
    ['Year end closing checklist', 'closing checklist, comments from finance'], ['Onboarding guide', 'onboarding guide: screenshots']
  ]) expect(matters(every(1, first, ...comments))).toEqual([[first, ...comments]])
})

test('a key is known in every writing, and is stronger than words', () => {
  const written = at('Northwind', 'Portal', [2, 'NW-42 export'], [3, 'nw-42'], [4, 'NW–42: tests'], [5, 'ב-NW-42 תיקון'], [8, 'https://acme.example.com/browse/NW-42?focus=1'], [9, 'other words', { issueKey: 'nw-42' }])
  const all = lineage(written)
  expect([all.threads.length, all.threads[0].issueKeys, whys(all).slice(1)]).toEqual([1, ['NW-42'], Array(5).fill('key: NW-42')])
  // Half a year later it is still the same issue.
  expect(lineage(at('Northwind', 'Portal', ['2026-01-05', 'NW-42 export'], ['2026-09-07', 'NW-42 again'])).threads).toHaveLength(1)
  // These look like a key and are none.
  for (const text of ['UTF-8', 'Q4-2026', 'phase-2', 'COVID-19', 'report-3', 'db-2', '10-12']) expect([text, lineage(at('Acme', 'BI', [2, `${text} loads`])).threads[0].issueKeys]).toEqual([text, []])
  for (const text of ['DB-2', 'db-1204']) expect(lineage(at('Acme', 'BI', [2, `${text} loads`])).threads[0].issueKeys).toEqual([text.toUpperCase()])
  // A new one is a matter of its own, also where the comment only says what was done. What follows without a key is a step of the last one.
  const steps = at('Acme', 'BI', [2, 'Stock report'], [3, 'NW-7 fix'], [4, 'NW-7 deployed'], [5, 'tests'], [8, 'NW-8 query'], [9, 'tests'], [10, 'review', { issueKey: 'NW-9' }], [11, 'deployed', { issueKey: 'NW-9' }])
  expect(matters(steps)).toEqual([['Stock report'], ['NW-7 fix', 'NW-7 deployed', 'tests'], ['NW-8 query', 'tests'], ['review', 'deployed']])
  // A comment that names two issues belongs to the first one, and says where it came from.
  const two = lineage(at('Northwind', 'Portal', [2, 'NW-41 import'], [3, 'NW-50 export'], [5, 'NW-52 wrong totals, found while testing NW-41 and NW-50']))
  expect([two.threads.length, lines(two)]).toEqual([3, ['wrong totals < import (NW-41)', 'wrong totals < export (NW-50)']])
})

test('never across customers, except through the same issue', () => {
  const words: Line[] = [[2, 'Weekly status'], [3, 'דוח מכירות'], [4, 'המשך דוח מכירות'], [5, 'המשך']]
  const rows = [...at('Acme', 'BI', ...words), ...at('Contoso', 'BI', ...words)], all = lineage(rows)
  expect(all.threads.map(({ customer, days }) => [customer, days])).toEqual([['Acme', 1], ['Contoso', 1], ['Acme', 3], ['Contoso', 3]])
  expect(all.threads.flatMap(({ after }) => after)).toEqual([])
  const one = lineage([...at('Acme', 'BI', [2, 'login fails', { issueKey: 'NW-42' }]), ...at('Office', 'Internal', [3, 'review of the login', { issueKey: 'NW-42' }])])
  expect([one.threads.length, whys(one)]).toEqual([1, ['first', 'key: NW-42']])
  // It is of both of them, the one with more hours first. The project is one of that customer, also when the other one has more hours in a single one.
  const places = (...rows: WorkRow[]) => lineage(rows).threads.map(({ customer, project, places }) => [customer, project, places?.map(({ customer, project }) => `${customer}/${project}`)]), more = (minutes: number) => ({ issueKey: 'NW-42', minutes })
  expect(places(...at('Office', 'Internal', [2, 'review of the login', more(300)]), ...at('Acme', 'BI', [3, 'login fails', more(170)]), ...at('Acme', 'Portal', [4, 'login page', more(180)]))).toEqual([['Acme', 'Portal', ['Acme/Portal', 'Acme/BI', 'Office/Internal']]])
  expect(places(...at('Acme', 'BI', [2, 'login fails', more(60)], [3, 'login page', more(60)]))).toEqual([['Acme', 'BI', undefined]])
  // Also when it is only written in the comments, as long as they do not name two different things.
  expect(matters([...at('Acme', 'BI', [2, 'NW-42 login page'], [5, 'NW-42 login page, tests']), ...at('Office', 'Internal', [3, 'NW-42 planning with the team'], [6, 'NW-42 review of the login'])])).toHaveLength(1)
})

test('two customers that both count their change requests from 1 have two matters', () => {
  const acme: Line[] = [[2, 'CR-3 login page'], [6, 'CR-3 login page, tests'], [9, 'CR-3']], globex: Line[] = [[3, 'CR-3 invoices export'], [4, 'CR-3 fix'], [8, 'CR-3 invoices export']]
  const rows = [...at('Acme', 'BI', ...acme), ...at('Globex', 'BI', ...globex, [10, 'CR-4, CR-3 monthly invoices'])], all = lineage(rows)
  expect(all.threads.map(({ customer, name, days, issueKeys }) => [customer, name, days, issueKeys])).toEqual([['Acme', 'login page', 3, ['CR-3']], ['Globex', 'invoices export', 3, ['CR-3']], ['Globex', 'monthly invoices', 1, ['CR-4']]])
  expect(all.threads[2].after.map(({ id }) => all.threads.findIndex(thread => thread.id === id))).toEqual([1])
  expect(matters([...at('גלים', 'BI', [2, 'שינוי CR-3 מסך תשלומים']), ...at('אורנים', 'BI', [3, 'CR-3 דוח מלאי'], [4, 'CR-3 תיקון דוח מלאי'])])).toEqual([['שינוי CR-3 מסך תשלומים'], ['CR-3 דוח מלאי', 'CR-3 תיקון דוח מלאי']])
  // Also what only has the number belongs to the one of its customer. Of one customer it is one matter, whatever is written.
  const bare = lineage([...at('Acme', 'BI', [2, 'CR-3 login page'], [5, 'CR-3']), ...at('Globex', 'BI', [1, 'CR-3'], [3, 'CR-3 invoices export'], [4, 'CR-3'], [8, 'CR-3 reminders'])])
  expect(bare.threads.map(({ customer, name, steps }) => [customer, name, steps.map(({ date }) => Number(date.slice(8)))])).toEqual([['Globex', 'invoices export', [1, 3, 4, 8]], ['Acme', 'login page', [2, 5]]])
  // It is one issue when they have something in common, though that is said late.
  expect(matters([...at('Acme', 'BI', [2, 'NW-42 login page']), ...at('Office', 'Internal', [3, 'NW-42 session timeout'], [4, 'NW-42 login page, session timeout'])])).toHaveLength(1)
  // A third one with something else does not come in through them, and what says nothing is its own.
  const four = [...at('Acme', 'BI', [2, 'CR-3 login page']), ...at('Office', 'Internal', [3, 'CR-3 review of the login']), ...at('Globex', 'BI', [4, 'CR-3 invoices export']), ...at('Contoso', 'BI', [5, 'CR-3'])]
  expect(matters(four)).toEqual([['CR-3 login page', 'CR-3 review of the login'], ['CR-3 invoices export'], ['CR-3']])
  // Jira knows that it is one issue.
  expect(matters([...at('Acme', 'BI', [2, 'CR-3 login page', { issueKey: 'CR-3' }]), ...at('Office', 'Internal', [3, 'CR-3 invoices export'])])).toHaveLength(1)
})

test('"המשך" goes on with the last matter of the same task, else of the same customer, as long as that is not long ago', () => {
  const other = { task: 'Support', taskId: 2 }, from = (time: string) => ({ from: time })
  const all = (rows: WorkRow[]) => matters(rows)
  expect(all(at('Acme', 'BI', [2, 'דוח מכירות'], [3, 'תקלה בגיבוי', other], [4, 'המשך'], [5, 'continued', other]))).toEqual([['דוח מכירות', 'המשך'], ['תקלה בגיבוי', 'continued']])
  expect(all(at('Acme', 'BI', [2, 'דוח מכירות'], [4, 'המשך', other]))).toEqual([['דוח מכירות', 'המשך']])
  // After a holiday, too. After a quarter nobody knows any more what it was.
  expect(all(at('Acme', 'BI', [1, 'דוח מכירות'], [31, 'המשך']))).toEqual([['דוח מכירות', 'המשך']])
  expect(lineage(at('Acme', 'BI', ['2026-01-05', 'דוח מכירות'], ['2026-06-01', 'המשך'])).of).toEqual([0, -1])
  // It names its matter: then that counts, and not the last one.
  expect(all(at('Acme', 'BI', [2, 'דוח מכירות'], [3, 'תקלה בגיבוי'], [4, 'המשך דוח מכירות']))).toEqual([['דוח מכירות', 'המשך דוח מכירות'], ['תקלה בגיבוי']])
  // With times it follows what was before it on its day. Without them it means the days before.
  expect(all(at('Acme', 'BI', [2, 'דוח מכירות'], [3, 'תקלה בגיבוי', from('09:00')], [3, 'המשך', from('12:00')]))).toEqual([['דוח מכירות'], ['תקלה בגיבוי', 'המשך']])
  expect(all(at('Acme', 'BI', [2, 'דוח מכירות'], [3, 'המשך'], [3, 'תקלה בגיבוי']))).toEqual([['דוח מכירות', 'המשך'], ['תקלה בגיבוי']])
})

test('what was done, or a part of something, is a step of the matter that is under way on the same task', () => {
  const task = (name: string, id: number, ...lines: Line[]) => at('Acme', 'Hotels', ...lines.map(([day, comment]): Line => [day, comment, { task: name, taskId: id }]))
  const screen = task('UI', 1, [2, 'אפיון מסך חיפוש'], [3, 'המשך אפיון'], [4, 'פיתוח'], [5, 'המשך פיתוח'], [8, 'בדיקות'], [9, 'תיקוני באגים'], [10, 'הוספת שדות'], [11, 'בדיקות עם דנה'], [12, 'הצגה להנהלה'], [15, 'המשך'])
  const load = task('ETL', 2, [3, 'טעינת הזמנות'], [5, 'תיקון תקלות'], [9, 'בדיקת נתונים'])
  const all = lineage([...screen, ...load])
  expect(all.threads.map(({ name, days }) => [name, days])).toEqual([['אפיון מסך חיפוש', 10], ['טעינת הזמנות', 3]])
  // Every reason is true: the word that says so, the same task, or a comment that only says that it goes on.
  expect(whys(all)).toEqual(['first', 'words: המשך, אפיון', 'task', 'words: המשך, פיתוח', 'task', 'task', 'task', 'task', 'task', 'goes-on'])
  // One matter after the other on one task: each step follows the last one that was named.
  const one = (...comments: string[]) => at('Contoso', 'Billing', ...comments.map((comment, i): Line => [2 + i, comment]))
  expect(matters(one('Pricing API', 'dev', 'unit tests', 'bug fixes', 'code review', 'client feedback', 'Refund rules', 'dev', 'SQL fixes', 'UAT', 'Pricing API - go live'))).toEqual([
    ['Pricing API', 'dev', 'unit tests', 'bug fixes', 'code review', 'client feedback', 'Pricing API - go live'], ['Refund rules', 'dev', 'SQL fixes', 'UAT']
  ])
  expect(matters(one('דשבורד מוקד', 'בניית מודל', 'ויזואליזציות', 'הצגה למנהלים'))).toHaveLength(1)
  // Weeks later nobody knows any more what "tests" were of. And what names a subject is something else, even a day later.
  expect(matters(at('Acme', 'BI', [2, 'דוח מכירות'], [12, 'בדיקות']))).toEqual([['דוח מכירות'], ['בדיקות']])
  for (const other of ['הרשאות למשתמשים', 'שאילתה לשיווק', 'ממשק עם Kestrel', 'server backup', 'integration with Kestrel', 'דיווח שעות', 'שיחה עם דנה']) expect(matters(one('דוח מכירות', other))).toEqual([['דוח מכירות'], [other]])
})

test('support that comes every few days stays by itself, whatever is under way beside it', () => {
  const calls: Line[] = [2, 4, 5, 9, 11, 12, 16].map((day): Line => [day, 'טיפול בתקלות']), work: Line[] = [[3, 'הרשאות למשתמשי BI'], [6, 'הרשאות - בדיקה'], [10, 'גיבוי שרתים'], [13, 'המשך גיבוי שרתים']]
  expect(lineage(at('Globex', 'Operations', ...calls, ...work)).threads.map(({ name, days }) => [name, days])).toEqual([['טיפול בתקלות', 7], ['הרשאות למשתמשי BI', 2], ['גיבוי שרתים', 2]])
  // A bug says nothing about the matter either. Where it is does.
  expect(matters(at('Acme', 'App', [2, 'Bug in the export'], [3, 'Bug in the login'], [4, 'export bug - fixed']))).toEqual([['Bug in the export', 'export bug - fixed'], ['Bug in the login']])
})

test('a word that stands everywhere is the name of a system, unless it is the only matter', () => {
  const everyDay = (...comments: string[]) => at('Acme', 'ERP', ...comments.map((comment, i): Line => [2 + i, comment]))
  // Everything is about Orion. After eight days of work it shows that Orion is no matter, but what stands beside it is.
  const orion = ['Orion invoices', 'Orion suppliers', 'Orion - invoices, VAT', 'Orion suppliers import', 'Orion budget', 'tests of the Orion invoices', 'Orion: suppliers, permissions', 'Orion payroll', 'payroll, second part'], rows = everyDay(...orion)
  expect(matters(rows)).toEqual([[orion[0], orion[2], orion[5]], [orion[1], orion[3], orion[6]], [orion[4]], [orion[7], orion[8]]])
  expect(named(rows)).toEqual(['Orion invoices', 'Orion suppliers', 'Orion budget', 'Orion payroll'])
  // Here the work is the same dashboard or the same payments, whatever was done on it that day, and however often a part comes again.
  expect(named(everyDay('sales dashboard', 'sales dashboard, filters', 'sales dashboard, colours', 'sales dashboard - export', 'sales dashboard, first version', 'sales dashboard by region', 'sales dashboard, new columns', 'sales dashboard tests', 'sales dashboard, access'))).toEqual(['sales dashboard'])
  expect(named(everyDay('מסך תשלומים', 'API תשלומים', 'מסך תשלומים - תיקונים', 'דוח תשלומים', 'API תשלומים, שגיאות', 'מסך תשלומים בדיקות', 'דוח תשלומים, סינון', 'API תשלומים', 'דוח תשלומים'))).toEqual(['תשלומים'])
})

test('after some weeks the same word needs more, and what is taken up again came out of the old matter', () => {
  const pause = (day: string) => lineage(at('Acme', 'BI', ['2026-02-01', 'דוח ספקים'], [day, 'דוח ספקים לפי חודש']))
  expect(['2026-02-03', '2026-02-15', '2026-03-10'].map(day => pause(day).threads.length)).toEqual([1, 1, 1])
  expect([pause('2026-06-01').threads.length, lines(pause('2026-06-01'))]).toEqual([2, ['דוח ספקים לפי חודש < דוח ספקים (דוח, ספקים)']])
})

test('what came out of what', () => {
  // Refunds are a matter of their own that takes up the payments.
  const shop = lineage(at('Acme', 'Shop', [2, 'NW-42 מסך תשלומים'], [4, 'המשך מסך התשלומים'], [20, 'NW-57 זיכויים במסך התשלומים'], [22, 'NW-57 בדיקות'], [26, 'NW-60 דוח זיכויים'])), [payments, refunds, report] = shop.threads
  expect(lines(shop)).toEqual(['זיכויים במסך התשלומים < מסך תשלומים (במסך, התשלומים)', 'דוח זיכויים < זיכויים במסך התשלומים (זיכויים)'])
  for (const { id } of shop.threads) expect(threadPath(shop, id)).toEqual([payments.id, refunds.id, report.id])
  // Two matters out of one: the way of one of them does not lead over the other.
  const fork = lineage(at('Contoso', 'BI', [2, 'CT-1 sales dashboard'], [9, 'CT-2 export of the sales dashboard'], [16, 'CT-3 sales dashboard by region'])), [root, left, right] = fork.threads.map(({ id }) => id)
  expect(fork.threads.map(({ after }) => after.map(({ id }) => id))).toEqual([[], [root], [root]])
  expect([threadPath(fork, root), threadPath(fork, left), threadPath(fork, right), threadPath(fork, 'gone')]).toEqual([[root, left, right], [root, left], [root, right], []])
  // Only a report, only a person or only a place that both have is no lineage.
  for (const rows of [at('Acme', 'BI', [2, 'דוח מכירות'], [3, 'דוח מלאי']), at('Acme', 'BI', [2, 'שיחה עם דנה לוי על תקציב'], [4, 'שיחה עם דנה לוי על גיוס']), at('Acme', 'BI', [2, 'Permissions for the sales team'], [9, 'Sales forecast'])]) expect(lines(lineage(rows))).toEqual([])
})

/** What cannot be: a matter that came out of itself, of one that began after it, or of one that is not there. */
const circles = ({ threads }: Lineage) => threads.flatMap(({ name, after }, i) => after.filter(({ id }) => !threads.slice(0, i).some(thread => thread.id === id)).map(() => name))
test('a matter only comes out of one that began before it, so nothing goes round in a circle', () => {
  const keys = ({ threads }: Lineage) => threads.flatMap(({ issueKeys: [key], after }) => after.map(({ id }) => `${key} < ${threads.find(thread => thread.id === id)!.issueKeys[0]}`))
  // The first ticket says only on the third day what it is about. By then the second one has named both of them, and it came out of the first one, not the other way round.
  for (const comments of [
    ['NW-102 fix', 'NW-101, NW-102 login page', 'NW-102 login page', 'NW-103 login page'], ['NW-102', 'NW-101 login page (blocked by NW-102)', 'NW-102 login page', 'NW-103 login page'],
    ['NW-102 deployed', 'NW-101/NW-102 invoices', 'NW-102 invoices', 'NW-103 invoices'], ['NW-102 תיקון', 'NW-101 מסך תשלומים, תלוי ב-NW-102', 'NW-102 מסך תשלומים', 'NW-103 מסך תשלומים']
  ]) expect([comments[0], keys(lineage(at('Acme', 'Shop', ...comments.map((comment, i): Line => [7 + i, comment]))))]).toEqual([comments[0], ['NW-101 < NW-102', 'NW-103 < NW-102']])
  // What was told first, and began later, came out of the one that says late what it is about. When there is one from before both of them, they came out of that one.
  expect(keys(lineage(at('Acme', 'Shop', [6, 'NW-102'], [8, 'NW-101 login page'], [9, 'NW-102 login page'])))).toEqual(['NW-101 < NW-102'])
  expect(keys(lineage(at('Acme', 'Shop', [6, 'NW-102'], [8, 'NW-101'], [9, 'NW-102, NW-101 login page'])))).toEqual(['NW-101 < NW-102'])
  expect(keys(lineage(at('Acme', 'Shop', [1, 'NW-100 login page'], [7, 'NW-102 fix'], [8, 'NW-101 login page'], [9, 'NW-102 login page'])))).toEqual(['NW-102 < NW-100', 'NW-101 < NW-100'])
  // On one day the times say what came first, and without them it is what has a subject.
  const day = (...times: string[]) => keys(lineage(at('Acme', 'Shop', [7, 'NW-102 fix', { from: times[0] }], [7, 'NW-101 login page', { from: times[1] }], [9, 'NW-102 login page'])))
  expect([day('09:00', '12:00'), day('12:00', '09:00'), day()]).toEqual([['NW-101 < NW-102'], ['NW-102 < NW-101'], ['NW-102 < NW-101']])
  // Three hundred people who write tickets: only the key, what was done, two keys, or what it is about.
  const subjects = ['login page', 'invoices export', 'מסך תשלומים', 'דוח מכירות', 'search', 'orders screen'], doing = ['fix', 'testing', 'deploy', 'תיקון', 'בדיקות', 'review']
  let seed = 11; const roll = (n: number) => (seed = (seed * 16807) % 2147483647) % n
  for (let person = 0; person < 300; person++) {
    const rows = at('Acme', 'Shop', ...Array.from({ length: 60 }, (_, i): Line => {
      const subject = roll(6), key = () => `NW-${subject * 10 + roll(3) + 1}`, kind = roll(10)
      return [1 + (i >> 1), kind < 2 ? key() : kind < 4 ? `${key()} ${doing[roll(6)]}` : kind < 6 ? `${key()}, ${key()} ${subjects[subject]}` : kind < 9 ? `${key()} ${subjects[subject]}` : `${subjects[subject]} ${doing[roll(6)]}`]
    }))
    expect([person, circles(lineage(rows))]).toEqual([person, []])
  }
})

test('what comes again and again is a series and no piece of work', () => {
  const weeks = (comment: string, more: Partial<WorkRow> = {}) => at('Contoso', 'Reports', ...[1, 8, 15, 22, 29].map((day): Line => [day, comment, { minutes: 60, ...more }]))
  for (const rows of [weeks('Weekly status'), weeks('ישיבת צוות'), weeks('דיילי'), weeks('1:1 with Dana'), weeks('Backup check'), weeks('Forecast', { meeting: true })]) {
    const all = lineage(rows)
    expect([rows[0].comment, all.threads.length, all.threads[0].series, all.threads[0].name]).toEqual([rows[0].comment, 1, true, rows[0].comment])
  }
  // What is prepared for the meeting and written after it belongs to the series, too, and a work with the same word does not.
  const around = lineage(at('Contoso', 'Reports', [1, 'prep for weekly status'], [2, 'Weekly status'], [9, 'Weekly status'], [16, 'Weekly status'], [17, 'notes from weekly status'], [18, 'Status page for customers']))
  expect(around.threads.map(({ name, days, series }) => [name, days, series])).toEqual([['Weekly status', 5, true], ['Status page for customers', 1, false]])
  // Every week, but a day of work each time: that is a piece of work.
  expect(lineage(weeks('Sales dashboard', { minutes: 480 })).threads[0].series).toBe(false)
  // Some hours on each workday, with the same short comment, are the main work. What takes a few minutes, or stands in the calendar, comes again.
  const daily = (minutes: number, more: Partial<WorkRow> = {}) => lineage(at('Contoso', 'Reports', ...[1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 15, 16, 17, 18, 19].map((day, i): Line => [day, more.meeting || i % 5 !== 4 ? 'Payments screen' : 'Payments screen, tests', { minutes, ...more }]))).threads[0].series
  expect([daily(180), daily(90), daily(30), daily(180, { meeting: true })]).toEqual([false, false, true, true])
})

test('a comment that says nothing belongs to no thread, unless something else says where it belongs', () => {
  const nothing = at('Acme', 'BI', [2, 'דוח מכירות'], ...['שוטף', 'עבודה', '', '   ', 'work', 'תמיכה שוטפת', '...'].map((comment): Line => [3, comment]), [4, undefined as unknown as string])
  expect(lineage(nothing).of).toEqual([0, ...Array(8).fill(-1)])
  expect(lineage(at('Acme', 'BI', [2, 'דוח מכירות', { issueKey: 'NW-9' }], [3, 'שוטף', { issueKey: 'NW-9' }], [4, 'NW-9'])).of).toEqual([0, 0, 0])
  expect(lineage(at('Acme', 'BI', [2, 'דוח מכירות', { missionId: 'm1' }], [3, 'שוטף', { missionId: 'm1' }])).of).toEqual([0, 0])
  // The routine work with a system is no matter of that system.
  expect(lineage(at('Acme', 'BI', [2, 'SAP - הרשאות'], [3, 'שוטף SAP'], [9, 'שוטף SAP'])).of).toEqual([0, 1, 1])
  // One word is enough when it is a subject.
  expect(named(at('Acme', 'BI', [2, 'חשבוניות'], [3, 'migration']))).toEqual(['חשבוניות', 'migration'])
  expect(lineage([])).toEqual({ threads: [], of: [] })
})

test('a comment that names two matters belongs to the first one', () => {
  const two: Line[] = [[2, 'דוח מכירות'], [3, 'טעינת ספקים']], of = (comment: string) => lineage(at('Acme', 'BI', ...two, [4, comment])).of
  expect(of('דוח מכירות, וגם טעינת ספקים')).toEqual([0, 1, 0])
  expect(of('טעינת ספקים ודוח מכירות')).toEqual([0, 1, 1])
})

test('the reports of a day on one matter are one step', () => {
  const [{ steps, ...thread }] = lineage(at('Acme', 'Shop', [2, 'מסך תשלומים', { minutes: 30 }], [2, 'מסך תשלומים', { minutes: 60 }], [3, 'תיקון מסך תשלומים', { minutes: 90, from: '09:00' }], [3, 'מסך תשלומים', { minutes: 45, from: '11:00' }], [3, 'בדיקות', { minutes: 15, from: '13:00' }])).threads
  expect(steps).toEqual([
    { date: '2026-11-02', minutes: 90, text: 'מסך תשלומים', rows: [0, 1], why: 'first', shared: [] },
    { date: '2026-11-03', minutes: 150, text: 'תיקון מסך תשלומים · בדיקות', rows: [2, 3, 4], why: 'words', shared: ['מסך', 'תשלומים'] }
  ])
  expect(thread).toMatchObject({ customer: 'Acme', project: 'Shop', tasks: ['Development'], first: '2026-11-02', last: '2026-11-03', days: 2, minutes: 240, series: false })
})

test('a name is the telling part of the comments, in the words of the person', () => {
  for (const [comments, name] of [
    [['הצגת דוח גבייה למנהלת', 'המשך דוח הגבייה', 'דוח גבייה - בדיקות'], 'דוח גבייה'],
    [['במסך התשלומים: תיקונים', 'מסך התשלומים, עיצוב'], 'מסך התשלומים'],
    [['cont. sales dashboard'], 'sales dashboard'],
    [['המשך על תשלומים'], 'תשלומים'],
    [['דשבורד הנהלה - אפיון עם דנה וגרסה ראשונה'], 'דשבורד הנהלה'],
    [['תקלה בתשלום באשראי', 'תיקון תשלום אשראי + לוגים'], 'תקלה בתשלום באשראי'],
    [['NW-118 load fails on empty files', 'NW-118 fix', 'deploy of the empty files fix'], 'load fails on empty files'],
    [['fix for NW-42', 'NW-42 deployed'], 'fix for NW-42'],
    [['https://acme.example.com/browse/NW-42', 'NW-42 deployed'], 'NW-42 deployed'],
    [['NW-42'], 'NW-42'],
    [['VPN drops every hour', 'VPN: firmware update', 'VPN stable, closing'], 'VPN'],
    [['monthly sales report', 'monthly sales report, new columns'], 'monthly sales report']
  ] as [string[], string][]) expect([comments[0], named(at('Acme', 'BI', ...comments.map((comment, i): Line => [2 + i, comment])))]).toEqual([comments[0], [name]])
  const long = named(at('Acme', 'BI', [2, 'Orders of the northern warehouse that were sent twice because the label printer lost its connection']))[0]
  expect([long.length <= 60, 'Orders of the northern warehouse that were sent twice because'.startsWith(long)]).toEqual([true, true])
  // Without a mail address, and without the mark that the app once wrote.
  expect(named(at('Acme', 'BI', [2, '[HRS-PM:m1] invoices for dana@example.com']))).toEqual(['invoices'])
})

test('no name has a loose end or a loose beginning', () => {
  const nameOf = (comment: string) => named(at('Acme', 'BI', [2, comment]))
  for (const [comment, name] of [
    // Behind the last word was a key, a link, a detail or nothing at all.
    ['monthly invoices, after NW-12', 'monthly invoices'], ['login page as part of NW-12', 'login page'], ['invoices export according to https://example.com/spec', 'invoices export'], ['VAT, depends on NW-12 and NW-13', 'VAT'], ['login page is NW-12', 'login page'],
    ['login page and', 'login page'], ['login page /', 'login page'], ['sales report ->', 'sales report'], ['login page and #release', 'login page'], ['search (blocked by NW-12)', 'search'],
    ['דוח מכירות לפי NW-12', 'דוח מכירות'], ['תיקון דוח מכירות ל-NW-42', 'תיקון דוח מכירות'], ['ניוזלטר, כולל NW-12', 'ניוזלטר'], ['דוח מכירות בהמשך ל-NW-12', 'דוח מכירות'], ['דוח מכירות על ידי https://example.com', 'דוח מכירות'], ['דוח מכירות וגם', 'דוח מכירות'], ['דוח מכירות -', 'דוח מכירות'], ['ייצוא ל', 'ייצוא'],
    // Brackets and quotes come in pairs.
    ['דוח מכירות (גרסה ראשונה)', 'דוח מכירות'], ['login page (see NW-12)', 'login page'], ['login page (first version', 'login page'], ['ניוזלטר (חודשי', 'ניוזלטר חודשי'], ['login page "first version', 'login page first version'], ['(tests) login page', '(tests) login page'], ['"login page"', 'login page'], ['דוח "מכירות" של NW-12', 'דוח "מכירות"'],
    // Before the first word.
    ['and NW-13 login page', 'login page'], ['NW-13 & NW-14: login page', 'login page'], ['for the login page', 'login page'], ['regarding the new login page', 'new login page'], ['1) login page 2) search', 'login page'], ['1. login page 2. search', 'login page'], ['1. login page\n2. search\n3. newsletter', 'login page'], ['1. מסך תשלומים 2. דוח מכירות', 'מסך תשלומים'], ['RE: login page', 'login page'],
    ['ו-NW-43 דוח מכירות', 'דוח מכירות'], ['ודוח מכירות', 'דוח מכירות'], ['על דוח מכירות', 'דוח מכירות'], ['לגבי ה-API של הספקים', 'ה-API של הספקים'],
    // With whom, after what or by whose wish it was done is not what it is.
    ['with Dana on the login page', 'login page'], ['after the demo: login page', 'login page'], ['עם דנה ועומר על דוח מכירות', 'דוח מכירות'], ['לפי האפיון, מסך תשלומים', 'מסך תשלומים'],
    ['according to the mail of Dana - login page', 'login page'], ['As agreed with Dana: login page', 'login page'], ['On the phone with Dana about the invoices', 'invoices'], ['At the customer: training on the dashboard', 'training on the dashboard'], ['לבקשת עומר: מחירון', 'מחירון'], ['בהמשך לדוח מכירות', 'דוח מכירות'],
    // A long comment ends with a whole part of it.
    ['Orders of the northern warehouse that were sent twice because the label printer lost its connection', 'Orders of the northern warehouse that were sent twice'], ['דוח מכירות של הסניף הצפוני שנשלח פעמיים כי המדפסת איבדה את החיבור לרשת', 'דוח מכירות של הסניף הצפוני שנשלח פעמיים']
  ]) expect([comment, nameOf(comment)]).toEqual([comment, [name]])
  // Here the same words and marks belong to the name.
  for (const name of [
    'log in', 'power on', 'on call schedule', 'to do list', 'search results before and after', 'to be tested: login page', 'C++ export', '27" screens', "customers' list", 'Plan A', 'without the login page',
    'דו"ח מע"מ', "מס' הזמנה", 'אבן דרך', 'סכום כולל', 'מסך תשלומים שלב ב', 'ללא ניוזלטר', 'ועדת רכש', 'מסך (חדש) לתשלומים'
  ]) expect(nameOf(name)).toEqual([name])
})

test('a ticket whose comments only say what is wrong has a short name', () => {
  for (const [comments, name] of [
    [['NW-62 timeout, found while checking the export'], 'NW-62 timeout'], [['NW-62: bug that Dana found in the demo'], 'NW-62: bug'], [['NW-62 bug, as discussed with Dana on Sunday morning'], 'NW-62 bug'], [['NW-62 not working, the customer called again'], 'NW-62 not working'], [['NW-62 not saved, Omer will check'], 'NW-62 not saved'],
    [['NW-62 תקלה, נמצאה בזמן בדיקת הייצוא'], 'NW-62 תקלה'], [['NW-62 תקלה שדנה מצאה בהדגמה'], 'NW-62 תקלה'], [['NW-62 לא עובד, הלקוח התקשר שוב'], 'NW-62 לא עובד'], [['NW-62 באג שדווח על ידי גלים'], 'NW-62 באג'],
    [['NW-62', 'NW-62 timeout, found while checking the export', 'NW-62 fixed'], 'NW-62 timeout'],
    // What it is about is a part of the name, wherever it stands.
    [['NW-62 timeout - login page'], 'timeout - login page'], [['NW-62 timeout, found in the login page'], 'timeout, found in the login page'], [['NW-62 תקלה - מסך תשלומים'], 'תקלה - מסך תשלומים'], [['NW-62 timeout, the customer cannot open the report'], 'timeout, the customer cannot open the report'], [['NW-62 fix, tests and deploy'], 'NW-62 fix, tests and deploy'],
    [['NW-62 timeout, found while checking the export', 'NW-62 login page loads again'], 'login page loads again']
  ] as [string[], string][]) expect([comments[0], named(at('Acme', 'BI', ...comments.map((comment, i): Line => [2 + i, comment])))]).toEqual([comments[0], [name]])
  // Also when only HRS knows the key. Without a ticket, all that was written says more.
  const wrong = 'timeout, found while checking the export'
  expect([named(at('Acme', 'BI', [2, wrong, { issueKey: 'NW-62' }])), named(at('Acme', 'BI', [2, wrong]))]).toEqual([['timeout'], [wrong]])
})

test('what is left out of a name comes back when it is all that tells two matters apart', () => {
  // The later one gets the longer name, so the earlier one keeps the name that the person knows.
  for (const [rows, names] of [
    [at('Acme', 'BI', [2, 'NW-12 login page'], [3, 'NW-13 login page as part of NW-12']), ['login page', 'NW-13 login page']],
    [at('Acme', 'BI', [2, 'NW-12 דוח מכירות (גרסה ראשונה'], [3, 'NW-13 דוח מכירות']), ['דוח מכירות', 'NW-13 דוח מכירות']],
    [[...at('Acme', 'BI', [2, 'login page']), ...at('Globex', 'Shop', [3, 'login page (blocked by NW-12)'])], ['login page', 'login page (blocked by NW-12)']],
    // Any other comment of the matter can do that, and a tag that is no word of a name.
    [[...at('Acme', 'BI', [2, 'with Dana on the login page']), ...at('Globex', 'Shop', [3, 'login page'], [4, 'login page - tests'])], ['login page', 'login page - tests']],
    [[...at('Acme', 'BI', [2, 'on the login page']), ...at('Globex', 'Shop', [3, 'login page #124'])], ['login page', 'login page #124']],
    [at('Acme', 'BI', [2, 'timeout, found while checking the export', { issueKey: 'NW-62' }], [3, 'timeout, the customer called again', { issueKey: 'NW-63' }]), ['timeout', 'timeout, the customer called again']]
  ] as [WorkRow[], string[]][]) expect(named(rows)).toEqual(names)
})

const plain: WorkRow[] = month.map(({ matter: _matter, ...row }) => row)
test('a month of a consultant with four customers falls into the matters that this person would name', () => {
  const all = lineage(plain), groups = new Map<number, Set<string>>()
  all.of.forEach((thread, i) => { if (thread >= 0) groups.set(thread, (groups.get(thread) ?? new Set()).add(month[i].matter)) })
  // Every thread is one matter, and every matter is one thread.
  expect([...groups.values()].filter(({ size }) => size > 1)).toEqual([])
  expect(all.threads).toHaveLength(new Set(month.map(({ matter }) => matter).filter(Boolean)).size)
  expect(month.filter((_, i) => all.of[i] < 0).map(({ comment }) => comment)).toEqual(['שוטף', 'שוטף'])
  expect(all.threads.map(({ name, series }) => (series ? `${name} (series)` : name))).toEqual([
    'דוח מכירות', 'Weekly status (series)', 'load fails on empty files', 'דיילי (series)', 'מסך חיפוש חדרים', 'מיפוי מקורות', 'Incremental load for orders', 'תקלה בתשלום באשראי', 'דשבורד הנהלה', 'טעינת טבלאות לקוחות',
    'late orders report', 'BigQuery costs', 'הרשאות למשתמשי BI', 'דוח תפוסה'
  ])
  expect(all.threads.reduce((sum, { minutes }) => sum + minutes, 0)).toBe(plain.reduce((sum, { minutes }, i) => sum + (all.of[i] < 0 ? 0 : minutes), 0))
})

test('the order of the rows does not matter, and a newer report moves nothing', () => {
  const told = (rows: WorkRow[], { threads }: Lineage) => threads.map(({ steps, ...thread }) => ({ ...thread, steps: steps.map(({ rows: places, ...step }) => ({ ...step, comments: places.map(i => rows[i].comment) })) }))
  const mixed = plain.map((row, i) => ({ row, i: (i * 31) % plain.length })).sort((a, b) => a.i - b.i).map(({ row }) => row)
  expect(told(mixed, lineage(mixed))).toEqual(told(plain, lineage(plain)))
  let before: Lineage = { threads: [], of: [] }, grown: WorkRow[] = []
  for (const date of [...new Set(plain.map(row => row.date))].sort()) {
    const rows = plain.filter(row => row.date <= date), now = lineage(rows), byId = new Map(told(rows, now).map(thread => [thread.id, thread]))
    for (const thread of told(grown, before)) {
      const same = byId.get(thread.id)!
      expect([thread.name, same.steps.slice(0, thread.steps.length), same.after]).toEqual([thread.name, thread.steps, thread.after])
      if (same.steps.length === thread.steps.length) expect(same).toEqual(thread)
    }
    before = now; grown = rows
  }
})

test('1,500 reports of a year are put together at once', () => {
  const heads = 'דוח מסך טעינת תקלה בדיקות report dashboard load screen export fix תיקון המשך'.split(' '), sounds = 'ba de ki lo mu na re so ti vu ga po'.split(' ')
  let seed = 7; const pick = <T,>(list: T[]) => list[(seed = (seed * 16807) % 2147483647) % list.length], word = (n: number) => sounds[n % 12] + sounds[(n * 7) % 11] + sounds[(n * 5) % 7] + 'nr'[n % 2]
  const rows: WorkRow[] = Array.from({ length: 1500 }, (_, i) => ({ date: new Date(Date.UTC(2026, 0, 1 + Math.floor(i / 4.2))).toISOString().slice(0, 10), customer: `Customer ${i % 6}`, project: `Project ${i % 9}`, task: 'Development', taskId: i % 6, minutes: 90, comment: `${pick(heads)} ${word(pick([...Array(500).keys()]))} ${word(pick([...Array(500).keys()]))}` }))
  const times = Array.from({ length: 5 }, () => { const from = performance.now(); lineage(rows); return performance.now() - from })
  // About 60 ms on an M3 Pro, and 100 ms the first time. The limit leaves room for a slow computer.
  expect(Math.min(...times)).toBeLessThan(600)
})
