import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireSignature } from '@/lib/contracts';
import { AGREEMENT_VERSION } from '@/lib/agreements';

export const dynamic = 'force-dynamic';

/**
 * Регистрация мастера с сайта (/master): реальный аккаунт
 * (привязка телефона master_auth.json + профиль master_profiles.json)
 * + анкета в orders (status review → модерация в /admin «Заявки»).
 * PATCH — «Подтвердить данные» (confirmed_at в metadata анкеты).
 */

const BUCKET = 'catalog-photos';
const AUTH_FILE = 'master_auth.json';
const PROFILES_FILE = 'master_profiles.json';
const ANKETA = 'Анкета мастера';

/** Специализации формы /master → направления кабинета мастеров (lib/directions) */
const SPEC_LABEL: Record<string, string> = {
  wash: 'Химчистка мебели',
  build: 'Ремонт и установка',
  frame: 'Техника и электроника',
  move: 'Переезды и грузоперевозки',
  garden: 'Сад и участок',
  rent: 'Аренда оборудования',
};
const SPEC_DIR: Record<string, string> = {
  wash: 'cleaning',
  build: 'repair',
  frame: 'electronics',
  move: 'moving',
  garden: 'garden',
  rent: 'rental',
};
const EXP_LABEL: Record<string, string> = {
  junior: 'Менее 1 года',
  middle: '1–3 года',
  senior: 'Более 3 лет',
};
const EXP_YEARS: Record<string, number> = { junior: 0, middle: 2, senior: 5 };

function db() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase service role не настроен');
  return createClient(url, key, { auth: { persistSession: false } });
}

function normPhone(raw: unknown): string | null {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && (d[0] === '7' || d[0] === '8')) return `+7${d.slice(1)}`;
  if (d.length === 10) return `+7${d}`;
  return null;
}

async function loadJson<T>(file: string, fallback: T): Promise<T> {
  try {
    const { data } = await db().storage.from(BUCKET).download(file);
    if (!data) return fallback;
    const parsed = JSON.parse(await data.text());
    return (Array.isArray(parsed) || (parsed && typeof parsed === 'object')) ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

async function saveJson(file: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value)], { type: 'application/json' });
  const { error } = await db().storage.from(BUCKET).upload(file, blob, {
    upsert: true,
    contentType: 'application/json',
  });
  if (error) throw new Error(error.message);
}

function guardOrigin(req: NextRequest): NextResponse | null {
  const origin = req.headers.get('origin') || '';
  const isLocal = /^https?:\/\/localhost(:\d+)?$/.test(origin);
  const allowed = ['https://broverse-client.vercel.app'];
  if (origin && !isLocal && !allowed.includes(origin)) {
    return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }
  return null;
}

type Profile = Record<string, unknown> & { master_id: string };

