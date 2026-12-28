import type { DraftHints } from './smartLogContract'
import type { ProjectMission } from './types/hrs'
import { DEFAULT_WORK_NOTE, plainText, workComment } from './smartNote'
import { parseSmartTime } from './smartTime'
import { absenceChoice } from './smartAbsence'
import { countsFrom } from './sharedProjects'
import { contest, fieldSpots, index, labelWords, led, legalEnd, namedCustomers, typedWords, unknownWord, type Mention, type Word } from './smartNames'

type Task = {taskId:number; taskName:string; customerName:string; projectName:string; isActiveTask?:boolean}
type Mission = Pick<ProjectMission,'id'|'hrsTaskIds'|'name'|'customerName'|'virtual'|'jiraIssueKey'|'archivedAt'|'status'> & Partial<Pick<ProjectMission,'shared'|'createdAt'>>
export type Route = {
  id:string; taskId:number; taskValue:string; name:string; projectName:string; customerName:string
  alias:string; issue:string; label:string; learnedAliases?:string[]
  /** The first day whose hours count in this shared task, when a report of an earlier day cannot move it. */
  starts?:string
}
export type SmartFill = {route:Route; date:string; from:string; to:string; comment:string; suggestedTime?:boolean}
const issue = /^[A-Z][A-Z0-9_]{0,20}-\d+$/
const ticketRE = /(?<![a-z0-9_])[a-z][a-z0-9_]{0,20}-\d+(?![a-z0-9_])/gi

// A display name is not a primary key. A regular task has to be independently
// selectable on Log. The base of a virtual task is not a second choice.
export function smartCatalog<M extends Mission>(logs: Task[],missions: M[], hidden:string[], aliases:Record<string,string>, startOf:(task:M)=>string = countsFrom) {
  const seen = new Map<string,Route>()
  const occupied = new Map<string,Set<number>>()
  for(const log of logs) {
    const {projectName,customerName,taskId,taskName}=log
    if (!taskName || !customerName || !projectName || !Number.isSafeInteger(taskId) || taskId<1 ||
        log.isActiveTask===false || hidden.includes(projectName)) continue
    const key=JSON.stringify([projectName,customerName,taskName])
    if (!occupied.has(key)) occupied.set(key,new Set())
    occupied.get(key)!.add(taskId)
    const linked=missions.filter(m=>m.virtual && m.customerName===customerName && String(taskId)===m.hrsTaskIds?.[0])
    const add=(name:string,taskValue:string,jira:string,missionId:string,starts?:string)=>{
      const id=JSON.stringify([projectName,customerName,taskId,taskValue,missionId,jira])
      const label=[customerName,projectName,name,jira].filter(Boolean).join(' · ')
      seen.set(id,{id,taskId,name,taskValue,projectName,customerName,issue:jira,alias:aliases[customerName]?.trim() || '',label,...(starts && {starts})})
    }
    if (!linked.length && !taskName.startsWith('pm-mission:')) add(taskName,taskName,'','')
    for (const m of linked) {
      const target=m.jiraIssueKey?.trim().toUpperCase()
      if (m.id && m.name && m.hrsTaskIds.length===1 && !m.archivedAt && m.status!=='archived' && target && issue.test(target))
        add(m.name,'pm-mission:'+m.id,target,m.id,startOf(m))
    }
  }
  return [...seen.values()].filter(r=>r.issue ||
    occupied.get(JSON.stringify([r.projectName,r.customerName,r.name]))?.size===1)
}

const noteMark=/(?<![\p{L}\p{N}])(?:comments?|notes?|description|הער(?:ה|ות)|תיאור)\s*[:=]/iu
type Field='projectName'|'name'
// What the time-free text says about customers. A labelled note (הערה: …) never names the customer of the
// report, unless nothing else was written.
function readText(remainder:string,routes:Route[],source=remainder) {
  const list=typedWords(remainder,source), mark=remainder.search(noteMark), body=mark<0 ? remainder : remainder.slice(0,mark)
  const count=list.filter(x=>x.at<body.length).length
  // A learned nickname counts only ahead of any note: the label above, or the first comma that follows a word.
  let nickEnd=0
  for (const part of body.split(',')) {
    nickEnd+=part.length+1
    if (labelWords(part).length) break
  }
  const look=(words:Word[])=>namedCustomers(index(words),routes,words.filter(x=>x.at<Math.min(nickEnd,body.length)).length)
  const own=look(list.slice(0,count)), noted=count<list.length
  const other=(x:Word)=>/\p{L}.*\d/u.test(x.w) || unknownWord(x,routes)
  const silent=noted && !own.names.size && !own.hunch && !list.slice(0,count).some(other), said=silent ? look(list) : own
  // Projects and tasks are read past commas and times, but never from the words of a nickname.
  const taken=new Set(said.spots.flatMap(m=>m.nick ? m.at : []))
  const open=list.map((x,i)=>({...x,w:taken.has(i) ? '' : x.w,cut:false}))
  return {...said,list,words:index(open),outside:index(noted && !silent ? open.slice(0,count) : open)}
}
// True when time-free text names a customer already known by name, Jira alias or learned nickname.
export function customerRoutes(source:string,routes:Route[]) {
  const {names}=readText(source,routes)
  return routes.filter(r=>names.has(r.customerName))
}
export const namesCustomer=(source:string,routes:Route[])=>readText(source,routes).names.size>0

