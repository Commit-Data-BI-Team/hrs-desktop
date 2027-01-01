// A name is cut out of a comment, and where it was cut something can hang loose: "monthly invoices, after", "דוח מכירות (". Here the loose ends come off.

const setOf = (...lists: string[]) => new Set(lists.join('|').split('|'))
/** Something has to stand before these words, and something behind them. */
const TIES = 'and|or|and/or|nor|but|of|for|with|from|to|in|on|at|by|as|via|per|versus|vs|about|regarding|concerning|re|including|incl|until|till|since|because|after|before|while|' +
  'as well as|such as|as part of|part of|because of|instead of|according to|based on|depends on|depend on|depending on|together with|along with|related to|relates to|linked to|connected to|similar to|compared to|due to|prior to|thanks to|next to|in addition to|with regard to|' +
  'גם|או|אך|אבל|על|על ידי|על פי|על מנת|על סמך|על בסיס|על גבי|ע"י|ע"פ|עם|יחד עם|ביחד עם|בשילוב עם|בתיאום עם|בשיתוף עם|של|את|מול|לפני|אחרי|לאחר|עבור|לגבי|אודות|בנושא|בעניין|בענין|לפי|בגלל|בעקבות|לקראת|לצורך|לטובת|בשביל|למען|בגין|עקב|מאז|באמצעות'
/** Loose only at the beginning, and only at the end: "ללא נתונים" is whole. */
const FIRST = setOf(TIES, 'also|then|plus|following|during|בזמן|במהלך|כולל')
const LAST = setOf(TIES, 'see|e.g|i.e|without|into|onto|than|excluding|between|among|whereas|although|if|unless|whether|which|who|whose|whom|אל|בין|ללא|בלי|כי|אשר|כאשר|כדי|כמו|אם|דרך|מתוך|בתוך|כלפי|לעומת|אצל|מן|עד|כולל|ראה|ראו|כגון|למשל|לדוגמה|לדוגמא')
/** They lean on a letter of the next word: "בהמשך ל-NW-12", "כחלק מהשדרוג". */
const LEANING = 'בהמשך|בהתאם|בקשר|ביחס|בנוגע|בנוסף|בהשוואה|בדומה|קשור|קשורה|קשורים|קשורות|כחלק|כתוצאה', LEANS = setOf(LEANING)
export const leans = (word: string) => LEANS.has(word)
/** Loose when the next word was cut off: "what is this" is whole, and "login page is NW-12" is not. */
const CUT = setOf('the|a|an|this|that|these|those|all|any|each|every|some|no|not|is|are|was|were|be|been|being|do|does|did|has|have|had|will|would|should|could|must|when|where|how|what|why|during|plus|like|so|very|more|most|less|' +
  'בזמן|במהלך|תוך|במקום|נגד|הוא|היא|הם|הן|זה|זו|זאת|אלה|אלו|יש|אין|לא|כל|רק|כבר|עוד|מה|מי|איך|איפה|מתי|למה|איזה|איזו|שייך|חלק|חוץ|תלוי|תלויה|תלויים|תלויות', LEANING)
/** With the next word, or with the one before it, such a word is a part of the name. */
const BEGINS = setOf('on call|on hold|on demand|on site|on prem|on premise|on premises|on time|on boarding|on duty|on track|in app|in house|in store|in stock|in transit|in review|in line|in memory|in game|in progress|in depth|in person|to do|to be|as is|as a|as an|' +
  'after sales|after hours|after tax|before tax|before and after|for sale|from scratch|per diem|at risk|about us|about page|following up|לפני ואחרי|אחרי מכירה|לאחר מכירה|לפני מכירה')
