// Telegram Bot Handler for OXID
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEBAPP_URL = process.env.WEBAPP_URL || 'https://oxid-shop.vercel.app';

function getTokenOrExit() {
  const token = (process.env.BOT_TOKEN || '').trim();
  if (!token) {
    console.error('Error: Set BOT_TOKEN environment variable before running bot.js');
    process.exit(1);
  }
  return token;
}

async function tgPost(method, data, token = (process.env.BOT_TOKEN || '').trim()) {
  if (!token) {
    throw new Error('BOT_TOKEN is not configured');
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    return await res.json();
  } catch (err) {
    console.error(`Error calling ${method}:`, err);
    return null;
  }
}

export async function setupBot(url = WEBAPP_URL, token = (process.env.BOT_TOKEN || '').trim()) {
  console.log(`Setting up OXID bot with WebApp URL: ${url}`);

  const menuRes = await tgPost(
    'setChatMenuButton',
    {
      menu_button: {
        type: 'web_app',
        text: 'Каталог OXID',
        web_app: { url }
      }
    },
    token
  );
  console.log('Menu Button Response:', menuRes);

  await tgPost(
    'setMyDescription',
    {
      description:
        'OXID — каталог жидкостей, одноразок, POD-систем, картриджей и паучей (18+).'
    },
    token
  );

  await tgPost(
    'setMyShortDescription',
    {
      short_description: 'OXID — каталог продукции (18+).'
    },
    token
  );

  return menuRes;
}

export async function setupWebhook(
  webhookUrl,
  secretToken = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim(),
  token = (process.env.BOT_TOKEN || '').trim()
) {
  if (!webhookUrl || typeof webhookUrl !== 'string') {
    throw new Error('Webhook URL is required');
  }
  if (!secretToken) {
    throw new Error('TELEGRAM_WEBHOOK_SECRET is required to register webhook');
  }

  console.log(`Registering Telegram webhook: ${webhookUrl}`);
  const res = await tgPost(
    'setWebhook',
    {
      url: webhookUrl,
      secret_token: secretToken
    },
    token
  );
  console.log('setWebhook Response:', res);
  return res;
}

let offset = 0;
async function pollUpdates(token) {
  const apiBase = `https://api.telegram.org/bot${token}`;
  while (true) {
    try {
      const res = await fetch(`${apiBase}/getUpdates?offset=${offset}&timeout=25`);
      const data = await res.json();

      if (data.ok && Array.isArray(data.result)) {
        for (const update of data.result) {
          offset = update.update_id + 1;
          const msg = update.message;
          if (!msg) continue;

          if (msg.text && msg.text.startsWith('/start')) {
            await tgPost(
              'sendMessage',
              {
                chat_id: msg.chat.id,
                text:
                  '<b>OXID</b> · 18+\n\n' +
                  'Каталог жидкостей, одноразок, POD-систем, картриджей и паучей.\n\n' +
                  'Нажмите кнопку ниже, чтобы открыть каталог:',
                parse_mode: 'HTML',
                reply_markup: {
                  inline_keyboard: [
                    [
                      {
                        text: 'Открыть каталог OXID',
                        web_app: { url: WEBAPP_URL }
                      }
                    ]
                  ]
                }
              },
              token
            );
          }
        }
      }
    } catch (err) {
      console.error('Polling error, retrying in 3s:', err);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    const selfPath = path.resolve(fileURLToPath(import.meta.url)).toLowerCase();
    const entryPath = path.resolve(process.argv[1]).toLowerCase();
    return selfPath === entryPath;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const token = getTokenOrExit();
  const args = process.argv.slice(2);
  const setupArg = args.indexOf('--setup');
  const webhookArg = args.indexOf('--webhook');

  if (webhookArg !== -1) {
    const webhookUrl = args[webhookArg + 1];
    const secretToken = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
    if (!webhookUrl || !webhookUrl.startsWith('https://')) {
      console.error('Error: Pass an https:// webhook URL after --webhook');
      process.exit(1);
    }
    if (!secretToken) {
      console.error('Error: Set TELEGRAM_WEBHOOK_SECRET environment variable before running --webhook');
      process.exit(1);
    }
    setupWebhook(webhookUrl, secretToken, token)
      .then((res) => {
        if (!res?.ok) process.exit(1);
        console.log('Webhook registered successfully.');
        process.exit(0);
      })
      .catch((err) => {
        console.error('Webhook setup failed:', err);
        process.exit(1);
      });
  } else if (setupArg !== -1 && args[setupArg + 1]) {
    const customUrl = args[setupArg + 1];
    setupBot(customUrl, token).then(() => {
      console.log('OXID bot configured with URL:', customUrl);
      process.exit(0);
    });
  } else {
    setupBot(WEBAPP_URL, token).then(() => {
      console.log('OXID bot polling started...');
      pollUpdates(token);
    });
  }
}
