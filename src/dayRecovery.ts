import { durationKey, durationOnly, type DayRow } from './dayIntegrity'
import { dayFingerprint } from './reportDeletion'

// Only fingerprints, task IDs and a mark of the person. In particular, do not keep the original
// comments, the HRS cookie or a payload that could be replayed.
type Receipt = {
  before:string; after:string; profile:string|null
  routes:Record<string,string>
  hourlyAfter?:string
  /** The tasks with their hours alone, before and after: HRS may write the rest in its own way. */
  lengths?:[string,string]
  /** The mark of who saved it, if HRS had said it. The key of a sign-in is over with the sign-in. */
  user?:string
}
function key(session:string, date:string) {
  if (!session || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw Error('Refresh the HRS session and day.')
  return 'hrs.unconfirmed.v1:' + session + ':' + date
}
export const pendingWarning = 'HRS did not answer for this day yet. Try again in a moment.'
export function outstanding(store:Storage, session:string, date:string) {
  return !!store.getItem(key(session,date))
}
// Canonical order: start, end, task. Different tasks may share a start, so the
// start alone would let a reordered reread change the fingerprint. Receipts
// staged earlier never had two rows with one start and keep their order.
function order(a:DayRow,b:DayRow) {
  const at=(x?:string,y?:string)=>(x || '').localeCompare(y || '')
  const raw=(x?:string,y?:string)=>(x || '')<(y || '') ? -1 : (x || '')>(y || '') ? 1 : 0
  return at(a.from,b.from) || at(a.to,b.to) || Number(a.taskId)-Number(b.taskId) ||
    raw(a.hours_HHMM,b.hours_HHMM) || raw(a.comment,b.comment) || raw(a.reporting_from,b.reporting_from)
}
function hash(rows:DayRow[]) {
  return dayFingerprint(rows.map(row=>({...row,projectInstance:''})).sort(order))
}
const lengths = (rows:DayRow[]) => hash(rows.map(row=>({...row,comment:'',reporting_from:'',from:'',to:''})))
const keys = (store:Storage) => Array.from({length:store.length},(_,i)=>store.key(i) || '')
/** The key of the sign-in can change while HRS is asked, and the receipt goes with it. */
function forget(store:Storage,date:string,value:string) {
  for (const id of keys(store)) if (id.startsWith('hrs.unconfirmed.v1:') && id.endsWith(':'+date) && store.getItem(id)===value) store.removeItem(id)
}
export async function stageDay(store:Storage, session:string, date:string, profile:string|null,
    before:DayRow[],after:DayRow[],routes:Record<string,string>,user='') {
  const receipt:Receipt = {profile,before:await hash(before),after:await hash(after),lengths:[await lengths(before),await lengths(after)],routes,...(user ? {user} : {})}
  // If a reply is lost and HRS stores just the duration, the user can still
  // check a unique append without resending it. Keep every sibling's exact hash.
  if (after.length === before.length + 1 && !Object.keys(routes).length) {
    const added = after[after.length - 1]
    if (!before.some(row => durationKey(row) === durationKey(added)) &&
        await hash(after.slice(0,-1)) === receipt.before) {
      receipt.hourlyAfter = await hash([...before,{...added,from:'',to:''}])
    }
  }
  const id=key(session,date)
  if (store.getItem(id)) throw Error(pendingWarning)
  const value=JSON.stringify(receipt)
  store.setItem(id,value)
  return () => forget(store,date,value)
}
// asked: a person sees the day before anything follows from it. Only they can say that a day is right that is neither
// as before nor as it was sent, for example because they entered the report on the website.
export async function verifyDay(store:Storage, session:string,date:string,profile:string|undefined,rows:DayRow[],asked=false) {
  const id=key(session,date)
  const raw=store.getItem(id)
  if (!raw) return null
  const receipt=JSON.parse(raw) as Receipt
  // Without a team account HRS alone answers; what belongs to the account waits for it.
  if (receipt.profile && profile && receipt.profile!==profile) throw Error('Reconnect the original Supabase account.')
  const current=await hash(rows)
  // Older full-day drafts recorded the exact submitted 09:00–18:00 template
  // rather than a duration-only receipt. Require a match of the entire old
  // receipt for a single addition to an empty day, never change the HRS row.
  const legacyFullDay = !receipt.hourlyAfter && rows.length===1 && durationOnly(rows[0]) &&
    rows[0].hours_HHMM==='09:00' && Object.keys(receipt.routes).length===0 &&
    receipt.before===await hash([]) &&
    receipt.after===await hash([{...rows[0],from:'09:00',to:'18:00'}])
  const [was,sent] = receipt.lengths ?? ['',''], held = was===sent ? '' : await lengths(rows)
  const committed = current===receipt.after || legacyFullDay || (current!==receipt.before && !!held && held===sent) ||
    (rows.some(durationOnly) && current===receipt.hourlyAfter && !Object.keys(receipt.routes).length)
  const other = current!==receipt.before && !committed && !(held && held===was)
  if (other && !asked) throw Error(
    'HRS has a different set of reports on '+date+'. Review the day before any synchronization.')
  return {
    committed, other,
    routes: committed || other ? receipt.routes : {},
    clear:()=>forget(store,date,raw)
  }
}
export function outstandingDates(store:Storage,session:string) {
  const prefix='hrs.unconfirmed.v1:'+session+':'
  return keys(store).filter(k=>k.startsWith(prefix))
    .map(k=>k.slice(prefix.length)).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d))
}
/** The same person signed in again: the days that HRS did not confirm wait on under the new key. */
export function moveUnconfirmed(store:Storage,was:string,now:string) {
  for (const date of outstandingDates(store,was)) {
    const receipt=store.getItem(key(was,date))
    store.removeItem(key(was,date))
    if (receipt && !store.getItem(key(now,date))) store.setItem(key(now,date),receipt)
  }
}
/** After a restart nobody knows the key of the last sign-in any more. The receipt says whose day it is. */
export function findUnconfirmed(store:Storage,user:string,now:string) {
  for (const id of keys(store)) {
    const was=/^hrs\.unconfirmed\.v1:(.+):[\d-]{10}$/.exec(id)?.[1]
    if (was && was!==now && store.getItem(id)?.includes('"user":'+JSON.stringify(user))) moveUnconfirmed(store,was,now)
  }
}
