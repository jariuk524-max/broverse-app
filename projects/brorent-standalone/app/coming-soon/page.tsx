import { Construction } from 'lucide-react';
import AccessForm from './AccessForm';

export const metadata = {
  title: 'BroVerse — проект в разработке',
  description: 'BroVerse — экосистема услуг: химчистка, ремонт, переезды, аренда инструмента и сад. Скоро запуск.',
  robots: { index: false },
};

export default function ComingSoonPage() {
  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center px-6 text-center">
      <div className="w-16 h-16 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mb-6">
        <Construction size={28} className="text-zinc-400" />
      </div>
      <h1 className="text-2xl font-black text-white mb-2" style={{ fontFamily: 'Onest, -apple-system, system-ui, sans-serif' }}>
        Мы в разработке
      </h1>
      <p className="text-sm text-zinc-500 max-w-xs leading-relaxed">
        BroVerse — экосистема услуг: химчистка, ремонт, переезды, аренда инструмента и сад.
        Собираем сервисы и мастеров в одном месте — запустимся, когда всё будет готово.
      </p>
      <AccessForm />
    </div>
  );
}
