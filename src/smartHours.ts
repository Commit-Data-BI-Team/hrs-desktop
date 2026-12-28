import { cutNote, plainText } from './smartNote'
import { parseClock, parseSmartTime, SPOKEN_HOUR } from './smartTime'

// Hours the way people say them, written out as a 24-hour clock before anything else reads the sentence: "8.30-17.00",
// "9-5", "משמונה בבוקר עד שתיים בצהריים", "2-4 אחה"צ", "9am-5pm". Only plain cases; everything else, and a note, stays
// exactly as it was typed.

const L = String.raw`(?<![\p{L}\p{N}_:/.-])`, R = String.raw`(?![\p{L}\p{N}_/]|[.:]\d)`

// "8.30-17.00": after the dot stands 00 or more than 12, so neither side can be a day and a month.
const DOTTED = /(?<![\d./:])([01]?\d|2[0-3])\.(00|1[3-9]|[2-5]\d)\s*[-–—]\s*([01]?\d|2[0-3])\.(00|1[3-9]|[2-5]\d)(?![\d./:])/g

const DOT_LEFT = /(?<![\d./:])([01]?\d|2[0-3])\.(00|15|30|45)(\s*(?:[-–—]|עד\s|to\s|until\s|till\s)\s*)([01]?\d|2[0-3])(?::([0-5]\d))?(?![\d./:]|\s*(?:שע|h|%))/gi
const DOT_RIGHT = /(?<![\d./:])([01]?\d|2[0-3])(?::([0-5]\d))?(\s*(?:[-–—]|עד\s|to\s|until\s|till\s)\s*)([01]?\d|2[0-3])\.(00|15|30|45)(?![\d./:]|\s*(?:שע|h|%))/gi

