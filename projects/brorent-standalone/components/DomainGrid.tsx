'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import Header from '@/components/Header';
import WelcomeSplash from '@/components/WelcomeSplash';
import SmartSearch from '@/components/SmartSearch';
import OrderModal, { type OrderServiceItem } from '@/components/OrderModal';
import MasterProfileModal from '@/components/MasterProfileModal';
import RequestModal from '@/components/RequestModal';
import AssistWidget from '@/components/AssistWidget';
import CityMetaLine from '@/components/CityMetaLine';
import { ChevronRight, Shield, Star, Clock, CheckCircle2, Wrench, Phone, Sparkles } from 'lucide-react';
import { masterAdFallbackImage, formatExperience, nameDative, type MasterAd } from '@/lib/master-ads';
import { useCityId, masterInCity } from '@/lib/city';
import { useRegions } from '@/lib/use-regions';
import { GARDEN_CATEGORIES } from '@/data/garden-services';

/** Сырая услуга из /api/services и /api/catalog/* — поля приходят нестрогие */
type RawService = {
  name?: string;
  label?: string;
  desc?: string;
  description?: string;
  price?: string | number;
  domain?: string;
  brand?: string;
  color?: string;
  icon?: string;
  time?: string;
  image?: string;
};

/**
 * Аватары 6 брендов — в стиле app-иконок (iOS/Яндекс.Еда):
 * скруглённый квадрат с фирменным градиентом + белый глиф.
 */
const BRAND_GRADIENTS: Record<string, [string, string]> = {
  wash: ['#4285F4', '#1A73E8'],
  build: ['#EA4335', '#C5221F'],
  frame: ['#FBBC05', '#F29900'],
  move: ['#34A853', '#188038'],
  rent: ['#00BCD4', '#00838F'],
  garden: ['#16A34A', '#0E7A38'],
};

function BrandGlyph({ brand }: { brand: string }) {
  const common = { fill: 'none', stroke: '#fff', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (brand) {
    // Капля + искра — чистая вода, химчистка
    case 'wash':
      return (
        <g>
          <path d="M12 4.2c0 0-5.6 6.3-5.6 9.8a5.6 5.6 0 0 0 11.2 0c0-3.5-5.6-9.8-5.6-9.8z" fill="#fff" />
          <path d="M16.9 5.6l.55 1.35L18.8 7.5l-1.35.55-.55 1.35-.55-1.35L15 7.5l1.35-.55z" fill="#fff" />
        </g>
      );
    // Дом — ремонт квартиры под ключ
    case 'build':
      return (
        <g>
          <path d="M4.5 11.2 12 5.3l7.5 5.9v7.1a1.2 1.2 0 0 1-1.2 1.2H5.7a1.2 1.2 0 0 1-1.2-1.2z" {...common} />
          <path d="M9.8 19.5v-4.6h4.4v4.6" {...common} />
        </g>
      );
    // Смартфон — ремонт электроники
    case 'frame':
      return (
        <g>
          <rect x="7.2" y="3.4" width="9.6" height="17.2" rx="2.4" {...common} />
          <circle cx="12" cy="7.1" r="0.9" fill="#fff" />
          <path d="M9.7 17.6h4.6" {...common} />
        </g>
      );
    // Фургон — переезды и грузоперевозки
    case 'move':
      return (
        <g>
          <path d="M3.2 7.4h9.6v9.2H3.2z" {...common} />
          <path d="M12.8 10.4h3.4l3.1 3.2v3h-6.5" {...common} />
          <circle cx="7" cy="17.4" r="1.9" {...common} />
          <circle cx="16.4" cy="17.4" r="1.9" {...common} />
        </g>
      );
    // Ящик с инструментом — аренда
    case 'rent':
      return (
        <g>
          <path d="M9.4 6.6a2.6 2.6 0 0 1 5.2 0" {...common} />
          <rect x="3.8" y="7.2" width="16.4" height="3.6" rx="1.2" {...common} />
          <path d="M5.2 10.8v6.4a1.4 1.4 0 0 0 1.4 1.4h10.8a1.4 1.4 0 0 0 1.4-1.4v-6.4" {...common} />
          <path d="M10 13.6h4" {...common} />
        </g>
      );
    // Лист — озеленение и участок
    case 'garden':
      return (
        <g>
          <path d="M5.4 18.9C5.4 11.4 10.7 5.4 19.1 5.1c.3 8.4-4.6 13.8-13.7 13.8z" fill="#fff" />
          <path d="M6.2 18.4 14.6 9.7" stroke="#0E7A38" strokeWidth="1.4" strokeLinecap="round" />
        </g>
      );
    default:
      return null;
  }
}

function BrandLogo({ brand, size = 24 }: { brand: string; size?: number }) {
  const [c1, c2] = BRAND_GRADIENTS[brand] || ['#71717A', '#3F3F46'];
  const gid = `bl-grad-${brand}`;
  const hid = `bl-shine-${brand}`;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c1} />
          <stop offset="1" stopColor={c2} />
        </linearGradient>
        <linearGradient id={hid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.22" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="24" height="24" rx="6.5" fill={`url(#${gid})`} />
      <rect width="24" height="24" rx="6.5" fill={`url(#${hid})`} />
      <BrandGlyph brand={brand} />
    </svg>
  );
}

function BroVerseLogo({ className = '' }: { className?: string }) {
  return (<svg viewBox="0 0 40 40" fill="none" className={className}><rect width="40" height="40" rx="12" fill="#18181b" /><path d="M10 12h4l4 8 4-8h4v16h-3.5v-10l-4.5 8-4.5-8v10H10V12z" fill="#fff" /><circle cx="32" cy="14" r="3" fill="#34A853" /><circle cx="32" cy="14" r="1.5" fill="#fff" /></svg>);
}

