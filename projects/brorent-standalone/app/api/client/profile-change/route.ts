import { NextRequest, NextResponse } from 'next/server';
import { CLIENT_SESSION_COOKIE, readClientSession } from '@/lib/client-auth';
import { loadProfile } from '@/lib/client-profiles-store';
import { validateProfileChange, type ProfileChangeRequest } from '@/lib/client-profile-changes';
import { appendChange, readChanges } from '@/lib/client-profile-changes-store';
import { DATA_COLLECTION_LOCKED } from '@/lib/site-config';
import { writeAudit } from '@/lib/admin/guard';
import { clientIp, hit } from '@/lib/admin/security';

export const dynamic = 'force-dynamic';

function guardOrigin(req: NextRequest): NextResponse | null {
  const origin = req.headers.get('origin') || '';
  const isLocal = /^https?:\/\/localhost(:\d+)?$/.test(origin);
  const allowed = ['https://broverse-client.vercel.app'];
  if (origin && !isLocal && !allowed.includes(origin)) {
    return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }
  return null;
}

/** 152-ФЗ: как в /api/client/profile — сбор ПДн закрыт до запуска */
function dataUnlocked(req: NextRequest): boolean {
  if (!DATA_COLLECTION_LOCKED) return true;
  return req.cookies.get('bv_owner')?.value === '1';
}

/** Свои запросы на изменение ФИО (статус в форме редактирования профиля) */
export async function GET(req: NextRequest) {
  const session = readClientSession(req.cookies.get(CLIENT_SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ ok: false, requests: [] });
  const all = await readChanges();
  const mine = all
    .filter((x) => x.phone === session.phone)
    .sort((a, b) => b.requested_at.localeCompare(a.requested_at));
  return NextResponse.json({ ok: true, requests: mine });
}

/** Новый запрос на изменение ФИО — на одобрение службы поддержки */
export async function POST(req: NextRequest) {
  const blocked = guardOrigin(req);
  if (blocked) return blocked;
  // 152-ФЗ/антиспам: не больше 5 запросов смены ФИО в минуту с одного IP
  const limit = hit(`profile-change:${clientIp(req)}`, 5, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: `Слишком много запросов — попробуйте через ${limit.retryAfterSec} с` },
      { status: 429 },
    );
  }
  if (!dataUnlocked(req)) {
    return NextResponse.json({ ok: false, error: 'Изменение профиля временно закрыто' }, { status: 403 });
  }
  const session = readClientSession(req.cookies.get(CLIENT_SESSION_COOKIE)?.value);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Требуется вход по номеру телефона' }, { status: 401 });
  }

  const profile = await loadProfile(session.phone);
  if (!profile) {
    return NextResponse.json({ ok: false, error: 'Сначала заполните профиль' }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ ok: false, error: 'Некорректный запрос' }, { status: 400 });
  }

  const checked = validateProfileChange(body, profile);
  if (!checked.ok) return NextResponse.json({ ok: false, error: checked.error }, { status: 400 });

  const all = await readChanges();
  if (all.some((x) => x.phone === session.phone && x.status === 'pending')) {
    return NextResponse.json(
      { ok: false, error: 'Запрос уже на рассмотрении — дождитесь решения' },
      { status: 409 },
    );
  }

  const request: ProfileChangeRequest = {
    id: `pc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    phone: session.phone,
    changes: checked.value.changes,
    comment: checked.value.comment,
    status: 'pending',
    requested_at: new Date().toISOString(),
  };
  const saved = await appendChange(request);
  if (!saved) {
    return NextResponse.json({ ok: false, error: 'Не удалось сохранить запрос' }, { status: 500 });
  }

  await writeAudit({
    actor_login: 'public',
    actor_name: 'Клиент',
    action: 'profile_change_request',
    entity_type: 'client_profile',
    entity_id: session.phone,
    entity_label: session.phone,
    details: {
      fields: request.changes.map((c) => c.field),
      changes: request.changes,
    },
  });

  return NextResponse.json({ ok: true, request });
}
