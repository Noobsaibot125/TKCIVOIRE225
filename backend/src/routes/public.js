import { Router } from 'express';
import { z } from 'zod';
import { query, one, json } from '../db.js';
import { config, pushEnabled } from '../config.js';
import { ah, notFound } from '../utils/errors.js';
import { getSetting } from '../services/settings.js';
import { serializeTournament, registrationCounts, findPublicTournament, registrationFields } from '../services/tournaments.js';
import { streamInfo } from '../services/streams.js';
import { getIvoireStandings } from '../services/ivoire.js';
import { officialEventsOf } from '../services/ivoireOfficial.js';
import { getStandings } from '../services/ranking.js';
import { getBracket, bracketState } from '../services/brackets.js';

const router = Router();

// Configuration publique (aucun secret : uniquement la clé publique VAPID)
router.get(
  '/config',
  ah(async (req, res) => {
    const [privacy, rankings, home] = await Promise.all([getSetting('privacy_text'), getSetting('rankings'), getSetting('home')]);
    res.json({
      app_name: "Tekken Côte d'Ivoire",
      timezone: config.timezone,
      vapid_public_key: pushEnabled() ? config.vapid.publicKey : null,
      privacy_text: privacy,
      rankings,
      home,
    });
  }),
);

const listSchema = z.object({
  status: z.enum(['upcoming', 'open', 'closed', 'completed', 'cancelled', 'all']).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  q: z.string().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  mine: z.enum(['0', '1']).optional(),
});

// « Mes tournois » d'un organisateur : ceux qu'il a créés ou dont il fait partie de l'équipe
const MINE_SQL = '(id IN (SELECT id FROM tournaments WHERE created_by = ?) OR id IN (SELECT tournament_id FROM tournament_staff WHERE user_id = ?))';
const wantsMine = (req, v) => v === '1' && req.user && ['organizer', 'admin'].includes(req.user.role);

router.get(
  '/tournaments',
  ah(async (req, res) => {
    const f = listSchema.parse(req.query);
    // Les tournois privés ne sont jamais listés (accessibles uniquement par leur lien),
    // sauf dans « Mes tournois » de leur organisateur
    const mine = wantsMine(req, f.mine);
    const where = [mine ? MINE_SQL : "visibility = 'public'"];
    const params = mine ? [req.user.id, req.user.id] : [];
    const status = f.status || 'upcoming';
    if (status === 'upcoming') {
      where.push("status IN ('open','closed') AND DATE(COALESCE(ends_at, starts_at)) + INTERVAL 1 DAY > UTC_TIMESTAMP()");
    } else if (status !== 'all') {
      where.push('status = ?');
      params.push(status);
    }
    if (f.from) {
      where.push('starts_at >= ?');
      params.push(`${f.from} 00:00:00`);
    }
    if (f.to) {
      where.push('starts_at <= ?');
      params.push(`${f.to} 23:59:59`);
    }
    if (f.q) {
      where.push('(title LIKE ? OR venue LIKE ?)');
      params.push(`%${f.q}%`, `%${f.q}%`);
    }
    // À venir : le dernier tournoi publié en premier ; terminés : du plus récent au plus ancien
    const order = status === 'upcoming' ? 'created_at DESC, starts_at ASC' : status === 'completed' || mine ? 'starts_at DESC' : 'starts_at ASC';
    const rows = await query(
      `SELECT * FROM public_tournaments ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ?`,
      [...params, f.limit || 100],
    );
    const counts = await registrationCounts(rows.map((r) => r.id));
    const live = await streamInfo(rows.map((r) => r.id));
    res.json({ tournaments: rows.map((t) => ({ ...serializeTournament(t, counts[t.id]), is_live: Boolean(live[t.id]?.is_live) })) });
  }),
);

