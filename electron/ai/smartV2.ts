import { z } from 'zod'
import { MODEL_LIMIT, type DraftHints, type SmartOp } from '../../src/smartLogContract'

// Smart Log 2.0. The local model proposes semantics only: every string is kept
// only as a literal span of the user's turn, and dates, hours and saving stay
// in the app. [plan] and [revise] share one prompt prefix so the cache holds.
type Mode = 'plan' | 'revise'
const ACTIONS = ['add','split','fill','copy','meetings','change','remove','transfer','same','clarify'] as const
const PERIODS = ['single','workdays','week','lastWeek','nextWeek','month','monthToDate','lastMonth'] as const
const FIELDS = ['start','end','duration','range','comment',''] as const
const SPANS = ['customer','task','note','day','until','exclude','amount','start','end','target','toCustomer'] as const
const MAX_OPS = MODEL_LIMIT.entries
// A replacement clock range written out in full: "to 10:00-11:00", "ל-10:00 עד 11:00".
const RANGE = /(?:^|\s)(?:to\s|ל[-־]?\s?)((?:[01]?\d|2[0-3]):[0-5]\d(?:\s?[-–—־]\s?|\s(?:to|until|till|ו?עד)\s)(?:[01]?\d|2[0-3]):[0-5]\d)(?!\s?[ap]\.?m\b|[\d:])/iu
// Words of the edit command or its date, never whose report it is.
const FILLER = /^(?:the|my|report|entry|yesterday|today|את|של|ה?דיווח|ה?דוח|אתמול|היום)$/iu

const word = z.string().max(200).optional()
const plan = z.object({
  intent: z.enum(['create','edit','clarify']), field: z.enum(FIELDS).optional(), change: word,
  ops: z.array(z.object({
    action: z.enum(ACTIONS), customer: word, task: word, note: word, day: word, until: word, exclude: word,
    period: z.enum(PERIODS).optional(), scope: z.enum(['total','daily','ambiguous','']).optional(),
    amount: word, start: word, end: word, target: word, toCustomer: word,
  })).max(MAX_OPS),
})

const str = { type:'string', maxLength:200 }
// Short fields can only be copied: their schema lists the turn's own word runs
// (up to GRAM words, with or without a Hebrew prefix letter), so a translated
// date, a sample customer or a placeholder cannot be produced. A turn too long
// to list keeps bounded strings; groundV2 checks every span either way.
const GRAM = 5, MAX_WORDS = 60
function copied(text:string):object {
  const source = text.replace(/\s+/g,' '), words:[number,number][] = [], own = new Set([''])
  for (let re=RegExp(`${W}+`,'gu'), hit=re.exec(source); hit; hit=re.exec(source)) words.push([hit.index, hit.index+hit[0].length])
  if (!words.length || words.length>MAX_WORDS) return str
  words.forEach(([at,stop],i) => {
    const lead = /^[ולבמשהכ]{1,2}/.exec(source.slice(at,stop))?.[0].length ?? 0
    for (const [,last] of words.slice(i,i+GRAM)) for (let cut=0; cut<=lead; cut++) {
      if (!cut || stop-at-cut>1) own.add(source.slice(at+cut, source[last]==='%' ? last+1 : last))
    }
  })
  return { type:'string', enum:Array.from(own) }
}
const schema = (mode:Mode, own:object) => ({
  type:'object', additionalProperties:false,
  required: mode==='plan' ? ['intent','field','change','ops'] : ['intent','ops'],
  properties: {
    intent: { type:'string', enum: mode==='plan' ? ['create','edit','clarify'] : ['create','clarify'] },
    ...(mode==='plan' ? { field:{ type:'string', enum:FIELDS }, change:str } : {}),
    ops: { type:'array', maxItems:MAX_OPS, items:{ type:'object', additionalProperties:false, required:['action'], properties:{
      action:{ type:'string', enum:ACTIONS }, customer:own, task:str, note:str, day:own, until:own, exclude:own,
      period:{ type:'string', enum:PERIODS }, scope:{ type:'string', enum:['total','daily','ambiguous'] },
      amount:own, start:own, end:own, target:own, toCustomer:own } } },
  },
})

