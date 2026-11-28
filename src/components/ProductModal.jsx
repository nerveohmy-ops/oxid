import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  Heart,
  Plus,
  Minus,
  Check,
  ImageOff,
  ShoppingBag,
  MessageCircle,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  MapPin
} from 'lucide-react';
import { haptic, openManagerChat, registerBackHandler } from '../utils/telegram';
import { formatPrice } from '../utils/store';
import { getCategoryName } from '../data/products';

export default function ProductModal({
  product,
  onClose,
  onAddToCart,
  isFavorite,
  onToggleFavorite,
  managerUsername = 'shaamaannn'
}) {
  const variantsList =
    product?.variants && product.variants.length > 0 ? product.variants : ['Стандарт'];
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [selectedVariant, setSelectedVariant] = useState(variantsList[0]);
  const [quantity, setQuantity] = useState(1);
  const [addedAnimation, setAddedAnimation] = useState(false);
  const [brokenImages, setBrokenImages] = useState({});
  const [zoomOpen, setZoomOpen] = useState(false);
  const addTimerRef = useRef(null);
  const touchStartXRef = useRef(null);

  const images = product?.images || [];
  const imageCount = images.length;

  const stepImage = useCallback(
    (delta) => {
      if (imageCount <= 1) return;
      haptic.select();
      setActiveImageIndex((prev) => (prev + delta + imageCount) % imageCount);
    },
    [imageCount]
  );

  useEffect(() => {
    if (!product) return;
    const nextVariants =
      product.variants && product.variants.length > 0 ? product.variants : ['Стандарт'];
    setActiveImageIndex(0);
    setSelectedVariant(nextVariants[0]);
    setQuantity(1);
    setAddedAnimation(false);
    setBrokenImages({});
    setZoomOpen(false);
  }, [product?.id]);

  useEffect(() => {
    if (!product || zoomOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [product, zoomOpen, onClose]);

  useEffect(() => {
    if (!zoomOpen) return;
    const unregisterBack = registerBackHandler(() => setZoomOpen(false));
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setZoomOpen(false);
      if (e.key === 'ArrowLeft') stepImage(-1);
      if (e.key === 'ArrowRight') stepImage(1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unregisterBack();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [zoomOpen, stepImage]);

  useEffect(() => {
    return () => {
      if (addTimerRef.current) clearTimeout(addTimerRef.current);
    };
  }, []);

  if (!product) return null;

  const currentImg = images[activeImageIndex];
  const isInStock = product.availability === 'in_stock';
  const categoryName = getCategoryName(product.category);
  const cleanManager = (managerUsername || 'shaamaannn').replace(/^@+/, '').trim() || 'shaamaannn';

  const priceNum = Number(product.price) || 0;
  const oldPriceNum = Number(product.oldPrice) || 0;
  const hasDiscount = oldPriceNum > priceNum && priceNum > 0;
  const discountPercent = hasDiscount
    ? Math.round(((oldPriceNum - priceNum) / oldPriceNum) * 100)
    : 0;

  const handleTouchStart = (e) => {
    touchStartXRef.current = e.touches?.[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e) => {
    if (touchStartXRef.current === null || images.length <= 1) return;
    const endX = e.changedTouches?.[0]?.clientX;
    if (typeof endX !== 'number') return;
    const dx = endX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(dx) >= 40) {
      stepImage(dx < 0 ? 1 : -1);
    }
  };

  const handleAddToCart = () => {
    haptic.medium();
    onAddToCart(product, selectedVariant, quantity);
    setAddedAnimation(true);
    if (addTimerRef.current) clearTimeout(addTimerRef.current);
    addTimerRef.current = setTimeout(() => {
      setAddedAnimation(false);
      onClose();
    }, 450);
  };

  const handleDirectBuy = () => {
    haptic.medium();
    const priceLabel = priceNum > 0 ? formatPrice(priceNum * quantity) : 'уточнить стоимость';
    const msg = [
      'Привет! Хочу забрать позицию в OXID (личная встреча):',
      '',
      `• ${product.name} (${selectedVariant}) × ${quantity} — ${priceLabel}`
    ].join('\n');
    openManagerChat(cleanManager, msg);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-sm overflow-y-auto">
      <div className="fixed inset-0" onClick={onClose} />

      <div className="relative w-full max-w-xl bg-[#090b10] border border-white/15 rounded-t-2xl sm:rounded-2xl z-10 max-h-[92vh] sm:max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Top Bar */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-white/10 bg-[#06070a]">
          <span className="text-[11px] tracking-[0.14em] uppercase text-[#8f98a8] truncate">
            {categoryName}
            {product.brand ? ` · ${product.brand}` : ''}
          </span>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                haptic.light();
                onToggleFavorite(product.id);
              }}
              aria-label="В избранное"
              className="w-8 h-8 rounded-xl bg-[#0c0e14] border border-white/12 flex items-center justify-center text-[#8f98a8] hover:text-white hover:border-white/35 transition-colors cursor-pointer"
            >
              <Heart className={`w-3.5 h-3.5 ${isFavorite ? 'fill-white text-white' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => {
                haptic.light();
                onClose();
              }}
              aria-label="Закрыть"
              className="w-8 h-8 rounded-xl bg-[#0c0e14] border border-white/12 flex items-center justify-center text-[#8f98a8] hover:text-white hover:border-white/35 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 p-4 sm:p-6 space-y-5">
          {/* Gallery */}
          <div className="space-y-2">
            <div
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
              className="relative aspect-square max-h-[320px] w-full mx-auto bg-gradient-to-b from-[#131722] to-[#0a0c11] border border-white/10 rounded-xl overflow-hidden flex items-center justify-center"
            >
              {currentImg && !brokenImages[activeImageIndex] ? (
                <>
                  <img
                    src={currentImg}
                    alt={`${product.name} — фото ${activeImageIndex + 1}`}
                    onClick={() => {
                      haptic.light();
                      setZoomOpen(true);
                    }}
                    onError={() =>
                      setBrokenImages((prev) => ({ ...prev, [activeImageIndex]: true }))
                    }
                    className="w-full h-full object-cover cursor-zoom-in select-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      haptic.light();
                      setZoomOpen(true);
                    }}
                    aria-label="Увеличить фото"
                    className="absolute bottom-3 right-3 w-8 h-8 rounded-lg bg-[#06070a]/80 border border-white/15 flex items-center justify-center text-[#cbd5e1] hover:text-white cursor-pointer"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                </>
              ) : (
                <div className="flex flex-col items-center justify-center text-[#4b5563] gap-2">
                  <ImageOff className="w-8 h-8" />
                  <span className="text-xs">Нет изображения</span>
                </div>
              )}

              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      stepImage(-1);
                    }}
                    aria-label="Предыдущее фото"
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg bg-[#06070a]/80 border border-white/15 flex items-center justify-center text-white hover:bg-black cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      stepImage(1);
                    }}
                    aria-label="Следующее фото"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg bg-[#06070a]/80 border border-white/15 flex items-center justify-center text-white hover:bg-black cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>

            {images.length > 1 && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
                {images.map((img, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      haptic.select();
                      setActiveImageIndex(idx);
                    }}
                    className={`w-14 h-14 rounded-lg overflow-hidden border shrink-0 bg-[#11141c] cursor-pointer transition-colors ${
                      activeImageIndex === idx
                        ? 'border-white'
                        : 'border-white/10 opacity-60 hover:opacity-100'
                    }`}
                  >
                    <img src={img} alt="" className="w-full h-full object-contain p-1" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Title, Price, Status */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-1 rounded-md bg-[#06070a] border border-white/15 text-[11px] font-medium text-[#e2e8f0] inline-flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    isInStock ? 'bg-emerald-400' : 'bg-amber-300'
                  }`}
                />
                <span>{isInStock ? 'В наличии' : 'Под заказ'}</span>
              </span>

              {hasDiscount && discountPercent >= 1 && (
                <span className="px-2.5 py-1 rounded-md bg-white text-[#06070a] text-[11px] font-mono-num font-bold">
                  -{discountPercent}%
                </span>
              )}
            </div>

            <h2 className="text-lg sm:text-xl font-bold text-white leading-snug">
              {product.name}
            </h2>

            <div className="flex items-baseline gap-2.5">
              <span className="text-xl sm:text-2xl font-bold tabular-nums tracking-tight text-white">
                {formatPrice(priceNum)}
              </span>
              {hasDiscount && (
                <span className="text-sm tabular-nums text-[#64748b] line-through">
                  {formatPrice(oldPriceNum)}
                </span>
              )}
            </div>
          </div>

          {/* Variants & Quantity */}
          <div className="space-y-3 pt-1">
            <div className="space-y-2">
              <span className="text-[11px] uppercase tracking-wider text-[#7e8696] block">
                Вариант / Крепость / Вкус
              </span>
              <div className="flex flex-wrap gap-2">
                {variantsList.map((variant) => {
                  const isActive = selectedVariant === variant;
                  return (
                    <button
                      key={variant}
                      type="button"
                      onClick={() => {
                        haptic.select();
                        setSelectedVariant(variant);
                      }}
                      className={`px-3.5 py-2 rounded-xl text-xs border transition-all cursor-pointer ${
                        isActive
                          ? 'chrome-btn font-semibold border-white'
                          : 'bg-[#06070a] text-[#cbd5e1] border-white/12 hover:border-white/35'
                      }`}
                    >
                      {variant}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11px] uppercase tracking-wider text-[#7e8696]">
                Количество
              </span>
              <div className="flex items-center border border-white/15 rounded-xl bg-[#06070a]">
                <button
                  type="button"
                  onClick={() => {
                    haptic.light();
                    setQuantity((q) => Math.max(1, q - 1));
                  }}
                  aria-label="Уменьшить"
                  className="w-9 h-9 flex items-center justify-center text-[#8f98a8] hover:text-white cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-8 text-center text-xs font-mono-num font-bold text-white">
                  {quantity}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    haptic.light();
                    setQuantity((q) => Math.min(99, q + 1));
                  }}
                  aria-label="Увеличить"
                  className="w-9 h-9 flex items-center justify-center text-[#8f98a8] hover:text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {product.description && (
            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <h3 className="text-[11px] uppercase tracking-wider text-[#7e8696]">Описание</h3>
              <p className="text-xs text-[#cbd5e1] leading-relaxed whitespace-pre-line">
                {product.description}
              </p>
            </div>
          )}

          {Array.isArray(product.details) && product.details.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-white/10">
              <h3 className="text-[11px] uppercase tracking-wider text-[#7e8696]">
                Характеристики
              </h3>
              <ul className="space-y-1.5">
                {product.details.map((detail, idx) => (
                  <li key={idx} className="text-xs text-[#cbd5e1] flex items-start gap-2">
                    <span className="w-1.5 h-1.5 rounded-sm bg-[#94a3b8] mt-1.5 shrink-0" />
                    <span>{detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-[#06070a] border border-white/10 flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-[#11141c] border border-white/12 flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4 text-white" />
            </div>
            <div className="text-xs space-y-0.5">
              <p className="font-semibold text-white">Только личная встреча</p>
              <p className="text-[11px] text-[#8f98a8] leading-relaxed">
                Оплата при получении или по договорённости в чате с менеджером @{cleanManager}.
              </p>
            </div>
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="p-4 border-t border-white/10 bg-[#06070a] safe-pb flex flex-col sm:flex-row gap-2.5">
          <button
            type="button"
            onClick={handleDirectBuy}
            className="flex-1 py-3 px-4 rounded-xl bg-[#0d1016] border border-white/18 hover:border-white/45 text-white text-xs font-semibold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <MessageCircle className="w-4 h-4" />
            <span>Написать @{cleanManager}</span>
          </button>

          <button
            type="button"
            onClick={handleAddToCart}
            className="flex-1 py-3 px-4 rounded-xl chrome-btn text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            {addedAnimation ? (
              <>
                <Check className="w-4 h-4" />
                <span>Добавлено</span>
              </>
            ) : (
              <>
                <ShoppingBag className="w-4 h-4" />
                <span>
                  {priceNum > 0
                    ? `В корзину · ${formatPrice(priceNum * quantity)}`
                    : 'В корзину · По запросу'}
                </span>
              </>
            )}
          </button>
        </div>
      </div>

      {zoomOpen && currentImg && (
        <div
          className="fixed inset-0 z-[60] bg-black/95 flex items-center justify-center p-4"
          onClick={() => setZoomOpen(false)}
        >
          <button
            type="button"
            onClick={() => setZoomOpen(false)}
            aria-label="Закрыть просмотр"
            className="absolute top-4 right-4 w-10 h-10 rounded-xl bg-[#11141c] border border-white/20 flex items-center justify-center text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={currentImg}
            alt={product.name}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85vh] object-contain select-none"
          />
        </div>
      )}
    </div>
  );
}
