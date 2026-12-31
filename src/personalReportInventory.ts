type Incoming = Record<string, unknown> & {id:string; report_date:string}
type Saved = Incoming & {synced_by:string|null}
const scope = (r:Incoming) => JSON.stringify([r.employee_id,r.report_date,r.task_id])
const folded = (v:unknown) => typeof v==='string' ? v.trim().toLowerCase().replace(/\s+/g,' ') : ''
const sameImport = (r:Incoming, m:Saved) => m.synced_by===null && r.employee_id!=null && r.task_id!=null &&
  typeof r.comment==='string' && r.comment.trim()!=='' && r.comment.trim()===String(m.comment??'').trim() &&
  Number(r.seconds)>0 && r.seconds===m.seconds && folded(r.customer)===folded(m.customer) &&
  folded(r.project)===folded(m.project) &&
  (!m.shared_fictive_task_id || !r.shared_fictive_task_id || m.shared_fictive_task_id===r.shared_fictive_task_id)

type CatalogRoute = {
  original_hrs_task_id: number
  customer: string
  project: string | null
  created_at: string
  updated_at: string
  archived_at: string | null
}
const israel = new Intl.DateTimeFormat('sv-SE', { timeZone:'Asia/Jerusalem' })

// A catalog row only proves its current route since its last edit. Never
// extrapolate that route backwards, across a conflicting range or into Jira.
export function routeNewFallback(row: Incoming, catalog: CatalogRoute[]) {
  if (row.attribution_fallback !== true || !row.task_id || row.shared_fictive_task_id) return row
  const routes = new Map<string, {customer:string;project:string}>()
  for (const task of catalog) {
    if (task.original_hrs_task_id !== row.task_id ||
        israel.format(new Date(task.created_at)) > row.report_date ||
        (task.archived_at && israel.format(new Date(task.archived_at)) <= row.report_date)) continue
    if (israel.format(new Date(task.updated_at)) > row.report_date) return row
    const customer = task.customer.trim()
    const project = task.project?.trim() || customer
    if (!customer || !project || customer.length > 250 || project.length > 250) return row
    routes.set(JSON.stringify([folded(customer),folded(project)]), {customer,project})
  }
  if (routes.size !== 1) return row
  const {customer,project} = [...routes.values()][0]
  const prefix = ['hrs',row.employee_id,row.report_date,row.task_id].join('|') + '|'
  const key = (c:unknown,p:unknown) => prefix + folded(c).slice(0,80) + '|' + folded(p).slice(0,80) + '|'
  const oldKey = key(row.customer,row.project)
  if (!row.id.startsWith(oldKey)) return row
  return {...row,customer,project,id:key(customer,project)+row.id.slice(oldKey.length)}
}

// HRS leaves the times out of a month, so a day can come without them. Then the length and the note have to say which report it is.
const timed = (r:Incoming) => !!(r.from_time || r.to_time)
const agree = (keys:string[]) => (old:Incoming, row:Incoming) => old.seconds === row.seconds && keys.every(k=>(old[k]??'')===(row[k]??''))
const equal = agree(['comment','reporting_from'])
const exact = agree(['comment','reporting_from','from_time','to_time'])

