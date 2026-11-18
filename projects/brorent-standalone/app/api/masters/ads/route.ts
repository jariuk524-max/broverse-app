import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { detectMasterAdDomain, masterBrandFor, parseMasterProfileDescription, MASTER_DIRECTIONS, type MasterAd } from '@/lib/master-ads';

export const dynamic = 'force-dynamic';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
// MASTER_SERVICES_JSON_URL — override для локального тестирования
const ADS_URL =
  process.env.MASTER_SERVICES_JSON_URL ||
  (SUPABASE_URL ? `${SUPABASE_URL}/storage/v1/object/public/catalog-photos/master_services.json` : '');

type StoredAd = {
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

type Profile = {
  name: string;
  phone?: string;
  photo?: string;
  specialization?: string;
  experience?: string;
  city?: string;
  about?: string;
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
      metadata?: { photo?: string; description?: string; master_id?: string } | null;
    }[]) {
      const name = (row.client_name || '').trim();
      const meta = row.metadata || {};
      const profile: Profile = {
        name,
        phone: row.client_phone || '',
        photo: meta.photo || '',
        ...parseMasterProfileDescription(meta.description),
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

/** GET /api/masters/ads — одобренные услуги мастеров для клиентского хаба (без авторизации) */
export async function GET() {
  const [ads, { byId, byName }, registered] = await Promise.all([
    loadApprovedAds(),
    loadProfiles(),
    loadRegisteredIds(),
  ]);

  // Только реальные зарегистрированные мастера (привязка телефона есть)
  const visible = registered ? ads.filter((ad) => ad.master_id && registered.has(ad.master_id)) : ads;

  const result: MasterAd[] = visible.map((ad) => {
    const domain = detectMasterAdDomain(ad);
    const brand = masterBrandFor(domain);
    const masterName = (ad.master_name || '').trim();
    const profile =
      (ad.master_id ? byId.get(ad.master_id) : undefined) ||
      (masterName ? byName.get(masterName.toLowerCase()) : undefined);
    const photos = Array.isArray(ad.photos) ? ad.photos.filter(Boolean) : [];
    const price = Number(String(ad.price || '').replace(/\s/g, '')) || 0;

    return {
      id: ad.id,
      created_at: ad.created_at,
      title: ad.title || '',
      description: ad.description || '',
      price,
      price_variants: ad.price_variants,
      photos,
      phone: ad.phone || profile?.phone,
      status: ad.status,
      master: {
        id: ad.master_id || 'master',
        name: masterName || profile?.name || 'Мастер BroVerse',
        phone: ad.phone || profile?.phone,
        photo: profile?.photo || '',
        specialization: profile?.specialization,
        experience: profile?.experience,
        city: profile?.city,
        about: profile?.about,
        rating: 5,
      },
      domain,
      brand: brand.brand,
      color: brand.color,
      direction: ad.direction || undefined,
      directionLabel: ad.direction ? MASTER_DIRECTIONS[ad.direction]?.label : undefined,
    } satisfies MasterAd;
  });

  return NextResponse.json(result);
}
