import { customerRoutes, namesCustomer, suggestDraft, type Route } from './smartLog'
import { writeHours } from './smartHours'
import { entries, writeWeekdays } from './smartWeekdays'
import { cutNote, DEFAULT_WORK_NOTE, plainText } from './smartNote'
import { anchor, datedLine, EVERY_DAY, fullYears, HE_MONTHS, EN_MONTHS, openRange, scan, shift } from './smartPlan'
import { AND, ASKED, behindWork, DAY_WORD, EN, END_OF, EXCEPT, HE, hoursAhead, hoursFirst, hoursLast, LAST_DAY, leavesOut, monthRuns, nameAndHours, numbered, onlyName, OUT_NEXT, SOME_DAY, STARTS, timeIn, withoutOut } from './smartDayLists'
import { detectReportIntent } from './reportEditDraft'
import { FILLER, workWord } from './smartNames'
import { OTHER, readFill, readSeries, slashDays } from './smartSeries'
import { leaveRequest } from './smartAbsence'
import { EN_COUNTED, HE_COUNTED, parseSmartTime } from './smartTime'

// Words of the work that look like an instruction: the hours in "הערה: שיחה ב-10 בלילה", the clock in "9-12 פגישה עם דנה
// ב-14:00", the "without tests" of a week. While the sentence is read one word stands in for each of them, and what comes
// out has them back exactly as they were typed.

