'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronRight, MapPin } from 'lucide-react';
import { useRegions } from '@/lib/use-regions';
import { useCityId } from '@/lib/city';
import { regionTimezone } from '@/lib/weather';
import { useClientCabinet } from '@/lib/client-cabinet-context';

/**
 * Блок «дата, время и смена города» — под каруселью подсказок на главной.
 * Светлое стекло в стиле карточек главной: слева время (тикер 15 с) и дата
 * в таймзоне города, справа пилюля «Город» — тап открывает выбор города
 * (общий lib/city: меняет плейсхолдер «Поиск в …», выдачу и заказы).
 */
export default function CityMetaLine() {
  const { regions } = useRegions();
  const [cityId, setCityId] = useCityId();
  const cab = useClientCabinet();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [mounted, setMounted] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const region = regions.find((r) => r.id === cityId) || regions[0];

  useEffect(() => { setMounted(true); }, []);

  // Тикающие часы — раз в 15 секунд
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(t);
  }, []);

  // Часы — по часовому поясу региона из справочника (см. lib/weather.ts)
  const tz = regionTimezone(region?.id, region?.name);

  const time = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('ru-RU', tz ? { timeZone: tz, hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' }).format(now);
    } catch { return ''; }
  }, [now, tz]);

  // Дата: «Вторник, 28 октября»
  const dateStr = useMemo(() => {
    try {
      const opts: Intl.DateTimeFormatOptions = tz
        ? { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }
        : { weekday: 'long', day: 'numeric', month: 'long' };
      const s = new Intl.DateTimeFormat('ru-RU', opts).format(now);
      return s.charAt(0).toUpperCase() + s.slice(1);
    } catch { return ''; }
  }, [now, tz]);

  const toggle = () => {
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + 8, left: Math.max(8, Math.min(r.left, window.innerWidth - 248)) });
    }
    setOpen((v) => !v);
  };

  // Закрытие по клику вне, по Escape, при скролле/resize (fixed-позиция устаревает)
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const close = () => setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative mb-8">
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Сменить город, сейчас ${region?.name || 'Москва'}`}
        className="flex w-full items-center gap-3 rounded-[20px] bg-white/80 backdrop-blur-md border border-white/20 shadow-sm px-4 sm:px-5 py-3 text-left transition-colors hover:bg-white"
        title={`${region?.name || 'Москва'} — сменить город`}
      >
        {/* Дата и время в таймзоне города */}
        <span className="flex min-w-0 items-baseline gap-2.5">
          <span className="text-[18px] font-black tabular-nums text-zinc-900">
            {mounted ? time || '—:—' : '—:—'}
          </span>
          <span className="truncate text-[13.5px] font-semibold text-zinc-500">{dateStr}</span>
        </span>

        {/* Пилюля смены города */}
        <span className="ml-auto flex shrink-0 items-center gap-1.5 rounded-full bg-[#F2F2F7] px-3 py-1.5 text-[12.5px] font-bold text-zinc-700 transition-colors">
          <MapPin size={13} className="text-[#4285F4] shrink-0" />
          <span className="max-w-[110px] truncate">{region?.name || 'Москва'}</span>
          <ChevronRight size={13} className={`text-zinc-400 transition-transform ${open ? 'translate-x-0.5' : ''}`} />
        </span>
      </button>
      {open && pos && (
        <ul
          role="listbox"
          aria-label="Выбор города"
          className="fixed z-[200] w-56 rounded-2xl bg-white p-1.5 shadow-[0_16px_48px_rgba(0,0,0,0.16)] border border-zinc-100 anim-pop max-h-72 overflow-y-auto"
          style={{ top: pos.top, left: pos.left }}
        >
          {regions.map((r) => {
            const active = r.id === region?.id;
            return (
              <li key={r.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    setOpen(false);
                    // Гость меняет город только после регистрации (вопрос «за 1 минуту»)
                    if (r.id !== cityId) {
                      cab.requireRegistered(
                        () => setCityId(r.id),
                        'Чтобы сменить город, нужен профиль клиента — подсказки, заявки и погода станут вашими.'
                      );
                    }
                  }}
                  className={`w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-[14px] font-semibold transition-colors ${active ? 'bg-[#4285F4]/10 text-[#4285F4]' : 'text-zinc-700 hover:bg-zinc-100'}`}
                >
                  {r.name}
                  {active && <Check size={15} />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
