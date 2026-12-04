// Pays des joueurs (lu sur start.gg) : les classements sont réservés aux joueurs de Côte d'Ivoire.
// Les résultats de chaque tournoi, eux, restent ouverts à tous les participants.
import { query, one } from '../db.js';
import * as startgg from '../integrations/startgg.js';
import { getSetting } from './settings.js';

/** Libellé enregistré pour les joueurs ivoiriens (start.gg affiche « Ivory Coast »). */
export const IVORY_COAST = "Côte d'Ivoire";

const IVORIAN_RE = /ivory\s*coast|c[oô]te\s*d\s*['’]?\s*ivoire|^ci$|^civ$/i;
export const isIvorian = (country) => IVORIAN_RE.test(String(country || '').trim());

/** Normalise un pays start.gg : « Ivory Coast » → « Côte d'Ivoire », chaîne vide → null. */
export function normalizeCountry(country) {
  const c = String(country || '').trim();
  if (!c) return null;
  return isIvorian(c) ? IVORY_COAST : c.slice(0, 80);
}

/**
 * Condition SQL « figure dans le classement ivoirien » sur la table profiles (alias donné) :
 *  - décision de l'administrateur (inclure / exclure) prioritaire ;
 *  - sinon pays start.gg = Côte d'Ivoire ;
 *  - pays inconnu : membre inscrit sur le site → classé ; profil importé → selon le réglage
 *    « Inclure les joueurs sans pays » (désactivé par défaut).
 * @param memberSql expression SQL vraie pour un compte membre (non importé)
 */
export const nationalRankingSql = (alias = 'pr', { memberSql = 'FALSE', includeUnknown = false } = {}) =>
  `(${alias}.national_ranking = 'include' OR (${alias}.national_ranking = 'auto' AND (
      ${alias}.country = '${IVORY_COAST.replace(/'/g, "''")}'
      OR (${alias}.country IS NULL AND (${memberSql} OR ${includeUnknown ? 'TRUE' : 'FALSE'})))))`;

/** Réglage d'administration : profils importés sans pays renseigné inclus ou non. */
export async function rankingCountryOptions() {
  const s = await getSetting('rankings');
  return { includeUnknown: Boolean(s?.include_unknown_country) };
}

/** Enregistre le pays lu sur start.gg (undefined = information non disponible : rien n'est modifié). */
export async function setPlayerCountry(userId, country) {
  if (!userId || country === undefined) return;
  await query('UPDATE profiles SET country = ?, country_checked_at = UTC_TIMESTAMP() WHERE user_id = ?', [normalizeCountry(country), userId]);
}

const BATCH = 20;

/**
 * Met à jour le pays des joueurs classés à partir de leur profil start.gg.
 * Un joueur sans profil start.gg (Challonge, saisie manuelle) garde un pays inconnu :
 * l'administrateur peut l'inclure à la main (Admin → Joueurs & rôles).
 * Au passage, le lien start.gg des membres reliés est complété s'il manquait.
 * @param staleDays  revérifie les pays plus anciens que ce nombre de jours (0 = tous)
 */
export async function syncPlayerCountries({ staleDays = 30, limit = 400, userIds = null } = {}) {
  const where = ["u.status IN ('active','unclaimed')"];
  const params = [];
  if (userIds?.length) {
    where.push('p.user_id IN (?)');
    params.push(userIds);
  } else {
    where.push('p.user_id IN (SELECT DISTINCT user_id FROM ranking_points)');
    if (staleDays > 0) {
      where.push('(p.country_checked_at IS NULL OR p.country_checked_at < UTC_TIMESTAMP() - INTERVAL ? DAY)');
      params.push(staleDays);
    }
  }
  const rows = await query(
    `SELECT p.user_id, ea.id AS account_id, ea.slug AS account_slug,
            COALESCE(ea.external_player_id,
              (SELECT SUBSTRING(MIN(ei.external_key), 8) FROM external_identities ei
                WHERE ei.user_id = p.user_id AND ei.provider = 'startgg' AND ei.external_key LIKE 'player:%')) AS player_id
       FROM profiles p
       JOIN users u ON u.id = p.user_id
       LEFT JOIN external_accounts ea ON ea.user_id = p.user_id AND ea.provider = 'startgg'
      WHERE ${where.join(' AND ')}
      ORDER BY p.country_checked_at IS NOT NULL, p.country_checked_at
      LIMIT ?`,
    [...params, limit],
  );
  const out = { checked: 0, ivorian: 0, other: 0, unknown: 0, errors: 0 };
  const withId = rows.filter((r) => /^\d+$/.test(String(r.player_id || '')));
  // Aucun profil start.gg : pays impossible à vérifier
  for (const r of rows.filter((x) => !withId.includes(x))) {
    await query('UPDATE profiles SET country_checked_at = UTC_TIMESTAMP() WHERE user_id = ?', [r.user_id]);
    out.unknown++;
  }
  for (let i = 0; i < withId.length; i += BATCH) {
    const batch = withId.slice(i, i + BATCH);
    let data;
    try {
      data = await startgg.gql(
        `query { ${batch.map((r, j) => `p${j}: player(id: ${r.player_id}) { id user { slug location { country } } }`).join(' ')} }`,
      );
    } catch (e) {
      out.errors += batch.length;
      out.error = e.message;
      continue;
    }
    for (const [j, r] of batch.entries()) {
      const user = data?.[`p${j}`]?.user;
      const country = normalizeCountry(user?.location?.country);
      await query('UPDATE profiles SET country = ?, country_checked_at = UTC_TIMESTAMP() WHERE user_id = ?', [country, r.user_id]);
      if (r.account_id && !r.account_slug && user?.slug) {
        await query('UPDATE external_accounts SET slug = ? WHERE id = ?', [user.slug, r.account_id]);
      }
      out.checked++;
      if (!country) out.unknown++;
      else if (country === IVORY_COAST) out.ivorian++;
      else out.other++;
    }
  }
  return out;
}

/** Compteurs pour l'administration : joueurs classés selon leur pays. */
export async function countryStats() {
  const opts = await rankingCountryOptions();
  const row = await one(
    `SELECT COUNT(*) AS ranked,
            SUM(${nationalRankingSql('p', { memberSql: "u.status = 'active'", ...opts })}) AS eligible,
            SUM(p.country = ?) AS ivorian,
            SUM(p.country IS NOT NULL AND p.country <> ?) AS foreign_players,
            SUM(p.country IS NULL) AS unknown,
            SUM(p.national_ranking <> 'auto') AS overridden,
            SUM(p.country_checked_at IS NULL) AS never_checked
       FROM profiles p JOIN users u ON u.id = p.user_id AND u.status IN ('active','unclaimed')
      WHERE p.user_id IN (SELECT DISTINCT user_id FROM ranking_points)`,
    [IVORY_COAST, IVORY_COAST],
  );
  return Object.fromEntries(Object.entries(row || {}).map(([k, v]) => [k, Number(v) || 0]));
}

/** Joueurs classés hors Côte d'Ivoire ou sans pays connu : à vérifier par l'administrateur. */
export async function playersToReview() {
  const opts = await rankingCountryOptions();
  const rows = await query(
    `SELECT p.user_id, p.gamertag, p.country, p.national_ranking, (u.status = 'unclaimed') AS is_unclaimed,
            ${nationalRankingSql('p', { memberSql: "u.status = 'active'", ...opts })} AS eligible,
            (SELECT COALESCE(SUM(rp.points), 0) FROM ranking_points rp WHERE rp.user_id = p.user_id) AS points
       FROM profiles p JOIN users u ON u.id = p.user_id AND u.status IN ('active','unclaimed')
      WHERE p.user_id IN (SELECT DISTINCT user_id FROM ranking_points)
        AND (p.country IS NULL OR p.country <> ? OR p.national_ranking <> 'auto')
      ORDER BY points DESC, p.gamertag LIMIT 500`,
    [IVORY_COAST],
  );
  return rows.map((r) => ({ ...r, is_unclaimed: Boolean(r.is_unclaimed), eligible: Boolean(r.eligible), points: Number(r.points) }));
}
