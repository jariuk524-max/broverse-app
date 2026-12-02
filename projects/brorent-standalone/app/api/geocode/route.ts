import { NextRequest, NextResponse } from 'next/server';

/**
 * Геокодинг точного адреса клиента (OpenStreetMap Nominatim).
 * Заявка уходит на карту мастера именно по этим координатам.
 * Если адрес не найден — честно { ok: false } (без выдуманных координат).
 */

type GeoHit = { lat: number; lng: number; display_name: string };

/** Кеш запросов (защита лимита Nominatim 1 req/s на IP) */
const CACHE_TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { hit: GeoHit | null; at: number }>();
let lastCallAt = 0;

function normalize(q: string): string {
  return q.trim().replace(/\s+/g, ' ').toLowerCase();
}

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const q = (new URL(req.url).searchParams.get('q') || '').trim();
  if (q.length < 5 || q.length > 300) {
    return NextResponse.json({ ok: false, error: 'Слишком короткий адрес' }, { status: 400 });
  }

  const key = normalize(q);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return NextResponse.json(cached.hit ? { ok: true, ...cached.hit } : { ok: false });
  }

  try {
    // Не чаще одного запроса в секунду — политика Nominatim
    const wait = lastCallAt + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCallAt = Date.now();

    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('format', 'json');
    url.searchParams.set('limit', '1');
    url.searchParams.set('addressdetails', '0');
    url.searchParams.set('accept-language', 'ru');
    url.searchParams.set('countrycodes', 'ru');
    url.searchParams.set('q', q);

    const res = await fetch(url, {
      headers: {
        'User-Agent': 'BroverseClient/1.0 (https://broverse-client.vercel.app; geocode)',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Nominatim ${res.status}`);

    const rows = (await res.json()) as { lat: string; lon: string; display_name?: string }[];
    const first = Array.isArray(rows) ? rows[0] : undefined;
    const lat = first ? Number(first.lat) : NaN;
    const lng = first ? Number(first.lon) : NaN;
    const hit: GeoHit | null =
      first && Number.isFinite(lat) && Number.isFinite(lng)
        ? { lat, lng, display_name: String(first.display_name || q) }
        : null;

    cache.set(key, { hit, at: Date.now() });
    if (cache.size > 500) {
      const oldest = cache.keys().next().value;
      if (oldest) cache.delete(oldest);
    }

    return NextResponse.json(hit ? { ok: true, ...hit } : { ok: false });
  } catch {
    return NextResponse.json({ ok: false, error: 'Сервис геокодинга недоступен' }, { status: 502 });
  }
}
