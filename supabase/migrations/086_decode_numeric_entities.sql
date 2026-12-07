-- 086: فك الترميز الرقمي العام &#NNN;
--
-- ⚠ 085 كانت بتعدّ الكيانات بالاسم (&#8211; و&amp; و…)، فسابت ١٠ أسماء وراها: &#39;
-- و&#8230; و&#187;، وواحد متشفّر بالكامل (&#1588;&#1585;&#1603;&#1577; = «شركة»).
-- الدرس: قايمة حالات مكتوبة بالإيد بتفضل ناقصة مهما طوّلتها — فك أي رقم أقصر وأصح.

create or replace function public.decode_numeric_entities(p text)
returns text
language plpgsql
immutable
set search_path to 'public'
as $function$
declare m text[]; out text := p; code int; guard int := 0;
begin
  if p is null then return null; end if;
  loop
    guard := guard + 1;
    exit when guard > 500;                 -- ما نعلّقش على اسم غريب
    m := regexp_match(out, '&#([0-9]{2,6});');
    exit when m is null;
    code := m[1]::int;
    out := replace(out, '&#' || m[1] || ';',
                   case when code between 32 and 1114111 then chr(code) else ' ' end);
  end loop;
  return regexp_replace(out, '\s+', ' ', 'g');
end $function$;

insert into public.leads_name_backup_085 (id, name, company, backed_up_at)
select id, name, company, now() from public.leads
where name ~ '&#[0-9]{2,6};' or company ~ '&#[0-9]{2,6};';

update public.leads
   set name    = btrim(regexp_replace(public.decode_numeric_entities(name), '\s*(\.\.\.|…)\s*$', '')),
       company = nullif(btrim(public.decode_numeric_entities(company)), '')
 where name ~ '&#[0-9]{2,6};' or company ~ '&#[0-9]{2,6};';

-- بعد 085 و086: صفر اسم فيه ترميز، و«Ben Arafa &#8211; Law Firm» بقى «Ben Arafa – Law Firm».
