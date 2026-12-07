import { NextResponse } from 'next/server';
import { requireSession, writeAudit } from '@/lib/admin/guard';
import { guardWrite } from '@/lib/admin/security';
import { loadProfiles } from '@/lib/client-profiles-store';
import { readChanges, updateChange } from '@/lib/client-profile-changes-store';
import type { ProfileChangeRequest } from '@/lib/client-profile-changes';
import { readSignatures } from '@/lib/contracts';
import { readThreads, findThread } from '@/lib/admin/chat';

export const dynamic = 'force-dynamic';

/** Доступ как у вкладки CHIEF_ONLY: руководитель или кому он поделился (chief) */
async function requireChief(): Promise<
  { admin: { login: string; display_name: string } } | { error: NextResponse }
> {
  const res = await requireSession();
  if ('error' in res) return res;
  if (res.admin.login !== 'admin' && !res.admin.roles.includes('chief')) {
    return { error: NextResponse.json({ error: 'Forbidden: needs chief access' }, { status: 403 }) };
  }
  return { admin: { login: res.admin.login, display_name: res.admin.display_name } };
}

type ProfileRow = {
  phone: string;
  name: string;
  last_name: string;
  patronymic?: string;
  contact?: string;
  entity_type: string;
  org?: string;
  created_at: string;
  updated_at: string;
};

type ChatSummary = {
  phone: string;
  title: string;
  count: number;
  first_at: string | null;
  last_at: string | null;
  last_text: string;
};

/** Профили клиентов + изменения ФИО + договоры + сводка переписки (для споров) */
export async function GET(req: Request) {
  const res = await requireChief();
  if ('error' in res) return res.error;

  const url = new URL(req.url);
  const phone = url.searchParams.get('phone');

  const [profiles, changes, signatures, threads] = await Promise.all([
    loadProfiles(),
    readChanges(),
    readSignatures(),
    readThreads(),
  ]);

  // Детали переписки одного клиента — даты/время и текст для спорной ситуации
  if (phone) {
    const thread = findThread(threads, `client:${phone}`);
    return NextResponse.json({
      phone,
      messages: thread ? thread.messages : [],
    });
  }

  const profileRows: ProfileRow[] = Object.values(profiles)
    .map((p) => ({
      phone: p.phone,
      name: p.name,
      last_name: p.last_name,
      patronymic: p.patronymic,
      contact: p.contact,
      entity_type: p.entity_type,
      org: p.org,
      created_at: p.created_at,
      updated_at: p.updated_at,
    }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  const contracts = signatures
    .filter((s) => s.type === 'client')
    .map((s) => ({
      subject_key: s.subject_key,
      contract: s.contract,
      version: s.version,
      at: s.at,
      source: s.source,
    }));

  const chats: ChatSummary[] = threads
    .filter((t) => t.kind === 'client')
    .map((t) => {
      const digits = (t.phone || t.id.replace(/^client:/, '')).replace(/\D/g, '');
      const msgs = t.messages || [];
      return {
        phone: digits,
        title: t.title,
        count: msgs.length,
        first_at: msgs[0]?.created_at || null,
        last_at: msgs[msgs.length - 1]?.created_at || t.updated_at || null,
        last_text: msgs[msgs.length - 1]?.text || '',
      };
    })
    .sort((a, b) => (b.last_at || '').localeCompare(a.last_at || ''));

  const changesSorted = [...changes].sort((a, b) => b.requested_at.localeCompare(a.requested_at));

  await writeAudit({
    actor_login: res.admin.login,
    actor_name: res.admin.display_name,
    action: 'clients.view',
    entity_type: 'client_profile',
    entity_id: 'registry',
    entity_label: 'Профили клиентов',
    details: { profiles: profileRows.length, changes: changesSorted.length },
  });

  return NextResponse.json({
    profiles: profileRows,
    changes: changesSorted,
    contracts,
    chats,
  });
}

/** Решение по запросу на изменение ФИО: approve применяет, reject — нет */
export async function PATCH(req: Request) {
  const blocked = guardWrite(req);
  if (blocked) return blocked;
  const res = await requireChief();
  if ('error' in res) return res.error;

  const body = await req.json().catch(() => ({}));
  const id = String(body.id || '').trim();
  const action = String(body.action || '').trim();
  if (!id || (action !== 'approve' && action !== 'reject')) {
    return NextResponse.json({ error: 'Некорректный запрос' }, { status: 400 });
  }
  const comment = String(body.comment || '').trim().slice(0, 300) || undefined;

  const { loadProfile, saveProfile } = await import('@/lib/client-profiles-store');
  const all = await readChanges();
  const change = all.find((x) => x.id === id) as ProfileChangeRequest | undefined;
  if (!change) return NextResponse.json({ error: 'Запрос не найден' }, { status: 404 });
  if (change.status !== 'pending') {
    return NextResponse.json({ error: 'Запрос уже решён' }, { status: 409 });
  }

  if (action === 'approve') {
    const profile = await loadProfile(change.phone);
    if (!profile) {
      return NextResponse.json({ error: 'Профиль клиента не найден' }, { status: 404 });
    }
    for (const item of change.changes) {
      if (item.field === 'patronymic') profile.patronymic = item.to || undefined;
      else if (item.field === 'name') profile.name = item.to;
      else if (item.field === 'last_name') profile.last_name = item.to;
    }
    profile.updated_at = new Date().toISOString();
    const saved = await saveProfile(profile);
    if (!saved) {
      return NextResponse.json({ error: 'Не удалось обновить профиль' }, { status: 500 });
    }
  }

  const updated = await updateChange(id, {
    status: action === 'approve' ? 'approved' : 'rejected',
    decided_at: new Date().toISOString(),
    decided_by: res.admin.login,
    decision_comment: comment,
  });
  if (!updated) {
    return NextResponse.json({ error: 'Не удалось сохранить решение' }, { status: 500 });
  }

  await writeAudit({
    actor_login: res.admin.login,
    actor_name: res.admin.display_name,
    action: action === 'approve' ? 'profile_change_approve' : 'profile_change_reject',
    entity_type: 'profile_change',
    entity_id: id,
    entity_label: change.phone,
    details: { phone: change.phone, changes: change.changes, comment },
  });

  return NextResponse.json({ ok: true, request: updated });
}
