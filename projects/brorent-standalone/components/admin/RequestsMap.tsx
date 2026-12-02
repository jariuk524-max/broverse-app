'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, MapPin, Phone, X, CheckCircle2, XCircle, Package, RefreshCw } from 'lucide-react';
import { orderPayPrice, STATUS_LABEL, type ServiceRequest, type RequestStatus } from '@/lib/requests';
import {
  Map as MapLibreMap, Marker, Popup, NavigationControl, setWorkerUrl,
  LngLatBounds,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

type Region = { id: string; name: string; lat: number; lng: number };

const STATUS_PILL: Record<RequestStatus, { bg: string; text: string }> = {
  new: { bg: '#0EA5E9', text: '#fff' },
  review: { bg: '#F59E0B', text: '#fff' },
  approved: { bg: '#10B981', text: '#fff' },
  accepted: { bg: '#8B5CF6', text: '#fff' },
  awaiting_payment: { bg: '#F97316', text: '#fff' },
  rejected: { bg: '#94A3B8', text: '#fff' },
  completed: { bg: '#64748B', text: '#fff' },
};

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

function isRealOrder(order: ServiceRequest): boolean {
  if (order.service_name === 'Анкета мастера') return false;
  if (order.service_name === 'Заявка на запуск города') return false;
  if (order.metadata?.region_notify) return false;
  if (order.metadata?.domain === 'master') return false;
  return true;
}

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

function pillHtml(o: ServiceRequest): string {
  const st = STATUS_PILL[o.status] || STATUS_PILL.new;
  const label = STATUS_LABEL[o.status] || o.status;
  const price = orderPayPrice(o);
  const city = String(o.metadata?.city || o.address || '').slice(0, 28);
  return `<div style="display:flex;flex-direction:column;align-items:center;cursor:pointer;">
    <div style="padding:6px 10px;border-radius:999px;background:${st.bg};color:${st.text};font:800 10px -apple-system,sans-serif;white-space:nowrap;border:2px solid #fff;box-shadow:0 4px 14px rgba(0,0,0,0.18);">
      ${esc(label)}${price !== null ? ` · ${price.toLocaleString('ru-RU')} ₽` : ''}${city ? ` · ${esc(city)}` : ''}
    </div>
    <div style="width:2px;height:7px;background:${st.bg};opacity:.55;"></div>
    <div style="width:7px;height:7px;border-radius:50%;background:${st.bg};"></div>
  </div>`;
}

/**
 * Карта заявок (модерация): пины new/review (+ выбранный статус),
 * тап → карточка с «Одобрить» / «Отклонить».
 */
export default function RequestsMap({
  orders,
  busyId,
  onAct,
  onReload,
  hiddenCount = 0,
}: {
  orders: ServiceRequest[];
  busyId: string | null;
  onAct: (o: ServiceRequest, action: 'approved' | 'rejected') => void;
  onReload?: () => void;
  /** Сколько заявок вне карты модерации (approved и др. — на карте мастеров / в списке) */
  hiddenCount?: number;
}) {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const [regions, setRegions] = useState<Region[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const boundsFitted = useRef(false);

  const list = useMemo(() => orders.filter(isRealOrder), [orders]);

  useEffect(() => {
    fetch('/api/regions', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (Array.isArray(j?.regions)) setRegions(j.regions as Region[]); })
      .catch(() => {});
  }, []);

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
    const timer = window.setTimeout(() => map.resize(), 150);
    return () => {
      window.clearTimeout(timer);
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Смена набора заявок — сброс подгонки (до эффекта пинов)
  useEffect(() => {
    boundsFitted.current = false;
  }, [list]);

  // Пины заявок
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    const bounds = new LngLatBounds();

    list.forEach((o) => {
      const c = coordsFor(o, regions);
      if (!c) return;
      const [lat, lng] = c;
      const st = STATUS_PILL[o.status] || STATUS_PILL.new;
      const element = document.createElement('div');
      element.style.zIndex = '3';
      element.innerHTML = pillHtml(o);
      const popup = `<div style="font-family:-apple-system,sans-serif;min-width:190px;">
        <div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;color:${st.bg};margin-bottom:4px;">${esc(STATUS_LABEL[o.status] || o.status)}</div>
        <div style="font-size:13px;font-weight:800;color:#18181b;line-height:1.25;margin-bottom:4px;">${esc(o.service_name || 'Заявка')}</div>
        <div style="font-size:11px;color:#71717a;margin-bottom:6px;">${esc(o.address || '')}</div>
        <div style="margin-top:8px;padding:6px 8px;border-radius:10px;background:#18181b;color:#fff;font-size:11px;font-weight:700;text-align:center;">Нажмите на пин — карточка с действием ниже</div>
      </div>`;
      const marker = new Marker({ element, anchor: 'bottom' })
        .setLngLat([lng, lat])
        .setPopup(new Popup({ maxWidth: '260px', closeButton: false, offset: 8 }).setHTML(popup))
        .addTo(map);
      element.addEventListener('click', () => {
        setSelected(o.id);
        map.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 13), duration: 500 });
      });
      markersRef.current.push(marker);
      bounds.extend([lng, lat]);
    });

    if (!bounds.isEmpty() && !boundsFitted.current) {
      boundsFitted.current = true;
      map.fitBounds(bounds, { padding: 40, maxZoom: 13, duration: 0 });
    }
  }, [list, regions, mapReady]);

  const selectedOrder = list.find((o) => o.id === selected) || null;

  return (
    <div className="font-sans space-y-3">
      <div className="relative bg-white rounded-[20px] shadow-sm overflow-hidden">
        <div ref={mapEl} className="h-[420px] w-full" />
        {!mapReady && (
          <div className="absolute inset-0 flex items-center justify-center bg-white/70">
            <Loader2 size={22} className="animate-spin text-zinc-400" />
          </div>
        )}
        {mapReady && list.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/80 text-center px-6 pointer-events-none">
            <MapPin size={26} className="text-zinc-300 mb-2" />
            <p className="text-[12px] font-semibold text-zinc-500">
              {hiddenCount > 0
                ? 'Нет заявок на модерации в этом фильтре'
                : 'Нет заявок в этом фильтре'}
            </p>
            {hiddenCount > 0 && (
              <p className="text-[10.5px] text-zinc-400 mt-1">
                {hiddenCount} шт. — в списке и на карте мастеров (после одобрения)
              </p>
            )}
          </div>
        )}
        {onReload && (
          <button
            type="button"
            onClick={onReload}
            className="absolute right-2 top-2 z-[500] p-2 rounded-xl bg-white text-zinc-600 shadow active:scale-95 transition-transform"
            title="Обновить"
          >
            <RefreshCw size={14} />
          </button>
        )}
      </div>

      {selectedOrder ? (
        <RequestCard
          order={selectedOrder}
          busy={busyId === selectedOrder.id}
          onAct={onAct}
          onClose={() => setSelected(null)}
        />
      ) : (
        <div className="bg-white rounded-[20px] p-4 shadow-sm">
          <p className="text-[11px] font-bold text-zinc-500 mb-2">Нажмите на пин — откроется карточка с «Одобрить» / «Отклонить».</p>
          {list.length === 0 ? (
            <div className="flex items-center gap-2 text-[11px] text-zinc-400">
              <Package size={14} /> Заявок пока нет
            </div>
          ) : (
            <div className="space-y-2">
              {list.slice(0, 8).map((o) => {
                const st = STATUS_PILL[o.status] || STATUS_PILL.new;
                return (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => {
                      setSelected(o.id);
                      const c = coordsFor(o, regions);
                      if (c && mapRef.current) {
                        mapRef.current.flyTo({ center: [c[1], c[0]], zoom: 14, duration: 500 });
                      }
                    }}
                    className="w-full flex items-center gap-2.5 text-left p-2.5 rounded-xl hover:bg-zinc-50 active:scale-[0.99] transition"
                  >
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: st.bg }} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12px] font-bold text-zinc-900 truncate">{o.service_name || 'Заявка'}</span>
                      <span className="block text-[10px] text-zinc-500 truncate">
                        {STATUS_LABEL[o.status] || o.status} · {o.client_phone || '—'} · {o.address || 'адрес не указан'}
                      </span>
                    </span>
                    <span className="text-[11px] font-bold text-zinc-700 shrink-0">
                      {orderPayPrice(o) !== null ? `${orderPayPrice(o)!.toLocaleString('ru-RU')} ₽` : '—'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function RequestCard({
  order, busy, onAct, onClose,
}: {
  order: ServiceRequest;
  busy: boolean;
  onAct: (o: ServiceRequest, action: 'approved' | 'rejected') => void;
  onClose: () => void;
}) {
  const m = order.metadata || {};
  const price = orderPayPrice(order);
  const st = STATUS_PILL[order.status] || STATUS_PILL.new;
  const canApprove = order.status !== 'approved' && order.status !== 'rejected';
  const canReject = order.status !== 'rejected';

  const photos = Array.isArray(m.photos) && m.photos.length > 0
    ? m.photos
    : Array.isArray(m.client_photos) && m.client_photos.length > 0
      ? m.client_photos
      : m.photo ? [m.photo] : [];

  return (
    <div className="bg-white rounded-[20px] p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[9.5px] font-black uppercase tracking-wider"
            style={{ background: st.bg, color: st.text }}
          >
            {STATUS_LABEL[order.status] || order.status}
          </span>
          <h3 className="text-[13px] font-bold text-zinc-900 mt-1.5 leading-tight">{order.service_name || 'Заявка'}</h3>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            {new Date(order.created_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })}
            {m.domain ? ` · ${m.domain}` : ''}
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Закрыть карточку" className="shrink-0 p-1.5 rounded-full bg-zinc-100 text-zinc-500 active:scale-90 transition">
          <X size={13} />
        </button>
      </div>

      <div className="space-y-1 mt-3">
        {order.client_phone && (
          <p className="text-[12px] text-zinc-600">
            <span>📞 Телефон: </span>
            <a href={`tel:${order.client_phone}`} className="font-semibold text-zinc-800 underline decoration-zinc-300">{order.client_phone}</a>
          </p>
        )}
        {order.client_name && <p className="text-[12px] text-zinc-600">👤 Имя: <span className="font-semibold text-zinc-800">{order.client_name}</span></p>}
        {m.city && <p className="text-[12px] text-zinc-600">🏙 Город: <span className="font-semibold text-zinc-800">{String(m.city)}</span></p>}
        {order.address && <p className="text-[12px] text-zinc-600">📍 Адрес: <span className="font-semibold text-zinc-800">{order.address}</span></p>}
        {price !== null && <p className="text-[12px] text-zinc-600">💰 Цена: <span className="font-semibold text-zinc-800">{price.toLocaleString('ru-RU')} ₽</span></p>}
        {m.master_id && (
          <p className="text-[12px] text-zinc-600">🎯 Направлено мастеру: <span className="font-semibold text-zinc-800">{m.master_name || '—'}{m.master_phone ? ` · ${m.master_phone}` : ''}</span></p>
        )}
        {m.description && <p className="text-[12px] text-zinc-600">📝 Описание: <span className="font-semibold text-zinc-800">{String(m.description)}</span></p>}
        {m.comment && <p className="text-[12px] text-zinc-600">💬 Комментарий: <span className="font-semibold text-zinc-800">{String(m.comment)}</span></p>}
        {m.decline_reason && <p className="text-[12px] text-zinc-600">🚫 Причина отклонения: <span className="font-semibold text-zinc-800">{String(m.decline_reason)}</span></p>}
        {m.unlock_direction && (
          <span className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-2 py-0.5 text-[10px] font-bold text-white">
            Открытие направления · {m.unlock_direction}
          </span>
        )}
        {photos.length > 0 && (
          <div className="pt-1 grid grid-cols-2 gap-1.5">
            {photos.slice(0, 6).map((src, i) => (
              <a key={`${i}-${String(src).slice(0, 16)}`} href={String(src)} target="_blank" rel="noreferrer">
                <img src={String(src)} alt={`Фото заявки ${i + 1}`} className="w-full max-h-48 object-cover rounded-xl" />
              </a>
            ))}
          </div>
        )}
      </div>

      {(canApprove || canReject) && (
        <div className="flex gap-2 mt-3">
          {canApprove && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onAct(order, 'approved')}
              className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold active:scale-[0.98] transition-transform disabled:opacity-40"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />} Одобрить
            </button>
          )}
          {canReject && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onAct(order, 'rejected')}
              className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white text-zinc-500 border border-zinc-200 text-[12px] font-bold active:scale-[0.98] transition-transform disabled:opacity-40"
            >
              <XCircle size={13} /> Отклонить
            </button>
          )}
        </div>
      )}
      {order.client_phone && (
        <a
          href={`tel:${order.client_phone}`}
          className="mt-2 flex items-center justify-center gap-1.5 w-full py-2.5 rounded-xl bg-zinc-100 text-zinc-700 text-[11.5px] font-bold active:scale-[0.98] transition"
        >
          <Phone size={13} /> Позвонить клиенту
        </a>
      )}
    </div>
  );
}
