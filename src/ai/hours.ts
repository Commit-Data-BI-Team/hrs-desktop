import { plainer } from '../reportEditDraft'
import { hhmm, mins } from '../smartBatch'
import { customerRoutes, type Route } from '../smartLog'
import { DAY_WORD, dayNumber } from '../smartDayLists'
import { labelWords, typedWords, unknownWord } from '../smartNames'
import { plainText } from '../smartNote'
import { anchor, dow, EN_MONTHS, HE_MONTHS } from '../smartPlan'
import { bySix, CLOSE, OPEN, STEP } from '../smartSlots'
import { EN_COUNTED, HE_COUNTED, HE_THINGS, ITS_KIND, parseClock, SPOKEN_HOUR } from '../smartTime'
import type { VMeeting, VReport } from '../smartV2Types'
import type { Step, StepEdit, StepRow, Table } from './contract'
import { byNumber, type Facts } from './facts'

// The times of a report. An engine likes times such as 17:42-22:42, and nobody works like that. So what the person did not name
// begins on a quarter of an hour and lies between 09:00 and 18:00, also on a full day. Anything else is left open, and the app finds a time (smartSlots.ts).

/** chosen: these times are the ones of an engine, and nobody named them. */
export type Times = { from: string; to: string; minutes: number; chosen?: boolean }
/** HRS has no 24:00. A report until midnight ends at 23:59 there, and its length goes on to the end of the day. */
const MIDNIGHT = 1440, LAST = '23:59'
/** An engine writes midnight as 24:00 or 00:00, and HRS as 00:00 when somebody reported it there. */
export const untilLast = <T extends { to: string }>(it: T): T => it.to > LAST || it.to === '00:00' ? { ...it, to: LAST } : it
/** The times of a report, or only its length. null: neither of them is there. */
export function timesOf(row: Pick<StepRow, 'from' | 'to' | 'minutes'>, meeting?: VMeeting): Times | null {
  // 18:59-23:59 are five hours to the minute.
  const { from, to, minutes } = untilLast(row), end = to === LAST && !from.endsWith(':59') ? MIDNIGHT : mins(to), start = from ? mins(from) : end - minutes, length = from && to ? end - start : minutes, stop = start + length
  if (from || to) return length > 0 && start >= 0 && stop <= MIDNIGHT && start < mins(LAST) ? { from: hhmm(start), to: stop === MIDNIGHT ? LAST : hhmm(stop), minutes: length } : null
  return minutes ? { from: '', to: '', minutes } : meeting ? { from: meeting.from, to: meeting.to, minutes: mins(meeting.to) - mins(meeting.from) } : null
}

const NTH = '(?:st|nd|rd|th)?', THE = String.raw`(?:ה[-־]?\s?|the\s+)?`, TO = String.raw`\s*(?:[-–—,&]|ו?עד|ו[-־]?|to|until|till|and)\s*`, NO_CLOCK = String.raw`(?!:?\d|\s*[ap]\.?m\b)`
const UNIT = String.raw`(?:h(?:ou)?rs?|h|min(?:ute)?s?|(?:full\s+|whole\s+)?days?|weeks?|שעות|שע['׳]?|ש['׳]|דקות|דק['׳]?|ימים|שבועות|%|percent|אחוז\p{L}*)(?!\p{L})`
const DATES = String.raw`\d{4}-\d\d-\d\d|(?<![\d:.])\d{1,2}[./](?:0?[1-9]|1[0-2])(?:[./](?:20)?\d\d)?(?!:?\d)`
const DAY = String.raw`${THE}\d{1,2}${NTH}`, MONTH = String.raw`\s+(?:[לב]חודש|(?:of\s+)?(?:${EN_MONTHS})(?![a-z])|[בל]?(?:${HE_MONTHS})(?!\p{L}))`, AS_FAR = String.raw`\s*(?:[-–—]|ו?עד|to|until|till)\s*`
/**
 * Days have numbers, too: 13.12, 13-17 לחודש, Dec 13 to 17, the 13th, מה-13 עד 17. In "8-17 Dec 23" and "8-17, 23 בדצמבר"
 * only the 23rd is one, and in "13-17 Dec 4.5 hours" 13 and 17 are. "פגישה עם משה 8-9", "יום ה 8-17" and "א-ה 8-17" have none.
 */
