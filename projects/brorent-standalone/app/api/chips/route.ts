import { NextResponse } from 'next/server';
import { readChips } from '@/lib/admin/chips';

export const dynamic = 'force-dynamic';

/** Карусель подсказок для поисковой строки (публично: нужна сайту и кабинетам) */
export async function GET() {
  try {
    const res = NextResponse.json({ chips: await readChips() });
    res.headers.set('Access-Control-Allow-Origin', '*');
    return res;
  } catch {
    return NextResponse.json({ chips: [] }, { status: 500 });
  }
}