const PARTS: [string, (hour: number) => number | null][] = [
  [String.raw`(?:ב|לפנות\s+)בוקר|in\s+the\s+morning|a\.?m\.?`, h => (h < 12 ? h : null)],
  [String.raw`בצו?הריי?ם`, h => (h < 5 ? h + 12 : h > 9 ? h : null)],
  [String.raw`אחרי?\s+ה?צו?הריי?ם|אחה["״'׳]{0,2}צ|in\s+the\s+afternoon|p\.?m\.?`, h => (h < 12 ? h + 12 : h)],
  [String.raw`בערב|in\s+the\s+evening`, h => (h > 3 && h < 12 ? h + 12 : h > 15 ? h : null)],
  [String.raw`בלילה|at\s+night`, h => (h < 6 ? h : h > 7 && h < 12 ? h + 12 : h > 19 ? h : null)]
]
const PART = PARTS.map(([words]) => words).join('|'), CLOCK = String.raw`\d{1,2}(?::\d{2}|\s+ו(?:חצי|רבע))?|${SPOKEN_HOUR}`, HALF = /^(\d+)\s+ו(חצי|רבע)$/u
const pair = (start: string, to: string) => new RegExp(`${L}(${start})(${CLOCK})\\s*(${PART})?${to}(${CLOCK})\\s*(${PART})?${R}`, 'giu')
const RANGE = pair(String.raw`(?:from\s+|ו?מ(?:ה?שעה\s+)?[-־]?\s*|ב(?:שעה\s+)?[-־]?\s*|ל[-־]?|ו[-־]?)?`, String.raw`\s*(?:(?:until|till|to)\s|ו?עד\s(?:\s*ל?ה?שעה\s)?|[-–—־])\s*`)
const BETWEEN = pair(String.raw`(?:between|בין)\s+`, String.raw`\s+(?:and\s+|ל[-־]?\s*)`)
const FROM_TO = pair(String.raw`(?:ו?מ(?:ה?שעה\s+)?[-־]?\s*)?`, String.raw`\s*(?:ל(?:שעה\s+)?[-־]?)\s*`)
const DAY_NAMES = /(?<!\p{L})(?:(?:on|last|next)\s+)?(?:sun|mon|tues|wednes|thurs|fri|satur)day(?!\p{L})|(?<!\p{L})ב?יום\s+(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|[א-ו]['׳])(?!\p{L})|(?<!\p{L})ב?שבת(?!\p{L})/giu
const ONE = new RegExp(String.raw`${L}(ו?[מב][-־]?)?(${CLOCK})\s*(${PART})${R}`, 'giu')
const LED = /(?:^|\s)(?:from|at|until|till|to|starting|starts|ו?עד|(?:עד\s+)?[במל]?ה?שעה)\s+$/iu

// "בין השעות 9 ל-12", "בין 9 עד 12", "between the hours of 9 and 12"
const HOURS_BETWEEN = new RegExp(String.raw`(?<!\p{L})(?:בין\s+ה?שעות\s+(${CLOCK})\s*(?:\s[ול][-־]?\s*|\sעד\s+|[-–])\s*|בין\s+(${CLOCK})\s+עד\s+)(?=\d)`, 'giu')
const HOURS_OF = new RegExp(String.raw`(?<!\p{L})between\s+(?:the\s+)?hours\s+(?:of\s+)?(${CLOCK})\s*(?:\s(?:and|to|until|till)\s|[-–])\s*(?=\d)`, 'giu')
// "2,5 שעות", "3 hours and a half", "one and a half hours", "half an hour", "three hours"
const NUMBERS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'], N = String.raw`an?|${NUMBERS.slice(1).join('|')}|\d{1,2}`
const COMMA = /(?<![\d.,:/])(\d{1,2}),(5|25|50|75)(?=\s*(?:שע(?:ות|ה)|h(?:ou)?rs?(?![a-z])|h(?![a-z])))/giu
const SPELT = new RegExp(String.raw`(?<![\p{L}\p{N}.,:/-])(?:(${N})\s+(?:and\s+a\s+(half|quarter)\s+hours?|(?:hours?|hrs?)\s+and\s+a\s+(half|quarter))|(${NUMBERS.slice(1).join('|')})\s+(?:hours?|hrs?)|(half)\s+an?\s+hour|(quarter)\s+(?:of\s+)?an?\s+hour)(?![\p{L}\p{N}])`, 'giu')
const spelt = (_: string, n = '', a?: string, b?: string, whole?: string, half?: string) => {
  const said = String(whole ?? n).toLowerCase(), count = /\d/.test(said) ? Number(said) : /^an?$/.test(said) ? 1 : Math.max(0, NUMBERS.indexOf(said)), part = (a ?? b ?? '').toLowerCase()
  return `${count + (whole ? 0 : part ? (part === 'half' ? 0.5 : 0.25) : half ? 0.5 : 0.25)}h`
}
// The part of the day right beside the hours is no word of the work, and "הבוקר" is today.
const HOURS = String.raw`(?:[01]?\d|2[0-3])(?::[0-5]\d)?\s*[-–—]\s*(?:[01]?\d|2[0-3])(?::[0-5]\d)?(?![\p{L}\p{N}:./])`
const TODAY = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:this\s+(?:morning|afternoon|evening)|הבוקר|הערב)(?=\s+${HOURS})|^\s*(?:this\s+(?:morning|afternoon|evening)|הבוקר|הערב)(?=\s+\p{L})`, 'giu')
const PART_AHEAD = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${PART}|(?<=(?:day|\d)\s+)(?:morning|afternoon|evening|night))\s+(?=${HOURS})`, 'giu')
const PART_BEHIND = new RegExp(String.raw`(?<=(?<![\d./:])${HOURS})\s+(?:${PART})(?![\p{L}\p{N}])`, 'giu')

