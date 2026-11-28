// Telegram WebApp SDK Helper for OXID
import { DEFAULT_MANAGER_USERNAME, isLocalDevEnvironment, ROLES } from './roles';

export const getTg = () => (typeof window !== 'undefined' ? window.Telegram?.WebApp || null : null);
export const tg = getTg();

export const initTelegramApp = () => {
  const webApp = getTg();
  if (!webApp) return;

  try {
    webApp.ready();
    webApp.expand();
    webApp.disableVerticalSwipes?.();

    webApp.setHeaderColor?.('#06070a');
    webApp.setBackgroundColor?.('#06070a');
    webApp.setBottomBarColor?.('#06070a');
  } catch (err) {
    console.warn('Telegram WebApp init warning:', err);
  }
};

export const setClosingConfirmation = (enabled) => {
  const webApp = getTg();
  if (!webApp) return;
  try {
    if (enabled && webApp.enableClosingConfirmation) {
      webApp.enableClosingConfirmation();
    } else if (!enabled && webApp.disableClosingConfirmation) {
      webApp.disableClosingConfirmation();
    }
  } catch {}
};

const backHandlerStack = [];
let backListenerAttached = false;

const dispatchBackClick = () => {
  const top = backHandlerStack[backHandlerStack.length - 1];
  if (typeof top === 'function') {
    top();
  }
};

function syncNativeBackButton() {
  const webApp = getTg();
  const btn = webApp?.BackButton;
  if (!btn) return;
  try {
    if (backHandlerStack.length > 0) {
      if (!backListenerAttached) {
        btn.onClick(dispatchBackClick);
        backListenerAttached = true;
      }
      btn.show();
    } else {
      if (backListenerAttached) {
        btn.offClick(dispatchBackClick);
        backListenerAttached = false;
      }
      btn.hide();
    }
  } catch {}
}

export const registerBackHandler = (handler) => {
  if (typeof handler !== 'function') return () => {};
  backHandlerStack.push(handler);
  syncNativeBackButton();
  return () => {
    const idx = backHandlerStack.lastIndexOf(handler);
    if (idx !== -1) backHandlerStack.splice(idx, 1);
    syncNativeBackButton();
  };
};

export const setBackButton = (visible, onClick) => {
  const idx = backHandlerStack.lastIndexOf(onClick);
  if (idx !== -1) backHandlerStack.splice(idx, 1);
  if (visible && typeof onClick === 'function') {
    backHandlerStack.push(onClick);
  }
  syncNativeBackButton();
};

export const haptic = {
  light: () => {
    try {
      tg?.HapticFeedback?.impactOccurred('light');
    } catch {}
  },
  medium: () => {
    try {
      tg?.HapticFeedback?.impactOccurred('medium');
    } catch {}
  },
  heavy: () => {
    try {
      tg?.HapticFeedback?.impactOccurred('heavy');
    } catch {}
  },
  success: () => {
    try {
      tg?.HapticFeedback?.notificationOccurred('success');
    } catch {}
  },
  error: () => {
    try {
      tg?.HapticFeedback?.notificationOccurred('error');
    } catch {}
  },
  select: () => {
    try {
      tg?.HapticFeedback?.selectionChanged();
    } catch {}
  }
};

export const getTelegramUser = (devRoleOverride = null) => {
  if (tg?.initDataUnsafe?.user) {
    return tg.initDataUnsafe.user;
  }

  if (isLocalDevEnvironment() && devRoleOverride === ROLES.ADMIN) {
    return {
      id: 100001,
      first_name: 'Админ',
      last_name: '',
      username: 'admin',
      language_code: 'ru'
    };
  }

  return {
    id: 0,
    first_name: 'Гость',
    last_name: '',
    username: '',
    language_code: 'ru'
  };
};

export const openTelegramLink = (url) => {
  try {
    if (tg?.openTelegramLink && url.startsWith('https://t.me/')) {
      tg.openTelegramLink(url);
      return;
    }
    if (tg?.openLink && /^https?:\/\//i.test(url)) {
      tg.openLink(url);
      return;
    }
  } catch {}
  window.open(url, '_blank', 'noopener,noreferrer');
};

export const openManagerChat = (managerUsername = DEFAULT_MANAGER_USERNAME, message = '') => {
  const cleanHandle =
    String(managerUsername || DEFAULT_MANAGER_USERNAME).replace(/^@+/, '').trim() ||
    DEFAULT_MANAGER_USERNAME;
  const trimmedMsg = typeof message === 'string' ? message.trim() : '';
  const safeMsg = trimmedMsg.length > 900 ? `${trimmedMsg.slice(0, 897)}...` : trimmedMsg;
  const url = safeMsg
    ? `https://t.me/${cleanHandle}?text=${encodeURIComponent(safeMsg)}`
    : `https://t.me/${cleanHandle}`;
  openTelegramLink(url);
};
