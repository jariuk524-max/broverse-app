import { NextRequest, NextResponse } from 'next/server';
import { CLIENT_SESSION_COOKIE, readClientSession } from '@/lib/client-auth';
import { loadProfile } from '@/lib/client-profiles-store';
import { findRequestsByPhone, orderPayPrice, type ServiceRequest } from '@/lib/requests';
import type { ClientOrder } from '@/lib/client-profiles';

export const dynamic = 'force-dynamic';

/** Заявка клиента — клиентский подмножеств (без чужих/служебных полей) */
type ClientOrderDto = ClientOrder;

function toDto(o: ServiceRequest): ClientOrderDto {
  const m = (o.metadata || {}) as NonNullable<ServiceRequest['metadata']>;
  const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
  return {
    id: o.id,
    created_at: o.created_at,
    service_name: o.service_name,
    status: o.status,
    address: o.address || '',
    price: orderPayPrice(o),
    domain: str(m.domain),
    master_id: str(m.master_id),
    master_name: str(m.master_name),
    decline_reason: str(m.decline_reason),
    visit_date: str(m.visit_date),
    visit_time: str(m.visit_time),
    wait_pay_at: str(m.waiting_payment_at),
    paid_at: str(m.payment_confirmed_at),
    feedback: m.feedback || null,
  };
}

/** Заявки клиента по номеру сессии — для кабинета (статусы, количество, отзывы) */
export async function GET(req: NextRequest) {
  const session = readClientSession(req.cookies.get(CLIENT_SESSION_COOKIE)?.value);
  if (!session) return NextResponse.json({ orders: null }, { status: 401 });
  const profile = await loadProfile(session.phone);
  if (!profile) return NextResponse.json({ orders: null }, { status: 409 });

  const found = await findRequestsByPhone(session.phone);
  return NextResponse.json({ orders: found.filter((o) => !o.metadata?.region_notify).map(toDto) });
}
