-- 072: سحب عملاء من الموظف المتوزّعين عليه (أدمن فقط)
-- ⚠ الحالة: مُطبَّق بالفعل على Supabase (شُغِّل من المحادثة). الملف ده بيسجّله في الريبو،
--    ومطابق حرفياً للنسخة الشغالة. آمن إنه يتشغّل تاني (create or replace).
--
-- الأدمن بيحدد عملاء في صفحة العملاء ويضغط «سحب»: العميل يرجع للقائمة العادية
-- كأنه ما اتوزّعش قبل كده خالص — يتمسح منه التوزيع والحالة ترجع New،
-- و`was_distributed` تترجع false فمفيش بادج «كانت متوزعة».
--
-- ملاحظة على قاعدة AGENTS.md: الملف `062_delete_user_releases_leads` بيقول إن
-- `was_distributed` تاريخية وما تترجعش. القاعدة دي خاصة بإرجاع عملاء مستخدم اتمسح
-- (مش قرار من حد). السحب هنا إجراء صريح من الأدمن معناه بالظبط «رجّعه كأنه جديد»،
-- فبيصفّرها عن قصد. أي توزيع عادي لسه ما بيمسّهاش.
--
-- اللي بيفضل زي ما هو: `contacted_at` / `contacted_by` وصفوف `lead_contacts` —
-- التواصل ده شغل فعلي الموظف عمله، ومش من حق السحب يمسحه.
--
-- بيعتمد على: my_role() · acting_uid() · leads · deals · activity_logs · notifications

create or replace function public.withdraw_leads(p_lead_ids uuid[])
 returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := public.acting_uid(); v_actor public.users;
        n_withdrawn int := 0; n_blocked int := 0; owners jsonb;
begin
  if public.my_role() is distinct from 'admin' then
    raise exception 'السحب للأدمن فقط';
  end if;
  if p_lead_ids is null or coalesce(array_length(p_lead_ids,1),0) = 0 then
    return jsonb_build_object('withdrawn', 0, 'blocked', 0, 'owners', '[]'::jsonb);
  end if;
  select * into v_actor from public.users where id = me;

  -- العميل اللي عليه صفقة شغالة متتسحبش (العمولة والعقد مرتبطين بصاحبه)
  select count(*) into n_blocked
    from public.leads l
   where l.id = any(p_lead_ids) and l.assigned_to is not null
     and exists (select 1 from public.deals d where d.lead_id = l.id and d.status not in ('draft','cancelled'));

  create temp table _wd on commit drop as
  select l.id, l.assigned_to as old_owner
    from public.leads l
   where l.id = any(p_lead_ids)
     and l.assigned_to is not null
     and not exists (select 1 from public.deals d where d.lead_id = l.id and d.status not in ('draft','cancelled'));

  -- يرجع للقائمة كأنه ما اتوزّعش قبل كده. علامة «تم التواصل» بتفضل زي ما هي.
  update public.leads l
     set assigned_to = null, assigned_by = null, assigned_at = null,
         worked_at = null, worked_by = null,
         status = 'New',
         was_distributed = false, released_at = null,
         updated_at = now()
    from _wd w where l.id = w.id;
  get diagnostics n_withdrawn = row_count;

  insert into public.activity_logs (lead_id, actor_id, actor_name, actor_role, activity_type, outcome, notes)
  select w.id, me, coalesce(v_actor.full_name,'-'), v_actor.role, 'assignment', 'Withdrawn',
         'سحب الأدمن العميل من ' || coalesce((select full_name from public.users u where u.id = w.old_owner), '-')
    from _wd w;

  -- الإشعار ما يوقفش العملية لو فشل (نفس قاعدة 050/051)
  begin
    insert into public.notifications (user_id, type, title, message)
    select w.old_owner, 'assignment', 'تم سحب عملاء', 'تم سحب ' || count(*) || ' عميل من قائمتك'
      from _wd w where w.old_owner is not null and w.old_owner <> me group by w.old_owner;
  exception when others then null; end;

  select coalesce(jsonb_agg(jsonb_build_object('user_id', x.old_owner, 'name', u.full_name, 'count', x.c)), '[]'::jsonb)
    into owners
    from (select old_owner, count(*) c from _wd group by old_owner) x
    left join public.users u on u.id = x.old_owner;

  return jsonb_build_object('withdrawn', n_withdrawn, 'blocked', n_blocked, 'owners', owners);
end $$;

grant execute on function public.withdraw_leads(uuid[]) to authenticated;

-- تحقق:
-- select public.withdraw_leads(array['<lead_id>']::uuid[]);
--   → {"withdrawn": 1, "blocked": 0, "owners": [{"user_id": "…", "name": "…", "count": 1}]}
