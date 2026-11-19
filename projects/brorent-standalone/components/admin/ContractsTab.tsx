'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Loader2, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import { AGREEMENTS, AGREEMENT_VERSION, agreementPath, type AgreementId } from '@/lib/agreements';

type Sig = {
  id: string;
  type: 'client' | 'master' | 'staff';
  contract: AgreementId;
  version: string;
  subject_key: string;
  subject_label: string;
  at: string;
  ip: string;
  source: string;
};

type StaffRow = {
  login: string;
  display_name: string;
  signed: Sig | null;
};

const TYPE_LABEL: Record<string, string> = { client: 'Клиент', master: 'Мастер', staff: 'Сотрудник' };
const SOURCE_LABEL: Record<string, string> = {
  checkbox: 'чекбокс в форме',
  order: 'заявка',
  'admin-gate': 'гейт кабинета',
  form: 'форма',
  'use-acceptance': 'использование сервиса',
};

const fmt = (iso: string) => {
  try {
    return new Date(iso).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
};

/**
 * Вкладка «Договоры» (кабинет руководителя): три документа Оператора,
 * реестр подписей (доказательная база) и статус сотрудников.
 */
export default function ContractsTab() {
  const [version, setVersion] = useState(AGREEMENT_VERSION);
  const [sigs, setSigs] = useState<Sig[] | null>(null);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setBusy(true);
    try {
      const r = await fetch('/api/admin/contracts', { cache: 'no-store' });
      const d = r.ok ? await r.json() : null;
      setVersion(d?.version || AGREEMENT_VERSION);
      setSigs(Array.isArray(d?.signatures) ? d.signatures : []);
      setStaff(Array.isArray(d?.staff) ? d.staff : []);
    } catch {
      setSigs([]);
    }
    setBusy(false);
  };

  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const counts = { client: 0, master: 0, staff: 0 };
  for (const s of sigs || []) counts[s.type] = (counts[s.type] || 0) + 1;
  const signedStaff = staff.filter((s) => s.signed).length;
  const recent = [...(sigs || [])].slice(-50).reverse();

  return (
    <div className="space-y-4">
      {/* Документы */}
      <div className="bg-white rounded-[24px] p-5 shadow-sm">
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-2">
            <ShieldCheck size={18} className="text-zinc-700" />
            <h2 className="text-[15px] font-black text-zinc-900">Договоры Оператора</h2>
          </div>
          <span className="text-[11px] font-bold text-zinc-400">v{version}</span>
        </div>
        <p className="text-[12px] text-zinc-500 mb-3">
          Тексты действуют как публичная оферта. Реквизиты ИП подставить перед запуском.
        </p>
        <div className="space-y-2">
          {(Object.keys(AGREEMENTS) as AgreementId[]).map((id) => {
            const a = AGREEMENTS[id];
            return (
              <div key={id} className="flex items-center gap-3 p-3 rounded-xl bg-zinc-50 border border-zinc-100">
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-bold text-zinc-900 truncate">{a.title}</p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    {TYPE_LABEL[id] || id} · подписей: {counts[id as keyof typeof counts] || 0}
                  </p>
                </div>
                <Link
                  href={agreementPath(id)}
                  target="_blank"
                  className="shrink-0 inline-flex items-center gap-1 text-[12px] font-bold text-zinc-700 hover:text-zinc-900"
                >
                  Текст <ExternalLink size={13} />
                </Link>
              </div>
            );
          })}
        </div>
      </div>

      {/* Сотрудники */}
      <div className="bg-white rounded-[24px] p-5 shadow-sm">
        <div className="flex items-center gap-2 mb-1">
          <Users size={18} className="text-zinc-700" />
          <h2 className="text-[15px] font-black text-zinc-900">Сотрудники</h2>
        </div>
        <p className="text-[12px] text-zinc-500 mb-3">
          Подписали: {signedStaff} из {staff.length}. Без подписи кабинет закрыт гейтом.
        </p>
        {staff.length === 0 ? (
          <p className="text-[12px] text-zinc-400">Кабинетов пока нет.</p>
        ) : (
          <div className="space-y-1.5">
            {staff.map((s) => (
              <div key={s.login} className="flex items-center gap-3 px-3 py-2 rounded-lg bg-zinc-50">
                <div className="flex-1 min-w-0">
                  <p className="text-[12px] font-bold text-zinc-800 truncate">{s.display_name || s.login}</p>
                  <p className="text-[10px] text-zinc-400">@{s.login}</p>
                </div>
                {s.signed ? (
                  <span className="text-[10px] font-bold text-emerald-600 shrink-0">
                    подписан {fmt(s.signed.at)}
                  </span>
                ) : (
                  <span className="text-[10px] font-bold text-orange-500 shrink-0">не подписан</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Реестр подписей */}
      <div className="bg-white rounded-[24px] p-5 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[15px] font-black text-zinc-900">Реестр подписей</h2>
          <button
            type="button"
            onClick={load}
            disabled={busy}
            className="inline-flex items-center gap-1.5 text-[12px] font-bold text-zinc-600 hover:text-zinc-900 disabled:opacity-50"
          >
            <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /> Обновить
          </button>
        </div>
        {sigs === null ? (
          <div className="flex justify-center py-8"><Loader2 size={20} className="animate-spin text-zinc-400" /></div>
        ) : recent.length === 0 ? (
          <p className="text-[12px] text-zinc-400 py-4">Подписей пока нет.</p>
        ) : (
          <div className="space-y-1.5">
            {recent.map((s) => (
              <div key={s.id} className="flex items-center gap-3 px-3 py-2 rounded-lg bg-zinc-50">
                <span className="shrink-0 w-16 text-[10px] font-black text-zinc-500 uppercase">
                  {TYPE_LABEL[s.type] || s.type}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-[12px] font-semibold text-zinc-800 truncate">
                    {s.subject_label || s.subject_key}
                  </p>
                  <p className="text-[10px] text-zinc-400 truncate">
                    {s.subject_key} · {SOURCE_LABEL[s.source] || s.source}
                    {s.ip ? ` · IP ${s.ip}` : ''}
                  </p>
                </div>
                <span className="shrink-0 text-[10px] text-zinc-500">{fmt(s.at)}</span>
                <span className="shrink-0 text-[10px] font-bold text-zinc-400">v{s.version}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
