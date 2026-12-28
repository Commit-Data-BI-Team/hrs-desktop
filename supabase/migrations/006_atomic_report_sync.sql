-- Local release migration. Apply after 001-005. No historical row rewrites.
-- Only a database administrator assigns employee numbers.
begin;

create or replace function public.protect_employee_mapping()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op='INSERT' then
    if new.employee_id is null then return new; end if;
  elsif new.employee_id is not distinct from old.employee_id then
    return new;
  end if;
  -- A desktop manager is not a database administrator. Includes requests
  -- through the older SECURITY DEFINER profile/bootstrap functions.
  if auth.uid() is not null or current_setting('role',true) in ('authenticated','anon') then
    raise exception 'Only an administrator can assign an employee number';
  end if;
  return new;
end $$;
revoke all on function public.protect_employee_mapping() from public, anon, authenticated;
drop trigger if exists profiles_protect_employee_mapping on public.profiles;
create trigger profiles_protect_employee_mapping before insert or update of employee_id on public.profiles
for each row execute function public.protect_employee_mapping();

-- Lock the profile under a restricted definer: ordinary readers do not have
-- UPDATE rights on profiles, required for SELECT FOR SHARE. No rows exposed.
create or replace function public.lock_personal_profile(actor uuid, employee bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or actor is distinct from auth.uid() or employee is null or employee <= 0 then
    raise exception 'Invalid report owner';
  end if;
  perform 1 from public.profiles where id = actor and employee_id = employee for share;
  if not found then raise exception 'Employee mapping changed. Refresh before retrying.'; end if;
end $$;
revoke all on function public.lock_personal_profile(uuid,bigint) from public, anon;
grant execute on function public.lock_personal_profile(uuid,bigint) to authenticated;

-- One request, one transaction. No separately committed "running" audit row.
-- The expected inventory is sampled BEFORE HRS fetch, including confirmed empty
-- days. Lock conflicting snapshots and reject changes even on untouched rows.
create or replace function public.reconcile_personal_reports(
  actor uuid, employee bigint, days date[], versions jsonb, writes jsonb,
  remove_ids text[], report_count integer
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  run_id uuid;
  item jsonb;
  r public.work_reports;
  old_id text;
  affected integer;
  failure text;
begin
  perform public.lock_personal_profile(actor, employee);
  if coalesce(cardinality(days),0) not between 1 and 31
     or array_position(days,null) is not null or report_count is null or report_count < 0
     or jsonb_typeof(versions) is distinct from 'array'
     or jsonb_typeof(writes) is distinct from 'array' or remove_ids is null then
    raise exception 'Invalid personal snapshot';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('personal:' || employee,0));
  begin
    perform 1 from public.work_reports
      where employee_id=employee and report_date=any(days) and source in ('hrs','hrs_manual')
      order by id for update;
    if exists (
      select 1 from (
        select id, updated_at, source, synced_by from public.work_reports
        where employee_id=employee and report_date=any(days) and source in ('hrs','hrs_manual')
      ) actual full join jsonb_to_recordset(versions)
        expected(id text, updated_at timestamptz, source text, synced_by uuid) using(id)
      where actual.id is null or expected.id is null
        or (actual.updated_at,actual.source,actual.synced_by)
          is distinct from (expected.updated_at,expected.source,expected.synced_by)
    ) then raise exception 'Reports changed during sync. Refresh and retry.'; end if;

    for item in select value from jsonb_array_elements(writes) loop
      r := jsonb_populate_record(null::public.work_reports, item->'row');
      old_id := item->>'previousId';
      if r.employee_id is distinct from employee or r.source is distinct from 'hrs'
         or r.report_date is null or not (r.report_date=any(days)) or r.id is null
         or not starts_with(r.id,'hrs|' || employee || '|' || to_char(r.report_date,'YYYY-MM-DD') || '|') then
        raise exception 'Invalid report scope';
      end if;
      if old_id is null then
        insert into public.work_reports(id,employee_id,employee_name,customer,project,task_id,task_name,
          report_date,seconds,comment,reporting_from,from_time,to_time,shared_fictive_task_id,source,synced_by)
        values (r.id,employee,r.employee_name,r.customer,r.project,r.task_id,r.task_name,
          r.report_date,r.seconds,r.comment,r.reporting_from,r.from_time,r.to_time,r.shared_fictive_task_id,'hrs',actor);
      else
        update public.work_reports w set id=r.id, employee_name=r.employee_name, customer=r.customer,
          project=r.project, task_id=r.task_id, task_name=r.task_name, seconds=r.seconds, comment=r.comment,
          reporting_from=r.reporting_from, from_time=r.from_time, to_time=r.to_time,
          shared_fictive_task_id=r.shared_fictive_task_id, source='hrs', synced_by=actor, synced_at=now()
        where w.id=old_id and w.employee_id=employee and w.report_date=r.report_date
          and ((w.source='hrs' and w.synced_by=actor and old_id=r.id)
            or (w.source='hrs_manual' and w.synced_by is null and w.task_id=r.task_id
              and w.seconds=r.seconds and w.seconds>0 and btrim(w.comment)<>'' and btrim(w.comment)=btrim(r.comment)
              and lower(btrim(w.customer))=lower(btrim(r.customer))
              and lower(btrim(coalesce(w.project,'')))=lower(btrim(coalesce(r.project,'')))
              and (w.shared_fictive_task_id is null or w.shared_fictive_task_id=r.shared_fictive_task_id)));
        if not found then raise exception 'Report ownership changed'; end if;
      end if;
    end loop;

    delete from public.work_reports where id=any(remove_ids) and employee_id=employee
      and report_date=any(days) and source='hrs' and synced_by=actor;
    get diagnostics affected = row_count;
    if affected <> cardinality(remove_ids) then raise exception 'Stale reports changed'; end if;
    if (select count(*) from public.work_reports where employee_id=employee and report_date=any(days)
        and source in ('hrs','hrs_manual')) <> report_count then
      raise exception 'The reconciled report count does not match the HRS snapshot';
    end if;
  exception when others then
    -- This exception block is a subtransaction: every write is now rolled back.
    failure := case when sqlstate='P0001' then sqlerrm else 'Report reconciliation failed (' || sqlstate || ')' end;
  end;
  insert into public.sync_runs(source,from_date,to_date,rows_count,synced_by,status,error,finished_at)
    values ('hrs',(select min(d) from unnest(days) d),(select max(d) from unnest(days) d),
      case when failure is null then report_count else 0 end,actor,
      case when failure is null then 'success' else 'error' end,failure,clock_timestamp())
    returning id into strict run_id;
  return jsonb_build_object('syncRunId',run_id,'error',failure);
end $$;
revoke all on function public.reconcile_personal_reports(uuid,bigint,date[],jsonb,jsonb,text[],integer) from public, anon;
grant execute on function public.reconcile_personal_reports(uuid,bigint,date[],jsonb,jsonb,text[],integer) to authenticated;

-- Same normalized customer/project key as getSharedProjectScopeKey.
create or replace function public.hrs_project_scope(c text, p text)
returns text language sql immutable set search_path = '' as $$
  select '[' || to_json(lower(btrim(regexp_replace(normalize(c,NFKC),'[[:space:]]+',' ','g'))))::text ||
    ',' || to_json(lower(btrim(regexp_replace(normalize(coalesce(nullif(btrim(p),''),c),NFKC),'[[:space:]]+',' ','g'))))::text || ']'
$$;
revoke all on function public.hrs_project_scope(text,text) from public, anon;
grant execute on function public.hrs_project_scope(text,text) to authenticated;

-- One work_reports row per PK regardless of whether it matches both paths.
-- Private: only the wrappers below can call this. Project usage mirrors direct
-- report RLS plus the existing authenticated shared-task aggregate visibility.
create or replace function public.hrs_project_reports(scope text, first_day date, last_day date, for_cap boolean)
returns table(employee_id bigint, employee_name text, seconds integer)
language sql stable security invoker set search_path = '' as $$
  select r.employee_id,r.employee_name,r.seconds from public.work_reports r
  left join public.shared_fictive_tasks t on t.id=r.shared_fictive_task_id
  where r.report_date between first_day and last_day and (
    (public.hrs_project_scope(r.customer,r.project)=scope
      and (for_cap or public.is_manager() or public.can_read_work_report(r.employee_id,r.customer,r.project)))
    or (public.hrs_project_scope(t.customer,t.project)=scope
      -- The definer wrapper must not add a route through a hidden archived
      -- task. Only the private cap check is allowed to count unseen rows.
      and (for_cap or t.archived_at is null or public.is_manager() or t.created_by=auth.uid())
      and r.report_date >= (t.created_at at time zone 'Asia/Jerusalem')::date)
  )
$$;
revoke all on function public.hrs_project_reports(text,date,date,boolean) from public, anon, authenticated;

create or replace function public.get_project_report_usage(scope text, start_day date, end_day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  first_day date;
  result jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in before checking usage'; end if;
  select greatest(start_day,(b.created_at at time zone 'Asia/Jerusalem')::date) into first_day
    from public.shared_project_hour_budgets b where b.scope_key=scope;
  first_day := coalesce(first_day,start_day);
  select jsonb_build_object('startDate',first_day,'usedSeconds',coalesce(sum(u.total),0),
    'employees',coalesce(jsonb_agg(jsonb_build_object('employeeId',u.employee_id,
      'employeeName',u.name,'seconds',u.total)),'[]'::jsonb))
  into result from (
    select employee_id,max(employee_name) as name,sum(seconds) as total
    from public.hrs_project_reports(scope,first_day,end_day,false) group by employee_id
  ) u;
  return result;
end $$;
revoke all on function public.get_project_report_usage(text,date,date) from public, anon;
grant execute on function public.get_project_report_usage(text,date,date) to authenticated;

create table if not exists public.report_capacity_holds (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users on delete cascade,
  scope_key text not null,
  shared_task_id uuid references public.shared_fictive_tasks on delete set null,
  report_date date not null,
  seconds integer not null check (seconds between 1 and 86400),
  expires_at timestamptz not null
);
create index if not exists report_capacity_expiry on public.report_capacity_holds(expires_at);
alter table public.report_capacity_holds enable row level security;
revoke all on public.report_capacity_holds from anon, public, authenticated;

-- Short leases coordinate cooperating desktop clients, not direct writes to
-- external HRS. Keep the hold on uncertain outcomes; release only once a
-- rejection or the corresponding synced report has been confirmed.
create or replace function public.reserve_report_capacity(
  actor uuid, employee bigint, scope text, task uuid, duration integer, report_day date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  budget public.shared_project_hour_budgets;
  mission public.shared_fictive_tasks;
  used bigint;
  held bigint;
  first_day date;
  hold_id uuid;
begin
  perform public.lock_personal_profile(actor, employee);
  if scope is null or length(scope)>2048 or duration is null or duration not between 1 and 86400
    or report_day is null then raise exception 'Invalid reservation'; end if;
  perform pg_advisory_xact_lock(hashtextextended('capacity:' || scope,0));
  delete from public.report_capacity_holds where expires_at <= clock_timestamp();
  select * into budget from public.shared_project_hour_budgets where scope_key=scope for share;
  if task is not null then
    select * into mission from public.shared_fictive_tasks where id=task for share;
    if not found or mission.archived_at is not null or mission.status='archived'
      or public.hrs_project_scope(mission.customer,mission.project) is distinct from scope
      or report_day < (mission.created_at at time zone 'Asia/Jerusalem')::date then
      raise exception 'Shared task changed. Refresh before logging.';
    end if;
    if mission.capped_seconds>0 then
      first_day := (mission.created_at at time zone 'Asia/Jerusalem')::date;
      select coalesce(sum(seconds),0) into used from public.work_reports
        where shared_fictive_task_id=task and report_date>=first_day;
      select coalesce(sum(seconds),0) into held from public.report_capacity_holds
        where shared_task_id=task and report_date>=first_day;
      if used+held+duration>mission.capped_seconds then raise exception 'Shared task cap reached or reserved'; end if;
    end if;
  end if;
  if budget.capped_seconds>0 then
    first_day := (budget.created_at at time zone 'Asia/Jerusalem')::date;
    if report_day >= first_day then
      select coalesce(sum(seconds),0) into used
        from public.hrs_project_reports(scope,first_day,'infinity'::date,true);
      select coalesce(sum(seconds),0) into held from public.report_capacity_holds
        where scope_key=scope and report_date>=first_day;
      if used+held+duration>budget.capped_seconds then raise exception 'Project cap reached or reserved'; end if;
    end if;
  end if;
  if coalesce(budget.capped_seconds,0)<=0 and coalesce(mission.capped_seconds,0)<=0 then
    raise exception 'Shared cap changed. Refresh before logging.';
  end if;
  insert into public.report_capacity_holds(actor_id,scope_key,shared_task_id,report_date,seconds,expires_at)
    values (actor,scope,task,report_day,duration,clock_timestamp()+interval '15 minutes')
    returning id into hold_id;
  return hold_id;
end $$;
revoke all on function public.reserve_report_capacity(uuid,bigint,text,uuid,integer,date) from public, anon;
grant execute on function public.reserve_report_capacity(uuid,bigint,text,uuid,integer,date) to authenticated;

create or replace function public.release_report_capacity(hold_id uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.report_capacity_holds where id=hold_id and actor_id=auth.uid()
$$;
revoke all on function public.release_report_capacity(uuid) from public, anon;
grant execute on function public.release_report_capacity(uuid) to authenticated;

commit;
