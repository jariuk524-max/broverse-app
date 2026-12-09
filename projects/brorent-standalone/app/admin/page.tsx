'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2, XCircle, Pencil, Save, RotateCcw, Loader2, Upload, ArrowLeft,
  ShieldCheck, Package, ImageIcon, Lock, Star, MessageSquare,
  LogOut, User, History, Plus, BarChart3, ListTodo, LayoutGrid,
  ChevronUp, ChevronDown, ChevronRight, Send, Search, Square, CheckSquare, X, Paperclip,
  Eye, RefreshCw, KeyRound, Users, GripVertical, Trash2, Camera, ImagePlus, Sparkles, Globe,
  GraduationCap, Lightbulb, MapPin, TriangleAlert, Scale, Contact,
} from 'lucide-react';
import {
  listServiceRequests, getRequestSnapshot, isRealOrder, isMasterAnketa,
  STATUS_LABEL, orderPayPrice, type ServiceRequest, type RequestStatus,
} from '@/lib/requests';
import { unlockDirectionForMaster } from '@/lib/admin/unlock';
import { MASTER_DIRECTIONS } from '@/lib/master-ads';
import SupportChat from '@/components/SupportChat';
import PromoEditor from '@/components/PromoEditor';
import FinanceChart, { type DailyPoint } from '@/components/FinanceChart';
import OrderHistoryCard, { type StoredOrder, type OrderSnapshot, statusKeyFromSnapshot } from '@/components/OrderHistoryCard';
import HintsTab from '@/components/admin/HintsTab';
import LessonsTab from '@/components/admin/LessonsTab';
import RegionsTab from '@/components/admin/RegionsTab';
import ContractsTab from '@/components/admin/ContractsTab';
import ClientsTab from '@/components/admin/ClientsTab';
import LawyersTab from '@/components/admin/LawyersTab';
import ContractStaffGate from '@/components/admin/ContractStaffGate';
import OrdersMap from '@/components/admin/OrdersMap';
import RequestsMap from '@/components/admin/RequestsMap';
import { Onest } from 'next/font/google';

const onest = Onest({ subsets: ['latin', 'cyrillic'], display: 'swap' });

type Session = {
  login: string;
  display_name: string;
  roles: string[];
  password_set_at: string | null;
  last_login_at: string | null;
  avatar_url?: string | null;
};

type TabId = 'overview' | 'orders' | 'map' | 'chat' | 'tasks' | 'promos' | 'finance' | 'masters' | 'feedback' | 'catalog' | 'mirror' | 'hints' | 'lessons' | 'regions' | 'audit' | 'team' | 'links' | 'contracts' | 'clients' | 'lawyers';

const TABS: { id: TabId; label: string; role: string | null }[] = [
  { id: 'overview', label: 'Обзор', role: null },
  { id: 'orders', label: 'Заявки', role: 'requests' },
  { id: 'map', label: 'Карта', role: null },
  { id: 'chat', label: 'Чат', role: null },
  { id: 'tasks', label: 'Задачи', role: 'tasks' },
  { id: 'promos', label: 'Акции', role: 'tasks' },
  { id: 'finance', label: 'Финансы', role: 'finance' },
  { id: 'masters', label: 'Мастера', role: 'masters' },
  { id: 'feedback', label: 'Отзывы', role: 'feedback' },
  { id: 'catalog', label: 'Каталог', role: 'catalog' },
  { id: 'mirror', label: 'Зеркало', role: 'mirror' },
  { id: 'hints', label: 'Подсказки', role: null },
  { id: 'lessons', label: 'Обучение', role: null },
  { id: 'regions', label: 'Города', role: null },
  { id: 'audit', label: 'Аудит', role: 'team' },
  { id: 'team', label: 'Команда', role: 'team' },
  { id: 'links', label: 'Ссылки', role: 'team' },
  { id: 'contracts', label: 'Договоры', role: 'team' },
  { id: 'clients', label: 'Профиль клиентов', role: 'team' },
  { id: 'lawyers', label: 'Юристы', role: 'team' },
];

/** Руководящие разделы — только в кабинете руководителя (/chief) */
const CHIEF_ONLY: TabId[] = ['team', 'audit', 'links', 'hints', 'lessons', 'regions', 'map', 'contracts', 'clients', 'lawyers'];

/** Доступ в кабинет руководителя: сам руководитель (admin) или кому он поделился (роль chief) */
const hasChiefAccess = (s: { login: string; roles: string[] }): boolean =>
  s.login === 'admin' || s.roles.includes('chief');

/** Разделы навигации сгруппированы — проще понять, где рабочее, где управление */
const TAB_GROUPS: { label: string; ids: TabId[] }[] = [
  { label: 'Работа', ids: ['orders', 'map', 'chat', 'tasks', 'promos', 'finance'] },
  { label: 'Контент', ids: ['catalog', 'mirror', 'masters', 'feedback', 'hints', 'lessons'] },
  { label: 'Управление', ids: ['regions', 'team', 'audit', 'links', 'contracts', 'clients', 'lawyers'] },
];

/** Короткое описание каждого раздела — показывается под навигацией */
const TAB_DESC: Record<TabId, string> = {
  overview: 'Ключевые цифры за сегодня, очередь заявок и быстрый переход в любой раздел',
  orders: 'Все заявки с сайтов: карта и список, решение по каждой, контакты клиента и чат по заказу',
  map: 'Мастера на смене и их заказы: статус, сумма, опоздания и связь «мастер — заказ»; сюда попадают одобренные заявки',
  chat: 'Переписка в одном окне: сотрудники, клиенты, мастера и поддержка — история сохраняется',
  tasks: 'Поручения мастерам: назначить задачу, отследить статус и отметить выполнение',
  promos: 'Акции-плашки в ленте мастеров: текст, кнопка, аудитория и сроки показа',
  finance: 'Выручка по заявкам, средний чек, динамика по дням и выгрузка в CSV',
  masters: 'Анкеты и услуги мастеров: проверка, одобрение и публикация в каталоге',
  feedback: 'Отзывы клиентов: оценка, комментарий, статус решения и контакты для связи',
  catalog: 'Услуги шести сайтов: описания, цены, фото, добавление и скрытие позиций',
  mirror: 'Как сайт выглядит у клиента: порядок услуг, карточки главной и живой предпросмотр',
  hints: 'Подсказки под поиском: подпись, поисковый запрос и фото на чипе карусели',
  lessons: 'Обучение мастеров: правила, тесты и фотоуроки — правятся здесь и сразу видны в кабинете',
  regions: 'Где работает BroVerse: включение и отключение городов и регионов',
  audit: 'Журнал действий: кто и когда менял заявки, кабинеты и контент — без удаления записей',
  team: 'Кабинеты сотрудников: доступы, роли, пароли и порядок на главной хаба',
  links: 'Личные ссылки на проект: сайты и кабинеты открываются без заглушки',
  contracts: 'Договоры Оператора и реестр подписей — подтверждения для споров',
  clients: 'Карточки клиентов: договоры, переписка по спорам и история смены ФИО',
  lawyers: 'Полные тексты трёх договоров Оператора с копированием для юриста',
};

/** Название вкладки: для сотрудника первый раздел — «Мой кабинет» */
const tabLabel = (id: TabId, roles: string[], chief = false): string => {
  if (id === 'overview') return chief ? 'Хаб' : 'Мой кабинет';
  const t = TABS.find((x) => x.id === id);
  return t ? t.label : '';
};

const ROLE_LABEL: Record<string, string> = {
  overview: 'Обзор',
  requests: 'Заявки',
  tasks: 'Задачи',
  finance: 'Финансы',
  feedback: 'Отзывы',
  catalog: 'Каталог',
  masters: 'Мастера',
  mirror: 'Зеркало',
  team: 'Команда',
  chief: 'Кабинет руководителя',
};

type CatalogService = { category: string; name: string; desc: string; price: string; time: string; image: string; deleted?: boolean; isNew?: boolean };
type ClientCardData = { name: string; desc: string; price: string; time: string; image: string; category?: string };
type HomeItem = { name: string; desc: string; price: string; domain: string; brand: string; time: string; image: string };
type ServiceEdit = { desc?: string; price?: string; time?: string; image?: string; order?: string[]; new?: boolean; deleted?: boolean };
type CatalogData = {
  domains: Record<string, CatalogService[]>;
  edits: Record<string, Record<string, ServiceEdit>>;
};

const INPUT =
  'w-full bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2.5 text-[13px] outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 transition-all';

const DOMAIN_LABEL: Record<string, string> = {
  build: 'BroBuild', wash: 'BroWash', frame: 'BroFrame', move: 'BroMove',
  garden: 'BroGarden', verse: 'BroVerse', rent: 'BroRent',
};
const DOMAIN_ORDER = ['build', 'wash', 'frame', 'move', 'rent', 'garden', 'verse'];
const DOMAIN_BADGE: Record<string, string> = { master: 'Анкета мастера' };

const UNLOCK_DIR_LABEL: Record<string, string> = {
  cleaning: 'Химчистка', plumbing: 'Сантехника', electric: 'Электрика',
  repair: 'Стройка и ремонт', appliance: 'Ремонт техники', electronics: 'Гаджеты',
  moving: 'Переезды', rental: 'Аренда оборудования', garden: 'Сад и участок',
};

type MasterService = {
  id: string;
  created_at: string;
  master_id: string;
  master_name: string;
  title: string;
  description: string;
  price: number;
  price_variants?: string;
  work_types?: string[];
  photos?: string[];
  phone?: string;
  status: 'pending' | 'approved' | 'rejected' | 'paused' | string;
};

const MASTER_STATUS_LABEL: Record<string, string> = {
  pending: 'На модерации',
  approved: 'Одобрено',
  rejected: 'Отклонено',
  paused: 'Приостановлено',
};
const MASTER_STATUS_COLOR: Record<string, string> = {
  pending: 'bg-zinc-200 text-zinc-700',
  approved: 'bg-zinc-900 text-white',
  rejected: 'bg-white text-zinc-600 border border-zinc-200',
  paused: 'bg-zinc-100 text-zinc-500',
};

const ADMIN_STATUS_COLOR: Record<string, string> = {
  new: 'bg-zinc-900 text-white',
  review: 'bg-zinc-200 text-zinc-700',
  approved: 'bg-zinc-100 text-zinc-500',
  rejected: 'bg-white text-zinc-600 border border-zinc-200',
  accepted: 'bg-zinc-700 text-white',
  awaiting_payment: 'bg-amber-500 text-white',
  completed: 'bg-zinc-100 text-zinc-600',
};

const fileToDataUrl = (f: File): Promise<string | null> =>
  new Promise((res) => {
    const r = new FileReader();
    r.onload = () => res(typeof r.result === 'string' ? r.result : null);
    r.onerror = () => res(null);
    r.readAsDataURL(f);
  });

/** dataURL → публичный URL аватара (Storage avatars/<login>) */
const uploadAvatarData = async (data: string): Promise<{ url?: string; error?: string }> => {
  const r = await fetch('/api/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'avatar', data }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.path) return { error: d.error || 'Не удалось загрузить фото' };
  return { url: d.path };
};

const uploadAvatar = async (f: File): Promise<{ url?: string; error?: string }> => {
  const data = await fileToDataUrl(f);
  if (!data) return { error: 'Не удалось прочитать файл' };
  return uploadAvatarData(data);
};

/** Сохранить аватар в профиле (свой или чужой — по праву роли) */
const setAvatarFor = async (login: string, url: string): Promise<boolean> => {
  const r = await fetch('/api/admin/users', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login, action: 'set_avatar', avatar_url: url }),
  });
  return r.ok;
};

export default function AdminPage({ cabinet, chief = false }: { cabinet?: string; chief?: boolean } = {}) {
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [needSetup, setNeedSetup] = useState(false);
  const [smsRequired, setSmsRequired] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [smsSent, setSmsSent] = useState(false);
  const [smsAtt, setSmsAtt] = useState('');
  const [smsMasked, setSmsMasked] = useState('');
  const [smsCode, setSmsCode] = useState('');
  const [smsBusy, setSmsBusy] = useState(false);
  const [smsMsg, setSmsMsg] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [tab, setTab] = useState<TabId>('orders');
  const [lockedTab, setLockedTab] = useState<TabId | null>(null);
  const [showProfile, setShowProfile] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [cabinetLink, setCabinetLink] = useState<string | null>(null);
  const [setupAvatar, setSetupAvatar] = useState<string | null>(null);

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('c')?.trim().toLowerCase() || '';
    const c = cabinet || (/^[a-z0-9][a-z0-9-]{1,38}$/.test(fromUrl) ? fromUrl : '');
    if (!c) return;
    // Логин из URL/пропса кабинета: чтение URL только на клиенте, setState —
    // отложенным таймером, чтобы не каскадировать рендер в теле эффекта
    const t = window.setTimeout(() => {
      setCabinetLink(c);
      setLogin(c);
    }, 0);
    return () => window.clearTimeout(t);
  }, [cabinet]);

  useEffect(() => {
    fetch('/api/admin/session')
      .then(async (r) => {
        if (r.ok) {
          const d = await r.json().catch(() => null);
          if (d?.admin) {
            setSession(d.admin);
            const first = TABS.find((t) => !t.role || d.admin.roles.includes(t.role));
            if (first) setTab(first.id);
          }
          return;
        }
        // ВРЕМЕННО: открытый вход руководителя — войти сразу без пароля.
        // Личные кабинеты (/admin/xxx и ?c=) не трогаем — там вход своим паролем.
        const c = new URLSearchParams(window.location.search).get('c')?.trim() || '';
        if (cabinet || c || chief) return;
        const rr = await fetch('/api/admin/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ login: 'admin', password: '' }),
        }).catch(() => null);
        if (!rr?.ok) return;
        const g = await fetch('/api/admin/session').catch(() => null);
        const gg = g && g.ok ? await g.json().catch(() => null) : null;
        if (gg?.admin) {
          setSession(gg.admin);
          const first = TABS.find((t) => !t.role || gg.admin.roles.includes(t.role));
          if (first) setTab(first.id);
        }
      })
      .catch(() => {})
      .finally(() => setChecking(false));
  }, []);

  const useSmsFlow = forgotMode || (needSetup && smsRequired);

  const sendSmsCode = async () => {
    if (!login.trim() || smsBusy) return;
    setSmsBusy(true);
    setSmsMsg('');
    try {
      const r = await fetch('/api/admin/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sms_request', login }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setSmsMsg(d.error || 'Не удалось отправить код');
        return;
      }
      setSmsSent(true);
      setSmsAtt(d.att || '');
      setSmsMasked(d.phone_masked || '');
      setSmsMsg(
        d.sent === 'dev'
          ? 'Dev-режим: код записан в консоль сервера'
          : `Код отправлен на ${d.phone_masked}`
      );
    } catch {
      setSmsMsg('Нет связи с сервером');
    } finally {
      setSmsBusy(false);
    }
  };

  const submitAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!login.trim() || authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      const res = await fetch('/api/admin/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          useSmsFlow
            ? {
                action: 'sms_verify',
                login,
                code: smsCode,
                new_password: newPassword,
                att: smsAtt,
                ...(setupAvatar ? { avatar: setupAvatar } : {}),
              }
            : needSetup
              ? { login, new_password: newPassword, ...(setupAvatar ? { avatar: setupAvatar } : {}) }
              : { login, password }
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data?.need_setup) {
          setNeedSetup(true);
          setSmsRequired(!!data.sms_required);
        } else setAuthError(data?.error || 'Ошибка входа');
        return;
      }
      const s = await fetch('/api/admin/session');
      if (s.ok) {
        const d = await s.json().catch(() => null);
        if (d?.admin) {
          setSession(d.admin);
          const first = TABS.find((t) => !t.role || d.admin.roles.includes(t.role));
          if (first) setTab(first.id);
        }
      }
      setPassword('');
      setNewPassword('');
      setNeedSetup(false);
      setSmsRequired(false);
      setForgotMode(false);
      setSmsSent(false);
      setSmsAtt('');
      setSmsCode('');
      setSmsMsg('');
      setSetupAvatar(null);
    } catch {
      setAuthError('Нет связи с сервером');
    } finally {
      setAuthBusy(false);
    }
  };

  const logout = async () => {
    await fetch('/api/admin/session', { method: 'DELETE' }).catch(() => {});
    setSession(null);
    setLogin('');
    setPassword('');
    setNeedSetup(false);
    setSmsRequired(false);
    setForgotMode(false);
    setSmsSent(false);
    setSmsAtt('');
    setSmsCode('');
    setSmsMsg('');
    setShowProfile(false);
  };

  if (checking) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-[#F2F2F7]">
        <Loader2 size={26} className="animate-spin text-zinc-600" />
      </div>
    );
  }

  if (!session) {
    // Гость на /chief — только форма входа: кабинет руководителя без руководителя недоступен
    return (
      <div className="min-h-[100dvh] flex items-center justify-center px-4 bg-[#F2F2F7]">
        <form
          onSubmit={submitAuth}
          className="w-full max-w-[360px] bg-white rounded-[24px] p-6 shadow-[0_4px_20px_rgba(0,0,0,0.04)]"
        >
          {cabinetLink && (
            <div className="flex items-center gap-3 mb-4 bg-zinc-50 rounded-2xl p-3">
              <span className="w-10 h-10 rounded-xl bg-zinc-900 text-white text-[15px] font-black flex items-center justify-center shrink-0">
                {cabinetLink.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p className="text-[11px] text-zinc-600">Кабинет сотрудника</p>
                <p className="text-[13px] font-bold text-zinc-900 truncate">@{cabinetLink}</p>
              </div>
            </div>
          )}
          <div className="w-12 h-12 rounded-2xl bg-zinc-900 flex items-center justify-center mb-4">
            <Lock size={20} className="text-white" />
          </div>
          <h1 className="text-lg font-bold text-zinc-900 mb-1">{chief ? 'Кабинет руководителя' : 'BroVerse Админ'}</h1>
          <p className="text-[12px] text-zinc-600 mb-4">
            {forgotMode
              ? 'Введите логин и получите код из SMS для смены пароля.'
              : needSetup
                ? smsRequired
                  ? 'Пароль ещё не задан — подтвердите вход кодом из SMS и придумайте пароль.'
                  : 'Пароль ещё не задан — придумайте свой (от 6 символов)'
                : chief
                  ? 'Вход только для руководителя и сотрудников, с которыми поделились кабинетом.'
                  : 'Вход для сотрудников. Пароль создаётся при первом входе.'}
          </p>
          <input
            type="text"
            autoCapitalize="none"
            value={login}
            onChange={(e) => setLogin(e.target.value)}
            placeholder="Логин"
            className={INPUT}
            autoFocus={!cabinetLink}
          />
          {(useSmsFlow || needSetup) && (
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Новый пароль (от 6 символов)"
              className={`${INPUT} mt-2`}
              autoFocus={!!cabinetLink}
            />
          )}
          {!useSmsFlow && !needSetup && (
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Пароль"
              className={`${INPUT} mt-2`}
              autoFocus={!!cabinetLink}
            />
          )}
          {useSmsFlow && (
            <div className="mt-2">
              {!smsSent ? (
                <button
                  type="button"
                  onClick={sendSmsCode}
                  disabled={smsBusy || !login.trim()}
                  className="w-full py-2.5 rounded-xl bg-zinc-100 border border-zinc-200 text-zinc-800 text-[12px] font-bold active:scale-[0.98] transition-transform disabled:opacity-40"
                >
                  {smsBusy ? '…' : 'Получить код из SMS'}
                </button>
              ) : (
                <>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={smsCode}
                    onChange={(e) => setSmsCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Код из SMS (6 цифр)"
                    className={INPUT}
                  />
                  <button
                    type="button"
                    onClick={sendSmsCode}
                    disabled={smsBusy}
                    className="mt-1.5 text-[11px] font-semibold text-zinc-500 underline disabled:opacity-40"
                  >
                    Отправить код ещё раз
                  </button>
                </>
              )}
              {smsMsg && <p className="text-[11px] text-zinc-600 font-semibold mt-1.5">{smsMsg}</p>}
            </div>
          )}
          {needSetup && (
            <label className="mt-2 flex items-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 text-[12px] font-semibold text-zinc-600 cursor-pointer active:scale-[0.99] transition-transform">
              {setupAvatar ? '✓ Фото добавлено — заменить' : '＋ Добавить фото профиля (необязательно)'}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  const data = await fileToDataUrl(f);
                  if (data) setSetupAvatar(data);
                }}
              />
              {setupAvatar && <img src={setupAvatar} alt="" className="w-8 h-8 rounded-full object-cover ml-auto" />}
            </label>
          )}
          {authError && <p className="text-[11px] text-zinc-800 font-semibold mt-2">{authError}</p>}
          <button
            type="submit"
            disabled={authBusy || (useSmsFlow && (!smsSent || smsCode.length !== 6 || newPassword.length < 6))}
            className="w-full mt-4 py-3 rounded-2xl bg-zinc-900 text-white text-sm font-bold active:scale-[0.98] transition-transform disabled:opacity-50"
          >
            {authBusy ? '…' : needSetup ? 'Создать пароль и войти' : forgotMode ? 'Сменить пароль и войти' : 'Войти'}
          </button>
          {!needSetup && (
            <button
              type="button"
              onClick={() => {
                setForgotMode((v) => !v);
                setSmsSent(false);
                setSmsCode('');
                setSmsMsg('');
                setAuthError('');
                setPassword('');
                setNewPassword('');
              }}
              className="w-full mt-2 text-[11px] font-semibold text-zinc-500 underline"
            >
              {forgotMode ? 'Вернуться ко входу по паролю' : 'Забыли пароль?'}
            </button>
          )}
        </form>
      </div>
    );
  }

  // Кабинет руководителя: вход только для руководителя (admin) и тех, с кем он поделился (роль chief)
  if (chief && !hasChiefAccess(session)) {
    return (
      <div className="min-h-[100dvh] bg-[#F2F2F7] flex items-center justify-center px-4">
        <div className="w-full max-w-[360px] bg-white rounded-[28px] p-6 text-center shadow-[0_4px_20px_rgba(0,0,0,0.04)]">
          <div className="w-12 h-12 rounded-2xl bg-zinc-100 flex items-center justify-center mx-auto mb-4">
            <Lock size={20} className="text-zinc-500" />
          </div>
          <h1 className="text-lg font-bold text-zinc-900 mb-1">Доступ ограничен</h1>
          <p className="text-[12px] text-zinc-600 mb-1">
            Кабинет руководителя проекта — только для руководителя.
          </p>
          <p className="text-[12px] text-zinc-500 mb-5">
            Если руководитель поделился с вами кабинетом — войдите под своим логином.
            Сейчас вы вошли как {session.display_name || session.login}.
          </p>
          <div className="space-y-2">
            <Link
              href="/admin"
              className="block w-full py-3 rounded-2xl bg-zinc-900 text-white text-sm font-bold active:scale-[0.98] transition-transform"
            >
              Перейти в мой кабинет
            </Link>
            <button
              type="button"
              onClick={logout}
              className="w-full py-3 rounded-2xl bg-zinc-100 text-zinc-700 text-sm font-bold active:scale-[0.98] transition-transform"
            >
              Выйти
            </button>
          </div>
        </div>
      </div>
    );
  }

  const canSee = (t: (typeof TABS)[number]) => {
    if (CHIEF_ONLY.includes(t.id) && !chief) return false;
    return !t.role || session.roles.includes(t.role);
  };
  const visibleTabs = TABS; // все разделы видимы; закрытые — с замком

  return (
    <ContractStaffGate
      login={session.login}
      displayName={session.display_name || session.login}
      onLogout={logout}
    >
    <div className="min-h-[100dvh] bg-[#F2F2F7]" style={{ fontFamily: onest.style.fontFamily }}>
      <header className="sticky top-0 z-10 bg-white/70 backdrop-blur-xl border-b border-white/20 shadow-[0_4px_20px_rgba(0,0,0,0.04)]">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {tab !== 'overview' && (
              <button
                type="button"
                onClick={() => { setLockedTab(null); setTab('overview'); }}
                className="w-8 h-8 rounded-lg bg-zinc-100 hover:bg-zinc-200 flex items-center justify-center text-zinc-700 transition-colors active:scale-95 shrink-0"
                title="Назад — к кабинету"
              >
                <ArrowLeft size={16} />
              </button>
            )}
            <div className="w-8 h-8 rounded-lg bg-zinc-900 flex items-center justify-center overflow-hidden shrink-0">
              {session.avatar_url ? (
                <img src={session.avatar_url} alt="" className="w-full h-full object-cover" />
              ) : (
                <ShieldCheck size={15} className="text-white" />
              )}
            </div>
            <div className={chief ? 'cursor-pointer active:opacity-70 transition-opacity' : undefined} onClick={chief ? () => setShowProfile(true) : undefined} title={chief ? 'Профиль и выход' : undefined}>
              <h1 className="text-[14px] font-bold text-zinc-900 leading-tight">{chief ? 'Кабинет руководителя проекта' : 'BroVerse Админ'}</h1>
              <p className="text-[10px] text-zinc-600">{chief ? (session.display_name === 'Администратор' ? 'Руководитель проекта' : (session.display_name || session.login)) : `Администратор: ${session.display_name || session.login}`}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => { setTab('chat'); setLockedTab(null); }}
              className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors ${tab === 'chat' && !lockedTab ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'}`}
              title={session.roles.includes('team') ? 'Чаты сотрудников' : 'Чат с руководителем'}
            >
              <MessageSquare size={15} />
            </button>
            {!chief && (
              <button
                type="button"
                onClick={() => setShowProfile(true)}
                className="flex items-center gap-1.5 bg-zinc-100 hover:bg-zinc-200 rounded-full pl-3 pr-2 py-1.5 transition-colors"
              >
                <span className="text-[11px] font-bold text-zinc-700 max-w-[110px] truncate">
                  {session.display_name || session.login}
                </span>
                <span className="w-6 h-6 rounded-full bg-zinc-900 flex items-center justify-center">
                  <User size={12} className="text-white" />
                </span>
              </button>
            )}
          </div>
        </div>
        <div className="max-w-2xl mx-auto px-4 pb-3">
          <div className="flex items-center gap-1 bg-zinc-100 rounded-full p-1 overflow-x-auto">
            {visibleTabs.filter((t) => t.id === 'overview').map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => { setLockedTab(null); setTab(t.id); }}
                className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold transition-colors whitespace-nowrap inline-flex items-center gap-1 ${!lockedTab && tab === t.id ? 'bg-white shadow-sm text-zinc-900' : 'text-zinc-500'}`}
              >
                {tabLabel(t.id, session.roles, chief)}
              </button>
            ))}
            {TAB_GROUPS.map((g) => (
              <span key={g.label} className="flex items-center gap-1 shrink-0">
                <span className="px-1 text-[9px] font-black uppercase tracking-wider text-zinc-400 select-none">{g.label}</span>
                {g.ids.map((id) => {
                  const t = visibleTabs.find((x) => x.id === id);
                  if (!t) return null;
                  const locked = !canSee(t);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        if (locked) { setLockedTab(t.id); }
                        else { setLockedTab(null); setTab(t.id); }
                      }}
                      className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-bold transition-colors whitespace-nowrap inline-flex items-center gap-1 ${!locked && tab === t.id && !lockedTab ? 'bg-white shadow-sm text-zinc-900' : locked ? 'text-zinc-500' : 'text-zinc-500'}`}
                    >
                      {locked && <Lock size={10} />}
                      {tabLabel(t.id, session.roles, chief)}
                    </button>
                  );
                })}
              </span>
            ))}
          </div>
          <p className="mt-1.5 px-1.5 text-[10px] leading-snug text-zinc-500">
            {TAB_DESC[lockedTab || tab]}
          </p>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 py-5">
        {lockedTab ? (
          <LockedSection
            label={tabLabel(lockedTab, session.roles, chief)}
            onBack={() => setLockedTab(null)}
            onAsk={async () => {
              const label = tabLabel(lockedTab, session.roles, chief);
              await fetch('/api/admin/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: `Прошу открыть раздел «${label}» 🙏` }),
              }).catch(() => {});
              setLockedTab(null);
              setTab('chat');
            }}
          />
        ) : tab === 'overview' ? (chief ? <OverviewTab session={session} onOpenTab={setTab} /> : <MyCabinetTab session={session} onOpenTab={setTab} onAskLocked={setLockedTab} onEditProfile={() => setShowProfile(true)} onOpenSupport={() => setSupportOpen(true)} chief={chief} />        ) : tab === 'orders' ? <OrdersTab session={session} onOpenTab={setTab} /> : tab === 'map' ? <OrdersMap chief={chief} /> : tab === 'chat' ? <ChatTab session={session} /> : tab === 'tasks' ? <TasksTab /> : tab === 'promos' ? <PromosTab /> : tab === 'finance' ? <FinanceTab /> : tab === 'masters' ? <MastersTab /> : tab === 'feedback' ? <FeedbackTab /> : tab === 'catalog' ? <CatalogTab /> : tab === 'mirror' ? <MirrorTab /> : tab === 'hints' ? <HintsTab /> : tab === 'lessons' ? <LessonsTab /> : tab === 'regions' ? <RegionsTab /> : tab === 'team' ? <TeamTab session={session} /> : tab === 'links' ? <LinksTab /> : tab === 'contracts' ? <ContractsTab /> : tab === 'clients' ? <ClientsTab /> : tab === 'lawyers' ? <LawyersTab /> : <AuditTab />}
      </main>

      <SupportChat open={supportOpen} onClose={() => setSupportOpen(false)} session={session} />

      {showProfile && (
        <ProfilePanel session={session} onClose={() => setShowProfile(false)} onLogout={logout} onAvatar={(url) => setSession((s) => (s ? { ...s, avatar_url: url } : s))} onName={(n) => setSession((s) => (s ? { ...s, display_name: n } : s))} />
      )}
    </div>
    </ContractStaffGate>
  );
}

