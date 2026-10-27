'use client';

import { MapPin } from 'lucide-react';
import { useRegions } from '@/lib/use-regions';

/** Строки «где работаем» — города из справочника кабинета руководителя */
export default function WorkCities({ className = '' }: { className?: string }) {
  const { regions } = useRegions();

  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[11px] font-bold text-zinc-600 shadow-sm ${className}`}
    >
      <MapPin size={12} className="text-[#EA4335] shrink-0" />
      <span className="truncate">Работаем: {regions.map((r) => r.name).join(' · ')}</span>
    </span>
  );
}