const CUE = String.raw`(?:(?:and\s+)?without|besides|skip(?:ping)?|but\s+not|apart\s+from|other\s+than|except|excluding|(?:ו?בלי|ו?ללא|לא\s+כולל|מלבד|למעט)(?!\p{L})|פרט\s+ל|ו?חוץ\s+מ)`
const WITHOUT = new RegExp(String.raw`(?<![\p{L}\p{N}])${CUE}[-־]?(?:\s*(?!\S*\d|${CUE})[^\s,.;]+)+`, 'giu')
// "except the 3rd": in front of a number there are no words of the work.
const isWork = (words: string) => words.replace(new RegExp('^' + CUE, 'iu'), '').split(/[\s-]+/).some(w => w.length > 1 && !/^(?:the|on|for|of|any|all|את|מה)$/iu.test(w))
const DAY = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:(?:${EN})s?|(?:${EN_MONTHS})|weekends?|week|month|days?|holidays?|(?:day\s+before\s+)?yesterday|today|tomorrow|[ולמבה]{0,2}(?:${HE}|${HE_MONTHS}|יום|ימים|ימי|סו(?:ף|פי)|שבוע|סופ["״]?ש|חודש|חג|חגים|אתמול|שלשום|היום|מחר|מחרתיים))(?![\p{L}\p{N}])`, 'iu')
const without = (words: string) => !DAY.test(words) && isWork(words)
const CLOCK = /(?<=\p{L}["'׳״]?\s)(?:(?:at|from|until|till)\s+|ב(?:שעה\s+)?[-־]?\s*|מ[-־]?\s*|עד\s+)?\d{1,2}:\d{2}(?!\s*[-–—]|[\d:])/giu
// "last week's report", "prep for tomorrow's meeting": a day or a week that something of the work belongs to.
const OWNED = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:(?:this|last|next|previous)\s+(?:week|month|quarter|year)|yesterday|today|tomorrow|${EN})['’]s(?=\s+\p{L})`, 'giu')
const NEXT = /(?:^|\s)(?:and|then|also|plus|ו?אז|ו?גם|ועוד)\s*$/iu

const NAMES = 'Sun(?:day)?|Mon(?:day)?|Tue(?:s(?:day)?)?|Wed(?:nesday)?|Thu(?:r(?:s(?:day)?)?)?|Fri(?:day)?|Sat(?:urday)?', NAMES_HE = 'ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת'
const ONE_L = String.raw`(?<![\p{L}\p{N}@#$/.:-])`, ONE_R = String.raw`(?![\p{L}\p{N}]|[-./:]\d)`, MARK = String.raw`(?:(?:של|for|of|from|since|at|to|by|on|until|till|through|thru|עד|לקראת)\s+)?`
const A_DAY = String.raw`(?:[למבהש]{0,2}[-־]?(?:היום|אתמול|שלשום|מחר|מחרתיים)|(?:today|yesterday|tomorrow)(?:['’]s)?|(?:this|next|last)\s+(?:week|month|${NAMES})(?:['’]s)?|[למבה]{0,2}(?:שבוע|חודש|שנה)\s+(?:הבאה?|שעברה?|הקודמת|הקודם)|ה(?:שבוע|חודש)|מ?תחילת\s+ה(?:שבוע|חודש|שנה)|[לב]?יום\s+(?:${NAMES_HE}|[א-ו]['׳]?)(?:\s+(?:הבא|שעבר))?|(?:${NAMES})(?:['’]s)?|[למבה]{0,2}[-־]?\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?|(?:${EN_MONTHS})\s+\d{1,2}(?:st|nd|rd|th)?|(?:the\s+)?\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:${EN_MONTHS})|\d{1,2}\s+[לב]?(?:חודש|${HE_MONTHS}))`
// "ראשון עד חמישי שבוע שעבר": a weekday without "יום".
const JUST_NAMED = String.raw`(?<!\p{L})ו?[לבמ]?[-־]?(?:${NAMES_HE}|[א-ו]['׳])(?!\p{L})`
const A_CLOCK = String.raw`(?:[למבה]{1,2}[-־]?\s?)?\d{1,2}(?::\d{2})?(?:\s?(?:am|pm)|\s+(?:בבוקר|בצהריים|בערב|בלילה|אחה"צ))?`
const A_SHARE = String.raw`[למבה]{0,2}[-־]?\d+(?:\.\d+)?\s*(?:%|percent|אחוז(?:ים)?)`
const A_COUNT = String.raw`[למבה]{0,2}[-־]?(?:\d{1,3}|two|three|four|five|six|שני|שתי|שלוש|שלושה|ארבע|ארבעה|חמש|חמישה)(?=\s+(?:[א-ת]+(?:ים|ות)|(?!hours|hrs|minutes|mins)[a-z]{3,}s|${HE_COUNTED}|${EN_COUNTED})(?![\p{L}\p{N}]))`
// "הכנה לדמו של מחר", "prep for tomorrow": the day belongs to the word in front of it.
const OF_DAY = /(?<=\p{L}{2,}\s+)(?:(?:של|for|of)\s+(?:היום|אתמול|שלשום|מחר|מחרתיים|today|yesterday|tomorrow|לפני\s+(?:יומיים|(?:\S+\s+)?(?:יום|ימים|שבוע(?:יים|ות)?|חודש(?:יים|ים)?))|(?:an?|one|two|three|\d{1,2})\s+(?:days?|weeks?|months?)\s+ago))(?![\p{L}\p{N}'’])/giu
// "תכנון עד סוף החודש", "end of month report": no period of the report.
const ITS_PERIOD = String.raw`[לב]?ה?סוף\s+(?:ה?(?:שבוע|חודש|שנה)|(?:חודש\s+)?(?:${HE_MONTHS}))|(?:the\s+)?end\s+of\s+(?:(?:the|this)\s+)?(?:week|month|year|${EN_MONTHS})`
// "הכנה לפגישה ביום רביעי", "prep for the Wednesday demo", "9-12 הבאג של אתמול": the day of what is prepared, summed up or worked on is not the day of
// the report. "אפיון ביום רביעי" and "design on Sunday" can be both, so they are not decided here.
const PREP = String.raw`הכנ(?:ה|ת|תי|ות)|להכין|מכינה?|היערכות|תיאום|תיאמתי|לתאם|קביע[הת]|לקבוע|זימון|לזמן|prep(?:s|ped|ping)?|prepar\w+|schedul(?:e|ing)|arrang(?:e|ing)`
const CUES = new RegExp(String.raw`(?<!\p{L})[והלמב]{0,2}(?:(${PREP})|תכנון|planning|סיכו?ם|סיכמתי|השלמ[א-ת]*|המשך|לקחים|follow(?:ed|ing|s)?(?:[\s-]+up)?|notes?|summary|recap|minutes)(?!\p{L})([^,;\d]*)$`, 'iu')
const OF = String.raw`(?:של|for|of)\s+(?:the\s+)?`, ABOUT = String.raw`(?:before|after|לקראת|לפני|אחרי)\s+(?:the\s+)?`, REPORT = /(?<!\p{L})(?:reports?|דו["״]?ח(?:ות)?)\s*$/iu
const A_DATE = String.raw`(?:\d{1,2}[./]\d{1,2}|\d{1,2}\s+(?:[בל]?(?:${HE_MONTHS})|[לב]חודש)|(?:${EN_MONTHS})\s+\d{1,2}(?:st|nd|rd|th)?|\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:${EN_MONTHS}))`
const ITS_DAY = new RegExp(String.raw`(?<![\p{L}\p{N}])(${OF}|${ABOUT}|ב(?=יום)|on\s+|the\s+)?(?:(${EN})|(יום\s+(?:${HE}|[א-ו]['׳]?)|(?<=(?:של|לקראת|לפני|אחרי)\s+)(?:${HE}))|(yesterday|אתמול|שלשום)|(ה?שבוע\s+(?:שעבר|הקודם|האחרון|הבא)|(?:last|previous|next)\s+week)|(ל[-־]?\s?(?:ה[-־]?\s?)?)?(?:ב[-־]?\s?|(?<=ל[-־]?\s?(?:ה[-־]?\s?)?|(?<!\p{L})(?:on|of|for|the|של)\s+(?:ה[-־]?\s?)?))(${A_DATE})|tomorrow|מחר(?:תיים)?)(?![\p{L}\p{N}'’׳]|[./]\d)`, 'giu')
// "Dec 30 and Dec 31", "ב-30/12 וב-31/12": one of several days.
const MORE_DAYS = new RegExp(String.raw`^${AND}(?:(?:on|for)\s+|the\s+|[לב][-־]?\s?)*(?:ה[-־]?\s?)?(?:${A_DATE}|\d{1,2}(?:st|nd|rd|th)?(?![\p{L}\d:.]|\s*(?:[-–—]|to\b|until\b|till\b|עד)\s*\d|\s*(?:שע|דק|h(?:ou)?rs?\b|h\b|min|%)))`, 'iu'), DAYS_BEFORE = new RegExp(A_DATE + AND + '$', 'iu')
const ONE_MORE = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${A_DATE}|(?:on|the)\s+\d|ב[-־]?\s?\d)`, 'iu')
const several = (lead: string, rest: string, today: string) => { const field = withoutOut(rest, today).split(/[,;]/)[0]; return MORE_DAYS.test(rest) || DAYS_BEFORE.test(lead) || SOME_DAY.test(field) || ONE_MORE.test(field) }
// "from Dec 13 to Dec 24 …" has its end, so what follows is no end of it. "from Dec 13 …" and "every day …" still wait for one.
export const wholeRun = (said: string, today: string, routes: Route[]) => [said, numbered(monthRuns(said, today, routes), today, routes)].some(s => scan(s.replace(/(\d)\.(\d)/g, '$1/$2'), today).scopes.length > 0 || !!openRange(slashDays(s, today), today)?.to)
const openRun = (work: string, lead: string, today: string, routes: Route[]) => !wholeRun(lead, today, routes) && (work.search(EVERY_DAY) >= 0 || STARTS.test(withoutOut(writeHours(work), today)) || !!openRange(slashDays(work, today), today) || wholeRun(work, today, routes))
// A word right behind "Wednesday" makes it the Wednesday of something, unless hours or another field begin there.
const ITS_NOUN = /^\s+(?!(?:at|from|until|till|to|with|for|and|then|also|the|via|morning|noon|afternoon|evening|night)(?![a-z]))([a-z]{3,})/iu
function holdDay(work: string, today: string, routes: Route[], hold: (words: string) => string): string {
  const out = leavesOut(work, today)
  return work.replace(ITS_DAY, (all: string, link = '', en?: string, he?: string, past?: string, week?: string, to?: string, date?: string, ...m: unknown[]) => {
    const at = m.find(x => typeof x === 'number') as number, lead = work.slice(0, at), rest = work.slice(at + all.length), cue = CUES.exec(lead), between = cue?.[2] ?? ''
    if (out(at) || EXCEPT.test(lead)) return all
    const named = en ?? he, ahead = !!date && !several(lead, rest, today) && !openRun(work, lead, today, routes) && (anchor(date.replace(/\s+of\s+/i, ' '), today) ?? '') > today
    // "slides for Dec 30" are made before that day, "report for Dec 20" is the day of the report.
    const tied = ((!date || ahead) && (!!to || new RegExp('^' + OF, 'iu').test(link))) || (!!(named ?? week) && new RegExp('^' + ABOUT, 'iu').test(link))
    if (tied && behindWork(lead, today, routes)) return hold(all)
    // "9-12 סיכום שבוע שעבר", "9-12 report for last week"
    if (week) return hoursAhead(lead, today) && (tied || /^ה?ש/.test(week)) && ((cue && !between.trim()) || REPORT.test(lead)) ? hold(all) : all
    // "סיכום הפגישות של אתמול": without hours the day is all that is asked for.
    if (!cue || (!named && !/\d/.test(work))) return all
    if (past || tied) return tied && !(past && /^for\s/iu.test(link)) ? hold(all) : all
    const noun = (en || date) && ITS_NOUN.exec(rest)?.[1], thing = between.replace(new RegExp(OF + '|' + ABOUT + '|(?<![a-z])the\\s', 'giu'), ' ')
    if (en && noun && !namesCustomer(noun, routes)) return hold(all)
    // What is prepared stands between the two, and the hours are not right behind the day. A date that is over can be the day of the report.
    return cue[1] && /\p{L}{2,}/u.test(thing + (noun || '')) && !namesCustomer(`${thing} ${noun || ''}`, routes) && (named || (hoursAhead(lead, today) && (!date || ahead))) &&
      !hoursFirst(hoursAhead(lead, today) ? rest.split(/[,;]/)[0] : rest, today) && !nameAndHours(rest.split(/[,;]/)[0], today, routes) ? hold(all) : all
  })
}

// "9-12 פגישה של שעה עם דנה", "Acme 9-12 including a one hour meeting": beside full hours a length can belong to a word of the work. A bare one at
// the end ("9-12 אפיון 4 שעות") contradicts the hours, one behind a comma or an "and" can be another report, and a break is no work.
const SOME = String.raw`(?:\d{1,2}(?:[.,]\d{1,2})?|one|two|three|four|five|six|seven|eight|nine|ten|אחת|שתי|שלוש|ארבע|חמש|שש|שבע|שמונה|תשע|עשר|עשרים|שלושים|ארבעים|חמישים)`
const LENGTH = new RegExp(String.raw`(?<![\p{L}\p{N}.,:/-])(?:(?:חצי|רבע)\s+שעה|(?:שעה(?:\s+אחת)?|שעתיים)(?:\s+ו(?:חצי|רבע))?|half\s+an\s+hour|${SOME}[\s-]*(?:שעות(?:\s+ו(?:חצי|רבע))?|דקות|דק['׳]?|hours?(?:\s+and\s+a\s+(?:half|quarter))?|hrs?|h|minutes?|mins?|m))(?![\p{L}\p{N}])`, 'giu')
const PAUSE = String.raw`(?<!\p{L})(?:[ולבמ]?ה?(?:הפסק(?:ה|ת|ות)|ארוח(?:ה|ת))|ב?ניכוי|מינוס|פחות(?!\s+מ)|הורדתי|להוריד|minus|less(?!\s+than)|breaks?(?!\s+(?:down|into|even|through))|pause|lunch(?!\s+(?:meeting|talk|session)))(?!\p{L})`
export const NO_WORK = new RegExp(PAUSE + String.raw`|סה["״”']?כ|(?<!\p{L})(?:סך|נטו|ברוטו|רק|בפועל|total|overall|net|gross|only|actual(?:ly)?)(?!\p{L})`, 'iu')
const EACH_DAY = /^\s*(?:each|every|per|an?|daily|ל?כל|ליום|ביום)(?!\p{L})/iu
const JOINED = /[+&]|(?<!\p{L})(?:and|then|also|plus|ו?אז|ו?עוד|ו?גם)(?!\p{L})|(?<!\p{L})ו[-־]?(?=[\p{L}\d])/iu
export const WITHIN = /(?<!\p{L})(?:כולל|מתוכ[םן]|including|incl\.?|of\s+which)\s+(?:an?\s+)?(?:\p{L}+\s+(?:של\s+|of\s+)?)?$/iu
export const OWN_LENGTH = /(?:של|בת|בן|באורך|of|(lasting|lasted|took|שנמשכ[א-ת]*|שארכ[א-ת]*|שלקח[א-ת]*))\s+$/iu
const ITS_LENGTH = /(?<!\p{L})(?:ה?(?:משך|זמן|אורך)|duration|length|time)(?!\p{L})/giu
// Words of the work, not only the customer or those of a request.
const isText = (words: string, today: string, routes: Route[]) => { const said = words.replace(ASKED, ' ').replace(ITS_LENGTH, ' '); return /\p{L}{2,}/u.test(said) && !onlyName(said, today, routes) }
function holdLength(work: string, today: string, routes: Route[], hold: (words: string) => string): string {
  if (new RegExp(NO_WORK, 'iu').test(work)) return work
  // "worked for 2 hours on design" and "עבודה של שעתיים" are the length of the report.
  return work.replace(LENGTH, (all: string, ...m: unknown[]) => {
    const at = m.find(x => typeof x === 'number') as number, fields = work.slice(0, at).split(/[,;]/), behind = work.slice(at + all.length).split(/[,;]/)[0]
    const front = /\D*$/.exec(fields[fields.length - 1])![0], within = WITHIN.test(front), before = (fields[fields.length - 2] ?? '').replace(DAY_WORD, ' ')
    // The hours of the report stand in the same part, whatever its day is, or alone in front of the comma: "Acme 9-12, meeting of one hour with Dana".
    const t = timeIn(writeHours((fields.slice(within || nameAndHours(before, today, routes) ? -2 : -1).join(' ') + ' ' + behind).replace(LENGTH, ' ')), today), own = parseSmartTime(writeHours(all), today)
    if (!t.from || !t.to || t.fullDay || own.durationMinutes === t.durationMinutes || (JOINED.test(front) && !within) || EACH_DAY.test(behind)) return all
    // "9-12 הדרכה של 5 שעות" does not fit, "9-12 הכנת הדרכה של 5 שעות" and "an outage that lasted 5 hours" do.
    const fits = own.durationMinutes! < t.durationMinutes!, its = OWN_LENGTH.exec(front)
    return (its && isText(front.slice(0, its.index), today, routes) && (fits || its[1] || CUES.test(front))) || (fits && isText(behind.replace(/\d.*$/u, ''), today, routes) && (within || isText(front, today, routes))) ? hold(all) : all
  })
}

const GATHERED = /פגישות|ישיבות|meetings/iu
// "planning until Dec 31", "invoices before 24/12": the end of what is worked on is never the day of the report. "design Dec 20 until Dec 31" is a run.
const ITS_LAST = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:ו?עד(?:\s+ל[-־]?)?\s*|(?:until|till|through|up\s+to|by|before|after)\s+|(?:לפני|אחרי|לקראת)\s+)${LAST_DAY}(?!\s*(?:שע|דק|h(?:ou)?rs?\b|h\b|min))`, 'giu')
const DAY_LAST = new RegExp(String.raw`(?:${DAY_WORD.source}|(?<![\p{L}\p{N}])(?:${A_DATE}|day|יום|(?:from|since)\s+(?:the\s+)?\d{1,2}(?:st|nd|rd|th)?|ו?מ(?:אז\s+)?[-־]?\s?ה[-־]?\s?\d{1,2}))[\s,]*$`, 'iu')
function holdLast(work: string, today: string, routes: Route[], hold: (words: string) => string): string {
  if (work.search(ITS_LAST) < 0) return work
  // A request for gaps, meetings or copies needs the day itself.
  const plain = work.replace(ITS_LAST, ' '), t = parseSmartTime(plain, today), timed = !!t.from || t.durationMinutes !== null || t.fullDay
  if (readFill(work, today) || (!timed && (GATHERED.test(plain) || !customerRoutes(plain, routes).length)) || (!(t.from && t.to) && OTHER.test(plain))) return work
  const out = leavesOut(work, today)
  return work.replace(ITS_LAST, (all: string, _: string | undefined, date: string | undefined, ...m: unknown[]) => {
    const at = m.find(x => typeof x === 'number') as number, lead = work.slice(0, at), said = writeHours(lead).split(/[,;]/).pop()!, words = said.replace(DAY_WORD, ' ').replace(new RegExp(A_DATE, 'giu'), ' ')
    if (out(at) || DAY_LAST.test(lead) || several(lead, work.slice(at + all.length), today) || openRun(work, lead, today, routes) || (date && !anchor(fullYears(date, today).replace('.', '/').replace(/\s+of\s+/i, ' '), today))) return all
    return isText(words, today, routes) && !hoursLast(said, today) && !nameAndHours(words, today, routes) ? hold(all) : all
  })
}

// "9-17 with a 30 min break", "9-17 הפסקה 12-13": a report has one start and one end, so the break would be logged as work.
const SPAN = String.raw`(?:(?:from|between|at|בין)\s+|מ[-־]?\s?)?\d{1,2}(?::\d{2})?\s*(?:[-–—]|(?:to|until|till|and|עד)\s|\sל[-־]?)\s*\d{1,2}(?::\d{2})?(?![\p{L}\p{N}:./])`
const SOME_TIME = String.raw`(?:${LENGTH.source}|(?<!\p{L})(?:half\s+(?:an?\s+)?|quarter\s+(?:of\s+an?\s+)?|an?\s+)?hour(?!\p{L}))`
const BREAK = new RegExp(String.raw`${SOME_TIME}(?:\s+\p{L}+){0,2}?\s+${PAUSE}|${PAUSE}(?:\s+\p{L}+){0,2}?\s+(?:${SOME_TIME}|${SPAN})`, 'iu')
export function takesBreak(typed: string, today: string) {
  const time = (s: string) => timeIn(writeHours(s), today)
  return typed.split('\n').some(line => {
    const { body } = cutNote(line)
    return BREAK.test(body) && detectReportIntent(body, today).kind === 'create' && [...body.matchAll(new RegExp(BREAK, 'giu'))].some(said => {
      const parts = entries(body.slice(0, said.index) + '\u0002' + body.slice(said.index! + said[0].length), today).map(part => ({ own: part.includes('\u0002'), ...time(part.replace('\u0002', ' ')) }))
      const at = parts.findIndex(part => part.own), part = parts[at], off = time(said[0]), inside = (t: (typeof parts)[number]) => !!t.from && !!t.to && t.from <= off.from! && off.to! <= t.to
      // "9-17, הפסקה 12-13" is one in the middle of the hours before it. "9-12, הפסקה 12-13, 13-17" leaves it out already, and "8 hours including breaks" are all.
      if (off.from) return parts.slice(0, at + 1).some(inside)
      return (part.durationMinutes !== null || !!part.fullDay) && part.durationMinutes !== off.durationMinutes
    })
  })
}

function holdWork(work: string, today: string, routes: Route[], hold: (words: string) => string): string {
  const read = (s: string) => { const d = writeWeekdays(writeHours(s), today, routes, 0); if ('question' in d) return null; const l = datedLine(d.text, today, routes); return l.unread ? null : l.line }
  let at = 0, day = false, clocked = false, full = false, open: Route[] = []
  for (const m of work.matchAll(/\S+/gu)) {
    const end = m.index! + m[0].length
    if (end >= work.length) break
    const l = read(work.slice(0, end)), t = l === null ? null : suggestDraft(l, today, routes)
    if (t && (t.match || t.customerName) && ((t.from && t.to) || (!t.from && !t.to && t.durationMinutes != null)) && !t.warnings.length && t.comment === DEFAULT_WORK_NOTE) { at = end; day = !!parseSmartTime(l!, today).date; clocked = !!t.from; full = !!t.fullDay; open = t.match ? [] : routes.filter(r => r.customerName === t.customerName) }
  }
  if (!at) return work
  const lead = work.slice(0, at), rest = work.slice(at)
  // The task is still open: a number or a day can be part of its name, and "50% design, 50% tests" splits the hours between two of them.
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [], names = new Set(open.flatMap(r => [...words(r.projectName), ...words(r.name)]))
  const named = words(rest).some(w => w.length > 2 && names.has(w))
  if (!day) { const plain = rest.replace(OF_DAY, ' '), l = read(plain); if (l === null || l !== writeHours(plain) || parseSmartTime(l, today).date) return work }
  if (scan(lead, today).scopes.length || !/^[\s,.:–—-]*(?:\d+(?:\.\d+)?\s*%\s+)?\S*\p{L}{2,}/u.test(rest)) return work
  if (/(?<![\p{L}\p{N}])(?:actually|sorry|i\s+mean|same|ditto|repeat|except|excluding|besides|without|instead|rest|remain\w*|בעצם|סליחה|טעיתי|אותו\s+דבר|כנ["״]ל|חוץ|למעט|מלבד|במקום|השאר|היתר|יתרת)(?![\p{L}\p{N}])/iu.test(rest)) return work
  const r = parseSmartTime(writeHours(rest), today)
  if ((r.from && r.to && !/(?:from|מ[-־]?\s?)\s*\d+\s*(?:%|to\s+\d+\s*%|ל[-־]?\d+)/iu.test(rest)) || r.durationMinutes !== null || r.fullDay || namesCustomer(rest, routes)) return work
  // "9-17 החודש ללא ה-15", "… לא עבדתי ב-15": a day that a run leaves out is no word of the work.
  const left = leavesOut(work, today), out = left() && (/(?:week|month|שבוע|חודש)/iu.test(work) || wholeRun(withoutOut(work, today), today, routes)) ? left : () => false
  const kinds = [...(named ? [] : [A_SHARE, A_COUNT, clocked ? A_CLOCK : String.raw`(?<=(?<![\p{L}])(?:של|of)\s+)` + A_CLOCK]), ITS_PERIOD, ...(day ? [A_DAY] : [OF_DAY.source])]
  return lead + rest.replace(new RegExp(ONE_L + '(?:' + MARK + '(?:' + kinds.reverse().join('|') + '))' + ONE_R, 'giu'), (m: string, ix: number) => {
    // "כל היום משעה 10": the first hour of that day.
    const front = full ? rest.slice(0, ix).replace(/(?<!\p{L})[במל]?שעה\s+$/u, '') : rest.slice(0, ix)
    if (words(m).some(w => names.has(w)) || (/\D/.test(m) && out(at + ix))) return m
    // "9-17 ב-1/12 ומ-6/12 עד 8/12": days and what joins them are no words of the work.
    if (!/\p{L}{2,}/u.test(front.replace(new RegExp(A_DAY + '|' + JUST_NAMED, 'giu'), ' ').replace(/(?<!\p{L})(?:and|also|then|plus|from|on|to|until|till|ו?גם|ו?אז|ו?עד|ו?[במל])(?!\p{L})/giu, ' ')) && !new RegExp('^' + MARK + '(?:' + A_SHARE + '|' + A_COUNT + '|(?:' + ITS_PERIOD + ')\\s+\\p{L}{2,})', 'iu').test(rest.slice(ix))) return m
    if (/(?:[,;+&/]|(?<![\p{L}\p{N}])(?:ו|and|also|then|plus|גם|וגם|אז))\s*$/iu.test(front) && new RegExp('^' + MARK + A_DAY + ONE_R, 'iu').test(rest.slice(ix))) return m
    return hold(m)
  })
}

// "9-12 המשך מאתמול", "notes from the 20th": an open start right behind words of the work belongs to them. Only behind the
// customer or the hours, after a comma, or with an end or a repeat it begins a run of days.
const TH = '(?:st|nd|rd|th)', D_M = String.raw`\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?`
export const SINCE_EN = String.raw`(?:from|since)\s+(?:(?:the\s+)?day\s+before\s+yesterday|yesterday|today|(?:this|last|previous)\s+(?:week|month|quarter|year|${NAMES})|(?:${NAMES})|(?:the\s+)?(?:start|beginning)\s+of\s+(?:(?:the|this|last)\s+)?(?:week|month|quarter|year|${EN_MONTHS})|${D_M}|\d{4}-\d{1,2}-\d{1,2}|(?:${EN_MONTHS})\s+\d{1,2}${TH}?|(?:the\s+)?\d{1,2}(?:${TH}?\s+(?:of\s+)?(?:${EN_MONTHS})|${TH}(?:\s+of\s+(?:the|this|last)\s+month)?)|(?:\d{1,2}|a|one|two|three|four|five|six)\s+(?:days?|weeks?)\s+ago)(?:\s+(?:morning|noon|afternoon|evening|night))?`
export const SINCE_HE = String.raw`ו?מ(?:אז\s+|תאריך\s+|יום\s+)?[-־]?\s?(?:אתמול|שלשום|היום|(?:ה[-־]?\s?)?(?:${D_M}|\d{1,2}\s+[לב]?(?:חודש|${HE_MONTHS}))|ה[-־]?\s?\d{1,2}|ה?ראשון\s+[לב]חודש|תחילת\s+(?:ה(?:שבוע|חודש|רבעון|שנה)|${HE_MONTHS})|ה?(?:שבוע|חודש)\s+(?:שעבר|הקודם|האחרון)|ה(?:שבוע|חודש)|יום\s+(?:${NAMES_HE}|[א-ו]['׳]?)(?:\s+(?:שעבר|הקודם|האחרון))?|לפני\s+(?:יומיים|שבוע(?:יים)?|חודש))(?:\s+(?:בבוקר|בצהריים|אחר\s+הצהריים|בערב|בלילה))?`
export const ITS_END = String.raw`\s*(?:[-–—]|(?:to|until|till|through|thru|up\s+to|ו?עד)\s)\s*(?:the\s+|[הל][-־]?\s?)?(?:\d|(?:now|end|today|yesterday|tomorrow|this|last|next|${NAMES}|${EN_MONTHS})(?![a-z])|(?:ה?יום|אתמול|שלשום|מחר|עכשיו|כה|כעת|סוף|עצם|שבוע|חודש|${NAMES_HE}|${HE_MONTHS})(?!\p{L}))`
// "data from the start of November until the end of November": an end that untilEnd did not take is one of them, too.
const SINCE = new RegExp(String.raw`(?<![\p{L}\p{N}])(?<!(?:starting|beginning|effective|except|החל|חוץ)\s+)(?:${SINCE_EN}|${SINCE_HE})(?:\s+${END_OF.source})?${ONE_R}(?!(?:\s+(?:[לב]?(?:חודש|${HE_MONTHS})|(?:of\s+)?(?:${EN_MONTHS})|of\s+(?:the|this|last)\s+month))?${ITS_END})`, 'giu')
// "8 שעות ביום מתחילת החודש", "8 hours per day since Dec 13": hours for each day need the days themselves.
export const PER_DAY = new RegExp(LENGTH.source + String.raw`\s*(?:(?:each|every|per|an?)\s+(?:work(?:ing)?\s*)?day|daily|ב?כל\s+יום|[בל]יום(?!\s+(?:${HE}|[א-ו]['׳]?)(?!\p{L})))(?!\p{L})`, 'iu')
const COPIED = new RegExp(`(?:${OTHER.source})\\p{L}*`, 'giu')
// "3 שעות ביום מתחילת החודש", "3 hours per day since Dec 13"
const FOR_EACH_DAY = /(?<!\p{L})(?:(?:an?|per|each|every)\s+day|daily|(?:[בל]|ב?כל\s+|מ?ידי\s+)יום)(?!\p{L})/giu
const FOLLOWS = /follow|continu|carr(?:y|ied)|notes?|summary|leftovers?|המשך|המשכתי|השלמ|סיכו?מ/iu
const quiet = new Set(FILLER.split(' '))
function holdSince(work: string, today: string, routes: Route[], hold: (words: string) => string): string {
  if (work.search(SINCE) < 0 || PER_DAY.test(work) || detectReportIntent(work, today).kind !== 'create' || leaveRequest(work)) return work
  const plain = work.replace(SINCE, ' '), t = parseSmartTime(plain, today), timed = !!t.from || t.durationMinutes !== null || t.fullDay
  const known = customerRoutes(plain, routes)[0]?.customerName ?? suggestDraft(plain, today, routes).match?.customerName
  // Repeats, gaps, meetings and copies need the day themselves, unless other days are named. Those to leave out are none.
  const whole = wholeRun(withoutOut(monthRuns(plain, today, routes), today), today, routes)
  if (!whole) {
    const ranged = scan(work, today)
    if (ranged.every || ranged.filter === 2 || openRange(slashDays(work, today), today)?.to || readFill(work, today) || readSeries(plain, today, routes)) return work
    if (!timed && GATHERED.test(plain) || !(known && t.from && t.to) && OTHER.test(plain)) return work
  }
  const out = leavesOut(work, today)
  return work.replace(SINCE, (all: string, ...m) => {
    const at = m.find(x => typeof x === 'number') as number, day = /\d{1,2}[./]\d{1,2}(?![./\d])/.exec(all)?.[0], end = at + all.length
    // "from the 13th except the 15th" is a run of the report, unless it has one already.
    if (out(at) || (!whole && OUT_NEXT.test(work.slice(end))) || (day && !anchor(day, today))) return all
    // What stands in front of it in its own part of the sentence, back to the hours or a day.
    const field = work.slice(0, at).split(/[,;]/).pop()!, parts = [...field.matchAll(/\S+/g)].map(part => part.index!)
    let from = field.length
    for (const ix of [...parts].reverse()) {
      const x = parseSmartTime(writeHours(field.slice(ix)), today)
      if (x.from || x.to || x.date || x.fullDay || x.durationMinutes !== null || x.warnings.length) break
      from = ix
    }
    from += /^(?:(?:ו?עד|to|until|till|and)\s+|ל[-־]?)?\d{1,2}(?::\d{2})?\s+(?=\p{L})/iu.exec(field.slice(from))?.[0].length ?? 0
    const words = field.slice(from), said = words.replace(FOR_EACH_DAY, ' ').replace(ASKED, ' ').replace(COPIED, ' '), lead = work.slice(0, at - words.length)
    if (!/\p{L}{2,}/u.test(said) || onlyName(said, today, routes)) return all
    // Alone they can be a customer that nobody knows here.
    if (!known) return /\p{L}{2,}/u.test(lead.replace(ASKED, ' ')) || FOLLOWS.test(said) || (said.match(/\p{L}{2,}/gu) ?? []).some(w => workWord(w) && !quiet.has(w.toLowerCase())) ? hold(all) : all
    if (onlyName(known + ' ' + said, today, routes)) return all
    // "אפיון גלים מ-20.12 9-17": right behind the customer, with no hours before it, it is the start.
    const customer = parts.filter(ix => ix >= from).slice(-4).some(ix => namesCustomer(field.slice(ix), routes) && onlyName(field.slice(ix), today, routes) && !namesCustomer(work.slice(0, at - field.length + ix) + ' ' + work.slice(at + all.length), routes))
    const x = parseSmartTime(writeHours(lead), today)
    return customer && !x.from && !x.to && !x.fullDay && x.durationMinutes === null ? all : hold(all)
  })
}

// "upgrade from 3.11 to 3.12", "move the demo from 3.12 to 10.12": the two ends of a change are no days of the report.
const CHANGED = new RegExp(String.raw`((?<!\p{L})(?:(?:upgrad|migrat|bump|postpon|reschedul)[a-z]*|versions?|mov(?:e|es|ed|ing)|shift(?:s|ed|ing)?|[בהול]{0,2}(?:שדרוג|שדרג|גרס(?:ה|ת|אות)|מיגרצי(?:ה|ית)|העבר(?:ה|ת)|העביר|הזז(?:ה|ת)|הזיז|דחי(?:יה|ית)|דחות|הקדמ(?:ה|ת)|הקדים))(?:\s+(?!from\s)\p{L}[\p{L}\p{N}'"׳״-]*){0,3}\s+)((?:from\s+|מ[-־]?\s?)?\d{1,2}\.\d{1,2}(?:\s*(?:[-–—]>?|→)\s*|\s+(?:to|until|till|ו?עד)\s+|\s+ל[-־]?\s?)\d{1,2}\.\d{1,2})(?![\d./])`, 'giu')
// "move the demo from Dec 3 to Dec 10": whether these are the days of the report is asked, unless the hours are for each day.
const AN_END = String.raw`(?:(?:the\s+)?(?:\d{1,2}/\d{1,2}(?:/\d{2,4})?|(?:${EN_MONTHS})\s+\d{1,2}(?:st|nd|rd|th)?|\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?(?:${EN_MONTHS})|\d{1,2}\s+[בל]?(?:${HE_MONTHS})))(?![\p{L}\d/])`
const MOVES = new RegExp(String.raw`((?<!\p{L})(?:(?:postpon|reschedul)[a-z]*|mov(?:e|es|ed|ing)|shift(?:s|ed|ing)?|[בהול]{0,2}(?:העבר(?:ה|ת)|העביר|הזז(?:ה|ת)|הזיז|דחי(?:יה|ית)|דחות|הקדמ(?:ה|ת)|הקדים))(?:\s+(?!from\s|qnote)\p{L}[\p{L}\p{N}'"׳״-]*){0,3}\s+)((?:from\s+|מ[-־]?\s?)${AN_END}(?:\s*[-–—]\s*|\s+(?:to|until|till|ו?עד)\s+|\s+ל[-־]?\s?)${AN_END})`, 'giu')
/** "from the 14th until today" is written with both dates by now. Nothing is moved to a day that is over: these are days of the report. */
const UNTIL_NOW = (ends: string, today: string) => [today, shift(today, -1)].some(day => ends.endsWith(day.split('-').reverse().join('/')))
export function holdWords(typed: string, today: string, routes: Route[]) {
  const kept: string[] = [], word = (i: number) => 'qnote' + 'abcdefghijklmnopqrstuvwxyz'[i] + 'q'
  const hold = (words: string) => (kept.length > 25 ? words : (kept.push(words), word(kept.length - 1)))
  const text = plainText(typed).split('\n').map(line => {
    const { body, note } = cutNote(line), t = parseSmartTime(note, today)
    const plain = !/\d/.test(note) && !t.date && !t.from && !t.to && t.durationMinutes === null && !t.warnings.length && !(note.match(WITHOUT) ?? []).some(without)
    // The customer can stand in the note alone.
    const b = parseSmartTime(body, today), timed = !!b.from || !!b.to || b.durationMinutes !== null || b.fullDay || scan(body, today).scopes.length > 0
    const own = !note || plain || (!timed && !t.warnings.length && ((t.from && t.to) || t.durationMinutes !== null)) || (namesCustomer(note, routes) && !namesCustomer(body, routes)) ? line.slice(body.length) : null
    let work = detectReportIntent(body, today).kind === 'create' ? body.replace(OWNED, words => hold(words)).replace(CHANGED, (_all: string, lead: string, ends: string) => lead + hold(ends)) : body
    if (work !== body || detectReportIntent(body, today).kind === 'create') work = PER_DAY.test(body) ? work : work.replace(MOVES, (all: string, lead: string, ends: string) => (UNTIL_NOW(ends, today) ? all : lead + hold(ends)))
    if (scan(body, today).scopes.length || /(?:week|month|שבוע|חודש)/iu.test(body)) { const out = leavesOut(work, today); work = work.replace(WITHOUT, (words, at: number) => (without(words) && !out(at) ? hold(words) : words)) }
    // Beside the hours of the report one more clock is a word of the work, unless it begins something new.
    if (parseSmartTime(work, today).warnings.some(w => /one time interval/.test(w))) {
      const clocks = [...work.matchAll(CLOCK)], [one] = clocks, lead = one ? work.slice(0, one.index) : ''
      const rest = one && lead + ' ' + work.slice((one.index ?? 0) + one[0].length), t = one && parseSmartTime(rest ?? '', today)
      if (clocks.length === 1 && t && t.from && t.to && !t.warnings.length && !NEXT.test(lead) && parseSmartTime(lead, today).from)
        work = lead + hold(one[0]) + work.slice((one.index ?? 0) + one[0].length)
    }
    if (detectReportIntent(work, today).kind === 'create' && !leaveRequest(work)) {
      work = holdLast(holdLength(holdDay(work, today, routes, hold), today, routes, hold), today, routes, hold)
      // "כל יום מ-13/12 עד 24/12 גלים 9-17 תכנון עד סוף החודש": the run has its end already. And without a first day an end beside days to leave
      // out ("9-17 phase 2 until the end of the month except Dec 30", "סיכום סוף החודש בלי יום שלישי") is not the whole month from the 1st.
      const all = work, out = leavesOut(all, today)
      work = all.replace(new RegExp(`${END_OF.source}|${ONE_L}(?:${ITS_PERIOD})${ONE_R}`, 'giu'), (end: string, ...m) => {
        const at = m.find(x => typeof x === 'number') as number, lead = all.slice(0, at), said = writeHours(lead).split(/[,;]/).pop()!.replace(DAY_WORD, ' ')
        return !out(at) && ((out() && hoursAhead(said, today) && !hoursLast(said, today) && isText(said, today, routes)) || (openRange(slashDays(lead, today), today)?.to && behindWork(lead, today, routes))) ? hold(end) : end
      })
    }
    work = holdWork(holdSince(work, today, routes, hold), today, routes, hold)
    // "חוץ מ-15/12 הערה: אפיון": the days to leave out end where the note begins.
    return work + (note && (new RegExp(CUE, 'iu').test(work) || leavesOut(work, today)()) ? ',' : '') + (own ?? ` ${/[א-ת]/.test(line) ? 'הערה' : 'comment'}: ${hold(note)}`)
  }).join('\n')
  const back = <T,>(value: T): T => typeof value === 'string' ? kept.reduce((s, words, i) => s.split(word(i)).join(words), value as string) as T
    : Array.isArray(value) ? value.map(back) as T
    : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, v]) => [key, back(v)])) as T : value
  return kept.length || text !== plainText(typed) ? { text, back } : { text: typed, back: <T,>(value: T) => value }
}
