import { NextRequest, NextResponse } from 'next/server';
import { guardWrite } from '@/lib/admin/security';
import { writeAudit } from '@/lib/admin/guard';
import {
  readThreads, writeThreads, ensureThread, appendMessage, findThread, newMsgId,
  resolvePhoneProfile, normPhone,
  type ChatMessage,
} from '@/lib/admin/chat';
import { CLIENT_SESSION_COOKIE, readClientSession, normClientPhone } from '@/lib/client-auth';
import { findSignature, signContract, normContractKey } from '@/lib/contracts';
import { AGREEMENT_VERSION } from '@/lib/agreements';

export const dynamic = 'force-dynamic';

/** Cookie bv_client должен совпадать с запрошенным телефоном */
function authOk(req: NextRequest, digits: string): boolean {
  const sess = readClientSession(req.cookies.get(CLIENT_SESSION_COOKIE)?.value);
  if (!sess) return false;
  const asked = normClientPhone(digits);
  return !!asked && asked === sess.phone;
}

/**
 * Публичный чат «клиент/мастер ↔ руководитель».
 * Вход — телефон + код из бота (cookie bv_client, год).
 * GET  ?phone=+7…   — профиль (кто ты: клиент/мастер) + история треда
 * POST { phone, text } — отправить сообщение (тред создаётся при первом)
 */
export async function GET(req: NextRequest) {
  const phoneRaw = req.nextUrl.searchParams.get('phone') || '';
  const digits = normPhone(phoneRaw);
  if (digits.length < 10) {
    return NextResponse.json({ error: 'Укажите номер телефона' }, { status: 400 });
  }
  if (!authOk(req, digits)) {
    return NextResponse.json({ error: 'auth_required', message: 'Требуется вход по коду из бота' }, { status: 401 });
  }

  const profile = await resolvePhoneProfile(digits);
  const threadId = profile.kind === 'master'
    ? `master:${profile.master_id || digits}`
    : `client:${digits}`;

  const threads = await readThreads();
  const t = findThread(threads, threadId);
  return NextResponse.json({
    threadId,
    kind: profile.kind,
    title: t?.title || profile.title,
    messages: t ? t.messages : [],
  });
}

export async function POST(req: NextRequest) {
  const blocked = guardWrite(req);
  if (blocked) return blocked;

  const body = await req.json().catch(() => null);
  const phoneRaw = String(body?.phone || '');
  const text = String(body?.text || '').trim().slice(0, 1000);
  const digits = normPhone(phoneRaw);
  if (digits.length < 10) return NextResponse.json({ error: 'Укажите номер телефона' }, { status: 400 });
  if (!text) return NextResponse.json({ error: 'Пустое сообщение' }, { status: 400 });
  if (!authOk(req, digits)) {
    return NextResponse.json({ error: 'auth_required', message: 'Требуется вход по коду из бота' }, { status: 401 });
  }

  const profile = await resolvePhoneProfile(digits);
  const threadId = profile.kind === 'master'
    ? `master:${profile.master_id || digits}`
    : `client:${digits}`;

  // Договор: клиент — только при явной подписи (галка в форме);
  // мастер — продолжение использования после публикации оферты = акцепт (п. 1.2 оферты)
  const ckey = normContractKey(profile.kind === 'master' ? 'master' : 'client', digits);
  if (profile.kind === 'client') {
    const sig = ckey ? await findSignature('client', ckey, 'client') : null;
    if (!sig) {
      return NextResponse.json(
        { error: 'contract_required', message: `Примите условия Договора-оферты v${AGREEMENT_VERSION}` },
        { status: 400 },
      );
    }
  } else {
    const sig = ckey ? await findSignature('master', ckey, 'master') : null;
    if (!sig && ckey) {
      await signContract({
        type: 'master',
        contract: 'master',
        key: ckey,
        label: profile.title,
        source: 'use-acceptance',
        ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '',
        ua: req.headers.get('user-agent') || '',
      }).catch(() => {});
    }
  }

  const threads = await readThreads();
  const t = ensureThread(threads, threadId, {
    title: profile.title,
    kind: profile.kind,
    phone: digits,
    master_id: profile.master_id || null,
  });

  const msg: ChatMessage = {
    id: newMsgId(),
    from: profile.kind === 'master' ? 'master' : 'client',
    author: t.title,
    text,
    created_at: new Date().toISOString(),
  };
  appendMessage(t, msg);
  await writeThreads(threads);

  await writeAudit({
    actor_login: 'public',
    actor_name: t.title,
    action: 'chat_message',
    entity_type: 'chat',
    entity_id: threadId,
    entity_label: text.slice(0, 80),
    details: { kind: profile.kind, via: 'public_chat' },
  });

  return NextResponse.json({ ok: true, message: msg, threadId, kind: profile.kind });
}
