import React, { useState } from 'react';
import { Heart, Plus, Trash2, ImageOff } from 'lucide-react';
import { haptic } from '../utils/telegram';
import { formatPrice } from '../utils/store';

function FavoriteProductImage({ src, alt }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#0b0d12] text-[#4b5563]">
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
      height={400}
      decoding="async"
      loading="lazy"
      onError={() => setFailed(true)}
      className="w-full h-full object-contain p-3"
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
            Сохранённые позиции: <span className="font-mono-num text-white">{favoriteProducts.length}</span>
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
              className="product-card-opt group flex flex-col rounded-xl steel-panel hover:border-white/30 overflow-hidden transition-all duration-200 cursor-pointer"
            >
              <div className="relative aspect-[4/4.2] bg-gradient-to-b from-[#12151d] to-[#0b0d12] border-b border-white/8 overflow-hidden">
                <FavoriteProductImage src={product.images?.[0]} alt={product.name} />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    haptic.light();
                    onToggleFavorite(product.id);
                  }}
                  aria-label="Удалить из избранного"
                  className="absolute bottom-2 right-2 w-8 h-8 rounded-lg bg-[#06070a]/80 border border-white/15 flex items-center justify-center text-[#94a3b8] hover:text-white transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="p-2.5 sm:p-3 flex-1 flex flex-col justify-between gap-2">
                <h4 className="text-xs sm:text-[13px] font-medium text-white leading-[1.3] line-clamp-2 min-h-[2.6em]">
                  {product.name}
                </h4>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/8">
                  <span className="text-[13px] sm:text-sm font-mono-num font-bold text-white">
                    {formatPrice(product.price)}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      haptic.medium();
                      onAddToCart(product, product.variants?.[0] || 'Стандарт', 1);
                    }}
                    aria-label="Добавить в корзину"
                    className="w-8 h-8 rounded-lg bg-[#151923] border border-white/15 hover:border-white/45 flex items-center justify-center text-white transition-all cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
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
