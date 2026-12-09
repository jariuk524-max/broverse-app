'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Check, Copy, ExternalLink, Scale } from 'lucide-react';
import {
  AGREEMENT_LIST,
  AGREEMENT_OPERATOR_REQUISITES,
  type Agreement,
} from '@/lib/agreements';

/** Полный текст договора одним плоским документом — для копирования юристу */
function agreementToText(a: Agreement): string {
  const lines = [a.title, `Версия ${a.version} · ред. от ${a.effective}`, ''];
  for (const s of a.sections) {
    lines.push(`${s.no}. ${s.title}`);
    lines.push(...s.paras);
    lines.push('');
  }
  lines.push(`Реквизиты Оператора: ${AGREEMENT_OPERATOR_REQUISITES}`);
  return lines.join('\n');
}

/**
 * Вкладка «Юристы» (кабинет руководителя): три договора Оператора целиком
 * с копированием каждого по отдельности в буфер обмена.
 */
export default function LawyersTab() {
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async (a: Agreement) => {
    const text = agreementToText(a);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // webview без clipboard API — резервный путь через textarea
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(a.id);
    window.setTimeout(() => setCopied((c) => (c === a.id ? null : c)), 2500);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-[24px] p-5 shadow-sm">
        <div className="flex items-center gap-2 mb-1">
          <Scale size={18} className="text-zinc-700" />
          <h2 className="text-[15px] font-black text-zinc-900">Для юристов</h2>
        </div>
        <p className="text-[12px] text-zinc-500">
          Три договора Оператора целиком: читайте здесь и копируйте каждый по отдельности —
          кнопка «Скопировать» переносит полный текст документа в буфер обмена.
        </p>
      </div>

      <div className="rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 flex items-start gap-2">
        <AlertTriangle size={15} className="text-amber-600 shrink-0 mt-0.5" />
        <p className="text-[11.5px] text-amber-900 leading-snug">
          <b>Черновик:</b> реквизиты Оператора в текстах — плейсхолдеры
          («ИП [ФИО], ИНН [ИНН]…»). Перед публичным запуском подставить реальные данные
          в <span className="font-mono">lib/agreements/consts.ts</span> и вычитать тексты юристом —
          до этого договоры не публиковать.
        </p>
      </div>

      {AGREEMENT_LIST.map((a) => (
        <div key={a.id} className="bg-white rounded-[24px] p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[14px] font-black text-zinc-900">{a.title}</p>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                версия {a.version} · ред. от {a.effective}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => copy(a)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-3.5 py-2 text-[12px] font-bold text-white active:scale-[0.97] transition-transform"
              >
                {copied === a.id ? <Check size={13} /> : <Copy size={13} />}
                {copied === a.id ? 'Скопировано' : 'Скопировать'}
              </button>
              <Link
                href={`/agreements/${a.id}`}
                target="_blank"
                className="inline-flex items-center gap-1 rounded-xl bg-zinc-100 px-3 py-2 text-[12px] font-bold text-zinc-700 hover:bg-zinc-200 transition-colors"
              >
                Открыть <ExternalLink size={13} />
              </Link>
            </div>
          </div>

          <div className="mt-4 max-h-[340px] overflow-y-auto rounded-2xl bg-zinc-50 border border-zinc-100 p-4 space-y-4">
            {a.sections.map((s) => (
              <section key={s.no}>
                <p className="text-[12.5px] font-bold text-zinc-900">
                  {s.no}. {s.title}
                </p>
                {s.paras.map((p, i) => (
                  <p key={i} className="text-[12px] text-zinc-600 leading-relaxed mt-1.5">
                    {p}
                  </p>
                ))}
              </section>
            ))}
          </div>
          <p className="mt-2 text-[10.5px] text-zinc-400">
            Реквизиты Оператора: {AGREEMENT_OPERATOR_REQUISITES}
          </p>
        </div>
      ))}
    </div>
  );
}
