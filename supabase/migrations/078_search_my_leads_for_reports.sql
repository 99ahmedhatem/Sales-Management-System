-- 078: بحث عن عميل من صفحة التقارير، بنطاق كل دور
-- ⚠ الحالة: مُطبَّق بالفعل على Supabase (شُغِّل من المحادثة). الملف ده بيسجّله في الريبو، وإعادة تشغيله آمنة.
--
-- صفحة التقارير الجديدة (ClientReports) لازم تدوّر على عميل من غير ما المستخدم يفتح
-- قائمة العملاء. السيلز ما بيقراش من leads أصلاً (RLS)، فالبحث لازم يبقى SECURITY DEFINER
-- بنفس منطق can_view_lead بالظبط — بس مكتوب كـ WHERE مرة واحدة بدل استدعاء الدالة لكل سطر
-- (23 ألف عميل × استدعاء دالة = بطء مش مقبول).
create or replace function public.search_my_leads(p_q text default null, p_limit integer default 30)
 returns jsonb
 language plpgsql stable security definer set search_path to 'public'
as $$
declare me uuid := public.acting_uid(); r text := public.my_role(); q text := nullif(btrim(coalesce(p_q,'')),'');
begin
  if me is null or r is null then return '[]'::jsonb; end if;
  return (
    select coalesce(jsonb_agg(x order by x.updated_at desc nulls last), '[]'::jsonb) from (
      select l.id, l.client_code, l.name, l.phone, l.company, l.website, l.region,
             l.status, l.updated_at,
             u.full_name as owner_name,
             rep.status as report_status, rep.finished_at as report_at
        from public.leads l
        left join public.users u on u.id = l.assigned_to
        left join lateral (
          select lr.status, lr.finished_at
            from public.lead_reports lr
           where lr.lead_id = l.id
           order by lr.created_at desc
           limit 1
        ) rep on true
       where (
              r = 'admin'
           or l.assigned_to = me
           or (r = 'manager' and (
                 l.assigned_to in (select id from public.users where manager_id = me)
              or exists (select 1 from public.meetings m where m.lead_id = l.id
                          and m.assigned_sales_id in (select id from public.users where manager_id = me))))
           or (r in ('sales','sales_telesales') and (
                 exists (select 1 from public.meetings m where m.lead_id = l.id and m.assigned_sales_id = me)
              or exists (select 1 from public.deals d where d.lead_id = l.id and d.sales_user_id = me)))
         )
         and (
              q is null
           or l.name ilike '%'||q||'%'
           or l.phone ilike '%'||q||'%'
           or l.company ilike '%'||q||'%'
           or l.client_code ilike '%'||q||'%'
           or l.website ilike '%'||q||'%'
         )
       order by l.updated_at desc nulls last
       limit greatest(least(p_limit, 50), 1)
    ) x
  );
end $$;

revoke all on function public.search_my_leads(text, integer) from public, anon;
grant execute on function public.search_my_leads(text, integer) to authenticated;

-- تحقق (بدور تيلي سيلز): select jsonb_array_length(public.search_my_leads(null, 5));  → عملاءه هو بس