const SYSTEM = [
  'You turn one work-hours message, Hebrew or English, into a JSON plan. The app resolves every date and number and a person reviews it: never calculate, never save.',
  '[plan] is a new request. [revise] corrects the draft already on screen.',
  'Every string is a run of words copied from the message exactly as typed: same language and spelling, a number kept as the digits or the word that was typed. Leave out any field the message has no words for. Never assume, translate, complete or borrow from the examples: they show the format only, and any customer name is possible.',
  'ops: one per report or correction, at most 8.',
  'add = log time for a customer. split = one share of a day; amount is its percentage or the words for the remainder. fill = fill days without a report. copy = repeat an earlier period. same = reuse an earlier report. meetings = log calendar meetings. target, only when the message has such words: which earlier report for same, which meetings for meetings.',
  'change, remove, transfer = alter draft rows: target = customer already in the draft, day = its date, toCustomer = who receives transferred time. clarify = the request cannot be planned.',
  'day and until = date words; a count of days goes in until. exclude = days to skip. period: workdays = each working day from day to until; week, lastWeek, nextWeek, month, monthToDate, lastMonth when that range is named.',
  'amount = a duration, percentage, remainder or whole-day wording, only when the message contains one; without it leave amount out and the app asks. start and end = clock times. note = comment text.',
  'scope, for an amount over several days: total = the message says it covers the whole range, daily = the message says it is for each day, ambiguous = the message does not say which.',
  'intent: create = a plan, clarify = nothing can be planned, edit = only in [plan], changing a report that is already saved (field = what changes, change = the new value as written).',
].join('\n')

// Invented placeholder customers, one balanced set per language so a turn never sees
// examples in the other; the grounding below rejects any name the user did not type.
type Shot = [Mode, string, Partial<SmartOp>[], [string,string]?]
const shots:Shot[] = [
  ['plan','6 total hours over 3 days for Northwind',[{action:'add',customer:'Northwind',until:'3 days',period:'workdays',scope:'total',amount:'6 total hours'}]],
  ['plan','Globex 2h every day this week except Wednesday, standup',[{action:'add',customer:'Globex',note:'standup',exclude:'Wednesday',period:'week',scope:'daily',amount:'2h'}]],
  ['plan','8 hours for Globex from Monday to Thursday',[{action:'add',customer:'Globex',day:'Monday',until:'Thursday',period:'workdays',scope:'ambiguous',amount:'8 hours'}]],
  ['plan','Initech tomorrow 9 to 13:30 deployment',[{action:'add',customer:'Initech',note:'deployment',day:'tomorrow',start:'9',end:'13:30'}]],
  ['plan','today 60% Initech code review and the rest Northwind',[{action:'split',customer:'Initech',task:'code review',day:'today',amount:'60%'},{action:'split',customer:'Northwind',day:'today',amount:'the rest'}]],
  ['plan','Hooli yesterday, bug fixes',[{action:'add',customer:'Hooli',note:'bug fixes',day:'yesterday'}]],
  ['plan','same today',[{action:'same',day:'today'}]],
  ['plan','tomorrow like last Monday',[{action:'same',day:'tomorrow',target:'last Monday'}]],
  ['plan','repeat last week but skip Friday',[{action:'copy',exclude:'Friday',period:'lastWeek'}]],
  ['plan',"add Tuesday's design meetings to Initech",[{action:'meetings',customer:'Initech',day:'Tuesday',target:'design'}]],
  ['plan',"log today's meetings",[{action:'meetings',day:'today'}]],
  ['plan','fill the missing days this month with Hooli, 9 hours a day',[{action:'fill',customer:'Hooli',period:'month',scope:'daily',amount:'9 hours'}]],
  ['plan',"change yesterday's Northwind report to end at 17:30",[{action:'change',customer:'Northwind',day:'yesterday',end:'17:30'}],['end','17:30']],
  ['plan','log some time for the new client',[{action:'clarify'}]],
  ['revise','make Sunday a full day',[{action:'change',day:'Sunday',amount:'full day'}]],
  ['revise','move one hour from Globex to Initech',[{action:'transfer',amount:'one hour',target:'Globex',toCustomer:'Initech'}]],
  ['revise','remove Wednesday and set Hooli to 3 hours',[{action:'remove',day:'Wednesday'},{action:'change',amount:'3 hours',target:'Hooli'}]],
  ['revise','no, 6 hours in total, not per day',[{action:'change',scope:'total',amount:'6 hours'}]],
  ['revise','also 2 hours Northwind on Thursday for deployment',[{action:'add',customer:'Northwind',note:'deployment',day:'Thursday',amount:'2 hours'}]],
]
const hebrew:Shot[] = [
  ['plan','סה"כ 10 שעות על פני 4 ימים לאורנים',[{action:'add',customer:'אורנים',until:'4 ימים',period:'workdays',scope:'total',amount:'10 שעות'}]],
  ['plan','גלבוע שעתיים כל יום השבוע חוץ מיום רביעי, דיילי',[{action:'add',customer:'גלבוע',note:'דיילי',exclude:'יום רביעי',period:'week',scope:'daily',amount:'שעתיים'}]],
  ['plan','ארבע שעות לתבור מיום שני עד יום חמישי',[{action:'add',customer:'תבור',day:'יום שני',until:'יום חמישי',period:'workdays',scope:'ambiguous',amount:'ארבע שעות'}]],
  ['plan','Vandelay מחר מ-9 עד 13:30 דיפלוי',[{action:'add',customer:'Vandelay',note:'דיפלוי',day:'מחר',start:'9',end:'13:30'}]],
  ['plan','היום 60% תבור קוד רוויו והשאר אורנים',[{action:'split',customer:'תבור',task:'קוד רוויו',day:'היום',amount:'60%'},{action:'split',customer:'אורנים',day:'היום',amount:'השאר'}]],
  ['plan','תבור אתמול, תיקוני באגים',[{action:'add',customer:'תבור',note:'תיקוני באגים',day:'אתמול'}]],
  ['plan','אותו דבר היום',[{action:'same',day:'היום'}]],
  ['plan','מחר כמו יום שני שעבר',[{action:'same',day:'מחר',target:'יום שני שעבר'}]],
  ['plan','תחזור על שבוע שעבר בלי יום שישי',[{action:'copy',exclude:'יום שישי',period:'lastWeek'}]],
  ['plan','תוסיף את פגישות העיצוב של יום שלישי לגלבוע',[{action:'meetings',customer:'גלבוע',day:'יום שלישי',target:'העיצוב'}]],
  ['plan','תדווח את הפגישות של היום',[{action:'meetings',day:'היום'}]],
  ['plan','תמלא את הימים החסרים החודש עם גלבוע 9 שעות ליום',[{action:'fill',customer:'גלבוע',period:'month',scope:'daily',amount:'9 שעות'}]],
  ['plan','תשנה את הדיווח של אתמול לאורנים שיסתיים ב-17:30',[{action:'change',customer:'אורנים',day:'אתמול',end:'17:30'}],['end','17:30']],
  ['plan','תדווח קצת זמן ללקוח החדש',[{action:'clarify'}]],
  ['revise','תעשה את יום ראשון יום מלא',[{action:'change',day:'יום ראשון',amount:'יום מלא'}]],
  ['revise','תעביר שעה אחת מגלבוע לתבור',[{action:'transfer',amount:'שעה אחת',target:'גלבוע',toCustomer:'תבור'}]],
  ['revise','תוריד את יום רביעי ותשנה את אורנים ל-3 שעות',[{action:'remove',day:'יום רביעי'},{action:'change',amount:'3 שעות',target:'אורנים'}]],
  ['revise','לא, 6 שעות בסך הכל, לא לכל יום',[{action:'change',scope:'total',amount:'6 שעות'}]],
  ['revise','גם שעתיים Vandelay ביום חמישי על דיפלוי',[{action:'add',customer:'Vandelay',note:'דיפלוי',day:'יום חמישי',amount:'שעתיים'}]],
]
const kind = (ops:Partial<SmartOp>[]) => ops.every(op=>op.action==='clarify') ? 'clarify' : 'create'
const turns = (set:Shot[]) => set.flatMap(([mode,say,ops,edit]) => [
  { role:'user', content:`[${mode}] ${say}` },
  { role:'assistant', content:JSON.stringify(mode==='plan'
    ? { intent: edit ? 'edit' : kind(ops), field:edit?.[0] ?? '', change:edit?.[1] ?? '', ops }
    : { intent:kind(ops), ops }) },
])
const SHOTS = { en:turns(shots), he:turns(hebrew) }
const HEBREW = /[\u0590-\u05FF]/

