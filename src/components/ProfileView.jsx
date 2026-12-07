import React, { useState } from 'react';
import {
  User,
  MessageCircle,
  ChevronDown,
  ChevronUp,
  Shield,
  Plus,
  ExternalLink,
  MapPin,
  Send,
  Award,
  Copy,
  Check,
  Share2,
  Users,
  ShoppingBag
} from 'lucide-react';
import { getTelegramUser, haptic, openManagerChat, openTelegramLink } from '../utils/telegram';
import { ROLES, getRoleLabel, isLocalDevEnvironment, canManageCatalog } from '../utils/roles';
import { REFERRAL_LEVELS, MIN_REFERRAL_ORDER_AMOUNT, getNextLevelConfig } from '../../lib/referrals';

export default function ProfileView({
  role,
  infoItems = [],
  settings = {},
  viewerProfile = null,
  devRoleOverride = null,
  onChangeDevRole,
  onOpenAdminPanel
}) {
  const tgUser = getTelegramUser(devRoleOverride);
  const [openInfoId, setOpenInfoId] = useState(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const isDevLocal = isLocalDevEnvironment();
  const isAdmin = canManageCatalog(role);
  const managerUsername =
    (settings?.managerUsername || 'shaamaannn').replace(/^@+/, '').trim() || 'shaamaannn';
  const meetupNote =
    settings?.meetupNote ||
    'Только личная встреча · оплата при получении или через менеджера @shaamaannn';
  const botUsername =
    (settings?.botUsername || 'oxidvape_bot').replace(/^@+/, '').trim() || 'oxidvape_bot';
  const myTgId = Number(viewerProfile?.tgId || tgUser?.id || 0);
  const referralLink = myTgId > 0 ? `https://t.me/${botUsername}?start=ref_${myTgId}` : '';

  const confirmedLevel = Math.max(
    0,
    Math.min(5, Math.round(Number(viewerProfile?.confirmedLevel) || 0))
  );
  const discountPercent = viewerProfile?.discountPercent ?? 0;
  const qualifiedOrders = Math.max(0, Math.round(Number(viewerProfile?.qualifiedOrders) || 0));
  const totalInvited = Math.max(0, Math.round(Number(viewerProfile?.totalInvited) || 0));
  const eligibleLevel = Math.max(
    0,
    Math.min(5, Math.round(Number(viewerProfile?.eligibleLevel) || 0))
  );
  const fallbackNextCfg = confirmedLevel < 5 ? getNextLevelConfig(confirmedLevel) : null;
  const nextMin =
    confirmedLevel >= 5
      ? null
      : (viewerProfile?.nextLevelMinOrders ?? fallbackNextCfg?.minOrders ?? null);
  const nextDiscountPercent =
    confirmedLevel >= 5
      ? 0
      : (viewerProfile?.nextLevelDiscountPercent ?? fallbackNextCfg?.discountPercent ?? 0);
  const progressPct =
    confirmedLevel >= 5
      ? 100
      : nextMin && nextMin > 0
        ? Math.min(100, Math.round((qualifiedOrders / nextMin) * 100))
        : 0;
  const myOrders = Array.isArray(viewerProfile?.myOrders) ? viewerProfile.myOrders : [];

  const handleCopyRefLink = async () => {
    if (!referralLink) return;
    haptic.light();
    try {
      await navigator.clipboard?.writeText(referralLink);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 1800);
    } catch {}
  };

  const handleShareRefLink = () => {
    if (!referralLink) return;
    haptic.medium();
    const shareText = encodeURIComponent('Залетай в OXID по моей ссылке — скидки и наличие 👇');
    openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(referralLink)}&text=${shareText}`);
  };

  return (
    <div className="max-w-3xl mx-auto px-3 sm:px-4 py-6 space-y-5">
      {/* User Identity Card */}
      <div className="p-5 steel-panel rounded-2xl flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-[#06070a] border border-white/15 flex items-center justify-center shrink-0">
            <User className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-white tracking-wide">
                {tgUser.first_name} {tgUser.last_name || ''}
              </h2>
              <span className="px-2.5 py-0.5 rounded-md bg-[#151923] border border-white/15 text-[10px] font-medium text-[#cbd5e1]">
                {getRoleLabel(role)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#7e8696] mt-0.5">
              <span>{tgUser.username ? `@${tgUser.username}` : 'Гость магазина'}</span>
              {Number(tgUser?.id) > 0 && (
                <span className="text-[11px] font-mono-num text-[#64748b]">
                  · ID {tgUser.id}
                </span>
              )}
            </div>
          </div>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => {
              haptic.light();
              onOpenAdminPanel?.();
            }}
            className="px-4 py-2 rounded-xl chrome-btn text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Админ-панель</span>
          </button>
        )}
      </div>

      {/* Meetup & Payment Rule Card */}
      <div className="p-4 steel-panel rounded-2xl flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-[#06070a] border border-white/12 flex items-center justify-center shrink-0">
          <MapPin className="w-4 h-4 text-white" />
        </div>
        <div className="space-y-1 text-xs">
          <p className="font-semibold text-white">Условия получения и оплаты (18+)</p>
          <p className="text-[#8f98a8] leading-relaxed">{meetupNote}</p>
        </div>
      </div>

      {/* Referral Program & Levels */}
      <section className="p-4 sm:p-5 steel-panel rounded-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#06070a] border border-white/15 flex items-center justify-center shrink-0">
              <Award className="w-4 h-4 text-white" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                Уровень и рефералка
              </h3>
              <p className="text-[11px] text-[#8f98a8]">
                Приглашено: <strong className="text-white">{totalInvited}</strong> · Зачтено заказов:{' '}
                <strong className="text-white">{qualifiedOrders}</strong>
              </p>
            </div>
          </div>

          <div className="px-3 py-1 rounded-xl chrome-btn text-xs font-bold">
            LVL {confirmedLevel} {discountPercent > 0 ? `· -${discountPercent}%` : '· Базовый'}
          </div>
        </div>

        {/* Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[#94a3b8]">
            <span>
              {confirmedLevel >= 5 || !nextMin
                ? 'Максимальный уровень LVL 5 достигнут'
                : `До LVL ${confirmedLevel + 1} (${nextDiscountPercent}%): ${qualifiedOrders} / ${nextMin} заказов`}
            </span>
            <span className="font-mono-num text-white">{progressPct}%</span>
          </div>
          <div className="h-2 rounded-full bg-[#06070a] border border-white/10 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#cbd5e1] to-white transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          {eligibleLevel > confirmedLevel && (
            <p className="text-[11px] text-emerald-300">
              Вы выполнили условия LVL {eligibleLevel} — уровень активируется после подтверждения администратором.
            </p>
          )}
          <p className="text-[10px] text-[#7e8696]">
            Учитываются подтверждённые заказы приглашённых друзей от {MIN_REFERRAL_ORDER_AMOUNT} ₽.
            {confirmedLevel >= 5
              ? ' Вам также доступны закрытые спеццены LVL 5 в каталоге.'
              : ' На LVL 5 открываются бонусные спеццены.'}
          </p>
        </div>

        {/* Level Roadmap Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {REFERRAL_LEVELS.filter((l) => l.level > 0).map((l) => {
            const unlocked = confirmedLevel >= l.level;
            return (
              <div
                key={l.level}
                className={`px-2.5 py-1.5 rounded-xl border text-[10px] shrink-0 ${
                  unlocked
                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200 font-semibold'
                    : 'bg-[#06070a] border-white/10 text-[#7e8696]'
                }`}
              >
                LVL {l.level} ({l.minOrders} зак.) → -{l.discountPercent}%
                {l.level === 5 ? ' + VIP' : ''}
              </div>
            );
          })}
        </div>

        {/* Shareable Referral Link */}
        {referralLink ? (
          <div className="space-y-2 pt-1 border-t border-white/10">
            <div className="px-3 py-2 rounded-xl bg-[#06070a] border border-white/12 text-[11px] font-mono-num text-[#cbd5e1] truncate">
              {referralLink}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleCopyRefLink}
                className="py-2.5 px-3 rounded-xl bg-[#06070a] border border-white/15 hover:border-white/35 text-xs text-white font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedRef ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Скопировано</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Копировать</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleShareRefLink}
                className="py-2.5 px-3 rounded-xl chrome-btn text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Поделиться</span>
              </button>
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-[#7e8696] flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" />
            <span>Откройте мини-апп в Telegram, чтобы получить вашу реферальную ссылку.</span>
          </p>
        )}
      </section>

      {/* Buyer's Recent Orders */}
      {myOrders.length > 0 && (
        <section className="space-y-2.5">
          <h3 className="text-xs font-medium text-[#7e8696] uppercase tracking-wider flex items-center gap-1.5">
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>Мои заказы ({myOrders.length})</span>
          </h3>
          <div className="space-y-2">
            {myOrders.slice(0, 8).map((ord) => (
              <div key={ord.id} className="p-3.5 steel-panel rounded-2xl space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-num font-bold text-white">#{ord.id}</span>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                      ord.status === 'completed'
                        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                        : ord.status === 'cancelled'
                          ? 'bg-red-500/15 border-red-400/35 text-red-300'
                          : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                    }`}
                  >
                    {ord.status === 'completed'
                      ? 'Выдан'
                      : ord.status === 'cancelled'
                        ? 'Отменён'
                        : 'Ожидает'}
                  </span>
                </div>
                <div className="text-[11px] text-[#94a3b8]">
                  {(ord.items || [])
                    .map((i) => `${i.name} (${i.variant}) × ${i.quantity}`)
                    .join(', ')}
                </div>
                <div className="text-[11px] font-mono-num font-semibold text-white">
                  {ord.totalAmount > 0 ? `${ord.totalAmount.toLocaleString('ru-RU')} ₽` : 'По запросу'}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Direct Manager & Channel Links */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => {
            haptic.medium();
            openManagerChat(managerUsername);
          }}
          className="w-full p-4 steel-panel hover:border-white/35 rounded-2xl flex items-center justify-between text-xs text-[#94a3b8] hover:text-white transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3 text-left min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#06070a] border border-white/12 flex items-center justify-center shrink-0">
              <MessageCircle className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-white truncate">Написать менеджеру</p>
              <p className="text-[11px] text-[#7e8696] mt-0.5 truncate">
                Заказы и наличие · @{managerUsername}
              </p>
            </div>
          </div>
          <ExternalLink className="w-4 h-4 text-[#7e8696] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => {
            haptic.medium();
            openTelegramLink('https://t.me/oxidvapeshop');
          }}
          className="w-full p-4 steel-panel hover:border-white/35 rounded-2xl flex items-center justify-between text-xs text-[#94a3b8] hover:text-white transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3 text-left min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#06070a] border border-white/12 flex items-center justify-center shrink-0">
              <Send className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-white truncate">Наш Telegram-канал</p>
              <p className="text-[11px] text-[#7e8696] mt-0.5 truncate">
                Новинки и поступления · @oxidvapeshop
              </p>
            </div>
          </div>
          <ExternalLink className="w-4 h-4 text-[#7e8696] shrink-0" />
        </button>
      </div>

      {/* Dynamic Info Blocks */}
      {(infoItems.length > 0 || isAdmin) && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-medium text-[#7e8696] uppercase tracking-wider">
              Информация OXID
            </h3>
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  haptic.light();
                  onOpenAdminPanel?.();
                }}
                className="px-3 py-1 rounded-xl border border-white/12 hover:border-white/35 text-[11px] text-[#94a3b8] hover:text-white flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Редактировать</span>
              </button>
            )}
          </div>

          {infoItems.length === 0 ? (
            <div className="p-5 steel-panel rounded-2xl text-xs text-[#7e8696] text-center space-y-2.5">
              <p>Информационные разделы пока не добавлены.</p>
              <button
                type="button"
                onClick={() => {
                  haptic.light();
                  onOpenAdminPanel?.();
                }}
                className="px-4 py-2 rounded-xl chrome-btn text-xs font-bold cursor-pointer"
              >
                Добавить в админ-панели
              </button>
            </div>
          ) : (
            <div className="steel-panel rounded-2xl overflow-hidden divide-y divide-white/10">
              {infoItems.map((item) => {
                const isOpen = openInfoId === item.id;
                return (
                  <div key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        haptic.light();
                        setOpenInfoId(isOpen ? null : item.id);
                      }}
                      className="w-full px-4 py-3.5 flex items-center justify-between text-left text-xs font-medium text-white cursor-pointer"
                    >
                      <span>{item.title}</span>
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-[#7e8696] shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-[#7e8696] shrink-0" />
                      )}
                    </button>
                    {isOpen && (
                      <div className="px-4 pb-4 text-xs text-[#94a3b8] leading-relaxed whitespace-pre-line">
                        {item.content}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Localhost-only Role Preview Switcher */}
      {isDevLocal && typeof onChangeDevRole === 'function' && (
        <section className="p-4 bg-[#080a0f] border border-dashed border-white/15 rounded-2xl space-y-2.5">
          <div className="text-[11px] text-[#7e8696]">
            Локальный предпросмотр ролей (виден только на localhost)
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              { id: null, label: 'Клиент' },
              { id: ROLES.ADMIN, label: 'Администратор' }
            ].map((opt) => {
              const active = devRoleOverride === opt.id;
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    haptic.select();
                    onChangeDevRole(opt.id);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs border transition-colors cursor-pointer ${
                    active
                      ? 'chrome-btn border-white font-semibold'
                      : 'bg-[#06070a] text-[#8f98a8] border-white/12 hover:border-white/35'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
