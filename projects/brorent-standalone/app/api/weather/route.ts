import { NextResponse } from 'next/server';
import { weatherLabel, weatherEmoji, metSymbolInfo, type Weather } from '@/lib/weather';

export const dynamic = 'force-dynamic';

/**
 * Погода для виджета города на главной. Провайдеры (без ключей):
 * 1) Open-Meteo — температура, «ощущается как», WMO-код, ветер, таймзона;
 * 2) met.no — если open-meteo недоступен (блокировки сети): температура,
 *    ветер, символ символа погоды; таймзона берётся на клиенте по региону.
 * Ответ кэшируется в памяти 5 минут — опрашивается только смена города.
 */
const TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, Weather>();

const UA = 'broverse-client/1.0 (https://broverse-client.vercel.app)';

async function fromOpenMeteo(lat: number, lng: number): Promise<Weather | null> {
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
      '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m' +
      '&wind_speed_unit=ms&timezone=auto';
    const res = await fetch(url, { next: { revalidate: 300 }, headers: { 'user-agent': UA } });
    if (!res.ok) return null;
    const json = await res.json();
    const cur = json?.current;
    if (!cur || typeof cur.temperature_2m !== 'number') return null;
    const code = Number(cur.weather_code) || 0;
    return {
      temp: Math.round(cur.temperature_2m),
      apparent: Math.round(cur.apparent_temperature ?? cur.temperature_2m),
      wind: Math.round(cur.wind_speed_10m ?? 0),
      condition: weatherLabel(code),
      emoji: weatherEmoji(code),
      timezone: typeof json.timezone === 'string' ? json.timezone : undefined,
      offsetMinutes: Number.isFinite(json.utc_offset_seconds) ? Math.round(json.utc_offset_seconds / 60) : undefined,
      updated: Date.now(),
    };
  } catch {
    return null;
  }
}

async function fromMetNo(lat: number, lng: number): Promise<Weather | null> {
  try {
    const res = await fetch(
      `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lng}`,
      { next: { revalidate: 300 }, headers: { 'user-agent': UA } }
    );
    if (!res.ok) return null;
    const json = await res.json();
    const ts = json?.properties?.timeseries?.[0];
    const details = ts?.data?.instant?.details;
    if (!details || typeof details.air_temperature !== 'number') return null;
    const symbol: string = ts?.data?.next_1_hours?.summary?.symbol_code || ts?.data?.next_12_hours?.summary?.symbol_code || '';
    const info = metSymbolInfo(symbol);
    // Модель отдаёт время в UTC — смещение города берём из него же
    const time: string = ts?.time || '';
    let offsetMinutes: number | undefined;
    const m = time.match(/([+-]\d{2}):(\d{2})$/);
    if (m) offsetMinutes = Number(m[1]) * 60 + (m[1][0] === '-' ? -Number(m[2]) : Number(m[2]));
    return {
      temp: Math.round(details.air_temperature),
      wind: Math.round(details.wind_speed ?? 0),
      condition: info.condition,
      emoji: info.emoji,
      offsetMinutes,
      updated: Date.now(),
    };
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const lat = Number(searchParams.get('lat'));
  const lng = Number(searchParams.get('lng'));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return NextResponse.json({ error: 'bad coordinates' }, { status: 400 });
  }

  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.updated < TTL_MS) {
    return NextResponse.json(hit, { headers: { 'Cache-Control': 'public, max-age=300' } });
  }

  const data = (await fromOpenMeteo(lat, lng)) ?? (await fromMetNo(lat, lng));
  if (!data) {
    if (hit) return NextResponse.json(hit); // оба провайдера недоступны — прошлый ответ
    return NextResponse.json({ error: 'weather unavailable' }, { status: 503 });
  }
  cache.set(key, data);
  return NextResponse.json(data, { headers: { 'Cache-Control': 'public, max-age=300' } });
}
