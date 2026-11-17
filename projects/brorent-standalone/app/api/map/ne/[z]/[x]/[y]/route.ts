import { parseTileParam, upstreamTile } from '@/lib/map-upstream';

/** Прокси растрового тайла Natural Earth (подложка на низких зумах) */
export async function GET(
  _request: Request,
  context: { params: Promise<{ z: string; x: string; y: string }> },
) {
  const { z, x, y } = await context.params;
  const zz = parseTileParam(z, 22);
  const xx = parseTileParam(x, 4194303);
  const yy = parseTileParam(y, 4194303);
  if (zz === null || xx === null || yy === null) {
    return new Response('bad tile', { status: 400 });
  }
  return upstreamTile(`/natural_earth/ne2sr/${zz}/${xx}/${yy}.png`, 'image/png');
}
