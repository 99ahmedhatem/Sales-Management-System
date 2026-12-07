import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';

/**
 * طبقة الحركة في السستم — GSAP + Lenis (ستاك انطلاق).
 *
 * القواعد اللي الملف ده ماشي عليها، وكلها مكتوبة عشان متتكسرش بعدين:
 *
 * ١. **احترام prefers-reduced-motion في كل حاجة.** مش رفاهية: فيه ناس الحركة بتعمللهم
 *    دوخة فعلية. لما تكون مقفولة، العناصر بتظهر في مكانها النهائي على طول — ومابتفضلش
 *    مخفية (ده أسوأ من الحركة نفسها: شاشة فاضية).
 *
 * ٢. **الموبايل خفيف.** السموث سكرول بيتقفل على الشاشات اللي بتتلمس: المتصفح هناك
 *    عنده سكرول طبيعي أحسن، والـ JS بياكل بطارية ويعمل تهتيز.
 *
 * ٣. **مفيش أنميشن على صفوف الجداول.** الجداول هنا بتوصل ٢٥ ألف صف؛ ScrollTrigger لكل
 *    صف = موت الصفحة. الصفوف ليها ستاجر بالـ CSS (animations.css) وخلاص.
 *
 * ٤. **العربي بيتقسّم كلمات مش حروف.** SplitText بالحروف بيفصل الحروف المتصلة فالكلمة
 *    بتتكسر بصريًا («مرحبا» بتبقى «م ر ح ب ا»). كلمات/سطور بس.
 */

gsap.registerPlugin(ScrollTrigger, SplitText);

export const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const coarsePointer = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

/**
 * سكرول ناعم للصفحة كلها (Lenis)، متوصّل بـ ScrollTrigger عشان الاتنين مايتخانقوش.
 * أي عنصر جواه سكرول بتاعه (قايمة، درج، مودال) بياخد `data-lenis-prevent`.
 */
export function useSmoothScroll(enabled = true) {
  useEffect(() => {
    if (!enabled || reducedMotion() || coarsePointer()) return;

    const lenis = new Lenis({
      duration: 0.9,
      easing: (t: number) => 1 - Math.pow(1 - t, 3),
      smoothWheel: true,
    });

    const onScroll = () => ScrollTrigger.update();
    lenis.on('scroll', onScroll);

    // ساعة واحدة للاتنين: لو كل واحد بـ rAF بتاعه بيحصل اهتزاز بفرق إطار
    const raf = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);

    return () => {
      lenis.off('scroll', onScroll);
      gsap.ticker.remove(raf);
      gsap.ticker.lagSmoothing(500, 33);
      lenis.destroy();
    };
  }, [enabled]);
}

/**
 * ظهور متدرّج لعناصر جوه حاوية: بيشتغل أول ما العنصر يقرّب من الشاشة.
 * بيختار `[data-reveal]` جوه الحاوية، ولو مفيش بياخد الأبناء المباشرين.
 */
export function useReveal<T extends HTMLElement = HTMLDivElement>(deps: unknown[] = []) {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const picked = host.querySelectorAll<HTMLElement>('[data-reveal]');
    const items = (picked.length ? [...picked] : [...host.children]) as HTMLElement[];
    if (!items.length) return;

    // الحركة مقفولة: نسيب العناصر ظاهرة زي ما هي — ولا نخفي ولا نحرّك
    if (reducedMotion()) {
      gsap.set(items, { clearProps: 'all' });
      return;
    }

    const ctx = gsap.context(() => {
      gsap.from(items, {
        opacity: 0,
        y: 14,
        duration: 0.45,
        ease: 'power2.out',
        stagger: 0.06,
        // ما نوقفش العناصر اللي فوق الطية مستنية سكرول
        scrollTrigger: { trigger: host, start: 'top 92%', once: true },
      });
    }, host);

    return () => ctx.revert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return ref;
}

/**
 * ظهور عنوان كلمة كلمة. آمن للعربي: التقسيم بالكلمات، فالحروف بتفضل متصلة.
 * بيرجّع للنص العادي فورًا لو الحركة مقفولة.
 */
export function useWordsReveal<T extends HTMLElement = HTMLHeadingElement>(text: string, delay = 0) {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion()) return;

    let split: SplitText | null = null;
    const ctx = gsap.context(() => {
      split = new SplitText(el, { type: 'words', wordsClass: 'anim-word' });
      gsap.from(split.words, {
        opacity: 0,
        y: 18,
        duration: 0.5,
        ease: 'power3.out',
        stagger: 0.05,
        delay,
      });
    }, el);

    return () => {
      split?.revert();
      ctx.revert();
    };
  }, [text, delay]);

  return ref;
}

/**
 * انتقال الصفحة: بيعيد التشغيل كل ما المفتاح يتغيّر.
 * بديل GSAP للكلاس `.anim-page`، فيه تحكّم أدق في الخروج والدخول.
 */
export function usePageEnter(pageKey: string) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || reducedMotion()) return;
    const tween = gsap.fromTo(
      el,
      { opacity: 0, y: 10 },
      { opacity: 1, y: 0, duration: 0.32, ease: 'power2.out', clearProps: 'transform' },
    );
    return () => { tween.kill(); };
  }, [pageKey]);

  return ref;
}

/** ضغطة زرار: ردّ فعل صغير محسوس من غير ما يحرّك اللي حواليه. */
export function pressFeedback(el: HTMLElement | null) {
  if (!el || reducedMotion()) return;
  gsap.fromTo(el, { scale: 0.97 }, { scale: 1, duration: 0.25, ease: 'back.out(3)' });
}

/** لفت نظر هادي لرقم أو شارة اتغيّرت دلوقتي (إشعار جديد، قسط متأخر). */
export function flashAttention(el: HTMLElement | null) {
  if (!el || reducedMotion()) return;
  gsap.fromTo(el,
    { boxShadow: '0 0 0 0 rgba(223,255,3,0.55)' },
    { boxShadow: '0 0 0 8px rgba(223,255,3,0)', duration: 1, ease: 'power2.out' });
}