/* ────────────────────────── ЗАЯВКИ (модерация) ────────────────────────── */

/** Нижний tab-bar: статусы с счётчиками, набор зависит от ролей сотрудника */
function statusFiltersFor(session: Session): { id: 'all' | RequestStatus; label: string }[] {
  const roles = session.roles || [];
  const full = session.login === 'admin' || roles.includes('chief');
  const finance = full || roles.includes('finance');
  const overview = full || roles.includes('overview');
  const filters: { id: 'all' | RequestStatus; label: string }[] = [
    { id: 'all', label: 'Все' },
    { id: 'new', label: 'Новые' },
    { id: 'review', label: 'Рассмотрение' },
  ];
  if (overview) filters.push({ id: 'accepted', label: 'В работе' });
  filters.push({ id: 'approved', label: 'Одобренные' });
  if (finance) {
    filters.push({ id: 'awaiting_payment', label: 'К оплате' });
    filters.push({ id: 'completed', label: 'Выполненные' });
  }
  filters.push({ id: 'rejected', label: 'Отклонённые' });
  return filters;
}

function OrdersTab({ session, onOpenTab }: { session: Session; onOpenTab?: (id: TabId) => void }) {
  const [orders, setOrders] = useState<ServiceRequest[] | null>(null);
  const [filter, setFilter] = useState<'all' | RequestStatus>('all');
  const [domainFilter, setDomainFilter] = useState<string>('all');
  const [period, setPeriod] = useState<'all' | 'today' | '7' | '30'>('all');
  const [query, setQuery] = useState('');
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [view, setView] = useState<'map' | 'list'>('map');
  // Одобрение: подсказка, что заявка ушла на карту мастеров (ссылка на вкладку «Карта»)
  const [approvedHint, setApprovedHint] = useState<string | null>(null);
  // Чат по заявке: руководитель видит переписку клиент↔мастер (order_chats.json)
  const [chatFor, setChatFor] = useState<string | null>(null);
  const [chatMsgs, setChatMsgs] = useState<{ id: string; from: string; text: string; at: string }[] | null>(null);
  const [chatBusy, setChatBusy] = useState(false);
  // Непрочитанные входящие: новые заявки, которые сотрудник ещё не открывал.
  // Очередь хранится per-login в localStorage — видна «сама», сверху списка, оранжевым.
  const seenKey = `bv_admin_seen_requests:${session.login}`;
  const [seen, setSeen] = useState<Record<string, number>>({});

  useEffect(() => {
    // localStorage читаем только на клиенте — загрузку откладываем таймером
    const t = window.setTimeout(() => {
      try {
        const raw = localStorage.getItem(seenKey);
        setSeen(raw ? (JSON.parse(raw) as Record<string, number>) : {});
      } catch {
        setSeen({});
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [seenKey]);

  const markSeen = (id: string) => {
    setSeen((prev) => {
      if (prev[id]) return prev;
      const next = { ...prev, [id]: Date.now() };
      const keys = Object.keys(next);
      if (keys.length > 600) {
        keys.sort((a, b) => next[a] - next[b]).slice(0, keys.length - 600).forEach((k) => { delete next[k]; });
      }
      try { localStorage.setItem(seenKey, JSON.stringify(next)); } catch { /* приватный режим */ }
      return next;
    });
  };

  const toggleChat = async (id: string) => {
    if (chatFor === id) { setChatFor(null); setChatMsgs(null); return; }
    setChatFor(id);
    setChatMsgs(null);
    setChatBusy(true);
    try {
      const res = await fetch(`/api/order-chat?order_id=${encodeURIComponent(id)}`, { cache: 'no-store' });
      const data = await res.json().catch(() => null);
      setChatMsgs(Array.isArray(data?.messages) ? data.messages : []);
    } catch {
      setChatMsgs([]);
    }
    setChatBusy(false);
  };

  const load = useCallback(async () => {
    setOrders(await listServiceRequests());
  }, []);

  useEffect(() => { queueMicrotask(load); }, [load]);

  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) load(); }, 30000);
    const onVis = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, [load]);

  const act = async (o: ServiceRequest, action: 'approved' | 'rejected') => {
    let comment = '';
    if (action === 'rejected') {
      const reason = window.prompt('Причина отклонения (видна мастеру):');
      if (reason === null) return;
      comment = reason.trim();
      if (!comment) return;
    }
    setBusyId(o.id);
    await fetch('/api/admin/requests', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: o.id, status: action, section: 'orders', ...(comment ? { comment } : {}) }),
    }).catch(() => {});
    const meta = o.metadata;
    if (action === 'approved' && meta?.unlock_direction && meta.master_id) {
      await unlockDirectionForMaster(meta.master_id, meta.unlock_direction, meta.master_name);
    }
    if (action === 'approved') setApprovedHint(o.service_name || 'Заявка');
    await load();
    setBusyId(null);
  };

  const actBulk = async (action: 'approved' | 'rejected') => {
    const targets = (orders || []).filter((o) => selected.has(o.id));
    if (targets.length === 0 || bulkBusy) return;
    let comment = '';
    if (action === 'rejected') {
      const reason = window.prompt(`Причина отклонения (видна мастерам, ${targets.length} шт.):`);
      if (reason === null) return;
      comment = reason.trim();
      if (!comment) return;
    }
    setBulkBusy(true);
    for (const o of targets) {
      await fetch('/api/admin/requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: o.id, status: action, section: 'orders', ...(comment ? { comment } : {}) }),
      }).catch(() => {});
      const meta = o.metadata;
      if (action === 'approved' && meta?.unlock_direction && meta.master_id) {
        await unlockDirectionForMaster(meta.master_id, meta.unlock_direction, meta.master_name);
      }
    }
    setSelected(new Set());
    setSelectMode(false);
    if (action === 'approved') setApprovedHint(`${targets.length} заявок`);
    await load();
    setBulkBusy(false);
  };

  const toggleSelected = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const orderDomain = (o: ServiceRequest): string => o.metadata?.domain || '—';

  const visible = useMemo(() => {
    if (!orders) return [];
    // Только клиентские заказы — анкеты мастеров модерируются в «Мастера»
    let list = orders.filter(isRealOrder);
    if (filter !== 'all') list = list.filter((o) => o.status === filter);
    if (domainFilter !== 'all') list = list.filter((o) => orderDomain(o) === domainFilter);
    if (period !== 'all') {
      const now = new Date();
      const start = new Date(
        period === 'today'
          ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
          : now.getTime() - Number(period) * 24 * 3600 * 1000
      );
      list = list.filter((o) => new Date(o.created_at).getTime() >= start.getTime());
    }
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter((o) => {
        const m = o.metadata || {};
        const hay = [o.service_name, o.client_phone, o.client_name, o.address, m.master_name, m.master_phone, m.description]
          .filter(Boolean).join(' ').toLowerCase();
        return hay.includes(q);
      });
    }
    // Очередь входящих: непрочитанные новые → сверху, затем прочитанные,
    // затем «На рассмотрении», остальные; внутри группы — свежие сверху.
    const rank = (o: ServiceRequest) =>
      o.status === 'new' ? (seen[o.id] ? 1 : 0) : o.status === 'review' ? 2 : 3;
    return [...list].sort(
      (a, b) => rank(a) - rank(b) || new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }, [orders, filter, domainFilter, period, query, seen]);

  /** Карта заявок: только модерация (new/review/rejected) — approved уходит на карту мастеров */
  const mapVisible = useMemo(
    () => visible.filter((o) => o.status === 'new' || o.status === 'review' || o.status === 'rejected'),
    [visible],
  );

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: 0 };
    (orders || []).filter(isRealOrder).forEach((o) => { c.all += 1; c[o.status] = (c[o.status] || 0) + 1; });
    return c;
  }, [orders]);

  const domains = useMemo(() => {
    const set = new Set<string>();
    (orders || []).filter(isRealOrder).forEach((o) => set.add(orderDomain(o)));
    return Array.from(set).sort();
  }, [orders]);

  if (!orders) {
    return <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-zinc-400" /></div>;
  }

  const filters = statusFiltersFor(session);

  return (
    <div className="font-sans pb-24">
      {approvedHint && (
        <div className="mb-3 flex items-center gap-2 rounded-2xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5">
          <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
          <p className="flex-1 min-w-0 text-[11.5px] text-emerald-900 font-semibold leading-snug">
            «{approvedHint}» {approvedHint.endsWith('заявок') ? 'одобрены' : 'одобрена'} — заявка ушла на карту мастеров.
          </p>
          <button
            type="button"
            onClick={() => { setApprovedHint(null); onOpenTab?.('map'); }}
            className="shrink-0 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold active:scale-95 transition-transform"
          >
            Открыть карту
          </button>
          <button
            type="button"
            onClick={() => setApprovedHint(null)}
            aria-label="Скрыть подсказку"
            className="shrink-0 p-1 rounded-full text-emerald-700 active:scale-90 transition-transform"
          >
            <X size={14} />
          </button>
        </div>
      )}
      {/* Переключатель Карта / Список */}
      <div className="flex gap-1.5 mb-3 p-1 bg-zinc-100 rounded-2xl">
        {([['map', 'Карта', MapPin], ['list', 'Список', ListTodo]] as const).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setView(id)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-[12px] font-bold transition-colors ${view === id ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500'}`}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      {domains.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto pb-3 -mx-1 px-1">
          <button
            type="button"
            onClick={() => setDomainFilter('all')}
            className={`shrink-0 px-3 py-1.5 rounded-full text-[10px] font-bold transition-colors ${domainFilter === 'all' ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-400 shadow-sm'}`}
          >
            Все сайты
          </button>
          {domains.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDomainFilter(d)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-[10px] font-bold transition-colors ${domainFilter === d ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-400 shadow-sm'}`}
            >
              {d}
            </button>
          ))}
        </div>
      )}

      {/* Поиск + период + массовый выбор (список) */}
      <div className="flex gap-1.5 mb-2">
        <div className="relative flex-1 min-w-0">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск: телефон, имя, услуга, адрес"
            className={`${INPUT} pl-8`}
          />
        </div>
        {view === 'list' && (
          <button
            type="button"
            onClick={() => { setSelectMode((v) => !v); setSelected(new Set()); }}
            className={`shrink-0 px-3 rounded-xl text-[11px] font-bold transition-colors ${selectMode ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-500 shadow-sm'}`}
          >
            {selectMode ? 'Отмена' : 'Выбрать'}
          </button>
        )}
      </div>
      {view === 'list' && (
        <div className="flex gap-1.5 overflow-x-auto pb-3 -mx-1 px-1">
          {([['all', 'Весь период'], ['today', 'Сегодня'], ['7', '7 дней'], ['30', '30 дней']] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setPeriod(id)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-[10px] font-bold transition-colors ${period === id ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-400 shadow-sm'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {view === 'map' ? (
        <RequestsMap
          orders={mapVisible}
          busyId={busyId}
          onAct={act}
          onReload={load}
          hiddenCount={Math.max(0, visible.length - mapVisible.length)}
        />
      ) : (
        <>
          {visible.length === 0 && (
            <div className="bg-white rounded-[20px] p-8 text-center shadow-sm">
              <Package size={28} className="text-zinc-300 mx-auto mb-2" />
              <p className="text-[13px] text-zinc-400">Заявок пока нет</p>
            </div>
          )}

          <div className="space-y-3">
            {visible.map((o) => {
              const meta = o.metadata || {};
              const priceNum = orderPayPrice(o);
              const price = priceNum !== null ? String(priceNum) : '';
              const unseen = o.status === 'new' && !seen[o.id];
              return (
                <div
                  key={o.id}
                  onClickCapture={() => { if (o.status === 'new') markSeen(o.id); }}
                  onClick={selectMode ? () => toggleSelected(o.id) : undefined}
                  className={`${unseen ? 'bg-orange-50 border-l-4 border-l-orange-500 ring-1 ring-orange-200' : 'bg-white'} rounded-[20px] p-4 shadow-sm transition-shadow ${selectMode ? 'cursor-pointer' : ''} ${selected.has(o.id) ? 'ring-2 ring-zinc-900' : ''}`}
                >
                  {selectMode && (
                    <div className="flex items-center gap-2 mb-2 pb-2 border-b border-zinc-100">
                      {selected.has(o.id) ? <CheckSquare size={16} className="text-zinc-900" /> : <Square size={16} className="text-zinc-300" />}
                      <span className="text-[11px] font-bold text-zinc-500">{selected.has(o.id) ? 'Выбрано' : 'Отметить заявку'}</span>
                    </div>
                  )}
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      <p className="text-[13px] font-bold text-zinc-900 leading-tight">{o.service_name}</p>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        {new Date(o.created_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })}
                        {meta.domain ? ` · ${DOMAIN_BADGE[meta.domain] || meta.domain}` : ''}
                      </p>
                      {meta.unlock_direction && (
                        <span className="mt-1 inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-2 py-0.5 text-[10px] font-bold text-white">
                          <Lock size={10} />
                          {meta.unlock_type === 'brocare' ? 'BroCare-сертификация' : 'Открытие направления'}
                          · {UNLOCK_DIR_LABEL[meta.unlock_direction] || meta.unlock_direction}
                        </span>
                      )}
                      {meta.rating_penalty && (
                        <span
                          className="mt-1 ml-1 inline-flex items-center gap-1 rounded-lg bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-600"
                          title="Мастер отменил взятый заказ — штраф фиксируется в статистике руководителя"
                        >
                          <TriangleAlert size={10} />
                          Штраф рейтинга{meta.cancel_reason ? ` · ${meta.cancel_reason}` : ''}
                        </span>
                      )}
                    </div>
                    <span className={`shrink-0 px-2 py-1 rounded-lg text-[10px] font-bold ${unseen ? 'bg-orange-500 text-white' : ADMIN_STATUS_COLOR[o.status] || 'bg-zinc-100 text-zinc-500'}`}>
                      {unseen && <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-white animate-pulse align-middle" />}
                      {STATUS_LABEL[o.status] || o.status}
                    </span>
                  </div>

                  <div className="space-y-1 mb-3">
                    <Row label="📞 Телефон" value={o.client_phone || '—'} />
                    {meta.master_id && (
                      <Row label="🎯 Направлено мастеру" value={`${meta.master_name || '—'}${meta.master_phone ? ` · ${meta.master_phone}` : ''}`} />
                    )}
                    {o.client_name && <Row label="👤 Имя" value={o.client_name} />}
                    {meta.city && <Row label="🏙 Город" value={String(meta.city)} />}
                    {o.address && <Row label="📍 Адрес" value={o.address} />}
                    {price && (
                      <Row
                        label={o.status === 'awaiting_payment' ? '💳 К оплате' : '💰 Цена'}
                        value={`${price} ₽${meta.price_adjusted && o.status === 'awaiting_payment' ? ' (скорректирована мастером)' : ''}`}
                      />
                    )}
                    {typeof meta.master_price === 'number' && meta.master_price > 0 && (
                      <Row
                        label="🎯 Цена мастера"
                        value={`${meta.master_price.toLocaleString('ru-RU')} ₽${meta.price_agreed ? ' · клиент согласен' : ' · ждём согласия клиента'}`}
                      />
                    )}
                    {o.status === 'awaiting_payment' && meta.master_requisites && (
                      <Row
                        label="🏦 Реквизиты мастера"
                        value={[meta.master_requisites.card && `карта ${meta.master_requisites.card}`, meta.master_requisites.sbp && `СБП ${meta.master_requisites.sbp}`].filter(Boolean).join(' · ') || '—'}
                      />
                    )}
                    {meta.master_rating !== undefined && meta.master_rating !== null && (
                      <Row label="⭐ Рейтинг мастера" value={`${meta.master_rating} / 5`} />
                    )}
                    {meta.unlock_equipment && <Row label="🧰 Оборудование" value={meta.unlock_equipment} />}
                    {meta.unlock_score !== undefined && <Row label="📝 Тест BroCare" value={`${meta.unlock_score} / 5`} />}
                    {meta.description && <Row label="📝 Описание" value={meta.description} />}
                    {meta.comment && <Row label="💬 Комментарий" value={meta.comment} />}
                    {meta.decline_reason && <Row label="🚫 Причина отклонения" value={meta.decline_reason} />}
                    {(() => {
                      const photos = Array.isArray(meta.photos) && meta.photos.length > 0
                        ? meta.photos
                        : Array.isArray(meta.client_photos) && meta.client_photos.length > 0
                          ? meta.client_photos
                          : meta.photo ? [meta.photo] : [];
                      if (photos.length === 0) return null;
                      return (
                        <div className="pt-1 grid grid-cols-2 gap-1.5">
                          {photos.slice(0, 6).map((src, i) => (
                            <a key={`${i}-${src.slice(0, 16)}`} href={src} target="_blank" rel="noreferrer">
                              <img src={src} alt={`Фото заявки ${i + 1}`} className="w-full max-h-48 object-cover rounded-xl" />
                            </a>
                          ))}
                        </div>
                      );
                    })()}
                  </div>

                  {!selectMode && (
                  <>
                  <div className="flex gap-2">
                    {o.status !== 'approved' && (
                      <button
                        type="button"
                        disabled={busyId === o.id}
                        onClick={() => act(o, 'approved')}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold active:scale-[0.98] transition-transform disabled:opacity-40"
                      >
                        {busyId === o.id ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />} Одобрить
                      </button>
                    )}
                    {o.status !== 'rejected' && (
                      <button
                        type="button"
                        disabled={busyId === o.id}
                        onClick={() => act(o, 'rejected')}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white text-zinc-500 border border-zinc-200 text-[12px] font-bold active:scale-[0.98] transition-transform disabled:opacity-40"
                      >
                        <XCircle size={13} /> Отклонить
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void toggleChat(o.id)}
                      className={`shrink-0 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border text-[12px] font-bold active:scale-[0.98] transition-transform ${chatFor === o.id ? 'bg-zinc-900 text-white border-zinc-900' : 'bg-white text-zinc-500 border-zinc-200'}`}
                    >
                      <MessageSquare size={13} /> Чат
                    </button>
                  </div>

                  {/* Переписка по заявке — руководитель видит историю диалога */}
                  {chatFor === o.id && (
                    <div className="mt-2 rounded-xl border border-zinc-100 bg-zinc-50 p-2.5 space-y-1.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Чат по заявке{chatMsgs && !chatBusy ? ` · ${chatMsgs.length}` : ''}</p>
                      {chatBusy && (
                        <div className="flex items-center justify-center gap-2 py-3 text-[11px] text-zinc-400">
                          <Loader2 size={13} className="animate-spin" /> Загрузка…
                        </div>
                      )}
                      {!chatBusy && chatMsgs && chatMsgs.length === 0 && (
                        <p className="text-[11px] text-zinc-400 py-1">Сообщений пока нет</p>
                      )}
                      {!chatBusy && chatMsgs?.map((m) => (
                        <div key={m.id} className={`flex ${m.from === 'master' ? 'justify-end' : 'justify-start'}`}>
                          <div className={`max-w-[85%] px-2.5 py-1.5 rounded-xl text-[11px] leading-snug ${m.from === 'master' ? 'bg-zinc-900 text-white' : 'bg-white border border-zinc-200 text-zinc-700'}`}>
                            <p className="whitespace-pre-wrap break-words">{m.text}</p>
                            <p className={`text-[8px] mt-0.5 text-right ${m.from === 'master' ? 'text-white/60' : 'text-zinc-400'}`}>
                              {m.from === 'master' ? 'Мастер' : 'Клиент'} · {new Date(m.at).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  </>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Нижний tab-bar: статусы (по ролям) */}
      {!selectMode && (
        <div className="fixed bottom-0 inset-x-0 z-30 border-t border-zinc-200 bg-white/95 backdrop-blur-xl px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(0,0,0,0.06)]">
          <div className="max-w-2xl mx-auto flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`shrink-0 px-3 py-2 rounded-full text-[11px] font-bold transition-colors ${filter === f.id ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-500'}`}
              >
                {f.label}
                {counts[f.id] ? <span className={`ml-1 ${filter === f.id ? 'opacity-70' : 'text-zinc-400'}`}>· {counts[f.id]}</span> : null}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Панель массовых действий (список) */}
      {selectMode && (
        <div className="fixed bottom-0 inset-x-0 z-30 px-4 pb-4 pt-3 bg-white/95 backdrop-blur-xl border-t border-zinc-200 shadow-[0_-4px_20px_rgba(0,0,0,0.06)]">
          <div className="max-w-2xl mx-auto flex items-center gap-2">
            <span className="text-[11px] font-bold text-zinc-500 shrink-0">Выбрано: {selected.size}</span>
            <div className="flex-1" />
            <button
              type="button"
              disabled={bulkBusy || selected.size === 0}
              onClick={() => actBulk('rejected')}
              className="px-3.5 py-2.5 rounded-xl bg-white text-zinc-500 border border-zinc-200 text-[12px] font-bold active:scale-95 transition-transform disabled:opacity-40"
            >
              <XCircle size={13} className="inline mr-1" />Отклонить
            </button>
            <button
              type="button"
              disabled={bulkBusy || selected.size === 0}
              onClick={() => actBulk('approved')}
              className="px-3.5 py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold active:scale-95 transition-transform disabled:opacity-40"
            >
              {bulkBusy ? <Loader2 size={13} className="inline animate-spin mr-1" /> : <CheckCircle2 size={13} className="inline mr-1" />}
              Одобрить
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <p className="text-[12px] text-zinc-600">
      <span className="text-zinc-600">{label}: </span>
      <span className="font-semibold text-zinc-800">{value}</span>
    </p>
  );
}

/* ────────────────────────── МАСТЕРЫ (модерация услуг) ────────────────────────── */

function MastersTab() {
  const [list, setList] = useState<MasterService[]>([]);
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [ankety, setAnkety] = useState<ServiceRequest[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [res, reqs] = await Promise.all([
        fetch('/api/admin/master-services'),
        listServiceRequests().catch(() => [] as ServiceRequest[]),
      ]);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) setList(data);
      }
      setAnkety(reqs.filter(isMasterAnketa));
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => { queueMicrotask(load); }, [load]);

  // Зарегистрированные мастера без единой одобренной услуги — их не видно в «Наши мастера» хаба
  const withoutApproved = useMemo(() => {
    const byName = new Map<string, { approved: number; pending: number }>();
    for (const s of list) {
      const key = (s.master_name || s.master_id || '').trim().toLowerCase();
      const cur = byName.get(key) || { approved: 0, pending: 0 };
      if (s.status === 'approved') cur.approved += 1;
      else if (s.status === 'pending') cur.pending += 1;
      byName.set(key, cur);
    }
    return ankety
      .filter((a) => a.status !== 'rejected')
      .map((a) => {
        const key = (a.client_name || '').trim().toLowerCase();
        return { a, stat: byName.get(key) || { approved: 0, pending: 0 } };
      })
      .filter((x) => x.stat.approved === 0);
  }, [list, ankety]);

  const act = async (id: string, status: 'approved' | 'rejected') => {
    let comment = '';
    if (status === 'rejected') {
      const reason = window.prompt('Причина отклонения (видна мастеру):');
      if (reason === null) return;
      comment = reason.trim();
      if (!comment) return;
    }
    setBusyId(id);
    try {
      const res = await fetch('/api/admin/master-services', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status, ...(comment ? { comment } : {}) }),
      });
      if (res.ok) {
        setList(prev => prev.map(s => s.id === id ? { ...s, status } : s));
      }
    } catch {}
    setBusyId(null);
  };

  const visible = filter === 'all' ? list : list.filter(s => s.status === 'pending');

  return (
    <div>
      <div className="flex gap-1 mb-4 bg-zinc-100 rounded-full p-1 w-fit">
        {(['pending', 'all'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition-colors ${filter === f ? 'bg-white shadow-sm text-zinc-900' : 'text-zinc-500'}`}
          >
            {f === 'pending' ? `На модерации (${list.filter(s => s.status === 'pending').length})` : `Все (${list.length})`}
          </button>
        ))}
      </div>

      {!loading && withoutApproved.length > 0 && (
        <div className="mb-4 bg-amber-50 border border-amber-200 rounded-[20px] p-4">
          <p className="text-[12px] font-bold text-amber-800 flex items-center gap-1.5">
            <TriangleAlert size={13} /> Мастера без одобренных услуг — их не видно в «Наши мастера»
          </p>
          <div className="mt-2 space-y-1">
            {withoutApproved.map(({ a, stat }) => (
              <div key={a.id} className="flex items-center justify-between gap-2">
                <span className="text-[12px] text-amber-900">
                  {a.client_name || 'Без имени'}
                  <span className="text-amber-600"> · {a.metadata?.master_id || '—'}</span>
                </span>
                <span className={`text-[11px] font-bold ${stat.pending ? 'text-amber-700' : 'text-red-600'}`}>
                  {stat.pending ? `${stat.pending} на модерации` : 'услуг нет'}
                </span>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-amber-700 mt-2">
            В списке хаба карточка мастера появляется только после одобрения хотя бы одной его услуги.
          </p>
        </div>
      )}

      {loading && (
        <div className="bg-white rounded-[20px] p-8 text-center shadow-sm">
          <Loader2 size={22} className="text-zinc-500 mx-auto animate-spin" />
        </div>
      )}

      {!loading && visible.length === 0 && (
        <div className="bg-white rounded-[20px] p-8 text-center shadow-sm">
          <WrenchIcon />
          <p className="text-[13px] text-zinc-600 mt-2">Услуг мастеров на модерации нет</p>
        </div>
      )}

      <div className="space-y-3">
        {visible.map((s) => (
          <div key={s.id} className="bg-white rounded-[20px] p-4 shadow-sm">
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="min-w-0">
                <p className="text-[13px] font-bold text-zinc-900 leading-tight">{s.title}</p>
                <p className="text-[11px] text-zinc-600 mt-0.5">
                  {s.master_name || s.master_id}
                  {s.created_at ? ` · ${new Date(s.created_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })}` : ''}
                </p>
              </div>
              <span className={`shrink-0 px-2 py-1 rounded-lg text-[10px] font-bold ${MASTER_STATUS_COLOR[s.status] || 'bg-zinc-100 text-zinc-500'}`}>
                {MASTER_STATUS_LABEL[s.status] || s.status}
              </span>
            </div>

            <div className="space-y-1 mb-3">
              {s.price ? <Row label="💰 Цена" value={`${s.price.toLocaleString('ru-RU')} ₽`} /> : null}
              {s.price_variants && <Row label="📊 Варианты цен" value={s.price_variants} />}
              {s.phone && <Row label="📞 Телефон" value={s.phone} />}
              {s.description && <Row label="📝 Описание" value={s.description} />}
              {Array.isArray(s.photos) && s.photos[0] && (
                <div className="pt-1">
                  <img src={s.photos[0]} alt="Фото услуги" className="w-full max-h-48 object-cover rounded-xl" />
                </div>
              )}
            </div>

            <div className="flex gap-2">
              {s.status !== 'approved' && (
                <button
                  type="button"
                  disabled={busyId === s.id}
                  onClick={() => act(s.id, 'approved')}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold active:scale-[0.98] transition-transform disabled:opacity-40"
                >
                  {busyId === s.id ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />} Одобрить
                </button>
              )}
              {s.status !== 'rejected' && (
                <button
                  type="button"
                  disabled={busyId === s.id}
                  onClick={() => act(s.id, 'rejected')}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white text-zinc-500 border border-zinc-200 text-[12px] font-bold active:scale-[0.98] transition-transform disabled:opacity-40"
                >
                  <XCircle size={13} /> Отклонить
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function WrenchIcon() {
  return <Package size={28} className="text-zinc-500 mx-auto" />;
}

/* ────────────────────────── ОТЗЫВЫ ────────────────────────── */

function FeedbackTab() {
  const [orders, setOrders] = useState<ServiceRequest[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setOrders(await listServiceRequests());
  }, []);

  useEffect(() => { queueMicrotask(load); }, [load]);

  const withFeedback = useMemo(
    () => (orders || []).filter((o) => o.metadata?.feedback),
    [orders]
  );

  const toggleResolved = async (o: ServiceRequest) => {
    const fb = o.metadata?.feedback;
    if (!fb) return;
    setBusyId(o.id);
    try {
      await fetch('/api/admin/requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: o.id, section: 'feedback', feedback_resolved: !fb.resolved }),
      });
      await load();
    } finally {
      setBusyId(null);
    }
  };

  if (!orders) {
    return <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-zinc-600" /></div>;
  }

  if (withFeedback.length === 0) {
    return (
      <div className="bg-white rounded-[20px] p-8 text-center shadow-sm">
        <MessageSquare size={28} className="text-zinc-500 mx-auto mb-2" />
        <p className="text-[13px] text-zinc-600">Отзывов пока нет</p>
        <p className="text-[11px] text-zinc-500 mt-1">Клиенты оставляют их после связи со специалистом</p>
      </div>
    );
  }

  const openCount = withFeedback.filter((o) => !o.metadata?.feedback?.resolved).length;

  return (
    <div className="space-y-3">
      {openCount > 0 && (
        <p className="text-[11px] text-zinc-500 px-1">
          Без ответа: {openCount} из {withFeedback.length}. Отметьте «решено» после работы с клиентом.
        </p>
      )}
      {withFeedback.map((o) => {
        const fb = o.metadata!.feedback!;
        return (
          <div key={o.id} className="bg-white rounded-[20px] p-4 shadow-sm">
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="min-w-0">
                <p className="text-[13px] font-bold text-zinc-900 leading-tight">{o.service_name}</p>
                <p className="text-[11px] text-zinc-600 mt-0.5">
                  {new Date(fb.created_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })}
                  {o.metadata?.domain ? ` · ${DOMAIN_LABEL[o.metadata.domain] || o.metadata.domain}` : ''}
                </p>
              </div>
              <button
                type="button"
                disabled={busyId === o.id}
                onClick={() => toggleResolved(o)}
                className={`shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-50 ${
                  fb.resolved
                    ? 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
                    : 'bg-zinc-900 text-white hover:bg-zinc-800'
                }`}
              >
                {busyId === o.id ? '…' : fb.resolved ? 'Вернуть в работу' : 'Отметить решённым'}
              </button>
            </div>

            <div className="mb-2">
              <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold ${fb.resolved ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-500 border border-zinc-200'}`}>
                {fb.resolved ? '✓ Вопрос решён' : '✗ Вопрос не решён'}
              </span>
            </div>

            {fb.rating ? (
              <div className="flex gap-0.5 mb-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <Star key={n} size={14} className={n <= fb.rating! ? 'text-zinc-900 fill-zinc-900' : 'text-zinc-200'} />
                ))}
              </div>
            ) : null}

            {fb.comment && (
              <p className="text-[12px] text-zinc-600 bg-zinc-50 rounded-xl p-3 leading-relaxed">{fb.comment}</p>
            )}

            <p className="text-[11px] text-zinc-600 mt-2">
              📞 {o.client_phone || '—'}{o.client_name ? ` · ${o.client_name}` : ''}
            </p>
          </div>
        );
      })}
    </div>
  );
}

/* ────────────────────────── КАТАЛОГ (редактирование) ────────────────────────── */

function CatalogTab() {
  const [data, setData] = useState<CatalogData | null>(null);
  const [domain, setDomain] = useState<string>('build');
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState<ServiceEdit>({});

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/catalog');
    if (res.ok) setData(await res.json());
  }, []);

  useEffect(() => { queueMicrotask(load); }, [load]);

  const services = data?.domains?.[domain] || [];
  const edits = data?.edits?.[domain] || {};

  const startEdit = (s: CatalogService) => {
    setEditing(s.name);
    setForm({ ...(edits[s.name] || {}) });
  };

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    await fetch('/api/admin/catalog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain, service: editing, fields: form }),
    });
    await load();
    setBusy(false);
    setEditing(null);
  };

  const revert = async (name: string) => {
    setBusy(true);
    await fetch('/api/admin/catalog', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain, service: name }),
    });
    await load();
    setBusy(false);
  };

  const uploadPhoto = async (file: File) => {
    if (!editing) return;
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domainId: domain, type: 'service-photo', serviceName: editing, data: dataUrl }),
      });
      const json = await res.json();
      if (json.path) setForm((f) => ({ ...f, image: json.path }));
    } finally {
      setUploading(false);
    }
  };

  if (!data) {
    return <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-zinc-600" /></div>;
  }

  const ordered = applyServiceOrder(services, edits['__order__']?.order);

  return (
    <div>
      <div className="flex gap-1.5 mb-3 overflow-x-auto -mx-1 px-1">
        {DOMAIN_ORDER.filter((d) => data?.domains?.[d]).map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => { setDomain(d); setEditing(null); }}
            className={`shrink-0 px-3.5 py-2 rounded-full text-[11px] font-bold transition-colors ${domain === d ? 'bg-zinc-900 text-white shadow-sm' : 'bg-white text-zinc-500 shadow-sm'}`}
          >
            {DOMAIN_LABEL[d] || d} · {(data?.domains?.[d] || []).length}
          </button>
        ))}
      </div>

      <p className="text-[11px] text-zinc-600 mb-3 px-1">
        Правки сохраняются и сразу отображаются на страницах сервисов. Кнопка ↻ возвращает оригинал из кода.
      </p>

      <p className="text-[11px] text-zinc-600 mb-3 px-1">
        Порядок (↑↓), добавление и удаление услуг — во вкладке «Зеркало» → «Список».
      </p>

      <div className="space-y-2.5">
        {ordered.map((s, i) => {
          const isEdited = !!edits[s.name];
          const isEditing = editing === s.name;
          const current = { ...s, ...(edits[s.name] || {}) };

          // Заголовок категории — только перед первым элементом новой группы
          const header = s.category !== (i > 0 ? ordered[i - 1].category : '') ? (
            <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 px-1 pt-2">{s.category}</p>
          ) : null;

          return (
            <div key={s.name}>
              {header}
              <div className={`bg-white rounded-[20px] shadow-sm overflow-hidden ${s.deleted ? 'opacity-55' : ''}`}>
                <div className="flex items-center gap-3 p-3">
                  <div className="w-14 h-14 rounded-xl bg-zinc-100 overflow-hidden shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={current.image} alt={s.name} className="w-full h-full object-cover" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="text-[13px] font-bold text-zinc-900 truncate font-sans">{s.name}</p>
                      {s.deleted && <span className="shrink-0 px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-500 text-[9px] font-bold">скрыта</span>}
                      {s.isNew && <span className="shrink-0 px-1.5 py-0.5 rounded bg-zinc-900 text-white text-[9px] font-bold">новая</span>}
                      {isEdited && !s.deleted && !s.isNew && <span className="shrink-0 px-1.5 py-0.5 rounded bg-zinc-900 text-white text-[9px] font-bold">изменено</span>}
                    </div>
                    <p className="text-[11px] text-zinc-600 truncate">{current.desc}</p>
                    <p className="text-[11px] font-bold text-zinc-700 mt-0.5">{current.price} ₽ · {current.time}</p>
                  </div>
                  <div className="flex flex-col gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => (isEditing ? setEditing(null) : startEdit(s))}
                      className="w-9 h-9 rounded-xl bg-zinc-50 flex items-center justify-center text-zinc-500 active:scale-95 transition-transform"
                    >
                      {isEditing ? <XCircle size={15} /> : <Pencil size={15} />}
                    </button>
                    {isEdited && (
                      <button
                        type="button"
                        disabled={busy}
                        title={s.deleted ? 'Восстановить услугу' : 'Вернуть оригинал из кода'}
                        onClick={() => revert(s.name)}
                        className="w-9 h-9 rounded-xl bg-zinc-900 flex items-center justify-center text-white active:scale-95 transition-transform"
                      >
                        <RotateCcw size={15} />
                      </button>
                    )}
                  </div>
                </div>

                {isEditing && (
                  <div className="border-t border-zinc-100 p-3 space-y-2.5 bg-zinc-50/50">
                    <div>
                      <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Описание</label>
                      <textarea value={form.desc ?? s.desc} onChange={(e) => setForm((f) => ({ ...f, desc: e.target.value }))} rows={2} className={`${INPUT} resize-none`} />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Цена, ₽</label>
                        <input value={form.price ?? s.price} onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))} className={INPUT} inputMode="numeric" />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Время</label>
                        <input value={form.time ?? s.time} onChange={(e) => setForm((f) => ({ ...f, time: e.target.value }))} className={INPUT} />
                      </div>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Фото (путь/URL)</label>
                      <input value={form.image ?? s.image} onChange={(e) => setForm((f) => ({ ...f, image: e.target.value }))} className={INPUT} />
                      <div className="flex gap-2 mt-1.5">
                        <button
                          type="button"
                          onClick={() => fileRef.current?.click()}
                          disabled={uploading}
                          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-zinc-200 text-[11px] font-semibold text-zinc-600 active:scale-95 transition-transform disabled:opacity-40"
                        >
                          {uploading ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} Загрузить фото
                        </button>
                        <div className="w-12 h-12 rounded-lg overflow-hidden bg-zinc-100 shrink-0">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={form.image ?? s.image} alt="" className="w-full h-full object-cover" />
                        </div>
                      </div>
                      <input
                        ref={fileRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadPhoto(f); e.target.value = ''; }}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={save}
                      className="w-full py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-40"
                    >
                      {busy ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Сохранить
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

<div className="mt-4 flex items-center gap-2 px-1 text-[10px] text-zinc-500">
        <ImageIcon size={11} /> Фото загружаются в /hero и попадают на страницы сервисов
      </div>
    </div>
  );
}

/* ────────────────────────── АУДИТ (не удаляется) ────────────────────────── */

const AUDIT_ACTION_LABEL: Record<string, string> = {
  login: 'Вход в систему',
  logout: 'Выход',
  password_setup: 'Создал пароль',
  password_change: 'Сменил пароль',
  order_status: 'Изменил статус заявки',
  feedback_resolve: 'Отметил отзыв решённым',
  profile_change_request: 'Клиент запросил смену ФИО',
  catalog_edit: 'Правка каталога',
  catalog_revert: 'Сброс правки каталога',
  master_service_review: 'Модерация услуги мастера',
  user_add: 'Добавил сотрудника',
  user_roles: 'Изменил роли сотрудника',
  task_create: 'Поставил задачу мастеру',
  task_status: 'Изменил статус задачи',
  mirror_order: 'Поменял порядок услуг (зеркало)',
  chat_message: 'Написал сообщение в чат',
  user_delete: 'Удалил кабинет сотрудника',
  password_set_by_admin: 'Задал пароль сотруднику',
  password_reset_by_admin: 'Сбросил пароль сотруднику',
  password_reset_by_sms: 'Сменил пароль по SMS-коду',
  sms_code_sent: 'Отправил код SMS',
  phone_set: 'Изменил телефон сотрудника',
  avatar_set: 'Обновил фото профиля',
  browash_edit: 'Обновил галерею «Мои фото» (BroWash)',
  promo_create: 'Создал акцию',
  promo_delete: 'Удалил акцию',
  'contracts.view': 'Просмотрел реестр договоров',
  contract_sign: 'Подписал соглашение',
};

type AuditEntry = {
  id: string;
  actor_login: string;
  actor_name: string;
  action: string;
  entity_type: string;
  entity_id: string;
  entity_label: string;
  details: Record<string, unknown> | null;
  created_at: string;
};

function auditDiff(e: AuditEntry): string {
  const d = e.details || {};
  const bits: string[] = [];
  if (typeof d.from === 'string' && typeof d.to === 'string') bits.push(`${d.from} → ${d.to}`);
  else if (typeof d.to === 'string') bits.push(`→ ${d.to}`);
  if (typeof d.comment === 'string' && d.comment) bits.push(`«${d.comment}»`);
  if (typeof d.reason === 'string' && d.reason) bits.push(`причина: «${d.reason}»`);
  if (Array.isArray(d.roles)) bits.push(`роли: ${(d.roles as string[]).join(', ')}`);
  if (d.from && d.to && typeof d.from === 'object' && typeof d.to === 'object') {
    const a = d.from as Record<string, unknown>;
    const b = d.to as Record<string, unknown>;
    const keys = Array.from(new Set([...Object.keys(a), ...Object.keys(b)]));
    for (const k of keys) {
      if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) bits.push(`${k}: ${a[k] ?? '—'} → ${b[k] ?? '—'}`);
    }
  }
  if (typeof d.note === 'string' && d.note) bits.push(d.note);
  return bits.join(' · ');
}

