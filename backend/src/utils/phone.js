// Normalisation des numéros de téléphone (Côte d'Ivoire par défaut).
// « 07 07 07 07 07 », « +225 0707070707 », « 00225 07… » → « +225 07 07 07 07 07 ».
// Un numéro étranger doit commencer par « + » (8 à 15 chiffres).
export function normalizePhone(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!/^[+0-9 ().-]+$/.test(s)) return null;
  let d = s.replace(/[^0-9+]/g, '');
  if (d.startsWith('00')) d = `+${d.slice(2)}`;
  if (d.startsWith('+225')) d = d.slice(4);
  if (/^\d{10}$/.test(d)) return `+225 ${d.match(/../g).join(' ')}`;
  if (/^\+\d{8,15}$/.test(d)) return d;
  return null;
}
