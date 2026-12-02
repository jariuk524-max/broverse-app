import { createClient } from '@supabase/supabase-js';
import {
  detectMasterAdDomain,
  masterBrandFor,
  parseMasterProfileDescription,
  MASTER_DIRECTIONS,
  type MasterAd,
} from '@/lib/master-ads';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
// MASTER_SERVICES_JSON_URL — override для локального тестирования
const ADS_URL =
  process.env.MASTER_SERVICES_JSON_URL ||
  (SUPABASE_URL ? `${SUPABASE_URL}/storage/v1/object/public/catalog-photos/master_services.json` : '');

export type StoredAd = {
  id: string;
  created_at?: string;
  master_id?: string;
  master_name?: string;
  title?: string;
  description?: string;
  price?: number | string;
  price_variants?: string;
  work_types?: string[];
  direction?: string;
  photos?: string[];
  phone?: string;
  status?: string;
};

export type Profile = {
  name: string;
  phone?: string;
  photo?: string;
  specialization?: string;
  experience?: string;
  city?: string;
  about?: string;
  /** Пол из анкеты — для склонения имени в кнопке заявки */
  gender?: 'male' | 'female';
};

export type MasterReview = {
  rating?: number;
  comment: string;
  created_at: string;
  resolved?: boolean;
};

/** Отзывы одного мастера: количество и средняя оценка (без выдуманных значений) */
export type MasterFeedbackStat = {
  count: number;
  avg?: number;
  reviews: MasterReview[];
};

async function loadApprovedAds(): Promise<StoredAd[]> {
  if (!ADS_URL) return [];
  try {
    const res = await fetch(ADS_URL, { cache: 'no-store' });
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data.filter((ad) => ad && ad.status === 'approved' && ad.title);
  } catch {
    return [];
  }
}

/**
 * Реальные зарегистрированные мастера — привязки из master_auth.json
 * (service role; публичный URL не используется — там телефоны).
 * В «Наши мастера» попадают только услуги мастеров с реальным аккаунтом:
 * демо-записи без привязки телефона не показываются.
 */
async function loadRegisteredIds(): Promise<Set<string> | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) return null; // нет ключа — не фильтруем (fallback)
  try {
    const supabase = createClient(url, key, { auth: { persistSession: false } });
    const { data } = await supabase.storage.from('catalog-photos').download('master_auth.json');
    if (!data) return new Set();
    const parsed = JSON.parse(await data.text());
    const bindings = parsed?.bindings || {};
    const ids = new Set<string>();
    for (const v of Object.values(bindings) as { master_id?: string }[]) {
      if (v?.master_id) ids.add(v.master_id);
    }
    return ids;
  } catch {
    return null;
  }
}

/** Анкеты мастеров из orders (песочница): master_id / client_name → профиль */
async function loadProfiles(): Promise<{ byId: Map<string, Profile>; byName: Map<string, Profile> }> {
  const byId = new Map<string, Profile>();
  const byName = new Map<string, Profile>();
  if (!SUPABASE_URL || !ANON_KEY) return { byId, byName };
  try {
    const supabase = createClient(SUPABASE_URL, ANON_KEY);
    const { data, error } = await supabase
      .from('orders')
      .select('client_name, client_phone, metadata, created_at, status')
      .eq('service_name', 'Анкета мастера')
      .order('created_at', { ascending: false });
    if (error || !data) return { byId, byName };
    for (const row of data as {
      client_name?: string;
      client_phone?: string;
      status?: string;
      metadata?: { photo?: string; description?: string; master_id?: string; gender?: string } | null;
    }[]) {
      const name = (row.client_name || '').trim();
      const meta = row.metadata || {};
      const profile: Profile = {
        name,
        phone: row.client_phone || '',
        photo: meta.photo || '',
        ...parseMasterProfileDescription(meta.description),
        gender: meta.gender === 'female' ? 'female' : meta.gender === 'male' ? 'male' : undefined,
      };
      // мастер_id из анкеты — точное связывание с аккаунтом
      if (meta.master_id && !byId.has(meta.master_id)) byId.set(meta.master_id, profile);
      // фолбэк по имени (старые анкеты без master_id) — только одобренные
      if (name && row.status === 'approved' && !byName.has(name.toLowerCase())) {
        byName.set(name.toLowerCase(), profile);
      }
    }
    return { byId, byName };
  } catch {
    return { byId, byName };
  }
}

