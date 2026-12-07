import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { SplitText } from 'gsap/SplitText';
import { reducedMotion } from './motion';

gsap.registerPlugin(SplitText);

/**
 * دخول شاشة تسجيل الدخول: الشعار → العنوان كلمة كلمة → الوصف → الكارت.
 *
 * دي أول حاجة بيشوفها الموظف كل صباح، فالحركة قصيرة ومرة واحدة — مش عرض.
 *
 * ⚠ العنوان بيتقسّم **كلمات** مش حروف. التقسيم بالحروف في العربي بيفصل الحروف المتصلة،
 * فـ «تسجيل الدخول» بتظهر «ت س ج ي ل» حروف مفكوكة — شكل مكسور مش أنميشن.
 *
 * ولو الحركة مقفولة من إعدادات الجهاز، مابنلمسش حاجة خالص: الشاشة بتظهر كاملة على طول.
 */
export function useLoginIntro(mode: string) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = ref.current;
    if (!host || reducedMotion()) return;

    const title = host.querySelector<HTMLElement>('[data-intro-title]');
    let split: SplitText | null = null;

    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });

      tl.from('[data-intro-logo]', { opacity: 0, y: 12, scale: 0.96, duration: 0.45 });

      if (title) {
        split = new SplitText(title, { type: 'words' });
        tl.from(split.words, { opacity: 0, y: 16, duration: 0.45, stagger: 0.06 }, '-=0.2');
      }

      tl.from('[data-intro-sub]', { opacity: 0, y: 8, duration: 0.35 }, '-=0.25')
        .from('[data-intro-card]', { opacity: 0, y: 16, duration: 0.45 }, '-=0.25');
    }, host);

    return () => {
      // الترتيب مهم: نرجّع تقسيم النص الأول، بعدين نلغي الحركة — العكس بيسيب كلمات متقطّعة
      split?.revert();
      ctx.revert();
    };
  }, [mode]);

  return ref;
}
