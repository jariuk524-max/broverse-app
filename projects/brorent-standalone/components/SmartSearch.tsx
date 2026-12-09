'use client';

import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  Search, X, ArrowRight, ArrowLeft, Camera, Sparkles, Loader2, User, Clock, Wrench,
  ChevronRight,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { POPULAR_QUERIES } from '@/lib/popular-queries';
import { getSearchResults, normalize, type SearchResult } from '@/lib/smart-search';
import type { Chip, LiveService, SearchIndex } from '@/lib/search-types';
import type { MasterAd } from '@/lib/master-ads';
import { useCityId, masterInCity } from '@/lib/city';
import { useRegions } from '@/lib/use-regions';
import { BRO_DOMAINS, type BroDomain } from '@/lib/domains';

const RECENT_KEY = 'bv_recent_queries';
const RECENT_MAX = 6;

function readRecent(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string').slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

/** Русское склонение: 1 решение / 2 решения / 5 решений */
function pluralRu(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

/** Строка выпадающего списка: недавнее / подсказка / мастер / услуга / бренд */
type Row =
  | { kind: 'recent'; id: string; text: string }
  | { kind: 'chip'; id: string; text: string; query: string; img: string }
  | { kind: 'master'; id: string; ad: MasterAd; confidence: number }
  | { kind: 'service'; id: string; result: SearchResult }
  | { kind: 'domain'; id: string; domain: BroDomain }
  | { kind: 'all'; id: string };

/** Совпадение выделяется жирным — как в подсказках Google/Яндекса (без жёлтой заливки) */
function Highlight({ text, q }: { text: string; q: string }) {
  const query = q.trim().toLowerCase();
  const lower = text.toLowerCase();
  const idx = query ? lower.indexOf(query) : -1;
  if (idx < 0) return <span className="font-medium text-zinc-700">{text}</span>;
  return (
    <span className="font-medium text-zinc-700">
      {text.slice(0, idx)}
      <b className="font-black text-zinc-900">{text.slice(idx, idx + query.length)}</b>
      {text.slice(idx + query.length)}
    </span>
  );
}

function SectionLabel({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between px-4 pt-3.5 pb-1.5">
      <span className="text-[11px] font-bold uppercase tracking-widest text-zinc-400">{children}</span>
      {action}
    </div>
  );
}

export default function SmartSearch({ query: externalQuery, onQueryChange, onMasterAdClick }: { query?: string; onQueryChange?: (q: string) => void; onMasterAdClick?: (ad: MasterAd) => void } = {}) {
  const router = useRouter();
  const [internalQuery, setInternalQuery] = useState('');
  const query = externalQuery !== undefined ? externalQuery : internalQuery;
  const setQuery = onQueryChange || setInternalQuery;
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<string | null>(null);
  const [masterAds, setMasterAds] = useState<MasterAd[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  /** Живой индекс: услуги из правок админки/модерации + чипы из кабинета руководителя */
  const [liveServices, setLiveServices] = useState<LiveService[]>([]);
  const [chips, setChips] = useState<Chip[]>(() =>
    POPULAR_QUERIES.map((c) => ({ text: c.text, query: c.query, img: c.img }))
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  /** Город клиента — подставляется в подсказку «Поиск в …» (общий выбор города lib/city) */
  const [cityId] = useCityId();
  const { regions } = useRegions();
  const region = regions.find((r) => r.id === cityId) || regions[0];
  const cityName = region?.name || 'Москва';
  const placeholderText = `Поиск в ${cityName}`;

  useEffect(() => {
    // Недавние запросы из localStorage читаем только на клиенте — отложенно
    const t = window.setTimeout(() => setRecent(readRecent()), 0);
    fetch('/api/masters/ads')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data)) setMasterAds(data as MasterAd[]);
      })
      .catch(() => {});
    fetch('/api/search-index')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: SearchIndex | null) => {
        if (!data) return;
        if (Array.isArray(data.services) && data.services.length > 0) setLiveServices(data.services);
        if (Array.isArray(data.chips) && data.chips.length > 0) setChips(data.chips);
      })
      .catch(() => {});
    return () => window.clearTimeout(t);
  }, []);

  const results = useMemo(() => {
    if (!query.trim()) return [];
    return getSearchResults(query, liveServices);
  }, [query, liveServices]);

  const masterResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || masterAds.length === 0) return [];
    const words = q.split(/\s+/).filter((w) => w.length > 2);
    const scored = masterAds
      .map((ad) => {
        const title = (ad.title || '').toLowerCase();
        const desc = (ad.description || '').toLowerCase();
        const master = (ad.master?.name || '').toLowerCase();
        let confidence = 0;
        if (title.includes(q)) confidence = 0.95;
        else if (desc.includes(q) || master.includes(q)) confidence = 0.85;
        else if (words.some((w) => title.includes(w) || desc.includes(w) || master.includes(w))) confidence = 0.75;
        return { ad, confidence };
      })
      .filter((r) => r.confidence > 0);
    scored.sort((a, b) => b.confidence - a.confidence);
    // Город клиента влияет на выдачу: мастера своего города — первыми,
    // остальные ниже (та же логика, что в каталоге DomainGrid)
    if (region) {
      const inCity = scored.filter((r) => masterInCity(r.ad.master?.city, region.name, region.id));
      const others = scored.filter((r) => !masterInCity(r.ad.master?.city, region.name, region.id));
      return [...inCity, ...others].slice(0, 4);
    }
    return scored.slice(0, 4);
  }, [query, masterAds, region?.id, region?.name]);

  /** Бренды-сайты экосистемы, совпавшие с запросом — поиск видит весь проект */
  const domainResults = useMemo(() => {
    const q = normalize(query.trim());
    if (!q) return [];
    const words = q.split(/\s+/).filter((w) => w.length > 2);
    return BRO_DOMAINS
      .filter((d) => !d.isHub)
      .map((d) => {
        const brand = normalize(d.brand);
        const tagline = normalize(d.tagline);
        if (brand.includes(q) || tagline.includes(q)) return { domain: d, score: 2 };
        if (words.some((w) => brand.includes(w) || tagline.includes(w))) return { domain: d, score: 1 };
        return null;
      })
      .filter((x): x is { domain: BroDomain; score: number } => x !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2);
  }, [query]);

  /** Единый плоский список строк дропдауна — по нему работают клавиши и мышь */
  const rows = useMemo<Row[]>(() => {
    const q = query.trim();
    if (!q) {
      const list: Row[] = recent.map((t) => ({ kind: 'recent', id: `recent:${t}`, text: t }));
      chips.slice(0, 8).forEach((c, i) =>
        list.push({ kind: 'chip', id: `chip:${i}:${c.query}`, text: c.text, query: c.query, img: c.img })
      );
      return list;
    }
    const list: Row[] = [];
    masterResults.forEach(({ ad, confidence }, i) =>
      list.push({ kind: 'master', id: `master:${ad.id || i}`, ad, confidence })
    );
    results.forEach((result) =>
      list.push({ kind: 'service', id: `service:${result.domain.id}:${result.service}`, result })
    );
    domainResults.forEach(({ domain }) =>
      list.push({ kind: 'domain', id: `domain:${domain.id}`, domain })
    );
    if (list.length > 0) list.push({ kind: 'all', id: 'all' });
    return list;
  }, [query, recent, chips, results, masterResults, domainResults]);

  // Новый список — активной становится первая строка (adjust-state, rows — useMemo)
  const [prevRows, setPrevRows] = useState(rows);
  if (rows !== prevRows) {
    setPrevRows(rows);
    setActiveIndex(0);
  }
  // Запрос пришёл извне (виджет города, чип карусели) — открываем подсказки
  // и возвращаем фокус в строку поиска
  useEffect(() => {
    if (!query.trim()) return;
    // Открытие подсказок откладываем таймером — setState не каскадирует из эффекта
    const t = window.setTimeout(() => setIsOpen(true), 0);
    if (document.activeElement !== inputRef.current) {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    return () => window.clearTimeout(t);
  }, [query]);

  // Подсвечиваемая строка всегда видима в списке
  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-idx="${activeIndex}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const saveRecent = useCallback((text: string) => {
    const t = text.trim();
    if (!t) return;
    setRecent((prev) => {
      const next = [t, ...prev.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, RECENT_MAX);
      try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* приватный режим */ }
      return next;
    });
  }, []);

  const dropRecent = useCallback((text: string) => {
    setRecent((prev) => {
      const next = prev.filter((x) => x !== text);
      try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* приватный режим */ }
      return next;
    });
  }, []);

  const clearRecent = useCallback(() => {
    setRecent([]);
    try { window.localStorage.removeItem(RECENT_KEY); } catch { /* приватный режим */ }
  }, []);

  /** «Назад»: сбрасываем запрос и возвращаемся к недавним/популярным подсказкам */
  const goBack = useCallback(() => {
    setQuery('');
    setAiSuggestion(null);
    setPhotoPreview(null);
    setIsAnalyzing(false);
    setIsOpen(true);
    inputRef.current?.focus();
  }, [setQuery]);

  const selectRow = useCallback((row?: Row) => {
    if (!row) return;
    if (row.kind === 'recent') {
      saveRecent(row.text);
      setQuery(row.text);
      setIsOpen(true);
      return;
    }
    if (row.kind === 'chip') {
      saveRecent(row.query);
      setQuery(row.query);
      setIsOpen(true);
      return;
    }
    saveRecent(query.trim());
    setIsOpen(false);
    if (row.kind === 'all') {
      router.push('/#catalog');
    } else if (row.kind === 'master') {
      if (onMasterAdClick) onMasterAdClick(row.ad);
      else router.push('/#catalog');
    } else if (row.kind === 'service') {
      router.push(`/services/${row.result.domain.id}`);
    } else if (row.kind === 'domain') {
      router.push(`/services/${row.domain.id}`);
    }
  }, [query, router, saveRecent, setQuery, onMasterAdClick]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (query.trim()) { goBack(); return; }
      setIsOpen(false);
      inputRef.current?.blur();
      return;
    }
    if (!isOpen) {
      if (e.key === 'ArrowDown') setIsOpen(true);
      else if (e.key === 'Enter' && query.trim()) { saveRecent(query); setIsOpen(true); }
      return;
    }
    if (rows.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % rows.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + rows.length) % rows.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      selectRow(rows[activeIndex] ?? rows[0]);
    }
  };

  const handleQuickClick = (text: string) => {
    saveRecent(text);
    setQuery(text);
    setIsOpen(true);
    setAiSuggestion(null);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (ev) => {
      setPhotoPreview(ev.target?.result as string);
    };
    reader.readAsDataURL(file);

    setIsAnalyzing(true);
    setIsOpen(true);

    await new Promise((resolve) => setTimeout(resolve, 1500));

    const analyses = [
      { text: 'Диван с пятнами', suggestion: 'Химчистка диванов', domain: 'wash' },
      { text: 'Грязные окна', suggestion: 'Мойка окон', domain: 'wash' },
      { text: 'Сломанный экран', suggestion: 'Замена дисплеев', domain: 'frame' },
      { text: 'Грузовые коробки', suggestion: 'Квартирные переезды', domain: 'move' },
      { text: 'Холодильник', suggestion: 'Ремонт холодильников', domain: 'build' },
    ];

    const analysis = analyses[Math.floor(Math.random() * analyses.length)];
    setAiSuggestion(analysis.text);
    setQuery(analysis.suggestion);
    setIsAnalyzing(false);
  };

  const hasQuery = Boolean(query.trim());
  const dropdownOpen = isOpen && (hasQuery || isAnalyzing || rows.length > 0);
  const solutionsCount = rows.filter((r) => r.kind !== 'all').length;

  /**
   * Высота списка подсказок — «под клавиатуру»: на мобильных считаем реальную
   * видимую высоту (visualViewport, уменьшается при открытой клавиатуре) минус
   * низ строки поиска, чтобы список всегда был виден целиком.
   */
  const [listMaxH, setListMaxH] = useState<number>(420);
  useEffect(() => {
    if (!dropdownOpen) return;
    const update = () => {
      const el = containerRef.current;
      if (!el) return;
      const vv = window.visualViewport;
      // запас: mt-2 дропдауна + шапка «← Назад» (~41 px) + воздух снизу
      const avail = (vv ? vv.height : window.innerHeight) - el.getBoundingClientRect().bottom - 56;
      setListMaxH(Math.max(160, Math.min(avail, 520)));
    };
    update();
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [dropdownOpen, query]);

  /** Заголовок группы — появляется перед первой строкой секции */
  const sectionHeader = (row: Row, i: number): React.ReactNode => {
    const prev = rows[i - 1];
    if (!hasQuery) {
      if (row.kind === 'recent' && !prev) {
        return (
          <SectionLabel
            action={
              recent.length > 0 ? (
                <button
                  type="button"
                  onClick={clearRecent}
                  className="text-[11px] font-semibold text-zinc-400 hover:text-zinc-700 transition-colors"
                >
                  Очистить
                </button>
              ) : undefined
            }
          >
            Недавние запросы
          </SectionLabel>
        );
      }
      if (row.kind === 'chip' && prev?.kind !== 'chip') return <SectionLabel>Популярное</SectionLabel>;
      return null;
    }
    if (row.kind === 'master' && prev?.kind !== 'master') return <SectionLabel>Мастера</SectionLabel>;
    if (row.kind === 'service' && prev?.kind !== 'service') return <SectionLabel>Услуги</SectionLabel>;
    if (row.kind === 'domain' && prev?.kind !== 'domain') return <SectionLabel>Бренды</SectionLabel>;
    return null;
  };

  const rowBase = 'w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors';
  const activeCls = (i: number) => (i === activeIndex ? 'bg-zinc-100' : 'hover:bg-zinc-50');
  /** Единая плашка-бейдж для всех строк результата */
  const badgeBase = 'shrink-0 mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold';

  const renderRow = (row: Row, i: number) => {
    const common = {
      'data-idx': i,
      id: `ss-opt-${i}`,
      role: 'option' as const,
      'aria-selected': i === activeIndex,
      onMouseEnter: () => setActiveIndex(i),
      onClick: () => selectRow(row),
    };

    if (row.kind === 'recent') {
      return (
        <div key={row.id} {...common} className={`${rowBase} ${activeCls(i)}`}>
          <Clock size={15} className="text-zinc-400 shrink-0" />
          <span className="flex-1 min-w-0 truncate text-[15px]"><Highlight text={row.text} q={query} /></span>
          <button
            type="button"
            aria-label="Удалить из недавних"
            onClick={(e) => { e.stopPropagation(); dropRecent(row.text); }}
            className="p-1 rounded-full text-zinc-300 hover:text-zinc-600 hover:bg-zinc-200/70 transition-colors shrink-0"
          >
            <X size={13} />
          </button>
        </div>
      );
    }

    if (row.kind === 'chip') {
      return (
        <div key={row.id} {...common} className={`${rowBase} ${activeCls(i)}`}>
          {row.img ? (
            <img src={row.img} alt="" className="w-7 h-7 rounded-lg object-cover ring-1 ring-black/5 shrink-0" loading="lazy" />
          ) : (
            <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-zinc-700 to-zinc-900 shrink-0" />
          )}
          <span className="flex-1 min-w-0 truncate text-[15px]"><Highlight text={row.text} q={query} /></span>
          <ArrowRight size={14} className="text-zinc-300 shrink-0" />
        </div>
      );
    }

    if (row.kind === 'master') {
      const ad = row.ad;
      return (
        <div key={row.id} {...common} className={`${rowBase} ${activeCls(i)} items-start`}>
          <div className="w-9 h-9 shrink-0 rounded-xl overflow-hidden bg-zinc-100 flex items-center justify-center text-zinc-400">
            {ad.master?.photo ? (
              <img src={ad.master.photo} alt="" className="w-full h-full object-cover" />
            ) : (
              <User size={16} />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[15px] leading-snug truncate"><Highlight text={ad.title || ''} q={query} /></p>
            <p className="text-[12px] text-zinc-500 truncate">
              <span className="font-bold" style={{ color: ad.color }}>{ad.brand}</span>
              {' · '}{ad.master?.name}{ad.master?.city ? ` · ${ad.master.city}` : ''}
              {' · '}{ad.price > 0 ? `${ad.price.toLocaleString('ru-RU')} ₽` : 'Договорная'}
            </p>
          </div>
          <span className={`${badgeBase} bg-amber-50 text-amber-600`}>
            <Wrench size={10} /> Мастер
          </span>
        </div>
      );
    }

    if (row.kind === 'service') {
      const { domain, category, service, description } = row.result;
      const color = domain.bgClass.includes('#') ? domain.bgClass.replace('bg-[', '').replace(']', '') : '#666';
      return (
        <div key={row.id} {...common} className={`${rowBase} ${activeCls(i)} items-start`}>
          <div
            className="w-9 h-9 shrink-0 rounded-xl flex items-center justify-center text-white text-[15px] font-black"
            style={{ backgroundColor: color }}
          >
            {domain.brand.charAt(3)}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[15px] leading-snug truncate"><Highlight text={service} q={query} /></p>
            <p className="text-[12px] text-zinc-500 truncate">
              <Highlight text={description} q={query} />
              {category ? ` · ${category}` : ''}
            </p>
          </div>
          <span className={`${badgeBase} bg-zinc-100 text-zinc-600`}>{domain.brand}</span>
          <ChevronRight size={15} className="text-zinc-300 shrink-0 mt-1" />
        </div>
      );
    }

    if (row.kind === 'domain') {
      const d = row.domain;
      const color = d.bgClass.includes('#') ? d.bgClass.replace('bg-[', '').replace(']', '') : '#18181b';
      return (
        <div key={row.id} {...common} className={`${rowBase} ${activeCls(i)} items-start`}>
          <div
            className="w-9 h-9 shrink-0 rounded-xl flex items-center justify-center text-white text-[15px] font-black"
            style={{ backgroundColor: color }}
          >
            {d.brand.charAt(3)}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[15px] leading-snug truncate"><Highlight text={d.brand} q={query} /></p>
            <p className="text-[12px] text-zinc-500 truncate"><Highlight text={d.tagline} q={query} /></p>
          </div>
          <span className={`${badgeBase} bg-zinc-900 text-white`}>Весь сайт</span>
          <ChevronRight size={15} className="text-zinc-300 shrink-0 mt-1" />
        </div>
      );
    }

    return (
      <div key={row.id} {...common} className={`${rowBase} ${activeCls(i)} bg-zinc-50 border-t border-zinc-100/70`}>
        <Search size={15} className="text-zinc-400 shrink-0" />
        <span className="flex-1 min-w-0 truncate text-[15px] font-semibold text-zinc-700">Все услуги каталога</span>
        <ArrowRight size={14} className="text-zinc-400 shrink-0" />
      </div>
    );
  };

  return (
    <>
    <div ref={containerRef} className="relative w-full max-w-2xl mx-auto mb-3 sm:mb-4 px-2 sm:px-0">
      <div
        className={`relative flex items-center gap-2 sm:gap-3 rounded-[24px] border-2 bg-white/70 backdrop-blur-xl px-3 sm:px-5 py-3 sm:py-4 shadow-lg border-white/60 transition-all ${
          isOpen ? 'border-zinc-400 shadow-xl' : 'border-zinc-200'
        }`}
      >
        {/* «Назад» появляется, как только есть запрос — привычная логика из Google/Яндекса */}
        {hasQuery ? (
          <button
            type="button"
            onClick={goBack}
            aria-label="Назад — очистить запрос"
            className="-ml-1 p-1.5 rounded-full text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 transition-colors shrink-0"
          >
            <ArrowLeft size={18} />
          </button>
        ) : (
          <Search size={18} className="text-zinc-400 shrink-0" />
        )}
        {/* Кинетический плейсхолдер: буквы «слетаются» в слово при появлении
            и при смене города (anim-letter в globals.css) */}
        <div className="relative flex-1 min-w-0">
          <input
            ref={inputRef}
            type="text"
            value={query}
            role="combobox"
            aria-expanded={dropdownOpen}
            aria-controls="ss-listbox"
            aria-autocomplete="list"
            aria-activedescendant={dropdownOpen && rows[activeIndex] ? `ss-opt-${activeIndex}` : undefined}
            aria-label={`Поиск в ${cityName}`}
            onChange={(e) => {
              setQuery(e.target.value);
              setIsOpen(true);
              setAiSuggestion(null);
            }}
            onFocus={() => setIsOpen(true)}
            onKeyDown={handleKeyDown}
            placeholder=""
            className="w-full bg-transparent text-[16px] sm:text-[15px] font-medium text-zinc-900 placeholder:text-zinc-400 focus:outline-none min-w-0"
          />
          {!query && (
            <span
              key={cityName}
              aria-hidden
              className="pointer-events-none absolute inset-y-0 left-0 flex items-center text-[16px] sm:text-[15px] font-medium text-zinc-400"
            >
              {placeholderText.split('').map((ch, i) => (
                <span
                  key={i}
                  className="anim-letter"
                  style={{ animationDelay: `${i * 28}ms` }}
                >
                  {ch === ' ' ? ' ' : ch}
                </span>
              ))}
            </span>
          )}
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handlePhotoUpload}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className={`p-1.5 sm:p-2 rounded-lg sm:rounded-xl transition-all shrink-0 ${
            isAnalyzing
              ? 'bg-blue-100 text-blue-600'
              : 'hover:bg-zinc-100 text-zinc-400 hover:text-zinc-600'
          }`}
          title="Загрузить фото для AI-анализа"
        >
          {isAnalyzing ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <Camera size={16} />
          )}
        </button>
      </div>

      {photoPreview && (
        <div className="mt-3 flex items-center gap-2 sm:gap-3 px-4 sm:px-0">
          <div className="relative">
            <img
              src={photoPreview}
              alt="Загруженное фото"
              className="h-12 w-12 sm:h-16 sm:w-16 rounded-lg sm:rounded-xl object-cover border-2 border-zinc-200"
            />
            <button
              type="button"
              onClick={() => {
                setPhotoPreview(null);
                setAiSuggestion(null);
              }}
              className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-zinc-900 text-white flex items-center justify-center text-xs"
            >
              ×
            </button>
          </div>
          {isAnalyzing && (
            <div className="flex items-center gap-2 text-xs sm:text-sm text-blue-600">
              <Sparkles size={12} className="animate-pulse" />
              AI анализирует...
            </div>
          )}
          {aiSuggestion && !isAnalyzing && (
            <div className="flex items-center gap-2 text-xs sm:text-sm text-green-600">
              <Sparkles size={12} />
              {aiSuggestion}
            </div>
          )}
        </div>
      )}

      {dropdownOpen && (
        <div className="absolute top-full left-0 right-0 mt-2 rounded-[24px] bg-white/95 backdrop-blur-xl border border-white/70 shadow-[0_24px_64px_rgba(0,0,0,0.13)] overflow-hidden z-50 anim-pop">
          {/* Единая шапка раздела — как на главной: ← Назад + подпись,
              работает во всех состояниях (популярное, запрос, AI-анализ) */}
          <div className="flex items-center gap-2 border-b border-zinc-100/70 bg-white/60 px-3 py-2.5">
            <button
              type="button"
              onClick={() => {
                if (hasQuery || isAnalyzing || photoPreview) goBack();
                else { setIsOpen(false); inputRef.current?.blur(); }
              }}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-zinc-100 px-3 py-1.5 text-[12px] font-bold text-zinc-600 hover:bg-zinc-200 transition-colors"
            >
              <ArrowLeft size={13} /> Назад
            </button>
            <span className="min-w-0 truncate text-[11.5px] text-zinc-400">
              {hasQuery
                ? `${solutionsCount} ${pluralRu(solutionsCount, 'решение', 'решения', 'решений')} по запросу «${query}»`
                : isAnalyzing
                  ? 'AI анализ фото'
                  : 'Подсказки и популярное'}
            </span>
          </div>
          {isAnalyzing ? (
            <div className="p-6 sm:p-8 text-center">
              <div className="inline-flex items-center gap-2 sm:gap-3 text-blue-600">
                <Loader2 size={16} className="animate-spin" />
                <span className="text-xs sm:text-sm font-bold">AI анализирует фото...</span>
              </div>
              <p className="mt-2 text-xs text-zinc-500">
                Распознаём объект и подбираем решение
              </p>
            </div>
          ) : rows.length > 0 ? (
            <>
              <div
                ref={listRef}
                id="ss-listbox"
                role="listbox"
                aria-label="Подсказки поиска"
                style={{ maxHeight: listMaxH }}
                className="overflow-y-auto overscroll-contain py-1.5"
              >
                {aiSuggestion && (
                  <div className="mx-3 mb-1 rounded-xl bg-gradient-to-r from-blue-50 to-purple-50 px-3 py-2">
                    <div className="flex items-center gap-2">
                      <Sparkles size={12} className="text-blue-700" />
                      <span className="text-[11px] font-bold text-blue-700">AI рекомендация</span>
                    </div>
                    <p className="mt-0.5 text-[13px] text-zinc-700">{aiSuggestion}</p>
                  </div>
                )}
                {rows.map((row, i) => {
                  const header = sectionHeader(row, i);
                  return (
                    <div key={row.id} className={header && i > 0 ? 'border-t border-zinc-100/70' : ''}>
                      {header}
                      {renderRow(row, i)}
                    </div>
                  );
                })}
              </div>
            </>
          ) : hasQuery ? (
            <div className="p-6 sm:p-8 text-center">
              <p className="text-sm font-bold text-zinc-600">Ничего не найдено по запросу «{query}»</p>
              <p className="mt-1 text-xs text-zinc-500">Уточните формулировку или загрузите фото — AI подскажет услугу</p>
              <div className="mt-4 flex gap-2 justify-center">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 px-4 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-200 transition-colors"
                >
                  <Camera size={11} />
                  Загрузить фото
                </button>
                <button
                  type="button"
                  onClick={() => { setIsOpen(false); router.push('/#catalog'); }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 px-4 py-2 text-xs font-bold text-zinc-700 hover:bg-zinc-200 transition-colors"
                >
                  Каталог
                  <ArrowRight size={11} />
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </div>

      {/* Suggestions carousel */}
      {!query && !photoPreview && (
        <div className="px-4 sm:px-0 mt-3 mb-8">
          <div className="flex gap-2.5 overflow-x-auto snap-x snap-mandatory scrollbar-hide pb-1" style={{ scrollbarWidth: 'none' }}>
            {chips.map((s) => (
              <button
                key={`${s.query}-${s.text}`}
                type="button"
                onClick={() => handleQuickClick(s.query)}
                aria-label={`Подсказка: ${s.text}`}
                className="group relative w-[152px] h-[104px] shrink-0 snap-start rounded-[18px] overflow-hidden shadow-sm ring-1 ring-black/5 active:scale-[0.97] transition-transform duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
              >
                {s.img ? (
                  <img src={s.img} alt="" className="absolute inset-0 w-full h-full object-cover" loading="lazy" />
                ) : (
                  <div className="absolute inset-0 bg-gradient-to-br from-zinc-700 to-zinc-900" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/15 to-transparent" />
                <p className="absolute inset-x-3 bottom-2.5 text-left text-[13px] font-bold text-white leading-tight drop-shadow-sm">{s.text}</p>
                <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-white/25 backdrop-blur-sm flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                  <ArrowRight size={12} className="text-white" />
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
