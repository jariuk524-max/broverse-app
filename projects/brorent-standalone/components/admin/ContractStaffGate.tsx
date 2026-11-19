'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2, ShieldCheck, LogOut } from 'lucide-react';
import { AGREEMENTS, AGREEMENT_VERSION } from '@/lib/agreements';

type Props = {
  login: string;
  displayName?: string;
  onLogout: () => void;
  children: React.ReactNode;
};

/**
 * Гейт сотрудника: до подписи «Соглашения о неразглашении и обработке ПДн»
 * кабинет не открывается (п. 8 соглашения, п. 6.2).
 */
export default function ContractStaffGate({ login, displayName, onLogout, children }: Props) {
  const [state, setState] = useState<'loading' | 'need' | 'ok'>('loading');
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const agr = AGREEMENTS.staff;

  useEffect(() => {
    let alive = true;
    fetch(`/api/contracts?type=staff&key=${encodeURIComponent(login)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive) setState(d?.signed ? 'ok' : 'need'); })
      .catch(() => { if (alive) setState('need'); });
    return () => { alive = false; };
  }, [login]);

  if (state === 'loading') {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-[#F2F2F7]">
        <Loader2 size={24} className="animate-spin text-zinc-400" />
      </div>
    );
  }

  if (state === 'need') {
    const accept = async () => {
      if (busy || !checked) return;
      setBusy(true);
      setErr('');
      try {
        const r = await fetch('/api/admin/contracts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ login }),
        });
        const d = await r.json().catch(() => null);
        if (r.ok && d?.ok) setState('ok');
        else setErr(d?.error || 'Не удалось сохранить подпись — попробуйте ещё раз');
      } catch {
        setErr('Сеть недоступна — попробуйте позже');
      }
      setBusy(false);
    };

    return (
      <div className="min-h-[100dvh] flex items-center justify-center px-4 bg-[#F2F2F7]">
        <div className="w-full max-w-[420px] bg-white rounded-[28px] p-6 shadow-[0_4px_20px_rgba(0,0,0,0.04)]">
          <div className="w-12 h-12 rounded-2xl bg-zinc-900 flex items-center justify-center mb-4">
            <ShieldCheck size={22} className="text-white" />
          </div>
          <h1 className="text-[19px] font-black text-zinc-900 leading-tight">
            {agr.title}
          </h1>
          <p className="text-[12px] text-zinc-500 mt-1.5 leading-relaxed">
            {displayName || login} · v{AGREEMENT_VERSION}. Доступ к кабинету открывается
            после подписи: коммерческая тайна, обработка ПДн клиентов и правовые
            последствия нарушений.
          </p>

          <ul className="mt-4 space-y-2">
            {[
              'Неразглашение контактам клиентов и внутренних данных (NDA)',
              'Обязанности по 152-ФЗ и журнал действий в аудите',
              'Запрет мошенничества любого рода',
              'Отзыв доступа без объяснения причин — право Оператора',
            ].map((t) => (
              <li key={t} className="flex items-start gap-2 text-[12px] text-zinc-700 leading-snug">
                <span className="mt-0.5 w-4 h-4 shrink-0 rounded-full bg-zinc-100 flex items-center justify-center text-[9px] font-black text-zinc-600">✓</span>
                {t}
              </li>
            ))}
          </ul>

          <Link
            href="/agreements/staff"
            target="_blank"
            className="inline-block mt-3 text-[12px] font-bold text-zinc-700 underline"
          >
            Открыть полный текст соглашения (v{AGREEMENT_VERSION})
          </Link>

          <label className="flex items-start gap-2.5 mt-4 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => setChecked(e.target.checked)}
              className="mt-0.5 w-4 h-4 shrink-0 accent-zinc-900"
            />
            <span className="text-[12px] leading-snug text-zinc-600">
              Прочитал(а) и <b className="text-zinc-800">принимаю соглашение</b> целиком,
              включая право Оператора ограничивать доступ без объяснения причин.
            </span>
          </label>

          {err && <p className="mt-2 text-[12px] font-semibold text-red-500">{err}</p>}

          <button
            type="button"
            onClick={accept}
            disabled={!checked || busy}
            className="w-full mt-4 py-3 rounded-2xl bg-zinc-900 text-white text-sm font-bold active:scale-[0.98] transition-transform disabled:opacity-40 inline-flex items-center justify-center gap-2"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
            Принять и войти
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full mt-2 py-3 rounded-2xl bg-zinc-100 text-zinc-700 text-sm font-bold active:scale-[0.98] transition-transform inline-flex items-center justify-center gap-2"
          >
            <LogOut size={15} /> Выйти
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
