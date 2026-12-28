-- Local release migration. Apply after 001-006. Adds one table, one trigger and
-- one RPC. No existing row, policy, grant or function is changed.
begin;

-- Dated allocation of one profile to one customer/project. Both days are
-- inclusive; an open end_date means "until further notice".
create table if not exists public.employee_commitments (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  customer text not null check (length(btrim(customer)) > 0),
  project text not null default '',
  percent numeric(5,2) not null check (percent > 0 and percent <= 100),
  start_date date not null check (isfinite(start_date)),
  end_date date check (end_date >= start_date and isfinite(end_date))
);
create index if not exists employee_commitments_profile_idx
  on public.employee_commitments (profile_id, start_date);

-- No btree_gist here, so overlaps are rejected under a per-profile lock taken
-- before the re-read. Guards every writer, including administrators.
create or replace function public.guard_employee_commitment()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  -- The re-read below must see rows committed while waiting for the lock.
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Commitments can only be changed in a read committed transaction';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('commitment:' || new.profile_id,0));
  if exists (
    select 1 from public.employee_commitments c
    where c.profile_id = new.profile_id and c.id <> new.id
      and public.hrs_project_scope(c.customer,c.project) = public.hrs_project_scope(new.customer,new.project)
      and c.start_date <= coalesce(new.end_date,'infinity'::date)
      and new.start_date <= coalesce(c.end_date,'infinity'::date)
  ) then
    raise exception 'This employee already has a commitment for the project in that period';
  end if;
  return new;
end $$;
revoke all on function public.guard_employee_commitment() from public, anon, authenticated;
drop trigger if exists employee_commitments_guard on public.employee_commitments;
create trigger employee_commitments_guard before insert or update on public.employee_commitments
for each row execute function public.guard_employee_commitment();

alter table public.employee_commitments enable row level security;
drop policy if exists "employee commitments read own" on public.employee_commitments;
create policy "employee commitments read own"
on public.employee_commitments
for select
using (profile_id = auth.uid());
drop policy if exists "employee commitments managers read all" on public.employee_commitments;
create policy "employee commitments managers read all"
on public.employee_commitments
for select
using (public.is_manager());
-- Read-only for clients: every write goes through the RPC below.
revoke all on public.employee_commitments from public, anon, authenticated;
grant select on public.employee_commitments to authenticated;

-- change is one of (dates are inclusive ISO days, "today" is the Israel local day):
--   {kind:'add',value:{profileId,customer,project,percent,start,end|null}}
--   {kind:'end',id,end}  {kind:'replace',id,start,percent}  {kind:'cancel',id}
create or replace function public.change_employee_commitment(change jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  kind text := change->>'kind';
  item jsonb := case when kind = 'add' then change->'value' else change end;
  iso constant text := '^\d{4}-\d{2}-\d{2}$';
  row_id uuid;
  target uuid;
  pct numeric;
  first_day date;
  last_day date;
  today date;
  held public.employee_commitments;
begin
  if auth.uid() is null or public.is_manager() is not true then
    raise exception 'Only a manager can change commitments' using errcode = '42501';
  end if;
  if kind is null or kind not in ('add','end','replace','cancel') then
    raise exception 'Invalid commitment change';
  end if;
  begin
    if kind = 'add' then target := (item->>'profileId')::uuid; else row_id := (item->>'id')::uuid; end if;
    if (item->>'start') ~ iso then first_day := (item->>'start')::date; end if;
    if (item->>'end') ~ iso then last_day := (item->>'end')::date; end if;
  exception when data_exception then
    null; -- whatever could not be parsed stays null and is rejected below
  end;
  if (kind = 'add' and (target is null or btrim(item->>'customer') = ''
        or jsonb_typeof(item->'customer') is distinct from 'string'
        or jsonb_typeof(item->'project') is distinct from 'string'
        or (last_day is null and item->>'end' is not null)))
     or (kind <> 'add' and row_id is null)
     or (kind in ('add','replace') and first_day is null)
     or (kind = 'end' and last_day is null) then
    raise exception 'Invalid commitment change';
  end if;
  if kind in ('add','replace') then
    -- JSON numbers only: the texts 'NaN' and 'Infinity' never reach the cast.
    if jsonb_typeof(item->'percent') = 'number' then pct := (item->>'percent')::numeric; end if;
    if pct is null or pct <= 0 or pct > 100 or pct <> round(pct,2) then
      raise exception 'Percent must be above 0 and at most 100, with up to two decimals';
    end if;
  end if;

  if kind <> 'add' then
    select c.profile_id into target from public.employee_commitments c where c.id = row_id;
    if target is null then raise exception 'Commitment not found. Refresh and retry.'; end if;
  end if;
  -- Same key as the trigger: one writer per profile, then decide on fresh rows.
  perform pg_advisory_xact_lock(hashtextextended('commitment:' || target,0));
  today := (clock_timestamp() at time zone 'Asia/Jerusalem')::date;
  if kind <> 'add' then
    select c.* into held from public.employee_commitments c where c.id = row_id for update;
    if not found then raise exception 'Commitment not found. Refresh and retry.'; end if;
  end if;
  if kind in ('add','replace') and not exists (
    select 1 from public.profiles p where p.id = target and p.employee_id > 0
  ) then
    raise exception 'The employee profile has no employee number';
  end if;

  if kind = 'add' then
    if last_day < first_day then raise exception 'The end date is before the start date'; end if;
    if first_day < today and exists (
      select 1 from public.employee_commitments c
      where c.profile_id = target
        and public.hrs_project_scope(c.customer,c.project)
          = public.hrs_project_scope(item->>'customer',item->>'project')
    ) then
      raise exception 'Only the first assignment to a project can start in the past';
    end if;
    insert into public.employee_commitments(profile_id,customer,project,percent,start_date,end_date)
      values (target,btrim(item->>'customer'),btrim(item->>'project'),pct,first_day,last_day);
  elsif kind = 'end' then
    if last_day < today or last_day < held.start_date or last_day > held.end_date then
      raise exception 'A commitment can only be ended from today on, within its current period';
    end if;
    update public.employee_commitments c set end_date = last_day where c.id = held.id;
  elsif kind = 'replace' then
    if first_day < today or first_day < held.start_date or first_day > held.end_date then
      raise exception 'A percentage change must take effect from today on, within the commitment period';
    end if;
    if pct = held.percent then raise exception 'The percentage is unchanged'; end if;
    if first_day = held.start_date then
      -- Nothing has been worked under the old percentage yet: no history to keep.
      update public.employee_commitments c set percent = pct where c.id = held.id;
    else
      update public.employee_commitments c set end_date = first_day - 1 where c.id = held.id;
      insert into public.employee_commitments(profile_id,customer,project,percent,start_date,end_date)
        values (held.profile_id,held.customer,held.project,pct,first_day,held.end_date);
    end if;
  else
    if held.start_date <= today then
      raise exception 'Only a commitment that has not started can be cancelled';
    end if;
    delete from public.employee_commitments c where c.id = held.id;
  end if;
end $$;
revoke all on function public.change_employee_commitment(jsonb) from public, anon;
grant execute on function public.change_employee_commitment(jsonb) to authenticated;

commit;
