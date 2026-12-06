-- 076: المدير يشوف في "قائمتي" وصل لأي حد التواصل على العملاء اللي وزّعهم
-- ⚠ الحالة: مُطبَّق بالفعل على Supabase (شُغِّل من المحادثة). الملف ده بيسجّله في الريبو، وإعادة تشغيله آمنة.
--
-- 073 بيحفظ ملخّص التواصل على leads (last_contact_at, replied_at, is_interested …)
-- بس get_my_distributed_leads ماكانش بيرجّعه، فالمدير كان شايف "وزّعت العميل دة"
-- من غير "اتعمل فيه إيه" — وهو دة بالظبط السؤال: المشكلة من الداتا ولا من التيلي سيلز؟
-- الأعمدة الجديدة للعرض فقط؛ الكتابة فيها لسه من خلال log_contact / set_contact_* بس.
create or replace function public.get_my_distributed_leads(p_search text default null, p_limit integer default 100, p_offset integer default 0)
 returns jsonb
 language plpgsql stable security definer set search_path to 'public'
as $function$
declare me uuid := public.acting_uid(); q text := nullif(btrim(p_search),''); total bigint; rows jsonb;
begin
  select count(*) into total from public.leads l
   where l.assigned_by = me and l.assigned_to is not null and l.assigned_to <> me
     and (q is null or l.name ilike '%'||q||'%' or l.phone ilike '%'||q||'%' or l.company ilike '%'||q||'%' or l.client_code ilike '%'||q||'%');
  select coalesce(jsonb_agg(x order by x.assigned_at desc nulls last), '[]'::jsonb) into rows from (
    select l.id, l.client_code, l.name, l.phone, l.company, l.website, l.region, l.status,
           l.assigned_to, u.full_name assignee_name, u.role assignee_role, l.assigned_at,
           -- ملخّص التواصل (073): للعرض فقط، المدير مش بيكتب فيه من هنا
           l.last_contact_at, l.last_channel, l.replied_at, l.is_interested,
           l.contact_attempts_count, l.next_follow_up_at
    from public.leads l join public.users u on u.id = l.assigned_to
    where l.assigned_by = me and l.assigned_to is not null and l.assigned_to <> me
      and (q is null or l.name ilike '%'||q||'%' or l.phone ilike '%'||q||'%' or l.company ilike '%'||q||'%' or l.client_code ilike '%'||q||'%')
    order by l.assigned_at desc nulls last
    limit greatest(p_limit,0) offset greatest(p_offset,0)
  ) x;
  return jsonb_build_object('total', total, 'rows', rows);
end $function$;

-- تحقق:
-- select (public.get_my_distributed_leads(null, 1, 0) -> 'rows' -> 0) ? 'last_contact_at';  → true
