import { NextResponse } from 'next/server';

const ORIGIN = 'https://tiles.openfreemap.org';

/**
 * Прокси стиля Liberty (OpenFreeMap): браузеру нельзя ходить на tiles.openfreemap.org
 * напрямую (сеть режет домен) — все URL стиля переписываем на наш API.
 * Так же работает карта в кабинете мастера.
 */
function requestOrigin(request: Request): string {
  const proto = request.headers.get('x-forwarded-proto') || 'http';
  const host = request.headers.get('host');
  if (host) return `${proto}://${host}`;
  return new URL(request.url).origin;
}

export async function GET(request: Request) {
  try {
    const origin = requestOrigin(request);
    const res = await fetch(`${ORIGIN}/styles/liberty`, {
      headers: { accept: 'application/json' },
      cache: 'force-cache',
    });
    if (!res.ok) throw new Error(`style upstream ${res.status}`);
    const style = await res.json();
    const transit = (style.layers || []).find((l: { id?: string }) => l.id === 'poi_transit');
    if (transit) {
      transit.layout = {
        ...transit.layout,
        'text-font': ['Noto Sans Bold'],
        'text-size': 14,
        'icon-size': 0.9,
      };
      transit.paint = {
        ...transit.paint,
        'text-color': '#1C1C1E',
        'text-halo-width': 1.8,
      };
    }

    style.sprite = `${origin}/api/map/sprites/ofm_f384/ofm`;
    style.glyphs = `${origin}/api/map/fonts/{fontstack}/{range}`;
    style.sources.openmaptiles.url = `${origin}/api/map/planet`;
    style.sources.ne2_shaded.tiles = [`${origin}/api/map/ne/{z}/{x}/{y}`];
    return NextResponse.json(style, {
      headers: { 'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400' },
    });
  } catch {
    return new Response('style unavailable', { status: 502 });
  }
}
