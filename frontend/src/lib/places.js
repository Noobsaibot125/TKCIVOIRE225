// Villes de Côte d'Ivoire proposées à l'inscription, et communes d'Abidjan.
export const ABIDJAN_COMMUNES = [
  'Abobo', 'Adjamé', 'Anyama', 'Attécoubé', 'Bingerville', 'Cocody', 'Koumassi',
  'Marcory', 'Plateau', 'Port-Bouët', 'Songon', 'Treichville', 'Yopougon',
];

export const CITIES = [
  'Abidjan', 'Bouaké', 'Yamoussoukro', 'Daloa', 'San-Pédro', 'Korhogo', 'Man', 'Gagnoa',
  'Divo', 'Abengourou', 'Grand-Bassam', 'Soubré', 'Bondoukou', 'Séguéla', 'Odienné',
  'Dabou', 'Agboville', 'Dimbokro', 'Sassandra', 'Ferkessédougou', 'Assinie', 'Jacqueville',
];

export const OTHER_CITY = '__autre__';

/** Même règle que le serveur : 10 chiffres (Côte d'Ivoire) ou format international +XXX. */
export function phoneValid(raw) {
  if (!raw || !/^[+0-9 ().-]+$/.test(raw.trim())) return false;
  let d = raw.replace(/[^0-9+]/g, '');
  if (d.startsWith('00')) d = `+${d.slice(2)}`;
  if (d.startsWith('+225')) d = d.slice(4);
  return /^\d{10}$/.test(d) || /^\+\d{8,15}$/.test(d);
}