/** Реальные отзывы клиентов (orders.metadata.feedback) — группировка по мастеру */
async function loadMasterFeedbacks(): Promise<{
  byId: Map<string, MasterFeedbackStat>;
  byName: Map<string, MasterFeedbackStat>;
}> {
  const byId = new Map<string, MasterFeedbackStat>();
  const byName = new Map<string, MasterFeedbackStat>();
  if (!SUPABASE_URL || !ANON_KEY) return { byId, byName };
  try {
    const supabase = createClient(SUPABASE_URL, ANON_KEY);
    const { data, error } = await supabase
      .from('orders')
      .select('metadata, created_at')
      .not('metadata', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1000);
    if (error || !data) return { byId, byName };
    const push = (map: Map<string, MasterFeedbackStat>, key: string, review: MasterReview) => {
      const stat = map.get(key);
      if (stat) stat.reviews.push(review);
      else map.set(key, { count: 1, reviews: [review] });
    };
    for (const row of data as {
      metadata?: {
        feedback?: { rating?: number; comment?: string; created_at?: string; resolved?: boolean };
        master_id?: string;
        master_name?: string;
      } | null;
      created_at?: string;
    }[]) {
      const meta = row.metadata;
      const fb = meta?.feedback;
      if (!fb) continue;
      const review: MasterReview = {
        rating: typeof fb.rating === 'number' ? fb.rating : undefined,
        comment: String(fb.comment || ''),
        created_at: String(fb.created_at || row.created_at || ''),
        resolved: !!fb.resolved,
      };
      const mid = (meta?.master_id || '').trim();
      const mname = (meta?.master_name || '').trim().toLowerCase();
      if (mid) push(byId, mid, review);
      if (mname) push(byName, mname, review);
    }
    const finalize = (map: Map<string, MasterFeedbackStat>) => {
      for (const stat of map.values()) {
        const rated = stat.reviews.filter((r) => typeof r.rating === 'number') as (MasterReview & { rating: number })[];
        if (rated.length) {
          stat.avg = Math.round((rated.reduce((s, r) => s + r.rating, 0) / rated.length) * 10) / 10;
        }
      }
    };
    finalize(byId);
    finalize(byName);
    return { byId, byName };
  } catch {
    return { byId, byName };
  }
}

/** Сборка MasterAd из хранимой услуги (общая для ленты и профиля мастера) */
export function toMasterAd(
  ad: StoredAd,
  byId: Map<string, Profile>,
  byName: Map<string, Profile>,
  stat?: MasterFeedbackStat
): MasterAd {
  const domain = detectMasterAdDomain(ad);
  const brand = masterBrandFor(domain);
  const masterName = (ad.master_name || '').trim();
  const profile =
    (ad.master_id ? byId.get(ad.master_id) : undefined) ||
    (masterName ? byName.get(masterName.toLowerCase()) : undefined);
  const photos = Array.isArray(ad.photos) ? ad.photos.filter(Boolean) : [];
  const price = Number(String(ad.price || '').replace(/\s/g, '')) || 0;
  // Специализация анкеты, иначе — реальное направление услуги из кабинета (химчистка и т.д.)
  const directionLabel = ad.direction ? MASTER_DIRECTIONS[ad.direction]?.label : undefined;
  // Телефон мастера НЕ отдаётся в публичном каталоге: до «Заказ взял» клиенты и мастера
  // общаются в чате. Телефон в заявку дописывает /api/master-link из анкеты мастера,
  // клиенту открывается в /api/order-status после принятия заказа.

  return {
    id: ad.id,
    created_at: ad.created_at,
    title: ad.title || '',
    description: ad.description || '',
    price,
    price_variants: ad.price_variants,
    photos,
    phone: '',
    status: ad.status,
    master: {
      id: ad.master_id || 'master',
      name: masterName || profile?.name || 'Мастер BroVerse',
      phone: '',
      photo: profile?.photo || '',
      specialization: profile?.specialization || directionLabel,
      experience: profile?.experience,
      city: profile?.city,
      about: profile?.about,
      // Реальный рейтинг из отзывов клиентов; без отзывов — undefined (UI покажет «Нет оценок»)
      rating: stat?.avg,
      reviews_count: stat?.count ?? 0,
      gender: profile?.gender,
    },
    domain,
    brand: brand.brand,
    color: brand.color,
    direction: ad.direction || undefined,
    directionLabel,
  };
}

