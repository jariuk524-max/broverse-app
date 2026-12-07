import { NextRequest, NextResponse } from 'next/server';
import { CLIENT_SESSION_COOKIE, readClientSession } from '@/lib/client-auth';
import { validateProfileInput, type ClientProfile } from '@/lib/client-profiles';
import { loadProfile, saveProfile } from '@/lib/client-profiles-store';
import { DATA_COLLECTION_LOCKED } from '@/lib/site-config';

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

/** 152-ФЗ: на время разработки формы ПДн закрыты — разблокировка = вход владельца (bv_owner) */
function dataUnlocked(req: NextRequest): boolean {
  if (!DATA_COLLECTION_LOCKED) return true;
  return req.cookies.get('bv_owner')?.value === '1';
}

/** Текущая сессия + профиль — один запрос для кабинета */
export async function GET(req: NextRequest) {
  const session = readClientSession(req.cookies.get(CLIENT_SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ session: null, profile: null });
  const profile = await loadProfile(session.phone);
  return NextResponse.json({ session, profile });
}

/** Сохранение профиля клиента (регистрация и редактирование в кабинете) */
export async function POST(req: NextRequest) {
  const blocked = guardOrigin(req);
  if (blocked) return blocked;
  if (!dataUnlocked(req)) {
    return NextResponse.json({ ok: false, error: 'Регистрация временно закрыта' }, { status: 403 });
  }
  const session = readClientSession(req.cookies.get(CLIENT_SESSION_COOKIE)?.value);
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Требуется вход по номеру телефона' }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ ok: false, error: 'Некорректный запрос' }, { status: 400 });
  }

  const checked = validateProfileInput(body);
  if (!checked.ok) return NextResponse.json({ ok: false, error: checked.error }, { status: 400 });

  const now = new Date().toISOString();
  const prev = await loadProfile(session.phone);
  // ФИО меняется только через одобрение службы поддержки (запрос в профиле)
  if (prev) {
    const fioChanged =
      checked.value.name !== prev.name ||
      checked.value.last_name !== prev.last_name ||
      (checked.value.patronymic || '') !== (prev.patronymic || '');
    if (fioChanged) {
      return NextResponse.json(
        { ok: false, error: 'Изменение ФИО — через службу поддержки: отправьте запрос в профиле' },
        { status: 403 },
      );
    }
  }
  const profile: ClientProfile = {
    phone: session.phone,
    ...checked.value,
    created_at: prev?.created_at || now,
    updated_at: now,
  };
  const ok = await saveProfile(profile);
  if (!ok) {
    return NextResponse.json({ ok: false, error: 'Не удалось сохранить профиль' }, { status: 500 });
  }
  return NextResponse.json({ ok: true, profile });
}