function AuditTab() {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [actor, setActor] = useState('all');
  const [action, setAction] = useState('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    fetch('/api/admin/audit')
      .then(async (r) => { if (r.ok) { const d = await r.json(); setEntries(d.entries || []); } })
      .catch(() => setEntries([]));
  }, []);

  if (!entries) {
    return <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-zinc-600" /></div>;
  }

  if (entries.length === 0) {
    return (
      <div className="bg-white rounded-[20px] p-8 text-center shadow-sm">
        <History size={28} className="text-zinc-500 mx-auto mb-2" />
        <p className="text-[13px] text-zinc-600">Пока нет записей</p>
      </div>
    );
  }

  const actors = Array.from(new Set(entries.map((e) => e.actor_login))).sort();
  const actions = Array.from(new Set(entries.map((e) => e.action)))
    .sort()
    .map((a) => ({ id: a, label: AUDIT_ACTION_LABEL[a] || a }));

  const filtered = entries.filter((e) => {
    if (actor !== 'all' && e.actor_login !== actor) return false;
    if (action !== 'all' && e.action !== action) return false;
    const q = query.trim().toLowerCase();
    if (q) {
      const hay = [e.actor_name, e.actor_login, e.entity_label, AUDIT_ACTION_LABEL[e.action] || e.action, auditDiff(e)]
        .join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div>
      <p className="text-[11px] text-zinc-600 mb-3 px-1">
        Журнал действий — кто и когда принял решение. Записи хранятся без возможности удаления.
      </p>

      <div className="space-y-2 mb-3">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Поиск: сотрудник, заявка, действие…"
          className={INPUT}
        />
        <div className="flex gap-1.5">
          <select value={actor} onChange={(e) => setActor(e.target.value)} className={`${INPUT} flex-1`}>
            <option value="all">Все сотрудники</option>
            {actors.map((a) => <option key={a} value={a}>@{a}</option>)}
          </select>
          <select value={action} onChange={(e) => setAction(e.target.value)} className={`${INPUT} flex-1`}>
            <option value="all">Все действия</option>
            {actions.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </div>
        {(actor !== 'all' || action !== 'all' || query) && (
          <button
            type="button"
            onClick={() => { setActor('all'); setAction('all'); setQuery(''); }}
            className="text-[11px] font-semibold text-zinc-400 active:text-zinc-600"
          >
            Сбросить фильтры
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <p className="text-[12px] text-zinc-600 px-1">Под фильтр ничего не попало.</p>
      ) : (
        <div className="space-y-2">
          {filtered.map((e) => (
            <div key={e.id} className="bg-white rounded-[16px] p-3.5 shadow-sm flex gap-3">
              <div className="w-8 h-8 rounded-full bg-zinc-900 flex items-center justify-center shrink-0 mt-0.5">
                <span className="text-[10px] font-black text-white">
                  {(e.actor_name || e.actor_login || '?').slice(0, 1).toUpperCase()}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-1.5 flex-wrap">
                  <span className="text-[12px] font-bold text-zinc-900">{e.actor_name || e.actor_login}</span>
                  <span className="text-[10px] text-zinc-600">
                    {new Date(e.created_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })}
                  </span>
                </div>
                <p className="text-[12px] text-zinc-700 mt-0.5">
                  {AUDIT_ACTION_LABEL[e.action] || e.action}
                  {e.entity_label ? <span className="text-zinc-500"> · {e.entity_label}</span> : null}
                </p>
                {auditDiff(e) && (
                  <p className="text-[11px] text-zinc-900 font-semibold mt-1 break-words">{auditDiff(e)}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ────────────────────────── МОЙ КАБИНЕТ (сотрудник) ────────────────────────── */

const TAB_ICONS: Record<TabId, React.ComponentType<{ size?: number; className?: string }>> = {
  overview: BarChart3, orders: Package, map: MapPin, chat: MessageSquare, tasks: ListTodo,
  promos: Sparkles,
  finance: History, masters: Star, feedback: Star, catalog: ImageIcon,
  mirror: LayoutGrid, hints: Lightbulb, lessons: GraduationCap, regions: MapPin,
  audit: History, team: Users, links: Globe,
  contracts: ShieldCheck, clients: Contact, lawyers: Scale,
};

function MyCabinetTab({ session, onOpenTab, onAskLocked, onEditProfile, onOpenSupport, chief = false }: {
  session: Session;
  onOpenTab: (id: TabId) => void;
  onAskLocked: (id: TabId) => void;
  onEditProfile: () => void;
  onOpenSupport: () => void;
  chief?: boolean;
}) {
  const sections = TABS.filter((t) => t.id !== 'overview' && (chief || !CHIEF_ONLY.includes(t.id)));
  return (
    <div className="space-y-4">
      <div className="bg-white rounded-[24px] p-5 shadow-sm flex items-center gap-3.5">
        {session.avatar_url ? (
          <img src={session.avatar_url} alt="" className="w-14 h-14 rounded-2xl object-cover shrink-0" />
        ) : (
          <span className="w-14 h-14 rounded-2xl bg-zinc-900 text-white text-[20px] font-black flex items-center justify-center shrink-0">
            {(session.display_name || session.login).slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-600">Мой кабинет</p>
          <p className="text-[16px] font-black text-zinc-900 truncate">{session.display_name || session.login}</p>
          <p className="text-[11px] text-zinc-600">@{session.login}</p>
        </div>
        <button
          type="button"
          onClick={onEditProfile}
          className="ml-auto shrink-0 px-3 py-2 rounded-full bg-zinc-100 hover:bg-zinc-200 text-[11px] font-bold text-zinc-700 transition-colors"
        >
          Профиль
        </button>
      </div>

      <button
        type="button"
        onClick={onOpenSupport}
        className="w-full flex items-center justify-between gap-3 bg-zinc-900 rounded-[24px] p-5 shadow-sm active:scale-[0.98] transition-transform text-left"
      >
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-600">Помощь</p>
          <p className="text-[15px] font-black text-white mt-0.5">Поддержка BroVerse</p>
          <p className="text-[11px] text-zinc-600 mt-0.5">Помощник подскажет по кабинету, заявкам и разделам</p>
        </div>
        <Sparkles size={18} className="text-white shrink-0" />
      </button>

      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 mb-2 px-1">Разделы</p>
        <div className="grid grid-cols-2 gap-2.5">
          {sections.map((t) => {
            const locked = !!t.role && !session.roles.includes(t.role);
            const Icon = TAB_ICONS[t.id];
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => (locked ? onAskLocked(t.id) : onOpenTab(t.id))}
                className={`rounded-[18px] p-4 text-left shadow-sm active:scale-[0.97] transition-transform ${locked ? 'bg-zinc-100' : 'bg-white'}`}
              >
                <span className={`w-9 h-9 rounded-xl flex items-center justify-center mb-2 ${locked ? 'bg-zinc-200' : 'bg-zinc-900'}`}>
                  {locked ? <Lock size={15} className="text-zinc-600" /> : <Icon size={15} className="text-white" />}
                </span>
                <p className={`text-[13px] font-bold ${locked ? 'text-zinc-600' : 'text-zinc-900'}`}>{t.label}</p>
                <p className="text-[10px] text-zinc-600 mt-0.5">{locked ? 'закрыт — попросить' : 'открыт'}</p>
              </button>
            );
          })}
        </div>
      </div>

      <p className="text-[10px] text-zinc-500 px-1">
        Видны только разделы, которые выдал руководитель. Ссылка на кабинет постоянная.
      </p>
    </div>
  );
}

/* ────────────────────────── ОБЗОР РУКОВОДИТЕЛЯ ────────────────────────── */

function Stat({ label, value, sub, onClick }: { label: string; value: string | number; sub?: string; onClick?: () => void }) {
  const inner = (
    <>
      <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-600">{label}</p>
      <p className="text-[22px] font-black text-zinc-900 leading-tight mt-1">{value}</p>
      {sub && <p className="text-[10px] text-zinc-600 mt-0.5">{sub}</p>}
      {onClick && <p className="text-[9.5px] text-zinc-900 font-bold mt-1.5">Показать →</p>}
    </>
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className="bg-white rounded-[18px] p-4 shadow-sm text-left w-full active:scale-[0.97] transition-transform">
        {inner}
      </button>
    );
  }
  return <div className="bg-white rounded-[18px] p-4 shadow-sm">{inner}</div>;
}

function OrderRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2 text-[12px]">
      <span className="text-zinc-600 w-[104px] shrink-0">{label}</span>
      <span className="text-zinc-800 font-semibold break-words flex-1">{value}</span>
    </div>
  );
}

/** Заявка Supabase → карточка заказа, как её видит клиент в «Истории заказов».
 *  Детали визита/аренды лежат в metadata.comment (пишет OrderModal). */
function toClientOrder(o: ServiceRequest, snap: OrderSnapshot | null): StoredOrder {
  const md = o.metadata;
  const c = String(md?.comment || '');
  const created = new Date(o.created_at);
  const msk = { timeZone: 'Europe/Moscow' } as const;
  const timeM = c.match(/(\d{1,2}:\d{2}\s*[—–-]\s*\d{1,2}:\d{2})/);
  const dateM = c.match(/(?:Визит|доставка):\s*([^]*?)\s*\d{1,2}:\d{2}/);
  const grab = (re: RegExp, fallback: string) => {
    const m = c.match(re);
    return m ? m[1].charAt(0).toUpperCase() + m[1].slice(1) : fallback;
  };
  const daysM = c.match(/Аренда\s+(\d+)\s*дн/);
  const rawTotal = md?.price ?? md?.proposed_price ?? 0;
  const total = Number(String(rawTotal).replace(/[^\d.]/g, '')) || 0;
  return {
    id: o.id,
    requestId: o.id,
    name: o.client_name,
    phone: o.client_phone,
    service: o.service_name,
    date: dateM
      ? dateM[1].trim().replace(/[.,]+$/, '')
      : created.toLocaleDateString('ru-RU', msk),
    time: timeM
      ? timeM[1]
      : created.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', ...msk }),
    delivery: grab(/получение:\s*(курьер|самовывоз)/i, 'Курьер'),
    returnType: grab(/возврат:\s*(курьер|самовывоз)/i, 'Курьер'),
    payment: grab(/оплата:\s*(онлайн|наличные)/i, 'Наличные'),
    days: daysM ? Number(daysM[1]) : 1,
    total,
    status: statusKeyFromSnapshot(snap?.status ?? o.status),
    createdAt: o.created_at,
  };
}

function OverviewTab({ session, onOpenTab }: { session: Session; onOpenTab: (id: TabId) => void }) {
  const [orders, setOrders] = useState<ServiceRequest[] | null>(null);
  const [admins, setAdmins] = useState<{ login: string; display_name: string; roles: string[]; password_set_at: string | null; last_login_at: string | null; avatar_url?: string | null; title?: string | null }[] | null>(null);
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [ads, setAds] = useState<unknown[] | null>(null);
  const [cabOrder, setCabOrder] = useState<string[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [createDone, setCreateDone] = useState('');
  const [createName, setCreateName] = useState('');
  const [createTitle, setCreateTitle] = useState('');
  const [titleDraft, setTitleDraft] = useState('');
  const [titleBusy, setTitleBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [createLogin, setCreateLogin] = useState('');
  const [loginTouched, setLoginTouched] = useState(false);
  const [createPhone, setCreatePhone] = useState('');
  const [createRoles, setCreateRoles] = useState<string[]>(['requests']);
  const [createErr, setCreateErr] = useState('');
  const [createAvatar, setCreateAvatar] = useState<string | null>(null);
  const [createBusy, setCreateBusy] = useState(false);
  const [createdCabinet, setCreatedCabinet] = useState<{ login: string; name: string; title: string; roles: string[] } | null>(null);
  const [chatWith, setChatWith] = useState<string | null>(null);
  const [copiedFor, setCopiedFor] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const dragLogin = useRef<string | null>(null);
  const dragMoved = useRef(false);
  const orderRef = useRef<string[]>([]);
  const [statusList, setStatusList] = useState<'queue' | 'all' | RequestStatus | null>(null);
  const [openOrder, setOpenOrder] = useState<string | null>(null);
  const [openOrderSnap, setOpenOrderSnap] = useState<OrderSnapshot | null>(null);
  const [openCabinet, setOpenCabinet] = useState<string | null>(null);
  const [pwValue, setPwValue] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [promoFor, setPromoFor] = useState<{ id?: string; name?: string } | null>(null);
  const [confirmDel, setConfirmDel] = useState<{ login: string; name: string } | null>(null);
  const [teamFilter, setTeamFilter] = useState<'all' | 'lead' | 'active'>('all');
  const [orderMode, setOrderMode] = useState(false);
  // Снимок «недели назад» для статистики активности — считается один раз при монтировании
  const [weekAgoSnap] = useState(() => Date.now() - 7 * 24 * 3600 * 1000);

  const load = useCallback(async () => {
    const [o, a, au, ad, lay] = await Promise.all([
      listServiceRequests().catch(() => [] as ServiceRequest[]),
      fetch('/api/admin/users').then((r) => (r.ok ? r.json().catch(() => null) : null)).catch(() => null),
      fetch('/api/admin/audit').then((r) => (r.ok ? r.json().catch(() => null) : null)).catch(() => null),
      fetch('/api/masters/ads').then((r) => (r.ok ? r.json().catch(() => null) : null)).catch(() => null),
      fetch('/api/admin/layout').then((r) => (r.ok ? r.json().catch(() => null) : null)).catch(() => null),
    ]);
    setOrders(o);
    setAdmins(Array.isArray(a?.admins) ? a.admins : []);
    setEntries(Array.isArray(au?.entries) ? au.entries : []);
    setAds(Array.isArray(ad) ? ad : []);
    setCabOrder(Array.isArray(lay?.order) ? lay.order.map(String) : []);
  }, []);

  useEffect(() => { queueMicrotask(load); }, [load]);

  useEffect(() => {
    const refreshLive = async () => {
      try {
        const [o, au] = await Promise.all([
          listServiceRequests(),
          fetch('/api/admin/audit').then((r) => (r.ok ? r.json().catch(() => null) : null)),
        ]);
        setOrders(o);
        if (Array.isArray(au?.entries)) setEntries(au.entries);
      } catch {
        /* тихий пропуск — покажем старые данные */
      }
    };
    const id = setInterval(() => { if (!document.hidden) refreshLive(); }, 30000);
    const onVis = () => { if (!document.hidden) refreshLive(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, []);

  // Закрыли карточку — снимок сбрасываем в рендере (adjust-state), не каскадом из эффекта
  const [prevOpenOrder, setPrevOpenOrder] = useState<string | null>(openOrder);
  if (openOrder !== prevOpenOrder) {
    setPrevOpenOrder(openOrder);
    if (!openOrder) setOpenOrderSnap(null);
  }

  // Живой снимок открытой заявки — карточка рисует статус клиента (к оплате, реквизиты, отказ мастера)
  useEffect(() => {
    if (!openOrder) return;
    let alive = true;
    const tick = async () => {
      const s = await getRequestSnapshot(openOrder);
      if (alive) setOpenOrderSnap(s);
    };
    void tick();
    const t = setInterval(tick, 15000);
    return () => { alive = false; clearInterval(t); };
  }, [openOrder]);

  // Открыли кабинет — черновик должности заполняем в рендере (adjust-state)
  const [prevCabinetForTitle, setPrevCabinetForTitle] = useState<string | null>(openCabinet);
  if (openCabinet !== prevCabinetForTitle) {
    setPrevCabinetForTitle(openCabinet);
    if (openCabinet) setTitleDraft(admins?.find((x) => x.login === openCabinet)?.title || '');
  }

  if (!orders || !admins || !entries || !ads) {
    return <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-zinc-600" /></div>;
  }

  const todayKey = new Date().toDateString();
  const clientOrders = orders.filter(isRealOrder);
  const todayCount = clientOrders.filter((o) => new Date(o.created_at).toDateString() === todayKey).length;

  const statusCounts: Record<string, number> = {};
  for (const o of clientOrders) statusCounts[o.status] = (statusCounts[o.status] || 0) + 1;

  const ankety = orders.filter(isMasterAnketa);
  const anketyPending = ankety.filter((o) => o.status === 'review' || o.status === 'new').length;

  const feedbacks = clientOrders
    .map((o) => o.metadata?.feedback)
    .filter((f): f is NonNullable<typeof f> => !!f);
  const rated = feedbacks.filter((f) => typeof f.rating === 'number');
  const avgRating = rated.length
    ? (rated.reduce((s, f) => s + (f.rating || 0), 0) / rated.length).toFixed(1)
    : '—';
  const unresolvedFb = feedbacks.filter((f) => !f.resolved).length;

  const weekAgo = weekAgoSnap;
  const workByLogin = new Map<string, { count: number; last: string; name: string }>();
  for (const e of entries) {
    if (new Date(e.created_at).getTime() < weekAgo) continue;
    const cur = workByLogin.get(e.actor_login) || { count: 0, last: e.created_at, name: e.actor_name || e.actor_login };
    cur.count += 1;
    if (new Date(e.created_at).getTime() > new Date(cur.last).getTime()) cur.last = e.created_at;
    workByLogin.set(e.actor_login, cur);
  }

  const decisions = entries.filter(
    (e) =>
      e.action === 'order_status' &&
      e.entity_type === 'orders' &&
      ['approved', 'rejected'].includes(String(e.details?.to))
  );
  const feed = decisions.slice(0, 10);
  const queueCount = (statusCounts.new || 0) + (statusCounts.review || 0);
  const approvedCount = (statusCounts.approved || 0) + (statusCounts.accepted || 0) + (statusCounts.completed || 0);

  const activityMap: Record<string, { action: string; created_at: string }[]> = {};
  for (const e of entries) {
    if (e.action === 'login' || e.action === 'logout') continue;
    const arr = activityMap[e.actor_login] || (activityMap[e.actor_login] = []);
    if (arr.length < 2) arr.push({ action: AUDIT_ACTION_LABEL[e.action] || e.action, created_at: e.created_at });
  }

  const orderedAdmins = [...admins].sort((a, b) => {
    const i = cabOrder.indexOf(a.login);
    const j = cabOrder.indexOf(b.login);
    if (i === -1 && j === -1) return 0;
    if (i === -1) return 1;
    if (j === -1) return -1;
    return i - j;
  });

  const isLead = (a: { roles: string[] }) => a.roles.includes('chief') || a.roles.includes('team');
  const leadAdmins = orderedAdmins.filter(isLead);
  const staffAdmins = orderedAdmins.filter((a) => !isLead(a));

  type HubMaster = { id: string; name: string; photo?: string | null; subtitle?: string | null };
  const mastersMap = new Map<string, HubMaster>();
  for (const raw of ads) {
    const ad = raw as {
      master?: { id?: string; name?: string; photo?: string | null };
      specialization?: string | null;
      direction?: string | null;
    };
    const m = ad?.master;
    if (!m?.id) continue;
    const cur = mastersMap.get(m.id);
    const subtitle =
      ad.specialization ||
      (ad.direction ? MASTER_DIRECTIONS[ad.direction]?.label || ad.direction : null) ||
      cur?.subtitle ||
      null;
    mastersMap.set(m.id, {
      id: m.id,
      name: m.name || m.id,
      photo: m.photo || cur?.photo || null,
      subtitle,
    });
  }
  const hubMasters = [...mastersMap.values()];

  const weekAgoMs = weekAgoSnap;
  const isActive = (a: { last_login_at: string | null }) =>
    !!a.last_login_at && Number.isFinite(Date.parse(a.last_login_at)) && Date.parse(a.last_login_at) > weekAgoMs;
  const activeCount = orderedAdmins.filter(isActive).length;
  const showLeadFilter = leadAdmins.length > 0 && staffAdmins.length > 0;
  const showActiveFilter = activeCount > 0 && activeCount < orderedAdmins.length;
  const teamVisible =
    teamFilter === 'lead' ? orderedAdmins.filter(isLead)
    : teamFilter === 'active' ? orderedAdmins.filter(isActive)
    : orderedAdmins;

  const saveLayout = (list: string[]) => {
    fetch('/api/admin/layout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order: list }),
    }).catch(() => {});
  };

  const startDrag = (e: React.PointerEvent, login: string) => {
    dragLogin.current = login;
    setDragId(login);
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* ignore */ }
  };

  const moveDrag = (e: React.PointerEvent) => {
    const from = dragLogin.current;
    if (!from) return;
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-cabinet]')?.getAttribute('data-cabinet');
    if (!under || under === from) return;
    const logins = orderedAdmins.map((a) => a.login);
    const i = logins.indexOf(from);
    const j = logins.indexOf(under);
    if (i < 0 || j < 0) return;
    logins.splice(j, 0, logins.splice(i, 1)[0]);
    dragMoved.current = true;
    orderRef.current = logins;
    setCabOrder(logins);
  };

  const endDrag = () => {
    if (!dragLogin.current) return;
    dragLogin.current = null;
    setDragId(null);
    if (orderRef.current.length) saveLayout(orderRef.current);
    setTimeout(() => { dragMoved.current = false; }, 0);
  };

  const effLogin = loginTouched ? createLogin.trim() : toLogin(createName);

  const decide = async (o: ServiceRequest, action: 'approved' | 'rejected') => {
    let comment = '';
    if (action === 'rejected') {
      const reason = window.prompt('Причина отклонения (видна мастеру):');
      if (reason === null) return;
      comment = reason.trim();
      if (!comment) return;
    }
    setBusyId(o.id);
    await fetch('/api/admin/requests', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: o.id, status: action, section: 'orders', ...(comment ? { comment } : {}) }),
    }).catch(() => {});
    const meta = o.metadata;
    if (action === 'approved' && meta?.unlock_direction && meta.master_id) {
      await unlockDirectionForMaster(meta.master_id, meta.unlock_direction, meta.master_name);
    }
    await load();
    setBusyId(null);
  };

  const saveTitle = async (login: string) => {
    setTitleBusy(true);
    try {
      await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login, action: 'set_title', title: titleDraft.trim() }),
      }).catch(() => {});
      await load();
    } finally {
      setTitleBusy(false);
    }
  };

  const submitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (createBusy) return;
    setCreateBusy(true);
    setCreateErr('');
    try {
      let avatarUrl = '';
      if (createAvatar) {
        const up = await uploadAvatarData(createAvatar);
        if (up.url) avatarUrl = up.url;
      }
      const r = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          login: effLogin,
          display_name: createName.trim(),
          roles: createRoles,
          ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
          ...(createTitle.trim() ? { title: createTitle.trim() } : {}),
          ...(createPhone.trim() ? { phone: createPhone.trim() } : {}),
        }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        setCreateErr(d.error || 'Не удалось создать кабинет');
      } else {
        setCreatedCabinet({
          login: effLogin,
          name: createName.trim(),
          title: createTitle.trim(),
          roles: createRoles,
        });
        setCreateDone(effLogin);
        setCreateName('');
        setCreateLogin('');
        setLoginTouched(false);
        setCreateRoles(['requests']);
        setCreateTitle('');
        setCreateAvatar(null);
        setCreatePhone('');
        await load();
      }
    } finally {
      setCreateBusy(false);
    }
  };

  const copyAccess = async (a: { login: string; display_name: string; roles: string[]; title?: string | null }) => {
    try {
      await navigator.clipboard.writeText(accessMessage(a.login, a.display_name, a.roles, a.title || ''));
      setCopiedFor(a.login);
      setTimeout(() => setCopiedFor(null), 1500);
    } catch { /* clipboard недоступен */ }
  };

  const removeCabinet = async (login: string) => {
    setConfirmDel(null);
    await fetch('/api/admin/users', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login }),
    }).catch(() => {});
    await load();
  };

  const shareTg = (text: string, cabinet?: string) => {
    const target = `https://broverse-client.vercel.app/admin${cabinet ? `/${cabinet}` : ''}`;
    const url = `https://t.me/share/url?url=${encodeURIComponent(target)}&text=${encodeURIComponent(text)}`;
    const tg = (window as unknown as { Telegram?: { WebApp?: { openLink?: (u: string) => void } } }).Telegram?.WebApp;
    if (tg?.openLink) tg.openLink(url);
    else window.open(url, '_blank');
  };

  const changePassword = async (login: string, mode: 'set' | 'reset') => {
    setPwBusy(true);
    setPwMsg(null);
    try {
      const r = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          mode === 'set'
            ? { login, action: 'set_password', new_password: pwValue }
            : { login, action: 'reset_password' }
        ),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setPwMsg({
          type: 'ok',
          text: mode === 'set' ? 'Пароль задан. Старые входы отключены.' : 'Сброшен. Сотрудник задаст новый при входе.',
        });
        setPwValue('');
        await load();
      } else {
        setPwMsg({ type: 'err', text: d.error || 'Не удалось изменить пароль' });
      }
    } finally {
      setPwBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden bg-white rounded-[24px] p-5 shadow-sm">
        <div className="absolute -top-10 -right-10 w-32 h-32 rounded-full blur-2xl opacity-40 bg-[#4285F4]" aria-hidden />
        <div className="absolute -bottom-12 -left-8 w-28 h-28 rounded-full blur-2xl opacity-40 bg-[#34A853]" aria-hidden />
        <div className="relative flex items-center gap-3">
          {session.avatar_url ? (
            <img src={session.avatar_url} alt="" className="w-12 h-12 rounded-2xl object-cover shrink-0" />
          ) : (
            <span className="relative w-12 h-12 rounded-2xl bg-zinc-900 text-white text-[20px] font-black flex items-center justify-center shrink-0">
              {(session.display_name || session.login).slice(0, 1).toUpperCase()}
              <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#34A853] border-2 border-white" />
            </span>
          )}
          <div className="min-w-0">
            <p className="text-[16px] font-black text-zinc-900 leading-tight">Кабинет руководителя проекта</p>
            <p className="text-[13px] font-bold text-zinc-600 truncate">
              {session.display_name === 'Администратор' ? 'Руководитель проекта' : (session.display_name || session.login)}
            </p>
          </div>
        </div>
        <p className="relative text-[11px] text-zinc-600 mt-2 leading-relaxed">
          Все процессы и кабинеты сотрудников — здесь.
        </p>
      </div>

      <div>
        <div className="flex items-center justify-between gap-2 mb-2 px-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-600">
            Команда · {teamVisible.length}{orderedAdmins.length !== teamVisible.length ? ` из ${orderedAdmins.length}` : ''}
          </p>
          <div className="flex items-center gap-1.5">
            {(showLeadFilter || showActiveFilter) && (
              <>
                <button
                  type="button"
                  onClick={() => { setTeamFilter('all'); setOrderMode(false); }}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold active:scale-95 transition-transform ${teamFilter === 'all' ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600'}`}
                >
                  Все
                </button>
                {showLeadFilter && (
                  <button
                    type="button"
                    onClick={() => { setTeamFilter('lead'); setOrderMode(false); }}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold active:scale-95 transition-transform ${teamFilter === 'lead' ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600'}`}
                  >
                    Руководство
                  </button>
                )}
                {showActiveFilter && (
                  <button
                    type="button"
                    onClick={() => { setTeamFilter('active'); setOrderMode(false); }}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold active:scale-95 transition-transform ${teamFilter === 'active' ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600'}`}
                  >
                    Активные
                  </button>
                )}
              </>
            )}
            {orderedAdmins.length > 1 && teamFilter === 'all' && (
              <button
                type="button"
                onClick={() => setOrderMode(!orderMode)}
                className={`px-2.5 py-1 rounded-full text-[10px] font-bold flex items-center gap-1 active:scale-95 transition-transform ${orderMode ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600'}`}
              >
                <GripVertical size={11} /> Порядок
              </button>
            )}
          </div>
        </div>
        {orderMode && (
          <p className="text-[10px] text-zinc-500 mb-2 px-1">Потяните карточку на нужное место — порядок сохранится</p>
        )}

        {teamVisible.length === 0 ? (
          <p className="text-[12px] text-zinc-600 px-1 py-3">Нет кабинетов по фильтру.</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {teamVisible.map((a) => {
              const lead = isLead(a);
              const active = isActive(a);
              const acts = workByLogin.get(a.login)?.count || 0;
              return (
                <div
                  key={a.login}
                  data-cabinet={a.login}
                  onClick={(e) => {
                    if (orderMode || dragMoved.current) return;
                    if ((e.target as HTMLElement).closest('button')) return;
                    setPwMsg(null);
                    setPwValue('');
                    setOpenCabinet(a.login);
                  }}
                  onPointerDown={orderMode ? (e) => startDrag(e, a.login) : undefined}
                  onPointerMove={orderMode ? moveDrag : undefined}
                  onPointerUp={orderMode ? endDrag : undefined}
                  onPointerCancel={orderMode ? endDrag : undefined}
                  className={`rounded-[20px] p-3 shadow-sm transition-all ${
                    lead ? 'bg-zinc-900' : 'bg-white'
                  } ${
                    orderMode ? 'cursor-grab touch-none active:cursor-grabbing' : 'cursor-pointer active:scale-[0.98]'
                  } ${dragId === a.login ? 'ring-2 ring-[#4285F4] opacity-80 scale-[1.01]' : ''}`}
                >
                  {a.avatar_url ? (
                    <img src={a.avatar_url} alt="" className="w-full aspect-square rounded-2xl object-cover" />
                  ) : (
                    <div className={`w-full aspect-square rounded-2xl flex items-center justify-center ${lead ? 'bg-zinc-800' : 'bg-zinc-100'}`}>
                      <span className={`text-[26px] font-black ${lead ? 'text-white' : 'text-zinc-500'}`}>
                        {(a.display_name || a.login).slice(0, 1).toUpperCase()}
                      </span>
                    </div>
                  )}
                  <p className={`mt-2 text-[12.5px] font-bold truncate ${lead ? 'text-white' : 'text-zinc-900'}`}>
                    {a.display_name || a.login}
                  </p>
                  <p className={`text-[10px] truncate ${lead ? 'text-zinc-400' : 'text-zinc-500'}`}>
                    {a.title || (lead ? 'Руководство' : `@${a.login}`)}
                  </p>
                  <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                    {a.roles.slice(0, 2).map((r) => (
                      <span key={r} className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${lead ? 'bg-white/10 text-zinc-300' : 'bg-zinc-100 text-zinc-600'}`}>
                        {ROLE_LABEL[r] || r}
                      </span>
                    ))}
                    {a.roles.length > 2 && (
                      <span className={`text-[9px] font-bold ${lead ? 'text-zinc-400' : 'text-zinc-500'}`}>+{a.roles.length - 2}</span>
                    )}
                    <span
                      className={`ml-auto w-2 h-2 rounded-full shrink-0 ${active ? 'bg-[#34A853]' : lead ? 'bg-zinc-700' : 'bg-zinc-300'}`}
                      title={active ? 'Входил за последние 7 дней' : 'Входа за 7 дней не было'}
                    />
                  </div>
                  {acts > 0 && (
                    <p className="text-[9.5px] text-zinc-500 mt-1">{acts} действий за неделю</p>
                  )}
                  {!orderMode && (
                    <div className="flex gap-1.5 mt-2">
                      <button
                        type="button"
                        onClick={() => setChatWith(a.login)}
                        className={`flex-1 py-1.5 rounded-lg text-[10px] font-bold active:scale-95 transition-transform ${lead ? 'bg-white text-zinc-900' : 'bg-zinc-900 text-white'}`}
                      >
                        Чат
                      </button>
                      {a.login !== session.login && (
                        <button
                          type="button"
                          onClick={() => setConfirmDel({ login: a.login, name: a.display_name || a.login })}
                          className={`py-1.5 px-2.5 rounded-lg text-[10px] font-bold active:scale-95 transition-transform ${lead ? 'border border-white/15 text-zinc-400' : 'border border-zinc-200 text-zinc-600'}`}
                        >
                          Удалить
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {teamFilter === 'all' && (
              <button
                type="button"
                onClick={() => { setCreateOpen(true); setCreateDone(''); setCreateErr(''); }}
                className="rounded-[20px] border-2 border-dashed border-zinc-300 bg-white/60 min-h-[180px] flex flex-col items-center justify-center gap-1.5 text-zinc-500 active:scale-[0.98] transition-transform"
              >
                <Plus size={22} />
                <span className="text-[11px] font-bold">Создать кабинет</span>
              </button>
            )}
          </div>
        )}
      </div>

      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 px-1 mb-2">Мастера · {hubMasters.length}</p>
        {hubMasters.length === 0 ? (
          <div className="bg-white rounded-[20px] py-6 text-center shadow-sm">
            <Users size={22} className="text-zinc-500 mx-auto mb-1.5" />
            <p className="text-[12px] text-zinc-600">Мастеров пока нет</p>
          </div>
        ) : (
          <div className="flex gap-2.5 overflow-x-auto pb-1 -mx-1 px-1 snap-x">
            {hubMasters.map((m) => (
              <div key={m.id} className="shrink-0 w-[148px] bg-white rounded-[20px] p-3 shadow-sm snap-start">
                {m.photo ? (
                  <img src={m.photo} alt="" className="w-full aspect-square rounded-2xl object-cover mb-2" />
                ) : (
                  <div className="w-full aspect-square rounded-2xl bg-zinc-100 flex items-center justify-center mb-2">
                    <span className="text-[24px] font-black text-zinc-500">{m.name.slice(0, 1).toUpperCase()}</span>
                  </div>
                )}
                <p className="text-[12px] font-bold text-zinc-900 truncate">{m.name}</p>
                <p className="text-[10px] text-zinc-600 truncate">{m.subtitle || 'мастер'}</p>
                <button
                  type="button"
                  onClick={() => setPromoFor({ id: m.id, name: m.name })}
                  className="w-full mt-2 py-1.5 rounded-full bg-zinc-900 text-white text-[10.5px] font-bold active:scale-95 transition-transform"
                >
                  Акция
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setPromoFor({})}
              className="shrink-0 w-[148px] rounded-[20px] border-2 border-dashed border-zinc-300 bg-white/60 flex flex-col items-center justify-center gap-1.5 text-zinc-500 snap-start active:scale-[0.98] transition-transform"
              style={{ minHeight: 210 }}
            >
              <Plus size={22} />
              <span className="text-[11px] font-bold">Предложить акцию</span>
              <span className="text-[9.5px] text-zinc-500 text-center px-2 leading-tight">всем, группе или мастеру</span>
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <Stat label="В очереди" value={queueCount} sub="ждут решения" onClick={() => setStatusList('queue')} />
        <Stat label="Одобрено" value={approvedCount} sub="прошли модерацию" onClick={() => setStatusList('approved')} />
        <Stat label="Отклонено" value={statusCounts.rejected || 0} sub="с причинами" onClick={() => setStatusList('rejected')} />
        <Stat label="Сегодня / всего" value={`${todayCount} / ${clientOrders.length}`} sub="новые заявки" onClick={() => setStatusList('all')} />
      </div>

      <div className="bg-white rounded-[18px] p-4 shadow-sm">
        <div className="flex items-center justify-between mb-1.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-600">Заявки проекта</p>
          <button
            type="button"
            onClick={() => setStatusList('all')}
            className="text-[10.5px] font-bold text-zinc-700 active:scale-95 transition-transform"
          >
            Все {clientOrders.length} →
          </button>
        </div>
        {(() => {
          const queue = clientOrders.filter((o) => o.status === 'new' || o.status === 'review');
          const rest = clientOrders.filter((o) => o.status !== 'new' && o.status !== 'review');
          const rows = [...queue, ...rest].slice(0, 12);
          if (rows.length === 0) return <p className="text-[12px] text-zinc-600 py-1">Заявок пока нет.</p>;
          return (
            <div>
              {rows.map((o) => {
                const inQueue = o.status === 'new' || o.status === 'review';
                return (
                  <div key={o.id} className="flex items-center gap-2 py-2 border-b border-zinc-50 last:border-0">
                    <button
                      type="button"
                      onClick={() => setOpenOrder(o.id)}
                      className="flex-1 min-w-0 text-left rounded-lg px-1 py-0.5 active:bg-zinc-50 transition-colors"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="text-[12.5px] font-bold text-zinc-900 truncate">{o.service_name}</span>
                        <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${inQueue ? 'bg-amber-100 text-amber-700' : 'bg-zinc-100 text-zinc-500'}`}>
                          {STATUS_LABEL[o.status]}
                        </span>
                      </div>
                      <p className="text-[10.5px] text-zinc-600 truncate">{o.client_name} · {o.address}</p>
                    </button>
                    {inQueue ? (
                      <div className="flex gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={busyId === o.id}
                          onClick={() => decide(o, 'approved')}
                          className="w-8 h-8 rounded-xl bg-zinc-900 text-white flex items-center justify-center active:scale-95 transition-transform disabled:opacity-40"
                          title="Одобрить"
                        >
                          <CheckCircle2 size={14} />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === o.id}
                          onClick={() => decide(o, 'rejected')}
                          className="w-8 h-8 rounded-xl bg-white border border-zinc-200 text-red-500 flex items-center justify-center active:scale-95 transition-transform disabled:opacity-40"
                          title="Отклонить"
                        >
                          <XCircle size={14} />
                        </button>
                      </div>
                    ) : (
                      <span className="shrink-0 text-[10.5px] font-bold text-zinc-500 px-2">
                        {new Date(o.created_at).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })()}
      </div>

      <div className="bg-white rounded-[18px] p-4 shadow-sm">
        <div className="flex items-center justify-between mb-1.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-600">Последние решения</p>
          <span className="text-[10px] text-zinc-600">всего: {decisions.length}</span>
        </div>
        {feed.length === 0 ? (
          <p className="text-[12px] text-zinc-600 py-1">
            Решений пока нет — сотрудники разберут очередь во вкладке «Заявки».
          </p>
        ) : (
          <div>
            {feed.map((e) => {
              const ok = String(e.details?.to) === 'approved';
              const comment = typeof e.details?.comment === 'string' ? e.details.comment : '';
              return (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => setOpenOrder(e.entity_id)}
                  className="w-full flex gap-2.5 items-start py-2 border-b border-zinc-50 last:border-0 text-left active:bg-zinc-50 transition-colors"
                >
                  <span className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${ok ? 'bg-zinc-900' : 'bg-white border border-zinc-300'}`}>
                    {ok ? <CheckCircle2 size={13} className="text-white" /> : <XCircle size={13} className="text-zinc-500" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-bold text-zinc-900 truncate">{e.entity_label}</p>
                    <p className="text-[10.5px] text-zinc-600">
                      {ok ? 'Одобрена' : 'Отклонена'} · {e.actor_name || e.actor_login} ·{' '}
                      {new Date(e.created_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </p>
                    {comment && <p className="text-[10.5px] text-zinc-600 mt-0.5 break-words">«{comment}»</p>}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="bg-white rounded-[18px] p-4 shadow-sm">
        <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 mb-2">Заявки по статусам</p>
        <div className="flex flex-wrap gap-1.5">
          {statusFiltersFor(session)
            .map((f) => f.id)
            .filter((id): id is RequestStatus => id !== 'all')
            .map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusList(s)}
                className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-zinc-100 text-zinc-600 active:scale-95 transition-transform"
              >
                {STATUS_LABEL[s]}: <span className="text-zinc-900">{statusCounts[s] || 0}</span>
              </button>
            ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <Stat label="Мастеров (услуги)" value={ads.length} sub={`анкет на модерации: ${anketyPending}`} />
        <Stat label="Сотрудников" value={admins.length} sub={`активны за 7 дней: ${workByLogin.size}`} />
        <Stat label="Отзывов" value={feedbacks.length} sub={`средняя оценка: ${avgRating}`} />
        <Stat label="Не закрытых отзывов" value={unresolvedFb} sub={unresolvedFb ? 'нужна реакция' : 'всё в порядке'} />
      </div>

      {confirmDel && (
        <div className="fixed inset-0 z-[60] bg-black/40 flex items-end sm:items-center justify-center p-4" onClick={() => setConfirmDel(null)}>
          <div className="w-full max-w-[360px] bg-white rounded-[24px] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="text-[14px] font-bold text-zinc-900">Удалить кабинет?</p>
            <p className="text-[12px] text-zinc-600 mt-1.5 leading-relaxed">
              <span className="font-bold text-zinc-900">{confirmDel.name}</span> (@{confirmDel.login}) —
              доступ пропадёт сразу, история переписки сохранится с пометкой «кабинет удалён».
            </p>
            <div className="flex gap-2 mt-4">
              <button
                type="button"
                onClick={() => setConfirmDel(null)}
                className="flex-1 py-2.5 rounded-xl bg-zinc-100 text-zinc-700 text-[12px] font-bold active:scale-95 transition-transform"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => void removeCabinet(confirmDel.login)}
                className="flex-1 py-2.5 rounded-xl bg-red-500 text-white text-[12px] font-bold active:scale-95 transition-transform"
              >
                Удалить
              </button>
            </div>
          </div>
        </div>
      )}

      <PromoEditor
        open={promoFor !== null}
        onClose={() => setPromoFor(null)}
        onCreated={load}
        masters={hubMasters.map(({ id, name }) => ({ id, name }))}
        presetMaster={promoFor?.id && promoFor.name ? { id: promoFor.id, name: promoFor.name } : null}
      />

      {statusList && (() => {
        const rows = clientOrders.filter((o) =>
          statusList === 'all'
            ? true
            : statusList === 'queue'
              ? o.status === 'new' || o.status === 'review'
              : o.status === statusList
        );
        return (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-4" onClick={() => setStatusList(null)}>
            <div className="w-full max-w-[420px] bg-white rounded-[24px] shadow-2xl max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between p-4 border-b border-zinc-100 sticky top-0 bg-white">
                <p className="text-[13px] font-bold text-zinc-900">
                  {statusList === 'all' ? 'Все заявки' : statusList === 'queue' ? 'В очереди' : STATUS_LABEL[statusList]}
                  <span className="text-zinc-600 font-normal"> · {rows.length}</span>
                </p>
                <button type="button" onClick={() => setStatusList(null)} className="p-1.5 rounded-full bg-zinc-100 active:scale-90 transition-transform">
                  <X size={13} />
                </button>
              </div>
              <div className="p-4 space-y-1.5">
                {rows.length === 0 && <p className="text-[12px] text-zinc-600 py-6 text-center">Заявок нет</p>}
                {rows.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => { setStatusList(null); setOpenOrder(o.id); }}
                    className="w-full text-left bg-zinc-50 rounded-[14px] px-3.5 py-3 active:bg-zinc-100 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-bold text-zinc-900 truncate">{o.service_name}</span>
                      <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-white text-zinc-500 shrink-0">
                        {STATUS_LABEL[o.status]}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-500 mt-1 truncate">{o.client_name} · {o.address}</p>
                    <p className="text-[10.5px] text-zinc-600 mt-0.5">
                      {new Date(o.created_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {openOrder && (() => {
        const o = orders.find((x) => x.id === openOrder);
        if (!o) {
          setOpenOrder(null);
          return null;
        }
        const md = o.metadata;
        const fb = md?.feedback;
        const decision = entries.find((e) => e.entity_id === o.id && e.action === 'order_status');
        const comment = typeof decision?.details?.comment === 'string' ? decision.details.comment : '';
        const decline = md?.decline_reason;
        return (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-4" onClick={() => setOpenOrder(null)}>
            <div className="w-full max-w-[420px] bg-white rounded-[24px] shadow-2xl max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between p-4 border-b border-zinc-100 sticky top-0 bg-white">
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-zinc-900 truncate">{o.service_name}</p>
                  <p className="text-[10px] text-zinc-600">{STATUS_LABEL[o.status]}</p>
                </div>
                <button type="button" onClick={() => setOpenOrder(null)} className="p-1.5 rounded-full bg-zinc-100 active:scale-90 transition-transform shrink-0">
                  <X size={13} />
                </button>
              </div>
              <div className="p-4 space-y-3">
                <OrderHistoryCard order={toClientOrder(o, openOrderSnap)} snap={openOrderSnap ?? undefined} preview />
                <div className="border-t border-zinc-100 pt-3 space-y-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">Администрирование</p>
                  <OrderRow label="Клиент" value={o.client_name} />
                  <OrderRow label="Телефон" value={o.client_phone} />
                  <OrderRow label="Адрес" value={o.address} />
                  {md?.domain && <OrderRow label="Сайт" value={md.domain} />}
                  {md?.description && <OrderRow label="Описание" value={md.description} />}
                  {md?.master_name && <OrderRow label="Мастер" value={`${md.master_name}${md.master_phone ? ` · ${md.master_phone}` : ''}`} />}
                  {fb && <OrderRow label="Отзыв" value={`${fb.rating ?? '—'}★ · ${fb.comment || 'без комментария'}${fb.resolved ? ' · решён' : ' · не решён'}`} />}
                  {decline && <OrderRow label="Причина отказа" value={decline} />}
                  {comment && <OrderRow label="Комментарий" value={comment} />}
                  {decision && (
                    <OrderRow
                      label="Решение"
                      value={`${String(decision.details?.to) === 'approved' ? '✓ Одобрена' : '✕ Отклонена'} · ${decision.actor_name || decision.actor_login}`}
                    />
                  )}
                  {['new', 'review'].includes(o.status) && (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busyId === o.id}
                        onClick={() => decide(o, 'approved')}
                        className="flex-1 py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold flex items-center justify-center gap-1.5 active:scale-95 transition-transform disabled:opacity-40"
                      >
                        <CheckCircle2 size={14} /> Одобрить
                      </button>
                      <button
                        type="button"
                        disabled={busyId === o.id}
                        onClick={() => decide(o, 'rejected')}
                        className="flex-1 py-2.5 rounded-xl bg-white border border-zinc-200 text-red-500 text-[12px] font-bold flex items-center justify-center gap-1.5 active:scale-95 transition-transform disabled:opacity-40"
                      >
                        <XCircle size={14} /> Отклонить
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {openCabinet && (() => {
        const a = admins.find((x) => x.login === openCabinet);
        if (!a) return null;
        const mine = entries.filter(
          (e) => e.actor_login === a.login && e.action === 'order_status' && e.entity_type === 'orders' && ['approved', 'rejected'].includes(String(e.details?.to))
        );
        const okN = mine.filter((e) => String(e.details?.to) === 'approved').length;
        const cabStat = { total: mine.length, ok: okN, no: mine.length - okN };
        return (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-4" onClick={() => setOpenCabinet(null)}>
            <div className="w-full max-w-[400px] bg-white rounded-[24px] shadow-2xl max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-2.5 p-4 border-b border-zinc-100 sticky top-0 bg-white">
                {a.avatar_url ? (
                  <img src={a.avatar_url} alt="" className="w-11 h-11 rounded-xl object-cover shrink-0" />
                ) : (
                  <span className="w-11 h-11 rounded-xl bg-zinc-900 text-white text-[16px] font-black flex items-center justify-center shrink-0">
                    {(a.display_name || a.login).slice(0, 1).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-bold text-zinc-900 truncate">{a.display_name || a.login}</p>
                  <p className="text-[10px] text-zinc-600 truncate">
                    {a.title ? `${a.title} · ` : ''}@{a.login}
                    {a.password_set_at ? ' · пароль задан' : ' · ждёт первый вход'}
                    {a.last_login_at ? ` · вход ${new Date(a.last_login_at).toLocaleDateString('ru-RU')}` : ''}
                  </p>
                </div>
                <label
                  className="px-2.5 py-1.5 rounded-xl bg-zinc-100 text-[10.5px] font-bold text-zinc-700 cursor-pointer active:scale-95 transition-transform shrink-0"
                  title="Заменить фото"
                >
                  Фото
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      const up = await uploadAvatar(f);
                      if (up.error) { window.alert(up.error); return; }
                      if (up.url && (await setAvatarFor(a.login, up.url))) await load();
                    }}
                  />
                </label>
                <button type="button" onClick={() => setOpenCabinet(null)} className="p-1.5 rounded-full bg-zinc-100 active:scale-90 transition-transform shrink-0">
                  <X size={13} />
                </button>
              </div>
              <div className="p-4 space-y-3">
                <div className="flex flex-wrap gap-1">
                  {a.roles.length === 0 && <span className="text-[10px] text-zinc-600">без разделов</span>}
                  {a.roles.map((r) => (
                    <span key={r} className="px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 text-[9.5px] font-bold">
                      {ROLE_LABEL[r] || r}
                    </span>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {[['Заявок обработано', cabStat.total], ['Одобрено', cabStat.ok], ['Отклонено', cabStat.no]].map(([l, v]) => (
                    <div key={String(l)} className="bg-zinc-50 rounded-xl p-2.5 text-center">
                      <p className="text-[16px] font-black text-zinc-900">{Number(v)}</p>
                      <p className="text-[9px] text-zinc-600 font-bold mt-0.5">{String(l)}</p>
                    </div>
                  ))}
                </div>
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-zinc-600 mb-1.5">Должность</p>
                  <div className="flex gap-1.5">
                    <input
                      value={titleDraft}
                      onChange={(e) => setTitleDraft(e.target.value)}
                      maxLength={60}
                      placeholder="Например: Администратор"
                      className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-zinc-200 bg-white text-[12.5px] outline-none focus:border-zinc-400"
                    />
                    <button
                      type="button"
                      disabled={titleBusy || titleDraft.trim() === (a.title || '')}
                      onClick={() => saveTitle(a.login)}
                      className="shrink-0 px-3 py-2 rounded-xl bg-zinc-900 text-white text-[11px] font-bold active:scale-95 transition-transform disabled:opacity-40"
                    >
                      {titleBusy ? '…' : 'Сохранить'}
                    </button>
                  </div>
                </div>
                {activityMap[a.login]?.length ? (
                  <p className="text-[10px] text-zinc-600">{activityMap[a.login].map((x) => `${x.action} · ${new Date(x.created_at).toLocaleDateString('ru-RU')}`).join(' · ')}</p>
                ) : null}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => { setOpenCabinet(null); setChatWith(a.login); }}
                    className="py-2 rounded-xl bg-zinc-900 text-white text-[11px] font-bold active:scale-95 transition-transform"
                  >
                    Чат
                  </button>
                  <button
                    type="button"
                    onClick={() => { setOpenCabinet(null); onOpenTab('team'); }}
                    className="py-2 rounded-xl bg-zinc-100 text-zinc-700 text-[11px] font-bold active:scale-95 transition-transform"
                  >
                    Навыки
                  </button>
                  <button
                    type="button"
                    onClick={() => copyAccess(a)}
                    className="py-2 rounded-xl bg-zinc-100 text-zinc-700 text-[11px] font-bold active:scale-95 transition-transform"
                  >
                    {copiedFor === a.login ? '✓ Скопировано' : 'Доступ'}
                  </button>
                </div>

                <div className="bg-zinc-50 rounded-[14px] p-3">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-zinc-600 mb-2">Пароль</p>
                  <input
                    type="text"
                    value={pwValue}
                    onChange={(e) => setPwValue(e.target.value)}
                    placeholder="Новый пароль (мин. 6 символов)"
                    className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-white text-[12.5px] outline-none focus:border-zinc-400"
                  />
                  <div className="grid grid-cols-2 gap-1.5 mt-2">
                    <button
                      type="button"
                      disabled={pwBusy || pwValue.trim().length < 6}
                      onClick={() => changePassword(a.login, 'set')}
                      className="py-2 rounded-xl bg-zinc-900 text-white text-[11px] font-bold active:scale-95 transition-transform disabled:opacity-40 flex items-center justify-center gap-1.5"
                    >
                      {pwBusy ? <Loader2 size={12} className="animate-spin" /> : <KeyRound size={12} />} Задать
                    </button>
                    <button
                      type="button"
                      disabled={pwBusy}
                      onClick={() => changePassword(a.login, 'reset')}
                      className="py-2 rounded-xl bg-white border border-zinc-200 text-zinc-600 text-[11px] font-bold active:scale-95 transition-transform disabled:opacity-40 flex items-center justify-center gap-1.5"
                    >
                      <RefreshCw size={12} /> Сбросить
                    </button>
                  </div>
                  {pwMsg && (
                    <p className={`text-[10.5px] mt-2 ${pwMsg.type === 'ok' ? 'text-emerald-600' : 'text-red-500'}`}>{pwMsg.text}</p>
                  )}
                  <p className="text-[9.5px] text-zinc-600 mt-2 leading-relaxed">
                    Смена пароля отключает все текущие входы сотрудника.
                  </p>
                </div>

                {a.login !== session.login && (
                  <button
                    type="button"
                    onClick={() => { setOpenCabinet(null); setConfirmDel({ login: a.login, name: a.display_name || a.login }); }}
                    className="w-full py-2 rounded-xl bg-white border border-zinc-200 text-red-500 text-[11px] font-bold active:scale-95 transition-transform"
                  >
                    Удалить кабинет
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {(createOpen || createDone) && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-4" onClick={() => { setCreateOpen(false); setCreateDone(''); setCreateAvatar(null); }}>
          <div className="w-full max-w-[400px] bg-white rounded-[24px] p-5 shadow-2xl max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            {createDone ? (
              <div>
                <p className="text-[14px] font-bold text-zinc-900">Кабинет @{createDone} создан</p>
                {createdCabinet && createdCabinet.login === createDone && (createdCabinet.name || createdCabinet.title) && (
                  <p className="text-[12px] font-semibold text-zinc-600 mt-1">
                    {createdCabinet.name}{createdCabinet.title ? ` · ${createdCabinet.title}` : ''}
                  </p>
                )}
                <p className="text-[11px] text-zinc-600 mt-1.5 leading-relaxed">
                  Персональная ссылка кабинета — отправьте её сотруднику, он задаст пароль при первом входе.
                </p>
                <div className="mt-2 px-3 py-2 rounded-xl bg-zinc-50 text-[11.5px] font-semibold text-zinc-700 break-all">
                  broverse-client.vercel.app/admin/{createDone}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    shareTg(accessMessage(createDone, createdCabinet?.name || createDone, createdCabinet?.roles || [], createdCabinet?.title || ''), createDone);
                  }}
                  className="w-full mt-4 py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold flex items-center justify-center gap-1.5 active:scale-95 transition-transform"
                >
                  <Send size={13} /> Отправить в Telegram
                </button>
                <div className="flex gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => {
                      const msg = accessMessage(createDone, createdCabinet?.name || createDone, createdCabinet?.roles || [], createdCabinet?.title || '');
                      window.location.href = `mailto:?subject=${encodeURIComponent('Доступ в кабинет BroVerse')}&body=${encodeURIComponent(msg)}`;
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-zinc-100 text-zinc-700 text-[12px] font-bold active:scale-95 transition-transform"
                  >
                    ✉ Почта
                  </button>
                  {typeof navigator !== 'undefined' && 'share' in navigator && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.share({
                            title: 'Доступ в кабинет BroVerse',
                            text: accessMessage(createDone, createdCabinet?.name || createDone, createdCabinet?.roles || [], createdCabinet?.title || ''),
                            url: `https://broverse-client.vercel.app/admin/${createDone}`,
                          });
                        } catch { /* отменено */ }
                      }}
                      className="flex-1 py-2.5 rounded-xl bg-zinc-100 text-zinc-700 text-[12px] font-bold active:scale-95 transition-transform"
                    >
                      Поделиться
                    </button>
                  )}
                </div>
                <div className="flex gap-2 mt-2">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(accessMessage(createDone, createdCabinet?.name || createDone, createdCabinet?.roles || [], createdCabinet?.title || ''));
                        setCopiedFor('created');
                        setTimeout(() => setCopiedFor(null), 1500);
                      } catch { /* ignore */ }
                    }}
                    className="flex-1 py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold active:scale-95 transition-transform"
                  >
                    {copiedFor === 'created' ? 'Скопировано ✓' : 'Скопировать доступ'}
                  </button>
                  <button
                    type="button"
                    onClick={() => { setCreateDone(''); setCreateOpen(true); }}
                    className="px-4 py-2.5 rounded-xl bg-zinc-100 text-zinc-700 text-[12px] font-bold active:scale-95 transition-transform"
                  >
                    Ещё
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => { setCreateOpen(false); setCreateDone(''); setCreateAvatar(null); }}
                  className="w-full mt-2 py-2.5 rounded-xl bg-white border border-zinc-200 text-zinc-500 text-[12px] font-bold active:scale-95 transition-transform"
                >
                  Закрыть
                </button>
              </div>
            ) : (
              <form onSubmit={submitCreate} className="space-y-2.5">
                <p className="text-[14px] font-bold text-zinc-900">Новый кабинет</p>
                <input
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder="Имя сотрудника"
                  className={INPUT}
                  autoFocus
                />
                <input
                  value={effLogin}
                  onChange={(e) => { setLoginTouched(true); setCreateLogin(e.target.value); }}
                  placeholder="Логин (получится из имени)"
                  className={INPUT}
                  autoCapitalize="none"
                />
                <input
                  value={createPhone}
                  onChange={(e) => setCreatePhone(e.target.value)}
                  placeholder="Телефон для SMS-входа (необязательно)"
                  className={INPUT}
                  inputMode="tel"
                />
                <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 text-[12px] font-semibold text-zinc-600 cursor-pointer active:scale-[0.99] transition-transform">
                  {createAvatar ? '✓ Фото сотрудника — заменить' : '＋ Фото сотрудника (необязательно)'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      const data = await fileToDataUrl(f);
                      if (data) setCreateAvatar(data);
                    }}
                  />
                  {createAvatar && <img src={createAvatar} alt="" className="w-8 h-8 rounded-full object-cover ml-auto" />}
                </label>
                <div>
                  <p className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider mb-1.5">Кому создаём кабинет</p>
                  <div className="flex flex-wrap gap-1.5">
                    {ROLE_TEMPLATES.map((tp) => (
                      <button
                        key={tp.label}
                        type="button"
                        onClick={() => { setCreateRoles(tp.roles); setCreateTitle(tp.label); }}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition-colors ${JSON.stringify(createRoles) === JSON.stringify(tp.roles) ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600'}`}
                      >
                        {tp.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider mb-1.5">Должность</p>
                  <input
                    value={createTitle}
                    onChange={(e) => setCreateTitle(e.target.value)}
                    maxLength={60}
                    placeholder="Администратор, Наблюдатель, Служба поддержки…"
                    className={INPUT}
                  />
                </div>
                <div>
                  <p className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider mb-1.5">Навыки (разделы)</p>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.keys(ROLE_LABEL).map((r) => {
                      const on = createRoles.includes(r);
                      return (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setCreateRoles((p) => (p.includes(r) ? p.filter((x) => x !== r) : [...p, r]))}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition-colors ${on ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600'}`}
                        >
                          {ROLE_LABEL[r]}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {createErr && <p className="text-[11px] text-zinc-800 font-semibold">{createErr}</p>}
                <button
                  type="submit"
                  disabled={createBusy || !createName.trim() || !effLogin}
                  className="w-full py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-40"
                >
                  <Plus size={13} /> {createBusy ? '…' : 'Создать кабинет'}
                </button>
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="w-full py-2.5 rounded-xl bg-white border border-zinc-200 text-zinc-500 text-[12px] font-bold active:scale-95 transition-transform"
                >
                  Закрыть
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {chatWith && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-4" onClick={() => setChatWith(null)}>
          <div className="w-full max-w-[420px] max-h-[85vh] overflow-y-auto bg-white rounded-[24px] p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <p className="text-[13px] font-bold text-zinc-900">
                Чат: {admins?.find((a) => a.login === chatWith)?.display_name || `@${chatWith}`}
              </p>
              <button type="button" onClick={() => setChatWith(null)} className="w-8 h-8 rounded-full bg-zinc-100 flex items-center justify-center text-zinc-500">
                <X size={15} />
              </button>
            </div>
            <ChatPanel threadId={`emp:${chatWith}`} mySide="admin" peerLabel={admins?.find((a) => a.login === chatWith)?.display_name || chatWith} />
          </div>
        </div>
      )}
    </div>
  );
}

/* ────────────────────────── ЗАДАЧИ МАСТЕРАМ ────────────────────────── */

type AdminTask = {
  id: string;
  master_id: string;
  master_name: string;
  title: string;
  body: string;
  status: 'open' | 'done';
  author: string;
  created_at: string;
  done_at: string | null;
};

function TasksTab() {
  const [tasks, setTasks] = useState<AdminTask[] | null>(null);
  const [ads, setAds] = useState<{ master: { id: string; name: string } }[]>([]);
  const [masterId, setMasterId] = useState('');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const [t, a] = await Promise.all([
      fetch('/api/admin/tasks').then((r) => (r.ok ? r.json().catch(() => ({ tasks: [] })) : { tasks: [] })).catch(() => ({ tasks: [] })),
      fetch('/api/masters/ads').then((r) => (r.ok ? r.json().catch(() => null) : null)).catch(() => null),
    ]);
    setTasks(Array.isArray(t.tasks) ? t.tasks : []);
    const masters = new Map<string, string>();
    for (const ad of Array.isArray(a) ? a : []) {
      const m = (ad as { master?: { id: string; name: string } }).master;
      if (m?.id) masters.set(m.id, m.name || m.id);
    }
    setAds([...masters.entries()].map(([id, name]) => ({ master: { id, name } })));
  }, []);

  useEffect(() => { queueMicrotask(load); }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !masterId || !title.trim()) return;
    setBusy(true);
    setErr('');
    try {
      const ad = ads.find((x) => x.master.id === masterId);
      const r = await fetch('/api/admin/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ master_id: masterId, master_name: ad?.master.name || '', title, body: text }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        setErr(d.error || 'Не удалось создать задачу');
      } else {
        setTitle('');
        setText('');
        await load();
      }
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (id: string, status: 'open' | 'done') => {
    await fetch('/api/admin/tasks', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status }),
    }).catch(() => {});
    await load();
  };

  if (!tasks) {
    return <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-zinc-600" /></div>;
  }

  const open = tasks.filter((t) => t.status === 'open');
  const done = tasks.filter((t) => t.status === 'done');

  const renderTask = (t: AdminTask) => (
    <div key={t.id} className="bg-white rounded-[16px] p-3.5 shadow-sm">
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-bold text-zinc-900">{t.title}</p>
          <p className="text-[11px] text-zinc-500 mt-0.5 break-words">{t.body}</p>
          <p className="text-[10px] text-zinc-600 mt-1">
            {t.master_name || t.master_id} · {new Date(t.created_at).toLocaleDateString('ru-RU')} · @{t.author}
            {t.done_at ? ` · выполнено ${new Date(t.done_at).toLocaleDateString('ru-RU')}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setStatus(t.id, t.status === 'open' ? 'done' : 'open')}
          className={`shrink-0 w-8 h-8 rounded-xl flex items-center justify-center active:scale-95 transition-transform ${t.status === 'open' ? 'bg-zinc-100 text-zinc-600' : 'bg-zinc-900 text-white'}`}
          title={t.status === 'open' ? 'Отметить выполненной' : 'Вернуть в работу'}
        >
          <CheckCircle2 size={16} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <form onSubmit={create} className="bg-white rounded-[18px] p-4 shadow-sm space-y-2">
        <p className="text-[12px] font-bold text-zinc-900">Новая задача мастеру</p>
        <select value={masterId} onChange={(e) => setMasterId(e.target.value)} className={INPUT}>
          <option value="">— выберите мастера —</option>
          {ads.map((a) => (
            <option key={a.master.id} value={a.master.id}>{a.master.name}</option>
          ))}
        </select>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Заголовок задачи" className={INPUT} maxLength={200} />
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Что нужно сделать (необязательно)" rows={2} className={`${INPUT} resize-none`} maxLength={1000} />
        {err && <p className="text-[11px] text-zinc-800 font-semibold">{err}</p>}
        <button
          type="submit"
          disabled={busy || !masterId || !title.trim()}
          className="w-full py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-40"
        >
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Отправить мастеру
        </button>
      </form>

      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 px-1 mb-2">В работе ({open.length})</p>
        {open.length === 0 ? <p className="text-[12px] text-zinc-600 px-1">Нет открытых задач.</p> : <div className="space-y-2">{open.map(renderTask)}</div>}
      </div>

      {done.length > 0 && (
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 px-1 mb-2">Выполнены ({done.length})</p>
          <div className="space-y-2 opacity-70">{done.map(renderTask)}</div>
        </div>
      )}

      <p className="text-[10px] text-zinc-500 px-1">
        Задачи появляются мастеру в кабинете (Заказы) и исчезают после отметки «выполнено».
      </p>
    </div>
  );
}

type AdminPromo = {
  id: string;
  title: string;
  body: string;
  cta: string;
  /** '' — всем мастерам; 'direction:<key>' — группа; иначе master_id */
  audience: string;
  start_at: string;
  end_at: string;
  author: string;
  created_at: string;
  seen_by: string[];
  /** Ссылка по кнопке акции (пусто — кнопка закрывает плашку) */
  url?: string;
  /** Действие кнопки в кабинете мастера: brocare — открытие направления, services — создание услуг */
  action?: string;
};

const promoAudienceLabel = (audience: string, masters: { id: string; name: string }[]): string => {
  if (!audience) return 'все мастера';
  if (audience.startsWith('direction:')) {
    const key = audience.slice('direction:'.length);
    return `группа: ${MASTER_DIRECTIONS[key]?.label || key}`;
  }
  return `мастер: ${masters.find((m) => m.id === audience)?.name || audience}`;
};

function PromosTab() {
  const [promos, setPromos] = useState<AdminPromo[] | null>(null);
  const [masters, setMasters] = useState<{ id: string; name: string }[]>([]);
  const [editorOpen, setEditorOpen] = useState(false);
  // Снимок времени для разметки «в эфире/запланировано/завершено» — при открытии вкладки
  const [nowSnap] = useState(() => Date.now());

  const load = useCallback(async () => {
    const [p, a] = await Promise.all([
      fetch('/api/admin/promos').then((r) => (r.ok ? r.json().catch(() => ({ promos: [] })) : { promos: [] })).catch(() => ({ promos: [] })),
      fetch('/api/masters/ads').then((r) => (r.ok ? r.json().catch(() => null) : null)).catch(() => null),
    ]);
    setPromos(Array.isArray(p.promos) ? p.promos : []);
    const map = new Map<string, string>();
    for (const ad of Array.isArray(a) ? a : []) {
      const m = (ad as { master?: { id: string; name: string } }).master;
      if (m?.id) map.set(m.id, m.name || m.id);
    }
    setMasters([...map.entries()].map(([id, name]) => ({ id, name })));
  }, []);

  useEffect(() => { queueMicrotask(load); }, [load]);

  const remove = async (id: string) => {
    await fetch('/api/admin/promos', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    }).catch(() => {});
    await load();
  };

  if (!promos) {
    return <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-zinc-600" /></div>;
  }

  const now = nowSnap;
  const live = promos.filter((p) => Date.parse(p.start_at) <= now && now <= Date.parse(p.end_at));
  const scheduled = promos.filter((p) => Date.parse(p.start_at) > now);
  const ended = promos.filter((p) => Date.parse(p.end_at) < now);

  const renderPromo = (p: AdminPromo, tone: 'live' | 'scheduled' | 'ended') => (
    <div key={p.id} className={`bg-white rounded-[16px] p-3.5 shadow-sm ${tone === 'ended' ? 'opacity-60' : ''}`}>
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-[13px] font-bold text-zinc-900">{p.title}</p>
            <span className={`shrink-0 text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full ${
              tone === 'live' ? 'bg-emerald-100 text-emerald-700' : tone === 'scheduled' ? 'bg-sky-100 text-sky-700' : 'bg-zinc-100 text-zinc-500'
            }`}>
              {tone === 'live' ? 'В эфире' : tone === 'scheduled' ? 'Запланирована' : 'Завершена'}
            </span>
          </div>
          {p.body && <p className="text-[11px] text-zinc-500 mt-0.5 break-words">{p.body}</p>}
          <p className="text-[10px] text-zinc-600 mt-1">
            Кнопка: «{p.cta}» · {promoAudienceLabel(p.audience, masters)}
            {p.action === 'brocare' ? ' · откроет направление' : p.action === 'services' ? ' · откроет создание услуг' : ''}
          </p>
          {p.url && <p className="text-[10px] text-zinc-500 truncate">Ссылка: {p.url}</p>}
          <p className="text-[10px] text-zinc-500 mt-0.5">
            {new Date(p.start_at).toLocaleString('ru-RU')} → {new Date(p.end_at).toLocaleString('ru-RU')}
            {' · '}просмотрели: {p.seen_by?.length || 0} · @{p.author}
          </p>
        </div>
        <button
          type="button"
          onClick={() => remove(p.id)}
          className="shrink-0 w-8 h-8 rounded-xl bg-zinc-100 text-zinc-500 flex items-center justify-center active:scale-95 transition-transform hover:bg-rose-50 hover:text-rose-600"
          title="Удалить акцию"
        >
          <Trash2 size={15} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={() => setEditorOpen(true)}
        className="w-full py-3.5 rounded-full bg-zinc-900 text-white text-[13px] font-bold flex items-center justify-center gap-1.5 shadow-lg shadow-black/10 active:scale-[0.98] transition-transform"
      >
        <Sparkles size={15} /> Новая акция
      </button>

      <PromoEditor
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        onCreated={load}
        masters={masters}
      />

      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 px-1 mb-2">В эфире ({live.length})</p>
        {live.length === 0 ? <p className="text-[12px] text-zinc-600 px-1">Нет активных акций.</p> : <div className="space-y-2">{live.map((p) => renderPromo(p, 'live'))}</div>}
      </div>

      {scheduled.length > 0 && (
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 px-1 mb-2">Запланированы ({scheduled.length})</p>
          <div className="space-y-2">{scheduled.map((p) => renderPromo(p, 'scheduled'))}</div>
        </div>
      )}

      {ended.length > 0 && (
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 px-1 mb-2">Завершены ({ended.length})</p>
          <div className="space-y-2">{ended.map((p) => renderPromo(p, 'ended'))}</div>
        </div>
      )}

      <p className="text-[10px] text-zinc-500 px-1">
        Плашка появляется мастеру в ленте «Заказы» только в указанный срок и исчезает сразу после просмотра
        (кнопка или крестик). Постоянный уровень карьеры — в профиле мастера, плитка BroCare.
      </p>
    </div>
  );
}

/* ────────────────────────── ЗЕРКАЛО ГЛАВНОЙ ────────────────────────── */

function applyServiceOrder<T extends { name: string }>(list: T[], order?: string[]): T[] {
  if (!order || order.length === 0) return list;
  const pos = new Map(order.map((n, i) => [n, i]));
  return [...list]
    .map((s, i) => ({ s, i }))
    .sort((a, b) => {
      const pa = pos.has(a.s.name) ? pos.get(a.s.name)! : order.length + a.i;
      const pb = pos.has(b.s.name) ? pos.get(b.s.name)! : order.length + b.i;
      return pa - pb;
    })
    .map((x) => x.s);
}

function MirrorTab() {
  const [data, setData] = useState<CatalogData | null>(null);
  const [domain, setDomain] = useState<string>('build');
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<ServiceEdit>({});
  const [view, setView] = useState<'list' | 'client'>('list');
  const [cardEdit, setCardEdit] = useState<CatalogService | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [mf, setMf] = useState<ServiceEdit>({});
  const [mfName, setMfName] = useState('');
  const [mfErr, setMfErr] = useState('');
  const cardFileRef = useRef<HTMLInputElement>(null);
  const [cardUploading, setCardUploading] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [clientCard, setClientCard] = useState<ClientCardData | null>(null);
  const [clientDomain, setClientDomain] = useState<string>('');
  const [clientPhotos, setClientPhotos] = useState<string[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const photoFileRef = useRef<HTMLInputElement>(null);
  const photoCamRef = useRef<HTMLInputElement>(null);
  const [homeItems, setHomeItems] = useState<HomeItem[] | null>(null);
  const [homeFilter, setHomeFilter] = useState<string>('all');
  const [homeSaving, setHomeSaving] = useState(false);
  const [cardDomain, setCardDomain] = useState<string | null>(null);
  const lpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lpFired = useRef(false);
  const [lpItem, setLpItem] = useState<HomeItem | null>(null);
  const [browashPhotos, setBrowashPhotos] = useState<string[] | null>(null);
  const [bsUploading, setBsUploading] = useState(false);
  // Карточки 6 разделов главной (тексты + фото)
  const [sections, setSections] = useState<Record<string, { label?: string; tagline?: string; desc?: string; chips?: string[]; image?: string }> | null>(null);
  const [secEdit, setSecEdit] = useState<string | null>(null);
  const [secForm, setSecForm] = useState({ label: '', tagline: '', desc: '', chips: '', image: '' });
  const [secBusy, setSecBusy] = useState(false);
  const [secUploading, setSecUploading] = useState(false);
  const secFileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/catalog');
    if (res.ok) setData(await res.json());
  }, []);

  useEffect(() => { queueMicrotask(load); }, [load]);

  // Галерея «Мои фото» BroWash (до 10) — Supabase browash-data.json
  const loadBrowash = useCallback(async () => {
    try {
      const r = await fetch('/api/admin/browash');
      setBrowashPhotos(r.ok ? ((await r.json()).photos ?? []) : []);
    } catch {
      setBrowashPhotos([]);
    }
  }, []);

  useEffect(() => { queueMicrotask(loadBrowash); }, [loadBrowash]);

  // Правки карточек 6 разделов главной клиента
  useEffect(() => {
    fetch('/api/home-sections')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setSections(d && typeof d === 'object' && !Array.isArray(d) ? d : {}))
      .catch(() => setSections({}));
  }, []);

  const openSecEdit = (id: string) => {
    const e = sections?.[id] || {};
    setSecEdit(id);
    setSecForm({
      label: e.label || '',
      tagline: e.tagline || '',
      desc: e.desc || '',
      chips: (e.chips || []).join(', '),
      image: e.image || '',
    });
  };

  const uploadSecPhoto = async (file: File) => {
    if (!secEdit) return;
    setSecUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domainId: 'sections', type: 'section-photo', serviceName: secEdit, data: dataUrl }),
      });
      const json = await res.json();
      if (json.path) setSecForm((f) => ({ ...f, image: json.path }));
    } finally {
      setSecUploading(false);
    }
  };

  const saveSection = async () => {
    if (!secEdit) return;
    setSecBusy(true);
    try {
      const chips = secForm.chips.split(',').map((s) => s.trim()).filter(Boolean);
      const r = await fetch('/api/home-sections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: secEdit,
          fields: {
            label: secForm.label.trim(),
            tagline: secForm.tagline.trim(),
            desc: secForm.desc.trim(),
            chips,
            image: secForm.image,
          },
        }),
      });
      const json = await r.json();
      if (r.ok) {
        setSections(json.sections || {});
        setSecEdit(null);
      }
    } finally {
      setSecBusy(false);
    }
  };

  const resetSection = async () => {
    if (!secEdit) return;
    setSecBusy(true);
    try {
      const r = await fetch('/api/home-sections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: secEdit, fields: null }),
      });
      const json = await r.json();
      if (r.ok) {
        setSections(json.sections || {});
        setSecEdit(null);
      }
    } finally {
      setSecBusy(false);
    }
  };

  // Услуги главной клиентской страницы — как их видит клиент (/api/services + BroGarden)
  useEffect(() => {
    Promise.all([
      fetch('/api/services').then((r) => r.json()).catch(() => null),
      fetch('/api/catalog/garden').then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/home-order').then((r) => r.json()).catch(() => null),
    ]).then(([svcRaw, gardenRaw, orderRaw]) => {
      const list: HomeItem[] = [];
      if (Array.isArray(svcRaw)) {
        for (const s of svcRaw) {
          const nm = String(s?.name || s?.label || '');
          if (!nm) continue;
          const dom = String(s.domain || 'wash');
          list.push({
            name: nm,
            desc: String(s.desc || s.description || ''),
            price: String(s.price || '0'),
            domain: dom,
            brand: String(s.brand || DOMAIN_LABEL[dom] || ''),
            time: String(s.time || '1 ч'),
            image: String(s.image || ''),
          });
        }
      }
      const gardenList: Record<string, unknown>[] = Array.isArray(gardenRaw?.services)
        ? gardenRaw.services
        : Array.isArray(gardenRaw) ? gardenRaw : [];
      const seen = new Set(list.map((x) => `${x.domain}:${x.name.toLowerCase()}`));
      for (const g of gardenList) {
        const nm = String(g?.name || '');
        if (!nm || seen.has(`garden:${nm.toLowerCase()}`)) continue;
        list.push({
          name: nm,
          desc: String(g?.desc || ''),
          price: String(g?.price || '0'),
          domain: 'garden',
          brand: 'BroGarden',
          time: String(g?.time || '1 ч'),
          image: String(g?.image || ''),
        });
      }
      const order: string[] = Array.isArray(orderRaw?.order) ? orderRaw.order : [];
      if (order.length) {
        const pos = new Map(order.map((n, i) => [n, i]));
        const dec = list.map((s, i) => ({ s, i }));
        dec.sort((a, b) => (pos.get(a.s.name) ?? order.length + a.i) - (pos.get(b.s.name) ?? order.length + b.i));
        setHomeItems(dec.map((x) => x.s));
      } else {
        setHomeItems(list);
      }
    });
  }, []);

  const services = data?.domains?.[domain] || [];
  const edits = data?.edits?.[domain] || {};
  const order = edits['__order__']?.order;
  const ordered = applyServiceOrder(services, order);

  const saveOrder = async (names: string[]) => {
    setBusy(true);
    await fetch('/api/admin/catalog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain, service: '__order__', fields: { order: names } }),
    });
    await load();
    setBusy(false);
  };

  const move = (index: number, dir: -1 | 1) => {
    const names = ordered.map((s) => s.name);
    const j = index + dir;
    if (j < 0 || j >= names.length) return;
    [names[index], names[j]] = [names[j], names[index]];
    void saveOrder(names);
  };

  const startEdit = (s: CatalogService) => {
    setEditing(s.name);
    setForm({ ...(edits[s.name] || {}) });
  };

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    await fetch('/api/admin/catalog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain, service: editing, fields: form }),
    });
    await load();
    setBusy(false);
    setEditing(null);
  };

  const revert = async (name: string) => {
    setBusy(true);
    await fetch('/api/admin/catalog', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain, service: name }),
    });
    await load();
    setBusy(false);
  };

  const uploadPhoto = async (file: File) => {
    if (!editing) return;
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domainId: domain, type: 'service-photo', serviceName: editing, data: dataUrl }),
      });
      const json = await res.json();
      if (json.path) setForm((f) => ({ ...f, image: json.path }));
    } finally {
      setUploading(false);
    }
  };

  const openEdit = (sv: CatalogService, dom?: string) => {
    setCardDomain(dom || domain);
    setCardEdit(sv);
    setAddOpen(false);
    setMfErr('');
    setMf({ desc: sv.desc, price: sv.price, time: sv.time, image: sv.image });
    setMfName(sv.name);
  };

  const openAdd = () => {
    setCardDomain(domain);
    setCardEdit(null);
    setAddOpen(true);
    setMfErr('');
    setMf({ desc: '', price: '', time: '', image: '' });
    setMfName('');
  };

  const startLongPress = (s: HomeItem) => {
    if (lpTimer.current) clearTimeout(lpTimer.current);
    lpFired.current = false;
    lpTimer.current = setTimeout(() => {
      lpFired.current = true;
      setLpItem(s);
    }, 480);
  };
  const cancelLongPress = () => {
    if (lpTimer.current) clearTimeout(lpTimer.current);
  };
  useEffect(() => () => { if (lpTimer.current) clearTimeout(lpTimer.current); }, []);

  const closeCard = () => {
    setCardEdit(null);
    setAddOpen(false);
    setMfErr('');
  };

  const saveCard = async () => {
    const name = addOpen ? mfName.trim() : cardEdit?.name || '';
    if (!name) { setMfErr('Укажите название услуги'); return; }
    setBusy(true);
    setMfErr('');
    try {
      const fields: ServiceEdit = {
        desc: mf.desc || '',
        price: mf.price || '',
        time: mf.time || '',
        image: mf.image || '',
      };
      if (addOpen || cardEdit?.isNew) fields.new = true;
      const r = await fetch('/api/admin/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: cardDomain ?? domain, service: name, fields }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        setMfErr(d.error || 'Не удалось сохранить');
        return;
      }
      await load();
      closeCard();
    } finally {
      setBusy(false);
    }
  };

  const deleteCard = async (sv: CatalogService) => {
    if (!window.confirm(`Удалить услугу «${sv.name}»? Она исчезнет со всех страниц сайта.`)) return;
    setBusy(true);
    const fields: ServiceEdit = { deleted: true };
    if (sv.isNew) fields.new = true;
    await fetch('/api/admin/catalog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain: cardDomain ?? domain, service: sv.name, fields }),
    }).catch(() => {});
    await load();
    closeCard();
    setBusy(false);
  };

  const restoreCard = async (sv: CatalogService) => {
    setBusy(true);
    await fetch('/api/admin/catalog', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain: cardDomain ?? domain, service: sv.name }),
    }).catch(() => {});
    await load();
    closeCard();
    setBusy(false);
  };

  const uploadCardPhoto = async (file: File) => {
    setCardUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domainId: cardDomain ?? domain,
          type: 'service-photo',
          serviceName: addOpen ? mfName.trim() || 'new' : cardEdit?.name || '',
          data: dataUrl,
        }),
      });
      const json = await res.json();
      if (json.path) setMf((f) => ({ ...f, image: json.path }));
    } finally {
      setCardUploading(false);
    }
  };

  const dragMove = (from: number, to: number) => {
    if (from === to || to < 0 || to >= ordered.length) return;
    const names = ordered.map((x) => x.name);
    const [item] = names.splice(from, 1);
    names.splice(to, 0, item);
    void saveOrder(names);
  };

  const saveBrowash = async (next: string[]) => {
    setBrowashPhotos(next);
    const r = await fetch('/api/admin/browash', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ photos: next }),
    }).catch(() => null);
    if (!r || !r.ok) await loadBrowash();
  };

  const addBrowashFiles = async (files: FileList) => {
    if (bsUploading || !browashPhotos) return;
    setBsUploading(true);
    try {
      const next = [...browashPhotos];
      for (const f of Array.from(files)) {
        if (next.length >= 10) break;
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result as string);
          r.onerror = reject;
          r.readAsDataURL(f);
        });
        const res = await fetch('/api/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ domainId: 'wash', serviceName: `browash-${Date.now()}-${next.length}`, data: dataUrl }),
        });
        const json = await res.json().catch(() => ({}));
        if (json.path) next.push(json.path);
      }
      if (next.length !== browashPhotos.length) await saveBrowash(next);
    } finally {
      setBsUploading(false);
    }
  };

  const openClientCard = async (s: ClientCardData, dom?: string) => {
    const d = dom || domain;
    setClientCard(s);
    setClientDomain(d);
    setClientPhotos([]);
    try {
      const res = await fetch(`/api/images?domainId=${d}`);
      if (res.ok) {
        const j = await res.json();
        setClientPhotos(Array.isArray(j.services?.[s.name]) ? j.services[s.name] : []);
      }
    } catch {}
  };

  const saveClientPhotos = async (next: string[]): Promise<boolean> => {
    if (!clientCard || !clientDomain) return false;
    setPhotoBusy(true);
    let ok = false;
    try {
      const res = await fetch('/api/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domainId: clientDomain, serviceName: clientCard.name, photos: next }),
      });
      ok = res.ok;
    } catch {}
    if (ok) setClientPhotos(next);
    setPhotoBusy(false);
    return ok;
  };

  const uploadClientPhoto = async (file: File) => {
    if (!clientCard || !clientDomain || photoBusy) return;
    setPhotoBusy(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = reject;
        r.readAsDataURL(file);
      });
      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domainId: clientDomain, type: 'service-photo', serviceName: clientCard.name, data: dataUrl }),
      });
      const json = await res.json();
      if (json.path) {
        const next = [...clientPhotos, json.path];
        let ok = false;
        try {
          const r2 = await fetch('/api/images', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ domainId: clientDomain, serviceName: clientCard.name, photos: next }),
          });
          ok = r2.ok;
        } catch {}
        if (ok) setClientPhotos(next);
      }
    } catch {}
    setPhotoBusy(false);
  };

  const removeClientPhoto = async (i: number) => {
    if (photoBusy) return;
    await saveClientPhotos(clientPhotos.filter((_, idx) => idx !== i));
  };

  const moveClientPhoto = async (i: number, dir: -1 | 1) => {
    if (photoBusy) return;
    const j = i + dir;
    if (j < 0 || j >= clientPhotos.length) return;
    const next = [...clientPhotos];
    [next[i], next[j]] = [next[j], next[i]];
    await saveClientPhotos(next);
  };

  const cCard = clientCard
    ? { ...clientCard, ...(clientDomain === domain ? (edits[clientCard.name] || {}) : {}) }
    : null;

  const shownHome = homeItems
    ? (homeFilter === 'all' ? homeItems : homeItems.filter((x) => x.domain === homeFilter))
    : [];

  const moveHome = async (filteredIdx: number, dir: -1 | 1) => {
    if (!homeItems || homeSaving) return;
    const shown = homeFilter === 'all' ? homeItems : homeItems.filter((x) => x.domain === homeFilter);
    const j = filteredIdx + dir;
    if (j < 0 || j >= shown.length) return;
    const ia = homeItems.indexOf(shown[filteredIdx]);
    const ib = homeItems.indexOf(shown[j]);
    if (ia < 0 || ib < 0) return;
    const next = [...homeItems];
    [next[ia], next[ib]] = [next[ib], next[ia]];
    setHomeItems(next);
    setHomeSaving(true);
    try {
      await fetch('/api/home-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order: next.map((x) => x.name) }),
      });
    } catch {}
    setHomeSaving(false);
  };

  if (!data) {
    return <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-zinc-600" /></div>;
  }

  return (
    <div>
      {view === 'list' && (
      <div className="flex gap-1.5 mb-3 overflow-x-auto -mx-1 px-1">
        {DOMAIN_ORDER.filter((d) => data?.domains?.[d]).map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => { setDomain(d); setEditing(null); setClientCard(null); }}
            className={`shrink-0 px-3.5 py-2 rounded-full text-[11px] font-bold transition-colors ${domain === d ? 'bg-zinc-900 text-white shadow-sm' : 'bg-white text-zinc-500 shadow-sm'}`}
          >
            {DOMAIN_LABEL[d] || d}
          </button>
        ))}
      </div>
      )}

      <div className="flex items-center gap-2 mb-3">
        <div className="flex gap-1 bg-zinc-100 rounded-full p-1">
          <button
            type="button"
            onClick={() => setView('list')}
            className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition-colors ${view === 'list' ? 'bg-white shadow-sm text-zinc-900' : 'text-zinc-500'}`}
          >
            Список
          </button>
          <button
            type="button"
            onClick={() => setView('client')}
            className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition-colors ${view === 'client' ? 'bg-zinc-900 text-white shadow-sm' : 'text-zinc-500'}`}
          >
            Как видит клиент
          </button>
        </div>
        {view === 'list' && (
        <button
          type="button"
          onClick={openAdd}
          className="ml-auto px-3 py-2 rounded-xl bg-zinc-900 text-white text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-transform"
        >
          <Plus size={12} /> Добавить
        </button>
        )}
      </div>

      {/* Рекомендации по фото — справка откуда и как вставлять готовые снимки */}
      <div className="mb-3 bg-gradient-to-br from-[#EBF3FF] to-white rounded-[20px] border border-[#4285F4]/15 p-3.5">
        <div className="flex items-center gap-2 mb-1.5">
          <span className="w-7 h-7 rounded-lg bg-[#4285F4] flex items-center justify-center shrink-0">
            <ImageIcon size={14} className="text-white" />
          </span>
          <p className="text-[12px] font-bold text-zinc-900">Фото для карточек — рекомендации по размерам</p>
        </div>
        <ul className="space-y-1 text-[11px] text-zinc-600 leading-snug">
          <li>
            <b className="text-zinc-900">Карточка раздела 6 сайтов (фото занимает всё окно, описание поверх):</b>{' '}
            1600×1600 px (1:1), минимум 1080×1080 — одинаково впишется на телефоне и десктопе, кадр обрезается по центру.
          </li>
          <li>
            <b className="text-zinc-900">Описание ляжет поверх снимка:</b>{' '}
            оставляйте нижнюю треть фото спокойной — без лиц, логотипов и мелких деталей в этом месте.
          </li>
          <li>
            <b className="text-zinc-900">Карточка услуги в каталоге (соотношение 16:10):</b>{' '}
            1600×1000 px, минимум 800×500.
          </li>
          <li>
            <b className="text-zinc-900">Формат:</b>{' '}
            JPEG или WebP, sRGB, до 400 КБ, без водяных знаков. Фото загружается здесь — клиент видит его сразу,
            везде на сайтах используем готовые снимки из админки.
          </li>
        </ul>
      </div>

      {view === 'list' && (
      <div className="space-y-2.5">
        {ordered.map((s, idx) => {
          const isEdited = !!edits[s.name] || (!!order && order.includes(s.name));
          const isEditing = editing === s.name;
          const current = { ...s, ...(edits[s.name] || {}) };

          return (
            <div key={s.name} className={`bg-white rounded-[20px] shadow-sm overflow-hidden ${s.deleted ? 'opacity-55' : ''}`}>
              <div className="flex items-center gap-3 p-3">
                <div className="flex flex-col gap-0.5 shrink-0">
                  <button
                    type="button"
                    disabled={busy || idx === 0}
                    onClick={() => move(idx, -1)}
                    className="w-7 h-7 rounded-lg bg-zinc-50 flex items-center justify-center text-zinc-500 active:scale-95 transition-transform disabled:opacity-30"
                  >
                    <ChevronUp size={14} />
                  </button>
                  <button
                    type="button"
                    disabled={busy || idx === ordered.length - 1}
                    onClick={() => move(idx, 1)}
                    className="w-7 h-7 rounded-lg bg-zinc-50 flex items-center justify-center text-zinc-500 active:scale-95 transition-transform disabled:opacity-30"
                  >
                    <ChevronDown size={14} />
                  </button>
                </div>
                <div className="w-14 h-14 rounded-xl bg-zinc-100 overflow-hidden shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={current.image} alt={s.name} className="w-full h-full object-cover" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-[13px] font-bold text-zinc-900 truncate font-sans">{s.name}</p>
                    {s.deleted && <span className="shrink-0 px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-500 text-[9px] font-bold">скрыта</span>}
                    {s.isNew && <span className="shrink-0 px-1.5 py-0.5 rounded bg-zinc-900 text-white text-[9px] font-bold">новая</span>}
                    {isEdited && !s.deleted && !s.isNew && <span className="shrink-0 px-1.5 py-0.5 rounded bg-zinc-900 text-white text-[9px] font-bold">изменено</span>}
                  </div>
                  <p className="text-[11px] text-zinc-600 truncate">{current.desc}</p>
                  <p className="text-[11px] font-bold text-zinc-700 mt-0.5">{current.price} ₽ · {current.time}</p>
                </div>
                <div className="flex flex-col gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => (isEditing ? setEditing(null) : startEdit(s))}
                    className="w-9 h-9 rounded-xl bg-zinc-50 flex items-center justify-center text-zinc-500 active:scale-95 transition-transform"
                  >
                    {isEditing ? <XCircle size={15} /> : <Pencil size={15} />}
                  </button>
                  {edits[s.name] && (
                    <button
                      type="button"
                      disabled={busy}
                      title={s.deleted ? 'Восстановить услугу' : 'Вернуть оригинал из кода'}
                      onClick={() => revert(s.name)}
                      className="w-9 h-9 rounded-xl bg-zinc-900 flex items-center justify-center text-white active:scale-95 transition-transform"
                    >
                      <RotateCcw size={15} />
                    </button>
                  )}
                </div>
              </div>

              {isEditing && (
                <div className="border-t border-zinc-100 p-3 space-y-2.5 bg-zinc-50/50">
                  <div>
                    <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Описание</label>
                    <textarea value={form.desc ?? s.desc} onChange={(e) => setForm((f) => ({ ...f, desc: e.target.value }))} rows={2} className={`${INPUT} resize-none`} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Цена, ₽</label>
                      <input value={form.price ?? s.price} onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))} className={INPUT} inputMode="numeric" />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Время</label>
                      <input value={form.time ?? s.time} onChange={(e) => setForm((f) => ({ ...f, time: e.target.value }))} className={INPUT} />
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Фото</label>
                    <div className="flex gap-2 items-center">
                      <button
                        type="button"
                        onClick={() => fileRef.current?.click()}
                        disabled={uploading}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-zinc-200 text-[11px] font-semibold text-zinc-600 active:scale-95 transition-transform disabled:opacity-40"
                      >
                        {uploading ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} Загрузить фото
                      </button>
                      <div className="w-12 h-12 rounded-lg overflow-hidden bg-zinc-100 shrink-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={form.image ?? s.image} alt="" className="w-full h-full object-cover" />
                      </div>
                    </div>
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadPhoto(f); e.target.value = ''; }}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={save}
                    className="w-full py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-40"
                  >
                    {busy ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Сохранить
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      )}

      {view === 'list' && (
      <div className="mt-4 bg-white rounded-[20px] shadow-sm overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-zinc-100">
          <div className="min-w-0">
            <p className="text-[13px] font-bold text-zinc-900">BroWash · Мои фото для песочницы</p>
            <p className="text-[11px] text-zinc-500 truncate">
              {browashPhotos === null ? 'Загрузка…' : `${browashPhotos.length}/10 · фото показываются в разделе «Свежие фото» на странице BroWash`}
            </p>
          </div>
          <label className={`shrink-0 flex items-center gap-1 px-3 py-2 rounded-xl bg-zinc-900 text-white text-[11px] font-bold active:scale-95 transition-transform ${bsUploading ? 'opacity-50' : ''}`}>
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              disabled={bsUploading}
              onChange={(e) => { if (e.target.files) void addBrowashFiles(e.target.files); e.target.value = ''; }}
            />
            {bsUploading ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Добавить
          </label>
        </div>
        <div className="p-3 grid grid-cols-2 gap-2">
          {(browashPhotos || []).map((u, i) => (
            <div key={u} className="relative aspect-square rounded-xl overflow-hidden bg-zinc-100">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={u} alt="" className="w-full h-full object-cover" />
              <button
                type="button"
                disabled={bsUploading}
                onClick={() => void saveBrowash(browashPhotos!.filter((_, idx) => idx !== i))}
                className="absolute top-1 right-1 w-5 h-5 rounded-full bg-red-500 text-white flex items-center justify-center text-[10px] active:scale-90 disabled:opacity-50"
              >
                ✕
              </button>
              <span className="absolute bottom-1 left-1 w-5 h-5 rounded-md bg-black/60 text-white text-[10px] font-bold flex items-center justify-center">{i + 1}</span>
            </div>
          ))}
          {browashPhotos !== null && browashPhotos.length < 10 && (
            <label className="aspect-square rounded-xl border-2 border-dashed border-zinc-200 flex flex-col items-center justify-center cursor-pointer active:bg-zinc-50 transition-colors">
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                disabled={bsUploading}
                onChange={(e) => { if (e.target.files) void addBrowashFiles(e.target.files); e.target.value = ''; }}
              />
              <span className="text-2xl text-zinc-300">+</span>
              <span className="text-[10px] text-zinc-400">{bsUploading ? 'Загрузка…' : 'Добавить'}</span>
            </label>
          )}
        </div>
      </div>
      )}

      {view === 'client' && (
      <div className="font-sans">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-9 h-9 rounded-2xl bg-zinc-900 flex items-center justify-center shrink-0">
            <span className="text-white font-black text-sm">B</span>
          </div>
            <div className="flex-1 min-w-0">
              <h2 className="text-[15px] font-bold text-zinc-900">Все услуги BroVerse</h2>
              <p className="text-[11px] text-zinc-400">
                {homeItems === null ? 'Загрузка главной…' : `${shownHome.length} услуг · главная клиента`}
                {homeSaving ? ' · сохраняем…' : ''}
              </p>
            </div>
          </div>

          {/* Карточки разделов (6 сайтов) — фото и тексты главной */}
          <div className="mb-4">
            <div className="flex items-center justify-between mb-2">
              <p className="text-[12px] font-bold text-zinc-900">Карточки разделов (6 сайтов)</p>
              <p className="text-[10px] text-zinc-400">фото 1600×1600 · описание поверх</p>
            </div>
            {sections === null ? (
              <p className="text-[11px] text-zinc-400">Загрузка…</p>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {['build', 'wash', 'frame', 'move', 'rent', 'garden'].map((id) => {
                  const e = sections[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => openSecEdit(id)}
                      className="relative aspect-square rounded-xl overflow-hidden bg-zinc-900 active:scale-95 transition-transform"
                      title={`Правка карточки ${DOMAIN_LABEL[id] || id}`}
                    >
                      {e?.image ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img src={e.image} alt="" className="absolute inset-0 w-full h-full object-cover" />
                      ) : (
                        <span className="absolute inset-0 flex items-center justify-center text-[9px] font-black text-white/80 text-center px-1">
                          {DOMAIN_LABEL[id] || id}
                        </span>
                      )}
                      <span className="absolute bottom-1 left-1 right-1 py-0.5 rounded bg-black/60 text-[8px] font-bold text-white text-center">
                        {e ? 'правлено' : 'править'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {homeItems !== null && (
        <>
          <div className="flex gap-1.5 overflow-x-auto pb-3 mb-4 -mx-1 px-1">
            <button
              type="button"
              onClick={() => setHomeFilter('all')}
              className={`shrink-0 px-3.5 py-1.5 rounded-full text-[11px] font-bold transition-colors ${homeFilter === 'all' ? 'bg-zinc-900 text-white shadow-sm' : 'bg-white text-zinc-500 border border-zinc-100'}`}
            >
              Все ({homeItems.length})
            </button>
            {DOMAIN_ORDER.filter((d) => homeItems.some((x) => x.domain === d)).map((d) => {
              const count = homeItems.filter((x) => x.domain === d).length;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => setHomeFilter(homeFilter === d ? 'all' : d)}
                  className={`shrink-0 px-3.5 py-1.5 rounded-full text-[11px] font-bold transition-colors ${homeFilter === d ? 'bg-zinc-900 text-white shadow-sm' : 'bg-white text-zinc-500 border border-zinc-100'}`}
                >
                  {DOMAIN_LABEL[d] || d} ({count})
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {shownHome.map((s, idx) => (
              <div key={`${s.domain}-${s.name}`} data-service={s.name} className="rounded-2xl border border-zinc-100 overflow-hidden bg-white">
                <button
                  type="button"
                  onClick={() => {
                    if (lpFired.current) { lpFired.current = false; return; }
                    void openClientCard(s, s.domain);
                  }}
                  onPointerDown={() => startLongPress(s)}
                  onPointerUp={cancelLongPress}
                  onPointerLeave={cancelLongPress}
                  onPointerCancel={cancelLongPress}
                  onContextMenu={(e) => e.preventDefault()}
                  className="block w-full text-left select-none touch-manipulation"
                >
                  <div className="relative aspect-[16/10] overflow-hidden bg-zinc-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={s.image} alt={s.name} loading="lazy" className="w-full h-full object-cover" />
                    <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-black/50 text-[9px] font-bold text-white">{s.brand || DOMAIN_LABEL[s.domain] || s.domain}</span>
                    <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-full bg-black/50 text-[9px] font-bold text-white">{s.time}</span>
                  </div>
                  <div className="p-3">
                    <p className="text-[13px] font-semibold text-zinc-800 leading-tight line-clamp-1">{s.name}</p>
                    <p className="text-[11px] text-zinc-400 mt-1 line-clamp-1">{s.desc}</p>
                    <div className="flex items-center justify-between mt-2.5">
                      <span className="text-sm font-bold text-zinc-900">от {s.price} ₽</span>
                      <span className="text-[11px] font-semibold text-zinc-400">Заказать →</span>
                    </div>
                  </div>
                </button>
                <div className="flex items-center gap-1.5 px-2.5 pb-2.5">
                  <button
                    type="button"
                    disabled={homeSaving || idx === 0}
                    onClick={() => void moveHome(idx, -1)}
                    aria-label="Передвинуть выше"
                    className="w-8 h-8 rounded-lg bg-zinc-50 flex items-center justify-center text-zinc-500 active:scale-95 transition-transform disabled:opacity-30"
                  >
                    <ChevronUp size={15} />
                  </button>
                  <button
                    type="button"
                    disabled={homeSaving || idx === shownHome.length - 1}
                    onClick={() => void moveHome(idx, 1)}
                    aria-label="Передвинуть ниже"
                    className="w-8 h-8 rounded-lg bg-zinc-50 flex items-center justify-center text-zinc-500 active:scale-95 transition-transform disabled:opacity-30"
                  >
                    <ChevronDown size={15} />
                  </button>
                  <span className="ml-auto text-[9.5px] text-zinc-500">клик — карточка · долгое нажатие — правка</span>
                </div>
              </div>
            ))}
          </div>

          {shownHome.length === 0 && (
            <div className="rounded-[20px] border border-dashed border-zinc-200 p-8 text-center text-[12px] text-zinc-600">
              На главной пока нет услуг
            </div>
          )}

          <div className="mt-3 flex items-center gap-2 px-1 text-[10px] text-zinc-500">
            <GripVertical size={11} /> Порядок ↑↓ применяется к актуальной главной клиента · долгое нажатие — правка
          </div>
        </>
        )}

        {lpItem && (
          <div className="fixed inset-0 z-50 flex items-end" onClick={() => setLpItem(null)}>
            <div className="absolute inset-0 bg-black/45 backdrop-blur-sm" />
            <div className="relative w-full bg-white rounded-t-3xl p-4 pb-7 space-y-2 anim-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-2.5 px-1 pb-1">
                <div className="w-10 h-10 rounded-xl bg-zinc-100 overflow-hidden shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={lpItem.image} alt="" className="w-full h-full object-cover" />
                </div>
                <div className="min-w-0">
                  <p className="text-[13px] font-bold text-zinc-900 truncate">{lpItem.name}</p>
                  <p className="text-[11px] text-zinc-600 truncate">{DOMAIN_LABEL[lpItem.domain] || lpItem.domain}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  openEdit({ category: lpItem.domain, name: lpItem.name, desc: lpItem.desc, price: lpItem.price, time: lpItem.time, image: lpItem.image }, lpItem.domain);
                  setLpItem(null);
                }}
                className="w-full py-3 rounded-2xl bg-zinc-100 text-[13px] font-bold text-zinc-900 flex items-center gap-2 active:scale-[0.98] transition-transform"
              >
                <Pencil size={15} /> Редактировать услугу
              </button>
              <button
                type="button"
                onClick={() => {
                  void deleteCard({ category: lpItem.domain, name: lpItem.name, desc: lpItem.desc, price: lpItem.price, time: lpItem.time, image: lpItem.image });
                  setLpItem(null);
                }}
                className="w-full py-3 rounded-2xl bg-red-50 text-red-600 text-[13px] font-bold flex items-center gap-2 active:scale-[0.98] transition-transform"
              >
                <Trash2 size={15} /> Удалить услугу
              </button>
              <button
                type="button"
                onClick={() => setLpItem(null)}
                className="w-full py-3 rounded-2xl bg-white border border-zinc-200 text-zinc-700 text-[13px] font-bold active:scale-[0.98] transition-transform"
              >
                Отмена
              </button>
            </div>
          </div>
        )}

        {/* Правка карточки раздела (6 сайтов): фото + тексты */}
        {secEdit && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4" onClick={() => setSecEdit(null)}>
            <div className="absolute inset-0 bg-black/45 backdrop-blur-sm" />
            <div className="relative w-full max-w-[400px] bg-white rounded-[24px] shadow-2xl max-h-[85vh] overflow-y-auto anim-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between p-4 border-b border-zinc-100 sticky top-0 bg-white">
                <div>
                  <p className="text-[13px] font-bold text-zinc-900">Карточка раздела</p>
                  <p className="text-[11px] text-zinc-400">{DOMAIN_LABEL[secEdit] || secEdit}</p>
                </div>
                <button type="button" onClick={() => setSecEdit(null)} className="w-8 h-8 rounded-full bg-zinc-100 flex items-center justify-center text-zinc-500">
                  <X size={15} />
                </button>
              </div>
              <div className="p-4 space-y-3">
                <div>
                  <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Фото (1600×1600, описание поверх)</label>
                  <div className="flex gap-2.5 items-center">
                    <div className="w-20 h-20 rounded-xl overflow-hidden bg-zinc-100 shrink-0 border border-zinc-200">
                      {secForm.image ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img src={secForm.image} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <span className="w-full h-full flex items-center justify-center text-[9px] font-bold text-zinc-400 text-center px-1">без фото</span>
                      )}
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <button
                        type="button"
                        onClick={() => secFileRef.current?.click()}
                        disabled={secUploading}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-zinc-200 text-[11px] font-semibold text-zinc-600 active:scale-95 transition-transform disabled:opacity-40"
                      >
                        {secUploading ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} Загрузить фото
                      </button>
                      {secForm.image && (
                        <button
                          type="button"
                          onClick={() => setSecForm((f) => ({ ...f, image: '' }))}
                          className="px-3 py-2 rounded-xl bg-zinc-50 text-[11px] font-semibold text-zinc-500 active:scale-95 transition-transform"
                        >
                          Убрать фото
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    ref={secFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadSecPhoto(f); e.target.value = ''; }}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Название (пусто — из кода)</label>
                  <input value={secForm.label} onChange={(e) => setSecForm((f) => ({ ...f, label: e.target.value }))} className={INPUT} placeholder={DOMAIN_LABEL[secEdit] || ''} />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Подзаголовок</label>
                  <input value={secForm.tagline} onChange={(e) => setSecForm((f) => ({ ...f, tagline: e.target.value }))} className={INPUT} />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Описание</label>
                  <textarea rows={3} value={secForm.desc} onChange={(e) => setSecForm((f) => ({ ...f, desc: e.target.value }))} className={`${INPUT} resize-none`} />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Чипсы через запятую</label>
                  <input value={secForm.chips} onChange={(e) => setSecForm((f) => ({ ...f, chips: e.target.value }))} className={INPUT} placeholder="От 350 ₽, Выезд от 1 ч" />
                </div>
                <p className="text-[10px] text-zinc-400 leading-snug">Пустые поля возвращают тексты из кода. Размеры фото — в рекомендации выше.</p>
              </div>
              <div className="p-4 border-t border-zinc-100 flex gap-2 sticky bottom-0 bg-white">
                <button
                  type="button"
                  onClick={() => void resetSection()}
                  disabled={secBusy}
                  className="px-3 py-2.5 rounded-xl bg-zinc-100 text-[12px] font-bold text-zinc-600 active:scale-95 transition-transform disabled:opacity-40"
                >
                  Сбросить
                </button>
                <button
                  type="button"
                  onClick={() => void saveSection()}
                  disabled={secBusy}
                  className="flex-1 py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-40"
                >
                  {secBusy ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Сохранить
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      )}

      <div className="mt-4 flex items-center gap-2 px-1 text-[10px] text-zinc-500">
        <LayoutGrid size={11} /> Порядок и правки применяются сразу ко всем страницам сайта
      </div>

      {(cardEdit || addOpen) && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-4" onClick={closeCard}>
          <div className="w-full max-w-[400px] bg-white rounded-[24px] shadow-2xl max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b border-zinc-100 sticky top-0 bg-white">
              <p className="text-[13px] font-bold text-zinc-900">
                {addOpen ? 'Новая услуга' : cardEdit?.deleted ? 'Услуга удалена' : 'Редактировать услугу'}
              </p>
              <button type="button" onClick={closeCard} className="w-8 h-8 rounded-full bg-zinc-100 flex items-center justify-center text-zinc-500">
                <X size={15} />
              </button>
            </div>
            <div className="p-4 space-y-3">
              {cardEdit?.deleted ? (
                <div className="space-y-3">
                  <p className="text-[12px] text-zinc-500 leading-relaxed">
                    «{cardEdit.name}» скрыта со всех страниц сайта. Восстановить — и она вернётся с исходными данными.
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => restoreCard(cardEdit)}
                    className="w-full py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-40"
                  >
                    <RotateCcw size={13} /> Восстановить услугу
                  </button>
                </div>
              ) : (
                <>
                  <div>
                    <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Фото</label>
                    <div className="flex gap-2 items-center">
                      <button
                        type="button"
                        onClick={() => cardFileRef.current?.click()}
                        disabled={cardUploading}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-50 border border-zinc-200 text-[11px] font-semibold text-zinc-600 active:scale-95 transition-transform disabled:opacity-40"
                      >
                        {cardUploading ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} Загрузить фото
                      </button>
                      <div className="w-12 h-12 rounded-lg overflow-hidden bg-zinc-100 shrink-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={mf.image || ''} alt="" className="w-full h-full object-cover" />
                      </div>
                    </div>
                    <input
                      ref={cardFileRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadCardPhoto(f); e.target.value = ''; }}
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Название</label>
                    <input
                      value={mfName}
                      onChange={(e) => setMfName(e.target.value)}
                      disabled={!!cardEdit && !cardEdit.isNew}
                      className={`${INPUT} disabled:opacity-50`}
                      placeholder="Название услуги"
                    />
                    {!!cardEdit && !cardEdit.isNew && (
                      <p className="text-[9.5px] text-zinc-500 mt-1">Название нельзя менять — оно «привязано» к сайту</p>
                    )}
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Описание</label>
                    <textarea value={mf.desc || ''} onChange={(e) => setMf((f) => ({ ...f, desc: e.target.value }))} rows={2} className={`${INPUT} resize-none`} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Цена, ₽</label>
                      <input value={mf.price || ''} onChange={(e) => setMf((f) => ({ ...f, price: e.target.value }))} className={INPUT} inputMode="numeric" />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider block mb-1">Время</label>
                      <input value={mf.time || ''} onChange={(e) => setMf((f) => ({ ...f, time: e.target.value }))} className={INPUT} />
                    </div>
                  </div>
                  {mfErr && <p className="text-[11px] text-zinc-800 font-semibold">{mfErr}</p>}
                  <button
                    type="button"
                    disabled={busy || !mfName.trim()}
                    onClick={saveCard}
                    className="w-full py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-40"
                  >
                    {busy ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Сохранить
                  </button>
                  {cardEdit && !cardEdit.isNew && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => deleteCard(cardEdit)}
                      className="w-full py-2.5 rounded-xl bg-zinc-50 text-zinc-500 text-[12px] font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-40"
                    >
                      <Trash2 size={13} /> Удалить услугу
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {clientCard && cCard && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" onClick={() => setClientCard(null)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
          <div
            className="relative w-full sm:max-w-md mx-0 sm:mx-4 bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden transition-all duration-300 max-h-[90vh] overflow-y-auto font-sans"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={cCard.image} alt={clientCard.name} className="w-full h-48 sm:h-56 object-cover bg-zinc-100" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
              <button
                type="button"
                onClick={() => setClientCard(null)}
                className="absolute top-3 right-3 p-2 rounded-full bg-black/40 text-white active:bg-black/60 transition-colors"
              >
                <X size={18} />
              </button>
              <div className="absolute bottom-3 left-4 right-4">
                <span className="inline-block px-2.5 py-1 rounded-full bg-black/40 text-[10px] font-bold text-white mb-1.5">
                  {DOMAIN_LABEL[clientDomain] || clientDomain} • {cCard.time}
                </span>
                <h2 className="text-xl font-black text-white">{clientCard.name}</h2>
              </div>
            </div>

            <div className="p-5">
              <div className="flex items-center justify-between mb-4">
                <span className="text-2xl font-black text-zinc-900">от {cCard.price} ₽</span>
                <span className="text-xs text-zinc-400">{cCard.time}</span>
              </div>
              <p className="text-sm text-zinc-600 leading-relaxed mb-4">{cCard.desc}</p>

              <div className="space-y-2 mb-5">
                <div className="flex items-center gap-2"><CheckCircle2 size={14} className="text-emerald-500" /><span className="text-xs text-zinc-600">Бесплатный выезд</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 size={14} className="text-emerald-500" /><span className="text-xs text-zinc-600">Фиксированная цена</span></div>
                <div className="flex items-center gap-2"><CheckCircle2 size={14} className="text-emerald-500" /><span className="text-xs text-zinc-600">Гарантия до 12 мес</span></div>
              </div>

              <div className="border-t border-zinc-100 pt-3">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Галерея — карусель / до-после ({clientPhotos.length})
                  </p>
                  {photoBusy && <Loader2 size={13} className="animate-spin text-zinc-400" />}
                </div>

                {clientPhotos.length > 0 && (
                  <div className="flex gap-2 mb-3 overflow-x-auto pb-1">
                    {clientPhotos.map((p, i) => (
                      <div key={`${p}-${i}`} className="relative w-16 h-16 rounded-xl overflow-hidden shrink-0 group border border-zinc-100 bg-zinc-100">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p} alt="" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          disabled={photoBusy}
                          onClick={() => void removeClientPhoto(i)}
                          className="absolute top-1 right-1 p-1 rounded-full bg-red-500 text-white opacity-80 active:opacity-100 transition-opacity disabled:opacity-40"
                        >
                          <Trash2 size={10} />
                        </button>
                        <div className="absolute bottom-0 left-0 right-0 flex justify-center gap-1 bg-black/40 py-0.5">
                          <button
                            type="button"
                            disabled={photoBusy || i === 0}
                            onClick={() => void moveClientPhoto(i, -1)}
                            className="px-1.5 text-white text-[9px] font-bold disabled:opacity-30"
                          >
                            ◀
                          </button>
                          <button
                            type="button"
                            disabled={photoBusy || i === clientPhotos.length - 1}
                            onClick={() => void moveClientPhoto(i, 1)}
                            className="px-1.5 text-white text-[9px] font-bold disabled:opacity-30"
                          >
                            ▶
                          </button>
                        </div>
                        <span className="absolute bottom-1 left-1 w-4 h-4 rounded-full bg-black/50 text-white text-[8px] font-bold flex items-center justify-center">{i + 1}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={photoBusy}
                    onClick={() => photoCamRef.current?.click()}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-emerald-50 text-emerald-600 text-xs font-bold active:bg-emerald-100 transition-colors disabled:opacity-50"
                  >
                    <Camera size={14} /> {photoBusy ? '...' : 'Камера'}
                  </button>
                  <button
                    type="button"
                    disabled={photoBusy}
                    onClick={() => photoFileRef.current?.click()}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-blue-50 text-blue-600 text-xs font-bold active:bg-blue-100 transition-colors disabled:opacity-50"
                  >
                    <ImagePlus size={14} /> Файл
                  </button>
                </div>
                <input
                  ref={photoCamRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadClientPhoto(f); e.target.value = ''; }}
                />
                <input
                  ref={photoFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadClientPhoto(f); e.target.value = ''; }}
                />
                <p className="text-[9.5px] text-zinc-300 mt-2 text-center">Порядок ◀▶ — как в карусели клиента</p>
              </div>
            </div>

            <div className="sticky bottom-0 bg-white border-t border-zinc-100 p-4">
              <button
                type="button"
                onClick={() => setClientCard(null)}
                className="w-full py-3.5 rounded-2xl bg-zinc-900 text-white text-sm font-bold active:scale-[0.98] transition-transform"
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ────────────────────────── ФИНАНСЫ (бухгалтер) ────────────────────────── */

function orderPrice(o: ServiceRequest): number {
  const m = o.metadata || {};
  const raw = m.proposed_price ?? m.price;
  const n = Number(String(raw ?? '').replace(/[^\d.]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function FinanceTab() {
  const [orders, setOrders] = useState<ServiceRequest[] | null>(null);
  const [period, setPeriod] = useState<'7' | '30' | 'all'>('30');
  // Снимок «сегодня» для дневного ряда выручки — при открытии вкладки
  const [nowTs] = useState(() => Date.now());

  useEffect(() => {
    listServiceRequests().then(setOrders).catch(() => setOrders([]));
  }, []);

  const csv = () => {
    if (!orders) return;
    // CSV — только клиентские заказы (без анкет мастеров и служебных заявок)
    const rows = [['Дата', 'Услуга', 'Сайт', 'Статус', 'Цена', 'Телефон', 'Имя', 'Адрес']];
    for (const o of orders.filter(isRealOrder)) {
      rows.push([
        new Date(o.created_at).toLocaleString('ru-RU'),
        o.service_name,
        String(o.metadata?.domain || ''),
        STATUS_LABEL[o.status] || o.status,
        String(orderPrice(o) || ''),
        o.client_phone || '',
        o.client_name || '',
        o.address || '',
      ]);
    }
    const csvText = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
    const blob = new Blob(['﻿' + csvText], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `broverse-zayavki-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  if (!orders) {
    return <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-zinc-600" /></div>;
  }

  const clientOnly = orders.filter(isRealOrder);
  const periodStart = (() => {
    if (period === 'all') return 0;
    const d = new Date();
    d.setDate(d.getDate() - Number(period));
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  })();
  const scoped = clientOnly.filter((o) => new Date(o.created_at).getTime() >= periodStart);

  const withPrice = scoped.filter((o) => orderPrice(o) > 0);
  const total = withPrice.reduce((s, o) => s + orderPrice(o), 0);
  const doneList = withPrice.filter((o) => ['awaiting_payment', 'completed'].includes(o.status));
  const doneSum = doneList.reduce((s, o) => s + orderPrice(o), 0);
  const approvedList = withPrice.filter((o) => ['approved', 'accepted', 'awaiting_payment', 'completed'].includes(o.status));
  const approvedSum = approvedList.reduce((s, o) => s + orderPrice(o), 0);
  const avg = withPrice.length ? Math.round(total / withPrice.length) : 0;

  // Непрерывный ряд дневной выручки (пустые дни = 0) — для биржевой кривой
  const daily = ((): DailyPoint[] => {
    const dayStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const today = dayStart(nowTs);
    const defStart = new Date(today);
    defStart.setDate(defStart.getDate() - 29);
    let start = defStart.getTime();
    const sums = new Map<number, number>();
    for (const o of withPrice) {
      const ts = dayStart(Date.parse(o.created_at));
      if (!Number.isFinite(ts)) continue;
      sums.set(ts, (sums.get(ts) || 0) + orderPrice(o));
      if (ts < start) start = ts;
    }
    const out: DailyPoint[] = [];
    const cur = new Date(start);
    while (cur.getTime() <= today) {
      const ts = cur.getTime();
      out.push({ ts, value: sums.get(ts) || 0 });
      cur.setDate(cur.getDate() + 1);
    }
    return out;
  })();

  const byDomain = new Map<string, { count: number; sum: number }>();
  for (const o of withPrice) {
    const d = String(o.metadata?.domain || '—');
    const cur = byDomain.get(d) || { count: 0, sum: 0 };
    cur.count += 1;
    cur.sum += orderPrice(o);
    byDomain.set(d, cur);
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-1.5 p-1 bg-zinc-100 rounded-2xl">
        {([['7', '7 дней'], ['30', '30 дней'], ['all', 'Всё время']] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setPeriod(id)}
            className={`flex-1 py-2 rounded-xl text-[12px] font-bold transition-colors ${period === id ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500'}`}
          >
            {label}
          </button>
        ))}
      </div>

      <FinanceChart daily={daily} />

      <div className="grid grid-cols-2 gap-2.5">
        <Stat label="Сумма по заявкам" value={`${total.toLocaleString('ru-RU')} ₽`} sub={`${withPrice.length} шт. с ценой`} />
        <Stat label="Средний чек" value={`${avg.toLocaleString('ru-RU')} ₽`} />
        <Stat label="Одобрено к работе" value={`${approvedSum.toLocaleString('ru-RU')} ₽`} sub={`${approvedList.length} одобрено/в работе/выполнено`} />
        <Stat label="К оплате и выполнено" value={`${doneSum.toLocaleString('ru-RU')} ₽`} sub={`${doneList.length} заказов`} />
      </div>

      <div className="bg-white rounded-[18px] p-4 shadow-sm">
        <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 mb-2">По сайтам</p>
        <div className="space-y-1.5">
          {[...byDomain.entries()].sort((a, b) => b[1].sum - a[1].sum).map(([d, v]) => (
            <div key={d} className="flex items-center justify-between text-[12px]">
              <span className="font-bold text-zinc-700">{DOMAIN_LABEL[d] || d}</span>
              <span className="text-zinc-500">{v.count} шт.</span>
              <span className="font-bold text-zinc-900">{v.sum.toLocaleString('ru-RU')} ₽</span>
            </div>
          ))}
          {byDomain.size === 0 && <p className="text-[12px] text-zinc-600">За период нет заявок с ценой</p>}
        </div>
      </div>

      <button
        type="button"
        onClick={csv}
        className="w-full py-3 rounded-2xl bg-white text-zinc-800 text-[13px] font-bold shadow-sm active:scale-[0.98] transition-transform flex items-center justify-center gap-1.5"
      >
        <History size={14} /> Выгрузить клиентские заявки в CSV
      </button>

      <p className="text-[10px] text-zinc-500 px-1">
        Цены берутся из заявок клиентов. Итоговые суммы по факту работы считает руководитель.
      </p>
    </div>
  );
}

/* ────────────────────────── ЗАКРЫТЫЙ РАЗДЕЛ + ЧАТ ────────────────────────── */

function LockedSection({ label, onAsk, onBack }: { label: string; onAsk: () => void; onBack: () => void }) {
  const [sent, setSent] = useState(false);
  return (
    <div className="bg-white rounded-[24px] p-8 text-center shadow-sm">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1 text-[12px] font-bold text-zinc-500 hover:text-zinc-800 transition-colors active:scale-95 mb-4"
      >
        <ArrowLeft size={14} /> Назад
      </button>
      <div className="w-14 h-14 rounded-2xl bg-zinc-100 flex items-center justify-center mx-auto mb-4">
        <Lock size={22} className="text-zinc-600" />
      </div>
      <p className="text-[15px] font-bold text-zinc-900">Раздел «{label}» закрыт</p>
      <p className="text-[12px] text-zinc-600 mt-2 leading-relaxed max-w-[280px] mx-auto">
        Руководитель открывает разделы по мере необходимости. Можно сразу попросить — сообщение уйдёт в чат.
      </p>
      <button
        type="button"
        disabled={sent}
        onClick={() => { onAsk(); setSent(true); }}
        className="mt-5 px-5 py-3 rounded-2xl bg-zinc-900 text-white text-[13px] font-bold active:scale-95 transition-transform disabled:opacity-50 inline-flex items-center gap-1.5"
      >
        <Send size={14} /> {sent ? 'Отправлено руководителю' : 'Попросить открыть раздел'}
      </button>
    </div>
  );
}

type ChatMsg = { id: string; from: 'staff' | 'admin' | 'client' | 'master'; author?: string; login?: string; text: string; created_at: string; file?: { url: string; name: string; mime: string } | null };

/**
 * Лента одного треда (сотрудник / клиент / мастер / поддержка).
 * threadId — идентификатор треда (emp:/client:/master:); без него сотрудник читает свой тред.
 * mySide — чья сторона справа: 'staff' — пишет сотрудник, 'admin' — пишет руководитель.
 */
function ChatPanel({ threadId, mySide = 'staff', peerLabel }: { threadId?: string; mySide?: 'admin' | 'staff'; peerLabel?: string }) {
  const [msgs, setMsgs] = useState<ChatMsg[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [attach, setAttach] = useState<{ data: string; name: string; mime: string; size: number } | null>(null);
  const [fileErr, setFileErr] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const pickFile = (f: File | null | undefined) => {
    setFileErr('');
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { setFileErr('Файл больше 5 МБ'); return; }
    const reader = new FileReader();
    reader.onload = () => setAttach({ data: String(reader.result || ''), name: f.name, mime: f.type || 'application/octet-stream', size: f.size });
    reader.readAsDataURL(f);
  };

  const load = useCallback(async () => {
    const url = threadId ? `/api/admin/chat?with=${encodeURIComponent(threadId)}` : '/api/admin/chat';
    const r = await fetch(url).catch(() => null);
    if (r && r.ok) {
      const d = await r.json().catch(() => null);
      setMsgs(Array.isArray(d?.messages) ? d.messages : []);
    } else setMsgs([]);
  }, [threadId]);

  useEffect(() => {
    const t = setInterval(load, 5000);
    queueMicrotask(load);
    return () => clearInterval(t);
  }, [load]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if ((!t && !attach) || busy) return;
    setBusy(true);
    try {
      let file: ChatMsg['file'] = null;
      if (attach) {
        const up = await fetch('/api/admin/chat-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: attach.name, data: attach.data }),
        });
        const ud = await up.json().catch(() => ({}));
        if (!up.ok) { setFileErr(ud.error || 'Не удалось загрузить файл'); return; }
        file = { url: ud.url, name: ud.name, mime: ud.mime };
      }
      await fetch('/api/admin/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(threadId ? { to: threadId } : {}), text: t, ...(file ? { file } : {}) }),
      }).catch(() => {});
      setText('');
      setAttach(null);
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (!msgs) {
    return <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-zinc-600" /></div>;
  }

  return (
    <div>
      <div className="space-y-2 py-1 min-h-[200px]">
        {msgs.length === 0 && (
          <p className="text-center text-[12px] text-zinc-600 py-8">
            Сообщений пока нет. Напишите первым — собеседник увидит сообщение в своём кабинете.
          </p>
        )}
        {msgs.map((m) => {
          const own = m.from === mySide;
          const author = own ? '' : (m.author || m.login || '');
          return (
            <div key={m.id} className={`flex ${own ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[75%] rounded-2xl px-3.5 py-2.5 ${own ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-800 shadow-sm'}`}>
                {m.file && (m.file.mime.startsWith('image/') ? (
                  <a href={m.file.url} target="_blank" rel="noreferrer" className="block mb-1">
                    <img src={m.file.url} alt={m.file.name} className="rounded-xl max-w-[220px] max-h-[220px] object-cover" />
                  </a>
                ) : (
                  <a href={m.file.url} target="_blank" rel="noreferrer" className={`flex items-center gap-2 rounded-xl px-3 py-2 mb-1 text-[12.5px] font-semibold max-w-[240px] ${own ? 'bg-white/15 text-white' : 'bg-zinc-100 text-zinc-700'}`}>
                    <Paperclip size={13} className="shrink-0" />
                    <span className="truncate">{m.file.name}</span>
                  </a>
                ))}
                {m.text && <p className="text-[13px] leading-snug break-words">{m.text}</p>}
                <p className="text-[9px] mt-1 text-zinc-500">
                  {author ? `${author} · ` : ''}{new Date(m.created_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
            </div>
          );
        })}
      </div>
      {fileErr && <p className="text-[11.5px] font-semibold text-red-500 mt-2">{fileErr}</p>}
      {attach && (
        <div className="flex items-center gap-2 bg-zinc-100 rounded-xl px-3 py-2 mt-3">
          <Paperclip size={13} className="text-zinc-500 shrink-0" />
          <span className="text-[12px] text-zinc-700 font-semibold truncate flex-1">{attach.name}</span>
          <span className="text-[10px] text-zinc-400 shrink-0">{Math.max(1, Math.round(attach.size / 1024))} КБ</span>
          <button type="button" onClick={() => setAttach(null)} aria-label="Убрать файл" className="shrink-0">
            <X size={14} className="text-zinc-400 hover:text-zinc-700" />
          </button>
        </div>
      )}
      <form onSubmit={send} className="flex gap-2 mt-3 sticky bottom-3">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          aria-label="Прикрепить файл"
          className="shrink-0 w-10 rounded-xl bg-zinc-100 text-zinc-600 flex items-center justify-center active:scale-95 transition-transform hover:bg-zinc-200"
        >
          <Paperclip size={15} />
        </button>
        <input
          ref={fileRef}
          type="file"
          className="hidden"
          onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }}
        />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={peerLabel ? `Сообщение: ${peerLabel}…` : threadId ? 'Сообщение…' : 'Сообщение руководителю…'}
          className={INPUT}
          maxLength={1000}
        />
        <button
          type="submit"
          disabled={busy || (!text.trim() && !attach)}
          className="shrink-0 px-4 rounded-xl bg-zinc-900 text-white text-[12px] font-bold active:scale-95 transition-transform disabled:opacity-40"
        >
          <Send size={15} />
        </button>
      </form>
    </div>
  );
}

type ChatListItem = {
  id: string;
  title: string;
  kind: 'employee' | 'client' | 'master' | 'support';
  role?: string | null;
  account_deleted?: boolean;
  legacy_status?: string | null;
  count: number;
  last: ChatMsg | null;
  fresh?: boolean;
};

const CHAT_KIND_LABEL: Record<string, string> = {
  employee: 'Сотрудник',
  client: 'Клиент',
  master: 'Мастер',
  support: 'Поддержка',
};

const LEGACY_STATUS_LABEL: Record<string, string> = {
  open: 'открыт',
  answered: 'отвечен',
  closed: 'закрыт',
};

function chatBadge(c: ChatListItem): string {
  if (c.kind === 'employee') return c.role || 'Сотрудник';
  if (c.kind === 'support' && c.legacy_status && LEGACY_STATUS_LABEL[c.legacy_status]) {
    return `Поддержка · ${LEGACY_STATUS_LABEL[c.legacy_status]}`;
  }
  return CHAT_KIND_LABEL[c.kind] || 'Чат';
}

function ChatTab({ session }: { session: Session }) {
  const isChief = session.roles.includes('team');
  const [list, setList] = useState<ChatListItem[] | null>(null);
  const [filter, setFilter] = useState<'all' | 'employee' | 'client' | 'master' | 'support'>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [openTitle, setOpenTitle] = useState('');
  const [legacyPending, setLegacyPending] = useState(0);
  const [importing, setImporting] = useState(false);

  const reloadList = () =>
    fetch('/api/admin/chat?list=1')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setList(Array.isArray(d?.chats) ? d.chats : []))
      .catch(() => setList([]));

  useEffect(() => {
    if (!isChief) return;
    fetch('/api/admin/chat/import')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setLegacyPending(Number(d?.pending) || 0))
      .catch(() => {});
  }, [isChief]);

  const runImport = async () => {
    if (importing) return;
    setImporting(true);
    try {
      const r = await fetch('/api/admin/chat/import', { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setLegacyPending(0);
        await reloadList();
      }
      return d;
    } finally {
      setImporting(false);
    }
  };

  useEffect(() => {
    if (!isChief) return;
    let alive = true;
    const load = () =>
      fetch('/api/admin/chat?list=1')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (alive) setList(Array.isArray(d?.chats) ? d.chats : []); })
        .catch(() => { if (alive) setList([]); });
    load();
    const t = setInterval(load, 8000);
    return () => { alive = false; clearInterval(t); };
  }, [isChief]);

  if (!isChief) {
    return (
      <div className="bg-white rounded-[24px] p-4 shadow-sm">
        <p className="text-[12px] font-bold text-zinc-900 mb-3">Чат с руководителем</p>
        <ChatPanel />
      </div>
    );
  }

  if (openId) {
    return (
      <div>
        <button
          type="button"
          onClick={() => { setOpenId(null); setOpenTitle(''); }}
          className="mb-3 px-3 py-1.5 rounded-full bg-white text-[11px] font-bold text-zinc-500 shadow-sm"
        >
          ← Все чаты
        </button>
        <div className="flex items-center gap-2 mb-2 px-1">
          <p className="text-[12px] font-bold text-zinc-900">{openTitle}</p>
          <span className="px-2 py-0.5 rounded-full bg-zinc-100 text-[10px] font-bold text-zinc-500">
            {CHAT_KIND_LABEL[list?.find((c) => c.id === openId)?.kind || 'employee']}
          </span>
        </div>
        {(list?.find((c) => c.id === openId)?.kind || '') === 'client' && (
          <p className="text-[10.5px] text-zinc-500 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2 mb-2 leading-snug">
            Клиент может быть не в сети — сообщение он увидит при следующем открытии чата
            или в Telegram-боте. Ответ не теряется.
          </p>
        )}
        <ChatPanel threadId={openId} mySide="admin" peerLabel={openTitle} />
      </div>
    );
  }

  if (list === null) {
    return <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-zinc-600" /></div>;
  }

  const counts = {
    employee: list.filter((c) => c.kind === 'employee').length,
    client: list.filter((c) => c.kind === 'client').length,
    master: list.filter((c) => c.kind === 'master').length,
    support: list.filter((c) => c.kind === 'support').length,
  };
  const filtered = list.filter((c) => filter === 'all' || c.kind === filter);

  const FILTERS: { id: 'all' | 'employee' | 'client' | 'master' | 'support'; label: string }[] = [
    { id: 'all', label: `Все (${list.length})` },
    { id: 'employee', label: `Сотрудники (${counts.employee})` },
    { id: 'client', label: `Клиенты (${counts.client})` },
    { id: 'master', label: `Мастера (${counts.master})` },
    { id: 'support', label: `Поддержка (${counts.support})` },
  ];

  return (
    <div className="space-y-2">
      <p className="text-[11px] text-zinc-600 px-1">
        Общая переписка: сотрудники, клиенты и мастера пишут со своих кабинетов — вы отвечаете здесь.
        История хранится, даже если кабинет удалён.
      </p>

      {legacyPending > 0 && (
        <div className="bg-white rounded-[16px] p-3.5 shadow-sm flex items-center gap-3">
          <span className="w-9 h-9 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <History size={15} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-bold text-zinc-900">Старые обращения поддержки: {legacyPending}</p>
            <p className="text-[10px] text-zinc-500">История из прежней админки — перенести в новые чаты</p>
          </div>
          <button
            type="button"
            disabled={importing}
            onClick={() => void runImport()}
            className="shrink-0 px-3.5 py-2 rounded-xl bg-zinc-900 text-white text-[11px] font-bold active:scale-95 transition-transform disabled:opacity-50"
          >
            {importing ? '…' : 'Импортировать'}
          </button>
        </div>
      )}

      <div className="flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`flex-shrink-0 px-3.5 py-1.5 rounded-full text-[11px] font-bold transition-colors ${filter === f.id ? 'bg-zinc-900 text-white shadow-sm' : 'bg-white text-zinc-500 shadow-sm'}`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 && (
        <div className="bg-white rounded-[20px] p-8 text-center shadow-sm">
          <MessageSquare size={26} className="text-zinc-500 mx-auto mb-2" />
          <p className="text-[13px] text-zinc-600">Чатов пока нет</p>
        </div>
      )}

      {filtered.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={() => { setOpenId(c.id); setOpenTitle(c.title); }}
          className="w-full text-left bg-white rounded-[16px] p-3.5 shadow-sm flex items-center gap-3 active:scale-[0.99] transition-transform"
        >
          <span className="w-9 h-9 rounded-full bg-zinc-900 text-white text-[12px] font-black flex items-center justify-center shrink-0">
            {c.title.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <p className="text-[13px] font-bold text-zinc-900 truncate">{c.title}</p>
              <span className="px-1.5 py-0.5 rounded-full bg-zinc-100 text-[9px] font-bold text-zinc-500 shrink-0">
                {chatBadge(c)}
              </span>
              {c.account_deleted && (
                <span className="px-1.5 py-0.5 rounded-full bg-red-50 text-[9px] font-bold text-red-500 shrink-0">
                  кабинет удалён
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-600 truncate">
              {c.last
                ? `${c.last.from === 'admin' ? 'Вы: ' : ''}${c.last.text}`
                : c.fresh
                  ? 'Нет сообщений — напишите первым'
                  : ''}
            </p>
          </div>
          <span className="text-[10px] text-zinc-400 shrink-0">{c.count || ''}</span>
          <ChevronRight size={15} className="text-zinc-500 shrink-0" />
        </button>
      ))}
    </div>
  );
}

