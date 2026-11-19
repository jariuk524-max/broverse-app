import { NextRequest, NextResponse } from 'next/server';
import { AGREEMENTS, AGREEMENT_VERSION, type AgreementId } from '@/lib/agreements';
import { findSignature, normContractKey, signContract, type ContractSignType } from '@/lib/contracts';

export const dynamic = 'force-dynamic';

const TYPES: ContractSignType[] = ['client', 'master', 'staff'];

function guardOrigin(req: NextRequest): NextResponse | null {
  const origin = req.headers.get('origin') || '';
  const isLocal = /^https?:\/\/localhost(:\d+)?$/.test(origin);
  const allowed = ['https://broverse-client.vercel.app'];
  if (origin && !isLocal && !allowed.includes(origin)) {
    return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });
  }
  return null;
}

function parseType(raw: string | null): ContractSignType | null {
  return raw && (TYPES as string[]).includes(raw) ? (raw as ContractSignType) : null;
}

/** GET /api/contracts?type=client&key=<phone|login> — статус подписи */
export async function GET(req: NextRequest) {
  const blocked = guardOrigin(req);
  if (blocked) return blocked;

  const type = parseType(req.nextUrl.searchParams.get('type'));
  const key = normContractKey(type || 'client', req.nextUrl.searchParams.get('key'));
  if (!type || !key) {
    return NextResponse.json({ ok: false, error: 'bad-params' }, { status: 400 });
  }

  const sig = await findSignature(type, key, type === 'staff' ? 'staff' : type);
  return NextResponse.json({
    ok: true,
    signed: Boolean(sig),
    at: sig?.at || null,
    version: sig?.version || null,
    current: AGREEMENT_VERSION,
  });
}

/** POST {type, contract, key, label?, source?} — записать подпись (идемпотентно) */
export async function POST(req: NextRequest) {
  const blocked = guardOrigin(req);
  if (blocked) return blocked;

  const body = await req.json().catch(() => ({}));
  const type = parseType(String(body?.type || ''));
  const contract = String(body?.contract || '') as AgreementId;
  if (!type || !AGREEMENTS[contract] || contract !== type) {
    return NextResponse.json({ ok: false, error: 'bad-params' }, { status: 400 });
  }
  const key = normContractKey(type, body?.key);
  if (!key) return NextResponse.json({ ok: false, error: 'bad-key' }, { status: 400 });

  try {
    const { sig, created } = await signContract({
      type,
      contract,
      key,
      label: String(body?.label || ''),
      source: String(body?.source || 'form'),
      ip: req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '',
      ua: req.headers.get('user-agent') || '',
    });
    return NextResponse.json({
      ok: true,
      created,
      at: sig.at,
      version: sig.version,
      current: AGREEMENT_VERSION,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : 'sign-failed' },
      { status: 500 },
    );
  }
}
