import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { writeAudit } from '@/lib/admin/store';
import { requireRole, requireAnyRole } from '@/lib/admin/guard';
import { guardWrite } from '@/lib/admin/security';

export const dynamic = 'force-dynamic';

const ALLOWED = ['new', 'review', 'approved', 'rejected', 'accepted', 'awaiting_payment', 'completed'];

function supabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase service role не настроен');
  return createClient(url, key, { auth: { persistSession: false } });
}

/** Все заявки для админ-вкладок — service role (работает даже если anon-политики закрыты) */
export async function GET() {
  const res = await requireAnyRole(['requests', 'feedback', 'overview', 'finance', 'team', 'masters', 'chief']);
  if ('error' in res) return res.error;
  const db = supabase();
  const { data, error } = await db.from('orders').select('*').order('created_at', { ascending: false });
  if (error) return NextResponse.json({ error: 'Supabase error' }, { status: 500 });
  return NextResponse.json({ requests: data || [] });
}

/** Смена статуса заявки/отзыва с записью в аудит (кто/когда/было→стало) */
export async function PATCH(req: Request) {
  const blocked = guardWrite(req);
  if (blocked) return blocked;
  const body = await req.json().catch(() => ({}));
  const section = body.section === 'feedback' ? 'feedback' : 'orders';
  const res = await requireRole(section === 'feedback' ? 'feedback' : 'requests');
  if ('error' in res) return res.error;

  const id = String(body.id || '');
  const status = String(body.status || '');
  const comment = body.comment ? String(body.comment).slice(0, 500) : '';
  // Отметка «отзыв решён» — без смены статуса заявки
  const feedbackResolved = body.feedback_resolved === true || body.feedback_resolved === false ? Boolean(body.feedback_resolved) : null;
  if (!id || (status && !ALLOWED.includes(status)) || (!status && feedbackResolved === null)) {
    return NextResponse.json({ error: 'Некорректный запрос' }, { status: 400 });
  }

  const db = supabase();
  const { data: before } = await db.from('orders').select('status, service_name, metadata, client_phone').eq('id', id).single();
  if (!before) return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 });

  // Один update: статус + причина отклонения (без гонки двух запросов)
  const metaBefore = (before.metadata || {}) as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  if (status) patch.status = status;
  if (comment && section === 'orders' && status === 'rejected') {
    patch.metadata = { ...metaBefore, decline_reason: comment };
  }
  if (feedbackResolved !== null) {
    const fb = (metaBefore.feedback || {}) as Record<string, unknown>;
    patch.metadata = { ...(patch.metadata as Record<string, unknown> || metaBefore), feedback: { ...fb, resolved: feedbackResolved } };
  }
  if (Object.keys(patch).length > 0) {
    const { error } = await db.from('orders').update(patch).eq('id', id);
    if (error) return NextResponse.json({ error: 'Supabase error' }, { status: 500 });
  }

  // Анкета мастера: одобрение/отклонение синхронизируем с кабинетом мастеров
  // (таблица master_profiles — иначе у мастера висит pending и карта заказов закрыта)
  const isMasterAnket = before.service_name === 'Анкета мастера' || (before.metadata as Record<string, unknown>)?.domain === 'master';
  if (isMasterAnket && status && (status === 'approved' || status === 'rejected') && before.client_phone) {
    const digits = String(before.client_phone).replace(/\D/g, '').slice(-10);
    if (digits.length >= 10) {
      const { data: profRows } = await db
        .from('master_profiles')
        .select('id, phone')
        .or(`phone.eq.${before.client_phone},phone.eq.+7${digits}`)
        .limit(5);
      for (const row of profRows || []) {
        const rowDigits = String(row.phone || '').replace(/\D/g, '').slice(-10);
        if (rowDigits === digits) {
          await db.from('master_profiles').update({ status }).eq('id', row.id);
        }
      }
    }
  }

  await writeAudit({
    actor_login: res.admin.login,
    actor_name: res.admin.display_name,
    action: feedbackResolved !== null ? 'feedback_resolve' : 'order_status',
    entity_type: section,
    entity_id: id,
    entity_label: before.service_name || id,
    details: {
      ...(status ? { from: before.status, to: status } : {}),
      ...(feedbackResolved !== null ? { feedback_resolved: feedbackResolved } : {}),
      ...(comment ? { comment } : {}),
    },
  });

  return NextResponse.json({ ok: true });
}
