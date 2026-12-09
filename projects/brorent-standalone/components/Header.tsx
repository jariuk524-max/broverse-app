'use client';

import { useState, useCallback, useEffect } from 'react';
import Link from 'next/link';
import { Sparkles, User, X } from 'lucide-react';
import OrderModal from '@/components/OrderModal';
import TimeWeatherPill from '@/components/TimeWeatherPill';
import ClientCabinet from '@/components/ClientCabinet';
import { useClientCabinet } from '@/lib/client-cabinet-context';
import type { StoredOrder } from '@/components/OrderHistoryCard';

function getOrders(): StoredOrder[] {
  if (typeof window === 'undefined') return [];
  try {
    return JSON.parse(localStorage.getItem('brorent_orders') || '[]');
  } catch { return []; }
}

function saveOrder(order: StoredOrder) {
  const orders = getOrders();
  orders.unshift(order);
  localStorage.setItem('brorent_orders', JSON.stringify(orders));
}

export { saveOrder };

const ACTIVE_STATUSES = new Set(['new', 'review', 'approved', 'accepted', 'awaiting_payment']);

export default function Header() {
  const [showAbout, setShowAbout] = useState(false);
  const [showOrder, setShowOrder] = useState(false);
  const [showCabinet, setShowCabinet] = useState(false);
  const [aboutVisible, setAboutVisible] = useState(false);
  const cab = useClientCabinet();

  // Открытие/закрытие «О проекте»: показ — после двух кадров анимации (эффект),
  // скрытие — adjust-state в рендере, без каскада из эффекта
  const [prevShowAbout, setPrevShowAbout] = useState(showAbout);
  if (showAbout !== prevShowAbout) {
    setPrevShowAbout(showAbout);
    if (!showAbout) setAboutVisible(false);
  }
  useEffect(() => {
    if (showAbout) requestAnimationFrame(() => requestAnimationFrame(() => setAboutVisible(true)));
  }, [showAbout]);

  const handleCloseAbout = useCallback(() => { setAboutVisible(false); setTimeout(() => setShowAbout(false), 300); }, []);

  // Бейдж кабинета — количество активных заявок (только после регистрации)
  const activeCount = cab.registered && cab.orders
    ? cab.orders.filter((o) => ACTIVE_STATUSES.has(o.status)).length
    : 0;

  return (
    <>
      <div className="relative mx-auto max-w-2xl px-4 sm:px-5 pt-4 sm:pt-5 pb-4 sm:pb-5">
        <div className="rounded-[28px] sm:rounded-[32px] bg-white border border-zinc-100 shadow-[0_2px_20px_rgba(0,0,0,0.04)]">
          <div className="rounded-[28px] sm:rounded-[32px] overflow-hidden bg-gradient-to-br from-zinc-50 via-white to-zinc-50 px-5 pt-6 pb-5 sm:px-8 sm:pt-8 sm:pb-6">
            <div className="flex items-center gap-2 mb-4">
              <span className="h-2 w-2 rounded-full bg-[#4285F4]" />
              <span className="h-2 w-2 rounded-full bg-[#EA4335]" />
              <span className="h-2 w-2 rounded-full bg-[#FBBC05]" />
              <span className="h-2 w-2 rounded-full bg-[#34A853]" />
              <span className="ml-auto"><TimeWeatherPill /></span>
            </div>

            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-zinc-900 flex items-center justify-center shadow-lg">
                <Sparkles size={20} className="text-white sm:w-6 sm:h-6" />
              </div>
              <h1 className="text-2xl sm:text-3xl font-black tracking-tighter text-zinc-900">BroVerse</h1>
            </div>

            <p className="text-[13px] sm:text-[14px] font-medium text-zinc-500 mb-5">
              Профессиональные мастера для дома и бизнеса. Химчистка, ремонт, переезд, техника и инструменты.
            </p>

            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setShowOrder(true)}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-zinc-900 text-white text-[13px] font-bold hover:bg-zinc-800 active:scale-95 transition-all">
                <Sparkles size={14} /> Создать заказ
              </button>
              <button type="button" onClick={() => setShowAbout(true)}
                className="px-4 py-2.5 rounded-full bg-zinc-900 text-white text-[13px] font-bold hover:bg-zinc-800 active:scale-95 transition-all">
                О нас
              </button>
              <button type="button" onClick={() => setShowCabinet(true)}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-zinc-900 text-white text-[13px] font-bold hover:bg-zinc-800 active:scale-95 transition-all">
                <User size={14} /> Профиль
                {activeCount > 0 && (
                  <span className="ml-0.5 w-5 h-5 rounded-full bg-[#00BCD4] text-[10px] flex items-center justify-center">{activeCount}</span>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* About modal */}
      {showAbout && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center">
          <div className={`absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity duration-300 ${aboutVisible ? 'opacity-100' : 'opacity-0'}`} onClick={handleCloseAbout} />
          <div className={`relative w-full sm:max-w-[420px] mx-4 bg-white rounded-t-[24px] sm:rounded-[24px] shadow-2xl overflow-hidden transition-all duration-300 ease-out max-h-[85vh] overflow-y-auto ${aboutVisible ? 'translate-y-0 opacity-100' : 'translate-y-full sm:translate-y-8 opacity-0'}`}>
            <div className="sticky top-0 z-10 bg-white border-b border-zinc-100 p-4 flex items-center justify-between">
              <h3 className="text-sm font-bold text-zinc-900">О сервисе</h3>
              <button type="button" onClick={handleCloseAbout} className="p-1.5 rounded-full hover:bg-zinc-100"><X size={18} className="text-zinc-400" /></button>
            </div>
            <div className="p-5 space-y-5">
              <div>
                <h4 className="text-[14px] font-bold text-zinc-900 mb-2">О сервисе</h4>
                <p className="text-[13px] text-zinc-600 leading-relaxed">BroVerse — платформа профессиональных мастеров для дома и бизнеса. Мы соединяем клиентов с проверенными специалистами по химчистке, ремонту, переезду и аренде инструментов.</p>
              </div>
              <div>
                <h4 className="text-[14px] font-bold text-zinc-900 mb-2">Блог</h4>
                <div className="space-y-2">
                  {['Как выбрать мастера для химчистки', '5 советов по ремонту квартиры', 'Что нужно знать при переезде'].map((t, i) => (
                    <div key={i} className="p-3 rounded-xl bg-zinc-50">
                      <p className="text-[13px] font-semibold text-zinc-700">{t}</p>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <h4 className="text-[14px] font-bold text-zinc-900 mb-2">Контакты</h4>
                <div className="space-y-2 text-[13px] text-zinc-600">
                  <p>Telegram: @broverse</p>
                  <p>Email: info@broverse.ru</p>
                  <p>Москва</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Кабинет клиента: заявки · отзывы · чат · профиль */}
      {showCabinet && (
        <ClientCabinet
          onClose={() => setShowCabinet(false)}
          onCreateOrder={() => { setShowCabinet(false); setShowOrder(true); }}
        />
      )}

      {/* Order modal */}
      {showOrder && (
        <OrderModal service={{
          name: 'Новый заказ',
          desc: 'Опишите задачу',
          price: '0',
          domain: 'wash',
          brand: 'BroVerse',
          color: '#4285F4',
          icon: '📋',
          time: 'По запросу',
          image: '/hero/wash-hero.jpg',
        }} onClose={() => setShowOrder(false)} />
      )}
    </>
  );
}