// "started at 8 finished at 17", "התחלתי ב-8 סיימתי ב-17"; "עד השעה 11"; "2h30"; "שעה אחת"
const BEGAN = String.raw`(?:(?:i\s+)?(?:start(?:ed|ing|s)?|began|came(?:\s+in)?|arrived|got\s+in)|ו?(?:התחלתי|הגעתי|נכנסתי|התחלנו))`, ENDED = String.raw`(?:(?:i\s+)?(?:finish(?:ed|ing|es)?|end(?:ed|ing|s)?|left|stop(?:ped|s)?)|ו?(?:סיימתי|יצאתי|עזבתי|גמרתי|סיימנו))`
const TOLD = new RegExp(String.raw`(?<!\p{L})${BEGAN}\s+(?:at\s+|from\s+|[במ](?:שעה\s+)?[-־]?\s*)?(${CLOCK})\s*(${PART})?\s*,?\s*(?:(?:and|then)\s+)*${ENDED}\s+(?:at\s+|ב(?:שעה\s+)?[-־]?\s*)?(${CLOCK})\s*(${PART})?${R}`, 'iu')
const UNTIL_HOUR = /(?<!\p{L})(ו?עד)\s+ל?ה?שעה\s+(?=\d)/giu, GLUED_LENGTH = /(?<![\d.,:/])(\d{1,2})h([0-5]\d)m?(?![\p{L}\p{N}])/giu, ONE_HOUR = /(?<![\p{L}\p{N}])(ו?ב?שעה)\s+אחת(?!\p{L})/giu
function told(text: string): string {
  const hit = TOLD.exec(text)
  if (!hit) return text
  const before = text.slice(0, hit.index), after = text.slice(hit.index + hit[0].length), rest = parseSmartTime((before + ' ' + after).replace(DAY_NAMES, ' '), '2000-01-02')
  // Beside the hours of the report these words are the work.
  return rest.from || rest.to || rest.durationMinutes ? text : `${before} from ${hit[1]} ${hit[2] ?? ''} until ${hit[3]} ${hit[4] ?? ''} ${after}`.replace(/\s+/g, ' ').trim()
}

const AMOUNT = /^\s*(?:%|דק|שע|ימים|h(?:ou)?rs?\b|h\b|min|days?\b)/iu

const hhmm = (n: number) => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
function clock(value: string, part = ''): number | null {
  const half = HALF.exec(value), said = half ? Number(half[1]) * 60 + (half[2] === 'חצי' ? 30 : 15) : parseClock(value), move = part && PARTS.find(([words]) => new RegExp(`^(?:${words})$`, 'iu').test(part))?.[1]
  if (!Number.isFinite(said)) return null
  const hour = move ? move(Math.floor(said / 60)) : Math.floor(said / 60)
  return hour === null ? null : hour * 60 + said % 60
}

function range(all: string, start: string, a: string, partA: string | undefined, b: string, partB: string | undefined, at: number, text: string) {
  if (!partA && !partB) partB = new RegExp(`(?<![\\p{L}\\p{N}])(${PART}|evening|afternoon|night)\\s+$`, 'iu').exec(text.slice(0, at))?.[1].replace(/^evening$/i, 'in the evening').replace(/^afternoon$/i, 'in the afternoon').replace(/^night$/i, 'at night')
  let from = clock(a, partA), to = clock(b, partB)
  if (from === null || to === null) return all
  // "ל-9-5" in a change, "ו-2-5" for one more entry: the letter stays.
  const lead = /^[לו]/u.test(start) ? start : ' '
  if (!partA && !partB) {
    // Bare words without "from" can belong to the work, and "2-4 hours" is a length. "05:00" is the night.
    if (!(start || (/^\d/.test(a) && /^\d/.test(b))) || /^0/.test(a) || /^0/.test(b) || AMOUNT.test(text.slice(at + all.length))) return all
    // "9-5", "מתשע עד חמש": work that began in the morning ends in the afternoon. "2-5" is the afternoon.
    if (to < 60 || to >= 480 || from < 60 || from >= 780 || from === to || (from < to && from >= 360))
      return from < to && (HALF.test(a) || HALF.test(b)) ? `${lead}${hhmm(from)}-${hhmm(to)} ` : all
    return `${lead}${hhmm(from < to ? from + 720 : from)}-${hhmm(to + 720)} `
  }
  // "2-4 אחה"צ": the word covers both ends, unless the first one would then be the later one, as in "11-2 pm".
  if (!partA && from < 720 && from + 720 < to) from += 720
  if (!partB && to <= from && to < 720) to += 720
  return from < to ? `${lead}${hhmm(from)}-${hhmm(to)} ` : all
}

