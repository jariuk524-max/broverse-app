'use client';

import { useState } from 'react';
import { Star, X } from 'lucide-react';
import MasterOrderStatus from '@/components/MasterOrderStatus';
import OrderChat from '@/components/OrderChat';
import { formatProfilePhone, type ClientOrder } from '@/lib/client-profiles';
import { feedbackAccess, STATUS_COLOR, STATUS_LABEL } from '@/lib/requests';

function fmtSentAt(iso: string): string {
  try {
    return new Date(iso).toLocaleString('ru-RU', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return '';
  }
}

/**
 * Шторка заявки клиента: реквизиты «как отправлена мастеру» с точным временем,
 * статус заявки, переписка с мастером и отзыв. Один слой — без вложенных слайдов.
 */
export default function ClientOrderSheet({ order, clientPhone, onClose, onFeedback }: {
  order: ClientOrder;
  clientPhone?: string;
  onClose: () => void;
  onFeedback: () => void;
}) {
  const [showStatus, setShowStatus] = useState(false);

  const access = feedbackAccess({
    waiting_payment_at: order.wait_pay_at || undefined,
    payment_confirmed_at: order.paid_at || undefined,
    feedback: order.feedback || undefined,
  });

  const rows = [
    { label: 'Цена', value: order.price !== null ? `${order.price.toLocaleString('ru-RU')} ₽` : '' },
    { label: 'Адрес', value: order.address || '' },
    { label: 'Визит', value: [order.visit_date, order.visit_time].filter(Boolean).join(' · ') },
    { label: 'Мастер', value: order.master_name || '' },
    { label: 'Имя', value: order.client_name || '' },
    { label: 'Телефон', value: order.client_phone ? formatProfilePhone(order.client_phone) : '' },
  ].filter((r) => r.value);

  /** Живой поток статуса нужен только для незакрытых заявок с мастером */
  const canShowStatus = !!order.master_id
    && !['completed', 'rejected'].includes(order.status);

  return (
    <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm anim-fade" onClick={onClose} />
      <div className="relative w-full sm:max-w-[440px] mx-4 bg-white rounded-t-[24px] sm:rounded-[24px] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col anim-sheet">
        {/* Шапка */}
        <div className="shrink-0 flex items-center justify-between p-4 border-b border-zinc-100">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="text-sm font-bold text-zinc-900 shrink-0">Заявка</h3>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATUS_COLOR[order.status]}`}>
              {STATUS_LABEL[order.status]}
            </span>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full hover:bg-zinc-100 shrink-0">
            <X size={18} className="text-zinc-400" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {/* Услуга и точное время отправки */}
          <div className="rounded-2xl bg-zinc-900 text-white p-4">
            <p className="text-[15px] font-black leading-snug">{order.service_name}</p>
            <p className="text-[11px] text-zinc-400 mt-1">Отправлена мастеру · {fmtSentAt(order.created_at)}</p>
            {order.decline_reason && (
              <p className="text-[11px] text-rose-300 font-semibold mt-1">{order.decline_reason}</p>
            )}
          </div>

          {/* Реквизиты — ровно то, что ушло мастеру */}
          <div className="rounded-2xl bg-zinc-50 p-4">
            <p className="text-[11px] font-bold text-zinc-400 uppercase tracking-wide mb-2.5">Как отправлена мастеру</p>
            <div className="space-y-1.5 text-[13px]">
              {rows.map((r) => (
                <div key={r.label} className="flex justify-between gap-3">
                  <span className="text-zinc-500 shrink-0">{r.label}</span>
                  <span className="font-bold text-zinc-900 text-right break-words">{r.value}</span>
                </div>
              ))}
            </div>
            {order.comment && (
              <div className="mt-3 pt-3 border-t border-zinc-100">
                <p className="text-[11px] font-bold text-zinc-400 uppercase tracking-wide mb-1">Комментарий</p>
                <p className="text-[12.5px] text-zinc-700 leading-relaxed whitespace-pre-wrap break-words">{order.comment}</p>
              </div>
            )}
            {order.photos.length > 0 && (
              <div className="mt-3 pt-3 border-t border-zinc-100">
                <p className="text-[11px] font-bold text-zinc-400 uppercase tracking-wide mb-1.5">Фото</p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {order.photos.map((src, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => window.open(src, '_blank', 'noopener')}
                      className="shrink-0 w-20 h-20 rounded-xl overflow-hidden bg-white border border-zinc-100 active:scale-95 transition-transform"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Статус заявки — живой поток (взятие, оплата, чат) */}
          {canShowStatus && !showStatus && (
            <button
              type="button"
              onClick={() => setShowStatus(true)}
              className="w-full py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold hover:bg-zinc-800 transition-colors"
            >
              Открыть статус заявки
            </button>
          )}
          {showStatus && canShowStatus && order.master_id && (
            <div className="pt-1">
              <MasterOrderStatus
                orderId={order.id}
                masterId={order.master_id}
                masterName={order.master_name || ''}
                serviceName={order.service_name}
                clientPhone={clientPhone || order.client_phone || undefined}
                onClose={() => setShowStatus(false)}
              />
            </div>
          )}

          {/* Переписка с мастером (в статусе она уже есть — не дублируем) */}
          {!showStatus && order.master_id && (
            <div>
              <p className="text-[11px] font-bold text-zinc-400 uppercase tracking-wide mb-1.5">Переписка с мастером</p>
              <OrderChat orderId={order.id} preview />
            </div>
          )}

          {/* Отзыв */}
          {!showStatus && order.feedback && (
            <div className="rounded-2xl bg-zinc-50 p-4">
              <p className="text-[11px] font-bold text-zinc-400 uppercase tracking-wide mb-2">Ваш отзыв</p>
              <div className="flex items-center gap-1 mb-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star
                    key={n}
                    size={15}
                    className={n <= (order.feedback!.rating || 0) ? 'text-amber-400 fill-amber-400' : 'text-zinc-300'}
                  />
                ))}
                <span className="text-[11px] text-zinc-500 ml-1.5">
                  {order.feedback.resolved ? 'вопрос решён' : 'вопрос не решён'}
                </span>
              </div>
              {order.feedback.comment && (
                <p className="text-[12.5px] text-zinc-600 leading-snug">{order.feedback.comment}</p>
              )}
            </div>
          )}
          {!showStatus && !order.feedback && access.ready && (
            <button
              type="button"
              onClick={onFeedback}
              className="w-full py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold hover:bg-zinc-800 transition-colors"
            >
              Оставить отзыв
            </button>
          )}
          {!showStatus && !order.feedback && !access.ready && order.status === 'completed' && access.reason && (
            <p className="text-[12px] text-zinc-500 text-center">{access.reason}</p>
          )}
        </div>
      </div>
    </div>
  );
}
