-- 110 — سر دوال الإثراء بينتقل من جسم الدالة للـ Vault
--
-- ⚠ الثغرة: `enrich_emails_tick` و `enrich_phones_tick` كانوا بيحطّوا السر
-- **مكتوب نصًا في جسم الدالة**، و `has_table_privilege('authenticated','pg_proc','select')`
-- = true في المشروع ده، يعني أي حساب مسجّل (أي مندوب) كان يقدر يقراه بسطر واحد:
--     select pg_get_functiondef('public.enrich_phones_tick()'::regprocedure);
-- واللي يقراه يقدر يشغّل دوال الإثراء زي ما يحب — تستهلك موارد وتفتح مواقع
-- العملاء من سيرفرنا. ده كان مكشوف من أول يوم نُشرت فيه الدالة.
--
-- ⚠ وثغرة تانية في `enrich-emails` نفسها كانت أوسع: التحقق كان
--     if (SECRET && req.headers.get('x-enrich-secret') !== SECRET) → 403
-- يعني **لو متغيّر البيئة فاضي، الشرط كله بيتخطى والدالة تبقى مفتوحة لأي حد**
-- يعرف الرابط. حماية بتتعطّل لوحدها لما إعدادها يغيب هي مش حماية.
-- بقت ترفض أول حاجة لو مفيش سر (fail closed).
--
-- الحل: سر **جديد** اتولّد جوه الداتابيز، اتخزّن في الـ Vault مشفّر، والدالتين
-- بيسألوا `enrich_secret_ok()` عليه عن طريق REST بالـ service_role. فالنتيجة:
--   · السر القديم المكشوف بطّل يشتغل (اتأكدنا: 401)
--   · من غير سر = 403 (اتأكدنا)
--   · الطريق الشرعي من الـ Vault شغّال (اتأكدنا: 200)
--   · السر الجديد عمره ما خرج من الداتابيز — لا في جسم دالة، ولا في
--     app_settings، ولا في متغيّر بيئة، ولا في شات
--
-- وبعدها اتعمل فحص على كل دوال public: مفيش ولا نص شكله سر فاضل في أي جسم دالة.
--
-- 🔑 **القاعدة للمستقبل**: أي سر محتاجه دالة SQL بينده Edge Function يروح الـ Vault
-- ويتقرا وقت النداء (`vault.decrypted_secrets`)، ومايتكتبش في جسم الدالة ولا في
-- جدول إعدادات. و `pg_proc` مقروء للكل — فجسم الدالة مكان عام، مش مكان خاص.

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'enrich_secret') then
    perform vault.create_secret(encode(gen_random_bytes(24), 'hex'), 'enrich_secret',
      'سر استدعاء enrich-emails و enrich-phones — اتولّد في الداتابيز ومابيخرجش منها');
  end if;
end $$;

create or replace function public.enrich_secret_ok(p text)
returns boolean language sql security definer set search_path to 'public' as $$
  select exists (
    select 1 from vault.decrypted_secrets
    where name = 'enrich_secret' and decrypted_secret = p and p is not null and p <> '')
$$;
revoke all on function public.enrich_secret_ok(text) from public, authenticated, anon;
grant execute on function public.enrich_secret_ok(text) to service_role;

create or replace function public.enrich_emails_tick(p_batch int default 20, p_only_b2b boolean default true)
returns bigint language plpgsql security definer set search_path to 'public' as $$
declare rid bigint; s text;
begin
  select decrypted_secret into s from vault.decrypted_secrets where name = 'enrich_secret';
  if s is null then raise exception 'enrich_secret مش موجود في الـ Vault'; end if;

  select net.http_post(
    url := 'https://zchhqqsagrqyexzpfrms.supabase.co/functions/v1/enrich-emails?batch=' || p_batch
           || case when p_only_b2b then '' else '&all=1' end,
    headers := jsonb_build_object('Content-Type','application/json','x-enrich-secret', s),
    timeout_milliseconds := 150000
  ) into rid;
  return rid;
end $$;

create or replace function public.enrich_phones_tick()
returns void language plpgsql security definer set search_path to 'public' as $$
declare s text;
begin
  if exists (
    select 1 from public.leads
    where phone is null and website is not null and btrim(website) <> ''
      and phone_enriched_at is null
      and (phone_enrich_claimed_at is null or phone_enrich_claimed_at < now() - interval '10 minutes')
  ) then
    select decrypted_secret into s from vault.decrypted_secrets where name = 'enrich_secret';
    if s is null then raise exception 'enrich_secret مش موجود في الـ Vault'; end if;

    perform net.http_post(
      url := 'https://zchhqqsagrqyexzpfrms.supabase.co/functions/v1/enrich-phones',
      headers := jsonb_build_object('Content-Type','application/json','x-enrich-secret', s),
      body := '{"batch":50}'::jsonb,
      timeout_milliseconds := 100000);
  end if;
end $$;

-- فحص إن مفيش سر فاضل في أي جسم دالة (المفروض يرجّع صفر صفوف):
--   with hits as (
--     select p.proname, m[1] as suspect from pg_proc p
--     join pg_namespace n on n.oid = p.pronamespace
--     cross join lateral regexp_matches(p.prosrc, '''([A-Za-z0-9_-]{20,})''', 'g') m
--     where n.nspname = 'public')
--   select distinct * from hits
--   where suspect ~ '[a-z]' and suspect ~ '[A-Z]' and suspect ~ '[0-9]';
