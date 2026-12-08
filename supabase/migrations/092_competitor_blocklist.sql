-- 092: منع المنافسين عند الباب.
--
-- ⚠ الأرشفة لوحدها بتشيلهم **بعد** ما يدخلوا. يعني لو نفس الإكسيل اترفع تاني، الوكالة
-- بتدخل وتظهر في القايمة لحد ما الكرون يلحقها — ودقيقة واحدة كفاية إن سيلز ياخدها
-- ويتصل بمنافس. فالمنع لازم يكون عند الإدخال نفسه مش بعده.
create table if not exists public.competitor_blocklist (
  host     text primary key,
  added_at timestamptz not null default now(),
  reason   text
);
alter table public.competitor_blocklist enable row level security;

drop policy if exists admin_reads_blocklist on public.competitor_blocklist;
create policy admin_reads_blocklist on public.competitor_blocklist
  for select to authenticated using (public.my_role() = 'admin');

insert into public.competitor_blocklist (host, reason)
select distinct public.competitor_host(website), 'اتأرشف كمنافس'
from public.leads_archive_competitor
where public.competitor_host(website) is not null
on conflict (host) do nothing;

-- ⚠ تريجر على مستوى الصف وبيرجّع null: ده بيخلّي الصف يتسكّت بدل ما الاستيراد كله
-- يقع. استيراد ٥٠٠٠ صف فيهم وكالة واحدة لازم يعدّي ويسيبها، مش يفشل كله.
create or replace function public.trg_competitor_block()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if exists (select 1 from public.competitor_blocklist b
             where b.host = public.competitor_host(new.website)) then
    return null;
  end if;
  return new;
end $function$;

drop trigger if exists leads_competitor_block on public.leads;
create trigger leads_competitor_block
  before insert on public.leads
  for each row execute function public.trg_competitor_block();

create or replace function public.competitor_block_sync()
returns void
language sql
security definer
set search_path to 'public'
as $function$
  insert into public.competitor_blocklist (host, reason)
  select distinct public.competitor_host(website), 'اتأرشف كمنافس'
  from public.leads_archive_competitor
  where public.competitor_host(website) is not null
  on conflict (host) do nothing;
$function$;

-- ⚠ الرجوع لازم يشيل من قايمة المنع الأول، وإلا التريجر بيرفض الإدخال **وهو ساكت**
-- والأدمن يفتكر إنه رجّع العميل وهو مارجعش.
create or replace function public.restore_competitor(p_lead uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_host text;
begin
  if public.my_role() <> 'admin' then raise exception 'Only admin can restore'; end if;

  select public.competitor_host(website) into v_host
  from public.leads_archive_competitor where id = p_lead;

  delete from public.competitor_blocklist where host = v_host;

  insert into public.leads
  select (jsonb_populate_record(null::public.leads,
            to_jsonb(a) - 'archived_at' - 'evidence' - 'evidence_hits')).*
  from public.leads_archive_competitor a
  where a.id = p_lead
  on conflict (id) do nothing;

  delete from public.leads_archive_competitor where id = p_lead;
  update public.competitor_queue set state = 'restored' where lead_id = p_lead;
end $function$;

revoke all on function public.restore_competitor(uuid) from public;
revoke all on function public.competitor_block_sync() from public;
grant execute on function public.restore_competitor(uuid) to authenticated, service_role;
grant execute on function public.competitor_block_sync() to service_role;

select cron.unschedule('competitor-block-sync') where exists (select 1 from cron.job where jobname = 'competitor-block-sync');
select cron.schedule('competitor-block-sync', '*/5 * * * *', $cron$ select public.competitor_block_sync(); $cron$);
