'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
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
 * Длинный текст сворачивается крестиком и после отметки — не перекрывает форму.
 */
export default function ContractAccept({ type, subjectKey, checked, onChange, className = '' }: Props) {
  const agreement = AGREEMENTS[type as AgreementId];
  const [already, setAlready] = useState<{ at: string; version: string } | null>(null);
  const [staleAt, setStaleAt] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [expanded, setExpanded] = useState(true);

  const key = String(subjectKey || '').replace(/\D/g, '');
  const hasKey = type === 'master' ? key.length >= 10 : key.length >= 10;

  // Телефон очищен — прежнюю подпись сбрасываем в рендере (adjust-state)
  const [prevHasKey, setPrevHasKey] = useState<boolean | null>(null);
  if (hasKey !== prevHasKey) {
    setPrevHasKey(hasKey);
    if (!hasKey) {
      setAlready(null);
      setStaleAt(null);
    }
  }

  useEffect(() => {
    if (!hasKey) return;
    let alive = true;
    // Проверку подписи в реестре запускаем отложенно — setState не каскадирует
    // рендер в теле эффекта; таймер чистим при смене ключа/размонтировании
    const timer = window.setTimeout(() => {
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
    }, 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, key]);

  // После подтверждения блок исчезает (сворачивается в одну строку) —
  // синхронизация в рендере (adjust-state), без каскада из эффекта
  const [prevChecked, setPrevChecked] = useState<boolean | null>(null);
  if (checked !== prevChecked) {
    setPrevChecked(checked);
    if (checked) setExpanded(false);
  }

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
    <div className={`relative ${className}`}>
      {expanded && (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          aria-label="Свернуть договор"
          className="absolute -top-1 right-0 p-1 rounded-full hover:bg-zinc-100 transition-colors"
        >
          <X size={13} className="text-zinc-400" />
        </button>
      )}
      <label className="flex items-start gap-2.5 cursor-pointer select-none pr-6">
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
        {expanded ? (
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
        ) : (
          <span className="text-[11px] leading-snug text-zinc-500">
            {staleAt ? 'Договор обновлён — ' : ''}
            <b className="text-zinc-700">{agreement.checkboxLabel}</b> (v{AGREEMENT_VERSION}) —{' '}
            <Link
              href={agreementPath(agreement.id)}
              target="_blank"
              className="underline text-zinc-700"
              onClick={(e) => e.stopPropagation()}
            >
              текст
            </Link>
            {' — '}
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                setExpanded(true);
              }}
              className="underline font-bold text-zinc-700"
            >
              показать
            </button>
          </span>
        )}
      </label>
    </div>
  );
}
