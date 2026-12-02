import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomBytes, timingSafeEqual } from 'crypto';
import { normPhone } from './chat';
import { getProfiles } from './profiles';

// SERVER-ONLY: SMS-коды для первого входа и восстановления пароля сотрудника.
// Попытки хранятся как JSON в Storage (тот же бакет) — без SQL-миграций.

const BUCKET = 'catalog-photos';
const FILE = 'admin/sms_attempts.json';

const CODE_TTL_MS = 5 * 60 * 1000;
const SEND_COOLDOWN_MS = 60 * 1000;
const MAX_SENDS_PER_HOUR = 5;
const MAX_TRIES = 5;

export type SmsAttempt = {
  id: string;
  login: string;
  /** Нормализованный телефон: 7XXXXXXXXXX */
  phone: string;
  code: string;
  created: number;
  expires: number;
  tries: number;
};

type Store = Record<string, SmsAttempt>;

let _sb: SupabaseClient | null = null;

function client(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  if (!_sb) _sb = createClient(url, key, { auth: { persistSession: false } });
  return _sb;
}

async function read(): Promise<Store> {
  const db = client();
  if (!db) return {};
  try {
    const { data, error } = await db.storage.from(BUCKET).download(FILE);
    if (error || !data) return {};
    const json = JSON.parse(await data.text());
    return json && typeof json === 'object' && !Array.isArray(json) ? (json as Store) : {};
  } catch {
    return {};
  }
}

async function write(store: Store): Promise<void> {
  const db = client();
  if (!db) return;
  // Чистим записи старше часа (для почасового лимита они уже не нужны)
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [id, a] of Object.entries(store)) {
    if (a.created < cutoff) delete store[id];
  }
  await db.storage.from(BUCKET).upload(FILE, JSON.stringify(store, null, 2), {
    contentType: 'application/json',
    upsert: true,
  });
}

/** Нормализация: «8 (999) 123-45-67» → «79991234567»; некорректный → '' */
export function normalizePhone(raw: string): string {
  let d = normPhone(raw);
  if (d.length === 11 && d[0] === '8') d = '7' + d.slice(1);
  return /^7\d{10}$/.test(d) ? d : '';
}

/** Маска для показа: «79991234567» → «+7 (999) 123-45-67»; иначе как есть */
export function formatPhone(raw: string): string {
  const d = normPhone(raw);
  if (d.length !== 11 || (d[0] !== '7' && d[0] !== '8')) return raw || '';
  const x = d[0] === '8' ? '7' + d.slice(1) : d;
  return `+7 (${x.slice(1, 4)}) ${x.slice(4, 7)}-${x.slice(7, 9)}-${x.slice(9, 11)}`;
}

/** Маска вида «+7 (999) XXX-XX-31» — последние 2 цифры видны */
export function maskPhone(raw: string): string {
  const f = formatPhone(raw);
  const d = normPhone(raw);
  if (d.length !== 11) return f;
  return f.slice(0, -2) + d.slice(-2);
}

/**
 * Отправка кода входа SMS через SMS.ru.
 * Ключ: SMS_RU_API_KEY. Нет ключа и не Vercel — dev-фолбэк (код в консоль),
 * решение о фолбэке принимает вызывающая сторона по полю dev.
 */
async function sendSms(
  phone: string,
  code: string
): Promise<{ delivered: boolean; dev?: boolean; error?: string }> {
  const apiKey = process.env.SMS_RU_API_KEY;
  if (!apiKey) {
    if (!process.env.VERCEL) {
      console.log(`[admin-sms] DEV-код входа для ${phone}: ${code}`);
      return { delivered: true, dev: true };
    }
    console.error('[admin-sms] SMS_RU_API_KEY not set — SMS не отправлено');
    return { delivered: false, error: 'SMS-сервис не настроен' };
  }
  try {
    const msg = `BroVerse: код входа ${code}. Действует 5 минут. Не сообщайте его никому.`;
    const res = await fetch('https://sms.ru/sms/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ api_id: apiKey, to: phone, msg, json: '1' }),
    });
    const data = (await res.json().catch(() => null)) as {
      status?: string;
      error_text?: string;
      sms?: Record<string, { status?: string; error_text?: string }>;
    } | null;
    if (!res.ok || !data || data.status !== 'OK') {
      console.error('[admin-sms] sms.ru error:', JSON.stringify(data || { http: res.status }));
      const single = data?.sms ? Object.values(data.sms)[0] : undefined;
      const reason = single?.error_text || data?.error_text;
      return {
        delivered: false,
        error: reason ? `SMS не отправлено: ${reason}` : 'Не удалось отправить SMS — попробуйте позже',
      };
    }
    return { delivered: true };
  } catch (err) {
    console.error('[admin-sms] sendSms failed:', err);
    return { delivered: false, error: 'Сеть недоступна — попробуйте позже' };
  }
}

