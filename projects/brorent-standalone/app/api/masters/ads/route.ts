import { NextResponse } from 'next/server';
import { loadMasterCatalog, feedbackStatFor, toMasterAd } from '@/lib/master-public-data';

export const dynamic = 'force-dynamic';

/** GET /api/masters/ads — одобренные услуги мастеров для клиентского хаба (без авторизации) */
export async function GET() {
  const { ads, byId, byName, feedbackById, feedbackByName } = await loadMasterCatalog();

  const result = ads.map((ad) => {
    const stat = feedbackStatFor(ad.master_id, ad.master_name, feedbackById, feedbackByName);
    return toMasterAd(ad, byId, byName, stat);
  });

  return NextResponse.json(result);
}
