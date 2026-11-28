// Public & authenticated bootstrap endpoint: GET /api/catalog
import { authenticateRequest, ROLES } from '../lib/auth.js';
import {
  isTursoConfigured,
  getTursoDb,
  formatTursoError,
  mapProductRow,
  mapInfoRow,
  readSettings
} from '../lib/turso.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  res.setHeader('Cache-Control', 'no-store');

  const auth = authenticateRequest(req);
  const viewerId = auth.ok ? Number(auth.user.id) : 0;
  const role = auth.ok ? auth.role : ROLES.USER;

  if (!isTursoConfigured()) {
    return res.status(200).json({ ok: true, configured: false, viewerId, role });
  }

  try {
    const db = await getTursoDb();

    const [productsRes, infoRes, settings] = await Promise.all([
      db.execute(`SELECT * FROM products ORDER BY created_at DESC LIMIT 1000`),
      db.execute(`SELECT * FROM info_items ORDER BY updated_at DESC LIMIT 100`),
      readSettings(db)
    ]);

    return res.status(200).json({
      ok: true,
      configured: true,
      viewerId,
      role,
      products: productsRes.rows.map(mapProductRow),
      infoItems: infoRes.rows.map(mapInfoRow),
      settings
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
