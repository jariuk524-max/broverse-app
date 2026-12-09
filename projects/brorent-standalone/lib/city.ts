'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * Выбранный клиентом город (справочник «Города» кабинета руководителя).
 * Один выбор на все формы: виджет погоды на главной, заказ, заявка,
 * анкета мастера. Хранится в localStorage и синхронизируется между
 * вкладками/компонентами через собственное событие окна.
 */
const KEY = 'bv_city';
const EVT = 'bv-city-change';

export function readCityId(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(KEY) || '';
  } catch {
    return '';
  }
}

export function writeCityId(id: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (id) window.localStorage.setItem(KEY, id);
    else window.localStorage.removeItem(KEY);
  } catch {
    /* приватный режим — просто без сохранения */
  }
  window.dispatchEvent(new Event(EVT));
}

/** [выбранный id, сеттер] — реагирует на изменения из других компонентов */
export function useCityId(): [string, (id: string) => void] {
  const [id, setId] = useState('');

  useEffect(() => {
    const sync = () => setId(readCityId());
    // Первую синхронизацию откладываем: localStorage читаем только на клиенте
    // и не каскадируем рендер в теле эффекта
    const t = window.setTimeout(sync, 0);
    window.addEventListener(EVT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener(EVT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const update = useCallback((next: string) => writeCityId(next), []);
  return [id, update];
}

/** Нормализация названия города для сравнения (ё → е, регистр, пробелы) */
export function normalizeCity(name: string): string {
  return name
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^a-zа-я0-9]+/gi, ' ')
    .trim();
}

/**
 * Работает ли мастер в выбранном регионе: прямое совпадение названия,
 * для Московской области засчитываются и московские мастера (выезд по МО).
 */
export function masterInCity(masterCity: string | undefined, regionName: string, regionId: string): boolean {
  const m = normalizeCity(masterCity || '');
  const r = normalizeCity(regionName);
  if (!m || !r) return false;
  if (m === r) return true;
  if (regionId === 'moscow-oblast') return m === 'москва' || m === 'московская область';
  return false;
}
