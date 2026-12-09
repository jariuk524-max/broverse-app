import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type RequestStatus =
  | 'new'
  | 'review'
  | 'approved'
  | 'rejected'
  | 'accepted'
  /** работа завершена мастером (фото до/после загружены) — клиенту к оплате */
  | 'awaiting_payment'
  | 'completed';

export type OrderFeedback = {
  resolved: boolean;
  comment: string;
  rating?: number;
  created_at: string;
};

export type ServiceRequest = {
  id: string;
  created_at: string;
  service_name: string;
  /** координаты заказа из формы клиента (центр города + смещение) */
  lat?: number | null;
  lng?: number | null;
  client_name: string;
  client_phone: string;
  address: string;
  status: RequestStatus;
  metadata: {
    photo?: string | null;
    /** несколько фото от клиента (прямая заявка мастеру / модерация) */
    photos?: string[];
    client_photos?: string[];
    description?: string;
    proposed_price?: string;
    domain?: string;
    /** служебная заявка «уведомить о запуске города» — не показываем в карте заказов */
    region_notify?: boolean;
    /** регион заявки из справочника «Города» кабинета руководителя */
    city?: string;
    city_id?: string;
    price?: number | string;
    comment?: string;
    feedback?: OrderFeedback;
    master_id?: string;
    master_name?: string;
    master_phone?: string;
    master_ad_id?: string;
    master_service?: string;
    /** рейтинг анкеты мастера (для карточки в /admin) */
    master_rating?: number;
    /** заявка на открытие направления (навыка) */
    unlock_direction?: string;
    unlock_type?: 'manual' | 'brocare';
    unlock_equipment?: string;
    unlock_score?: number;
    /** причина отклонения заявки (видна мастеру/админу) */
    decline_reason?: string;
    /** 152-ФЗ: факт и время согласия на обработку ПДн при отправке формы */
    consent?: { personal_data?: boolean; cookies?: boolean; at?: string };
    /** финансы: итоговая сумма к оплате (мастер может увеличить после работы) */
    final_price?: number;
    /** финансы: фото до/после (dataURL), загруженные мастером при завершении */
    photo_before?: string;
    photo_after?: string;
    /** финансы: сумма изменялась мастером после согласования (выполнено больше работ) */
    price_adjusted?: boolean;
    /** финансы: способ оплаты из чека (cash/card) */
    payment_method?: string;
    /** финансы: снимок реквизитов мастера из его профиля на момент завершения */
    master_requisites?: { card?: string; account?: string; sbp?: string };
    /** финансы: работа завершена мастером — заявка ждёт оплаты от клиента */
    waiting_payment_at?: string;
    /** финансы: время нажатия мастером «Оплату получил» — от него идут 30 минут до отзыва */
    payment_confirmed_at?: string;
    /** взятие заказа мастером — начало таймера «в работе» */
    accepted_at?: string;
    /** клиент выбрал дату визита (YYYY-MM-DD, Москва) */
    visit_date?: string;
    /** интервал визита: «12:00 — 15:00» */
    visit_time?: string;
    /** id слота визита: «12-15» (fallback, если нет visit_time) */
    visit_time_slot?: string;
    /** отмена взятого заказа мастером (cancelLead в кабинете): причина/кто/когда */
    cancel_reason?: string;
    cancelled_by?: string;
    cancelled_at?: string;
    /** штраф рейтинга за отмену — фиксируется в статистике руководителя */
    rating_penalty?: boolean;
    rating_penalty_at?: string;
    /** заказ отменён — вернулся в общий пул, ждёт рематча */
    declined_by?: string;
    rematch_agreed?: boolean;
    /** переговоры о цене: мастер назвал цену до взятия заказа */
    master_price?: number;
    master_price_at?: string;
    /** клиент подтвердил цену мастер — можно брать заказ */
    price_agreed?: boolean;
    price_agreed_at?: string;
  } | null;
};

let _supabase: SupabaseClient | null = null;

