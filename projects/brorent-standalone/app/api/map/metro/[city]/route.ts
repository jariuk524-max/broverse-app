import { NextResponse } from 'next/server';
import { readFile } from 'fs/promises';
import path from 'path';

/**
 * GeoJSON метро города: линии (традиционные цвета), станции, выходы с номерами.
 * Данные собираются скриптом tilelab/fetch_metro_geo.py → config/metro/<city>.geojson.
 * Только whitelist городов — посторонние пути не читаются.
 */
const ALLOWED = new Set(['moscow', 'spb', 'nn', 'ekb', 'novosibirsk', 'kazan']);
const MIRROR: Record<string, string> = { 'moscow-oblast': 'moscow' };

export async function GET(_request: Request, ctx: { params: Promise<{ city: string }> }) {
  const { city } = await ctx.params;
  const key = MIRROR[city] || city;
  if (!ALLOWED.has(key)) {
    return NextResponse.json({ error: 'unknown city' }, { status: 404 });
  }
  try {
    const file = path.join(process.cwd(), 'config', 'metro', `${key}.geojson`);
    const raw = await readFile(file, 'utf8');
    return new NextResponse(raw, {
      headers: {
        'Content-Type': 'application/geo+json; charset=utf-8',
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      },
    });
  } catch {
    return NextResponse.json({ error: 'no data' }, { status: 404 });
  }
}
