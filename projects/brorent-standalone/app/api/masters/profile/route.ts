import { NextRequest, NextResponse } from 'next/server';
import {
  loadMasterCatalog,
  feedbackStatFor,
  toMasterAd,
  type MasterReview,
} from '@/lib/master-public-data';

export const dynamic = 'force-dynamic';

/**
 * GET /api/masters/profile?id=<master_id> — публичный аккаунт мастера:
 * анкета, все одобренные услуги, объединённые фото работ и реальные отзывы.
 */
export async function GET(req: NextRequest) {
  const id = (req.nextUrl.searchParams.get('id') || '').trim();
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  // Как в /api/masters/ads: аккаунт без привязки телефона не открывается по прямой ссылке
  const { ads, byId, byName, feedbackById, feedbackByName } = await loadMasterCatalog();

  const masterAds = ads.filter((ad) => (ad.master_id || '').trim() === id);
  if (!masterAds.length) {
    return NextResponse.json({ error: 'not found' }, { status: 404 });
  }

  const stat = feedbackStatFor(id, masterAds[0].master_name, feedbackById, feedbackByName);
  const services = masterAds.map((ad) => toMasterAd(ad, byId, byName, stat));

  // Профиль: анкета мастера (фото/опыт/город/о себе) — из orders, иначе первый мастер услуги
  const profile = byId.get(id);
  const first = services[0];
  const master = {
    id,
    name: profile?.name || first.master.name,
    photo: profile?.photo || first.master.photo || '',
    specialization: profile?.specialization || first.master.specialization,
    experience: profile?.experience || first.master.experience,
    city: profile?.city || first.master.city,
    about: profile?.about || first.master.about,
    rating: stat?.avg,
    reviews_count: stat?.count ?? 0,
    gender: profile?.gender || first.master.gender,
  };

  // Фото работ: объединение галерей всех услуг мастера (без дублей, в порядке услуг)
  const works: string[] = [];
  const seen = new Set<string>();
  for (const ad of services) {
    for (const p of ad.photos || []) {
      if (!seen.has(p)) {
        seen.add(p);
        works.push(p);
      }
    }
  }

  const reviews: MasterReview[] = stat?.reviews || [];

  return NextResponse.json(
    { master, services, works, reviews },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