/* ────────────────────────── КОМАНДА / ИНВАЙТЫ ────────────────────────── */

const ROLE_TEMPLATES: { label: string; roles: string[] }[] = [
  { label: 'Руководитель', roles: ['overview', 'requests', 'tasks', 'feedback', 'catalog', 'mirror', 'masters', 'team', 'chief'] },
  { label: 'Администратор', roles: ['overview', 'requests', 'feedback', 'tasks'] },
  { label: 'Бухгалтер', roles: ['overview', 'finance'] },
  { label: 'Дизайнер/контент', roles: ['overview', 'catalog', 'mirror'] },
  { label: 'Менеджер мастеров', roles: ['overview', 'masters', 'tasks'] },
  { label: 'Модератор заявок', roles: ['overview', 'requests', 'feedback'] },
  { label: 'Наблюдатель', roles: ['overview'] },
  { label: 'Служба поддержки', roles: ['overview', 'feedback', 'requests'] },
];

/** Готовое сообщение-доступ для сотрудника (копируется в буфер) */
const accessMessage = (login: string, name: string, roles: string[], title?: string) =>
  `Доступ в кабинет BroVerse\n\n` +
  `Ссылка: https://broverse-client.vercel.app/admin/${login}\n` +
  `Логин: ${login}\n` +
  `Имя: ${name}\n` +
  (title ? `Должность: ${title}\n` : '') +
  `\nПри первом входе зададите свой пароль.\n` +
  `Разделы: ${roles.map((r) => ROLE_LABEL[r]).filter(Boolean).join(', ') || '—'}`;

