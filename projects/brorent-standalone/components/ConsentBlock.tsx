'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { AGREEMENTS, agreementPath, AGREEMENT_VERSION, type AgreementId } from '@/lib/agreements';
import { recordContract } from '@/lib/contracts-client';

type Props = {
  /** full — договор + 152-ФЗ (основные формы); pd — только ПДн; contract — только договор */
  mode?: 'full' | 'pd' | 'contract';
  type?: 'client' | 'master';
  subjectKey?: string;
  /** Согласие подтверждено родителем → блок полностью исчезает с экрана */
  accepted: boolean;
  onChange: (v: boolean) => void;
  className?: string;
};

/**
 * Блок согласия с ручным подтверждением: галка НЕ предустанавливается,
 * пользователь ставит её сам и нажимает кнопку «Согласен» —
 * после нажатия блок размонтируется и не занимает место на экране.
 * Для mode full/contract акцепт договора пишется в реестр подписей
 * (recordContract, идемпотентно) в момент нажатия кнопки.
 */
export default function ConsentBlock({
  mode = 'full',
  type = 'client',
  subjectKey,
  accepted,
  onChange,
  className = '',
}: Props) {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);

  // Согласие сброшено родителем (новая форма / смена телефона) — галка заново не отмечена.
  // Синхронизация в рендере (adjust-state), без каскада из эффекта.
  const [prevAccepted, setPrevAccepted] = useState<boolean | null>(null);
  if (accepted !== prevAccepted) {
    setPrevAccepted(accepted);
    if (!accepted) setChecked(false);
  }

  if (accepted) return null;

  const agreement = AGREEMENTS[type as AgreementId];
  const key = String(subjectKey || '').replace(/\D/g, '');
  const withContract = mode !== 'pd' && !!agreement && key.length >= 10;

  const accept = async () => {
    if (!checked || busy) return;
    setBusy(true);
    try {
      if (withContract) {
        await Promise.race([
          recordContract(type, subjectKey || '', agreement!.short, 'checkbox').catch(() => null),
          new Promise((res) => setTimeout(res, 6000)),
        ]);
      }
      onChange(true);
    } finally {
      setBusy(false);
    }
  };

  const text =
    mode === 'pd' ? (
      <>
        Я совершеннолетний и даю{' '}
        <b className="text-zinc-700">согласие на обработку персональных данных</b> (ФИО, телефон,
        адрес, сообщения) и на использование файлов <b className="text-zinc-700">cookie</b> —{' '}
        <Link href="/privacy" className="underline text-zinc-700 hover:text-zinc-900">
          Политика обработки ПДн
        </Link>{' '}
        (152-ФЗ).
      </>
    ) : mode === 'contract' ? (
      <>
        Ознакомлен(а) и принимаю{' '}
        <b className="text-zinc-700">{agreement!.checkboxLabel}</b> (v{AGREEMENT_VERSION}) —{' '}
        <Link
          href={agreementPath(agreement!.id)}
          target="_blank"
          className="underline text-zinc-700 hover:text-zinc-900"
        >
          открыть текст
        </Link>
        .
      </>
    ) : (
      <>
        Я совершеннолетний и принимаю{' '}
        <b className="text-zinc-700">{agreement!.short}</b> (v{AGREEMENT_VERSION}) —{' '}
        <Link
          href={agreementPath(agreement!.id)}
          target="_blank"
          className="underline text-zinc-700 hover:text-zinc-900"
        >
          открыть текст
        </Link>{' '}
        и даю согласие на обработку персональных данных (ФИО, телефон, адрес, сообщения) и cookie —{' '}
        <Link href="/privacy" className="underline text-zinc-700 hover:text-zinc-900">
          Политика
        </Link>{' '}
        (152-ФЗ).
      </>
    );

  return (
    <div className={`rounded-xl border border-zinc-200 bg-zinc-50 p-3 flex items-start gap-3 ${className}`}>
      <label className="flex-1 flex items-start gap-2.5 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => setChecked(e.target.checked)}
          aria-label={agreement?.checkboxLabel || 'Согласие на обработку персональных данных'}
          className="mt-0.5 w-4 h-4 shrink-0 accent-zinc-900"
        />
        <span className="text-[11px] leading-snug text-zinc-500">{text}</span>
      </label>
      <button
        type="button"
        onClick={accept}
        disabled={!checked || busy}
        className="shrink-0 self-center rounded-xl bg-zinc-900 px-4 py-2.5 text-[12px] font-bold text-white disabled:opacity-30 active:scale-[0.97] transition-all duration-200 inline-flex items-center gap-1.5"
      >
        {busy && <Loader2 size={13} className="animate-spin" />}
        Согласен
      </button>
    </div>
  );
}
