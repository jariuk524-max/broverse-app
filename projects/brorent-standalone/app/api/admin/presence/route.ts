import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireAnyRole } from '@/lib/admin/guard';

export const dynamic = 'force-dynamic';

// Приватный бакет (анонимный доступ закрыт) + отдаём только свежие записи
const BUCKET = 'master-presence';
const DIR = 'master_presence';
const PRESENCE_TTL_MS = 15 * 60 * 1000;

export type MasterPresence = {
  master_id: string;
  name: string;
  status: 'on' | 'break' | 'off';
  lat: number | null;
  lng: number | null;
  location_source: 'gps' | 'city' | 'none';
  city_id: string | null;
  directions: string[];
  active_order_id: string | null;
  started_at: number | null;
  break_until: number | null;
  updated_at: string;
};

function supabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );
}

async function readPresence(name: string): Promise<MasterPresence | null> {
  const { data, error } = await supabase().storage.from(BUCKET).download(`${DIR}/${name}`);
  if (error || !data) return null;
  try { return JSON.parse(await data.text()) as MasterPresence; } catch { return null; }
}

/** Мастера на смене/перерыве — для карты руководителя (Storage, без публичного доступа) */
export async function GET() {
  const res = await requireAnyRole(['chief', 'overview', 'masters']);
  if ('error' in res) return res.error;

  const db = supabase();
  const { data: files, error } = await db.storage.from(BUCKET).list(DIR, { limit: 100 });
  if (error) return NextResponse.json({ presence: [] }, { headers: { 'Cache-Control': 'no-store' } });

  const rows = await Promise.all(
    (files || [])
      .filter((f) => f.name.endsWith('.json'))
      .map((f) => readPresence(f.name)),
  );

  const now = Date.now();
  return NextResponse.json(
    {
      presence: rows.filter((p): p is MasterPresence => {
        if (!p) return false;
        const ts = Date.parse(p.updated_at || '');
        return Number.isFinite(ts) && now - ts < PRESENCE_TTL_MS;
      }),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
