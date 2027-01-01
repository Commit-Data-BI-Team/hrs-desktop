import type { Route } from './smartLog'

export const DEFAULT_WORK_NOTE = 'שוטף'

// Keep bidi controls out of stored text, including those pasted from RTL apps.
export const plainText = (value: string) =>
  value.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, '')
/** A comment in one line, without e-mail addresses and the marks of shared tasks. */
export const line = (text: string) => plainText(text).replace(/\[HRS-PM:[^\]]*\]?/gi, ' ').replace(/[^\s<>()"',;]+@[^\s<>()"',;]+/g, ' ').replace(/\s+/g, ' ').trim()

export function entryDirection(value: string): 'ltr' | 'rtl' {
  // dir=auto would turn "DEV-42 בדיקות API" into an LTR paragraph.
  return /[\p{Script=Hebrew}\p{Script=Arabic}]/u.test(value) ? 'rtl' : 'ltr'
}

const edge = /^[\s,;:|·–—־-]+|[\s,;:|·–—־-]+$/gu
const tokens = (s: string) => s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
const filler = /^(?:(?:i\s+)?worked(?:\s+on)?|working\s+on|עבדתי(?:\s+על)?|עבודה\s+על|עבור|אצל|על|למען|ב|ל|for|at|on|client|customer|project|task|[בל]?(?:לקוח|פרויקט|משימה|כרטיס|שעות|דיווח))(?=$|[\s,:;|־-])/iu
// "תדווח נויה …" / "Log Acme …": an instruction to the app, not the work itself.
// The second group can also open a real note, so it goes only when nothing else was typed.
const command = /^(?:(?:please|בבקשה|אנא|נא)\s+)?(?:(ת?דווחי?|ת?רשום|ת?רשמי)|log|report|add|תוסי(?:ף|פי)|הוסיפי|הוסף|תכניסי?|הכנס|ת?שי(?:ם|מי)|תזי(?:ן|ני)|הזן|הייתי|היינו|עשיתי|(?:i\s+)?(?:was|spent)|we\s+were)(?:\s+(?:לי|את))*(?=\s)/iu
const suffix = /(?:^|\s)(?:עבור|אצל|ללקוח|בפרויקט|for|at|on|project|client)$/iu

const clock = /(?<![\p{L}\p{N}:.])(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?![\p{L}\p{N}:.])/gu

function labelsFor(routes: Route[]) {
  const phrases = new Set<string>()
  for (const field of ['alias','customerName','projectName','name'] as const) {
    const label = routes[0]?.[field]
    if (!label || !routes.every(r=>r[field] === label)) continue
    const parts = tokens(label)
    if (parts.length) phrases.add(parts.join(' '))
    // Short customer references such as "בנויה" or "Acme" often occur
    // inside long project labels. Do not treat BI/SQL/API as customer names.
    if (field !== 'name') for (const word of parts) {
      if ((!/^[a-z]{0,3}$/i.test(word) && word.length>=3 && !/^\d+$/.test(word)) &&
          !['שעות','עבודה','לקוח','מומחה','פרויקט','project','hours','labs','team'].includes(word))
        phrases.add(word)
    }
  }
  // A learned nickname is cut only as the whole phrase every route shares, never by one of its words.
  for (const alias of routes[0]?.learnedAliases ?? []) {
    const phrase = tokens(alias).join(' ')
    if (phrase && routes.every(r=>r.learnedAliases?.some(a=>tokens(a).join(' ') === phrase))) phrases.add(phrase)
  }
  return [...phrases].map(s=>s.split(' ')).sort((a,b)=>b.length-a.length)
}

// names = what may stand for the customer; other labels are cut only when nothing follows them: "Acme design review" keeps "design".
function trimRoute(value:string, labels:string[][], names:Set<string>) {
  const words = [...value.matchAll(/[\p{L}\p{N}]+/gu)]
  const at = (start:number, phrase:string[]) => start>=0 && phrase.every((word,i)=>{
    const raw=words[start+i]?.[0].normalize('NFKC').toLowerCase()
    if (!raw) return false
    return raw===word || (i===0 && /^[בלמה]/u.test(raw) && raw.slice(1)===word)
  })
  for (const phrase of labels) {
    const who=names.has(phrase.join(' '))
    if (at(0,phrase) && (who || !/^\s+[\p{L}\p{N}"״(]/u.test(value.slice(words[phrase.length-1].index!+words[phrase.length-1][0].length)))) {
      const last=words[phrase.length-1]
      return value.slice(last.index! + last[0].length).replace(/^['’]s(?=\s)/u,'')
    }
    const ix=words.length-phrase.length
    if (ix>0 && who && at(ix,phrase)) {
      const before=value.slice(0,words[ix].index).trimEnd()
      if (suffix.test(before) || /^[בל]/u.test(words[ix][0]) && words[ix][0].slice(1).toLowerCase()===phrase[0])
        return before.replace(suffix,'')
    }
  }
  return value
}

const NOTE_MARK = /(?:^|[\s,;])(?:ו?ב?ה?הער(?:ה|ות)(?:\s+(?:חדשה|היא))?|ו?ה?תיאור|comment|note|description)\s*[:=]\s*/iu
// "… הערה: …": the note runs to the end of its line, so its commas, names and numbers are never instructions.
// more = further lines follow, which are entries of their own.
export function cutNote(text:string):{body:string;note:string;more:boolean} {
  const m=NOTE_MARK.exec(text)
  if (!m) return {body:text,note:'',more:false}
  const [line,...rest]=text.slice(m.index+m[0].length).split('\n')
  return {body:text.slice(0,m.index).replace(/[\s,;:|·–—־-]+$/u,''),note:plainText(line).replace(/\s+/gu,' ').trim(),more:rest.some(s=>!!s.trim())}
}

// The input is the parser's time-free remainder, never the raw model output.
export function workComment(remainder:string, routes:Route[], hint?:string) {
  const labels=labelsFor(routes)
  const phrases=(of:Route[])=>new Set(labelsFor(of).map(p=>p.join(' ')))
  const customers=phrases(routes.map(r=>({...r,projectName:'',name:''}))), projects=phrases(routes.map(r=>({...r,name:''})))
  const clean=(s:string)=>(/\p{L}/u.test(s) ? plainText(s) : plainText(s).replace(clock,' ')).replace(/\s*\(\s*\)|\s*\[\s*\]/gu,' ').replace(/\s+/gu,' ').replace(edge,'')
  const source=clean(remainder)
  // Words after "הערה:" are kept as they were typed, with their hours.
  const said=plainText(remainder).replace(/\s+/gu,' '), marker=NOTE_MARK.exec(said)
  if (marker) return said.slice(marker.index+marker[0].length).replace(edge,'') || DEFAULT_WORK_NOTE
  // "נויה 9-12" names the customer by its project's word; beside the customer's own name that word belongs to the work.
  const spoken=tokens(source), named=[...customers].some(c=>{ const p=c.split(' '); return spoken.some((_,i)=>p.every((w,j)=>spoken[i+j]===w || (!j && /^[בלמה]/u.test(spoken[i]) && spoken[i].slice(1)===w))) })
  const strip=(s:string)=>{
    let value=clean(s), names=named ? customers : projects
    while(value) {
      const shorter=clean(trimRoute(value,labels,names))
      const cut=value.replace(filler,''), noun=/^(?:client|customer|project|task|[בל]?(?:לקוח|פרויקט|משימה|כרטיס|דיווח(?!\s+שעות(?:\s|$))|שעות(?=\s+(?:נוספות|תקן|תמיכה))))(?![\p{L}\p{N}])/iu.test(value)
      const keep=(noun && clean(cut) && !/^\s*[,:;|·–—־-]/u.test(cut) && clean(trimRoute(clean(cut),labels,names))===clean(cut)) || /^(?:on[\s-](?:hold|call|site|boarding|line|going)|at\s+(?:home|the))(?![\p{L}\p{N}])/iu.test(value)
      const next=shorter!==value ? shorter : keep ? value : clean(cut)
      if(next===value) break
      if(shorter!==value) names=customers
      value=next
    }
    return value
  }
  const asked=command.exec(source), rest=asked ? strip(source.slice(asked[0].length)) : ''
  const who=[...customers].map(s=>s.split(' ')), behind=tokens(asked ? clean(source.slice(asked[0].length)).replace(/^(?:for|at|on|to|under|ל|ב)\s+/iu,'') : '')
  const ordered=who.some(p=>p.every((w,i)=>behind[i]===w || (i===0 && behind[0]?.replace(/^[בל](?=[א-ת]{3})/u,'')===w)))
  const note=asked && (asked[1] || !rest || ordered) ? rest : strip(source)
  if (!/[\p{L}\p{N}]/u.test(note) || /^(?:hours?|hrs?)$/iu.test(note)) return DEFAULT_WORK_NOTE
  if (hint && !/\[HRS-PM:/i.test(hint)) {
    const candidate=clean(hint)
    const pos=note.indexOf(candidate)
    // An LLM suggestion must not reintroduce timing or discard real work.
    if (candidate.length>=3 && pos>=0 && !strip(note.slice(0,pos)) &&
        !strip(note.slice(pos+candidate.length))) return candidate
  }
  return note
}
