'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ChevronDown, Clock, Loader2, MapPin, MessageCircle, Pencil,
  ShieldCheck, Star, User, X,
} from 'lucide-react';
import FeedbackModal from '@/components/FeedbackModal';
import MasterOrderStatus from '@/components/MasterOrderStatus';
import { ClientProfileForm } from '@/components/ClientRegistrationSheet';
import { useClientCabinet } from '@/lib/client-cabinet-context';
import { formatProfilePhone, formatProfileFullName, type ClientOrder } from '@/lib/client-profiles';
import { feedbackAccess, STATUS_COLOR, STATUS_LABEL } from '@/lib/requests';

type Tab = 'orders' | 'reviews' | 'chat' | 'profile';

const TABS: { id: Tab; label: string }[] = [
  { id: 'orders', label: 'Заявки' },
  { id: 'reviews', label: 'Отзывы' },
  { id: 'chat', label: 'Чат' },
  { id: 'profile', label: 'Профиль' },
];

const ACTIVE_STATUSES = new Set(['new', 'review', 'approved', 'accepted']);

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('ru-RU', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return '';
  }
}

function OrderRow({ o, open, onToggle, children }: {
  o: ClientOrder;
  open: boolean;
  onToggle: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl bg-zinc-50 overflow-hidden">
      <button type="button" onClick={onToggle} className="w-full flex items-center gap-3 p-3.5 text-left hover:bg-zinc-100 transition-colors">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATUS_COLOR[o.status]}`}>
              {STATUS_LABEL[o.status]}
            </span>
            <span className="text-[10px] text-zinc-400">{fmtDate(o.created_at)}</span>
          </div>
          <p className="text-[13px] font-bold text-zinc-900 truncate">{o.service_name}</p>
          {o.price !== null && (
            <p className="text-[12px] font-black text-zinc-700 mt-0.5">{o.price.toLocaleString('ru-RU')} ₽</p>
          )}
        </div>
        <ChevronDown size={16} className={`text-zinc-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="px-3.5 pb-3.5 pt-0 space-y-2 border-t border-zinc-100 mt-0">
          <div className="pt-3 space-y-1.5">
            {o.address && (
              <p className="flex items-start gap-1.5 text-[12px] text-zinc-600">
                <MapPin size={13} className="text-zinc-400 shrink-0 mt-0.5" /> {o.address}
              </p>
            )}
            {(o.visit_date || o.visit_time) && (
              <p className="flex items-center gap-1.5 text-[12px] text-zinc-600">
                <Clock size={13} className="text-zinc-400 shrink-0" />
                {[o.visit_date, o.visit_time].filter(Boolean).join(' · ')}
              </p>
            )}
            {o.master_name && (
              <p className="text-[12px] text-zinc-600">Мастер: {o.master_name}</p>
            )}
            {o.decline_reason && (
              <p className="text-[12px] text-rose-500 font-semibold">{o.decline_reason}</p>
            )}
            {o.status === 'completed' && !o.feedback && (
              <p className="text-[12px] text-zinc-500">Отзыв ещё не оставлен</p>
            )}
            {o.feedback && (
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star key={n} size={13} className={n <= (o.feedback!.rating || 0) ? 'text-amber-400 fill-amber-400' : 'text-zinc-300'} />
                ))}
                <span className="text-[11px] text-zinc-500 ml-1">{o.feedback.resolved ? 'вопрос решён' : 'вопрос не решён'}</span>
              </div>
            )}
          </div>
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * Кабинет клиента (шторка из шапки): заявки со статусами и количеством,
 * отзывы, чат поддержки, профиль. Гость видит предложение зарегистрироваться.
 */
