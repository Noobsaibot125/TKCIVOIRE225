// Tournois homologués absents de start.gg : points repris tels quels du Ranking Ivoire officiel
// du 9 août 2026. Le document ne donne ni la date ni la place exacte des joueurs : aucune fiche de
// tournoi n'est créée (rien n'est inventé) et le classement « Saison » n'est pas concerné.
import { query, one, json, tx } from '../db.js';

export const OFFICIAL_SOURCE = 'Ranking Ivoire officiel du 9 août 2026';

// `order` : ordre chronologique du document (entre Sud Showdown et KOTH TWT Dojo #1). Il sert
// uniquement au départage « meilleur résultat récent » ; ce n'est pas la date du tournoi.
// `points` : [identifiant de joueur start.gg, points officiels]
export const OFFICIAL_EVENTS = [
  {
    key: 'gaming-chill-2026',
    title: 'GAMING & CHILL',
    category: 'mineur',
    year: 2026,
    order: '2026-02-09T00:00:00Z',
    points: [
      [2426808, 15], [3975029, 10], [3016438, 8], [4694149, 7], [2902943, 5], [2913306, 5],
    ],
  },
  {
    key: 'king-of-the-hill-2-2026',
    title: 'KING OF THE HILL #2',
    category: 'mineur',
    year: 2026,
    order: '2026-02-10T00:00:00Z',
    // Sans profil identifiable sur le site, donc non repris : UMBRELLA (3), PEREZ (1), CROSS, KALIDE, KOLIA (0)
    points: [
      [4153460, 15], [3020417, 10], [3975029, 8], [2446821, 7], [2902943, 5], [3346355, 5], [4180198, 3],
      [2919386, 1], [3346014, 1], [4694149, 1], [3413765, 1], [2906696, 1], [5001570, 1], [4782935, 1], [4749861, 1],
      [4180789, 0], [5474132, 0],
    ],
  },
];

const byKey = new Map(OFFICIAL_EVENTS.map((e) => [e.key, e]));

/** Une ligne reprise du classement officiel compte comme un tournoi joué (participation, départage). */
export function asEntry(row) {
  const event = row.tournament_id ? null : byKey.get(row.official_event);
  return event ? { ...row, tournament_id: event.key, starts_at: event.order } : row;
}

/** Tournois repris présents dans ce classement, pour la liste publique (sans date : elle n'est pas connue). */
export async function officialEventsOf(seasonId) {
  const rows = await query(
    `SELECT DISTINCT JSON_UNQUOTE(JSON_EXTRACT(detail, '$.official_event')) AS k FROM ranking_points
      WHERE season_id = ? AND tournament_id IS NULL AND JSON_EXTRACT(detail, '$.official_event') IS NOT NULL`,
    [seasonId],
  );
  const present = new Set(rows.map((r) => r.k));
  return OFFICIAL_EVENTS.filter((e) => present.has(e.key)).map((e) => ({
    id: e.key, slug: null, title: e.title, homologation: e.category, starts_at: null, order: e.order, source: 'official', source_label: OFFICIAL_SOURCE,
  }));
}

/**
 * Ajoute les points officiels manquants. Chaque ligne n'est ajoutée qu'une fois : une ligne supprimée
 * ensuite par l'administrateur ne revient pas ; un joueur encore sans profil est réessayé plus tard.
 */
export async function importOfficialResults(season, year) {
  if (!season || season.status === 'closed') return 0;
  const flag = `ivoire_official_${year}`;
  const saved = await one('SELECT value FROM platform_settings WHERE `key` = ?', [flag]);
  const done = new Set(saved ? json(saved.value, []) : []);
  const before = done.size;
  await tx(async (conn) => {
    for (const e of OFFICIAL_EVENTS.filter((x) => x.year === year)) {
      for (const [player, points] of e.points) {
        const id = `${e.key}:${player}`;
        if (done.has(id)) continue;
        const [found] = await conn.query(
          `SELECT user_id FROM external_identities WHERE provider = 'startgg' AND external_key = ?
           UNION SELECT user_id FROM external_accounts WHERE provider = 'startgg' AND external_player_id = ? LIMIT 1`,
          [`player:${player}`, String(player)],
        );
        if (!found.length) continue;
        await conn.query("INSERT INTO ranking_points (season_id, tournament_id, user_id, source, points, detail) VALUES (?, NULL, ?, 'manual_adjustment', ?, ?)", [
          season.id, found[0].user_id, points,
          JSON.stringify({ official_event: e.key, title: e.title, category: e.category, rule: `Repris du ${OFFICIAL_SOURCE}` }),
        ]);
        done.add(id);
      }
    }
    if (done.size > before)
      await conn.query('INSERT INTO platform_settings (`key`, value) VALUES (?,?) ON DUPLICATE KEY UPDATE value = VALUES(value)', [flag, JSON.stringify([...done])]);
  });
  return done.size - before;
}
