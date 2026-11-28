import React from 'react';
import { CATEGORIES, AVAILABILITY_OPTIONS } from '../data/products';
import { haptic } from '../utils/telegram';

export default function CategoryFilter({
  activeCategory,
  onSelectCategory,
  availabilityFilter,
  onAvailabilityChange,
  sortBy,
  onSortChange,
  totalResults = 0
}) {
  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 pt-3 space-y-2.5">
      {/* Horizontal Rectangular Steel Category Tabs */}
      <nav className="w-full overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-1.5 min-w-max pb-0.5">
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
                className={`relative px-3.5 py-2 rounded-xl text-[11px] uppercase tracking-wider border transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[#151923] text-white font-semibold border-white/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]'
                    : 'bg-[#0a0c11] text-[#7e8696] border-white/10 hover:border-white/25 hover:text-[#d4d8e0]'
                }`}
              >
                <span>{cat.name}</span>
                {isActive && (
                  <span className="absolute inset-x-3 -bottom-px h-[2px] rounded-full bg-gradient-to-r from-transparent via-white to-transparent" />
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Segmented Availability + Inline Sort Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
        <div className="inline-flex items-center p-1 rounded-xl bg-[#0a0c11] border border-white/10 gap-0.5 overflow-x-auto no-scrollbar max-w-full">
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
                className={`px-3 py-1.5 rounded-lg text-[11px] transition-all shrink-0 cursor-pointer ${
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

        <div className="flex items-center gap-2 ml-auto">
          <span className="text-[11px] text-[#6d7584] font-mono-num hidden xs:inline">
            {totalResults} шт.
          </span>
          <select
            value={sortBy}
            onChange={(e) => {
              haptic.select();
              onSortChange?.(e.target.value);
            }}
            aria-label="Сортировка каталога"
            className="bg-[#0a0c11] border border-white/12 hover:border-white/30 text-[#d4d8e0] text-[11px] px-3 py-1.5 rounded-xl outline-none cursor-pointer"
          >
            <option value="newest">Сначала новинки</option>
            <option value="price-asc">Сначала дешевле</option>
            <option value="price-desc">Сначала дороже</option>
          </select>
        </div>
      </div>
    </div>
  );
}