export type RequestSmsResult =
  | {
      ok: true;
      att: string;
      sent: 'sms' | 'dev' | 'existing';
      phoneMasked: string;
      retryIn?: number;
    }
  | { ok: false; error: string };

/**
 * Создать попытку и отправить 6-значный код на телефон, привязанный к логину.
 * В cooldown возвращает ту же попытку (старый код остаётся действительным).
 */
export async function requestSmsCode(login: string): Promise<RequestSmsResult> {
  const profiles = await getProfiles();
  const phone = normalizePhone(profiles[login]?.phone || '');
  if (!phone) {
    return { ok: false, error: 'Телефон не привязан — обратитесь к руководителю' };
  }
  const phoneMasked = maskPhone(phone);

  const store = await read();
  const now = Date.now();

  // Идемпотентность: свежая попытка в cooldown — возвращаем её же (без новой отправки)
  const active = Object.values(store)
    .filter((a) => a.login === login && a.expires > now && now - a.created < SEND_COOLDOWN_MS)
    .sort((a, b) => b.created - a.created)[0];
  if (active) {
    const retryIn = Math.max(1, Math.ceil((active.created + SEND_COOLDOWN_MS - now) / 1000));
    return { ok: true, att: active.id, sent: 'existing', phoneMasked, retryIn };
  }

  // Лимит: не более 5 отправок в час на логин
  const recent = Object.values(store).filter(
    (a) => a.login === login && now - a.created < 60 * 60 * 1000
  );
  if (recent.length >= MAX_SENDS_PER_HOUR) {
    return { ok: false, error: 'Слишком много попыток — попробуйте позже' };
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const sms = await sendSms(phone, code);
  if (!sms.delivered) {
    return { ok: false, error: sms.error || 'Не удалось отправить код — попробуйте позже' };
  }

  // Доставлено — старые коды этого логина делаем неактуальными
  // (записи остаются до часа для почасового лимита)
  for (const a of Object.values(store)) {
    if (a.login === login) a.expires = now;
  }
  const att: SmsAttempt = {
    id: 'sms_' + randomBytes(8).toString('hex'),
    login,
    phone,
    code,
    created: now,
    expires: now + CODE_TTL_MS,
    tries: 0,
  };
  store[att.id] = att;
  await write(store);

  return { ok: true, att: att.id, sent: sms.dev ? 'dev' : 'sms', phoneMasked };
}

export type VerifySmsResult = { ok: true } | { ok: false; error: string };

/**
 * Проверить код. Если попытка потеряна (перезагрузка) — берём последнюю
 * активную по логину. Успех удаляет попытку (код одноразовый).
 */
export async function verifySmsCode(attId: string, rawCode: string, login: string): Promise<VerifySmsResult> {
  const code = String(rawCode || '').trim();
  if (!/^\d{6}$/.test(code)) return { ok: false, error: 'Введите 6-значный код' };

  const store = await read();
  const now = Date.now();
  let att = store[attId];
  if (!att || att.login !== login || att.expires < now) {
    // Fallback: последняя активная попытка этого логина
    const alt = Object.values(store)
      .filter((a) => a.login === login && a.expires > now)
      .sort((a, b) => b.created - a.created)[0];
    att = alt;
  }
  if (!att) return { ok: false, error: 'Код устарел — запросите новый' };
  if (att.expires < now) {
    delete store[att.id];
    await write(store);
    return { ok: false, error: 'Код устарел — запросите новый' };
  }
  if (att.tries >= MAX_TRIES) {
    delete store[att.id];
    await write(store);
    return { ok: false, error: 'Код устарел — запросите новый' };
  }

  const a = Buffer.from(code, 'utf8');
  const b = Buffer.from(att.code, 'utf8');
  const match = a.length === b.length && timingSafeEqual(a, b);
  if (!match) {
    att.tries += 1;
    await write(store);
    return { ok: false, error: 'Неверный код' };
  }

  // Успех: попытка одноразовая
  delete store[att.id];
  await write(store);
  return { ok: true };
}
