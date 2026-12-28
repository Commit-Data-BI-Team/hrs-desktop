// Usage: PGLITE_MODULE=<optional path to PGlite dist/index.js> node tests/commitments.mjs
// Fresh, in-memory PostgreSQL only. No application config, remote DB or access keys.
import assert from 'node:assert/strict'
import { readFileSync as read, readdirSync as list } from 'node:fs'
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite')
const db = new PGlite()
const run = sql => db.exec(sql)
const rows = async sql => (await db.query(sql)).rows
// Supabase grants new public objects to its API roles by default. Reproduce
// that here, otherwise the revokes in the migration would prove nothing.
await run(`create role anon; create role authenticated;
create schema auth; create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
create function auth.uid() returns uuid language sql as $$ select current_setting('request.jwt.claim.sub',true)::uuid $$;
grant usage on schema auth to authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;`)
const files = list('supabase/migrations').filter(f => /^00[1-7]_/.test(f)).sort()
assert.equal(files.length, 7)
for (const file of files) {
  await run(read('supabase/migrations/'+file,'utf8').replace('create extension if not exists pgcrypto;', ''))
}
await run(read('supabase/migrations/'+files.at(-1),'utf8')) // re-runnable

const [m, a, b, c] = [1, 2, 3, 4].map(n => String(n).repeat(8) + '-1111-4111-8111-111111111111')
await run(`insert into auth.users values ${[m, a, b, c].map((id, i) => `('${id}','u${i}@example.test')`).join(',')};
  update public.profiles set role=case when id='${m}' then 'manager' else 'employee' end,
    employee_id=case id when '${m}' then 1 when '${a}' then 2 when '${b}' then 3 end`) // c has no HRS mapping
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date())
assert.equal((await rows("select (now() at time zone 'Asia/Jerusalem')::date::text d"))[0].d, today)
const day = n => new Date(Date.parse(today) + n * 864e5).toISOString().slice(0, 10)
const who = id => run(`set role authenticated; set request.jwt.claim.sub='${id}'`)
const change = value => db.query('select public.change_employee_commitment($1::text::jsonb)', [JSON.stringify(value)])
const add = (profileId, customer, project, percent, start, end = null) =>
  change({ kind: 'add', value: { profileId, customer, project, percent, start, end } })
const edit = (kind, id, rest) => change({ kind, id, ...rest })
const all = () => rows(`select id,profile_id,customer,project,percent::float8 as percent,
  start_date::text as "start",end_date::text as "end" from public.employee_commitments order by start_date,customer,profile_id`)
const shape = found => found.map(r => [r.profile_id, r.customer, r.project, r.percent, r.start, r.end])

// Grants: clients read, nobody writes directly, anonymous callers get nothing.
const can = async (check, role, target, privilege) =>
  (await rows(`select ${check}('${role}','public.${target}','${privilege}') ok`))[0].ok
for (const role of ['anon', 'authenticated']) {
  for (const privilege of ['insert', 'update', 'delete', 'truncate']) {
    assert.equal(await can('has_table_privilege', role, 'employee_commitments', privilege), false)
  }
  assert.equal(await can('has_table_privilege', role, 'employee_commitments', 'select'), role === 'authenticated')
  assert.equal(await can('has_function_privilege', role, 'change_employee_commitment(jsonb)', 'execute'), role === 'authenticated')
}
await run('set role anon')
await assert.rejects(rows('select * from public.employee_commitments'), /permission denied/)
await assert.rejects(add(a, 'Acme', 'Dev', 50, today), /permission denied/)
await run('set role authenticated') // no JWT subject at all
await assert.rejects(add(a, 'Acme', 'Dev', 50, today), /Only a manager/)
await who(a)
await assert.rejects(add(a, 'Acme', 'Dev', 50, today), /Only a manager/)

await who(m)
await add(a, 'Acme', 'Dev', 50, day(-30)) // a first assignment may be backdated
await add(a, 'Other', 'Dev', 80, day(-10), day(20)) // above 100% in total: a warning in the UI, not a rule
await add(b, 'Acme', 'Dev', 100, today) // same project, another employee
await add(a, 'Solo', '', 12.25, day(5)) // an empty project is scoped by its customer
const base = await all()
const [acme, other, acmeB, solo] = base
assert.deepEqual(shape(base), [[a, 'Acme', 'Dev', 50, day(-30), null], [a, 'Other', 'Dev', 80, day(-10), day(20)],
  [b, 'Acme', 'Dev', 100, today, null], [a, 'Solo', '', 12.25, day(5), null]])