/** Tokens the engine keeps room for. It loads the model again when this number changes. */
export const PLAN_ROOM = 4096

export function v2Request(text:string, mode:Mode, model:string) {
  return { model, stream:false, think:false, format:schema(mode, copied(text)),
    options:{ temperature:0, num_ctx:PLAN_ROOM, num_predict:768 },
    messages:[{ role:'system', content:SYSTEM }, ...SHOTS[HEBREW.test(text) ? 'he' : 'en'], { role:'user', content:`[${mode}] ${text}` }] }
}

// A span is whole words of the source; a Hebrew one- or two-letter prefix may
// precede it. loose lets one source word sit inside ("6 hours" finds "6 total
// hours") and still returns the user's own contiguous text. null = invented.
const W = '[\\p{L}\\p{N}]'
const LEFT = `(?:(?<!${W})|(?<=(?<!${W})[ולבמשהכ]{1,2}))`
function span(value:string|undefined, source:string, loose=false):string|null {
  const want = (value ?? '').replace(/\s+/g,' ').trim()
  if (!want) return ''
  if (want.length>200) return null
  const body = want.split(' ').map(part=>part.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join(loose ? '(?: \\S+)?? ' : ' ')
  return RegExp(`${LEFT}(${body})(?!${W})`,'iu').exec(source)?.[1] ?? null
}

const TOTAL = /\b(total|altogether|overall|combined|in all|spread|split|across|divided)\b|סה["״”']?כ|סך הכו?ל|בסך|ביחד|חו?לק|פו?זר/i
const DAILY = /\b(each|every|daily|per day|a day)\b|\/day|כל יום|ליום|יומית?(?![א-ת])|כל אחד/i
const blank = { customer:'', project:'', task:'', note:'' }
// Fields an action never reads: an invented one there is dropped instead of voiding the plan.
const UNREAD:Partial<Record<(typeof SPANS)[number], readonly string[]>> = {
  target:['add','split','fill'], toCustomer:['add','split','fill','copy','meetings','same','remove'] }
const UNREADABLE = 'Smart Log could not read that. Write the customer, the day and the hours, for example "Acme yesterday 9-12".'
const refuse = (planError:string):DraftHints => ({ ...blank, intent:'create', planError })

export function groundV2(raw:unknown, text:string):DraftHints {
  const parsed = plan.safeParse(raw)
  if (!parsed.success) return refuse(UNREADABLE)
  const source = text.replace(/\s+/g,' ')
  const { intent, field, change } = parsed.data
  const total = TOTAL.test(source), daily = DAILY.test(source), alone = parsed.data.ops.length===1
  const ops:SmartOp[] = []
  for (const item of parsed.data.ops) {
    const op:SmartOp = { action:item.action, customer:'', task:'', note:'', day:'', until:'', exclude:'',
      period:item.period ?? 'single', scope:'', amount:'', start:'', end:'', target:'', toCustomer:'' }
    for (const key of SPANS) {
      const found = span(item[key], source, key==='amount')
      // Dropped when invented: a comment or task, anything on a clarify op, a field the action never reads.
      // Any other invented value (customer, amount, time, date, target) voids the plan.
      const idle = key==='note' || key==='task' || item.action==='clarify' || !!UNREAD[key]?.includes(item.action)
      if (found===null && !idle) return refuse(UNREADABLE)
      op[key] = found ?? ''
    }
    // One span cannot be both the amount and who or when, nor both ends of a time range: a forced guess, so ask.
    const clash = (!!op.amount && [op.customer,op.toCustomer,op.target,op.day,op.until,op.exclude].includes(op.amount))
      || (!!op.start && op.start===op.end)
    // total/daily stands only on evidence in the turn; one-sided evidence wins, none means ask.
    const timed = !!op.amount && !op.amount.includes('%')
    const spread = timed && (op.period!=='single' || !!op.until)
    op.scope = item.scope==='total' && total ? 'total' : item.scope==='daily' && daily ? 'daily'
      : timed && alone && total!==daily && (spread || op.action==='add') ? (total ? 'total' : 'daily')
      : spread ? 'ambiguous' : ''
    const has = (...keys:(typeof SPANS)[number][]) => keys.some(key=>op[key])
    const lacking = op.action==='transfer' ? !op.toCustomer || !has('target','customer')
      : op.action==='change' ? !op.scope && !has('amount','start','end','note','task','customer','toCustomer')
      : op.action==='remove' ? op.period==='single' && !has('target','customer','day','until','exclude')
      : op.action==='split' ? !op.amount
      : op.action==='add' ? !has('customer','amount','start','end','task','note')
      : op.action==='copy' && op.period==='single' && !has('day','until','target')
    if (lacking || clash) op.action = 'clarify'
    // A repeated op would charge the same time twice.
    if (ops.some(prev=>JSON.stringify(prev)===JSON.stringify(op))) continue
    ops.push(op)
  }
  const first = ops[0]
  // A posted-report edit keeps the legacy shape and is never a draft correction.
  if (intent==='edit') {
    // The turn's one written-out replacement range is the whole edit and outranks a one-sided or partial
    // proposal. Comments, lone clocks and turns quoting any other clock stay as proposed.
    const range = field!=='comment' && source.match(/\d{1,2}:\d{2}/g)?.length===2 ? RANGE.exec(source)?.[1] : undefined
    const kind = range ? 'range' : field
    const value = range ?? span(change, source)
    if (!kind || !value) return refuse('Smart Log could not read that change. Say what to change, for example "change yesterday to 10:00–14:00".')
    // Beside that range, a date or a command word is not a report selector.
    const who = first?.customer || first?.target || ''
    const stale = !!range && (FILLER.test(who) || [first?.day,first?.until].includes(who))
    return { ...blank, customer:stale ? '' : who, task:first?.task ?? '', note:first?.note ?? '',
      intent, field:kind, change:value }
  }
  if (!first) return { ...blank, intent:'clarify' }
  const top = ops.length===1 ? first : blank
  return { ...blank, customer:top.customer, task:top.task, note:top.note,
    intent: intent==='clarify' || ops.every(op=>op.action==='clarify') ? 'clarify' : 'create', v2:ops }
}
