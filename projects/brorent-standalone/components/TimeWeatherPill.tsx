'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, MapPin } from 'lucide-react';
import { useRegions } from '@/lib/use-regions';
import { useCityId } from '@/lib/city';
import { regionTimezone, type Weather } from '@/lib/weather';
import { useClientCabinet } from '@/lib/client-cabinet-context';

/**
 * Компактная пилюля «город · время · погода» для хедера главной.
 * Время — в таймзоне выбранного города, погода — /api/weather.
 * Клик открывает выбор города (общий lib/city — меняет и подсказку
 * «Поиск в …»). Список позиционируется fixed, чтобы не обрезался
 * скруглениями-overflow карточки хедера.
 */
export default function TimeWeatherPill() {
  const { regions } = useRegions();
  const [cityId, setCityId] = useCityId();
  const cab = useClientCabinet();
  const [open, setOpen] = useState(false);
  const [weather, setWeather] = useState<Weather | null>(null);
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

  // Погода выбранного города
  useEffect(() => {
    if (!region) return;
    let alive = true;
    fetch(`/api/weather?lat=${region.lat}&lng=${region.lng}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d && typeof d.temp === 'number') setWeather(d as Weather); })
      .catch(() => {});
    return () => { alive = false; };
  }, [region?.id, region?.lat, region?.lng]);

  // Часы — по часовому поясу региона из справочника (см. lib/weather.ts)
  const tz = region?.id || region?.name ? regionTimezone(region?.id, region?.name) : weather?.timezone;
  const time = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('ru-RU', tz ? { timeZone: tz, hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' }).format(now);
    } catch { return ''; }
  }, [now, tz]);

  const toggle = () => {
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + 8, left: Math.max(8, Math.min(r.left, window.innerWidth - 248)) });
    }
    setOpen((v) => !v);
  };

  // Закрытие по клику вне и по Escape
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 rounded-full bg-[#F2F2F7] pl-3 pr-2.5 py-2 text-[12.5px] font-bold text-zinc-800 hover:bg-zinc-200/80 transition-colors active:scale-[0.98]"
        title={`${region?.name || 'Москва'}${weather ? ` · ${weather.condition}` : ''} — сменить город`}
      >
        <MapPin size={13} className="text-[#4285F4] shrink-0" />
        <span className="hidden sm:inline max-w-[110px] truncate text-zinc-700">{region?.name || 'Москва'}</span>
        <span className="tabular-nums text-zinc-500 font-semibold">{mounted ? time || '—:—' : '—:—'}</span>
        {weather && (
          <>
            <span className="text-zinc-300 font-normal">·</span>
            <span className="font-bold">{weather.emoji} {weather.temp}°</span>
          </>
        )}
        <ChevronDown size={12} className={`text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`} />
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
