// Role-based access control for OXID
// All hidden admins are verified strictly via SHA-256 digests and share full ROLES.ADMIN rights.

export const DEFAULT_MANAGER_USERNAME = 'shaamaannn';

const HIDDEN_ADMIN_SHA256_SET = new Set([
  '5937984466390d92176d5f5f3d35f1dff510cec2975808da8c77abfd3f9a5126',
  '134406713b6038128386c5dee2d76246e4b84636d307f21b3688df240a652cba',
  '9c0423cdfb3e78b88218f8e540abcf2126fefb66c39f1d4aa405bb399d1f61a3',
  '1e1abfcdcf04535c455104e59d0253d063095b095cb95b7c647b67a738a476be'
]);

export const ROLES = {
  ADMIN: 'admin',
  USER: 'user'
};

export const normalizeUsername = (username) => {
  if (!username || typeof username !== 'string') return '';
  return username.replace(/^@+/, '').trim().toLowerCase();
};

// Compact synchronous SHA-256 (UTF-8) so hidden admin check never exposes usernames in client code
function sha256Hex(ascii) {
  const rightRotate = (value, amount) => (value >>> amount) | (value << (32 - amount));
  const bytes = new TextEncoder().encode(String(ascii));
  const bitLen = bytes.length * 8;
  const words = [];
  for (let i = 0; i < bytes.length; i++) {
    words[i >> 2] |= bytes[i] << (24 - (i % 4) * 8);
  }
  words[bytes.length >> 2] |= 0x80 << (24 - (bytes.length % 4) * 8);
  const paddedLen = (((bytes.length + 8) >> 6) + 1) * 16;
  while (words.length < paddedLen - 2) words.push(0);
  words.push(Math.floor(bitLen / 0x100000000));
  words.push(bitLen >>> 0);

  const k = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  let h = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ];

  const w = new Array(64);
  for (let i = 0; i < words.length; i += 16) {
    for (let j = 0; j < 16; j++) w[j] = words[i + j] | 0;
    for (let j = 16; j < 64; j++) {
      const s0 = rightRotate(w[j - 15], 7) ^ rightRotate(w[j - 15], 18) ^ (w[j - 15] >>> 3);
      const s1 = rightRotate(w[j - 2], 17) ^ rightRotate(w[j - 2], 19) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let j = 0; j < 64; j++) {
      const S1 = rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + k[j] + w[j]) | 0;
      const S0 = rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    h = [
      (h[0] + a) | 0, (h[1] + b) | 0, (h[2] + c) | 0, (h[3] + d) | 0,
      (h[4] + e) | 0, (h[5] + f) | 0, (h[6] + g) | 0, (h[7] + hh) | 0
    ];
  }

  return h.map((val) => (val >>> 0).toString(16).padStart(8, '0')).join('');
}

export const isLocalDevEnvironment = () => {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  const hasRealTgInitData = Boolean(window.Telegram?.WebApp?.initData);
  return (host === 'localhost' || host === '127.0.0.1') && !hasRealTgInitData;
};

export const resolveUserRole = (tgUser, devRoleOverride = null, serverRole = null) => {
  if (isLocalDevEnvironment() && devRoleOverride) {
    return devRoleOverride;
  }

  if (serverRole === ROLES.ADMIN || serverRole === ROLES.USER) {
    return serverRole;
  }

  const normalized = normalizeUsername(tgUser?.username);
  if (!normalized) return ROLES.USER;
  if (HIDDEN_ADMIN_SHA256_SET.has(sha256Hex(normalized))) {
    return ROLES.ADMIN;
  }
  return ROLES.USER;
};

export const getRoleLabel = (role) => {
  return role === ROLES.ADMIN ? 'Администратор' : 'Клиент';
};

export const canManageCatalog = (role) => role === ROLES.ADMIN;