type CategoryCard = {
  id: string;
  label: string;
  tagline: string;
  desc: string;
  color: string;
  bg: string;
  chips: string[];
  /** PNG-маскот бренда (вырезанный человек, прозрачный фон) — рисуется в правом нижнем углу карточки */
  mascot?: string;
  /** Готовая карточка-обложка (название и текст уже в снимке) — без текстового наложения */
  art?: string;
};

/** Версия обложек — бамп при замене PNG, чтобы Telegram WebView не отдавал кэш */
const ART_V = '20261120-1';

/** Гарантии и выгоды в карточке услуги — по брендам (честно, без хардкода «12 мес» для всех) */
const DOMAIN_PERKS: Record<string, string[]> = {
  wash: ['Выезд в удобное время', 'Сертифицированные средства', 'Фиксированная цена после осмотра'],
  build: ['Смета до начала работ', 'Гарантия на работы', 'Уборка после ремонта'],
  frame: ['Диагностика за 5 минут', 'Оригинальные детали', 'Гарантия на ремонт'],
  move: ['Цена фиксируется до подачи', 'Экипаж и машина', 'Сборка и разборка мебели'],
  rent: ['Диагностика перед выдачей', 'Замена при поломке', 'Доставка на объект'],
  garden: ['Работы по сезону', 'Убираем за собой', 'План согласуем заранее'],
  verse: ['Мастер проверен', 'Цена до выезда', 'Гарантия на работы'],
  default: ['Цена до выезда', 'Без скрытых доплат', 'Гарантия на работы'],
};

const CATEGORIES: CategoryCard[] = [
  { id: 'wash', label: 'BroWash', tagline: 'Диван как новый — за один визит', desc: 'Химчистка диванов, матрасов, ковров и салонов авто с выездом мастера', color: '#4285F4', bg: '#EBF3FF', chips: ['Выезд от 1 ч', 'Экостредства'], art: `/sites/browash.png?v=${ART_V}` },
  { id: 'build', label: 'BroBuild', tagline: 'Ремонт под ключ с фиксированной сметой', desc: 'Квартиры и дома: сантехника, электрика, отделка и бытовая техника', color: '#EA4335', bg: '#FDECEA', chips: ['Смета за 15 мин', 'Гарантия'], art: `/sites/brobuild.png?v=${ART_V}` },
  { id: 'frame', label: 'BroFrame', tagline: 'Электроника снова как новая', desc: 'Ремонт экранов смартфонов и ноутбуков, роботов и сетевого оборудования', color: '#FBBC05', bg: '#FEF7E0', chips: ['Диагностика за 5 мин', 'Оригинальные детали'], art: `/sites/broframe.png?v=${ART_V}` },
  { id: 'move', label: 'BroMove', tagline: 'Переезд без хлопот и сюрпризов', desc: 'Квартирные и офисные переезды, сборка мебели, грузоперевозки', color: '#34A853', bg: '#E8F5E9', chips: ['Подача от 1 ч', 'Экипаж 2+'], art: `/sites/bromove.png?v=${ART_V}` },
  { id: 'rent', label: 'BroRent', tagline: 'Инструмент напрокат — без покупки', desc: 'Профессиональный инструмент и техника посуточно, с доставкой на объект', color: '#00BCD4', bg: '#E0F7FA', chips: ['Посуточно', 'Доставка'], art: `/sites/brorent.png?v=${ART_V}` },
  { id: 'garden', label: 'BroGarden', tagline: 'Участок в порядке круглый год', desc: 'Озеленение, стрижка газонов и уборка снега — одна бригада на весь сезон', color: '#16A34A', bg: '#E7F6EC', chips: ['Выезд в день обращения', 'Под ключ'], art: `/sites/brogarden.png?v=${ART_V}` },
];

const TRUST_ITEMS = [
  { icon: Shield, label: 'Мастера проверены', desc: 'Паспорт, отзывы и опыт — модерация до публикации', color: '#34A853' },
  { icon: Star, label: 'Реальные отзывы', desc: 'Оценки только по завершённым заказам', color: '#FBBC05' },
  { icon: Clock, label: 'Удобное окно выезда', desc: 'Время приезда подтверждаем при принятии заявки', color: '#4285F4' },
  { icon: CheckCircle2, label: 'Гарантия на работы', desc: 'Фиксируем в заказе — документы по запросу', color: '#EA4335' },
];

const HOW_IT_WORKS = [
  { num: '01', title: 'Опишите задачу', desc: 'Словом или фото — поймём суть и подберём услугу', chips: ['Разбор за 5 минут', 'Цена до выезда'], color: '#4285F4', bg: '#EBF3FF' },
  { num: '02', title: 'Свяжемся за 5–15 минут', desc: 'Уточним детали и назовём точную стоимость и время', chips: ['Выезд по согласованию', 'Без скрытых доплат'], color: '#EA4335', bg: '#FDECEA' },
  { num: '03', title: 'Мастер выполнит работу', desc: 'Приедет в согласованное окно и сделает аккуратно', chips: ['Фотоотчёт после работ', 'Сроки фиксируем'], color: '#FBBC05', bg: '#FEF7E0' },
  { num: '04', title: 'Принимайте и платите', desc: 'Проверьте результат — оплата только после приёмки', chips: ['Оплата после работы', 'Гарантия на работы'], color: '#34A853', bg: '#E8F5E9' },
];

