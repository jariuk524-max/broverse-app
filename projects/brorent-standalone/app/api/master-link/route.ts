import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

/**
 * POST { orderId } — дописывает телефон/имя мастера в заявку из его анкеты.
 * Публичный каталог (/api/masters/*) не отдаёт телефон до «Заказ взял»,
 * но заявке телефон нужен: вход мастера в чат по телефону, уведомления и кабинеты.
 * Только server (service role), вызывается после создания/перенаправления заявки.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { orderId?: string };
  const orderId = (body.orderId || '').trim();
  if (!orderId) return NextResponse.json({ error: 'orderId required' }, { status: 400 });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!url || !serviceKey) return NextResponse.json({ ok: false, skipped: 'no key' });

  try {
    const server = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: order, error } = await server
      .from('orders')
      .select('metadata')
      .eq('id', orderId)
      .single();
    if (error || !order) return NextResponse.json({ error: 'not found' }, { status: 404 });

    const meta = (order.metadata || {}) as {
      master_id?: string;
      master_name?: string;
      master_phone?: string;
    };
    const masterId = (meta.master_id || '').trim();
    if (!masterId) return NextResponse.json({ ok: true, skipped: 'no master' });
    if (meta.master_phone) return NextResponse.json({ ok: true, skipped: 'already' });

    const anon = createClient(url, anonKey, { auth: { persistSession: false } });
    const { data: profiles } = await anon
      .from('orders')
      .select('client_name, client_phone, metadata')
      .eq('service_name', 'Анкета мастера');
    const row = (profiles || []).find(
      (r) => (r.metadata as { master_id?: string } | null)?.master_id === masterId && r.client_phone
    );
    if (!row) return NextResponse.json({ ok: true, skipped: 'no profile' });

    const patch: Record<string, unknown> = { ...meta, master_phone: row.client_phone };
    if (!meta.master_name) patch.master_name = row.client_name || '';
    const { error: updErr } = await server.from('orders').update({ metadata: patch }).eq('id', orderId);
    if (updErr) return NextResponse.json({ error: updErr.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}
