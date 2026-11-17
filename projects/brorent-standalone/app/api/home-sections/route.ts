import { NextRequest, NextResponse } from 'next/server';
import { requireSession, writeAudit } from '@/lib/admin/guard';
import { guardWrite } from '@/lib/admin/security';
import { getHomeSections, setHomeSections, type HomeSectionEdit } from '@/lib/admin/home-sections';

export const dynamic = 'force-dynamic';

const SECTION_IDS = new Set(['build', 'wash', 'frame', 'move', 'rent', 'garden']);

/**
 * GET /api/home-sections — публичные правки карточек 6 разделов на главной
 * (тексты + фото; применяются в DomainGrid).
 */
export async function GET() {
  try {
    const sections = await getHomeSections();
    return NextResponse.json(sections);
  } catch {
    return NextResponse.json({});
  }
}

/**
 * POST /api/home-sections { id, fields } — правка одной карточки раздела.
 * fields: null — сбросить правку к значению из кода.
 * Из админки: «Зеркало» → «Как видит клиент» → «Карточки разделов».
 */
export async function POST(req: NextRequest) {
  const blocked = guardWrite(req);
  if (blocked) return blocked;
  const sess = await requireSession();
  if ('error' in sess) return sess.error;
  if (!sess.admin.roles.some((r) => r === 'catalog' || r === 'mirror')) {
    return NextResponse.json({ error: 'Forbidden', needs: 'catalog/mirror' }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const id = String(body?.id || '');
  if (!SECTION_IDS.has(id)) {
    return NextResponse.json({ error: 'id раздела не распознан' }, { status: 400 });
  }

  const current = await getHomeSections();

  if (body?.fields === null) {
    delete current[id];
  } else {
    const f = (body?.fields || {}) as HomeSectionEdit;
    const fields: HomeSectionEdit = {};
    if (typeof f.label === 'string') fields.label = f.label;
    if (typeof f.tagline === 'string') fields.tagline = f.tagline;
    if (typeof f.desc === 'string') fields.desc = f.desc;
    if (Array.isArray(f.chips)) fields.chips = f.chips.filter((x): x is string => typeof x === 'string');
    if (typeof f.image === 'string') fields.image = f.image;
    if (!Object.keys(fields).length) {
      return NextResponse.json({ error: 'Нет полей для сохранения' }, { status: 400 });
    }
    // Пустая строка = сброс поля к значению из кода (cleanSections отбрасывает пустые)
    current[id] = { ...(current[id] || {}), ...fields };
  }

  const ok = await setHomeSections(current);
  if (!ok) {
    return NextResponse.json({ error: 'Не удалось сохранить карточку' }, { status: 500 });
  }

  await writeAudit({
    actor_login: sess.admin.login,
    actor_name: sess.admin.display_name,
    action: 'home_section',
    entity_type: 'page',
    entity_id: `section:${id}`,
    entity_label: `Карточка раздела ${id}`,
    details: { reset: body?.fields === null },
  });

  return NextResponse.json({ ok: true, sections: current });
}
