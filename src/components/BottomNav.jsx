import React from 'react';
import { LayoutGrid, Heart, ShoppingBag, User, Shield, Wallet } from 'lucide-react';
import { haptic } from '../utils/telegram';
import { ROLES } from '../utils/roles';

export default function BottomNav({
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

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 pointer-events-none safe-pb px-3 pb-2.5">
      <nav className="pointer-events-auto max-w-md mx-auto rounded-2xl bg-[#0b0d14]/95 border border-white/15 shadow-[0_14px_40px_rgba(0,0,0,0.85)] px-1.5 py-1.5">
        <div className="flex items-center justify-around gap-1">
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
                className={`relative flex flex-col items-center justify-center flex-1 min-w-0 py-1.5 px-1 rounded-xl transition-[background-color,color,transform] duration-200 active:scale-95 cursor-pointer ${
                  isActive
                    ? 'bg-white/12 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
                    : 'text-[#778090] hover:text-[#cbd5e1]'
                }`}
              >
                <div className="relative">
                  <Icon className="w-4 h-4 shrink-0" />
                  {tab.hasBadge && (
                    <span className="absolute -top-1 -right-1 w-1.5 h-1.5 bg-[#e2e8f0] rounded-full" />
                  )}
                  {tab.badgeText && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[14px] h-[14px] chrome-btn text-[9px] font-mono-num font-bold rounded-md flex items-center justify-center px-0.5">
                      {tab.badgeText}
                    </span>
                  )}
                </div>
                <span
                  className={`text-[9px] sm:text-[10px] mt-1 tracking-tight leading-none truncate max-w-full ${
                    isActive ? 'font-semibold text-white' : 'text-[#778090]'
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
