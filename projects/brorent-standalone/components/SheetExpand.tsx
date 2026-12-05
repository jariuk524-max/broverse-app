'use client';

import { useCallback, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';

/**
 * Тянучка шторки: потянуть шапку вверх — панель на весь экран,
 * вниз — обратно; тап по «пилюле» — то же самое.
 * Работает через inline-height, поэтому перебивает любые max-h классы панели.
 */
export function useSheetExpand() {
  const [expanded, setExpanded] = useState(false);
  const startY = useRef<number | null>(null);
  const startExpanded = useRef(false);
  const moved = useRef(false);

  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    // Клики по кнопкам шапки (X, «назад») не превращаем в перетаскивание:
    // pointer capture перехватывает click и ломает закрытие
    const t = e.target as HTMLElement;
    if (t.closest('button, a, input, textarea, select, label')) return;
    startY.current = e.clientY;
    startExpanded.current = expanded;
    moved.current = false;
  }, [expanded]);

  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (startY.current == null) return;
    const dy = e.clientY - startY.current;
    if (Math.abs(dy) > 12) {
      if (!moved.current) {
        moved.current = true;
        // захват только после порога — раньше click доходит до кнопок нормально
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
    }
    if (dy < -56 && !startExpanded.current) {
      setExpanded(true);
      startExpanded.current = true;
    } else if (dy > 56 && startExpanded.current) {
      setExpanded(false);
      startExpanded.current = false;
    }
  }, []);

  const endDrag = useCallback(() => { startY.current = null; }, []);

  const toggle = useCallback(() => {
    if (moved.current) { moved.current = false; return; } // клик после перетаскивания не считается
    setExpanded((v) => !v);
  }, []);

  const collapse = useCallback(() => setExpanded(false), []);

  const drag = {
    onPointerDown,
    onPointerMove,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
  };

  const panelStyle: CSSProperties | undefined = expanded
    ? { height: '100dvh', maxHeight: '100dvh' }
    : undefined;

  return { expanded, panelStyle, drag, toggle, collapse };
}

/** Визуальная «пилюля»-ручка в шапке шторки (тап = раскрыть/свернуть) */
export function SheetHandle({ toggle }: { toggle: () => void }) {
  return (
    <div
      onClick={toggle}
      className="flex shrink-0 justify-center pb-1 pt-2 touch-none select-none"
      aria-hidden
    >
      <div className="h-1.5 w-10 rounded-full bg-zinc-200" />
    </div>
  );
}
