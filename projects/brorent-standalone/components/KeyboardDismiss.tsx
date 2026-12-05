'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';

/**
 * Крестик для сворачивания экранной клавиатуры: появляется над клавиатурой,
 * когда ввод текста её открывает (модалки, чат, поиск). Тап — blur поля,
 * клавиатура уезжает и контент снова виден.
 */
export default function KeyboardDismiss() {
  const [bottom, setBottom] = useState<number | null>(null);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const update = () => {
      // Высота клавиатуры: на iOS/Telegram WebView layout-вьюпорт не сжимается
      // (сжимается только visual) — крестик уезжает над клавиатурой; если сжимается
      // и layout (Android), контент клавиатурой не закрывается — крестик не нужен.
      const kb = window.innerHeight - vv.height - vv.offsetTop;
      setBottom(kb > 100 ? kb + 10 : null);
    };

    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  if (bottom === null) return null;

  return (
    <button
      type="button"
      aria-label="Свернуть клавиатуру"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        const el = document.activeElement;
        if (el instanceof HTMLElement) el.blur();
      }}
      className="fixed right-3 z-[350] flex h-10 w-10 items-center justify-center rounded-full border border-zinc-200 bg-white shadow-lg transition-transform active:scale-95"
      style={{ bottom }}
    >
      <X size={18} className="text-zinc-500" />
    </button>
  );
}