router.get(
  '/tournaments/:idOrSlug',
  ah(async (req, res) => {
    const t = await findPublicTournament(req.params.idOrSlug);
    if (!t) throw notFound('Tournoi introuvable.');
    const counts = await registrationCounts([t.id]);
    const out = serializeTournament(t, counts[t.id]);
    out.registration_fields = await registrationFields(t);
    out.stream = (await streamInfo([t.id]))[t.id] || { is_live: false, channels: [], replays: [] };
    // Lien vers la page de l'organisateur
    const org = await one(
      "SELECT p.gamertag FROM tournaments x JOIN users u ON u.id = x.created_by AND u.role IN ('organizer','admin') AND u.status = 'active' JOIN profiles p ON p.user_id = u.id WHERE x.id = ?",
      [t.id],
    );
    out.organizer_gamertag = org?.gamertag || null;
    const br = await one('SELECT status FROM brackets WHERE tournament_id = ?', [t.id]);
    out.bracket_status = br?.status || null;
    out.rankings = await query(
      "SELECT s.id, s.name, s.type FROM tournament_rankings tr JOIN ranking_seasons s ON s.id = tr.season_id WHERE tr.tournament_id = ? AND s.status <> 'draft'",
      [t.id],
    );
    out.homologation = (await one('SELECT homologation FROM tournaments WHERE id = ?', [t.id]))?.homologation || 'pending';
    if (req.user) {
      out.my_registration = await one(
        "SELECT id, status, created_at, updated_at, JSON_UNQUOTE(JSON_EXTRACT(form_data, '$.gamertag')) AS form_gamertag FROM registrations WHERE tournament_id = ? AND user_id = ?",
        [
        t.id,
        req.user.id,
      ]);
      out.startgg_linked = Boolean(
        await one("SELECT 1 AS ok FROM external_accounts WHERE user_id = ? AND provider = 'startgg' AND external_player_id IS NOT NULL", [req.user.id]),
      );
      out.my_attendance = await one('SELECT status, validated_at FROM attendance WHERE tournament_id = ? AND user_id = ?', [t.id, req.user.id]);
      // Organisateur (ou membre de l'équipe du tournoi) : il ne peut pas s'y inscrire comme joueur
      out.i_organize = Boolean(await one('SELECT 1 AS ok FROM tournament_staff WHERE tournament_id = ? AND user_id = ?', [t.id, req.user.id]));
      out.cannot_register = ['organizer', 'admin'].includes(req.user.role) || out.i_organize;
    }
    if (t.results_published_at) {
      out.results = await query(
        `SELECT r.position, r.note, pp.user_id, pp.gamertag, pp.display_name, pp.avatar_url, pp.is_unclaimed
           FROM tournament_results r JOIN public_players pp ON pp.user_id = r.user_id
          WHERE r.tournament_id = ? ORDER BY r.position, pp.gamertag`,
        [t.id],
      );
    }
    res.json({ tournament: out });
  }),
);

// Bracket public (tournois gérés sur la plateforme)
router.get(
  '/tournaments/:idOrSlug/bracket',
  ah(async (req, res) => {
    const t = await findPublicTournament(req.params.idOrSlug);
    if (!t) throw notFound('Tournoi introuvable.');
    const b = await getBracket(t.id);
    if (!b) throw notFound("Ce tournoi n'a pas de bracket.");
    const state = await bracketState(b);
    delete state._stale;
    // Avant le lancement : seulement la liste des participants (têtes de série non définitives)
    if (b.status === 'setup') return res.json({ bracket: state.bracket, participants: state.participants.map(({ seed, ...p }) => p), matches: [], standings: [] });
    res.json(state);
  }),
);

