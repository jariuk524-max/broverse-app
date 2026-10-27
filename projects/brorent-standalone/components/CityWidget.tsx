'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, MapPin, Store, Wrench } from 'lucide-react';
import { useRegions } from '@/lib/use-regions';
import { useCityId, masterInCity } from '@/lib/city';
import { regionTimezone, type Weather } from '@/lib/weather';
import type { MasterAd } from '@/lib/master-ads';

/**
 * Виджет города на главной (по мотивам Яндекс.Погоды): выбранный город,
 * текущие время/дата/день недели и погода этого города, мастера и их
 * услуги здесь же. Каталог всех 6 сервисов от города не зависит —
 * услуги сайтов доступны по умолчанию в любом регионе.
 */
export default function CityWidget({ onPickService }: { onPickService?: (q: string) => void }) {
  const { regions } = useRegions();
  const [cityId, setCityId] = useCityId();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [masters, setMasters] = useState<MasterAd[]>([]);
  const [catalogCount, setCatalogCount] = useState(0);
  const [weather, setWeather] = useState<Weather | null>(null);
  const [wState, setWState] = useState<'load' | 'ok' | 'off'>('load');
  const [now, setNow] = useState(() => new Date());
  const pickerRef = useRef<HTMLDivElement>(null);
  // Часы/дата считаются на клиенте — до гидратации рисуем заглушку,
  // чтобы SSR и первый клиентский рендер совпадали (React #418)
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  const region = regions.find((r) => r.id === cityId) || regions[0];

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

  useEffect(() => {
    fetch('/api/masters/ads')
      .then((r) => r.json())
      .then((d) => { if (Array.isArray(d)) setMasters(d as MasterAd[]); })
      .catch(() => {});
    fetch('/api/services')
      .then((r) => r.json())
      .then((d) => { if (Array.isArray(d)) setCatalogCount(d.length); })
      .catch(() => {});
  }, []);

  // Погода и таймзона выбранного города
  useEffect(() => {
    if (!region) return;
    let alive = true;
    setWState('load');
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
      const s = new Intl.DateTimeFormat('ru-RU', tz ? { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'long', day: 'numeric', month: 'long' }).format(now);
      return s.charAt(0).toUpperCase() + s.slice(1);
    } catch { return ''; }
  }, [now, tz]);

  const localMasters = useMemo(
    () => (region ? masters.filter((m) => masterInCity(m.master?.city, region.name, region.id)) : []),
    [masters, region]
  );
  const localServices = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const ad of localMasters) {
      const t = (ad.title || '').trim();
      if (t && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); list.push(t); }
    }
    return list;
  }, [localMasters]);

  return (
    <section className="mb-6">
      <div className="rounded-[24px] bg-white/80 backdrop-blur-md border border-white/20 shadow-sm overflow-hidden">
        <div className="flex flex-col sm:flex-row">
          {/* Город, время, дата */}
          <div className="flex-1 p-4 sm:p-5 min-w-0">
            <div ref={pickerRef} className="relative inline-block">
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

            <div className="mt-2.5 flex items-end gap-3 flex-wrap">
              <span className="text-[36px] sm:text-[40px] font-black leading-none text-zinc-900 tabular-nums">
                {mounted ? time || '—:—' : '—:—'}
              </span>
              <span className="pb-1 text-[13.5px] font-semibold text-zinc-500">{mounted ? dateLine : ''}</span>
            </div>
            <p className="mt-1.5 text-[11.5px] text-zinc-400">
              Время и дата в городе {region?.name || 'Москва'}
            </p>
          </div>

          {/* Погода */}
          <div className="sm:w-[240px] border-t sm:border-t-0 sm:border-l border-white/60 bg-gradient-to-br from-[#EBF3FF] via-white to-white p-4 sm:p-5 flex items-center gap-3.5">
            {wState === 'ok' && weather ? (
              <>
                <span className="text-[36px] leading-none" aria-hidden>{weather.emoji}</span>
                <div className="min-w-0">
                  <p className="text-[26px] font-black leading-none text-zinc-900">{weather.temp}°</p>
                  <p className="mt-1 text-[12.5px] font-bold text-zinc-700 truncate">{weather.condition}</p>
                  <p className="text-[10.5px] text-zinc-400">
                    {typeof weather.apparent === 'number' ? `Ощущается ${weather.apparent}° · ` : ''}ветер {weather.wind} м/с
                  </p>
                </div>
              </>
            ) : wState === 'load' ? (
              <div className="flex items-center gap-3 w-full">
                <div className="w-10 h-10 rounded-xl bg-white animate-pulse" />
                <div className="flex-1 space-y-2">
                  <div className="h-5 w-14 rounded bg-white animate-pulse" />
                  <div className="h-3 w-24 rounded bg-white animate-pulse" />
                </div>
              </div>
            ) : (
              <p className="text-[12.5px] text-zinc-500 font-medium">Погода временно недоступна — время и услуги работают как обычно</p>
            )}
          </div>
        </div>

        {/* Доступность услуг: 6 сервисов всегда + мастера выбранного города */}
        <div className="px-4 sm:px-5 py-3 border-t border-zinc-100/80 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white border border-zinc-200/70 px-3 py-1.5 text-[12px] font-bold text-zinc-700">
            <Store size={13} className="text-[#34A853]" />
            6 сервисов BroVerse{catalogCount > 0 ? ` · ${catalogCount} услуг` : ''}
            <span className="text-zinc-400 font-medium">— доступны в любом городе</span>
          </span>

          {localMasters.length > 0 ? (
            <>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EBF3FF] px-3 py-1.5 text-[12px] font-bold text-[#1A73E8]">
                <Wrench size={13} /> Мастеров здесь: {localMasters.length} · услуг: {localServices.length}
              </span>
              {localServices.slice(0, 3).map((title) => (
                <button
                  key={title}
                  type="button"
                  onClick={() => onPickService?.(title)}
                  className="rounded-full bg-zinc-900 px-3 py-1.5 text-[12px] font-bold text-white hover:bg-zinc-800 transition-colors active:scale-95"
                  title={`Найти «${title}» в поиске`}
                >
                  {title}
                </button>
              ))}
              {localServices.length > 3 && (
                <button
                  type="button"
                  onClick={() => onPickService?.(localServices[0])}
                  className="rounded-full bg-[#F2F2F7] px-3 py-1.5 text-[12px] font-bold text-zinc-600 hover:bg-zinc-200/80 transition-colors"
                >
                  +{localServices.length - 3} ещё
                </button>
              )}
            </>
          ) : (
            <span className="text-[12px] text-zinc-400 font-medium">
              В городе {region?.name || 'Москва'} пока нет своих мастеров — заявку примут из ближайшего города
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
