'use client';

import { useEffect } from 'react';
import { X } from 'lucide-react';

/** Ключ localStorage: запись ставит recordContract при акцепте в форме */
const SIGNED_KEY = 'bv_contract_signed';

/**
 * Закрытие страницы документа: как крестик в вебвью/новой вкладке.
 * window.close() — если вкладку открыл скрипт; иначе назад к форме
 * (referrer) или на главную.
 */
export function closeAgreement() {
  try {
    window.close();
  } catch { /* запрет браузера */ }
  setTimeout(() => {
    try {
      if (window.closed) return;
      const ref = document.referrer;
      if (ref && new URL(ref).origin === window.location.origin) {
        window.history.back();
      } else {
        window.location.replace('/');
      }
    } catch {
      window.location.replace('/');
    }
  }, 120);
}

/**
 * Крестик закрытия в шапке + автозакрытие, когда форма в другой вкладке
 * зафиксировала акцепт этого документа (storage-событие).
 */
export default function AgreementClose({ type }: { type: string }) {
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== SIGNED_KEY || !e.newValue) return;
      try {
        const d = JSON.parse(e.newValue);
        if (d?.type === type) closeAgreement();
      } catch { /* мусор в ключе */ }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [type]);

  return (
    <button
      type="button"
      onClick={closeAgreement}
      aria-label="Закрыть"
      className="w-10 h-10 rounded-full bg-white shadow-sm flex items-center justify-center text-zinc-600 active:scale-95 transition-transform"
    >
      <X size={17} />
    </button>
  );
}
