// Toutes les dates sont présentées dans le fuseau Africa/Abidjan.
export const TZ = 'Africa/Abidjan';

const fmt = (opts) => new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, ...opts });
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export const fmtDateLong = (d) => (d ? cap(fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d))) : '—');
export const fmtDateShort = (d) => (d ? fmt({ day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(d)) : '—');
export const fmtDayMonth = (d) => (d ? fmt({ day: '2-digit', month: 'short' }).format(new Date(d)).toUpperCase() : '—');
export const fmtTime = (d) => (d ? fmt({ hour: '2-digit', minute: '2-digit' }).format(new Date(d)) : '—');
export const fmtDateTime = (d) => (d ? `${fmtDateShort(d)} · ${fmtTime(d)}` : '—');

/** Clé "YYYY-MM-DD" dans le fuseau Abidjan (calendrier). */
export const dayKey = (d) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(new Date(d))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
};

export const fmtRelative = (d) => {
  const diff = (new Date(d).getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat('fr', { numeric: 'auto' });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  return rtf.format(Math.round(diff / 86400), 'day');
};

export const initials = (s = '') =>
  s
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase() || '?';

// ---------- Phase d'un tournoi (calendrier, fuseau Abidjan) ----------

/**
 * « En cours » le jour du tournoi (du jour de début au jour de fin, ou jusqu'à l'heure de fin),
 * « À venir » tant que ce jour n'est pas arrivé, puis « Terminé ».
 */
export function tournamentPhase(t, now = new Date()) {
  if (t.status === 'cancelled') return 'cancelled';
  if (t.status === 'completed') return 'completed';
  const today = dayKey(now);
  const startDay = dayKey(t.starts_at);
  if (today < startDay) return 'upcoming';
  const end = t.ends_at ? new Date(t.ends_at) : null;
  const endDay = end ? dayKey(end) : startDay;
  if (today <= endDay || (end && now < end)) return 'live';
  return 'past';
}

export const PHASE = {
  live: { label: 'En cours', tone: 'red' },
  upcoming: { label: 'À venir', tone: 'blue' },
  completed: { label: 'Terminé', tone: 'grey' },
  past: { label: 'Terminé', tone: 'grey' },
  cancelled: { label: 'Annulé', tone: 'red' },
};

// ---------- Libellés de statut (toujours un texte, jamais la couleur seule) ----------

export const TOURNAMENT_STATUS = {
  draft: { label: 'Brouillon', tone: 'amber' },
  open: { label: 'Inscriptions ouvertes', tone: 'green' },
  closed: { label: 'Inscriptions closes', tone: 'grey' },
  completed: { label: 'Terminé', tone: 'blue' },
  cancelled: { label: 'Annulé', tone: 'red' },
};

export const REG_STATE = {
  open: { label: 'Inscriptions ouvertes', tone: 'green' },
  waitlist: { label: "Complet · liste d'attente", tone: 'amber' },
  full: { label: 'Complet', tone: 'red' },
  closed: { label: 'Inscriptions closes', tone: 'grey' },
  completed: { label: 'Terminé', tone: 'blue' },
  cancelled: { label: 'Annulé', tone: 'red' },
};

export const REGISTRATION_STATUS = {
  confirmed: { label: 'Confirmée', tone: 'green' },
  pending: { label: 'En attente de validation', tone: 'amber' },
  waitlisted: { label: "Liste d'attente", tone: 'amber' },
  cancelled: { label: 'Annulée', tone: 'grey' },
};

export const ATTENDANCE_STATUS = {
  present: { label: 'Présent', tone: 'green' },
  absent: { label: 'Absent', tone: 'red' },
  to_verify: { label: 'À vérifier', tone: 'amber' },
};

export const JOB_STATUS = {
  pending: { label: 'En attente', tone: 'amber' },
  sending: { label: 'En cours', tone: 'blue' },
  sent: { label: 'Envoyée', tone: 'green' },
  failed: { label: 'Échouée', tone: 'red' },
  cancelled: { label: 'Annulée', tone: 'grey' },
  expired: { label: 'Expirée', tone: 'grey' },
};

export const RANKING_TYPES = { general: 'Général', season: 'Saison', ivoire: 'Ranking Ivoire', circuit: 'Circuit' };
/** Homologation d'un tournoi (charte Tekken CI) : la catégorie fixe les points du Ranking Ivoire. */
export const HOMOLOGATION = {
  pending: { label: 'Non homologué', tone: 'grey' },
  mineur: { label: 'Mineur', tone: 'green' },
  standard: { label: 'Standard', tone: 'amber' },
  majeur: { label: 'Majeur', tone: 'red' },
  refused: { label: 'Refusé (hors ranking)', tone: 'grey' },
};
export const ROLE_LABELS = { player: 'Joueur', organizer: 'Organisateur', admin: 'Administrateur' };
export const FIELD_LABELS = { display_name: "Nom d'affichage", discord: 'Identifiant Discord', phone: 'Téléphone', note: 'Information complémentaire' };
