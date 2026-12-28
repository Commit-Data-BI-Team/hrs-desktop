import { moreNote, moreOrLess, nameFits, namesOwn, plainer, readEdit, RENOTE, ROW_WORDS, whose } from './reportEditDraft'
import { customerRoutes, namesCustomer, suggestDraft, type Route } from './smartLog'
import { DOT_ALONE } from './smartHours'
import { cutNote, DEFAULT_WORK_NOTE, plainText } from './smartNote'
import { datedLine, dow, shift, type PlanRow } from './smartPlan'
import { parseSmartTime, versionPrefix } from './smartTime'
import { ASKED, changesHands, DAYP, edge, ONE_MORE, onlyNamed, REMOVE, RESET, SAVE, weekday, WHOSE_NOTE } from './smartV2Changes'
import { writeWeekdays } from './smartWeekdays'

// Plain corrections of what is on screen, read at once and without the model: "add 30 minutes", "לא אתמול, שלשום",
// "תעביר למרגנית", "only until Wednesday". Everything that is not plainly one of these is null and goes on to the full
// reader, which knows new rows, sums and several changes at a time. Nothing is guessed here.

type Question = { question: string; choices: { label: string; answer: string }[] }

const L = String.raw`(?<![\p{L}\p{N}])`, R = String.raw`(?![\p{L}\p{N}])`
const POLITE = /^(?:(?:please|בבקשה|אנא|נא|(?:אני\s+)?רוצה\s+ש(?=\S)|(?:can|could)\s+you|i(?:\s+want|['’]d\s+like)(?:\s+you)?\s+to)\s*)+/iu
/** The words of a new report, not of a change. */
const ADDS = /^(?:add|log|report|plus|also|another|and|ו?תוסי(?:ף|פי)|להוסיף|הוסיפי|הוסף|תדווחי?|דווחי?|ת?רשום|ת?רשמי|ו?עוד|ו?גם)(?![\p{L}\p{N}])/iu
const ALL = new RegExp(String.raw`${L}(?:(?:(?:to|for|on)\s+)?(?:(?:each|every)\s+(?:day|one|row|report)|all(?:\s+(?:of\s+them|days|rows|reports))?|everything)|[בלמ]?(?:כולם|כולן|הכו?ל)|[בל]?כל\s+(?:יום|הימים|השורות|הדיווחים))${R}`, 'giu')
const ONLY = /^(?:only|just|רק)\s+(.+)$|^(.+?)\s+(?:only|בלבד)$/iu
const BUT_DAYS = new RegExp(String.raw`^(.+?)[\s,]+(?:${SAVE}|not|לא)\s*(?:(?:on|the|for)\s+|[מל][-־]?\s?)?(.+)$`, 'iu')
const UNTIL = /^(?:until|till|through|up\s+to|to|עד)$/iu, SINCE = /^(?:from|since|starting(?:\s+(?:on|from))?|מ|החל\s+מ)$/iu, TO = /^(?:until|till|through|to|עד|[-–—])$/iu
// "not Acme, Orchid", "מרגנית במקום שונות"
const NOT = /(?:^|[,\s]+)(?:ו?לא|(?:and\s+)?not|instead\s+of|rather\s+than|במקום)\s+([^,;]+?)(?=\s*[,;]|\s+(?:אלא|but)\s|$)/iu
// What only frames the new value: "it was", "זה היה", "change the date to".
const FRAME = new RegExp(String.raw`${L}(?:(?:actually|sorry|it['’]?s|it|instead|this|that|was|is|should\s+be|but|the|date|day|on|בעצם|סליחה|טעיתי|אלא|זה|היה|הייתה|צריך\s+להיות|ה?תאריך|ליום)${R}|(?:change|move|set|switch|make|תשנה|תשני|שנה|לשנות|תעביר|תעבירי|העבר|להעביר|תזיזי?|להזיז|הזז)(?:\s+(?:it|this|the\s+(?:date|day|report)|date|את\s+(?:זה|ה(?:תאריך|יום|דיווח))|תאריך))?(?:\s+(?:to(?=\s|$)|ל[-־]?(?=\s|\d|$))|\s*$))`, 'giu')
// "add an hour and move it to yesterday", "it was yesterday": the day is that of the report itself.
const ITS_DAY = /(?<!\p{L})(?:(?:move|change|set|switch|shift|put|תעבירי?|להעביר|תזיזי?|להזיז|תשנ[הי]|לשנות|שנה)(?:\s+(?:it|this|that|the\s+\p{L}+|אות[וה]|את\s+\p{L}+))?(?:\s+(?:to|for|on|ל))?|it['’]?s|was|is|זה|היה|הייתה)(?:\s+(?:on|for|ב))?[-־]?\s*$/iu
const AGAIN = /^(?:and\s+)?(?:also|(?:the\s+)?same(?:\s+(?:for|on))?|גם|אותו\s+(?:ה?דבר|דיווח)|כנ["״]ל)$/iu
// "increase Orchid to 5 hours", "תוריד מאורנים שעה": a length behind the customer. With a clock, "תוריד מאורנים 14-15", it is a piece of the report.
const RESIZE = String.raw`extend|lengthen|increase|raise|bump(?:\s+up)?|shorten|reduce|decrease|lower|shrink|trim|cut(?:\s+down)?|bring\s+down|תאריך|להאריך|תגדיל[יו]?|להגדיל|תעל[היו]|להעלות|תקצר[יו]?|לקצר|תקטי(?:ן|ני|נו)|להקטין|תוריד[יו]?|להוריד|תפחית[יו]?|להפחית|תצמצ(?:ם|מי|מו)|לצמצם`
const resized = (hit: RegExpExecArray | null, today: string) => {
  const time = parseSmartTime(hit?.[2] ?? '', today)
  return time.from || time.to ? null : hit
}
const bare = (text: string) => !/[\p{L}\p{N}]/u.test(text)
const trim = (text: string) => text.replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,;:–—-]*?(?=[-−]\s*(?:\d|שעה|שעתיים|חצי|רבע|half|an?\s))|^[\s,;:–—-]+|[\s,;:–—-]+$/g, '')
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
const clock = (n: number) => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
const unique = <T,>(list: T[]) => Array.from(new Set(list))

// A weekday means that day of the draft; one report can also move to the last such day.
function dateOf(said: string, have: string[], today: string): string | null {
  const phrase = said.replace(/^ו?ל[-־]?(?=\S)/u, '')
  const day = weekday(phrase), own = day < 0 ? [] : have.filter(date => dow(date) === day)
  if (own.length) return own.length === 1 ? own[0] : null
  const got = writeWeekdays(phrase, today, []), p = 'text' in got ? parseSmartTime(datedLine(got.text, today, []).line, today) : null
  return p?.date && !p.warnings.length && bare(p.remainder.replace(/^ב$/u, '')) ? p.date : null
}

// "until Wednesday", "from 21/12", "ימים א-ג", "Tuesday": the days that stay.
function kept(phrase: string, have: string[], today: string): string[] | null {
  // Names of days count in every week of the list.
  const last = have[have.length - 1], named = writeWeekdays(phrase, shift(last, 6 - dow(last)), [])
  const days = 'text' in named && named.text !== phrase ? /^\s*(\d\d\/\d\d\/\d{4})(?:(\s+-\s+)|,\s*)?(.*)$/.exec(named.text) : null
  if (days) {
    const names = [days[1], ...(days[3].match(/\d\d\/\d\d\/\d{4}/g) ?? [])].map(d => dow(d.split('/').reverse().join('-')))
    if (/[^\d\s/,]/.test(days[3])) return null
    return have.filter(d => days[2] ? dow(d) >= names[0] && dow(d) <= names[1] : names.includes(dow(d)))
  }
  const spots = [...phrase.matchAll(DAYP)], dates = spots.map(m => dateOf(m[0], have, today))
  if (!spots.length || spots.length > 2 || dates.includes(null)) return null
  const [a, b] = dates as string[], first = spots[0], end = spots[spots.length - 1]
  const lead = phrase.slice(0, first.index).trim(), between = phrase.slice(first.index + first[0].length, end.index).trim()
  if (phrase.slice(end.index + end[0].length).trim() || (lead && !SINCE.test(lead) && !(UNTIL.test(lead) && !b))) return null
  if (!b) return have.filter(d => UNTIL.test(lead) ? d <= a : lead ? d >= a : d === a)
  return TO.test(between) ? have.filter(d => d >= a && d <= b) : /^(?:,|and|ו)?$/iu.test(between) && !lead ? have.filter(d => d === a || d === b) : null
}

// "note on Tuesday: spec", "הערה ביום שני: אפיון": the comment of that day.
function ofDay(text: string) {
  const every = /^(?:(?:(?:the|my)\s+)?(?:note|comment)|ה?הערה)\s+(?:(?:to|for|on)\s+(?:all(?:\s+(?:of\s+them|days|the\s+days|rows|reports))?|everyone|everything|(?:each|every)\s+(?:day|one|row|report))|[לב]?(?:כולם|כולן|כל\s+(?:הימים|השורות|הדיווחים|יום)))\s*[:=]\s*(\S.*)$/iu.exec(text)
  if (every) return `all, comment: ${every[1]}`
  const [, word, day, note] = /^((?:(?:the|my)\s+)?(?:note|comment)|ה?הערה)\s+(?:(?:on|for|of|של)\s+)?([^:=\n]+?)\s*[:=]\s*(\S.*)$/iu.exec(text) ?? []
  const spot = day ? [...day.matchAll(DAYP)][0] : undefined
  return word && spot && spot[0].trim() === day.trim() ? `${day.replace(/^ל(?=יום|היום|מחר|אתמול|שלשום)/u, '')}, comment: ${note}` : text
}

// "בלי 22.12", "ב-22.12 רק 4 שעות": the day of a row on screen, written with a dot. Any other such number may be a clock or a length,
// so it stays, and so do "22.12 hours", "10.12-14:30", a version and the words of a comment. "change the date to 24.12" says that it is a day.
const UNIT = String.raw`\s*(?:%|(?:hours?|hrs?|h|minutes?|mins?|m|שעה|שעות|דק\p{L}*)(?!\p{L}))`
const NOT_A_DAY = new RegExp(String.raw`^${UNIT}|^\s*[-–—]\s*\d{1,2}(?::\d\d)?(?![\d.:]|\s*[-–—]\s*\d|${UNIT})`, 'iu')
const DATE_OF = /(?<!\p{L})(?:date|ה?תאריך)(?:\s+(?:to|is|הוא))?\s*[:=]?\s*(?:ל[-־]?\s?)?$/iu
export function heldDays(typed: string, rows: PlanRow[], routes: Route[]): string {
  const { body } = cutNote(typed), renote = /^(?:(?:the|my)\s+)?(?:note|comment|ה?הערה)\s+(?:(?:on|for|of|של)\s+|[בל][-־]?\s?)?\d{1,2}\.\d{1,2}\s*[:=]/iu.test(typed) ? null : RENOTE.exec(body)
  const end = renote ? renote.index : body.length
  const held = (d: string, m: string, y = '') => rows.find(r => r.date.slice(5) === `${m.padStart(2, '0')}-${d.padStart(2, '0')}` && r.date.slice(0, 4).endsWith(y))
  return typed.slice(0, end).replace(/(?<![\d.:/])(?:(?<!\p{L})ה[-־]?)?(\d{1,2})\.(\d{1,2})(?:\.(\d{4}|\d{2}))?(?!\d|[.:/]\d)(?:\.(?=\s|$))?/gu, (all: string, d: string, m: string, y: string | undefined, at: number, text: string) => {
    const before = text.slice(0, at), after = text.slice(at + all.length), row = held(d, m, y)
    // "10.12-14.30", "9.30-10.12": a clock on the other side makes both clocks.
    const mate = /^\s*[-–—]\s*(\d{1,2})\.(\d{1,2})(?!\d|[.:/]\d)/u.exec(after) ?? /(?<![\d.:/])(\d{1,2})\.(\d{1,2})\s*[-–—]\s*$/u.exec(before)
    if ((!row && !(DATE_OF.test(before) && Number(d) < 32 && Number(m) < 13)) || NOT_A_DAY.test(after) || versionPrefix.test(before) || /\d:\d\d\s*[-–—]\s*$/u.test(before) || (mate && !held(mate[1], mate[2]))) return all
    return `${/(?<!\p{L})[ולמ]$/u.test(before) ? '-' : ''}${d}/${m}${y ? '/' + (y.length < 4 ? '20' : '') + y : ''}`
  }).replace(DOT_ALONE, (all: string, word: string, h: string, m: string, at: number, text: string) => {
    const said = text.slice(0, at).split(/[,;\n]/).pop() + ' ' + text.slice(at + all.length).split(/[,;\n]/)[0]
    return onlyNamed(said.replace(DOT_ALONE, ' '), rows, { routes }) ? `${word}${h}:${m}` : all
  }) + typed.slice(end)
}

// What belongs to the order and not to the report: "another", "one more row for", "גם", "דיווח חדש", "to 23.12", "2 hours to Orchid".
const ORDERED = /^(?:(?:also|another|גם|עוד|לי)\s+)*(?:(?:(?:an?|one|the)\s+)?(?:(?:new|more|extra|another)\s+)*(?:report|row|entry)(?=\s*:|\s+(?:for|of|to|on|from|\d))|(?:דיווח|שורה)(?:\s+(?:חדשה?|נוספת?))?(?=\s*:|\s+(?:ל|ב|מ|\d)))?[\s:]*/iu
const TO_DAY = new RegExp(String.raw`(^|(?:hours?|hrs?|minutes?|mins?)\s+)(?:to\s+|ל(?:יום\s+)?[-־]?\s?)(?=\d{1,2}[./]\d|${DAYP.source})`, 'iu')
/** "add on 23.12 Orchid 13-15", "please log …", "new report …": the words behind the order to add, or '' when they can be about the reports that are there. */
export function newWords(typed: string, rows: PlanRow[], today: string, routes: Route[]): string {
  const said = plainText(typed).trim().replace(POLITE, '').replace(ASKED, ''), add = (ADDS.exec(said) ?? ONE_MORE.exec(said))?.[0] ?? '', have = unique(rows.map(r => r.date))
  const words = said.slice(add.length).trim().replace(ORDERED, '').replace(/(?<!(?:half|of)\s+|\p{L})an\s+hour(?!\p{L}|\s+and\s+a\s)/iu, '1 hour').replace(TO_DAY, '$1on ').replace(/((?:hours?|hrs?|minutes?|mins?|[-–—]\s*\d[\d:]*)\s+)to\s+(?=\p{L})/iu, '$1for '), { body } = cutNote(words)
  // "Tuesday" is that day of the list, also when a new sentence would take a later one.
  const days = [...body.matchAll(DAYP)], held = (m: RegExpMatchArray, list: string[]) => have.includes(dateOf(m[0], list, today) ?? '')
  const ours = days.some(m => ITS_DAY.test(body.slice(0, m.index)) || (have.some(d => dow(d) === weekday(m[0])) && !held(m, []))) || (days.length > 0 && days.every(m => held(m, have)))
  const others = body.split(/[,;\n]+\s*|\s(?:and|then)\s+|\sו(?=\p{L})/iu).slice(1).some(o => (REMOVE.test(o) || RESET.exec(o)?.index === 0) && (namesCustomer(o, routes) || o.search(DAYP) >= 0))
  return !add || ours || others || (!/^(?:add|log|report|ו?תוסי|הוסי?[פף]|להוסיף)/iu.test(add) && RESET.exec(words)?.index === 0) ? '' : words
}

const choicesOf = (routes: Route[]) => routes.map(r => ({ value: r.id, customer: r.customerName, project: r.projectName, task: r.name,
  customerNames: [r.customerName, r.alias, ...(r.learnedAliases ?? [])].filter(Boolean) }))
/** The rows of "Acme", "Acme and Orchid", "Sunday" or "both", when the words say nothing else. */
function rowsOf(name: string, rows: PlanRow[], today: string, routes: Route[]): PlanRow[] | null {
  const have = unique(rows.map(r => r.date)).sort(), days = [...name.matchAll(DAYP)].map(m => dateOf(m[0], have, today)), choices = choicesOf(routes)
  const on = days.length ? rows.filter(r => days.includes(r.date)) : rows, who = trim((rows.length === 2 ? name.replace(/(?<!\p{L})(?:both|שניהם|שתיהן)(?!\p{L})/iu, ' ') : name).replace(ALL, ' ').replace(DAYP, ' ').replace(ROW_WORDS, ' '))
  if (!on.length || days.includes(null) || (rows.length > 1 && bare(name.replace(ROW_WORDS, ' ')))) return null
  const his = (said: string) => on.filter(r => namesOwn(said, choices.find(c => c.value === r.routeId) ?? { value: '', customer: r.customerName ?? '', project: '', task: '', customerNames: [r.customerName ?? ''] }, choices))
  const all = his(who).length ? [his(who)] : who.split(/(?:^|\s+)(?:and|&)(?:\s+|$)|\s*,\s*|\s+ו(?=\S)/u).filter(part => !bare(part)).map(his)
  return all.every(list => list.length) ? on.filter(r => !all.length || all.some(list => list.includes(r))) : null
}

export function plainChange(typed: string, rows: PlanRow[], today: string, routes: Route[]): PlanRow[] | Question | null {
  const longer = moreNote(typed)
  if (longer && rows.length) {
    const next = longer.head ? plainChange(longer.head, rows, today, routes) : rows
    if (!Array.isArray(next)) return next
    const his = whose(longer.words, name => rowsOf(name, next, today, routes), name => choicesOf(routes).some(c => nameFits(name, c)))
    if (his && !his.of && (his.of === false || next.length > 1)) return { question: WHOSE_NOTE, choices: [] }
    return next.map(row => his?.of && !his.of.includes(row) ? row : { ...row, comment: longer.add(row.comment, his?.words) })
  }
  const { body, note, more } = cutNote(ofDay(plainer(plainText(typed).trim())))
  if (!rows.length || more || /\n|\[HRS-PM:/i.test(body)) return null
  // "מיום שלישי", "מ-21/12": the day apart from its preposition. "פחות שעה" takes an hour off.
  let rest = trim(body.replace(POLITE, '').replace(/(?<![\p{L}\p{N}])מ[-־]?(?=(?:יום|ימי)\s|\d{1,2}[/.]|אתמול|שלשום)/gu, 'מ ').replace(/^(?:פחות|less)\s+(?=\S)/iu, 'subtract '))
  if (note) rest = trim(rest.replace(/(?:^|[\s,]+)(?:and|with|also|ו?עם|ו)$/iu, ''))
  const one = rows.length === 1, have = unique(rows.map(r => r.date)).sort(), current = rows[0].date

  const only = one || note ? null : ONLY.exec(rest)
  if (only) {
    const days = kept(trim(only[1] ?? only[2]), have, today)
    return days?.length && days.length < have.length ? rows.filter(r => days.includes(r.date)) : null
  }

  // "add an hour to all except Tuesday": the others change as if they were the whole list.
  const but = one || note ? null : BUT_DAYS.exec(rest), stay = but ? kept(trim(but[2]), have, today) : null
  if (but && stay?.length) {
    const others = rows.filter(r => !stay.includes(r.date))
    const next = others.length > 1 || (others.length && (but[1].search(ALL) >= 0 || !customerRoutes(but[1], routes).length)) ? plainChange(but[1], others, today, routes) : null
    // "Orchid was on Wednesday, not Tuesday" is about the date of a report. It gives nobody else's hours to Orchid.
    if (!Array.isArray(next) || next.length !== others.length || (but[1].search(DAYP) >= 0 && next.some((r, i) => r.routeId !== others[i].routeId))) return null
    return rows.map(r => next[others.indexOf(r)] ?? r)
  }

  const shorter = rest.replace(ALL, ' '), all = shorter !== rest
  if (all) rest = trim(shorter)
  // "not yesterday, the day before": the day that is taken back must be the one on screen.
  const wrong = [...rest.matchAll(DAYP)].map(m => ({ m, lead: rest.slice(0, m.index).replace(/(?:^|\s)(?:ו?לא|(?:and\s+)?not|instead\s+of|במקום)\s*$/iu, '') })).find(x => x.lead.length < (x.m.index ?? 0))
  if (one && wrong) rest = trim(wrong.lead + ' ' + rest.slice((wrong.m.index ?? 0) + wrong.m[0].length))
  // One day is the new date of one report, or says which row of a list changes.
  const renote = note ? null : RENOTE.exec(rest), spots = [...rest.matchAll(DAYP)].filter(m => !renote || (m.index ?? 0) < renote.index), spot = spots[0]
  const date = spot ? dateOf(spot[0], one ? [] : have, today) : null
  if (spots.length > 1 || (spot && (!date || (!one && !have.includes(date))))) return null
  // "until Wednesday" is not Wednesday.
  if (spot && edge(rest.slice(0, spot.index), rest.slice(spot.index + spot[0].length))) return null
  const lead = spot ? rest.slice(0, spot.index).trim() : ''
  if (spot && !one && SINCE.test(lead) && have.some(d => d > date!)) {
    // "מיום שלישי 9-13", "from Tuesday 4 hours" in a list: that day and every one after it.
    const later = rows.filter(r => r.date >= date!), t = parseSmartTime(trim(rest.slice(spot.index + spot[0].length)), today)
    const size = t.from && t.to ? minutes(t.to) - minutes(t.from) : t.durationMinutes
    if (!size || size < 0 || !bare(t.remainder) || (t.from && !t.to) || unique(later.map(r => r.date)).length < later.length) return null
    const next = rows.map(row => {
      if (!later.includes(row)) return row
      const from = t.from ?? row.from, to = t.to ?? (row.from ? clock(minutes(row.from) + size) : '')
      return { ...row, from, to, durationMinutes: size, defaultHours: false, ...(note ? { comment: note } : {}) }
    })
    return next.some(row => row.to && row.from >= row.to) || next.some(row => row.from && minutes(row.from) + (row.durationMinutes || 0) >= 1440) ? null : next
  }
  // "add 2 hours yesterday" beside a report of today is one more report. The one that is there keeps its day and its hours.
  if (spot && one && date !== current && !ITS_DAY.test(lead)) {
    const about = trim(lead.split(/[,;]\s/).pop() + ' ' + rest.slice(spot.index + spot[0].length).split(/[,;]\s/)[0])
    if (moreOrLess(about) || ((ADDS.test(about) || ONE_MORE.test(about)) && parseSmartTime(about, today).durationMinutes)) return null
  }
  // "תוריד שעה מיום שלישי", "take an hour off Tuesday". "Add to Tuesday half an hour", "תוסיף ל-20.12 חצי שעה": the word before the day says no new length.
  if (spot) {
    const without = (word: RegExp) => trim((SINCE.test(lead) ? lead : lead.replace(word, '')) + ' ' + rest.slice(spot.index + spot[0].length).replace(/^\s+[-−–—]\s+/u, ' '))
    const more = without(/(?:^|\s)(?:to|for|on|of|off|from|[מלב][-־]?)$/iu)
    rest = moreOrLess(more) || (note && ADDS.test(more) && bare(more.replace(ADDS, ''))) ? more : without(/(?:^|\s)(?:מ|from|off|of)$|(?<=(?:hours?|hrs?|h|minutes?|mins?|m)\s+)(?:to|for|on)$/iu)
  }
  if (changesHands(rest, rows, today, routes)) return null
  const moves = one && !!date && date !== current
  if (moves && AGAIN.test(rest)) return [...rows, { ...rows[0], date, ...(note ? { comment: note } : {}) }].sort((a, b) => a.date.localeCompare(b.date))

  const choices = choicesOf(routes)
  const namesOf = (row: PlanRow) => { const r = routes.find(x => x.id === row.routeId); return r ? [r.customerName, r.projectName, r.name] : [row.customerName ?? ''] }
  // "move everything from A to B" in a list of several customers is about the rows of A only.
  const each = all && unique(rows.map(row => namesOf(row)[0])).length > 1 ? rest.slice(0, renote?.index) : '', giver = /(?:^|\s)(?:from\s+|מ[-־]?\s?)(\S.*)$/iu.exec(each)?.[1]
  if (giver && customerRoutes(giver, routes).length) return null
  // Only the name of a customer or of its one task, with hours or without.
  const named = (text: string) => {
    if (ADDS.test(text)) return null
    const p = suggestDraft(text, today, routes)
    if (p.comment !== DEFAULT_WORK_NOTE || p.date || p.warnings.length || (p.durationMinutes != null && !(p.from && p.to)) || (!p.match && !p.customerName)) return null
    if (!!p.from !== !!p.to && !/(?<!\d)0\d/.test(text)) { if (p.from && p.from < '06:00') p.from = clock(minutes(p.from) + 720); if (p.to && p.to < '07:00') p.to = clock(minutes(p.to) + 720) }
    return { hours: p.from || p.to ? { from: p.from ?? '', to: p.to ?? '' } : null, customer: p.match?.customerName ?? p.customerName ?? '',
      to: p.match ? { routeId: p.match.id } : { routeId: '', customerName: p.customerName, candidateIds: p.candidateIds } }
  }
  let scope = one || !spot ? rows : rows.filter(r => r.date === date)
  const refused = NOT.exec(rest)
  if (refused) {
    const said = trim(refused[1]).toLowerCase(), customer = named(refused[1])?.customer
    if (!scope.every(row => namesOf(row).some(name => name === customer || name.toLowerCase() === said))) return null
    rest = trim(rest.slice(0, refused.index) + ' ' + rest.slice(refused.index + refused[0].length))
  }
  const customers = unique(scope.map(row => namesOf(row)[0])), scaled = !all && moreOrLess(rest)
  if ((customers.length > 1 && !all) || scaled) {
    // "Acme: add 30 minutes", "תוסיף חצי שעה לנויה": the rows of one customer of the list.
    const parts = customers.flatMap(name => {
      // "Orchid Labs, note: call": the name and nothing else. Taken apart at "Labs", what is left would be read as another "Orchid".
      const choice = choices.find(c => c.customer === name)
      if (choice && namesOwn(rest, choice, choices)) return [{ name, rest: '' }]
      const short = name.split(/\s+/).filter(w => w.length > 2 && !routes.some(r => r.customerName !== name && r.customerName.toLowerCase().split(/\s+/).includes(w.toLowerCase())))
      const own = name && '(?:' + unique([name, ...short]).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).join('|') + ')'
      const hit = own ? new RegExp(`^${own}(?:\\s*[,:]|\\s+[-−–—](?=\\s))?\\s+(.+)$|^(.+?)\\s+(?:(?:to|for|of|from|off|in|at|של|עבור)\\s+|[למ][-־]?\\s?)?\\(?${own}\\)?$`, 'iu').exec(rest) : null
      const amid = own && !hit ? new RegExp(`^((?:move|shift|start|begin|end|finish|extend|shorten|reduce|cut|push|תזיז[יו]?|להזיז|תעביר[יו]?|להעביר|תאריך|להאריך|תקצר[יו]?|לקצר)\\s+)(?:את\\s+)?${own}\\s+((?:to|at|by|an?|half|\\d|ב|ל|חצי|שעה|עד).*)$`, 'iu').exec(rest) ?? resized(new RegExp(`^((?:${RESIZE})\\s+)(?:את\\s+|(?:from|off|for|of)\\s+|[למב][-־]?\\s?)?${own}\\s+(.+)$`, 'iu').exec(rest), today) : null
      // "עשיתי באורנים שעה יותר", "Acme needs another 30 minutes": beside more or less the name may stand anywhere.
      const near = own && scaled ? new RegExp(`^(|.*?\\s)(?:(?:to|for|of|from|off|on|at|in|של|עבור|את)\\s+|[בלמ][-־]?\\s?)?\\(?${own}\\)?(?:(?:\\s*[,:]|\\s+[-−–—](?=\\s))?\\s+(.+))?$`, 'iu').exec(rest) : null
      if (near) return [{ name, rest: plainer(trim(near[1] + (near[2] ?? '')).replace(/^(?:פחות|less)\s+(?=\S)/iu, 'subtract ')) }]
      // "בנק רימון" for the customer "רימון": "בנק" is no change to "בנק גלים".
      if (hit?.[2] && choices.some(c => c.customer !== name && nameFits(hit[2], c) === 'part')) return [{ name, rest: '' }]
      return hit ? [{ name, rest: trim(hit[1] ?? hit[2]) }] : amid ? [{ name, rest: trim(amid[1] + amid[2]) }] : []
    })
    // "תעביר מאורנים לגלים": another customer of the list in what is left, also by the short name people use, is a change of both.
    const both = parts.length ? [...customers.filter(name => name && parts[0].rest.toLowerCase().includes(name.toLowerCase())), ...customerRoutes(parts[0].rest, routes).map(r => r.customerName)] : []
    if (parts.length > 1 || both.some(name => name !== parts[0].name && customers.includes(name))) return null
    if (parts.length) { scope = scope.filter(row => namesOf(row)[0] === parts[0].name); rest = parts[0].rest }
  }
  if (ADDS.test(rest)) {
    const added = parseSmartTime(rest.split(/[,;]|\s+and\s+|\s+ו(?=[א-ת])/iu)[0].replace(ADDS, ' '), today)
    if (added.from || added.to || added.fullDay || (note && !bare(added.remainder.replace(/(?<!\p{L})(?:another|more|extra|only|just|to\s+it|a|an|the|my|new|and|also|with|עוד|רק|לי|לזה|גם|חדשה|עם)(?!\p{L})/giu, ' ')))) return null
  }
  // "remove Tuesday, note: …" is no comment for that day.
  if (REMOVE.exec(rest)?.[1] === '') return null
  const plain = trim(rest.replace(FRAME, ' ')), several = scope.length > 1
  if (bare(plain) && !note) return moves ? [{ ...rows[0], date: date! }] : null
  // "9-15", "8 hours" in a list: the full reader knows what is meant for each day and what in total.
  if (several && !(note && bare(plain)) && bare(parseSmartTime(plain, today).remainder)) return null
  // In a list a name alone can also be the row that is meant; "move to Orchid", "move them to Orchid" says all of one customer.
  const whole = named(plain), goes = customers.length === 1 && /^(?:move|change|switch|transfer)(?:\s+(?:it|this|these|them|the\s+(?:rows|reports)))?\s+to\s/iu.test(rest)
  if (whole && (whole.hours ? !one : !(one || all || spot || goes))) return null
  // "Acme 8 hours every day" beside other customers: the rows of Acme, which the full reader finds.
  if (!whole && all && customers.length > 1 && choices.some(c => customers.includes(c.customer) && namesOwn(parseSmartTime(plain, today).remainder, c, choices))) return null

  // "move everything to B": a report of B stays on its task, unless one was named.
  const taskless = !!each && !suggestDraft(each, today, routes).match, stays = (row: PlanRow, customer?: string) => taskless && namesOf(row)[0] === customer
  let relative = false, renamed = false
  // "Acme 9-13" about a report of Acme: it keeps its task. "Acme Release", "change to Orchid" and the name alone ask for another one.
  const words = whole && plain === rest && (whole.hours || note) ? parseSmartTime(plain, today).remainder : ''
  const next = scope.map((row): PlanRow | null => {
    const at = moves ? { ...row, date: date! } : row, timed = !!row.from && !!row.to
    const { customerName: _name, candidateIds: _ids, aliasSource: _alias, ...open } = at
    const own = words ? choices.find(c => c.value === row.routeId) : undefined, task = whole && (own && namesOwn(words, own, choices) || stays(row, whole.customer) ? at : { ...open, ...whole.to })
    if (whole?.hours && !(whole.hours.from && whole.hours.to)) {
      const length = timed ? 0 : row.durationMinutes || 0, from = whole.hours.from || (timed ? row.from : clock(minutes(whole.hours.to) - length)), to = whole.hours.to || (timed ? row.to : clock(minutes(whole.hours.from) + length))
      if (minutes(from) >= minutes(to) || (!timed && (minutes(whole.hours.to || '23:59') - length < 0 || minutes(whole.hours.from || '00:00') + length >= 1440))) return null
      return { ...task!, from, to, durationMinutes: minutes(to) - minutes(from), defaultHours: false, ...(note ? { comment: note } : {}) }
    }
    if (task) return { ...task, ...(whole.hours ? { ...whole.hours, durationMinutes: minutes(whole.hours.to) - minutes(whole.hours.from), defaultHours: false } : {}), ...(note ? { comment: note } : {}) }
    // A row that has only a length is read as if it began at midnight.
    const length = row.durationMinutes || 0, base = timed ? { from: row.from, to: row.to } : { from: '00:00', to: clock(length) }
    const read = (hours: { from: string; to: string }) => {
      try { return readEdit(rest + (note ? (rest ? ', ' : '') + 'comment: ' + note : ''), { date: at.date, today, base: { ...hours, comment: row.comment }, choices, current: row.routeId }) } catch { return null }
    }
    let got = read(base), hours: { from: string; to: string } | null = null
    if (!got && !timed) {
      // "start at 10": the length stays.
      got = read({ from: '00:00', to: '23:59' })
      if (!got || got.from === '00:00' || got.to !== '23:59' || minutes(got.from) + length >= 1440) return null
      hours = { from: got.from, to: clock(minutes(got.from) + length) }
    }
    // Words that are no command would become the comment.
    if (!got || (got.comment !== row.comment && !got.exact)) return null
    const found = got.search ? named(got.search) : null, to = got.option ? { routeId: got.option } : found?.to
    if (got.search && !to) return null
    const moved = !!to && !stays(row, found?.customer ?? routes.find(r => r.id === got.option)?.customerName)
    renamed ||= moved
    let size: number | null = null
    if (!hours && (got.from !== base.from || got.to !== base.to)) {
      // More or less of what is there moves along when the row does; a clock time stays where it is.
      const by = minutes(base.from) < 15 ? 15 : -15, aside = read({ from: clock(minutes(base.from) + by), to: clock(minutes(base.to) + by) })
      const loose = !!aside && aside.from !== got.from && aside.to !== got.to
      relative ||= loose
      if (timed) hours = { from: got.from, to: got.to }
      else if (loose) size = minutes(got.to) - minutes(got.from)
      else if (got.from !== '00:00' && minutes(got.to) - minutes(got.from) === length) hours = { from: got.from, to: got.to }
      else if (got.from !== '00:00' || minutes(got.to) <= length) return null
      else { const end = minutes(got.to) + (got.to < '07:00' && !/(?<!\d)0\d/.test(rest) ? 720 : 0); hours = { from: clock(end - length), to: clock(end) } }
    }
    return { ...(moved ? { ...open, ...to } : at), comment: got.comment,
      ...(hours ? { ...hours, durationMinutes: minutes(hours.to) - minutes(hours.from), defaultHours: false } : size ? { durationMinutes: size, defaultHours: false } : {}) }
  })
  if (next.some(row => !row)) return null
  if (several && !all) {
    // Another customer for rows of several customers is never meant for all of them unless it was said.
    if (scope.some(r => namesOf(r)[0] !== namesOf(scope[0])[0])) {
      if (renamed) return null
      return { question: 'Which customer should change?', choices: customers.map(name => ({ label: name, answer: `(${name})` })) }
    }
    if (relative) return { question: 'Which day should change?', choices: [{ label: 'Each day', answer: '(each day)' }, ...unique(scope.map(r => r.date)).slice(0, 5).map(d => ({ label: d, answer: d }))] }
  }
  return rows.map(row => next[scope.indexOf(row)] ?? row)
}
