'use client';

import { useState, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import { CheckCircle2, X, Phone, MessageCircle, Zap, Minus, Plus, Truck, ChevronLeft, ShoppingCart, Camera, Loader2, MapPin } from 'lucide-react';
import { createOrderInSupabase } from '@/lib/monolith-bridge';
import { useRegions } from '@/lib/use-regions';
import { useCityId } from '@/lib/city';
import MasterOrderStatus from '@/components/MasterOrderStatus';
import { saveOrder } from '@/components/Header';
import ConsentBlock from '@/components/ConsentBlock';
import { recordContract } from '@/lib/contracts-client';
import DevStub from '@/components/DevStub';
import { DATA_COLLECTION_LOCKED } from '@/lib/site-config';
import { isDataUnlockedNow } from '@/lib/data-lock';
import { useClientAuth } from '@/lib/use-client-auth';
import ClientRegistrationSheet, { ClientGateLoading } from '@/components/ClientRegistrationSheet';
import { useClientCabinet } from '@/lib/client-cabinet-context';
import { useSheetExpand, SheetHandle } from '@/components/SheetExpand';

// Карта выбора точки — лениво, maplibre не грузится, пока клиент не открыл карту
const AddressMapPicker = dynamic(() => import('@/components/AddressMapPicker'), {
  ssr: false,
  loading: () => (
    <div className="h-[200px] rounded-xl bg-zinc-100 animate-pulse flex items-center justify-center text-[11px] font-semibold text-zinc-400">
      Загрузка карты…
    </div>
  ),
});

/** display_name reverse-геокодинга: «Россия, Москва, ул. …» → «ул. …» — город клиент выбрал сам */
function stripCityPrefix(display: string, city: string): string {
  let s = display.replace(/^\s*Россия,\s*/i, '');
  if (city) {
    const esc = city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(`^${esc},\\s*`, 'i'), '');
  }
  return s.trim() || display.trim();
}

export type OrderServiceItem = {
  name: string;
  desc: string;
  price: string;
  domain: string;
  brand: string;
  color: string;
  icon: string;
  time: string;
  image: string;
  /** Все фото работ (для галереи в модалке) */
  photos?: string[];
  isMaster?: boolean;
  masterId?: string;
  masterName?: string;
  masterPhone?: string;
  adId?: string;
  directionLabel?: string;
  masterProfile?: {
    photo?: string;
    city?: string;
    experience?: string;
    specialization?: string;
    about?: string;
    /** Реальный рейтинг из отзывов; undefined — отзывов нет */
    rating?: number;
    reviewsCount?: number;
    /** Пол из анкеты — для склонения имени в кнопке заявки */
    gender?: 'male' | 'female';
  };
};

interface OrderModalProps {
  service: OrderServiceItem;
  cartItems?: OrderServiceItem[];
  onClose: () => void;
}

const DELIVERY_FEE = 700;

function calculateTotalPrice(dayPrice: number, days: number): number {
  if (days <= 0) return 0;
  if (days === 1) return dayPrice;
  if (days === 2) return dayPrice * 2 * 0.9;
  return dayPrice * days * 0.8;
}

const QUICK_DAYS = [
  { days: 1, label: '1 день' },
  { days: 2, label: '2 дня' },
  { days: 3, label: '3 дня' },
  { days: 5, label: '5 дней' },
  { days: 7, label: 'Неделя' },
];

const TIME_SLOTS = [
  { id: '09-12', label: '09:00 — 12:00', sub: 'Утро', startHour: 9 },
  { id: '12-15', label: '12:00 — 15:00', sub: 'День', startHour: 12 },
  { id: '15-18', label: '15:00 — 18:00', sub: 'Вечер', startHour: 15 },
  { id: '18-21', label: '18:00 — 21:00', sub: 'Поздно', startHour: 18 },
];

const ADDON_PRODUCTS = [
  { id: 'detergent', name: 'Чистящее средство', desc: 'Профессиональный состав для мебели', price: 350, icon: '🧴' },
  { id: 'dehumidifier', name: 'Осушитель воздуха', desc: 'Для быстрой сушки после чистки', price: 500, icon: '💨' },
  { id: 'stain-remover', name: 'Средство от пятен', desc: 'Удаление сложных загрязнений', price: 250, icon: '✨' },
  { id: 'brush', name: 'Насадки для чистки', desc: 'Набор щёток и насадок', price: 200, icon: '🧹' },
  { id: 'sanitizer', name: 'Антисептик', desc: 'Дезинфекция мягких поверхностей', price: 300, icon: '🛡️' },
  { id: 'fan', name: 'Вентилятор', desc: 'Ускорение высыхания', price: 400, icon: '🌀' },
  { id: 'uv-lamp', name: 'УФ-лампа', desc: 'Стерилизация поверхностей', price: 600, icon: '🔦' },
  { id: 'cover', name: 'Чехол для мебели', desc: 'Защита после чистки', price: 150, icon: '🛋️' },
];

function getMoscowHour(): number {
  const now = new Date();
  const msk = new Date(now.getTime() + now.getTimezoneOffset() * 60 * 1000 + 3 * 60 * 60 * 1000);
  return msk.getHours();
}

function getAvailableTimeSlots(isToday: boolean): typeof TIME_SLOTS {
  if (!isToday) return TIME_SLOTS;
  const currentHour = getMoscowHour();
  return TIME_SLOTS.filter(slot => slot.startHour >= currentHour);
}

/** Фото клиента → сжатый JPEG dataURL, чтобы не раздувать metadata заявки */
function fileToPhoto(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result || '');
      if (!src) { resolve(''); return; }
      const img = new Image();
      img.onload = () => {
        const max = 1280;
        const scale = Math.min(1, max / Math.max(img.width || 1, img.height || 1));
        if (scale >= 1 && src.length < 900_000) { resolve(src); return; }
        const canvas = document.createElement('canvas');
        canvas.width = Math.round((img.width || 1) * scale);
        canvas.height = Math.round((img.height || 1) * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) { resolve(src); return; }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = () => resolve(src);
      img.src = src;
    };
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
}

