import React from 'react';
import { Search, X, ArrowUpDown, RotateCcw } from 'lucide-react';
import { CATEGORIES, AVAILABILITY_OPTIONS } from '../data/products';
import { haptic } from '../utils/telegram';

export default function SearchBar({
  isOpen,
  onClose,
  searchQuery,
  onSearchChange,
  availabilityFilter,
  onAvailabilityChange,
  activeCategory,
  onSelectCategory,
  brands = [],
  activeBrand = 'all',
  onSelectBrand,
  sortBy,
  onSortChange,
  minPrice,
  maxPrice,
  onMinPriceChange,
  onMaxPriceChange,
  onResetFilters,
  totalResults,
  onApplyAndScroll
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 pt-[61px] flex flex-col">
      <div
        className="fixed inset-0 bg-black/80 anim-backdrop-in"
        onClick={() => {
          haptic.light();
          onClose();
        }}
      />

      <div className="relative z-10 w-full bg-[#090b10] border-b border-white/15 shadow-2xl animate-[slideDown_0.22s_cubic-bezier(0.22,1,0.36,1)] max-h-[82dvh] overflow-y-auto scroll-touch safe-pb">
        <div className="max-w-4xl mx-auto px-4 py-5 space-y-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-white">
              Поиск и фильтры
            </span>
            <button
              type="button"
              onClick={() => {
                haptic.light();
                onClose();
              }}
              aria-label="Закрыть поиск"
              className="w-8 h-8 rounded-xl border border-white/12 flex items-center justify-center text-[#8f98a8] hover:text-white hover:border-white/35 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#7e8696]" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Название, бренд, вкус (HQD, Lost Mary, Husky, XROS...)"
              className="w-full bg-[#06070a] border border-white/15 focus:border-white/50 text-white text-xs pl-10 pr-10 py-3 rounded-xl outline-none placeholder-[#5b6475] transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  haptic.light();
                  onSearchChange('');
                }}
                aria-label="Очистить поиск"
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#7e8696] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="space-y-2">
            <span className="text-[11px] uppercase tracking-wider text-[#7e8696] block">
              Наличие
            </span>
            <div className="flex flex-wrap gap-2">
              {AVAILABILITY_OPTIONS.map((opt) => {
                const isActive = availabilityFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      haptic.select();
                      onAvailabilityChange(opt.id);
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs border transition-all cursor-pointer ${
                      isActive
                        ? 'chrome-btn font-semibold border-white'
                        : 'bg-[#06070a] text-[#8f98a8] border-white/12 hover:border-white/30 hover:text-white'
                    }`}
                  >
                    {opt.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-[11px] uppercase tracking-wider text-[#7e8696] block">
              Категория
            </span>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((cat) => {
                const isActive = activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      haptic.select();
                      onSelectCategory(cat.id);
                    }}
                    className={`px-3.5 py-1.5 rounded-xl text-xs border transition-all cursor-pointer ${
                      isActive
                        ? 'chrome-btn font-semibold border-white'
                        : 'bg-[#06070a] text-[#8f98a8] border-white/12 hover:border-white/30 hover:text-white'
                    }`}
                  >
                    {cat.name}
                  </button>
                );
              })}
            </div>
          </div>

          {brands.length > 0 && (
            <div className="space-y-2">
              <span className="text-[11px] uppercase tracking-wider text-[#7e8696] block">
                Бренд
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    haptic.select();
                    onSelectBrand?.('all');
                  }}
                  className={`px-3.5 py-1.5 rounded-xl text-xs border transition-all cursor-pointer ${
                    activeBrand === 'all'
                      ? 'chrome-btn font-semibold border-white'
                      : 'bg-[#06070a] text-[#8f98a8] border-white/12 hover:border-white/30 hover:text-white'
                  }`}
                >
                  Все
                </button>
                {brands.map((brand) => {
                  const isActive = activeBrand === brand;
                  return (
                    <button
                      key={brand}
                      type="button"
                      onClick={() => {
                        haptic.select();
                        onSelectBrand?.(brand);
                      }}
                      className={`px-3.5 py-1.5 rounded-xl text-xs border transition-all cursor-pointer ${
                        isActive
                          ? 'chrome-btn font-semibold border-white'
                          : 'bg-[#06070a] text-[#8f98a8] border-white/12 hover:border-white/30 hover:text-white'
                      }`}
                    >
                      {brand}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1.5">
              <span className="text-[11px] uppercase tracking-wider text-[#7e8696] block">
                Цена (₽)
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  value={minPrice}
                  onChange={(e) => onMinPriceChange(e.target.value)}
                  placeholder="От"
                  className="w-full bg-[#06070a] border border-white/15 focus:border-white/50 text-white text-xs px-3.5 py-2 rounded-xl outline-none placeholder-[#5b6475]"
                />
                <span className="text-[#5b6475] text-xs">—</span>
                <input
                  type="number"
                  min="0"
                  value={maxPrice}
                  onChange={(e) => onMaxPriceChange(e.target.value)}
                  placeholder="До"
                  className="w-full bg-[#06070a] border border-white/15 focus:border-white/50 text-white text-xs px-3.5 py-2 rounded-xl outline-none placeholder-[#5b6475]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] uppercase tracking-wider text-[#7e8696] flex items-center gap-1">
                <ArrowUpDown className="w-3 h-3" />
                <span>Сортировка</span>
              </span>
              <select
                value={sortBy}
                onChange={(e) => {
                  haptic.select();
                  onSortChange(e.target.value);
                }}
                className="w-full bg-[#06070a] border border-white/15 focus:border-white/50 text-white text-xs px-3.5 py-2 rounded-xl outline-none cursor-pointer"
              >
                <option value="newest">Сначала новинки</option>
                <option value="price-asc">Сначала дешевле</option>
                <option value="price-desc">Сначала дороже</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={() => {
                haptic.light();
                onResetFilters();
              }}
              className="px-4 py-2 rounded-xl border border-white/12 text-xs text-[#8f98a8] hover:text-white hover:border-white/35 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Сбросить</span>
            </button>

            <button
              type="button"
              onClick={() => {
                haptic.medium();
                onClose();
                onApplyAndScroll?.();
              }}
              className="px-6 py-2.5 rounded-xl chrome-btn text-xs font-bold uppercase tracking-wider transition-all cursor-pointer"
            >
              Показать ({totalResults})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
