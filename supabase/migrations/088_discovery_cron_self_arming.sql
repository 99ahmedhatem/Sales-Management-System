-- 088: كرون الاكتشاف يولّع لوحده وينام لوحده.
--
-- ⚠ discovery-send كل ٥ ثواني وdiscovery-collect كل ١٠ — ١٠٧٨ تشغيلة في الساعة،
-- ≈٢٥ ألف في اليوم، وآخر عملية اكتشاف حقيقية كانت ٣١ أكتوبر. يعني ٥ أسابيع والداتابيز
-- بتصحى كل ٣ ثواني تقريبًا تسأل «فيه شغل؟» وترجع تنام.
--
-- ⚠ وقفهم خالص كان هيبقى أسوأ: مفيش حاجة في الكود بتولّعهم تاني، فأول ما الأدمن يبدأ
-- اكتشاف جديد مكانش هيحصل حاجة — عطل صامت بدل حِمل صامت. فالكرون اتربط بحالة التشغيل.
--
-- ⚠ وبنستخدم cron.alter_job مش update على cron.job: الجدول نفسه مرفوض الكتابة عليه
-- مباشرة (permission denied for table job) حتى من security definer.

create or replace function public.discovery_cron_sync()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare want boolean; j record;
begin
  select exists (select 1 from public.discovery_runs where status = 'running') into want;
  for j in select jobid, active from cron.job where jobname in ('discovery-send', 'discovery-collect') loop
    if j.active is distinct from want then
      perform cron.alter_job(job_id := j.jobid, active := want);
    end if;
  end loop;
end $function$;

create or replace function public.trg_discovery_cron_sync()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  perform public.discovery_cron_sync();
  return null;
end $function$;

drop trigger if exists discovery_runs_cron_sync on public.discovery_runs;
create trigger discovery_runs_cron_sync
  after insert or update of status or delete on public.discovery_runs
  for each statement execute function public.trg_discovery_cron_sync();

select public.discovery_cron_sync();

comment on function public.discovery_cron_sync() is
  'Arms the 5s/10s discovery cron only while a run is running. Before 088 the two jobs ticked ~25k times a day with the last real run five weeks old; disabling them outright would have broken the next run silently, since nothing in the code re-enables them.';
