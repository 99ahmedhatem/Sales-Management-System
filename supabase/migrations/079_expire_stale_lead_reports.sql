-- 079: تقرير عالق في queued/running ما يقفلش الزرار للأبد
-- ⚠ الحالة: مُطبَّق بالفعل على Supabase (شُغِّل من المحادثة). الملف ده بيسجّله في الريبو، وإعادة تشغيله آمنة.
--
-- المشكلة اللي حصلت فعلاً: الاستدعاء فشل بعد ما السطر اتعمل (الـ preflight كان بيرجّع 500
-- قبل إصلاح الـ CORS)، فالسطر فضل queued. الواجهة بتقرا آخر تقرير، تلاقيه queued، وتقول
-- "بيشتغل" إلى الأبد — والمستخدم مش قادر يبدأ تقرير جديد لأن شاشته مقفولة على حالة وهمية
-- لحاجة مش شغالة أصلاً. فضل واحد عالق 5 ساعات كدا.
--
-- أي تقرير عدّى عليه 5 دقايق وهو لسه queued/running يبقى ميّت:
--   - expire_stale_lead_reports() بتقفله failed بسبب واضح
--   - request_lead_report بتنضّف الأول، فأي ضغطة على الزرار بتزيح العالق
--   - get_lead_report بتعرضه failed (من غير كتابة، الدالة stable) فالشاشة ما تستناش عمر

create or replace function public.expire_stale_lead_reports(p_lead uuid default null)
 returns integer
 language sql security definer set search_path to 'public'
as $$
  with dead as (
    update public.lead_reports
       set status = 'failed',
           error = coalesce(nullif(error, ''), 'وقف من غير ما يخلّص — ابدأ تقرير جديد'),
           finished_at = now()
     where status in ('queued','running')
       and created_at < now() - interval '5 minutes'
       and (p_lead is null or lead_id = p_lead)
    returning 1
  ) select count(*)::int from dead;
$$;

create or replace function public.request_lead_report(p_lead uuid)
 returns jsonb
 language plpgsql security definer set search_path to 'public'
as $function$
declare me uuid := public.acting_uid(); v_id uuid; v_recent record;
begin
  if not public.can_view_lead(p_lead) then raise exception 'مش مسموح لك بالعميل ده'; end if;
  perform public.expire_stale_lead_reports(p_lead);
  select id, status into v_recent from public.lead_reports
   where lead_id = p_lead and status in ('queued','running') and created_at > now() - interval '5 minutes'
   order by created_at desc limit 1;
  if found then return jsonb_build_object('report_id', v_recent.id, 'status', v_recent.status, 'reused', true); end if;
  insert into public.lead_reports(lead_id, requested_by) values (p_lead, me) returning id into v_id;
  return jsonb_build_object('report_id', v_id, 'status', 'queued', 'reused', false);
end $function$;

create or replace function public.get_lead_report(p_lead uuid)
 returns jsonb
 language plpgsql stable security definer set search_path to 'public'
as $function$
declare r public.lead_reports;
begin
  if not public.can_view_lead(p_lead) then raise exception 'مش مسموح لك بالعميل ده'; end if;
  select * into r from public.lead_reports where lead_id = p_lead order by created_at desc limit 1;
  if not found then return null; end if;
  if r.status in ('queued','running') and r.created_at < now() - interval '5 minutes' then
    r.status := 'failed';
    r.error := coalesce(nullif(r.error, ''), 'وقف من غير ما يخلّص — ابدأ تقرير جديد');
  end if;
  return to_jsonb(r);
end $function$;

-- تنضيف اللي عالق وقت التشغيل
select public.expire_stale_lead_reports(null);
