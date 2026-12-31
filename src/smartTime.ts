export type SmartTime = {
  fullDay?: boolean
  date: string | null
  from: string | null
  to: string | null
  durationMinutes: number | null
  remainder: string
  warnings: string[]
}

// JS word boundaries do not recognize Hebrew. Keep issue keys, decimals,
// version numbers and date fragments out of matches for bare hour ranges.
const dash = '[-־‐‑‒–—−]'
const left = String.raw`(?<![\p{L}\p{N}_:/.]|${dash})(?:ו${dash}?)?`
const right = String.raw`(?![\p{L}\p{N}_/]|(?:[.:]|${dash})\d)`
const phrase = (pattern: string) => new RegExp(left + pattern + right, 'giu')
// Consume the whole span before "היום" can be parsed as an explicit date.
const workday = phrase(String.raw`(?:(?:במשך\s+|ל)?(?:כל\s+(?:היום|יום\s+העבודה)|יום\s+(?:עבודה\s+)?(?:מלא|שלם))|(?:for\s+)?(?:all[\s-]+day(?:\s+long)?|(?:a\s+|the\s+)?(?:full|whole)[\s-]+(?:work[\s-]*)?day))`)
const dayStart = 9 * 60
const dayEnd = 18 * 60
// Match complete phrases before shorter ones ("day after tomorrow" before
// "tomorrow"). Bare weekdays are recognized but require clarification.
const relativeDays: Record<string, number> = {
  'a day ago': -1, 'one day ago': -1, 'a week ago': -7, 'one week ago': -7, 'two weeks ago': -14, 'three weeks ago': -21, 'לפני שבועיים': -14, 'לפני שלושה שבועות': -21,
  'two days ago': -2, 'three days ago': -3, 'four days ago': -4, 'לפני שלושה ימים': -3, 'לפני ארבעה ימים': -4,
  'the day after tomorrow': 2, 'day after tomorrow': 2, 'יום אחרי מחר': 2, מחרתיים: 2,
  'the day before yesterday': -2, 'day before yesterday': -2, 'יום לפני אתמול': -2, שלשום: -2,
  tomorrow: 1, מחר: 1, yesterday: -1, אתמול: -1, today: 0, היום: 0,
  'בעוד יום': 1, 'בעוד יומיים': 2, 'לפני יום': -1, 'לפני יומיים': -2,
  'next week': 7, 'שבוע הבא': 7, 'השבוע הבא': 7, 'בעוד שבוע': 7,
  'last week': -7, 'שבוע שעבר': -7, 'השבוע שעבר': -7, 'שבוע הקודם': -7, 'השבוע הקודם': -7, 'לפני שבוע': -7,
}
const enWeekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const heWeekdays = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']
const weekday = String.raw`(?:next|last)\s+(?:sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)(?![a-z])|(?:(?:next|last)\s+)?(?:${enWeekdays.join('|')})|(?:${heWeekdays.join('|')}|ששי)\s+(?:הבא|הקודם|האחרון|שעבר)|יום\s+[א-ו]\s+(?:הבא|הקודם|האחרון|שעבר)|(?:יום\s+(?:${heWeekdays.join('|')}|ששי|[א-ו]['׳])|שבת)(?:\s+(?:הבא|הבאה|הקודם|הקודמת|האחרון|האחרונה|שעבר|שעברה))?`
const dayCount = String.raw`[+-]?\d+(?:\.\d+)?`
const offsetDays = String.raw`(?:בעוד|לפני)\s+${dayCount}\s+(?:יום|ימים|שבועות)|in\s+${dayCount}\s+(?:days?|weeks?)|${dayCount}\s+(?:days?|weeks?)\s+ago`
const calendarDay = String.raw`\d{4}-\d{1,2}-\d{1,2}|\d{1,2}/\d{1,2}/\d{2,4}|\d{2}\.\d{2}\.\d{4}`
const absoluteDay = new RegExp('^(?:' + calendarDay + ')$')
export const versionPrefix = /(?:^|\s)(?:version|release|build|v|[לב]?גרס[אהת])\s*[:#]?\s*$/iu
const day = phrase(String.raw`(?:(?:on|בתאריך)\s+|ב${dash}?\s*)?(${Object.keys(relativeDays).join('|').replace(/ /g, '\\s+')}|${offsetDays}|${weekday}|${calendarDay})`)
const start = String.raw`(?:from|at|starting(?:\s+at)?|מ(?:ה?שעה)?|בשעה|ב)\s*${dash}?\s*`
const end = String.raw`(?:until|to|till|עד(?:\s+ל?שעה)?)\s*${dash}?\s*`
const clock = String.raw`\d{1,2}(?::\d{1,3})?`
const spokenHours: Record<string, number> = {
  'אחת עשרה': 11, 'שתים עשרה': 12, 'שתיים עשרה': 12,
  אחת: 1, שתיים: 2, שתים: 2, שלוש: 3, ארבע: 4, חמש: 5, שש: 6, שבע: 7, שמונה: 8, תשע: 9, עשר: 10,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12
}
export const SPOKEN_HOUR = String.raw`(?:${Object.keys(spokenHours).join('|').replace(/ /g, '\\s+')})(?:\s+ו(?:חצי|רבע))?`
const spoken = SPOKEN_HOUR
const markedClock = String.raw`(?:${clock}|${spoken})`
const partOfDay = String.raw`\s*(?:[ap]\.?m\.?\b|בערב|בלילה|אחה["״]?צ|אחרי\s+הצהריים)`
const meridiem = new RegExp(String.raw`(?:\d|${left}[מב]?${spoken})` + partOfDay, 'iu')
const afterRange = new RegExp('\u0001' + partOfDay, 'iu')

// Numbers in notes are not clocks. Only accept spoken hours with explicit
// time markers, never a bare pair of words or a hyphenated project name.
const range = phrase(String.raw`(?:${start})?(${clock})\s*(?:${end}|${dash})\s*(${clock})`)
const markedRange = phrase(String.raw`${start}(${markedClock})\s+ו?${end}(${markedClock})`)
const between = phrase(String.raw`(?:בין|between)\s+(${markedClock})\s+(?:ל${dash}?|and)\s*(${markedClock})`)
const point = phrase(String.raw`(?:(${start})|${end})(${clock})`)
const spokenPoint = phrase(String.raw`(?:(בשעה|מה?שעה)\s+|(?:until|till|עד(?:\s+ל?שעה)?)\s+)(${spoken})(?!\s+(?:שעות|דקות|hours?|minutes?))`)
const endHour = phrase(String.raw`עד\s+ל?שעה\s+(${clock})`)
const englishStart = phrase(String.raw`(?:from|at)\s+(${spoken})`)

const counts: Record<string, number> = {
  אחת: 1, שתי: 2, שלוש: 3, ארבע: 4, חמש: 5, שש: 6, שבע: 7, שמונה: 8, תשע: 9, עשר: 10,
  עשרים: 20, שלושים: 30, ארבעים: 40, חמישים: 50
}
const count = String.raw`(?:\d+(?:\.\d+)?|${Object.keys(counts).join('|')})`
const hours = String.raw`((?<![\d:]\s*[-–—]\s*)(?:(?:0?\d|1[0-2]):[0-5]\d\s*(?:שעות|hours|hrs|h)|0?[0-5]:[0-5]\d\s*(?:שעה|hour))(?![\p{L}\d])|${count}\s+ו(?:חצי|רבע)\s+שעות|חצי\s+שעה|רבע\s+שעה|\d{1,2}\.(?:25|50?|75)\s*שעה|1\s+שעה|(?:1/2|3/4|שלושת\s+רבעי)\s+שעה|שעה|שעתיים|${count}\s*(?:שעות|hours?|hrs?|h))`
const minutes = String.raw`(${count})\s*(?:דקות|דק['׳]?|minutes?|mins?|m)`
const duration = phrase(String.raw`(?:(?:for|of|של|במשך|למשך)\s+|ל${dash}?)?(?:${hours}(?:\s*(?:ו(חצי|רבע)|(?:ו${dash}?|and\s+)?\s*${minutes}|\s+ו${dash}?\s*(\d{2})(?!\s*(?:שע|דק|h|m|%))))?|${minutes})`)

// "14:30 שעה", "14:30 1h": a clock right in front of a length is its start.
const startThenLength = new RegExp(String.raw`(?<![\p{L}\d:.]|[-–—־]\s*|(?<!\p{L})(?:at|from|to|until|till|starting|בשעה|משעה|מהשעה|עד|ב|מ|ל)\s*)((?:0?[6-9]|1\d|2[0-3]):[0-5]\d)(?=(?:\s*[,;|(]\s*|\s+[-–—]\s+|\s+)(?:(?:for|במשך|למשך)\s+)?(?:${hours}|${minutes})(?![\p{L}\d]))`, 'giu')

const anyDay = new RegExp(String.raw`${day.source}|(?<![\d/.])\d{1,2}[/.]\d{1,2}(?![\d/.])`, 'giu')

function dayOffset(value: string, weekdayIndex: number): number | null {
  if (value in relativeDays) return relativeDays[value]
  const count = value.match(/[+-]?\d+(?:\.\d+)?/)
  if (count) {
    if (!/^\d+$/.test(count[0])) return null
    return (value.startsWith('לפני ') || value.endsWith(' ago') ? -1 : 1) * Number(count[0]) * (/week|שבועות/.test(value) ? 7 : 1)
  }
  const next = /^next | הבאה?$/.test(value)
  if (!next && !/^last | (?:הקודם|הקודמת|האחרון|האחרונה|שעברה?)$/.test(value)) return null
  const name = value.replace(/^(?:יום|next|last) /, '').split(' ')[0]
  const heIndex = /^[א-ו]['׳]$/.test(name) ? 'אבגדהו'.indexOf(name[0]) :
    heWeekdays.indexOf(name === 'ששי' ? 'שישי' : name)
  const target = /^[א-ו]$/.test(name) ? 'אבגדהו'.indexOf(name) : heIndex < 0 ? enWeekdays.findIndex(d => d.startsWith(name)) : heIndex
  if (target < 0) return null
  // On Thursday, "next Thursday" is a week away, never today.
  const direction = next ? 1 : -1
  return direction * (((target - weekdayIndex) * direction + 7) % 7 || 7)
}

function parseDay(value: string, today: string): string | null {
  if (absoluteDay.test(value)) {
    const date = value.includes('-') ? value.split('-') : value.split(/[/.]/).reverse()
    if (date[0].length !== 4 || date[0] === '0000') return null
    const iso = date.map(part => part.padStart(2, '0')).join('-')
    const parsed = new Date(iso + 'T00:00:00Z')
    return Number.isFinite(parsed.valueOf()) && parsed.toISOString().startsWith(iso) ? iso : null
  }
  // today is a local calendar date supplied by the UI. UTC arithmetic only
  // advances calendar days, independently of the host time zone and DST.
  const date = new Date(today + 'T00:00:00Z')
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== today) return null
  const offset = dayOffset(value, date.getUTCDay())
  if (offset === null) return null
  date.setUTCDate(date.getUTCDate() + offset)
  return date.getUTCFullYear() >= 1 && date.getUTCFullYear() <= 9999 ? date.toISOString().slice(0, 10) : null
}

/** Minutes after midnight, NaN for no real clock. */
export function parseClock(value: string): number {
  if (!/^\d/.test(value)) {
    const name = value.replace(/\s+ו(?:חצי|רבע)$/, '').replace(/\s+/g, ' ').toLowerCase()
    const minutes = value.endsWith('וחצי') ? 30 : value.endsWith('ורבע') ? 15 : 0
    return spokenHours[name] * 60 + minutes
  }
  const [hours, minutes = '00'] = value.split(':')
  if (+hours > 23 || minutes.length !== 2 || +minutes > 59) return NaN
  return +hours * 60 + +minutes
}

function formatClock(value: number | null): string | null {
  if (value === null) return null
  return [Math.floor(value / 60), value % 60].map(n => String(n).padStart(2, '0')).join(':')
}

function hourMinutes(value?: string): number {
  if (!value) return 0
  const clock = /^(\d{1,2}):(\d\d)/.exec(value)
  if (clock) return Number(clock[1]) * 60 + Number(clock[2])
  const half = /\sו(חצי|רבע)\s+שעות$/.exec(value)
  if (half) return hourMinutes(value.slice(0, half.index) + ' שעות') + (half[1] === 'חצי' ? 30 : 15)
  if (/^(?:3\/4|שלושת)/.test(value)) return 45
  if (/^1\/2/.test(value)) return 30
  if (value === 'שעה') return 60
  if (value === 'שעתיים') return 120
  if (value.startsWith('חצי')) return 30
  if (value.startsWith('רבע')) return 15
  const amount = (/^\d+(?:\.\d+)?|^\S+/.exec(value) ?? [''])[0]
  return (counts[amount] ?? Number(amount)) * 60
}

// What a number counts: "at three customer sites", "from one team", "ב-5 אתרי לקוח". Any other word behind it is the work that began at that hour: "at 5 status meeting", "ב-17 דוחות".
const PLACES = 'site|office|location|store|shop|plant|school|clinic|hospital|bank|station|warehouse|venue|building|floor|hotel|cent(?:er|re)|customer|client|vendor|partner|supplier|department|organi[sz]ation|team|place|region'
export const ITS_KIND = String.raw`(?:(?!(?:with|and|or|for|to|on|in|at|by|of|about|across|after|among|around|before|between|during|over|since|through|until|till|then|plus|via|per|from|the|an?|[a-z]+(?:ing|ed))\s)[a-z]+(?:['’]s)?\s+)?`, OF_THEM = String.raw`of\s+(?:the|our|their|my|its|these|those)\s+[a-z]{2,}`
const placed = (words: string) => String.raw`${ITS_KIND}(?:${words})(?!\s+(?:meet|train|brief)ings?\b|\s+(?:call|sync|chat|visit|review|workshop|session|demo|interview|update|support)s?\b)`
const MANY_PLACES = String.raw`(?:${PLACES})s|branches|campuses|factories|companies|cities|countries`, ONE_PLACE = String.raw`${PLACES}|branch|campus|factory|company|city|country`
export const HE_THINGS = 'סביבות|אתרים|סניפים|לקוחות|חברות|ארגונים|מפעלים|מרפאות|תחנות|חנויות|מחסנים|משרדים|קומות|חדרים|ערים|מדינות|אזורים|מקומות|מוקדים|ענפים|בניינים|קבצים|טבלאות|מערכות|שרתים|מחשבים|מכונות|מסכים|משתמשים|אנשים|איש|נפש|משתתפים|תלמידים|סטודנטים|חניכים|מועמדים|אורחים|עובדים|צוותים|קבוצות|מחלקות|' +
  'יחידות|פרויי?קטים|תהליכים|סקריפטים|מקורות|מאגרים|מודולים|רכיבים|אפליקציות|יישומים|ממשקים|שדות|עמודות|רשומות|שורות|עמודים|דפים|שלבים|חלקים|פריטים|ספקים|דשבורדים'
/** "אתרי לקוח", "חברי צוות", "מהסביבות". */
export const HE_COUNTED = String.raw`(?:אתר|סניפ|קבצ|שרת|מסכ|מחשב|משתמש|אנש|עובד|צוות|פרויי?קט|תהליכ|סקריפט|מאגר|מודול|רכיב|יישומ|ממשק|עמוד|דפ|שלב|חלק|פריט|ספק|דשבורד|חבר|מנהל|מפתח|נציג|בת|בסיס|מרכז|מתקנ|מסמכ|מפעל|מחסנ|משרד|אזור|מוקד|מקור)י\s+[א-ת]{2,}|מ(?:ה|תוך\s+ה)[א-ת]{2,}(?:ים|ות)`
/** Behind words of the work: "feedback from 3 people", "data from 5 source systems". */
export const EN_COUNTED = String.raw`people|${OF_THEM}|${placed(MANY_PLACES)}|${ITS_KIND}(?:users|members|participants|attendees|students|trainees|candidates|guests|persons|managers|developers|engineers|analysts|employees|colleagues|systems|sources|servers|machines|devices|environments|tables|files|sheets|reports|pipelines|databases|projects|accounts|tickets|items|records|rows|columns|fields|pages|screens|jobs|modules|components|services|apps|documents|invoices|orders|queries|versions)`
const counted = (one: boolean, ...more: string[]) => new RegExp(String.raw`^\s+(?:${OF_THEM}|${placed(one ? ONE_PLACE : MANY_PLACES)}|${HE_COUNTED}|ה?(?:${[HE_THINGS, ...more].join('|')}))(?![\p{L}\p{N}'’])`, 'iu')
// "ב-5 דוחות" are five, "ב-17 דוחות" and "ב-8 דוחות" begin at that hour.
const ONE = counted(true), MANY = counted(false), FEW = counted(false, 'דו["״]?חות', 'משימות|באגים|תקלות|טיקטים|כרטיסים|מסמכים|נושאים|שירותים|גרסאות|מוצרים|קריאות|בקשות|שאילתות|מקרים|תרחישים|נקודות|תחומים')

export function parseSmartTime(text: string, today: string): SmartTime {
  const warnings: string[] = []
  const dates = new Set<string | null>()
  const starts: number[] = []
  const ends: number[] = []
  const durations: number[] = []
  // Keep recognized spans separated until extraction is complete: removing
  // one expression must not turn its neighbors into a new time expression.
  const gap = '\u0000'
  function addRange(_: string, a: string, b: string) {
    starts.push(parseClock(a))
    ends.push(parseClock(b))
    return '\u0001'
  }
  // Beside a length: as an hour it would bring the report out of the day, and it counts what stands behind it.
  const howMany = (value: string, behind: string) => {
    const at = parseClock(value), few = at >= 60 && at < 360, start = few ? at + 720 : at
    return durations.length === 1 && (start < dayStart || start + durations[0] > dayEnd) && !value.includes(':') && (/^one$/i.test(value) ? ONE : few ? FEW : MANY).test(behind)
  }
  let fullDay = false
  const intervals = text.replace(workday, (_, offset, input) => {
    if (fullDay || /(?:^|\s)(?:לא|כמעט|חצי|not|almost|half)\s*$/iu.test(input.slice(0, offset)) ||
        /(?:^|\s)(?:חוץ|למעט|מלבד|פחות|except|excluding|minus)(?:\s|$)/iu.test(input)) {
      warnings.push('Specify the actual working hours.')
    }
    fullDay = true
    return gap
  }).replace(day, (matched, value, offset, input) => {
    const prefix = input.slice(0, offset)
    // "אתמול 9-12 סיכום שלישי שעבר": behind a day and work of its own it is a word of that work. "tomorrow last Sunday" is two days.
    if (/^(?:(?:next|last)\s|(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|ששי)\s)/iu.test(value)) {
      const own = [...prefix.matchAll(anyDay)].pop()
      if (own && /\p{L}{2,}/u.test(prefix.slice((own.index ?? 0) + own[0].length))) return matched
    }
    if (/^\d{2}\./.test(value) && versionPrefix.test(prefix)) return matched
    dates.add(/(?:^|\s)(?:לא|not)\s*$/iu.test(prefix) ? null :
      parseDay(value.toLowerCase().replace(/\s+/g, ' '), today))
    return gap
  }).replace(markedRange, addRange).replace(range, addRange).replace(between, addRange)
  // Parse markers such as עד שעה 11 and עד אחת עשרה וחצי before
  // durations, so שעה and וחצי are not taken as separate durations.
  const remainder = intervals.replace(endHour, (_, value) => {
    ends.push(parseClock(value))
    return gap
  }).replace(spokenPoint, (_, isStart, value) => {
    const points = isStart ? starts : ends
    points.push(parseClock(value))
    return gap
  }).replace(startThenLength, (matched, value) => {
    if (starts.length || ends.length) return matched
    starts.push(parseClock(value))
    return gap
  }).replace(duration, (_, h, extra, m, bare, onlyMinutes) => {
    const amount = m ?? bare ?? onlyMinutes ?? '0'
    const fraction = extra === 'חצי' ? 30 : extra === 'רבע' ? 15 : 0
    durations.push(hourMinutes(h) + fraction + (counts[amount] ?? Number(amount)))
    return gap
  }).replace(englishStart, (matched, value, offset, input) => {
    // Avoid interpreting notes such as "migrated from one team" as 01:00.
    const behind = input.slice(offset + matched.length)
    if ((!durations.length && behind.trim()) || howMany(value, behind)) return matched
    starts.push(parseClock(value))
    return gap
  }).replace(point, (matched, isStart, value, offset, input) => {
    // ב-5 משימות is a count, not a start. A bare ב needs a duration
    // or an explicit clock; complete ranges were already handled above.
    if (isStart?.startsWith('ב') && !isStart.startsWith('בשעה') && !value.includes(':') &&
        (!durations.length || starts.length)) return matched
    if (isStart && !/שעה|starting/i.test(isStart) && howMany(value, input.slice(offset + matched.length))) return matched
    const points = isStart ? starts : ends
    points.push(parseClock(value))
    return gap
  }).replace(/[\s\u0000\u0001]+/g, ' ').replace(/^[,; ]+|[,; ]+$/g, '')

  if (dates.has(null)) warnings.push('Check the calendar date.')
  if (dates.size > 1) warnings.push('Specify one date.')
  const date = dates.size === 1 ? [...dates][0] : null
  const invalid = { date, from: null, to: null, durationMinutes: null, remainder, warnings }
  if (warnings.length) return invalid
  // "3 שעות מ-2", "from 2 for 3 hours": one small clock without a zero is the afternoon, as in "2-5".
  if (starts.length === 1 && !ends.length && durations.length === 1 && !intervals.includes('\u0001') && starts[0] >= 60 && starts[0] < 360 && !/(?<!\d)0\d/.test(text)) starts[0] += 720
  const from = starts[0] ?? (fullDay ? dayStart : null)
  let to = ends[0] ?? null
  let durationMinutes = durations[0] ?? null
  if (fullDay && to === null && (!starts.length || durationMinutes === null)) to = dayEnd
  if (starts.length > 1 || ends.length > 1 || durations.length > 1 ||
      ((from !== null || to !== null) && /(?:^|\s)\d{1,2}:\d{2}(?!\d)/.test(remainder))) {
    warnings.push('Specify one time interval.')
  } else if (starts.concat(ends).some(Number.isNaN) || (starts.length && ends.length && intervals.includes('\u0001') ? afterRange : meridiem).test(intervals)) {
    warnings.push('Use a valid 24-hour time.')
  } else if (durationMinutes !== null && (!Number.isInteger(durationMinutes) || durationMinutes <= 0 || durationMinutes >= 1440)) {
    warnings.push('Check the duration in minutes.')
  } else if (from !== null && to !== null && to <= from) {
    warnings.push('End must be after start on the same day.')
  } else if (from !== null && to !== null && durationMinutes !== null && to - from !== durationMinutes) {
    warnings.push('Duration does not match the time range.')
  } else if (from !== null && durationMinutes !== null && from + durationMinutes >= 1440) {
    warnings.push('The interval must end on the same day.')
  } else {
    if (from !== null && durationMinutes !== null) to = from + durationMinutes
    if (from !== null && to !== null) durationMinutes = to - from
    return { date, from: formatClock(from), to: formatClock(to), durationMinutes, remainder, warnings,
      ...(fullDay ? { fullDay: true } : {}) }
  }
  return invalid
}
