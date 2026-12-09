'use client';

import { useEffect, useRef, useState } from 'react';
import { X, Send, Loader2, KeyRound, LogIn } from 'lucide-react';
import Link from 'next/link';
import type { ClientSession } from '@/lib/client-auth';
import { useSheetExpand, SheetHandle } from '@/components/SheetExpand';
import ConsentBlock from '@/components/ConsentBlock';

type Step = 'phone' | 'code';

/** Вход переживает уход в чат бота: att+телефон живут в sessionStorage 15 минут */
const AUTH_ATT_KEY = 'bv_auth_att';
type SavedAuth = { att: string; phone: string; sent: boolean; start: string; ts: number };

function formatPhoneInput(raw: string): string {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('8')) d = '7' + d.slice(1);
  if (d && !d.startsWith('7')) d = '7' + d;
  d = d.slice(0, 11);
  const p = d.slice(1);
  let out = '+7';
  if (p.length) out += ` (${p.slice(0, 3)}`;
  if (p.length >= 3) out += `) ${p.slice(3, 6)}`;
  if (p.length >= 6) out += `-${p.slice(6, 8)}`;
  if (p.length >= 8) out += `-${p.slice(8, 10)}`;
  return out;
}

function digitsOf(phone: string): string {
  return phone.replace(/\D/g, '');
}