function getSupabase(): SupabaseClient {
  if (!_supabase) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error('Supabase URL/key not configured');
    _supabase = createClient(url, key);
  }
  return _supabase;
}

/** Создаёт заявку клиента на услугу (статус «на рассмотрении») */
export async function createServiceRequest(input: {
  serviceName: string;
  clientName?: string;
  clientPhone: string;
  address?: string;
  photo?: string | null;
  description?: string;
  proposedPrice?: string;
  domain?: string;
  /** регион из справочника «Города» — заявка показывается мастерам этого региона */
  city?: string;
  cityId?: string;
  /** Акцепт договора-оферты при первой заявке: версия/дата из реестра подписей */
  contractVersion?: string;
  contractAt?: string;
}): Promise<ServiceRequest | null> {
  const { data, error } = await getSupabase()
    .from('orders')
    .insert({
      service_name: input.serviceName,
      client_name: input.clientName || '',
      client_phone: input.clientPhone,
      address: input.address || '',
      status: 'review',
      metadata: {
        photo: input.photo ?? null,
        description: input.description || '',
        proposed_price: input.proposedPrice || '',
        domain: input.domain || 'wash',
        ...(input.city ? { city: input.city, city_id: input.cityId || '' } : {}),
        // 152-ФЗ: согласие получено чекбоксом до отправки формы
        consent: { personal_data: true, cookies: true, at: new Date().toISOString() },
        ...(input.contractAt
          ? {
              contract: {
                type: 'client',
                version: input.contractVersion || '',
                at: input.contractAt,
              },
            }
          : {}),
      },
    })
    .select()
    .single();

  if (error) {
    console.error('[Requests] Supabase insert error:', error);
    return null;
  }
  return data as ServiceRequest;
}

/** Забирает все заявки (для админки), новые — сверху.
 * Основной источник — админский GET (service role), fallback — анонимный select. */
export async function listServiceRequests(): Promise<ServiceRequest[]> {
  try {
    const res = await fetch('/api/admin/requests', { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json().catch(() => null);
      if (Array.isArray(json?.requests)) return json.requests as ServiceRequest[];
    }
  } catch {
    // нет сессии/роли или вызов не из браузера — идём в анонимный select
  }
  try {
    const { data, error } = await getSupabase()
      .from('orders')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[Requests] Supabase select error:', error);
      return [];
    }
    return (data || []) as ServiceRequest[];
  } catch (e) {
    console.error('[Requests] Supabase not configured:', e);
    return [];
  }
}

/** Меняет статус заявки (одобрить / отклонить) */
export async function setRequestStatus(id: string, status: RequestStatus): Promise<boolean> {
  const { error } = await getSupabase()
    .from('orders')
    .update({ status })
    .eq('id', id);

  if (error) {
    console.error('[Requests] Supabase update error:', error);
    return false;
  }
  return true;
}

/** Удаляет заявку */
export async function deleteRequest(id: string): Promise<boolean> {
  const { error } = await getSupabase().from('orders').delete().eq('id', id);
  if (error) {
    console.error('[Requests] Supabase delete error:', error);
    return false;
  }
  return true;
}

/** Канон ключ телефона для поиска: «+7 (900) …» / «8900…» / «7900…» → «7900…» */
function phoneMatchKey(raw: unknown): string {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('8')) d = '7' + d.slice(1);
  if (d.length === 10 && d.startsWith('9')) d = '7' + d;
  return d;
}

/**
 * Ищет заявки клиента по номеру телефона (кабинет, форма отзыва).
 * В заявках номер хранится в разном виде («+7 (900) 555-44-33» из маски
 * формы или «79005554433» из сессии) — ilike по цифрам не матчит формат,
 * поэтому сверяем нормализованные цифры по окну последних заявок.
 */
export async function findRequestsByPhone(phone: string): Promise<ServiceRequest[]> {
  const key = phoneMatchKey(phone);
  if (key.length < 6) return [];
  const { data, error } = await getSupabase()
    .from('orders')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(500);
  if (error) {
    console.error('[Requests] Supabase search error:', error);
    return [];
  }
  return ((data || []) as ServiceRequest[])
    .filter((o) => phoneMatchKey(o.client_phone) === key)
    .slice(0, 20);
}