// "from 9 to 12 hours", "מ-9 ל-12 שעות", "between 9 and 12 hours", "9-17h": both are times, written so that nobody reads "12 hours" or "to 12 hours" in them.
const isOpen = (from: number, to: number) => to <= 12 && (from < 7 || (from < 9 && to - from < 3))
const A_MONTH = /(?<!\p{L})(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)(?:[a-z]*)\.?\s+$/iu, T = String.raw`(?:[01]?\d|2[0-3])(?::[0-5]\d)?`
const TIMES = new RegExp(String.raw`(?<![\p{L}\p{N}./:]|\d\s*[-–—]\s*|(?<!\p{L})[בה][-־]\s?)(?:(between|בין)\s+|from\s+|מ[-־]?\s?)?(${T})(\s+and\s+|\s+to\s+|\s+ל[-־]?\s*|\s*[-–—]\s*)(${T})\s*(hours?|hrs?|h|שעות)(?![\p{L}\p{N}])`, 'giu')
function times(all: string, between: string | undefined, a: string, to: string, b: string, unit: string, at: number, text: string) {
  const from = clock(a), end = clock(b), short = /^h$/i.test(unit), link = to.trim().toLowerCase()
  if (from === null || end === null || from >= end || isOpen(from / 60, end / 60) || (link === 'and' && !between) || (/^[-–—]/.test(link) && !short) || A_MONTH.test(text.slice(0, at))) return all
  return `${a}-${b}${short ? '' : ' ' + unit}`
}

function line(typed: string): string {
  const { body } = cutNote(typed)
  if (!typed.startsWith(body)) return typed
  const said = told(body.replace(TIMES, times).replace(UNTIL_HOUR, '$1 ').replace(GLUED_LENGTH, '$1h $2m').replace(ONE_HOUR, '$1')).replace(HOURS_BETWEEN, (_: string, a?: string, b?: string) => `מ-${a ?? b} עד `).replace(HOURS_OF, 'from $1 to ').replace(COMMA, '$1.$2').replace(SPELT, spelt)
  const text = said.replace(DOTTED, '$1:$2-$3:$4').replace(DOT_LEFT, (_: string, h: string, m: string, to: string, k: string, n = '00') => `${h}:${m}${to}${k}:${n}`).replace(DOT_RIGHT, (_: string, h: string, m = '00', to: string, k: string, n: string) => `${h}:${m}${to}${k}:${n}`).replace(RANGE, range).replace(BETWEEN, range).replace(FROM_TO, (all: string, start: string | undefined, a: string, partA: string | undefined, b: string, partB: string | undefined, at: number, whole: string) => {
    const rest = parseSmartTime((whole.slice(0, at) + ' ' + whole.slice(at + all.length)).replace(DAY_NAMES, ' '), '2000-01-02'), from = clock(a, partA), to = clock(b, partB)
    if (rest.from || rest.to || from === null || to === null || AMOUNT.test(whole.slice(at + all.length)) || (!start && (!/:/.test(a + b) || /(?:בין|between)\s+(?:השעות\s+)?$/iu.test(whole.slice(0, at))))) return all
    return from < to ? ` ${hhmm(from)}-${hhmm(to)} ` : to >= 60 && to < 480 && from < 780 && to + 720 > from ? ` ${hhmm(from)}-${hhmm(to + 720)} ` : all
  })
  return text.replace(ONE, (all: string, glued: string | undefined, value: string, part: string, ...m: unknown[]) => {
    const at = clock(value, part), ix = m.find(v => typeof v === 'number') as number, lead = text.slice(0, ix)
    const rest = parseSmartTime((lead + ' ' + text.slice(ix + all.length)).replace(DAY_NAMES, ' '), '2000-01-02')
    // Beside the hours of the report another hour is a word of the work: "9-11 prepare for the 2pm demo".
    if (at === null || (rest.from && rest.to)) return all
    if (glued || LED.test(lead)) return (glued ?? '') + hhmm(at)
    // "9 בבוקר שעתיים": beside a length the hour is the start.
    return rest.durationMinutes !== null && !rest.from && !rest.to ? (/[א-ת]/.test(part) ? 'ב-' : 'at ') + hhmm(at) : all
  }).replace(TODAY, w => (/[א-ת]/.test(w) ? 'היום' : 'today')).replace(PART_AHEAD, '').replace(PART_BEHIND, '') + typed.slice(body.length)
}

