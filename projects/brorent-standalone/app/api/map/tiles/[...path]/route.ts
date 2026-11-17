import { parseTileParam, upstreamTile } from '@/lib/map-upstream';

/** Прокси векторного тайла OpenMapTiles. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  if (path.length !== 3 && path.length !== 4) {
    return new Response('bad tile', { status: 400 });
  }
  const build = path.length === 4 ? path[0] : '';
  if (build && !/^[A-Za-z0-9_-]{1,64}$/.test(build)) {
    return new Response('bad tile', { status: 400 });
  }
  const [z, x, y] = path.slice(-3);
  const zz = parseTileParam(z, 22);
  const xx = parseTileParam(x, 4194303);
  const yy = parseTileParam(y, 4194303);
  if (zz === null || xx === null || yy === null) {
    return new Response('bad tile', { status: 400 });
  }
  const buildPart = build ? `${build}/` : '';
  return upstreamTile(
    `/planet/${buildPart}${zz}/${xx}/${yy}.pbf`,
    'application/vnd.mapbox-vector-tile',
  );
}