/** Клиент оставляет отзыв: решён ли вопрос + комментарий (+ оценка) */
export async function submitFeedback(
  id: string,
  input: { resolved: boolean; comment: string; rating?: number }
): Promise<boolean> {
  const { data: row, error: readErr } = await getSupabase()
    .from('orders')
    .select('metadata')
    .eq('id', id)
    .single();
  if (readErr) {
    console.error('[Requests] Supabase read error:', readErr);
    return false;
  }
  const metadata = {
    ...(row?.metadata || {}),
    feedback: {
      resolved: input.resolved,
      comment: input.comment,
      ...(input.rating ? { rating: input.rating } : {}),
      created_at: new Date().toISOString(),
    },
  };
  const { error } = await getSupabase().from('orders').update({ metadata }).eq('id', id);
  if (error) {
    console.error('[Requests] Supabase feedback error:', error);
    return false;
  }
  return true;
}

/** Живой снимок заявки — для ожидания ответа мастера и истории клиента.
 *  Ходит через свой API (same-origin, service role) — не зависит от RLS anon в браузере. */
export async function getRequestSnapshot(id: string): Promise<{
  status: string;
  masterId: string | null;
  masterName: string | null;
  /** Имя/фото/телефон мастера — открываются после «Заказ взял» и до закрытия заказа */
  masterPhone: string | null;
  masterPhoto: string | null;
  /** Контакты закрыты: клиент без профиля (предложение зарегистрироваться) */
  contactsLocked: boolean;
  declinedBy: string | null;
  /** Клиент согласился искать другого мастера — заявка в общем пуле */
  rematchAgreed: boolean;
  /** Причина/пункты отказа мастера (видна клиенту) */
  declineReason: string | null;
  finalPrice: number | null;
  /** Цена, названная мастером (переговоры до взятия заказа) */
  masterPrice: number | null;
  /** Клиент подтвердил цену — мастер может взять заказ */
  priceAgreed: boolean;
  masterRequisites: { card?: string; account?: string; sbp?: string } | null;
  paymentConfirmedAt: string | null;
  /** Работа завершена (ждём оплату) — от этой метки также считается пауза до отзыва */
  waitingPaymentAt: string | null;
  /** Отзыв клиента, если уже оставлен */
  feedback: OrderFeedback | null;
} | null> {
  try {
    const res = await fetch(`/api/order-status?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const body = await res.json();
    return body?.order ?? null;
  } catch {
    return null;
  }
}

/** Клиент согласен на поиск другого мастера после отмены — заявка уходит в общий пул */
export async function agreeRequestRematch(id: string): Promise<boolean> {
  try {
    const res = await fetch('/api/order-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, action: 'agree_rematch' }),
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Клиент подтвердил цену, названную мастером — мастер может взять заказ */
export async function agreeRequestPrice(id: string): Promise<boolean> {
  try {
    const res = await fetch('/api/order-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, action: 'agree_price' }),
      cache: 'no-store',
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Отзыв открывается через 30 минут после «Оплату получил» (по payment_confirmed_at) */
export const FEEDBACK_DELAY_MS = 30 * 60 * 1000;

export type FeedbackAccess =
  | { ready: true }
  | { ready: false; reason: string };

export function feedbackAccess(meta: ServiceRequest['metadata']): FeedbackAccess {
  if (meta?.feedback) return { ready: true }; // можно обновить ранее оставленный отзыв
  // Заявка прошла финансовую цепочку — отзыв только после оплаты + 30 мин
  if (meta?.waiting_payment_at) {
    if (!meta.payment_confirmed_at) {
      return { ready: false, reason: 'Отзыв откроется после подтверждения оплаты мастером' };
    }
    const unlockAt = new Date(meta.payment_confirmed_at).getTime() + FEEDBACK_DELAY_MS;
    const wait = unlockAt - Date.now();
    if (wait > 0) {
      const mins = Math.max(1, Math.ceil(wait / 60000));
      return { ready: false, reason: `Отзыв откроется через ${mins} мин после оплаты` };
    }
    return { ready: true };
  }
  return { ready: true }; // не проходила цепочку — прежнее поведение
}

/** Перенаправляет прямую заявку другому мастеру (сбрасывает отметку об отказе) */
export async function forwardRequestToMaster(
  id: string,
  master: { id: string; name: string; phone?: string }
): Promise<boolean> {
  const { data: row, error: readErr } = await getSupabase()
    .from('orders')
    .select('metadata')
    .eq('id', id)
    .single();
  if (readErr || !row) return false;
  const metadata = {
    ...(row.metadata || {}),
    master_id: master.id,
    master_name: master.name,
    master_phone: master.phone || '',
    declined_by: null,
    forwarded_at: new Date().toISOString(),
    // Новый мастер ещё не называл цену — переговоры начинаются заново
    master_price: null,
    price_agreed: false,
    price_agreed_at: null,
    // Старая причина отказа предыдущего мастера к новому не относится
    decline_reason: null,
  };
  const { error } = await getSupabase().from('orders').update({ metadata }).eq('id', id);
  if (error) {
    console.error('[Requests] forward error:', error);
    return false;
  }
  // Уведомляем клиента: заявку передали новому мастеру (он ещё не принимал)
  try {
    await fetch('/api/order-notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order_id: id, event: 'forwarded' }),
      signal: AbortSignal.timeout(5000),
    });
  } catch (err) {
    console.error('[Requests] order-notify failed:', err);
  }
  // Телефон нового мастера в заявку — из его анкеты (каталог телефон не отдаёт)
  if (!master.phone) {
    try {
      await fetch('/api/master-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: id }),
        signal: AbortSignal.timeout(8000),
      });
    } catch (err) {
      console.error('[Requests] master-link failed:', err);
    }
  }
  return true;
}

export const STATUS_LABEL: Record<RequestStatus, string> = {
  new: 'Новая',
  review: 'На рассмотрении',
  approved: 'Одобрена',
  rejected: 'Отклонена',
  accepted: 'В работе',
  awaiting_payment: 'К оплате',
  completed: 'Выполнен',
};

export const STATUS_COLOR: Record<RequestStatus, string> = {
  new: 'bg-sky-100 text-sky-700',
  review: 'bg-amber-100 text-amber-700',
  approved: 'bg-emerald-100 text-emerald-700',
  rejected: 'bg-rose-100 text-rose-700',
  accepted: 'bg-violet-100 text-violet-700',
  awaiting_payment: 'bg-orange-100 text-orange-700',
  completed: 'bg-emerald-100 text-emerald-700',
};

/** Итоговая сумма к оплате (финальная после работы, иначе согласованная/предложенная) */
export function orderPayPrice(o: ServiceRequest): number | null {
  const m = o.metadata;
  const raw = m?.final_price ?? m?.price ?? m?.proposed_price;
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(String(raw).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Анкета мастера — служебная заявка (модерация в «Мастера», не клиентский заказ) */
export function isMasterAnketa(o: ServiceRequest): boolean {
  return o.service_name === 'Анкета мастера' || o.metadata?.domain === 'master';
}

/** Служебная заявка «уведомить о запуске города» */
export function isRegionNotify(o: ServiceRequest): boolean {
  return o.service_name === 'Заявка на запуск города' || !!o.metadata?.region_notify;
}

/**
 * Настоящий клиентский заказ: без анкет мастеров и служебных заявок.
 * Единый фильтр для карт, списка заявок, обзора, финансов и CSV —
 * чтобы счётчики и выгрузки нигде не смешивали заказы с анкетами.
 */
export function isRealOrder(o: ServiceRequest): boolean {
  return !isMasterAnketa(o) && !isRegionNotify(o);
}
