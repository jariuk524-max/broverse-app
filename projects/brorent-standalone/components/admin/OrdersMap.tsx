'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Loader2, MapPin, Phone, RefreshCw, Package, Users, Clock, Timer,
  AlertTriangle, CheckCircle2, Radio, X, Copy, Check,
} from 'lucide-react';
import {
  isRealOrder, listServiceRequests, orderPayPrice,
  type RequestStatus, type ServiceRequest,
} from '@/lib/requests';
import {
  computeOrderTiming, formatDuration, formatClock, formatLate, formatDateTime,
  type OrderTiming,
} from '@/lib/order-timing';
import {
  Map as MapLibreMap, Marker, Popup, NavigationControl, setWorkerUrl,
  LngLatBounds, type GeoJSONSource,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

type Region = { id: string; name: string; lat: number; lng: number };

/** Анкета мастера: имя/телефон/фото для панели связи */
type MasterAd = { master_id?: string; master_name?: string; phone?: string; photos?: string[] };

/** Публичный каталог анкет (/api/masters/ads) — фото и имя профиля для таблетки на карте */
type CatalogAd = { master: { id: string; name?: string; photo?: string } };

type Presence = {
  master_id: string;
  name: string;
  status: 'on' | 'break' | 'off';
  lat: number | null;
  lng: number | null;
  location_source: 'gps' | 'city' | 'none';
  city_id: string | null;
  directions: string[];
  active_order_id: string | null;
  started_at: number | null;
  break_until: number | null;
  updated_at: string;
};

/** Активные статусы карты мастеров: заявки на модерации (new/review) живут на карте заявок */
const ACTIVE: RequestStatus[] = ['approved', 'accepted', 'awaiting_payment'];
const PRESENCE_TTL_MS = 3 * 60 * 1000;

const STATUS_STYLE: Record<RequestStatus, { bg: string; text: string; short: string }> = {
  new: { bg: '#0EA5E9', text: '#fff', short: 'Новая' },
  review: { bg: '#F59E0B', text: '#fff', short: 'Проверка' },
  approved: { bg: '#10B981', text: '#fff', short: 'Одобрена' },
  accepted: { bg: '#8B5CF6', text: '#fff', short: 'В работе' },
  awaiting_payment: { bg: '#F97316', text: '#fff', short: 'К оплате' },
  rejected: { bg: '#94A3B8', text: '#fff', short: 'Отклонена' },
  completed: { bg: '#64748B', text: '#fff', short: 'Выполнен' },
};

/** Плашка статуса с учётом тайминга: опоздание, спор, «выполнено вовремя» */
function displayStatus(
  order: ServiceRequest,
  timing: OrderTiming,
): { label: string; color: string; text: string } {
  const st = STATUS_STYLE[order.status] || STATUS_STYLE.new;
  if (order.status === 'completed') {
    if (order.metadata?.feedback?.resolved === false) {
      return { label: 'Открыт спор', color: '#DC2626', text: '#fff' };
    }
    if (timing.isLate) {
      return { label: 'Выполнено с опозданием', color: '#DC2626', text: '#fff' };
    }
    if (timing.schedule) {
      return { label: 'Выполнено вовремя', color: '#10B981', text: '#fff' };
    }
    return { label: 'Выполнено', color: st.bg, text: st.text };
  }
  if (timing.isLate && (order.status === 'accepted' || order.status === 'awaiting_payment')) {
    return { label: `${st.short} · опоздание`, color: '#DC2626', text: '#fff' };
  }
  return { label: st.short, color: st.bg, text: st.text };
}

function formatWatch(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function orderPillText(
  order: ServiceRequest,
  timing: OrderTiming,
  now: number,
): { label: string; color: string; text: string; price: number | null } {
  const badge = displayStatus(order, timing);
  const masterFull = masterNameOf(order);
  const master = masterFull ? shortName(masterFull) : '';
  let work = '';
  if (order.status === 'accepted' && timing.acceptedAt) {
    // Живой таймер: время с момента взятия заказа (мм:сс)
    work = ` · ${formatWatch(now - timing.acceptedAt)}`;
  } else if (timing.state === 'done') {
    work = ` · ${timing.finishedAt ? formatClock(timing.finishedAt) : ''} · ${formatDuration(timing.workMs)}`;
  } else if (timing.acceptedAt) {
    work = ` · ${formatClock(timing.acceptedAt)}`;
  }
  return {
    label: `${badge.label}${master ? ` · ${master}` : ''}${work}`,
    color: badge.color,
    text: badge.text,
    price: orderPayPrice(order),
  };
}

function orderPillHtml(p: { label: string; color: string; text: string; price: number | null }): string {
  return `<div style="display:flex;flex-direction:column;align-items:center;cursor:pointer;">
    <div style="padding:6px 10px;border-radius:999px;background:${p.color};color:${p.text};font:800 10px -apple-system,sans-serif;white-space:nowrap;border:2px solid #fff;box-shadow:0 4px 14px rgba(0,0,0,0.18);">
      ${esc(p.label)}${p.price !== null ? ` · ${p.price.toLocaleString('ru-RU')} ₽` : ''}
    </div>
    <div style="width:2px;height:7px;background:${p.color};opacity:.55;"></div>
    <div style="width:7px;height:7px;border-radius:50%;background:${p.color};"></div>
  </div>`;
}

function esc(value: string): string {
  return value.replace(/[&<>"']/g, (c) => {
    switch (c) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      default: return '&#39;';
    }
  });
}

/** Координата из БД/метаданных: null, пустая строка и мусор → null (а не 0) */
function coord(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function latLng(lat: unknown, lng: unknown): [number, number] | null {
  const a = coord(lat);
  const b = coord(lng);
  if (a === null || b === null) return null;
  if (Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  return [a, b];
}

function coordsFor(order: ServiceRequest, regions: Region[]): [number, number] | null {
  const own = latLng(order.lat, order.lng);
  if (own) return own;
  const m = order.metadata || {};
  const direct = m as unknown as { city_lat?: number; city_lng?: number; lat?: number; lng?: number };
  const city = latLng(direct.city_lat, direct.city_lng);
  if (city) return city;
  const meta = latLng(direct.lat, direct.lng);
  if (meta) return meta;
  const cityId = String(m.city_id || '').toLowerCase();
  const cityName = String(m.city || order.address || '').toLowerCase();
  const region =
    regions.find((r) => r.id.toLowerCase() === cityId) ||
    regions.find((r) => cityName.includes(r.name.toLowerCase())) ||
    regions[0];
  // Точных координат нет — честно центр города, без фейкового разброса (правило «без выдуманных данных»)
  if (!region) return null;
  return [region.lat, region.lng];
}

function timingFor(order: ServiceRequest, now: number): OrderTiming {
  return computeOrderTiming({
    createdAt: order.created_at,
    acceptedAt: order.metadata?.accepted_at,
    finishedAt: order.metadata?.waiting_payment_at || order.metadata?.payment_confirmed_at,
    metadata: order.metadata,
  }, now);
}

function masterNameOf(order: ServiceRequest): string {
  return String(order.metadata?.master_name || '');
}

function masterIdOf(order: ServiceRequest): string {
  return String(order.metadata?.master_id || '');
}

function shortName(full: string): string {
  if (!full) return 'мастер';
  return full.split(' ')[0].slice(0, 12);
}

function isFresh(p: Presence, now: number): boolean {
  const ts = Date.parse(p.updated_at || '');
  return Number.isFinite(ts) && now - ts < PRESENCE_TTL_MS;
}

const fmtMoney = (n: number | null) => (n !== null ? `${n.toLocaleString('ru-RU')} ₽` : '—');

export default function OrdersMap({ chief = false }: { chief?: boolean }) {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const masterMarkers = useRef<Marker[]>([]);
  const orderMarkers = useRef<Marker[]>([]);
  const orderPills = useRef<Map<string, { el: HTMLElement; order: ServiceRequest }>>(new Map());
  const [mapReady, setMapReady] = useState(false);
  const [styleReady, setStyleReady] = useState(false);
  const [orders, setOrders] = useState<ServiceRequest[] | null>(null);
  const [presence, setPresence] = useState<Presence[]>([]);
  const [regions, setRegions] = useState<Region[]>([]);
  const [masterAds, setMasterAds] = useState<MasterAd[]>([]);
  const [catalogAds, setCatalogAds] = useState<CatalogAd[]>([]);
  const [loading, setLoading] = useState(true);
  const [showFinished, setShowFinished] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedMaster, setSelectedMaster] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [presenceNow, setPresenceNow] = useState(() => Date.now());
  const boundsFitted = useRef(false);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const id = setInterval(() => {
      setPresenceNow(Date.now());
    }, 15_000);
    return () => clearInterval(id);
  }, []);

  const load = useCallback(async (withSpinner = false) => {
    if (withSpinner) setLoading(true);
    const [list, regs, presenceBody, ads, catalog] = await Promise.all([
      listServiceRequests(),
      fetch('/api/regions', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => (Array.isArray(j?.regions) ? (j.regions as Region[]) : []))
        .catch(() => []),
      fetch('/api/admin/presence', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => (Array.isArray(j?.presence) ? (j.presence as Presence[]) : []))
        .catch(() => []),
      fetch('/api/admin/master-services', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => (Array.isArray(j) ? (j as MasterAd[]) : []))
        .catch(() => []),
      fetch('/api/masters/ads', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => (Array.isArray(j) ? (j as CatalogAd[]) : []))
        .catch(() => []),
    ]);
    setOrders(list);
    setRegions(regs);
    setPresence(presenceBody);
    setMasterAds(ads);
    setCatalogAds(catalog);
    if (withSpinner) setLoading(false);
  }, []);

  useEffect(() => {
    queueMicrotask(() => load(true));
    const id = setInterval(() => { if (!document.hidden) void load(false); }, 20_000);
    return () => clearInterval(id);
  }, [load]);

  const realOrders = useMemo(() => (orders || []).filter(isRealOrder), [orders]);

  const visible = useMemo(() => {
    // new/review — карта заявок в «Заявках»; после approve заявка появляется здесь
    const list = realOrders.filter((o) => o.status !== 'new' && o.status !== 'review');
    const filtered = list.filter((o) => (showFinished ? true : ACTIVE.includes(o.status)));
    return filtered.filter((o) => coordsFor(o, regions));
  }, [realOrders, regions, showFinished]);

  const onShift = useMemo(
    () => presence
      .filter((p) => (p.status === 'on' || p.status === 'break') && isFresh(p, presenceNow))
      .sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === 'on' ? -1 : 1)),
    [presence, presenceNow],
  );

  const presenceByMaster = useMemo(() => {
    const map = new Map<string, Presence>();
    onShift.forEach((p) => map.set(p.master_id, p));
    return map;
  }, [onShift]);

  /** Профиль мастера из публичного каталога — фото и имя для таблетки на карте */
  const adByMaster = useMemo(() => {
    const map = new Map<string, { name?: string; photo?: string }>();
    catalogAds.forEach((ad) => {
      const id = ad?.master?.id;
      if (id && id !== 'master') map.set(id, { name: ad.master.name, photo: ad.master.photo || '' });
    });
    return map;
  }, [catalogAds]);

  const activeOrders = useMemo(
    () => visible.filter((o) => o.status === 'accepted'),
    [visible],
  );

  const lateActive = useMemo(
    () => activeOrders.filter((o) => timingFor(o, now).isLate).length,
    [activeOrders, now],
  );

  // Карта: стиль Liberty через серверный прокси OpenFreeMap (как у мастера)
  useEffect(() => {
    if (!mapEl.current || mapRef.current) return;
    setWorkerUrl(`${window.location.origin}/api/map/worker`);
    const map = new MapLibreMap({
      container: mapEl.current,
      style: `${window.location.origin}/api/map/style`,
      center: [37.6173, 55.7558],
      zoom: 11,
      attributionControl: false,
    });
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    mapRef.current = map;
    setMapReady(true);
    map.on('load', () => setStyleReady(true));
    const timer = window.setTimeout(() => map.resize(), 150);

    return () => {
      window.clearTimeout(timer);
      orderMarkers.current.forEach((m) => m.remove());
      masterMarkers.current.forEach((m) => m.remove());
      orderMarkers.current = [];
      masterMarkers.current = [];
      map.remove();
      mapRef.current = null;
      setMapReady(false);
      setStyleReady(false);
    };
  }, []);

  // Смена фильтра — заново подгоняем карту под новый набор пинов
  useEffect(() => {
    boundsFitted.current = false;
  }, [showFinished]);

  // Слой связи мастер → заказ (создаётся после загрузки стиля)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady || map.getSource('order-link')) return;
    map.addSource('order-link', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
    map.addLayer({
      id: 'order-link-casing',
      type: 'line',
      source: 'order-link',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#FFFFFF',
        'line-width': 5,
        'line-opacity': 0.85,
      },
    });
    map.addLayer({
      id: 'order-link',
      type: 'line',
      source: 'order-link',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#10B981',
        'line-width': 2.5,
        'line-dasharray': [2, 1.6],
        'line-opacity': 0.95,
      },
    });
  }, [styleReady]);

  // Пунктирная зелёная линия мастер → взятый заказ (единственный сигнал связи)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;
    const source = map.getSource('order-link') as GeoJSONSource | undefined;
    if (!source) return;
    const features: GeoJSON.Feature[] = [];

    visible.forEach((order) => {
      if (order.status !== 'accepted' && order.status !== 'awaiting_payment') return;
      const master = presenceByMaster.get(masterIdOf(order));
      if (!master || master.lat === null || master.lng === null) return;
      const target = coordsFor(order, regions);
      if (!target) return;
      features.push({
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: [[master.lng, master.lat], [target[1], target[0]]],
        },
      });
    });

    source.setData({ type: 'FeatureCollection', features });
  }, [visible, presenceByMaster, regions, styleReady]);

  // Мастера на смене — таблетка с фото профиля и именем (зелёная/красная = статус)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    masterMarkers.current.forEach((m) => m.remove());
    masterMarkers.current = [];

    onShift.forEach((master) => {
      if (master.lat === null || master.lng === null) return;
      const online = master.status === 'on';
      const color = online ? '#10B981' : '#DC2626';
      const order = visible.find((o) => o.id === master.active_order_id) ||
        visible.find((o) => o.status === 'accepted' && masterIdOf(o) === master.master_id);
      const ad = adByMaster.get(master.master_id);
      const profileName = (ad?.name || master.name || 'Мастер').trim();
      const photo = ad?.photo || '';
      const initial = profileName.charAt(0).toUpperCase();
      const element = document.createElement('div');
      element.style.zIndex = '5';
      // Таблетка: фото профиля + имя (из анкеты), цвет = статус смены.
      element.innerHTML = `<div style="display:flex;cursor:pointer;">
        <div style="display:flex;align-items:center;gap:5px;background:#fff;border:2px solid ${color};border-radius:999px;padding:3px 9px 3px 3px;box-shadow:0 4px 14px rgba(0,0,0,0.28);white-space:nowrap;">
          <span style="position:relative;width:24px;height:24px;border-radius:50%;overflow:hidden;background:${color}22;display:flex;align-items:center;justify-content:center;font:800 11px -apple-system,sans-serif;color:${color};flex:none;">
            <span style="position:absolute;">${esc(initial)}</span>
            ${photo ? `<img src="${esc(photo)}" alt="" style="position:relative;width:100%;height:100%;object-fit:cover;" onerror="this.remove()" />` : ''}
          </span>
          <span style="font:800 10.5px -apple-system,sans-serif;color:#18181b;">${esc(shortName(profileName))}</span>
          ${order ? `<span style="font:700 9.5px -apple-system,sans-serif;color:#71717a;max-width:90px;overflow:hidden;text-overflow:ellipsis;">· ${esc(order.service_name || 'заказ')}</span>` : ''}
        </div>
      </div>`;
      const popup = `<div style="font-family:-apple-system,sans-serif;min-width:190px;">
        <div style="font-size:9px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:${color};margin-bottom:3px;">${online ? 'На смене' : 'Перерыв'}</div>
        <div style="font-size:13px;font-weight:800;color:#18181b;">${esc(master.name || 'Мастер')}</div>
        <div style="font-size:10.5px;color:#71717a;margin-top:3px;">${master.location_source === 'gps' ? 'GPS-позиция' : 'Геопозиция не определена'}</div>
        ${master.started_at ? `<div style="font-size:10.5px;color:#71717a;margin-top:3px;">Смена с ${formatClock(master.started_at)}</div>` : ''}
        ${order ? `<div style="font-size:11px;color:#18181b;font-weight:700;margin-top:7px;">Заказ: ${esc(order.service_name || '')}</div>` : ''}
        <div style="font-size:9px;color:#a1a1aa;margin-top:7px;">Данные ${formatClock(Date.parse(master.updated_at))}</div>
      </div>`;
      const marker = new Marker({ element, anchor: 'bottom' })
        .setLngLat([master.lng, master.lat])
        .setPopup(new Popup({ maxWidth: '250px', closeButton: false, offset: 8 }).setHTML(popup))
        .addTo(map);
      element.addEventListener('click', () => {
        setSelected(null);
        setSelectedMaster(master.master_id);
        map.flyTo({
          center: [master.lng!, master.lat!],
          zoom: Math.max(map.getZoom(), 13),
          duration: 500,
        });
      });
      masterMarkers.current.push(marker);
    });
  }, [onShift, visible, mapReady, adByMaster]);

  // Заказы: плашки со статусом, мастером и временем
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    orderMarkers.current.forEach((m) => m.remove());
    orderMarkers.current = [];
    orderPills.current.clear();
    const bounds = new LngLatBounds();

    visible.forEach((o) => {
      const c = coordsFor(o, regions);
      if (!c) return;
      const [lat, lng] = c;
      const masterFull = masterNameOf(o);
      const timing = timingFor(o, Date.now());
      const badge = displayStatus(o, timing);
      const price = orderPayPrice(o);
      const element = document.createElement('div');
      element.style.zIndex = '3';
      element.innerHTML = orderPillHtml(orderPillText(o, timing, Date.now()));
      orderPills.current.set(o.id, { el: element, order: o });
      const popup = `<div style="font-family:-apple-system,sans-serif;min-width:210px;">
        <div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:${badge.color};margin-bottom:4px;">${esc(badge.label)}${masterFull ? ` · ${esc(masterFull)}` : ''}</div>
        <div style="font-size:13px;font-weight:800;color:#18181b;line-height:1.25;margin-bottom:4px;">${esc(o.service_name || 'Заказ')}</div>
        <div style="font-size:11px;color:#71717a;margin-bottom:6px;">${esc(o.address || '')}</div>
        <div style="font-size:12px;color:#18181b;font-weight:700;">${fmtMoney(price)}</div>
        ${timing.acceptedAt ? `<div style="font-size:10.5px;color:#71717a;margin-top:5px;">Взят в ${formatClock(timing.acceptedAt)}${timing.finishedAt ? ` · выполнен в ${formatClock(timing.finishedAt)}` : ''}</div>` : ''}
        ${timing.workMs !== null ? `<div style="font-size:10.5px;color:#71717a;">Время работы: ${formatDuration(timing.workMs)}</div>` : ''}
        ${timing.schedule ? `<div style="font-size:10.5px;color:#71717a;">График: ${esc(timing.schedule.label)}</div>` : ''}
        ${timing.isLate ? `<div style="font-size:10.5px;font-weight:800;color:#DC2626;margin-top:3px;">Опоздание ${formatLate(timing.lateMs)}</div>` : ''}
        ${o.status === 'completed' && !timing.isLate && timing.schedule ? `<div style="font-size:10.5px;font-weight:800;color:#10B981;margin-top:3px;">Выполнено вовремя</div>` : ''}
        <div style="margin-top:8px;padding:6px 8px;border-radius:10px;background:#18181b;color:#fff;font-size:11px;font-weight:700;text-align:center;">Нажмите на пин, чтобы открыть карточку ниже</div>
      </div>`;
      const marker = new Marker({ element, anchor: 'bottom' })
        .setLngLat([lng, lat])
        .setPopup(new Popup({ maxWidth: '280px', closeButton: false, offset: 8 }).setHTML(popup))
        .addTo(map);
      element.addEventListener('click', () => {
        setSelectedMaster(null);
        setSelected(o.id);
        map.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 13), duration: 500 });
      });
      orderMarkers.current.push(marker);
      bounds.extend([lng, lat]);
    });

    if (!bounds.isEmpty() && !boundsFitted.current) {
      boundsFitted.current = true;
      map.fitBounds(bounds, { padding: 40, maxZoom: 13, duration: 0 });
    }
  }, [visible, regions, mapReady]);

  // Живой таймер/статус на пинах: обновляем текст в уже созданных маркерах,
  // не пересоздавая их (иначе закрывались бы попапы и мигала карта).
  useEffect(() => {
    orderPills.current.forEach(({ el, order }) => {
      el.innerHTML = orderPillHtml(orderPillText(order, timingFor(order, now), now));
    });
  }, [now]);

  const selectedOrder = visible.find((o) => o.id === selected) || null;
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    realOrders.forEach((o) => { c[o.status] = (c[o.status] || 0) + 1; });
    return c;
  }, [realOrders]);

  const orderById = useMemo(() => new Map(realOrders.map((o) => [o.id, o])), [realOrders]);

  return (
    <div className="font-sans space-y-3">
      <div className="bg-white rounded-[20px] p-4 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[14px] font-bold text-zinc-900">Все заказы и мастера на карте</h2>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              {counts.accepted ? `${counts.accepted} в работе · ` : ''}{onShift.length} на смене
              {lateActive ? ` · ${lateActive} с опозданием` : ''}
              {' · '}<span className="text-zinc-400">заявки на модерации — в «Заявках»</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={loading}
            className="shrink-0 p-2 rounded-xl bg-zinc-100 text-zinc-600 active:scale-95 transition-transform disabled:opacity-40"
            title="Обновить"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
        <div className="flex gap-1.5 overflow-x-auto mt-3 -mx-1 px-1">
          <button
            type="button"
            onClick={() => setShowFinished(false)}
            className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold ${!showFinished ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-500'}`}
          >
            Активные {visible.length ? `· ${visible.length}` : ''}
          </button>
          <button
            type="button"
            onClick={() => setShowFinished(true)}
            className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold ${showFinished ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-500'}`}
          >
            Все заказы {orders ? `· ${realOrders.length}` : ''}
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5 mt-2">
          <Legend color="#10B981" label="Одобрена" />
          <Legend color="#8B5CF6" label="В работе" />
          <Legend color="#F97316" label="К оплате" />
          <Legend color="#10B981" label="Мастер на смене" dot />
          <Legend color="#DC2626" label="Перерыв" dot />
          <Legend color="#10B981" label="Выполнено вовремя" />
          <Legend color="#DC2626" label="Опоздание / спор" />
        </div>
        <p className="text-[10px] text-zinc-400 mt-2 leading-relaxed">
          Зелёная пунктирная линия — связь мастера с взятым заказом. Таймер с момента взятия;
          при опоздании плашка и таймер становятся красными (+15 мин к визиту клиента).
        </p>
      </div>

      <div className="relative bg-white rounded-[20px] shadow-sm overflow-hidden">
        <div ref={mapEl} className="h-[420px] w-full" />
        {chief && onShift.length > 0 && (
          <div className="absolute left-2 top-2 z-[500] flex max-w-[calc(100%-72px)] gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {onShift.map((m) => {
              const online = m.status === 'on';
              return (
                <button
                  key={m.master_id}
                  type="button"
                  title={`${m.name || 'Мастер'} · ${online ? 'на смене' : 'перерыв'}`}
                  onClick={() => {
                    if (m.lat !== null && m.lng !== null && mapRef.current) {
                      mapRef.current.flyTo({
                        center: [m.lng, m.lat],
                        zoom: Math.max(mapRef.current.getZoom(), 14),
                        duration: 500,
                      });
                    }
                    setSelected(null);
                    setSelectedMaster(m.master_id);
                  }}
                  className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border-2 border-white px-2.5 py-1 text-[10px] font-bold text-white shadow-[0_4px_14px_rgba(0,0,0,0.18)] active:scale-95 transition-transform ${online ? 'bg-emerald-500' : 'bg-red-600'}`}
                >
                  <Radio size={10} />
                  <span className="max-w-[110px] truncate">{shortName(m.name || 'Мастер')}</span>
                  <span className="font-semibold opacity-80">{online ? 'на смене' : 'перерыв'}</span>
                </button>
              );
            })}
          </div>
        )}
        {!orders && (
          <div className="absolute inset-0 flex items-center justify-center bg-white/70">
            <Loader2 size={22} className="animate-spin text-zinc-400" />
          </div>
        )}
        {orders && visible.length === 0 && onShift.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/80 text-center px-6 pointer-events-none">
            <MapPin size={26} className="text-zinc-300 mb-2" />
            <p className="text-[12px] font-semibold text-zinc-500">Нет активных заказов и мастеров на смене</p>
          </div>
        )}
      </div>

      <div className="bg-white rounded-[20px] p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2 mb-2">
          <p className="text-[12px] font-bold text-zinc-900 flex items-center gap-1.5">
            <Users size={14} className="text-emerald-500" /> Мастера на смене
          </p>
          <span className="text-[10px] font-bold text-zinc-400">{onShift.length}</span>
        </div>
        {onShift.length === 0 ? (
          <p className="text-[11px] text-zinc-400">Пока никто не вышел на смену. Позиция появляется после «Начать смену» в кабинете мастера.</p>
        ) : (
          <div className="space-y-2">
            {onShift.map((m) => {
              const order = (m.active_order_id ? orderById.get(m.active_order_id) : null)
                || realOrders.find((o) => o.status === 'accepted' && masterIdOf(o) === m.master_id)
                || null;
              const timing = order ? timingFor(order, now) : null;
              return (
                <button
                  key={m.master_id}
                  type="button"
                  onClick={() => {
                    if (m.lat !== null && m.lng !== null && mapRef.current) {
                      mapRef.current.flyTo({ center: [m.lng, m.lat], zoom: 14, duration: 500 });
                    }
                    setSelected(null);
                    setSelectedMaster(m.master_id);
                  }}
                  className="w-full flex items-center gap-2.5 text-left p-2.5 rounded-xl bg-zinc-50 active:bg-zinc-100 transition-colors"
                >
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white ${m.status === 'on' ? 'bg-emerald-500' : 'bg-red-600'}`}>
                    <Radio size={14} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12px] font-bold text-zinc-900 truncate">{m.name || 'Мастер'}</span>
                    <span className="block text-[10px] text-zinc-500 truncate">
                      {m.status === 'on' ? 'На смене' : 'Перерыв'}
                      {m.started_at ? ` · с ${formatClock(m.started_at)}` : ''}
                      {m.location_source !== 'gps' ? ' · без геопозиции' : ''}
                      {order ? ` · ${order.service_name || 'заказ'}` : ''}
                    </span>
                  </span>
                  {timing?.acceptedAt && (
                    <span className="shrink-0 text-right">
                      <span className={`block text-[10px] font-bold ${timing.isLate ? 'text-red-600' : 'text-zinc-700'}`}>{formatDuration(timing.workMs ?? now - timing.acceptedAt)}</span>
                      {timing.isLate && <span className="block text-[9px] font-bold text-red-500">опоздание</span>}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {selectedMaster ? (
        <MasterCard
          masterId={selectedMaster}
          presence={presenceByMaster.get(selectedMaster) ?? null}
          ad={masterAds.find((a) => a.master_id === selectedMaster) ?? null}
          phoneFallback={
            orders
              ?.filter((o) => masterIdOf(o) === selectedMaster && o.metadata?.master_phone)
              .map((o) => String(o.metadata?.master_phone || ''))
              .find(Boolean) || null
          }
          order={
            orderById.get(String(presenceByMaster.get(selectedMaster)?.active_order_id || '')) ||
            realOrders.find((o) => o.status === 'accepted' && masterIdOf(o) === selectedMaster) ||
            null
          }
          onClose={() => setSelectedMaster(null)}
          onOpenOrder={(id) => {
            setSelectedMaster(null);
            setSelected(id);
          }}
        />
      ) : selectedOrder ? (
        <SelectedCard
          order={selectedOrder}
          now={now}
          onClose={() => setSelected(null)}
        />
      ) : (
        <div className="bg-white rounded-[20px] p-4 shadow-sm">
          <p className="text-[11px] font-bold text-zinc-500 mb-2">Нажмите на пин или мастера — откроется карточка.</p>
          <div className="space-y-2">
            {visible.slice(0, 10).map((o) => {
              const timing = timingFor(o, now);
              const badge = displayStatus(o, timing);
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => {
                    setSelectedMaster(null);
                    setSelected(o.id);
                    const c = coordsFor(o, regions);
                    if (c && mapRef.current) {
                      mapRef.current.flyTo({ center: [c[1], c[0]], zoom: 14, duration: 500 });
                    }
                  }}
                  className="w-full flex items-center gap-2.5 text-left p-2.5 rounded-xl hover:bg-zinc-50 active:scale-[0.99] transition"
                >
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: badge.color }} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12px] font-bold text-zinc-900 truncate">{o.service_name || 'Заказ'}</span>
                    <span className="block text-[10px] text-zinc-500 truncate">
                      {badge.label}{masterNameOf(o) ? ` · ${masterNameOf(o)}` : ''} · {o.address || 'адрес не указан'}
                    </span>
                    {(timing.acceptedAt || timing.schedule || timing.finishedAt) && (
                      <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[9.5px]">
                        {timing.acceptedAt && <span className="text-zinc-500">взят {formatClock(timing.acceptedAt)}</span>}
                        {timing.finishedAt && <span className="text-zinc-500">выполнен {formatClock(timing.finishedAt)}</span>}
                        {timing.workMs !== null && <span className="font-bold text-zinc-700">за {formatDuration(timing.workMs)}</span>}
                        {timing.isLate && <span className="font-bold text-red-500">опоздание {formatLate(timing.lateMs)}</span>}
                        {o.status === 'completed' && !timing.isLate && timing.schedule && <span className="font-bold text-emerald-600">выполнено вовремя</span>}
                      </span>
                    )}
                  </span>
                  <span className="text-[11px] font-bold text-zinc-700 shrink-0">{fmtMoney(orderPayPrice(o))}</span>
                </button>
              );
            })}
            {visible.length === 0 && (
              <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                <Package size={14} /> Заказов пока нет
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SelectedCard({
  order, now, onClose,
}: {
  order: ServiceRequest;
  now: number;
  onClose: () => void;
}) {
  const m = order.metadata || {};
  const timing = timingFor(order, now);
  const badge = displayStatus(order, timing);
  const activeWork = timing.workMs ?? (timing.acceptedAt ? now - timing.acceptedAt : null);

  return (
    <div className="bg-white rounded-[20px] p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[9.5px] font-black uppercase tracking-wider" style={{ background: badge.color, color: badge.text }}>
            {badge.label}
          </span>
          <h3 className="text-[13px] font-bold text-zinc-900 mt-1.5 leading-tight">{order.service_name || 'Заказ'}</h3>
          <p className="text-[11px] text-zinc-500 mt-0.5">{order.address || 'Адрес не указан'}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Закрыть карточку" className="shrink-0 p-1.5 rounded-full bg-zinc-100 text-zinc-500 active:scale-90 transition">
          <X size={13} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 mt-3">
        <Info label="Сумма" value={fmtMoney(orderPayPrice(order))} />
        <Info label="Создан" value={formatDateTime(Date.parse(order.created_at))} />
        <Info label="Мастер" value={m.master_name ? String(m.master_name) : 'не взят'} />
        <Info label="Телефон мастера" value={m.master_phone ? String(m.master_phone) : '—'} />
        <Info label="Взят" value={formatDateTime(timing.acceptedAt)} />
        <Info label="Выполнен" value={formatDateTime(timing.finishedAt)} />
        <Info label={timing.state === 'done' ? 'Время работы' : 'В работе'} value={formatDuration(activeWork)} danger={timing.isLate} />
        <Info label="График клиента" value={timing.schedule?.label ?? 'не указан'} />
        <Info
          label="Опоздание"
          value={timing.isLate ? formatLate(timing.lateMs) : (timing.schedule ? 'нет' : '—')}
          danger={timing.isLate}
        />
      </div>

      {(timing.acceptedAt || timing.schedule) && (
        <div className="mt-2 rounded-xl bg-zinc-50 px-3 py-2.5 space-y-1">
          {timing.acceptedAt && (
            <div className="flex items-center justify-between text-[10.5px]">
              <span className="flex items-center gap-1 text-zinc-500"><Clock size={11} /> Взятие заказа</span>
              <span className="font-bold text-zinc-800">{formatClock(timing.acceptedAt)}</span>
            </div>
          )}
          {timing.finishedAt && (
            <div className="flex items-center justify-between text-[10.5px]">
              <span className="flex items-center gap-1 text-zinc-500"><CheckCircle2 size={11} /> Выполнен</span>
              <span className="font-bold text-zinc-800">{formatClock(timing.finishedAt)}</span>
            </div>
          )}
          <div className="flex items-center justify-between text-[10.5px]">
            <span className="flex items-center gap-1 text-zinc-500"><Timer size={11} /> Время работы</span>
            <span className={`font-bold ${timing.isLate ? 'text-red-600' : 'text-zinc-800'}`}>{formatDuration(activeWork)}</span>
          </div>
          {timing.schedule && (
            <div className="flex items-center justify-between text-[10.5px]">
              <span className="text-zinc-500">График клиента</span>
              <span className="font-bold text-zinc-800">{timing.schedule.label}</span>
            </div>
          )}
          {timing.isLate && (
            <div className="flex items-center gap-1.5 rounded-lg bg-red-50 px-2 py-1 text-[10.5px] font-bold text-red-600">
              <AlertTriangle size={11} /> Опоздание {formatLate(timing.lateMs)}
            </div>
          )}
          {order.status === 'completed' && !timing.isLate && timing.schedule && (
            <div className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2 py-1 text-[10.5px] font-bold text-emerald-600">
              <CheckCircle2 size={11} /> Выполнено вовремя
            </div>
          )}
          {order.status === 'completed' && order.metadata?.feedback?.resolved === false && (
            <div className="flex items-center gap-1.5 rounded-lg bg-red-50 px-2 py-1 text-[10.5px] font-bold text-red-600">
              <AlertTriangle size={11} /> Открыт спор: клиент не подтвердил решение
            </div>
          )}
        </div>
      )}

      {order.client_phone && (
        <a
          href={`tel:${order.client_phone}`}
          className="mt-3 flex items-center justify-center gap-1.5 w-full py-2.5 rounded-xl bg-zinc-900 text-white text-[11.5px] font-bold active:scale-[0.98] transition"
        >
          <Phone size={13} /> {order.client_phone}
        </a>
      )}
      {m.description && <p className="text-[11px] text-zinc-600 mt-2 leading-relaxed">{String(m.description)}</p>}
    </div>
  );
}

/** Панель мастера по тапу: статус смены + контакты для связи */
function MasterCard({
  masterId, presence, ad, phoneFallback, order, onClose, onOpenOrder,
}: {
  masterId: string;
  presence: Presence | null;
  ad: MasterAd | null;
  phoneFallback: string | null;
  order: ServiceRequest | null;
  onClose: () => void;
  onOpenOrder: (id: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(t);
  }, [copied]);

  // Часы карточки: «В работе 12:34» должны идти — тикаем раз в 15 секунд,
  // impure Date.now() в рендере запрещён (правило purity)
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(t);
  }, []);

  const name = presence?.name || ad?.master_name || 'Мастер';
  const phone = (ad?.phone || phoneFallback || '').trim();
  const photo = ad?.photos?.[0] || '';
  const online = presence?.status === 'on';
  const timing = order ? timingFor(order, now) : null;

  const copyPhone = () => {
    if (!phone) return;
    try {
      void navigator.clipboard.writeText(phone);
      setCopied(true);
    } catch { /* clipboard недоступен */ }
  };

  return (
    <div className="bg-white rounded-[20px] p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- внешнее фото анкеты
            <img src={photo} alt="" className="h-11 w-11 rounded-full object-cover border-2 border-white shadow" />
          ) : (
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white ${online ? 'bg-emerald-500' : presence ? 'bg-red-600' : 'bg-zinc-400'}`}>
              <Radio size={18} />
            </span>
          )}
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[9.5px] font-black uppercase tracking-wider text-white" style={{ background: online ? '#10B981' : presence ? '#DC2626' : '#71717A' }}>
              {presence ? (online ? 'На смене' : 'Перерыв') : 'Не в сети'}
            </span>
            <h3 className="text-[13px] font-bold text-zinc-900 mt-1 leading-tight truncate">{name}</h3>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Закрыть карточку" className="shrink-0 p-1.5 rounded-full bg-zinc-100 text-zinc-500 active:scale-90 transition">
          <X size={13} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 mt-3">
        <Info label="ID" value={masterId} />
        <Info label="Смена" value={presence?.started_at ? `с ${formatClock(presence.started_at)}` : '—'} />
        <Info label="Позиция" value={presence ? (presence.location_source === 'gps' ? 'GPS' : 'нет геопозиции') : 'нет данных'} />
        <Info label="Данные" value={presence ? formatClock(Date.parse(presence.updated_at)) : '—'} />
      </div>

      {order && (
        <button
          type="button"
          onClick={() => onOpenOrder(order.id)}
          className="mt-2 w-full flex items-center justify-between gap-2 rounded-xl bg-zinc-50 px-3 py-2.5 active:bg-zinc-100 transition-colors text-left"
        >
          <span className="min-w-0">
            <span className="block text-[11px] font-bold text-zinc-900 truncate">Заказ: {order.service_name || 'заказ'}</span>
            <span className="block text-[10px] text-zinc-500 truncate">{order.address || 'адрес не указан'}</span>
          </span>
          <span className="text-[11px] font-bold text-zinc-700 shrink-0">{fmtMoney(orderPayPrice(order))}</span>
        </button>
      )}
      {timing?.acceptedAt && (
        <div className="mt-2 flex items-center justify-between text-[10.5px]">
          <span className="flex items-center gap-1 text-zinc-500"><Timer size={11} /> В работе</span>
          <span className={`font-bold ${timing.isLate ? 'text-red-600' : 'text-zinc-800'}`}>
            {formatDuration(timing.workMs ?? now - timing.acceptedAt)}
            {timing.isLate ? ' · опоздание' : ''}
          </span>
        </div>
      )}

      {phone ? (
        <div className="mt-3 flex gap-2">
          <a
            href={`tel:${phone.replace(/[^\d+]/g, '')}`}
            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-zinc-900 text-white text-[11.5px] font-bold active:scale-[0.98] transition"
          >
            <Phone size={13} /> Позвонить
          </a>
          <button
            type="button"
            onClick={copyPhone}
            className="flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-zinc-100 text-zinc-700 text-[11.5px] font-bold active:scale-[0.98] transition"
            title="Скопировать номер"
          >
            {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
            <span className="tabular-nums">{copied ? 'Скопировано' : phone}</span>
          </button>
        </div>
      ) : (
        <p className="mt-3 text-[10.5px] text-zinc-400">Телефон не указан — появится после анкеты мастера.</p>
      )}
    </div>
  );
}

function Legend({ color, label, dot }: { color: string; label: string; dot?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-50 px-2 py-1 text-[9.5px] font-bold text-zinc-600">
      {dot
        ? <span className="w-2.5 h-2.5 rounded-full border-2 border-white ring-1 ring-zinc-300" style={{ background: color }} />
        : <span className="w-2 h-2 rounded-full" style={{ background: color }} />}
      {label}
    </span>
  );
}

function Info({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="bg-zinc-50 rounded-xl px-2.5 py-2">
      <p className="text-[9px] font-bold uppercase tracking-wider text-zinc-400">{label}</p>
      <p className={`text-[11.5px] font-semibold truncate ${danger ? 'text-red-600' : 'text-zinc-800'}`}>{value}</p>
    </div>
  );
}
