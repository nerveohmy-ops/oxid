import React, { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { haptic } from '../utils/telegram';

export default function AgeGateModal({ onConfirm }) {
  const [denied, setDenied] = useState(false);

  return (
    <div className="fixed inset-0 z-[80] bg-[#06070a]/95 anim-backdrop-in flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl steel-panel p-6 text-center space-y-5 shadow-2xl anim-pop-in">
        <div className="w-12 h-12 mx-auto rounded-xl bg-[#06070a] border border-white/15 flex items-center justify-center">
          {denied ? (
            <ShieldAlert className="w-5 h-5 text-red-300" />
          ) : (
            <span className="text-sm font-black font-oxid chrome-text">18+</span>
          )}
        </div>

        <div className="space-y-2">
          <h2 className="text-base font-black font-oxid tracking-[0.2em] chrome-text uppercase">
            OXID
          </h2>
          {denied ? (
            <p className="text-xs text-[#94a3b8] leading-relaxed">
              Доступ к каталогу разрешён только лицам, достигшим 18 лет.
            </p>
          ) : (
            <p className="text-xs text-[#94a3b8] leading-relaxed">
              Каталог содержит информацию о никотиносодержащей продукции. Подтвердите, что вам уже исполнилось 18 лет.
            </p>
          )}
        </div>

        {denied ? (
          <button
            type="button"
            onClick={() => {
              haptic.light();
              setDenied(false);
            }}
            className="w-full py-3 rounded-xl border border-white/15 hover:border-white/35 text-xs text-white font-medium cursor-pointer"
          >
            Назад
          </button>
        ) : (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                haptic.success();
                onConfirm();
              }}
              className="w-full py-3.5 rounded-xl chrome-btn text-xs font-bold uppercase tracking-wider cursor-pointer"
            >
              Мне есть 18 лет
            </button>
            <button
              type="button"
              onClick={() => {
                haptic.light();
                setDenied(true);
              }}
              className="w-full py-2.5 rounded-xl border border-white/12 hover:border-white/30 text-xs text-[#7e8696] hover:text-white transition-colors cursor-pointer"
            >
              Мне нет 18
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