const ENDS = setOf('log in|sign in|check in|opt in|plug in|walk in|fill in|drop in|clock in|zoom in|log on|sign on|add on|power on|turn on|switch on|hold on|follow on|roll on|carry on|hands on|sort by|group by|order by|filter by|sorted by|grouped by|how to|save as|ask for|asked for|' +
  'before and after|before & after|לפני ואחרי|אבן דרך|אבני דרך|פריצת דרך|מפת דרך|חברת אם|שפת אם|לוח אם|סכום כולל|מחיר כולל|עלות כולל|ציון כולל|זמן כולל|תקציב כולל|מספר כולל|היקף כולל|תשלום כולל|חישוב כולל|פתרון כולל|לא כולל|אפיון על|תכנון על|מבט על|מטרת על')

/** A word with the signs inside it: "add-on", "ע"י", "R&D". A Hebrew prefix before a hyphen is one by itself: "ב-API". */
const WORD = /(?<![\p{L}\p{N}])[ובלמכש]{1,2}(?=[-–־][\p{L}\p{N}])|[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}'’׳"״.&/+־–-]*[\p{L}\p{M}\p{N}])?/gu, HYPHEN = /^[-–־]/
type Word = { w: string; at: number; end: number }
/** "AND" and "OR" in capitals are the name of something. */
export const wordsIn = (text: string): Word[] => [...text.matchAll(WORD)].map(({ 0: word, index: at }) => ({ w: /^[A-Z]{2,}$/.test(word) ? word : word.toLowerCase().replace(/״/g, '"'), at, end: at + word.length }))

/** How many of these words are loose together, from the longest phrase on. "ועם" is the same as "עם". The last word that is left is never loose. */
function looseIn(list: Set<string>, whole: Set<string>, phrase: (n: number) => string, most: number) {
  if ([2, 3].some(n => whole.has(phrase(n)))) return 0
  return [3, 2, 1].find(n => n < most && (list.has(phrase(n)) || (phrase(n)[0] === 'ו' && list.has(phrase(n).slice(1))))) ?? 0
}
const spoken = (words: Word[]) => words.map(({ w }) => w).join(' ')
function looseAhead(words: Word[], text: string) {
  const [first, next] = words, after = text.slice(first.end)
  if (!next) return 0
  // "1) login page", "RE: login page", "ב-NW-42 תיקון", "בהמשך לשיחה"
  const isMark = /^(?:\d{1,2}|[a-zא-ת])\)|^\d{1,2}\.\s|^(?:re|fwd?|השב|הועבר):/i.test(text.slice(first.at)), isPrefix = /^[ובלמכש]{1,2}$/.test(first.w) && (HYPHEN.test(after) || (first.w.length === 1 && /^\s/.test(after)))
  return isMark || isPrefix || (LEANS.has(first.w) && /^[לבמ]/.test(next.w)) ? 1 : looseIn(FIRST, BEGINS, n => spoken(words.slice(0, n)), words.length)
}
function looseBehind(words: Word[], text: string) {
  const { w, at, end } = words[words.length - 1], after = text.slice(end), isCut = /^\s*:?\s*[\p{L}\p{N}\0]/u.test(after), loose = (list: Set<string>) => looseIn(list, ENDS, n => spoken(words.slice(-n)), words.length)
  // "login page 2) search". "ייצוא ל", and "שלב ב" is whole.
  const isMark = /^(?:\d{1,2}|[a-zא-ת])$/.test(w) && after[0] === ')' && !/\([^)]*$/.test(text.slice(0, at)), isPrefix = /^[ובלמהשכ]{1,3}$/.test(w) && (HYPHEN.test(after) || (w.length === 1 && (isCut || /[למשכ]/.test(w))))
  return words.length > 1 && (isMark || isPrefix) ? 1 : loose(LAST) || (isCut ? loose(CUT) : 0)
}
/** The first word only ties it to something: "with Dana on the login page". */
export const isTied = (text: string) => { const words = wordsIn(text); return words.length > 1 && looseAhead(words, text) > 0 }

