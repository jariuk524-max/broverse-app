'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ChevronRight, Clock, Loader2, MessageCircle, Pencil,
  ShieldCheck, Star, User, X,
} from 'lucide-react';
import FeedbackModal from '@/components/FeedbackModal';
import ClientOrderSheet from '@/components/ClientOrderSheet';
import { ClientProfileForm } from '@/components/ClientRegistrationSheet';
import { useClientCabinet } from '@/lib/client-cabinet-context';
import { formatProfilePhone, formatProfileFullName, type ClientOrder } from '@/lib/client-profiles';
import { STATUS_COLOR, STATUS_LABEL } from '@/lib/requests';

type Tab = 'orders' | 'history' | 'support' | 'profile';

const TABS: { id: Tab; label: string }[] = [
  { id: 'orders', label: 'Заявки' },
  { id: 'history', label: 'История' },
  { id: 'support', label: 'Поддержка' },
  { id: 'profile', label: 'Профиль' },
];

/** Активные заявки — живут во вкладке «Заявки», остальное уходит в «Историю» */
const ACTIVE_STATUSES = new Set(['new', 'review', 'approved', 'accepted', 'awaiting_payment']);

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('ru-RU', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return '';
  }
}

/** Компактная карточка заявки — тап открывает шторку «Как отправлена мастеру» */
function OrderCard({ o, onOpen }: { o: ClientOrder; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full rounded-2xl bg-zinc-50 p-3.5 flex items-center gap-3 text-left hover:bg-zinc-100 transition-colors"
    >
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATUS_COLOR[o.status]}`}>
            {STATUS_LABEL[o.status]}
          </span>
          <span className="text-[10px] text-zinc-400">{fmtDate(o.created_at)}</span>
        </div>
        <p className="text-[13px] font-bold text-zinc-900 truncate">{o.service_name}</p>
        <div className="flex items-center gap-2 mt-0.5">
          {o.price !== null && (
            <p className="text-[12px] font-black text-zinc-700">{o.price.toLocaleString('ru-RU')} ₽</p>
          )}
          {o.feedback && (
            <span className="flex items-center gap-0.5 text-[10px] font-bold text-amber-500">
              <Star size={10} className="fill-amber-400 text-amber-400" /> {o.feedback.rating}
            </span>
          )}
        </div>
      </div>
      <ChevronRight size={16} className="text-zinc-300 shrink-0" />
    </button>
  );
}

/**
 * Кабинет клиента (шторка из шапки): актуальные заявки, история (все прошлые
 * заявки + переписки + отзывы), поддержка, профиль. Гость видит предложение
 * зарегистрироваться. Тап по заявке → шторка «Как отправлена мастеру».
 */
export default function ClientCabinet({ onClose, onCreateOrder }: {
  onClose: () => void;
  onCreateOrder?: () => void;
}) {
  const cab = useClientCabinet();
  const [tab, setTab] = useState<Tab>('orders');
  const [detail, setDetail] = useState<ClientOrder | null>(null);
  const [showFeedback, setShowFeedback] = useState(false);
  const [editing, setEditing] = useState(false);
  const { refreshOrders } = cab;

  useEffect(() => {
    void refreshOrders();
  }, [refreshOrders]);

  const orders = cab.orders;
  const activeOrders = orders ? orders.filter((o) => ACTIVE_STATUSES.has(o.status)) : null;
  const historyOrders = orders ? orders.filter((o) => !ACTIVE_STATUSES.has(o.status)) : null;
  const stats = orders
    ? {
        total: orders.length,
        active: orders.filter((o) => ACTIVE_STATUSES.has(o.status)).length,
        topay: orders.filter((o) => o.status === 'awaiting_payment').length,
        done: orders.filter((o) => o.status === 'completed').length,
      }
    : null;

  /* ── Гость: предложение зарегистрироваться ── */
  if (!cab.loading && !cab.registered) {
    return (
      <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center">
        <div className="absolute inset-0 bg-black/50 backdrop-blur-sm anim-fade" onClick={onClose} />
        <div className="relative w-full sm:max-w-[420px] mx-4 bg-white rounded-t-[24px] sm:rounded-[24px] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col anim-sheet">
          <div className="shrink-0 flex items-center justify-between p-4 border-b border-zinc-100">
            <h3 className="text-sm font-bold text-zinc-900">Кабинет BroVerse</h3>
            <button type="button" onClick={onClose} className="p-1.5 rounded-full hover:bg-zinc-100">
              <X size={18} className="text-zinc-400" />
            </button>
          </div>
          <div className="p-6 text-center">
            <div className="mx-auto w-14 h-14 rounded-full bg-[#E0F7FA] flex items-center justify-center mb-3">
              <ShieldCheck size={26} className="text-[#00BCD4]" />
            </div>
            <h4 className="text-[17px] font-black text-zinc-900 mb-2">Всё об одном месте</h4>
            <ul className="text-[13px] text-zinc-600 text-left space-y-2 mb-6 max-w-[280px] mx-auto">
              <li>· Заявки и их статусы в реальном времени</li>
              <li>· История заявок, переписки и отзывы</li>
              <li>· Поддержка</li>
              <li>· Профиль: фото, ФИО, контакты</li>
            </ul>
            <button
              type="button"
              onClick={() => cab.openRegistration()}
              className="w-full py-3.5 rounded-2xl bg-zinc-900 text-white text-sm font-bold hover:bg-zinc-800 active:scale-[0.98] transition-all mb-2"
            >
              Пройти регистрацию за 1 минуту
            </button>
            <p className="text-[11px] text-zinc-400">Вход по коду из Telegram-бота — без пароля</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm anim-fade" onClick={onClose} />
      <div className="relative w-full sm:max-w-[440px] mx-4 bg-white rounded-t-[24px] sm:rounded-[24px] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col anim-sheet">
        {/* Шапка */}
        <div className="shrink-0 flex items-center justify-between p-4 border-b border-zinc-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-zinc-900 flex items-center justify-center shrink-0">
              {cab.profile?.photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={cab.profile.photo} alt="" className="w-full h-full rounded-full object-cover" />
              ) : (
                <User size={16} className="text-white" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-zinc-900 truncate">
                {cab.profile ? formatProfileFullName(cab.profile) : 'Кабинет'}
              </h3>
              <p className="text-[11px] text-zinc-400 truncate">
                {cab.profile ? formatProfilePhone(cab.profile.phone) : ''}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-full hover:bg-zinc-100 shrink-0">
            <X size={18} className="text-zinc-400" />
          </button>
        </div>

        {/* Вкладки */}
        <div className="shrink-0 flex border-b border-zinc-100 px-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => { setTab(t.id); setDetail(null); }}
              className={`flex-1 py-2.5 text-[12.5px] font-bold border-b-2 transition-colors ${
                tab === t.id ? 'border-zinc-900 text-zinc-900' : 'border-transparent text-zinc-400 hover:text-zinc-600'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Контент */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {cab.loading && (
            <div className="flex justify-center py-14"><Loader2 size={22} className="animate-spin text-zinc-400" /></div>
          )}

          {/* ── Заявки: только актуальные ── */}
          {!cab.loading && tab === 'orders' && (
            <>
              {stats && stats.total > 0 && (
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { n: stats.active, l: 'Активных' },
                    { n: stats.topay, l: 'К оплате' },
                    { n: stats.done, l: 'Готово' },
                    { n: stats.total, l: 'Всего' },
                  ].map((s) => (
                    <div key={s.l} className="rounded-xl bg-zinc-50 p-2 text-center">
                      <p className="text-[15px] font-black text-zinc-900">{s.n}</p>
                      <p className="text-[9.5px] font-semibold text-zinc-500 leading-tight">{s.l}</p>
                    </div>
                  ))}
                </div>
              )}
              {orders === null && (
                <div className="flex justify-center py-10"><Loader2 size={20} className="animate-spin text-zinc-400" /></div>
              )}
              {orders && orders.length === 0 && (
                <div className="text-center py-10">
                  <Clock size={36} className="text-zinc-200 mx-auto mb-3" />
                  <p className="text-[13px] font-bold text-zinc-500">Пока нет заявок</p>
                  <p className="text-[11px] text-zinc-400 mt-1 mb-4">Здесь появятся ваши заказы и их статусы</p>
                  {onCreateOrder && (
                    <button
                      type="button"
                      onClick={onCreateOrder}
                      className="px-5 py-2.5 rounded-full bg-zinc-900 text-white text-[13px] font-bold hover:bg-zinc-800 active:scale-95 transition-all"
                    >
                      Создать заказ
                    </button>
                  )}
                </div>
              )}
              {orders && orders.length > 0 && activeOrders && activeOrders.length === 0 && (
                <div className="text-center py-10">
                  <Clock size={36} className="text-zinc-200 mx-auto mb-3" />
                  <p className="text-[13px] font-bold text-zinc-500">Нет активных заявок</p>
                  <p className="text-[11px] text-zinc-400 mt-1 mb-4">Прошлые заказы — в разделе «История»</p>
                  <div className="space-y-2 max-w-[240px] mx-auto">
                    {onCreateOrder && (
                      <button
                        type="button"
                        onClick={onCreateOrder}
                        className="w-full px-5 py-2.5 rounded-full bg-zinc-900 text-white text-[13px] font-bold hover:bg-zinc-800 active:scale-95 transition-all"
                      >
                        Создать заказ
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setTab('history')}
                      className="w-full px-5 py-2.5 rounded-full bg-zinc-100 text-zinc-700 text-[13px] font-bold hover:bg-zinc-200 active:scale-95 transition-all"
                    >
                      Открыть историю
                    </button>
                  </div>
                </div>
              )}
              {activeOrders && activeOrders.map((o) => (
                <OrderCard key={o.id} o={o} onOpen={() => setDetail(o)} />
              ))}
            </>
          )}

          {/* ── История: все прошлые заявки + переписки + отзывы ── */}
          {!cab.loading && tab === 'history' && (
            <>
              {orders === null && (
                <div className="flex justify-center py-10"><Loader2 size={20} className="animate-spin text-zinc-400" /></div>
              )}
              {historyOrders && historyOrders.length === 0 && (
                <div className="text-center py-10">
                  <Clock size={36} className="text-zinc-200 mx-auto mb-3" />
                  <p className="text-[13px] font-bold text-zinc-500">История пока пуста</p>
                  <p className="text-[11px] text-zinc-400 mt-1">Здесь будут прошлые заявки, переписки и отзывы</p>
                </div>
              )}
              {historyOrders && historyOrders.map((o) => (
                <OrderCard key={o.id} o={o} onOpen={() => setDetail(o)} />
              ))}
            </>
          )}

          {/* ── Поддержка ── */}
          {!cab.loading && tab === 'support' && (
            <div className="rounded-2xl bg-zinc-50 p-5 text-center">
              <div className="mx-auto w-12 h-12 rounded-full bg-white flex items-center justify-center mb-3 shadow-sm">
                <MessageCircle size={22} className="text-zinc-700" />
              </div>
              <h4 className="text-[15px] font-black text-zinc-900 mb-1.5">Поддержка</h4>
              <p className="text-[12.5px] text-zinc-500 leading-relaxed mb-4">
                Переписка по заявкам и вопросам сервиса. История сохраняется всегда.
              </p>
              <Link
                href="/chat"
                onClick={onClose}
                className="inline-flex w-full justify-center py-3 rounded-2xl bg-zinc-900 text-white text-sm font-bold hover:bg-zinc-800 active:scale-[0.98] transition-all"
              >
                Открыть чат поддержки
              </Link>
            </div>
          )}

          {/* ── Профиль: только актуальная информация ── */}
          {!cab.loading && tab === 'profile' && cab.profile && (
            <div className="space-y-3">
              <div className="rounded-2xl bg-zinc-50 p-4 flex items-center gap-4">
                <div className="w-16 h-16 rounded-full bg-zinc-200 overflow-hidden flex items-center justify-center shrink-0">
                  {cab.profile.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={cab.profile.photo} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-xl font-black text-zinc-500">{(cab.profile.name || 'К').charAt(0).toUpperCase()}</span>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-[15px] font-black text-zinc-900 truncate">{formatProfileFullName(cab.profile)}</p>
                  <p className="text-[13px] text-zinc-600 font-semibold">{formatProfilePhone(cab.profile.phone)}</p>
                  {cab.profile.contact && <p className="text-[12px] text-zinc-500 truncate">{cab.profile.contact}</p>}
                </div>
              </div>

              {(cab.profile.entity_type === 'legal' || cab.profile.gender) && (
                <div className="rounded-2xl bg-zinc-50 p-4 space-y-2 text-[13px]">
                  {cab.profile.entity_type === 'legal' && cab.profile.org && (
                    <div className="flex justify-between gap-3">
                      <span className="text-zinc-500">Организация</span>
                      <span className="font-bold text-zinc-900 text-right">{cab.profile.org}</span>
                    </div>
                  )}
                  {cab.profile.gender && (
                    <div className="flex justify-between gap-3">
                      <span className="text-zinc-500">Пол</span>
                      <span className="font-bold text-zinc-900">{cab.profile.gender === 'male' ? 'Мужской' : 'Женский'}</span>
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => setEditing(true)}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl bg-zinc-900 text-white text-sm font-bold hover:bg-zinc-800 active:scale-[0.98] transition-all"
              >
                <Pencil size={14} /> Редактировать профиль
              </button>

              <Link
                href="/privacy"
                onClick={onClose}
                className="block text-center text-[12px] font-bold text-zinc-500 hover:text-zinc-700 py-1"
              >
                Политика обработки персональных данных
              </Link>

              <button
                type="button"
                onClick={async () => { await cab.logout(); onClose(); }}
                className="w-full py-3 rounded-2xl bg-zinc-100 text-zinc-600 text-sm font-bold hover:bg-zinc-200 active:scale-[0.98] transition-all"
              >
                Выйти
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Шторка заявки: реквизиты «как отправлена» + статус + переписка + отзыв */}
      {detail && (
        <ClientOrderSheet
          order={detail}
          clientPhone={cab.profile?.phone}
          onClose={() => setDetail(null)}
          onFeedback={() => { setDetail(null); setShowFeedback(true); }}
        />
      )}

      {/* Отзыв по кнопке из шторки заявки */}
      {showFeedback && (
        <FeedbackModal prefillPhone={cab.profile?.phone || ''} onClose={() => setShowFeedback(false)} />
      )}

      {/* Редактирование профиля */}
      {editing && cab.profile && (
        <ClientProfileForm
          mode="edit"
          initial={cab.profile}
          onDone={() => setEditing(false)}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}
