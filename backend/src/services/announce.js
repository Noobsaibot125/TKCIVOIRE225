// Annonce des tournois aux gamers (notification mobile + boîte de réception).
// Chaque jour à 8 h, 14 h et 20 h (heure d'Abidjan), chaque tournoi dont les inscriptions
// sont ouvertes est rappelé aux gamers qui ne sont pas encore inscrits, jusqu'à la clôture
// des inscriptions (date limite, ou début du tournoi s'il n'y en a pas).
// En plus, un tournoi est annoncé IMMÉDIATEMENT dès qu'il est publié sur le site ou importé
// de start.gg / Challonge avec les inscriptions ouvertes (« Nouveau tournoi : … »).
import { query } from '../db.js';
import { createJob } from './notifier.js';
import { registrationCounts, registrationState } from './tournaments.js';

export const ANNOUNCE_HOURS = [8, 14, 20]; // Abidjan = UTC+0 toute l'année
export const ANNOUNCE_CRON = `0 ${ANNOUNCE_HOURS.join(',')} * * *`;

const fmt = (d, opts) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Abidjan', ...opts }).format(d);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const dayKey = (d) => fmt(d, { year: 'numeric', month: '2-digit', day: '2-digit' });

/** Texte de la notification d'un tournoi pour un créneau donné. */
export function announcementText(t, now = new Date()) {
  const startsAt = new Date(t.starts_at);
  const closesAt = t.registration_deadline ? new Date(t.registration_deadline) : startsAt;
  const when = cap(`${fmt(startsAt, { weekday: 'long', day: 'numeric', month: 'long' })} à ${fmt(startsAt, { hour: '2-digit', minute: '2-digit' })}`);
  const days = Math.round((Date.parse(dayKey(closesAt).split('/').reverse().join('-')) - Date.parse(dayKey(now).split('/').reverse().join('-'))) / 86400000);
  const urgency =
    days <= 0
      ? `Dernier jour pour t'inscrire (clôture à ${fmt(closesAt, { hour: '2-digit', minute: '2-digit' })}) !`
      : days === 1
        ? "Inscriptions closes demain : inscris-toi !"
        : `Inscriptions ouvertes jusqu'au ${fmt(closesAt, { day: 'numeric', month: 'long' })}. Inscris-toi !`;
  return {
    title: t.announced_at ? (days <= 0 ? `Dernier jour : ${t.title}` : `N'oublie pas : ${t.title}`) : `Nouveau tournoi : ${t.title}`,
    body: `${when}${t.venue ? ` · ${t.venue}` : ''}. ${urgency}`,
  };
}

/** Heure de début (UTC) du créneau d'annonce en cours, ou null hors créneau (8 h-8 h 59, 14 h-14 h 59, 20 h-20 h 59). */
export function currentAnnounceSlot(now = new Date()) {
  const hour = parseInt(fmt(now, { hour: 'numeric', hourCycle: 'h23' }), 10); // « 14 h » en français
  if (!ANNOUNCE_HOURS.includes(hour)) return null;
  return new Date(Math.floor(now.getTime() / 3600000) * 3600000).toISOString();
}

let lastSlotDone = null;
/**
 * Appelé chaque minute par le planificateur. Un créneau manqué pile à l'heure (serveur redémarré,
 * redéploiement, minuterie en retard) est rattrapé pendant toute l'heure du créneau ; les clés
 * d'unicité empêchent tout doublon.
 */
export async function announceIfSlotDue(now = new Date()) {
  const slot = currentAnnounceSlot(now);
  if (!slot || slot === lastSlotDone) return 0;
  const n = await announceOpenTournaments(now);
  lastSlotDone = slot;
  return n;
}

/** Créneau 8 h / 14 h / 20 h : programme une annonce par tournoi ouvert aux inscriptions. */
export async function announceOpenTournaments(now = new Date()) {
  const rows = await query(
    `SELECT * FROM tournaments
      WHERE status = 'open' AND is_demo = 0 AND visibility = 'public' AND starts_at > ?
        AND (registration_deadline IS NULL OR registration_deadline > ?)`,
    [now, now],
  );
  const counts = await registrationCounts(rows.map((r) => r.id));
  const slot = new Date(Math.floor(now.getTime() / 3600000) * 3600000).toISOString();
  let n = 0;
  for (const t of rows) {
    // Déjà annoncé dans les 3 dernières heures (publication toute récente) : pas de doublon
    if (t.announced_at && now - new Date(t.announced_at) < 3 * 3600000) continue;
    if (registrationState(t, counts[t.id], now) !== 'open') continue; // complet, liste d'attente…
    const { title, body } = announcementText(t, now);
    try {
      await createJob({
        tournamentId: t.id,
        kind: 'new_tournament',
        category: 'announcements',
        target: 'players_not_registered',
        title,
        body,
        url: `/tournois/${t.slug}`,
        sendAt: now,
        key: `announce:${t.id}:${slot}`,
      });
      n++;
    } catch (e) {
      if (e.code !== 'ER_DUP_ENTRY') throw e;
    }
    if (!t.announced_at) await query('UPDATE tournaments SET announced_at = UTC_TIMESTAMP() WHERE id = ?', [t.id]);
  }
  return n;
}

/**
 * Annonce immédiate d'un tournoi qui vient d'être publié (création sur le site puis ouverture
 * des inscriptions, ou import start.gg / Challonge). Une seule fois par tournoi.
 * Retourne true si l'annonce a été programmée (envoi par le planificateur dans la minute).
 */
export async function announceNewTournament(tournamentId, now = new Date()) {
  const [t] = await query(
    `SELECT * FROM tournaments
      WHERE id = ? AND status = 'open' AND is_demo = 0 AND visibility = 'public' AND announced_at IS NULL
        AND starts_at > ? AND (registration_deadline IS NULL OR registration_deadline > ?)`,
    [tournamentId, now, now],
  );
  if (!t) return false;
  const counts = await registrationCounts([t.id]);
  if (registrationState(t, counts[t.id], now) !== 'open') return false;
  const { title, body } = announcementText(t, now);
  try {
    await createJob({
      tournamentId: t.id,
      kind: 'new_tournament',
      category: 'announcements',
      target: 'players_not_registered',
      title,
      body,
      url: `/tournois/${t.slug}`,
      sendAt: now,
      key: `new:${t.id}`,
    });
  } catch (e) {
    if (e.code !== 'ER_DUP_ENTRY') throw e;
    return false;
  }
  await query('UPDATE tournaments SET announced_at = UTC_TIMESTAMP() WHERE id = ? AND announced_at IS NULL', [t.id]);
  return true;
}
