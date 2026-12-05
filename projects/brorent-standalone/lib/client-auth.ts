import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Вход клиента: телефон + код из Telegram-бота @Broverse_ru_bot (WB-стиль).
 * Без паролей и отдельной регистрации: verify кода = сессия на 1 год.
 * Коды и привязки чатов — в Storage (client_auth.json).
 */

const BUCKET = 'catalog-photos';
const AUTH_FILE = 'client_auth.json';

export const CLIENT_SESSION_COOKIE = 'bv_client';
export const CLIENT_SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000;

const CODE_TTL_MS = 5 * 60 * 1000;
const MAX_TRIES = 5;
const SEND_COOLDOWN_MS = 60 * 1000;
const MAX_SENDS_PER_HOUR = 5;

const SECRET = process.env.CLIENT_SESSION_SECRET || 'broverse-client-dev-secret';

export type ClientSession = {
  phone: string;
};

type Attempt = {
  phone: string;
  code: string;
  created: number;
  expires: number;
  tries: number;
  chat_id?: number | null;
  /** Кнопка «✓ Подтвердить вход» нажата в чате — ждём возврата в приложение */
  confirmed?: number;
  /** Когда последний раз шли код/кнопка в чат (лимит повторных отправок) */
  last_sent?: number;
};

type AuthStore = {
  attempts: Record<string, Attempt>;
  /** телефон → chat_id: возвратный клиент получает код сразу */
  bindings: Record<string, number>;
};

function getSupabase(): SupabaseClient {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

/** Нормализация: 7XXXXXXXXXX; иначе null */
export function normClientPhone(raw: unknown): string | null {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('8')) d = '7' + d.slice(1);
  if (d.length === 10 && d.startsWith('9')) d = '7' + d;
  if (d.length !== 11 || !d.startsWith('7')) return null;
  return d;
}

async function loadStore(supabase: SupabaseClient): Promise<AuthStore> {
  const { data } = await supabase.storage.from(BUCKET).download(AUTH_FILE);
  if (!data) return { attempts: {}, bindings: {} };
  try {
    const parsed = JSON.parse(await data.text());
    return { attempts: parsed.attempts || {}, bindings: parsed.bindings || {} };
  } catch {
    return { attempts: {}, bindings: {} };
  }
}

async function saveStore(supabase: SupabaseClient, store: AuthStore) {
  const now = Date.now();
  for (const [id, a] of Object.entries(store.attempts)) {
    if (a.expires + 60 * 60 * 1000 < now) delete store.attempts[id];
  }
  const blob = new Blob([JSON.stringify(store)], { type: 'application/json' });
  await supabase.storage.from(BUCKET).upload(AUTH_FILE, blob, {
    upsert: true,
    contentType: 'application/json',
  });
}

type CreateAttemptResult =
  | { ok: true; att: string; sent: 'direct'; code?: string }
  | { ok: true; att: string; sent: 'link'; code?: string }
  | { ok: false; error: string };

/**
 * Валидация Telegram WebApp initData (HMAC SHA-256):
 * secret = HMAC_SHA256(key="WebAppData", bot_token);
 * hash   = HMAC_SHA256(secret, data_check_string),
 * data_check_string — отсортированные key=value через "\n" без hash.
 * Возвращает id пользователя только при успешной проверке подписи.
 */
export function verifyTelegramInitData(initData: unknown): { id: number } | null {
  const raw = String(initData || '');
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!raw || raw.length > 8192 || !token) return null;
  try {
    const params = new URLSearchParams(raw);
    const hash = params.get('hash');
    if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return null;
    params.delete('hash');
    const dcs = [...params.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(token).digest();
    const calc = createHmac('sha256', secret).update(dcs).digest();
    const a = Buffer.from(calc);
    const b = Buffer.from(hash, 'hex');
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const user = JSON.parse(params.get('user') || 'null');
    const id = Number(user?.id);
    if (!Number.isInteger(id) || id <= 0) return null;
    return { id };
  } catch {
    return null;
  }
}

/** Код в ответе — только для владельца привязанного чата (initData подтверждает личность) */
function codeForTg(attemptChatId: number | null | undefined, initData: unknown, code: string): string | undefined {
  if (attemptChatId == null) return undefined;
  const tg = verifyTelegramInitData(initData);
  if (!tg || Number(attemptChatId) !== tg.id) return undefined;
  return code;
}

