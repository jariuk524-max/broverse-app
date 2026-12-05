'use client';

import { createContext, useContext } from 'react';
import type { ClientSession } from '@/lib/client-auth';
import type { ClientOrder, ClientProfile } from '@/lib/client-profiles';

/**
 * Единый контекст кабинета клиента (ClientProvider в app/layout):
 * сессия + профиль + заявки, гейт регистрации («Пройти регистрацию за 1 минуту?»)
 * и глобальные оверлеи вопроса/формы регистрации.
 */

export type ClientCabinetCtx = {
  /** Идёт первая загрузка сессии/профиля — гейты показывают спиннер */
  loading: boolean;
  session: ClientSession | null;
  profile: ClientProfile | null;
  /** Сессия + заполненный профиль — можно создавать заявки, отзывы, чат, видеть контакты */
  registered: boolean;
  orders: ClientOrder[] | null;
  /**
   * true — можно продолжать (профиль есть, after выполнен сразу);
   * false — открыт вопрос «Пройти регистрацию за 1 минуту?»,
   * после регистрации выполнится after.
   */
  requireRegistered: (after?: () => void, reason?: string) => boolean;
  /** Открыть форму регистрации (сначала вход по коду, если нет сессии) */
  openRegistration: () => void;
  /** Профиль сохранён формой регистрации/редактирования */
  setProfile: (p: ClientProfile) => void;
  /** Шторка входа выдала сессию — подтягиваем профиль (возвратный клиент) */
  onAuthed: (s: ClientSession) => void;
  refreshOrders: () => Promise<void>;
  logout: () => Promise<void>;
};

/** Безопасный фолбэк для SSR/вне провайдера: «грузится», действия — no-op */
const FALLBACK: ClientCabinetCtx = {
  loading: true,
  session: null,
  profile: null,
  registered: false,
  orders: null,
  requireRegistered: () => false,
  openRegistration: () => {},
  setProfile: () => {},
  onAuthed: () => {},
  refreshOrders: async () => {},
  logout: async () => {},
};

export const ClientCabinetContext = createContext<ClientCabinetCtx>(FALLBACK);

export function useClientCabinet(): ClientCabinetCtx {
  return useContext(ClientCabinetContext);
}