// A lost route cannot establish that an existing report was deleted. Preserve
// the exact old key and assignment on an unambiguous same-day match. Changed
// or repeated entries require review; never infer a Jira issue from a task ID.
function restoreAttribution<T extends Incoming>(rows:T[], existing:Saved[], actor:string) {
  const review = new Set<string>()
  const matched = new Set<string>()
  const prior = new Map<string, Saved[]>()
  for (const old of existing) {
    const key = scope(old)
    const list = prior.get(key) ?? []
    list.push(old)
    prior.set(key,list)
  }
  const found = (row:T) => timed(row) && !!prior.get(scope(row))?.some(old => exact(old,row))
  const place = (r:Incoming) => JSON.stringify([r.shared_fictive_task_id,r.customer,r.project])
  // An older version copied reports without their times. When equal ones did not all count in the same place, nobody knows
  // which of them was at which time, and nothing is said about it.
  rows = rows.map(row => {
    const free = (prior.get(scope(row)) ?? []).filter(old => !timed(old) && equal(old,row))
    if (!timed(row) || found(row) || row.shared_fictive_task_id || !free.some(old => old.shared_fictive_task_id)) return row
    const mine = rows.filter(r => scope(r)===scope(row) && !found(r) && !r.shared_fictive_task_id && equal(r,row))
    return new Set(free.map(place)).size === 1 && mine.length <= free.length ? row : {...row, from_time:null, to_time:null}
  })
  // Equal reports of one day that came without times are the same as the old ones, one by one. Which is which matters only
  // when one of them is gone and they did not all count in the same place.
  const sameAs = (row:T, peers:Saved[]) => {
    const day = rows.filter(r => scope(r)===scope(row))
    if (found(row)) return peers.filter(old => exact(old,row))
    // A report with times can be one that an older version copied without them, never one that the team has at another time.
    const mine = day.filter(r => !found(r) && !r.shared_fictive_task_id && equal(r,row))
    const free = peers.filter(old => equal(old,row) && !(timed(row) && timed(old)) && !day.some(r => timed(r) && exact(old,r)))
    const places = new Set(free.map(place))
    if (free.length <= mine.length || places.size === 1) return free.slice(mine.indexOf(row)).slice(0,1)
    const untimed = free.filter(old => !timed(old))
    return untimed.length ? untimed : free
  }
  const resolved = rows.map(row => {
    const payload = {...row}
    const {attribution_fallback} = payload
    delete payload.attribution_fallback
    const fallback = attribution_fallback === true || (attribution_fallback == null &&
      !!folded(row.customer) && folded(row.customer) === folded(row.project))
    const peers = prior.get(scope(row))
    if (!peers?.length) return payload
    const linked = peers.filter(p => p.source === 'hrs' && p.shared_fictive_task_id)
    if (!fallback && (row.shared_fictive_task_id || !linked.length)) return payload
    // A restored catalog may name the *base* task's project. That isn't
    // evidence that a verified Jira-backed route should be removed.
    const same = sameAs(row,peers)
    // Two reports of one task can begin at the same time. One that is still there as it was says nothing about this one.
    const slots = row.from_time ? peers.filter(old=>old.from_time === row.from_time && !rows.some(r=>scope(r)===scope(row) && exact(old,r))) : []
    if (!fallback && !same.length && !slots.length && (row.from_time || !timed(row))) {
      // A different slot is an addition only if each old linked row is still
      // represented, and not by another one that begins at the same time.
      // A move vs. a delete-and-add needs explicit attribution.
      const day = rows.filter(r=>scope(r)===scope(row))
      if (linked.every(old=>row.from_time && old.from_time ? day.some(r=>r.from_time===old.from_time && (exact(old,r) || !found(r)))
        : day.filter(r=>equal(r,old)).length >= linked.filter(o=>equal(o,old)).length)) return payload
    }
    const old = same.length === 1 ? same[0] : !fallback && slots.length === 1 ? slots[0] : null
    if (!old || old.synced_by !== actor || old.source !== 'hrs' || matched.has(old.id) ||
        (slots.length > 1 && !same.length)) {
      review.add(scope(row))
      return payload
    }
    if (!fallback && !old.shared_fictive_task_id) return payload
    let id = old.id
    if (!same.length) {
      // A duration or note edit must keep the NEW payload suffix in its key.
      const prefix = ['hrs',row.employee_id,row.report_date,row.task_id].join('|') + '|'
      const route = (r:Incoming) => prefix + folded(r.customer).slice(0,80)+'|'+folded(r.project).slice(0,80)+'|'
      if (!row.id.startsWith(route(row)) || !old.id.startsWith(route(old)) ||
          rows.filter(r=>scope(r)===scope(row) && r.from_time===old.from_time && !found(r)).length!==1) {
        review.add(scope(row))
        return payload
      }
      id = route(old)+row.id.slice(route(row).length)
    }
    matched.add(old.id)
    return Object.assign(payload, {id, customer:old.customer, project:old.project,
      task_name:old.task_name, shared_fictive_task_id:old.shared_fictive_task_id},
      // The times that the team has are not lost with a day that came without them.
      timed(row) ? {} : {from_time:old.from_time, to_time:old.to_time})
  })
  if (new Set(resolved.map(r => r.id)).size !== rows.length) {
    throw Error('Ownership review required: ambiguous HRS report assignment. No hours were synced.')
  }
  return {resolved,review}
}

// Only the authenticated employee's personal snapshot can adopt a duration-only
// import. Missing times are not invented; adoption updates the existing row
// in place using a version check, even if the live HRS key includes a time.
export function planPersonalWrites<T extends Incoming>(rows:T[], existing:Saved[], actor:string, days:Set<string>) {
  const attribution = restoreAttribution(rows, existing, actor)
  rows = attribution.resolved
  const saved=new Map(existing.map(r=>[r.id,r])), ids=new Set(rows.map(r=>r.id))
  const creates:T[]=[], updates:T[]=[], stale:string[]=[], review=new Set<string>()
  const imports=new Map<string,Saved[]>(), live=new Map<string,T[]>()
  const adopt:Array<{previous:Saved; row:T}>=[], blocked=attribution.review
  for (const old of existing) if (blocked.has(scope(old))) review.add(old.id)
  for(const m of existing) if(m.source==='hrs_manual' && days.has(m.report_date)) {
    const k=scope(m); imports.set(k,[...(imports.get(k)??[]),m])
  }
  for(const r of rows) { const k=scope(r); live.set(k,[...(live.get(k)??[]),r]) }
  const adoptedIds=new Set<string>()
  for(const [k,manual] of imports) {
    const proposals:Array<{previous:Saved; row:T}>=[]
    for(const m of manual) {
      const matches=(live.get(k)??[]).filter(r=>sameImport(r,m))
      if(matches.length!==1 || manual.filter(other=>sameImport(matches[0],other)).length!==1 ||
        (saved.has(matches[0].id) && matches[0].id!==m.id)) { blocked.add(k); break }
      proposals.push({previous:m,row:matches[0]})
    }
    if(blocked.has(k)) { for(const m of manual) review.add(m.id); continue }
    for(const p of proposals) { adopt.push(p); adoptedIds.add(p.row.id) }
  }
  for (const row of rows) {
    if(adoptedIds.has(row.id) || blocked.has(scope(row))) continue
    const old=saved.get(row.id)
    if (!old) { creates.push(row); continue }
    if (old.synced_by!==actor || old.report_date!==row.report_date) { review.add(row.id); continue }
    if (Object.keys(row).some(k=>k!=='synced_at' && k!=='synced_by' && (row[k]??null)!==(old[k]??null))) updates.push(row)
  }
  for (const old of existing) {
    if (old.source==='hrs_manual' || blocked.has(scope(old)) || !days.has(old.report_date) || ids.has(old.id)) continue
    if (old.synced_by===actor) stale.push(old.id)
    else review.add(old.id)
  }
  return {creates,updates,adopt,stale,review:review.size}
}
