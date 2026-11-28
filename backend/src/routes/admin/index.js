import { Router } from 'express';
import { query, one, json } from '../../db.js';
import { ah } from '../../utils/errors.js';
import { isAdmin, requireRole } from '../../middleware/auth.js';
import { pushEnabled } from '../../config.js';
import { registrationCounts, serializeTournament } from '../../services/tournaments.js';
import tournaments from './tournaments.js';
import notifications from './notifications.js';
import users from './users.js';
import rankings from './rankings.js';
import platform from './platform.js';
import announcements from './announcements.js';
import imports from './imports.js';
import brackets from './brackets.js';

const router = Router();
// Toute l'administration exige un rôle organisateur ou administrateur
router.use(requireRole('organizer', 'admin'));

router.get(
  '/dashboard',
  ah(async (req, res) => {
    const admin = isAdmin(req.user);
    // Périmètre : tous les tournois (admin) ou ceux de l'organisateur
    const scope = admin ? '' : 'AND t.id IN (SELECT tournament_id FROM tournament_staff WHERE user_id = ?)';
    const sp = admin ? [] : [req.user.id];

    const accounts = await one("SELECT COUNT(*) AS total, SUM(last_login_at > UTC_TIMESTAMP() - INTERVAL 90 DAY) AS active FROM users WHERE status = 'active'");
    const tStats = await one(
      `SELECT SUM(t.status IN ('open','closed') AND t.starts_at >= UTC_TIMESTAMP() - INTERVAL 12 HOUR) AS upcoming,
              SUM(t.status = 'open') AS open_count,
              SUM(t.status <> 'draft') AS published,
              SUM(t.status = 'completed') AS completed,
              SUM(t.status = 'draft') AS drafts
         FROM tournaments t WHERE 1=1 ${scope}`,
      sp,
    );
    const regStats = await one(
      `SELECT COUNT(*) AS confirmed FROM registrations r JOIN tournaments t ON t.id = r.tournament_id
        WHERE r.status = 'confirmed' AND t.status IN ('open','closed') ${scope}`,
      sp,
    );
    // Taux de présence = présences validées / inscriptions confirmées (sur les tournois où le check-in a commencé)
    const attStats = await one(
      `SELECT
          (SELECT COUNT(*) FROM attendance a JOIN tournaments t ON t.id = a.tournament_id WHERE a.status = 'present' ${scope}) AS present,
          (SELECT COUNT(*) FROM registrations r JOIN tournaments t ON t.id = r.tournament_id
            WHERE r.status = 'confirmed' AND EXISTS (SELECT 1 FROM attendance a2 WHERE a2.tournament_id = t.id) ${scope}) AS confirmed_checked`,
      [...sp, ...sp],
    );
    const push = await one("SELECT COUNT(*) AS active FROM push_subscriptions WHERE status = 'active'");
    const notif = await one(
      `SELECT SUM(status = 'sent') AS sent, SUM(status = 'failed') AS failed, SUM(status = 'expired') AS expired,
              SUM(status = 'pending') AS pending, SUM(status = 'cancelled') AS cancelled
         FROM notification_jobs`,
    );
    const deliveries = await one("SELECT SUM(status = 'sent') AS sent, COUNT(*) AS total FROM notification_logs");

    const recent = await query(
      `SELECT t.*, (SELECT COUNT(*) FROM attendance a WHERE a.tournament_id = t.id AND a.status = 'present') AS present_count
         FROM tournaments t WHERE t.status <> 'cancelled' ${scope}
        ORDER BY ABS(TIMESTAMPDIFF(HOUR, UTC_TIMESTAMP(), t.starts_at)) ASC LIMIT 6`,
      sp,
    );
    const counts = await registrationCounts(recent.map((t) => t.id));
    const perTournament = recent
      .map((t) => ({ ...serializeTournament(t, counts[t.id]), present_count: Number(t.present_count) }))
      .sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at));

    const actions = admin
      ? await query(
          `SELECT a.id, a.action, a.entity_type, a.entity_id, a.details, a.created_at, p.gamertag AS actor
             FROM audit_logs a LEFT JOIN profiles p ON p.user_id = a.actor_id ORDER BY a.id DESC LIMIT 6`,
        )
      : await query(
          `SELECT a.id, a.action, a.entity_type, a.entity_id, a.details, a.created_at, p.gamertag AS actor
             FROM audit_logs a LEFT JOIN profiles p ON p.user_id = a.actor_id WHERE a.actor_id = ? ORDER BY a.id DESC LIMIT 6`,
          [req.user.id],
        );
    const upcomingJobs = await query(
      `SELECT j.id, j.title, j.kind, j.target, j.send_at, j.status, t.title AS tournament_title
         FROM notification_jobs j LEFT JOIN tournaments t ON t.id = j.tournament_id
        WHERE j.status = 'pending' ${admin ? '' : 'AND j.tournament_id IN (SELECT tournament_id FROM tournament_staff WHERE user_id = ?)'}
        ORDER BY j.send_at ASC LIMIT 6`,
      sp,
    );

    const present = Number(attStats.present || 0);
    const confirmedChecked = Number(attStats.confirmed_checked || 0);
    res.json({
      scope: admin ? 'all' : 'own',
      push_configured: pushEnabled(),
      kpis: {
        accounts_total: Number(accounts.total || 0),
        accounts_active_90d: Number(accounts.active || 0),
        tournaments_upcoming: Number(tStats.upcoming || 0),
        tournaments_open: Number(tStats.open_count || 0),
        tournaments_published: Number(tStats.published || 0),
        tournaments_completed: Number(tStats.completed || 0),
        tournaments_draft: Number(tStats.drafts || 0),
        registrations_active: Number(regStats.confirmed || 0),
        attendance_present: present,
        attendance_rate: confirmedChecked ? Math.round((present / confirmedChecked) * 100) : null,
        push_active: Number(push.active || 0),
        notifications: {
          sent: Number(notif.sent || 0),
          failed: Number(notif.failed || 0),
          expired: Number(notif.expired || 0),
          pending: Number(notif.pending || 0),
          cancelled: Number(notif.cancelled || 0),
        },
        push_delivery_rate: Number(deliveries.total) ? Math.round((Number(deliveries.sent) / Number(deliveries.total)) * 100) : null,
      },
      tournaments: perTournament,
      actions: actions.map((a) => ({ ...a, details: json(a.details, null) })),
      upcoming_jobs: upcomingJobs,
    });
  }),
);

