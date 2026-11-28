import React, { useState, useRef, useEffect, memo } from 'react';
import { Heart, Check, ImageOff, Plus, Layers } from 'lucide-react';
import { haptic } from '../utils/telegram';
import { formatPrice } from '../utils/store';

function ProductCard({
  product,
  onSelectProduct,
  isFavorite,
  onToggleFavorite,
  onQuickAddToCart
}) {
  const [justAdded, setJustAdded] = useState(false);
  const [imgError, setImgError] = useState(false);
  const addedTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (addedTimerRef.current) clearTimeout(addedTimerRef.current);
    };
  }, []);

  const images = Array.isArray(product.images) ? product.images : [];
  const primaryImage = images.length > 0 ? images[0] : null;
  const isInStock = product.availability === 'in_stock';
  const variants =
    Array.isArray(product.variants) && product.variants.length > 0
      ? product.variants
      : ['Стандарт'];
  const defaultVariant = variants[0];
  const previewVariants = variants.slice(0, 2);
  const extraVariantsCount = Math.max(0, variants.length - 2);

  const priceNum = Number(product.price) || 0;
  const oldPriceNum = Number(product.oldPrice) || 0;
  const hasDiscount = oldPriceNum > priceNum && priceNum > 0;
  const discountPercent = hasDiscount
    ? Math.round(((oldPriceNum - priceNum) / oldPriceNum) * 100)
    : 0;

  const handleQuickAdd = (e) => {
    e.stopPropagation();
    haptic.medium();
    onQuickAddToCart(product, defaultVariant);
    setJustAdded(true);
    if (addedTimerRef.current) clearTimeout(addedTimerRef.current);
    addedTimerRef.current = setTimeout(() => setJustAdded(false), 1200);
  };

  const handleFavoriteClick = (e) => {
    e.stopPropagation();
    haptic.light();
    onToggleFavorite(product.id);
  };

  return (
    <article
      onClick={() => {
        haptic.light();
        onSelectProduct(product);
      }}
      className="product-card-opt group flex flex-col rounded-xl steel-panel hover:border-white/30 overflow-hidden transition-all duration-200 cursor-pointer"
    >
      {/* Visual Stage */}
      <div className="relative aspect-[4/4.2] bg-gradient-to-b from-[#12151d] to-[#0b0d12] border-b border-white/8 overflow-hidden flex items-center justify-center">
        {primaryImage && !imgError ? (
          <img
            src={primaryImage}
            alt={product.name}
            width={400}
            height={420}
            decoding="async"
            loading="lazy"
            onError={() => setImgError(true)}
            className="w-full h-full object-contain p-3 transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex flex-col items-center justify-center text-[#3e4656] gap-1.5 p-3 text-center">
            <ImageOff className="w-5 h-5" />
            <span className="text-[10px] uppercase tracking-wider text-[#5b6475]">Нет фото</span>
          </div>
        )}

        {/* Top-left Status & Discount */}
        <div className="absolute top-2 left-2 flex items-center gap-1">
          <span className="px-2 py-0.5 rounded-md bg-[#06070a]/85 backdrop-blur-md border border-white/15 text-[9px] font-medium text-[#e2e8f0] inline-flex items-center gap-1.5">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isInStock ? 'bg-emerald-400' : 'bg-amber-300/90'
              }`}
            />
            <span>{isInStock ? 'В наличии' : 'Под заказ'}</span>
          </span>
          {hasDiscount && discountPercent >= 1 && (
            <span className="px-1.5 py-0.5 rounded-md bg-white text-[#06070a] text-[9px] font-mono-num font-bold">
              -{discountPercent}%
            </span>
          )}
        </div>

        {/* Multi-photo Indicator */}
        {images.length > 1 && (
          <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded-md bg-[#06070a]/80 border border-white/12 text-[9px] font-mono-num text-[#cbd5e1] inline-flex items-center gap-1">
            <Layers className="w-2.5 h-2.5" />
            <span>{images.length}</span>
          </span>
        )}

        {/* Favorite Squircle */}
        <button
          type="button"
          onClick={handleFavoriteClick}
          aria-label="В избранное"
          className="absolute bottom-2 right-2 w-8 h-8 rounded-lg bg-[#06070a]/80 backdrop-blur-md border border-white/15 flex items-center justify-center text-[#94a3b8] hover:text-white hover:border-white/40 transition-colors cursor-pointer"
        >
          <Heart
            className={`w-3.5 h-3.5 transition-colors ${
              isFavorite ? 'fill-white text-white' : ''
            }`}
          />
        </button>
      </div>

      {/* Info Block */}
      <div className="p-2.5 sm:p-3 flex-1 flex flex-col justify-between gap-2.5">
        <div className="space-y-1">
          {product.brand && (
            <div className="text-[10px] uppercase tracking-[0.14em] text-[#7e8696] truncate">
              {product.brand}
            </div>
          )}
          <h3 className="text-xs sm:text-[13px] font-medium text-[#f1f5f9] leading-[1.3] line-clamp-2 min-h-[2.6em]">
            {product.name}
          </h3>

          {/* Variant Micro-Chips */}
          <div className="flex flex-wrap gap-1 pt-0.5">
            {previewVariants.map((v) => (
              <span
                key={v}
                className="px-1.5 py-0.5 rounded-md bg-[#06070a] border border-white/10 text-[9px] text-[#94a3b8] truncate max-w-[100px]"
              >
                {v}
              </span>
            ))}
            {extraVariantsCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-[#06070a] border border-white/10 text-[9px] font-mono-num text-[#7e8696]">
                +{extraVariantsCount}
              </span>
            )}
          </div>
        </div>

        {/* Price + Quick-Add */}
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/8">
          <div className="min-w-0 flex flex-wrap items-baseline gap-1.5">
            <span className="text-[13px] sm:text-sm font-mono-num font-bold text-white">
              {formatPrice(priceNum)}
            </span>
            {hasDiscount && (
              <span className="text-[10px] font-mono-num text-[#5b6475] line-through">
                {formatPrice(oldPriceNum)}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleQuickAdd}
            aria-label="Добавить в корзину"
            className={`w-8 h-8 rounded-lg shrink-0 flex items-center justify-center border transition-all cursor-pointer ${
              justAdded
                ? 'chrome-btn border-white'
                : 'bg-[#151923] border-white/15 text-white hover:border-white/45 hover:bg-[#1e2432]'
            }`}
          >
            {justAdded ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </article>
  );
}

export default memo(ProductCard);
