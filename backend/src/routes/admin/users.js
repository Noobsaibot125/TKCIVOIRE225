import { Router } from 'express';
import { z } from 'zod';
import { query, one, json } from '../../db.js';
import { ah, badRequest, notFound } from '../../utils/errors.js';
import { audit } from '../../utils/misc.js';
import { ORGANIZER_PERMISSIONS } from '../../middleware/auth.js';
import { createResetLink } from '../auth.js';

// Routes réservées aux administrateurs (montées derrière requireRole('admin'))
const router = Router();

router.get(
  '/',
  ah(async (req, res) => {
    const { q, role, imported, startgg } = z
      .object({ q: z.string().max(80).optional(), role: z.string().optional(), imported: z.enum(['0', '1']).optional(), startgg: z.enum(['all', '0', '1']).optional() })
      .parse(req.query);
    // Les joueurs importés depuis start.gg / Challonge (non réclamés) sont listés à part
    const where = ["u.status <> 'deleted'", imported === '1' ? "u.status = 'unclaimed'" : "u.status <> 'unclaimed'"];
    const params = [];
    if (q) {
      where.push('(p.gamertag LIKE ? OR u.email LIKE ? OR p.display_name LIKE ?)');
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    if (role && role !== 'all') {
      where.push('u.role = ?');
      params.push(role);
    }
    // Compte start.gg relié (liaison prouvée : OAuth ou code dans la bio)
    const LINKED = "EXISTS (SELECT 1 FROM external_accounts a WHERE a.user_id = u.id AND a.provider = 'startgg' AND a.external_player_id IS NOT NULL)";
    if (startgg === '1') where.push(LINKED);
    if (startgg === '0') where.push(`NOT ${LINKED}`);
    const rows = await query(
      `SELECT u.id, u.email, u.role, u.permissions, u.status, u.is_demo, u.created_at, u.last_login_at,
              p.gamertag, p.display_name,
              (SELECT COUNT(*) FROM registrations r WHERE r.user_id = u.id AND r.status <> 'cancelled') AS registrations,
              (SELECT COUNT(*) FROM push_subscriptions s WHERE s.user_id = u.id AND s.status = 'active') AS devices,
              sg.slug AS startgg_slug, sg.display_name AS startgg_name
         FROM users u JOIN profiles p ON p.user_id = u.id
         LEFT JOIN external_accounts sg ON sg.user_id = u.id AND sg.provider = 'startgg' AND sg.external_player_id IS NOT NULL
        WHERE ${where.join(' AND ')}
        ORDER BY FIELD(u.role,'admin','organizer','player'), p.gamertag LIMIT 5000`,
      params,
    );
    res.json({
      users: rows.map((u) => ({
        ...u,
        permissions: json(u.permissions, {}) || {},
        is_demo: Boolean(u.is_demo),
        startgg: u.startgg_slug || u.startgg_name ? { name: u.startgg_name || null, url: u.startgg_slug ? `https://www.start.gg/${u.startgg_slug}` : null } : null,
      })),
      permission_keys: ORGANIZER_PERMISSIONS,
    });
  }),
);

router.patch(
  '/:id',
  ah(async (req, res) => {
    const d = z
      .object({
        role: z.enum(['player', 'organizer', 'admin']).optional(),
        status: z.enum(['active', 'suspended']).optional(),
        permissions: z.object(Object.fromEntries(ORGANIZER_PERMISSIONS.map((k) => [k, z.boolean()]))).partial().optional(),
      })
      .parse(req.body);
    const u = await one('SELECT id, role, status, permissions FROM users WHERE id = ?', [req.params.id]);
    if (!u) throw notFound('Utilisateur introuvable.');
    if (u.id === req.user.id && (d.role && d.role !== 'admin' || d.status === 'suspended')) {
      throw badRequest('Tu ne peux pas retirer tes propres droits administrateur ni suspendre ton compte.');
    }
    if (u.role === 'admin' && d.role && d.role !== 'admin') {
      const admins = await one("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND status = 'active'");
      if (admins.n <= 1) throw badRequest('Il doit rester au moins un administrateur actif.');
    }
    const perms = { ...(json(u.permissions, {}) || {}), ...(d.permissions || {}) };
    await query('UPDATE users SET role = COALESCE(?, role), status = COALESCE(?, status), permissions = ? WHERE id = ?', [
      d.role || null,
      d.status || null,
      JSON.stringify(perms),
      u.id,
    ]);
    if (d.status === 'suspended') await query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND revoked_at IS NULL', [u.id]);
    await audit(req, 'user.updated', 'user', u.id, { before: { role: u.role, status: u.status, permissions: json(u.permissions, {}) }, after: { ...d, permissions: perms } });
    res.json({ ok: true });
  }),
);

// Lien de réinitialisation à transmettre au joueur (si aucun SMTP n'est configuré)
router.post(
  '/:id/reset-link',
  ah(async (req, res) => {
    const u = await one('SELECT id FROM users WHERE id = ?', [req.params.id]);
    if (!u) throw notFound('Utilisateur introuvable.');
    const link = await createResetLink(u.id, req.user.id);
    await audit(req, 'user.reset_link_created', 'user', u.id);
    res.json({ link, expires_in_minutes: 60 });
  }),
);

export default router;
