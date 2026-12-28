// Usage: PGLITE_MODULE=<optional path to PGlite dist/index.js> node tests/atomic-report-sync.mjs
// Fresh, in-memory PostgreSQL only. No application config, remote DB or access keys.
import assert from 'node:assert/strict'
import { readFileSync as read, readdirSync as list } from 'node:fs'
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite')
const db = new PGlite()
const run = sql => db.exec(sql)
const rows = async sql => (await db.query(sql)).rows
await run(`create role anon; create role authenticated;
create schema auth; create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql as $$ select current_setting('request.jwt.claim.sub',true)::uuid $$;
grant usage on schema auth to authenticated;`)
for (const file of list('supabase/migrations').filter(f => /^00[1-5]_/.test(f)).sort()) {
  await run(read('supabase/migrations/'+file,'utf8').replace('create extension if not exists pgcrypto;', ''))
}

const a = '11111111-1111-4111-8111-111111111111'
const b = '22222222-2222-4222-8222-222222222222'
const task = '33333333-3333-4333-8333-333333333333'
const scope = '["acme","dev"]'
const date = '2026-01-31'
const who = id => run(`set role authenticated; set request.jwt.claim.sub='${id}'`)
await run(`insert into auth.users values ('${a}','a@example.test'),('${b}','b@example.test');
  update public.profiles set employee_id=case when id='${a}' then 1 else 2 end;
  insert into public.shared_fictive_tasks(id,customer,project,original_hrs_task_id,jira_issue_key,name,created_by,created_at,capped_seconds)
    values ('${task}','Acme','Dev',81,'A-1','Name','${a}','2026-01-01',10800);
  insert into public.shared_project_hour_budgets(scope_key,customer,project,capped_seconds,created_by,updated_by,created_at)
    values ('${scope}','Acme','Dev',14400,'${a}','${a}','2026-01-01')`)
const migration = read('supabase/migrations/006_atomic_report_sync.sql','utf8')
await run(`insert into public.work_reports(id,employee_id,employee_name,task_name,customer,seconds,report_date,synced_by)
  values ('historical',1,'Name','Old','Acme',160,'2020-01-01','${a}')`)
const old = await rows('select * from public.work_reports')
await run(migration)
await run(migration)
assert.deepEqual(await rows('select * from public.work_reports'),old)
await who(a)
await assert.rejects(rows('select * from public.report_capacity_holds'))
await assert.rejects(rows("select * from public.hrs_project_reports('scope',current_date,current_date,true)"))
await assert.rejects(rows("select public.update_own_profile(null,2)"),/administrator/)
const report = i => ({id:'hrs|1|'+date+'|'+i,employee_id:1,employee_name:'Same',source:'hrs',task_id:81,task_name:'Name',
  customer:i===2?'Other':'Acme',project:'Dev',report_date:date,seconds:3600,shared_fictive_task_id:i===1?null:task})
const versions = async () => (await rows("select coalesce(jsonb_agg(jsonb_build_object('id',id,'synced_by',synced_by,'source',source,'updated_at',updated_at)),'[]') as v from public.work_reports where id <> 'historical'")).at(0).v
const reconcile = async (v,changes,removed=[]) => (await db.query(
  "select public.reconcile_personal_reports($1,1,$2,$3,$4,$5,$6) result",
  [a,[date],JSON.stringify(v),JSON.stringify(changes),removed,v.length + changes.filter(c => !c.previousId).length - removed.length]
)).rows[0].result
const add = i => ({row:report(i)})
const usage = async () => (await rows(`select public.get_project_report_usage('${scope}','2026-01-01','2026-02-28') u`))[0].u.usedSeconds
assert.equal((await reconcile([], [add(1)])).error,null)
assert.equal(await usage(),3600)
assert.match((await reconcile([], [add(2)])).error,/changed/)
assert.equal((await reconcile(await versions(), [add(2)])).error,null)
assert.equal(await usage(),7200)
assert.equal((await reconcile(await versions(), [add(3)])).error,null)
assert.equal(await usage(),10800) // direct, task only, overlap each once
const v = await versions()
for (const changes of [[add(4),add(1)],[{row:{...report(1),seconds:1},previousId:report(1).id},add(1)]]) {
  assert.ok((await reconcile(v,changes)).error)
  assert.deepEqual(await versions(),v)
}
assert.ok((await reconcile(v,[add(4)],[report(1).id,'missing'])).error)
assert.equal(await usage(),10800)
assert.deepEqual(await versions(),v)
const reserve = async (id,emp,t) => (await rows(`select public.reserve_report_capacity('${id}',${emp},'${scope}',${t?"'"+t+"'":'null'},3600,'${date}') hold`))[0].hold
const hold = await reserve(a,1,task)
await who(b)
await assert.rejects(reconcile(v,[]),/owner/)
await rows(`select public.release_report_capacity('${hold}')`)
await assert.rejects(reserve(b,2,task),/task cap/)
await assert.rejects(reserve(b,2,null),/Project cap/)
// A peer without a direct project relationship cannot learn an archived
// task's totals through the privileged project summary. Caps still count it.
await run("reset role; update public.shared_fictive_tasks set archived_at=now()")
await who(b)
assert.equal(await usage(),0)
await assert.rejects(reserve(b,2,null),/Project cap/)
await who(a)
assert.equal(await usage(),10800)
await run("reset role; update public.shared_fictive_tasks set archived_at=null")
await who(a)
await rows(`select public.release_report_capacity('${hold}')`)
assert.ok(await reserve(a,1,task))
assert.equal((await rows("select * from public.sync_runs where status='running'")).length,0)
await run("reset role; revoke insert on public.sync_runs from authenticated")
await who(a)
await assert.rejects(reconcile(v,[add(4)]),/permission denied/)
assert.deepEqual(await versions(),v) // audit failure rolls the snapshot back, nothing to replay
await run("reset role; grant insert on public.sync_runs to authenticated; update public.report_capacity_holds set expires_at=now()")
await who(a)
assert.ok(await reserve(a,1,task))
assert.equal((await reconcile(v,[],v.map(r=>r.id))).error,null)
assert.equal(await usage(),0)
assert.deepEqual(await rows('select * from public.work_reports'),old)
// A shared task without a project uses the customer as its project scope.
await run("reset role; update public.shared_fictive_tasks set project=null where id='"+task+"'")
await who(a)
await assert.rejects(reserve(a,1,task),/Shared task changed/)
assert.ok((await rows(`select public.reserve_report_capacity('${a}',1,
  public.hrs_project_scope('Acme',null),'${task}',120,'${date}') hold`))[0].hold)
await db.close()
console.log('Atomic report sync, version conflicts, rollback, usage union and reservations passed.')