export default function OrderModal({ service, cartItems, onClose }: OrderModalProps) {
  const auth = useClientAuth();
  // Гейт кабинета: без профиля клиент не создаёт заявки — сначала регистрация
  const cab = useClientCabinet();
  const sheet = useSheetExpand();
  const items = cartItems && cartItems.length > 0 ? cartItems : [service];
  // Заявка мастеру — упрощённый флоу: дата/время визита → контакты, без арендной логики
  const isMasterOrder = !!service.isMaster || items.some(i => i.isMaster);
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  // Точка на карте (мастер-заявка): координаты истина, адрес — обратный геокодинг
  const [pickedGeo, setPickedGeo] = useState<{ lat: number; lng: number } | null>(null);
  const [mapOpen, setMapOpen] = useState(false);
  const pickSeqRef = useRef(0);
  const [comment, setComment] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [dateOption, setDateOption] = useState('');
  const [customDate, setCustomDate] = useState('');
  const [timeSlot, setTimeSlot] = useState('');
  const [rentDays, setRentDays] = useState(1);
  const [deliveryType, setDeliveryType] = useState<'courier' | 'pickup'>('courier');
  const [returnType, setReturnType] = useState<'courier' | 'pickup'>('courier');
  const [paymentMethod, setPaymentMethod] = useState<'now' | 'cash'>('cash');
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [orderId, setOrderId] = useState('');
  const [closing, setClosing] = useState(false);
  const [pdConsent, setPdConsent] = useState(false);
  const [contractOk, setContractOk] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Где работает BroVerse — выбор региона из справочника руководителя;
  // город по умолчанию — общий выбор клиента (виджет на главной)
  const { regions } = useRegions();
  const [savedCity, writeSavedCity] = useCityId();
  const [cityId, setCityIdState] = useState('');
  const activeCity = cityId || savedCity || regions[0]?.id || 'moscow';
  const activeRegion = regions.find((r) => r.id === activeCity) || regions[0];
  const activeCityName = activeRegion?.name || 'Москва';
  const setCityId = (id: string) => { setCityIdState(id); writeSavedCity(id); };

  const handleClose = useCallback(() => {
    setClosing(true);
    setTimeout(onClose, 300);
  }, [onClose]);

  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const dayAfter = new Date(today);
  dayAfter.setDate(dayAfter.getDate() + 2);

  const availableTimeSlots = getAvailableTimeSlots(dateOption === 'today');
  const hasAvailableSlotsToday = availableTimeSlots.length > 0;

  const dateOptions = [
    { id: 'today', label: 'Сегодня', sub: `${today.getDate()} ${today.toLocaleString('ru', { month: 'short' })}` },
    { id: 'tomorrow', label: 'Завтра', sub: `${tomorrow.getDate()} ${tomorrow.toLocaleString('ru', { month: 'short' })}` },
    { id: 'dayafter', label: dayAfter.toLocaleString('ru', { weekday: 'short' }), sub: `${dayAfter.getDate()} ${dayAfter.toLocaleString('ru', { month: 'short' })}` },
    { id: 'custom', label: 'Выбрать дату', sub: 'Календарь' },
  ];

  const dayPrice = items.reduce((sum, s) => sum + parseInt(s.price.replace(/\s/g, '')), 0);
  const rentalTotal = calculateTotalPrice(dayPrice, rentDays);
  const deliveryCost = deliveryType === 'courier' ? DELIVERY_FEE : 0;
  const returnCost = returnType === 'courier' ? DELIVERY_FEE : 0;
  const addonsTotal = ADDON_PRODUCTS.filter(p => selectedAddons.includes(p.id)).reduce((sum, p) => sum + p.price, 0);
  // Мастер: фикс. цена услуги без суток, доставки и доп. товаров
  const grandTotal = isMasterOrder ? dayPrice : rentalTotal + deliveryCost + returnCost + addonsTotal;

  const canProceed = dateOption && timeSlot;
  const canSubmit = name && phone && pdConsent && contractOk && (isMasterOrder ? (!!address || !!pickedGeo) : (deliveryType === 'pickup' || address));

  const toggleAddon = (id: string) => {
    setSelectedAddons(prev => prev.includes(id) ? prev.filter(a => a !== id) : [...prev, id]);
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const src = await fileToPhoto(file);
    if (src) setPhoto(src);
  };

  // Тап по карте: координаты фиксируем сразу, адрес подтягиваем reverse-геокодингом
  // (при неудаче координаты всё равно точные — заявка не теряет точку на карте)
  const handlePick = useCallback(async (c: { lat: number; lng: number }) => {
    setPickedGeo(c);
    const seq = ++pickSeqRef.current;
    try {
      const r = await fetch(`/api/geocode?lat=${c.lat}&lng=${c.lng}`, { signal: AbortSignal.timeout(7000) });
      const j = await r.json().catch(() => null);
      if (seq !== pickSeqRef.current) return; // клиент уже ткнул в другую точку
      if (j?.ok && typeof j.display_name === 'string' && j.display_name) {
        setAddress(stripCityPrefix(j.display_name, activeCityName));
      }
    } catch { /* без текста адреса — координаты уйдут в заявку сами */ }
  }, [activeCityName]);

  const handleSubmit = useCallback(async () => {
    if (!canSubmit || submitting) return; // 152-ФЗ + договор обязательны
    setSubmitting(true);
    try {
    // Акцепт договора в реестре (если галка ставилась до ввода телефона);
    // дата/версия подписи уходят в metadata заявки — доказательство акцепта
    const contractSig = await recordContract('client', phone, name, 'order');
    // Вход клиента: первый заказ требует телефон + код из бота
    const authSession = await auth.ensure(phone);
    if (!authSession) return;
    const timeLabel = TIME_SLOTS.find(t => t.id === timeSlot)?.label || timeSlot;
    const dateLabel = dateOption === 'custom' ? customDate : dateOptions.find(d => d.id === dateOption)?.label;
    const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const visitDate = dateOption === 'custom'
      ? customDate
      : dateOption === 'tomorrow'
        ? iso(tomorrow)
        : dateOption === 'dayafter'
          ? iso(dayAfter)
          : iso(today);
    const addons = ADDON_PRODUCTS.filter(p => selectedAddons.includes(p.id)).map(p => p.name).join(', ');
    const toolsList = items.map(i => `${i.name} (${i.price} ₽/день)`).join(', ');
    // Точный адрес заявки: точка с карты — координаты напрямую (без геокодинга);
    // ручной ввод — геокодим перед созданием, заявка уйдёт на карту мастера по ним.
    // Не нашли адрес — координаты честно null (без выдумок).
    let geo: { lat?: number; lng?: number } = {};
    if (isMasterOrder && pickedGeo) {
      geo = { lat: pickedGeo.lat, lng: pickedGeo.lng };
    } else if (isMasterOrder && address.trim()) {
      try {
        const gRes = await fetch(`/api/geocode?q=${encodeURIComponent(`${activeCityName}, ${address.trim()}`)}`, {
          signal: AbortSignal.timeout(9000),
        });
        const g = await gRes.json().catch(() => null);
        if (g?.ok && Number.isFinite(Number(g.lat)) && Number.isFinite(Number(g.lng))) {
          geo = { lat: Number(g.lat), lng: Number(g.lng) };
        }
      } catch { /* геокодинг недоступен — уходим без координат */ }
    }
    const created = await createOrderInSupabase({
      title: service.isMaster
        ? `Мастер ${service.masterName || ''} — ${service.name}`.trim()
        : `${service.brand} — ${items.length > 1 ? `${items.length} инструментов` : service.name}`,
      // Мастер: настоящий домен услуги (wash/build/…) — чтобы заявку видно в /admin по сайту,
      // адресат задаётся через metadata.master_*; арендная заявка оставляет service='rental'
      service: service.isMaster ? (service.domain || 'verse') : 'rental',
      address: address.trim()
        ? `${activeCityName}, ${address.trim()}`
        : pickedGeo
          ? activeCityName // точка на карте без текста — город клиент выбрал, координаты точные
          : `${activeCityName}, доставка`,
      price: grandTotal,
      client_name: name,
      client_phone: phone,
      client_comment: service.isMaster
        ? `Визит: ${dateLabel} ${timeLabel}.${comment ? ` ${comment}` : ''}`
        : `Инструменты: ${toolsList}. Аренда ${rentDays} дн., доставка: ${dateLabel} ${timeLabel}, получение: ${deliveryType === 'courier' ? 'курьер' : 'самовывоз'}, возврат: ${returnType === 'courier' ? 'курьер' : 'самовывоз'}, оплата: ${paymentMethod === 'now' ? 'онлайн' : 'наличные'}${addons ? `, доп. товары: ${addons}` : ''}, адрес: ${address} — ${comment}`,
      master: service.isMaster
        ? { id: service.masterId || '', name: service.masterName || '', phone: service.masterPhone || '', adId: service.adId || '', service: service.name }
        : undefined,
      city: activeCityName,
      cityId: activeCity,
      cityLat: activeRegion?.lat,
      cityLng: activeRegion?.lng,
      lat: geo.lat,
      lng: geo.lng,
      exactCoords: isMasterOrder,
      consentAt: new Date().toISOString(),
      contractVersion: contractSig?.version,
      contractAt: contractSig?.at,
      visitDate: isMasterOrder ? visitDate : undefined,
      visitTime: isMasterOrder ? timeLabel : undefined,
      visitTimeSlot: isMasterOrder ? timeSlot : undefined,
      photos: isMasterOrder && photo ? [photo] : undefined,
    });
    if (created) {
      setOrderId(created.id || '');
      // Телефон мастера в заявку — из его анкеты (публичный каталог телефон не отдаёт)
      if (created.id) {
        fetch('/api/master-link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: created.id }),
          signal: AbortSignal.timeout(8000),
        }).catch(() => {});
      }
      fetch('/api/telegram-notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order: created }),
      }).catch(() => {});
      // Уведомление конкретному мастеру (Telegram его бота) — заявка направлена ему
      if (isMasterOrder && created.id) {
        const monolith = process.env.NEXT_PUBLIC_MONOLITH_URL || 'https://broverse-masters.vercel.app';
        fetch(`${monolith}/api/notify-master`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ order_id: created.id }),
          signal: AbortSignal.timeout(8000),
        }).catch(() => {});
      }
    }
    saveOrder({
      // Supabase id — чтобы история могла подтягивать живой статус (к оплате, оплачено)
      id: created?.id || (Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
      requestId: created?.id,
      name,
      phone,
      service: items.length > 1 ? `${items.length} инструментов` : items[0].name,
      date: dateLabel || '',
      time: timeLabel,
      delivery: deliveryType === 'courier' ? 'Курьер' : 'Самовывоз',
      returnType: returnType === 'courier' ? 'Курьер' : 'Самовывоз',
      payment: paymentMethod === 'now' ? 'Онлайн' : 'Наличные',
      days: rentDays,
      total: grandTotal,
      status: 'new',
      createdAt: new Date().toISOString(),
    });
    setSubmitted(true);
    void cab.refreshOrders(); // бейдж «Кабинет» в шапке
    } finally {
      setSubmitting(false);
    }
  }, [canSubmit, submitting, auth, service.name, service.brand, items, address, pickedGeo, dateOption, customDate, timeSlot, rentDays, name, phone, comment, photo, grandTotal, deliveryType, returnType, paymentMethod, selectedAddons, activeCityName, activeCity, activeRegion]);

  // 152-ФЗ: на время разработки вход закрыт заглушкой — данные не собираются.
  // Владелец (вход по 0021 → cookie bv_owner) видит реальную форму.
  // Проверка — ПОСЛЕ всех хуков (порядок хуков не должен зависеть от ветвления).
  if (DATA_COLLECTION_LOCKED && !isDataUnlockedNow()) return <DevStub variant="card" onClose={onClose} title="Заказы временно закрыты" />;

  // Гость без профиля: вместо формы — регистрация (вход по коду → профиль)
  if (cab.loading) return <ClientGateLoading onClose={handleClose} />;
  if (!cab.registered) return <ClientRegistrationSheet onClose={handleClose} />;

  if (submitted) {
    return (
      <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center">
        <div className={`absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity duration-300 ${closing ? 'opacity-0' : 'anim-fade'}`} onClick={handleClose} />
        <div className={`relative w-full sm:max-w-[400px] mx-4 mb-4 sm:mb-0 bg-white rounded-[24px] p-8 text-center shadow-2xl transition-all duration-300 ease-out ${closing ? 'translate-y-8 opacity-0 scale-95' : 'anim-pop'}`}>
          <button type="button" onClick={handleClose} aria-label="Закрыть" className="absolute right-3 top-3 p-1.5 rounded-full hover:bg-zinc-100 transition-colors">
            <X size={18} className="text-zinc-400" />
          </button>
          {isMasterOrder && orderId ? (
            <MasterOrderStatus
              orderId={orderId}
              masterId={service.masterId || 'master-1'}
              masterName={service.masterName || ''}
              serviceName={items[0].name}
              clientPhone={phone}
              onClose={handleClose}
            />
          ) : (
            <>
              <div className="mx-auto w-16 h-16 rounded-full bg-[#E0F7FA] flex items-center justify-center mb-4 animate-bounce">
                <CheckCircle2 size={32} className="text-[#00BCD4]" />
              </div>
              <h3 className="text-lg font-bold text-zinc-900 mb-2">{isMasterOrder ? 'Заявка отправлена мастеру' : 'Заявка отправлена!'}</h3>
              <p className="text-sm text-zinc-500 mb-2">{isMasterOrder ? `${service.masterName ? `Мастер ${service.masterName} · ` : ''}${items[0].name}` : (items.length > 1 ? `${items.length} инструментов` : items[0].name)}</p>
              <p className="text-xs text-zinc-400 mb-1">{isMasterOrder ? 'Визит' : 'Доставка'}: {dateOption === 'custom' ? customDate : dateOptions.find(d => d.id === dateOption)?.label} • {TIME_SLOTS.find(t => t.id === timeSlot)?.label}</p>
              {!isMasterOrder && <p className="text-xs text-zinc-400 mb-2">Аренда: {rentDays} {rentDays === 1 ? 'сутки' : rentDays < 5 ? 'суток' : 'суток'}</p>}
              {!isMasterOrder && selectedAddons.length > 0 && <p className="text-xs text-zinc-400 mb-2">Дополнительно: {ADDON_PRODUCTS.filter(p => selectedAddons.includes(p.id)).map(p => p.name).join(', ')}</p>}
              <p className="text-sm font-bold text-[#00BCD4] mb-6">{isMasterOrder ? 'Стоимость: ' : 'Итого: '}{grandTotal.toLocaleString('ru')} ₽</p>
              {isMasterOrder && <p className="text-xs text-zinc-400 -mt-4 mb-4">Мастер свяжется с вами для подтверждения визита</p>}
              <button type="button" onClick={handleClose} className="w-full py-3 rounded-2xl bg-[#00BCD4] text-white text-sm font-bold hover:bg-[#0097A7] transition-colors">Закрыть</button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center">
      <div className={`absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity duration-300 ${closing ? 'opacity-0' : 'anim-fade'}`} onClick={handleClose} />
      <div className={`relative w-full sm:max-w-[420px] mx-4 mb-0 sm:mb-0 bg-white rounded-t-[24px] sm:rounded-[24px] shadow-2xl overflow-hidden transition-all duration-300 ease-out max-h-[90vh] flex flex-col ${closing ? 'translate-y-full sm:translate-y-8 opacity-0 scale-95' : 'anim-sheet'}`} style={sheet.panelStyle}>

        {/* Header */}
        <div className="shrink-0 bg-white border-b border-zinc-100 p-4 sm:p-5" {...sheet.drag}>
          <SheetHandle toggle={sheet.toggle} />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#E0F7FA] flex items-center justify-center">
                <span className="text-xl">{items[0].icon}</span>
              </div>
              <div>
                <h3 className="text-sm sm:text-base font-bold text-zinc-900">{items.length > 1 ? `${items.length} инструментов` : items[0].name}</h3>
                <p className="text-[10px] sm:text-[11px] text-[#00BCD4] font-semibold">{isMasterOrder ? (service.masterName ? `Мастер ${service.masterName}` : 'Заявка мастеру') : items[0].brand}</p>
              </div>
            </div>
            <button type="button" onClick={handleClose} className="p-1.5 rounded-full hover:bg-zinc-100 transition-colors">
              <X size={18} className="text-zinc-400" />
            </button>
          </div>
          <div className="flex items-center justify-between mt-3">
            <div className="flex items-center gap-2">
              <span className="text-lg font-black text-zinc-900">{dayPrice.toLocaleString('ru')} ₽</span>
              {!isMasterOrder && <span className="text-[11px] text-zinc-400">/сутки</span>}
              {isMasterOrder && <span className="text-[11px] text-zinc-400">фиксированно</span>}
            </div>
            <div className="flex items-center gap-1.5">
              {step === 2 && (
                <button type="button" onClick={() => setStep(1)} className="flex items-center gap-1 text-[11px] font-semibold text-[#00BCD4] hover:underline">
                  <ChevronLeft size={14} /> Назад
                </button>
              )}
              <div className="flex gap-1">
                {[1, 2].map((s) => (
                  <div key={s} className={`h-1 w-10 rounded-full transition-all duration-300 ${step >= s ? 'bg-[#00BCD4]' : 'bg-zinc-200'}`} />
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 pb-36">
          {step === 1 && (
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-300 space-y-4">

              {/* Date */}
              <div>
                <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5">{isMasterOrder ? 'Дата визита' : 'Дата доставки'}</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {dateOptions.map((d) => (
                    <button key={d.id} type="button" onClick={() => { setDateOption(d.id); setTimeSlot(''); }}
                      className={`p-2.5 rounded-xl border text-left transition-all ${dateOption === d.id ? 'border-[#00BCD4] bg-[#E0F7FA]/50 shadow-sm' : 'border-zinc-200 hover:border-zinc-300'}`}>
                      <p className="text-[13px] font-bold text-zinc-800">{d.label}</p>
                      <p className="text-[10px] text-zinc-400">{d.sub}</p>
                    </button>
                  ))}
                </div>
                {dateOption === 'custom' && (
                  <input type="date" value={customDate} onChange={(e) => setCustomDate(e.target.value)}
                    min={today.toISOString().split('T')[0]}
                    className="w-full bg-zinc-50 border border-zinc-200 rounded-xl px-4 py-3 text-[15px] outline-none focus:border-[#00BCD4] focus:ring-2 focus:ring-[#00BCD4]/20 transition-all mt-1.5" />
                )}
              </div>

              {/* Time */}
              {dateOption && dateOption !== 'custom' && (
                <div>
                  <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5">{isMasterOrder ? 'Время визита' : 'Время доставки'}</p>
                  {dateOption === 'today' && !hasAvailableSlotsToday && (
                    <div className="p-2.5 bg-amber-50 rounded-xl text-center mb-1.5">
                      <p className="text-[11px] text-amber-600 font-semibold">Все слоты на сегодня уже прошли</p>
                      <p className="text-[10px] text-amber-400">Выберите другую дату</p>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-1.5">
                    {TIME_SLOTS.map((t) => {
                      const isAvailable = dateOption !== 'today' || availableTimeSlots.some(s => s.id === t.id);
                      return (
                        <button key={t.id} type="button" onClick={() => { if (isAvailable) setTimeSlot(t.id); }}
                          disabled={!isAvailable}
                          className={`p-2.5 rounded-xl border text-left transition-all ${!isAvailable ? 'border-zinc-100 bg-zinc-50 opacity-40 cursor-not-allowed' : timeSlot === t.id ? 'border-[#00BCD4] bg-[#E0F7FA]/50 shadow-sm' : 'border-zinc-200 hover:border-zinc-300'}`}>
                          <p className="text-[12px] font-bold text-zinc-800">{t.label}</p>
                          <p className="text-[9px] text-zinc-400">{isAvailable ? t.sub : 'Прошло'}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {dateOption === 'custom' && customDate && (
                <div>
                  <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5">{isMasterOrder ? 'Время визита' : 'Время доставки'}</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {TIME_SLOTS.map((t) => (
                      <button key={t.id} type="button" onClick={() => setTimeSlot(t.id)}
                        className={`p-2.5 rounded-xl border text-left transition-all ${timeSlot === t.id ? 'border-[#00BCD4] bg-[#E0F7FA]/50' : 'border-zinc-200 hover:border-zinc-300'}`}>
                        <p className="text-[12px] font-bold text-zinc-800">{t.label}</p>
                        <p className="text-[9px] text-zinc-400">{t.sub}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Delivery type (только аренда) */}
              {!isMasterOrder && (
              <div>
                <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5">Способ получения</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setDeliveryType('courier')}
                    className={`p-3 rounded-xl border text-left transition-all ${deliveryType === 'courier' ? 'border-[#00BCD4] bg-[#E0F7FA]/50' : 'border-zinc-200 hover:border-zinc-300'}`}>
                    <div className="flex items-center gap-2">
                      <Truck size={16} className={deliveryType === 'courier' ? 'text-[#00BCD4]' : 'text-zinc-400'} />
                      <div>
                        <p className="text-[12px] font-bold text-zinc-900">Курьер</p>
                        <p className="text-[10px] text-[#00BCD4] font-semibold">700 ₽</p>
                      </div>
                    </div>
                  </button>
                  <button type="button" onClick={() => setDeliveryType('pickup')}
                    className={`p-3 rounded-xl border text-left transition-all ${deliveryType === 'pickup' ? 'border-[#00BCD4] bg-[#E0F7FA]/50' : 'border-zinc-200 hover:border-zinc-300'}`}>
                    <div className="flex items-center gap-2">
                      <span className="text-sm">📍</span>
                      <div>
                        <p className="text-[12px] font-bold text-zinc-900">Самовывоз</p>
                        <p className="text-[10px] text-emerald-500 font-semibold">Бесплатно</p>
                      </div>
                    </div>
                  </button>
                </div>
                {deliveryType === 'pickup' && (
                  <div className="mt-2 bg-[#E0F7FA]/50 rounded-xl p-2.5 space-y-1">
                    <div className="flex items-center gap-2"><span className="text-sm">📍</span><p className="text-[11px] font-semibold text-zinc-800">Москва, ул. Примерная, д. 15</p></div>
                    <div className="flex items-center gap-2"><span className="text-sm">📞</span><a href="tel:+79001234567" className="text-[11px] font-semibold text-[#00BCD4]">+7 (900) 123-45-67</a></div>
                    <div className="flex items-center gap-2"><span className="text-sm">🕐</span><p className="text-[11px] text-zinc-600">Пн-Вс: 09:00 — 21:00</p></div>
                  </div>
                )}
              </div>
              )}

              {/* Return type (только аренда) */}
              {!isMasterOrder && (
              <div>
                <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5">Способ возврата</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setReturnType('courier')}
                    className={`p-3 rounded-xl border text-left transition-all ${returnType === 'courier' ? 'border-[#00BCD4] bg-[#E0F7FA]/50' : 'border-zinc-200 hover:border-zinc-300'}`}>
                    <div className="flex items-center gap-2">
                      <Truck size={16} className={returnType === 'courier' ? 'text-[#00BCD4]' : 'text-zinc-400'} />
                      <div>
                        <p className="text-[12px] font-bold text-zinc-900">Курьер</p>
                        <p className="text-[10px] text-[#00BCD4] font-semibold">700 ₽</p>
                      </div>
                    </div>
                  </button>
                  <button type="button" onClick={() => setReturnType('pickup')}
                    className={`p-3 rounded-xl border text-left transition-all ${returnType === 'pickup' ? 'border-[#00BCD4] bg-[#E0F7FA]/50' : 'border-zinc-200 hover:border-zinc-300'}`}>
                    <div className="flex items-center gap-2">
                      <span className="text-sm">📍</span>
                      <div>
                        <p className="text-[12px] font-bold text-zinc-900">Самовывоз</p>
                        <p className="text-[10px] text-emerald-500 font-semibold">Бесплатно</p>
                      </div>
                    </div>
                  </button>
                </div>
                {returnType === 'pickup' && (
                  <div className="mt-2 bg-[#E0F7FA]/50 rounded-xl p-2.5 space-y-1">
                    <div className="flex items-center gap-2"><span className="text-sm">📍</span><p className="text-[11px] font-semibold text-zinc-800">Москва, ул. Примерная, д. 15</p></div>
                    <div className="flex items-center gap-2"><span className="text-sm">📞</span><a href="tel:+79001234567" className="text-[11px] font-semibold text-[#00BCD4]">+7 (900) 123-45-67</a></div>
                    <div className="flex items-center gap-2"><span className="text-sm">🕐</span><p className="text-[11px] text-zinc-600">Пн-Вс: 09:00 — 21:00</p></div>
                  </div>
                )}
              </div>
              )}

              {/* Days (только аренда) */}
              {!isMasterOrder && (
              <div>
                <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5">На сколько суток?</p>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-2xl font-black text-[#00BCD4] w-12 text-center">{rentDays}</span>
                  <div className="flex-1 flex items-center gap-2">
                    <button type="button" onClick={() => setRentDays(Math.max(1, rentDays - 1))}
                      className="w-8 h-8 rounded-lg bg-white border border-zinc-200 flex items-center justify-center active:scale-95 transition-all">
                      <Minus size={14} className="text-zinc-600" />
                    </button>
                    <input type="range" min={1} max={10} value={rentDays} onChange={(e) => setRentDays(parseInt(e.target.value))}
                      className="flex-1 h-1.5 bg-zinc-200 rounded-full appearance-none cursor-pointer accent-[#00BCD4]" />
                    <button type="button" onClick={() => setRentDays(Math.min(10, rentDays + 1))}
                      className="w-8 h-8 rounded-lg bg-white border border-zinc-200 flex items-center justify-center active:scale-95 transition-all">
                      <Plus size={14} className="text-zinc-600" />
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_DAYS.map((q) => (
                    <button key={q.days} type="button" onClick={() => setRentDays(q.days)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-all ${rentDays === q.days ? 'bg-[#00BCD4] text-white shadow-md' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'}`}>
                      {q.label}
                    </button>
                  ))}
                </div>
                <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden mt-2">
                  <div className="px-3 py-1.5 flex items-center justify-between text-[10px] font-bold text-zinc-500 uppercase bg-zinc-50">
                    <span>Период</span><span>Цена/сутки</span>
                  </div>
                  <div className="px-3 py-1.5 flex items-center justify-between border-t border-zinc-100">
                    <span className="text-[11px] text-zinc-600">1 сутки</span>
                    <span className="text-[11px] font-bold text-zinc-900">{dayPrice.toLocaleString('ru')} ₽</span>
                  </div>
                  <div className="px-3 py-1.5 flex items-center justify-between border-t border-zinc-100">
                    <span className="text-[11px] text-zinc-600">2 суток</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[8px] font-bold text-[#00BCD4] bg-[#E0F7FA] px-1 py-0.5 rounded">−10%</span>
                      <span className="text-[11px] font-bold text-zinc-900">{Math.round(dayPrice * 0.9).toLocaleString('ru')} ₽</span>
                    </div>
                  </div>
                  <div className="px-3 py-1.5 flex items-center justify-between border-t border-zinc-100">
                    <span className="text-[11px] text-zinc-600">3–10 суток</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[8px] font-bold text-[#00BCD4] bg-[#E0F7FA] px-1 py-0.5 rounded">−20%</span>
                      <span className="text-[11px] font-bold text-zinc-900">{Math.round(dayPrice * 0.8).toLocaleString('ru')} ₽</span>
                    </div>
                  </div>
                </div>
              </div>
              )}
            </div>
          )}

          {/* Step 2: Contacts + Addons + Summary */}
          {step === 2 && (
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-300 space-y-5">

              {/* Items list */}
              <div>
                <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-2">{isMasterOrder ? 'Услуга мастера' : 'Выбранные инструменты'}</p>
                <div className="space-y-2">
                  {items.map((item) => (
                    <div key={item.name} className="flex items-center gap-3 bg-zinc-50 rounded-xl p-2.5">
                      <div className="w-10 h-10 rounded-lg bg-zinc-100 shrink-0 overflow-hidden">
                        <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[12px] font-bold text-zinc-900 truncate">{item.name}</p>
                        <p className="text-[10px] text-zinc-400">{isMasterOrder ? (item.masterName || item.brand) : item.brand}</p>
                      </div>
                      <p className="text-[12px] font-bold text-zinc-900 shrink-0">{item.price} ₽{isMasterOrder ? '' : '/день'}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Contacts */}
              <div>
                <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-2">Контакты</p>
                <div className="space-y-3">
                  <div>
                    <label className="text-[11px] font-semibold text-zinc-500 mb-1 block">Имя</label>
                    <input type="text" placeholder="Ваше имя" value={name} onChange={(e) => setName(e.target.value)}
                      className="w-full bg-zinc-50 border border-zinc-200 rounded-xl px-4 py-3.5 text-[15px] outline-none focus:border-[#00BCD4] focus:ring-2 focus:ring-[#00BCD4]/20 transition-all" />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-zinc-500 mb-1 block">Телефон</label>
                    <input type="tel" inputMode="tel" placeholder="+7 (___) ___-__-__" value={phone} onChange={(e) => setPhone(e.target.value)}
                      className="w-full bg-zinc-50 border border-zinc-200 rounded-xl px-4 py-3.5 text-[15px] outline-none focus:border-[#00BCD4] focus:ring-2 focus:ring-[#00BCD4]/20 transition-all" />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-zinc-500 mb-1 block">Город</label>
                    <select
                      value={activeCity}
                      onChange={(e) => setCityId(e.target.value)}
                      className="w-full bg-zinc-50 border border-zinc-200 rounded-xl px-4 py-3.5 text-[15px] outline-none focus:border-[#00BCD4] focus:ring-2 focus:ring-[#00BCD4]/20 transition-all"
                    >
                      {regions.map((r) => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                    </select>
                  </div>
                  {(isMasterOrder || deliveryType === 'courier') && (
                    <div>
                      <label className="text-[11px] font-semibold text-zinc-500 mb-1 block">{isMasterOrder ? 'Адрес (где работа)' : 'Адрес доставки'}</label>
                      <input type="text" inputMode="text" placeholder={isMasterOrder ? 'Улица, дом, корпус, кв. — или укажите точку на карте' : 'Улица, дом, корпус, кв.'} value={address}
                        onChange={(e) => { setAddress(e.target.value); setPickedGeo(null); }}
                        className="w-full bg-zinc-50 border border-zinc-200 rounded-xl px-4 py-3.5 text-[15px] outline-none focus:border-[#00BCD4] focus:ring-2 focus:ring-[#00BCD4]/20 transition-all" />
                      {isMasterOrder && (
                        <div className="mt-1.5 space-y-1.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <button type="button" onClick={() => setMapOpen((v) => !v)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${pickedGeo ? 'bg-emerald-50 text-emerald-600 border border-emerald-200' : 'bg-[#E0F7FA] text-[#00BCD4] border border-[#00BCD4]/20 hover:bg-[#E0F7FA]/70'}`}>
                              <MapPin size={12} /> {mapOpen ? 'Скрыть карту' : pickedGeo ? 'Изменить точку на карте' : 'Указать точку на карте'}
                            </button>
                            {pickedGeo && (
                              <button type="button" onClick={() => { setPickedGeo(null); pickSeqRef.current++; }}
                                className="text-[10px] font-semibold text-zinc-400 hover:text-rose-500">
                                Убрать точку
                              </button>
                            )}
                          </div>
                          {pickedGeo && (
                            <p className="text-[10px] font-semibold text-emerald-600">
                              ✓ Точка на карте — координаты уйдут в заявку без уточнения адреса
                            </p>
                          )}
                          {mapOpen && (
                            <AddressMapPicker
                              center={{ lat: activeRegion?.lat ?? 55.7558, lng: activeRegion?.lng ?? 37.6173 }}
                              value={pickedGeo}
                              onPick={handlePick}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  )}
                  <div>
                    <label className="text-[11px] font-semibold text-zinc-500 mb-1 block">{isMasterOrder ? 'Описание работы' : 'Комментарий'} <span className="text-zinc-300">{isMasterOrder ? '(необязательно · ёмкое описание — мастер сразу поймёт объём и детали)' : '(необязательно)'}</span></label>
                    <textarea placeholder={isMasterOrder ? 'Что нужно сделать: детали, материалы, подъезд, этаж, код домофона…' : 'Подъезд, этаж, код домофона...'} value={comment} onChange={(e) => setComment(e.target.value)}
                      className="w-full bg-zinc-50 border border-zinc-200 rounded-xl px-4 py-3 text-[15px] outline-none focus:border-[#00BCD4] focus:ring-2 focus:ring-[#00BCD4]/20 transition-all resize-none h-20" />
                  </div>
                  {isMasterOrder && (
                    <div>
                      <label className="text-[11px] font-semibold text-zinc-500 mb-1 block">Фото <span className="text-zinc-300">(необязательно · информационные — до выезда мастера, помогут оценить работу)</span></label>
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="relative w-full h-[120px] rounded-xl border-2 border-dashed border-zinc-200 bg-zinc-50 flex flex-col items-center justify-center gap-1.5 overflow-hidden active:scale-[0.99] transition-transform"
                      >
                        {photo ? (
                          <>
                            <img src={photo} alt="Фото заявки" className="absolute inset-0 w-full h-full object-cover" />
                            <span className="absolute bottom-1.5 right-1.5 px-2 py-1 rounded-lg bg-black/55 text-white text-[10px] font-semibold">Заменить</span>
                          </>
                        ) : (
                          <>
                            <Camera size={22} className="text-zinc-300" />
                            <span className="text-[11px] font-semibold text-zinc-400">Сделать фото или выбрать файл</span>
                          </>
                        )}
                      </button>
                      <input ref={photoInputRef} type="file" accept="image/*" capture="environment" onChange={handlePhotoChange} className="hidden" />
                      {photo && (
                        <button type="button" onClick={() => setPhoto(null)} className="mt-1 text-[10px] font-semibold text-zinc-400 hover:text-rose-500">
                          Удалить фото
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Addons (только аренда) */}
              {!isMasterOrder && (
              <div>
                <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-2">Дополнительно к заказу</p>
                <div className="grid grid-cols-2 gap-2">
                  {ADDON_PRODUCTS.map((product) => {
                    const isSelected = selectedAddons.includes(product.id);
                    return (
                      <button key={product.id} type="button" onClick={() => toggleAddon(product.id)}
                        className={`p-3 rounded-xl border text-left transition-all ${isSelected ? 'border-[#00BCD4] bg-[#E0F7FA]/50 shadow-sm ring-1 ring-[#00BCD4]/30' : 'border-zinc-200 hover:border-zinc-300 bg-white'}`}>
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-2xl">{product.icon}</span>
                          {isSelected ? (
                            <div className="w-5 h-5 rounded-full bg-[#00BCD4] flex items-center justify-center">
                              <CheckCircle2 size={12} className="text-white" />
                            </div>
                          ) : (
                            <div className="w-5 h-5 rounded-full border-2 border-zinc-200" />
                          )}
                        </div>
                        <p className="text-[11px] font-bold text-zinc-900 mb-0.5 line-clamp-1">{product.name}</p>
                        <p className="text-[9px] text-zinc-400 mb-1.5 line-clamp-2">{product.desc}</p>
                        <p className="text-[11px] font-bold text-[#00BCD4]">{product.price} ₽</p>
                      </button>
                    );
                  })}
                </div>
                {selectedAddons.length > 0 && (
                  <div className="flex items-center gap-1.5 mt-1.5 px-1">
                    <ShoppingCart size={12} className="text-[#00BCD4]" />
                    <p className="text-[10px] font-semibold text-[#00BCD4]">Выбрано: {selectedAddons.length} товар(ов) на {addonsTotal.toLocaleString('ru')} ₽</p>
                  </div>
                )}
              </div>
              )}

              {/* Order summary */}
              <div className="bg-zinc-50 rounded-xl p-3 space-y-1.5">
                <div className="flex justify-between text-[12px]">
                  <span className="text-zinc-400">Дата</span>
                  <span className="font-semibold text-zinc-800">{dateOption === 'custom' ? customDate : dateOptions.find(d => d.id === dateOption)?.label}</span>
                </div>
                <div className="flex justify-between text-[12px]">
                  <span className="text-zinc-400">Время</span>
                  <span className="font-semibold text-zinc-800">{TIME_SLOTS.find(t => t.id === timeSlot)?.label}</span>
                </div>
                {isMasterOrder && address && (
                  <div className="flex justify-between text-[12px]">
                    <span className="text-zinc-400">Адрес</span>
                    <span className="font-semibold text-zinc-800 text-right max-w-[220px] truncate">{address}</span>
                  </div>
                )}
                {!isMasterOrder && (
                  <>
                    <div className="flex justify-between text-[12px]">
                      <span className="text-zinc-400">Получение</span>
                      <span className="font-semibold text-zinc-800">{deliveryType === 'courier' ? 'Курьер — 700 ₽' : 'Самовывоз — бесплатно'}</span>
                    </div>
                    <div className="flex justify-between text-[12px]">
                      <span className="text-zinc-400">Возврат</span>
                      <span className="font-semibold text-zinc-800">{returnType === 'courier' ? 'Курьер — 700 ₽' : 'Самовывоз — бесплатно'}</span>
                    </div>
                    <div className="flex justify-between text-[12px]">
                      <span className="text-zinc-400">Срок</span>
                      <span className="font-semibold text-zinc-800">{rentDays} {rentDays === 1 ? 'сутки' : rentDays < 5 ? 'суток' : 'суток'}</span>
                    </div>
                    {selectedAddons.length > 0 && (
                      <div className="flex justify-between text-[12px]">
                        <span className="text-zinc-400">Доп. товары</span>
                        <span className="font-semibold text-zinc-800">{addonsTotal.toLocaleString('ru')} ₽</span>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Price breakdown */}
              <div className="bg-[#E0F7FA]/50 rounded-xl p-3 space-y-1">
                {items.map((item) => (
                  <div key={item.name} className="flex justify-between text-[12px]">
                    <span className="text-zinc-500 truncate max-w-[200px]">{item.name}</span>
                    <span className="font-semibold text-zinc-800">{item.price} ₽{isMasterOrder ? '' : '/день'}</span>
                  </div>
                ))}
                {!isMasterOrder && (
                  <>
                    <div className="flex justify-between text-[12px] pt-1 border-t border-[#00BCD4]/20">
                      <span className="text-zinc-500">Аренда ({rentDays} {rentDays === 1 ? 'сутки' : rentDays < 5 ? 'суток' : 'суток'})</span>
                      <span className="font-semibold text-zinc-800">{rentalTotal.toLocaleString('ru')} ₽</span>
                    </div>
                    <div className="flex justify-between text-[12px]">
                      <span className="text-zinc-500">Доставка</span>
                      <span className={`font-semibold ${deliveryType === 'courier' ? 'text-zinc-800' : 'text-emerald-500'}`}>
                        {deliveryType === 'courier' ? `${DELIVERY_FEE} ₽` : 'Бесплатно'}
                      </span>
                    </div>
                    <div className="flex justify-between text-[12px]">
                      <span className="text-zinc-500">Возврат</span>
                      <span className={`font-semibold ${returnType === 'courier' ? 'text-zinc-800' : 'text-emerald-500'}`}>
                        {returnType === 'courier' ? `${DELIVERY_FEE} ₽` : 'Бесплатно'}
                      </span>
                    </div>
                    {selectedAddons.length > 0 && (
                      <div className="flex justify-between text-[12px]">
                        <span className="text-zinc-500">Доп. товары</span>
                        <span className="font-semibold text-zinc-800">{addonsTotal.toLocaleString('ru')} ₽</span>
                      </div>
                    )}
                  </>
                )}
                <div className="border-t border-[#00BCD4]/30 pt-1.5 mt-1">
                  <div className="flex justify-between items-center">
                    <span className="text-[13px] font-bold text-zinc-800">{isMasterOrder ? 'Стоимость услуги' : 'К оплате'}</span>
                    <span className="text-xl font-black text-[#00BCD4]">{grandTotal.toLocaleString('ru')} ₽</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky bottom bar */}
        <div className="shrink-0 bg-white border-t border-zinc-100 p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[13px] font-bold text-zinc-500">Итого:</span>
            <span key={grandTotal} className="text-xl font-black text-[#00BCD4] animate-[pulse_0.3s_ease-in-out]">{grandTotal.toLocaleString('ru')} ₽</span>
          </div>
          {step === 2 && !isMasterOrder && (
            <div className="mb-3">
              <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1.5">Оплата</p>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setPaymentMethod('now')}
                  className={`p-2.5 rounded-xl border text-left transition-all ${paymentMethod === 'now' ? 'border-[#00BCD4] bg-[#E0F7FA]/50 shadow-sm' : 'border-zinc-200 hover:border-zinc-300'}`}>
                  <p className="text-[12px] font-bold text-zinc-900">💳 Заплатить сейчас</p>
                  <p className="text-[9px] text-zinc-400">Карта онлайн</p>
                </button>
                <button type="button" onClick={() => setPaymentMethod('cash')}
                  className={`p-2.5 rounded-xl border text-left transition-all ${paymentMethod === 'cash' ? 'border-[#00BCD4] bg-[#E0F7FA]/50 shadow-sm' : 'border-zinc-200 hover:border-zinc-300'}`}>
                  <p className="text-[12px] font-bold text-zinc-900">💵 Наличные</p>
                  <p className="text-[9px] text-zinc-400">При встрече</p>
                </button>
              </div>
            </div>
          )}
          {step === 1 ? (
            <button type="button" onClick={() => setStep(2)} disabled={!canProceed}
              className="w-full py-3.5 rounded-2xl bg-[#00BCD4] text-white text-sm font-bold disabled:opacity-30 hover:bg-[#0097A7] transition-all duration-200 active:scale-[0.98] touch-manipulation">
              Далее →
            </button>
          ) : (
            <>
              <div className="pb-1">
                <ConsentBlock
                  type="client"
                  subjectKey={phone}
                  accepted={pdConsent && contractOk}
                  onChange={(v) => {
                    setPdConsent(v);
                    setContractOk(v);
                  }}
                />
              </div>
              <button type="button" onClick={handleSubmit} disabled={!canSubmit || submitting}
                className="w-full py-3.5 rounded-2xl bg-[#00BCD4] text-white text-sm font-bold disabled:opacity-30 hover:bg-[#0097A7] transition-all duration-200 active:scale-[0.98] flex items-center justify-center gap-2 touch-manipulation">
                {submitting ? <><Loader2 size={14} className="animate-spin" /> Определяем адрес…</> : <><Zap size={14} /> {isMasterOrder ? 'Отправить заявку мастеру' : `Забронировать за ${grandTotal.toLocaleString('ru')} ₽`}</>}
              </button>
            </>
          )}
          <div className="flex gap-2 mt-2">
            <a href="tel:+79001234567" className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-[10px] font-semibold text-zinc-500 hover:bg-zinc-100 transition-colors">
              <Phone size={11} /> Позвонить
            </a>
            <a href="https://t.me/" target="_blank" rel="noopener noreferrer" className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-[10px] font-semibold text-zinc-500 hover:bg-zinc-100 transition-colors">
              <MessageCircle size={11} /> Telegram
            </a>
          </div>
        </div>
      </div>
    </div>
    {auth.sheet}
    </>
  );
}
