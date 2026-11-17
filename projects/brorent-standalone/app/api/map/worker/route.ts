import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

/**
 * Воркер MapLibre GL: библиотека ищет maplibre-gl-worker.mjs рядом со своим
 * чанком, а Next его в бандл не кладёт. Отдаём файл из node_modules —
 * версия всегда совпадает с установленной maplibre-gl.
 */
export async function GET() {
  try {
    const file = join(process.cwd(), 'node_modules', 'maplibre-gl', 'dist', 'maplibre-gl-worker.mjs');
    const body = gzipSync(readFileSync(file));
    return new Response(body, {
      headers: {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Content-Encoding': 'gzip',
        'Vary': 'Accept-Encoding',
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
      },
    });
  } catch {
    return new Response('worker unavailable', { status: 502 });
  }
}
