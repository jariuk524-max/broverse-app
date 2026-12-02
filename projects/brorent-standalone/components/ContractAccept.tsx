'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AGREEMENTS, agreementPath, AGREEMENT_VERSION, type AgreementId } from '@/lib/agreements';
import { recordContract } from '@/lib/contracts-client';

type Props = {
  type: 'client' | 'master';
  subjectKey?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  className?: string;
};

/**
 * Приём договора (оферты) при регистрации/отправке формы.
 * Одна подпись на все формы: при наличии записи в реестре показывает
 * «Договор принят (дата)» и автоматически открывает отправку.
 * Без записи — обязательный чекбокс со ссылкой на текст.
 */
export default function ContractAccept({ type, subjectKey, checked, onChange, className = '' }: Props) {
  const agreement = AGREEMENTS[type as AgreementId];
  const [already, setAlready] = useState<{ at: string; version: string } | null>(null);
  const [staleAt, setStaleAt] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const key = String(subjectKey || '').replace(/\D/g, '');
  const hasKey = type === 'master' ? key.length >= 10 : key.length >= 10;

  useEffect(() => {
    let alive = true;
    if (!hasKey) {
      setAlready(null);
      setStaleAt(null);
      return;
    }
    setChecking(true);
    fetch(`/api/contracts?type=${type}&key=${encodeURIComponent(subjectKey || '')}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive) return;
        if (d?.signed && (!d.version || d.version === AGREEMENT_VERSION)) {
          // Подпись текущей редакции — акцепт засчитан, форма открывается
          setAlready({ at: d.at, version: d.version || AGREEMENT_VERSION });
          setStaleAt(null);
          onChange(true);
        } else if (d?.signed) {
          // Подпись прошлой редакции — нужен акцепт новой версии
          setAlready(null);
          setStaleAt(d.at || '');
        } else {
          setAlready(null);
          setStaleAt(null);
        }
      })
      .catch(() => {
        if (!alive) return;
        setAlready(null);
        setStaleAt(null);
      })
      .finally(() => alive && setChecking(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, key]);

  if (!agreement) return null;

  if (already) {
    const date = new Date(already.at).toLocaleDateString('ru-RU');
    return (
      <div className={`flex items-start gap-2 ${className}`}>
        <span className="mt-0.5 w-4 h-4 shrink-0 rounded-full bg-emerald-100 flex items-center justify-center text-[10px]">
          ✓
        </span>
        <p className="text-[11px] leading-snug text-zinc-600">
          <b className="text-zinc-800">{agreement.short}</b> принят {date} ·{' '}
          <Link
            href={agreementPath(agreement.id)}
            target="_blank"
            className="underline text-zinc-700 font-bold"
          >
            текст v{already.version}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <label className={`flex items-start gap-2.5 cursor-pointer select-none ${className}`}>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => {
          const v = e.target.checked;
          onChange(v);
          // Акцепт в момент отметки — запись в реестр подписей (IP/UA фиксирует сервер)
          if (v && hasKey) {
            recordContract(type, subjectKey || '', agreement.short, 'checkbox').catch(() => {});
          }
        }}
        className="mt-0.5 w-4 h-4 shrink-0 accent-zinc-900"
        aria-label={agreement.checkboxLabel}
      />
      <span className="text-[11px] leading-snug text-zinc-500">
        {checking ? 'Проверяем подписи…' : (
          <>
            {staleAt ? (
              <>
                Договор обновлён (прошлая редакция принята{' '}
                {new Date(staleAt).toLocaleDateString('ru-RU')}) — отметьте согласие с новой
                редакцией (v{AGREEMENT_VERSION}).{' '}
              </>
            ) : null}
            Ознакомлен(а) и <b className="text-zinc-700">{agreement.checkboxLabel}</b> (v
            {AGREEMENT_VERSION}) —{' '}
            <Link
              href={agreementPath(agreement.id)}
              target="_blank"
              className="underline text-zinc-700"
              onClick={(e) => e.stopPropagation()}
            >
              открыть текст
            </Link>
            . Оферта включает право Оператора ограничивать доступ без объяснения причин и
            ограничение ответственности.
          </>
        )}
      </span>
    </label>
  );
}
