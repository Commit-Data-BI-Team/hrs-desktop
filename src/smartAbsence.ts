import type { Route } from './smartLog'

// These are intent words, not customer aliases. Only match a whole leave label
// or an explicit request, never "sick" in a client's note or in a project title.
const sick = /^(?:sick(?:ness)?(?: days?| leave| hours?)?|medical leave|illness|חופשת מחלה|מחלה|חולה|חולים|ימי? מחלה|יום מחלה)$/iu
const vacation = /^(?:vacations?(?: days?| leave| hours?)?|annual (?:leave|vacation)|paid (?:leave|time off)|pto|days? off|חופש(?:ה|ת)?(?: שנתי[ת]?)?|ימי? חופש(?:ה)?|יום חופש(?:ה)?)$/iu
function kind(label: string) {
  const words = label.normalize('NFKC').toLowerCase().replace(/[-_־]+/g, ' ').replace(/\s+/g, ' ').trim()
  return sick.test(words) ? 'sick' : vacation.test(words) ? 'vacation' : null
}

export function leaveTask(label: string) {
  const kinds = new Set(label.split(/\s*[/|()·]\s*|\s+[-–—]\s+/).map(kind).filter(Boolean))
  return kinds.size === 1 ? [...kinds][0] : null
}

export function leaveRequest(text: string) {
  const head = text.normalize('NFKC').toLowerCase().split(/[,;:\n]/)[0].trim()
    .replace(/^(?:(?:please|log|report|add|i am|i was|i took|on|אני|הייתי|לקחתי|תדווח|דווח|תרשום|תוסיף|לי|על|בבקשה)\s+)+/u,'')
    .replace(/^ב(?=חופש|מחלה)/u,'')
  // Only strip a date/time suffix, never arbitrary explanatory words.
  const label = head.replace(/\s+(?=מה?\s*[-־]?\s*\d|היום|מחר|אתמול|כל היום|יום מלא|בתאריך|ב?\d|today\b|tomorrow\b|yesterday\b|from\b|on\b|all day\b).*$/u,'')
  return kind(label)
}

export function absenceChoice(text:string, routes:Route[]) {
  const intent = leaveRequest(text)
  if (!intent) return null
  const choices = routes.filter(r => !r.issue && !r.taskValue.startsWith('pm-mission:') && leaveTask(r.name) === intent)
  return { intent, choices, match: choices.length === 1 ? choices[0] : null }
}
