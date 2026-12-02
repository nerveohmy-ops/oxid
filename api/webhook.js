// Vercel Serverless Function - Telegram Webhook Handler for OXID
import crypto from 'node:crypto';
import { getBotToken, resolveRoleFromUser, ROLES } from '../lib/auth.js';
import { isTursoConfigured, getTursoDb, upsertUserProfile } from '../lib/turso.js';
import { parseReferralStartParam } from '../lib/referrals.js';

function getHeader(headers, name) {
  if (!headers || typeof headers !== 'object') return undefined;
  const target = name.toLowerCase();
  if (headers[target] !== undefined) return headers[target];
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return v;
  }
  return undefined;
}

function timingSafeSecretMatch(provided, expected) {
  if (typeof provided !== 'string' || !provided || !expected) return false;
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function resolveWebAppUrl(req) {
  const configured = (process.env.WEBAPP_URL || '').trim();
  if (configured && configured.startsWith('https://')) {
    return configured;
  }
  const host =
    getHeader(req.headers, 'x-forwarded-host') ||
    getHeader(req.headers, 'host') ||
    '';
  const cleanHost = String(host).split(',')[0].trim();
  if (cleanHost) {
    return `https://${cleanHost}/`;
  }
  return 'https://oxid-shop.vercel.app/';
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).send('OXID Webhook is active');
  }

  const WEBHOOK_SECRET = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (!WEBHOOK_SECRET) {
    return res.status(500).json({ ok: false, error: 'TELEGRAM_WEBHOOK_SECRET is not configured' });
  }

  const providedSecret = getHeader(req.headers, 'x-telegram-bot-api-secret-token');
  if (
    !timingSafeSecretMatch(
      typeof providedSecret === 'string' ? providedSecret.trim() : '',
      WEBHOOK_SECRET
    )
  ) {
    return res.status(401).json({ ok: false, error: 'Unauthorized webhook request' });
  }

  const TOKEN = getBotToken();
  if (!TOKEN) {
    return res.status(500).json({ ok: false, error: 'BOT_TOKEN is not configured' });
  }

  const WEBAPP_URL = resolveWebAppUrl(req);
  const API_BASE = `https://api.telegram.org/bot${TOKEN}`;
  const update = req.body;
  const msg = update?.message;
  const chatId = msg?.chat?.id;

  if (!msg || !chatId) {
    return res.status(200).json({ ok: true });
  }

  try {
    const cmdText = typeof msg.text === 'string' ? msg.text.trim() : '';

    if (/^\/chatid(?:@\S+)?\b/i.test(cmdText)) {
      const chatTitle = msg.chat?.title ? `\nГруппа: <b>${String(msg.chat.title).replace(/[<>&]/g, '')}</b>` : '';
      const replyText =
        `🆔 <b>ID этого чата:</b> <code>${chatId}</code>${chatTitle}\n\n` +
        `Скопируйте это число (вместе с минусом, если он есть) и вставьте в мини-аппе OXID в разделе <b>Админ → Настройки → ID группы учёта</b> (или в переменную окружения <code>ACCOUNTING_CHAT_ID</code>).`;

      await fetch(`${API_BASE}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: replyText,
          parse_mode: 'HTML'
        })
      });
    } else if (cmdText.startsWith('/start')) {
      const startParts = cmdText.split(/\s+/);
      const refId = startParts[1] ? parseReferralStartParam(startParts[1]) : 0;
      const tgUserId = Number(msg.from?.id) || 0;

      if (tgUserId > 0 && isTursoConfigured()) {
        try {
          const db = await getTursoDb();
          await upsertUserProfile(db, {
            tgId: tgUserId,
            username: msg.from?.username || '',
            firstName: msg.from?.first_name || '',
            referredBy: refId
          });
        } catch (dbErr) {
          console.warn('Webhook referral upsert failed:', dbErr?.message || dbErr);
        }
      }

      const appUrl =
        refId > 0 && refId !== tgUserId
          ? `${WEBAPP_URL}${WEBAPP_URL.includes('?') ? '&' : '?'}ref=${refId}`
          : WEBAPP_URL;

      const isAdmin = resolveRoleFromUser(msg.from) === ROLES.ADMIN;
      const roleLine = isAdmin
        ? '\n\n👑 У вас открыты права администратора — панель управления доступна внутри каталога.'
        : '';

      const welcomeText =
        '<b>OXID</b> · 18+\n\n' +
        'Каталог жидкостей, одноразок, POD-систем, картриджей и паучей.\n' +
        'Связь с менеджером: @shaamaannn' +
        roleLine +
        '\n\nНажмите кнопку ниже, чтобы открыть каталог:';

      await fetch(`${API_BASE}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: welcomeText,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                {
                  text: 'Открыть каталог OXID',
                  web_app: { url: appUrl }
                }
              ]
            ]
          }
        })
      });
    }
  } catch (err) {
    console.error('OXID webhook error:', err);
  }

  return res.status(200).json({ ok: true });
}