const PAIRS = ['()', '[]', '{}', '«»'], LETTER = /[\p{L}\p{N}]/u
/** Behind this place a quote ends a word. */
const closes = (text: string, signs: string) => new RegExp(`[\\p{L}\\p{N}][${signs}](?![\\p{L}\\p{N}])`, 'u').test(text)
/** Where a bracket or a quote stands without its other half, or -1. The sign in דו"ח, in 27", in "customers' list" and in "2) search" is none. */
function oddIn(text: string) {
  const open: number[] = []
  let quote = -1
  for (let i = 0; i < text.length; i++) {
    const sign = text[i], rest = text.slice(i + 1), isBehind = LETTER.test(text[i - 1] ?? ''), isAhead = LETTER.test(rest[0] ?? '')
    if (PAIRS.some(([one]) => one === sign)) open.push(i)
    else if (PAIRS.some(([, other]) => other === sign)) {
      if (PAIRS.includes(text[open[open.length - 1]] + sign)) open.pop()
      else if (!/(?<![\p{L}\p{N}])[\p{L}\d]{1,2}$/u.test(text.slice(0, i)) || !rest.trim()) return i
    } else if (/["״“”„]/.test(sign)) {
      // ה"דוח החדש" has one inside a word, behind its prefix.
      const isOpening = quote < 0 && /(?<![א-ת])[ובלמהשכ]{1,2}$/.test(text.slice(0, i)) && closes(rest, '"״”'), isSize = quote < 0 && /\d$/.test(text.slice(0, i))
      if (isOpening || !((isBehind && isAhead) || isSize)) quote = quote < 0 ? i : -1
    } else if (/['‘’]/.test(sign) && !isBehind && isAhead && !closes(rest, "'’")) return i
  }
  return quote >= 0 ? quote : open[0] ?? -1
}

/** The marks that belong to the first and to the last word: ".NET", "-5", "#12", "(new)", "C++", "20 %". */
const AHEAD = /(?:["״“„«'‘]|[([{]\s*|[$€£₪]\s?|(?<![\p{L}\p{N}.])(?:\.(?=\p{L})|[+–#-](?=\d)))*(?=[\p{L}\p{N}]$)/u, BEHIND = /^(?:\s*[)\]}»]|\s?[%€$£₪°]|["״”“'’׳!?+#]|\.(?![.…]))*/
/**
 * A part of a comment without what hangs loose at its ends: a word that ties it to something that is not there, a comma, a dash, the half of a bracket or of a quote.
 * bare: the same without keys and links, every letter in its place. behind: what follows in the comment. '' when no word is left in `bare`.
 */
export function neat(text: string, bare = text, behind = ''): string {
  const words = wordsIn(bare), rest = text + behind
  if (!words.length) return ''
  for (let loose = 1; loose;) {
    loose = looseAhead(words, bare)
    words.splice(0, loose)
    // "for the login page"
    if (loose && words.length > 1 && /^(?:the|an?)$/.test(words[0].w)) words.shift()
    if (loose) continue
    loose = looseBehind(words, rest)
    words.length -= loose
  }
  const { at } = words[0], { end } = words[words.length - 1], front = bare.slice(0, at + 1).match(AHEAD)![0]
  // A full stop behind which the comment goes on is only a comma.
  let name = text.slice(at - front.length, end) + bare.slice(end).match(BEHIND)![0].replace(/\.$/, dot => (LETTER.test(rest.slice(end)) ? '' : dot))
  for (let odd = oddIn(name); odd >= 0; odd = oddIn(name)) name = `${name.slice(0, odd)} ${name.slice(odd + 1)}`
  name = name.replace(/\0+/g, ' ').replace(/\s*[([{]\s*[)\]}]/g, ' ').replace(/\s+/g, ' ').trim()
  // All of it in brackets or in quotes.
  const inside = name.match(/^[(["“'](.*)[)\]"”']$/)?.[1]
  return inside && oddIn(inside) < 0 && !/["“”]/.test(inside) ? inside.trim() : name
}
