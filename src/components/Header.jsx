import React from 'react';
import { Search, ShoppingBag, Heart } from 'lucide-react';
import { haptic } from '../utils/telegram';

const SparkleMark = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    className="w-4 h-4 text-[#e2e8f0] shrink-0"
  >
    <path
      d="M12 2L14.1 9.9L22 12L14.1 14.1L12 22L9.9 14.1L2 12L9.9 9.9L12 2Z"
      fill="currentColor"
    />
  </svg>
);

export default function Header({
  cartCount,
  favoritesCount,
  onOpenCart,
  onOpenFavorites,
  onToggleSearch,
  searchOpen,
  onGoHome
}) {
  const handleLogoClick = () => {
    haptic.light();
    if (onGoHome) {
      onGoHome();
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <header className="sticky top-0 z-40 bg-[#06070a]/85 backdrop-blur-xl border-b border-white/10">
      <div className="max-w-6xl mx-auto px-3 sm:px-4 py-3 flex items-center justify-between gap-3">
        {/* OXID Wordmark */}
        <button
          type="button"
          onClick={handleLogoClick}
          className="flex items-center gap-2 cursor-pointer group select-none active:opacity-75 transition-opacity bg-transparent border-0 p-0"
          aria-label="Перейти на главный экран"
        >
          <SparkleMark />
          <span className="text-lg font-black tracking-[0.28em] leading-none font-oxid chrome-text">
            OXID
          </span>
        </button>

        {/* Squircle Steel Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              haptic.light();
              onToggleSearch();
            }}
            aria-label="Поиск и фильтры"
            className={`w-9 h-9 rounded-xl flex items-center justify-center border transition-all cursor-pointer ${
              searchOpen
                ? 'chrome-btn border-white'
                : 'bg-[#0c0e14] border-white/12 text-[#8f98a8] hover:text-white hover:border-white/35'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              haptic.light();
              onOpenFavorites();
            }}
            aria-label="Избранное"
            className="relative w-9 h-9 rounded-xl bg-[#0c0e14] border border-white/12 text-[#8f98a8] hover:text-white hover:border-white/35 flex items-center justify-center transition-all cursor-pointer"
          >
            <Heart className="w-4 h-4" />
            {favoritesCount > 0 && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#e2e8f0]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              haptic.medium();
              onOpenCart();
            }}
            aria-label="Корзина"
            className="relative h-9 px-3 rounded-xl chrome-btn flex items-center justify-center gap-1.5 cursor-pointer transition-transform active:scale-95"
          >
            <ShoppingBag className="w-4 h-4" />
            {cartCount > 0 && (
              <span className="text-[11px] font-mono-num font-bold leading-none">
                {cartCount}
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
