'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';

type Phase = 'in' | 'out';

/**
 * Приветственный сплэш при входе на главную клиентской страницы:
 * чёрный фон и логотип BroVerse как в приветствии мастера (синяя плитка +
 * Sparkles + вордмарк). Сам исчезнет через ~2 с или по тапу.
 */
export default function WelcomeSplash() {
  const [mounted, setMounted] = useState(false);
  const [phase, setPhase] = useState<Phase>('in');
  const [gone, setGone] = useState(false);
  const closingRef = useRef(false);

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setPhase('out');
    window.setTimeout(() => setGone(true), 550);
  }, []);

  useEffect(() => {
    const r = window.requestAnimationFrame(() => setMounted(true));
    const t = window.setTimeout(close, 2200);
    return () => {
      window.cancelAnimationFrame(r);
      window.clearTimeout(t);
    };
  }, [close]);

  if (gone) return null;

  return (
    <div
      data-splash={phase}
      onClick={close}
      className={`fixed inset-0 z-[200] flex flex-col items-center justify-center bg-black px-6 text-center transition-opacity duration-500 ${
        mounted && phase === 'in' ? 'opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      <div
        className={`flex items-center gap-3 transition-all duration-500 ${
          mounted ? 'translate-y-0' : 'translate-y-3'
        }`}
      >
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0A84FF] shadow-[0_6px_24px_rgba(0,132,255,0.45)]">
          <Sparkles size={28} className="text-white" />
        </div>
        <p className="text-[27px] font-black tracking-tight text-white">BroVerse</p>
      </div>
    </div>
  );
}