const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

/** Логин из имени: «Алина Смирнова» → «alina-smirnova» */
const toLogin = (s: string): string =>
  s
    .toLowerCase()
    .split('')
    .map((ch) => TRANSLIT[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);

function TeamTab({ session }: { session: Session }) {
  const canManage = session.login === 'admin' || session.roles.includes('team');
  const [admins, setAdmins] = useState<{ login: string; display_name: string; roles: string[]; password_set_at: string | null; last_login_at: string | null; avatar_url?: string | null; title?: string | null; phone?: string | null }[] | null>(null);
  const [newLogin, setNewLogin] = useState('');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newRoles, setNewRoles] = useState<string[]>(['requests']);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<Record<string, { action: string; created_at: string }[]>>({});
  const [accessFor, setAccessFor] = useState<string | null>(null);
  const [chatWith, setChatWith] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pwFor, setPwFor] = useState<string | null>(null);
  const [pwValue, setPwValue] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [phoneFor, setPhoneFor] = useState<string | null>(null);
  const [phoneValue, setPhoneValue] = useState('');
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [phoneMsg, setPhoneMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async () => {
    const [r, au] = await Promise.all([
      fetch('/api/admin/users'),
      fetch('/api/admin/audit').catch(() => null),
    ]);
    if (r.ok) {
      const d = await r.json();
      setAdmins(d.admins || []);
    }
    if (au && au.ok) {
      const d = await au.json().catch(() => null);
      const map: Record<string, { action: string; created_at: string }[]> = {};
      for (const e of (d?.entries || []) as AuditEntry[]) {
        if (e.action === 'login' || e.action === 'logout') continue;
        if ((map[e.actor_login] || []).length < 3) {
          (map[e.actor_login] = map[e.actor_login] || []).push({ action: AUDIT_ACTION_LABEL[e.action] || e.action, created_at: e.created_at });
        }
      }
      setActivity(map);
    }
  }, []);

  useEffect(() => { queueMicrotask(load); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFormError('');
    try {
      const r = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: newLogin, display_name: newName, roles: newRoles, ...(newPhone.trim() ? { phone: newPhone.trim() } : {}) }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        setFormError(d.error || 'Не удалось добавить');
      } else {
        setNewLogin('');
        setNewName('');
        setNewPhone('');
        setNewRoles(['requests']);
        await load();
      }
    } finally {
      setBusy(false);
    }
  };

  const toggleRole = async (login: string, role: string) => {
    const target = admins?.find((a) => a.login === login);
    if (!target) return;
    const roles = target.roles.includes(role)
      ? target.roles.filter((r) => r !== role)
      : [...target.roles, role];
    await fetch('/api/admin/users', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login, roles }),
    }).catch(() => {});
    await load();
  };

  const removeCabinet = async (login: string) => {
    if (!window.confirm(`Удалить кабинет @${login}? Сотрудник потеряет доступ немедленно.`)) return;
    await fetch('/api/admin/users', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ login }),
    }).catch(() => {});
    await load();
  };

  const changePassword = async (login: string, mode: 'set' | 'reset') => {
    setPwBusy(true);
    setPwMsg(null);
    try {
      const r = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          mode === 'set'
            ? { login, action: 'set_password', new_password: pwValue }
            : { login, action: 'reset_password' }
        ),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setPwMsg({
          type: 'ok',
          text: mode === 'set'
            ? 'Пароль задан. Старые входы отключены — отправьте его сотруднику.'
            : 'Пароль сброшен. Сотрудник задаст новый при следующем входе.',
        });
        setPwValue('');
        await load();
      } else {
        setPwMsg({ type: 'err', text: d.error || 'Не удалось изменить пароль' });
      }
    } finally {
      setPwBusy(false);
    }
  };

  const changePhone = async (login: string) => {
    setPhoneBusy(true);
    setPhoneMsg(null);
    try {
      const r = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login, action: 'set_phone', phone: phoneValue }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setPhoneMsg({ type: 'ok', text: phoneValue.trim() ? 'Телефон сохранён — на него будут приходить коды входа.' : 'Телефон удалён.' });
        setPhoneValue('');
        await load();
      } else {
        setPhoneMsg({ type: 'err', text: d.error || 'Не удалось сохранить телефон' });
      }
    } finally {
      setPhoneBusy(false);
    }
  };

  if (!admins) {
    return <div className="flex justify-center py-16"><Loader2 size={22} className="animate-spin text-zinc-600" /></div>;
  }

  return (
    <div className="space-y-3">
      <p className="text-[11px] text-zinc-600 px-1">
        У каждого кабинета своя ссылка: broverse-client.vercel.app/admin/логин. Сотрудник входит по логину;
        пароль создаёт сам при первом входе, а при смене человека — «Сменить пароль» здесь.
      </p>

      {admins.map((a) => (
        <div key={a.login} className="bg-white rounded-[18px] p-4 shadow-sm">
          <div className="flex items-center gap-2.5 mb-1">
            {a.avatar_url ? (
              <img src={a.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover shrink-0" />
            ) : (
              <span className="w-9 h-9 rounded-full bg-zinc-900 text-white text-[12px] font-black flex items-center justify-center shrink-0">
                {(a.display_name || a.login).slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="text-[13px] font-bold text-zinc-900">{a.display_name || a.login}</span>
            <span className="text-[11px] text-zinc-600">@{a.login}</span>
            {a.phone && <span className="text-[11px] text-zinc-500">{a.phone}</span>}
            <span className={`ml-auto text-[10px] font-bold px-2 py-0.5 rounded-full ${a.password_set_at ? 'bg-zinc-100 text-zinc-500' : 'bg-zinc-900 text-white'}`}>
              {a.password_set_at ? 'пароль задан' : 'ждёт первый вход'}
            </span>
          </div>
          <p className="text-[10px] text-zinc-600 mb-2">
            {a.last_login_at
              ? `Входил: ${new Date(a.last_login_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })}`
              : 'Ещё не входил'}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {Object.keys(ROLE_LABEL).map((r) => {
              const on = a.roles.includes(r);
              return (
                <button
                  key={r}
                  type="button"
                  disabled={!canManage || a.login === session.login && r === 'team' && on && a.roles.filter(x => x !== 'team').length === 0}
                  onClick={() => toggleRole(a.login, r)}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition-colors ${on ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600'} disabled:opacity-40`}
                >
                  {ROLE_LABEL[r]}
                </button>
              );
            })}
          </div>
          {activity[a.login]?.length > 0 && (
            <p className="text-[10px] text-zinc-600 mt-2">
              Действия: {activity[a.login].map((x) => `${x.action} · ${new Date(x.created_at).toLocaleDateString('ru-RU')}`).join(' | ')}
            </p>
          )}
          {canManage && a.login !== session.login && (
            <>
              <div className="flex gap-1.5 mt-3 pt-3 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => { setAccessFor(a.login); setCopied(false); }}
                  className="flex-1 py-2 rounded-xl bg-zinc-900 text-white text-[11px] font-bold active:scale-95 transition-transform"
                >
                  Отправить доступ
                </button>
                <button
                  type="button"
                  onClick={() => setChatWith(a.login)}
                  className="px-4 py-2 rounded-xl bg-zinc-100 text-zinc-700 text-[11px] font-bold active:scale-95 transition-transform"
                >
                  Чат
                </button>
              </div>
              <div className="flex gap-1.5 mt-1.5">
                <button
                  type="button"
                  onClick={() => { setPwFor(a.login); setPwValue(''); setPwMsg(null); }}
                  className="flex-1 py-2 rounded-xl bg-white border border-zinc-200 text-zinc-700 text-[11px] font-bold flex items-center justify-center gap-1.5 active:scale-95 transition-transform"
                >
                  <KeyRound size={12} /> Сменить пароль
                </button>
                <button
                  type="button"
                  onClick={() => { setPhoneFor(a.login); setPhoneValue(a.phone || ''); setPhoneMsg(null); }}
                  className="flex-1 py-2 rounded-xl bg-white border border-zinc-200 text-zinc-700 text-[11px] font-bold flex items-center justify-center gap-1.5 active:scale-95 transition-transform"
                >
                  <Send size={12} /> Телефон
                </button>
                <button
                  type="button"
                  onClick={() => removeCabinet(a.login)}
                  className="px-4 py-2 rounded-xl bg-white border border-zinc-200 text-zinc-600 text-[11px] font-bold active:scale-95 transition-transform"
                >
                  Удалить
                </button>
              </div>
            </>
          )}
        </div>
      ))}

      {canManage && (
        <form onSubmit={add} className="bg-white rounded-[18px] p-4 shadow-sm space-y-2">
          <p className="text-[12px] font-bold text-zinc-900">Новый сотрудник</p>
          <input value={newLogin} onChange={(e) => setNewLogin(e.target.value)} placeholder="Логин" className={INPUT} autoCapitalize="none" />
          <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Имя и фамилия" className={INPUT} />
          <input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="Телефон для SMS-входа (необязательно)" className={INPUT} inputMode="tel" />
          <div>
            <p className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider mb-1.5">Шаблон доступа</p>
            <div className="flex flex-wrap gap-1.5">
              {ROLE_TEMPLATES.map((tp) => (
                <button
                  key={tp.label}
                  type="button"
                  onClick={() => setNewRoles(tp.roles)}
                  className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-white text-zinc-700 border border-zinc-300 active:scale-95 transition-transform"
                >
                  {tp.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-[10px] font-bold text-zinc-600 uppercase tracking-wider mb-1.5">Роли</p>
            <div className="flex flex-wrap gap-1.5">
              {Object.keys(ROLE_LABEL).map((r) => {
                const on = newRoles.includes(r);
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setNewRoles((p) => (p.includes(r) ? p.filter((x) => x !== r) : [...p, r]))}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-bold transition-colors ${on ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600'}`}
                  >
                    {ROLE_LABEL[r]}
                  </button>
                );
              })}
            </div>
          </div>
          {formError && <p className="text-[11px] text-zinc-800 font-semibold">{formError}</p>}
          <button
            type="submit"
            disabled={busy || !newLogin.trim() || !newName.trim()}
            className="w-full py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-40"
          >
            <Plus size={13} /> Пригласить
          </button>
        </form>
      )}

      {accessFor && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-4" onClick={() => setAccessFor(null)}>
          <div className="w-full max-w-[400px] bg-white rounded-[24px] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="text-[14px] font-bold text-zinc-900 mb-1">Доступ для @{accessFor}</p>
            <p className="text-[11px] text-zinc-600 mb-3">Скопируйте и отправьте сотруднику в Telegram или мессенджер.</p>
            <textarea
              readOnly
              value={accessMessage(accessFor, admins?.find((x) => x.login === accessFor)?.display_name || accessFor, admins?.find((x) => x.login === accessFor)?.roles || [], admins?.find((x) => x.login === accessFor)?.title || '')}
              rows={7}
              className={`${INPUT} resize-none font-mono text-[11px]`}
              onFocus={(e) => e.currentTarget.select()}
            />
            <div className="flex gap-2 mt-3">
              <button
                type="button"
                onClick={async () => {
                  const text = accessMessage(accessFor, admins?.find((x) => x.login === accessFor)?.display_name || accessFor, admins?.find((x) => x.login === accessFor)?.roles || [], admins?.find((x) => x.login === accessFor)?.title || '');
                  try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setCopied(false); }
                }}
                className="flex-1 py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold active:scale-95 transition-transform"
              >
                {copied ? 'Скопировано ✓' : 'Скопировать'}
              </button>
              <button
                type="button"
                onClick={() => setAccessFor(null)}
                className="px-4 py-2.5 rounded-xl bg-zinc-100 text-zinc-600 text-[12px] font-bold active:scale-95 transition-transform"
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}

      {pwFor && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-4" onClick={() => { setPwFor(null); setPwMsg(null); }}>
          <div className="w-full max-w-[400px] bg-white rounded-[24px] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="text-[14px] font-bold text-zinc-900 mb-1">Пароль: @{pwFor}</p>
            <p className="text-[11px] text-zinc-600 mb-3 leading-relaxed">
              Кабинет постоянный: меняется только пароль — ссылка и логин те же.
              Все старые входы сотрудника отключаются сразу.
            </p>
            <input
              type="password"
              value={pwValue}
              onChange={(e) => setPwValue(e.target.value)}
              placeholder="Новый пароль (от 6 символов)"
              className={INPUT}
            />
            {pwMsg && (
              <p className={`text-[11px] font-semibold mt-2 ${pwMsg.type === 'ok' ? 'text-zinc-900' : 'text-zinc-700'}`}>
                {pwMsg.text}
              </p>
            )}
            <button
              type="button"
              disabled={pwBusy || pwValue.length < 6}
              onClick={() => changePassword(pwFor, 'set')}
              className="w-full mt-3 py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold active:scale-[0.98] transition-transform disabled:opacity-40"
            >
              {pwBusy ? '…' : 'Задать новый пароль'}
            </button>
            <div className="flex items-center gap-2 my-3">
              <span className="flex-1 h-px bg-zinc-100" />
              <span className="text-[10px] text-zinc-500 font-bold">ИЛИ</span>
              <span className="flex-1 h-px bg-zinc-100" />
            </div>
            <button
              type="button"
              disabled={pwBusy}
              onClick={() => changePassword(pwFor, 'reset')}
              className="w-full py-2.5 rounded-xl bg-zinc-100 text-zinc-700 text-[12px] font-bold active:scale-[0.98] transition-transform disabled:opacity-40"
            >
              Сбросить — сотрудник задаст при входе
            </button>
            <button
              type="button"
              onClick={() => { setPwFor(null); setPwMsg(null); }}
              className="w-full mt-2 py-2.5 rounded-xl bg-white border border-zinc-200 text-zinc-500 text-[12px] font-bold active:scale-[0.98] transition-transform"
            >
              Закрыть
            </button>
          </div>
        </div>
      )}

      {phoneFor && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-4" onClick={() => { setPhoneFor(null); setPhoneMsg(null); }}>
          <div className="w-full max-w-[400px] bg-white rounded-[24px] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <p className="text-[14px] font-bold text-zinc-900 mb-1">Телефон: @{phoneFor}</p>
            <p className="text-[11px] text-zinc-600 mb-3 leading-relaxed">
              На этот номер придёт SMS-код при первом входе сотрудника
              и при восстановлении пароля. Пустое поле — убрать телефон.
            </p>
            <input
              type="tel"
              inputMode="tel"
              value={phoneValue}
              onChange={(e) => setPhoneValue(e.target.value)}
              placeholder="+7 (999) 123-45-67"
              className={INPUT}
            />
            {phoneMsg && (
              <p className={`text-[11px] font-semibold mt-2 ${phoneMsg.type === 'ok' ? 'text-zinc-900' : 'text-zinc-700'}`}>
                {phoneMsg.text}
              </p>
            )}
            <button
              type="button"
              disabled={phoneBusy}
              onClick={() => changePhone(phoneFor)}
              className="w-full mt-3 py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold active:scale-[0.98] transition-transform disabled:opacity-40"
            >
              {phoneBusy ? '…' : 'Сохранить телефон'}
            </button>
            <button
              type="button"
              onClick={() => { setPhoneFor(null); setPhoneMsg(null); }}
              className="w-full mt-2 py-2.5 rounded-xl bg-white border border-zinc-200 text-zinc-500 text-[12px] font-bold active:scale-[0.98] transition-transform"
            >
              Закрыть
            </button>
          </div>
        </div>
      )}

      {chatWith && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-4" onClick={() => setChatWith(null)}>
          <div className="w-full max-w-[420px] max-h-[85vh] overflow-y-auto bg-white rounded-[24px] p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <p className="text-[13px] font-bold text-zinc-900">
                Чат: {admins?.find((a) => a.login === chatWith)?.display_name || `@${chatWith}`}
              </p>
              <button type="button" onClick={() => setChatWith(null)} className="w-8 h-8 rounded-full bg-zinc-100 flex items-center justify-center text-zinc-500">
                <X size={15} />
              </button>
            </div>
            <ChatPanel threadId={`emp:${chatWith}`} mySide="admin" peerLabel={admins?.find((a) => a.login === chatWith)?.display_name || chatWith} />
          </div>
        </div>
      )}
    </div>
  );
}

/* ────────────────────────── ПРОФИЛЬ (пароль) ────────────────────────── */

function ProfilePanel({ session, onClose, onLogout, onAvatar, onName }: { session: Session; onClose: () => void; onLogout: () => void; onAvatar: (url: string) => void; onName: (name: string) => void }) {
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(session.display_name || '');
  const [nameBusy, setNameBusy] = useState(false);

  const saveName = async () => {
    const n = name.trim();
    if (!n || n === (session.display_name || '') || nameBusy) return;
    setNameBusy(true);
    try {
      const r = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: session.login, action: 'set_profile', display_name: n }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) onName(d.display_name || n);
      else window.alert(d.error || 'Не удалось сохранить имя');
    } finally {
      setNameBusy(false);
    }
  };

  const change = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch('/api/admin/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ old_password: oldPassword, new_password: newPassword }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setMsg({ type: 'ok', text: 'Пароль обновлён' });
        setOldPassword('');
        setNewPassword('');
      } else {
        setMsg({ type: 'err', text: d.error || 'Не удалось сменить пароль' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/45" onClick={onClose} />
      <div className="relative w-full sm:max-w-[380px] mx-4 mb-0 sm:mb-0 bg-white rounded-t-[24px] sm:rounded-[24px] p-6 shadow-2xl max-h-[90vh] overflow-y-auto anim-sheet">
        <div className="flex items-center gap-3 mb-4">
          <label
            className="relative w-11 h-11 rounded-full bg-zinc-900 flex items-center justify-center text-white font-black overflow-hidden cursor-pointer group shrink-0"
            title="Заменить фото"
          >
            {session.avatar_url ? (
              <img src={session.avatar_url} alt="" className="w-full h-full object-cover" />
            ) : (
              <span className="w-full h-full flex items-center justify-center">
                {(session.display_name || session.login).slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="absolute inset-0 bg-black/45 text-white text-[8px] font-bold flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
              Фото
            </span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                const up = await uploadAvatar(f);
                if (up.error) { window.alert(up.error); return; }
                if (up.url && (await setAvatarFor(session.login, up.url))) onAvatar(up.url);
              }}
            />
          </label>
          <div className="min-w-0">
            <p className="text-[15px] font-bold text-zinc-900 truncate">{session.display_name || session.login}</p>
            <p className="text-[11px] text-zinc-600">@{session.login}</p>
          </div>
          <button type="button" onClick={onClose} className="ml-auto text-[11px] font-bold text-zinc-600 px-2 py-1">Закрыть</button>
        </div>

        <div className="flex flex-wrap gap-1.5 mb-4">
          {session.roles.map((r) => (
            <span key={r} className="px-2.5 py-1 rounded-full bg-zinc-100 text-zinc-700 text-[10px] font-bold">
              {ROLE_LABEL[r] || r}
            </span>
          ))}
        </div>
        {session.last_login_at && (
          <p className="text-[10px] text-zinc-600 mb-4">
            Последний вход: {new Date(session.last_login_at).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })}
          </p>
        )}

        <div className="border-t border-zinc-100 pt-4 mb-4">
          <p className="text-[12px] font-bold text-zinc-900 mb-2">Моё имя</p>
          <div className="flex gap-1.5">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              placeholder="Как вас называть"
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-zinc-200 text-[13px] outline-none focus:border-zinc-400"
            />
            <button
              type="button"
              onClick={saveName}
              disabled={nameBusy || !name.trim() || name.trim() === (session.display_name || '')}
              className="shrink-0 px-3.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold disabled:opacity-40"
            >
              {nameBusy ? '…' : 'Сохранить'}
            </button>
          </div>
          <p className="text-[10px] text-zinc-600 mt-1.5">Фото профиля — нажмите на аватар выше.</p>
        </div>

        <form onSubmit={change} className="space-y-2 border-t border-zinc-100 pt-4">
          <p className="text-[12px] font-bold text-zinc-900">Смена пароля</p>
          <input type="password" value={oldPassword} onChange={(e) => setOldPassword(e.target.value)} placeholder="Текущий пароль" className={INPUT} />
          <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Новый пароль (от 6)" className={INPUT} />
          {msg && (
            <p className={`text-[11px] font-semibold ${msg.type === 'ok' ? 'text-zinc-900' : 'text-zinc-700'}`}>{msg.text}</p>
          )}
          <button type="submit" disabled={busy || !oldPassword || newPassword.length < 6} className="w-full py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold disabled:opacity-40">
            {busy ? '…' : 'Сменить пароль'}
          </button>
        </form>

        <button
          type="button"
          onClick={onLogout}
          className="w-full mt-4 py-2.5 rounded-xl bg-zinc-900 text-white text-[12px] font-bold flex items-center justify-center gap-1.5"
        >
          <LogOut size={13} /> Выйти
        </button>
      </div>
    </div>
  );
}


/* ───────────────── ЗАКРЫТЫЙ КАБИНЕТ РУКОВОДИТЕЛЯ (для гостей) ───────────────── */

/* ────────────────────────── ССЫЛКИ НА ПРОЕКТ (руководитель) ────────────────────────── */

/** Пароль раздела (тот же код доступа, что на закрытых сайтах) */
const LINKS_ACCESS_CODE = '0021';

type ProjectLink = { label: string; path: string; always?: boolean };

const PROJECT_LINK_GROUPS: { title: string; note: string; base: string; items: ProjectLink[] }[] = [
  {
    title: 'Кабинет мастеров',
    note: 'broverse-masters.vercel.app — вход мастеров по телефону, кабинет, сайты брендов',
    base: 'https://broverse-masters.vercel.app',
    items: [
      { label: 'Кабинет (главная)', path: '/' },
      { label: 'Лендинг кабинета', path: '/master' },
      { label: 'BroRent', path: '/rent' },
      { label: 'BroWash', path: '/wash' },
      { label: 'BroMove', path: '/move' },
      { label: 'BroFrame', path: '/frame' },
      { label: 'BroBuild', path: '/build' },
      { label: 'Политика ПДн (открыта всем)', path: '/privacy', always: true },
      { label: 'Публичная заглушка', path: '/coming-soon', always: true },
    ],
  },
  {
    title: 'Песочница (клиентский хаб)',
    note: 'broverse-client.vercel.app — хаб 6 сайтов, услуги, чат, кабинеты',
    base: 'https://broverse-client.vercel.app',
    items: [
      { label: 'Главная', path: '/' },
      { label: 'Мастера', path: '/masters' },
      { label: 'Услуги BroWash', path: '/services/wash' },
      { label: 'Услуги BroBuild', path: '/services/build' },
      { label: 'Услуги BroFrame', path: '/services/frame' },
      { label: 'Услуги BroMove', path: '/services/move' },
      { label: 'Услуги BroRent', path: '/services/rent' },
      { label: 'Услуги BroGarden', path: '/services/garden' },
      { label: 'Услуги BroVerse', path: '/services/verse' },
      { label: 'Чат', path: '/chat' },
      { label: 'Политика ПДн (открыта всем)', path: '/privacy', always: true },
      { label: 'Публичная заглушка', path: '/coming-soon', always: true },
    ],
  },
];

function projectLinkUrl(base: string, item: ProjectLink): string {
  return item.always ? `${base}${item.path}` : `${base}${item.path}?access=${LINKS_ACCESS_CODE}`;
}

function LinksTab() {
  const [unlocked, setUnlocked] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('bv_links_unlocked') === '1';
  });
  const [pass, setPass] = useState('');
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState<string | null>(null);

  const unlock = () => {
    if (pass.trim() !== LINKS_ACCESS_CODE) {
      setErr('Неверный пароль');
      return;
    }
    window.localStorage.setItem('bv_links_unlocked', '1');
    setUnlocked(true);
    setErr('');
    setPass('');
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
      setTimeout(() => setCopied(null), 1500);
    } catch { /* clipboard недоступен */ }
  };

  if (!unlocked) {
    return (
      <div className="max-w-[420px] mx-auto mt-12 bg-white rounded-3xl border border-zinc-200 p-6 text-center shadow-sm">
        <div className="w-12 h-12 rounded-2xl bg-zinc-100 flex items-center justify-center mx-auto mb-4">
          <Lock size={20} className="text-zinc-500" />
        </div>
        <h2 className="text-lg font-bold text-zinc-900 mb-1">Ссылки на проект</h2>
        <p className="text-[13px] text-zinc-500 mb-4">
          Раздел закрыт — введите пароль доступа.
        </p>
        <input
          type="password"
          value={pass}
          onChange={(e) => setPass(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') unlock(); }}
          placeholder="Пароль"
          className="w-full rounded-2xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-[15px] outline-none focus:border-zinc-400 mb-2"
        />
        {err && <p className="text-[12px] text-red-500 mb-2 text-left">{err}</p>}
        <button
          onClick={unlock}
          className="w-full py-3 rounded-2xl bg-zinc-900 text-white text-sm font-bold active:scale-[0.98] transition-transform"
        >
          Открыть
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-[12px] text-zinc-500">
        Сайты проекта закрыты заглушкой на время разработки (152-ФЗ — публичный сбор ПДн остановлен).
        Ссылки открывают проект с входом по коду доступа: cookie ставится на год,
        после этого сайты открываются напрямую.
      </p>
      {PROJECT_LINK_GROUPS.map((g) => (
        <div key={g.title} className="bg-white rounded-3xl border border-zinc-200 p-5">
          <h3 className="text-[15px] font-bold text-zinc-900 mb-0.5">{g.title}</h3>
          <p className="text-[12px] text-zinc-400 mb-3">{g.note}</p>
          <div className="divide-y divide-zinc-100">
            {g.items.map((item) => {
              const url = projectLinkUrl(g.base, item);
              return (
                <div key={item.path} className="flex items-center gap-3 py-2.5">
                  <span className="flex-1 text-[13px] font-medium text-zinc-800">{item.label}</span>
                  <button
                    onClick={() => copy(url)}
                    className="w-[95px] text-right text-[12px] font-semibold text-zinc-400 active:text-zinc-600"
                  >
                    {copied === url ? 'Скопировано' : 'Копировать'}
                  </button>
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-[80px] text-right text-[12px] font-bold text-[#4285F4]"
                  >
                    Открыть →
                  </a>
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <button
        onClick={() => { window.localStorage.removeItem('bv_links_unlocked'); setUnlocked(false); }}
        className="text-[12px] font-semibold text-zinc-400 active:text-zinc-600"
      >
        Скрыть ссылки
      </button>
    </div>
  );
}
