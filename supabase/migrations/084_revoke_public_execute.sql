-- 084: سحب EXECUTE من PUBLIC على دوال SECURITY DEFINER — إكمال 083.
--
-- ⚠ 083 عملت `revoke execute ... from anon` والعدّاد مااتغيّرش: فضل ٤١ دالة متاحة
-- للزائر. السبب إن الصلاحية مش متدّية لـ anon أصلاً، هي متدّية لـ **PUBLIC**:
--
--     proacl = {=X/postgres, postgres=X/postgres, authenticated=X/postgres, service_role=X/postgres}
--                ^^^^^^^^^^ ده PUBLIC
--
-- و PostgreSQL مابيطرحش من PUBLIC لما تسحب من دور واحد؛ المنحة العامة بتفضل مكانها
-- والدور بياخد منها. يعني السطر اللي كتبناه كان شكله بيشتغل ومابيعملش حاجة. الدرس:
-- بعد أي revoke، اقرا العدّاد تاني — مش كفاية إن الأمر يعدّي من غير خطأ.
--
-- الصح: نسحب من PUBLIC، وندّي authenticated و service_role صراحةً **قبلها** عشان
-- اللي داخل بحسابه مايتأثرش. ده بيسيب سلوك الموظفين زي ما هو بالحرف، وبيقفل الزائر بس.

do $$
declare r record; n int := 0;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname = 'public'
      and p.prosecdef
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
      -- بس اللي PUBLIC واخد عليه EXECUTE فعلاً
      and (p.proacl is null or exists (
            select 1 from aclexplode(p.proacl) a
            where a.grantee = 0 and a.privilege_type = 'EXECUTE'))
  loop
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
    execute format('revoke execute on function %s from public', r.sig);
    n := n + 1;
  end loop;
  raise notice 'closed PUBLIC EXECUTE on % security definer functions', n;
end $$;
