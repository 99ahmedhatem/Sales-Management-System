-- 090: توسيع ترشيح المنافسين.
--
-- ⚠ الفلتر الأول فوّت digitsmark.com — وكالة تسويق سعودية قاعدة في القايمة ومتعلّم
-- عليها «تم التواصل». السبب: الدومين فيه `digit` والفلتر كان بيدوّر على `digital`،
-- واسمها في الداتابيز «الرئيسية» (عنوان الصفحة مش اسم الشركة، زي ما 089 شارح).
-- يعني الاتنين — الاسم والدومين — فشلوا، والوكالة عدّت.
--
-- التوسيع آمن لأن الترشيح **مابيحكمش**: كل اللي بيعمله إنه يبعت الصفحة للقراءة،
-- والحكم بيتبنى على ٣ علامات من محتوى الصفحة. فتكلفة الترشيح الواسع قراءة صفحة
-- زيادة، وتكلفة الضيّق وكالة بتفضل في القايمة ويتصل بيها سيلز. القياس: الفلتر
-- الجديد بيمسك ٦٠٢ مرشّح بدل ٤٧٤ من ٢٤٬٧١٢ — ١٢٨ صفحة زيادة، تقريبًا دقيقتين كرون.
create or replace function public.competitor_shortlist(p_text text, p_website text)
returns boolean
language sql
immutable
set search_path to 'public'
as $function$
  select coalesce(lower(p_text), '') ~* '(تسويق|دعاية|وكالة|سيو |سوشيال|تصميم (مواقع|موقع|المواقع)|اشهار|إشهار|هوية بصرية|برمج|اعلان|إعلان|ميديا|حملات|محتوى|علامة تجارية)'
      or coalesce(lower(p_text), '') ~* '\m(seo|marketing|advertis\w*|agency|digital|media|branding|creative|solutions?|studio|promo\w*)\M'
      -- الدومين: جذور أقصر عن قصد (market مش marketing، digit مش digital)
      or coalesce(lower(p_website), '') ~* '(seo|market|agenc|digit|media|brand|creativ|solution|ads|adv|webdesign|promo|studio)';
$function$;

-- إعادة فحص اللي في القايمة دلوقتي بالفلتر الجديد. اللي اتفحص قبل كده وطلع عميل عادي
-- هيتفحص تاني — مش ضرر، والنتيجة هتبقى هي هي، والكرون بياخدهم ٦٠ في الدقيقة.
insert into public.competitor_queue (lead_id, host)
select l.id, public.competitor_host(l.website)
from public.leads l
where public.competitor_host(l.website) is not null
  and public.competitor_shortlist(coalesce(l.name,'') || ' ' || coalesce(l.company,''), l.website)
on conflict (lead_id) do update set state = 'queued', req_id = null, hit_count = null, hits = null;
