'use client';

import { useCallback, useEffect, useState } from 'react';
import { Star, MapPin, ChevronLeft, ChevronRight, Loader2, ShieldCheck } from 'lucide-react';
import type { MasterAd } from '@/lib/master-ads';
import { formatExperience, nameDative } from '@/lib/master-ads';

type Review = {
  rating?: number;
  comment: string;
  created_at: string;
  resolved?: boolean;
};

type ProfileData = {
  master: {
    id: string;
    name: string;
    photo?: string;
    specialization?: string;
    experience?: string;
    city?: string;
    about?: string;
    rating?: number;
    reviews_count?: number;
    /** Пол из анкеты — для склонения имени в кнопке заявки */
    gender?: 'male' | 'female';
  };
  services: MasterAd[];
  works: string[];
  reviews: Review[];
};

interface MasterProfileModalProps {
  masterId: string;
  /** Имя мастера до загрузки — для заголовка и кнопки заявки */
  placeholderName?: string;
  /** Клиент выбрал услугу — родитель открывает штатный OrderModal */
  onOrderAd: (ad: MasterAd) => void;
  onClose: () => void;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: 'long', year: 'numeric' });
}

/** Аккаунт мастера в «Наши мастера»: анкета, фото работ (лайтбокс), услуги, отзывы */
export default function MasterProfileModal({ masterId, placeholderName, onOrderAd, onClose }: MasterProfileModalProps) {
  const [visible, setVisible] = useState(false);
  const [data, setData] = useState<ProfileData | null>(null);
  const [error, setError] = useState(false);
  const [lightbox, setLightbox] = useState<{ list: string[]; i: number } | null>(null);

  useEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/masters/profile?id=${encodeURIComponent(masterId)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('load'))))
      .then((json: ProfileData) => { if (!cancelled && json?.master) setData(json); })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [masterId]);

  const handleClose = useCallback(() => {
    setVisible(false);
    setTimeout(onClose, 300);
  }, [onClose]);

  const works = data?.works || [];
  const master = data?.master;
  const photo = master?.photo || '';
  // Полноэкранный просмотр: фото работ из шапки/сетки, аватар мастера — отдельный список
  const bannerList = works.length ? works : photo ? [photo] : [];
  const openBanner = () => { if (bannerList.length) setLightbox({ list: bannerList, i: 0 }); };
  const openPhoto = () => { if (photo) setLightbox({ list: [photo], i: 0 }); };

  const moveLightbox = useCallback((delta: number) => {
    setLightbox((lb) => {
      if (!lb || !lb.list.length) return lb;
      return { ...lb, i: (lb.i + delta + lb.list.length) % lb.list.length };
    });
  }, []);

  // Клавиатура: ←/→ листают галерею, Esc закрывает (сначала лайтбокс, потом профиль)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (lightbox !== null) {
        if (e.key === 'ArrowLeft') moveLightbox(-1);
        else if (e.key === 'ArrowRight') moveLightbox(1);
        else if (e.key === 'Escape') setLightbox(null);
        return;
      }
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox, moveLightbox, handleClose]);

  const name = master?.name || placeholderName || 'Мастер BroVerse';
  const rating = master?.rating;
  const reviewsCount = master?.reviews_count ?? 0;

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center">
      <div
        className={`absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity duration-300 ${visible ? 'opacity-100' : 'opacity-0'}`}
        onClick={handleClose}
      />
      <div
        className={`relative w-full sm:max-w-[420px] mx-4 bg-white rounded-t-[24px] sm:rounded-[24px] shadow-2xl overflow-hidden transition-all duration-300 ease-out max-h-[90vh] overflow-y-auto ${visible ? 'translate-y-0 opacity-100 scale-100' : 'translate-y-full sm:translate-y-8 opacity-0 scale-95'}`}
      >
        {/* Шапка: фото работ / аватар мастера — тап открывает полноэкранный просмотр */}
        <div
          className={`relative aspect-[16/9] overflow-hidden bg-zinc-100 ${bannerList.length ? 'cursor-pointer' : ''}`}
          role={bannerList.length ? 'button' : undefined}
          tabIndex={bannerList.length ? 0 : undefined}
          title={bannerList.length ? 'Открыть фото' : undefined}
          onClick={() => { if (bannerList.length) openBanner(); }}
          onKeyDown={(e) => { if (bannerList.length && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openBanner(); } }}
        >
          {(works[0] || photo) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={works[0] || photo} alt="" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-zinc-200">
              <span className="text-4xl font-black text-zinc-400">{name.charAt(0).toUpperCase()}</span>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent pointer-events-none" />
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); handleClose(); }}
            aria-label="Закрыть"
            className="absolute top-3 right-3 p-2 rounded-full bg-black/40 backdrop-blur-sm text-white hover:bg-black/60 transition-colors"
          >
            <span className="text-sm">✕</span>
          </button>
          <div className="absolute bottom-3 left-4 right-4 flex items-end gap-2.5">
            {works.length > 0 && photo && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); openPhoto(); }}
                title="Открыть фото мастера"
                aria-label="Фото мастера"
                className="w-12 h-12 rounded-full overflow-hidden bg-white/20 ring-2 ring-white/70 shrink-0 backdrop-blur-sm"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo} alt="" className="w-full h-full object-cover" />
              </button>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-black text-white leading-tight" style={{ textShadow: '0 2px 8px rgba(0,0,0,0.5)' }}>
                  {name}
                </h2>
                {typeof rating === 'number' ? (
                  <span className="flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-white/90 text-[11px] font-black text-amber-500 shrink-0">
                    <Star size={11} fill="currentColor" />{rating.toFixed(1)}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-white/90 text-[10px] font-bold text-zinc-500 shrink-0">Нет оценок</span>
                )}
              </div>
              <p className="text-[11px] text-white/85 mt-0.5 truncate">
                {[master?.specialization, master?.city].filter(Boolean).join(' · ') || 'Мастер BroVerse'}
              </p>
            </div>
          </div>
        </div>

        {error && (
          <div className="p-5 text-center">
            <p className="text-[13px] font-bold text-zinc-700">Не удалось загрузить профиль</p>
            <button type="button" onClick={handleClose} className="mt-3 px-5 py-2.5 rounded-full bg-zinc-900 text-white text-[13px] font-bold">
              Закрыть
            </button>
          </div>
        )}

        {!error && !data && (
          <div className="p-8 flex flex-col items-center gap-3">
            <Loader2 size={22} className="animate-spin text-zinc-400" />
            <p className="text-[12px] font-semibold text-zinc-400">Загружаем аккаунт мастера…</p>
          </div>
        )}

        {!error && data && (
          <>
            <div className="p-5 pb-28">
              {/* Анкета: чипсы + о себе */}
              <div className="flex flex-wrap gap-1.5 mb-3">
                {formatExperience(master?.experience) && (
                  <span className="px-2.5 py-1 rounded-full bg-[#F2F2F7] text-[11px] font-semibold text-zinc-600">Опыт: {formatExperience(master?.experience)}</span>
                )}
                {master?.city && (
                  <span className="px-2.5 py-1 rounded-full bg-[#F2F2F7] text-[11px] font-semibold text-zinc-600 inline-flex items-center gap-1">
                    <MapPin size={11} /> {master.city}
                  </span>
                )}
                <span className="px-2.5 py-1 rounded-full bg-[#F2F2F7] text-[11px] font-semibold text-zinc-600 inline-flex items-center gap-1">
                  <ShieldCheck size={11} className="text-emerald-600" /> Проверен BroVerse
                </span>
                {reviewsCount > 0 && (
                  <span className="px-2.5 py-1 rounded-full bg-[#F2F2F7] text-[11px] font-semibold text-zinc-600">
                    Отзывов: {reviewsCount}
                  </span>
                )}
              </div>
              {master?.about && (
                <p className="text-[13px] leading-relaxed text-zinc-600 mb-4">{master.about}</p>
              )}

              {/* Фото работ — полный просмотр по тапу */}
              <div className="mb-4">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[13px] font-black text-zinc-900">Фото работ</p>
                  <span className="text-[11px] font-semibold text-zinc-400">{works.length}</span>
                </div>
                {works.length === 0 ? (
                  <p className="text-[12px] text-zinc-400">Мастер ещё не добавил фото работ</p>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    {works.map((p, i) => (
                      <button
                        key={`${i}-${p.slice(0, 24)}`}
                        type="button"
                        onClick={() => setLightbox({ list: works, i })}
                        aria-label={`Фото работ ${i + 1}`}
                        className="relative aspect-square rounded-[14px] overflow-hidden bg-zinc-100 group"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p} alt="" loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                        <span className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-colors" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Услуги мастера */}
              <div className="mb-4">
                <p className="text-[13px] font-black text-zinc-900 mb-2">Услуги ({data.services.length})</p>
                <div className="space-y-2">
                  {data.services.map((ad) => (
                    <button
                      key={ad.id}
                      type="button"
                      onClick={() => onOrderAd(ad)}
                      className="w-full flex items-center gap-3 rounded-[16px] border border-zinc-100 bg-white p-2.5 text-left hover:border-zinc-200 hover:shadow-sm transition-all active:scale-[0.99]"
                    >
                      <span className="w-14 h-14 rounded-[12px] overflow-hidden bg-zinc-100 shrink-0 flex items-center justify-center">
                        {(ad.photos || [])[0] ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={(ad.photos || [])[0]} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-lg">{ad.brand}</span>
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-bold text-zinc-900 truncate">{ad.title}</span>
                        {ad.description && (
                          <span className="block text-[11px] text-zinc-500 truncate">{ad.description}</span>
                        )}
                      </span>
                      <span className="text-[13px] font-extrabold text-zinc-900 shrink-0">
                        {ad.price > 0 ? `от ${ad.price} ₽` : 'Цена по запросу'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Отзывы — только реальные, честный пустой стейт */}
              <div>
                <p className="text-[13px] font-black text-zinc-900 mb-2">Отзывы</p>
                {data.reviews.length === 0 ? (
                  <div className="rounded-[16px] bg-[#F2F2F7] p-4 text-center">
                    <p className="text-[12px] font-semibold text-zinc-500">Отзывов пока нет</p>
                    <p className="text-[11px] text-zinc-400 mt-1">Оставить отзыв можно после выполненного заказа</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {data.reviews.map((r, i) => (
                      <div key={`${i}-${r.created_at}`} className="rounded-[16px] border border-zinc-100 bg-white p-3.5">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <Star
                                key={n}
                                size={12}
                                className={typeof r.rating === 'number' && n <= r.rating ? 'text-amber-400' : 'text-zinc-200'}
                                fill={typeof r.rating === 'number' && n <= r.rating ? 'currentColor' : 'none'}
                              />
                            ))}
                          </span>
                          <span className="text-[10px] font-semibold text-zinc-400">{formatDate(r.created_at)}</span>
                        </div>
                        {r.comment && <p className="text-[12.5px] leading-snug text-zinc-600">{r.comment}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Кнопка заявки — имя мастера, как просил промт */}
            <div className="sticky bottom-0 bg-white border-t border-zinc-100 p-4">
              <button
                type="button"
                onClick={() => data.services[0] && onOrderAd(data.services[0])}
                disabled={!data.services.length}
                className="w-full py-3.5 rounded-2xl bg-zinc-900 text-white text-sm font-bold hover:bg-zinc-800 transition-all duration-200 active:scale-[0.98] disabled:opacity-40"
              >
                {data.services.length ? `Оставить заявку ${nameDative(name, master?.gender)}` : 'Услуги мастера на модерации'}
              </button>
            </div>
          </>
        )}
      </div>

      {/* Полноэкранный просмотр (фото работ, шапки или аватара) */}
      {lightbox && lightbox.list[lightbox.i] && (
        <div className="fixed inset-0 z-[120] bg-black/95 flex items-center justify-center" onClick={() => setLightbox(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={lightbox.list[lightbox.i]}
            alt={`Фото ${lightbox.i + 1}`}
            className="max-w-full max-h-[85vh] object-contain select-none"
            onClick={(e) => e.stopPropagation()}
          />
          <button
            type="button"
            aria-label="Закрыть"
            onClick={() => setLightbox(null)}
            className="absolute top-4 right-4 p-2.5 rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors"
          >
            <span className="text-sm">✕</span>
          </button>
          {lightbox.list.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Предыдущее фото"
                onClick={(e) => { e.stopPropagation(); moveLightbox(-1); }}
                className="absolute left-3 top-1/2 -translate-y-1/2 p-3 rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors"
              >
                <ChevronLeft size={22} />
              </button>
              <button
                type="button"
                aria-label="Следующее фото"
                onClick={(e) => { e.stopPropagation(); moveLightbox(1); }}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-3 rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors"
              >
                <ChevronRight size={22} />
              </button>
            </>
          )}
          <span className="absolute bottom-5 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-white/15 text-white text-[12px] font-bold">
            {lightbox.i + 1} / {lightbox.list.length}
          </span>
        </div>
      )}
    </div>
  );
}