export default function ClientCabinet({ onClose, onCreateOrder }: {
  onClose: () => void;
  onCreateOrder?: () => void;
}) {
  const cab = useClientCabinet();
  const [tab, setTab] = useState<Tab>('orders');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [statusId, setStatusId] = useState<string | null>(null);
  const [showFeedback, setShowFeedback] = useState(false);
  const [editing, setEditing] = useState(false);
  const { refreshOrders } = cab;

  useEffect(() => {
    void refreshOrders();
  }, [refreshOrders]);

  const orders = cab.orders;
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
              <li>· История заказов и отзывы</li>
              <li>· Чат с поддержкой</li>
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
              onClick={() => { setTab(t.id); setStatusId(null); }}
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

          {!cab.loading && tab === 'orders' && (
            <>
              {stats && stats.total > 0 && (
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { n: stats.total, l: 'Всего' },
                    { n: stats.active, l: 'В работе' },
                    { n: stats.topay, l: 'К оплате' },
                    { n: stats.done, l: 'Готово' },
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
              {orders && orders.map((o) => (
                <OrderRow
                  key={o.id}
                  o={o}
                  open={expanded === o.id}
                  onToggle={() => { setExpanded(expanded === o.id ? null : o.id); if (expanded === o.id) setStatusId(null); }}
                >
                  {o.master_id && expanded === o.id && statusId !== o.id && (
                    <button
                      type="button"
                      onClick={() => setStatusId(o.id)}
                      className="w-full py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold hover:bg-zinc-800 transition-colors"
                    >
                      Открыть статус заявки
                    </button>
                  )}
                  {statusId === o.id && (
                    <div className="pt-1">
                      <MasterOrderStatus
                        orderId={o.id}
                        masterId={o.master_id || 'master-1'}
                        masterName={o.master_name || ''}
                        serviceName={o.service_name}
                        clientPhone={cab.profile?.phone}
                        onClose={() => setStatusId(null)}
                      />
                    </div>
                  )}
                </OrderRow>
              ))}
            </>
          )}

          {!cab.loading && tab === 'reviews' && orders && (
            <>
              {orders.filter((o) => o.feedback || feedbackAccess({
                waiting_payment_at: o.wait_pay_at || undefined,
                payment_confirmed_at: o.paid_at || undefined,
                feedback: o.feedback || undefined,
              }).ready).length === 0 && (
                <div className="text-center py-10">
                  <Star size={36} className="text-zinc-200 mx-auto mb-3" />
                  <p className="text-[13px] font-bold text-zinc-500">Отзывов пока нет</p>
                  <p className="text-[11px] text-zinc-400 mt-1">Оценку можно оставить после выполнения заказа</p>
                </div>
              )}
              {orders.map((o) => {
                const access = feedbackAccess({
                  waiting_payment_at: o.wait_pay_at || undefined,
                  payment_confirmed_at: o.paid_at || undefined,
                  feedback: o.feedback || undefined,
                });
                if (!o.feedback && !access.ready) return null;
                return (
                  <div key={o.id} className="rounded-2xl bg-zinc-50 p-3.5">
                    <div className="flex items-center gap-2 mb-1">
                      <p className="text-[13px] font-bold text-zinc-900 truncate flex-1">{o.service_name}</p>
                      <span className="text-[10px] text-zinc-400 shrink-0">{fmtDate(o.created_at)}</span>
                    </div>
                    {o.feedback ? (
                      <div className="space-y-1">
                        <div className="flex items-center gap-1">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <Star key={n} size={15} className={n <= (o.feedback!.rating || 0) ? 'text-amber-400 fill-amber-400' : 'text-zinc-300'} />
                          ))}
                          <span className="text-[11px] text-zinc-500 ml-1.5">
                            {o.feedback.resolved ? 'вопрос решён' : 'вопрос не решён'}
                          </span>
                        </div>
                        {o.feedback.comment && (
                          <p className="text-[12px] text-zinc-600 leading-snug">{o.feedback.comment}</p>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowFeedback(true)}
                        className="mt-1 w-full py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold hover:bg-zinc-800 transition-colors"
                      >
                        Оставить отзыв
                      </button>
                    )}
                  </div>
                );
              })}
            </>
          )}

          {!cab.loading && tab === 'chat' && (
            <div className="rounded-2xl bg-zinc-50 p-5 text-center">
              <div className="mx-auto w-12 h-12 rounded-full bg-white flex items-center justify-center mb-3 shadow-sm">
                <MessageCircle size={22} className="text-zinc-700" />
              </div>
              <h4 className="text-[15px] font-black text-zinc-900 mb-1.5">Чат с поддержкой</h4>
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

              <div className="rounded-2xl bg-zinc-50 p-4 space-y-2 text-[13px]">
                <div className="flex justify-between gap-3">
                  <span className="text-zinc-500">Тип лица</span>
                  <span className="font-bold text-zinc-900 text-right">
                    {cab.profile.entity_type === 'legal' ? 'Юридическое' : 'Физическое'}
                  </span>
                </div>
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

      {/* Отзыв по кнопке из вкладки */}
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