/** POST — создать/обновить реальный аккаунт мастера и его анкету */
export async function POST(req: NextRequest) {
  const blocked = guardOrigin(req);
  if (blocked) return blocked;

  const body = await req.json().catch(() => ({}));
  const name = String(body?.name || '').trim().slice(0, 100);
  const phone = normPhone(body?.phone);
  const consent = Boolean(body?.consent);
  if (!consent) {
    return NextResponse.json({ ok: false, error: 'Нужно согласие на обработку персональных данных' }, { status: 400 });
  }
  if (!phone) return NextResponse.json({ ok: false, error: 'Некорректный номер телефона' }, { status: 400 });
  if (name.length < 2) return NextResponse.json({ ok: false, error: 'Укажите имя' }, { status: 400 });

  // Договор-оферта: подпись обязательна (реестр подписей)
  const signed = await requireSignature('master', 'master', phone, body?.contract_version);
  if (!signed.ok) {
    return NextResponse.json({ ok: false, error: signed.error }, { status: 400 });
  }
  if (String(body?.contract_version || '') !== AGREEMENT_VERSION) {
    return NextResponse.json(
      { ok: false, error: 'Примите действующую версию договора' },
      { status: 400 },
    );
  }

  // Налоговый статус: только самозанятый или ИП (п. 1.4 договора)
  const taxStatus = String(body?.tax_status || '');
  if (taxStatus !== 'self_employed' && taxStatus !== 'ip') {
    return NextResponse.json(
      { ok: false, error: 'Укажите налоговый статус: самозанятый или ИП' },
      { status: 400 },
    );
  }

  const specialization = String(body?.specialization || '').slice(0, 40);
  // Пол мастера — для правильного склонения имени («Оставить заявку Евгению»)
  const gender = body?.gender === 'male' || body?.gender === 'female' ? body.gender : '';
  const direction = SPEC_DIR[specialization] || specialization;
  const specLabel = SPEC_LABEL[specialization] || specialization;
  const expKey = String(body?.experience || '');
  const expLabel = EXP_LABEL[expKey] || expKey || '';
  const expYears = EXP_YEARS[expKey] ?? (Number(expKey) || 0);
  const city = String(body?.city || '').trim().slice(0, 60);
  const cityId = String(body?.cityId || '').slice(0, 40);
  const about = String(body?.about || '').trim().slice(0, 500);
  const photo = typeof body?.photo === 'string' ? body.photo : '';
  const now = new Date().toISOString();

  const description = [
    specialization ? `Специализация: ${specLabel}` : '',
    expLabel ? `Опыт: ${expLabel}` : '',
    city ? `Город: ${city}` : '',
    `Налоговый статус: ${taxStatus === 'ip' ? 'ИП' : 'Самозанятый (НПД)'}`,
    about ? `О себе: ${about}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  try {
    // 1. Реальный аккаунт: привязка телефона → master_id
    const auth = (await loadJson<{ bindings: Record<string, { master_id?: string; chat_id?: number | null }> }>(AUTH_FILE, { bindings: {} }));
    const binding = auth.bindings[phone];
    const masterId = binding?.master_id || `master-${Date.now().toString(36)}${Math.random().toString(16).slice(2, 8)}`;
    auth.bindings[phone] = { master_id: masterId, chat_id: binding?.chat_id ?? null };
    await saveJson(AUTH_FILE, auth);

    // 2. Профиль кабинета (направление, город, опыт — читает AccessGate/кабинет)
    const profiles = await loadJson<Profile[]>(PROFILES_FILE, []);
    const idx = profiles.findIndex((p) => p?.master_id === masterId);
    const prev = idx >= 0 ? profiles[idx] : ({} as Profile);
    const nextProfile: Profile = {
      ...prev,
      master_id: masterId,
      master_name: name,
      directions: [direction],
      opened: Array.isArray(prev.opened) ? prev.opened : [],
      experience: expYears,
      about,
      tax_status: taxStatus,
      gender: gender || prev.gender || '',
      city,
      cities: cityId ? [cityId] : Array.isArray(prev.cities) ? prev.cities : [],
      training_passed: prev.training_passed ?? false,
      updated_at: now,
    };
    if (idx >= 0) profiles[idx] = nextProfile;
    else profiles.push(nextProfile);
    await saveJson(PROFILES_FILE, profiles);

    // 3. Анкета в orders: обновляем существующую по телефону, иначе создаём
    const supa = db();
    const { data: rows } = await supa
      .from('orders')
      .select('*')
      .eq('service_name', ANKETA)
      .order('created_at', { ascending: false })
      .limit(50);
    const hit = (rows || []).find(
      (r) => normPhone(r.client_phone) === phone
    ) as { id: string; status?: string; metadata?: Record<string, unknown> | null } | undefined;

    const metadata: Record<string, unknown> = {
      domain: 'master',
      master_id: masterId,
      direction,
      specialization,
      city,
      city_id: cityId,
      description,
      photo,
      tax_status: taxStatus,
      ...(gender ? { gender } : {}),
      consent: {
        personal_data: true,
        cookies: true,
        at: now,
        contract: 'master',
        contract_version: AGREEMENT_VERSION,
        contract_at: signed.sig?.at || now,
      },
      edited_at: now,
      created_via: 'site',
    };

    let anketaId = '';
    let status = 'review';
    if (hit) {
      anketaId = hit.id;
      // отклонённая анкета при правке возвращается на модерацию
      status = hit.status === 'rejected' ? 'review' : hit.status || 'review';
      const { error } = await supa
        .from('orders')
        .update({
          client_name: name,
          client_phone: phone,
          status,
          metadata: { ...(hit.metadata || {}), ...metadata },
        })
        .eq('id', hit.id);
      if (error) throw new Error(error.message);
    } else {
      const { data: created, error } = await supa
        .from('orders')
        .insert({
          service_name: ANKETA,
          client_name: name,
          client_phone: phone,
          address: '',
          status: 'review',
          metadata,
        })
        .select('id')
        .single();
      if (error) throw new Error(error.message);
      anketaId = created?.id || '';
    }

    return NextResponse.json({ ok: true, master_id: masterId, anketa_id: anketaId, status });
  } catch (e) {
    console.error('[master-register] error:', e);
    return NextResponse.json({ ok: false, error: 'Не удалось зарегистрироваться' }, { status: 500 });
  }
}

/** PATCH — «Подтвердить данные» в ожидании модерации */
export async function PATCH(req: NextRequest) {
  const blocked = guardOrigin(req);
  if (blocked) return blocked;

  const body = await req.json().catch(() => ({}));
  const id = String(body?.id || '');
  const phone = normPhone(body?.phone);
  if (!id && !phone) return NextResponse.json({ ok: false, error: 'id or phone required' }, { status: 400 });

  try {
    const supa = db();
    let row: { id: string; client_phone?: string; metadata?: Record<string, unknown> | null } | null = null;
    if (id) {
      const { data } = await supa
        .from('orders')
        .select('*')
        .eq('id', id)
        .eq('service_name', ANKETA)
        .single();
      row = data;
    }
    if (!row && phone) {
      const { data: rows } = await supa
        .from('orders')
        .select('*')
        .eq('service_name', ANKETA)
        .order('created_at', { ascending: false })
        .limit(50);
      row = (rows || []).find((r) => normPhone(r.client_phone) === phone) || null;
    }
    if (!row) return NextResponse.json({ ok: false, error: 'not found' }, { status: 404 });
    if (phone && normPhone(row.client_phone) !== phone) {
      return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
    }

    const confirmedAt = new Date().toISOString();
    const { data: updated, error } = await supa
      .from('orders')
      .update({ metadata: { ...(row.metadata || {}), confirmed_at: confirmedAt } })
      .eq('id', row.id)
      .select('id, metadata')
      .single();
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true, id: updated?.id, confirmed_at: confirmedAt });
  } catch (e) {
    console.error('[master-register] confirm error:', e);
    return NextResponse.json({ ok: false, error: 'confirm failed' }, { status: 500 });
  }
}
