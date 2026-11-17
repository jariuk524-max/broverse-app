import { upstreamTile } from '@/lib/map-upstream';

/** Прокси глифов (шрифты подписей) для текстовых слоёв стиля */
export async function GET(
  _request: Request,
  context: { params: Promise<{ fontstack: string; range: string }> },
) {
  const { fontstack, range: rawRange } = await context.params;
  const range = rawRange.replace(/\.pbf$/, '');
  if (!/^\d{1,5}-\d{1,5}$/.test(range) || fontstack.length > 100) {
    return new Response('bad glyph', { status: 400 });
  }
  const [from, to] = range.split('-').map(Number);
  if (from > 65535 || to > 65535 || from > to) {
    return new Response('bad glyph', { status: 400 });
  }
  return upstreamTile(
    `/fonts/${encodeURIComponent(fontstack)}/${range}.pbf`,
    'application/x-protobuf',
  );
}