// Résultats publiés
router.get(
  '/results',
  ah(async (req, res) => {
    const mine = wantsMine(req, req.query.mine);
    const rows = await query(
      `SELECT t.id, t.slug, t.title, t.starts_at, t.venue, t.poster_url, t.is_demo, t.results_published_at,
              (SELECT COUNT(*) FROM attendance a WHERE a.tournament_id = t.id AND a.status = 'present') AS present_count
         FROM public_tournaments t
        WHERE t.results_published_at IS NOT NULL AND ${mine ? MINE_SQL.replace(/\bid IN/g, 't.id IN') : "t.visibility = 'public'"}
        ORDER BY t.starts_at DESC LIMIT 100`,
      mine ? [req.user.id, req.user.id] : [],
    );
    const ids = rows.map((r) => r.id);
    const podiums = ids.length
      ? await query(
          `SELECT r.tournament_id, r.position, pp.gamertag, pp.user_id FROM tournament_results r
             JOIN public_players pp ON pp.user_id = r.user_id
            WHERE r.tournament_id IN (${ids.map(() => '?').join(',')}) AND r.position <= 3 ORDER BY r.position`,
          ids,
        )
      : [];
    // Gamer connecté : sa place dans chaque tournoi
    const mineRows = req.user && ids.length
      ? await query(`SELECT tournament_id, position FROM tournament_results WHERE user_id = ? AND tournament_id IN (${ids.map(() => '?').join(',')})`, [req.user.id, ...ids])
      : [];
    res.json({
      results: rows.map((r) => ({
        ...r,
        is_demo: Boolean(r.is_demo),
        present_count: Number(r.present_count),
        podium: podiums.filter((p) => p.tournament_id === r.id),
        my_position: mineRows.find((m) => m.tournament_id === r.id)?.position ?? null,
      })),
    });
  }),
);

// Classements
router.get(
  '/rankings',
  ah(async (req, res) => {
    const settings = await getSetting('rankings');
    let rows = await query("SELECT id, name, type, description, starts_on, ends_on, status, is_demo FROM ranking_seasons WHERE status <> 'draft' ORDER BY FIELD(type,'season','ivoire','general','circuit'), status = 'closed', starts_on DESC, id DESC");
    if (!settings?.general_enabled) rows = rows.filter((r) => r.type !== 'general');
    res.json({ rankings: rows.map((r) => ({ ...r, is_demo: Boolean(r.is_demo) })), disclaimer: settings?.disclaimer || '' });
  }),
);

router.get(
  '/rankings/:id',
  ah(async (req, res) => {
    const season = await one("SELECT id, name, type, description, starts_on, ends_on, status, is_demo FROM ranking_seasons WHERE id = ? AND status <> 'draft'", [
      req.params.id,
    ]);
    if (!season) throw notFound('Classement introuvable.');
    const rule = await one('SELECT name, config FROM ranking_rules WHERE season_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1', [season.id]);
    const standings = season.type === 'ivoire' ? await getIvoireStandings(season.id) : await getStandings(season.id);
    // Transparence : les tournois sur lesquels reposent les points de ce classement
    const tournaments = await query(
      `SELECT t.id, t.slug, t.title, t.starts_at, t.source,
              (SELECT x.homologation FROM tournaments x WHERE x.id = t.id) AS homologation,
              (SELECT COUNT(*) FROM attendance a WHERE a.tournament_id = t.id AND a.status = 'present') AS played,
              -- DQ sans avoir joué : chiffre exact enregistré au dernier import du classement start.gg,
              -- sinon absents pointés par l'organisateur
              COALESCE(
                (SELECT JSON_EXTRACT(l.details, '$.dq_without_playing') FROM audit_logs l
                  WHERE l.action = 'results.imported' AND l.entity_type = 'tournament' AND l.entity_id = CAST(t.id AS CHAR) COLLATE utf8mb4_unicode_ci
                  ORDER BY l.id DESC LIMIT 1),
                (SELECT COUNT(*) FROM attendance a WHERE a.tournament_id = t.id AND a.status = 'absent')
              ) AS absent
         FROM tournament_rankings tr JOIN public_tournaments t ON t.id = tr.tournament_id
        WHERE tr.season_id = ? AND t.results_published_at IS NOT NULL AND t.status = 'completed'
        ORDER BY t.starts_at DESC`,
      [season.id],
    );
    const official = season.type === 'ivoire' ? await officialEventsOf(season.id) : [];
    const counted = [...tournaments.map((t) => ({ ...t, played: Number(t.played), absent: Number(t.absent) })), ...official]
      .sort((a, b) => new Date(b.starts_at || b.order) - new Date(a.starts_at || a.order))
      .map(({ order, ...t }) => t);
    res.json({
      ranking: { ...season, is_demo: Boolean(season.is_demo) },
      rule: rule ? { name: rule.name, config: json(rule.config, {}) } : null,
      standings,
      tournaments: counted,
    });
  }),
);

