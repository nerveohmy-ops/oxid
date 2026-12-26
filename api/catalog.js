import { isAvailable } from '../lib/stock.js';
// Public & authenticated bootstrap endpoint: GET /api/catalog
import { authenticateRequest, ROLES } from '../lib/auth.js';
import {
  isTursoConfigured,
  getTursoDb,
  formatTursoError,
  mapProductRow,
  mapAccountingProductRow,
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

  const rawCv = String(getQueryParam(req, 'cv') || '').trim().slice(0, 64);
  const knownVersion = /^[a-zA-Z0-9_-]{2,64}$/.test(rawCv) ? rawCv : '';
  const rawScv = String(getQueryParam(req, 'scv') || '').trim().slice(0, 64);
  const knownStaffVersion = /^[a-zA-Z0-9_-]{2,64}$/.test(rawScv) ? rawScv : '';
  const isStaffPoll = String(getQueryParam(req, 'staffPoll') || '') === '1';

  try {
    const db = await getTursoDb();

    // Ultra-fast 1-query check when admin/accounting tab polls in background
    if (isStaffPoll && isAdminViewer && knownStaffVersion) {
      const staffVerRes = await db.execute({
        sql: `SELECT value FROM settings WHERE key = 'staff_version' LIMIT 1`,
        args: []
      });
      const serverStaffVersion = String(staffVerRes.rows[0]?.value || '').trim();
      if (serverStaffVersion && serverStaffVersion === knownStaffVersion) {
        return res.status(200).json({
          ok: true,
          configured: true,
          viewerId,
          role,
          staffVersion: serverStaffVersion,
          staffUnchanged: true
        });
      }
    }

    const refHeader = req.headers?.['x-referral-id'] || getQueryParam(req, 'ref') || '';
    const referredBy = parseReferralStartParam(refHeader);

    if (auth.ok && viewerId > 0) {
      await upsertUserProfile(db, {
        tgId: viewerId,
        username: auth.user?.username || '',
        firstName: auth.user?.first_name || '',
        referredBy
      });
    }

    const [verRes, resolvedProfile] = await Promise.all([
      db.execute({
        sql: `SELECT key, value FROM settings WHERE key IN ('catalog_version', 'staff_version')`,
        args: []
      }),
      auth.ok && viewerId > 0 ? readViewerProfile(db, viewerId) : Promise.resolve(null)
    ]);

    const viewerProfile = resolvedProfile;
    const includeVip = isAdminViewer || (viewerProfile?.confirmedLevel ?? 0) >= 5;
    const verMap = new Map(verRes.rows.map((r) => [r.key, String(r.value || '').trim()]));
    const rawCatalogVer = verMap.get('catalog_version') || 'v1';
    const scopedCatalogVersion = `${rawCatalogVer}_stock1${includeVip ? '_vip' : '_std'}${isAdminViewer ? '_adm' : ''}`;
    const serverStaffVersion = verMap.get('staff_version') || rawCatalogVer;

    if (knownVersion && knownVersion === scopedCatalogVersion && !isStaffPoll) {
      const settings = await readSettings(db);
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
        catalogVersion: scopedCatalogVersion,
        staffVersion: serverStaffVersion,
        catalogUnchanged: true,
        viewerProfile,
        settings: safeSettings
      });
    }

    const [productsRes, infoRes, settings] = await Promise.all([
      db.execute(`SELECT * FROM products ORDER BY created_at DESC LIMIT 1000`),
      db.execute(`SELECT * FROM info_items ORDER BY updated_at DESC LIMIT 100`),
      readSettings(db)
    ]);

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
      catalogVersion: scopedCatalogVersion,
      staffVersion: serverStaffVersion,
      catalogUnchanged: false,
      viewerProfile,
      products: productsRes.rows.map((row) => {
        if (isAdminViewer) return mapProductRow(row, { includeInternal: true });
        const product = mapAccountingProductRow(row);
        const visible = mapProductRow(row, { includeVip });
        visible.unavailableVariants = product.variants.filter((v) => !isAvailable(product, v));
        return visible;
      }),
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