const rejected = [
  [() => add(a, ' \uFF21cme ', 'dEV ', 10, day(40)), /already has/], // NFKC, case and spacing
  [() => add(a, 'SOLO', 'solo', 5, day(9)), /already has/],
  [() => add(a, 'Other', 'Dev', 10, day(20), day(30)), /already has/], // the end day is inclusive
  [() => add(a, 'Acme', 'Dev', 10, day(-60), day(-31)), /first assignment/],
  [() => add(b, 'New', 'X', 10, today, day(-1)), /before the start/],
  [() => add(b, 'New', 'X', 10, 'tomorrow'), /Invalid commitment/],
  [() => add(b, 'New', 'X', 10, '2026-02-30'), /Invalid commitment/],
  [() => add(b, 'New', 'X', 10, today, 'never'), /Invalid commitment/],
  [() => add(b, '  ', 'X', 10, today), /Invalid commitment/],
  [() => add('nobody', 'New', 'X', 10, today), /Invalid commitment/],
  [() => add(c, 'New', 'X', 10, today), /employee number/],
  [() => add(c.replace(/^4/, '9'), 'New', 'X', 10, today), /employee number/], // unknown profile
  [() => change(null), /Invalid commitment/],
  [() => edit('drop', acme.id), /Invalid commitment/],
  [() => edit('cancel', c), /not found/],
  [() => edit('end', acme.id, { end: day(-1) }), /from today on/],
  [() => edit('end', other.id, { end: day(21) }), /from today on/], // ending never extends
  [() => edit('end', solo.id, { end: day(4) }), /from today on/], // before its own start
  [() => edit('replace', acme.id, { start: day(-1), percent: 60 }), /from today on/],
  [() => edit('replace', other.id, { start: day(21), percent: 60 }), /from today on/],
  [() => edit('replace', acme.id, { start: today, percent: 50 }), /unchanged/],
  [() => edit('replace', acme.id, { start: today, percent: 101 }), /Percent/],
  [() => edit('cancel', acme.id), /not started/],
  [() => edit('cancel', acmeB.id), /not started/], // starting today has started
  ...[0, -1, 100.01, 33.333, '50', 'NaN', NaN, null].map(p => [() => add(b, 'New', 'X', p, today), /Percent/])
]
for (const [attempt, message] of rejected) {
  await assert.rejects(attempt(), message)
  assert.deepEqual(await all(), base)
}

// The split is one statement: a failing second half undoes the first half.
await run(`reset role; create function public.t_fail() returns trigger language plpgsql as $$ begin raise exception 'injected'; end $$;
  create trigger t_fail before insert on public.employee_commitments for each row execute function public.t_fail()`)
await who(m)
await assert.rejects(edit('replace', acme.id, { start: day(3), percent: 75 }), /injected/)
assert.deepEqual(await all(), base)
await run('reset role; drop trigger t_fail on public.employee_commitments; drop function public.t_fail()')
await who(m)

await edit('replace', acme.id, { start: day(3), percent: 75 }) // history kept: split at the effective day
const split = await all()
const next = split.find(r => r.profile_id === a && r.start === day(3))
assert.equal(split.length, base.length + 1)
assert.deepEqual(shape([split.find(r => r.id === acme.id), next]),
  [[a, 'Acme', 'Dev', 50, day(-30), day(2)], [a, 'Acme', 'Dev', 75, day(3), null]])
await edit('cancel', next.id) // not started yet
await edit('end', acme.id, { end: today })
await assert.rejects(add(a, 'acme', 'DEV', 30, today), /already has/) // today is still taken
await add(a, 'acme', 'DEV', 30, day(1)) // adjacent period
await edit('replace', solo.id, { start: day(5), percent: 20 }) // not started: replaced from its beginning
await edit('end', other.id, { end: today })
await assert.rejects(edit('end', other.id, { end: day(1) }), /from today on/)
const final = await all()
assert.equal(final.length, 5)
assert.equal(final.find(r => r.id === solo.id).percent, 20)

// RLS: an employee reads only their own rows and writes nothing.
const mine = async id => { await who(id); return shape(await all()) }
assert.deepEqual(await mine(a), [[a, 'Acme', 'Dev', 50, day(-30), today], [a, 'Other', 'Dev', 80, day(-10), today],
  [a, 'acme', 'DEV', 30, day(1), null], [a, 'Solo', '', 20, day(5), null]])
assert.deepEqual(await mine(b), [[b, 'Acme', 'Dev', 100, today, null]])
assert.deepEqual(await mine(c), [])
for (const sql of [`insert into public.employee_commitments(profile_id,customer,percent,start_date) values ('${b}','X',10,current_date)`,
  'update public.employee_commitments set percent=1', 'delete from public.employee_commitments']) {
  await assert.rejects(run(sql), /permission denied/)
}
await run(`reset role; update public.profiles set role='employee' where id='${m}'`)
assert.deepEqual(await mine(m), []) // a demoted manager loses both the read and the write path
await assert.rejects(add(b, 'New', 'X', 10, today), /Only a manager/)

// Administrators bypass the RPC, not the table rules.
await run('reset role')
const direct = values => run(`insert into public.employee_commitments(profile_id,customer,project,percent,start_date) values ('${b}',${values})`)
await assert.rejects(direct("'Z','','NaN',current_date"), /check constraint/)
await assert.rejects(direct("'ACME','dev',5,current_date + 50"), /already has/)
await db.close()
console.log('Commitment grants, RLS, validation, overlap rules, atomic split, ending and cancellation passed.')
