import { NextResponse } from 'next/server';

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;

/**
 * Настройка @Broverse_ru_bot: setWebhook на /api/client-webhook + меню mini-app.
 * Вызывается с сервера/вручную (сеть машины может не доходить до Telegram).
 * POST { action: 'set-webhook' | 'set-menu' | 'me', url? }
 */
async function tg(method: string, payload: Record<string, unknown>, tokenOverride?: string) {
  const t = tokenOverride || TOKEN;
  if (!t) return { ok: false, description: 'TELEGRAM_BOT_TOKEN not set' };
  const res = await fetch(`https://api.telegram.org/bot${t}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json().catch(() => ({ ok: false, description: 'bad response' }));
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const action = String(body?.action || '');

    // me: диагностика токена — можно проверить и локальный токен (body.token),
    // сеть машины до api.telegram.org может быть закрыта, прод-сервер достучится
    if (action === 'me') {
      const tokenCheck = typeof body.token === 'string' && body.token.trim() ? body.token.trim() : undefined;
      return NextResponse.json({ me: await tg('getMe', {}, tokenCheck) });
    }

    // Статус webhook: адрес, pending-обновления, последняя ошибка доставки
    if (action === 'webhook-info') {
      return NextResponse.json({ webhook: await tg('getWebhookInfo', {}) });
    }

    if (action === 'set-webhook') {
      const baseUrl = body.url || 'https://broverse-client.vercel.app';
      const data = await tg('setWebhook', {
        url: `${baseUrl}/api/client-webhook`,
        allowed_updates: ['message', 'callback_query'],
      });
      return NextResponse.json({ webhook: data });
    }

    if (action === 'set-menu') {
      const baseUrl = body.url || 'https://broverse-client.vercel.app';
      const data = await tg('setChatMenuButton', {
        menu_button: { type: 'web_app', text: '🛍 BroVerse', web_app: { url: baseUrl } },
      });
      return NextResponse.json({ menu: data });
    }

    return NextResponse.json({ error: 'Неизвестное действие' }, { status: 400 });
  } catch (e) {
    console.error('[client-setup] error:', e);
    return NextResponse.json({ error: 'Ошибка сервера' }, { status: 500 });
  }
}
