import { NextResponse } from 'next/server';
import { requireSession, writeAudit } from '@/lib/admin/guard';
import { guardWrite, clientIp } from '@/lib/admin/security';
import { listAdmins } from '@/lib/admin/store';
import { readSignatures, signContract, type ContractSignature } from '@/lib/contracts';
import { AGREEMENT_VERSION } from '@/lib/agreements';

export const dynamic = 'force-dynamic';

/** Реестр подписей + статус сотрудников (вкладка «Договоры») */
export async function GET() {
  const res = await requireSession();
  if ('error' in res) return res.error;

  const [signatures, admins] = await Promise.all([readSignatures(), listAdmins()]);

  // последняя подпись каждого сотрудника (список хранит записи по порядку)
  const staffSigned = new Map<string, ContractSignature>();
  for (const s of signatures) {
    if (s.type === 'staff') staffSigned.set(s.subject_key, s);
  }

  await writeAudit({
    actor_login: res.admin.login,
    actor_name: res.admin.display_name,
    action: 'contracts.view',
    entity_type: 'contract',
    entity_id: 'registry',
    entity_label: 'Реестр договоров',
    details: { total: signatures.length },
  });

  return NextResponse.json({
    version: AGREEMENT_VERSION,
    signatures,
    staff: admins.map((a) => ({
      login: a.login,
      display_name: a.display_name,
      signed: staffSigned.get(a.login.toLowerCase()) || null,
    })),
  });
}

/** Подпись сотрудника (гейт входа — только за себя) */
export async function POST(req: Request) {
  const blocked = guardWrite(req);
  if (blocked) return blocked;
  const res = await requireSession();
  if ('error' in res) return res.error;

  const body = await req.json().catch(() => ({}));
  const login = String(body.login || '').trim().toLowerCase();
  if (!login) return NextResponse.json({ error: 'Укажите логин' }, { status: 400 });
  if (login !== res.admin.login) {
    return NextResponse.json({ error: 'Подпись возможна только за свой аккаунт' }, { status: 403 });
  }

  try {
    const { sig, created } = await signContract({
      type: 'staff',
      contract: 'staff',
      key: login,
      label: res.admin.display_name,
      source: 'admin-gate',
      ip: clientIp(req) || '',
      ua: (req.headers.get('user-agent') || '').slice(0, 200),
    });
    await writeAudit({
      actor_login: res.admin.login,
      actor_name: res.admin.display_name,
      action: 'contract_sign',
      entity_type: 'contract',
      entity_id: 'staff',
      entity_label: res.admin.display_name,
      details: { version: AGREEMENT_VERSION, created },
    });
    return NextResponse.json({ ok: true, at: sig.at, version: sig.version, created });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'Не удалось сохранить подпись' },
      { status: 500 },
    );
  }
}
