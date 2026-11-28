import React from 'react';
import { MessageCircle } from 'lucide-react';
import { haptic, openManagerChat } from '../utils/telegram';

export default function Footer({ onGoHome, managerUsername = 'dybriansik' }) {
  const cleanHandle = (managerUsername || 'dybriansik').replace(/^@+/, '').trim() || 'dybriansik';

  const handleClick = () => {
    haptic.light();
    if (onGoHome) {
      onGoHome();
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <footer className="border-t border-white/10 bg-[#050609] pt-8 pb-24 px-4">
      <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
        <div className="space-y-1 cursor-pointer" onClick={handleClick}>
          <h4 className="text-sm font-oxid font-black tracking-[0.26em] chrome-text">OXID</h4>
          <p className="text-[11px] text-[#7e8696]">
            Табачная и вейп-продукция · 18+ · Только личная встреча
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            haptic.light();
            openManagerChat(cleanHandle);
          }}
          className="px-4 py-2 rounded-xl bg-[#0c0e14] border border-white/12 hover:border-white/35 text-[11px] font-medium text-[#cbd5e1] hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <MessageCircle className="w-3.5 h-3.5 text-white shrink-0" />
          <span>Менеджер @{cleanHandle}</span>
        </button>
      </div>
    </footer>
  );
}
