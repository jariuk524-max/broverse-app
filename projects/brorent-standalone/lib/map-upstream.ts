const ORIGIN = 'https://tiles.openfreemap.org';

/** Числовой параметр тайла (z допускает 2 цифры, x/y — до 5) */
export function parseTileParam(v: string, max: number): number | null {
  if (!/^\d{1,5}$/.test(v)) return null;
  const n = Number(v);
  return n >= 0 && n <= max ? n : null;
}

/** Прокси бинарного ресурса с tiles.openfreemap.org с долгим кэшем на CDN */
export async function upstreamTile(path: string, contentType: string): Promise<Response> {
  try {
    const res = await fetch(`${ORIGIN}${path}`, { cache: 'force-cache' });
    if (!res.ok) return new Response('upstream error', { status: 502 });
    const buf = await res.arrayBuffer();
    return new Response(buf, {
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch {
    return new Response('upstream unavailable', { status: 502 });
  }
}