function ServiceDetailModal({ service, onOrder, onClose, onOpenProfile }: { service: OrderServiceItem; onOrder: () => void; onClose: () => void; onOpenProfile?: () => void }) {
  const [visible, setVisible] = useState(false);
  const gallery = (service.photos || []).filter(Boolean);
  const [photoIdx, setPhotoIdx] = useState(0);
  const mainPhoto = gallery[photoIdx] || service.image;
  useEffect(() => { requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true))); }, []);
  const handleClose = useCallback(() => { setVisible(false); setTimeout(onClose, 300); }, [onClose]);
  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center">
      <div className={`absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity duration-300 ${visible ? 'opacity-100' : 'opacity-0'}`} onClick={handleClose} />
      <div className={`relative w-full sm:max-w-[420px] mx-4 bg-white rounded-t-[24px] sm:rounded-[24px] shadow-2xl overflow-hidden transition-all duration-300 ease-out max-h-[90vh] overflow-y-auto ${visible ? 'translate-y-0 opacity-100 scale-100' : 'translate-y-full sm:translate-y-8 opacity-0 scale-95'}`}>
        <div className="relative aspect-[16/10] overflow-hidden bg-zinc-100">
          <img src={mainPhoto} alt={service.name} className="w-full h-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
          <button type="button" onClick={handleClose} className="absolute top-3 right-3 p-2 rounded-full bg-black/40 backdrop-blur-sm text-white hover:bg-black/60 transition-colors"><span className="text-sm">✕</span></button>
          {gallery.length > 1 && (
            <div className="absolute bottom-3 right-3 flex gap-1.5">
              {gallery.map((p, i) => (
                <button
                  key={`${i}-${p.slice(0, 16)}`}
                  type="button"
                  onClick={() => setPhotoIdx(i)}
                  aria-label={`Фото ${i + 1}`}
                  className={`h-8 w-8 overflow-hidden rounded-md border-2 transition-all ${i === photoIdx ? 'border-white scale-105' : 'border-white/40 opacity-70'}`}
                >
                  <img src={p} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
          <div className="absolute bottom-3 left-3 right-3" style={gallery.length > 1 ? { paddingRight: '7rem' } : undefined}>
            <span className="inline-block px-2.5 py-1 rounded-full bg-black/40 backdrop-blur-sm text-[10px] font-bold text-white mb-2">{service.brand} • {service.time}</span>
            <h2 className="text-lg font-black text-white leading-tight" style={{ textShadow: '0 2px 8px rgba(0,0,0,0.5)' }}>{service.name}</h2>
          </div>
        </div>
        <div className="p-5">
          {service.isMaster && service.masterName && (
            <div className="mb-4 rounded-[18px] bg-[#F2F2F7] p-3.5">
              <div className="flex items-center gap-3">
                {/* Аватар мастера — тап открывает профиль (фото работ, услуги, отзывы) */}
                {onOpenProfile ? (
                  <button
                    type="button"
                    onClick={onOpenProfile}
                    title="Открыть профиль мастера"
                    aria-label="Открыть профиль мастера"
                    className="w-12 h-12 rounded-full bg-white overflow-hidden flex items-center justify-center shrink-0 shadow-sm ring-2 ring-transparent hover:ring-[#00BCD4] transition-all cursor-pointer"
                  >
                    {service.masterProfile?.photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={service.masterProfile.photo} alt={service.masterName} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-lg font-black text-zinc-500">{service.masterName.charAt(0).toUpperCase()}</span>
                    )}
                  </button>
                ) : (
                  <span className="w-12 h-12 rounded-full bg-white overflow-hidden flex items-center justify-center shrink-0 shadow-sm">
                    {service.masterProfile?.photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={service.masterProfile.photo} alt={service.masterName} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-lg font-black text-zinc-500">{service.masterName.charAt(0).toUpperCase()}</span>
                    )}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="text-[15px] font-bold text-zinc-900 truncate">{service.masterName}</p>
                    {typeof service.masterProfile?.rating === 'number' ? (
                      <span className="flex items-center gap-0.5 text-[11px] font-bold text-amber-500 shrink-0">
                        <Star size={11} fill="currentColor" />{service.masterProfile.rating.toFixed(1)}
                        {service.masterProfile.reviewsCount ? (
                          <span className="text-zinc-400 font-semibold">· {service.masterProfile.reviewsCount} отз.</span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold text-zinc-400 shrink-0">Нет оценок</span>
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-500 truncate">
                    {[service.masterProfile?.specialization, service.masterProfile?.city].filter(Boolean).join(' · ') || 'Мастер BroVerse'}
                  </p>
                </div>
                {service.masterPhone && (
                  <a href={`tel:${service.masterPhone}`} className="shrink-0 flex items-center gap-1.5 rounded-full bg-white px-3 py-2 text-[12px] font-bold text-zinc-900 shadow-sm active:bg-zinc-100">
                    <Phone size={13} /> Позвонить
                  </a>
                )}
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {service.directionLabel && (
                  <span className="px-2.5 py-1 rounded-full bg-white text-[11px] font-semibold text-zinc-700">📌 {service.directionLabel}</span>
                )}
                {service.masterProfile?.experience && (
                  <span className="px-2.5 py-1 rounded-full bg-white text-[11px] font-semibold text-zinc-600">Опыт: {formatExperience(service.masterProfile.experience)}</span>
                )}
                {service.masterProfile?.city && (
                  <span className="px-2.5 py-1 rounded-full bg-white text-[11px] font-semibold text-zinc-600">{service.masterProfile.city}</span>
                )}
                <span className="px-2.5 py-1 rounded-full bg-white text-[11px] font-semibold text-zinc-600">Проверен BroVerse</span>
              </div>
              {onOpenProfile && service.isMaster && service.masterId && (
                <button
                  type="button"
                  onClick={onOpenProfile}
                  className="mt-2.5 w-full py-2.5 rounded-xl bg-white border border-zinc-200 text-[12px] font-bold text-zinc-900 hover:bg-zinc-50 active:bg-zinc-100 transition-colors"
                >
                  Профиль мастера и фото работ →
                </button>
              )}
              {service.masterProfile?.about && (
                <p className="mt-2 text-[12px] leading-relaxed text-zinc-600">{service.masterProfile.about}</p>
              )}
            </div>
          )}
          <div className="flex items-center justify-between mb-4">
            <span className="text-xl font-black text-zinc-900">от {service.price} ₽</span>
            <div className="flex items-center gap-1.5 text-[11px] text-zinc-400"><Clock size={12} />{service.time}</div>
          </div>
          <p className="text-sm text-zinc-600 leading-relaxed mb-5">{service.desc}. Цена и время подтверждаем до выезда — без скрытых доплат.</p>
          <div className="space-y-2.5 mb-6">
            {(DOMAIN_PERKS[service.domain] || DOMAIN_PERKS.default).map((perk) => (
              <div key={perk} className="flex items-center gap-2.5"><CheckCircle2 size={14} className="text-emerald-500 shrink-0" /><span className="text-[13px] text-zinc-600">{perk}</span></div>
            ))}
          </div>
        </div>
        <div className="sticky bottom-0 bg-white border-t border-zinc-100 p-4 space-y-2">
          {service.isMaster && service.masterName ? (
            /* У мастера — одна кнопка с именем в дательном падеже (по полу из анкеты) */
            <button type="button" onClick={() => { handleClose(); setTimeout(onOrder, 300); }} className="w-full py-3.5 rounded-2xl bg-zinc-900 text-white text-sm font-bold hover:bg-zinc-800 transition-all duration-200 active:scale-[0.98]">
              Оставить заявку {nameDative(service.masterName, service.masterProfile?.gender)}
            </button>
          ) : (
            <button type="button" onClick={() => { handleClose(); setTimeout(onOrder, 300); }} className="w-full py-3.5 rounded-2xl bg-zinc-900 text-white text-sm font-bold hover:bg-zinc-800 transition-all duration-200 active:scale-[0.98]">
              Заказать от {service.price} ₽
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function adToOrderItem(ad: MasterAd): OrderServiceItem {
  const photos = (ad.photos || []).filter(Boolean);
  return {
    name: ad.title,
    desc: ad.description || `Услуга мастера ${ad.master.name}`.trim(),
    price: String(ad.price || 0),
    domain: ad.domain || 'wash',
    brand: ad.brand,
    color: ad.color,
    icon: '🛠️',
    time: 'Мастер',
    image: photos[0] || masterAdFallbackImage(ad.domain),
    photos,
    isMaster: true,
    masterId: ad.master.id,
    masterName: ad.master.name,
    masterPhone: ad.master.phone || ad.phone,
    adId: ad.id,
    directionLabel: ad.directionLabel,
    masterProfile: {
      photo: ad.master.photo,
      city: ad.master.city,
      experience: ad.master.experience,
      specialization: ad.master.specialization,
      about: ad.master.about,
      rating: ad.master.rating,
      reviewsCount: ad.master.reviews_count ?? 0,
      gender: ad.master.gender,
    },
  };
}

export default function DomainGrid() {
  const [selectedService, setSelectedService] = useState<OrderServiceItem | null>(null);
  const [detailService, setDetailService] = useState<OrderServiceItem | null>(null);
  const [showRequest, setShowRequest] = useState(false);
  /** Открытый аккаунт мастера (профиль + фото работ) */
  const [profileMaster, setProfileMaster] = useState<{ id: string; name: string } | null>(null);
  const [filter, setFilter] = useState<string>('all');
  const [services, setServices] = useState<OrderServiceItem[]>([]);
  const [garden, setGarden] = useState<OrderServiceItem[]>([]);
  const [masters, setMasters] = useState<MasterAd[]>([]);
  const [homeOrder, setHomeOrder] = useState<string[]>([]);
  /** Запрос поиска поднят сюда — его можно задать из виджета города */
  const [query, setQuery] = useState('');
  const [cityId] = useCityId();
  const { regions } = useRegions();
  const region = regions.find((r) => r.id === cityId) || regions[0];

  // Порядок услуг на главной (выставляется в админке → «Зеркало» → «Как видит клиент»)
  useEffect(() => {
    fetch('/api/home-order')
      .then((r) => r.json())
      .then((d) => { if (Array.isArray(d?.order) && d.order.length) setHomeOrder(d.order); })
      .catch(() => {});
  }, []);

  // Правки карточек 6 разделов (тексты + фото из админки → «Зеркало» → «Карточки разделов»)
  const [sections, setSections] = useState<Record<string, { label?: string; tagline?: string; desc?: string; chips?: string[]; image?: string }>>({});
  useEffect(() => {
    fetch('/api/home-sections')
      .then((r) => r.json())
      .then((d) => { if (d && typeof d === 'object' && !Array.isArray(d)) setSections(d); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch('/api/services')
      .then(r => r.json())
      .then((data: RawService[]) => {
        if (Array.isArray(data) && data.length > 0) {
          const mapped: OrderServiceItem[] = data.map((s) => ({
            name: s.name || s.label || '',
            desc: s.desc || s.description || '',
            price: String(s.price || '0'),
            domain: s.domain || 'wash',
            brand: s.brand || '',
            color: s.color || CATEGORIES.find(c => c.id === (s.domain || 'wash'))?.color || '#4285F4',
            icon: s.icon || '📋',
            time: s.time || '1 ч',
            image: s.image || `/hero/${s.domain || 'wash'}-hero.jpg`,
          }));
          setServices(mapped);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch('/api/masters/ads')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data)) setMasters(data as MasterAd[]);
      })
      .catch(() => {});
  }, []);

  // Услуги сайта BroGarden (каталог бренда, merged с правками /admin)
  useEffect(() => {
    fetch('/api/catalog/garden')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const list = Array.isArray(data?.services) ? data.services : Array.isArray(data) ? data : [];
        if (!list.length) return;
        const emojiByName = new Map<string, string>();
        for (const cat of GARDEN_CATEGORIES) {
          for (const s of cat.services) emojiByName.set(s.name, cat.emoji);
        }
        setGarden(list.map((s: RawService) => ({
          name: s.name || '',
          desc: s.desc || '',
          price: String(s.price || '0'),
          domain: 'garden',
          brand: 'BroGarden',
          color: '#16A34A',
          icon: emojiByName.get(s.name || '') || '🌿',
          time: s.time || '1 ч',
          image: s.image || '/hero/garden-hero.svg',
        })));
      })
      .catch(() => {});
  }, []);

  const catalogServices = useMemo(() => {
    // garden — из каталога бренда; убираем дубли по имени, если уже есть в /api/services
    const seen = new Set(services.map((s) => `${s.domain}:${s.name.toLowerCase()}`));
    const list = [...services, ...garden.filter((g) => !seen.has(`garden:${g.name.toLowerCase()}`))];
    if (!homeOrder.length) return list;
    // Применяем порядок главной, выставленный в админке («Зеркало» → «Как видит клиент»)
    const pos = new Map(homeOrder.map((n, i) => [n, i]));
    return list
      .map((s, i) => ({ s, i }))
      .sort((a, b) => {
        const pa = pos.has(a.s.name) ? pos.get(a.s.name)! : homeOrder.length + a.i;
        const pb = pos.has(b.s.name) ? pos.get(b.s.name)! : homeOrder.length + b.i;
        return pa - pb;
      })
      .map((x) => x.s);
  }, [services, garden, homeOrder]);
  const masterItems = useMemo(() => {
    const items = masters.map(adToOrderItem);
    if (!region) return items;
    // Мастера выбранного города — первыми, остальные готовы к выезду
    const local = items.filter((i) => masterInCity(i.masterProfile?.city, region.name, region.id));
    const others = items.filter((i) => !masterInCity(i.masterProfile?.city, region.name, region.id));
    return [...local, ...others];
  }, [masters, region]);
  const allItems = useMemo(() => [...catalogServices, ...masterItems], [catalogServices, masterItems]);

  /** Карточки 6 разделов с учётом правок из админки (тексты + фото) */
  const categories = useMemo(() => CATEGORIES.map((c) => {
    const e = sections[c.id] || {};
    return {
      ...c,
      label: (e.label || '').trim() || c.label,
      tagline: (e.tagline || '').trim() || c.tagline,
      desc: (e.desc || '').trim() || c.desc,
      chips: e.chips && e.chips.length ? e.chips : c.chips,
      image: (e.image || '').trim(),
    };
  }), [sections]);

  const filteredServices = filter === 'all'
    ? allItems
    : filter === 'masters'
      ? masterItems
      : allItems.filter((s) => s.domain === filter);

  return (
    <div className="min-h-screen bg-[#F2F2F7]">
      {/* Приветственный сплэш при входе на главную — логотип как у мастеров */}
      <WelcomeSplash />
      <Header />
      <SmartSearch query={query} onQueryChange={setQuery} onMasterAdClick={(ad) => setSelectedService(adToOrderItem(ad))} />

      <main className="max-w-[1600px] mx-auto px-2 md:px-3 pb-28">

        {/* Дата, время и смена города — под каруселью подсказок */}
        <CityMetaLine />

        {/* Category Grid — карточки 6 брендов (8pt-сетка: gap 12/16, паддинг 16/20) */}
        <section className="mb-3 md:mb-4">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-1.5 md:gap-2">
            {categories.map((card) => (
              card.image ? (
                /* Фото-карточка: снимок на всё окно, описание поверх (правится в админке) */
                <Link
                  key={card.id}
                  href={`/services/${card.id}`}
                  className="group relative flex flex-col rounded-[16px] border border-white/50 shadow-sm overflow-hidden transition-all duration-300 hover:shadow-xl hover:z-10 hover:scale-[1.02] active:scale-[0.97] cursor-pointer aspect-square"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={card.image}
                    alt={card.label}
                    loading="lazy"
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/5" />
                  <span className="absolute top-0 left-0 right-0 h-1.5" style={{ background: card.color }} />
                  <div className="relative flex h-full flex-col p-4 md:p-5 text-white">
                    <span className="self-start px-2.5 py-1 rounded-full text-[11px] font-black" style={{ backgroundColor: card.color }}>
                      {card.label}
                    </span>
                    <span className="text-[15px] font-black leading-snug mt-2">{card.tagline}</span>
                    <span className="text-[12.5px] leading-snug mt-1 line-clamp-2 text-white/75">{card.desc}</span>
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {card.chips.map((chip) => (
                        <span key={chip} className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white/15 border border-white/25 backdrop-blur-sm">
                          {chip}
                        </span>
                      ))}
                    </div>
                    <span className="mt-auto pt-3 inline-flex items-center gap-1 text-[13px] font-bold text-white">
                      Смотреть
                      <ChevronRight size={13} className="transition-transform duration-300 group-hover:translate-x-1" />
                    </span>
                  </div>
                </Link>
              ) : card.art ? (
                /* Готовая карточка-обложка: название и текст уже в снимке, наложение не нужно */
                <Link
                  key={card.id}
                  href={`/services/${card.id}`}
                  className="group relative block aspect-square rounded-[16px] border border-white/50 shadow-sm overflow-hidden transition-all duration-300 hover:shadow-xl hover:z-10 hover:scale-[1.02] active:scale-[0.97] cursor-pointer"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={card.art}
                    alt={`${card.label} — ${card.tagline}`}
                    loading="lazy"
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                </Link>
              ) : card.mascot ? (
                /* Карточка-маскот: вырезанный человек в фирменном худи справа, текст слева */
                <Link
                  key={card.id}
                  href={`/services/${card.id}`}
                  className="group relative col-span-2 flex min-h-[190px] overflow-hidden rounded-[16px] md:col-span-1 md:min-h-[220px] border border-white/50 shadow-sm transition-all duration-300 hover:shadow-xl hover:z-10 hover:scale-[1.02] active:scale-[0.97] cursor-pointer"
                  style={{ background: `linear-gradient(160deg, #fff 45%, ${card.bg})` }}
                >
                  <span
                    className="pointer-events-none absolute -top-10 -right-10 w-32 h-32 rounded-full blur-2xl opacity-40 group-hover:opacity-60 group-hover:scale-110 transition-all duration-500"
                    style={{ background: card.color }}
                  />

                  {/* Текст слева */}
                  <div className="relative flex min-w-0 flex-1 flex-col p-4 md:p-5">
                    <span className="self-start px-2.5 py-1 rounded-full text-[11px] font-black text-white" style={{ backgroundColor: card.color }}>
                      {card.label}
                    </span>
                    <span className="text-[14px] font-black text-zinc-900 mt-2 leading-snug line-clamp-2">{card.tagline}</span>
                    <span className="text-[12.5px] text-zinc-500 mt-1.5 leading-snug line-clamp-2">{card.desc}</span>
                    <div className="flex flex-wrap gap-1.5 mt-2.5">
                      {card.chips.map((chip) => (
                        <span
                          key={chip}
                          className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white/90 border"
                          style={{ color: card.color, borderColor: `${card.color}33` }}
                        >
                          {chip}
                        </span>
                      ))}
                    </div>
                    <span className="mt-auto pt-3 inline-flex items-center gap-1 text-[13px] font-bold text-zinc-900">
                      Смотреть
                      <ChevronRight
                        size={13}
                        className="transition-transform duration-300 group-hover:translate-x-1"
                        style={{ color: card.color }}
                      />
                    </span>
                  </div>

                  {/* Маскот бренда — стоит на дне карточки справа */}
                  <div className="relative w-[38%] shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={card.mascot}
                      alt=""
                      aria-hidden
                      loading="lazy"
                      className="pointer-events-none absolute bottom-0 left-1/2 h-full w-auto max-w-none -translate-x-1/2 object-contain object-bottom transition-transform duration-500 group-hover:scale-105"
                    />
                  </div>
                </Link>
              ) : (
              <Link
                key={card.id}
                href={`/services/${card.id}`}
                className="group relative flex flex-col p-4 md:p-5 rounded-[16px] border border-white/50 shadow-sm overflow-hidden transition-all duration-300 hover:shadow-xl hover:z-10 hover:scale-[1.02] active:scale-[0.97] cursor-pointer"
                style={{ background: `linear-gradient(160deg, #fff 45%, ${card.bg})` }}
              >
                {/* Цветовое пятно бренда в углу */}
                <span
                  className="pointer-events-none absolute -top-10 -right-10 w-32 h-32 rounded-full blur-2xl opacity-40 group-hover:opacity-60 group-hover:scale-110 transition-all duration-500"
                  style={{ background: card.color }}
                />

                {/* Аватар бренда */}
                <div
                  className="relative mb-3 w-11 h-11 flex items-center justify-center transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3"
                >
                  <BrandLogo brand={card.id} size={44} />
                </div>

                <span className="relative text-sm font-black tracking-tight" style={{ color: card.color }}>
                  {card.label}
                </span>
                <span className="relative text-[14px] font-bold text-zinc-900 mt-0.5 leading-snug">{card.tagline}</span>
                <span className="relative text-[12.5px] text-zinc-500 mt-1.5 leading-snug line-clamp-2">{card.desc}</span>

                {/* Чипсы */}
                <div className="relative flex flex-wrap gap-1.5 mt-2.5">
                  {card.chips.map((chip) => (
                    <span
                      key={chip}
                      className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white/90 border"
                      style={{ color: card.color, borderColor: `${card.color}33` }}
                    >
                      {chip}
                    </span>
                  ))}
                </div>

                  {/* Переход */}
                  <span className="relative mt-auto pt-3 inline-flex items-center gap-1 text-[13px] font-bold text-zinc-900">
                    Смотреть
                    <ChevronRight
                      size={13}
                      className="transition-transform duration-300 group-hover:translate-x-1"
                      style={{ color: card.color }}
                    />
                  </span>
                </Link>
              )
            ))}
          </div>
        </section>

        {/* Реклама под 6 сайтами — 4 отдельные карточки в общем стеклянном окне (как «Как это работает») */}
        <section className="mb-3 md:mb-4">
          <div className="rounded-[24px] bg-white/60 backdrop-blur-md border border-white/20 shadow-sm p-2.5 md:p-3">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5 md:gap-2">
              {TRUST_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.label}
                    className="group rounded-[16px] bg-white/90 border border-zinc-100 shadow-sm p-2.5 transition-all duration-300 hover:shadow-lg hover:-translate-y-0.5"
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <div
                        className="w-7 h-7 rounded-lg bg-zinc-900 flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-110"
                      >
                        <Icon size={13} strokeWidth={2.2} className="text-white" />
                      </div>
                      <p className="text-[11.5px] font-bold text-zinc-900 leading-tight">{item.label}</p>
                    </div>
                    <p className="text-[10px] text-zinc-500 leading-snug">{item.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* All Services */}
        <section id="catalog" className="mb-3 md:mb-4 scroll-mt-24">
          <h2 className="text-lg font-extrabold text-zinc-900 mb-4">Все услуги BroVerse</h2>

          {/* Filter pills */}
          <div className="flex gap-2 overflow-x-auto pb-1 mb-4 scrollbar-hide">
            <button type="button" onClick={() => setFilter('all')} className={`flex-shrink-0 px-4 py-2 rounded-full text-[13px] font-semibold transition-all duration-200 ${filter === 'all' ? 'bg-zinc-900 text-white shadow-md' : 'bg-white/80 text-zinc-600 hover:bg-white'}`}>Все</button>
            <button
              type="button"
              onClick={() => setFilter(filter === 'masters' ? 'all' : 'masters')}
              className={`flex-shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-semibold transition-all duration-200 ${filter === 'masters' ? 'bg-zinc-900 text-white shadow-md' : 'bg-white/80 text-zinc-600 hover:bg-white'}`}
            >
              <Wrench size={13} />Наши мастера
            </button>
            {categories.map((cat) => {
              return (
                <button key={cat.id} type="button" onClick={() => setFilter(filter === cat.id ? 'all' : cat.id)} className={`flex-shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-semibold transition-all duration-200 ${filter === cat.id ? 'text-white shadow-md' : 'hover:opacity-80'}`} style={{ backgroundColor: filter === cat.id ? cat.color : cat.bg, color: filter === cat.id ? '#fff' : cat.color }}>
                  <BrandLogo brand={cat.id} size={16} />{cat.label}
                </button>
              );
            })}
            <Link
              href="/masters"
              className="flex-shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-semibold transition-all duration-200 bg-[#EA4335] text-white shadow-md hover:opacity-90"
            >
              <Wrench size={13} /> Стать мастером
            </Link>
          </div>

          {/* Service cards grid */}
          {filteredServices.length === 0 ? (
            <div className="rounded-[20px] border border-dashed border-zinc-300 bg-white/60 p-8 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100">
                <Wrench size={20} className="text-zinc-400" />
              </div>
              <p className="text-sm font-bold text-zinc-700">
                {filter === 'masters' ? 'Услуги мастеров появятся здесь после модерации' : 'В этом разделе пока нет услуг'}
              </p>
              <p className="mt-1 text-xs text-zinc-400">
                {filter === 'masters' ? 'Мастеры добавляют услуги в кабинете — BroVerse проверяет и публикует' : 'Попробуйте другой раздел'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-1.5 md:gap-2">
            {filteredServices.map((service) => (
              <button
                key={`${service.isMaster ? 'm' : 'c'}-${service.adId || service.name}`}
                type="button"
                onClick={() => setDetailService(service)}
                className="group relative text-left rounded-[16px] border border-white/20 overflow-hidden hover:shadow-xl hover:-translate-y-1 transition-all duration-300 bg-white/80 backdrop-blur-md"
              >
                {/* У карточек мастеров фото крупнее (4/3) — работы видно лучше */}
                <div className={`relative overflow-hidden bg-zinc-100 ${service.isMaster ? 'aspect-[4/3]' : 'aspect-[16/10]'}`}>
                  <img src={service.image} alt={service.name} loading="lazy" className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/30 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                  <span className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full bg-black/50 backdrop-blur-sm text-[11px] font-semibold text-white">{service.brand}</span>
                  {service.isMaster && (service.photos || []).length > 1 && (
                    <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full bg-black/50 backdrop-blur-sm text-[10px] font-semibold text-white">
                      Фото {(service.photos || []).length}
                    </span>
                  )}
                  {service.isMaster ? (
                    <span className="absolute bottom-2.5 left-2.5 flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/90 backdrop-blur-sm text-[11px] font-semibold text-zinc-900">
                      <Wrench size={11} className="text-zinc-500" /> Мастер{service.directionLabel ? ` · ${service.directionLabel}` : ''}
                    </span>
                  ) : (
                    <span className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-full bg-black/50 backdrop-blur-sm text-[11px] font-semibold text-white">{service.time}</span>
                  )}
                </div>
                <div className="p-3">
                  <p className="text-sm font-semibold text-zinc-900 group-hover:text-zinc-950 transition-colors leading-snug line-clamp-1">{service.name}</p>
                  <p className="text-xs text-zinc-500 mt-1 line-clamp-1">{service.desc}</p>
                  {service.isMaster && service.masterName && (
                    <span
                      role="button"
                      tabIndex={0}
                      title="Открыть профиль мастера"
                      aria-label={`Профиль мастера ${service.masterName}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (service.masterId) setProfileMaster({ id: service.masterId, name: service.masterName || '' });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          if (service.masterId) setProfileMaster({ id: service.masterId, name: service.masterName || '' });
                        }
                      }}
                      className="group/profile flex w-full items-center gap-1.5 mt-2 cursor-pointer rounded-lg -mx-1 px-1 py-0.5 hover:bg-zinc-50 transition-colors"
                    >
                      <span className="w-5 h-5 rounded-full bg-zinc-100 overflow-hidden flex items-center justify-center shrink-0">
                        {service.masterProfile?.photo ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={service.masterProfile.photo} alt={service.masterName} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-[9px] font-bold text-zinc-500">{service.masterName.charAt(0).toUpperCase()}</span>
                        )}
                      </span>
                      <span className="min-w-0 flex-1 text-xs font-medium text-zinc-600 truncate">{service.masterName}</span>
                      {typeof service.masterProfile?.rating === 'number' && (
                        <span className="flex items-center gap-0.5 text-[11px] font-bold text-amber-500 shrink-0">
                          <Star size={11} fill="currentColor" />{service.masterProfile.rating.toFixed(1)}
                        </span>
                      )}
                      <ChevronRight size={13} className="text-zinc-300 group-hover/profile:text-zinc-600 group-hover/profile:translate-x-0.5 transition-all shrink-0" />
                    </span>
                  )}
                  <div className="flex items-center justify-between mt-2.5">
                    <span className="text-[15px] font-extrabold text-zinc-900">от {service.price} ₽</span>
                    <span className="text-xs font-medium text-zinc-500 group-hover:text-zinc-700 transition-colors">Заказать →</span>
                  </div>
                </div>
              </button>
            ))}
            </div>
          )}
        </section>

        {/* How it works — шапка и 4 карточки в общем стеклянном окне */}
        <section className="mb-3 md:mb-4">
          <div className="rounded-[24px] bg-white/60 backdrop-blur-md border border-white/20 shadow-sm p-2.5 md:p-3">
            {/* Шапка в оформлении карточки */}
            <div className="rounded-[16px] bg-white/90 border border-zinc-100 shadow-sm px-4 py-3 flex items-center gap-3 mb-1.5">
              <div className="w-9 h-9 rounded-lg bg-zinc-900 flex items-center justify-center shrink-0">
                <Sparkles size={16} className="text-white" />
              </div>
              <div>
                <h2 className="text-[15px] font-bold text-zinc-900 leading-tight">Как это работает</h2>
                <p className="text-[12px] text-zinc-500 mt-0.5">Опишите задачу — остальное возьмём на себя</p>
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5 md:gap-2">
              {HOW_IT_WORKS.map((step) => (
                <div
                  key={step.num}
                  className="group rounded-[16px] bg-white/90 border border-zinc-100 shadow-sm p-4 transition-all duration-300 hover:shadow-lg hover:-translate-y-0.5"
                >
                  {/* Номер шага */}
                  <span className="w-8 h-8 rounded-full bg-zinc-900 text-white flex items-center justify-center text-[12px] font-black mb-3 transition-transform duration-300 group-hover:scale-110">
                    {step.num}
                  </span>
                  <h3 className="text-[15px] font-bold text-zinc-900 mb-2 leading-snug">{step.title}</h3>
                  <p className="text-[13px] text-zinc-600 leading-relaxed mb-3.5">{step.desc}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {step.chips.map((chip) => (
                      <span
                        key={chip}
                        className="px-2.5 py-1 rounded-full text-[12px] font-semibold bg-zinc-100 border border-zinc-200 text-zinc-700"
                      >
                        {chip}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="mb-3 md:mb-4">
          <div className="relative overflow-hidden rounded-[24px] bg-white/80 backdrop-blur-md border border-white/20 shadow-sm p-8 md:p-10 text-center">
            <div className="pointer-events-none absolute -top-16 -right-16 h-48 w-48 rounded-full bg-[#4285F4]/20 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-12 -left-12 h-40 w-40 rounded-full bg-[#34A853]/20 blur-3xl" />
            <div className="relative">
              <div className="w-12 h-12 rounded-xl bg-zinc-900 flex items-center justify-center shadow-lg mx-auto mb-4">
                <Sparkles size={24} className="text-white" />
              </div>
              <h2 className="text-xl font-extrabold text-zinc-900 mb-2">Не знаете, кого вызвать?</h2>
              <p className="text-sm text-zinc-500 mb-6 max-w-md mx-auto">Опишите задачу — подберём мастера и сразу назовём цену</p>
              <button type="button" onClick={() => setShowRequest(true)} className="inline-flex items-center gap-2 bg-zinc-900 text-white text-[15px] font-bold px-8 py-3.5 rounded-full hover:bg-zinc-800 transition-colors shadow-xl shadow-black/20">
                Оставить заявку <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </section>

        {/* Стать мастером */}
        <section className="mb-3 md:mb-4">
          <Link href="/master" className="block group">
            <div className="rounded-[24px] bg-gradient-to-br from-[#18181b] to-[#2a2a2e] p-6 md:p-8 text-center shadow-sm transition-transform active:scale-[0.99]">
              <p className="text-[11px] font-bold uppercase tracking-widest text-zinc-500 mb-2">Мастерам</p>
              <h2 className="text-xl font-extrabold text-white mb-2">Стать мастером BroVerse</h2>
              <p className="text-sm text-zinc-300 mb-5 max-w-md mx-auto">
                Заказы от клиентов, свои цены и профиль, который видят все
              </p>
              <span className="inline-flex items-center gap-2 bg-white text-zinc-900 text-[15px] font-bold px-7 py-3 rounded-full group-hover:bg-zinc-100 transition-colors">
                Заполнить анкету <ChevronRight size={16} />
              </span>
            </div>
          </Link>
        </section>

      </main>

      {detailService && (
        <ServiceDetailModal
          service={detailService}
          onOrder={() => setSelectedService(detailService)}
          onClose={() => setDetailService(null)}
          onOpenProfile={
            detailService.isMaster && detailService.masterId
              ? () => setProfileMaster({ id: detailService.masterId!, name: detailService.masterName || '' })
              : undefined
          }
        />
      )}
      {profileMaster && (
        <MasterProfileModal
          masterId={profileMaster.id}
          placeholderName={profileMaster.name}
          onOrderAd={(ad) => {
            setProfileMaster(null);
            setSelectedService(adToOrderItem(ad));
          }}
          onClose={() => setProfileMaster(null)}
        />
      )}
      {selectedService && <OrderModal service={selectedService} onClose={() => setSelectedService(null)} />}
      {showRequest && (
        <RequestModal
          serviceName="Подбор мастера"
          brand="BroVerse"
          color="#18181b"
          domain="verse"
          onClose={() => setShowRequest(false)}
        />
      )}
      <AssistWidget onRequest={() => setShowRequest(true)} />
    </div>
  );
}
