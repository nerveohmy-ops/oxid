import React, { useState, useRef, useEffect, memo } from 'react';
import { Heart, Check, ImageOff, Plus, Layers } from 'lucide-react';
import { haptic } from '../utils/telegram';
import { formatPrice } from '../utils/store';
import { computeProductEffectiveUnitPrice } from '../../lib/referrals';

function ProductCard({
  product,
  onSelectProduct,
  isFavorite,
  onToggleFavorite,
  onQuickAddToCart,
  confirmedLevel = 0
}) {
  const [justAdded, setJustAdded] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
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
  const unavailableSet = new Set(
    Array.isArray(product.unavailableVariants) ? product.unavailableVariants : []
  );
  const firstAvailableVariant = variants.find((v) => !unavailableSet.has(v)) || null;
  const allVariantsOut = variants.length > 0 && !firstAvailableVariant;

  const priceNum = Number(product.price) || 0;
  const oldPriceNum = Number(product.oldPrice) || 0;
  const { unitPrice: effPriceNum, isVipPrice } = computeProductEffectiveUnitPrice(
    product,
    confirmedLevel
  );
  const displayPrice = effPriceNum > 0 ? effPriceNum : priceNum;
  const strikePrice =
    displayPrice > 0 && displayPrice < priceNum
      ? priceNum
      : oldPriceNum > priceNum && priceNum > 0
        ? oldPriceNum
        : 0;
  const hasDiscount = strikePrice > displayPrice && displayPrice > 0;
  const discountPercent = hasDiscount
    ? Math.round(((strikePrice - displayPrice) / strikePrice) * 100)
    : 0;
  const badge = product.badge === 'hit' || product.badge === 'new' ? product.badge : '';

  const handleQuickAdd = (e) => {
    e.stopPropagation();
    if (allVariantsOut) {
      haptic.light();
      onSelectProduct(product);
      return;
    }
    haptic.medium();
    onQuickAddToCart(product, firstAvailableVariant || variants[0]);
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
      className="product-card-opt group flex flex-col rounded-2xl bg-[#0c0e14] border border-white/10 hover:border-white/25 overflow-hidden transition-[transform,border-color] duration-200 ease-out active:scale-[0.985] cursor-pointer shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
    >
      {/* Full-bleed Photo Stage */}
      <div className="relative aspect-[4/4.3] bg-[#12151e] overflow-hidden">
        {primaryImage && !imgError ? (
          <img
            src={primaryImage}
            alt={product.name}
            width={400}
            height={430}
            decoding="async"
            loading="lazy"
            onLoad={() => setImgLoaded(true)}
            onError={() => setImgError(true)}
            className={`w-full h-full object-cover transition-[transform,opacity] duration-300 ease-out group-hover:scale-[1.04] ${
              imgLoaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-[#3e4656] gap-1.5 p-3 text-center">
            <ImageOff className="w-6 h-6" />
            <span className="text-[10px] uppercase tracking-wider text-[#5b6475]">Нет фото</span>
          </div>
        )}

        {/* Subtle bottom fade into card body */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#0c0e14]/90 via-[#0c0e14]/25 to-transparent" />

        {/* Top-left Status, Badge & Discount */}
        <div className="absolute top-2.5 left-2.5 right-11 flex flex-wrap items-center gap-1">
          <span className="px-2 py-0.5 rounded-full bg-black/75 text-[10px] font-medium text-white inline-flex items-center gap-1.5">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                allVariantsOut
                  ? 'bg-red-400'
                  : isInStock
                  ? 'bg-emerald-400'
                  : 'bg-amber-300'
              }`}
            />
            <span>
              {allVariantsOut ? 'Нет вкусов' : isInStock ? 'В наличии' : 'Под заказ'}
            </span>
          </span>
          {badge === 'hit' && (
            <span className="px-2 py-0.5 rounded-full bg-white text-black text-[9px] font-extrabold uppercase tracking-wider">
              ХИТ
            </span>
          )}
          {badge === 'new' && (
            <span className="px-2 py-0.5 rounded-full bg-[#1e293b]/95 border border-white/25 text-white text-[9px] font-bold uppercase tracking-wider">
              NEW
            </span>
          )}
          {isVipPrice && (
            <span className="px-2 py-0.5 rounded-full bg-emerald-400 text-black text-[9px] font-extrabold uppercase tracking-wider">
              LVL 5
            </span>
          )}
          {hasDiscount && discountPercent >= 1 && (
            <span className="px-2 py-0.5 rounded-full bg-white text-black text-[10px] font-bold tabular-nums">
              -{discountPercent}%
            </span>
          )}
        </div>

        {/* Top-right Favorite Toggle */}
        <button
          type="button"
          onClick={handleFavoriteClick}
          aria-label="В избранное"
          className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/65 flex items-center justify-center text-white/85 hover:text-white hover:bg-black/85 transition-[background-color,transform] duration-150 active:scale-90 cursor-pointer"
        >
          <Heart
            className={`w-4 h-4 transition-colors ${
              isFavorite ? 'fill-white text-white' : ''
            }`}
          />
        </button>

        {/* Bottom-left Photo Count */}
        {images.length > 1 && (
          <span className="absolute bottom-2 left-2.5 px-2 py-0.5 rounded-full bg-black/70 text-[10px] font-medium text-white/90 inline-flex items-center gap-1">
            <Layers className="w-2.5 h-2.5" />
            <span>{images.length}</span>
          </span>
        )}
      </div>

      {/* Clean Airy Info Footer */}
      <div className="p-3 flex-1 flex flex-col justify-between gap-2.5">
        <div className="space-y-0.5">
          {product.brand && (
            <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#7c8596] truncate">
              {product.brand}
            </div>
          )}
          <h3 className="text-[13px] font-semibold text-[#f8fafc] leading-snug line-clamp-2">
            {product.name}
          </h3>
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="min-w-0 flex flex-wrap items-baseline gap-1.5">
            <span
              className={`tabular-nums leading-tight ${
                displayPrice > 0
                  ? 'text-[15px] font-bold tracking-tight text-white'
                  : 'text-xs font-semibold text-[#cbd5e1]'
              }`}
            >
              {formatPrice(displayPrice)}
            </span>
            {hasDiscount && (
              <span className="text-[11px] tabular-nums text-[#5b6475] line-through">
                {formatPrice(strikePrice)}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleQuickAdd}
            aria-label={allVariantsOut ? 'Открыть карточку' : 'Добавить в корзину'}
            className={`w-8 h-8 rounded-xl shrink-0 flex items-center justify-center transition-all cursor-pointer active:scale-95 ${
              allVariantsOut
                ? 'bg-[#151923] border border-white/15 text-[#7e8696]'
                : justAdded
                ? 'bg-emerald-400 text-black'
                : 'chrome-btn'
            }`}
          >
            {justAdded ? <Check className="w-4 h-4 stroke-[2.5]" /> : <Plus className="w-4 h-4 stroke-[2.5]" />}
          </button>
        </div>
      </div>
    </article>
  );
}

export default memo(ProductCard);