const DAYS = [
  DATES,
  String.raw`(?<![\d:.]|\d\s*[-–—]\s*)(?:${DAY}(?:\s*(?:[,&]|ו[-־]?|and)\s*${DAY})*${MONTH}|${DAY}${AS_FAR}${DAY}${MONTH}(?!\s+\d{1,2}${NTH}(?!:?\d|[.,]\d|${AS_FAR}\d|\s*[-־]?\s*${UNIT})))`,
  String.raw`(?<!\p{L})(?:${EN_MONTHS})\s+\d{1,2}${NTH}(?:\s*(?:[-–—]|to|until|till|and)\s*\d{1,2}${NTH}${NO_CLOCK})?${NO_CLOCK}`,
  String.raw`\d{1,2}(?:st|nd|rd|th)(?:${TO}${THE}\d{1,2}${NTH}${NO_CLOCK})?(?!:?\d)`,
  String.raw`(?<!\p{L})[ומבלשכ]{0,3}ה(?:[-־]\s?)?\d{1,2}(?!:?\d)(?:${TO}(?:ה(?:[-־]\s?)?)?\d{1,2}(?!:?\d))?`
], DAY_NUMBERS = new RegExp(DAYS.join('|'), 'giu')
export const withoutDays = (words: string) => words.replace(DAY_NUMBERS, ' ')
/** And so have lengths, names and prices: 5 שעות, 1:30 h, חמש שעות, ABC-1230, 2026, $18, #18. */
const OTHER_NUMBERS = new RegExp([
  ...DAYS,
  String.raw`(?:\d{1,3}(?:[.,]\d+|:\d\d)?(?:\s+ו(?:חצי|רבע))?|${SPOKEN_HOUR})(?:\s+and\s+a\s+half)?\s*[-־]?\s*(?:more\s+)?${UNIT}`,
  String.raw`(?<!\p{L})[וכ]{0,2}שעה\s+אחת(?!\p{L}|\s+עשרה)`,
  String.raw`\b[a-z][a-z\d]*-\d+(?![\d:.]*\d|\s*(?:[-–—]|to|until|till)\s*\d|\s*[ap]\.?m\b)|(?<![\d.:/])20[12]\d(?!:?\d|\s*[-–—])`,
  String.raw`[$€£₪#]\s?\d+(?:[.,]\d+)*|\d+(?:[.,]\d+)*\s?(?:[$€£₪]|(?:ש["״]ח|שקל\p{L}*|דולר\p{L}*|אירו|usd|eur|ils|nis|dollars?|euros?|shekels?)(?!\p{L}))`
].join('|'), 'giu')
const CLOCK = new RegExp(String.raw`(?<![\d.:/a-z_])([01]?\d|2[0-4])(?:([:.]?)([0-5]\d)(?::[0-5]\d(?!\d))?)?(?:\s+ו(חצי|רבע))?(?![\d%/]|[:.]\d|(?!\s*[ap]\.?m\b)[a-z])|(?<!\p{L})[ומבלכ]{0,2}(${SPOKEN_HOUR})(?!\p{L})`, 'giu')
// Before or behind a number that can only be a time of the day. "Search 7, prices 19" is a length, or anything else.
const FROM = /(?:(?<!\p{L})(?:ו?בין(?:\s+ה?שעות)?|ו?מ(?:ה?שעה)?|ו?אחרי(?:\s+ה?שעה)?|החל(?:\s+מ(?:ה?שעה)?)?|(?:ו?(?:התחלתי|התחלנו|התחיל[הו]?|מתחיל[א-ת]*|תתחיל[יו]?)|ה?התחלה)(?:\s+ב(?:שעה)?)?)|\b(?:between|from|after|since|as\s+of|(?:scheduled|planned|booked|set)\s+(?:for|at|to)|(?:start(?:s|ed|ing)?|beg[aiu]n(?:s|ning)?)(?:\s+(?:at|from|around|about|time))?))\s*[-־:]?\s*$/iu
const UNTIL = /(?:(?<!\p{L})(?:ו?(?:עד|לפני)(?:\s+ל?ה?שעה)?|ו?(?:סיימתי|סיימנו|סיי[םמ][הו]?|מסיי[םמ][א-ת]*|תסיי[םמ][יו]?|נגמרה?|הסתיי[םמ][הו]?|ה?סיום)(?:\s+ב(?:שעה)?)?)|\b(?:before|(?:until|till?|to|by)(?:\s+(?:about|around))?|(?:finish(?:ed|es|ing)?|end(?:s|ed|ing)?|stop(?:s|ped)?)(?:\s+(?:at|by|around|about|time))?))\s*[-־:]?\s*$|\d\s*[-–—]\s*$/iu
const AT = /(?:(?<!\p{L})[ובלמכ]{0,2}(?:ה?שעה|סביב(?:ות)?(?:\s+ה?שעה)?|לקראת(?:\s+ה?שעה)?|(?:רבע|עשרה|חמישה|עשרים)\s+ל)|\b(?:at|around|past|about)|@)\s*[-־]?\s*$/iu, QUARTER = /(?:(?<!\p{L})[ובמלכ]{0,2}רבע\s+ל|\bquarter\s+to)\s*[-־]?\s*$/iu
/** "Until 8 meetings with the team" is an hour as well, where "at 8" would be one. */
const ENDS = /(?:(?<!\p{L})ו?(?:עד|לפני)(?:\s+ל?ה?שעה)?|\b(?:until|till?|before|by))\s*[-־]?\s*$/iu
/** "עד בערך 8", "until almost 8", "from just before 6": how exact an hour is says nothing about what it is. */
const ROUGHLY = ['', '(?:(?:just|shortly|right|soon|slightly|some\\s*time|a\\s+(?:bit|little))\\s+)?(?:after|before|past)|'].map(more => new RegExp(String.raw`(?<!\p{L})([ובלמכ]{0,2})[-־]?(?:(?:${more}בערך|כמעט|לערך|אולי|נגיד|לפחות|בדיוק|about|around|almost|nearly|roughly|approx(?:imately|\.)?|circa|maybe|perhaps|probably|exactly|at\s+least|like|say)\s+)+(?=[ובלמכ]{0,2}[-־]?\s*$)`, 'iu'))
/** ב-7, מ-5. */
const BESIDE = /(?<!\p{L})[ובלמכ]{1,2}[-־]?\s*$/u
/** The words in front of an hour, without those. "About 5" and "before 9" stay as they are. */
const leading = (before: string) => [before, ...ROUGHLY.map(words => before.replace(words, '$1'))].reduce((lead, words) => [FROM, UNTIL, AT, BESIDE].some(what => what.test(words)) ? words : lead)
/** Its minutes in words: "half past six", "six thirty", "מעשרים לשבע", "שש ועשרים". */
const PAST = /\b(?:(?:half|quarter|five|ten|twenty(?:[\s-]five)?)\s+(?:past|after|to|before)|\d{1,2}\s+past)\s*$|(?<!\p{L})[ובלמכ]{0,2}(?:רבע|עשרה|חמישה|עשרים)\s+(?:ל|אחרי)\s*[-־]?\s*$/iu
const AND_MINUTES = /^[\s-]*(?:fifteen|twenty|thirty|forty|fifty)\b|^\s+ו(?:עשרה|עשרים|שלושים|ארבעים|חמישים|חמישה)(?!\p{L})/iu
const RANGE = /^\s*(?:[ap]\.?m\.?\s*)?(?:[-–—]\s*\d|(?:to|until|till|עד)\s+\d)/iu, OCLOCK = /^\s*(?:[ap]\.?m\b|o['’]?clock)/iu
/** Between the two hours of "between 18 and 22", "בין 18 ל-22". */
const PAIR = /^\s*(?:[ap]\.?m\.?\s*)?(?:[-–—]|and|to|until|till|ו?עד|[ול])\s*[-־]?\s*$/iu
/** "Between 2 systems", "מ-3 מקורות", "one of the tables": something is counted. */
const COUNTED = new RegExp(String.raw`^[^\S\n]+(?!שעתיים|ו(?:עשרים|שלושים|ארבעים|חמישים))(?:[א-ת]{2,}(?:ים|ות)|of|${ITS_KIND}(?!(?:this|his|its|is|was|has|does|status|always|across|process|access|business|analysis|focus|less|plus|towards)\b)[a-z]{2,}s|people|${HE_COUNTED}|איש|נפש)(?!\p{L})`, 'iu')
/** Surely counted, also behind "at": "at 6 sites". "At 6 status call" and "ב-6 פגישות" are hours. */
const LISTED = new RegExp(String.raw`^[^\S\n]+(?:${EN_COUNTED}|of|${HE_COUNTED}|ה?(?:${HE_THINGS}))(?!\p{L})`, 'iu'), AT_EN = /\b(?:at|from|after|since|around|past)\s*$/i, MEET = /^[^\S\n]+(?:פגישות|ישיבות|שיחות|הדרכות|ראיונות|דיונים)(?!\p{L})/u
/** "בשעה 5 פגישות", "עד השעה 8", "start time: 5": the word in front says that it is an hour. */
const AN_HOUR = /(?:(?<!\p{L})(?:[ובלמכ]{1,2}ה?שעה|(?:עד|אחרי|לפני|סביבות|לקראת)\s+ל?ה?שעה|השעה)\s*[-־]?|\b(?:start|end)(?:ing)?\s+time\s*:?|\b(?:start|end):|@)\s*$/iu
/** The part of the day right behind an hour, "6 in the morning", "4 אחה"צ". */
const MORNING = /^\s*(?:in\s+the\s+morning|this\s+morning|ב?בוקר|הבוקר|לפנות\s+בוקר)(?!\p{L})/iu, AT_NIGHT = /^\s*(?:at\s+night|tonight|ב?לילה)(?!\p{L})/iu
const EVENING = /^\s*(?:(?:in\s+the|this)\s+(?:afternoon|evening)|[בה]?ערב|אחה["״]?צ|אחרי?\s+ה?צו?הרי?ים|ב?צו?הרי?ים)(?!\p{L})/iu
/** "From noon", "מהצהריים". */
const NOON = /(?<=\b(?:from|since|at|until|till|by)\s+)(?:noon|midday)\b|(?<=(?<!\p{L})ו?(?:מ|עד\s+))ה?צו?הרי?ים(?!\p{L})/giu
/** Two times side by side: "8-9", "8h-17h", "08:00 to 17:00", "7-4". */
const SIDE = /(?<![\d:./]|\d\s*[-–—]\s*)(\d{1,2})(?:[:.]([0-5]\d)(?::[0-5]\d)?)?\s*(?:h|([ap])\.?m\.?)?\s*(?:[-–—]|to|until|till|ו?עד|ל[-־]?)\s*(\d{1,2})(?:[:.]([0-5]\d))?(?!\d)(?:\s*([ap])\.?m\b)?/giu, DATE_ONLY = new RegExp(DATES, 'g')

const OFF_WORK = String.raw`(?:אחרי|מחוץ)\s+ל?(?:שעות\s+)?ה?עבודה(?!\p{L})|\b(?:after|outside)\s+(?:of\s+)?(?:(?:working|office)\s+hours|work|hours)\b|\bovertime\b`
// "ישיבת בוקר" and "an earlier release" are names of the work, "בוקר טוב" is a greeting.
const he = (words: string) => String.raw`(?<!\p{L})(?:[ובלהמ]{1,3}|(?<!(?<!משמר|עבוד|כוננו|תורנו|שעו|שע|שב|לקרא|לפנו|לע)ת\s))(?:${words})(?!\p{L}|\s+טוב)`
const en = (words: string) => String.raw`(?<!\b(?:good|an?|the|of)\s)\b(?:${words})\b`
const part = (from: number, to: number, ...words: string[]) => ({ from: from * 60, to: to * 60, words: new RegExp(words.join('|'), 'iu') })
const NIGHT = [he('לילה|לילות|אמש|חצות'), String.raw`(?<!\bgood\s)\b(?:nights?|tonight|overnight|midnight)\b`], LATE = [he('מאוחר(?:ת|ות)?|סוף\\s+ה?יום'), en('later?'), String.raw`\blate\s+shift\b|\bend\s+of\s+(?:the\s+|my\s+)?day\b`, OFF_WORK]
/** "After dinner", "לפני ארוחת בוקר". A meal alone can be ordered for the team. */
const meal = (en: string, he: string) => String.raw`\b(?:after|before)\s+(?:${en})\b|(?<!\p{L})ו?(?:אחרי|לאחר|לפני)\s+ארוחת\s+ה?${he}(?!\p{L})`
/** The person or the children went to sleep. A server does that, too. */
const BED = String.raw`\bbefore\s+(?:bed|(?:(?:i|we)\s+)?(?:go|going|went)\s+to\s+(?:bed|sleep))\b|\b(?:before|after)\s+(?:[a-z'’]+\s+){0,2}bedtime\b|` +
  String.raw`\b(?:after|once|when|while)\s+(?:(?:i|we|put|putting|the|my|our|all)\s+)*(?:kids?|children|baby|boys?|girls?|family|everyone|everybody)\s+(?:[a-z]+\s+){0,2}(?:asleep|sleeping|slept|(?:in|to)\s+(?:bed|sleep))\b|` +
  String.raw`(?<!\p{L})ו?(?:לפני\s+(?:ה?שינה|ש\p{L}+\s+לישון)|(?:(?:אחרי|לאחר)\s+|כ)ש(?:השכב(?:תי|נו)|(?:ה?(?:ילד|קטנ|תינוק)\p{L}*|ה?בנ(?:ים|ות)|כולם)\s+(?:כבר\s+)?(?:נרדמ\p{L}*|ישנ\p{L}*|הלכ\p{L}*\s+לישון)))(?!\p{L})`
/** The evening begins at four. */
const EVE = 16
/** The parts of the day, in hours. */
const PARTS = [
  part(5, 13, he('בוקר|בקרים'), String.raw`(?<!\bgood\s)\bmornings?\b`),
  part(0, 11, he('מוקד(?:ם|מת|מות)|תחילת\\s+ה?יום'), en('earl(?:y|ier)'), String.raw`\bdawn\b|\b(?:start|beginning)\s+of\s+(?:the\s+|my\s+)?day\b|(?<!\p{L})(?:לפני\s+ה?עבודה|לפנות\s+ה?בוקר)(?!\p{L})|\bbefore\s+(?:work|hours)\b`, meal('breakfast', 'בוקר')),
  part(11, 18, he('צו?הרי?ים|אחה["״]?צ'), String.raw`(?<!\bgood\s)\b(?:noon|midday|afternoons?)\b`),
  part(EVE, 24, he('ערב|ערבים'), String.raw`(?<!\bgood\s)\bevenings?\b|(?<!\p{L})[ובלמ]{0,2}מוצ(?:אי\s+ה?(?:שבת|חג)|["״'׳”]{0,2}ש)(?!\p{L})`, meal('dinner|supper', 'ערב'), BED),
  part(18, 24, ...NIGHT), part(0, 8, ...NIGHT), part(15, 24, ...LATE), part(0, 5, ...LATE)
]
/** Other hours every day, and it does not matter which. "Variables" and "various" are words of the work. */
const RANDOM = /(?<!\p{L})[ובל]{0,2}(?:רנדומ|אקראי)\p{L}*|(?:שעות|זמנים)\s+(?:שונות|שונים|מגוונ(?:ות|ים)|משתנ(?:ות|ים)|לא\s+(?:עגול|קבוע)\p{L}*)|(?<!\p{L})[לת]גוון\s+(?:את\s+)?ה?(?:שעות|זמנים)|(?<!\p{L})ש?לא\s+(?:יהיו\s+)?(?:ב?אות(?:ן|ם)\s+ה?)(?:שעות|זמנים)|\bnot\s+(?:all\s+)?(?:at\s+)?the\s+same\s+(?:hours|times?)\b|\bvary\s+the\s+start|\b(?:random|irregular)|\b(?:different|uneven|odd|vary(?:ing)?|varied|variable)\s+(?:\w+\s+)?(?:hours|times)|\b(?:hours|times)\s+(?:that\s+)?vary/iu
export const asksRandom = (words: string) => RANDOM.test(words)
/** Hours of another day, which only the facts or a table have: "like yesterday, an hour less", "the same as on Dec 14", "as usual", "copy 10.12 to today". */
const DATE = String.raw`\d(?![\d.,:]*\s*(?:h(?:ou)?rs?|h|min(?:ute)?s?|שע|דק))`
const HE_DAY = String.raw`(?:[בהלמ]{0,2}(?:יום|שבוע|חודש|ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)|[במ]?(?:${HE_MONTHS})|[במ]?אתמול|שלשום)(?!\p{L})`, EN_DAY = String.raw`(?:[a-z]+day|week|month|${EN_MONTHS})(?![a-z])`
const AS_BEFORE = new RegExp(String.raw`\b(?:like|same\s+(?:\w+\s+)?(?:as|on))\s+(?:(?:on|in|the|last|this)\s+){0,2}(?:${DATE}|${EN_DAY})|\bas\s+(?:yesterday|usual)\b|\busual\s+(?:hours|times)\b|` +
  String.raw`\b(?:copy|duplicate|repeat)\b[^\n]{0,40}?(?:\d{1,2}[./]\d{1,2}(?!\d)|\b${EN_DAY})|(?<!\p{L})(?:ל?ה?עתי?ק|ת?עתיק[יו]?|[תל]?שכפל[יו]?)(?!\p{L})[^\n]{0,40}?(?:\d{1,2}[./]\d{1,2}(?!\d)|(?<!\p{L})${HE_DAY})|` +
  String.raw`(?<!\p{L})[ושב]{0,2}כ(?:מו|פי)\s+(?:ש\p{L}+\s+)?(?:[בה]?[-־]?${DATE}|${HE_DAY}|תמיד(?!\p{L}))|(?<!\p{L})כרגיל(?!\p{L})|שעות\s+ה?רגילות`, 'iu')
/** What was done next, or before. */
const NEXT = /(?<!\bthe\s)\b(?:then|next|after(?:wards?|\s+(?:that|it|this))|(?:right|straight|directly|immediately|just)\s+after|before\s+(?:that|it|this)|followed\s+by|continued?)\b|\b(?:breaks?|lunch|pause)\b|(?<!\p{L})[ולבמ]{0,2}ה?הפסק(?:ה|ת|ות)(?!\p{L})|(?<!\p{L})ו?(?:עברתי\s+ל\p{L}+|אז|אחר[-\s]?כך|אח["״'׳”]{0,2}כ|(?:מיד|ישר)\s+אחרי|אחרי(?:ו|ה|הם|הן|\s+(?:כן|ז(?:ה|את)))|לאחר\s+מכן|לפני\s+(?:כן|זה)|המשכתי|בהמשך|משם)(?!\p{L})/iu
/** Another time for the same report. */
const MOVED = /(?<!\p{L})(?:ל?הזיזי?|הזז|ת?זיז[יו]?|ל?דחות|ת?דח[היו]|ל?הקדים|הקד(?:ם|ימי)|ת?קדימ[יו]|תקדים|קודם|תאחר|הפסק(?:ה|ת|ות)|קדימה|אחורה|מאוחר\s+יותר|מוקדם\s+יותר|יותר\s+מאוחר|יותר\s+מוקדם)(?!\p{L})|\b(?:move|shift|push|postpone|delay|forward|ahead|breaks?|pause|earlier|sooner|later)\b/iu
/** By how much: two hours, half an hour, שעתיים. "Move it to Monday" and "3 hours, push to production" say nothing about the time after six. */
const MUCH = String.raw`(?:(?:(?:half|quarter)(?:\s+(?:of\s+)?an?)?|an?(?:\s+half)?|\d+(?:[.,:]\d+)?|one|two|three|four|five|six)[\s-]*(?:and\s+a\s+half\s+)?(?:h(?:ou)?rs?|h|min(?:ute)?s?)\b(?:\s+and\s+a\s+(?:half|quarter)\b)?|` +
  String.raw`(?:(?:חצי|רבע|שלושת\s+רבעי)\s+שעה|שעתיים|שעה|(?:\d+(?:[.,:]\d+)?|${SPOKEN_HOUR})\s*(?:שעות|דקות|דק['׳]?|שע['׳]?))(?:\s+ו(?:חצי|רבע))?(?!\p{L}))`
const MOVED_BY = new RegExp(String.raw`(?:${MOVED.source})(?:(?:\s+(?!and\b|ו)[^\s,;.]+){0,4}\s+(?:by\s+|ב[-־]?\s?)|(?:\s+(?:it|this|that|them|these|everything|all|of|for|the|\p{L}*report|את|זה|אותו|אותה|אותם|ה?דיווח|ה?כו?ל|של|עוד|[ובלמשהכ]{0,3}\u0002[^\u0003]*\u0003))*\s+(?:ל|של)?)(?<!\bthe\s)${MUCH}|` +
  String.raw`(?<![\p{L}\d])(?:ב[-־]?)?${MUCH}[\s-]+(?:(?!and\b|then\b|ו)\p{L}+\s+)?(?:(?:later|earlier|sooner|forwards?|ahead|breaks?|pause|delay)\b|(?:קודם|קדימה|אחורה|מאוחר\s+יותר|מוקדם\s+יותר|יותר\s+מאוחר|יותר\s+מוקדם|הפסק(?:ה|ת|ות))(?!\p{L}))`, 'iu')

/** To an earlier hour, also when nobody says by how much. */
const EARLIER = /\b(?:earlier|sooner)\b|(?<!\p{L})(?:מוקדם\s+יותר|יותר\s+מוקדם|קודם|ל?הקדים|הקד(?:ם|ימי)|ת?קדימ[יו]|תקדים)(?!\p{L})/iu
/** "Move it to 17:00", "מ-9 ל-17": the hour is the new start. */
const MOVES = new RegExp(String.raw`${MOVED.source}|\b(?:mov(?:e[ds]|ing)|shift(?:s|ed|ing)|push(?:es|ed|ing)|chang(?:e[ds]?|ing)|set|put|start(?:s|ed|ing)?|begin(?:s|ning)?|resched\w*)\b|(?<!\p{L})(?:ל?העבי?ר[יו]?|תעביר[יו]?|הועברה?|ת?שנ[היו]|לשנות|תתחיל[יו]?|ל?התחיל|ה?התחלה|נדח(?:ה|תה)|זזה?)(?!\p{L})`, 'iu')
/** On both sides of a customer. */
const NAME = ['\u0002', '\u0003']
/** "Sprint 18", "Postgres 18", "גרסה 21": the number belongs to the word in front of it. "Meeting with Dana 18" is an hour. */
const OWNER = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:(?:sprint|iteration|version|ver|v|release|build|phase|stage|step|wave|round|milestone|ticket|task|issue|bug|item|story|epic|case|scenario|chapter|section|part|lesson|unit|level|floor|room|gate|line|row|page|port|error|code|batch|lot|order|invoice|model|type|number|no\.|table|group|store|branch|pr|mr|age|aged|budget|` +
  String.raw`postgres(?:ql)?|mysql|mongo(?:db)?|oracle|sql\s+server|java|jdk|node(?:\.?js)?|python|php|ruby|angular|react|vue|next(?:\.?js)?|\.?net|django|laravel|kafka|spark|elastic(?:search)?|kibana|windows|ubuntu|debian|macos|ios|android|xcode|swift|chrome|odoo|electron|typescript)|` +
  String.raw`[ובלמשה]{0,3}(?:ספרינט|איטרציה|ג?י?רס[הא]|פאזה|שלב|סבב|גל|משימה|טיקט|כרטיס|סעיף|פרק|שיעור|יחידה|חלק|קומה|חדר|שער|שורה|עמוד|פורט|שגיאה|קוד|חשבונית|הזמנה|דגם|סוג|מספר|מס['׳]|טבלה|קבוצה|סניף|תרחיש|מקרה|באג|גיל|בן|בת|תקציב|סכום|מחיר))\s*[:#-]?\s*$`, 'iu')
/** "The 6am job failed", "18:00 batch": the hour is a name of the work. */
const JOB = /^\s*(?:[ap]\.?m\.?\s+)?(?:jobs?|batch(?:es)?|cron|backups?|builds?|refresh|etl|pipelines?|loads?)\b/i

/**
 * The numbers in these words that can be a time of the day, in minutes. sure: they cannot be anything else. exact: surely in this half of the day. by: how far its minutes can be from that.
 * part: it counts something or belongs to the word in front of it, "sprint 7". bare: that, or a number of which nobody means the evening.
 */
function clocksIn(words: string) {
  const parts = words.replace(NOON, '12:00').replace(/(?<=\d)[\s-]?ish\b/gi, '').replace(OTHER_NUMBERS, '\u0001'), text = parts.replaceAll('\u0001', ' ')
  let end = 0, open = false
  return [...text.matchAll(CLOCK)].map(({ 0: all, 1: h, 2: mark, 3: m, 4: more, 5: spoken, index }) => {
    const lead = spoken ? all.slice(0, all.length - spoken.length) : '', before = leading(text.slice(Math.max(0, index - 40), index) + lead), after = text.slice(index + all.length, index + all.length + 40)
    // The words right behind it, up to a length, a date or the end of the line: in "until 8 3 hours of Acme" nothing is counted.
    const things = parts.slice(index + all.length, index + all.length + 40)
    const quarter = QUARTER.test(before), hour = spoken ? parseClock(spoken)! / 60 : Number(h)
    const half = /^\s*([ap])\.?m\b/i.exec(after)?.[1].toLowerCase() ?? (hour > 12 ? undefined : MORNING.test(after) ? 'a' : EVENING.test(after) ? 'p' : AT_NIGHT.test(after) ? hour >= 6 && hour < 12 ? 'p' : 'a' : undefined)
    const at = (spoken ? parseClock(spoken)! : Number(h) * 60 + Number(m ?? (more ? more === 'חצי' ? 30 : 15 : 0))) - (quarter ? 15 : 0)
    const at19 = BESIDE.test(before) || AT.test(before), ends = ENDS.test(before)
    const alone = /(?:^|\n)\s*$/.test(before) && /^\s*(?:\n|$)/.test(after), counted = mark !== ':' && !half && !AN_HOUR.test(before) && !OCLOCK.test(after) && (ends || AT_EN.test(before) ? LISTED : COUNTED).test(things) && !((at19 || ends) && MEET.test(things)), past = !counted && PAST.test(before), until = !counted && !quarter && !past && (UNTIL.test(before) || (open && PAIR.test(text.slice(end, index) + lead)))
    open = !counted && !until && (FROM.test(before) || RANGE.test(after))
    end = index + all.length
    // "Three tables" and "error 500" are no hours, "at three" and 5:00 are.
    const plain = spoken ? /[במל]$/.test(lead) || /\s/.test(spoken) : !!mark || !!more
    const exact = !!half || at >= 780, sure = !counted && (plain || quarter || past || until || open || alone || !!half || AT.test(before) || OCLOCK.test(after))
    // "ב-8 דוחות" can be both. When an engine begins right there, it is the hour.
    const early = at19 && at >= 420 && at < OPEN && !LISTED.test(things), few = counted && at < 780
    const owned = !at19 && ((!open && !until && JOB.test(things)) || (!sure && !mark && !more && OWNER.test(before))), part = counted ? !early && (few || !at19 || LISTED.test(things)) : owned
    // "4 tickets", "ב-6 תקלות" and "sprint 7" can be an hour of the day, but nobody means the evening with that. "ב-19 פגישות" does.
    return { at: half === 'p' && at < 720 ? at + 720 : half === 'a' && at >= 720 ? at - 720 : at, exact, side: until ? 'to' : open ? 'from' : '', goal: until && /(?:\bto|(?<!\p{L})ל)\s*[-־]?\s*$/iu.test(before), sure, part, bare: few || part || (!counted && !exact && !sure && !at19), by: past || AND_MINUTES.test(after) ? 45 : sure ? STEP : 0 }
  })
}
type Clocks = ReturnType<typeof clocksIn>
type Range = { from: string; to: string }
const inDay = ({ from, to }: Range) => mins(from) >= OPEN && mins(to) <= CLOSE
/** It goes on after six, which only the words of the person can say. */
const late = ({ to }: Range) => mins(to) > CLOSE
const even = ({ from }: Range) => mins(from) % STEP === 0
const hits = (time: string, { at, exact }: { at: number; exact: boolean }, by = 0) => { const day = exact ? 1440 : 720, off = Math.abs(mins(time) - at) % day; return Math.min(off, day - off) <= by }
/** These times lie between the hours that were named. Behind a first hour alone they go beyond the day only when it leaves no room before six. "To 12" and "by 8" say nothing about the evening. */
function between({ from, to, minutes }: Times, clocks: Clocks) {
  const halves = ({ at, exact }: { at: number; exact: boolean }) => exact ? [at] : [at, at + 720]
  return clocks.some((clock, i) => {
    const end = clock.side === 'from' && clocks[i + 1]?.side === 'to' ? clocks[i + 1] : null
    if (clock.side === 'from') return halves(clock).some(a => mins(from) >= a && (end ? halves(end).some(b => b > a && b <= a + 720 && mins(to) <= b) : a + minutes > CLOSE))
    return clock.side === 'to' && clocks[i - 1]?.side !== 'from' && (clock.exact || !late({ from, to })) && halves(clock).some(b => mins(to) <= b && (mins(from) >= OPEN || b <= OPEN))
  })
}
/** These times stand in the words just like that. Hours that were named are never lost, even where the numbers could be days as well. */
const sideBySide = ({ from, to }: Range, words: string) => [...words.replace(DATE_ONLY, ' ').matchAll(SIDE)].some(([, h, m, half, until, late, end]) => hits(from, clockAt(h, m, half)) && hits(to, clockAt(until, late, end)))
const clockAt = (h: string, m = '0', half = '') => ({ at: (half ? Number(h) % 12 + (/p/i.test(half) ? 12 : 0) : Number(h)) * 60 + Number(m), exact: !!half || Number(h) > 12 })
/** theirs: the words name these times. near: they say between which hours or in which part of the day. six: the same, but nothing about the time after six, or before nine. */
type Said = 'theirs' | 'near' | 'six' | ''
/** The report gets other times, by these words. by: only when they say by how much. */
const moves = (times: Range, words: string, by = !inDay(times)) => (by ? MOVED_BY : MOVED).test(words) || (mins(times.from) < OPEN && EARLIER.test(words))
/** Words for a late hour that say something about the work: "late payments", "end of day report", "will add it later", "סניף מערב". */
const OF_WORK = new RegExp(String.raw`\b[Ll]ater\b|(?<!\b(?:[Ww]ork(?:ed|ing)?|[Ss]tay(?:ed|ing)?)\s)(?:\b[Ll]ate\s+(?:payments?|fees?|invoices?|orders?|deliver(?:y|ies)|shipments?|arriv(?:als?|ing)|returns?|charges?|submissions?|bills?|penalt(?:y|ies)|records?|events|data|files?|rows|entries|renewals?|cancellations?|notices?|jobs?|reports?|tasks?)\b|` +
  String.raw`\b[Ee]arly\s+(?:access|stages?|adopters?|warnings?|versions?|drafts?|payments?|releases?|feedback|detection|bookings?|birds?|check-?ins?|retirement|designs?|phases?|results?|termination|renewals?)\b|` +
  String.raw`\b(?:[Oo]vernight|[Oo]vertime|[Ee]nd[\s-]of[\s-](?:the\s+|my\s+)?day|[Nn]ight(?:ly)?|[Mm]idnight|[Ee]vening|[Mm]orning)\s+(?:jobs?|runs?|batch(?:es)?|builds?|loads?|process(?:es|ing)?|backups?|scripts?|etl|ETL|refresh(?:es)?|pipelines?|cron|` +
  String.raw`reports?|calculations?|rules?|polic(?:y|ies)|rates?|pay(?:ments?)?|modules?|logic|requests?|approvals?|tables?|dashboards?|data|tracking|balances?|reconciliations?|clos(?:e|ing)|files?|settlements?|summar(?:y|ies)|e?mails?|exports?|imports?|failures?|errors?|alerts?)\b)|` +
  String.raw`(?<!\p{L})(?:מערב|(?<!(?:לקראת|עד)\s)סוף\s+ה?יום|מאוחר\s+יותר|יותר\s+מאוחר|ה?(?:תהליך|תהליכי|ג['׳]?ובי?|גיבויי?|באצ['׳]?|סקריפטי?|עיבודי?)\s+ה?(?:לילה|ערב))(?!\p{L})`, 'gu')
/** What the words of the person say about these times. start: "to 17:00" is where it begins, whatever the word for the change is. */
function heard(times: Times, words: string, clocks = clocksIn(words), start = MOVES.test(words)): Said {
  if (sideBySide(times, words)) return 'theirs'
  const said = inDay(times) ? words : words.replace(OF_WORK, ' ')
  const sure = clocks.filter(clock => clock.sure), parts = PARTS.filter(({ from, to, words: named }) => mins(times.from) < to && mins(times.to) > from && named.test(said))
  const then = !parts.length ? '' : (late(times) ? parts.every(({ to }) => to <= CLOSE) : mins(times.from) < OPEN && parts.every(({ from }) => from > 0)) ? 'six' : 'near', its = (clock: Clocks[number], by = 0) => ((clock.side !== 'to' || (clock.goal && start)) && hits(times.from, clock, by)) || (clock.side !== 'from' && hits(times.to, clock, by))
  if (asksRandom(words)) return sure.some(clock => its(clock)) ? 'theirs' : (sure.length && inDay(times)) || between(times, clocks) ? 'near' : then
  // Before nine and after six only an hour that was named counts, not one of something else.
  if (!inDay(times)) return clocks.some(clock => !(late(times) ? clock.bare : clock.part) && its(clock, clock.by)) ? 'theirs' : between(times, clocks) ? 'near' : then
  return sure.length || clocks.some(clock => hits(times.from, clock) || hits(times.to, clock)) ? 'theirs' : then
}

/** The text with a mark on both sides of every customer: "then Acme", "Acme 19 for two hours", "push Acme two hours". */
function marked(routes: Route[], known: Iterable<string> = []) {
  const full = [...new Set([...known, ...routes.flatMap(({ customerName, alias, learnedAliases = [] }) => [customerName, alias, ...learnedAliases])])].filter(name => name?.length > 1)
  // "ב-5 אורנים": one word of "בנק אורנים" that looks like many things. "At 5 systems" are systems, whoever has that in the name.
  const words = full.flatMap(name => name.split(/\s+/)).filter(word => COUNTED.test(` ${word}`) && !LISTED.test(` ${word}`))
  const names = [...new Set([...full, ...words])].sort((a, b) => b.length - a.length)
  const NAMES = names.length ? new RegExp(String.raw`(?<![\p{L}\p{N}])([ובלמשהכ]{0,3})(${names.map(name => name.replace(/[^\p{L}\p{N}\s]/gu, '\\$&').replace(/\s+/g, '\\s+')).join('|')})(?![\p{L}\p{N}])`, 'giu') : null
  return (text: string) => NAMES ? text.replace(NAMES, `$1${NAME[0]}$2${NAME[1]}`) : text
}
/** The customers in some words, also by a part of their name. */
function customersIn(routes: Route[]) {
  const known = new Map<string, string[]>()
  return (text: string) => {
    const words = text.replace(/[\u0002\u0003]/g, ''), names = known.get(words) ?? [...new Set(customerRoutes(words, routes).map(route => route.customerName))]
    known.set(words, names)
    return names
  }
}
/**
 * The same, also by a name that only the engine knows. The first strange word that it copied for one of these reports alone is such a name.
 * When one customer is left, it has the first one of the words in which the reports were named. left: those that nobody can tell from each other.
 */
function customersOf(reports: { customer: string; own: string }[], text: string, named: string, routes: Route[]) {
  const found = customersIn(routes), nicks = new Map<string, string>(), unknown = reports.filter(({ customer }) => customer && !found(text).includes(customer))
  const strange = (words: string) => typedWords(words.replace(/\u0002[^\u0003]*\u0003/g, name => ' '.repeat(name.length))).filter(word => unknownWord(word, routes)).map(({ at, end }) => words.slice(at, end).replace(/^ו(?=\p{L}{2})/u, ''))
    .filter(word => !timed(word) && ![FROM, UNTIL, MOVES, NEXT, ONCE_MORE].some(what => what.test(word)) && !found(word).length)
  const left = () => new Set(unknown.flatMap(({ customer }) => [...nicks.values()].includes(customer) ? [] : [customer]))
  const learn = (customer: string, words: string[]) => { const nick = words.find(word => !nicks.has(word)); if (nick) nicks.set(nick, customer) }
  for (const { customer, own } of unknown) learn(customer, strange(own).filter(word => !reports.some(other => other.customer !== customer && other.own.includes(word))))
  if (left().size === 1) learn([...left()][0], strange(named))
  return { left: left(), who: (words: string) => [...found(words), ...[...nicks].flatMap(([nick, customer]) => words.includes(nick) ? [customer] : [])] }
}
/** They have a length, or the hours from when to when. */
const whole = (words: string) => LENGTH.test(words) || words.search(SIDE) >= 0
/** They have a length, an hour or a part of the day. */
const timed = (words: string) => LENGTH.test(words) || clocksIn(words).length > 0 || inParts(words)
/** What stands between two parts of a sentence, but not the one inside of a length: "an hour and a half", "שעתיים וחצי". "And half an hour" is another length. */
const AND = /(\s+(?:and|&|plus)\s+(?!(?:an?\s+)?(?:half|quarter)\b(?![\s-]+(?:of\s+)?(?:an?\s+)?(?:hour|day)\b))|\s+ו[-־]?(?=\S)(?!(?:חצי|רבע|שלושת\s+רבעי)(?!\p{L}|\s+(?:ה?שעה|יום)(?!\p{L}))))/iu
/** "Two hours and 20 minutes" is one length as well, as long as no customer has the hours. */
const HOURS_END = /(?:\bhours?|\bhrs?|\d\s*h|(?<!\p{L})(?:שעה|שעתיים|שעות))$/iu, MINUTES = /^(?:\d+|\p{L}+(?:[\s-]\p{L}+)?)[\s-]+(?:min(?:ute)?s?\b|דקות(?!\p{L}))/iu
/** Not inside of a name such as "St. Orchid" or "Acme - Contoso". */
const WHOLE = `(?![^${NAME.join('')}]{0,99}${NAME[1]})`
/** What stands between two parts of a sentence: "Acme 3 hours, Orchid 3 hours", also with a sign, "Acme from 17 - 3 hours of Orchid". "17 - 20" stays together. */
const COMMA = new RegExp(String.raw`(?:,(?!\d)|\s+(?:[+/]|(?<!\d\s+)[-–—]|[-–—](?!\s+(?!(?!\d\d)${MUCH}|\d{1,2}(?::\d\d)?[-–]\d)\d))(?=\s))${WHOLE}`, 'iu')
/** The end of a sentence. "At 5 p.m. Acme", "with Dr. Levi", "3 hrs. from 17" and the number of a list go on. */
const SENTENCE = new RegExp(String.raw`(?<![\s.]|\b(?:[ap]\.m|[Dd]r|[Mm]rs?|[Mm]s|[Pp]rof)|^\s*\d{1,2}|(?<![\p{L}\p{N}])(?:[Aa]pprox|[Cc]a|[Hh]rs?|[Mm]ins?|[Nn]o|[Nn]r|[Vv]s|[Ee]tc|[Ii]nc|[Ll]td|[Cc]orp|[Cc]o)(?=\.\s+[\p{Ll}\d]))[.!?…]+(?=\s|$)${WHOLE}`, 'u')
const inParts = (words: string) => PARTS.some(({ words: named }) => named.test(words))
/** The words in front of this "and" have an hour of their own: "at 17 and Acme an hour", not "at 17 and a half" or "between 17 and 20". */
const apart = (left: string, and: string, right: string) => {
  const hours = (words: string) => clocksIn(words).map(({ at, side }) => `${at}${side}`)
  return hours(left).length > 0 && (right.search(LENGTH) === 0 || [...hours(left), ...hours(right)].join() === hours(left + and + right).join())
}
const EACH = /\b(?:both|all|each|every|together)\b|(?<!\p{L})(?:שני|שתי|כול)ה?[םן](?!\p{L})|(?<!\p{L})(?:כל\s+אח[דת]|יחד|ביחד)(?!\p{L})/iu
/**
 * The words in parts, each with the customers that it is about. "Extend Acme, Northwind and גלים until 19:00": a customer without
 * an hour or a length of its own shares the ones of the next. ands: an "and" with a customer on both sides divides them as a comma does, and one in front of what tells another report.
 * behind: the customers in front of it that a part without one is about, and next: those that come after it in the same sentence. Without both it is about everybody.
 * led: "then" stands in front of it, "then Acme an hour and Globex an hour". line: the number of the sentence.
 */
function partsOf(words: string, who: (text: string) => string[], ands = false, tells: (text: string) => boolean = () => false) {
  let line = 0
  const divided = (part: string) => {
    const [first, ...more] = part.split(AND).reduce<string[]>((all, piece, i) => {
      const goesOn = i > 0 && i % 2 === 0 && MINUTES.test(piece) && HOURS_END.test(all[all.length - 2]) && !who(all[all.length - 2]).length
      return goesOn ? [...all.slice(0, -2), all.slice(-2).join('') + piece] : [...all, piece]
    }, []), out = [first]
    for (let i = 0; i < more.length; i += 2) {
      const left = out[out.length - 1], right = more[i + 1]
      // "Acme 9-18 and in the evening, Orchid 2 hours": the evening is no part of the words about Acme.
      if (tells(right) || (who(right).length ? who(left).length || inParts(left) || apart(left, more[i], right) : (inParts(right) || clocksIn(right).length > 0) && apart(left, more[i], right))) out.push(right)
      else out[out.length - 1] += more[i] + right
    }
    return out
  }
  return words.split(/[\n;]/).flatMap(text => {
    let named: string[] = []
    return text.split(SENTENCE).filter((sentence, i) => sentence || !i).flatMap(sentence => {
      let alone: string[] = [], last: string[] = [], next: string[] = []
      const pieces = sentence.split(COMMA).flatMap(part => (ands ? divided(part) : [part]).map((part, i, all) => ({ part, led: all.slice(0, i + 1).some(piece => LEADS.test(piece.trim())) })))
      const parts = pieces.map(({ part, led }) => {
        const whose = new Set(who(part)), behind = last
        if (whose.size) last = [...whose, ...alone]
        for (const name of last === behind ? [] : alone) whose.add(name)
        alone = timed(part) ? [] : whose.size ? last : alone
        return { part, whose, behind, next, led, line }
      })
      line++
      for (const part of [...parts].reverse()) {
        part.next = next
        if (part.whose.size) next = [...part.whose, ...next]
      }
      // What stands behind all of them is about each: "…, both in the evening" about everybody, and "Acme 2 hours, Orchid 2 hours. In the evening." about those in front of it.
      // In "…, Globex, 2 hours, until 23" it is about the last one.
      const end = parts.map(({ whose }) => whose.size > 0).lastIndexOf(true) + 1, tail = parts.slice(end), each = tail.some(({ part }) => EACH.test(part))
      if (!end || each || timed(parts[end - 1].part)) for (const part of tail) part.behind = each ? [] : end ? next : named
      named = [...named, ...next]
      return parts
    })
  })
}
type Part = ReturnType<typeof partsOf>[number]
/** The day or the task that some words are about, and where they say so. Empty: all of them. */
type Tell = { to: string; at: number }
/** Which of these days the words are about: "on Tuesday", "21.12", "yesterday". "Every day", "since Monday" and "Tuesday and Wednesday" are about all of them. */
function dayIn(words: string, dates: string[], today: string): Tell | undefined {
  const blank = (word: string) => ' '.repeat(word.length), plain = words.replace(new RegExp(LENGTH, 'giu'), blank), rest = plain.replace(DAY_NUMBERS, blank)
  const days = [...plain.matchAll(DAY_NUMBERS), ...rest.matchAll(DAY_WORD)].map(({ 0: word, index }) => {
    const day = anchor(word, today), name = word.replace(/^(?:on\s+|ו?ב?(?:יום\s+)?)/iu, '')
    // "שני דוחות" are two of them.
    return { index, own: word === 'שני' ? [] : dates.filter(date => date === day || (name && dayNumber(name) === dow(date))) }
  }).filter(({ own }) => own.length), at = Math.min(...days.map(({ index }) => index)), [to, more] = dates.filter(date => days.every(({ own }) => own.includes(date)))
  const many = /\bevery\b|(?<!\bof\s+(?:the\s+)?)\b(?:week|month)\b|(?<!\p{L})[ובלמ]?(?:כל\s+(?:יום|ה?ימים)|ה?שבוע|ה?חודש|ימים)(?!\p{L})/iu.test(rest) || /(?:\b(?:since|from|until|till|through)|(?<!\p{L})(?:ו?מ(?:אז)?|ו?עד))\s*[-־]?\s*(?:יום\s+)?$/iu.test(words.slice(0, at))
  return days.length || many ? { to: many || more ? '' : to ?? '', at: days.length ? at : 0 } : undefined
}
/** A report, or what becomes of it: of is its place in the list. A change that gives it another task or another day has several of these. */
export type Thing = { of: number; customer: string; task: string; date: string; route?: Route }
type Told = Part & { day?: Tell; tasks: Map<string, Tell> }
/** Several days, and several tasks of one customer, are told apart by their own words: by the day, and by a word of the task that the others do not have. */
function tellers(things: Thing[], count: number, news: string, who: (text: string) => string[], today: string, exactly: (i: number, words: string) => boolean) {
  const dates = [...new Set(things.map(({ date }) => date))], labels = things.map(({ route }) => route ? labelWords(`${route.projectName} ${route.name} ${route.alias}`) : [])
  const marks = things.map(({ task, customer }, i) => {
    const others = labels.filter((_, j) => things[j].task !== task && things[j].customer === customer)
    return others.length ? labels[i].filter(word => word.length > 2 && !others.some(words => words.includes(word))).map(word => new RegExp(`^[ובלמשהכ]{0,3}${word}`, 'u')) : []
  }), several = new Set(things.flatMap(({ customer }, i) => marks[i].length ? [customer] : []))
  const dayOf = (words: string) => dates.length > 1 ? dayIn(words, dates, today) : undefined
  /** The one task that is named here, of every customer with several. */
  const tasksOf = (words: string) => {
    const named = several.size ? who(words) : [], all = typedWords(several.size ? words : '')
    return new Map([...several].filter(name => !named.length || named.includes(name)).flatMap(name => {
      const told = all.flatMap(({ w, at }) => things.flatMap(({ task, customer }, i) => customer === name && marks[i].some(mark => mark.test(w)) ? [{ to: task, at }] : []))
      return told.length && told.every(({ to }) => to === told[0].to) ? [[name, told[0]] as const] : []
    }))
  }
  const seen = new Map<string, Told[]>()
  /** The words in parts. Where they begin with a day, every report belongs to the last one in front of it: "21.12 Acme 3 hours, Orchid from 17 for 2 hours". */
  const partsIn = (text: string) => {
    if (seen.has(text)) return seen.get(text)!
    const parts = partsOf(text, who, true, words => !!dayOf(words)?.to || tasksOf(words).size > 0), first = dayOf(parts[0]?.part ?? ''), led = !!first?.to && !timed(parts[0].part.slice(0, first.at))
    let last = ''
    const all = parts.map(one => {
      const day = dayOf(one.part), goesOn = led && !!last && !day && !EACH.test(one.part) && (one.whose.size > 0 || whole(one.part))
      last = day?.to ?? last
      return { ...one, day: goesOn ? { to: last, at: 0 } : day, tasks: tasksOf(one.part) }
    })
    seen.set(text, all)
    return all
  }
  const each = Array.from({ length: count }, (_, i) => things.filter(({ of }) => of === i))
  const itsDay = (i: number, { day }: Told) => each[i].some(({ date }) => date === day?.to), itsTask = (i: number, { tasks }: Pick<Told, 'tasks'>) => each[i].some(({ customer, task }) => tasks.get(customer)?.to === task)
  /** Its own day or task stands in what was said now, with an hour or a length. Then the words about another one say nothing about it. */
  const clear = each.map((_, i) => {
    const hours = partsIn(news).filter(({ part }) => timed(part)), day = hours.some(one => itsDay(i, one)), task = hours.some(one => itsTask(i, one))
    return { day, task, any: day || task }
  })
  /** Its own words begin here. What stands in front of them is about each: "Acme from 17: design 3 hours, support 3 hours". */
  const firstOf = (i: number, parts: Told[]) => parts.findIndex(one => (clear[i].day && itsDay(i, one)) || (clear[i].task && itsTask(i, one)))
  const otherDay = (i: number, one: Told) => clear[i].day && !!one.day?.to && !itsDay(i, one)
  /** Where these words begin to be about another day or task. Hours that only this report has stay, whatever the engine took for the task. */
  const strange = (i: number, one: Told) => {
    if (otherDay(i, one)) return one.day!.at
    const task = clear[i].task && !itsTask(i, one) ? each[i].flatMap(({ customer }) => one.tasks.get(customer) ?? [])[0] : undefined
    return task && (!exactly(i, one.part) || things.some(({ of, task: other }) => other === task.to && exactly(of, one.part))) ? task.at : -1
  }
  /** What is left of these parts for a report. */
  const own = (i: number, parts: Told[]) => {
    const first = firstOf(i, parts)
    return parts.flatMap((one, k) => {
      const at = strange(i, one), part = at < 0 ? one.part : first < 0 || k < first ? one.part.slice(0, at) : ''
      return at < 0 || (timed(part) && !whole(part)) ? [{ ...one, part }] : []
    })
  }
  return { marks, partsIn, itsTask, clear, firstOf, otherDay, strange, own }
}
/** The same length inside of the day: what goes on after six ends there, what begins before nine begins then. */
const within = ({ from, minutes }: Times) => mins(from) < OPEN && minutes <= CLOSE - OPEN ? { from: hhmm(OPEN), to: hhmm(OPEN + minutes) } : bySix(minutes)
const same = (a: Range, b: Range) => a.from === b.from && a.to === b.to
/** One is a part of the other, or longer or shorter than it. */
const partOf = (a: Range, b: Range) => !!b.from && (a.from === b.from || a.to === b.to || (a.from > b.from && a.to < b.to))
/** It goes on where a report ends, or ends where one begins, also with a break. */
function goesOn(a: Range, b: Range, next: boolean) {
  const gap = a.from >= b.to ? mins(a.from) - mins(b.to) : mins(b.from) - mins(a.to)
  return next ? gap >= 0 && gap <= 120 && (gap % STEP === 0 || even(a)) : gap === 0
}
/** The times in the lists that the app looked up: "copy that day", "log them". They have two columns or one. */
const listed = (tables: Table[]) => tables.flatMap(({ rows }) => rows.flatMap(row => row.flatMap((cell, i) => {
  const [, from, to] = /^(\d\d:\d\d)(?:\s*[-–]\s*(\d\d:\d\d))?$/.exec(cell) ?? [], end = to ?? row[i + 1]
  return from && /^\d\d:\d\d$/.test(end ?? '') ? [{ from, to: end }] : []
})))
/** The hours of another report, in whatever words: "what I did on Tuesday", "אותו דבר". */
const ONCE_MORE = /\b(?:same|like|as\s+(?:on|in|i)|again|once\s+more|copy|duplicate|repeat|what\s+(?:i|we)|log\s+(?:them|it|those))\b|(?<!\p{L})[ושלבה]{0,2}(?:כמו|כפי|אות[והםן]|שוב|מה\s+ש\p{L}+|\p{L}?העת[יק]\p{L}*|\p{L}?שכפל\p{L}*)(?!\p{L})/iu
const ALSO = /\b(?:also|too|as\s+well)\b|(?<!\p{L})ו?גם(?!\p{L})/iu
/** Another report of the same hours, whatever its length is: "the same, but 3 hours", "on Monday only 3 hours". */
const SAME_ONE = /\bsame\s*(?:$|[,.;]|(?:thing|hours|times?|again|as|but|on|for|today|yesterday|[a-z]+day)\b)|\b(?:only|just)\b|(?<!\p{L})ו?(?:אותו\s+ה?דבר|אותן\s+ה?שעות|כנ["״]ל|רק)(?!\p{L})/iu
const SAME_HOURS = /\bsame\s+(?:hours|times?)\b|(?<!\p{L})[בל]?אות(?:ן|ם)\s+ה?(?:שעות|זמנים)(?!\p{L})/iu
const LENGTH = new RegExp(String.raw`(?<![\p{L}\d])${MUCH}`, 'iu')
/** What was done after another report: "then Acme", "continued with Acme", "next: 2 hours", "Acme 2 hours after that". "Continued the migration" and "the next sprint" are words of the work. */
const LIGHT = String.raw`(?:i|we|did|had|was|were|went|moved|work(?:ed|ing)?|on|to|with|for|at|another|an?|the|some|more|also|עם|על|את|עוד|גם|היה|היו|יש|של|אצל|עבדתי|עשיתי|הייתי|לעבוד|לעבודה)`
const LEADS = new RegExp(String.raw`(?:${NEXT.source})(?:[\s,:;–-]+${LIGHT}(?!\p{L}))*[\s,:;–-]*(?:[ובלמשהכ]{0,3}${NAME[0]}|${MUCH})|^(?:and\s+|ו)?(?!(?:next|breaks?|lunch|pause)\b)(?:${NEXT.source})|(?:${NEXT.source})[\s.!]*$|(?:\bafter|(?<!\p{L})ו?(?:אחרי|לאחר))\s+(?:the\s+)?[ובלמשהכ]{0,3}${NAME[0]}`, 'iu')
const PARALLEL = /(?<!\p{L})(?:במקביל|חופפ\p{L}*|בו[-\s]?זמנית|באותו\s+ה?זמן|תוך\s+כדי)(?!\p{L})|\b(?:(?:in\s+)?parallel|at\s+the\s+same\s+time|simultaneous(?:ly)?|meanwhile|alongside|overlap\w*)\b/iu
/** "Then" right in front of the words of a report, also as a break of an hour. */
const THEN = new RegExp(`(?:${NEXT.source})(?:\\s+(?:של|of|for))?(?:\\s*${MUCH})?[\\s,;:–-]*$`, 'iu')
/** Which of these times the words name. "The same for Dec 4" means them later on. */
export function namedIn(rows: Pick<StepRow, 'from' | 'to' | 'minutes'>[], words: string): Range[] {
  const clocks = clocksIn(words), like = AS_BEFORE.test(words)
  return rows.flatMap(row => {
    const times = timesOf(row)
    // An odd time that no number of theirs says is one of the engine, which the app has replaced.
    const said = times?.from && (even(times) || clocks.some(clock => hits(times.from, clock) || hits(times.to, clock))) && heard(times, words, clocks) === 'theirs'
    return times?.from && ((like && !late(times)) || said) ? [{ from: times.from, to: times.to }] : []
  })
}

/**
 * said: what the person wrote about these reports. now: what of it came since the last step that is done. tables: what was
 * looked up for the engine. earlier: the times that were named for the reports before these.
 */
export type Words = { said: string; now?: string; tables?: Table[]; earlier?: Range[] }
/** The times of every row, as the app takes them. */
export function timesOfRows({ kind, rows }: Pick<Step, 'kind' | 'rows'>, meetings: (VMeeting | undefined)[], facts: Facts, { said, now, tables = [], earlier = [] }: Words): (Times | null)[] {
  const mark = marked(facts.routes, facts.customers.keys()), flat = (text: string) => text.split('\n').map(line => mark(plainText(line).replace(/\s+/g, ' ').trim())).filter(Boolean).join('\n'), all = flat(said), clocks = clocksIn(all), next = NEXT.test(all)
  /** What was said now. In a change, what was said before is in the draft. */
  const news = kind !== 'change' ? all : now === undefined ? all.slice(all.lastIndexOf('\n') + 1) : flat(now)
  const reports = [...facts.reports.values()].filter(report => report.from).map(untilLast), known: (Range & { suggested?: boolean })[] = [...facts.draft, ...listed(tables), ...earlier]
  const names = (times: Times, words: string, start?: boolean) => ['theirs', 'near'].includes(heard(times, words, undefined, start))
  const out = rows.map((row, i) => {
    const times = timesOf(row, meetings[i]), meeting = meetings[i]
    // A meeting has the hours of the calendar, also when an engine makes room for it in the evening.
    return !meeting || !times?.from || !late(times) || times.from === meeting.from || times.to === meeting.to || names(times, all) || moves(times, all) ? times : timesOf({ from: meeting.from, to: '', minutes: times.minutes })
  })
  // The app itself draws nothing beyond the day, unless it is longer than that.
  const named = (times: Range) => (!inDay(times) && (late(times) || mins(times.to) - mins(times.from) <= CLOSE - OPEN)) || !even(times) || !!(asksRandom(all) ? sureOf(times) === 'theirs' : sureOf(times))
  const sureOf = (times: Range) => heard({ ...times, minutes: mins(times.to) - mins(times.from) }, all, clocks)
  // A report of the draft that is gone, with one of its task and its length at another time: it was moved, whatever the word for that was.
  // Nobody moves it to 17:42 without saying so.
  const olds = kind !== 'change' || asksRandom(news) ? [] : facts.draft.filter(old => old.from), gone = olds.filter(old => !rows.some(({ date }, i) => date === old.date && out[i] && same(old, out[i]!)))
  const routes = rows.map(({ task }) => byNumber(facts.tasks, 't', task)?.id ?? ''), changed = routes.map(id => gone.some(old => old.routeId === id))
  /** A report of the draft with those that went on from it. */
  const onward = (old: Range & { date: string }): Range => { const next = facts.draft.find(({ date, from }) => date === old.date && from === old.to && from > old.from); return next ? { from: old.from, to: onward(next).to } : old }
  /**
   * Where a report was in the draft, whatever its length is now. In "From 17 Acme an hour, Globex 2 hours" both of them were in the evening.
   * One that was added was nowhere. Then there are more of its task than before.
   */
  const before = routes.map(id => {
    const own = olds.filter(old => old.routeId === id && !rows.some(({ date }, i) => date === old.date && routes[i] === id && out[i] && same(old, out[i]!)))
    return routes.filter(other => other === id).length > facts.draft.filter(old => old.routeId === id).length ? [] : own.map(old => {
      const { from, to } = onward(old)
      return mins(from) >= EVE * 60 && names({ from, to, minutes: mins(to) - mins(from) }, all) ? { from, to } : old
    })
  })
  const moved = rows.map((_, i) => {
    const at = gone.findIndex(old => out[i]?.from && (even(out[i]!) || (mins(out[i]!.from) - mins(old.from)) % STEP === 0) && mins(old.to) - mins(old.from) === out[i]!.minutes && old.routeId === routes[i])
    return at >= 0 ? gone.splice(at, 1)[0] : undefined
  })
  /** The words that an engine copied for a report, with the lines of the text. */
  const line = all.replace(/\n/g, ' '), owns = rows.map(row => { const own = flat(row.said).replace(/\n/g, ' '), at = line.indexOf(own); return at < 0 ? own : all.slice(at, at + own.length) })
  const whose = rows.map(({ task, customer }) => byNumber(facts.tasks, 't', task)?.customerName || customer.trim())
  const { who, left } = customersOf(whose.map((customer, i) => ({ customer, own: owns[i] })), all, kind === 'change' ? all.slice(0, Math.max(0, all.length - news.length)) : all, facts.routes)
  const called = who(news)
  /** They name its customer, or one that no report has. */
  const its = (i: number, names: Iterable<string>) => [...names].some(name => name === whose[i] || !whose.includes(name))
  /**
   * These words stand between two customers and are about the second one. They say its hours, "17-19, Acme, 20-22, Orchid", or its evening,
   * "Acme 9-18, in the evening, Orchid 2 hours". "Acme, 9-18, Orchid" and "Acme 3 hours, in the evening, Orchid 3 hours" are about the first one.
   */
  const says = (i: number, { part, behind, next }: Part) => {
    const times = out[i], hours = clocksIn(part), before = out.filter((other, j): other is Times => !!other?.from && behind.includes(whose[j]))
    const begins = ({ from }: Range) => hours.some(clock => !clock.part && clock.side !== 'to' && hits(from, clock)), ends = ({ to }: Range) => hours.some(clock => !clock.part && clock.side !== 'from' && hits(to, clock))
    if (!times?.from || before.some(other => begins(other) && ends(other))) return false
    return begins(times) || ends(times) || (its(i, next) && !inDay(times) && names(times, part) && !before.some(other => begins(other) || ends(other) || names({ from: other.from, to: hhmm(mins(other.from) + STEP), minutes: STEP }, part)))
  }
  const things = rows.map(({ date, task }, of) => ({ of, customer: whose[of], task, date, route: byNumber(facts.tasks, 't', task) }))
  /** The words name exactly these hours. */
  const exactly = (i: number, words: string) => !!out[i]?.from && heard(out[i]!, words) === 'theirs'
  const { marks, partsIn, itsTask, clear, firstOf, otherDay, strange, own: ownOf } = tellers(things, rows.length, news, who, facts.today, exactly)
  /** Only other customers were named now, or only other tasks of its customer. */
  const others = (i: number) => {
    const named = marks[i].length ? partsIn(news).flatMap(({ tasks, whose: names }) => tasks.get(whose[i])?.to ?? (names.has(whose[i]) ? rows[i].task : [])) : []
    return (called.length > 0 && !called.includes(whose[i])) || (named.length > 0 && !named.includes(rows[i].task))
  }
  /** The parts of these words that are about a report. What stands behind all customers is about each of them, and what stands between two is about the first, or it says something about the second. */
  const partsFor = (texts: string[], i: number) => {
    const mixed = !!whose[i] && whose.some(name => name && name !== whose[i]), all = mixed || clear[i].any ? texts.map(partsIn) : [], named = mixed && all.flat().some(({ whose: named }) => named.has(whose[i]))
    const every = all.map(parts => named ? parts.filter(one => one.whose.size ? its(i, one.whose) : one.behind.length ? its(i, one.behind) || says(i, one) : !one.next.length || its(i, one.next)) : parts)
    // Nobody can say which of these words are about it.
    if (!named && !every.flat().some(one => strange(i, one) >= 0)) return [{ part: texts.join('\n'), whose: new Set<string>(), tasks: new Map<string, Tell>(), led: false }]
    return every.flatMap(parts => ownOf(i, parts))
  }
  // The name alone, "Acme" of "Acme and Orchid at 17", does not say whose the hour is.
  const bare = owns.map(own => !!own && !timed(own))
  /** What was said now, only for a report that is not inside of the day. */
  const told = out.some(times => times?.from && !inDay(times)) ? partsIn(news) : [], begin = told.findIndex(({ whose, tasks }) => whose.size + tasks.size)
  /** What is about several of them, whoever has it in their words: "…, both in the evening", or a line without any customer, "In the evening:". */
  const always = (i: number) => begin < 0 ? [] : told.filter(one => !one.whose.size && !one.next.length && (!one.behind.length || left.has(whose[i]) || its(i, one.behind)) && strange(i, one) < 0).map(({ part }) => part)
  let end = 0
  const starts = told.map(({ part }) => { const at = news.indexOf(part, end); end = at + part.length; return at })
  /** Where a report stands in these words: where its own ones do, or its customer. For one that the app does not know only what stands in front of all counts. */
  const places = whose.map((name, i) => {
    const from = owns[i] ? news.indexOf(owns[i]) : -1, copied = from < 0 ? [] : told.flatMap(({ part }, at) => starts[at] < from + owns[i].length && starts[at] + part.length > from ? [at] : [])
    const own = copied.length < told.length ? copied.filter(at => !told[at].whose.size || its(i, told[at].whose)) : []
    const at = told.flatMap((one, at) => one.whose.has(name) && !otherDay(i, one) && (strange(i, one) < 0 || at < firstOf(i, told)) ? [at] : []), mine = [at.filter(at => own.includes(at)), own, at].find(({ length }) => length)
    return begin < 0 ? [begin] : mine ?? (name && others(i) && !left.has(name) ? [] : [begin])
  })
  /** The words in front of the customer there: "in the evening" of "Acme 9-18, in the evening Orchid 2 hours and Globex an hour". The hour of "an hour from 18 Orchid" is only that one's. */
  const front = (at: number, i: number) => {
    if (at < 0) return news
    const { part, whose: named, tasks } = told[at], words = part.split(/(?<=\s)/), name = words.findIndex((_, n) => who(words.slice(0, n + 1).join('')).length)
    const opening = named.size ? words.slice(0, Math.max(0, name)).join('') : tasks.size ? part.slice(0, Math.min(...[...tasks.values()].map(({ at }) => at))) : ''
    if (at === begin) return [...told.slice(0, at).map(({ part }) => part), opening].join(', ')
    const from = told.slice(0, at).map(({ whose: named, line }) => named.size > 0 || line < told[at].line).lastIndexOf(true) + 1
    return [...told.slice(from, at).filter(one => !one.behind.length || says(i, one)).map(({ part }) => part), opening].join(', ').split(LENGTH)[0]
  }
  /** What the person wrote, without the words of the other reports, also where an engine copied the whole text for each of them. */
  const parts = owns.map((own, i) => {
    const rest = owns.filter((other, j) => other && !bare[i] && !bare[j] && !other.includes(own) && !own.includes(other))
    const [ahead, behind] = out[i]?.from && !inDay(out[i]!) ? [places[i].map(at => front(at, i)), always(i)] : [[], []]
    return partsFor([...new Set([...ahead, own, clear[i].any ? news : rest.reduce((text, other) => text.split(other).join(' '), news), ...behind])], i)
  }), texts = parts.map(own => own.map(({ part }) => part).join('\n'))
  // "Acme 2 hours and Orchid 3 hours from 17": an hour behind the last length is the one of those in front of it as well, when one of them begins there.
  rows.forEach(({ date }, z) => {
    const last = texts[z].split(LENGTH).slice(1).pop() ?? texts[z], hours = clocksIn(last).filter(clock => clock.side !== 'to' && !clock.bare), starts = rows.map((row, i) => row.date === date && out[i]?.from || '')
    const named = starts.filter(from => from && hours.some(clock => hits(from, clock))).sort()
    if (named.length && !named.includes(starts[z])) starts.forEach((from, i) => { if (from >= named[0] && from < starts[z]) texts[i] += `\n${last}` })
  })
  /** After six the hours of another report count only when these words mean them. One with a length of its own has hours of its own. */
  const measured = (i: number) => { const own = partsFor([owns[i] && !(bare[i] && (clear[i].any)) ? owns[i] : news], i).map(({ part }) => part).join(', '); return LENGTH.test(own) && !SAME_ONE.test(own) }
  const meant = (i: number) => !late(out[i]!) || (!measured(i) && (ONCE_MORE.test(texts[i]) || ALSO.test(texts[i])))
  /** It lies over a report that HRS has. Then it is no matter that a report of another day has the same hours. */
  const onTop = (i: number) => reports.some(({ date, from, to }) => date === rows[i].date && from < out[i]!.to && out[i]!.from < to)
  /** "The same for Dec 4": the app or an engine chose these hours for the other day, and here something is there already. */
  const again = (old: Range & { suggested?: boolean }, i: number) => !!old.suggested && !named(old) && onTop(i) && !SAME_HOURS.test(texts[i]), free = rows.map(({ date }, i) => !!out[i]?.from && facts.draft.some(old => old.date !== date && same(old, out[i]!) && again(old, i)))
  // first: a report that goes on behind this one belongs to what was named as well. stood: it was there before, and nobody spoke of its hours now.
  // In the day an hour of another report says nothing about it, either: "add Globex at 9".
  const first = rows.map(() => false), stood = rows.map(() => false), about = rows.map((row, i): Said => {
    const times = out[i], words = texts[i]
    if (!times?.from) return 'theirs'
    // What stays in the draft, goes from there to another day, and "like yesterday". That another report was in the evening is no reason for this one.
    if (meetings[i] || facts.draft.some(old => same(old, times) && (old.date === row.date || (meant(i) && !again(old, i)) || moved[i] === old || gone.includes(old))) || (meant(i) && known.some(other => same(other, times) && !again(other, i))) || reports.some(other => other.date !== row.date && same(other, times) && ((inDay(other) && !onTop(i)) || (ONCE_MORE.test(words) && meant(i))))) {
      first[i] = named(times)
      stood[i] = !names(times, news) || (kind === 'change' && mins(times.from) < EVE * 60 && others(i))
      return 'theirs'
    }
    // A longer, a shorter or a divided report keeps the start that was named or set in the draft. So does "the same for Dec 4, an hour less". After six it goes on only when that one did.
    const kept = [...earlier.filter(old => meant(i) && (old.from === times.from || old.to === times.to)), ...facts.draft.filter(old => (old.date === row.date ? partOf(times, old) : gone.includes(old) && old.from === times.from) && (!old.suggested || named(old)))]
    const usual = !free[i] && AS_BEFORE.test(words) && (!late(times) || [...known, ...reports].some(old => late(old) && partOf(times, old)))
    const stays = (old: Range) => (!late(times) || late(old)) && (mins(times.from) >= OPEN || mins(old.from) < OPEN)
    const theirs = (moved[i] && (!late(times) || late(moved[i]!))) || (!inDay(times) && before[i].some(stays)) || usual || (kind === 'change' && moves(times, words)) || kept.some(stays) ? 'theirs' : heard(times, words, undefined, changed[i] || undefined) || (kept.length ? 'six' : '')
    first[i] = theirs === 'theirs' || theirs === 'near'
    return theirs
  })
  /** It says "then", or that stands right in front of it. In the evening nothing else in the text does. */
  const follows = (i: number) => {
    const own = owns[i], at = own ? all.lastIndexOf(own) : -1
    return !late(out[i]!) ? next : LEADS.test(own) || (at > 0 && THEN.test(all.slice(Math.max(0, at - 50), at))) || [...parts[i], ...told.filter(({ part }) => own && part.includes(own))].some(one => one.led && (one.whose.has(whose[i]) || itsTask(i, one)))
  }
  /** The evening of another day is the one of this report, too: the same task, or "the same". */
  const alike = (i: number, j: number) => meant(i) || (!measured(i) && (rows[i].task || rows[i].customer) === (rows[j].task || rows[j].customer))
  /** The words of this report name an hour, or the evening. So do those of the one that it goes on from. */
  const evening = texts.map((words, i) => about[i] === 'near' && (clocksIn(words).some(({ sure }) => sure) || PARTS.some(({ to, words: named }) => to > CLOSE && named.test(words))))
  /** The nine of "Acme 9-18" is the one in the morning, so nobody means nine in the evening with it. */
  const taken = ({ at, exact }: Clocks[number]) => !exact && at < 720 && out.some(times => times?.from && [times.from, times.to].some(time => mins(time) === at))
  /** An hour was named where one of these reports ends and the next one begins. "Acme 16-18, Globex 3 hours" says nothing about Globex. */
  const parted = (some: number[], hours: Clocks) => {
    const ends = some.flatMap(i => [out[i]!.from, out[i]!.to]).sort()
    return ends.some(time => time > ends[0] && time < ends[ends.length - 1] && hours.some(clock => !clock.part && hits(time, clock) && (mins(time) < 720 || !taken(clock))))
  }
  /** The report that this one was found to go on from. */
  const leads = new Map<number, number>()
  /** All that go on from each other around this report, also inside of the day: "At 16, Acme an hour, Orchid an hour and Globex 2 hours". */
  const rowOf = (i: number, row = new Set<number>()): Set<number> => {
    row.add(i)
    rows.forEach(({ date }, j) => {
      const meets = first[i] && first[j] && !stood[j] && !!out[j]?.from && (out[j]!.to === out[i]!.from || out[i]!.to === out[j]!.from)
      if (!row.has(j) && date === rows[i].date && (meets || leads.get(i) === j || leads.get(j) === i)) rowOf(j, row)
    })
    return row
  }
  /**
   * The evening of that report is the one of this one, too. It is "the same", its own words say where their row begins, or those in front of an
   * earlier customer do: "From 17 Acme 3 hours and Globex 3 hours". In "Acme from 17 for 3 hours, Globex 3 hours" nobody named the hours of Globex.
   */
  const shares = (i: number, j: number) => {
    // Of those that nobody can tell from each other only the words about each of them count.
    const own = left.has(whose[i]) ? (EACH.test(news) ? always(i).join('\n') : '') : others(i) ? '' : texts[i], start = changed[i] || MOVES.test(`${front(begin, i)}\n${own}`)
    // The words in front of all are about each of them, and those in front of a later one about what follows in the same sentence. "In the evening:" goes on behind that.
    const behind = (at: number, words: string) => at === begin || places[i].some(mine => mine >= at && (told[mine].line === told[at].line || /:\s*$/.test(words)))
    return [...rowOf(j)].some(k => {
      const from = [i, j, k].map(n => out[n]!.from).sort()[0], to = [i, j, k].map(n => out[n]!.to).sort()[2], times = { from, to, minutes: mins(to) - mins(from) }
      if (meant(i) && (same(out[i]!, out[j]!) || mins(from) >= EVE * 60)) return true
      // A report of the draft that nobody spoke of names nothing, and one without a word only made room for another.
      if (stood[j] || (others(i) && !owns[i])) return false
      return places[k].some(at => { const words = front(at, k); return behind(at, words) && names(times, words, start) && !parted([i, j, k], clocksIn(words)) }) || (!!own && names(times, own, start) && !parted([i, j], clocksIn(`${own}\n${texts[j]}`)))
    })
  }
  // "Yesterday 19-21 Globex, same today", "8-17, on Tuesday only 6 hours", and "from 19:00 Northwind 2 hours, then Globex".
  for (let more = true; more;) {
    more = false
    rows.forEach(({ date }, i) => {
      if (about[i] || free[i]) return
      const then = follows(i), lead = rows.findIndex((row, j) => about[j] && out[j]?.from && (same(out[i]!, out[j]!) || (first[j] && (row.date === date ? goesOn(out[i]!, out[j]!, then || late(out[i]!)) && (then || late(out[i]!) || !parted([i, j], clocks)) : out[i]!.from === out[j]!.from || out[i]!.to === out[j]!.to))) &&
        (row.date === date ? then || !late(out[i]!) || shares(i, j) : alike(i, j)))
      // "Then" names no hour, so behind a report of HRS it goes on until six. Neither does the start of another day, nor the afternoon.
      if (lead < 0 && (late(out[i]!) || !(next && reports.some(report => report.date === date && goesOn(out[i]!, report, next))))) return
      const six = lead >= 0 && late(out[i]!) && !same(out[i]!, out[lead]!) && (rows[lead].date === date ? about[lead] === 'near' && !evening[lead] : !late(out[lead]!))
      about[i] = lead < 0 ? 'theirs' : six ? 'six' : about[lead]
      first[i] = lead < 0 || (first[lead] && !six)
      if (lead >= 0) evening[i] = evening[lead]
      if (lead >= 0 && rows[lead].date === date && !stood[lead]) leads.set(i, lead)
      more = true
    })
  }
  for (const date of new Set(rows.map(row => row.date))) {
    const mine = rows.map((_, i) => i).filter(i => rows[i].date === date && about[i] !== 'theirs'), own = mine.filter(i => about[i] !== 'near').sort((a, b) => mins(out[a]!.from) - mins(out[b]!.from))
    if (!mine.length) continue
    const beside = (skip: number[]) => [...reports.filter(report => report.date === date), ...out.filter((times, i): times is Times => !!times?.from && rows[i].date === date && !skip.includes(i))]
    // What has to end at six begins earlier, and what was early begins at nine. When something is there already, the app finds another place.
    for (const i of mine.filter(i => about[i] === 'six')) {
      const { minutes } = out[i]!, back = within(out[i]!)
      if (back && beside([i]).every(({ from, to }) => back.from >= to || back.to <= from)) out[i] = { ...back, minutes }
      else about[i] = ''
    }
    const open = mine.filter(i => !about[i]), behind = [...beside([]), ...[...facts.meetings.values()].filter(meeting => meeting.date === date)].map(({ to }) => to)
    const over = (i: number) => !PARALLEL.test(all) && beside([i]).some(({ from, to }) => from < out[i]!.to && out[i]!.from < to)
    // One that is moved can stand in the way of the others, so they are placed together.
    const away = !open.every(i => (even(out[i]!) || behind.includes(out[i]!.from)) && inDay(out[i]!) && !over(i))
    // The others go back to the quarter of an hour. What follows another report still does.
    let back = 0
    for (const i of mine) {
      const { from, to, minutes } = out[i]!, start = mins(from)
      if (away && !about[i]) {
        out[i] = { from: '', to: '', minutes }
        continue
      }
      back = even(out[i]!) ? 0 : behind.includes(from) ? back : start % STEP
      out[i] = { from: hhmm(start - back), to: hhmm(mins(to) - back), minutes, ...(own.includes(i) ? { chosen: true } : {}) }
    }
  }
  return out
}

const plainly = (said: string) => said.split('\n').map(line => plainer(line)).join('\n')
/** Whether the words of a change name these hours: with a clock, a part of the day, "like yesterday", or because the report moves. day: to another day, which says nothing about its hours. */
export function namesHours(times: Range, said: string, day = false) {
  const words = plainly(said)
  return AS_BEFORE.test(words) || moves(times, words, day || !inDay(times)) || ['theirs', 'near'].includes(heard({ ...times, minutes: mins(times.to) - mins(times.from) }, words, undefined, true))
}
/** What these words say about a report of these customers. A part that names only others says nothing about it, as long as they are named somewhere else. */
export function saidAbout(words: string, routes: Route[]) {
  let parts: ReturnType<typeof partsOf> | undefined
  const mark = marked(routes), who = customersIn(routes)
  return (...customers: string[]) => {
    if (!customers.length) return mark(words)
    parts ??= partsOf(words, who)
    const about = ({ whose }: { whose: Set<string> }) => customers.some(customer => whose.has(customer))
    return parts.some(about) ? parts.flatMap(one => !one.whose.size || about(one) ? [mark(one.part)] : []).join('\n') : mark(words)
  }
}

/** The same for every change of this message: several reports of these customers are told apart by the task and the day. */
export function saidOfEach(words: string, { routes, today }: Pick<Facts, 'routes' | 'today'>, things: Thing[], times: (Times | null)[]) {
  const mark = marked(routes), about = saidAbout(words, routes)
  const { partsIn, itsTask, clear, strange, own } = tellers(things, times.length, words, customersIn(routes), today, (i, part) => !!times[i]?.from && heard(times[i]!, plainly(part)) === 'theirs')
  return (i: number) => {
    const customers = things.flatMap(({ of, customer }) => of === i ? [customer] : [])
    if (!clear[i].any) return about(...customers) || about()
    const parts = partsIn(words), tells = parts.map(one => !!one.day?.to || one.tasks.size > 0), its = parts.map(({ whose }) => customers.some(customer => whose.has(customer)))
    // "Acme design 2 hours, in the evening, Acme support 3 hours": what stands between two of them is about the first one.
    const between = (k: number) => {
      const near = (at: number) => parts[at]?.line === parts[k].line, before = tells.lastIndexOf(true, k), after = tells.indexOf(true, k)
      return !tells[k] && !parts[k].whose.size && !EACH.test(parts[k].part) && before >= 0 && near(before) && near(after) && strange(i, parts[before]) >= 0
    }
    return own(i, parts.filter((one, k) => (!its.includes(true) || !one.whose.size || its[k] || itsTask(i, one)) && !between(k))).map(({ part }) => mark(part)).join('\n')
  }
}

/** The times of an edit. Hours before nine or after six that nobody named are only its length, and that ends at six (exactForm). */
export function hoursOfEdit(edit: StepEdit, held: VReport, said: string): Pick<StepEdit, 'from' | 'to' | 'minutes'> {
  const { from, to, minutes } = untilLast(edit), report = untilLast(held)
  const length = minutes || report.durationMinutes || 0, start = from ? timesOf({ from, to: '', minutes: length }) : null
  const times = from || to ? timesOf({ from: from || (to && minutes ? '' : report.from), to: to || (minutes ? '' : report.to), minutes: length }) ?? start : null
  const was = report.from ? { from: report.from, to: report.to } : null
  // "To the morning" and "to the afternoon" say where in the day it goes.
  if (times?.from && (late(times) ? !late(report) : !inDay(times) && !(was && mins(was.from) < OPEN)) && !namesHours(times, said))
    return { from: '', to: '', minutes: times.minutes, ...(heard(times, plainly(said)) === 'six' ? { ...within(times), minutes: 0 } : {}) }
  // The form knows no end at 24:00, so it gets both times. When HRS has only the hours of this report, it gets the whole length as well.
  const whole = timesOf({ from, to, minutes })
  return whole?.to === LAST ? { from: whole.from, to: LAST, minutes: was ? 0 : whole.minutes } : { from, to, minutes: from && to ? 0 : minutes }
}

/** Whether an edit has random hours that nobody works at. There the engine chooses, because the report has its times already. */
export function oddEdit(edit: StepEdit, report: VReport, said: string): boolean {
  const words = said.split('\n').pop()!, times = timesOf({ from: edit.from || (edit.to && edit.minutes ? '' : report.from), to: edit.to, minutes: edit.minutes || report.durationMinutes || 0 })
  if (!(edit.from || edit.to) || !times?.from || !asksRandom(words)) return false
  const about = heard(times, words)
  return about !== 'theirs' && !(even(times) && (about === 'near' || inDay(times)))
}
