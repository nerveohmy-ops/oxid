import React from 'react';
import { ArrowUpDown } from 'lucide-react';
import { CATEGORIES, AVAILABILITY_OPTIONS } from '../data/products';
import { haptic } from '../utils/telegram';

const SORT_CYCLE = [
  { id: 'newest', label: 'Новые' },
  { id: 'price-asc', label: 'Дешевле' },
  { id: 'price-desc', label: 'Дороже' }
];

export default function CategoryFilter({
  activeCategory,
  onSelectCategory,
  availabilityFilter,
  onAvailabilityChange,
  sortBy,
  onSortChange,
  brands = [],
  activeBrand = 'all',
  onSelectBrand,
  categoryCounts = {},
  totalProducts = 0
}) {
  const currentSortIndex = Math.max(
    0,
    SORT_CYCLE.findIndex((s) => s.id === sortBy)
  );
  const currentSort = SORT_CYCLE[currentSortIndex] || SORT_CYCLE[0];

  const handleCycleSort = () => {
    haptic.select();
    const next = SORT_CYCLE[(currentSortIndex + 1) % SORT_CYCLE.length];
    onSortChange?.(next.id);
  };

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 pt-2.5 space-y-2">
      {/* Horizontal Rectangular Steel Category Tabs */}
      <nav className="w-full overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1.5 min-w-max pb-0.5">
          {CATEGORIES.map((cat) => {
            const isActive = activeCategory === cat.id;
            const count = cat.id === 'all' ? totalProducts : categoryCounts[cat.id] || 0;

            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  haptic.select();
                  onSelectCategory(cat.id);
                }}
                className={`relative px-3.5 py-2 rounded-xl text-[11px] uppercase tracking-wider border transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                  isActive
                    ? 'bg-[#151923] text-white font-semibold border-white/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
                    : 'bg-[#0a0c11] text-[#7e8696] border-white/10 hover:border-white/25 hover:text-[#d4d8e0]'
                }`}
              >
                <span>{cat.name}</span>
                {totalProducts > 0 && (
                  <span
                    className={`font-mono-num text-[10px] ${
                      isActive ? 'text-[#cbd5e1]' : 'text-[#5b6475]'
                    }`}
                  >
                    {count}
                  </span>
                )}
                {isActive && (
                  <span className="absolute inset-x-3 -bottom-px h-[2px] rounded-full bg-gradient-to-r from-transparent via-white to-transparent" />
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Single-Row Availability Segmented Bar + Compact Sort Toggle */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
        <div className="inline-flex items-center p-1 rounded-xl bg-[#0a0c11] border border-white/10 gap-0.5 min-w-0 overflow-x-auto no-scrollbar">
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
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-[11px] transition-all shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-white text-[#06070a] font-semibold shadow-sm'
                    : 'text-[#848d9d] hover:text-white'
                }`}
              >
                {opt.name}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleCycleSort}
          aria-label="Переключить сортировку"
          className="h-[34px] px-3 rounded-xl bg-[#0a0c11] border border-white/12 hover:border-white/35 text-[11px] text-[#cbd5e1] hover:text-white inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
        >
          <ArrowUpDown className="w-3 h-3 text-[#8f98a8] shrink-0" />
          <span>{currentSort.label}</span>
        </button>
      </div>

      {/* Dynamic Brand Filter Strip (appears automatically when products have brands) */}
      {brands.length > 0 && (
        <div className="w-full overflow-x-auto no-scrollbar pt-0.5">
          <div className="flex items-center gap-1.5 min-w-max">
            <span className="text-[10px] uppercase tracking-wider text-[#64748b] mr-1">
              Бренд:
            </span>
            <button
              type="button"
              onClick={() => {
                haptic.select();
                onSelectBrand?.('all');
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors cursor-pointer ${
                activeBrand === 'all'
                  ? 'bg-white text-[#06070a] font-semibold border-white'
                  : 'bg-[#0a0c11] text-[#848d9d] border-white/10 hover:border-white/30 hover:text-white'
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
                  className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-white text-[#06070a] font-semibold border-white'
                      : 'bg-[#0a0c11] text-[#848d9d] border-white/10 hover:border-white/30 hover:text-white'
                  }`}
                >
                  {brand}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
