'use client';

import { useState, useRef } from 'react';
import { ArrowLeft, Camera, CheckCircle2, Clock, Loader2, Lock, Send, X } from 'lucide-react';
import Link from 'next/link';
import { useRegions } from '@/lib/use-regions';
import { useCityId } from '@/lib/city';
import ConsentBlock from '@/components/ConsentBlock';
import { AGREEMENT_VERSION } from '@/lib/agreements';
import DevStub from '@/components/DevStub';
import { DATA_COLLECTION_LOCKED } from '@/lib/site-config';
import { useDataUnlocked } from '@/lib/data-lock';

const SPECIALIZATIONS = [
  { id: 'wash', label: 'Химчистка мебели', emoji: '🛋️' },
  { id: 'build', label: 'Ремонт и установка', emoji: '🔧' },
  { id: 'frame', label: 'Техника и электроника', emoji: '📱' },
  { id: 'move', label: 'Переезды и грузоперевозки', emoji: '📦' },
  { id: 'garden', label: 'Сад и участок', emoji: '🌿' },
  { id: 'rent', label: 'Аренда оборудования', emoji: '🧹' },
];

const EXPERIENCE = [
  { id: 'junior', label: 'Менее 1 года' },
  { id: 'middle', label: '1–3 года' },
  { id: 'senior', label: 'Более 3 лет' },
];

/** Пол мастера — склоняем имя в UI по нему («Оставить заявку Евгению») */
const GENDERS = [
  { id: 'male', label: 'Мужской', emoji: '👨' },
  { id: 'female', label: 'Женский', emoji: '👩' },
] as const;

/** Обязательный статус: только самозанятый (НПД) или ИП — п. 1.4 договора */
const TAX_STATUSES = [
  { id: 'self_employed', label: 'Самозанятый (НПД)', emoji: '🧾' },
  { id: 'ip', label: 'Индивидуальный предприниматель', emoji: '📄' },
];

