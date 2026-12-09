import { NextRequest, NextResponse } from 'next/server';

/**
 * Геокодинг точного адреса клиента (OpenStreetMap Nominatim).
 * - forward:  ?q=адрес      → координаты (заявка уходит на карту мастера по ним);
 * - reverse:  ?lat&lng      → адрес точки, выбранной на карте в заявке.
 * Если не найдено — честно { ok: false } (без выдуманных координат).
 */

type GeoHit = { lat: number; lng: number; display_name: string };

/** Кеш запросов (защита лимита Nominatim 1 req/s на IP) */
const CACHE_TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { hit: GeoHit | null; at: number }>();
let lastCallAt = 0;

function normalize(q: string): string {
  return q.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Один запрос к Nominatim с общим rate-limit 1 req/s */
async function nominatim(path: string, params: Record<string, string>): Promise<unknown> {
  const wait = lastCallAt + 1100 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCallAt = Date.now();

  const url = new URL(`https://nominatim.openstreetmap.org/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'BroverseClient/1.0 (https://broverse-client.vercel.app; geocode)',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  return res.json();
}

function remember(key: string, hit: GeoHit | null): void {
  cache.set(key, { hit, at: Date.now() });
  if (cache.size > 500) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
}

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const q = (url.searchParams.get('q') || '').trim();
  const latParam = url.searchParams.get('lat');
  const lngParam = url.searchParams.get('lng');

  // Reverse: координаты точки на карте → адрес (точка — истина, текст только для вида)
  if (latParam && lngParam) {
    const lat = Number(latParam);
    const lng = Number(lngParam);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return NextResponse.json({ ok: false, error: 'Некорректные координаты' }, { status: 400 });
    }
    const key = `rev:${lat.toFixed(5)},${lng.toFixed(5)}`;
    const cached = cache.get(key);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      return NextResponse.json(cached.hit ? { ok: true, ...cached.hit } : { ok: false });
    }
    try {
      const row = (await nominatim('reverse', {
        format: 'json',
        lat: String(lat),
        lon: String(lng),
        'accept-language': 'ru',
      })) as { display_name?: string };
      const hit: GeoHit | null =
        row && typeof row.display_name === 'string' && row.display_name
          ? { lat, lng, display_name: row.display_name }
          : null;
      remember(key, hit);
      return NextResponse.json(hit ? { ok: true, ...hit } : { ok: false });
    } catch {
      return NextResponse.json({ ok: false, error: 'Сервис геокодинга недоступен' }, { status: 502 });
    }
  }

  if (q.length < 5 || q.length > 300) {
    return NextResponse.json({ ok: false, error: 'Слишком короткий адрес' }, { status: 400 });
  }

  const key = normalize(q);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return NextResponse.json(cached.hit ? { ok: true, ...cached.hit } : { ok: false });
  }

  try {
    const rows = (await nominatim('search', {
      format: 'json',
      limit: '1',
      addressdetails: '0',
      'accept-language': 'ru',
      countrycodes: 'ru',
      q,
    })) as { lat: string; lon: string; display_name?: string }[];
    const first = Array.isArray(rows) ? rows[0] : undefined;
    const lat = first ? Number(first.lat) : NaN;
    const lng = first ? Number(first.lon) : NaN;
    const hit: GeoHit | null =
      first && Number.isFinite(lat) && Number.isFinite(lng)
        ? { lat, lng, display_name: String(first.display_name || q) }
        : null;

    remember(key, hit);
    return NextResponse.json(hit ? { ok: true, ...hit } : { ok: false });
  } catch {
    return NextResponse.json({ ok: false, error: 'Сервис геокодинга недоступен' }, { status: 502 });
  }
}
