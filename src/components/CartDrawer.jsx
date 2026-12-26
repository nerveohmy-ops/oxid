import React, { useState, useEffect } from 'react';
import {
  X,
  Trash2,
  Plus,
  Minus,
  ShoppingBag,
  ImageOff,
  AlertCircle,
  MessageCircle,
  MapPin,
  Copy,
  Check
} from 'lucide-react';
import { haptic, openManagerChat } from '../utils/telegram';
import { formatPrice } from '../utils/store';
import { computeProductEffectiveUnitPrice, getLevelConfig } from '../../lib/referrals';

export default function CartDrawer({
  isOpen,
  onClose,
  items,
  cartNotice = '',
  onDismissCartNotice,
  settings = {},
  confirmedLevel = 0,
  onCreateOrder,
  onRefresh,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart
}) {
  const [comment, setComment] = useState('');
  const [copied, setCopied] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const managerUsername =
    (settings?.managerUsername || 'shaamaannn').replace(/^@+/, '').trim() || 'shaamaannn';
  const meetupNote =
    settings?.meetupNote ||
    'Только личная встреча · оплата при получении или через менеджера @shaamaannn';

  const levelCfg = getLevelConfig(confirmedLevel);
  const rawSubtotal = items.reduce((sum, item) => sum + Number(item.product.price || 0) * item.quantity, 0);
  const subtotal = items.reduce((sum, item) => {
    const { unitPrice } = computeProductEffectiveUnitPrice(item.product, confirmedLevel);
    return sum + unitPrice * item.quantity;
  }, 0);
  const levelDiscountTotal = Math.max(0, rawSubtotal - subtotal);
  const totalCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const hasPricedItems = items.some((item) => Number(item.product.price || 0) > 0);
  const hasUnpricedItems = items.some((item) => Number(item.product.price || 0) <= 0);
  const totalLabel = !hasPricedItems
    ? 'По запросу'
    : hasUnpricedItems
    ? `${formatPrice(subtotal)} + по запросу`
    : formatPrice(subtotal);

  const buildOrderMessage = (orderId = '') => {
    const header = orderId
      ? `Привет! Заказ #${orderId} в OXID (личная встреча):`
      : 'Привет! Хочу оформить заказ в OXID (только личная встреча):';
    const lines = [header, ''];
    items.forEach((item, index) => {
      const { unitPrice } = computeProductEffectiveUnitPrice(item.product, confirmedLevel);
      const linePriceLabel = unitPrice > 0 ? formatPrice(unitPrice * item.quantity) : 'по запросу';
      lines.push(
        `${index + 1}. ${item.product.name} (${item.variant}) × ${item.quantity} — ${linePriceLabel}`
      );
    });
    if (levelDiscountTotal > 0) {
      lines.push('', `Скидка ${levelCfg.title}: -${formatPrice(levelDiscountTotal)}`);
    }
    lines.push('', `Итого: ${totalLabel}`);
    if (comment.trim()) {
      lines.push(`Комментарий: ${comment.trim()}`);
    }
    return lines.join('\n');
  };

  const handleCopyOrder = async () => {
    haptic.light();
    const text = buildOrderMessage();
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handleGoToManager = async () => {
    if (isSubmitting) return;
    haptic.medium();
    setSubmitError('');

    let createdOrderId = '';
    if (typeof onCreateOrder === 'function') {
      setIsSubmitting(true);
      try {
        const res = await onCreateOrder(items, comment.trim());
        if (res?.order?.id) {
          createdOrderId = res.order.id;
          onClearCart?.();
        } else {
          throw new Error(res?.error || 'Не удалось сохранить заказ');
        }
      } catch (err) {
        setSubmitError(err?.message || 'Не удалось сохранить заказ');
        onRefresh?.();
        return;
      } finally {
        setIsSubmitting(false);
      }
    }

    const text = buildOrderMessage(createdOrderId);
    try {
      navigator.clipboard?.writeText(text)?.catch?.(() => {});
    } catch {}
    openManagerChat(managerUsername, text);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/80 anim-backdrop-in">
      <div className="fixed inset-0" onClick={onClose} />

      <div className="relative w-full max-w-md bg-[#07090d] border-l border-white/12 h-full flex flex-col z-10 shadow-2xl anim-drawer-in">
        {/* Header */}
        <div className="p-4 border-b border-white/10 bg-[#06070a] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-white" />
            <span className="text-xs font-semibold tracking-wider text-white uppercase">
              Корзина ({totalCount})
            </span>
          </div>
          <div className="flex items-center gap-2">
            {items.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  haptic.light();
                  onClearCart?.();
                }}
                className="text-[11px] text-[#7e8696] hover:text-white transition-colors cursor-pointer px-2 py-1"
              >
                Очистить
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                haptic.light();
                onClose();
              }}
              aria-label="Закрыть корзину"
              className="w-8 h-8 rounded-xl bg-[#0c0e14] border border-white/12 flex items-center justify-center text-[#8f98a8] hover:text-white hover:border-white/35 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Cart Notice */}
        {cartNotice && (
          <div className="mx-4 mt-3 p-3 rounded-xl bg-[#0e1118] border border-white/15 text-xs text-[#e2e8f0] flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-white shrink-0 mt-0.5" />
              <span>{cartNotice}</span>
            </div>
            <button
              type="button"
              onClick={onDismissCartNotice}
              className="text-[#7e8696] hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Items */}
        <div className="flex-1 overflow-y-auto scroll-touch p-4 space-y-3">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center space-y-3 py-16">
              <div className="w-12 h-12 rounded-xl bg-[#0c0e14] border border-white/12 flex items-center justify-center">
                <ShoppingBag className="w-5 h-5 text-[#64748b]" />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-white">
                  Корзина пуста
                </p>
                <p className="text-xs text-[#7e8696] max-w-[230px]">
                  Выберите позиции из каталога и отправьте список менеджеру для личной встречи.
                </p>
              </div>
            </div>
          ) : (
            items.map((item) => {
              const img = item.product?.images?.[0];
              return (
                <div
                  key={`${item.product.id}::${item.variant}`}
                  className="p-3 rounded-xl steel-panel flex gap-3"
                >
                  <div className="w-16 h-16 rounded-lg bg-[#121620] border border-white/10 overflow-hidden flex items-center justify-center shrink-0">
                    {img ? (
                      <img src={img} alt={item.product.name} className="w-full h-full object-contain p-1.5" />
                    ) : (
                      <ImageOff className="w-4 h-4 text-[#4b5563]" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h4 className="text-xs font-medium text-white truncate">
                          {item.product.name}
                        </h4>
                        <span className="text-[11px] text-[#7e8696] block mt-0.5">
                          {item.variant}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          haptic.light();
                          onRemoveItem(item.product.id, item.variant);
                        }}
                        aria-label="Удалить позицию"
                        className="text-[#64748b] hover:text-white cursor-pointer p-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <div className="flex items-center border border-white/12 rounded-lg bg-[#06070a]">
                        <button
                          type="button"
                          onClick={() => {
                            haptic.light();
                            onUpdateQuantity(item.product.id, item.variant, item.quantity - 1);
                          }}
                          className="w-7 h-7 flex items-center justify-center text-[#8f98a8] hover:text-white cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-7 text-center text-xs font-mono-num font-semibold text-white">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            haptic.light();
                            onUpdateQuantity(item.product.id, item.variant, item.quantity + 1);
                          }}
                          className="w-7 h-7 flex items-center justify-center text-[#8f98a8] hover:text-white cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <span className="text-xs tabular-nums font-bold text-white">
                        {formatPrice(
                          computeProductEffectiveUnitPrice(item.product, confirmedLevel).unitPrice *
                            item.quantity
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        {items.length > 0 && (
          <div className="p-4 border-t border-white/10 bg-[#06070a] safe-pb space-y-3">
            <div className="p-3 rounded-xl bg-[#0b0d13] border border-white/10 flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-white shrink-0 mt-0.5" />
              <div className="text-[11px] text-[#94a3b8] leading-relaxed">
                <span className="text-white font-semibold block">Личная встреча · @{managerUsername}</span>
                {meetupNote}
              </div>
            </div>

            <input
              type="text"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              maxLength={250}
              placeholder="Комментарий (удобное время / место встречи)..."
              className="w-full bg-[#0b0d13] border border-white/12 focus:border-white/45 text-white text-xs px-3.5 py-2.5 rounded-xl outline-none placeholder-[#5b6475] transition-colors"
            />

            <div className="space-y-1 pt-1">
              {levelDiscountTotal > 0 && (
                <div className="flex items-center justify-between text-xs text-emerald-300">
                  <span>Скидка {levelCfg.title}</span>
                  <span className="font-mono-num font-semibold">-{formatPrice(levelDiscountTotal)}</span>
                </div>
              )}
              <div className="flex items-center justify-between text-sm">
                <span className="text-[#7e8696] text-xs uppercase tracking-wider">Итого</span>
                <span className="tabular-nums font-bold text-white text-base">{totalLabel}</span>
              </div>
            </div>

            {submitError && <p className="text-xs text-red-400">{submitError}</p>}

            <div className="space-y-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleGoToManager}
                className="w-full py-3.5 px-5 rounded-xl chrome-btn text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
              >
                <MessageCircle className="w-4 h-4" />
                <span>
                  {isSubmitting
                    ? 'Оформляем заказ...'
                    : `Оформить и написать @${managerUsername}`}
                </span>
              </button>

              <button
                type="button"
                onClick={handleCopyOrder}
                className="w-full py-2.5 px-4 rounded-xl border border-white/12 hover:border-white/35 text-[#cbd5e1] hover:text-white text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-white" />
                    <span>Текст заказа скопирован</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Скопировать список заказа</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
