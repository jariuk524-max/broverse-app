'use client';

import { useEffect, useState } from 'react';
import { Loader2, CheckCircle2, Star, Clock, Users, CreditCard, Building2, Smartphone, Wallet, Phone } from 'lucide-react';
import { getRequestSnapshot, forwardRequestToMaster, agreeRequestRematch, agreeRequestPrice, submitFeedback, feedbackAccess, type OrderFeedback } from '@/lib/requests';
import ConsentBlock from '@/components/ConsentBlock';
import OrderChat from '@/components/OrderChat';
import type { MasterAd } from '@/lib/master-ads';
import { useClientCabinet } from '@/lib/client-cabinet-context';

/** Прямая заявка ждёт ответа мастера, затем клиенту предлагают альтернативы */
const DIRECT_TIMEOUT_MS = 3 * 60 * 1000;

type Phase = 'waiting' | 'agreed' | 'accepted' | 'to_pay' | 'paid' | 'prompt' | 'picking' | 'no';
type Reason = 'timeout' | 'declined' | 'admin';

const REASON_TEXT: Record<Reason, string> = {
  timeout: 'Мастер сейчас занят и не ответил за 3 минуты.',
  declined: 'Мастер, к сожалению, занят на это время.',
  admin: 'Заявку не подтвердили.',
};

