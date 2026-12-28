-- Emergency rollback for 006 only. Not part of the forward deployment.
-- Stop clients of 1.0.23 or later first. Review the target, then explicitly opt in for
-- this session with SET hrs.rollback_006 = 'atomic_report_sync'.
-- Never drop nonempty holds, dependent objects, or a later migration.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '25s';
do $rollback_check$
begin
  if current_setting('hrs.rollback_006',true) is distinct from 'atomic_report_sync' or
     not pg_try_advisory_xact_lock(hashtextextended('hrs:deploy:006',0)) then
    raise exception 'Rollback requires explicit authorization and an idle deployment';
  end if;
  if exists(select from supabase_migrations.schema_migrations where version > '006')
     or (select md5(array_to_string(statements,E'\n')) from supabase_migrations.schema_migrations where version='006' and name='atomic_report_sync') is distinct from '6d681e7690f40aa0c761f3864d76b2ed'
     or (select md5(string_agg(p.proname||':'||p.prosecdef::text||':'||p.prosrc,'|' order by p.proname collate "C")) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in ('protect_employee_mapping','lock_personal_profile','reconcile_personal_reports','hrs_project_scope','hrs_project_reports','get_project_report_usage','reserve_report_capacity','release_report_capacity')) is distinct from '23859fb0bc76be9c36d1c7a75523d977' then
    raise exception 'Unexpected migration history or changed functions; review manually';
  end if;
  lock table public.report_capacity_holds in access exclusive mode;
  if exists(select from public.report_capacity_holds) then
    raise exception 'Holds must be empty before rollback';
  end if;
end $rollback_check$;
drop trigger profiles_protect_employee_mapping on public.profiles;
drop function public.protect_employee_mapping();
drop function public.release_report_capacity(uuid);
drop function public.reserve_report_capacity(uuid,bigint,text,uuid,integer,date);
drop function public.get_project_report_usage(text,date,date);
drop function public.hrs_project_reports(text,date,date,boolean);
drop function public.hrs_project_scope(text,text);
drop function public.reconcile_personal_reports(uuid,bigint,date[],jsonb,jsonb,text[],integer);
drop function public.lock_personal_profile(uuid,bigint);
drop table public.report_capacity_holds;
delete from supabase_migrations.schema_migrations where version='006' and name='atomic_report_sync';
notify pgrst, 'reload schema';
commit;
