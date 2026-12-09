'use client';

import { useState } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';

/**
 * Чекбокс согласия на обработку персональных данных и cookie (152-ФЗ).
 * Галка НЕ предустанавливается — только ручная отметка пользователя.
 * В формах используется ConsentBlock (ручное согласие + кнопка «Согласен»);
 * этот компактный вариант — для отдельных коротких форм.
 * Блок сворачивается крестиком и автоматически после отметки —
 * длинный текст не перекрывает поля формы.
 */
export default function ConsentCheckbox({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(!checked);

  // После подтверждения блок исчезает (сворачивается в одну строку) —
  // синхронизация в рендере (adjust-state), без каскада из эффекта
  const [prevChecked, setPrevChecked] = useState<boolean | null>(null);
  if (checked !== prevChecked) {
    setPrevChecked(checked);
    if (checked) setExpanded(false);
  }

  return (
    <div className="relative">
      {expanded && (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          aria-label="Свернуть согласие"
          className="absolute -top-1 right-0 p-1 rounded-full hover:bg-zinc-100 transition-colors"
        >
          <X size={13} className="text-zinc-400" />
        </button>
      )}
      <label className="flex items-start gap-2.5 cursor-pointer select-none pr-6">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 w-4 h-4 shrink-0 accent-zinc-900"
        />
        {expanded ? (
          <span className="text-[11px] leading-snug text-zinc-500">
            Я совершеннолетний и даю{' '}
            <b className="text-zinc-700">согласие на обработку персональных данных</b> (ФИО, телефон,
            адрес, сообщения) и на использование файлов <b className="text-zinc-700">cookie</b>{' '}
            в соответствии с{' '}
            <Link href="/privacy" className="underline text-zinc-700 hover:text-zinc-900">
              Политикой обработки персональных данных
            </Link>{' '}
            (152-ФЗ) и{' '}
            <Link
              href="/agreements/client"
              target="_blank"
              className="underline text-zinc-700 hover:text-zinc-900"
            >
              Договором-офертой BroVerse
            </Link>
            .
          </span>
        ) : (
          <span className="text-[11px] leading-snug text-zinc-500">
            Согласие на обработку ПДн и cookie (152-ФЗ) —{' '}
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