// "3-4 שעות", "two or three hours", "10-15 דקות", "שעתיים-שלוש": a length that is still open, and no time of the day. In "Dec 3 - 4 hours"
// the first number is the day, and in "9-12 hours", "9-11 hours" and "משעה 7 עד 9 שעות" both are times.
const COUNT = String.raw`\d{1,3}(?:[.,](?:5|25|75))?|${SPOKEN_HOUR}|${NUMBERS.slice(1).join('|')}`, UNIT = String.raw`(?:hours?|hrs?|h|min(?:ute)?s?|שעות|שע?['׳]|דקות|דק['׳]?)(?![\p{L}\p{N}])`
const OR = String.raw`\s*[-–—־]\s*|\s+(?:to|till|until|or|עד|או)\s+`, AHEAD = String.raw`(?<![\p{L}\p{N}./:,]|(?<!(?<!\p{L})[בלמ])[-–—־])`
const OPEN_LENGTH = new RegExp(String.raw`${AHEAD}(?:(${COUNT})(?:${OR}|(?<=\p{L})\s+(?=\p{L})|(?<=(?:between|בין)\s+\S+)\s+(?:and\s+|ל[-־]?\s*)|(?<=\d)\s+ל[-־]?\s*)(${COUNT})\s*(${UNIT})|(an?)\s+hour\s+(?:or|to)\s+(two|2)(?![\p{L}\p{N}])|(שעה|שעתיים)(?:${OR}|\s+(?=\S+\s*(?:$|[,;.]|שעות)))(שעתיים|שלוש|ארבע)(?:\s+שעות)?(?![\p{L}\p{N}]))`, 'giu')
const count = (said: string) => (/^\d/.test(said) ? Number(said.replace(',', '.')) : NUMBERS.indexOf(said.toLowerCase()) > 0 ? NUMBERS.indexOf(said.toLowerCase()) : parseClock(said) / 60)
/** said = the first such length as it was typed, one = the longer of the two. now = how many hours the reports have that a change is about. */
export function openLength(body: string, names = '', now: number[] = []): { said: string; one: string } | null {
  for (const m of body.matchAll(OPEN_LENGTH)) {
    const [said, a, b, unit, an, , first, second] = m
    if (an) return { said, one: '2 hours' }
    if (first) { if (first !== second) return { said, one: `${second === 'שעתיים' ? 2 : second === 'שלוש' ? 3 : 4} שעות` } } else {
      const from = count(a), to = count(b), minutes = /^(?:min|דק)/iu.test(unit)
      // "10-12 שעות נוספות", and "9-11 שעות מומחה" for a task of that name: times of the day, and a word of the work.
      const next = /^\s+\p{L}+/u.exec(body.slice(m.index! + said.length))?.[0].trim() ?? '', its = next === 'נוספות' || (!!next && names.includes(`${unit} ${next}`.toLowerCase()))
      // "from 9 to 10 hours" about a report of 9 hours, and "from 9 to 5 hours": the new length, or two times.
      const either = now.length > 0 && /\d\s+(?:to\s|ל)/iu.test(said) && from < 24 && to <= 12 && (from >= to || now.includes(from))
      if (!A_MONTH.test(body.slice(0, m.index)) && (either || (from < to && !/(?<!\p{L})מ?ה?שעה\s+$/u.test(body.slice(0, m.index)) && (minutes || (isOpen(from, to) && !(its && from >= 7)))))) return { said, one: `${to} ${/^ש/.test(unit) ? 'שעות' : unit}` }
    }
  }
  return null
}

/** "until 12.30", "מ-10.30": a clock when nothing else is said beside it. In "upgrade from 2.30" and in a new sentence it can be something else. */
export const DOT_ALONE = /(?<!\p{L})((?:until|till|from|עד|מ(?=[-־]?\s*\d|ה?שעה))\s*(?:ל?ה?שעה\s+)?[-־]?\s*)([01]?\d|2[0-3])\.(00|1[3-9]|[2-5]\d)(?![\d./:]|\s*(?:שע|h|%))/giu

/** Every line of the text is an entry of its own. */
export function writeHours(typed: string): string {
  const source = plainText(typed), text = source.split('\n').map(line).join('\n')
  return text === source ? typed : text
}
