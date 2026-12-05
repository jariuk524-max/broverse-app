'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, User, X } from 'lucide-react';
import ClientAuthSheet from '@/components/ClientAuthSheet';
import ConsentCheckbox from '@/components/ConsentCheckbox';
import ContractAccept from '@/components/ContractAccept';
import DevStub from '@/components/DevStub';
import { DATA_COLLECTION_LOCKED } from '@/lib/site-config';
import { isDataUnlockedNow } from '@/lib/data-lock';
import { recordContract } from '@/lib/contracts-client';
import { useClientCabinet } from '@/lib/client-cabinet-context';
import { formatProfilePhone, type ClientEntityType, type ClientGender, type ClientProfile } from '@/lib/client-profiles';
import { useSheetExpand, SheetHandle } from '@/components/SheetExpand';

const INPUT =
  'w-full bg-zinc-50 border border-zinc-200 rounded-xl px-4 py-3.5 text-[15px] outline-none focus:border-[#4285F4] focus:ring-2 focus:ring-[#4285F4]/20 transition-all';

const TAP = 'touch-manipulation select-none';

/** Фото профиля → dataURL 256×256 JPEG (маленький аватар в Storage-JSON) */
function fileToAvatar(src: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const size = 256;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(src); return; }
      const min = Math.min(img.width, img.height);
      ctx.drawImage(img, (img.width - min) / 2, (img.height - min) / 2, min, min, 0, 0, size, size);
      resolve(canvas.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

/** Спиннер-оверлей, пока грузится сессия/профиль (гейты в модалках) */
export function ClientGateLoading({ onClose }: { onClose?: () => void }) {
  return (
    <div className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm anim-fade" onClick={onClose} />
      <div className="relative w-full sm:max-w-[400px] mx-4 mb-4 sm:mb-0 bg-white rounded-[24px] p-8 text-center shadow-2xl anim-pop">
        <Loader2 size={28} className="animate-spin text-[#00BCD4] mx-auto mb-3" />
        <p className="text-[13px] font-semibold text-zinc-500">Проверяем вход…</p>
      </div>
    </div>
  );
}

type ProfileFormProps = {
  mode: 'create' | 'edit';
  initial?: ClientProfile;
  onDone?: () => void;
  onClose?: () => void;
};

/**
 * Форма профиля клиента: фото, ФИО, доп. контакт, физ/юр лицо + организация, пол.
 * Используется в регистрации (mode=create) и в «Профиль» кабинета (mode=edit).
 */
export function ClientProfileForm({ mode, initial, onDone, onClose }: ProfileFormProps) {
  const cab = useClientCabinet();
  const sheet = useSheetExpand();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState(initial?.name || '');
  const [lastName, setLastName] = useState(initial?.last_name || '');
  const [patronymic, setPatronymic] = useState(initial?.patronymic || '');
  const [photo, setPhoto] = useState<string | null>(initial?.photo || null);
  const [contact, setContact] = useState(initial?.contact || '');
  const [entity, setEntity] = useState<ClientEntityType>(initial?.entity_type || 'individual');
  const [org, setOrg] = useState(initial?.org || '');
  const [gender, setGender] = useState<ClientGender>(initial?.gender || '');
  const [pdConsent, setPdConsent] = useState(false);
  const [contractOk, setContractOk] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const phone = cab.session?.phone || '';

  const handlePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const src = ev.target?.result as string;
      setPhoto(await fileToAvatar(src));
    };
    reader.readAsDataURL(file);
  };

  const canSubmit =
    name.trim().length >= 2 &&
    lastName.trim().length >= 2 &&
    (entity !== 'legal' || org.trim().length >= 2) &&
    pdConsent &&
    contractOk &&
    !submitting;

  const submit = async () => {
    if (!canSubmit || !phone) return;
    setSubmitting(true);
    setError('');
    try {
      // Подпись — с таймаутом: сеть не должна блокировать регистрацию
      const contractSig = await Promise.race([
        recordContract('client', phone, 'Профиль клиента', 'registration').catch(() => null),
        new Promise<null>((res) => setTimeout(() => res(null), 6000)),
      ]);
      const r = await fetch('/api/client/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          name: name.trim(),
          last_name: lastName.trim(),
          patronymic: patronymic.trim(),
          photo,
          contact: contact.trim(),
          entity_type: entity,
          org: entity === 'legal' ? org.trim() : '',
          gender,
          consent: { personal_data: true, cookies: true, at: new Date().toISOString() },
          contract: contractSig ? { type: 'client', version: contractSig.version, at: contractSig.at } : undefined,
        }),
      });
      const d = await r.json().catch(() => null);
      if (!r.ok || !d?.ok) {
        setError(d?.error || 'Не удалось сохранить профиль');
        return;
      }
      if (d.profile) cab.setProfile(d.profile);
      onDone?.();
    } catch {
      setError('Сеть недоступна — попробуйте ещё раз');
    } finally {
      setSubmitting(false);
    }
  };

  // 152-ФЗ: на время разработки сбор ПДн закрыт заглушкой
  if (DATA_COLLECTION_LOCKED && !isDataUnlockedNow()) {
    return <DevStub variant="card" onClose={onClose} title="Регистрация временно закрыта" />;
  }

  const seg = (active: boolean) =>
    `py-3 rounded-xl text-[13px] font-bold transition-colors ${TAP} ${active ? 'bg-zinc-900 text-white' : 'bg-zinc-50 text-zinc-600 hover:bg-zinc-100'}`;

  return (
    <div className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm anim-fade" onClick={onClose} />
      <div className="relative w-full sm:max-w-[420px] mx-4 bg-white rounded-t-[24px] sm:rounded-[24px] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col anim-sheet" style={sheet.panelStyle}>
        <div className="shrink-0 bg-white border-b border-zinc-100 p-4 sm:p-5" {...sheet.drag}>
          <SheetHandle toggle={sheet.toggle} />
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-zinc-900">
                {mode === 'create' ? 'Регистрация' : 'Редактирование профиля'}
              </h3>
              <p className="text-[11px] text-zinc-400">
                {mode === 'create' ? 'Профиль клиента — 1 минута' : formatProfilePhone(phone)}
              </p>
            </div>
            <button type="button" onClick={onClose} className={`p-1.5 rounded-full hover:bg-zinc-100 transition-colors ${TAP}`}>
              <X size={18} className="text-zinc-400" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Фото */}
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="relative w-20 h-20 rounded-full bg-zinc-100 border-2 border-dashed border-zinc-300 flex items-center justify-center overflow-hidden hover:border-[#4285F4]/50 transition-colors shrink-0"
              title="Загрузить фото"
            >
              {photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo} alt="" className="w-full h-full object-cover" />
              ) : (
                <Camera size={22} className="text-zinc-400" />
              )}
            </button>
            <div className="min-w-0">
              <p className="text-[13px] font-bold text-zinc-900">Фото профиля</p>
              <p className="text-[11px] text-zinc-400">Необязательно · JPG/PNG до 5 МБ</p>
              {photo && (
                <button type="button" onClick={() => setPhoto(null)} className="text-[11px] font-semibold text-rose-500 mt-1">
                  Убрать фото
                </button>
              )}
            </div>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handlePhoto} />
          </div>

          {/* ФИО */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mb-1.5">Имя *</p>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Имя" maxLength={60} className={INPUT} />
            </div>
            <div>
              <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mb-1.5">Фамилия *</p>
              <input value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Фамилия" maxLength={60} className={INPUT} />
            </div>
          </div>

          {/* Отчество — необязательное */}
          <div>
            <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mb-1.5">Отчество</p>
            <input
              value={patronymic}
              onChange={(e) => setPatronymic(e.target.value)}
              placeholder="Иванович (необязательно)"
              maxLength={60}
              className={INPUT}
            />
          </div>

          {/* Телефон — из сессии */}
          <div>
            <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mb-1.5">Телефон</p>
            <div className={`${INPUT} bg-zinc-100 text-zinc-500 flex items-center gap-2`}>
              <User size={15} className="text-zinc-400 shrink-0" />
              {formatProfilePhone(phone)}
            </div>
          </div>

          {/* Доп. контакт */}
          <div>
            <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mb-1.5">Доп. контакт</p>
            <input
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="Telegram или email (необязательно)"
              maxLength={100}
              className={INPUT}
            />
          </div>

          {/* Тип лица */}
          <div>
            <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mb-1.5">Тип лица *</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setEntity('individual')} className={seg(entity === 'individual')}>
                Физическое
              </button>
              <button type="button" onClick={() => setEntity('legal')} className={seg(entity === 'legal')}>
                Юридическое
              </button>
            </div>
          </div>

          {entity === 'legal' && (
            <div>
              <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mb-1.5">Организация *</p>
              <input value={org} onChange={(e) => setOrg(e.target.value)} placeholder="Название организации" maxLength={120} className={INPUT} />
            </div>
          )}

          {/* Пол */}
          <div>
            <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider mb-1.5">Пол</p>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setGender('male')} className={seg(gender === 'male')}>
                Мужской
              </button>
              <button type="button" onClick={() => setGender('female')} className={seg(gender === 'female')}>
                Женский
              </button>
            </div>
          </div>

          {error && (
            <div className="p-2.5 bg-rose-50 rounded-xl">
              <p className="text-[11px] text-rose-600 font-semibold text-center">{error}</p>
            </div>
          )}
        </div>

        <div className="shrink-0 bg-white border-t border-zinc-100 p-4 sm:p-5 space-y-3">
          <ContractAccept type="client" subjectKey={phone} checked={contractOk} onChange={setContractOk} />
          <ConsentCheckbox checked={pdConsent} onChange={setPdConsent} />
          <button
            type="button"
            onClick={submit}
            disabled={!canSubmit}
            className={`w-full py-3.5 rounded-2xl bg-zinc-900 text-white text-sm font-bold disabled:opacity-30 transition-all duration-200 active:scale-[0.98] flex items-center justify-center gap-2 ${TAP}`}
          >
            {submitting ? (
              <><Loader2 size={14} className="animate-spin" /> Сохраняем…</>
            ) : mode === 'create' ? (
              'Зарегистрироваться'
            ) : (
              'Сохранить'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

type SheetProps = {
  prefillPhone?: string;
  /** Профиль готов (или создан) — вызывается один раз */
  onDone?: () => void;
  onClose?: () => void;
};

/**
 * Полный флоу регистрации: вход по коду из бота (если нет сессии) → форма профиля.
 * После входа возвращающегося клиента (профиль уже есть) сразу onDone.
 */
export default function ClientRegistrationSheet({ prefillPhone = '', onDone, onClose }: SheetProps) {
  const cab = useClientCabinet();

  useEffect(() => {
    if (cab.registered) onDone?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cab.registered]);

  if (cab.registered) return null;
  if (cab.loading) return <ClientGateLoading onClose={onClose} />;
  if (!cab.session) {
    return (
      <ClientAuthSheet
        prefillPhone={prefillPhone}
        onDone={(s) => cab.onAuthed(s)}
        onCancel={() => onClose?.()}
      />
    );
  }
  // onDone вызывает эффект по cab.registered — форма его не дублирует
  return <ClientProfileForm mode="create" onClose={onClose} />;
}
