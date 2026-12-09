'use client';

import { useSyncExternalStore } from 'react';

const emptySubscribe = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

/**
 * true после гидратации на клиенте; на сервере и в первом клиентском
 * рендере — false. SSR-HTML и hydration совпадают (React #418),
 * затем React сам перерисовывает компонент с true.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(emptySubscribe, getClientSnapshot, getServerSnapshot);
}
