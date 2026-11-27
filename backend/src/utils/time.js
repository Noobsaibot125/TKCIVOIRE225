// Gestion des dates métier en Africa/Abidjan.
// Abidjan est en UTC+0 toute l'année, mais on calcule l'écart via Intl
// pour rester correct si le fuseau de référence venait à changer.

export const TZ = 'Africa/Abidjan';

function tzOffsetMinutes(date, timeZone = TZ) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = Object.fromEntries(dtf.formatToParts(date).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - date.getTime()) / 60000);
}

/** "2026-11-29T10:00" (heure locale Abidjan) -> Date UTC */
export function localToUtc(localIso, timeZone = TZ) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(localIso);
  if (!m) throw new Error(`Date locale invalide : ${localIso}`);
  const guess = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
  const offset = tzOffsetMinutes(guess, timeZone);
  return new Date(guess.getTime() - offset * 60000);
}

/** Date UTC -> { date: "YYYY-MM-DD", time: "HH:MM" } dans le fuseau local */
export function utcToLocalParts(date, timeZone = TZ) {
  const d = date instanceof Date ? date : new Date(date);
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const p = Object.fromEntries(dtf.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Date UTC -> "YYYY-MM-DDTHH:MM" local (pour les champs datetime-local) */
export function utcToLocalInput(date, timeZone = TZ) {
  if (!date) return null;
  const { date: d, time } = utcToLocalParts(date, timeZone);
  return `${d}T${time}`;
}

/** Ajoute n jours à une date "YYYY-MM-DD" */
export function addDaysToDateString(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

/**
 * Calcule l'instant d'envoi d'un rappel : (date locale du tournoi - offsetDays) à sendTime local.
 * Si l'instant obtenu tombe au moment ou après le début du tournoi, on l'avance à 1 h avant le début.
 */
export function computeReminderSendAt(startsAtUtc, offsetDays, sendTime, timeZone = TZ) {
  const start = startsAtUtc instanceof Date ? startsAtUtc : new Date(startsAtUtc);
  const { date } = utcToLocalParts(start, timeZone);
  const day = addDaysToDateString(date, -offsetDays);
  let sendAt = localToUtc(`${day}T${sendTime}`, timeZone);
  if (sendAt.getTime() >= start.getTime()) {
    sendAt = new Date(start.getTime() - 60 * 60 * 1000);
  }
  return sendAt;
}

/** Format MySQL DATETIME (UTC) */
export function toSqlDate(date) {
  if (!date) return null;
  const d = date instanceof Date ? date : new Date(date);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}
