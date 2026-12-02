import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { hashPassword, verifyPassword, signSession, SESSION_COOKIE, SESSION_TTL_MS } from '@/lib/admin/crypto';
import { getAdminByLogin, setAdminPassword, touchLastLogin, writeAudit } from '@/lib/admin/store';
import { currentAdmin } from '@/lib/admin/guard';
import { originError, loginLocked, loginFail, loginReset, hit, clientIp } from '@/lib/admin/security';
import { getAvatars, setAvatar, saveAvatarDataUrl } from '@/lib/admin/avatars';
import { revokeSessions } from '@/lib/admin/revocations';
import { getProfiles } from '@/lib/admin/profiles';
import { requestSmsCode, verifySmsCode, normalizePhone } from '@/lib/admin/sms';

export const dynamic = 'force-dynamic';

/**
 * ВРЕМЕННО: открытый вход руководителя без пароля (кабинет admin).
 * После создания кабинетов поставить false — вернётся обычный вход.
 */
const OPEN_CHIEF_LOGIN = true;

/** Код доступа руководителя: вводится в поле «Пароль» на входе /admin и /chief */
const CHIEF_ACCESS_CODE = '0021';

function sessionCookie(login: string) {
  return {
    name: SESSION_COOKIE,
    value: signSession(login),
    options: {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: Math.floor(SESSION_TTL_MS / 1000),
    },
  };
}

/** Текущая сессия админа */
export async function GET() {
  const admin = await currentAdmin();
  if (!admin) return NextResponse.json({ admin: null }, { status: 401 });
  const avatars = await getAvatars();
  return NextResponse.json({ admin: { ...admin, avatar_url: avatars[admin.login] || null } });
}

