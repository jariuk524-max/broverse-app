import { upstreamTile } from '@/lib/map-upstream';

/** Прокси спрайтов стиля (иконки карты): .json с метриками и .png с картинками */
export async function GET(
  _request: Request,
  context: { params: Promise<{ file: string[] }> },
) {
  const { file } = await context.params;
  if (!file.length || file.length > 4) return new Response('bad sprite', { status: 400 });
  const name = file[file.length - 1];
  if (!/^[A-Za-z0-9_@.-]+\.(json|png)$/.test(name)) {
    return new Response('bad sprite', { status: 400 });
  }
  const path = `/sprites/${file.map(encodeURIComponent).join('/')}`;
  const type = name.endsWith('.json') ? 'application/json' : 'image/png';
  return upstreamTile(path, type);
}
