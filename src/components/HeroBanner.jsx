import React from 'react';
import { Search, SlidersHorizontal } from 'lucide-react';
import logoImg from '../assets/logo.jpg';
import { haptic } from '../utils/telegram';

export default function HeroBanner({ onOpenSearch, totalProducts = 0, searchQuery = '' }) {
  return (
    <section className="max-w-6xl mx-auto px-3 sm:px-4 pt-3 pb-1">
      <div className="rounded-2xl overflow-hidden border border-white/12 bg-[#08090d] shadow-[0_20px_50px_rgba(0,0,0,0.75)]">
        {/* Clean Unobstructed OXID Liquid-Chrome Visual */}
        <div className="relative h-[165px] sm:h-[230px] w-full bg-black overflow-hidden flex items-center justify-center">
          <img
            src={logoImg}
            alt="OXID"
            className="w-full h-full object-cover object-center select-none"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#08090d] to-transparent" />
        </div>

        {/* Bottom Steel Search & Meta Bar (below logo, never covering it) */}
        <div className="px-3 py-2.5 sm:px-4 sm:py-3 bg-[#0a0c11] border-t border-white/10 flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              haptic.light();
              onOpenSearch?.();
            }}
            className="flex-1 min-w-0 h-10 px-3.5 rounded-xl bg-[#06070a] border border-white/12 hover:border-white/30 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Search className="w-3.5 h-3.5 text-[#7e8696] shrink-0" />
              <span className="text-xs text-[#7e8696] truncate">
                {searchQuery ? `Поиск: ${searchQuery}` : 'Поиск жидкостей, POD, вкусов...'}
              </span>
            </span>
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#7e8696] shrink-0" />
          </button>

          <div className="hidden sm:flex items-center gap-2 shrink-0 px-3 h-10 rounded-xl bg-[#06070a] border border-white/10 text-[11px] text-[#8f98a8]">
            <span>Позиций:</span>
            <span className="font-mono-num font-bold text-white">{totalProducts}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