/** Код входа: привязанный чат получает его сразу, иначе — deep link в бота */
export async function createClientAttempt(rawPhone: unknown, initData?: unknown): Promise<CreateAttemptResult> {
  const phone = normClientPhone(rawPhone);
  if (!phone) return { ok: false, error: 'Введите номер телефона' };

  const supabase = getSupabase();
  const store = await loadStore(supabase);

  const now = Date.now();
  // Живая попытка этого номера переиспользуется: форма не начинается заново,
  // а если кнопка в чате уже нажата (confirmed) — просто отдаём att, поллинг доберёт сессию.
  const liveConfirmed = Object.entries(store.attempts).find(
    ([, a]) => a.phone === phone && a.expires > now && !!a.confirmed
  );
  const live = liveConfirmed || Object.entries(store.attempts).find(
    ([, a]) => a.phone === phone && a.expires > now
  );
  if (live) {
    const [reuseAtt, a] = live;
    // повторная доставка в чат — не чаще раза в минуту (не плодим сообщения)
    if (!a.confirmed && a.chat_id && now - (a.last_sent || a.created) >= SEND_COOLDOWN_MS) {
      const delivered = await sendClientCode(a.chat_id, a.code, reuseAtt);
      if (!delivered) {
        const fallback = codeForTg(a.chat_id, initData, a.code);
        return { ok: true, att: reuseAtt, sent: 'link', ...(fallback !== undefined ? { code: fallback } : {}) };
      }
    }
    const reuseCode = codeForTg(a.chat_id, initData, a.code);
    return {
      ok: true,
      att: reuseAtt,
      sent: a.chat_id ? 'direct' : 'link',
      ...(reuseCode !== undefined ? { code: reuseCode } : {}),
    };
  }

  const recent = Object.values(store.attempts).filter(
    (a) => a.phone === phone && now - a.created < 60 * 60 * 1000
  );
  if (recent.some((a) => now - a.created < SEND_COOLDOWN_MS)) {
    return { ok: false, error: 'Код уже отправлен — подождите минуту' };
  }
  if (recent.length >= MAX_SENDS_PER_HOUR) {
    return { ok: false, error: 'Слишком много попыток — попробуйте позже' };
  }

  const att = 'att_' + randomBytes(8).toString('hex');
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const boundChat = store.bindings[phone] ?? null;
  store.attempts[att] = { phone, code, created: now, expires: now + CODE_TTL_MS, tries: 0, chat_id: boundChat, last_sent: boundChat ? now : undefined };
  await saveStore(supabase, store);

  if (boundChat) {
    const delivered = await sendClientCode(boundChat, code, att);
    if (delivered) {
      const directCode = codeForTg(boundChat, initData, code);
      return { ok: true, att, sent: 'direct', ...(directCode !== undefined ? { code: directCode } : {}) };
    }
    return { ok: true, att, sent: 'link' };
  }
  return { ok: true, att, sent: 'link' };
}

/** Бот: /start att_<id> → привязка чата → код в чат */
export async function bindClientChat(attId: string, chatId: number): Promise<{ ok: boolean; code?: string }> {
  const supabase = getSupabase();
  const store = await loadStore(supabase);
  const attempt = store.attempts[attId];
  if (!attempt || attempt.expires < Date.now()) return { ok: false };

  attempt.chat_id = chatId;
  attempt.last_sent = Date.now();
  store.bindings[attempt.phone] = chatId;
  await saveStore(supabase, store);

  await sendClientCode(chatId, attempt.code, attId);
  return { ok: true, code: attempt.code };
}

/**
 * Кнопка «✓ Подтвердить вход» в чате: владелец чата нажимает её — попытка
 * помечается confirmed; сессию выдаёт check в приложении (одноразово, TTL попытки).
 */
export async function confirmClientAttempt(
  attId: string,
  chatId: number
): Promise<{ ok: boolean; error?: string }> {
  if (!/^att_[a-f0-9]{16}$/.test(attId)) return { ok: false, error: 'Ссылка недействительна' };
  const supabase = getSupabase();
  const store = await loadStore(supabase);
  const attempt = store.attempts[attId];
  if (!attempt || attempt.expires < Date.now()) {
    return { ok: false, error: 'Время входа истекло — запросите код заново в приложении.' };
  }
  // кнопку может нажать только тот чат, в который бот отправлял сообщение
  if (attempt.chat_id && Number(attempt.chat_id) !== Number(chatId)) {
    return { ok: false, error: 'Эта ссылка была отправлена в другой чат.' };
  }
  if (!attempt.confirmed) {
    attempt.confirmed = Date.now();
    attempt.chat_id = chatId;
    store.bindings[attempt.phone] = chatId;
    await saveStore(supabase, store);
  }
  return { ok: true };
}

export type ClientConfirmResult =
  | { ok: true; session: ClientSession }
  | { ok: false; pending: boolean; code?: string };

/**
 * Приложение забирает подтверждённую попытку → сессия (одноразово).
 * pending — попытка ещё жива, но кнопку не нажимали: клиент продолжает ждать.
 * Если initData подтверждает владельца привязанного чата — отдаём code,
 * чтобы приложение могло автозаполнить поле и войти без ручного ввода.
 */
