import { firstAvailableVariant } from '../../lib/stock';
import React, { useState } from 'react';
import { Heart, Plus, Trash2, ImageOff } from 'lucide-react';
import { haptic } from '../utils/telegram';
import { formatPrice } from '../utils/store';

function FavoriteProductImage({ src, alt }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#12151e] text-[#4b5563]">
        <ImageOff className="w-6 h-6" />
        <span className="text-[10px] mt-1.5">Нет фото</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      width={400}
      height={430}
      decoding="async"
      loading="lazy"
      onError={() => setFailed(true)}
      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
    />
  );
}

export default function FavoritesView({
  favoriteIds,
  products,
  onSelectProduct,
  onToggleFavorite,
  onAddToCart,
  onGoToCatalog
}) {
  const favoriteProducts = products.filter((p) => favoriteIds.includes(p.id));

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-4 py-6 space-y-5">
      <div className="flex items-center justify-between border-b border-white/10 pb-4">
        <div>
          <h2 className="text-lg sm:text-xl font-black font-oxid chrome-text uppercase tracking-wider">
            Избранное
          </h2>
          <span className="text-xs text-[#7e8696]">
            Сохранённые позиции: <span className="tabular-nums font-semibold text-white">{favoriteProducts.length}</span>
          </span>
        </div>
      </div>

      {favoriteProducts.length === 0 ? (
        <div className="py-16 text-center space-y-4 max-w-xs mx-auto">
          <div className="w-12 h-12 mx-auto rounded-xl bg-[#0c0e14] border border-white/12 flex items-center justify-center">
            <Heart className="w-5 h-5 text-[#64748b]" />
          </div>
          <div className="space-y-1">
            <h3 className="text-xs font-semibold text-white uppercase tracking-wider">
              Список пуст
            </h3>
            <p className="text-xs text-[#7e8696] font-light">
              Нажмите значок сердца на понравившихся позициях в каталоге.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              haptic.medium();
              onGoToCatalog();
            }}
            className="px-6 py-3 rounded-xl chrome-btn text-xs font-bold uppercase tracking-wider transition-all cursor-pointer"
          >
            В каталог
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4">
          {favoriteProducts.map((product) => (
            <div
              key={product.id}
              onClick={() => {
                haptic.light();
                onSelectProduct(product);
              }}
              className="group flex flex-col rounded-2xl bg-[#0c0e14] border border-white/10 hover:border-white/25 overflow-hidden transition-[transform,border-color] duration-200 ease-out active:scale-[0.985] cursor-pointer shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
            >
              <div className="relative aspect-[4/4.3] bg-[#12151e] overflow-hidden">
                <FavoriteProductImage src={product.images?.[0]} alt={product.name} />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#0c0e14]/90 via-[#0c0e14]/25 to-transparent" />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    haptic.light();
                    onToggleFavorite(product.id);
                  }}
                  aria-label="Удалить из избранного"
                  className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/65 flex items-center justify-center text-white/85 hover:text-white transition-colors cursor-pointer active:scale-90"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="p-3 flex-1 flex flex-col justify-between gap-2.5">
                <div className="space-y-0.5">
                  {product.brand && (
                    <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#7c8596] truncate">
                      {product.brand}
                    </div>
                  )}
                  <h4 className="text-[13px] font-semibold text-white leading-snug line-clamp-2">
                    {product.name}
                  </h4>
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <span className="text-[15px] font-bold tracking-tight tabular-nums text-white">
                    {formatPrice(product.price)}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      haptic.medium();
                      const variant = firstAvailableVariant(product);
                      if (variant) onAddToCart(product, variant, 1);
                      else onSelectProduct(product);
                    }}
                    aria-label={firstAvailableVariant(product) ? 'Добавить в корзину' : 'Нет в наличии'}
                    className="w-8 h-8 rounded-xl chrome-btn flex items-center justify-center transition-all cursor-pointer shrink-0 active:scale-95"
                  >
                    <Plus className="w-4 h-4 stroke-[2.5]" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
