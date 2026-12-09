'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, MapPin } from 'lucide-react';
import { useRegions } from '@/lib/use-regions';
import { useCityId } from '@/lib/city';
import { regionTimezone, type Weather } from '@/lib/weather';
import { useHydrated } from '@/lib/use-hydrated';

/**
 * Компактный блок «город · время · погода» на главной — в едином стеклянном
 * стиле BroVerse: выбранный город (меняется здесь и в подсказке «Поиск в …»),
 * текущие время/дата и погода города. Без лишних подписей — только суть.
 */
export default function CityWidget() {
  const { regions } = useRegions();
  const [cityId, setCityId] = useCityId();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [weather, setWeather] = useState<Weather | null>(null);
  const [wState, setWState] = useState<'load' | 'ok' | 'off'>('load');
  const [now, setNow] = useState(() => new Date());
  const pickerRef = useRef<HTMLDivElement>(null);
  // Часы/дата считаются на клиенте — до гидратации рисуем заглушку,
  // чтобы SSR и первый клиентский рендер совпадали (React #418)
  const mounted = useHydrated();

  const region = regions.find((r) => r.id === cityId) || regions[0];

  // Смена города — индикатор погоды снова «загрузка» (adjust-state, без эффекта)
  const [prevRegionForW, setPrevRegionForW] = useState(region?.id);
  if (region?.id !== prevRegionForW) {
    setPrevRegionForW(region?.id);
    setWState('load');
  }

  // Тикающие часы — раз в 15 секунд (дата и время берутся в таймзоне города)
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(t);
  }, []);

  // Закрытие списка городов по клику вне
  useEffect(() => {
    if (!pickerOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPickerOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [pickerOpen]);

  // Погода и таймзона выбранного города (индикатор «загрузка» выставляет adjust-state выше)
  useEffect(() => {
    if (!region) return;
    let alive = true;
    fetch(`/api/weather?lat=${region.lat}&lng=${region.lng}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive) return;
        if (d && typeof d.temp === 'number') { setWeather(d); setWState('ok'); }
        else setWState('off');
      })
      .catch(() => { if (alive) setWState('off'); });
    return () => { alive = false; };
  }, [region?.id, region?.lat, region?.lng]);

  // Часы — по часовому поясу региона из справочника: open-meteo на Vercel
  // отдаёт «Etc/GMT» (смещение 0), городской таймзоне доверять нельзя
  const tz = region?.id || region?.name ? regionTimezone(region?.id, region?.name) : weather?.timezone;
  const time = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('ru-RU', tz ? { timeZone: tz, hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' }).format(now);
    } catch { return ''; }
  }, [now, tz]);
  const dateLine = useMemo(() => {
    try {
      const s = new Intl.DateTimeFormat('ru-RU', tz ? { timeZone: tz, weekday: 'short', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'long' }).format(now);
      return s.replace('.', '');
    } catch { return ''; }
  }, [now, tz]);

  return (
    <section className="mb-6">
      <div className="rounded-[24px] bg-white/80 backdrop-blur-md border border-white/20 shadow-sm px-4 sm:px-5 py-3.5">
        <div className="flex items-center gap-3 sm:gap-4 flex-wrap">
          {/* Город */}
          <div ref={pickerRef} className="relative">
            <button
              type="button"
              onClick={() => setPickerOpen((v) => !v)}
              aria-haspopup="listbox"
              aria-expanded={pickerOpen}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#F2F2F7] pl-3 pr-2.5 py-1.5 text-[13px] font-bold text-zinc-900 hover:bg-zinc-200/80 transition-colors active:scale-[0.98]"
            >
              <MapPin size={14} className="text-[#4285F4]" />
              {region?.name || 'Москва'}
              <ChevronDown size={14} className={`text-zinc-400 transition-transform ${pickerOpen ? 'rotate-180' : ''}`} />
            </button>
            {pickerOpen && (
              <ul role="listbox" className="absolute left-0 z-30 mt-2 w-60 rounded-2xl bg-white p-1.5 shadow-[0_16px_48px_rgba(0,0,0,0.14)] border border-zinc-100 anim-pop max-h-64 overflow-y-auto">
                {regions.map((r) => {
                  const active = r.id === region?.id;
                  return (
                    <li key={r.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => { setCityId(r.id); setPickerOpen(false); }}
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

          {/* Время и дата */}
          <div className="flex items-baseline gap-2.5 min-w-0">
            <span className="text-[30px] sm:text-[34px] font-black leading-none text-zinc-900 tabular-nums">
              {mounted ? time || '—:—' : '—:—'}
            </span>
            <span className="text-[13px] font-semibold text-zinc-500 truncate">{mounted ? dateLine : ''}</span>
          </div>

          {/* Погода — компактно, без подписей */}
          <div className="ml-auto flex items-center gap-2">
            {wState === 'ok' && weather ? (
              <>
                <span className="text-[22px] leading-none" aria-hidden>{weather.emoji}</span>
                <span className="text-[20px] font-black leading-none text-zinc-900 tabular-nums">{weather.temp}°</span>
                <span className="text-[12.5px] font-semibold text-zinc-500 truncate max-w-[120px]">{weather.condition}</span>
              </>
            ) : wState === 'load' ? (
              <>
                <span className="h-5 w-5 rounded bg-zinc-100 animate-pulse" />
                <span className="h-5 w-10 rounded bg-zinc-100 animate-pulse" />
              </>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