// Détail explicable des points d'un joueur dans un classement
router.get(
  '/rankings/:id/players/:userId',
  ah(async (req, res) => {
    const rows = await query(
      `SELECT rp.points, rp.source, rp.detail, rp.created_at, t.title AS tournament_title, t.slug AS tournament_slug, t.starts_at
         FROM ranking_points rp
         JOIN ranking_seasons s ON s.id = rp.season_id AND s.status <> 'draft'
         LEFT JOIN tournaments t ON t.id = rp.tournament_id
        WHERE rp.season_id = ? AND rp.user_id = ?
        ORDER BY COALESCE(t.starts_at, rp.created_at) DESC`,
      [req.params.id, req.params.userId],
    );
    res.json({ entries: rows.map((r) => ({ ...r, detail: json(r.detail, {}) })) });
  }),
);

// Profil public d'un joueur (aucune coordonnée privée)
router.get(
  '/players/:gamertag',
  ah(async (req, res) => {
    const p = await one('SELECT * FROM public_players WHERE gamertag = ?', [req.params.gamertag]);
    if (!p) throw notFound('Joueur introuvable.');
    const results = await query(
      `SELECT r.position, t.title, t.slug, t.starts_at FROM tournament_results r
         JOIN public_tournaments t ON t.id = r.tournament_id AND t.results_published_at IS NOT NULL
        WHERE r.user_id = ? ORDER BY t.starts_at DESC`,
      [p.user_id],
    );
    // Organisateur : ses tournois publiés (à venir et passés)
    const u = await one('SELECT role FROM users WHERE id = ?', [p.user_id]);
    let organized = null;
    if (u && ['organizer', 'admin'].includes(u.role)) {
      const rows = await query(
        `SELECT t.* FROM public_tournaments t
          WHERE t.visibility = 'public' AND (t.id IN (SELECT id FROM tournaments WHERE created_by = ?) OR t.id IN (SELECT tournament_id FROM tournament_staff WHERE user_id = ?))
          ORDER BY t.starts_at DESC LIMIT 100`,
        [p.user_id, p.user_id],
      );
      const counts = await registrationCounts(rows.map((r) => r.id));
      organized = rows.filter((t) => !t.is_demo).map((t) => serializeTournament(t, counts[t.id]));
    }
    const org = await one('SELECT organization_name FROM profiles WHERE user_id = ?', [p.user_id]);
    res.json({ player: { ...p, role: u?.role === 'player' ? 'player' : 'organizer', organization_name: org?.organization_name || null }, results, organized });
  }),
);

router.get(
  '/announcements',
  ah(async (req, res) => {
    const kind = req.query.kind === 'ranking' || req.query.kind === 'general' ? req.query.kind : null;
    const rows = await query(
      `SELECT a.id, a.kind, a.title, a.circuit_name, a.body, a.link, a.image_url, a.image_updated_at,
              a.is_pinned, a.is_demo, a.published_at, a.updated_at,
              p.gamertag AS author_gamertag, p.organization_name AS author_org, p.avatar_url AS author_avatar
         FROM announcements a
         LEFT JOIN profiles p ON p.user_id = a.created_by
        WHERE a.is_published = 1 ${kind ? 'AND a.kind = ?' : ''}
        ORDER BY a.is_pinned DESC, COALESCE(a.image_updated_at, a.published_at, a.created_at) DESC
        LIMIT 20`,
      kind ? [kind] : [],
    );
    res.json({
      announcements: rows.map((a) => ({
        id: a.id,
        kind: a.kind || 'general',
        title: a.title,
        circuit_name: a.circuit_name || null,
        body: a.body,
        link: a.link || null,
        image_url: a.image_url || null,
        image_updated_at: a.image_updated_at || null,
        is_pinned: Boolean(a.is_pinned),
        is_demo: Boolean(a.is_demo),
        published_at: a.published_at,
        updated_at: a.updated_at,
        author_name: a.author_org || a.author_gamertag || null,
        author_gamertag: a.author_gamertag || null,
        author_avatar: a.author_avatar || null,
      })),
    });
  }),
);

export default router;