export default function MasterRegistrationForm() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [anketaId, setAnketaId] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [specialization, setSpecialization] = useState('wash');
  const [experience, setExperience] = useState('middle');
  const [gender, setGender] = useState<'male' | 'female' | ''>('');
  const [city, setCity] = useState('');
  const { regions } = useRegions();
  // Город по умолчанию — общий выбор клиента (виджет на главной).
  // Синхронизация из savedCity/справочника — adjust-state в рендере:
  // ключ учитывает и очистку поля города (как прежний эффект с deps [city]).
  const [savedCity, writeSavedCity] = useCityId();
  const [prevCitySync, setPrevCitySync] = useState<string | null>(null);
  const citySyncKey = `${savedCity}|${regions.length}|${city ? '1' : '0'}`;
  if (citySyncKey !== prevCitySync) {
    setPrevCitySync(citySyncKey);
    if (!city) {
      const r = regions.find((x) => x.id === savedCity);
      if (r) setCity(r.name);
    }
  }
  const [about, setAbout] = useState('');
  const [pdConsent, setPdConsent] = useState(false);
  const [contractOk, setContractOk] = useState(false);
  const [taxStatus, setTaxStatus] = useState('');

  const handlePhotoClick = () => fileInputRef.current?.click();
  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (ev) => setPhoto(ev.target?.result as string);
      reader.readAsDataURL(file);
    }
  };

  const specLabel = SPECIALIZATIONS.find((s) => s.id === specialization)?.label || specialization;
  const expLabel = EXPERIENCE.find((e) => e.id === experience)?.label || experience;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending || !pdConsent || !contractOk || !taxStatus || !gender) return; // 152-ФЗ + договор + статус ИП/СЗ + пол обязательны
    setSending(true);
    setError('');

    // Реальный аккаунт мастера (привязка + профиль) + анкета на модерацию
    const res = await fetch('/api/master-register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: name.trim(),
        phone: phone.trim(),
        specialization,
        experience,
        city: city.trim(),
        cityId: regions.find((r) => r.name === city.trim())?.id || '',
        about: about.trim(),
        photo: photo || '',
        gender,
        consent: pdConsent,
        tax_status: taxStatus,
        contract_version: AGREEMENT_VERSION,
      }),
    });
    const data = await res.json().catch(() => null);

    setSending(false);
    if (res.ok && data?.ok) {
      setAnketaId(data.anketa_id || '');
      setConfirmed(false);
      setSubmitted(true);
    } else {
      setError(data?.error || 'Не удалось отправить заявку. Проверьте соединение и попробуйте ещё раз.');
    }
  };

  /** «Подтвердить данные» — мастер подтверждает актуальность анкеты в ожидании модерации */
  const handleConfirm = async () => {
    if (confirming || !anketaId) return;
    setConfirming(true);
    setError('');
    try {
      const res = await fetch('/api/master-register', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: anketaId }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) setConfirmed(true);
      else setError(data?.error || 'Не удалось подтвердить. Попробуйте ещё раз.');
    } catch {
      setError('Не удалось подтвердить. Попробуйте ещё раз.');
    } finally {
      setConfirming(false);
    }
  };

  const cabinetUrl = process.env.NEXT_PUBLIC_MONOLITH_URL || 'https://broverse-masters.vercel.app';

  // 152-ФЗ: на время разработки вход закрыт заглушкой — данные не собираются
  const dataUnlocked = useDataUnlocked();
  if (DATA_COLLECTION_LOCKED && !dataUnlocked) {
    return (
      <DevStub
        variant="page"
        title="Регистрация мастеров откроется при запуске"
        hint="Анкету пока заполнить нельзя — а кабинет мастера уже работает: вход по телефону, карта заказов и профиль."
        cta={{ href: cabinetUrl, label: 'Кабинет мастера' }}
      />
    );
  }

  if (submitted) {
    return (
      <div className="min-h-screen bg-[#FFFFFF] px-5 pb-32 pt-2 font-sans">
        <Link
          href="/"
          aria-label="Закрыть"
          className="fixed right-4 top-4 z-10 p-2 rounded-full bg-white shadow-sm hover:bg-zinc-50 transition-colors"
        >
          <X size={18} className="text-zinc-500" />
        </Link>
        <div className="mx-auto max-w-lg pt-20 text-center">
          <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-[#FF9500]/15">
            <Clock size={40} className="text-[#FF9500]" />
          </div>
          <h1 className="text-[26px] font-bold tracking-tight text-[#1C1C1E]">
            Ваша заявка на рассмотрении
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-[#8E8E93]">
            Мы свяжемся с вами по указанным контактам в ближайшее время и проведём короткое
            собеседование.
            <br />
            После модерации откроется доступ к кабинету мастера: карта заказов, услуги и свой
            профиль для клиентов.
          </p>

          {confirmed && (
            <p className="mx-auto mt-5 max-w-sm rounded-[16px] bg-[#34C759]/10 px-4 py-3 text-[13px] font-semibold text-[#248A3D]">
              ✓ Данные подтверждены — ожидайте решения модератора
            </p>
          )}
          {error && (
            <p className="mx-auto mt-4 max-w-sm rounded-[16px] bg-[#FF3B30]/10 px-4 py-3 text-[13px] font-semibold text-[#FF3B30]">
              {error}
            </p>
          )}

          <div className="mx-auto mt-7 max-w-sm space-y-3">
            <button
              type="button"
              onClick={handleConfirm}
              disabled={confirming || confirmed}
              className="w-full rounded-[18px] bg-[#1C1C1E] px-6 py-4 text-[15px] font-bold text-white transition-all active:scale-[0.98] disabled:opacity-50"
            >
              {confirming ? 'Отправляем…' : confirmed ? 'Данные подтверждены' : 'Подтвердить данные'}
            </button>
            <button
              type="button"
              onClick={() => setSubmitted(false)}
              className="w-full rounded-[18px] border border-[#E5E5EA] bg-[#F2F2F7]/80 px-6 py-4 text-[15px] font-bold text-[#1C1C1E] transition-all active:scale-[0.98]"
            >
              Скорректировать свои данные
            </button>
            <a
              href={cabinetUrl}
              className="block w-full rounded-[18px] border border-[#E5E5EA] bg-white px-6 py-3.5 text-[14px] font-semibold text-[#007AFF] transition-all active:scale-[0.98]"
            >
              Перейти в кабинет мастера
            </a>
            <Link
              href="/"
              className="inline-flex items-center gap-2 text-[14px] font-semibold text-[#8E8E93]"
            >
              <ArrowLeft size={16} />
              На главную
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
      <div className="min-h-screen bg-[#FFFFFF] px-5 pb-32 pt-2 font-sans">
      <div className="mx-auto max-w-lg">
        <div className="flex items-center gap-3 pt-14 pb-6">
          <Link
            href="/"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/60 shadow-sm backdrop-blur-sm"
          >
            <ArrowLeft size={20} className="text-[#1C1C1E]" />
          </Link>
          <div>
            <h1 className="text-[22px] font-bold tracking-tight text-[#1C1C1E]">
              Стать мастером
            </h1>
            <p className="text-[13px] text-[#8E8E93]">BroVerse · заработок на услугах</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <section className="overflow-hidden rounded-[40px] border border-white/60 bg-white/50 p-5 shadow-[0_4px_20px_rgba(0,0,0,0.04)] backdrop-blur-xl">
            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={handlePhotoClick}
                className="group relative flex h-[88px] w-[88px] shrink-0 items-center justify-center overflow-hidden rounded-[28px] bg-gradient-to-br from-[#1C1C1E] to-[#3A3A3C] text-white shadow-lg active:scale-95 transition-transform"
              >
                {photo ? (
                  <img src={photo} alt="Фото" className="h-full w-full object-cover" />
                ) : (
                  <Camera size={32} className="text-zinc-400" />
                )}
                <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity">
                  <Camera size={24} className="text-white" />
                </span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                className="hidden"
              />
              <div className="flex-1 space-y-3">
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Имя и фамилия"
                  required
                  className="w-full rounded-[14px] border border-[#E5E5EA] bg-[#F2F2F7]/80 px-4 py-3 text-[15px] text-[#1C1C1E] outline-none placeholder:text-[#C7C7CC] focus:border-[#007AFF]/40 focus:bg-white"
                />
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+7 (999) 123-45-67"
                  required
                  className="w-full rounded-[14px] border border-[#E5E5EA] bg-[#F2F2F7]/80 px-4 py-3 text-[15px] text-[#1C1C1E] outline-none placeholder:text-[#C7C7CC] focus:border-[#007AFF]/40 focus:bg-white"
                />
              </div>
            </div>
          </section>

          <section className="rounded-[40px] border border-white/60 bg-white/50 p-5 shadow-[0_4px_20px_rgba(0,0,0,0.04)] backdrop-blur-xl">
            <p className="mb-3 text-[13px] font-bold text-[#1C1C1E]">Пол *</p>
            <div className="flex gap-2">
              {GENDERS.map((g) => {
                const active = gender === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setGender(g.id)}
                    className={`flex-1 rounded-[14px] border px-2 py-2.5 text-[13px] font-semibold transition-all ${
                      active
                        ? 'border-[#007AFF]/50 bg-[#007AFF]/10 text-[#007AFF]'
                        : 'border-[#E5E5EA] bg-[#F2F2F7]/80 text-[#1C1C1E]'
                    }`}
                  >
                    <span className="mr-1">{g.emoji}</span>{g.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-[11px] leading-snug text-[#8E8E93]">
              От пола зависит, как имя будет показано клиентам (например, «Оставить заявку Евгению»).
            </p>
          </section>

          <section className="rounded-[40px] border border-white/60 bg-white/50 p-5 shadow-[0_4px_20px_rgba(0,0,0,0.04)] backdrop-blur-xl">
            <p className="mb-3 text-[13px] font-bold text-[#1C1C1E]">Специализация</p>
            <div className="grid grid-cols-2 gap-2">
              {SPECIALIZATIONS.map((s) => {
                const active = specialization === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSpecialization(s.id)}
                    className={`flex items-center gap-2 rounded-[16px] border px-3 py-3 text-left text-[13px] font-semibold transition-all ${
                      active
                        ? 'border-[#007AFF]/50 bg-[#007AFF]/10 text-[#007AFF]'
                        : 'border-[#E5E5EA] bg-[#F2F2F7]/80 text-[#1C1C1E]'
                    }`}
                  >
                    <span className="text-[16px]">{s.emoji}</span>
                    <span className="leading-tight">{s.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="rounded-[40px] border border-white/60 bg-white/50 p-5 shadow-[0_4px_20px_rgba(0,0,0,0.04)] backdrop-blur-xl">
            <p className="mb-3 text-[13px] font-bold text-[#1C1C1E]">Опыт работы</p>
            <div className="flex gap-2">
              {EXPERIENCE.map((e) => {
                const active = experience === e.id;
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => setExperience(e.id)}
                    className={`flex-1 rounded-[14px] border px-2 py-2.5 text-[13px] font-semibold transition-all ${
                      active
                        ? 'border-[#34C759]/50 bg-[#34C759]/10 text-[#248A3D]'
                        : 'border-[#E5E5EA] bg-[#F2F2F7]/80 text-[#1C1C1E]'
                    }`}
                  >
                    {e.label}
                  </button>
                );
              })}
            </div>
            <select
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                const id = regions.find((r) => r.name === e.target.value)?.id;
                if (id) writeSavedCity(id); // выбор мастера синхронизируется с городом на главной
              }}
              className="mt-3 w-full rounded-[14px] border border-[#E5E5EA] bg-[#F2F2F7]/80 px-4 py-3 text-[15px] text-[#1C1C1E] outline-none focus:border-[#007AFF]/40 focus:bg-white"
            >
              <option value="">Город (необязательно)</option>
              {regions.map((r) => (
                <option key={r.id} value={r.name}>{r.name}</option>
              ))}
            </select>
            <textarea
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              placeholder="О себе: что умеете, на чём специализируетесь (необязательно)"
              rows={3}
              className="mt-3 w-full resize-none rounded-[14px] border border-[#E5E5EA] bg-[#F2F2F7]/80 px-4 py-3 text-[15px] leading-relaxed text-[#1C1C1E] outline-none placeholder:text-[#C7C7CC] focus:border-[#007AFF]/40 focus:bg-white"
            />
          </section>

          <section className="rounded-[40px] border border-white/60 bg-white/50 p-5 shadow-[0_4px_20px_rgba(0,0,0,0.04)] backdrop-blur-xl">
            <p className="mb-1 text-[13px] font-bold text-[#1C1C1E]">Налоговый статус *</p>
            <p className="mb-3 text-[12px] leading-snug text-[#8E8E93]">
              На Площадке работают только самозанятые и ИП (п. 1.4 Договора-оферты). Статус подтверждается
              чеком «Мой налог» или выпиской ЕГРИП по запросу.
            </p>
            <div className="flex gap-2">
              {TAX_STATUSES.map((t) => {
                const active = taxStatus === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTaxStatus(t.id)}
                    className={`flex-1 rounded-[14px] border px-2 py-2.5 text-[13px] font-semibold transition-all ${
                      active
                        ? 'border-[#007AFF]/50 bg-[#007AFF]/10 text-[#007AFF]'
                        : 'border-[#E5E5EA] bg-[#F2F2F7]/80 text-[#1C1C1E]'
                    }`}
                  >
                    <span className="mr-1">{t.emoji}</span>{t.label}
                  </button>
                );
              })}
            </div>
          </section>

          {error && (
            <p className="rounded-[16px] bg-[#FF3B30]/10 px-4 py-3 text-[13px] font-semibold text-[#FF3B30]">
              {error}
            </p>
          )}

          <ConsentBlock
            mode="full"
            type="master"
            subjectKey={phone}
            accepted={pdConsent && contractOk}
            onChange={(v) => {
              setPdConsent(v);
              setContractOk(v);
            }}
          />

          <button
            type="submit"
            disabled={sending || !pdConsent || !contractOk || !taxStatus || !gender}
            className="w-full rounded-[18px] bg-[#1C1C1E] px-6 py-4 text-[16px] font-bold text-white shadow-[0_8px_30px_rgba(0,0,0,0.2)] transition-all active:scale-[0.98] hover:bg-[#2C2C2E] disabled:opacity-50"
          >
            <span className="flex items-center justify-center gap-2">
              {sending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
              {sending ? 'Отправляем…' : 'Отправить заявку'}
            </span>
          </button>
        </form>

        <div className="mt-6 flex items-start gap-2 rounded-[20px] bg-[#F2F2F7]/80 px-4 py-3.5">
          <Lock size={14} className="mt-0.5 shrink-0 text-[#8E8E93]" />
          <p className="text-[12px] leading-relaxed text-[#8E8E93]">
            После модерации вы получите доступ к кабинету мастера: карта заказов,
            услуги и свои цены, профиль для клиентов.
          </p>
        </div>

        <p className="mt-8 text-center text-[11px] font-medium tracking-wide text-[#C7C7CC]">
          BroVerse · Экосистема профессионального братства
        </p>
      </div>
    </div>
  );
}
