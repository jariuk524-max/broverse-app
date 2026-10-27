import { NextResponse } from 'next/server';
import { getLessons } from '@/lib/lessons';

export const dynamic = 'force-dynamic';

/** Уроки обучения мастеров (правила + тесты) — публично: их тянет кабинет мастеров */
export async function GET() {
  try {
    const res = NextResponse.json({ lessons: await getLessons() });
    // Кабинет мастеров живёт на другом домене — отдаём CORS, как в /api/regions
    res.headers.set('Access-Control-Allow-Origin', '*');
    return res;
  } catch {
    return NextResponse.json({ error: 'Не удалось загрузить уроки' }, { status: 500 });
  }
}
