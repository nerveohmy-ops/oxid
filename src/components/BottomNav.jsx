import React, { memo } from 'react';
import { LayoutGrid, Heart, ShoppingBag, User, Shield, Wallet } from 'lucide-react';
import { haptic } from '../utils/telegram';
import { ROLES } from '../utils/roles';

function BottomNav({
  activeTab,
  onSelectTab,
  cartCount,
  favoritesCount,
  role = ROLES.USER
}) {
  const isAdmin = role === ROLES.ADMIN;

  const tabs = [
    { id: 'catalog', label: 'Каталог', shortLabel: 'Каталог', icon: LayoutGrid },
    { id: 'favorites', label: 'Избранное', shortLabel: 'Избр.', icon: Heart, hasBadge: favoritesCount > 0 },
    { id: 'cart', label: 'Корзина', shortLabel: 'Корзина', icon: ShoppingBag, badgeText: cartCount > 0 ? `${cartCount}` : null },
    { id: 'profile', label: 'Профиль', shortLabel: 'Профиль', icon: User },
    ...(isAdmin
      ? [
          { id: 'accounting', label: 'Учёт', shortLabel: 'Учёт', icon: Wallet },
          { id: 'admin', label: 'Админ', shortLabel: 'Админ', icon: Shield }
        ]
      : [])
  ];

  const activeIndex = tabs.findIndex((t) => t.id === activeTab);

  return (
    <div
      className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none px-3 pt-3 bg-gradient-to-t from-[#06070a] via-[#06070a]/75 to-transparent"
      style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
    >
      <nav
        aria-label="Основная навигация"
        className="pointer-events-auto max-w-md mx-auto rounded-full bg-[#0b0d14]/[0.97] border border-white/15 shadow-[0_14px_36px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.08)] p-1.5"
      >
        <div
          className="relative grid items-center"
          style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
        >
          {activeIndex >= 0 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 left-0 rounded-full bg-white transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
              style={{
                width: `${100 / tabs.length}%`,
                transform: `translate3d(${activeIndex * 100}%, 0, 0)`
              }}
            />
          )}

          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  haptic.select();
                  onSelectTab(tab.id);
                }}
                className={`relative z-10 flex flex-col items-center justify-center h-11 min-w-0 px-1 rounded-full transition-[color,transform] duration-150 active:scale-90 cursor-pointer ${
                  isActive ? 'text-[#050608]' : 'text-[#7e8696] hover:text-[#cbd5e1]'
                }`}
              >
                <div className="relative">
                  <Icon className="w-4 h-4 shrink-0" />
                  {tab.hasBadge && (
                    <span
                      className={`absolute -top-1 -right-1 w-1.5 h-1.5 rounded-full ${
                        isActive ? 'bg-[#050608]' : 'bg-[#e2e8f0]'
                      }`}
                    />
                  )}
                  {tab.badgeText && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[14px] h-[14px] chrome-btn text-[9px] font-mono-num font-bold rounded-md flex items-center justify-center px-0.5">
                      {tab.badgeText}
                    </span>
                  )}
                </div>
                <span
                  className={`text-[9px] sm:text-[10px] mt-0.5 tracking-tight leading-none truncate max-w-full ${
                    isActive ? 'font-bold text-[#050608]' : 'text-[#7e8696]'
                  }`}
                >
                  <span className="sm:hidden">{isAdmin ? tab.shortLabel : tab.label}</span>
                  <span className="hidden sm:inline">{tab.label}</span>
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default memo(BottomNav);
