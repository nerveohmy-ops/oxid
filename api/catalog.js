// Public & authenticated bootstrap endpoint: GET /api/catalog
import { authenticateRequest, ROLES } from '../lib/auth.js';
import {
  isTursoConfigured,
  getTursoDb,
  formatTursoError,
  mapProductRow,
  mapInfoRow,
  readSettings,
  upsertUserProfile,
  readViewerProfile
} from '../lib/turso.js';
import { parseReferralStartParam } from '../lib/referrals.js';

function getQueryParam(req, name) {
  if (req.query && req.query[name] !== undefined) return req.query[name];
  try {
    const url = new URL(req.url, 'http://localhost');
    return url.searchParams.get(name) || '';
  } catch {
    return '';
  }
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  res.setHeader('Cache-Control', 'no-store');

  const auth = authenticateRequest(req);
  const isAdminViewer = Boolean(auth.ok && auth.role === ROLES.ADMIN);
  const viewerId = auth.ok ? Number(auth.user.id) : 0;
  const role = isAdminViewer ? ROLES.ADMIN : ROLES.USER;
  const botUsername = (process.env.BOT_USERNAME || 'oxidvape_bot').trim().replace(/^@+/, '');

  if (!isTursoConfigured()) {
    return res.status(200).json({ ok: true, configured: false, viewerId, role, botUsername });
  }

  try {
    const db = await getTursoDb();

    const refHeader = req.headers?.['x-referral-id'] || getQueryParam(req, 'ref') || '';
    const referredBy = parseReferralStartParam(refHeader);

    let viewerProfile = null;
    if (auth.ok && viewerId > 0) {
      await upsertUserProfile(db, {
        tgId: viewerId,
        username: auth.user?.username || '',
        firstName: auth.user?.first_name || '',
        referredBy
      });
    }

    const [productsRes, infoRes, settings, resolvedProfile] = await Promise.all([
      db.execute(`SELECT * FROM products ORDER BY created_at DESC LIMIT 1000`),
      db.execute(`SELECT * FROM info_items ORDER BY updated_at DESC LIMIT 100`),
      readSettings(db),
      auth.ok && viewerId > 0 ? readViewerProfile(db, viewerId) : Promise.resolve(null)
    ]);
    viewerProfile = resolvedProfile;

    const includeVip = isAdminViewer || (viewerProfile?.confirmedLevel ?? 0) >= 5;

    const safeSettings = isAdminViewer
      ? { ...settings, botUsername }
      : {
          managerUsername: settings.managerUsername,
          meetupNote: settings.meetupNote,
          botUsername
        };

    return res.status(200).json({
      ok: true,
      configured: true,
      viewerId,
      role,
      viewerProfile,
      products: productsRes.rows.map((row) =>
        mapProductRow(row, { includeInternal: isAdminViewer, includeVip })
      ),
      infoItems: infoRes.rows.map(mapInfoRow),
      settings: safeSettings
    });
  } catch (err) {
    console.error('OXID Catalog GET error:', err);
    return res.status(500).json({
      ok: false,
      configured: true,
      error: formatTursoError(err)
    });
  }
}
