import { NextResponse } from 'next/server';

const ORIGIN = 'https://tiles.openfreemap.org';

/** Прокси TileJSON векторных тайлов: переписываем tiles на наш API. */
function requestOrigin(request: Request): string {
  const proto = request.headers.get('x-forwarded-proto') || 'http';
  const host = request.headers.get('host');
  if (host) return `${proto}://${host}`;
  return new URL(request.url).origin;
}

export async function GET(request: Request) {
  try {
    const origin = requestOrigin(request);
    const res = await fetch(`${ORIGIN}/planet`, {
      headers: { accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`planet upstream ${res.status}`);
    const json = await res.json();
    const upstreamTemplate: string = json.tiles?.[0] || '';
    const buildMatch = upstreamTemplate.match(/\/planet\/([^/]+)\/\{z\}/);
    const build = buildMatch ? `${buildMatch[1]}/` : '';
    json.tiles = [`${origin}/api/map/tiles/${build}{z}/{x}/{y}`];
    return NextResponse.json(json, {
      headers: { 'Cache-Control': 'public, max-age=21600' },
    });
  } catch {
    return new Response('tilejson unavailable', { status: 502 });
  }
}
