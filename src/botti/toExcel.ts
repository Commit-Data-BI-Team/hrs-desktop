import type { Query } from '../ai/contract'
import { plainQuestion } from '../ai/plain'
import type { Route } from '../smartLog'
import { plainText } from '../smartNote'
import type { FileAsk } from './page'

// "Export December to Excel", "תייצא את זה לאקסל": whether a sentence asks for a file, and what goes into it. It is read without an engine,
// so only what is surely meant counts: "fixed the export to Excel" is work that was done.

/** rest: what the file is about, or '' for what stands on the screen. sure: it names the file and asks for it, so nothing else can be meant. */
export type ToExcel = { rest: string; sure: boolean }

const EXCEL = '(?:an?\\s+|the\\s+)?(?:(?:excel|xlsx|spreadsheet)(?:\\s+(?:file|sheet|spreadsheet|table))?|file)', EN = '(?:export|download|save|send|give|get|make|create|put|turn|convert|show|write|prepare|build)(?:\\s+(?:me|us))?'
const KOVETZ = '(?:(?:קובץ|מסמך|גיליון|גליון|טבלת)\\s+(?:של\\s+)?)?(?:אקסל|excel|xlsx)|קובץ|גיליון|גליון'
const HE = '(?:(?:ת|ל|ה)?יי?צאי?|(?:ת|לה|ה)?וצי?אי?|(?:ת|לה|ה)?וריד[יו]?|הורד|(?:ת|לה|ה)?כי[נן]י?|הכן|[תל]?(?:עשה|עשי|עשות)|תן|תני|לתת|לקבל|תביאי?|להביא|ת?שמ(?:ו?ר|רי)|לשמור|תשלחי?|לשלוח|שלח|(?:ת|לה)עבירי?|תיצרי?|ליצור|צור|תפיקי?|להפיק|תרא[הי]|להראות|תכתבי?)(?:\\s+(?:לי|לנו))?'
const START = /^(?:(?:please|hey|hi|botti|can\s+(?:you|i|we)|could\s+(?:you|i|we)|i\s+(?:want|need)(?:\s+to)?|i(?:['’]d|\s+would)\s+like(?:\s+to)?|have|just|and|now|ok(?:ay)?|בבקשה|אנא|נא|היי|בוטי|אפשר|תוכלי?|יכול(?:ה|ים)?|את(?:ה)?\s+יכול(?:ה)?|(?:אני\s+)?(?:רוצה|צריך|צריכה)|אשמח|ועכשיו|עכשיו|ו?גם)[\s,]+)+/iu, END = /[\s,]*(?:please|thanks|thank\s+you|בבקשה|תודה)?[\s.!?]*$/iu
/** What stands on the screen, in words. */
const HERE = '(?:זה|זאת|אלה|אלו|אותו|אותה|אותם|הכל|ה(?:טבלה|תשובה|נתונים|דוח|רשימה)(?:\\s+ה?(?:זה|זאת|זו|אלה|אלו|אחרון|אחרונה))?(?:\\s+(?:שלך|ש?למעלה|כאן))?)'
const THIS = new RegExp(`^(?:(?:את\\s+)?${HERE}|(?:all\\s+(?:of\\s+)?)?(?:this|that|it|them|these|the\\s+above|(?:the|this|that|your)\\s+(?:last\\s+)?(?:table|answer|data|list|page))(?:\\s+table)?(?:\\s+(?:above|here))?)?$`, 'iu')

const ways: { form: RegExp; sure: boolean }[] = [
  // "export December to Excel", "give me this as a spreadsheet"
  { form: new RegExp(`^${EN}\\s+(?<rest>.*?)\\s*(?<!\\p{L})(?:to|as|in|into)\\s+${EXCEL}$`, 'iu'), sure: true },
  { form: new RegExp(`^(?:${HE})\\s+(?<rest>.*?)\\s*(?<!\\p{L})(?:[לבכ]-?\\s?(?:${KOVETZ})|בתור\\s+(?:${KOVETZ}))$`, 'iu'), sure: true },
  // "an Excel of Northwind this month", "make me an Excel file", "to Excel"
  { form: new RegExp(`^(?:${EN}\\s+)?(?:to\\s+|as\\s+|in\\s+)?${EXCEL}(?:\\s+(?:of|for|with|from|about|out\\s+of)\\s+(?<rest>.+))?$`, 'iu'), sure: true },
  { form: new RegExp(`^(?:(?:${HE})\\s+)?[לבכ]?-?(?:${KOVETZ})(?:\\s+(?:של|עם|על|עבור)\\s+(?<rest>.+)|\\s+(?<by>[לב]\\S.*|ה?(?:חודש|שבוע|שנה|יום)(?:\\s.+)?))?$`, 'iu'), sure: true },
  // "תעשה מזה אקסל"
  { form: new RegExp(`^(?:${HE})\\s+מ(?<rest>${HERE})\\s+(?:${KOVETZ})$`, 'iu'), sure: true },
  { form: new RegExp(`^(?:(?:${HE})\\s+)?(?:${KOVETZ})\\s+מ(?<rest>${HERE})$`, 'iu'), sure: true },
  // "export to Excel December"
  { form: new RegExp(`^${EN}\\s+(?:to|as|in|into)\\s+${EXCEL}\\s+(?<rest>.+)$`, 'iu'), sure: true },
  { form: new RegExp(`^(?:${HE})\\s+[לבכ]-?(?:${KOVETZ})\\s+(?<rest>.+)$`, 'iu'), sure: true },
  // "export December", "December in Excel": only as long as the rest can be read.
  { form: /^(?:export|download|[תל]יי?צאי?|ייצוא(?:\s+של)?|להוריד|תורידי?)(?:\s+(?<rest>.+))?$/iu, sure: false },
  { form: new RegExp(`^(?<rest>.+?)\\s+(?:(?:to|as|in)\\s+${EXCEL}|[לבכ]-?(?:${KOVETZ}))$`, 'iu'), sure: false }
]

/** null: it does not ask for a file. */
export function toExcel(typed: string): ToExcel | null {
  const text = plainText(typed).replace(/\s+/g, ' ').trim().replace(END, '').replace(START, '')
  for (const { form, sure } of ways) {
    const found = form.exec(text)
    if (!found) continue
    const rest = (found.groups?.rest ?? found.groups?.by ?? '').replace(/^את\s+(?!(?:זה|זאת)$)/u, '').replace(/[\s,]+$/, '')
    return { rest: THIS.test(rest) ? '' : rest, sure }
  }
  return null
}

/** Whether these words could mean a file at all. */
export const namesFile = (text: string) => /excel|xlsx|spreadsheet|export|download|(?<!\p{L})(?:file|sheet)s?(?!\p{L})|אקסל|קו?ב(?:ץ|צים)|גי?ליו(?:ן|נות)|[תלי]יצ(?:א|וא)|[תה]וצי|[תה]ורי?ד/iu.test(text)

const DIVIDED = /(?<!\p{L})(?:by|per|each|לפי|פר)(?!\p{L})/iu
/** What is looked up for it, and what its rows are: one for each report, unless it asks for sums or for something else. null: it cannot be read without an engine. */
export function excelQuery(rest: string, today: string, routes: Route[]): { look: Query; as: FileAsk['sheets'][number]['as'] } | null {
  const [show, reports] = /[א-ת]/.test(rest) ? ['תראה', 'דיווחים'] : ['show', 'reports']
  for (const text of [`${show} ${reports} ${rest}`, `${show} ${rest}`, rest]) {
    const read = plainQuestion(text, today, routes)
    if (!read || 'lost' in read) continue
    const { look } = read, { about, only, versusFrom } = look
    // Two times are set beside each other in sums, not in a list.
    if (look.list && versusFrom) continue
    return { look, as: (about === 'reports' || about === 'team') && !only && !versusFrom && !DIVIDED.test(rest) ? 'reports' : 'table' }
  }
  return null
}
