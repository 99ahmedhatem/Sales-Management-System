-- 099: عملاء الشيتات الجديدة يتفحصوا الأول، مش ورا المسح الشامل
-- اتطبّقت على Supabase يوم 2026-12-10. آمنة لإعادة التشغيل.
--
-- المشكلة: الطابور بياخد الدفعة بـ order by queued_at بس. والمسح الشامل
-- حاطط فيه ٢٣ ألف صف، فأي شيت جديد يترفع بيتحط **ورا** الـ٢٣ ألف ويستنى
-- ٩ ساعات ونص (٤٠ في الدقيقة) قبل ما حد يبص عليه — والمندوبين ممكن يكونوا
-- بدأوا يكلّموهم قبل ما الفلتر يقرا موقع واحد منهم. يعني الفلتر «شغّال»
-- والعملاء الجداد بيعدّوا من غير فحص فعلياً.
--
-- ⚠ الدرس: «التريجر شغّال والكرون شغّال» مش معناه إن الجديد بيتفحص. لازم
-- تتأكد إنه بيوصل لدوره في الطابور كمان، مش بس إنه دخل فيه.
--
-- الترتيب الجديد: strict تصاعدياً، يعني false (الاستيراد الجديد) قبل true
-- (المسح الشامل) دايماً. الاستيراد الجديد بيطلع قدام على طول، والمسح بياخد
-- الباقي من الأربعين. المنطق نفسه ما اتغيّرش: الجديد لسه بيتأرشف أوتوماتيك
-- عند ٣ إشارات (دقّته ~96% لأن الاسم أو الدومين بيأكّد)، والمسح لسه بيروح
-- مراجعة مش أرشفة.
do $mig$
declare
  src   text;
  old_l text := 'order by queued_at';
  new_l text := 'order by strict, queued_at';
begin
  select pg_get_functiondef(p.oid) into src
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'competitor_screen_tick';

  if src is null then
    raise exception '099: competitor_screen_tick مش موجودة';
  end if;

  if position(new_l in src) > 0 then
    raise notice '099: متطبّق قبل كده';
    return;
  end if;

  -- ⚠ لازم يكون موجود مرة واحدة بالظبط: لو اتكرر، الاستبدال ممكن يقع على
  -- استعلام تاني جوه الدالة. بنعدّ قبل ما نغيّر.
  if (length(src) - length(replace(src, old_l, ''))) / length(old_l) <> 1 then
    raise exception '099: % مش موجودة مرة واحدة بالظبط — وقّفنا', old_l;
  end if;

  execute replace(src, old_l, new_l);
end
$mig$;
