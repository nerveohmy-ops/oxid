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
  Send
} from 'lucide-react';
import { getTelegramUser, haptic, openManagerChat, openTelegramLink } from '../utils/telegram';
import { ROLES, getRoleLabel, isLocalDevEnvironment, canManageCatalog } from '../utils/roles';

export default function ProfileView({
  role,
  infoItems = [],
  settings = {},
  devRoleOverride = null,
  onChangeDevRole,
  onOpenAdminPanel
}) {
  const tgUser = getTelegramUser(devRoleOverride);
  const [openInfoId, setOpenInfoId] = useState(null);
  const isDevLocal = isLocalDevEnvironment();
  const isAdmin = canManageCatalog(role);
  const managerUsername =
    (settings?.managerUsername || 'shaamaannn').replace(/^@+/, '').trim() || 'shaamaannn';
  const meetupNote =
    settings?.meetupNote ||
    'Только личная встреча · оплата при получении или через менеджера @shaamaannn';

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
