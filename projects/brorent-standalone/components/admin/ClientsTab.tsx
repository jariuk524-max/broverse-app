'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Contact, Loader2, MessageSquare, RefreshCw, ShieldCheck } from 'lucide-react';
import { AGREEMENTS, type AgreementId } from '@/lib/agreements';
import { formatProfileFullName, formatProfilePhone } from '@/lib/client-profiles';
import {
  PROFILE_CHANGE_LABEL,
  type ProfileChangeRequest,
} from '@/lib/client-profile-changes';

type ProfileRow = {
  phone: string;
  name: string;
  last_name: string;
  patronymic?: string;
  contact?: string;
  entity_type: string;
  org?: string;
  created_at: string;
  updated_at: string;
};

type Sig = {
  subject_key: string;
  contract: string;
  version: string;
  at: string;
  source: string;
};

type ChatSummary = {
  phone: string;
  title: string;
  count: number;
  first_at: string | null;
  last_at: string | null;
  last_text: string;
};

type Msg = {
  id: string;
  from: string;
  author: string;
  text: string;
  created_at: string;
};

const SOURCE_LABEL: Record<string, string> = {
  checkbox: 'чекбокс в форме',
  order: 'заявка',
  registration: 'регистрация',
  form: 'форма',
};

const fmt = (iso: string) => {
  try {
    return new Date(iso).toLocaleString('ru-RU', {
      timeZone: 'Europe/Moscow',
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
};

const fmtDate = (iso: string) => {
  try {
    return new Date(iso).toLocaleDateString('ru-RU', {
      timeZone: 'Europe/Moscow',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
};

const changeTitle = (c: ProfileChangeRequest) =>
  c.changes
    .map((ch) => `${PROFILE_CHANGE_LABEL[ch.field]}: «${ch.from || '—'}» → «${ch.to || '—'}»`)
    .join('; ');

/**
 * Вкладка «Профиль клиентов» (кабинет руководителя): профили, дата
 * регистрации, подписанные договоры, переписка с датами/временем для
 * спорных ситуаций и история изменений ФИО через службу поддержки.
 */
export default function ClientsTab() {
  const [profiles, setProfiles] = useState<ProfileRow[] | null>(null);
  const [changes, setChanges] = useState<ProfileChangeRequest[]>([]);
  const [contracts, setContracts] = useState<Sig[]>([]);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<string | null>(null);

  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [msgsPhone, setMsgsPhone] = useState<string | null>(null);
  const [msgsBusy, setMsgsBusy] = useState(false);

  const [decideComment, setDecideComment] = useState<Record<string, string>>({});
  const [deciding, setDeciding] = useState<string | null>(null);

  const load = async () => {
    setBusy(true);
    try {
      const r = await fetch('/api/admin/client-profiles', { cache: 'no-store' });
      const d = r.ok ? await r.json() : null;
      setProfiles(Array.isArray(d?.profiles) ? d.profiles : []);
      setChanges(Array.isArray(d?.changes) ? d.changes : []);
      setContracts(Array.isArray(d?.contracts) ? d.contracts : []);
      setChats(Array.isArray(d?.chats) ? d.chats : []);
    } catch {
      setProfiles([]);
    }
    setBusy(false);
  };

  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const loadMsgs = async (phone: string) => {
    if (msgsPhone === phone && msgs) {
      setMsgs(null);
      setMsgsPhone(null);
      return;
    }
    setMsgsBusy(true);
    setMsgsPhone(phone);
    try {
      const r = await fetch(`/api/admin/client-profiles?phone=${encodeURIComponent(phone)}`, { cache: 'no-store' });
      const d = r.ok ? await r.json() : null;
      setMsgs(Array.isArray(d?.messages) ? d.messages : []);
    } catch {
      setMsgs([]);
    }
    setMsgsBusy(false);
  };

  const decide = async (id: string, action: 'approve' | 'reject') => {
    setDeciding(id);
    try {
      const r = await fetch('/api/admin/client-profiles', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action, comment: decideComment[id] || '' }),
      });
      const d = await r.json().catch(() => null);
      if (r.ok && d?.ok && d.request) {
        setChanges((prev) => prev.map((c) => (c.id === id ? d.request : c)));
        if (action === 'approve') {
          const req = d.request as ProfileChangeRequest;
          setProfiles((prev) =>
            (prev || []).map((p) => {
              if (p.phone !== req.phone) return p;
              const next = { ...p, updated_at: new Date().toISOString() };
              for (const item of req.changes) {
                if (item.field === 'patronymic') next.patronymic = item.to || undefined;
                else if (item.field === 'name') next.name = item.to;
                else if (item.field === 'last_name') next.last_name = item.to;
              }
              return next;
            }),
          );
        }
        setDecideComment((prev) => ({ ...prev, [id]: '' }));
      }
    } catch { /* сеть */ }
    setDeciding(null);
  };

  const q = query.trim().toLowerCase();
  const visible = (profiles || []).filter((p) => {
    if (!q) return true;
    return (
      p.phone.includes(q.replace(/\D/g, '')) ||
      formatProfileFullName(p).toLowerCase().includes(q) ||
      (p.contact || '').toLowerCase().includes(q)
    );
  });

  const pendingCount = changes.filter((c) => c.status === 'pending').length;
  const chatByPhone = new Map(chats.map((c) => [c.phone, c]));
  const sigsByPhone = new Map<string, Sig[]>();
  for (const s of contracts) {
    const arr = sigsByPhone.get(s.subject_key) || [];
    arr.push(s);
    sigsByPhone.set(s.subject_key, arr);
  }
  const changesByPhone = new Map<string, ProfileChangeRequest[]>();
  for (const c of changes) {
    const arr = changesByPhone.get(c.phone) || [];
    arr.push(c);
    changesByPhone.set(c.phone, arr);
  }

  return (
    <div className="space-y-4">
      {/* Профили клиентов */}
      <div className="bg-white rounded-[24px] p-5 shadow-sm">
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-2">
            <Contact size={18} className="text-zinc-700" />
            <h2 className="text-[15px] font-black text-zinc-900">Профиль клиентов</h2>
          </div>
          <button
            type="button"
            onClick={load}
            disabled={busy}
            className="inline-flex items-center gap-1.5 text-[12px] font-bold text-zinc-600 hover:text-zinc-900 disabled:opacity-50"
          >
            <RefreshCw size={13} className={busy ? 'animate-spin' : ''} /> Обновить
          </button>
        </div>
        <p className="text-[12px] text-zinc-500 mb-3">
          {profiles === null
            ? 'Загружаем…'
            : `${profiles.length} клиентов · ${pendingCount} запросов на рассмотрении`}
        </p>

        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск: имя, телефон, контакт"
          className="w-full bg-zinc-50 border border-zinc-200 rounded-xl px-3.5 py-2.5 text-[13px] outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 transition-all mb-3"
        />

        {profiles === null ? (
          <div className="flex justify-center py-8">
            <Loader2 size={20} className="animate-spin text-zinc-400" />
          </div>
        ) : visible.length === 0 ? (
          <p className="text-[12px] text-zinc-400 py-4">Клиентов пока нет.</p>
        ) : (
          <div className="space-y-1.5">
            {visible.map((p) => {
              const chat = chatByPhone.get(p.phone);
              const sigs = sigsByPhone.get(p.phone) || [];
              const reqs = changesByPhone.get(p.phone) || [];
              const pend = reqs.filter((c) => c.status === 'pending').length;
              const isOpen = active === p.phone;
              return (
                <div key={p.phone} className="rounded-xl bg-zinc-50 border border-zinc-100 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => { setActive(isOpen ? null : p.phone); if (isOpen && msgsPhone === p.phone) { setMsgs(null); setMsgsPhone(null); } }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 text-left"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-bold text-zinc-900 truncate">
                        {formatProfileFullName(p) || 'Без имени'}
                      </p>
                      <p className="text-[10px] text-zinc-400 truncate">
                        {formatProfilePhone(p.phone)} · зарегистрирован {fmtDate(p.created_at)}
                      </p>
                    </div>
                    <span className="shrink-0 text-[10px] font-bold text-zinc-500">
                      договоры {sigs.length}
                    </span>
                    <span className="shrink-0 text-[10px] font-bold text-zinc-500">
                      чат {chat ? chat.count : 0}
                    </span>
                    {pend > 0 && (
                      <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-orange-100 text-orange-600 text-[10px] font-black">
                        {pend}
                      </span>
                    )}
                    {isOpen ? (
                      <ChevronDown size={15} className="shrink-0 text-zinc-400" />
                    ) : (
                      <ChevronRight size={15} className="shrink-0 text-zinc-400" />
                    )}
                  </button>

                  {isOpen && (
                    <div className="px-3 pb-3 space-y-3 border-t border-zinc-100 pt-3">
                      {/* Договоры */}
                      <div>
                        <p className="text-[11px] font-black text-zinc-700 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                          <ShieldCheck size={12} /> Договоры
                        </p>
                        {sigs.length === 0 ? (
                          <p className="text-[11px] text-zinc-400">Подписей нет.</p>
                        ) : (
                          <div className="space-y-1">
                            {sigs.map((s, i) => (
                              <p key={i} className="text-[11px] text-zinc-600">
                                {AGREEMENTS[s.contract as AgreementId]?.short || s.contract} v{s.version} ·{' '}
                                <b className="text-zinc-800">{fmt(s.at)}</b>
                                {SOURCE_LABEL[s.source] ? ` · ${SOURCE_LABEL[s.source]}` : ''}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Переписка — даты и время для спорных ситуаций */}
                      <div>
                        <p className="text-[11px] font-black text-zinc-700 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                          <MessageSquare size={12} /> Переписка в чате
                        </p>
                        {!chat || chat.count === 0 ? (
                          <p className="text-[11px] text-zinc-400">Сообщений нет.</p>
                        ) : (
                          <>
                            <p className="text-[11px] text-zinc-600">
                              {chat.count} сообщений · с <b className="text-zinc-800">{fmt(chat.first_at || '')}</b> по{' '}
                              <b className="text-zinc-800">{fmt(chat.last_at || '')}</b>
                            </p>
                            <button
                              type="button"
                              onClick={() => void loadMsgs(p.phone)}
                              disabled={msgsBusy}
                              className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-bold text-zinc-700 hover:text-zinc-900 disabled:opacity-50"
                            >
                              {msgsBusy && <Loader2 size={11} className="animate-spin" />}
                              {msgsPhone === p.phone && msgs ? 'Скрыть переписку' : 'Показать переписку по датам'}
                            </button>
                            {msgsPhone === p.phone && msgs && (
                              <div className="mt-1.5 max-h-64 overflow-y-auto rounded-xl bg-white border border-zinc-100 p-2 space-y-1.5">
                                {msgs.length === 0 ? (
                                  <p className="text-[11px] text-zinc-400">Сообщений нет.</p>
                                ) : (
                                  msgs.map((m) => (
                                    <div key={m.id} className="text-[11px] leading-snug">
                                      <span className="font-black text-zinc-500">{fmt(m.created_at)}</span>{' '}
                                      <span className={`font-bold ${m.from === 'client' ? 'text-[#4285F4]' : 'text-zinc-800'}`}>
                                        {m.author || m.from}:
                                      </span>{' '}
                                      <span className="text-zinc-600 break-words">{m.text}</span>
                                    </div>
                                  ))
                                )}
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      {/* История изменений ФИО через службу поддержки */}
                      <div>
                        <p className="text-[11px] font-black text-zinc-700 uppercase tracking-wider mb-1.5">
                          Изменения ФИО (служба поддержки)
                        </p>
                        {reqs.length === 0 ? (
                          <p className="text-[11px] text-zinc-400">Изменений не было.</p>
                        ) : (
                          <div className="space-y-1.5">
                            {reqs.map((c) => (
                              <div key={c.id} className="rounded-xl bg-white border border-zinc-100 p-2.5">
                                <div className="flex items-start justify-between gap-2">
                                  <p className="text-[11px] text-zinc-700 font-semibold flex-1">
                                    {changeTitle(c)}
                                  </p>
                                  <span
                                    className={`shrink-0 px-1.5 py-0.5 rounded-full text-[10px] font-black ${
                                      c.status === 'pending'
                                        ? 'bg-orange-100 text-orange-600'
                                        : c.status === 'approved'
                                          ? 'bg-emerald-100 text-emerald-600'
                                          : 'bg-rose-100 text-rose-500'
                                    }`}
                                  >
                                    {c.status === 'pending' ? 'на рассмотрении' : c.status === 'approved' ? 'одобрено' : 'отклонено'}
                                  </span>
                                </div>
                                <p className="text-[10px] text-zinc-400 mt-0.5">
                                  запрошен {fmt(c.requested_at)}
                                  {c.decided_at ? ` · решён ${fmt(c.decided_at)} (${c.decided_by || '—'})` : ''}
                                </p>
                                {c.comment && (
                                  <p className="text-[10px] text-zinc-500 mt-0.5">Комментарий: {c.comment}</p>
                                )}
                                {c.decision_comment && (
                                  <p className="text-[10px] text-zinc-500 mt-0.5">Решение: {c.decision_comment}</p>
                                )}
                                {c.status === 'pending' && (
                                  <div className="flex gap-2 mt-2">
                                    <input
                                      value={decideComment[c.id] || ''}
                                      onChange={(e) => setDecideComment((prev) => ({ ...prev, [c.id]: e.target.value }))}
                                      placeholder="Комментарий (необязательно)"
                                      maxLength={300}
                                      className="flex-1 min-w-0 bg-zinc-50 border border-zinc-200 rounded-lg px-2.5 py-1.5 text-[11px] outline-none focus:border-zinc-900 transition-all"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => void decide(c.id, 'approve')}
                                      disabled={deciding === c.id}
                                      className="shrink-0 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold disabled:opacity-40 active:scale-95 transition-all"
                                    >
                                      Одобрить
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void decide(c.id, 'reject')}
                                      disabled={deciding === c.id}
                                      className="shrink-0 px-3 py-1.5 rounded-lg bg-zinc-200 text-zinc-600 text-[11px] font-bold disabled:opacity-40 active:scale-95 transition-all"
                                    >
                                      Отклонить
                                    </button>
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Паспортные данные профиля */}
                      <div className="text-[11px] text-zinc-500 space-y-0.5">
                        <p>
                          Обновлён: {fmt(p.updated_at)}
                          {p.contact ? ` · контакт: ${p.contact}` : ''}
                        </p>
                        <p>
                          {p.entity_type === 'legal' ? `Юр. лицо${p.org ? ` — ${p.org}` : ''}` : 'Физическое лицо'}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
