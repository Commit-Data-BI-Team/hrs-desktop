import { NOUN } from './reportEditDraft'
import { namesCustomer, suggestDraft, type Route } from './smartLog'
import { parseSmartTime } from './smartTime'

// "סיכום החודש", "month end", "פגישה שבועית": the work of a day, not its days. "until the end of the month", "last week report" and "על בסיס יומי" are.
const PERIOD_WORK = /(?<!\b(?:until|till|to|through|by|from|since|this|last|next|previous|all|whole|entire|every|each|per)\s+(?:the\s+)?)(?:\bmonth[\s-]+end\b|\bend\s+of\s+(?:the\s+)?month\b(?=\s+\p{L})|\b(?:month|week)[\s-]+(?:clos\w+|reports?|summar\w+|reviews?|plan(?:s|ning)?)\b)|\b(?:closing|summary|review|planning)\s+(?:of|for)\s+(?:(?:the|this)\s+)?(?:month|week)\b|\bdaily(?=\s+(?!basis|for|from|until|till|at|this|except)\p{L})|(?<![א-ת])(?:ו?ב?סיכום|ו?סגירת|ו?דו["״]?ח|ו?תכנון|ו?פתיחת)\s+(?:של\s+)?[הל]?(?:חודש|שבוע)(?![א-ת]|\s+(?:שעבר|ה?קודם|הבא))|(?<=(?<![א-ת])(?!(?:ב?שעה|ב?שעות|שעתיים|דקות|באופן|ב?בסיס|בצורה|פעם)\s)[א-ת"״]{3,}\s+)(?:שבועי|חודשי|יומי)(?:ת|ים|ות)?(?![א-ת])/giu
/** The text to read the days of a new report from. Behind the customer and the hours such words are its comment; "week report: Acme 9-12 every day" names days. */
export const withoutPeriods = (text:string,today:string,routes:Route[]) => text.replace(PERIOD_WORK,(words,at:number)=>{
  const front = text.slice(0,at).split(/[\n;]/).pop() ?? '', t = parseSmartTime(front,today)
  return ((t.from && t.to) || t.durationMinutes) && namesCustomer(front,routes) ? ' ' : words
})

// Lost on "status update" or "Acme 9-12 update docs", a model took the work for an order. A verb needs its object, and the customer and the hours in
// front of it: "update Acme 9-12" can be an order. "change it", "delete the report", "change the text to demo" and "copy to tomorrow" stay orders.
const ORDERED = String.raw`(?:(?:the|my|all|any|these|those|old|last|missing|empty|other)\s+)*(?:it|this|that|to|everything|hours?|times?|dates?|days?|rest|others?|ones?|customer|task|comment|note|entr(?:y|ies))\b|(?:all|these|those)\s*$|(?:\S+\s+){1,2}to\s`
const VERB_WORK = new RegExp(String.raw`\b(?:(?:change|update|edit|fill|missing)\b(?!\s+(?:${ORDERED}))|(?:delete|remove|replace|cancel|move|copy|repeat)\b(?!\s+(?:${ORDERED}|(?:(?:the|my|this|that|old|last)\s+)*reports?\b(?!\s+(?!please|now|for|of|from|to)\p{L}))))`,'giu')
const NOUN_FORM = /^(?:change|update|edit|copy|move)$/i, BESIDE = /(?:^|\s)(?!(?:please|pls|and|then|now|just|also|to|the|must|should|need|want|we|you|can|could|would|will|did|hours?|times?|dates?|days?|yesterday|today|tomorrow)\s)(\p{L}{2,})\s+$/iu
/** The text without both, to weigh the rest of its words. Only for a model that asked, failed or saw something else in it. */
export function withoutWork(text:string,today:string,routes:Route[]):string {
  if (!/\p{L}[\s-]+\p{L}/u.test(suggestDraft(text,today,routes).comment)) return text
  const line = text.replace(PERIOD_WORK,' ')
  return line.replace(VERB_WORK,(verb,at:number)=>{
    const front = line.slice(0,at), tail = line.slice(at), beside = NOUN_FORM.test(verb) ? BESIDE.exec(front)?.[1] : ''
    if (beside && !NOUN.test(line) && !namesCustomer(beside,routes)) return ' '
    const a = parseSmartTime(front,today), b = parseSmartTime(tail,today)
    return (beside || /^\S+\s+(?!(?:from|and|or|on|then|now|please|yesterday|today|tomorrow)\b)\p{L}/iu.test(tail)) && namesCustomer(front,routes) && !namesCustomer(tail,routes) &&
      ((a.from && a.to) || a.durationMinutes) && !b.from && !b.to && !b.durationMinutes && !b.fullDay ? ' ' : verb
  })
}