// Liste légère des organisateurs (pour composer l'équipe d'un tournoi)
router.get(
  '/staff-candidates',
  requireRole('admin'),
  ah(async (req, res) => {
    const rows = await query(
      "SELECT u.id, u.email, u.role, p.gamertag FROM users u JOIN profiles p ON p.user_id = u.id WHERE u.role IN ('organizer','admin') AND u.status = 'active' ORDER BY p.gamertag",
    );
    res.json({ users: rows });
  }),
);

// Recherche de joueurs inscrits (saisie des ajustements, etc.)
router.get(
  '/players',
  ah(async (req, res) => {
    const q = String(req.query.q || '').slice(0, 60);
    const rows = await query(
      "SELECT u.id, p.gamertag, p.display_name FROM users u JOIN profiles p ON p.user_id = u.id WHERE u.status = 'active' AND p.gamertag LIKE ? ORDER BY p.gamertag LIMIT 20",
      [`%${q}%`],
    );
    res.json({ players: rows });
  }),
);

router.use('/imports', imports);
router.use('/tournaments', brackets);
router.use('/tournaments', tournaments);
router.use('/notifications', notifications);
router.use('/rankings', rankings);
router.use('/announcements', announcements);
router.use('/users', requireRole('admin'), users);
router.use('/', platform);

export default router;