/** Подпись Telegram Mini App (window.Telegram.WebApp.initData), если открыты в Telegram */
function tgInitData(): string {
  try {
    const tg = (window as unknown as { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp;
    return typeof tg?.initData === 'string' ? tg.initData : '';
  } catch {
    return '';
  }
}

/** Открыть чат бота: в Telegram WebView обычный target=_blank не работает */
function openBotChat(url: string) {
  try {
    const tg = (window as unknown as {
      Telegram?: { WebApp?: { openTelegramLink?: (u: string) => void; openLink?: (u: string) => void } };
    }).Telegram?.WebApp;
    if (tg) {
      if (typeof tg.openTelegramLink === 'function') { tg.openTelegramLink(url); return; }
      if (typeof tg.openLink === 'function') { tg.openLink(url); return; }
    }
  } catch { /* вне Telegram — обычное окно */ }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * Шторка входа клиента поверх любой формы: телефон → код из
 * Telegram-бота @Broverse_ru_bot → сессия (WB-стиль, без пароля).
 */
export default function ClientAuthSheet({
  prefillPhone = '',
  onDone,
  onCancel,
}: {
  prefillPhone?: string;
  onDone: (session: ClientSession) => void;
  onCancel: () => void;
}) {
  const [step, setStep] = useState<Step>('phone');
  const [phone, setPhone] = useState(prefillPhone || '+7');
  const [code, setCode] = useState('');
  const [att, setAtt] = useState('');
  const [startLink, setStartLink] = useState('');
  const [sentDirect, setSentDirect] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [pdConsent, setPdConsent] = useState(false);
  const sheet = useSheetExpand();

  // onDone — из пропсов, держим стабильную ссылку для поллинга
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  // Возврат из чата бота (перезагрузка WebView) — восстанавливаем шаг ожидания
  useEffect(() => {
    let restore: (() => void) | null = null;
    try {
      const raw = sessionStorage.getItem(AUTH_ATT_KEY);
      if (!raw) return;
      const s = JSON.parse(raw) as SavedAuth;
      if (!s?.att || Date.now() - (s.ts || 0) > 15 * 60 * 1000) {
        sessionStorage.removeItem(AUTH_ATT_KEY);
        return;
      }
      // Восстановление шага — отложенным таймером: sessionStorage читаем
      // только на клиенте, setState не каскадирует рендер в теле эффекта
      restore = () => {
        setAtt(s.att);
        setPhone((p) => s.phone || p);
        setSentDirect(!!s.sent);
        setStartLink(s.start || '');
        setStep('code');
      };
    } catch {
      /* sessionStorage недоступен — просто начинаем с телефона */
    }
    const t = restore ? window.setTimeout(restore, 0) : null;
    return () => { if (t) window.clearTimeout(t); };
  }, []);

  // Поллинг: нажали «✓ Подтвердить вход» в чате → входим автоматически;
  // если сервер вернул code (initData совпал с привязанным чатом) — автозаполняем и входим
  const autoDoneRef = useRef(false);
  useEffect(() => {
    if (step !== 'code' || !att) return;
    let alive = true;
    let expired = false;
    const tick = async () => {
      if (!alive || expired || autoDoneRef.current) return;
      try {
        const r = await fetch('/api/client-auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'check', att, initData: tgInitData() }),
        });
        const d = await r.json().catch(() => ({}));
        if (!alive) return;
        if (d.ok) {
          try { sessionStorage.removeItem(AUTH_ATT_KEY); } catch { /* ignore */ }
          onDoneRef.current(d.session as ClientSession);
          return;
        }
        if (typeof d.code === 'string' && /^\d{6}$/.test(d.code) && !autoDoneRef.current) {
          autoDoneRef.current = true;
          setCode(d.code);
          await verifyCode({ code: d.code, att });
          return;
        }
        if (d.pending === false) {
          expired = true;
          setWaiting(false);
          setError('Время входа истекло — запросите заново');
          return;
        }
        setWaiting(true);
      } catch {
        /* сеть моргнула — следующий тик повторит */
      }
    };
    tick();
    const t = setInterval(tick, 2000);
    return () => { alive = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, att]);

  const resendActive = resendIn > 0;
  useEffect(() => {
    if (!resendActive) return;
    const t = setInterval(() => setResendIn((v) => Math.max(0, v - 1)), 1000);
    return () => clearInterval(t);
  }, [resendActive]);

  // Фон не скроллится, пока открыта шторка
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  async function requestCode() {
    setError('');
    autoDoneRef.current = false;
    if (digitsOf(phone).length !== 11) {
      setError('Введите номер телефона полностью');
      return;
    }
    if (!pdConsent) {
      setError('Отметьте согласие на обработку персональных данных');
      return;
    }
    setBusy(true);
    try {
      const r = await fetch('/api/client-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'request-code', phone: digitsOf(phone), initData: tgInitData() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError(d.error || 'Не удалось отправить код');
        return;
      }
      const nextAtt = String(d.att || '');
      const autoCode = typeof d.code === 'string' && /^\d{6}$/.test(d.code) ? d.code : '';
      setAtt(nextAtt);
      setSentDirect(d.sent === 'direct');
      setStartLink(d.start || '');
      setCode(autoCode);
      setStep('code');
      setResendIn(60);
      try {
        sessionStorage.setItem(
          AUTH_ATT_KEY,
          JSON.stringify({ att: nextAtt, phone, sent: d.sent === 'direct', start: d.start || '', ts: Date.now() })
        );
      } catch { /* приватный режим — работаем без восстановления */ }
      // Код уже известен (привязанный чат = ваш Telegram) — входим без ручного ввода
      if (autoCode && nextAtt) {
        autoDoneRef.current = true;
        await verifyCode({ code: autoCode, att: nextAtt });
      }
    } catch {
      setError('Сеть недоступна — попробуйте позже');
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(override?: { code?: string; att?: string }) {
    const useCode = (override?.code ?? code).replace(/\D/g, '');
    const useAtt = override?.att ?? att;
    setError('');
    if (useCode.length !== 6) {
      setError('Введите 6 цифр');
      return;
    }
    setBusy(true);
    try {
      const r = await fetch('/api/client-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify', att: useAtt, code: useCode }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        autoDoneRef.current = false; // код не подошёл — возвращаем поллинг кнопки из чата
        setError(d.error || 'Неверный код');
        return;
      }
      try { sessionStorage.removeItem(AUTH_ATT_KEY); } catch { /* ignore */ }
      onDone(d.session as ClientSession);
    } catch {
      setError('Сеть недоступна — попробуйте позже');
    } finally {
      setBusy(false);
    }
  }

  const inputCls =
    'w-full bg-zinc-50 border border-zinc-200 rounded-xl px-4 py-3.5 text-[15px] outline-none focus:border-[#00BCD4] focus:ring-2 focus:ring-[#00BCD4]/20 transition-all';

  return (
    <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm anim-fade" onClick={onCancel} />
      <div className="relative w-full sm:max-w-[420px] bg-white rounded-t-[24px] sm:rounded-[24px] shadow-2xl anim-sheet sm:anim-pop max-h-[92vh] overflow-y-auto" style={sheet.panelStyle}>
        <div className="p-4 pb-2" {...sheet.drag}>
          <SheetHandle toggle={sheet.toggle} />
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[15px] font-bold text-zinc-900">Вход по номеру телефона</p>
              <p className="text-[12px] text-zinc-400">Код придёт в Telegram-бот @Broverse_ru_bot</p>
            </div>
            <button type="button" onClick={onCancel} className="p-1.5 rounded-full hover:bg-zinc-100 transition-colors" aria-label="Закрыть">
              <X size={18} className="text-zinc-400" />
            </button>
          </div>
        </div>

        <div className="px-4 pb-5 pt-2 space-y-3">
          {step === 'phone' ? (
            <>
              <input
                type="tel"
                inputMode="tel"
                autoFocus
                value={phone}
                onChange={(e) => setPhone(formatPhoneInput(e.target.value))}
                onKeyDown={(e) => { if (e.key === 'Enter') requestCode(); }}
                placeholder="+7 (___) ___-__-__"
                className={inputCls}
              />
              {error && <p className="text-[13px] font-medium text-red-500">{error}</p>}
              <ConsentBlock
                type="client"
                subjectKey={phone}
                mode="pd"
                accepted={pdConsent}
                onChange={setPdConsent}
              />
              <button
                type="button"
                onClick={requestCode}
                disabled={busy || !pdConsent}
                className="w-full py-3.5 rounded-2xl bg-[#00BCD4] text-white text-sm font-bold hover:bg-[#0097A7] transition-all disabled:opacity-40 flex items-center justify-center gap-2 active:scale-[0.98]"
              >
                {busy ? <Loader2 size={15} className="animate-spin" /> : <KeyRound size={15} />}
                Получить код
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    setStep('phone');
                    setError('');
                    setAtt('');
                    autoDoneRef.current = false;
                    try { sessionStorage.removeItem(AUTH_ATT_KEY); } catch { /* ignore */ }
                  }}
                  className="text-[12px] font-semibold text-zinc-400 hover:text-zinc-600"
                >
                  ← Изменить номер
                </button>
                <span className="text-[12px] font-semibold text-zinc-500">{phone}</span>
              </div>
              <button
                type="button"
                onClick={() => openBotChat(startLink || 'https://t.me/Broverse_ru_bot')}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#00BCD4] py-3.5 text-sm font-bold text-white hover:bg-[#0097A7] transition-colors active:scale-[0.98]"
              >
                <Send size={15} /> Открыть чат бота
              </button>
              <div className="rounded-2xl bg-[#E0F7FA]/60 border border-[#00BCD4]/25 px-3.5 py-3 text-center">
                <p className="text-[12.5px] leading-snug text-[#00758a] font-semibold">
                  {sentDirect
                    ? 'Код отправлен в чат — нажмите «✓ Подтвердить вход» или введите его ниже'
                    : 'Откройте чат бота — бот пришлёт код и кнопку входа'}
                </p>
                <p className="mt-1.5 flex items-center justify-center gap-1.5 text-[11.5px] text-[#0097A7]">
                  {waiting ? (
                    <><span className="inline-block h-1.5 w-1.5 rounded-full bg-[#00BCD4] animate-pulse" /> Ждём подтверждения из чата…</>
                  ) : (
                    <>Ничего копировать не нужно — код только для ручного ввода</>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2 pt-0.5">
                <div className="h-px flex-1 bg-zinc-100" />
                <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">или введите код вручную</span>
                <div className="h-px flex-1 bg-zinc-100" />
              </div>
              <input
                type="text"
                inputMode="numeric"
                value={code}
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, '').slice(0, 6);
                  setCode(v);
                  if (v.length === 6 && !busy) verifyCode({ code: v });
                }}
                onKeyDown={(e) => { if (e.key === 'Enter') verifyCode(); }}
                placeholder="······"
                className={`${inputCls} text-center text-[24px] font-bold tracking-[0.45em]`}
              />
              {error && <p className="text-[13px] font-medium text-red-500">{error}</p>}
              <button
                type="button"
                onClick={() => verifyCode()}
                disabled={busy}
                className="w-full py-3.5 rounded-2xl bg-zinc-900 text-white text-sm font-bold hover:bg-zinc-800 transition-all disabled:opacity-40 flex items-center justify-center gap-2 active:scale-[0.98]"
              >
                {busy ? <Loader2 size={15} className="animate-spin" /> : <LogIn size={15} />}
                Войти по коду
              </button>
              <button
                type="button"
                onClick={requestCode}
                disabled={busy || resendActive}
                className="w-full text-center text-[12px] font-semibold text-zinc-400 disabled:text-zinc-300"
              >
                {resendActive ? `Отправить повторно через ${resendIn} с` : 'Отправить код повторно'}
              </button>
            </>
          )}

          <p className="text-[10px] leading-snug text-zinc-400 pt-1">
            Вход защищён одноразовым кодом — пароль не нужен. Политика обработки ПДн — в блоке
            согласия выше и на странице{' '}
            <Link href="/privacy" target="_blank" className="underline text-zinc-500 hover:text-zinc-700">
              «Персональные данные»
            </Link>{' '}
            (152-ФЗ).
          </p>
        </div>
      </div>
    </div>
  );
}