/**
 * Данные публичного каталога мастеров: одобренные услуги + профили + отзывы.
 * registered !== null → фильтр по реальным аккаунтам (привязка телефона).
 */
export async function loadMasterCatalog(opts?: { requireRegistered?: boolean }): Promise<{
  ads: StoredAd[];
  byId: Map<string, Profile>;
  byName: Map<string, Profile>;
  feedbackById: Map<string, MasterFeedbackStat>;
  feedbackByName: Map<string, MasterFeedbackStat>;
  registered: Set<string> | null;
}> {
  const [ads, profiles, registered, feedbacks] = await Promise.all([
    loadApprovedAds(),
    loadProfiles(),
    opts?.requireRegistered === false ? Promise.resolve(null) : loadRegisteredIds(),
    loadMasterFeedbacks(),
  ]);
  const visible = registered ? ads.filter((ad) => ad.master_id && registered.has(ad.master_id)) : ads;
  return {
    ads: visible,
    byId: profiles.byId,
    byName: profiles.byName,
    feedbackById: feedbacks.byId,
    feedbackByName: feedbacks.byName,
    registered,
  };
}

/**
 * Контакт мастера из его анкеты (телефон/фото) — по master_id.
 * Используется /api/order-status: клиенту контакты открываются только
 * после «Заказ взял» (в публичном каталоге телефона нет).
 */
export async function loadMasterContact(masterId?: string | null): Promise<{
  phone?: string;
  photo?: string;
  name?: string;
} | null> {
  const id = (masterId || '').trim();
  if (!id || !SUPABASE_URL || !ANON_KEY) return null;
  try {
    const supabase = createClient(SUPABASE_URL, ANON_KEY);
    const { data, error } = await supabase
      .from('orders')
      .select('client_name, client_phone, metadata')
      .eq('service_name', 'Анкета мастера');
    if (error || !data) return null;
    const row = (data as { client_name?: string; client_phone?: string; metadata?: { master_id?: string; photo?: string } | null }[])
      .find((r) => (r.metadata?.master_id || '').trim() === id);
    if (!row) return null;
    return {
      phone: row.client_phone || undefined,
      photo: row.metadata?.photo || undefined,
      name: row.client_name || undefined,
    };
  } catch {
    return null;
  }
}

/** Статус отзывов мастера (id → имя фолбэком) */
export function feedbackStatFor(
  masterId: string | undefined,
  masterName: string | undefined,
  feedbackById: Map<string, MasterFeedbackStat>,
  feedbackByName: Map<string, MasterFeedbackStat>
): MasterFeedbackStat | undefined {
  if (masterId && feedbackById.has(masterId)) return feedbackById.get(masterId);
  const name = (masterName || '').trim().toLowerCase();
  if (name && feedbackByName.has(name)) return feedbackByName.get(name);
  return undefined;
}
