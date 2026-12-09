'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import ClientRegistrationSheet from '@/components/ClientRegistrationSheet';
import { ClientCabinetContext, type ClientCabinetCtx } from '@/lib/client-cabinet-context';
import type { ClientSession } from '@/lib/client-auth';
import { isProfileComplete, type ClientOrder, type ClientProfile } from '@/lib/client-profiles';

type Question = { reason: string | null; onProceed: () => void };

/**
 * Глобальный провайдер кабинета клиента: сессия + профиль + заявки,
 * вопрос «Пройти регистрацию за 1 минуту?» (город, поддержка, контакты мастера)
 * и общая форма регистрации — монтируется в app/layout.
 */
export default function ClientCabinetProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<ClientSession | null>(null);
  const [profile, setProfile] = useState<ClientProfile | null>(null);
  const [orders, setOrders] = useState<ClientOrder[] | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [registering, setRegistering] = useState(false);
  const pendingRef = useRef<(() => void) | null>(null);

  const sessionRef = useRef<ClientSession | null>(null);
  const profileRef = useRef<ClientProfile | null>(null);
  // «Последние» значения для колбэков кабинета — обновляем после рендера (эффект)
  useEffect(() => {
    sessionRef.current = session;
    profileRef.current = profile;
  });

  const registered = !!(session && profile && isProfileComplete(profile));

  const fetchOrders = useCallback(async (phone: string) => {
    try {
      const r = await fetch('/api/client/orders', { cache: 'no-store' });
      if (!r.ok) { setOrders(null); return; }
      const d = await r.json();
      setOrders(Array.isArray(d.orders) ? d.orders : null);
    } catch { /* офлайн — список подтянётся при следующем обновлении */ }
  }, []);

  const refreshOrders = useCallback(async () => {
    const phone = sessionRef.current?.phone;
    if (!phone || !profileRef.current) { setOrders(null); return; }
    await fetchOrders(phone);
  }, [fetchOrders]);

  // Первичная загрузка: сессия + профиль одним запросом
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await fetch('/api/client/profile', { cache: 'no-store' });
        const d = await r.json();
        if (!alive) return;
        setSession(d.session || null);
        setProfile(d.profile || null);
        if (d.session?.phone && d.profile) void fetchOrders(d.session.phone);
      } catch { /* офлайн — остаёмся гостем */ }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [fetchOrders]);

  const onAuthed = useCallback((s: ClientSession) => {
    setSession(s);
    void (async () => {
      try {
        const r = await fetch('/api/client/profile', { cache: 'no-store' });
        const d = await r.json();
        setProfile(d.profile || null);
        if (d.profile) void fetchOrders(s.phone);
      } catch { /* без профиля — откроется форма */ }
    })();
  }, [fetchOrders]);

  const setProfileAndLoad = useCallback((p: ClientProfile) => {
    setProfile(p);
    void fetchOrders(p.phone);
  }, [fetchOrders]);

  const requireRegistered = useCallback((after?: () => void, reason?: string) => {
    if (registered) {
      after?.();
      return true;
    }
    setQuestion({
      reason: reason || null,
      onProceed: () => {
        setQuestion(null);
        pendingRef.current = after || null;
        setRegistering(true);
      },
    });
    return false;
  }, [registered]);

  const openRegistration = useCallback(() => {
    pendingRef.current = null;
    setRegistering(true);
  }, []);

  const finishRegistration = useCallback(() => {
    setRegistering(false);
    const action = pendingRef.current;
    pendingRef.current = null;
    action?.();
  }, []);

  const cancelRegistration = useCallback(() => {
    setRegistering(false);
    pendingRef.current = null;
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch('/api/client-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' }),
      });
    } catch { /* cookie уйдёт и без ответа */ }
    setSession(null);
    setProfile(null);
    setOrders(null);
  }, []);

  const ctx: ClientCabinetCtx = {
    loading,
    session,
    profile,
    registered,
    orders,
    requireRegistered,
    openRegistration,
    setProfile: setProfileAndLoad,
    onAuthed,
    refreshOrders,
    logout,
  };

  return (
    <ClientCabinetContext.Provider value={ctx}>
      {children}

      {/* Вопрос «Пройти регистрацию за 1 минуту?» — город, поддержка, контакты мастера */}
      {question && (
        <div className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm anim-fade" onClick={() => setQuestion(null)} />
          <div className="relative w-full sm:max-w-[400px] mx-4 mb-4 sm:mb-0 bg-white rounded-[24px] p-6 text-center shadow-2xl anim-pop">
            <div className="mx-auto w-14 h-14 rounded-full bg-[#E0F7FA] flex items-center justify-center mb-3">
              <ShieldCheck size={26} className="text-[#00BCD4]" />
            </div>
            <h3 className="text-[17px] font-black text-zinc-900 mb-1.5">Пройти регистрацию за 1 минуту?</h3>
            <p className="text-[13px] text-zinc-500 leading-relaxed mb-5">
              {question.reason || 'Нужен профиль клиента: вход по коду из бота, без пароля — и все возможности открываются.'}
            </p>
            <button
              type="button"
              onClick={question.onProceed}
              className="w-full py-3.5 rounded-2xl bg-zinc-900 text-white text-sm font-bold hover:bg-zinc-800 active:scale-[0.98] transition-all mb-2"
            >
              Продолжить
            </button>
            <button
              type="button"
              onClick={() => setQuestion(null)}
              className="w-full py-3 rounded-2xl bg-zinc-100 text-zinc-600 text-sm font-bold hover:bg-zinc-200 active:scale-[0.98] transition-all"
            >
              Позже
            </button>
          </div>
        </div>
      )}

      {/* Форма регистрации (вопрос → «Продолжить» или прямой вызов из форм) */}
      {registering && (
        <ClientRegistrationSheet onDone={finishRegistration} onClose={cancelRegistration} />
      )}
    </ClientCabinetContext.Provider>
  );
}