/** Вход: логин + пароль. Если пароль не задан — new_password создаёт его (invite-модель) */
export async function POST(req: Request) {
  try {
    const badOrigin = originError(req);
    if (badOrigin) return NextResponse.json({ error: badOrigin }, { status: 403 });

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || '');
    const login = String(body.login || '').trim().toLowerCase().slice(0, 64);
    const password = String(body.password || '').slice(0, 128);
    const newPassword = String(body.new_password || '').slice(0, 128);
    const avatar = typeof body.avatar === 'string' ? body.avatar : '';

    // ── SMS: запрос кода (первый вход / восстановление пароля) ──
    if (action === 'sms_request') {
      if (!login) return NextResponse.json({ error: 'Укажите логин' }, { status: 400 });
      const rl = hit(`sms:req:${clientIp(req)}`, 10, 60_000);
      if (!rl.ok) {
        return NextResponse.json(
          { error: 'Слишком много запросов — попробуйте позже' },
          { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
        );
      }
      const r = await requestSmsCode(login);
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
      await writeAudit({
        actor_login: login, action: 'sms_code_sent', entity_type: 'admin',
        entity_id: login, entity_label: login, details: { sent: r.sent },
      });
      return NextResponse.json({ ok: true, sent: r.sent, phone_masked: r.phoneMasked, retry_in: r.retryIn || 0 });
    }

    // ── SMS: проверка кода → установка пароля + вход ──
    if (action === 'sms_verify') {
      if (!login) return NextResponse.json({ error: 'Укажите логин' }, { status: 400 });
      if (newPassword.length < 6) {
        return NextResponse.json({ error: 'Пароль должен быть не короче 6 символов' }, { status: 400 });
      }
      const rl = hit(`sms:ver:${clientIp(req)}`, 20, 60_000);
      if (!rl.ok) {
        return NextResponse.json(
          { error: 'Слишком много попыток — попробуйте позже' },
          { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } }
        );
      }
      const admin = await getAdminByLogin(login);
      if (!admin) return NextResponse.json({ error: 'Кабинет не найден' }, { status: 404 });
      const v = await verifySmsCode(String(body.att || ''), String(body.code || ''), login);
      if (!v.ok) return NextResponse.json({ error: v.error }, { status: 401 });
      const isFirst = !admin.password_hash;
      await revokeSessions(login);
      await setAdminPassword(login, await hashPassword(newPassword));
      if (avatar) {
        const up = await saveAvatarDataUrl(login, avatar);
        if ('url' in up) await setAvatar(login, up.url);
      }
      await writeAudit({
        actor_login: login,
        actor_name: admin.display_name,
        action: isFirst ? 'password_setup' : 'password_reset_by_sms',
        entity_type: 'admin',
        entity_id: login,
        entity_label: admin.display_name,
        details: { via: 'sms' },
      });
      await touchLastLogin(login);
      loginReset(req, login);
      const smsRes = NextResponse.json({ ok: true });
      const smsC = sessionCookie(login);
      smsRes.cookies.set(smsC.name, smsC.value, smsC.options);
      return smsRes;
    }

    if (!login) return NextResponse.json({ error: 'Укажите логин' }, { status: 400 });

    const locked = loginLocked(req, login);
    if (locked) return locked;

    const admin = await getAdminByLogin(login);
    if (!admin) {
      loginFail(req, login);
      await writeAudit({
        actor_login: login, action: 'login_failed', entity_type: 'admin',
        entity_id: login, entity_label: login, details: { reason: 'unknown_login' },
      });
      return NextResponse.json({ error: 'Неверный логин или пароль' }, { status: 401 });
    }

    if (!admin.password_hash) {
      // Первый вход: при привязанном телефоне пароль ставится только через SMS-код
      const profiles = await getProfiles();
      const phoneBound = !!normalizePhone(profiles[login]?.phone || '');
      if (!newPassword) {
        return NextResponse.json(
          { error: 'Пароль ещё не задан', need_setup: true, sms_required: phoneBound },
          { status: 409 }
        );
      }
      if (phoneBound) {
        return NextResponse.json(
          { error: 'Подтвердите вход кодом из SMS', need_setup: true, sms_required: true },
          { status: 409 }
        );
      }
      if (newPassword.length < 6) {
        return NextResponse.json({ error: 'Пароль должен быть не короче 6 символов' }, { status: 400 });
      }
      await setAdminPassword(login, await hashPassword(newPassword));
      if (avatar) {
        const up = await saveAvatarDataUrl(login, avatar);
        if ('url' in up) await setAvatar(login, up.url);
      }
      await writeAudit({
        actor_login: login,
        actor_name: admin.display_name,
        action: 'password_setup',
        entity_type: 'admin',
        entity_id: login,
        entity_label: admin.display_name,
        details: { note: 'первый вход: пароль создан сотрудником' },
      });
      await touchLastLogin(login);
      loginReset(req, login);
      const res = NextResponse.json({ ok: true });
      const c = sessionCookie(login);
      res.cookies.set(c.name, c.value, c.options);
      return res;
    }

    // ВРЕМЕННО: открытый вход руководителя — без проверки пароля (см. OPEN_CHIEF_LOGIN)
    // Или вход по коду доступа (0021) — работает и при выключенном OPEN_CHIEF_LOGIN
    if (login === 'admin' && (password === CHIEF_ACCESS_CODE || (OPEN_CHIEF_LOGIN && password === ''))) {
      await touchLastLogin(login);
      loginReset(req, login);
      await writeAudit({
        actor_login: login,
        actor_name: admin.display_name,
        action: 'login',
        entity_type: 'admin', entity_id: login, entity_label: admin.display_name,
        details: { open_login: true, access_code: password === CHIEF_ACCESS_CODE },
      });
      const openRes = NextResponse.json({ ok: true });
      const openC = sessionCookie(login);
      openRes.cookies.set(openC.name, openC.value, openC.options);
      return openRes;
    }

    const ok = await verifyPassword(password, admin.password_hash);
    if (!ok) {
      loginFail(req, login);
      await writeAudit({
        actor_login: login, actor_name: admin.display_name, action: 'login_failed',
        entity_type: 'admin', entity_id: login, entity_label: admin.display_name,
        details: { reason: 'wrong_password' },
      });
      return NextResponse.json({ error: 'Неверный логин или пароль' }, { status: 401 });
    }

    await touchLastLogin(login);
    loginReset(req, login);
    await writeAudit({
      actor_login: login,
      actor_name: admin.display_name,
      action: 'login',
      entity_type: 'admin',
      entity_id: login,
      entity_label: admin.display_name,
    });
    const res = NextResponse.json({ ok: true });
    const c = sessionCookie(login);
    res.cookies.set(c.name, c.value, c.options);
    return res;
  } catch (e) {
    console.error('[admin/session] error:', e);
    return NextResponse.json({ error: 'Ошибка сервера' }, { status: 500 });
  }
}

/** Выход */
export async function DELETE() {
  const admin = await currentAdmin();
  if (admin) {
    await writeAudit({
      actor_login: admin.login,
      actor_name: admin.display_name,
      action: 'logout',
      entity_type: 'admin',
      entity_id: admin.login,
      entity_label: admin.display_name,
    });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