export async function consumeClientConfirm(attId: string, initData?: unknown): Promise<ClientConfirmResult> {
  if (!/^att_[a-f0-9]{16}$/.test(attId)) return { ok: false, pending: false };
  const supabase = getSupabase();
  const store = await loadStore(supabase);
  const attempt = store.attempts[attId];
  if (!attempt || attempt.expires < Date.now()) return { ok: false, pending: false };
  if (!attempt.confirmed) {
    const pendingCode = codeForTg(attempt.chat_id, initData, attempt.code);
    return { ok: false, pending: true, ...(pendingCode !== undefined ? { code: pendingCode } : {}) };
  }

  const session: ClientSession = { phone: attempt.phone };
  if (attempt.chat_id) store.bindings[attempt.phone] = attempt.chat_id;
  delete store.attempts[attId];
  await saveStore(supabase, store);
  return { ok: true, session };
}

export async function findClientAttempt(attId: string): Promise<{ phone: string } | null> {
  const supabase = getSupabase();
  const store = await loadStore(supabase);
  const a = store.attempts[attId];
  return a ? { phone: a.phone } : null;
}

type ClientVerifyResult =
  | { ok: true; session: ClientSession }
  | { ok: false; error: string };

/** Проверка кода → сессия (вход = регистрация, WB-стиль) */
export async function verifyClientAttempt(attId: string, rawCode: unknown): Promise<ClientVerifyResult> {
  const code = String(rawCode || '').replace(/\D/g, '');
  if (code.length !== 6) return { ok: false, error: 'Введите 6 цифр' };

  const supabase = getSupabase();
  const store = await loadStore(supabase);
  const attempt = store.attempts[attId];
  if (!attempt) return { ok: false, error: 'Код устарел — запросите новый' };
  if (attempt.expires < Date.now()) {
    delete store.attempts[attId];
    await saveStore(supabase, store);
    return { ok: false, error: 'Код устарел — запросите новый' };
  }
  attempt.tries += 1;
  if (attempt.tries > MAX_TRIES) {
    delete store.attempts[attId];
    await saveStore(supabase, store);
    return { ok: false, error: 'Слишком много попыток — запросите новый код' };
  }

  const a = Buffer.from(attempt.code);
  const b = Buffer.from(code);
  const match = a.length === b.length && timingSafeEqual(a, b);
  if (!match) {
    await saveStore(supabase, store);
    return { ok: false, error: 'Неверный код' };
  }

  if (attempt.chat_id) store.bindings[attempt.phone] = attempt.chat_id;
  delete store.attempts[attId];
  await saveStore(supabase, store);

  return { ok: true, session: { phone: attempt.phone } };
}

// ── HMAC-cookie (1 год) ────────────────────────────────────────────────

function hmac(payload: string): string {
  return createHmac('sha256', SECRET).update(payload).digest('base64url');
}

export function signClientSession(s: ClientSession): string {
  const payload = Buffer.from(
    JSON.stringify({ p: s.phone, exp: Date.now() + CLIENT_SESSION_TTL_MS })
  ).toString('base64url');
  return `${payload}.${hmac(payload)}`;
}

export function readClientSession(value: string | undefined | null): ClientSession | null {
  if (!value) return null;
  const [payload, sig] = value.split('.');
  if (!payload || !sig) return null;
  const expected = hmac(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    const phone = normClientPhone(data.p);
    if (!phone || !data.exp || data.exp < Date.now()) return null;
    return { phone };
  } catch {
    return null;
  }
}

export const CLIENT_SESSION_TTL_S = Math.floor(CLIENT_SESSION_TTL_MS / 1000);

/** Код в чат клиента (@Broverse_ru_bot) + кнопка входа в один тап; true = доставлено */
async function sendClientCode(chatId: number, code: string, att?: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    console.error('[client-auth] TELEGRAM_BOT_TOKEN not set');
    return false;
  }
  const payload = {
    chat_id: chatId,
    text:
      `🔐 Вход в BroVerse\n\n` +
      `Нажмите кнопку ниже — приложение откроется само, копировать код не нужно.\n\n` +
      `Код ${code} (действует 5 минут) — только если вводите вручную. Не сообщайте его никому — сотрудники BroVerse никогда не спрашивают код.`,
    ...(att
      ? {
          reply_markup: {
            inline_keyboard: [[{ text: '✓ Подтвердить вход', callback_data: `login:${att}` }]],
          },
        }
      : {}),
  };
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) return true;
      console.error('[client-auth] sendMessage HTTP', res.status);
    } catch (err) {
      console.error('[client-auth] sendClientCode failed:', err instanceof Error ? err.message : err);
    }
    if (i === 0) await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}
