import Link from 'next/link';
import { ArrowLeft, Home } from 'lucide-react';
import AgreementClose from '@/components/AgreementClose';
import { AGREEMENT_LIST, getAgreement, type AgreementId } from '@/lib/agreements';

export const dynamic = 'force-dynamic';

export function generateStaticParams() {
  return AGREEMENT_LIST.map((a) => ({ id: a.id }));
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const a = getAgreement(id);
  return {
    title: a ? `${a.title} — BroVerse` : 'Документ не найден — BroVerse',
    description: a ? `${a.short} · версия ${a.version} от ${a.effective}` : 'Договоры BroVerse',
  };
}

export default async function AgreementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const agreement = getAgreement(id);

  if (!agreement) {
    return (
      <div className="min-h-screen bg-[#F2F2F7] flex flex-col items-center justify-center px-6 text-center">
        <p className="text-[16px] font-black text-zinc-900">Документ не найден</p>
        <p className="text-[13px] text-zinc-500 mt-2">
          Доступные документы: договоры для клиентов, мастеров и сотрудников.
        </p>
        <div className="flex flex-wrap gap-2 justify-center mt-5">
          {AGREEMENT_LIST.map((a) => (
            <Link
              key={a.id}
              href={`/agreements/${a.id}`}
              className="px-3 py-2 rounded-xl bg-white shadow-sm text-[12px] font-bold text-zinc-700"
            >
              {a.short}
            </Link>
          ))}
        </div>
        <Link href="/" className="flex items-center gap-1.5 text-[13px] font-bold text-zinc-500 mt-6">
          <Home size={14} /> На главную
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F2F2F7]">
      <header className="max-w-2xl mx-auto px-4 pt-5 pb-3 flex items-center gap-3">
        <Link
          href="/"
          aria-label="На главную"
          className="w-10 h-10 rounded-full bg-white shadow-sm flex items-center justify-center text-zinc-600 active:scale-95 transition-transform"
        >
          <ArrowLeft size={17} />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="text-[16px] font-black text-zinc-900 truncate">{agreement.short}</p>
          <p className="text-[12px] text-zinc-500">
            версия {agreement.version} · ред. от {agreement.effective}
          </p>
        </div>
        <AgreementClose type={agreement.id} />
      </header>

      <main className="max-w-2xl mx-auto px-4 pb-16">
        <div className="bg-white rounded-[24px] p-5 sm:p-6 shadow-sm">
          <h1 className="text-[19px] font-black text-zinc-900 leading-tight">{agreement.title}</h1>

          <div className="flex flex-wrap gap-1.5 mt-3">
            {AGREEMENT_LIST.map((a) => (
              <Link
                key={a.id}
                href={`/agreements/${a.id}`}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  a.id === agreement.id
                    ? 'bg-zinc-900 text-white'
                    : 'bg-zinc-100 text-zinc-600 active:bg-zinc-200'
                }`}
              >
                {a.short}
              </Link>
            ))}
          </div>

          <div className="mt-5 space-y-5">
            {agreement.sections.map((s) => (
              <section key={s.no}>
                <h2 className="text-[14px] font-bold text-zinc-900">
                  {s.no}. {s.title}
                </h2>
                {s.paras.map((p, i) => (
                  <p key={i} className="text-[13px] text-zinc-600 leading-relaxed mt-2">
                    {p}
                  </p>
                ))}
              </section>
            ))}
          </div>

          <div className="mt-6 p-4 rounded-2xl bg-zinc-50 border border-zinc-100">
            <p className="text-[12px] text-zinc-600 leading-relaxed">
              <b className="text-zinc-900">Акцепт:</b> отметка «принимаю условия» в форме Сервиса
              либо использование Сервиса после ознакомления с документом приравнивается к подписи в
              электронной форме. Реестр подписей хранит версию документа, дату и подтверждение
              акцепта. Сопутствующий документ —{' '}
              <Link href="/privacy" className="underline font-bold text-zinc-800">
                Политика обработки персональных данных
              </Link>{' '}
              (152-ФЗ).
            </p>
          </div>
        </div>

        <div className="flex justify-center mt-5">
          <Link
            href="/"
            className="flex items-center gap-1.5 text-[13px] font-bold text-zinc-500 hover:text-zinc-700"
          >
            <Home size={14} /> На главную
          </Link>
        </div>
      </main>
    </div>
  );
}
