import { wordsIn } from './neatName'
import { isNoun } from './placing'
import type { Subject } from './subject'
import { isTrouble } from './workWords'

// "timeout, found while checking the export" says what is wrong and how that came out, and not what it is about. For the name of a ticket its first part is enough.

const setOf = (...lists: string[]) => new Set(lists.join('|').split('|')), LETTER = '[\\p{L}\\p{N}]', whole = (words: string) => `(?<!${LETTER})(?:${words})(?!${LETTER})`
const NOT = whole("not|never|cannot|can['’]?t|(?:do|does|did|is|was|wo)n['’]?t|no|לא|אין|אינ[והםן]"), SAYS_NOT = new RegExp(NOT, 'iu'), IS_DENIED = new RegExp(`${NOT}\\s+$`, 'iu')
/** By themselves these are things, "speed" or "duplicates", and here they say what is wrong. */
const FAULT = /^(?:slow(?:er|ly|ness)?|lag(?:s|gy|ging)?|missing|down|unresponsive|flicker(?:s|ing)?|duplicat(?:e|es|ed|ion|ions)|[45]0\d|איטי(?:ת|ים|ות)?|קורס(?:ת|ים|ות)?|קפאה?|חסר(?:ה|ים|ות)?|כפול(?:ה|ים|ות)?|כפילו(?:ת|יות)|מהבהב(?:ת|ים)?)$/iu
/** How it came out, and who stands before that: "that Dana found", "as discussed", "שדווח על ידי הלקוח". */
const FOUND = setOf('found|seen|noticed|spotted|discovered|detected|observed|reported|raised|flagged|mentioned|discussed|agreed|requested|asked|described',
  'נמצא|נמצאה|נמצאו|נתגלה|נתגלתה|נתגלו|התגלה|התגלתה|התגלו|דווח|דווחה|דווחו|דיווח|דיווחה|דיווחו|עלה|עלתה|עלו|זוהה|זוהתה|זוהו|אותר|אותרה|אותרו|נצפה|נצפתה|נצפו',
  'מצא|מצאה|מצאו|מצאנו|מצאתי|גילה|גילתה|גילו|גילינו|גיליתי|ראינו|ראיתי|סוכם|דיברנו')
const WHO = setOf('that|which|who|it|was|were|is|has|have|been|being|i|we|he|she|they|as|the|our|and|by|customer|client|של|על|ידי|אנחנו|אני|לקוח|הלקוח|הלקוחה|שהלקוח|שהלקוחה|שלקוח')
/** What somebody does about it, or how it goes on: "the customer called again", "Omer will check", "happens only at night". */
const DOES = setOf('is|was|has|had|will|should|needs|wants|waits|waiting|says|said|asks|asked|called|calls|phoned|wrote|writes|sent|complained|complains|insists|confirmed|checks|checked|happens|happened|occurs|occurred',
  'התקשר|התקשרה|התלונן|התלוננה|כתב|כתבה|שלח|שלחה|ביקש|ביקשה|מבקש|מבקשת|אמר|אמרה|מחכה|ממתין|ממתינה|אישר|אישרה|טוען|טוענת|ראה|ראתה|צריך|צריכה|רוצה|בודק|בודקת|יבדוק|תבדוק|מטפל|מטפלת|יטפל|תטפל|יתקן|תתקן|יחזור|תחזור',
  'קורה|קרה|קורית|קרתה|חוזר|חוזרת|חזר|חזרה|מופיע|מופיעה|קיים|קיימת')
const BREAK = /[,;:|()[\]]|[.!?]\s|\s[-–—]+\s/
/** "found in the login page", "found the page", "נמצאה במסך": this word is a place, and the subject. "found while checking the page" is a time. */
const PLACE = /(?:^|\s)(?:in|on|at|about|regarding|of|inside|within|את|על(?!\s+ידי)|של|בנושא|לגבי|בתוך)\s+(?:(?:the|an?|our|their|its)\s+)?(?:\p{L}+\s+)?$|^\s*(?:(?:the|an?|another)\s+)?$|(?:^|\s)[בל]$/iu
const TIME = new RegExp(whole('while|when|during|after|before|since|until|בזמן|במהלך|תוך|כש\\p{L}*|כאשר|אחרי|לפני|לאחר|בעת'), 'iu')

/** Where the words end that say what is wrong, when no subject stands before or behind them. Otherwise -1: "timeout - login page". */
export function wrongIn({ bare, terms }: Subject): number {
  const words = wordsIn(bare), nouns = terms.filter(term => isNoun(term) && !FAULT.test(bare.slice(term.at, term.end)) && !IS_DENIED.test(bare.slice(0, term.at)))
  // Most comments begin with their subject.
  if (nouns[0] && words[1] && nouns[0].at < words[1].at) return -1
  const isListed = ({ id }: { id: string }) => id.startsWith('='), isCut = (i: number) => BREAK.test(bare.slice(words[i - 1].end, words[i].at))
  /** The words before this one say something, but no subject, and whether they say what is wrong. */
  const before = (i: number) => terms.filter(({ at }) => at < words[i].at), isWrong = (i: number) => before(i).some(isTrouble) || SAYS_NOT.test(bare.slice(0, words[i].at)) || words.slice(0, i).some(({ w }) => FAULT.test(w))
  const isVague = (i: number) => !nouns.some(({ at }) => at < words[i].at) && (before(i).length > 0 || isWrong(i))
  const isPlace = ({ at, lead, id }: Subject['terms'][number], end: number) => { const between = bare.slice(end, at + (lead || Number(id[0] !== '=' && /[בל]/.test(bare[at])))); return at > end && PLACE.test(between) && !TIME.test(between) }
  for (let i = 1; i < words.length; i++) {
    const { w, end } = words[i]
    if (FOUND.has(w) || (/^[וש]/.test(w) && FOUND.has(w.slice(1)))) {
      let from = i
      while (from > 1 && !isCut(from) && (WHO.has(words[from - 1].w) || terms.some(term => term.at === words[from - 1].at && !isListed(term)))) from--
      if (isVague(from)) return nouns.some(noun => isPlace(noun, end)) ? -1 : words[from].at
    }
    if (!isCut(i) || !isVague(i) || !isWrong(i)) continue
    // Whoever does something about it is no subject: up to the verb only listed words count.
    const does = words.slice(i, i + 3).find(({ w }) => DOES.has(w))
    if (!nouns.some(noun => noun.at >= words[i].at && (isListed(noun) || !does || noun.at > does.at))) return words[i].at
  }
  return -1
}
