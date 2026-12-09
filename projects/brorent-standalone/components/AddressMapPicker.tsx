'use client';

import { useEffect, useRef } from 'react';
import { Map as MapLibreMap, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

type LatLng = { lat: number; lng: number };

type Props = {
  /** Центр карты — выбранный город (регион) клиента */
  center: LatLng;
  /** Выбранная точка (null — маркера нет) */
  value: LatLng | null;
  /** Клик по карте / перетаскивание маркера */
  onPick: (c: LatLng) => void;
};

/**
 * Выбор точки адреса на карте в заявке мастеру: клик ставит перетаскиваемый
 * маркер, координаты уходят в заявку напрямую (без геокодинга текста адреса).
 */
export default function AddressMapPicker({ center, value, onPick }: Props) {
  const el = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const onPickRef = useRef(onPick);
  const valueRef = useRef(value);
  const centerRef = useRef(center);
  // «Последние» пропсы для колбэков карты — обновляем после рендера (эффект),
  // а не в теле компонента (правило refs)
  useEffect(() => {
    onPickRef.current = onPick;
    valueRef.current = value;
    centerRef.current = center;
  });

  useEffect(() => {
    if (!el.current || mapRef.current) return;
    setWorkerUrl(`${window.location.origin}/api/map/worker`);
    const start = valueRef.current;
    const c0 = centerRef.current;
    const map = new MapLibreMap({
      container: el.current,
      style: `${window.location.origin}/api/map/style`,
      center: start ? [start.lng, start.lat] : [c0.lng, c0.lat],
      zoom: start ? 15 : 11,
      attributionControl: false,
    });
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
    mapRef.current = map;
    const timer = window.setTimeout(() => map.resize(), 150);

    const placeMarker = (c: LatLng) => {
      if (!markerRef.current) {
        const m = new Marker({ draggable: true }).setLngLat([c.lng, c.lat]).addTo(map);
        m.on('dragend', () => {
          const p = m.getLngLat();
          onPickRef.current({ lat: p.lat, lng: p.lng });
        });
        markerRef.current = m;
      } else {
        markerRef.current.setLngLat([c.lng, c.lat]);
      }
    };
    if (start) placeMarker(start);
    map.on('click', (e) => {
      const c = { lat: e.lngLat.lat, lng: e.lngLat.lng };
      placeMarker(c);
      onPickRef.current(c);
    });

    return () => {
      window.clearTimeout(timer);
      markerRef.current?.remove();
      markerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Смена города (карта ещё не показана) — переносим центр; точки с карты не трогаем
  useEffect(() => {
    const map = mapRef.current;
    if (!map || value) return;
    map.easeTo({ center: [center.lng, center.lat], duration: 300 });
  }, [center.lat, center.lng, value]);

  // Внешнее изменение точки («Убрать точку», reverse-сброс) — синхронизируем маркер
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!value) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (!markerRef.current) {
      const m = new Marker({ draggable: true }).setLngLat([value.lng, value.lat]).addTo(map);
      m.on('dragend', () => {
        const p = m.getLngLat();
        onPickRef.current({ lat: p.lat, lng: p.lng });
      });
      markerRef.current = m;
      return;
    }
    const cur = markerRef.current.getLngLat();
    if (Math.abs(cur.lat - value.lat) > 1e-7 || Math.abs(cur.lng - value.lng) > 1e-7) {
      markerRef.current.setLngLat([value.lng, value.lat]);
    }
  }, [value]);

  return <div ref={el} className="h-[200px] rounded-xl overflow-hidden border border-zinc-200 bg-zinc-100" />;
}