/** Имя/фото/телефон мастера — открываются клиенту только после «Заказ взял» */
function MasterContactBlock({ name, contact }: {
  name: string;
  contact: { phone?: string; photo?: string } | null;
}) {
  if (!contact || (!contact.phone && !contact.photo)) return null;
  return (
    <div className="mx-auto max-w-[300px] mb-4 p-3 bg-zinc-50 rounded-2xl flex items-center gap-3 text-left">
      {contact.photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={contact.photo} alt="" className="w-11 h-11 rounded-full object-cover shrink-0 bg-zinc-200" />
      ) : (
        <span className="w-11 h-11 rounded-full bg-zinc-200 text-zinc-500 font-black flex items-center justify-center shrink-0">
          {(name || 'М').charAt(0).toUpperCase()}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-bold text-zinc-900 truncate">{name || 'Мастер BroVerse'}</p>
        {contact.phone && <p className="text-[12px] text-zinc-500 truncate">{contact.phone}</p>}
      </div>
      {contact.phone && (
        <a
          href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`}
          className="shrink-0 flex items-center gap-1.5 rounded-full bg-zinc-900 text-white px-3 py-2 text-[12px] font-bold hover:bg-zinc-800 transition-colors"
        >
          <Phone size={13} /> Позвонить
        </a>
      )}
    </div>
  );
}

export default function MasterOrderStatus({
  orderId,
  masterId,
  masterName,
  serviceName,
  clientPhone,
  onClose,
}: {
  orderId: string;
  masterId: string;
  masterName: string;
  serviceName: string;
  clientPhone?: string;
  onClose: () => void;
}) {
  const [phase, setPhase] = useState<Phase>('waiting');
  const [reason, setReason] = useState<Reason>('timeout');
  /** Причина/пункты отказа конкретного мастера — вместо общей фразы */
  const [declineDetail, setDeclineDetail] = useState<string | null>(null);
  const [deadline, setDeadline] = useState(() => Date.now() + DIRECT_TIMEOUT_MS);
  const [currentId, setCurrentId] = useState(masterId);
  const [currentName, setCurrentName] = useState(masterName);
  const [alts, setAlts] = useState<MasterAd[] | null>(null);
  const [tried, setTried] = useState<string[]>([masterId]);
  const [forwarding, setForwarding] = useState(false);
  // Переговоры о цене: мастер назвал цену → клиент подтверждает → мастер берёт заказ
  const [masterPrice, setMasterPrice] = useState<number | null>(null);
  const [priceAgreed, setPriceAgreed] = useState(false);
  const [agreeingPrice, setAgreeingPrice] = useState(false);
  const [priceErr, setPriceErr] = useState('');
  // Счёт к оплате (из снимка заявки): сумма + реквизиты мастера
  const [payPrice, setPayPrice] = useState<number | null>(null);
  const [requisites, setRequisites] = useState<{ card?: string; account?: string; sbp?: string } | null>(null);
  // Контакты мастера — видны клиенту после «Заказ взял» и до закрытия заказа
  const [masterContact, setMasterContact] = useState<{ phone?: string; photo?: string } | null>(null);
  // Оценка мастера после закрытия заказа
  const [waitingPaymentAt, setWaitingPaymentAt] = useState<string | null>(null);
  const [paymentConfirmedAt, setPaymentConfirmedAt] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<OrderFeedback | null>(null);
  const [rating, setRating] = useState(0);
  const [ratingBusy, setRatingBusy] = useState(false);
  const [ratingErr, setRatingErr] = useState('');
  const [pdConsent, setPdConsent] = useState(false);
  const [contractOk, setContractOk] = useState(!clientPhone); // без телефона опираемся на подпись из OrderModal
  const [, setClock] = useState(0);
  // Контакты мастера закрыты гостю (сервер отдаёт contactsLocked) — кнопка регистрации
  const [contactsLocked, setContactsLocked] = useState(false);
  const [contactTick, setContactTick] = useState(0);
  const cab = useClientCabinet();

  // Живой статус: переговоры о цене → принят → работа завершена (к оплате) → оплачено; иначе отказ/истекло
  useEffect(() => {
    if (phase !== 'waiting' && phase !== 'agreed' && phase !== 'accepted' && phase !== 'to_pay' && phase !== 'no') return;
    let alive = true;
    const tick = async () => {
      const snap = await getRequestSnapshot(orderId);
      if (!alive || !snap) return;
      setContactsLocked(!!snap.contactsLocked);
      if (snap.masterPrice !== null) setMasterPrice(snap.masterPrice);
      if (snap.priceAgreed) setPriceAgreed(true);
      // Телефон/фото мастера приходят после принятия заказа — сохраняем до закрытия
      if (snap.masterPhone || snap.masterPhoto) {
        setMasterContact({ phone: snap.masterPhone || undefined, photo: snap.masterPhoto || undefined });
      }
      if (snap.status === 'awaiting_payment') {
        setPayPrice(snap.finalPrice);
        setRequisites(snap.masterRequisites);
        setWaitingPaymentAt(snap.waitingPaymentAt);
        setPaymentConfirmedAt(snap.paymentConfirmedAt);
        setPhase('to_pay');
        return;
      }
      if (snap.status === 'completed') {
        setWaitingPaymentAt(snap.waitingPaymentAt);
        setPaymentConfirmedAt(snap.paymentConfirmedAt);
        setFeedback(snap.feedback);
        setPhase('paid');
        return;
      }
      // В работе: реквизиты могли прийти позже (мастер заполнил после «Заказ взял»)
      if (phase === 'accepted' && snap.masterRequisites) setRequisites(snap.masterRequisites);
      if (phase === 'waiting' || phase === 'agreed') {
        if (snap.status === 'accepted') { setRequisites(snap.masterRequisites); setPhase('accepted'); return; }
        if (snap.status === 'rejected') { setReason('admin'); setPhase('prompt'); return; }
        if (snap.declinedBy) {
          setReason('declined');
          setDeclineDetail(snap.declineReason);
          // Клиент уже согласился (кнопка в Telegram или на сайте) — сразу «Ищем мастера»
          setPhase(snap.rematchAgreed ? 'no' : 'prompt');
          return;
        }
        // Клиент подтвердил цену — ждём, пока мастер нажмёт «Заказ взял»
        if (snap.priceAgreed) { setPriceAgreed(true); setPhase('agreed'); return; }
        // Пока мастер назвал цену — таймаут 3 мин не срабатывает (ждём ответ клиента)
        if (phase === 'waiting' && !snap.masterPrice && Date.now() >= deadline) { setReason('timeout'); setPhase('prompt'); }
      }
      // Заявка в общей ленте: как только её взял новый мастер — сообщаем клиенту
      if (phase === 'no') {
        if (snap.status === 'rejected') { setReason('admin'); setPhase('prompt'); return; }
        if (snap.status === 'accepted' && snap.masterId) {
          if (snap.masterName) setCurrentName(snap.masterName);
          setCurrentId(snap.masterId);
          setRequisites(snap.masterRequisites);
          setPhase('accepted');
        }
      }
    };
    tick();
    const t = setInterval(tick, 5000);
    return () => { alive = false; clearInterval(t); };
  }, [phase, deadline, orderId, contactTick]);

  /** Контакты закрыты: после регистрации снимок отдаст телефон/фото мастера */
  const unlockContacts = () => {
    cab.requireRegistered(
      () => setContactTick((v) => v + 1),
      'Чтобы увидеть контакты мастера (телефон и фото), нужен профиль клиента.'
    );
  };

  const lockedContactsCta = contactsLocked && !masterContact ? (
    <button
      type="button"
      onClick={unlockContacts}
      className="mx-auto max-w-[300px] mb-4 flex items-center justify-center gap-1.5 rounded-2xl bg-zinc-900 text-white px-4 py-2.5 text-[12px] font-bold hover:bg-zinc-800 transition-colors"
    >
      <Phone size={13} /> Контакты мастера — после регистрации
    </button>
  ) : null;

  /** Клиент согласился на цену мастера — мастер может взять заказ */
  const confirmPrice = async () => {
    if (agreeingPrice || priceAgreed) return;
    setAgreeingPrice(true);
    setPriceErr('');
    const ok = await agreeRequestPrice(orderId);
    setAgreeingPrice(false);
    if (ok) {
      setPriceAgreed(true);
      setPhase('agreed');
    } else {
      setPriceErr('Не удалось подтвердить цену. Попробуйте ещё раз.');
    }
  };

  // Оценка открывается через 30 минут после подтверждения оплаты — обновляем счётчик без перезагрузки
  useEffect(() => {
    if (phase !== 'paid' || feedback) return;
    const t = setInterval(() => setClock((v) => v + 1), 30000);
    return () => clearInterval(t);
  }, [phase, feedback]);

  const feedbackGate = feedbackAccess({
    waiting_payment_at: waitingPaymentAt || undefined,
    payment_confirmed_at: paymentConfirmedAt || undefined,
    feedback: feedback || undefined,
  });

  const rateMaster = async () => {
    if (ratingBusy || feedback) return;
    if (!feedbackGate.ready) { setRatingErr(feedbackGate.reason); return; }
    if (!rating || !pdConsent) return;
    if (!contractOk) { setRatingErr('Примите условия договора'); return; }
    setRatingBusy(true);
    setRatingErr('');
    const ok = await submitFeedback(orderId, { resolved: true, comment: '', rating });
    setRatingBusy(false);
    if (ok) {
      setFeedback({ resolved: true, comment: '', rating, created_at: new Date().toISOString() });
    } else {
      setRatingErr('Не удалось отправить оценку. Попробуйте ещё раз.');
    }
  };

  const loadAlternatives = async () => {    if (alts) return;
    try {
      const res = await fetch('/api/masters/ads');
      const ads: MasterAd[] = await res.json();
      const pool = (Array.isArray(ads) ? ads : []).filter(
        (a) => a.master?.id && a.master.id !== currentId && !tried.includes(a.master.id)
      );
      const sameDomain = pool.filter((a) => a.domain);
      const rest = pool.filter((a) => !a.domain);
      const sorted = [...sameDomain, ...rest].sort(
        (a, b) => (b.master.rating ?? -1) - (a.master.rating ?? -1)
      );
      setAlts(sorted.slice(0, 6));
    } catch {
      setAlts([]);
    }
  };

  const showAlternatives = () => {
    setPhase('picking');
    void loadAlternatives();
  };

  /** «Оставить в общей ленте» — согласие клиента: другие мастера увидят заявку */
  const agreeAndSearch = async () => {
    await agreeRequestRematch(orderId);
    setPhase('no');
  };

  const pick = async (ad: MasterAd) => {
    if (forwarding) return;
    setForwarding(true);
    const ok = await forwardRequestToMaster(orderId, {
      id: ad.master.id,
      name: ad.master.name,
      phone: ad.master.phone,
    });
    setForwarding(false);
    if (!ok) return;
    setTried((p) => [...p, ad.master.id]);
    setCurrentId(ad.master.id);
    setCurrentName(ad.master.name);
    setAlts(null);
    setMasterPrice(null);
    setPriceAgreed(false);
    setDeadline(new Date().getTime() + DIRECT_TIMEOUT_MS);
    setPhase('waiting');
  };

  /* ── Работа завершена — клиенту счёт ── */
  if (phase === 'to_pay') {
    const hasReq = !!(requisites?.card || requisites?.account || requisites?.sbp);
    return (
      <div className="py-4">
        <div className="mx-auto w-16 h-16 rounded-full bg-orange-50 flex items-center justify-center mb-4">
          <Wallet size={32} className="text-orange-500" />
        </div>
        <h3 className="text-lg font-bold text-zinc-900 mb-2">Работа завершена — к оплате</h3>
        <p className="text-sm text-zinc-500 mb-1">{currentName ? `Мастер ${currentName} · ` : ''}{serviceName}</p>
        {/* Контакты мастера открыты до закрытия заказа оплатой (зарегистрированным) */}
        <MasterContactBlock name={currentName} contact={masterContact} />
        {lockedContactsCta}
        <div className="mx-auto max-w-[300px] mb-4 p-3.5 bg-zinc-50 rounded-2xl">
          <div className="flex items-center justify-center gap-2 mb-2">
            <span className="text-[11px] font-bold text-zinc-500 uppercase tracking-wide">Сумма к оплате</span>
          </div>
          <p className="text-center text-2xl font-black text-zinc-900">{payPrice !== null ? `${payPrice.toLocaleString('ru-RU')} ₽` : '—'}</p>
          {hasReq && (
            <div className="mt-3 pt-3 border-t border-zinc-200 space-y-1.5 text-left">
              {requisites?.card && (
                <div className="flex items-center gap-2 text-[12px]">
                  <CreditCard size={12} className="text-zinc-400 shrink-0" />
                  <span className="text-zinc-700 font-semibold">{requisites.card}</span>
                </div>
              )}
              {requisites?.account && (
                <div className="flex items-center gap-2 text-[12px]">
                  <Building2 size={12} className="text-zinc-400 shrink-0" />
                  <span className="text-zinc-700 font-semibold">{requisites.account}</span>
                </div>
              )}
              {requisites?.sbp && (
                <div className="flex items-center gap-2 text-[12px]">
                  <Smartphone size={12} className="text-zinc-400 shrink-0" />
                  <span className="text-zinc-700 font-semibold">СБП: {requisites.sbp}</span>
                </div>
              )}
            </div>
          )}
          {!hasReq && <p className="text-[11px] text-zinc-500 text-center mt-2">Реквизиты уточните у мастера</p>}
        </div>
        <p className="text-xs text-zinc-400 mb-4">Счёт также виден в разделе «История».<br />Мастер подтвердит получение оплаты.</p>
        <div className="mb-3">
          <OrderChat orderId={orderId} />
        </div>
        <button type="button" onClick={onClose} className="w-full py-3 rounded-2xl bg-[#00BCD4] text-white text-sm font-bold hover:bg-[#0097A7] transition-colors">
          Понятно
        </button>
      </div>
    );
  }

  /* ── Оплата получена ── */
  if (phase === 'paid') {
    return (
      <div className="py-4">
        <div className="mx-auto w-16 h-16 rounded-full bg-emerald-50 flex items-center justify-center mb-4">
          <CheckCircle2 size={32} className="text-emerald-500" />
        </div>
        <h3 className="text-lg font-bold text-zinc-900 mb-2">Оплата получена</h3>
        <p className="text-sm text-zinc-500 mb-1">{currentName ? `Мастер ${currentName} · ` : ''}{serviceName}</p>
        <p className="text-xs text-zinc-400 mb-4">Заказ закрыт — переписка с мастером завершена.</p>

        {feedback ? (
          <div className="mx-auto max-w-[320px] mb-4 p-4 bg-emerald-50 rounded-2xl">
            <p className="text-[12px] font-bold text-emerald-700 mb-1.5 text-center">Спасибо за оценку!</p>
            <div className="flex justify-center gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <Star key={n} size={18} className={n <= (feedback.rating || 0) ? 'text-amber-400 fill-amber-400' : 'text-zinc-200'} />
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-[320px] mb-4 p-4 bg-zinc-50 rounded-2xl text-left">
            <p className="text-[12px] font-bold text-zinc-800 mb-2 text-center">Оцените работу мастера</p>
            <div className="flex justify-center gap-1.5 mb-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={!feedbackGate.ready}
                  onClick={() => setRating(rating === n ? 0 : n)}
                  aria-label={`Оценка ${n}`}
                  className="p-1 active:scale-90 transition-transform disabled:opacity-40"
                >
                  <Star size={26} className={n <= rating ? 'text-amber-400 fill-amber-400' : 'text-zinc-200'} />
                </button>
              ))}
            </div>
            {!feedbackGate.ready && <p className="text-[10px] text-zinc-500 text-center mb-2">{feedbackGate.reason}</p>}
            {feedbackGate.ready && (
              <div className="mb-2 space-y-2">
                {clientPhone ? (
                  <ConsentBlock
                    type="client"
                    subjectKey={clientPhone}
                    accepted={pdConsent && contractOk}
                    onChange={(v) => {
                      setPdConsent(v);
                      setContractOk(v);
                    }}
                  />
                ) : (
                  <ConsentBlock mode="pd" accepted={pdConsent} onChange={setPdConsent} />
                )}
              </div>
            )}
            {ratingErr && <p className="text-[10px] text-rose-500 text-center mb-2">{ratingErr}</p>}
            <button
              type="button"
              onClick={() => void rateMaster()}
              disabled={!feedbackGate.ready || !rating || !pdConsent || !contractOk || ratingBusy}
              className="w-full py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold disabled:opacity-30 flex items-center justify-center gap-1.5"
            >
              {ratingBusy && <Loader2 size={13} className="animate-spin" />} Отправить оценку
            </button>
          </div>
        )}

        <button type="button" onClick={onClose} className="w-full py-3 rounded-2xl bg-[#00BCD4] text-white text-sm font-bold hover:bg-[#0097A7] transition-colors">
          Отлично
        </button>
      </div>
    );
  }

  if (phase === 'accepted') {
    const hasReq = !!(requisites?.card || requisites?.account || requisites?.sbp);
    return (
      <div className="py-4">
        <div className="mx-auto w-16 h-16 rounded-full bg-emerald-50 flex items-center justify-center mb-4">
          <CheckCircle2 size={32} className="text-emerald-500" />
        </div>
        <h3 className="text-lg font-bold text-zinc-900 mb-2">Мастер принял заявку</h3>
        <p className="text-sm text-zinc-500 mb-1">{currentName ? `Мастер ${currentName} · ` : ''}{serviceName}</p>
        {masterPrice !== null && (
          <p className="text-sm font-bold text-zinc-900 mb-1">Согласованная цена: {masterPrice.toLocaleString('ru-RU')} ₽</p>
        )}
        {/* После «Заказ взял» клиенту открываются имя/фото/телефон мастера (зарегистрированным) */}
        <MasterContactBlock name={currentName} contact={masterContact} />
        {lockedContactsCta}
        {/* Реквизиты открываются после «Заказ взял» — для оплаты мастеру */}
        {hasReq && (
          <div className="mx-auto max-w-[300px] mb-3 p-3 bg-zinc-50 rounded-2xl space-y-1.5 text-left">
            <p className="text-[11px] font-bold text-zinc-500 uppercase tracking-wide text-center mb-1">Реквизиты мастера</p>
            {requisites?.card && (
              <div className="flex items-center gap-2 text-[12px]">
                <CreditCard size={12} className="text-zinc-400 shrink-0" />
                <span className="text-zinc-700 font-semibold">{requisites.card}</span>
              </div>
            )}
            {requisites?.account && (
              <div className="flex items-center gap-2 text-[12px]">
                <Building2 size={12} className="text-zinc-400 shrink-0" />
                <span className="text-zinc-700 font-semibold">{requisites.account}</span>
              </div>
            )}
            {requisites?.sbp && (
              <div className="flex items-center gap-2 text-[12px]">
                <Smartphone size={12} className="text-zinc-400 shrink-0" />
                <span className="text-zinc-700 font-semibold">СБП: {requisites.sbp}</span>
              </div>
            )}
          </div>
        )}
        <p className="text-xs text-zinc-400 mb-4">Свяжется с вами для подтверждения деталей визита</p>
        <div className="mb-3">
          <OrderChat orderId={orderId} />
        </div>
        <button type="button" onClick={onClose} className="w-full py-3 rounded-2xl bg-[#00BCD4] text-white text-sm font-bold hover:bg-[#0097A7] transition-colors">
          Отлично
        </button>
      </div>
    );
  }

  /* ── Цена согласована — ждём, пока мастер возьмёт заказ ── */
  if (phase === 'agreed') {
    return (
      <div className="py-4 text-center">
        <div className="mx-auto w-16 h-16 rounded-full bg-emerald-50 flex items-center justify-center mb-4">
          <CheckCircle2 size={32} className="text-emerald-500" />
        </div>
        <h3 className="text-lg font-bold text-zinc-900 mb-2">Цена согласована</h3>
        <p className="text-sm text-zinc-500 mb-1">{currentName ? `Мастер ${currentName} · ` : ''}{serviceName}</p>
        {masterPrice !== null && (
          <p className="text-2xl font-black text-zinc-900 mb-2">{masterPrice.toLocaleString('ru-RU')} ₽</p>
        )}
        <p className="text-xs text-zinc-400 mb-4">Мастер подтверждает взятие заказа — статус обновится автоматически.</p>
        <div className="mb-3 text-left">
          <OrderChat orderId={orderId} />
        </div>
        <button type="button" onClick={onClose} className="w-full py-3 rounded-2xl bg-zinc-100 text-zinc-600 text-sm font-bold hover:bg-zinc-200 transition-colors">
          Закрыть
        </button>
      </div>
    );
  }

  if (phase === 'prompt') {
    return (
      <div className="py-4 text-center">
        <div className="mx-auto w-16 h-16 rounded-full bg-amber-50 flex items-center justify-center mb-4">
          <Clock size={30} className="text-amber-500" />
        </div>
        <h3 className="text-lg font-bold text-zinc-900 mb-2">Мастер занят</h3>
        <p className="text-sm text-zinc-500 mb-1">{currentName ? `Мастер ${currentName} · ` : ''}{serviceName}</p>
        <p className="text-sm text-zinc-600 mb-6">
          {reason === 'declined' && declineDetail ? declineDetail : REASON_TEXT[reason]}
        </p>
        <p className="text-sm font-semibold text-zinc-900 mb-4">Можем перенаправить заявку другим свободным мастерам — показать их рейтинг?</p>
        <button type="button" onClick={showAlternatives} className="w-full py-3 rounded-2xl bg-[#00BCD4] text-white text-sm font-bold hover:bg-[#0097A7] transition-colors mb-2">
          Да, перенаправить
        </button>
        <button type="button" onClick={() => void agreeAndSearch()} className="w-full py-3 rounded-2xl bg-zinc-100 text-zinc-600 text-sm font-bold hover:bg-zinc-200 transition-colors">
          Нет, оставить в общей ленте
        </button>
      </div>
    );
  }

  if (phase === 'picking') {
    return (
      <div className="py-2 text-left">
        <div className="flex items-center gap-2 mb-3">
          <Users size={16} className="text-[#00BCD4]" />
          <h3 className="text-base font-bold text-zinc-900">Свободные мастера</h3>
        </div>
        {alts === null && (
          <div className="flex items-center justify-center gap-2 py-8 text-zinc-400 text-sm">
            <Loader2 size={18} className="animate-spin" /> Ищем мастеров…
          </div>
        )}
        {alts !== null && alts.length === 0 && (
          <div className="py-6 text-center">
            <p className="text-sm text-zinc-500 mb-4">Свободных мастеров сейчас нет — заявка останется в общей ленте, её возьмёт первый свободный.</p>
            <button type="button" onClick={() => void agreeAndSearch()} className="w-full py-3 rounded-2xl bg-zinc-100 text-zinc-700 text-sm font-bold">
              Оставить в общей ленте
            </button>
          </div>
        )}
        {alts !== null && alts.length > 0 && (
          <div className="space-y-2 max-h-[46vh] overflow-y-auto pr-1">
            {alts.map((ad) => (
              <div key={`${ad.id}-${ad.master.id}`} className="flex items-center gap-3 bg-zinc-50 rounded-2xl p-3">
                <div className="w-11 h-11 rounded-full bg-[#E0F7FA] overflow-hidden shrink-0 flex items-center justify-center">
                  {ad.master.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={ad.master.photo} alt={ad.master.name} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-lg font-black text-[#00BCD4]">{(ad.master.name || 'М')[0]}</span>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-bold text-zinc-900 truncate">{ad.master.name}</p>
                    {typeof ad.master.rating === 'number' ? (
                      <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-amber-500 shrink-0">
                        <Star size={11} fill="currentColor" /> {ad.master.rating.toFixed(1)}
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold text-zinc-400 shrink-0">Нет оценок</span>
                    )}
                  </div>
                  <p className="text-[11px] text-zinc-500 truncate">
                    {ad.directionLabel || ad.master.specialization || ad.title}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={forwarding}
                  onClick={() => pick(ad)}
                  className="shrink-0 px-4 py-2 rounded-xl bg-[#00BCD4] text-white text-[11px] font-bold hover:bg-[#0097A7] transition-colors disabled:opacity-50"
                >
                  {forwarding ? '…' : 'Выбрать'}
                </button>
              </div>
            ))}
          </div>
        )}
        <button type="button" onClick={() => void agreeAndSearch()} className="w-full mt-4 py-2.5 rounded-2xl bg-zinc-100 text-zinc-500 text-[11px] font-bold">
          Нет, оставить в общей ленте
        </button>
      </div>
    );
  }

  if (phase === 'no') {
    return (
      <div className="py-4 text-center">
        <div className="mx-auto w-16 h-16 rounded-full bg-zinc-100 flex items-center justify-center mb-4">
          <Users size={30} className="text-zinc-500" />
        </div>
        <h3 className="text-lg font-bold text-zinc-900 mb-2">Ищем подходящего мастера для Вас</h3>
        <p className="text-sm text-zinc-500 mb-2">Заявка вернулась в общий пул — её возьмёт первый свободный мастер.</p>
        <p className="text-xs text-zinc-400 mb-6">Как только мастер примет заявку, здесь появится его имя и контакт.</p>
        <button type="button" onClick={onClose} className="w-full py-3 rounded-2xl bg-[#00BCD4] text-white text-sm font-bold hover:bg-[#0097A7] transition-colors">
          Закрыть
        </button>
      </div>
    );
  }

  /* ── Ждём ответа мастера; если назвал цену — показываем её на подтверждение ── */
  return (
    <div className="py-4 text-center">
      {masterPrice !== null && !priceAgreed ? (
        <>
          <div className="mx-auto w-16 h-16 rounded-full bg-amber-50 flex items-center justify-center mb-4">
            <CreditCard size={30} className="text-amber-500" />
          </div>
          <h3 className="text-lg font-bold text-zinc-900 mb-2">Мастер назвал цену</h3>
          <p className="text-sm text-zinc-500 mb-1">{currentName ? `Мастер ${currentName} · ` : ''}{serviceName}</p>
          <p className="text-2xl font-black text-zinc-900 mb-3">{masterPrice.toLocaleString('ru-RU')} ₽</p>
          <p className="text-xs text-zinc-400 mb-3">Согласитесь на цену — мастер возьмёт заказ и свяжется с вами.</p>
          {priceErr && <p className="text-[11px] text-rose-500 mb-2">{priceErr}</p>}
          <button
            type="button"
            onClick={() => void confirmPrice()}
            disabled={agreeingPrice}
            className="w-full py-3 rounded-2xl bg-[#00BCD4] text-white text-sm font-bold hover:bg-[#0097A7] transition-colors disabled:opacity-50 flex items-center justify-center gap-2 mb-2"
          >
            {agreeingPrice && <Loader2 size={14} className="animate-spin" />} Согласен на цену
          </button>
          <div className="mb-3 text-left">
            <OrderChat orderId={orderId} />
          </div>
        </>
      ) : (
        <>
          <div className="mx-auto w-16 h-16 rounded-full bg-[#E0F7FA] flex items-center justify-center mb-4">
            <Loader2 size={30} className="text-[#00BCD4] animate-spin" />
          </div>
          <h3 className="text-lg font-bold text-zinc-900 mb-2">Ждём ответа мастера</h3>
          <p className="text-sm text-zinc-500 mb-1">{currentName ? `Мастер ${currentName} · ` : ''}{serviceName}</p>
          <p className="text-xs text-zinc-400 mb-4">Мастер обязан ответить в течение 3 минут.<br />Если занят — предложим других мастеров.</p>
          <div className="mb-3 text-left">
            <OrderChat orderId={orderId} />
          </div>
        </>
      )}
      <button type="button" onClick={onClose} className="w-full py-3 rounded-2xl bg-zinc-100 text-zinc-600 text-sm font-bold hover:bg-zinc-200 transition-colors">
        Закрыть
      </button>
    </div>
  );
}
