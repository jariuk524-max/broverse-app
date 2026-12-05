import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { loadMasterContact } from '@/lib/master-public-data';
import { CLIENT_SESSION_COOKIE, readClientSession } from '@/lib/client-auth';
import { loadProfile } from '@/lib/client-profiles-store';

/** Публичный снимок заявки для клиента: статус + финансы (сумма, реквизиты, оплата) */
export async function GET(req: NextRequest) {
  const id = new URL(req.url).searchParams.get('id');
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ order: null }, { status: 400 });
  }

  try {
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
    const { data, error } = await supabase
      .from('orders')
      .select('status, metadata')
      .eq('id', id)
      .single();
    if (error || !data) return NextResponse.json({ order: null });

    const meta = data.metadata || {};
    const rawFinal = meta.final_price !== null && meta.final_price !== undefined ? Number(meta.final_price) : NaN;
    const rawMasterPrice = meta.master_price !== null && meta.master_price !== undefined ? Number(meta.master_price) : NaN;
    const reqs = meta.master_requisites;
    // Реквизиты открываются после «Заказ взял» (accepted) и до закрытия заказа;
    // после выполнения + оплаты — исчезают (заказ уходит в историю)
    const requisitesOpen =
      (data.status === 'accepted' || data.status === 'awaiting_payment') && !meta.payment_confirmed_at;
    // Имя/фото/телефон мастера открываются клиенту только после «Заказ взял»,
    // исчезают после выполнения + оплаты — и только ЗАРЕГИСТРИРОВАННЫМ клиентам
    // (гость без профиля контакты не видит — contactsLocked, UI предлагает регистрацию)
    let masterPhone: string | null = null;
    let masterPhoto: string | null = null;
    let registered = false;
    if (requisitesOpen) {
      const session = readClientSession(req.cookies.get(CLIENT_SESSION_COOKIE)?.value);
      registered = !!(session && (await loadProfile(session.phone)));
      if (registered) {
        const contact = await loadMasterContact(meta.master_id as string | undefined);
        masterPhone = (typeof meta.master_phone === 'string' && meta.master_phone) || contact?.phone || null;
        masterPhoto = contact?.photo || null;
      }
    }
    return NextResponse.json({
      order: {
        /** Контакты мастера закрыты: реквизиты открыты, но профиля у клиента нет */
        contactsLocked: requisitesOpen && !registered,
        status: data.status,
        masterId: meta.master_id ?? null,
        masterName: meta.master_name ?? null,
        masterPhone,
        masterPhoto,
        declinedBy: meta.declined_by ?? null,
        /** Причина/пункты отказа мастера — показываем клиенту вместо общей фразы */
        declineReason: typeof meta.decline_reason === 'string' && meta.decline_reason ? meta.decline_reason : null,
        /** Клиент согласился искать другого мастера — заявка в общем пуле */
        rematchAgreed: !!meta.rematch_agreed,
        finalPrice: Number.isFinite(rawFinal) && rawFinal > 0 ? rawFinal : null,
        /** Цена, названная мастером (переговоры до взятия заказа) */
        masterPrice: Number.isFinite(rawMasterPrice) && rawMasterPrice > 0 ? rawMasterPrice : null,
        /** Клиент подтвердил цену мастера — мастер может взять заказ */
        priceAgreed: !!meta.price_agreed,
        masterRequisites: requisitesOpen && reqs && typeof reqs === 'object' ? reqs : null,
        paymentConfirmedAt: typeof meta.payment_confirmed_at === 'string' ? meta.payment_confirmed_at : null,
        waitingPaymentAt: typeof meta.waiting_payment_at === 'string' ? meta.waiting_payment_at : null,
        /** Отзыв клиента (если уже оставлен) — чтобы показать «Спасибо» вместо формы */
        feedback: meta.feedback && typeof meta.feedback === 'object' ? meta.feedback : null,
      },
    });
  } catch {
    return NextResponse.json({ order: null }, { status: 500 });
  }
}

/** Действия клиента по заявке: POST { id, action: 'agree_rematch' | 'agree_price' } */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const id = String(body?.id || '');
  const action = String(body?.action || '');
  if (!id || !/^[0-9a-f-]{36}$/i.test(id) || (action !== 'agree_rematch' && action !== 'agree_price')) {
    return NextResponse.json({ ok: false, error: 'Некорректный запрос' }, { status: 400 });
  }

  try {
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
    const { data: order, error } = await supabase
      .from('orders')
      .select('metadata')
      .eq('id', id)
      .single();
    if (error || !order) return NextResponse.json({ ok: false, error: 'Заявка не найдена' }, { status: 404 });

    const meta = (order.metadata || {}) as Record<string, unknown>;
    if (action === 'agree_rematch') {
      if (!meta.rematch_agreed) {
        const { error: upd } = await supabase
          .from('orders')
          .update({ metadata: { ...meta, rematch_agreed: true, rematch_agreed_at: new Date().toISOString() } })
          .eq('id', id);
        if (upd) return NextResponse.json({ ok: false, error: 'Не удалось сохранить' }, { status: 500 });
      }
      return NextResponse.json({ ok: true });
    }

    // agree_price: клиент подтвердил цену, названную мастером
    const price = Number(meta.master_price);
    if (!Number.isFinite(price) || price <= 0) {
      return NextResponse.json({ ok: false, error: 'Мастер ещё не назвал цену' }, { status: 409 });
    }
    if (!meta.price_agreed) {
      const { error: upd } = await supabase
        .from('orders')
        .update({ metadata: { ...meta, price_agreed: true, price_agreed_at: new Date().toISOString() } })
        .eq('id', id);
      if (upd) return NextResponse.json({ ok: false, error: 'Не удалось сохранить' }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: 'Ошибка обработки' }, { status: 500 });
  }
}
