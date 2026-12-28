import { customerRoutes, suggestDraft } from './smartLog'
import { fieldSpots, index, typedWords } from './smartNames'
import { absenceChoice } from './smartAbsence'
import type { Route } from './smartLog'
import type { PlanRow } from './smartPlan'
import type { SmartOp } from './smartLogContract'
import type { VContext } from './smartV2Types'

// Verified routeId frequency, then recency; ties keep the incoming order. Returns a copy.
export function rankByHistory(routes:Route[],history:PlanRow[]):Route[] {
  const seen = new Map<string,{n:number;last:string}>()
  for (const h of history) {
    if (!h.routeId) continue
    const s = seen.get(h.routeId) ?? {n:0,last:''}, at = `${h.date} ${h.from}`
    seen.set(h.routeId,{n:s.n+1,last:at > s.last ? at : s.last})
  }
  return routes.map((r,i)=>({r,i,...(seen.get(r.id) ?? {n:0,last:''})}))
    .sort((a,b)=>b.n-a.n || (a.last < b.last ? 1 : a.last > b.last ? -1 : 0) || a.i-b.i).map(x=>x.r)
}

// A route is set only on one unambiguous match; otherwise the user's own wording stays
// visible and the candidates are ranked by history for the reviewer, never auto-picked.
export function routeFor(op:SmartOp,ctx:VContext):Pick<PlanRow,'routeId'|'customerName'|'candidateIds'|'aliasSource'> {
  const said = op.customer.trim(), task = op.task.trim(), query = [said,task].filter(Boolean).join(' ')
  const leave = absenceChoice(query,ctx.routes)
  if (leave) return {routeId:leave.match?.id ?? '',candidateIds:leave.choices.map(r=>r.id)}
  if (!query) return {routeId:''}
  // The said words alone decide the customer, never the task words. One the routes do not know keeps its wording for alias learning.
  const own = said ? customerRoutes(said,ctx.routes) : ctx.routes
  if (!own.length) return {routeId:'',aliasSource:said}
  // Customer "Acme" with task "Labs" may be "Acme Labs" cut in two: then both stay. Otherwise the comma keeps the task out of the name.
  const joint = said && task ? customerRoutes(query,ctx.routes) : [], cut = joint.length > 0 && !joint.some(r=>own.includes(r))
  const hit = suggestDraft([said,task].filter(Boolean).join(', '),ctx.today,own), m = cut ? null : hit.match, ids = hit.candidateIds ?? []
  // A typed word of its task name, or its whole project name, settles it among that customer's tasks.
  const typed = task.toLowerCase().split(/\s+/), explicit = !!m && !!said && (m.name.toLowerCase().split(/\s+/).some(w=>w.length > 1 && typed.includes(w)) ||
    fieldSpots(m.projectName,index(typedWords(task))).some(x=>x.level === 3))
  if (m && ids.length < 2 && hit.choices.every(r=>r.id === m.id || (explicit && r.customerName === m.customerName))) return {routeId:m.id,customerName:m.customerName}
  const pool = [...(m ? [m] : []),...hit.choices,...(cut ? joint : []),...ctx.routes.filter(r=>ids.includes(r.id))]
  const ranked = rankByHistory(pool.filter((r,i)=>pool.findIndex(x=>x.id === r.id) === i),ctx.history)
  const name = (!cut && hit.customerName) || said
  return {routeId:'',...(name ? {customerName:name} : {}),...(ranked.length ? {candidateIds:ranked.map(r=>r.id)} : {}),...(said ? {aliasSource:said} : {})}
}
