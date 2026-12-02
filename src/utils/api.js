// Frontend API client for OXID Turso-backed Vercel endpoints (with clean local fallback)
import { getTg } from './telegram';

async function parseJsonSafe(res) {
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchCatalogBootstrap(options = {}) {
  const opts = typeof options === 'number' ? { referralId: options } : options || {};
  const referralId = Number(opts.referralId) || 0;
  const knownVersion = typeof opts.knownVersion === 'string' ? opts.knownVersion.trim() : '';
  const knownStaffVersion =
    typeof opts.knownStaffVersion === 'string' ? opts.knownStaffVersion.trim() : '';
  const staffPoll = Boolean(opts.staffPoll);

  try {
    const params = new URLSearchParams();
    if (referralId > 0) params.set('ref', String(referralId));
    if (knownVersion) params.set('cv', knownVersion);
    if (knownStaffVersion) params.set('scv', knownStaffVersion);
    if (staffPoll) params.set('staffPoll', '1');
    const qs = params.toString();
    const res = await fetch(`/api/catalog${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'x-telegram-init-data': getTg()?.initData || '',
        ...(referralId > 0 ? { 'x-referral-id': String(referralId) } : {})
      },
      signal:
        typeof AbortSignal !== 'undefined' && AbortSignal.timeout
          ? AbortSignal.timeout(8000)
          : undefined
    });
    const data = await parseJsonSafe(res);
    if (!data) {
      return { configured: false, role: null };
    }
    if (res.ok && data.ok) {
      return {
        ...data,
        role: data.role ?? null
      };
    }
    if (data.configured) {
      return {
        configured: true,
        role: data.role ?? null,
        dbError: data.error || `Ошибка базы данных (${res.status})`
      };
    }
  } catch (err) {
    console.warn('Catalog bootstrap network/timeout error:', err);
    return { configured: false, role: null, networkError: true };
  }
  return { configured: false, role: null };
}

export async function sendAdminAction(action, payload) {
  const initData = getTg()?.initData || '';
  const res = await fetch('/api/admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-telegram-init-data': initData
    },
    body: JSON.stringify({ action, payload, initData })
  });

  const data = await parseJsonSafe(res);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Ошибка сервера (${res.status})`);
  }
  return data;
}

export async function fetchAccountingData() {
  const initData = getTg()?.initData || '';
  const res = await fetch('/api/accounting', {
    method: 'GET',
    cache: 'no-store',
    headers: {
      'x-telegram-init-data': initData
    }
  });
  const data = await parseJsonSafe(res);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Ошибка сервера (${res.status})`);
  }
  return data;
}

export async function sendAccountingAction(action, payload) {
  const initData = getTg()?.initData || '';
  const res = await fetch('/api/accounting', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-telegram-init-data': initData
    },
    body: JSON.stringify({ action, payload, initData })
  });
  const data = await parseJsonSafe(res);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Ошибка сервера (${res.status})`);
  }
  return data;
}

export async function fetchOrdersAndReferrals() {
  const initData = getTg()?.initData || '';
  const res = await fetch('/api/orders', {
    method: 'GET',
    cache: 'no-store',
    headers: {
      'x-telegram-init-data': initData
    }
  });
  const data = await parseJsonSafe(res);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Ошибка сервера (${res.status})`);
  }
  return data;
}

export async function sendOrderAction(action, payload) {
  const initData = getTg()?.initData || '';
  const res = await fetch('/api/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-telegram-init-data': initData
    },
    body: JSON.stringify({ action, payload, initData })
  });
  const data = await parseJsonSafe(res);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Ошибка сервера (${res.status})`);
  }
  return data;
}