// Read on its own, the last letter of בע"מ 9-12 or ארה"ב 9-12 is "from 9". Abbreviations stay one word while the time is read.
function readTime(text:string,today:string) {
  const marks:string[]=[], held=text.replace(/(?<=[א-ת])["״“”'׳’]{1,2}(?=[א-ת](?![\p{L}\p{N}]))(?!["״]?צ)/gu,m=>(marks.push(m),'\u02ba'))
  const times=parseSmartTime(held,today)
  return {...times,remainder:times.remainder.replace(/\u02ba/g,()=>marks.shift() ?? '"')}
}
const order=new Intl.Collator().compare
export function suggestDraft(text:string,today:string,routes:Route[],hints?:DraftHints) {
  text=plainText(text)
  const times=readTime(text,today)
  const tickets=[...new Set((text.match(ticketRE)??[]).map(t=>t.toUpperCase()))]
  const leave = !tickets.length && absenceChoice(times.remainder, routes)
  if (leave) {
    const {choices, match, intent} = leave
    const warnings = [...times.warnings]
    if (!choices.length) warnings.push('No active ' + intent + ' task found. Check your HRS tasks before logging.')
    const defaultDay = !times.from && !times.to && !times.durationMinutes && !warnings.length
    const customer = choices[0]?.customerName
    const note = times.remainder.split(/[,;]|(?:comment|הערה)\s*:/iu).slice(1).join(' ').trim()
    return {...times, ...(defaultDay ? {from:'09:00',to:'18:00',durationMinutes:540,fullDay:true} : {}),
      comment:note || (intent === 'vacation' ? 'חופש' : 'מחלה'), commentSource:times.remainder,
      match, choices, warnings, candidateIds:choices.map(r=>r.id),
      customerName: customer && choices.every(r=>r.customerName===customer) ? customer : undefined}
  }
  const said=readText(times.remainder,routes,text)
  const keys=routes.filter(r=>r.issue && tickets.includes(r.issue))
  // Only a hint of one customer ("Bank Orlov" with one bank here): it comes first and every other task stays on offer, unless a Jira key decides.
  const wide=!!said.hunch && !keys.length, names=said.hunch && !wide ? new Set([said.hunch]) : said.names
  const customers=routes.filter(r=>names.has(r.customerName)), sole=names.size===1 ? customers[0].customerName : ''
  // One named customer: its own name and alias words are no evidence for any project or task, its own or another customer's.
  const own=new Set(sole ? labelWords(sole+' '+customers[0].alias) : [])
  const seen=new Map<string,Mention[]>()
  const spots=(r:Route,field:Field)=>{
    const ours=names.has(r.customerName), key=(ours ? '+' : '-')+r[field]
    if (!seen.has(key)) seen.set(key,fieldSpots(r[field],ours ? said.words : said.outside,own))
    return seen.get(key)!
  }
  // A customer typed by its whole name is settled: only its own projects and tasks are read.
  const pool=said.whole ? customers : routes, pick=(field:Field)=>pool.filter(r=>spots(r,field).length>0)
  const projects=pick('projectName'), tasks=pick('name')
  const groups=[customers,projects,tasks,keys].filter(v=>v.length).map(v=>new Set(v))
  const common=groups.length ? [...groups[0]].filter(r=>groups.every(g=>g.has(r))) : []
  // Inside the customer a project typed whole outranks one that only shares a word with it, and so does a task.
  const lead=(rs:Route[],field:Field)=>{
    const live=new Set(contest([...new Set(rs.map(r=>r[field]))].flatMap(v=>spots(rs.find(r=>r[field]===v)!,field)),said.words).map(m=>m.who))
    return live.size ? rs.filter(r=>live.has(r[field])) : rs
  }
  // When the best project and the best task belong to different routes, all of those stay a choice.
  const best=(field:Field)=>sole && common.length>1 ? lead(common,field) : common
  const near=best('projectName'), rest=best('name'), several=[...new Set(near.map(r=>r.projectName))]
  const fit=!near.some(r=>rest.includes(r)) ? common.filter(r=>near.includes(r) || rest.includes(r))
    : near.length<2 || !sole ? near : projects.length && several.length>1 ? several.flatMap(p=>lead(near.filter(r=>r.projectName===p),'name')) : lead(near,'name')
  const suggested=new Set([...customers,...projects,...tasks,...keys])
  const aside=said.spots.length>0 && said.spots.every(m=>led(m,said.words)), guest=aside && said.spots.every(m=>m.nick || m.head===3)
  const unclear=wide || guest || names.size>1
  const cue=(hint:string|undefined,...fields:('customerName'|'alias'|Field)[])=>{
    const typed=hint ? index(typedWords(hint)) : null
    return (r:Route)=>Number(!!typed && fields.some(f=>fieldSpots(r[f],typed).length>0))
  }
  const cues=[cue(hints?.customer,'customerName','alias'),cue(hints?.project,'projectName'),cue(hints?.task,'name'),
    (r:Route)=>wide ? 8*Number(r.customerName===said.hunch)+4*Number(suggested.has(r)) : 0]
  const score=new Map(!hints && !wide ? [] : routes.map(r=>[r,cues.reduce((sum,f)=>sum+f(r),0)]))
  const clear=!!sole && !unclear && common.length>0
  const choices=(tickets.length ? keys : suggested.size && !wide ? routes.filter(r=>suggested.has(r)) : routes).filter(r=>!clear || r.customerName===sole)
    .sort((a,b)=>(score.get(b)??0)-(score.get(a)??0) || order(a.label,b.label))
  const warnings=times.warnings.slice()
  if (tickets.length>1) warnings.push('Enter only one Jira work item.')
  if (tickets.length===1 && !keys.length) warnings.push('No shared task matches this Jira key. Check the key or use the regular form.')
  const match=!unclear && fit.length===1 && !warnings.length ? fit[0] : null
  const tidy=(s:string)=>s.replace(ticketRE,'').replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g,'').trim()
  let remainder=tidy(times.remainder)
  const note=(s:string)=>workComment(s,match ? [match] : choices,hints?.note).replace(/^[)\]]+\s*/,'')
  let comment=note(remainder)
  // A name that opens the sentence in another spelling ("בנקאלמוג", "אלמוג בע"מ", "ול-Acme") is still only the name, never work to note.
  const name=clear && comment!==DEFAULT_WORK_NOTE ? [...said.spots].sort((a,b)=>a.at[0]-b.at[0])[0] : undefined
  if (name) {
    const before=times.remainder.slice(0,said.list[name.at[0]].at).replace(/(?<!\p{L})[ובכלמשה]{1,4}[-־]$/u,'')
    const after=times.remainder.slice(said.list[legalEnd(said.list,name.at[name.at.length-1])].end).replace(/^["'׳״”’)\]]+/,'')
    const plainer=tidy(before+sole+after), shorter=note(plainer)
    if (workComment(before,[])===DEFAULT_WORK_NOTE && (shorter===DEFAULT_WORK_NOTE || labelWords(shorter).length<labelWords(comment).length)) [comment,remainder]=[shorter,plainer]
  }
  // Several eligible tasks keep the one customer the text names by name, alias or project; independent project or task words, or a task typed in full, narrow them.
  const named=wide ? [] : customers.length ? customers : projects, [customerName,other]=[...new Set(named.map(r=>r.customerName))]
  const mine=match || other || aside || (!customers.length && named.some(r=>spots(r,'projectName').some(m=>led(m,said.words)))) ? []
    : (tickets.length ? keys : routes).filter(r=>r.customerName===customerName)
  const left=mine.length && customers.length && common.length ? fit : mine
  const exact=left.filter(r=>spots(r,'name').some(m=>m.level===3))
  const candidateIds=(exact.length ? exact : left).map(r=>r.id)
  // "10:00 ישיבת צוות שעה וחצי": a clock in front of the work and a length behind it are a start and its length.
  const open=/^((?:[01]?\d|2[0-3]):[0-5]\d)\s+(?=\p{L})/u.exec(comment)
  if (open && !times.from && !times.to && !times.fullDay && times.durationMinutes && !warnings.length && readTime(text.slice(0,text.indexOf(open[1])),today).durationMinutes===null) {
    const [h,m]=open[1].split(':').map(Number), at=h*60+m, end=at+times.durationMinutes, say=(n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')
    if (end<1440) { times.from=say(at); times.to=say(end); comment=comment.slice(open[0].length); remainder=tidy(remainder.replace(open[1],' ')) }
  }
  return {...times,comment,commentSource:remainder,warnings,choices,match,...(candidateIds.length ? {customerName,candidateIds} : {})}
}
